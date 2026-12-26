import { loadAddressModel } from './address-model.ts'
import { createAgent } from './agent/agent.ts'
import { createGemini } from './agent/gemini.ts'
import { createGroq } from './agent/groq.ts'
import { withBackup } from './agent/models.ts'
import { createApp } from './app.ts'
import { realClock } from './clock.ts'
import { connect, createDb } from './db.ts'
import { createTmsClient, type TmsClient } from './tms/client.ts'
import { createDeskDb } from './desk-db.ts'
import { createLogin } from './login.ts'
import { remindSilentCustomers } from './reminders.ts'
import { syncNdrs } from './sync.ts'
import { finishWrites } from './unfinished.ts'

const MINUTE_MS = 60_000

const pool = connect(readSetting('DATABASE_URL'))
const db = createDb(pool)
const [geminiModel, groqModel] = await Promise.all([readModel('gemini'), readModel('groq')])
const gemini = createGemini(readSetting('GEMINI_API_KEY'), geminiModel, model => db.saveModel('gemini', model))
const groq = createGroq(readSetting('GROQ_API_KEY'), groqModel, model => db.saveModel('groq', model))
const ask = withBackup(gemini, groq)
const getTms = createTmsClients(readSetting('TMS_BASE_URL'), readSetting('TMS_API_KEY'))
const agent = createAgent({ db, ask, findAddress: await loadAddressModel(), getTms, clock: realClock })

const parts = {
  agent,
  db,
  deskDb: createDeskDb(pool),
  login: createLogin(readSetting('DESK_PASSWORD'), Date.now),
  tms: getTms(null),
  clock: realClock,
}
const app = createApp(parts, process.env.EVAL_ENDPOINTS === 'on')
const port = process.env.PORT ?? 3000
app.listen(port, () => console.log(`Listening on ${port}`))

repeat('Finishing writes', 1 * MINUTE_MS, () => finishWrites({ db, getTms, clock: realClock }))
repeat('Reading new failed deliveries', 5 * MINUTE_MS, () => syncNdrs({ db, tms: getTms(null), startChat: agent.startChat }))
repeat('Reminding silent customers', 10 * MINUTE_MS, () => remindSilentCustomers({ db, clock: realClock }))

// Waits for the job to end before it counts the minutes, so a slow one never overlaps itself.
async function repeat(name: string, pauseMs: number, job: () => Promise<void>) {
  while (true) {
    await job().catch(error => console.warn(`${name} failed: ${error}`))
    await realClock.sleep(pauseMs)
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

// The server can start without the database. It then uses the model in the code.
function readModel(provider: 'gemini' | 'groq') {
  return db.getModel(provider).catch(() => undefined)
}

function readSetting(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is missing. See .env.example`)
  return value
}
