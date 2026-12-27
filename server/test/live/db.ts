import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { connect, createDb, type TurnResult } from '../../src/db.ts'
import { createDeskDb } from '../../src/desk-db.ts'
import type { Ndr } from '../../src/tms/types.ts'
import { prepareWrite } from '../../src/tms/writes.ts'

// Runs in its own schema, so the real tables are never touched.
const pool = connect(process.env.DATABASE_URL!)
pool.options.max = 1 // search_path belongs to one connection
const db = createDb(pool)
const deskDb = createDeskDb(pool)

const ndr: Ndr = {
  ndr_id: 'N1', awb: 'A1', brand: 'Plum', reason_code: 'ADDRESS_ISSUE', courier_remark: '', attempt_no: 1,
  attempted_at: '2026-12-26T04:00:00Z', payment_mode: 'COD', cod_amount: 399,
  customer: { name: 'Test Person', phone: '9000000000', preferred_language: null },
  address: { line1: 'Flat 1', city: 'Mumbai', pincode: '400021' }, items: [],
}
const booked: TurnResult = { draft: null, language: 'hinglish', needsDesk: false }
const visit = { action: 'reattempt', body: { date: '2026-12-28', slot: 'morning' } } as const

const makeOlder = (key: string) =>
  pool.query("update writes set created_at = created_at - interval '5 minutes' where key = $1", [key])

before(async () => {
  await pool.query('drop schema if exists db_test cascade')
  await pool.query('create schema db_test')
  await pool.query('set search_path to db_test')
  await pool.query(readFileSync(new URL('../../db/schema.sql', import.meta.url), 'utf8'))
})
after(async () => {
  await pool.query('drop schema if exists db_test cascade')
  await pool.end()
})

test('saves a turn, finds the unsent booking, and marks the chat booked', async () => {
  const { id } = await db.openChat(ndr, 'tester key', 'en')
  const saved = prepareWrite('A1', visit)
  await db.addMessage(id, 'agent', 'Shall we come?')
  await db.addMessage(id, 'customer', 'haan')
  assert.deepEqual((await db.getRecentMessages(id)).map(message => message.text), ['Shall we come?', 'haan'])
  await db.saveTurn(id, booked, saved)
  assert.deepEqual(await db.getPendingWrites(), []) // it may still be on its way
  await makeOlder(saved.key)
  assert.deepEqual(await db.getPendingWrites(), [{ saved, chatId: id, tmsKey: 'tester key' }])

  await db.setWriteState(saved, 'done')
  const chat = await db.getChat(id)
  assert.equal(chat?.outcome, 'booked')
  assert.ok(chat?.lastMessageAt)
  assert.deepEqual(await db.getPendingWrites(), [])
})

test('keeps nothing when one part of the turn fails', async () => {
  const { id } = await db.openChat(ndr, null, 'en')
  const saved = prepareWrite('A1', visit)
  await db.saveTurn(id, booked, saved)
  const draft = { fix: 'visit' } as const
  await assert.rejects(db.saveTurn(id, { ...booked, draft }, saved)) // the key is already used
  assert.equal((await db.getChat(id))?.draft, null)
})

test('forgets an unsent morning once the customer moved to evening', async () => {
  const { id } = await db.openChat({ ...ndr, ndr_id: 'N4' }, null, 'en')
  const morning = prepareWrite('A1', visit)
  const evening = prepareWrite('A1', { action: 'reattempt', body: { date: '2026-12-28', slot: 'evening' } })
  await db.saveTurn(id, booked, morning)
  await makeOlder(morning.key)
  assert.ok((await db.getPendingWrites()).some(row => row.saved.key === morning.key))
  await db.saveTurn(id, booked, evening)
  assert.ok(!(await db.getPendingWrites()).some(row => row.saved.key === morning.key))
})

test('finds the key of the same change only while it waits and is the newest', async () => {
  const { id } = await db.openChat({ ...ndr, ndr_id: 'N8', awb: 'A8' }, null, 'en')
  const morning = prepareWrite('A8', visit)
  const evening = prepareWrite('A8', { action: 'reattempt', body: { date: '2026-12-28', slot: 'evening' } })
  await db.saveTurn(id, booked, morning)
  assert.equal(await db.findWaitingKey(id, visit), morning.key)
  await db.saveTurn(id, booked, evening)
  assert.equal(await db.findWaitingKey(id, visit), undefined)
  await db.setWriteState(evening, 'done')
  assert.equal(await db.findWaitingKey(id, evening.write), undefined)
})

