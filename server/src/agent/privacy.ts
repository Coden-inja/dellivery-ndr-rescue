import { looksLikeAddress } from '../address.ts'

const PHONE = /\+?\d(?:[ -]?\d){9,12}/g
const EMAIL_OR_UPI = /\S+@\S+/g

// The LLM only ever sees what this returns. An address is too messy to cut out
// of a sentence safely, so a message with one is not sent at all.
export function hidePrivate(message: string, customerName: string) {
  if (looksLikeAddress(message)) return '[ADDRESS]'
  const withoutContacts = message.replace(EMAIL_OR_UPI, '[EMAIL]').replace(PHONE, '[PHONE]')
  return hideName(withoutContacts, customerName)
}

function hideName(message: string, customerName: string) {
  const names = customerName.toLowerCase().split(/\s+/).filter(name => name.length > 2)
  const words = message.split(/([^\p{L}\p{M}]+)/u)
  return words.map(word => (names.includes(word.toLowerCase()) ? '[NAME]' : word)).join('')
}
