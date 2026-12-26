import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { createTmsClient } from '../src/tms/client.ts'
import { TmsRejected, TmsUnavailable } from '../src/tms/http.ts'
import { createLimiter } from '../src/tms/limiter.ts'
import type { Write } from '../src/tms/types.ts'
import { sendSavedWrite, submitWrite } from '../src/tms/writes.ts'
import { startFakeTms } from './fake-tms.ts'
import { createMemoryStore, createTestClock } from './helpers.ts'

const tuesday: Write = { action: 'reattempt', body: { date: '2026-12-29', slot: 'morning' } }

let clock: ReturnType<typeof createTestClock>
let tms: Awaited<ReturnType<typeof startFakeTms>>
let store: ReturnType<typeof createMemoryStore>
const createClient = () => createTmsClient({ baseUrl: tms.url, apiKey: 'test', clock })
const hasCode = (code: string) => (error: TmsRejected) => error.code === code

beforeEach(async () => {
  clock = createTestClock()
  tms = await startFakeTms({ now: clock.now, perMinute: 30 })
  store = createMemoryStore()
})
afterEach(() => tms.stop())

test('keeps trying through 500s and books once', async () => {
  const { awb } = tms.addNdr()
  tms.trouble.push('500', '500')
  await submitWrite(createClient(), store, awb, tuesday)
  assert.equal(tms.countBookings(awb), 1)
  assert.deepEqual(store.getStates(), ['done'])
})

for (const trouble of ['lose-answer', 'half-answer'] as const) {
  test(`books once when the TMS saves it but we get a ${trouble}`, async () => {
    const { awb } = tms.addNdr()
    tms.trouble.push(trouble)
    const result = await submitWrite(createClient(), store, awb, tuesday)
    assert.equal(result.status, 'REATTEMPT_SCHEDULED')
    assert.equal(tms.countBookings(awb), 1)
    assert.equal(new Set(tms.calls.map(c => c.key)).size, 1)
  })
}

test('books once when we crash after the save and pick it up on restart', async () => {
  const { awb } = tms.addNdr()
  tms.trouble.push(...Array(6).fill('lose-answer'))
  await assert.rejects(submitWrite(createClient(), store, awb, tuesday), TmsUnavailable)
  assert.deepEqual(store.getStates(), ['pending'])

  for (const saved of await store.getPending()) await sendSavedWrite(createClient(), store, saved)
  assert.equal(tms.countBookings(awb), 1)
  assert.deepEqual(store.getStates(), ['done'])
})

test('a customer who goes morning, evening, morning ends up on morning', async () => {
  const { awb } = tms.addNdr()
  for (const slot of ['morning', 'evening', 'morning'] as const)
    await submitWrite(createClient(), store, awb, { action: 'reattempt', body: { date: '2026-12-29', slot } })
  assert.equal(tms.getParcel(awb).next_attempt.slot, 'morning')
})

test('a clear no is not retried', async () => {
  const { awb } = tms.addNdr()
  const sunday: Write = { action: 'reattempt', body: { date: '2027-01-03', slot: 'morning' } }
  await assert.rejects(submitWrite(createClient(), store, awb, sunday), hasCode('BAD_DATE'))
  assert.equal(tms.calls.length, 1)
  assert.deepEqual(store.getStates(), ['rejected'])
})

test('a page that is not JSON still counts as a no', async () => {
  const { awb } = tms.addNdr()
  tms.trouble.push('blocked')
  await assert.rejects(createClient().getShipment(awb), hasCode('UNREADABLE'))
  assert.equal(tms.calls.length, 1)
})

test("spots another parcel's answer behind a reused key", async () => {
  const [a, b] = [tms.addNdr(), tms.addNdr()]
  await createClient().write(a.awb, tuesday, 'same-key')
  await assert.rejects(createClient().write(b.awb, tuesday, 'same-key'), hasCode('WRONG_PARCEL'))
})

test('never lets more than 30 calls into any minute', async () => {
  const limiter = createLimiter(clock)
  const times: number[] = []
  await Promise.all(Array.from({ length: 100 }, () => limiter.take('live').then(() => times.push(clock.now()))))
  for (const start of times) assert.ok(times.filter(t => t >= start && t < start + 60_000).length <= 30)
})

test('waits out a 429 when someone else used up the minute', async () => {
  const { awb } = tms.addNdr()
  const [greedy, unlucky] = [createClient(), createClient()]
  for (let i = 0; i < 30; i++) await greedy.getShipment(awb)
  assert.equal((await unlucky.getShipment(awb)).awb, awb)
  assert.equal(tms.calls.length, 32, 'one refused, one that worked')
})

test('a customer does not queue behind the sync', async () => {
  for (let i = 0; i < 1500; i++) tms.addNdr()
  const ours = createClient()
  const sync = ours.readOpenNdrs(async () => {})
  const awb = tms.addNdr().awb
  await ours.getShipment(awb)
  assert.ok(clock.elapsed() < 60_000)
  await sync
})

test('reads every open NDR even when some close halfway', async () => {
  const all = Array.from({ length: 230 }, () => tms.addNdr())
  const seen: string[] = []
  await createClient().readOpenNdrs(async page => {
    seen.push(...page.map(ndr => ndr.awb))
    const isFirstPageRead = seen.length <= 50
    if (isFirstPageRead) all.slice(0, 60).forEach(ndr => tms.closeNdr(ndr.awb))
  })
  const stillOpen = all.slice(60).map(n => n.awb)
  assert.deepEqual(stillOpen.filter(awb => !seen.includes(awb)), [])
  assert.equal(new Set(seen).size, seen.length)
})

test('a pincode that is not six digits never reaches the TMS', async () => {
  assert.equal(await createClient().servesPincode('40002'), false)
  assert.equal(tms.calls.length, 0)
  assert.equal(await createClient().servesPincode('400021'), true)
  assert.equal(await createClient().servesPincode('999999'), false)
})
