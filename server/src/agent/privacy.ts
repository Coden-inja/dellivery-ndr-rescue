import { looksLikeAddress, readAddress, type AddressParts } from '../address.ts'
import type { Message } from '../db.ts'
import type { Content } from './gemini.ts'

const PHONE = /\+?\d(?:[ -]?\d){9,12}/g
const EMAIL_OR_UPI = /\S+@\S+/g

// The LLM only ever sees what this returns. An address is too messy to cut out
// of a sentence safely, so a message with one is not sent at all.
export function hidePrivate(message: string, customerName: string) {
  if (looksLikeAddress(message)) return '[ADDRESS]'
  const withoutContacts = message.replace(EMAIL_OR_UPI, '[EMAIL]').replace(PHONE, '[PHONE]')
  return hideName(withoutContacts, customerName)
}

// Tells the AI which parts we could read, not what they are.
export function describeHiddenAddress({ line1, landmark, pincode }: AddressParts) {
  const parts = [line1 && 'house and street', landmark && 'landmark', pincode && 'pincode'].filter(Boolean)
  return parts.length > 0 ? `[ADDRESS with ${parts.join(', ')}]` : '[ADDRESS, but we could not read it]'
}

// The chat as Gemini wants it: who said what, in turns.
export function toContents(messages: Message[], customerName: string): Content[] {
  const turns = messages.map(({ sender, text }): Content => ({
    role: sender === 'customer' ? 'user' : 'model',
    parts: [{ text: hideOldMessage(text, customerName) }],
  }))
  // We always write first, but Gemini expects the user to.
  return [{ role: 'user', parts: [{ text: '(The chat starts. The courier was at the door and could not deliver.)' }] }, ...turns]
}

// We no longer know what an old message was answering, so anything that could be a place is hidden.
function hideOldMessage(text: string, customerName: string) {
  const isPlace = looksLikeAddress(text) || Boolean(readAddress(text).landmark)
  return isPlace ? '[ADDRESS]' : hidePrivate(text, customerName)
}

function hideName(message: string, customerName: string) {
  const names = customerName.toLowerCase().split(/\s+/).filter(name => name.length > 2)
  const words = message.split(/([^\p{L}\p{M}]+)/u)
  return words.map(word => (names.includes(word.toLowerCase()) ? '[NAME]' : word)).join('')
}
