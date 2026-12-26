import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'
import type { AskLlm, Question } from '../src/agent/gemini.ts'
import { createGroq, rankGroqModels, toMessages } from '../src/agent/groq.ts'
import { withBackup } from '../src/agent/models.ts'

const question: Question = {
  instructions: 'help them',
  tools: [{ name: 'propose_visit' }],
  contents: [
    { role: 'user', parts: [{ text: 'come on 28' }] },
    { role: 'model', parts: [{ functionCall: { id: 'c1', name: 'propose_visit', args: { date: '2026-12-28' } } }] },
    { role: 'user', parts: [{ functionResponse: { id: 'c1', name: 'propose_visit', response: { ok: true } } }] },
  ],
}

afterEach(() => mock.restoreAll())

test('translates a chat with a tool call for Groq', () => {
  const messages = toMessages(question)
  assert.deepEqual(messages.map(message => message.role), ['system', 'user', 'assistant', 'tool'])
  assert.equal(messages[2]!.tool_calls![0]!.id, messages[3]!.tool_call_id)
})

test('translates a tool call from Groq back', async () => {
  const message = { content: null, tool_calls: [{ id: 'g1', function: { name: 'propose_visit', arguments: '{"slot":"evening"}' } }] }
  mock.method(globalThis, 'fetch', async () => Response.json({ choices: [{ message }] }))
  assert.deepEqual(await createGroq('key', undefined, async () => {})(question), {
    kind: 'ok', content: { role: 'model', parts: [{ functionCall: { id: 'g1', name: 'propose_visit', args: { slot: 'evening' } } }] },
  })
})

test('a retired Groq model is replaced and saved', async () => {
  const saved: string[] = []
  mock.method(globalThis, 'fetch', async (url: string, options: { body?: string }) => {
    if (url.endsWith('/models')) return Response.json({ data: [{ id: 'openai/gpt-oss-20b', context_window: 131_072 }] })
    if (options.body!.includes('gpt-oss-120b')) return Response.json({ error: { code: 'model_decommissioned' } }, { status: 400 })
    return Response.json({ choices: [{ message: { content: 'Hello' } }] })
  })
  const answer = await createGroq('key', undefined, async model => { saved.push(model) })(question)
  assert.equal(answer.kind, 'ok')
  assert.deepEqual(saved, ['openai/gpt-oss-20b'])
})

test('ranks the Groq chat models and skips the others', () => {
  const ids = ['whisper-large-v3', 'openai/gpt-oss-safeguard-20b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b', 'openai/gpt-oss-120b']
  const models = ids.map(id => ({ id, context_window: id.startsWith('whisper') ? 448 : 131_072 }))
  assert.deepEqual(rankGroqModels(models), ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'])
})

test('asks Groq only when Gemini has no answer', async () => {
  const asked: string[] = []
  const fake = (name: string, works: boolean): AskLlm => async () => {
    asked.push(name)
    return works ? { kind: 'ok', content: { role: 'model', parts: [{ text: name }] } } : { kind: 'no answer' }
  }
  await withBackup(fake('gemini', true), fake('groq', true))(question)
  await withBackup(fake('gemini', false), fake('groq', true))(question)
  assert.deepEqual(asked, ['gemini', 'gemini', 'groq'])
})
