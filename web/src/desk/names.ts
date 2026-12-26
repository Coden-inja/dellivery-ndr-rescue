import type { ParcelStatus, TmsView, Write } from '../api.ts'

// How the codes from the server and the TMS read on the screen.

export const STATUSES: { status: ParcelStatus; name: string; color: string }[] = [
  { status: 'needs desk', name: 'Needs us', color: '#e5484d' },
  { status: 'chatting', name: 'Chatting', color: '#2781f6' },
  { status: 'booked', name: 'Booked', color: '#30a46c' },
  { status: 'cancelled', name: 'Cancelled', color: '#8b8d98' },
  { status: 'stopped', name: 'Said STOP', color: '#1c2024' },
  { status: 'not contacted', name: 'Not contacted', color: '#f5a524' },
]

const REASONS: Record<string, string> = {
  CUSTOMER_NOT_REACHABLE: 'Nobody home',
  ADDRESS_ISSUE: 'Address problem',
  FUTURE_DELIVERY_REQUESTED: 'Wants it later',
  CUSTOMER_REFUSED: 'Refused',
  COD_NOT_READY: 'Cash not ready',
}

const TMS_EVENTS: Record<string, string> = {
  DELIVERY_FAILED: 'Delivery failed',
  ADDRESS_UPDATED: 'Address changed',
  REATTEMPT_SCHEDULED: 'New delivery day set',
  PAYMENT_LINK_SENT: 'Payment link created',
  RTO_CONFIRMED: 'Going back to the brand',
  CUSTOMER_OPTED_OUT: 'No more messages',
}

const WRITES: Record<string, string> = {
  reattempt: 'We asked for a new day',
  address: 'We sent the new address',
  'payment-mode': 'We asked for a payment link',
  rto: 'We asked to send it back',
  'opt-out': 'We passed on the STOP',
}

export const LANGUAGES: Record<string, string> = { en: 'English', hi: 'Hindi', ta: 'Tamil' }

export const nameReason = (code: string) => REASONS[code] ?? readable(code)
export const nameTmsEvent = (code: string) => TMS_EVENTS[code] ?? readable(code)
export const nameWrite = (action: string) => WRITES[action] ?? readable(action)

export function describeWrite({ body }: Write) {
  if (body.date) return `${nameDate(body.date)}, ${body.slot}`
  if (body.line1) return `${body.line1}, ${body.pincode}`
  return ''
}

export function describeTmsEvent({ event, detail }: TmsView['timeline'][number]) {
  if (event === 'DELIVERY_FAILED') return nameReason(detail)
  return detail.replace(/\d{4}-\d\d-\d\d/, date => `${nameDate(date)},`)
}

export function nameDate(date: string) {
  return new Date(date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
}

export function nameTime(at: string) {
  return new Date(at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
}

export function nameAge(at: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(at)) / 60_000))
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`
}

function readable(code: string) {
  const words = code.replaceAll(/[_-]/g, ' ').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
