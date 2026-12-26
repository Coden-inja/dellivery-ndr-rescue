import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'
import { createGemini, rankModels } from '../src/agent/gemini.ts'
import { isStop } from '../src/agent/stop.ts'
import { readUnderstanding } from '../src/agent/understand.ts'

const question = { instructions: 'sort it', message: 'kal subah', schema: {} }

afterEach(() => mock.restoreAll())

const ours = 'gemini-3.5-flash-lite'

// Answers the model list, then says which models were asked.
function fakeGoogle(models: string[], ourStatus = 200) {
  const asked: string[] = []
  let listCalls = 0
  mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.includes('/models?')) {
      listCalls++
      return Response.json({ models: models.map(name => ({ name: `models/${name}` })) })
    }
    const model = url.match(/models\/(.+):generateContent/)![1]!
    asked.push(model)
    if (model === ours && ourStatus !== 200) return new Response('no', { status: ourStatus })
    return Response.json({ candidates: [{ content: { parts: [{ text: '{}' }] } }] })
  })
  return { asked, countListCalls: () => listCalls }
}

function createTestGemini(savedModel?: string) {
  const saved: string[] = []
  const ask = createGemini('key', savedModel, async model => {
    saved.push(model)
  })
  return { ask, saved }
}

test('puts the newest lite model first and skips the slow and special ones', () => {
  const names = ['gemini-3.8-flash-lite', 'gemini-3.10-flash-lite', 'gemini-4-flash-lite', 'gemini-5-flash', 'gemini-4-flash-lite-image', 'gemini-flash-lite-latest']
  assert.deepEqual(rankModels(names), ['gemini-4-flash-lite', 'gemini-3.10-flash-lite', 'gemini-3.8-flash-lite'])
})

test('does not ask for the model list while our model works', async () => {
  const google = fakeGoogle([])
  await createTestGemini().ask(question)
  assert.deepEqual(google.asked, [ours])
  assert.equal(google.countListCalls(), 0)
})

test('starts with the model we saved last time', async () => {
  const google = fakeGoogle([])
  await createTestGemini('gemini-4-flash-lite').ask(question)
  assert.deepEqual(google.asked, ['gemini-4-flash-lite'])
})

test('a retired model is replaced by the newest one, and we save that', async () => {
  const google = fakeGoogle(['gemini-3.1-flash-lite', 'gemini-4-flash-lite'], 404)
  const { ask, saved } = createTestGemini()
  await ask(question)
  await ask(question)
  assert.deepEqual(google.asked, [ours, 'gemini-4-flash-lite', 'gemini-4-flash-lite'])
  assert.deepEqual(saved, ['gemini-4-flash-lite'])
  assert.equal(google.countListCalls(), 1)
})

test('a busy model is skipped once but not replaced', async () => {
  const google = fakeGoogle(['gemini-3.1-flash-lite'], 429)
  const { ask, saved } = createTestGemini()
  assert.equal((await ask(question)).kind, 'ok')
  await ask(question)
  assert.deepEqual(google.asked, [ours, 'gemini-3.1-flash-lite', ours, 'gemini-3.1-flash-lite'])
  assert.deepEqual(saved, [])
})

test('does not try other models when Google cannot be reached', async () => {
  const request = mock.method(globalThis, 'fetch', async () => {
    throw new Error('no internet')
  })
  assert.equal((await createTestGemini().ask(question)).kind, 'no answer')
  assert.equal(request.mock.callCount(), 1)
})

test('refuses an answer with a word we did not offer', () => {
  const good = { intent: 'reattempt', day: 'tomorrow', slot: 'morning', language: 'hinglish' }
  assert.deepEqual(readUnderstanding(JSON.stringify(good)), good)
  assert.equal(readUnderstanding(JSON.stringify({ ...good, slot: 'night' })), undefined)
  assert.equal(readUnderstanding('Sure! Here is'), undefined)
})

test('STOP needs clear words', () => {
  const clear = ['STOP', 'stop.', 'band karo', 'stop bhejna band karo', "don't message me", 'stop sending me messages', 'message mat karo', 'मैसेज मत भेजो', 'நிறுத்துங்கள்']
  for (const message of clear) assert.equal(isStop(message), true, message)
})

test('an angry or ordinary message is not a STOP', () => {
  const others = ['Pagal ho kya, baar baar message kyun', 'You people are useless idiots, stop wasting my time', 'तुम लोग बेकार हो, परेशान मत करो।', 'Sorry phone band tha. kal dopahar ko bhej do', 'order band karo', 'meet me at the bus stop']
  for (const message of others) assert.equal(isStop(message), false, message)
})
