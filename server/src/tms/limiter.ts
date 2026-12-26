import type { Clock } from '../clock.ts'

export type Priority = 'live' | 'background'

// The TMS allows 30 calls a minute. Background work stops at 20, so a customer
// waiting in a chat always has calls left.
const LIMITS = { live: 30, background: 20 }

// A second longer than a minute, because calls don't reach the TMS at the speed we send them.
const WINDOW_MS = 61_000

export function createLimiter(clock: Clock) {
  let sentAt: number[] = []
  let pausedUntil = 0

  // Each priority has its own queue, so a slow sync never blocks a chat.
  const queues = { live: Promise.resolve(), background: Promise.resolve() }

  function msToWait(limit: number) {
    const now = clock.now()
    if (now < pausedUntil) return pausedUntil - now

    sentAt = sentAt.filter(time => now - time < WINDOW_MS)
    if (sentAt.length < limit) return 0

    const callThatMustExpire = sentAt[sentAt.length - limit]!
    return callThatMustExpire + WINDOW_MS - now
  }

  async function waitForSlot(limit: number) {
    let wait = msToWait(limit)
    while (wait > 0) {
      await clock.sleep(wait)
      wait = msToWait(limit)
    }
    sentAt.push(clock.now())
  }

  function take(priority: Priority) {
    queues[priority] = queues[priority].then(() => waitForSlot(LIMITS[priority]))
    return queues[priority]
  }

  function pause(ms: number) {
    pausedUntil = clock.now() + ms
  }

  return { take, pause }
}
