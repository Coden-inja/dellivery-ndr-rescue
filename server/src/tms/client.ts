import { createRequest, TmsRejected, type TmsConfig } from './http.ts'
import type { Ndr, NdrPage, Shipment, Write, WriteResult } from './types.ts'

export type TmsClient = ReturnType<typeof createTmsClient>

export function createTmsClient(config: TmsConfig) {
  const request = createRequest(config)

  function getShipment(awb: string): Promise<Shipment> {
    return request({ method: 'GET', path: `/v1/shipments/${encodeURIComponent(awb)}` })
  }

  async function getNdr(awb: string): Promise<Ndr | undefined> {
    const page: NdrPage = await request({ method: 'GET', path: `/v1/ndr?awb=${encodeURIComponent(awb)}` })
    return page.data[0]
  }

  async function servesPincode(pincode: string): Promise<boolean> {
    if (!isSixDigits(pincode)) return false
    const answer = await request({ method: 'GET', path: `/v1/pincodes/${pincode}` })
    return answer.valid && answer.serviceable
  }

  function getOpenPage(page: number): Promise<NdrPage> {
    return request({ method: 'GET', path: `/v1/ndr?status=open&per_page=50&page=${page}`, priority: 'background' })
  }

  // We read from the last page to the first. New NDRs land at the end, and when
  // one closes, the ones after it move towards page 1. Reading forwards would
  // miss some. Reading backwards can only show one twice.
  async function readOpenNdrs(onPage: (ndrs: Ndr[]) => Promise<'next page' | 'stop'>) {
    const seen = new Set<string>()
    const firstPage = await getOpenPage(1)
    const lastPageNumber = Math.ceil(firstPage.total / firstPage.per_page)

    for (let number = lastPageNumber; number >= 1; number--) {
      const page = await getOpenPage(number)
      const unseen = page.data.filter(ndr => !seen.has(ndr.ndr_id))
      unseen.forEach(ndr => seen.add(ndr.ndr_id))
      if ((await onPage(unseen)) === 'stop') return
    }
  }

  // The agent goes through sendSavedWrite, so the key is always saved first.
  async function write(awb: string, { action, body }: Write, idempotencyKey: string): Promise<WriteResult> {
    const path = `/v1/shipments/${encodeURIComponent(awb)}/${action}`
    const result: WriteResult = await request({ method: 'POST', path, body, idempotencyKey })

    // Reuse a key on another parcel and the TMS says 200, with the first parcel's data.
    if (result.awb !== awb) throw new TmsRejected('WRONG_PARCEL', `Asked about ${awb}, got ${result.awb}`)
    return result
  }

  return { getShipment, getNdr, servesPincode, readOpenNdrs, write }
}

function isSixDigits(pincode: string) {
  return /^\d{6}$/.test(pincode)
}
