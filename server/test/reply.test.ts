import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Decision } from '../src/agent/decide.ts'
import type { AskLlm, Question } from '../src/agent/gemini.ts'
import { hidePrivate } from '../src/agent/privacy.ts'
import { writeReply } from '../src/agent/reply.ts'

const askYes: Decision = {
  draft: null, failedTries: 0,
  say: { goal: 'ask yes', draft: { fix: 'visit', date: '2026-12-28', slot: 'morning' } },
}
const booked: Decision = {
  draft: null, failedTries: 0, say: { goal: 'all done' },
  write: { action: 'reattempt', body: { date: '2026-12-28', slot: 'morning' } },
}

// Gives the drafts one by one, then goes silent. Remembers what it was asked.
function fakeLlm(...drafts: string[]) {
  const questions: Question[] = []
  const ask: AskLlm = async question => {
    questions.push(question)
    const reply = drafts.shift()
    return reply === undefined ? { kind: 'no answer' } : { kind: 'ok', text: JSON.stringify({ reply }) }
  }
  return { ask, questions }
}

test('hides the name, phone and UPI id', () => {
  assert.equal(hidePrivate('Rahul here, call 98765 43210 or rahul@okaxis', 'Rahul Sharma'), '[NAME] here, call [PHONE] or [EMAIL]')
  assert.equal(hidePrivate('राहुल बोल रहा हूँ', 'राहुल शर्मा'), '[NAME] बोल रहा हूँ')
})

test('never lets a message with an address through', () => {
  for (const message of ['House 14, Kamaraj Nagar, 411021', 'raj colony ke peeche', 'Sorry, 40002 hai', 'B-17 Green Park'])
    assert.equal(hidePrivate(message, 'Rahul'), '[ADDRESS]')
  assert.equal(hidePrivate('Main ghar pe nahi tha, 30 tarikh ko aana', 'Rahul'), 'Main ghar pe nahi tha, 30 tarikh ko aana')
})

test('our code fills in the date, not the LLM', async () => {
  const { ask } = fakeLlm('Theek hai! Kya hum [DAY], [SLOT] mein aa jayein?')
  assert.equal(await writeReply(ask, askYes, 'hinglish', 'parso subah'), 'Theek hai! Kya hum Monday, 28 December, subah mein aa jayein?')
})

test('a bad draft gets one more try', async () => {
  const { ask, questions } = fakeLlm('We come on 29 December!', 'Sure, shall we come on [DAY], [SLOT]?')
  assert.equal(await writeReply(ask, askYes, 'en', 'ok'), 'Sure, shall we come on Monday, 28 December, morning?')
  assert.equal(questions.length, 2)
})

test('after two bad drafts we use our own sentence, only in the language of the chat', async () => {
  const bad = [
    'You get a refund on [DAY], [SLOT]', // money
    'It is booked for [DAY], [SLOT]', // not booked yet
    'क्या हम [DAY], [SLOT] आ जाएँ?', // wrong letters
    'Shall we come on [DAY]?', // lost the slot
  ]
  for (const draft of bad) {
    const { ask } = fakeLlm(draft, draft)
    assert.equal(await writeReply(ask, askYes, 'en', 'ok'), 'Shall we come on Monday, 28 December, morning?', draft)
  }
})

test('still answers when the LLM is down', async () => {
  assert.equal(await writeReply(fakeLlm().ask, booked, 'ta', ''), 'முடிந்தது, உங்கள் பார்சல் டிசம்பர் 28, திங்கள், காலை பதிவு செய்யப்பட்டது.')
})

test('the LLM is never asked to talk about money', async () => {
  const { ask, questions } = fakeLlm('Sure, 50% off!')
  const reply = await writeReply(ask, { ...askYes, answerFirst: 'no money off' }, 'en', 'give me discount')
  assert.match(reply, /can't offer a refund.*Shall we come on Monday/)
  assert.equal(questions.length, 0)
})

test('the address is shown to the customer but not to the LLM', async () => {
  const address = { line1: 'House 14, Lake Road', landmark: 'SBI ATM', pincode: '411021' }
  const { ask, questions } = fakeLlm('Is this right? [ADDRESS]')
  const decision: Decision = { ...askYes, say: { goal: 'ask yes', draft: { fix: 'address', address } } }
  assert.match(await writeReply(ask, decision, 'en', '[ADDRESS]'), /House: House 14, Lake Road\nLandmark: SBI ATM\nPincode: 411021/)
  assert.doesNotMatch(JSON.stringify(questions), /Lake Road|411021/)
})
