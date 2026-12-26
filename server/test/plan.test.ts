import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AddressParts } from '../src/address.ts'
import { findQuestion, runTool, type Chat, type Draft, type Situation } from '../src/agent/plan.ts'

const saturday = Date.parse('2026-12-26T10:00:00+05:30')
const monday = '2026-12-28'
const mondayMorning: Draft = { fix: 'visit', date: monday, slot: 'morning', isShown: true }
const address: AddressParts = { line1: 'Flat 302, Lake Road', landmark: 'SBI ATM', pincode: '400021' }

function run(name: string, args: object = {}, draft: Draft | null = null, other: Partial<Situation & Chat> = {}) {
  const { outcome = null, visit = null, ...rest } = other
  return runTool({ name, args: { ...args } }, {
    chat: { draft, outcome, visit }, address: {}, isPincodeServed: true, city: 'Mumbai', codAmount: 399, now: saturday, quietMs: 0, ...rest,
  })
}
const planOf = (result: ReturnType<typeof run>) => (result.kind === 'refused' ? undefined : result.draft)

test('a day and a time become a plan, not a booking', () => {
  const result = run('propose_visit', { date: monday, slot: 'morning' })
  assert.equal(result.kind, 'planned')
  assert.equal(findQuestion(planOf(result)!, saturday).goal, 'ask yes')
})

test('a new day keeps the time, and has to be shown again', () => {
  const draft = planOf(run('propose_visit', { date: '2026-12-29' }, mondayMorning))!
  assert.deepEqual([draft.date, draft.slot, draft.isShown], ['2026-12-29', 'morning', undefined])
})

test('moving a booked visit keeps its time of day', () => {
  const draft = planOf(run('propose_visit', { date: '2026-12-29' }, null, { outcome: 'booked', visit: { date: monday, slot: 'evening' } }))!
  assert.deepEqual([draft.date, draft.slot], ['2026-12-29', 'evening'])
})

test('refuses days that are not open, and says which are', () => {
  for (const date of ['2026-12-25', '2026-12-27', '2026-12-31', 'soon']) {
    const result = run('propose_visit', { date })
    assert.ok(result.kind === 'refused' && result.problem.includes(monday), date)
  }
})

test('refuses a time of day that is over', () => {
  const evening = Date.parse('2026-12-28T16:00:00+05:30')
  assert.equal(run('propose_visit', { date: monday, slot: 'morning' }, null, { now: evening }).kind, 'refused')
})

test('confirms only a complete plan that was shown', () => {
  assert.equal(run('confirm').kind, 'refused')
  assert.equal(run('confirm', {}, { fix: 'visit', date: monday, isShown: true }).kind, 'refused')
  assert.equal(run('confirm', {}, { ...mondayMorning, isShown: false }).kind, 'refused')
  const result = run('confirm', {}, mondayMorning)
  assert.deepEqual(result.kind === 'approved' && result.write, { action: 'reattempt', body: { date: monday, slot: 'morning' } })
})

test('every yes is checked against the time it arrives, not the time we asked', () => {
  const mondayNoon = Date.parse('2026-12-28T12:30:00+05:30')
  assert.equal(run('confirm', {}, mondayMorning, { now: mondayNoon }).kind, 'refused')
  assert.equal(run('confirm', {}, mondayMorning, { quietMs: 25 * 3_600_000 }).kind, 'refused')
})

test('an address grows part by part, then asks for the day it already knows', () => {
  const start = planOf(run('propose_address', {}, mondayMorning, { address: { line1: address.line1 } }))!
  const question = findQuestion(start, saturday)
  assert.deepEqual(question.goal === 'ask address' && question.missing, ['landmark', 'pincode'])
  const full = planOf(run('propose_address', {}, start, { address: { landmark: address.landmark, pincode: address.pincode } }))!
  const result = run('confirm', {}, { ...full, isShown: true })
  assert.ok(result.kind === 'approved' && result.write.action === 'address')
  assert.deepEqual([result.draft?.fix, result.draft?.date], ['visit', monday])
})

test('a pincode we do not serve is never kept', () => {
  const result = run('propose_address', {}, null, { address, isPincodeServed: false })
  assert.equal(planOf(result)?.address?.pincode, undefined)
})

test('a day does not end an address we have started, but a mistaken start is no trap', () => {
  assert.equal(planOf(run('propose_visit', { date: monday }, { fix: 'address', address }))?.fix, 'address')
  assert.equal(planOf(run('propose_visit', { date: monday }, { fix: 'address', address: {} }))?.fix, 'visit')
})

test('never books a parcel that is already going back', () => {
  assert.equal(run('confirm', {}, mondayMorning, { outcome: 'returned' }).kind, 'refused')
})

test('no online payment for a parcel that is paid', () => {
  assert.equal(run('propose_online_payment', {}, null, { codAmount: 0 }).kind, 'refused')
})
