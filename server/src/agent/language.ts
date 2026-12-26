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

const YES = /^(yes|yeah|yep|yup|ok|okay|sure|correct|right|haan?|haa?|ji|sahi|theek|thik|aamaa?m?|sari|हाँ|हां|जी|सही|ठीक|ஆம்|ஆமாம்|ஆமா|சரி)$/i
// Words that change nothing about a yes. "Cancel" is not here: "yes cancel it" is only a yes to a cancel plan.
const WITH_YES = /^(please|pls|plz|hai|h|it|pakka|kar|kardo|do|karo|pannunga|bhai|bro|है|पक्का|कर|दो|करो)$/i

const splitWords = (message: string) => message.split(/[\s,.!।]+/).filter(Boolean)

// "Haan" under a plan we just showed is the same as a tap on Yes. It also works when Gemini is down.
export function isPlainYes(message: string) {
  const words = splitWords(message)
  return words.some(word => YES.test(word)) && words.every(word => YES.test(word) || WITH_YES.test(word))
}

export function startsWithYes(message: string) {
  return YES.test(splitWords(message)[0] ?? '')
}
