import { findOpenQuestion } from './agent/choices.ts'
import { writeReminder } from './agent/reply.ts'
import type { Clock } from './clock.ts'
import { isDaytime } from './dates.ts'
import type { Db } from './db.ts'

const HOURS_TO_WAIT = 4
const HOUR_MS = 60 * 60 * 1000

type Parts = {
  db: Pick<Db, 'getSilentChats' | 'getChat' | 'addMessage' | 'markForDesk' | 'isStopped'>
  clock: Clock
}

// A customer who doesn't answer gets one reminder. If that stays silent too, a person should call.
export async function remindSilentCustomers({ db, clock }: Parts) {
  if (!isDaytime(clock.now())) return

  const silentSince = new Date(clock.now() - HOURS_TO_WAIT * HOUR_MS)
  for (const { id, unanswered } of await db.getSilentChats(silentSince)) {
    if (unanswered > 1) {
      await db.markForDesk(id)
      continue
    }
    const chat = (await db.getChat(id))!
    if (await db.isStopped(chat.phone)) continue
    await db.addMessage(id, 'agent', writeReminder(chat.brand, findOpenQuestion(chat, clock.now()), chat.language))
  }
}
