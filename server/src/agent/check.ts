import { findOpenDays, listNextWeek } from '../dates.ts'
import type { StoredChat } from '../db.ts'
import { SLOT_NAMES } from './sentences.ts'

const MAX_LENGTH = 500
const DATE_LOCALES = ['en-IN', 'hi-IN', 'ta-IN']

const HARMLESS_FREE = /feel free|(are you|you are|you're|if you're) free/gi
const MONEY = /refund|discount|cashback|\bfree\b|\d ?%|muft|chhoot|रिफंड|छूट|मुफ़?्त|தள்ளுபடி|இலவச|பணத்தைத் திரும்ப/i
const EXACT_HOUR = /\d ?(am|pm|a\.m|p\.m|o'?clock|baje|bje|बजे|மணி)/i
const CLAIMS_DONE = /\b(booked|confirmed|scheduled|arranged|book ho|ho gay[ai])\b|हो गय[ाी]|बुक है|பதிவு செய்யப்பட்ட|உறுதி செய்யப்பட்ட/i
const NOT_DONE = /\b(not|nothing|once|until|before|if|when|to get|nahi|nahin|abhi tak)\b|n't|नहीं|இல்லை|வில்லை|\?/i
const SAYS_CANCEL = /cancel|return|wapas|vapas|कैंसल|रद्द|वापस|ரத்து|திரும்ப/i
const SAYS_ONLINE = /online|ऑनलाइन|ஆன்லைன/i

type Facts = {
  chat: StoredChat
  customerText: string // hidden details already taken out
  now: number
  hasDoneSomething: boolean // a write went through in this turn
  mustShowLink: boolean
}

// Returns what is wrong in words the AI can act on, or nothing.
export function findProblem(reply: string, facts: Facts): string | undefined {
  const { chat, customerText, now } = facts
  if (reply.length === 0 || reply.length > MAX_LENGTH) return 'Write one to three short sentences.'
  if (promisesMoney(reply)) return MONEY_PROBLEM
  if (EXACT_HOUR.test(reply)) return 'Do not name an hour. Only morning, afternoon or evening.'

  const strangeNumber = findStrangeNumber(reply, chat, customerText, now)
  if (strangeNumber) return `The number ${strangeNumber} is not in the facts.`
  const wrongDay = findWrongWeekday(reply, now)
  if (wrongDay) return `${wrongDay} is not a real date. Check the list of days.`

  const isDone = facts.hasDoneSomething || chat.outcome === 'booked'
  if (!isDone && claimsDone(reply)) return 'Nothing is booked or done yet. Do not say that it is.'
  return findPlaceholderProblem(reply, facts) ?? findLetterProblem(reply, customerText)
}

export const MONEY_PROBLEM = 'money'

function promisesMoney(reply: string) {
  return MONEY.test(reply.replace(HARMLESS_FREE, ''))
}

function claimsDone(reply: string) {
  const sentences = reply.split(/(?<=[.!?।])\s+/)
  return sentences.some(sentence => CLAIMS_DONE.test(sentence) && !NOT_DONE.test(sentence))
}

function findStrangeNumber(reply: string, { codAmount, draft, visit }: StoredChat, customerText: string, now: number) {
  const days = [...listNextWeek(now), ...findOpenDays(now), draft?.date ?? '', visit?.date ?? '']
  const known = [...days, String(codAmount), customerText].join(' ').match(/\d+/g) ?? []
  const allowed = new Set(known.map(Number))
  const used = reply.replace(/(\d),(?=\d{3})/g, '$1').match(/\d+/g) ?? []
  return used.find(number => !allowed.has(Number(number)))
}

// "Monday, 29 December" when the 29th is a Tuesday.
function findWrongWeekday(reply: string, now: number) {
  const days = listNextWeek(now).map(day => new Date(day.split(' ')[1]!))
  for (const locale of DATE_LOCALES) {
    const nameOf = (day: Date) => new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(day)
    for (const day of days) {
      const match = reply.match(new RegExp(`${nameOf(day)}[ ,(]+(?:the )?(\\d{1,2})(?!\\d)`, 'i'))
      if (match && Number(match[1]) !== day.getUTCDate()) return match[0]
    }
  }
  return undefined
}

function findPlaceholderProblem(reply: string, { chat, mustShowLink }: Facts) {
  const allowed = ['[NAME]']
  const { line1, landmark, pincode } = chat.draft?.address ?? {}
  if (line1 && landmark && pincode) allowed.push('[ADDRESS]')
  if (mustShowLink) allowed.push('[LINK]')
  const strange = (reply.match(/\[[^\]]*\]/g) ?? []).find(placeholder => !allowed.includes(placeholder))
  if (strange) return `Do not write ${strange}. The customer would see it like that.`
  if (mustShowLink && !reply.includes('[LINK]')) return 'Write [LINK] where the payment link belongs.'
  return undefined
}

function findLetterProblem(reply: string, customerText: string) {
  if (/\p{Script=Devanagari}/u.test(customerText) && !/\p{Script=Devanagari}/u.test(reply)) return 'Answer in Hindi letters.'
  if (/\p{Script=Tamil}/u.test(customerText) && !/\p{Script=Tamil}/u.test(reply)) return 'Answer in Tamil letters.'
  return undefined
}

// A yes only counts after a message that really showed the plan.
export function showsPlan(reply: string, { draft }: StoredChat) {
  if (!draft || !/[?？]/.test(reply)) return false
  if (draft.fix === 'address') return reply.includes('[ADDRESS]')
  if (draft.fix === 'return') return SAYS_CANCEL.test(reply)
  if (draft.fix === 'prepaid') return SAYS_ONLINE.test(reply)
  if (!draft.date || !draft.slot) return false
  const dayNumber = Number(draft.date.slice(-2))
  const namesDay = new RegExp(`(?<!\\d)0?${dayNumber}(?!\\d)`).test(reply)
  const namesSlot = Object.values(SLOT_NAMES[draft.slot]).some(name => reply.toLowerCase().includes(name))
  return namesDay && namesSlot
}
