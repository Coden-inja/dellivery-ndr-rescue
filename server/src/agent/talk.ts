import type { AddressParts } from '../address.ts'
import type { StoredChat } from '../db.ts'
import type { Write } from '../tms/types.ts'
import { findProblem, findWrongLanguage, MONEY_PROBLEM, showsPlan } from './check.ts'
import { findOpenQuestion } from './choices.ts'
import type { AskLlm, Content, Part } from './gemini.ts'
import { buildInstructions, describePlan } from './instructions.ts'
import { startsWithYes, type Language } from './language.ts'
import { findQuestion, isSamePlan, runTool, type Draft, type ToolCall } from './plan.ts'
import { fillIn, showAddress, writeNoMoneyOff, writeQuestion } from './reply.ts'
import { SENTENCES } from './sentences.ts'
import { TOOLS } from './tools.ts'

const MAX_CALLS = 5

export type WriteAnswer = { kind: 'done'; paymentLink: string | null } | { kind: 'refused' | 'unknown' }

type ToolAnswer = { ok: boolean; problem?: string; plan?: string; done?: string; link?: string; note?: string }

export type Turn = {
  chat: StoredChat
  history: Content[]
  message: string // private details already hidden
  customerLanguage: Language | undefined
  address: AddressParts
  isPincodeServed: boolean
  isAskingForAddress: boolean
  now: number
  quietMs: number
  carryOut: (write: Write, next: Draft | null) => Promise<WriteAnswer>
}

export type Talk =
  | { kind: 'reply'; text: string; draft: Draft | null; needsDesk: boolean; steps: string[] }
  | { kind: 'no answer' | 'refused' | 'unknown'; steps: string[] }

