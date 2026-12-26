import type { DayWord } from '../dates.ts'
import type { StoredChat } from '../db.ts'
import { findQuestion } from './decide.ts'
import { nameDay, pickFirstQuestion } from './reply.ts'
import { CHOICE_NAMES, SLOT_NAMES } from './sentences.ts'
import type { Understanding } from './understand.ts'

type Choice = { text: string; means: Pick<Understanding, 'intent' | 'day' | 'slot'> }

// The buttons under our last question. A tap sends its text like any other message,
// and because we made the text ourselves, we know what it means without the LLM.
export function findChoices(chat: StoredChat, now: number): Choice[] {
  const { language, draft } = chat
  if (chat.handledBy === 'desk' || chat.outcome) return []

  const say = draft
    ? findQuestion(draft, now)
    : pickFirstQuestion(chat.hasCustomerWritten ? 'ANYTHING' : chat.reasonCode, now)

  switch (say.goal) {
    case 'ask day':
      return say.days.map(date => ({
        text: nameDay(date, language),
        means: { intent: 'reattempt', day: weekdayOf(date), slot: 'none' },
      }))
    case 'ask slot':
      return say.slots.map(slot => ({
        text: SLOT_NAMES[slot][language],
        means: { intent: 'reattempt', day: 'none', slot },
      }))
    case 'ask yes':
      return (['yes', 'no'] as const).map(intent => ({
        text: CHOICE_NAMES[intent][language],
        means: { intent, day: 'none', slot: 'none' },
      }))
    case 'ask what to do':
      return (['reattempt', 'address', 'pay online', 'return'] as const).map(intent => ({
        text: CHOICE_NAMES[intent][language],
        means: { intent, day: 'none', slot: 'none' },
      }))
    default:
      return []
  }
}

function weekdayOf(date: string) {
  const name = new Intl.DateTimeFormat('en', { weekday: 'long', timeZone: 'UTC' }).format(new Date(date))
  return name.toLowerCase() as DayWord
}
