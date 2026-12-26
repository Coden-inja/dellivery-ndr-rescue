import { randomUUID } from 'node:crypto'
import type { TmsClient } from './client.ts'
import { TmsRejected } from './http.ts'
import type { Write, WriteResult } from './types.ts'

export type SavedWrite = {
  key: string
  awb: string
  write: Write
  state: 'pending' | 'done' | 'rejected'
}

export type WriteStore = {
  add: (saved: SavedWrite) => Promise<void>
  setState: (key: string, state: 'done' | 'rejected') => Promise<void>
  getPending: () => Promise<SavedWrite[]>
}

// The key is saved before anything is sent. If we crash halfway, the restart
// finds it and repeats the same request instead of booking a second one.
export async function submitWrite(tms: TmsClient, store: WriteStore, awb: string, write: Write) {
  const saved: SavedWrite = { key: createKey(awb), awb, write, state: 'pending' }
  await store.add(saved)
  return sendSavedWrite(tms, store, saved)
}

export async function sendSavedWrite(tms: TmsClient, store: WriteStore, saved: SavedWrite): Promise<WriteResult> {
  try {
    const result = await tms.write(saved.awb, saved.write, saved.key)
    await store.setState(saved.key, 'done')
    return result
  } catch (error) {
    // A clear no is final. Anything else stays pending, because it may have worked.
    if (error instanceof TmsRejected) await store.setState(saved.key, 'rejected')
    throw error
  }
}

// Random on purpose. A key made from the date and slot breaks when a customer
// goes morning, evening, morning: the third write looks like the first, the TMS
// repeats its old answer, and the parcel stays on evening.
function createKey(awb: string) {
  return `${awb}:${randomUUID()}`
}
