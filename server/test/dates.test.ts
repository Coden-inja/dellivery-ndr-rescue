import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkDay, findOpenDays, findOpenSlots, listNextWeek, toDate } from '../src/dates.ts'

const inIndia = (dateAndTime: string) => Date.parse(`${dateAndTime}:00+05:30`)

const monday = inIndia('2026-12-28T10:00')
const friday = inIndia('2027-01-01T10:00')

test('turns day words into dates', () => {
  assert.equal(toDate(monday, 'today'), '2026-12-28')
  assert.equal(toDate(monday, 'tomorrow'), '2026-12-29')
  assert.equal(toDate(monday, 'day after tomorrow'), '2026-12-30')
})

test('a weekday means the next one, or today if it is that day', () => {
  assert.equal(toDate(monday, 'thursday'), '2026-12-31')
  assert.equal(toDate(monday, 'sunday'), '2027-01-03')
  assert.equal(toDate(monday, 'monday'), '2026-12-28')
})

test('parso on a Friday is a Sunday, so we say no', () => {
  assert.equal(checkDay(friday, toDate(friday, 'day after tomorrow')), 'sunday')
})

test('allows today up to 3 days ahead', () => {
  assert.equal(checkDay(monday, '2026-12-27'), 'past')
  assert.equal(checkDay(monday, '2026-12-28'), 'ok')
  assert.equal(checkDay(monday, '2026-12-31'), 'ok')
  assert.equal(checkDay(monday, '2027-01-01'), 'too far')
})

test('uses the date in India when the server is still on yesterday', () => {
  const lateInUtc = Date.parse('2026-12-28T23:30:00Z')
  assert.equal(toDate(lateInUtc, 'today'), '2026-12-29')
})

test('closes a slot 2 hours before it ends, but only today', () => {
  assert.deepEqual(findOpenSlots(inIndia('2026-12-28T09:59'), '2026-12-28'), ['morning', 'afternoon', 'evening'])
  assert.deepEqual(findOpenSlots(inIndia('2026-12-28T10:00'), '2026-12-28'), ['afternoon', 'evening'])
  assert.deepEqual(findOpenSlots(inIndia('2026-12-28T21:00'), '2026-12-29'), ['morning', 'afternoon', 'evening'])
})

test('today is gone 2 hours before the evening ends', () => {
  assert.equal(checkDay(inIndia('2026-12-28T18:59'), '2026-12-28'), 'ok')
  assert.equal(checkDay(inIndia('2026-12-28T19:00'), '2026-12-28'), 'no slots left')
})

test('offers every open day and skips Sunday', () => {
  assert.deepEqual(findOpenDays(friday), ['2027-01-01', '2027-01-02', '2027-01-04'])
  assert.deepEqual(findOpenDays(inIndia('2026-12-28T22:00')), ['2026-12-29', '2026-12-30', '2026-12-31'])
})

test('lists each weekday once, so a date number has one meaning', () => {
  const days = listNextWeek(monday)
  assert.equal(days[0], 'monday 2026-12-28')
  assert.equal(days.at(-1), 'sunday 2027-01-03')
})
