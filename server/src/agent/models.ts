import type { AskLlm, Content, Question } from './gemini.ts'

const OTHERS_TO_TRY = 2

export type ModelAnswer = { kind: 'ok'; content: Content } | { kind: 'retired' | 'busy' | 'unreachable' }

type Provider = {
  savedModel: string | undefined
  firstModel: string
  askModel: (model: string, question: Question) => Promise<ModelAnswer>
  listModels: () => Promise<string[]> // best first
  saveModel: (model: string) => Promise<void>
}

// Google and Groq retire models every few months. We stay on one that works, and only
// ask what else exists when it is refused. saveModel makes the switch survive a restart.
export function stayOnWorkingModel({ savedModel, firstModel, askModel, listModels, saveModel }: Provider): AskLlm {
  let current = savedModel ?? firstModel

  return async function ask(question) {
    const answer = await askModel(current, question)
    if (answer.kind === 'ok') return answer
    // Another model won't help when we can't reach them at all.
    if (answer.kind === 'unreachable') return { kind: 'no answer' }

    const others = (await listModels()).filter(model => model !== current)
    for (const model of others.slice(0, OTHERS_TO_TRY)) {
      const next = await askModel(model, question)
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

// Asks the first one, and the second only when the first has no answer.
export function withBackup(first: AskLlm, second: AskLlm): AskLlm {
  return async question => {
    const answer = await first(question)
    return answer.kind === 'ok' ? answer : second(question)
  }
}
