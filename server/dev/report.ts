import type { Gold } from './judge.ts'
import type { LlmCall } from './llm-calls.ts'

export type Result = { ids: string[]; language: string; expected: Gold['action']; mistake?: string; calls: LlmCall[] }

// Dollars per million tokens on the paid plans, December 2026. We run on the free ones.
const PRICES = {
  gemini: { in: 0.3, out: 2.5 },
  groq: { in: 0.33, out: 0.71 },
}
const RUPEES_PER_DOLLAR = 92.4
const RESCUES: Gold['action'][] = ['reattempt', 'address_update', 'prepaid']

export function writeReport(results: Result[]) {
  const all = countRight(results)
  const rescued = countRight(results.filter(result => RESCUES.includes(result.expected))).right
  const rupees = results.reduce((sum, result) => sum + result.ids.length * result.calls.reduce((cost, call) => cost + priceOf(call), 0), 0)
  const calls = results.flatMap(result => result.calls)
  const times = calls.map(call => call.ms).sort((a, b) => a - b)

  return [
    `\n${all.right} of ${all.total} chats ended as they should`,
    ...writeGroups('By outcome', results, result => result.expected),
    ...writeGroups('By language', results, result => result.language),
    `\nLLM calls made: ${calls.length}, by Groq: ${calls.filter(call => call.by === 'groq').length}`,
    `Middle answer time: ${times[Math.floor(times.length / 2)] ?? 0} ms`,
    `LLM cost: ₹${rupees.toFixed(2)} for ${all.total} chats, ₹${(rupees / Math.max(rescued, 1)).toFixed(3)} per parcel marked for redelivery (${rescued})`,
  ].join('\n')
}

function writeGroups(title: string, results: Result[], groupOf: (result: Result) => string) {
  const groups = Object.entries(Object.groupBy(results, groupOf))
  return [`\n${title}`, ...groups.map(([name, group]) => {
    const { right, total } = countRight(group!)
    return `  ${name.padEnd(16)} ${right}/${total}`
  })]
}

// One result can stand for several identical chats.
function countRight(results: Result[]) {
  const count = (some: Result[]) => some.reduce((sum, result) => sum + result.ids.length, 0)
  return { right: count(results.filter(result => !result.mistake)), total: count(results) }
}

function priceOf({ by, tokensIn, tokensOut }: LlmCall) {
  const price = PRICES[by]
  return ((tokensIn * price.in + tokensOut * price.out) / 1_000_000) * RUPEES_PER_DOLLAR
}
