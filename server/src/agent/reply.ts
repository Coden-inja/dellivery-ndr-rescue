import type { AddressParts } from '../address.ts'
import { findOpenDays } from '../dates.ts'
import type { Ndr, Slot, Write } from '../tms/types.ts'
import { findQuestion, type Chat, type Draft, type OpenQuestion } from './plan.ts'
import { ADDRESS_PART_NAMES, SENTENCES, SLOT_NAMES, type SentenceName } from './sentences.ts'
import type { Language } from './language.ts'

// The fixed sentences: for the first message, for button taps, and for when the AI fails.

const DATE_LOCALES = { en: 'en-IN', hinglish: 'en-IN', hi: 'hi-IN', ta: 'ta-IN' }

type Facts = Record<string, string>

export function writeOpening(ndr: Ndr, language: Language, now: number) {
  const question = pickFirstQuestion(ndr.reason_code, ndr.cod_amount, now)
  const names: SentenceName[] = ['hello', ...(ndr.reason_code === 'ADDRESS_ISSUE' ? (['addressNotFound'] as const) : []), ...pickQuestion(question)]
  const facts = collectFacts(question, language)
  const firstName = ndr.customer.name.split(' ')[0]!
  return fillIn(joinSentences(names, language), { ...facts, NAME: firstName, BRAND: ndr.brand })
}

export function writeQuestion(question: OpenQuestion, language: Language) {
  return fillIn(joinSentences(pickQuestion(question), language), collectFacts(question, language))
}

export function writeReminder(brand: string, question: OpenQuestion, language: Language) {
  return `${fillIn(SENTENCES.reminder[language], { BRAND: brand })} ${writeQuestion(question, language)}`
}

export function writeNoMoneyOff(question: OpenQuestion, language: Language) {
  return `${SENTENCES.noMoneyOff[language]} ${writeQuestion(question, language)}`
}

// After a write went through: say what is done, and ask for what is left.
export function writeDone(write: Write, chat: Pick<Chat, 'draft'>, language: Language, now: number, paymentLink: string | null) {
  const facts: Facts = { LINK: paymentLink ?? '' }
  if (write.action === 'reattempt') {
    facts.DAY = nameDay(write.body.date, language)
    facts.SLOT = SLOT_NAMES[write.body.slot][language]
  }
  const done = fillIn(SENTENCES[DONE[write.action]][language], facts)
  return chat.draft ? `${done} ${writeQuestion(findQuestion(chat.draft, now), language)}` : done
}

const DONE: Record<Write['action'], SentenceName> = {
  reattempt: 'booked',
  address: 'addressSaved',
  'payment-mode': 'paymentLink',
  rto: 'returned',
  'opt-out': 'stopped',
}

export function pickFirstQuestion(reasonCode: string, codAmount: number, now: number): OpenQuestion {
  switch (reasonCode) {
    case 'ADDRESS_ISSUE':
      return { goal: 'ask address', missing: ['line1', 'landmark', 'pincode'] }
    case 'CUSTOMER_NOT_REACHABLE':
    case 'FUTURE_DELIVERY_REQUESTED':
      return { goal: 'ask day', days: findOpenDays(now) }
    default:
      return { goal: 'ask what to do', canPayOnline: codAmount > 0 }
  }
}

function pickQuestion(question: OpenQuestion): SentenceName[] {
  switch (question.goal) {
    case 'ask day':
      if (question.problem === 'sunday') return ['noSunday', 'askDay']
      return question.problem ? ['dayNotPossible', 'askDay'] : ['askDay']
    case 'ask slot':
      return ['askSlot']
    case 'ask address':
      return ['askAddress']
    case 'ask yes':
      return [CONFIRM[question.draft.fix]]
    case 'ask what to do':
      return [question.canPayOnline ? 'askWhatToDo' : 'askWhatToDoPaid']
    case 'all done':
      return ['allDone']
  }
}

const CONFIRM: Record<Draft['fix'], SentenceName> = {
  visit: 'confirmVisit',
  address: 'confirmAddress',
  prepaid: 'confirmPrepaid',
  return: 'confirmReturn',
}

function collectFacts(question: OpenQuestion, language: Language): Facts {
  switch (question.goal) {
    case 'ask day':
      return { DAYS: question.days.map(day => nameDay(day, language)).join(' / ') }
    case 'ask slot':
      return { DAY: nameDay(question.date, language), SLOTS: nameSlots(question.slots, language) }
    case 'ask address':
      return { MISSING: question.missing.map(part => ADDRESS_PART_NAMES[part][language]).join(', ') }
    case 'ask yes':
      return collectPlan(question.draft, language)
    default:
      return {}
  }
}

function collectPlan({ date, slot, address }: Draft, language: Language): Facts {
  return {
    DAY: date ? nameDay(date, language) : '',
    SLOT: slot ? SLOT_NAMES[slot][language] : '',
    ADDRESS: address ? showAddress(address) : '',
  }
}

export function nameDay(date: string, language: Language) {
  const format = new Intl.DateTimeFormat(DATE_LOCALES[language], {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC', numberingSystem: 'latn',
  })
  return format.format(new Date(date))
}

function nameSlots(slots: Slot[], language: Language) {
  return slots.map(slot => SLOT_NAMES[slot][language]).join(' / ')
}

// One part per line with a label, so a value in the wrong place is easy to spot.
export function showAddress({ line1, landmark, pincode }: AddressParts) {
  return `\nHouse: ${line1}\nLandmark: ${landmark}\nPincode: ${pincode}`
}

function joinSentences(names: SentenceName[], language: Language) {
  return names.map(name => SENTENCES[name][language]).join(' ')
}

export function fillIn(text: string, facts: Facts) {
  return text.replace(/\[([A-Z]+)\]/g, (placeholder, name: string) => facts[name] ?? placeholder)
}
