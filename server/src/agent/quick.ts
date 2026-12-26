import type { Language } from './understand.ts'

const YES = /^(yes|yeah|yep|ok|okay|correct|right|haan?|ha|ji|sahi hai|theek hai|हाँ|हां|जी|सही है|ठीक है|ஆம்|ஆமாம்|சரி)$/i
const NO = /^(no|nope|nahi|nahin|na|नहीं|ना|இல்லை)$/i

const HINGLISH = /\b(hai|hain|haan|nahi|galat|mera|meri|ke|ka|ki|ko|karo|kar|tha|aap|mein|se|sahi|theek)\b/i
const ENGLISH = /\b(the|is|my|it|address|wrong|please|near|yes|correct|sorry)\b/i

// Two out of five messages in the sample chats are a plain yes. No need to ask the LLM about those.
export function readYesOrNo(message: string) {
  const parts = message.split(/[\s]*[,.!।]+[\s]*/).filter(Boolean)
  const words = parts.flatMap(part => (YES.test(part) || NO.test(part) ? [part] : part.split(/ (?=sahi hai|theek hai|ji$)/i)))
  if (words.length === 0) return undefined
  if (words.every(word => YES.test(word))) return 'yes'
  if (words.every(word => NO.test(word))) return 'no'
  return undefined
}

// For messages the LLM never sees. Keeps the language of the chat when there is no clear sign.
export function guessLanguage(message: string, current: Language): Language {
  if (/\p{Script=Devanagari}/u.test(message)) return 'hi'
  if (/\p{Script=Tamil}/u.test(message)) return 'ta'
  if (HINGLISH.test(message)) return 'hinglish'
  if (ENGLISH.test(message)) return 'en'
  return current
}
