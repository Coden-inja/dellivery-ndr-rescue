export type Language = 'en' | 'hi' | 'hinglish' | 'ta'

const HINGLISH = /\b(hai|hain|haan|nahi|galat|mera|meri|ke|ka|ki|ko|karo|kar|tha|aap|mein|se|sahi|theek)\b/i
const ENGLISH = /\b(the|is|my|it|address|wrong|please|near|yes|correct|sorry|we|you|your)\b/i

// The buttons and fixed sentences need to know it. Keeps the language of the chat when there is no clear sign.
export function guessLanguage(text: string, current: Language): Language {
  if (/\p{Script=Devanagari}/u.test(text)) return 'hi'
  if (/\p{Script=Tamil}/u.test(text)) return 'ta'
  if (HINGLISH.test(text)) return 'hinglish'
  if (ENGLISH.test(text)) return 'en'
  return current
}

const YES = /^(yes|yeah|yep|ok|okay|correct|right|haan?|ha|ji|sahi hai|theek hai|हाँ|हां|जी|सही है|ठीक है|ஆம்|ஆமாம்|சரி)$/i

// "Haan" under a plan we just showed is the same as a tap on Yes. It also works when Gemini is down.
export function isPlainYes(message: string) {
  const parts = message.split(/\s*[,.!।]+\s*/).filter(Boolean)
  const words = parts.flatMap(part => (YES.test(part) ? [part] : part.split(/ (?=sahi hai|theek hai|ji$)/i)))
  return words.length > 0 && words.every(word => YES.test(word))
}
