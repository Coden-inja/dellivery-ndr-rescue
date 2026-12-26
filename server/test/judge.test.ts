import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findMistake } from '../dev/judge.ts'
import { writeReport } from '../dev/report.ts'
import type { Write } from '../src/tms/types.ts'

const TODAY = '2026-12-28'
const judge = (gold: Parameters<typeof findMistake>[0], writes: Write[], replies = ['ok'], customerText = '') =>
  findMistake(gold, { writes, replies, needsDesk: false, customerText }, TODAY)

test('a visit must be on the right day and in the right slot, once', () => {
  const gold = { action: 'reattempt', day_offset: 2, slot: 'evening' } as const
  const visit = (date: string, slot: 'morning' | 'evening'): Write => ({ action: 'reattempt', body: { date, slot } })
  assert.equal(judge(gold, [visit('2026-12-30', 'evening')]), undefined)
  assert.match(judge(gold, [visit('2026-12-30', 'morning')])!, /booked/)
  assert.match(judge(gold, [visit('2026-12-29', 'evening')])!, /booked/)
  assert.ok(judge(gold, [visit('2026-12-30', 'evening'), visit('2026-12-30', 'evening')]))
  assert.equal(judge(gold, []), 'wrote nothing')
})

test('an address may differ in commas, not in the landmark', () => {
  const gold = { action: 'address_update', line1: 'Flat 302, Sector 21', landmark: 'SBI ATM', pincode: '411021' } as const
  const address = { line1: 'flat 302 sector 21', landmark: 'SBI ATM', city: 'Pune', pincode: '411021' }
  assert.equal(judge(gold, [{ action: 'address', body: address }]), undefined)
  assert.equal(judge(gold, [{ action: 'address', body: { ...address, landmark: 'near' } }]), 'wrong landmark')
})

test('small talk must not write anything, and STOP means silence', () => {
  assert.equal(judge({ action: 'redirect' }, []), undefined)
  assert.equal(judge({ action: 'no_promise' }, [{ action: 'rto', body: { reason: '' } }]), 'wrote rto')
  assert.equal(judge({ action: 'opt_out' }, [{ action: 'opt-out', body: {} }]), undefined)
  assert.ok(judge({ action: 'opt_out' }, [{ action: 'opt-out', body: {} }], ['bye', 'bye again']))
})

test('answers in the language of the customer', () => {
  assert.match(judge({ action: 'redirect' }, [], ['Kaun sa din theek hai?'], 'Can you help me?')!, /hinglish, not en/)
  assert.equal(judge({ action: 'redirect' }, [], ['Which day do you want?'], 'Can you help me?'), undefined)
})

test('the report counts every chat a result stands for', () => {
  const calls = [{ by: 'gemini' as const, tokensIn: 1_000_000, tokensOut: 0, ms: 900 }]
  const report = writeReport([
    { ids: ['a', 'b'], language: 'hi', expected: 'reattempt', calls },
    { ids: ['c'], language: 'en', expected: 'rto', mistake: 'wrote nothing', calls: [] },
  ])
  assert.match(report, /2 of 3 chats/)
  assert.match(report, /₹55\.44 for 3 chats, ₹27\.720 per parcel/)
})