test('a plan from before the desk took over has to be shown again', async () => {
  const { id } = await db.openChat({ ...ndr, ndr_id: 'N9', awb: 'A9' }, null, 'en')
  await deskDb.setHandler(id, 'desk')
  assert.equal((await db.getChat(id))?.draft, null)
  await db.saveTurn(id, { ...booked, draft: { fix: 'visit', ...visit.body, isShown: true } })
  await deskDb.setHandler(id, 'agent')
  assert.deepEqual((await db.getChat(id))?.draft, { fix: 'visit', ...visit.body, isShown: false })
})

test('STOP covers the phone for our own chats, but only one chat for a tester', async () => {
  const optOut = () => prepareWrite('A1', { action: 'opt-out', body: {} })
  const theirs = (await db.getChat((await db.openChat(ndr, 'tester key', 'en')).id))!
  await db.stopChat(theirs, 'STOP', optOut())
  assert.equal((await db.getChat(theirs.id))?.outcome, 'stopped')
  assert.equal(await db.isStopped(ndr.customer.phone), false)

  const ours = (await db.getChat((await db.openChat({ ...ndr, ndr_id: 'N2' }, null, 'en')).id))!
  await db.stopChat(ours, 'STOP', optOut())
  assert.equal(await db.isStopped(ndr.customer.phone), true)
  await db.allowChat(ours, 'START')
  assert.equal(await db.isStopped(ndr.customer.phone), false)
  assert.equal((await db.getChat(ours.id))?.outcome, null)
})

test('finds chats where we wait for the customer', async () => {
  const { id } = await db.openChat({ ...ndr, ndr_id: 'N7', awb: 'A7' }, null, 'en')
  const find = async () => (await db.getSilentChats(new Date(Date.now() + 60_000))).find(chat => chat.id === id)
  await db.addMessage(id, 'agent', 'Hello')
  assert.equal((await find())?.unanswered, 1)
  await db.addMessage(id, 'customer', 'hi')
  assert.equal(await find(), undefined)
  await db.addMessage(id, 'agent', 'Which day?')
  assert.equal((await find())?.unanswered, 1)
  assert.equal((await db.getSilentChats(new Date(Date.now() - 60_000))).length, 0)
})

test('remembers the newest model only', async () => {
  assert.equal(await db.getModel('gemini'), undefined)
  await db.saveModel('gemini', 'gemini-3.5-flash-lite')
  await db.saveModel('gemini', 'gemini-4-flash-lite')
  assert.equal(await db.getModel('gemini'), 'gemini-4-flash-lite')
  assert.equal(await db.getModel('groq'), undefined)
})

test('one chat per parcel for us, and only new failed deliveries come back', async () => {
  const fresh = { ...ndr, ndr_id: 'N3', awb: 'A3' }
  assert.equal((await db.saveNewNdrs([fresh, ndr])).length, 1)
  assert.equal((await db.saveNewNdrs([fresh])).length, 0)
  const [first, second] = await Promise.all([db.openChat(fresh, null, 'en'), db.openChat(fresh, null, 'en')])
  assert.equal(first.id, second.id)
})

test('the desk list, the filters and the numbers', async () => {
  const waiting = { ...ndr, ndr_id: 'N5', awb: 'A5', customer: { ...ndr.customer, name: 'Meena Iyer' } }
  await db.saveNewNdrs([waiting])
  const find = async (search: string) => (await deskDb.listParcels({ status: null, search, page: 1 })).parcels
  assert.deepEqual((await find('meena')).map(parcel => [parcel.awb, parcel.status]), [['A5', 'not contacted']])

  const { id } = await db.openChat(waiting, null, 'en')
  await db.addMessage(id, 'agent', 'Hello')
  assert.equal((await find('A5'))[0].status, 'chatting')
  await db.markForDesk(id)
  assert.equal((await find('A5'))[0].status, 'needs desk')
  await deskDb.setHandler(id, 'agent')

  const before = await deskDb.getNumbers()
  const saved = prepareWrite('A5', visit)
  await db.saveTurn(id, booked, saved)
  await db.setWriteState(saved, 'done')
  const after = await deskDb.getNumbers()
  assert.equal(after.booked, before.booked + 1)
  assert.equal(typeof after.medianMinutes, 'number')
  assert.equal((await deskDb.listParcels({ status: 'booked', search: 'A5', page: 1 })).parcels.length, 1)
  assert.equal((await deskDb.getWrites(id))[0].state, 'done')
  assert.equal((await deskDb.getMessages(id)).length, 1)

  const [theirs] = (await deskDb.listParcels({ status: null, search: '', page: 1 })).parcels.filter(parcel => parcel.tmsKey)
  assert.equal(theirs, undefined)
})
