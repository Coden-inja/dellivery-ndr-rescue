export type AddressParts = { line1?: string; landmark?: string; pincode?: string }

// \b only understands English letters, so Hindi and Tamil words are listed without it.
const CHATTER =
  /\b(wrong|incorrect|missing|sorry|please|thanks|thank you|change|update|galat|badal|badlo|nahi|maaf)\b|गलत|बदल|माफ़|कृपया|தவறு|மன்னிக்கவும்|மாற்ற/i
const PHONE = /\d{5}[ -]?\d{5}/
const LEAD_IN = /^.*\b(address|pata)\b( is| hai)?|^(it is|it's)\b|^.*(पता|முகவரி)( है)?/i
const PIN_WORD = /\b(pin ?code|pin)\b( is| hai)?|पिन ?कोड|பின்கோடு/i
const HOUSE_WORD = /\b(flat|house|plot|makaan|makan|ghar|floor|building)\b|मकान|घर|फ्लैट|வீடு/i
const STREET_WORD = /\b(road|street|nagar|colony|gali|sector|apartments?|society|lane|marg)\b|रोड|नगर|कॉलोनी|गली|சாலை|தெரு|நகர்/i

// "302, Lake View" and "B-17" are doors. "Make it 28" is not.
const DOOR_NUMBER = /^\d|\b[a-z][-/ ]?\d+\b|\b[a-z]{2}[-/]?\d+\b/i
const PLACE_WORD = /\b(mandir|temple|masjid|mosque|dargah|church|gurudwara|school|hospital|chowk|petrol pump)\b|मंदिर|मस्जिद|गुरुद्वारा|स्कूल|अस्पताल|चौक|கோவில்|கோயில்|மசூதி|பள்ளி|மருத்துவமனை/i

const LANDMARK_AFTER = /\b(?:near|landmark)\b(?: is| hai)?\s*(.+)/i
const LANDMARK_BEFORE = /(.+?)\s*(?:\bke paas\b|के पास|அருகில்)/i
// "Behind the temple" and "near the temple" are different doors, so this word stays.
const LANDMARK_WITH_SIDE = /\b(?:behind|opposite|opp|next to)\b.+|.+(?:\bke (?:peeche|saamne|samne)\b|के (?:पीछे|सामने)|பின்னால்|எதிரில்)/i
const LANDMARK_SIGNS = [LANDMARK_WITH_SIDE, LANDMARK_AFTER, LANDMARK_BEFORE]

// Whatever we are not sure about is left out, and the agent asks for it.
export function readAddress(message: string): AddressParts {
  const text = toEnglishDigits(message)
  const parts = splitParts(text).filter(part => !CHATTER.test(part) && !PHONE.test(part))

  const streetParts: string[] = []
  let landmark: string | undefined

  for (const part of parts) {
    const cleaned = cleanPart(part)
    const found = landmark ? undefined : findLandmark(cleaned)
    if (found) landmark = found.landmark
    const street = found ? found.rest : cleaned
    if (street) streetParts.push(street)
  }

  const line1 = streetParts.join(', ')
  return { line1: streetParts.some(looksLikeHouse) ? line1 : undefined, landmark, pincode: findPincode(text) }
}

// Used to keep addresses away from the LLM, so it would rather be wrong than miss one.
export function looksLikeAddress(message: string) {
  const text = toEnglishDigits(message).replace(PHONE, '')
  const hasPincode = /\d{5,}|\d{3} \d{3}/.test(text)
  const hasDoorNumber = /\b(flat|house|plot|makaan|makan|h\.? ?no)\b.*\d|\b[a-z]-?\d+\b/i.test(text)
  return hasPincode || hasDoorNumber || STREET_WORD.test(text) || LANDMARK_SIGNS.some(sign => sign.test(text))
}

function cleanPart(part: string) {
  const withoutNumbers = removeLongNumbers(part)
  return tidy(tidy(withoutNumbers).replace(LEAD_IN, '').replace(PIN_WORD, ''))
}

function findPincode(text: string) {
  const matches = text.match(/(?<!\d)[1-9]\d{2} ?\d{3}(?![ -]?\d)/g) ?? []
  const pincodes = new Set(matches.map(match => match.replace(' ', '')))
  // "Not 560038, it's 560001" has two. Picking one would be a guess.
  return pincodes.size === 1 ? [...pincodes][0] : undefined
}

function findLandmark(part: string) {
  const match = part.match(LANDMARK_WITH_SIDE) ?? part.match(LANDMARK_AFTER) ?? part.match(LANDMARK_BEFORE)
  if (!match) return isPlace(part) ? { landmark: part, rest: '' } : undefined
  return { landmark: tidy(match[1] ?? match[0]), rest: tidy(part.replace(match[0], '')) }
}

// People who are asked for a landmark often just write "pipal mandir".
function isPlace(part: string) {
  return PLACE_WORD.test(part) && !STREET_WORD.test(part) && !looksLikeHouse(part)
}

function looksLikeHouse(part: string) {
  const hasStreetAndNumber = STREET_WORD.test(part) && /\d/.test(part)
  return DOOR_NUMBER.test(part) || HOUSE_WORD.test(part) || hasStreetAndNumber
}

// Pincodes, even with a digit missing, don't belong in the street.
function removeLongNumbers(text: string) {
  return text.replace(/[1-9]\d{2} \d{3}(?!\d)|\d{5,}/g, '')
}

function splitParts(text: string) {
  return text.split(/[,;:\n।]|(?<!\b(?:no|opp|st|dr|rd))\.(?=\s|$)/i)
}

function toEnglishDigits(text: string) {
  return text
    .replace(/[०-९]/g, digit => String(digit.charCodeAt(0) - '०'.charCodeAt(0)))
    .replace(/[௦-௯]/g, digit => String(digit.charCodeAt(0) - '௦'.charCodeAt(0)))
}

function tidy(text: string) {
  return text.replace(/\s+/g, ' ').replace(/^[\s.-]+|[\s.-]+$/g, '')
}
