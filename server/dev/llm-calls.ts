// Google and Groq both tell us how many tokens a call used. The app has no use for that number,
// but the ₹ cost needs it. So the eval reads it on the way past, and waits between calls because
// the free plans only allow a few per minute.

const PAUSE_MS = 4_500

export type LlmCall = { by: 'gemini' | 'groq'; tokensIn: number; tokensOut: number; ms: number }

export function watchLlmCalls() {
  const realFetch = globalThis.fetch
  let calls: LlmCall[] = []
  let lastCallAt = 0

  globalThis.fetch = async (input, init) => {
    const url = String(input)
    const by = url.includes(':generateContent') ? 'gemini' : url.includes('/chat/completions') ? 'groq' : undefined
    if (!by) return realFetch(input, init)

    const wait = lastCallAt + PAUSE_MS - Date.now()
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait))
    lastCallAt = Date.now()
    const response = await realFetch(input, { ...init, signal: AbortSignal.timeout(20_000) })
    if (response.ok) calls.push({ by, ms: Date.now() - lastCallAt, ...readTokens(await response.clone().json()) })
    return response
  }

  return {
    get: () => calls,
    reset: () => {
      calls = []
    },
  }
}

function readTokens({ usageMetadata: google, usage: groq }: any) {
  if (groq) return { tokensIn: groq.prompt_tokens, tokensOut: groq.completion_tokens }
  return { tokensIn: google.promptTokenCount, tokensOut: google.candidatesTokenCount + (google.thoughtsTokenCount ?? 0) }
}
