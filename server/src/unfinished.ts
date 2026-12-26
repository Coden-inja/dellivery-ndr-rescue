import { writeDone } from './agent/reply.ts'
import type { Clock } from './clock.ts'
import { checkDay, findOpenSlots } from './dates.ts'
import type { Db } from './db.ts'
import type { TmsClient } from './tms/client.ts'
import type { Write } from './tms/types.ts'
import { sendSavedWrite } from './tms/writes.ts'

type Parts = {
  db: Pick<Db, 'getPendingWrites' | 'setWriteState' | 'getChat' | 'addMessage' | 'isStopped'>
  getTms: (tmsKey: string | null) => TmsClient
  clock: Clock
}

// Picks up writes that never got an answer, because we crashed or the TMS was down.
// They go out with the key they had, so one that did arrive is not done twice.
export async function finishWrites({ db, getTms, clock }: Parts) {
  for (const { saved, chatId, tmsKey } of await db.getPendingWrites()) {
    try {
      // The TMS would happily book this morning at 9 PM.
      if (!isStillPossible(saved.write, clock.now())) {
        await db.setWriteState(saved, 'rejected')
        continue
      }
      const result = await sendSavedWrite(getTms(tmsKey), db.setWriteState, saved)
      await tellCustomer(chatId, saved.write, result.payment_link)
    } catch (error) {
      console.warn(`Write for ${saved.awb} is still not finished: ${error}`)
    }
  }

  async function tellCustomer(chatId: string, write: Write, paymentLink: string | null) {
    const chat = (await db.getChat(chatId))!
    const isSilenced = chat.outcome === 'stopped' || (chat.tmsKey === null && (await db.isStopped(chat.phone)))
    if (isSilenced) return
    await db.addMessage(chatId, 'agent', writeDone(write, chat, chat.language, clock.now(), paymentLink))
  }
}

export function isStillPossible(write: Write, now: number) {
  if (write.action !== 'reattempt') return true
  const { date, slot } = write.body
  return checkDay(now, date) === 'ok' && findOpenSlots(now, date).includes(slot)
}
