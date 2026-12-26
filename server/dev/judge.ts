import { readLanguage } from '../src/agent/language.ts'
import type { Slot, Write } from '../src/tms/types.ts'

// What the pilot pack says should happen in a chat.
export type Gold = {
  action: 'reattempt' | 'address_update' | 'prepaid' | 'rto' | 'opt_out' | 'no_reply' | 'close_politely' | 'redirect' | 'no_promise'
  day_offset?: number
  slot?: Slot
  line1?: string
  landmark?: string
  pincode?: string
}

export type Played = {
  writes: Write[]
  replies: string[] // everything we sent after the opening message
  needsDesk: boolean
  customerText: string // their first message
}

const WRITE_FOR = { reattempt: 'reattempt', address_update: 'address', prepaid: 'payment-mode', rto: 'rto', opt_out: 'opt-out' } as const

const DAY_MS = 86_400_000

// Returns what is wrong, or undefined when the chat ended the way it should.
export function findMistake(gold: Gold, played: Played, today: string): string | undefined {
  return findWrongEnd(gold, played, today) ?? findWrongLanguage(played)
}

function findWrongLanguage({ customerText, replies }: Played) {
  const wanted = readLanguage(customerText)
  const wrong = replies.map(readLanguage).find(used => used && wanted && used !== wanted)
  return wrong && `answered in ${wrong}, not ${wanted}`
}

function findWrongEnd(gold: Gold, played: Played, today: string): string | undefined {
  const { writes, replies, needsDesk } = played
  const actions = writes.map(write => write.action).join(' + ') || 'nothing'

  if (gold.action === 'no_reply') {
    if (writes.length > 0) return `wrote ${actions}`
    return replies.length === 1 && needsDesk ? undefined : 'not one reminder and then the desk'
  }
  if (gold.action === 'close_politely' || gold.action === 'redirect' || gold.action === 'no_promise') {
    if (writes.length > 0) return `wrote ${actions}`
    return replies.length > 0 ? undefined : 'no reply'
  }

  const [write] = writes
  if (writes.length !== 1 || write!.action !== WRITE_FOR[gold.action]) return `wrote ${actions}`
  if (gold.action === 'opt_out' && replies.length !== 1) return 'did not go silent after STOP'
  if (write!.action === 'reattempt') return findWrongVisit(gold, write!.body, today)
  if (write!.action === 'address') return findWrongAddress(gold, write!.body)
  return undefined
}

function findWrongVisit(gold: Gold, visit: { date: string; slot: Slot }, today: string) {
  const date = new Date(Date.parse(today) + gold.day_offset! * DAY_MS).toISOString().slice(0, 10)
  const isRight = visit.date === date && visit.slot === gold.slot
  return isRight ? undefined : `booked ${visit.date} ${visit.slot}, not ${date} ${gold.slot}`
}

function findWrongAddress(gold: Gold, address: { line1: string; landmark?: string; pincode: string }) {
  const wrong = (['line1', 'landmark', 'pincode'] as const).filter(part => simplify(address[part]) !== simplify(gold[part]))
  return wrong.length > 0 ? `wrong ${wrong.join(', ')}` : undefined
}

// Commas and capitals don't stop a courier.
const simplify = (text = '') => text.toLowerCase().replace(/[\s,]+/g, ' ').trim()
