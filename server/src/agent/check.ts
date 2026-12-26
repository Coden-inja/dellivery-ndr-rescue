import { findOpenDays, listNextWeek } from '../dates.ts'
import type { StoredChat } from '../db.ts'
import { isPlainYes, LANGUAGE_NAMES, readLanguage, type Language } from './language.ts'
import { SLOT_NAMES } from './sentences.ts'

const MAX_LENGTH = 500
const DATE_LOCALES = ['en-IN', 'hi-IN', 'ta-IN']

const HARMLESS_FREE = /feel free|(are you|you are|you're|if you're) free/gi
const MONEY = /refund|discount|cashback|\bfree\b|\d ?%|muft|chhoot|रिफंड|छूट|मुफ़?्त|தள்ளுபடி|இலவச|பணத்தைத் திரும்ப/i
const EXACT_HOUR = /\d ?(am|pm|a\.m|p\.m|o'?clock|baje|bje|बजे|மணி)/i
const CLAIMS_DONE = /\b(booked|confirmed|scheduled|arranged|book ho|ho gay[ai])\b|हो गय[ाी]|बुक है|பதிவு செய்யப்பட்ட|உறுதி செய்யப்பட்ட/i
const CLAIMS_CANCELLED = /\bcancelled\b|\bcanceled\b|cancel (ho gay|kar di)|रद्द (हो गय|कर दि)|कैंसल (हो गय|कर दि)|ரத்து செய்யப்பட்ட|ரத்து செய்துவிட்ட/i
const NOT_DONE = /\b(not|nothing|once|until|before|if|when|to get|nahi|nahin|abhi tak)\b|n't|नहीं|இல்லை|வில்லை|\?/i
const UNKNOWN_LETTERS = /[^\p{Script=Latin}\p{Script=Devanagari}\p{Script=Tamil}\p{Script=Common}\p{Script=Inherited}]/u
const INDIAN_LETTERS = /[\p{Script=Devanagari}\p{Script=Tamil}]/u
const SAYS_CANCEL = /cancel|return|wapas|vapas|कैंसल|रद्द|वापस|ரத்து|திரும்ப/i
const SAYS_ONLINE = /online|ऑनलाइन|ஆன்லைன/i

type Facts = {
  chat: StoredChat
  customerText: string // hidden details already taken out
  customerLanguage: Language | undefined // of the newest message, when it is clear
  now: number
  hasDoneSomething: boolean // a write went through in this turn
  mustShowLink: boolean
  mustShowPlan: boolean // the plan is new and complete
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
  if (!isDone && claims(CLAIMS_DONE, reply)) return 'Nothing is booked or done yet. Do not say that it is.'
  const isCancelled = facts.hasDoneSomething || chat.outcome === 'returned'
  if (!isCancelled && claims(CLAIMS_CANCELLED, reply)) return 'Nothing is cancelled yet. Do not say that it is.'
  if (forgotOnlinePayment(reply, facts)) return 'There is no plan for online payment yet. If they want it, call propose_online_payment now. If not, leave it out.'
  if (facts.mustShowPlan && !showsPlan(reply, chat)) return 'The plan is complete. Show all of it and ask for a yes, as a question.'
  return findPlaceholderProblem(reply, facts)
}

// Apart from the rest: worth a second try, but a good answer in the wrong language still beats no answer.
export function findWrongLanguage(reply: string, { customerText, customerLanguage }: Pick<Facts, 'customerText' | 'customerLanguage'>) {
  return findLanguageProblem(reply, customerLanguage) ?? findLettersProblem(reply, customerText)
}

export const MONEY_PROBLEM = 'money'

function promisesMoney(reply: string) {
  return MONEY.test(reply.replace(HARMLESS_FREE, ''))
}

function claims(pattern: RegExp, reply: string) {
  const sentences = reply.split(/(?<=[.!?।])\s+/)
  return sentences.some(sentence => pattern.test(sentence) && !NOT_DONE.test(sentence))
}

// "Yes, you can pay online. Which day?" sounds right, but their next yes would change nothing.
function forgotOnlinePayment(reply: string, { chat, customerText }: Facts) {
  const isNothingPlanned = !chat.draft && !chat.outcome && chat.codAmount > 0
  return isNothingPlanned && SAYS_ONLINE.test(customerText) && SAYS_ONLINE.test(reply)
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

// After a chat in Hindi, "kya hua?" got an answer in Hindi letters. The AI knows the language, we only compare the letters.
function findLettersProblem(reply: string, customerText: string) {
  const typed = customerText.replace(/\[[^\]]*\]/g, '') // our own [ADDRESS ...] is not their writing
  const typedOnlyEnglishLetters = /[a-z]/i.test(typed) && !INDIAN_LETTERS.test(typed)
  if (!typedOnlyEnglishLetters || !INDIAN_LETTERS.test(reply)) return undefined
  if (isPlainYes(typed)) return undefined // everybody types "ok"
  return 'Do not use Hindi or Tamil letters, because they did not. If their words are Hindi, write Hinglish. If their words are Tamil, write Tamil in English letters. If their words are English, write English.'
}

function findLanguageProblem(reply: string, wanted: Language | undefined) {
  // Gemini once wrote half a Tamil reply in Malayalam letters.
  if (UNKNOWN_LETTERS.test(reply)) return `Answer in ${LANGUAGE_NAMES[wanted ?? 'en']}. Use no other letters.`
  const used = readLanguage(reply)
  return wanted && used && used !== wanted ? `Answer in ${LANGUAGE_NAMES[wanted]}.` : undefined
}

export function offersDays(reply: string, now: number) {
  const numbers: string[] = reply.match(/\d+/g) ?? []
  const offered = findOpenDays(now).filter(day => numbers.includes(String(Number(day.slice(-2)))))
  return offered.length > 1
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
