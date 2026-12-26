import type { AskLlm, Content, Part, Question, SaveModel } from './gemini.ts'
import { stayOnWorkingModel, type ModelAnswer } from './models.ts'

const API = 'https://api.groq.com/openai/v1'
const TIMEOUT_MS = 8_000
const FIRST_MODEL = 'openai/gpt-oss-120b'

type GroqToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } }
type GroqMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  tool_calls?: GroqToolCall[]
  tool_call_id?: string
}

// The backup for when Gemini is busy. It speaks OpenAI's format, so we translate both ways.
export function createGroq(apiKey: string, savedModel: string | undefined, saveModel: SaveModel): AskLlm {
  return stayOnWorkingModel({
    savedModel,
    saveModel,
    firstModel: FIRST_MODEL,
    askModel: (model, question) => askModel(apiKey, model, question),
    listModels: () => listModels(apiKey),
  })
}

// Their list also has speech and safety models. The gpt-oss ones did best in our Hinglish and Tamil chats.
export function rankGroqModels(models: { id: string; context_window: number }[]) {
  const forChat = models.filter(({ id, context_window }) => context_window >= 32_000 && !/guard/.test(id))
  const score = (id: string) => (id.includes('gpt-oss') ? 1_000 : 0) + Number(id.match(/(\d+)b\b/)?.[1] ?? 0)
  return forChat.map(({ id }) => id).sort((a, b) => score(b) - score(a))
}

async function listModels(apiKey: string): Promise<string[]> {
  try {
    const response = await fetch(`${API}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    return rankGroqModels((await response.json()).data)
  } catch (error) {
    console.warn(`Groq gave no model list: ${error}`)
    return []
  }
}

async function askModel(apiKey: string, model: string, question: Question): Promise<ModelAnswer> {
  try {
    const response = await fetch(`${API}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: toMessages(question),
        tools: question.tools.map(tool => ({ type: 'function', function: tool })),
        reasoning_effort: 'low',
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok) {
      const code = (await response.json().catch(() => undefined))?.error?.code
      console.warn(`Groq ${model} refused: HTTP ${response.status} ${code ?? ''}`)
      const isRetired = response.status === 404 || code === 'model_decommissioned'
      return { kind: isRetired ? 'retired' : 'busy' }
    }
    const content = toContent((await response.json()).choices[0].message)
    return content.parts.length > 0 ? { kind: 'ok', content } : { kind: 'busy' }
  } catch (error) {
    console.warn(`Groq ${model} did not answer: ${error}`)
    return { kind: 'unreachable' }
  }
}

export function toMessages({ instructions, contents }: Question): GroqMessage[] {
  return [{ role: 'system', content: instructions }, ...contents.flatMap(translateTurn)]
}

function translateTurn({ role, parts }: Content): GroqMessage[] {
  const toolAnswers = parts.flatMap(part => part.functionResponse ?? [])
  if (toolAnswers.length > 0) {
    return toolAnswers.map(({ id, name, response }) => ({ role: 'tool', tool_call_id: id ?? name, content: JSON.stringify(response) }))
  }
  const text = parts.map(part => part.text ?? '').join('')
  if (role === 'user') return [{ role: 'user', content: text }]

  const toolCalls = parts.flatMap(part => part.functionCall ?? []).map(({ id, name, args = {} }): GroqToolCall => ({
    id: id ?? name, type: 'function', function: { name, arguments: JSON.stringify(args) },
  }))
  return [{ role: 'assistant', content: text || null, ...(toolCalls.length > 0 && { tool_calls: toolCalls }) }]
}

function toContent(message: GroqMessage): Content {
  const parts: Part[] = (message.tool_calls ?? []).map(call => ({
    functionCall: { id: call.id, name: call.function.name, args: JSON.parse(call.function.arguments || '{}') },
  }))
  if (message.content) parts.push({ text: message.content })
  return { role: 'model', parts }
}
