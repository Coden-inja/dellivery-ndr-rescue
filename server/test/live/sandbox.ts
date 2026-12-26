import assert from 'node:assert/strict'
import { test } from 'node:test'
import { realClock } from '../../src/clock.ts'
import { createTmsClient } from '../../src/tms/client.ts'
import type { TmsRejected } from '../../src/tms/http.ts'
import type { Write } from '../../src/tms/types.ts'
import { submitWrite } from '../../src/tms/writes.ts'
import { startFakeTms } from '../fake-tms.ts'
import { createMemoryStore } from '../helpers.ts'

// The same story on both. If the real one changes, the fake is lying to us.

const day = (offset: number) => new Date(Date.now() + 5.5 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10)
const openDay = [1, 2].map(day).find(d => new Date(d).getUTCDay() !== 0)!
const refused = (code: string) => (e: TmsRejected) => e.code === code

const fake = await startFakeTms()
const { TMS_BASE_URL = 'https://d2fx6o52qv8n2b.cloudfront.net', TMS_API_KEY = '' } = process.env

for (const [name, baseUrl, apiKey] of [['fake', fake.url, 'test'], ['real', TMS_BASE_URL, TMS_API_KEY]] as const) {
  test(`${name} TMS`, async () => {
    const tms = createTmsClient({ baseUrl, apiKey, clock: realClock })
    const store = createMemoryStore()
    const made = await fetch(`${baseUrl}/v1/sandbox/ndr`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason_code: 'ADDRESS_ISSUE', language: 'en', customer_name: 'Test Person' }),
    })
    assert.equal(made.status, 201, `could not create a test NDR: ${made.status}`)
    const { awb } = (await made.json()) as { awb: string }
    const write = (w: Write) => submitWrite(tms, store, awb, w)

    assert.equal((await tms.getNdr(awb))?.status, 'open')
    await assert.rejects(write({ action: 'reattempt', body: { date: day(4), slot: 'morning' } }), refused('BAD_DATE'))
    await assert.rejects(
      write({ action: 'address', body: { line1: 'Flat 1, Test Road', city: 'Mumbai', pincode: '999999' } }),
      refused('NOT_SERVICEABLE'),
    )
    await write({ action: 'address', body: { line1: 'Flat 1, Test Road', city: 'Mumbai', pincode: '400021' } })
    await write({ action: 'payment-mode', body: { mode: 'prepaid' } })
    await tms.write(awb, { action: 'reattempt', body: { date: openDay, slot: 'evening' } }, `${awb}-once`)
    await tms.write(awb, { action: 'reattempt', body: { date: openDay, slot: 'evening' } }, `${awb}-once`)

    const parcel = await tms.getShipment(awb)
    assert.deepEqual(parcel.next_attempt, { date: openDay, slot: 'evening' })
    assert.equal(parcel.payment_mode, 'PREPAID_PENDING')
    assert.deepEqual(parcel.timeline.map(e => e.event), ['DELIVERY_FAILED', 'ADDRESS_UPDATED', 'PAYMENT_LINK_SENT', 'REATTEMPT_SCHEDULED'])
    assert.equal((await tms.getNdr(awb))?.status, 'closed')

    await write({ action: 'opt-out', body: {} })
    await assert.rejects(write({ action: 'reattempt', body: { date: openDay, slot: 'morning' } }), refused('OPTED_OUT'))
  })
}
test.after(() => fake.stop())