// One turn of the conversation. Gemini either calls tools, and gets their answers back, or writes the reply.
export async function talk(ask: AskLlm, turn: Turn): Promise<Talk> {
  const { now } = turn
  let { chat } = turn
  let needsDesk = false
  let paymentLink: string | null = null
  let hasDoneSomething = false
  let hasNewPlan = false
  let wasCorrected = false
  const steps: string[] = [] // for the log
  const said = { customerText: turn.message, customerLanguage: turn.customerLanguage }
  const contents: Content[] = [...turn.history, { role: 'user', parts: [{ text: turn.message }] }]

  // The AI once accepted a pincode we don't serve and never said so. The booking then failed at the last yes.
  if (turn.isAskingForAddress && turn.address.pincode) {
    steps.push('pincode')
    await runAndDescribe({ name: 'propose_address', args: {} })
    if (!turn.isPincodeServed) return finishWithOurWords(SENTENCES.pincodeNotServed[chat.language])
    return finishWithOurWords(writeQuestion(findOpenQuestion(chat, now), chat.language))
  }

  for (let call = 1; call <= MAX_CALLS; call++) {
    const answer = await ask({ instructions: buildInstructions(chat, now), contents, tools: TOOLS })
    if (answer.kind === 'no answer') return { kind: 'no answer', steps }
    contents.push(answer.content)

    const toolCalls = answer.content.parts.flatMap(part => part.functionCall ?? [])
    if (toolCalls.length > 0) {
      const responses: Part[] = []
      let isApproved = true
      for (const { id, name, args = {} } of toolCalls) {
        steps.push(name)
        const result = await runAndDescribe({ name, args })
        if (result === 'refused' || result === 'unknown') return { kind: result, steps }
        if (name === 'confirm' || !result.ok || result.problem) isApproved = false
        responses.push({ functionResponse: { id, name, response: result } })
      }
      if (isApproved && hasNewPlan && needsOurQuestion() && isPlanComplete()) return finishWithOurWords(writeQuestion(findOpenQuestion(chat, now), chat.language))
      const message = String(toolCalls.at(-1)!.args?.message ?? '').trim()
      if (isApproved && !findReplyProblem(message) && !findWrongLanguage(message, said)) return finish(message)
      contents.push({ role: 'user', parts: responses })
      continue
    }

    const reply = answer.content.parts.map(part => part.text ?? '').join('').trim()
    const worthOneMoreTry = wasCorrected ? undefined : (findWrongLanguage(reply, said) ?? findMissedYes())
    const problem = findReplyProblem(reply) ?? worthOneMoreTry
    if (!problem) return finish(reply)

    steps.push(`problem: ${problem}`)
    if (problem === MONEY_PROBLEM) return finishWithOurWords(writeNoMoneyOff(findOpenQuestion(chat, now), chat.language))
    if (wasCorrected) break
    wasCorrected = true
    contents.push({ role: 'user', parts: [{ text: `(Our system did not send this. ${problem} Write the message again.)` }] })
  }
  return finishWithOurWords(writeQuestion(findOpenQuestion(chat, now), chat.language))

  // The AI can't see the address. And after "can I pay online?" it asks for the day,
  // so their yes would not be about the payment.
  function needsOurQuestion() {
    return chat.draft?.fix === 'address' || chat.draft?.fix === 'prepaid'
  }

  function isPlanComplete() {
    return chat.draft !== null && findQuestion(chat.draft, now).goal === 'ask yes'
  }

  function findReplyProblem(reply: string) {
    // Without this, a customer says yes to something they never saw, and nothing happens.
    const mustShowPlan = hasNewPlan && isPlanComplete()
    return findProblem(reply, { chat, ...said, now, hasDoneSomething, mustShowLink: paymentLink !== null, mustShowPlan })
  }

  // "Yes cancel it", and the AI writes "we will cancel it" without doing it. A "yes, but" passes the second time.
  function findMissedYes() {
    const mayBeYes = chat.draft?.isShown && startsWithYes(turn.message)
    return mayBeYes ? 'Nothing is done yet. If they said yes to the plan, call confirm now. If not, answer them.' : undefined
  }

  async function runAndDescribe(call: ToolCall): Promise<ToolAnswer | 'refused' | 'unknown'> {
    if (call.name === 'call_desk') {
      needsDesk = true
      return { ok: true, note: 'A colleague will read the chat and reply here.' }
    }
    const { address, isPincodeServed, quietMs } = turn
    const result = runTool(call, { chat, address, isPincodeServed, quietMs, now, city: chat.address.city, codAmount: chat.codAmount })
    if (result.kind === 'refused') return { ok: false, problem: result.problem, plan: describePlan(chat.draft, now) }
    if (result.kind === 'planned') {
      // A changed plan has to be shown again before a yes counts.
      const isShown = isSamePlan(chat.draft, result.draft) && chat.draft?.isShown
      chat = { ...chat, draft: result.draft && { ...result.draft, isShown } }
      hasNewPlan = !isShown
      const problem = isShown ? 'They have already seen this plan.' : result.problem
      return { ok: true, problem, plan: describePlan(chat.draft, now) }
    }

    const sent = await turn.carryOut(result.write, result.draft)
    if (sent.kind !== 'done') return sent.kind
    hasDoneSomething = true
    hasNewPlan = false
    paymentLink = sent.paymentLink
    const visit = result.write.action === 'reattempt' ? result.write.body : chat.visit
    chat = { ...chat, draft: result.draft, visit }
    return { ok: true, done: result.write.action, link: paymentLink ? 'write [LINK] in your message' : undefined, plan: describePlan(chat.draft, now) }
  }

  function finish(reply: string): Talk {
    const { address } = chat.draft ?? {}
    const facts: Record<string, string> = {
      NAME: chat.customerName.split(' ')[0]!,
      ADDRESS: address ? `${showAddress(address)}\n` : '',
      LINK: paymentLink ?? '',
    }
    const draft = chat.draft && { ...chat.draft, isShown: showsPlan(reply, chat) }
    return { kind: 'reply', text: fillIn(reply, facts).trim(), draft, needsDesk, steps }
  }

  // Our own question always shows the plan when there is one.
  function finishWithOurWords(text: string): Talk {
    const isDone = hasDoneSomething && !chat.draft
    steps.push('our words')
    return { kind: 'reply', text: isDone ? writeQuestion({ goal: 'all done' }, chat.language) : text, draft: chat.draft && { ...chat.draft, isShown: true }, needsDesk, steps }
  }
}
