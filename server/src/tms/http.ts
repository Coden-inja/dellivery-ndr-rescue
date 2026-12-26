import type { Clock } from '../clock.ts'
import { createLimiter, type Priority } from './limiter.ts'

const TIMEOUT_MS = 8_000
const MAX_TRIES = 6

export type TmsConfig = { baseUrl: string; apiKey: string; clock: Clock }

type TmsRequest = {
  method: 'GET' | 'POST'
  path: string
  body?: object
  idempotencyKey?: string
  priority?: Priority
}

type Answer =
  | { kind: 'ok'; data: any }
  | { kind: 'refused'; code: string; message: string }
  | { kind: 'slow down'; waitMs: number }
  | { kind: 'no answer'; reason: string }

// The TMS understood us and said no: a Sunday, a bad pincode, an opted-out customer.
export class TmsRejected extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

// We don't know what happened. A write may have been saved anyway.
export class TmsUnavailable extends Error {}

export function createRequest({ baseUrl, apiKey, clock }: TmsConfig) {
  const limiter = createLimiter(clock)

  return async function request(call: TmsRequest) {
    let reason = 'rate limited'

    for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
      await limiter.take(call.priority ?? 'live')
      const answer = await sendOnce(baseUrl, apiKey, call)

      if (answer.kind === 'ok') return answer.data
      if (answer.kind === 'refused') throw new TmsRejected(answer.code, answer.message)
      if (answer.kind === 'slow down') limiter.pause(answer.waitMs)
      if (answer.kind === 'no answer') {
        reason = answer.reason
        await clock.sleep(retryDelay(attempt))
      }
    }
    throw new TmsUnavailable(`No answer from the TMS after ${MAX_TRIES} tries: ${reason}`)
  }
}

async function sendOnce(baseUrl: string, apiKey: string, call: TmsRequest): Promise<Answer> {
  try {
    const response = await fetch(baseUrl + call.path, {
      method: call.method,
      headers: buildHeaders(apiKey, call),
      body: JSON.stringify(call.body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    return readAnswer(response, await response.text())
  } catch (error) {
    // A timeout, a dropped connection, or half an answer.
    return { kind: 'no answer', reason: String(error) }
  }
}

function buildHeaders(apiKey: string, call: TmsRequest) {
  const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}` }
  if (call.body) headers['Content-Type'] = 'application/json'
  if (call.idempotencyKey) headers['Idempotency-Key'] = call.idempotencyKey
  return headers
}

function readAnswer(response: Response, text: string): Answer {
  if (response.ok) return { kind: 'ok', data: JSON.parse(text) }
  if (response.status >= 500) return { kind: 'no answer', reason: `HTTP ${response.status}` }
  if (response.status === 429) {
    const seconds = Number(response.headers.get('retry-after')) || 5
    return { kind: 'slow down', waitMs: seconds * 1000 }
  }
  return { kind: 'refused', ...readError(text) }
}

function readError(text: string) {
  try {
    const { code, message } = JSON.parse(text).error
    return { code, message }
  } catch {
    return { code: 'UNREADABLE', message: text.slice(0, 100) }
  }
}

// 0.3s, 0.6s, 1.2s, up to 5s. The random part keeps retries from arriving together.
function retryDelay(attempt: number) {
  const doubled = 300 * 2 ** (attempt - 1)
  const capped = Math.min(doubled, 5_000)
  const random = Math.random() * 200
  return capped + random
}
