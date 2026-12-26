import type { SavedWrite, WriteStore } from '../src/tms/writes.ts'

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

export function createMemoryStore() {
  const rows: SavedWrite[] = []
  const store: WriteStore = {
    add: async saved => {
      rows.push(saved)
    },
    setState: async (key, state) => {
      const row = rows.find(saved => saved.key === key)
      if (row) row.state = state
    },
    getPending: async () => rows.filter(saved => saved.state === 'pending'),
  }
  return { ...store, getStates: () => rows.map(saved => saved.state) }
}
