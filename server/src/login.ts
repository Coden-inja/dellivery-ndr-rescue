import { createHmac, timingSafeEqual } from 'node:crypto'

const STAYS_VALID_MS = 12 * 60 * 60 * 1000

// A pass is its expiry time plus a signature made with the desk password. Nothing to
// store, nobody can make one up, and a new password makes every old pass useless.
export function createLogin(password: string, now: () => number) {
  const sign = (text: string) => createHmac('sha256', password).update(text).digest('hex')

  function createPass() {
    const expiry = String(now() + STAYS_VALID_MS)
    return `${expiry}.${sign(expiry)}`
  }

  function isValidPass(pass: string) {
    const [expiry = '', signature = ''] = pass.split('.')
    return isSame(signature, sign(expiry)) && Number(expiry) > now()
  }

  const isRightPassword = (guess: string) => isSame(sign(guess), sign(password))

  return { createPass, isValidPass, isRightPassword }
}

// Takes equally long for a near miss and a wild guess.
function isSame(a: string, b: string) {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}
