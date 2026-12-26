const API = 'https://generativelanguage.googleapis.com/v1beta'
const TIMEOUT_MS = 8_000
const FIRST_MODEL = 'gemini-3.5-flash-lite'
const OTHERS_TO_TRY = 2

// Google's own format. A part can also carry a "thoughtSignature" that has to go back untouched.
export type Part = {
  text?: string
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> }
  functionResponse?: { id?: string; name: string; response: object }
}
export type Content = { role: 'user' | 'model'; parts: Part[] }

export type Question = { instructions: string; contents: Content[]; tools: object[] }

export type SaveModel = (model: string) => Promise<void>

export type AskLlm = (question: Question) => Promise<{ kind: 'ok'; content: Content } | { kind: 'no answer' }>

// Google retires models every few months. We stay on one that works, and only
// ask what else exists when it is refused. saveModel makes the switch survive a restart.
export function createGemini(apiKey: string, savedModel: string | undefined, saveModel: SaveModel): AskLlm {
  let current = savedModel ?? FIRST_MODEL

  return async function ask(question) {
    const answer = await askModel(apiKey, current, question)
    if (answer.kind === 'ok') return answer
    // Another model won't help when we can't reach Google at all.
    if (answer.kind === 'unreachable') return { kind: 'no answer' }

    const others = (await listModels(apiKey)).filter(model => model !== current)
    for (const model of others.slice(0, OTHERS_TO_TRY)) {
      const next = await askModel(apiKey, model, question)
      if (next.kind !== 'ok') continue
      // A busy model is fine again in a minute, so we only move away from a retired one.
      if (answer.kind === 'retired') {
        current = model
        await saveModel(model).catch(error => console.warn(`Could not save the new model: ${error}`))
      }
      return next
    }
    return { kind: 'no answer' }
  }
}

// Newest first. Only the lite ones: the full models think for 20 seconds before they answer.
export function rankModels(names: string[]) {
  const stable = names.filter(name => /^gemini-\d+(\.\d+)?-flash-lite$/.test(name))
  return stable.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
}

async function listModels(apiKey: string): Promise<string[]> {
  try {
    const response = await fetch(`${API}/models?pageSize=1000`, {
      headers: { 'x-goog-api-key': apiKey },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const { models } = await response.json()
    return rankModels(models.map((model: { name: string }) => model.name.replace('models/', '')))
  } catch (error) {
    console.warn(`Gemini gave no model list: ${error}`)
    return []
  }
}

type ModelAnswer = { kind: 'ok'; content: Content } | { kind: 'retired' | 'busy' | 'unreachable' }

async function askModel(apiKey: string, model: string, question: Question): Promise<ModelAnswer> {
  try {
    const response = await fetch(`${API}/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: question.instructions }] },
        contents: question.contents,
        tools: [{ functionDeclarations: question.tools }],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok) {
      console.warn(`Gemini ${model} refused: HTTP ${response.status}`)
      return { kind: response.status === 404 ? 'retired' : 'busy' }
    }
    const data = await response.json()
    const content = data.candidates[0].content
    return content.parts?.length > 0 ? { kind: 'ok', content } : { kind: 'busy' }
  } catch (error) {
    console.warn(`Gemini ${model} did not answer: ${error}`)
    return { kind: 'unreachable' }
  }
}
