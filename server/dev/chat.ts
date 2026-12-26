import { createInterface } from 'node:readline/promises'
import { loadAddressModel } from '../src/address-model.ts'
import { createAgent } from '../src/agent/agent.ts'
import { createGemini } from '../src/agent/gemini.ts'
import { createGroq } from '../src/agent/groq.ts'
import { withBackup } from '../src/agent/models.ts'
import { realClock } from '../src/clock.ts'
import { createTmsClient } from '../src/tms/client.ts'
import { startFakeTms } from '../test/fake-tms.ts'
import { createMemoryDb } from '../test/memory-db.ts'

// Talk to the agent in the terminal. The LLM is real, the TMS and the database are not.
// npm run chat -- ADDRESS_ISSUE hi

const [reason = 'CUSTOMER_NOT_REACHABLE', language = null] = process.argv.slice(2)
const tms = await startFakeTms()
const { awb } = tms.addNdr({ reason_code: reason, language })
const client = createTmsClient({ baseUrl: tms.url, apiKey: 'test', clock: realClock })
const gemini = createGemini(process.env.GEMINI_API_KEY!, undefined, async () => {})
const ask = withBackup(gemini, createGroq(process.env.GROQ_API_KEY!, undefined, async () => {}))
const agent = createAgent({ db: createMemoryDb(Date.now), ask, findAddress: await loadAddressModel(), getTms: () => client, clock: realClock })

const chat = await agent.startChat(awb, null)
console.log(`\nAgent: ${chat!.messages[0]}`)

const terminal = createInterface({ input: process.stdin, output: process.stdout, prompt: '\nYou: ' })
terminal.prompt()
for await (const line of terminal) {
  const reply = await agent.handleMessage(chat!.id, line)
  const { status, next_attempt, opted_out } = tms.getParcel(awb)
  console.log(`\nAgent: ${reply ?? '(silent)'}`)
  console.log(`       TMS: ${JSON.stringify({ status, next_attempt, opted_out })}`)
  terminal.prompt()
}
tms.stop()
