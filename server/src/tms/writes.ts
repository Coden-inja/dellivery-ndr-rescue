import { randomUUID } from 'node:crypto'
import type { TmsClient } from './client.ts'
import { TmsRejected } from './http.ts'
import type { Write, WriteResult } from './types.ts'

export type SavedWrite = { key: string; awb: string; write: Write }

export type SetWriteState = (saved: SavedWrite, state: 'done' | 'rejected') => Promise<void>

// Save this in the database before you send it. If we crash halfway, the restart
// finds it and repeats the same request instead of booking a second one.
//
// The key is random on purpose. A key made from the date and slot breaks when a
// customer goes morning, evening, morning: the third write looks like the first,
// the TMS repeats its old answer, and the parcel stays on evening.
export function prepareWrite(awb: string, write: Write): SavedWrite {
  return { key: `${awb}:${randomUUID()}`, awb, write }
}

export async function sendSavedWrite(tms: TmsClient, setState: SetWriteState, saved: SavedWrite): Promise<WriteResult> {
  try {
    const result = await tms.write(saved.awb, saved.write, saved.key)
    await setState(saved, 'done')
    return result
  } catch (error) {
    // A clear no is final. Anything else stays pending, because it may have worked.
    if (error instanceof TmsRejected) await setState(saved, 'rejected')
    throw error
  }
}
