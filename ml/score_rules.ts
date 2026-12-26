import { appendFileSync, readFileSync } from 'node:fs'
import { looksLikeAddress, readAddress } from '../server/src/address.ts'

// The same score as in train.py, for the word lists in address.ts.
// node ml/score_rules.ts

type Span = { start: number; end: number; label: 'H' | 'L' | 'P' }
type Case = { text: string; spans: Span[] }

const PARTS = [
  { title: 'house', label: 'H', key: 'line1' },
  { title: 'landmark', label: 'L', key: 'landmark' },
  { title: 'pincode', label: 'P', key: 'pincode' },
] as const

const clean = (text: string) => text.toLowerCase().replace(/[,.]/g, ' ').split(/\s+/).filter(Boolean).join(' ')
const noSpace = (text: string) => text.replaceAll(' ', '')

for (const name of ['new_sentences.jsonl', 'by_hand.jsonl']) {
  const lines = readFileSync(new URL(name, import.meta.url), 'utf8').trim().split('\n')
  const cases: Case[] = lines.map(line => JSON.parse(line))
  const result: Record<string, string | number> = { stage: 'word lists', test: name }

  for (const { title, label, key } of PARTS) {
    let right = 0
    let total = 0
    for (const { text, spans } of cases) {
      // Python counts letters like Array.from does, and all our letters are in the basic range.
      const wanted = clean(spans.filter(span => span.label === label).map(span => text.slice(span.start, span.end)).join(' '))
      const found = clean(readAddress(text)[key] ?? '')
      const isRight = label === 'P' ? noSpace(found) === noSpace(wanted) : found === wanted
      if (wanted && isRight) right++
      total += Number(wanted !== '') + Number(found !== '')
    }
    result[title] = Math.round((200 * right) / Math.max(total, 1)) / 100
  }
  const hasAddress = cases.filter(({ spans }) => spans.length > 0)
  const others = cases.filter(({ spans }) => spans.length === 0)
  const count = (list: Case[]) => list.filter(({ text }) => looksLikeAddress(text)).length
  result.noticed = `${count(hasAddress)}/${hasAddress.length}`
  result['false alarms'] = `${count(others)}/${others.length}`
  console.log(JSON.stringify(result))
  appendFileSync(new URL('results.jsonl', import.meta.url), `${JSON.stringify(result)}\n`)
}
