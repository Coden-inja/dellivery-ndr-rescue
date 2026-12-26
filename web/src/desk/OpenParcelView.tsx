import { useCallback, useEffect, useState } from 'react'
import { ApiError, getParcel, getTmsView, type OpenParcel, type TmsView } from '../api.ts'
import { Conversation } from './Conversation.tsx'
import { Details } from './Details.tsx'

const CHECK_EVERY_MS = 4_000

export function OpenParcelView({ parcelId }: { parcelId: string }) {
  const [open, setOpen] = useState<OpenParcel>()
  const [tms, setTms] = useState<TmsView>()
  const [problem, setProblem] = useState('')

  const refresh = useCallback(async () => setOpen(await getParcel(parcelId)), [parcelId])

  useEffect(() => {
    // The list on the left already says when the connection is gone.
    const refreshQuietly = () => refresh().catch(() => {})
    refreshQuietly()
    const timer = setInterval(refreshQuietly, CHECK_EVERY_MS)
    return () => clearInterval(timer)
  }, [refresh])

  // The TMS allows 30 calls a minute, so we ask it only when one of our writes got through.
  const writesDone = open?.writes.filter(write => write.state === 'done').length
  useEffect(() => {
    if (writesDone === undefined) return
    getTmsView(parcelId).then(setTms).catch(() => {})
  }, [parcelId, writesDone])

  async function run(action: () => Promise<unknown>) {
    setProblem('')
    try {
      await action()
      await refresh()
      return true
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : "The server doesn't answer. Try again.")
      return false
    }
  }

  if (!open) return <p className="desk-empty">Opening…</p>
  return (
    <>
      <Conversation open={open} problem={problem} run={run} />
      <Details open={open} tms={tms} />
    </>
  )
}
