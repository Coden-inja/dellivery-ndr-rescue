import type { AddressParts } from '../address.ts'
import { checkDay, findOpenDays, findOpenSlots, toDate, type DayCheck } from '../dates.ts'
import type { Slot, Write } from '../tms/types.ts'
import type { Understanding } from './understand.ts'

const MAX_FAILED_TRIES = 2
const MAX_QUIET_MS = 24 * 60 * 60 * 1000

// The fix we are working on. The day and slot stay when the fix changes, so
// "new address, and come on Monday" doesn't lose the Monday.
export type Draft = {
  fix: 'visit' | 'address' | 'prepaid' | 'return'
  date?: string
  slot?: Slot
  address?: AddressParts
}

export type Chat = { draft: Draft | null; failedTries: number; outcome: 'booked' | 'returned' | 'stopped' | null }

export type Turn = {
  said: Understanding
  address: AddressParts // empty when the message had none
  isPincodeServed: boolean
  city: string
  now: number
  quietMs: number // since the last message in the chat
}

// What the reply has to do. The LLM picks the words, not the facts.
export type Say =
  | { goal: 'ask day'; days: string[]; problem?: DayCheck }
  | { goal: 'ask slot'; date: string; slots: Slot[] }
  | { goal: 'ask address'; missing: (keyof AddressParts)[]; isPincodeUnserved: boolean }
  | { goal: 'ask yes'; draft: Draft }
  | { goal: 'ask what to do' | 'all done' | 'close politely' | 'hand to desk' }

export type Decision = {
  draft: Draft | null
  failedTries: number
  write?: Write
  answerFirst?: 'no money off' | 'off topic' // goes before the question in "say"
  say: Say
}

export function decide(chat: Chat, turn: Turn): Decision {
  // The TMS would book a parcel that is already on its way back to the seller.
  if (chat.outcome === 'returned') return keepDraft(chat, { goal: 'hand to desk' })

  switch (turn.said.intent) {
    case 'yes':
      return handleYes(chat, turn)
    case 'no':
      return handleNo(chat, turn)
    case 'reattempt':
      return handleVisit(chat, turn)
    case 'address':
      return handleAddress(chat, turn)
    case 'pay online':
      return ask({ ...addVisit(chat.draft, turn), fix: 'prepaid' }, turn.now)
    case 'return':
      return ask({ fix: 'return' }, turn.now)
    case 'wants money off':
      return { ...askAgain(chat, turn.now), answerFirst: 'no money off' }
    case 'off topic':
      return { ...askAgain(chat, turn.now), answerFirst: 'off topic' }
    case 'annoyed':
      return { draft: null, failedTries: 0, say: { goal: 'close politely' } }
    case 'unclear':
      return failTry(chat, askAgain(chat, turn.now))
  }
}

function handleYes(chat: Chat, turn: Turn): Decision {
  const { draft } = chat
  const isJustOk = chat.outcome === 'booked' && !hasDayOrSlot(turn.said)
  if (!draft && isJustOk) return keepDraft(chat, { goal: 'all done' })
  if (!draft) return handleVisit(chat, turn)

  const updated = addVisit(draft, turn)
  const next = ask(updated, turn.now)
  // "Yes, but in the evening" is a new plan. And a yes a day later may be about something else.
  const hasNewVisit = updated.date !== draft.date || updated.slot !== draft.slot
  const isReady = next.say.goal === 'ask yes' && turn.quietMs < MAX_QUIET_MS
  if (!isReady || (draft.fix === 'visit' && hasNewVisit)) return next

  const write = toWrite(updated, turn.city)
  const needsVisit = draft.fix === 'address' || draft.fix === 'prepaid'
  if (needsVisit) return { ...ask({ ...updated, fix: 'visit' }, turn.now), write }
  return { draft: null, failedTries: 0, write, say: { goal: 'all done' } }
}

function handleNo(chat: Chat, turn: Turn): Decision {
  if (hasDayOrSlot(turn.said)) return handleVisit(chat, turn)
  if (chat.draft?.fix === 'address') return failTry(chat, ask({ ...chat.draft, address: {} }, turn.now))
  return { draft: null, failedTries: 0, say: { goal: 'ask what to do' } }
}

