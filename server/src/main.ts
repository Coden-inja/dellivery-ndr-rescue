import { createAgent } from './agent/agent.ts'
import { createGemini } from './agent/gemini.ts'
import { createApp } from './app.ts'
import { realClock } from './clock.ts'
import { connect, createDb } from './db.ts'
import { createTmsClient, type TmsClient } from './tms/client.ts'
import { finishWrites } from './unfinished.ts'

const FINISH_WRITES_EVERY_MS = 60_000

const db = createDb(connect(readSetting('DATABASE_URL')))
const savedModel = await db.getModel().catch(() => undefined)
const ask = createGemini(readSetting('GEMINI_API_KEY'), savedModel, db.saveModel)
const getTms = createTmsClients(readSetting('TMS_BASE_URL'), readSetting('TMS_API_KEY'))
const agent = createAgent({ db, ask, getTms, clock: realClock })

const app = createApp({ agent, hasEvalEndpoints: process.env.EVAL_ENDPOINTS === 'on' })
const port = process.env.PORT ?? 3000
app.listen(port, () => console.log(`Listening on ${port}`))

await finishWritesForever()

async function finishWritesForever() {
  while (true) {
    await finishWrites({ db, getTms, clock: realClock }).catch(error => console.warn(`Could not finish writes: ${error}`))
    await realClock.sleep(FINISH_WRITES_EVERY_MS)
  }
}

// One client per account, because each key has its own 30 calls a minute.
function createTmsClients(baseUrl: string, ourKey: string) {
  const clients = new Map<string, TmsClient>()
  return (tmsKey: string | null) => {
    const apiKey = tmsKey ?? ourKey
    const client = clients.get(apiKey) ?? createTmsClient({ baseUrl, apiKey, clock: realClock })
    clients.set(apiKey, client)
    return client
  }
}

function readSetting(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is missing. See .env.example`)
  return value
}
