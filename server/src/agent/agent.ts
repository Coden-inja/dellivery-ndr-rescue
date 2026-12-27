import type { FindAddress } from '../address-model.ts'
import { hasAddressSign, readMessage } from '../address.ts'
import type { Clock } from '../clock.ts'
import type { Db, Message, StoredChat } from '../db.ts'
import type { TmsClient } from '../tms/client.ts'
import { TmsRejected, TmsUnavailable } from '../tms/http.ts'
import type { Ndr, Write } from '../tms/types.ts'
import { prepareWrite, sendSavedWrite, type SavedWrite } from '../tms/writes.ts'
import { findChoices, findOpenQuestion } from './choices.ts'
import type { AskLlm } from './gemini.ts'
import { isPlainYes, readLanguage, type Language } from './language.ts'
import { findQuestion, runTool, type Draft, type ToolCall } from './plan.ts'
import { describeAddress, hideAddress, toContents } from './privacy.ts'
import { writeDone, writeOpening, writeQuestion } from './reply.ts'
import { SENTENCES } from './sentences.ts'
import { isStop } from './stop.ts'
import { talk } from './talk.ts'

type AgentParts = {
  db: Pick<Db, 'openChat' | 'getChat' | 'getRecentMessages' | 'addMessage' | 'saveTurn' | 'stopChat' | 'allowChat' | 'isStopped' | 'setWriteState' | 'findWaitingKey' | 'markForDesk'>
  ask: AskLlm
  findAddress: FindAddress
  getTms: (tmsKey: string | null) => TmsClient
  clock: Clock
}

