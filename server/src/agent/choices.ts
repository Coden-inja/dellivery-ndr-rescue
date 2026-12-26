import type { StoredChat } from '../db.ts'
import { findQuestion, type OpenQuestion, type ToolCall } from './plan.ts'
import { nameDay, pickFirstQuestion } from './reply.ts'
import { CHOICE_NAMES, SLOT_NAMES } from './sentences.ts'

type Choice = { text: string; call: ToolCall }

const WISHES = [
  { name: 'reattempt', tool: 'propose_visit' },
  { name: 'address', tool: 'propose_address' },
  { name: 'pay online', tool: 'propose_online_payment' },
  { name: 'return', tool: 'propose_cancel' },
] as const

// The buttons under our last question. A tap sends its text like any other message,
// and because we made the text ourselves, we know which tool it means without the AI.
export function findChoices(chat: StoredChat, now: number): Choice[] {
  const { language, handledBy, outcome, draft } = chat
  if (handledBy === 'desk' || (outcome && !draft)) return []

  const question = findOpenQuestion(chat, now)
  switch (question.goal) {
    case 'ask day':
      return question.days.map(date => ({ text: nameDay(date, language), call: { name: 'propose_visit', args: { date } } }))
    case 'ask slot':
      return question.slots.map(slot => ({ text: SLOT_NAMES[slot][language], call: { name: 'propose_visit', args: { slot } } }))
    case 'ask yes':
      if (!draft?.isShown) return []
      return [
        { text: CHOICE_NAMES.yes[language], call: { name: 'confirm', args: {} } },
        { text: CHOICE_NAMES.no[language], call: { name: 'drop_plan', args: {} } },
      ]
    case 'ask what to do':
      return WISHES.filter(({ name }) => name !== 'pay online' || question.canPayOnline).map(({ name, tool }) => ({ text: CHOICE_NAMES[name][language], call: { name: tool, args: {} } }))
    default:
      return []
  }
}

export function findOpenQuestion({ draft, outcome, hasCustomerWritten, reasonCode, codAmount }: StoredChat, now: number): OpenQuestion {
  if (draft) return findQuestion(draft, now)
  if (outcome) return { goal: 'all done' }
  return pickFirstQuestion(hasCustomerWritten ? 'ANYTHING' : reasonCode, codAmount, now)
}
