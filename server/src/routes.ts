import { Router, type Request, type Response } from 'express'
import type { createAgent } from './agent/agent.ts'
import { findChoices } from './agent/choices.ts'
import type { Clock } from './clock.ts'
import type { Db } from './db.ts'
import { PARCEL_STATUSES, type DeskDb } from './desk-db.ts'
import type { createLogin } from './login.ts'
import type { TmsClient } from './tms/client.ts'

const MAX_TEXT = 2_000
const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i

export type RouteParts = {
  agent: ReturnType<typeof createAgent>
  db: Pick<Db, 'getChat'>
  deskDb: DeskDb
  login: ReturnType<typeof createLogin>
  tms: Pick<TmsClient, 'getShipment'>
  clock: Clock
}

// The contest's graders use these two to play a customer, with their own TMS account.
export function createEvalRoutes({ agent, db }: RouteParts) {
  const routes = Router()

  routes.post('/', async (request, response) => {
    const { awb, tms_api_key } = request.body ?? {}
    if (!isText(awb) || !isText(tms_api_key)) return sendError(response, 400, 'Send awb and tms_api_key')

    const chat = await agent.startChat(awb.trim(), tms_api_key.trim())
    if (!chat) return sendError(response, 404, 'No failed delivery for this awb')
    response.json({ conversation_id: chat.id, messages: chat.messages.map(text => ({ text })) })
  })

  routes.post('/:id/messages', async (request, response) => {
    const text = request.body?.text
    if (!isText(text)) return sendError(response, 400, `Send text, up to ${MAX_TEXT} characters`)

    // Graders may only write in chats that were started with a TMS key.
    const chat = await findChat(db, request.params.id)
    if (!chat?.tmsKey) return sendError(response, 404, 'No such conversation')
    const reply = await agent.handleMessage(chat.id, text)
    response.json({ messages: reply ? [{ text: reply }] : [] })
  })

  return routes
}

// The customer's side. The id in the link is the only key, which is why it is long and random.
export function createCustomerRoutes({ agent, db, deskDb, clock }: RouteParts) {
  const routes = Router()

  routes.get('/:id', async (request, response) => {
    const chat = await findChat(db, request.params.id)
    if (!chat) return sendError(response, 404, 'No such chat')
    const choices = findChoices(chat, clock.now()).map(choice => choice.text)
    response.json({
      awb: chat.awb,
      brand: chat.brand,
      language: chat.language,
      choices,
      messages: await deskDb.getMessages(chat.id),
    })
  })

  routes.post('/:id/messages', async (request, response) => {
    const text = request.body?.text
    if (!isText(text)) return sendError(response, 400, `Send text, up to ${MAX_TEXT} characters`)
    const chat = await findChat(db, request.params.id)
    if (!chat) return sendError(response, 404, 'No such chat')
    await agent.handleMessage(chat.id, text)
    response.status(204).end()
  })

  return routes
}

export function createDeskRoutes({ agent, db, deskDb, login, tms }: RouteParts) {
  const routes = Router()

  routes.post('/login', (request, response) => {
    const password = request.body?.password
    if (!isText(password) || !login.isRightPassword(password)) return sendError(response, 401, 'Wrong password')
    response.cookie('desk', login.createPass(), { httpOnly: true, secure: true, sameSite: 'lax', path: '/api/desk' })
    response.status(204).end()
  })

  // Everything below shows names, phones and addresses.
  routes.use((request, response, next) => {
    if (login.isValidPass(readCookie(request, 'desk'))) return next()
    sendError(response, 401, 'Log in first')
  })

  routes.get('/numbers', async (_request, response) => {
    response.json(await deskDb.getNumbers())
  })

  routes.get('/parcels', async (request, response) => {
    const { status, search, page } = request.query
    const knownStatus = PARCEL_STATUSES.find(known => known === status) ?? null
    const pageNumber = Math.max(1, Math.trunc(Number(page)) || 1)
    response.json(await deskDb.listParcels({ status: knownStatus, search: isText(search) ? search.trim() : '', page: pageNumber }))
  })

  routes.get('/parcels/:id', async (request, response) => {
    const parcel = await findParcel(request, response)
    if (!parcel) return
    const { chatId } = parcel
    const [messages, writes] = chatId ? await Promise.all([deskDb.getMessages(chatId), deskDb.getWrites(chatId)]) : [[], []]
    response.json({ parcel, messages, writes })
  })

  // Apart from the rest, because the TMS can be slow and the desk should not wait to read the chat.
  routes.get('/parcels/:id/tms', async (request, response) => {
    const parcel = await findParcel(request, response)
    if (!parcel) return
    const { status, next_attempt, payment_mode, address, timeline } = await tms.getShipment(parcel.awb)
    response.json({ status, nextAttempt: next_attempt, paymentMode: payment_mode, address, timeline })
  })

  routes.post('/parcels/:id/start', async (request, response) => {
    const parcel = await findParcel(request, response)
    if (!parcel) return
    const chat = await agent.startChat(parcel.awb, null)
    if (!chat) return sendError(response, 409, 'This customer said STOP, or the parcel is no longer open')
    response.json({ chatId: chat.id })
  })

  routes.post('/chats/:id/take-over', (request, response) => setHandler(request, response, 'desk'))
  routes.post('/chats/:id/give-back', (request, response) => setHandler(request, response, 'agent'))

  routes.post('/chats/:id/messages', async (request, response) => {
    const text = request.body?.text
    if (!isText(text)) return sendError(response, 400, `Send text, up to ${MAX_TEXT} characters`)
    const chat = await findChat(db, request.params.id)
    if (!chat || chat.tmsKey) return sendError(response, 404, 'No such chat')
    const result = await agent.sendFromDesk(chat.id, text)
    if (result === 'stopped') return sendError(response, 409, 'This customer said STOP. We must not message them.')
    if (result === 'agent is talking') return sendError(response, 409, 'Take over the chat first')
    response.status(204).end()
  })

  async function setHandler(request: Request<{ id: string }>, response: Response, handledBy: 'agent' | 'desk') {
    const chat = await findChat(db, request.params.id)
    if (!chat || chat.tmsKey) return sendError(response, 404, 'No such chat')
    await deskDb.setHandler(chat.id, handledBy)
    response.status(204).end()
  }

  async function findParcel(request: Request<{ id: string }>, response: Response) {
    const { id } = request.params
    const parcel = /^\d{1,9}$/.test(id) ? await deskDb.getParcel(Number(id)) : undefined
    if (!parcel) sendError(response, 404, 'No such parcel')
    return parcel
  }

  return routes
}

export function sendError(response: Response, status: number, error: string) {
  response.status(status).json({ error })
}

async function findChat(db: RouteParts['db'], id: string) {
  return UUID.test(id) ? db.getChat(id) : undefined
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && value.length <= MAX_TEXT
}

function readCookie(request: Request, name: string) {
  const cookies = (request.headers.cookie ?? '').split('; ')
  return cookies.find(cookie => cookie.startsWith(`${name}=`))?.slice(name.length + 1) ?? ''
}
