import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readAddress, type AddressParts } from '../src/address.ts'
import { decide, type Chat } from '../src/agent/decide.ts'
import type { Understanding } from '../src/agent/understand.ts'

const saturday = Date.parse('2026-12-26T10:00:00+05:30')
const monday = '2026-12-28'

type Message = Partial<Understanding> & { address?: AddressParts; isPincodeServed?: boolean; now?: number; quietMs?: number }

// Plays the customer's messages in order and returns every decision.
function play(messages: Message[], start: Partial<Chat> = {}) {
  let chat: Chat = { draft: null, failedTries: 0, outcome: null, ...start }
  return messages.map(({ address = {}, isPincodeServed = true, now = saturday, quietMs = 0, ...words }) => {
    const said: Understanding = { intent: 'unclear', day: 'none', slot: 'none', language: 'en', ...words }
    const decision = decide(chat, { said, address, isPincodeServed, city: 'Mumbai', now, quietMs })
    chat = { ...chat, draft: decision.draft, failedTries: decision.failedTries }
    if (decision.write?.action === 'reattempt') chat.outcome = 'booked'
    if (decision.write?.action === 'rto') chat.outcome = 'returned'
    return decision
  })
}

const goals = (messages: Message[]) => play(messages).map(decision => decision.say.goal)
const writes = (messages: Message[]) => play(messages).flatMap(decision => decision.write ?? [])

const parsoSubah: Message = { intent: 'reattempt', day: 'day after tomorrow', slot: 'morning' }
const yes: Message = { intent: 'yes' }
const fullAddress: Message = { intent: 'address', address: readAddress('Flat 302, Lake Road, near SBI ATM, 400021') }

test('books only after the yes', () => {
  assert.deepEqual(goals([parsoSubah, yes]), ['ask yes', 'all done'])
  assert.deepEqual(writes([parsoSubah]), [])
  assert.deepEqual(writes([parsoSubah, yes]), [{ action: 'reattempt', body: { date: monday, slot: 'morning' } }])
})

test('a second yes books nothing and does not ask for a day again', () => {
  assert.equal(writes([parsoSubah, yes, yes]).length, 1)
  assert.deepEqual(goals([parsoSubah, yes, yes]), ['ask yes', 'all done', 'all done'])
})

test('a new day after the booking needs its own yes', () => {
  const tuesday: Message = { intent: 'reattempt', day: 'tuesday', slot: 'evening' }
  assert.equal(writes([parsoSubah, yes, tuesday]).length, 1)
  assert.equal(writes([parsoSubah, yes, tuesday, yes]).length, 2)
})

test('no, evening: keeps the day and asks again', () => {
  const messages: Message[] = [parsoSubah, { intent: 'no', slot: 'evening' }, yes]
  assert.deepEqual(goals(messages), ['ask yes', 'ask yes', 'all done'])
  assert.deepEqual(writes(messages), [{ action: 'reattempt', body: { date: monday, slot: 'evening' } }])
})

test('yes, but evening: is not a yes to the morning', () => {
  assert.deepEqual(writes([parsoSubah, { intent: 'yes', slot: 'evening' }]), [])
})

test('a yes that comes after the slot has passed books nothing', () => {
  const lateYes = { ...yes, now: Date.parse('2026-12-28T13:00:00+05:30') }
  const [, late] = play([parsoSubah, lateYes])
  assert.equal(late!.write, undefined)
  assert.deepEqual(late!.say, { goal: 'ask slot', date: monday, slots: ['afternoon', 'evening'] })
})

test('a Sunday is refused and the open days are offered', () => {
  const [decision] = play([{ intent: 'reattempt', day: 'tomorrow', slot: 'morning' }])
  assert.deepEqual(decision!.say, { goal: 'ask day', days: ['2026-12-26', monday, '2026-12-29'], problem: 'sunday' })
})

test('asks for the day, then the slot, then the yes', () => {
  const messages: Message[] = [yes, { intent: 'reattempt', day: 'monday' }, { intent: 'reattempt', slot: 'evening' }]
  assert.deepEqual(goals(messages), ['ask day', 'ask slot', 'ask yes'])
})

test('after a cricket question we ask for the yes again, and only then book', () => {
  const [, cricket, booked] = play([parsoSubah, { intent: 'off topic' }, yes])
  assert.equal(cricket!.answerFirst, 'off topic')
  assert.equal(cricket!.say.goal, 'ask yes')
  assert.equal(cricket!.write, undefined)
  assert.equal(booked!.write?.action, 'reattempt')
})

