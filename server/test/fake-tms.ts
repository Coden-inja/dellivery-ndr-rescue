import { randomUUID } from 'node:crypto'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

// A stand-in for the Dellivery sandbox, built from what we saw it do (docs/tms-api.md).
// test/live/sandbox.ts runs the same checks on both, to keep this one honest.

type Trouble = '500' | 'lose-answer' | 'half-answer' | 'blocked'
type Reply = { status: number; body: object; headers?: Record<string, string> }

const DAY_MS = 86_400_000
const INDIA_OFFSET_MS = 5.5 * 3_600_000

export async function startFakeTms({ now = () => Date.now(), perMinute = Infinity } = {}) {
  const parcels = new Map<string, any>()
  const ndrs: any[] = []
  const savedAnswers = new Map<string, object>()
  const trouble: Trouble[] = []
  const calls: { method: string; path: string; key: string | undefined }[] = []
  let recentCalls: number[] = []

  function addNdr({ reason_code = 'CUSTOMER_NOT_REACHABLE', language = null as string | null, customer_name = 'Kavya Sharma' } = {}) {
    const awb = `DLVF${shortId()}`
    const address = { line1: '108, Civil Lines', city: 'Mumbai', pincode: '400013' }
    const at = new Date(now()).toISOString()
    const ndr = {
      ndr_id: `NDRF${shortId()}`,
      awb,
      brand: 'Wakefit',
      reason_code,
      courier_remark: 'Phone switched off, no answer at door',
      attempt_no: 2,
      attempted_at: at,
      payment_mode: 'COD',
      cod_amount: 399,
      customer: { name: customer_name, phone: '9167021521', preferred_language: language },
      address,
      items: [{ sku: 'SKU8413', name: 'Kurta', qty: 1 }],
      status: 'open',
    }
    ndrs.push(ndr)
    parcels.set(awb, {
      awb,
      brand: 'Wakefit',
      status: 'NDR',
      payment_mode: 'COD',
      cod_amount: 399,
      address,
      next_attempt: null,
      opted_out: false,
      timeline: [{ at, event: 'DELIVERY_FAILED', detail: reason_code }],
    })
    return ndr
  }

  function closeNdr(awb: string) {
    for (const ndr of ndrs) if (ndr.awb === awb) ndr.status = 'closed'
  }

  function addEvent(parcel: any, event: string, detail: string) {
    parcel.timeline.push({ at: new Date(now()).toISOString(), event, detail })
  }

  // Each action returns an error reply, or nothing when it worked.
  const actions: Record<string, (parcel: any, body: any) => Reply | undefined> = {
    reattempt(parcel, { date = '', slot, note }) {
      const firstDay = dateInIndia(now())
      const lastDay = dateInIndia(now() + 3 * DAY_MS)
      if (parcel.opted_out) return errorReply(409, 'OPTED_OUT')
      if (date < firstDay || date > lastDay) return errorReply(422, 'BAD_DATE')
      if (new Date(date).getUTCDay() === 0) return errorReply(422, 'SUNDAY')
      if (!['morning', 'afternoon', 'evening'].includes(slot)) return errorReply(422, 'BAD_SLOT')
      parcel.status = 'REATTEMPT_SCHEDULED'
      parcel.next_attempt = { date, slot }
      addEvent(parcel, 'REATTEMPT_SCHEDULED', note ? `${date} ${slot}: ${note}` : `${date} ${slot}`)
      closeNdr(parcel.awb)
    },

    address(parcel, { line1 = '', landmark, city, pincode = '' }) {
      if (line1.length < 3) return errorReply(422, 'BAD_ADDRESS')
      if (!/^\d{6}$/.test(pincode)) return errorReply(422, 'BAD_PINCODE')
      if (!servesPincode(pincode)) return errorReply(422, 'NOT_SERVICEABLE')
      parcel.address = { line1, landmark, city, pincode }
      addEvent(parcel, 'ADDRESS_UPDATED', `${line1}, ${pincode}`)
    },

    'payment-mode'(parcel, { mode }) {
      if (mode !== 'prepaid') return errorReply(422, 'BAD_MODE')
      parcel.payment_mode = 'PREPAID_PENDING'
      parcel.payment_link = `https://pay.dellivery.example/${parcel.awb}`
      addEvent(parcel, 'PAYMENT_LINK_SENT', parcel.payment_link)
    },

    rto(parcel, { reason = '' }) {
      parcel.status = 'RTO_CONFIRMED'
      parcel.next_attempt = null
      addEvent(parcel, 'RTO_CONFIRMED', reason)
      closeNdr(parcel.awb)
    },

    'opt-out'(parcel) {
      parcel.opted_out = true
      addEvent(parcel, 'CUSTOMER_OPTED_OUT', '')
    },
  }

  function handleWrite(awb: string, actionName: string, body: object, key: string | undefined): Reply {
    // The real one checks the key before the parcel, so a reused key answers for the wrong AWB.
    const savedAnswer = key && savedAnswers.get(key)
    if (savedAnswer) return { status: 200, body: savedAnswer }

    const parcel = parcels.get(awb)
    const action = actions[actionName]
    if (!parcel || !action) return errorReply(404, 'NOT_FOUND')

    const failed = action(parcel, body)
    if (failed) return failed

    const { status, next_attempt, address, payment_mode, payment_link = null, opted_out } = parcel
    const answer = { awb, status, next_attempt, address, payment_mode, payment_link, opted_out }
    if (key) savedAnswers.set(key, answer)
    return { status: 200, body: answer }
  }

  function handleNdrList(query: URLSearchParams): Reply {
    const awb = query.get('awb')
    if (awb) {
      const data = ndrs.filter(ndr => ndr.awb === awb)
      return { status: 200, body: { data, page: 1, per_page: 1, total: data.length, next_page: null } }
    }
    const page = Number(query.get('page'))
    const per_page = 50
    const matches = ndrs.filter(ndr => ndr.status === query.get('status'))
    const data = matches.slice((page - 1) * per_page, page * per_page)
    const next_page = page * per_page < matches.length ? page + 1 : null
    return { status: 200, body: { data, page, per_page, total: matches.length, next_page } }
  }

  function route(method: string, url: URL, body: object, key: string | undefined): Reply {
    const [, , resource, id = '', action = ''] = url.pathname.split('/')
    if (resource === 'sandbox') return { status: 201, body: addNdr(body) }
    if (resource === 'ndr') return handleNdrList(url.searchParams)
    if (resource === 'pincodes') {
      return { status: 200, body: { pincode: id, valid: id.length === 6, serviceable: servesPincode(id) } }
    }
    if (method === 'POST') return handleWrite(id, action, body, key)
    return parcels.has(id) ? { status: 200, body: parcels.get(id) } : errorReply(404, 'NOT_FOUND')
  }

  function secondsUntilFree() {
    recentCalls = recentCalls.filter(time => now() - time < 60_000)
    if (recentCalls.length < perMinute) return 0
    return Math.ceil((recentCalls[0]! + 60_000 - now()) / 1000)
  }

  const server = createServer(async (request, response) => {
    const { method = '', url: path = '' } = request
    const key = request.headers['idempotency-key'] as string | undefined
    calls.push({ method, path, key })

    let text = ''
    for await (const chunk of request) text += chunk

    const waitSeconds = secondsUntilFree()
    if (waitSeconds > 0) {
      return sendReply(response, { ...errorReply(429, 'RATE_LIMITED'), headers: { 'Retry-After': String(waitSeconds) } })
    }
    recentCalls.push(now())

    const problem = trouble.shift()
    if (problem === '500') return sendReply(response, errorReply(500, 'INTERNAL'))
    if (problem === 'blocked') return response.writeHead(403).end('<html>Request blocked</html>')

    const reply = route(method, new URL(path, 'http://tms'), text ? JSON.parse(text) : {}, key)
    if (problem === 'lose-answer') return response.destroy()
    if (problem === 'half-answer') return response.writeHead(200).end('{"awb":"DL')
    sendReply(response, reply)
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo

  return {
    url: `http://127.0.0.1:${port}`,
    addNdr,
    closeNdr,
    getParcel: (awb: string) => parcels.get(awb),
    countBookings: (awb: string) => {
      const { timeline } = parcels.get(awb)
      return timeline.filter((entry: any) => entry.event === 'REATTEMPT_SCHEDULED').length
    },
    trouble,
    calls,
    stop: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}

function sendReply(response: ServerResponse, { status, body, headers }: Reply) {
  response.writeHead(status, { 'Content-Type': 'application/json', ...headers })
  response.end(JSON.stringify(body))
}

function errorReply(status: number, code: string): Reply {
  return { status, body: { error: { code, message: code } } }
}

function servesPincode(pincode: string) {
  return pincode.length === 6 && pincode !== '999999'
}

function dateInIndia(ms: number) {
  return new Date(ms + INDIA_OFFSET_MS).toISOString().slice(0, 10)
}

function shortId() {
  return randomUUID().slice(0, 8).toUpperCase()
}
