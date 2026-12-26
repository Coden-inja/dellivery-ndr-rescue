import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { createAgent } from '../src/agent/agent.ts'
import type { AskLlm } from '../src/agent/gemini.ts'
import { guessLanguage, readYesOrNo } from '../src/agent/quick.ts'
import type { Understanding } from '../src/agent/understand.ts'
import { createTmsClient } from '../src/tms/client.ts'
import { startFakeTms } from './fake-tms.ts'
import { finishWrites } from '../src/unfinished.ts'
import { createTestClock } from './helpers.ts'
import { createMemoryDb } from './memory-db.ts'

// The clock starts on Monday 28 December 2026, 11:30 AM in India.
let clock: ReturnType<typeof createTestClock>
let tms: Awaited<ReturnType<typeof startFakeTms>>
let db: ReturnType<typeof createMemoryDb>
let sentToLlm: string[]

// Sorts the few messages these tests use. It never writes replies, so we see our own sentences.
const meanings: Record<string, Partial<Understanding>> = {
  'kal subah aa jao': { intent: 'reattempt', day: 'tomorrow', slot: 'morning', language: 'hinglish' },
  'Cancel it': { intent: 'return', language: 'en' },
}
const ask: AskLlm = async ({ message }) => {
  sentToLlm.push(message)
  const meaning = meanings[message]
  if (!meaning) return { kind: 'no answer' }
  return { kind: 'ok', text: JSON.stringify({ day: 'none', slot: 'none', ...meaning }) }
}

beforeEach(async () => {
  clock = createTestClock()
  tms = await startFakeTms({ now: clock.now })
  db = createMemoryDb(clock.now)
  sentToLlm = []
})
afterEach(() => tms.stop())

async function openChat({ reason = 'CUSTOMER_NOT_REACHABLE', language = null as string | null, tmsKey = null as string | null } = {}) {
  const { awb } = tms.addNdr({ reason_code: reason, language })
  const client = createTmsClient({ baseUrl: tms.url, apiKey: 'test', clock })
  const agent = createAgent({ db, ask, getTms: () => client, clock })
  const chat = await agent.startChat(awb, tmsKey)
  const finish = () => finishWrites({ db, getTms: () => client, clock })
  return { awb, finish, id: chat!.id, opening: chat!.messages[0]!, say: (text: string) => agent.handleMessage(chat!.id, text) }
}

test('books a new day from start to end', async () => {
  const chat = await openChat()
  assert.equal(await chat.say('kal subah aa jao'), 'Kya hum Tuesday, 29 December, subah ko aa jayein?')
  assert.equal(tms.countBookings(chat.awb), 0)
  assert.equal(await chat.say('Haan sahi hai'), 'Ho gaya, aapka parcel Tuesday, 29 December, subah ke liye book hai.')
  assert.deepEqual(tms.getParcel(chat.awb).next_attempt, { date: '2026-12-29', slot: 'morning' })
})

test('two quick yeses make one booking', async () => {
  const chat = await openChat()
  await chat.say('kal subah aa jao')
  await Promise.all([chat.say('haan'), chat.say('haan')])
  assert.equal(tms.countBookings(chat.awb), 1)
})

test('the TMS saves the booking but loses the answer: still one booking', async () => {
  const chat = await openChat()
  await chat.say('kal subah aa jao')
  tms.trouble.push('lose-answer')
  assert.match((await chat.say('haan'))!, /book hai/)
  assert.equal(tms.countBookings(chat.awb), 1)
})

test('never says booked while the TMS is down', async () => {
  const chat = await openChat()
  await chat.say('kal subah aa jao')
  tms.trouble.push('500', '500', '500', '500', '500', '500')
  assert.match((await chat.say('haan'))!, /note kar liya/)
  assert.equal(db.writes[0]!.state, 'pending')
  assert.equal(db.chats.get(chat.id)!.needsDesk, true)
})

test('finishes the booking when the TMS is back, and tells the customer', async () => {
  const chat = await openChat()
  await chat.say('kal subah aa jao')
  tms.trouble.push('500', '500', '500', '500', '500', '500')
  await chat.say('haan')
  await chat.finish()
  await chat.finish()
  assert.equal(tms.countBookings(chat.awb), 1)
  assert.match(db.messages.at(-1)!.text, /subah ke liye book hai/)
})