function handleVisit(chat: Chat, turn: Turn): Decision {
  // A day in the middle of fixing the address is good to know, but the address comes first.
  const fix = chat.draft?.fix === 'address' ? 'address' : 'visit'
  return ask({ ...addVisit(chat.draft, turn), fix }, turn.now)
}

function handleAddress(chat: Chat, turn: Turn): Decision {
  const known = chat.draft?.address ?? {}
  const found = turn.address
  const pincode = turn.isPincodeServed ? found.pincode : undefined
  const address: AddressParts = {
    line1: found.line1 ?? known.line1,
    landmark: found.landmark ?? known.landmark,
    pincode: pincode ?? known.pincode,
  }
  const next = ask({ ...addVisit(chat.draft, turn), fix: 'address', address }, turn.now)
  if (next.say.goal === 'ask address') next.say.isPincodeUnserved = !turn.isPincodeServed

  const alreadyAsked = chat.draft?.fix === 'address'
  const learnedNothing = !found.line1 && !found.landmark && !pincode
  return alreadyAsked && learnedNothing ? failTry(chat, next) : next
}

// Looks at the draft and asks for the first thing that is missing.
function ask(draft: Draft, now: number): Decision {
  return { draft, failedTries: 0, say: findQuestion(draft, now) }
}

export function findQuestion(draft: Draft, now: number): Say {
  if (draft.fix === 'address') {
    const missing = findMissingParts(draft.address ?? {})
    if (missing.length > 0) return { goal: 'ask address', missing, isPincodeUnserved: false }
  }
  if (draft.fix === 'visit') {
    if (!draft.date) return { goal: 'ask day', days: findOpenDays(now) }
    const problem = checkDay(now, draft.date)
    if (problem !== 'ok') return { goal: 'ask day', days: findOpenDays(now), problem }
    const slots = findOpenSlots(now, draft.date)
    if (!draft.slot || !slots.includes(draft.slot)) return { goal: 'ask slot', date: draft.date, slots }
  }
  return { goal: 'ask yes', draft }
}

function findMissingParts(address: AddressParts) {
  const parts = ['line1', 'landmark', 'pincode'] as const
  return parts.filter(part => !address[part])
}

function addVisit(draft: Draft | null, { said, now }: Turn): Draft {
  const updated: Draft = draft ? { ...draft } : { fix: 'visit' }
  if (said.day === 'another day') updated.date = undefined
  else if (said.day !== 'none') updated.date = toDate(now, said.day)
  if (said.slot !== 'none') updated.slot = said.slot
  return updated
}

function hasDayOrSlot(said: Understanding) {
  return said.day !== 'none' || said.slot !== 'none'
}

function toWrite(draft: Draft, city: string): Write {
  const { line1, landmark, pincode } = draft.address ?? {}
  switch (draft.fix) {
    case 'visit':
      return { action: 'reattempt', body: { date: draft.date!, slot: draft.slot! } }
    case 'address':
      return { action: 'address', body: { line1: line1!, landmark, city, pincode: pincode! } }
    case 'prepaid':
      return { action: 'payment-mode', body: { mode: 'prepaid' } }
    case 'return':
      return { action: 'rto', body: { reason: 'Customer confirmed the return in chat' } }
  }
}

// The customer said something else, so our last question is still open.
function askAgain(chat: Chat, now: number): Decision {
  const say: Say = chat.draft ? findQuestion(chat.draft, now) : { goal: 'ask what to do' }
  return keepDraft(chat, say)
}

function keepDraft(chat: Chat, say: Say): Decision {
  return { draft: chat.draft, failedTries: chat.failedTries, say }
}

function failTry(chat: Chat, next: Decision): Decision {
  const failedTries = chat.failedTries + 1
  const say: Say = failedTries >= MAX_FAILED_TRIES ? { goal: 'hand to desk' } : next.say
  return { ...next, failedTries, say }
}
