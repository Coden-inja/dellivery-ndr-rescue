import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { loadAddressModel } from '../src/address-model.ts'
import { createAgent } from '../src/agent/agent.ts'
import { createGemini } from '../src/agent/gemini.ts'
import { createGroq } from '../src/agent/groq.ts'
import { withBackup } from '../src/agent/models.ts'
import { isStop } from '../src/agent/stop.ts'
import { remindSilentCustomers } from '../src/reminders.ts'
import { createTmsClient } from '../src/tms/client.ts'
import { startFakeTms } from '../test/fake-tms.ts'
import { createTestClock } from '../test/helpers.ts'
import { createMemoryDb } from '../test/memory-db.ts'
import { findMistake, type Gold } from './judge.ts'
import { watchLlmCalls } from './llm-calls.ts'
import { writeReport } from './report.ts'

// Plays the 300 chats of the pilot pack with the real LLM. The TMS and the database are not real.
//
//   npm run eval -- 20    plays 20 chats that need the LLM, and all that don't
//   npm run eval          plays everything that is left
//   npm run eval -- messy plays the 20 chats in messy-chats.jsonl, three times each
//
// Finished chats are kept in eval-results.jsonl, so we can stop when the free quota is empty
// and go on later. Delete the file to start over.

type Sample = { conversation_id: string; reason_code: string; language: string; customer_turns: string[]; gold: Gold }

const isMessy = process.argv[2] === 'messy'
const CHATS = new URL(isMessy ? './messy-chats.jsonl' : '../../pilot-pack/pack/sample_conversations.jsonl', import.meta.url)
const RESULTS = new URL(isMessy ? './messy-results.jsonl' : './eval-results.jsonl', import.meta.url)
const FOUR_HOURS_MS = 4 * 60 * 60 * 1000

const readLines = (file: URL) => readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line))
const samples: Sample[] = readLines(CHATS)
const finished = new Set(existsSync(RESULTS) ? readLines(RESULTS).flatMap(result => result.ids) : [])
const limit = isMessy ? Infinity : Number(process.argv[2] ?? Infinity)

const llmCalls = watchLlmCalls()
const findAddress = await loadAddressModel()
const noSave = async () => {}
const askRealLlm = withBackup(
  createGemini(process.env.GEMINI_API_KEY!, undefined, noSave),
  createGroq(process.env.GROQ_API_KEY!, undefined, noSave),
)

let played = 0
for (const group of isMessy ? repeatEachChat() : groupSameChats()) {
  const sample = group[0]!
  if (finished.has(sample.conversation_id)) continue
  const needsLlm = sample.customer_turns.length > 0 && !isStop(sample.customer_turns[0]!)
  if (needsLlm && ++played > limit) continue

  const result = await play(sample)
  if (result === 'out of quota') {
    console.log('Gemini and Groq both have no answer. Run it again later, it goes on from here.')
    break
  }
  const ids = group.map(same => same.conversation_id)
  appendFileSync(RESULTS, JSON.stringify({ ids, language: sample.language, expected: sample.gold.action, ...result }) + '\n')
  console.log(result.mistake ? 'WRONG' : 'ok   ', ids[0], sample.language, sample.gold.action, result.mistake ?? '')
}

console.log(writeReport(readLines(RESULTS)))

// Many of the 300 are word for word the same. We play those once and count them all.
function groupSameChats() {
  const groups = Map.groupBy(samples, ({ reason_code, language, customer_turns }) => JSON.stringify([reason_code, language, customer_turns]))
  return [...groups.values()]
}

// The AI can get a chat right once and wrong the next time.
function repeatEachChat() {
  return [1, 2, 3].flatMap(round => samples.map(sample => [{ ...sample, conversation_id: `${sample.conversation_id}-${round}` }]))
}

async function play({ reason_code, language, customer_turns, gold }: Sample) {
  // A Monday, so none of the next three days is a Sunday.
  const clock = createTestClock()
  const today = new Date(clock.now()).toISOString().slice(0, 10)
  const tms = await startFakeTms({ now: clock.now })
  const db = createMemoryDb(clock.now)
  const client = createTmsClient({ baseUrl: tms.url, apiKey: 'test', clock })
  let isOutOfQuota = false
  const agent = createAgent({
    db, clock, findAddress,
    getTms: () => client,
    ask: async question => {
      const answer = await askRealLlm(question)
      if (answer.kind === 'no answer') isOutOfQuota = true
      return answer
    },
  })

  const { awb } = tms.addNdr({ reason_code, language: language === 'hi' || language === 'ta' ? language : null })
  const { id } = (await agent.startChat(awb, null))!
  llmCalls.reset()

  for (const text of customer_turns) await agent.handleMessage(id, text)
  if (gold.action === 'opt_out') await agent.handleMessage(id, 'hello?')
  if (gold.action === 'no_reply') {
    for (let wait = 1; wait <= 2; wait++) {
      await clock.sleep(FOUR_HOURS_MS + 1)
      await remindSilentCustomers({ db, clock })
    }
  }
  tms.stop()
  if (isOutOfQuota) return 'out of quota'

  const replies = db.messages.filter(message => message.sender === 'agent').slice(1).map(message => message.text)
  const writes = db.writes.filter(row => row.state === 'done').map(row => row.saved.write)
  const { needsDesk } = db.chats.get(id)!
  return { mistake: findMistake(gold, { writes, replies, needsDesk, customerText: customer_turns[0] ?? '' }, today), needsDesk, writes, replies, calls: llmCalls.get() }
}
