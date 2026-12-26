import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAgent } from '../src/agent/agent.ts'
import { syncNdrs } from '../src/sync.ts'
import { createTmsClient } from '../src/tms/client.ts'
import { startFakeTms } from './fake-tms.ts'
import { createTestClock } from './helpers.ts'
import { createMemoryDb } from './memory-db.ts'

test('copies the old ones quietly, then starts a chat for each new one', async () => {
  const clock = createTestClock()
  const tms = await startFakeTms({ now: clock.now })
  const db = createMemoryDb(clock.now)
  const client = createTmsClient({ baseUrl: tms.url, apiKey: 'test', clock })
  const agent = createAgent({ db, clock, findAddress: async () => [], getTms: () => client, ask: async () => ({ kind: 'no answer' }) })
  const sync = () => syncNdrs({ db, tms: client, startChat: agent.startChat })

  for (let i = 0; i < 220; i++) tms.addNdr()
  await sync()
  assert.equal(db.chats.size, 0)

  const { awb } = tms.addNdr()
  tms.calls.length = 0
  await sync()
  assert.deepEqual([...db.chats.values()].map(chat => chat.awb), [awb])
  const pagesRead = tms.calls.filter(call => call.path.includes('page=')).length
  assert.equal(pagesRead, 3) // one to learn how many there are, the last one, and one with nothing new

  await sync()
  assert.equal(db.chats.size, 1)
  tms.stop()
})
