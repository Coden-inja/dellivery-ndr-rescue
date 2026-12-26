import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import { createAgent } from '../src/agent/agent.ts'
import { createApp } from '../src/app.ts'
import { createTmsClient } from '../src/tms/client.ts'
import { startFakeTms } from './fake-tms.ts'
import { createTestClock } from './helpers.ts'
import { createMemoryDb } from './memory-db.ts'

const clock = createTestClock()
const tms = await startFakeTms({ now: clock.now })
const db = createMemoryDb(clock.now)
const client = createTmsClient({ baseUrl: tms.url, apiKey: 'test', clock })
const meaning = { intent: 'reattempt', day: 'tomorrow', slot: 'morning', language: 'en' }
const agent = createAgent({
  db, clock, getTms: () => client,
  ask: async ({ message }) => (message === 'tomorrow morning' ? { kind: 'ok', text: JSON.stringify(meaning) } : { kind: 'no answer' }),
})
const server = createApp({ agent, hasEvalEndpoints: true }).listen(0)
const closedServer = createApp({ agent, hasEvalEndpoints: false }).listen(0)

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

test('a grader can play a whole chat', async () => {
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
  const id = await db.openChat({ ...ndr, status: 'open' }, null, 'en')
  assert.equal((await post(`/${id}/messages`, { text: 'STOP' })).status, 404)
})

test('is closed unless the env flag is on', async () => {
  assert.equal((await post('', { awb, tms_api_key: 'their key' }, closedServer)).status, 404)
})
