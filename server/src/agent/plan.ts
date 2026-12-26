import type { AddressParts } from '../address.ts'
import { checkDay, findOpenDays, findOpenSlots, type DayCheck } from '../dates.ts'
import type { Slot, Write } from '../tms/types.ts'

const MAX_QUIET_MS = 24 * 60 * 60 * 1000

// What the customer and we are working on. Nothing here is in the TMS yet.
export type Draft = {
  fix: 'visit' | 'address' | 'prepaid' | 'return'
  date?: string
  slot?: Slot
  address?: AddressParts
  isShown?: boolean // our last message showed this exact plan and asked for a yes
}

export type Visit = { date: string; slot: Slot }

export type Chat = {
  draft: Draft | null
  outcome: 'booked' | 'returned' | 'stopped' | null
  visit: Visit | null // the last one the TMS accepted
}

// The first thing that is still missing.
export type OpenQuestion =
  | { goal: 'ask day'; days: string[]; problem?: DayCheck }
  | { goal: 'ask slot'; date: string; slots: Slot[] }
  | { goal: 'ask address'; missing: (keyof AddressParts)[] }
  | { goal: 'ask yes'; draft: Draft }
  | { goal: 'ask what to do'; canPayOnline: boolean }
  | { goal: 'all done' }

export type ToolCall = { name: string; args: Record<string, unknown> }

export type Situation = {
  chat: Chat
  address: AddressParts // what we read in the new message
  isPincodeServed: boolean
  city: string
  codAmount: number
  now: number
  quietMs: number // since the last message in the chat
}

export type ToolResult =
  | { kind: 'planned'; draft: Draft | null; problem?: string }
  | { kind: 'approved'; write: Write; draft: Draft | null }
  | { kind: 'refused'; problem: string }

// The AI proposes, this function approves. It is the only way to a write.
export function runTool({ name, args }: ToolCall, situation: Situation): ToolResult {
  const { chat, codAmount } = situation
  // The TMS would book a parcel that is already on its way back to the seller.
  if (chat.outcome === 'returned') return refuse('The parcel is already going back to the seller. Only the desk can help now.')

  switch (name) {
    case 'propose_visit':
      return proposeVisit(args, situation)
    case 'propose_address':
      return proposeAddress(situation)
    case 'propose_online_payment':
      if (codAmount === 0) return refuse('Nothing is left to pay.')
      return { kind: 'planned', draft: { ...keepVisit(chat.draft), fix: 'prepaid' } }
    case 'propose_cancel':
      return { kind: 'planned', draft: { fix: 'return' } }
    case 'drop_plan':
      return { kind: 'planned', draft: null }
    case 'confirm':
      return confirm(situation)
    default:
      return refuse(`There is no tool called ${name}.`)
  }
}

function proposeVisit({ date, slot }: Record<string, unknown>, { chat, now }: Situation): ToolResult {
  const hasAddress = chat.draft?.fix === 'address' && Object.values(chat.draft.address ?? {}).some(Boolean)
  // A day in the middle of fixing the address is good to know, but the address comes first.
  // Moving a booked visit to another day keeps its time of day.
  const known = chat.draft ? keepVisit(chat.draft) : { ...chat.visit }
  const draft: Draft = { ...known, fix: hasAddress ? 'address' : 'visit' }

  if (typeof date === 'string') {
    const problem = isDate(date) ? checkDay(now, date) : 'not a date'
    if (problem !== 'ok') return refuse(`${date} is not possible: ${problem}. Open days: ${findOpenDays(now).join(', ')}.`)
    draft.date = date
  }
  if (slot === 'morning' || slot === 'afternoon' || slot === 'evening') {
    const openSlots = draft.date ? findOpenSlots(now, draft.date) : [slot]
    if (!openSlots.includes(slot)) return refuse(`The ${slot} of ${draft.date} is over. Still open: ${openSlots.join(', ')}.`)
    draft.slot = slot
  }
  return { kind: 'planned', draft }
}

function proposeAddress({ chat, address, isPincodeServed }: Situation): ToolResult {
  const visit = keepVisit(chat.draft)
  // Another pincode is another place, so the old street and landmark must not end up there.
  if (!isPincodeServed) {
    return { kind: 'planned', draft: { ...visit, fix: 'address', address: {} }, problem: 'We do not deliver to that pincode. Ask for a whole new address.' }
  }

  const known = chat.draft?.address ?? {}
  const updated: AddressParts = {
    line1: address.line1 ?? known.line1,
    landmark: address.landmark ?? known.landmark,
    pincode: address.pincode ?? known.pincode,
  }
  return { kind: 'planned', draft: { ...visit, fix: 'address', address: updated } }
}

function confirm({ chat, city, now, quietMs }: Situation): ToolResult {
  const { draft } = chat
  if (!draft) return refuse('There is no plan to confirm. Propose one first.')
  const isComplete = findQuestion(draft, now).goal === 'ask yes'
  if (!isComplete) return refuse('The plan is not complete, or its time has passed.')
  // A yes only counts for the plan they were looking at, and a yes a day later may be about something else.
  if (!draft.isShown || quietMs > MAX_QUIET_MS) return refuse('They have not seen this exact plan yet. Show it and ask.')

  const isAlreadyBooked = !draft.date && hasVisitAhead(chat, now)
  const needsVisit = (draft.fix === 'address' || draft.fix === 'prepaid') && !isAlreadyBooked
  const next: Draft | null = needsVisit ? { ...keepVisit(draft), fix: 'visit' } : null
  return { kind: 'approved', write: toWrite(draft, city), draft: next }
}

function hasVisitAhead({ visit }: Chat, now: number) {
  return visit !== null && findQuestion({ fix: 'visit', ...visit }, now).goal === 'ask yes'
}

export function findQuestion(draft: Draft, now: number): OpenQuestion {
  if (draft.fix === 'address') {
    const missing = findMissingParts(draft.address ?? {})
    if (missing.length > 0) return { goal: 'ask address', missing }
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

// The day and slot stay when the fix changes, so "new address, and come on Monday" keeps the Monday.
function keepVisit(draft: Draft | null) {
  return { date: draft?.date, slot: draft?.slot, address: draft?.fix === 'address' ? draft.address : undefined }
}

// Gemini sometimes proposes the plan again when the customer says yes to it.
export function isSamePlan(a: Draft | null, b: Draft | null) {
  const list = (draft: Draft | null) => {
    const { line1, landmark, pincode } = draft?.address ?? {}
    return JSON.stringify([draft?.fix, draft?.date, draft?.slot, line1, landmark, pincode])
  }
  return list(a) === list(b)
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

function isDate(text: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text))
}

function refuse(problem: string): ToolResult {
  return { kind: 'refused', problem }
}