test('does not send a late booking for a slot that has passed', async () => {
  const chat = await openChat()
  await chat.say('kal subah aa jao')
  tms.trouble.push('500', '500', '500', '500', '500', '500')
  await chat.say('haan')
  await clock.sleep(24 * 3_600_000) // Tuesday, 11:30 AM
  await chat.finish()
  assert.equal(tms.countBookings(chat.awb), 0)
  assert.equal(db.writes[0]!.state, 'rejected')
})

test('fixes an address without showing it to the LLM', async () => {
  const chat = await openChat({ reason: 'ADDRESS_ISSUE', language: 'ta' })
  assert.match(chat.opening, /^வணக்கம் Kavya/)
  await chat.say('முகவரி தவறு. Plot 9, Lane 4, Shivaji Colony, SBI ATM அருகில், பின்கோடு 60002')
  assert.match((await chat.say('மன்னிக்கவும், 600020'))!, /Plot 9, Lane 4, Shivaji Colony\nLandmark: SBI ATM\nPincode: 600020/)
  await chat.say('ஆம், சரி')
  const { line1, landmark, pincode } = tms.getParcel(chat.awb).address
  assert.deepEqual({ line1, landmark, pincode }, { line1: 'Plot 9, Lane 4, Shivaji Colony', landmark: 'SBI ATM', pincode: '600020' })
  assert.doesNotMatch(sentToLlm.join(), /Shivaji|SBI|60002/)
})

test('cancels only after a yes', async () => {
  const chat = await openChat({ reason: 'CUSTOMER_REFUSED' })
  await chat.say('Cancel it')
  assert.equal(tms.getParcel(chat.awb).status, 'NDR')
  await chat.say('Yes, correct')
  assert.equal(tms.getParcel(chat.awb).status, 'RTO_CONFIRMED')
})

test('STOP: one goodbye, then silence, also for their next parcel', async () => {
  const chat = await openChat()
  assert.match((await chat.say('STOP'))!, /START/)
  assert.equal(await chat.say('hello?'), undefined)
  assert.equal(tms.getParcel(chat.awb).opted_out, true)

  const { awb } = tms.addNdr()
  const client = createTmsClient({ baseUrl: tms.url, apiKey: 'test', clock })
  const agent = createAgent({ db, ask, getTms: () => client, clock })
  assert.equal(await agent.startChat(awb, null), undefined)
})

test('STOP is silent even when the TMS is down', async () => {
  const chat = await openChat()
  tms.trouble.push('500', '500', '500', '500', '500', '500')
  await chat.say('STOP')
  assert.equal(await chat.say('kal subah aa jao'), undefined)
})

test('START brings them back', async () => {
  const chat = await openChat()
  await chat.say('STOP')
  assert.match((await chat.say('start'))!, /Welcome back/)
  assert.ok(await chat.say('kal subah aa jao'))
})

test('goes to the desk when the LLM cannot be reached', async () => {
  const chat = await openChat()
  assert.match((await chat.say('something nobody taught us'))!, /our team/)
  assert.equal(db.chats.get(chat.id)!.needsDesk, true)
})

test('a plain yes or no needs no LLM', () => {
  for (const text of ['Yes, correct', 'Haan sahi hai', 'हाँ, सही है', 'ஆம், சரி', 'haan', 'ok']) assert.equal(readYesOrNo(text), 'yes', text)
  for (const text of ['no', 'nahi', 'இல்லை']) assert.equal(readYesOrNo(text), 'no', text)
  for (const text of ['haan par shaam ko', 'haan, aaj match kaun jeeta?', 'yes no', '?']) assert.equal(readYesOrNo(text), undefined, text)
})

test('keeps the language of the chat when a message gives no clue', () => {
  assert.equal(guessLanguage('411021', 'ta'), 'ta')
  assert.equal(guessLanguage('Sorry, 411021 hai', 'en'), 'hinglish')
})
