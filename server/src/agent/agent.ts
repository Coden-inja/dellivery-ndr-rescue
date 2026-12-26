import { looksLikeAddress, readAddress, type AddressParts } from '../address.ts'
import type { Clock } from '../clock.ts'
import type { Db, StoredChat } from '../db.ts'
import type { TmsClient } from '../tms/client.ts'
import { TmsRejected, TmsUnavailable } from '../tms/http.ts'
import { prepareWrite, sendSavedWrite, type SavedWrite } from '../tms/writes.ts'
import { findChoices } from './choices.ts'
import { decide } from './decide.ts'
import type { AskLlm } from './gemini.ts'
import { hidePrivate } from './privacy.ts'
import { guessLanguage, readYesOrNo } from './quick.ts'
import { writeOpening, writeReply } from './reply.ts'
import { SENTENCES } from './sentences.ts'
import { isStop } from './stop.ts'
import { understand, type Language, type Understanding } from './understand.ts'

type AgentParts = {
  db: Pick<Db, 'openChat' | 'getChat' | 'addMessage' | 'saveTurn' | 'stopChat' | 'allowChat' | 'isStopped' | 'setWriteState' | 'markForDesk'>
  ask: AskLlm
  getTms: (tmsKey: string | null) => TmsClient
  clock: Clock
}

export function createAgent({ db, ask, getTms, clock }: AgentParts) {
  const lastTurns = new Map<string, Promise<unknown>>()

  async function startChat(awb: string, tmsKey: string | null) {
    const ndr = await getTms(tmsKey).getNdr(awb)
    if (!ndr) return undefined
    if (tmsKey === null && (await db.isStopped(ndr.customer.phone))) return undefined

    const language = readTmsLanguage(ndr.customer.preferred_language)
    const { id, isNew } = await db.openChat(ndr, tmsKey, language)
    if (!isNew) return { id, messages: [] }
    const opening = writeOpening(ndr, language, clock.now())
    await db.addMessage(id, 'agent', opening)
    return { id, messages: [opening] }
  }

  const handleMessage = (chatId: string, text: string) => waitForTurn(chatId, () => takeTurn(chatId, text))

  // Goes through the same line as the customer's messages, so a STOP that arrives
  // while the desk is typing still wins.
  const sendFromDesk = (chatId: string, text: string) =>
    waitForTurn(chatId, async () => {
      const chat = (await db.getChat(chatId))!
      if (await isSilenced(chat)) return 'stopped'
      if (chat.handledBy !== 'desk') return 'agent is talking'
      await db.addMessage(chatId, 'desk', text)
      return 'sent'
    })

  // One at a time per chat. Two quick "haan"s must not both see the same draft.
  function waitForTurn<Result>(chatId: string, work: () => Promise<Result>): Promise<Result> {
    const previous = lastTurns.get(chatId) ?? Promise.resolve()
    const turn = previous.catch(() => {}).then(work)
    lastTurns.set(chatId, turn)
    const forget = () => {
      if (lastTurns.get(chatId) === turn) lastTurns.delete(chatId)
    }
    turn.then(forget, forget)
    return turn
  }

  // Returns undefined when we must stay silent.
  async function takeTurn(chatId: string, text: string) {
    const chat = await db.getChat(chatId)
    if (!chat) throw new Error(`No chat ${chatId}`)

    const wasSilenced = await isSilenced(chat)
    const wantsBack = /^\s*start\s*$/i.test(text)
    if (wasSilenced && !wantsBack) {
      await db.addMessage(chat.id, 'customer', text)
      return undefined
    }

    const reply = await findReply(chat, text, wasSilenced)
    if (reply) await db.addMessage(chat.id, 'agent', reply)
    return reply
  }

  async function isSilenced(chat: StoredChat) {
    return chat.outcome === 'stopped' || (chat.tmsKey === null && (await db.isStopped(chat.phone)))
  }

  async function findReply(chat: StoredChat, text: string, isComingBack: boolean) {
    if (isComingBack) {
      await db.allowChat(chat, text)
      return SENTENCES.welcomeBack[chat.language]
    }
    if (isStop(text)) return stop(chat, text)
    if (chat.handledBy === 'desk') {
      await db.addMessage(chat.id, 'customer', text)
      return undefined
    }
    return answer(chat, text)
  }

  async function stop(chat: StoredChat, text: string) {
    const saved = prepareWrite(chat.awb, { action: 'opt-out', body: {} })
    await db.stopChat(chat, text, saved)
    await sendFix(chat, saved)
    return SENTENCES.stopped[chat.language]
  }

  async function answer(chat: StoredChat, text: string) {
    const masked = hidePrivate(text, chat.customerName)
    const said = await readMessage(chat, text, masked)
    if (!said) {
      const { draft, failedTries, language } = chat
      await db.saveTurn(chat.id, text, { draft, failedTries, language, needsDesk: true })
      return SENTENCES.handToDesk[language]
    }

    const address: AddressParts = said.intent === 'address' ? readAddress(text) : {}
    const decision = decide(chat, {
      said,
      address,
      isPincodeServed: await isServed(chat, address.pincode),
      city: chat.address.city,
      now: clock.now(),
      quietMs: chat.lastMessageAt ? clock.now() - chat.lastMessageAt.getTime() : 0,
    })
    const { draft, failedTries, write, say } = decision
    const saved = write && prepareWrite(chat.awb, write)
    const needsDesk = say.goal === 'hand to desk'
    await db.saveTurn(chat.id, text, { draft, failedTries, language: said.language, needsDesk }, saved)

    const sent = saved ? await sendFix(chat, saved) : undefined
    if (sent?.kind === 'refused') return SENTENCES.handToDesk[said.language]
    if (sent?.kind === 'unknown') return SENTENCES.noted[said.language]
    return writeReply(ask, decision, said.language, masked, sent?.paymentLink)
  }

  async function readMessage(chat: StoredChat, text: string, masked: string): Promise<Understanding | undefined> {
    const tapped = findChoices(chat, clock.now()).find(choice => choice.text === text.trim())
    if (tapped) return { ...tapped.means, language: chat.language }

    const language = guessLanguage(text, chat.language)
    const yesOrNo = readYesOrNo(text)
    if (yesOrNo) return { intent: yesOrNo, day: 'none', slot: 'none', language }
    if (looksLikeAddress(text)) return { intent: 'address', day: 'none', slot: 'none', language }
    return understand(ask, masked)
  }

  async function isServed(chat: StoredChat, pincode?: string) {
    if (!pincode) return true
    try {
      return await getTms(chat.tmsKey).servesPincode(pincode)
    } catch (error) {
      // The TMS checks again when we save the address, so a missed check here is safe.
      if (error instanceof TmsUnavailable) return true
      throw error
    }
  }

  async function sendFix(chat: StoredChat, saved: SavedWrite) {
    try {
      const result = await sendSavedWrite(getTms(chat.tmsKey), db.setWriteState, saved)
      return { kind: 'done', paymentLink: result.payment_link } as const
    } catch (error) {
      const isRefused = error instanceof TmsRejected
      if (!isRefused && !(error instanceof TmsUnavailable)) throw error
      await db.markForDesk(chat.id)
      return { kind: isRefused ? 'refused' : 'unknown' } as const
    }
  }

  return { startChat, handleMessage, sendFromDesk }
}

function readTmsLanguage(language: string | null): Language {
  return language === 'hi' || language === 'ta' ? language : 'en'
}