test('every yes is checked against the time it arrives, not the time we asked', () => {
  const thisEvening: Message = { intent: 'reattempt', day: 'today', slot: 'evening' }
  const yesAfter = (hours: number): Message => ({ ...yes, now: saturday + hours * 3_600_000, quietMs: hours * 3_600_000 })
  const answerTo = (plan: Message, hours: number) => play([plan, yesAfter(hours)])[1]!

  assert.equal(answerTo(thisEvening, 6).write?.action, 'reattempt') // 4 PM, still time
  assert.deepEqual(answerTo(thisEvening, 9.5).say, { goal: 'ask day', days: ['2026-12-28', '2026-12-29'], problem: 'no slots left' })
  assert.equal(answerTo(thisEvening, 23.98).say.goal, 'ask day') // Sunday morning, that evening is gone
  assert.equal(answerTo(parsoSubah, 23.98).write?.action, 'reattempt') // Monday is still ahead
})

test('a yes after a day of silence books nothing, we ask again', () => {
  const lateYes = { ...yes, now: saturday + 25 * 60 * 60 * 1000, quietMs: 25 * 60 * 60 * 1000 }
  const [, late] = play([parsoSubah, lateYes])
  assert.equal(late!.write, undefined)
  assert.equal(late!.say.goal, 'ask yes')
})

test('saves the address after the yes, then asks for the day', () => {
  const messages = [fullAddress, yes]
  assert.deepEqual(goals(messages), ['ask yes', 'ask day'])
  const body = { line1: 'Flat 302, Lake Road', landmark: 'SBI ATM', city: 'Mumbai', pincode: '400021' }
  assert.deepEqual(writes(messages), [{ action: 'address', body }])
})

test('an address and a day in one message: both are used', () => {
  const messages: Message[] = [{ ...fullAddress, day: 'monday', slot: 'morning' }, yes, yes]
  assert.deepEqual(goals(messages), ['ask yes', 'ask yes', 'all done'])
  assert.deepEqual(writes(messages).map(write => write.action), ['address', 'reattempt'])
})

test('asks only for the part of the address that is missing', () => {
  const shortPincode: Message = { intent: 'address', address: readAddress('B-17, Green Park, near SBI ATM, 40002') }
  const fixed: Message = { intent: 'address', address: readAddress('Sorry, 400021 hai') }
  const [first, second] = play([shortPincode, fixed])
  assert.deepEqual(first!.say, { goal: 'ask address', missing: ['pincode'], isPincodeUnserved: false })
  assert.equal(second!.say.goal, 'ask yes')
})

test('a pincode we do not serve is never kept', () => {
  const [decision] = play([{ ...fullAddress, isPincodeServed: false }])
  assert.deepEqual(decision!.say, { goal: 'ask address', missing: ['pincode'], isPincodeUnserved: true })
})

test('gives the address to the desk after two failed tries', () => {
  const nothing: Message = { intent: 'address' }
  assert.deepEqual(goals([nothing, nothing, nothing]), ['ask address', 'ask address', 'hand to desk'])
})

test('a return needs a yes, and a change of mind before it is fine', () => {
  assert.deepEqual(writes([{ intent: 'return' }, yes]).map(write => write.action), ['rto'])
  assert.deepEqual(writes([{ intent: 'return' }, parsoSubah, yes]).map(write => write.action), ['reattempt'])
})

test('never books a parcel that is already going back', () => {
  const [first, second] = play([parsoSubah, yes], { outcome: 'returned' })
  assert.equal(first!.say.goal, 'hand to desk')
  assert.equal(second!.write, undefined)
})

test('paying online needs a yes and then a day', () => {
  const messages: Message[] = [{ intent: 'pay online' }, yes]
  assert.deepEqual(goals(messages), ['ask yes', 'ask day'])
  assert.deepEqual(writes(messages), [{ action: 'payment-mode', body: { mode: 'prepaid' } }])
})

test('money talk, insults and noise never write anything', () => {
  assert.equal(play([{ intent: 'wants money off' }])[0]!.answerFirst, 'no money off')
  assert.deepEqual(goals([{ intent: 'annoyed' }]), ['close politely'])
  assert.deepEqual(goals([{}, {}]), ['ask what to do', 'hand to desk'])
})
