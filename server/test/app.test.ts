import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import { loadAddressModel } from '../src/address-model.ts'
import { createAgent } from '../src/agent/agent.ts'
import { createApp } from '../src/app.ts'
import type { DeskDb } from '../src/desk-db.ts'
import { createLogin } from '../src/login.ts'
import { createTmsClient } from '../src/tms/client.ts'
import { startFakeTms } from './fake-tms.ts'
import { createFakeGemini, createTestClock } from './helpers.ts'
import { createMemoryDb } from './memory-db.ts'

const clock = createTestClock()
const tms = await startFakeTms({ now: clock.now })
const db = createMemoryDb(clock.now)
const client = createTmsClient({ baseUrl: tms.url, apiKey: 'test', clock })
const agent = createAgent({
  db, clock, findAddress: await loadAddressModel(), getTms: () => client,
  ask: createFakeGemini({ 'tomorrow morning': [{ name: 'propose_visit', args: { date: '2026-12-29', slot: 'morning' } }] }).ask,
})
// The real queries are checked on Postgres in live/db.ts.
const deskDb = {
  getMessages: async (chatId: string) => db.messages.filter(message => message.chatId === chatId),
  getNumbers: async () => ({ contacted: 0 }),
  setHandler: async (chatId: string, handledBy: 'agent' | 'desk') => {
    db.chats.get(chatId)!.handledBy = handledBy
  },
} as unknown as DeskDb
const parts = { agent, db, deskDb, login: createLogin('open sesame', clock.now), tms: client, clock }
const server = createApp(parts, true).listen(0)
const closedServer = createApp(parts, false).listen(0)

after(() => {
  server.close()
  closedServer.close()
  tms.stop()
})

async function post(path: string, body: unknown, target = server) {
  const { port } = target.address() as AddressInfo
  const response = await fetch(`http://127.0.0.1:${port}/api/eval/conversations${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
  return { status: response.status, body: await response.json() }
}

let awb = ''
before(() => {
  awb = tms.addNdr().awb
})

test('a tester can play a whole chat', async () => {
  const start = await post('', { awb, tms_api_key: 'their key' })
  assert.deepEqual(Object.keys(start.body), ['conversation_id', 'messages'])
  assert.match(start.body.messages[0].text, /^Hello Kavya/)

  const path = `/${start.body.conversation_id}/messages`
  await post(path, { text: 'tomorrow morning' })
  const booked = await post(path, { text: 'Yes, correct' })
  assert.deepEqual(booked.body, { messages: [{ text: 'Done, your parcel is booked for Tuesday, 29 December, morning.' }] })
  assert.equal(tms.countBookings(awb), 1) // already in the TMS when we answer

  await post(path, { text: 'STOP' })
  assert.deepEqual((await post(path, { text: 'hello?' })).body, { messages: [] })
})

test('explains what is wrong with a bad request', async () => {
  const { id } = (await agent.startChat(tms.addNdr().awb, 'their key'))!
  assert.equal((await post('', { awb })).status, 400)
  assert.equal((await post('', '{broken')).status, 400)
  assert.equal((await post('', { awb: 'NOPE', tms_api_key: 'their key' })).status, 404)
  assert.equal((await post(`/${id}/messages`, { text: ' ' })).status, 400)
  assert.equal((await post('/not-an-id/messages', { text: 'hi' })).status, 404)
})

test('cannot write in a real customer chat', async () => {
  const ndr = tms.addNdr()
  const { id } = await db.openChat({ ...ndr, status: 'open' }, null, 'en')
  assert.equal((await post(`/${id}/messages`, { text: 'STOP' })).status, 404)
})

test('is closed unless the env flag is on', async () => {
  assert.equal((await post('', { awb, tms_api_key: 'their key' }, closedServer)).status, 404)
})

async function call(method: string, path: string, body?: unknown, cookie = '') {
  const { port } = server.address() as AddressInfo
  const response = await fetch(`http://127.0.0.1:${port}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify(body),
  })
  const text = await response.text()
  const newCookie = response.headers.get('set-cookie')?.split(';')[0] ?? ''
  return { status: response.status, body: text ? JSON.parse(text) : undefined, cookie: newCookie }
}

test('a customer sees their chat with buttons, and a tap books it', async () => {
  const { awb } = tms.addNdr({ language: 'ta' })
  const { id } = (await agent.startChat(awb, 'their key'))!
  const first = await call('GET', `/chat/${id}`)
  assert.equal(first.body.choices[1], 'டிசம்பர் 29, செவ்வாய்')

  await call('POST', `/chat/${id}/messages`, { text: 'டிசம்பர் 29, செவ்வாய்' })
  assert.deepEqual((await call('GET', `/chat/${id}`)).body.choices, ['காலை', 'மதியம்', 'மாலை'])
  await call('POST', `/chat/${id}/messages`, { text: 'மாலை' })
  await call('POST', `/chat/${id}/messages`, { text: 'ஆம்' })
  assert.deepEqual(tms.getParcel(awb).next_attempt, { date: '2026-12-29', slot: 'evening' })
  assert.deepEqual((await call('GET', `/chat/${id}`)).body.choices, [])
})

test('the desk needs the password, and a made-up pass does not work', async () => {
  assert.equal((await call('GET', '/desk/numbers')).status, 401)
  assert.equal((await call('GET', '/desk/numbers', undefined, 'desk=9999999999999.abc')).status, 401)
  assert.equal((await call('POST', '/desk/login', { password: 'guess' })).status, 401)
  const { cookie } = await call('POST', '/desk/login', { password: 'open sesame' })
  assert.equal((await call('GET', '/desk/numbers', undefined, cookie)).status, 200)
})

test('the desk takes over, the agent goes quiet, and STOP silences the desk too', async () => {
  const { cookie } = await call('POST', '/desk/login', { password: 'open sesame' })
  const { id } = (await agent.startChat(tms.addNdr().awb, null))!
  const write = (text: string) => call('POST', `/desk/chats/${id}/messages`, { text }, cookie)

  assert.equal((await write('Hello')).status, 409) // the agent is still talking
  await call('POST', `/desk/chats/${id}/take-over`, undefined, cookie)
  assert.equal((await write('Hello, this is Fatima')).status, 204)
  assert.equal(await agent.handleMessage(id, 'tomorrow morning'), undefined)

  await agent.handleMessage(id, 'STOP')
  assert.equal((await write('One more thing')).status, 409)
})
