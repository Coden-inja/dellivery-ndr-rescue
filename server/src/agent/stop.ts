// The whole message is just "stop", in any of our languages.
const ONLY_STOP = /^((please|pls|plz) )?((stop|stop it|stop karo|stop kar do|unsubscribe|band karo|band kar do|बंद करो|बंद कर दो|நிறுத்து|நிறுத்துங்கள்)\s*)+(please|pls|plz)?$/i

// They say what to stop: the messages.
const STOP_MESSAGES = [
  /\bstop (messaging|texting|contacting|spamming|(sending |me |these |the |your |all )*(messages?|msgs?|texts?|sms|whatsapp))\b/i,
  /\b(don'?t|do not|never) (message|msg|text|contact) me\b(?! (before|after|until|till|at) (\d|morning|noon|evening|night))/i,
  /\b(messages?|msgs?|sms)( bhejna| karna)? (band kar|mat kar|mat bhej)|\bbhejna band kar|\bband kar\w* (ye |yeh )?(messages?|msgs?|sms)\b/i,
  /(मैसेज|संदेश)( भेजना| करना)? (बंद कर|मत कर|मत भेज)/,
  /(மெசேஜ்|செய்தி|செய்திகள்) (அனுப்ப வேண்டாம்|அனுப்பாதீர்கள்|அனுப்புவதை நிறுத்து)/,
]

// Code decides this, not the LLM. STOP silences every order of this customer,
// and the LLM hears it in messages that are only angry.
export function isStop(message: string) {
  const text = message.trim().replaceAll('’', "'")
  const onlyWords = text.replace(/[^\p{L}\p{M}\s]/gu, '').trim() // "Stop 🙏" and "STOP!!"
  return ONLY_STOP.test(onlyWords) || STOP_MESSAGES.some(pattern => pattern.test(text))
}
