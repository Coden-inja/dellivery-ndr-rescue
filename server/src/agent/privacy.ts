import type { FindAddress } from '../address-model.ts'
import { findPrivateRange, type AddressParts, type MarkedPart } from '../address.ts'
import type { Message } from '../db.ts'
import type { Content } from './gemini.ts'
import { LANGUAGE_NAMES, type Language } from './language.ts'

const PHONE = /\+?\d(?:[ -]?\d){9,12}/g
const EMAIL_OR_UPI = /\S+@\S+/g
const SIX_DIGITS = /(?<!\d)\d{3} ?\d{3}(?!\d)/g // a pincode the model missed, or an OTP

// How we show an address in our own messages, see showAddress.
const SHOWN_ADDRESS = /House: .*\nLandmark: .*\nPincode: .*/

// The LLM only ever sees what these functions return.
export function hidePrivate(message: string, customerName: string) {
  const withoutContacts = message.replace(EMAIL_OR_UPI, '[EMAIL]').replace(PHONE, '[PHONE]')
  return hideName(withoutContacts, customerName)
}

// The rest of the message stays, so "come tomorrow, house 12 ..." keeps its tomorrow.
export function hideAddress(message: string, marked: MarkedPart[], label: string, customerName: string) {
  const range = findPrivateRange(marked)
  if (!range) return hidePrivate(message, customerName).replace(SIX_DIGITS, '[NUMBER]')
  const [before, after] = [message.slice(0, range.start), message.slice(range.end)]
  return `${hidePrivate(before, customerName)}${label}${hidePrivate(after, customerName)}`
}

// Tells the AI which parts we could read, not what they are.
// It can't see the words, so it also has to hear in which language to answer.
export function describeAddress({ line1, landmark, pincode }: AddressParts, isPincodeServed: boolean, language: Language) {
  const parts = [line1 && 'house and street', landmark && 'landmark', pincode && 'pincode'].filter(Boolean)
  const found = parts.length > 0 ? `with ${parts.join(', ')}` : 'but we could not read it'
  const notServed = isPincodeServed ? '' : ', where we do not deliver'
  return `[ADDRESS ${found}${notServed}, written in ${LANGUAGE_NAMES[language]}]`
}

// The chat as Gemini wants it: who said what, in turns.
export async function toContents(messages: Message[], customerName: string, findAddress: FindAddress) {
  // We always write first, but Gemini expects the user to.
  const turns: Content[] = [{ role: 'user', parts: [{ text: '(The chat starts. The courier was at the door and could not deliver.)' }] }]
  for (const { sender, text } of messages) {
    const isOurs = sender === 'agent'
    const hidden = isOurs
      ? hidePrivate(text.replace(SHOWN_ADDRESS, '[ADDRESS]'), customerName)
      : hideAddress(text, await findAddress(text), '[ADDRESS]', customerName)
    turns.push({ role: sender === 'customer' ? 'user' : 'model', parts: [{ text: hidden }] })
  }
  return turns
}

function hideName(message: string, customerName: string) {
  const names = customerName.toLowerCase().split(/\s+/).filter(name => name.length > 2)
  const words = message.split(/([^\p{L}\p{M}]+)/u)
  return words.map(word => (names.includes(word.toLowerCase()) ? '[NAME]' : word)).join('')
}
