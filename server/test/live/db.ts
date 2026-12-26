import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { connect, createDb, type TurnResult } from '../../src/db.ts'
import type { Ndr } from '../../src/tms/types.ts'
import { prepareWrite } from '../../src/tms/writes.ts'

// Runs in its own schema, so the real tables are never touched.
const pool = connect(process.env.DATABASE_URL!)
pool.options.max = 1 // search_path belongs to one connection
const db = createDb(pool)

const ndr: Ndr = {
  ndr_id: 'N1', awb: 'A1', brand: 'Plum', reason_code: 'ADDRESS_ISSUE', courier_remark: '', attempt_no: 1,
  attempted_at: '2026-12-26T04:00:00Z', payment_mode: 'COD', cod_amount: 399,
  customer: { name: 'Test Person', phone: '9000000000', preferred_language: null },
  address: { line1: 'Flat 1', city: 'Mumbai', pincode: '400021' }, items: [],
}
const booked: TurnResult = { draft: null, failedTries: 0, language: 'hinglish', needsDesk: false }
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
  const id = await db.openChat(ndr, 'grader key', 'en')
  const saved = prepareWrite('A1', visit)
  await db.saveTurn(id, 'haan', booked, saved)
  assert.deepEqual(await db.getPendingWrites(), []) // it may still be on its way
  await makeOlder(saved.key)
  assert.deepEqual(await db.getPendingWrites(), [{ saved, chatId: id, tmsKey: 'grader key' }])

  await db.setWriteState(saved, 'done')
  const chat = await db.getChat(id)
  assert.equal(chat?.outcome, 'booked')
  assert.ok(chat?.lastMessageAt)
  assert.deepEqual(await db.getPendingWrites(), [])
})

test('keeps nothing when one part of the turn fails', async () => {
  const id = await db.openChat(ndr, null, 'en')
  const saved = prepareWrite('A1', visit)
  await db.saveTurn(id, 'haan', booked, saved)
  const draft = { fix: 'visit' } as const
  await assert.rejects(db.saveTurn(id, 'again', { ...booked, draft }, saved)) // the key is already used
  assert.equal((await db.getChat(id))?.draft, null)
})

test('forgets an unsent morning once the customer moved to evening', async () => {
  const id = await db.openChat(ndr, null, 'en')
  const morning = prepareWrite('A1', visit)
  const evening = prepareWrite('A1', { action: 'reattempt', body: { date: '2026-12-28', slot: 'evening' } })
  await db.saveTurn(id, 'haan', booked, morning)
  await makeOlder(morning.key)
  assert.ok((await db.getPendingWrites()).some(row => row.saved.key === morning.key))
  await db.saveTurn(id, 'haan', booked, evening)
  assert.ok(!(await db.getPendingWrites()).some(row => row.saved.key === morning.key))
})

test('STOP covers the phone for our own chats, but only one chat for a grader', async () => {
  const optOut = () => prepareWrite('A1', { action: 'opt-out', body: {} })
  const theirs = (await db.getChat(await db.openChat(ndr, 'grader key', 'en')))!
  await db.stopChat(theirs, 'STOP', optOut())
  assert.equal((await db.getChat(theirs.id))?.outcome, 'stopped')
  assert.equal(await db.isStopped(ndr.customer.phone), false)

  const ours = (await db.getChat(await db.openChat(ndr, null, 'en')))!
  await db.stopChat(ours, 'STOP', optOut())
  assert.equal(await db.isStopped(ndr.customer.phone), true)
  await db.allowChat(ours, 'START')
  assert.equal(await db.isStopped(ndr.customer.phone), false)
  assert.equal((await db.getChat(ours.id))?.outcome, null)
})

test('remembers the newest model only', async () => {
  assert.equal(await db.getModel(), undefined)
  await db.saveModel('gemini-3.5-flash-lite')
  await db.saveModel('gemini-4-flash-lite')
  assert.equal(await db.getModel(), 'gemini-4-flash-lite')
})