export function createAgent({ db, ask, findAddress, getTms, clock }: AgentParts) {
  const lastTurns = new Map<string, Promise<unknown>>()

  async function startChat(awb: string, tmsKey: string | null) {
    const ndr = await getTms(tmsKey).getNdr(awb)
    if (!ndr) return undefined
    if (tmsKey === null && (await hasOptedOut(ndr))) return undefined

    const language = readTmsLanguage(ndr.customer.preferred_language)
    const { id, isNew } = await db.openChat(ndr, tmsKey, language)
    if (!isNew) return { id, messages: [] }
    const opening = writeOpening(ndr, language, clock.now())
    await db.addMessage(id, 'agent', opening)
    return { id, messages: [opening] }
  }

  // The TMS also knows about people who said no somewhere else, on a call for example.
  async function hasOptedOut({ awb, customer }: Ndr) {
    if (await db.isStopped(customer.phone)) return true
    const { opted_out } = await getTms(null).getShipment(awb)
    return opted_out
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
    return SENTENCES.stopped[readLanguage(text) ?? chat.language]
  }

  async function answer(chat: StoredChat, text: string) {
    const startedAt = clock.now()
    const history = await db.getRecentMessages(chat.id)
    // Saved before anything else, so the desk sees it even when the rest fails.
    await db.addMessage(chat.id, 'customer', text)

    const tapped = findTappedCall(chat, text, startedAt)
    const { reply, steps } = tapped ? await answerTap(chat, tapped) : await answerWithAi(chat, text, history)
    logTurn({ chat: chat.id, steps, ms: clock.now() - startedAt })
    return reply
  }

  function findTappedCall(chat: StoredChat, text: string, now: number) {
    const choices = findChoices(chat, now)
    const tapped = choices.find(choice => choice.text === text.trim())
    if (tapped) return tapped.call
    const yes = choices.find(choice => choice.call.name === 'confirm')
    // "Yes cancel it" is a plain yes only when cancelling is the plan.
    const answer = chat.draft?.fix === 'return' ? text.replace(/cancel/i, '') : text
    return isPlainYes(answer) ? yes?.call : undefined
  }

  async function answerTap(chat: StoredChat, call: ToolCall) {
    const steps = ['tap', call.name]
    const now = clock.now()
    const result = runTool(call, {
      chat, now, quietMs: getQuietMs(chat, now), address: {}, isPincodeServed: true, city: chat.address.city, codAmount: chat.codAmount,
    })
    if (result.kind === 'approved') {
      const sent = await carryOut(chat, result.write, result.draft)
      if (sent.kind !== 'done') return { reply: writeTrouble(sent.kind, chat.language), steps }
      if (result.draft) await saveDraft(chat, { ...result.draft, isShown: true })
      return { reply: writeDone(result.write, result, chat.language, now, sent.paymentLink), steps }
    }
    const draft = result.kind === 'planned' ? result.draft : chat.draft
    await saveDraft(chat, draft && { ...draft, isShown: true })
    const question = draft ? findQuestion(draft, now) : findOpenQuestion({ ...chat, draft, hasCustomerWritten: true }, now)
    return { reply: writeQuestion(question, chat.language), steps }
  }

  async function answerWithAi(before: StoredChat, text: string, history: Message[]) {
    const customerLanguage = readLanguage(text)
    const chat = { ...before, language: customerLanguage ?? before.language }
    const now = clock.now()
    const isAsking = isAskingForAddress(before)
    const marked = isAsking || hasAddressSign(text) ? await findAddress(text) : []
    const address = readMessage(text, marked)
    const isPincodeServed = await isServed(chat, address.pincode)
    const result = await talk(ask, {
      chat, now, address, customerLanguage, isAskingForAddress: isAsking,
      history: await toContents(history, chat.customerName, findAddress),
      message: hideAddress(text, marked, describeAddress(address, isPincodeServed, chat.language), chat.customerName),
      isPincodeServed,
      quietMs: getQuietMs(chat, now),
      carryOut: (write, next) => carryOut(chat, write, next),
    })
    const { steps } = result
    if (result.kind === 'no answer') {
      await db.markForDesk(chat.id)
      return { reply: SENTENCES.handToDesk[chat.language], steps: [...steps, result.kind] }
    }
    if (result.kind !== 'reply') return { reply: writeTrouble(result.kind, chat.language), steps: [...steps, result.kind] }

    const language = readLanguage(result.text) ?? chat.language
    await db.saveTurn(chat.id, { draft: result.draft, language, needsDesk: result.needsDesk })
    return { reply: result.text, steps }
  }

  const saveDraft = (chat: StoredChat, draft: Draft | null, saved?: SavedWrite) =>
    db.saveTurn(chat.id, { draft, language: chat.language, needsDesk: false }, saved)

  // The plan and its write are saved together before the TMS hears of it, so a crash loses neither.
  async function carryOut(chat: StoredChat, write: Write, next: Draft | null) {
    // "Haan" again while the TMS is still silent: the old key, or it could book the same visit twice.
    const waitingKey = await db.findWaitingKey(chat.id, write)
    if (waitingKey) {
      await saveDraft(chat, next)
      return sendFix(chat, { key: waitingKey, awb: chat.awb, write })
    }
    const saved = prepareWrite(chat.awb, write)
    await saveDraft(chat, next, saved)
    return sendFix(chat, saved)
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

function isAskingForAddress({ draft, outcome, reasonCode }: StoredChat) {
  const isFirstQuestion = !draft && !outcome && reasonCode === 'ADDRESS_ISSUE'
  return isFirstQuestion || draft?.fix === 'address'
}

const getQuietMs = (chat: StoredChat, now: number) => (chat.lastMessageAt ? now - chat.lastMessageAt.getTime() : 0)

function writeTrouble(kind: 'refused' | 'unknown', language: Language) {
  return SENTENCES[kind === 'refused' ? 'handToDesk' : 'noted'][language]
}

// One line per message in the server log. Never what the customer wrote.
function logTurn(turn: { chat: string; steps: string[]; ms: number }) {
  console.log(`turn ${JSON.stringify(turn)}`)
}

function readTmsLanguage(language: string | null): Language {
  return language === 'hi' || language === 'ta' ? language : 'en'
}
