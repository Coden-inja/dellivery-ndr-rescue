import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Tokenizer } from '@huggingface/tokenizers'
import { InferenceSession, Tensor } from 'onnxruntime-node'
import type { MarkedPart } from './address.ts'

// Our own small model (see ml/). It runs on our server because addresses may not go to Google.

export type FindAddress = (text: string) => Promise<MarkedPart[]>

// One word piece and how sure the model is of each label: nothing, house, landmark, pincode.
type Piece = { start: number; end: number; chances: number[] }

const FOLDER = new URL('../model/', import.meta.url)
const PARTS = [undefined, 'line1', 'landmark', 'pincode'] as const
const TAG_COUNT = 7 // nothing, then "begins" and "goes on" for each of the three parts
const LONE_SPACE = '▁'
const MAX_LENGTH = 600

export async function loadAddressModel(): Promise<FindAddress> {
  const readJson = (name: string) => JSON.parse(readFileSync(new URL(name, FOLDER), 'utf8'))
  const tokenizer = new Tokenizer(readJson('tokenizer.json'), readJson('tokenizer_config.json'))
  const session = await InferenceSession.create(fileURLToPath(new URL('address.onnx', FOLDER)), { intraOpNumThreads: 1 })

  return async function findAddress(message) {
    const text = message.slice(0, MAX_LENGTH)
    const { ids, tokens } = tokenizer.encode(text)
    const input = new Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length])
    const { scores } = await session.run({ input_ids: input })
    return markWords(text, placePieces(text, tokens, scores!.data as Float32Array))
  }
}

// The tokenizer gives the pieces in order, but not where they are in the text.
function placePieces(text: string, tokens: string[], scores: Float32Array) {
  const pieces: Piece[] = []
  let position = 0
  for (const [index, token] of tokens.entries()) {
    const letters = token.replaceAll(LONE_SPACE, '')
    const start = letters ? text.indexOf(letters, position) : -1
    if (start < 0) continue // a lone space, or the start and end marks
    position = start + letters.length
    const tagScores = [...scores.slice(index * TAG_COUNT, (index + 1) * TAG_COUNT)]
    pieces.push({ start, end: position, chances: toChances(tagScores) })
  }
  return pieces
}

function toChances(tagScores: number[]) {
  const highest = Math.max(...tagScores)
  const weights = tagScores.map(score => Math.exp(score - highest))
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  const [nothing, ...marks] = weights.map(weight => weight / total) as [number, ...number[]]
  return [nothing, marks[0]! + marks[1]!, marks[2]! + marks[3]!, marks[4]! + marks[5]!]
}

// All pieces of a word vote, or "pipal" could be half house and half landmark.
export function markWords(text: string, pieces: Piece[]) {
  const marked: MarkedPart[] = []
  for (const word of text.matchAll(/[^\s,]+/g)) {
    const start = word.index
    const end = start + word[0].length
    const votes = [0, 0, 0, 0]
    for (const piece of pieces.filter(piece => piece.start >= start && piece.start < end)) {
      piece.chances.forEach((chance, label) => (votes[label]! += chance * (piece.end - piece.start)))
    }
    const part = PARTS[votes.indexOf(Math.max(...votes))]
    if (!part) continue

    const last = marked.at(-1)
    const goesOn = last?.part === part && text.slice(last.end, start).trim() === ''
    if (goesOn) last.end = end
    else marked.push({ part, start, end })
  }
  return marked
}
