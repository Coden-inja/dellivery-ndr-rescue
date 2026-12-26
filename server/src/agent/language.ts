export type Language = 'en' | 'hi' | 'hinglish' | 'ta'

const HINGLISH = /\b(hai|hain|haan|nahi|galat|mera|meri|ke|ka|ki|ko|karo|kar|tha|aap|mein|se|sahi|theek)\b/i
// Not "address", "please" or "sorry": people say those in Hinglish too.
const ENGLISH = /\b(the|my|it|this|was|have|can|will|wrong|yes|correct|we|you|your)\b/i

export const LANGUAGE_NAMES: Record<Language, string> = {
  en: 'English', hi: 'Hindi, in Hindi letters', hinglish: 'Hindi in English letters', ta: 'Tamil, in Tamil letters',
}

// Undefined when the message gives no clear sign, like "411021".
export function readLanguage(text: string): Language | undefined {
  if (/\p{Script=Devanagari}/u.test(text)) return 'hi'
  if (/\p{Script=Tamil}/u.test(text)) return 'ta'
  if (HINGLISH.test(text)) return 'hinglish'
  if (ENGLISH.test(text)) return 'en'
  return undefined
}

const YES = /^(yes|yeah|yep|ok|okay|correct|right|haan?|ha|ji|sahi hai|theek hai|हाँ|हां|जी|सही है|ठीक है|ஆம்|ஆமாம்|சரி)$/i

// "Haan" under a plan we just showed is the same as a tap on Yes. It also works when Gemini is down.
export function isPlainYes(message: string) {
  const parts = message.split(/\s*[,.!।]+\s*/).filter(Boolean)
  const words = parts.flatMap(part => (YES.test(part) ? [part] : part.split(/ (?=sahi hai|theek hai|ji$)/i)))
  return words.length > 0 && words.every(word => YES.test(word))
}
