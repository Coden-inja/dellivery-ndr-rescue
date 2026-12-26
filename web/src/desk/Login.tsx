import { useState, type FormEvent } from 'react'
import { ApiError, logIn } from '../api.ts'

export function Login({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState('')
  const [problem, setProblem] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    try {
      await logIn(password)
      onSuccess()
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : "The server doesn't answer. Try again.")
    }
  }

  return (
    <form className="login" onSubmit={submit}>
      <img src="/santa-face.png" alt="" />
      <h1>Dellivery desk</h1>
      <label htmlFor="password">Password</label>
      <input id="password" type="password" value={password} onChange={event => setPassword(event.target.value)} autoFocus />
      {problem && <p role="alert">{problem}</p>}
      <button className="button primary" disabled={!password}>Open the desk</button>
    </form>
  )
}
