import express, { type NextFunction, type Request, type Response } from 'express'
import { createCustomerRoutes, createDeskRoutes, createEvalRoutes, sendError, type RouteParts } from './routes.ts'
import { TmsRejected, TmsUnavailable } from './tms/http.ts'

export function createApp(parts: RouteParts, hasEvalEndpoints: boolean) {
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '20kb' }))
  app.get('/api/health', (_request, response) => {
    response.json({ ok: true })
  })
  app.use('/api/chat', createCustomerRoutes(parts))
  app.use('/api/desk', createDeskRoutes(parts))
  if (hasEvalEndpoints) app.use('/api/eval/conversations', createEvalRoutes(parts))
  app.use((_request, response) => sendError(response, 404, 'There is nothing at this address'))
  app.use(handleError)
  return app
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
