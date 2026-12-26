import express, { type NextFunction, type Request, type Response } from 'express'
import type { createAgent } from './agent/agent.ts'
import { TmsRejected, TmsUnavailable } from './tms/http.ts'

const MAX_TEXT = 2_000
const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i

type AppParts = { agent: ReturnType<typeof createAgent>; hasEvalEndpoints: boolean }

export function createApp({ agent, hasEvalEndpoints }: AppParts) {
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '20kb' }))
  app.get('/api/health', (_request, response) => {
    response.json({ ok: true })
  })
  if (hasEvalEndpoints) app.use('/api/eval/conversations', createEvalRoutes(agent))
  app.use((_request, response) => sendError(response, 404, 'There is nothing at this address'))
  app.use(handleError)
  return app
}

// The contest's graders use these two to play a customer, with their own TMS account.
function createEvalRoutes(agent: AppParts['agent']) {
  const routes = express.Router()

  routes.post('/', async (request, response) => {
    const { awb, tms_api_key } = request.body ?? {}
    if (!isText(awb) || !isText(tms_api_key)) return sendError(response, 400, 'Send awb and tms_api_key')

    const chat = await agent.startChat(awb.trim(), tms_api_key.trim())
    if (!chat) return sendError(response, 404, 'No failed delivery for this awb')
    response.json({ conversation_id: chat.id, messages: [{ text: chat.text }] })
  })

  routes.post('/:id/messages', async (request, response) => {
    const text = request.body?.text
    if (!isText(text)) return sendError(response, 400, `Send text, up to ${MAX_TEXT} characters`)

    const { id } = request.params
    if (!UUID.test(id) || !(await agent.hasEvalChat(id))) return sendError(response, 404, 'No such conversation')
    const reply = await agent.handleMessage(id, text)
    response.json({ messages: reply ? [{ text: reply }] : [] })
  })

  return routes
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && value.length <= MAX_TEXT
}

function sendError(response: Response, status: number, error: string) {
  response.status(status).json({ error })
}

// Express knows this is the error handler by its four parameters.
function handleError(error: Error & { status?: number }, _request: Request, response: Response, _next: NextFunction) {
  if (error instanceof TmsRejected && error.code === 'UNAUTHORIZED') return sendError(response, 401, 'The TMS refused this key')
  if (error instanceof TmsUnavailable) return sendError(response, 503, 'The TMS is not answering, try again')
  if (error.status === 400 || error.status === 413) return sendError(response, error.status, 'The body must be small, valid JSON')

  // Only the name and message. The request can hold an address or a TMS key.
  console.error(`${error.name}: ${error.message}`)
  sendError(response, 500, 'Something broke on our side')
}
