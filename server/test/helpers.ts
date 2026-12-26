import type { TmsClient } from '../src/tms/client.ts'
import type { Write } from '../src/tms/types.ts'
import { prepareWrite, sendSavedWrite, type SavedWrite, type SetWriteState } from '../src/tms/writes.ts'

// Sleeping moves the clock instead of making us wait.
export function createTestClock() {
  const start = Date.parse('2026-12-28T06:00:00Z')
  let time = start
  return {
    now: () => time,
    sleep: async (ms: number) => {
      time += ms
    },
    elapsed: () => time - start,
  }
}

// The database's job, in memory.
export function createMemoryStore() {
  const rows: { saved: SavedWrite; state: string }[] = []
  const setState: SetWriteState = async (saved, state) => {
    const row = rows.find(row => row.saved.key === saved.key)
    if (row) row.state = state
  }
  return {
    setState,
    submit: (tms: TmsClient, awb: string, write: Write) => {
      const saved = prepareWrite(awb, write)
      rows.push({ saved, state: 'pending' })
      return sendSavedWrite(tms, setState, saved)
    },
    getPending: () => rows.filter(row => row.state === 'pending').map(row => row.saved),
    getStates: () => rows.map(row => row.state),
  }
}
