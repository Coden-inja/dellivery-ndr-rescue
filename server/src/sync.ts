import type { createAgent } from './agent/agent.ts'
import type { Db } from './db.ts'
import type { TmsClient } from './tms/client.ts'
import type { Ndr } from './tms/types.ts'

type Parts = {
  db: Pick<Db, 'saveNewNdrs' | 'isBacklogLoaded' | 'markBacklogLoaded'>
  tms: Pick<TmsClient, 'readOpenNdrs'>
  startChat: ReturnType<typeof createAgent>['startChat']
}

// The first run copies the old failed deliveries and messages nobody. Those people
// have waited for days, so the desk picks whom to contact. After that, every new
// failed delivery gets a chat right away.
export async function syncNdrs({ db, tms, startChat }: Parts) {
  const isBacklogLoaded = await db.isBacklogLoaded()

  await tms.readOpenNdrs(async ndrs => {
    const added = await db.saveNewNdrs(ndrs)
    if (!isBacklogLoaded) return 'next page'

    for (const ndr of added) await tryToStart(ndr)
    // New ones land at the end and we read from the end, so the rest is known.
    return added.length > 0 ? 'next page' : 'stop'
  })

  if (!isBacklogLoaded) await db.markBacklogLoaded()

  async function tryToStart({ awb }: Ndr) {
    try {
      await startChat(awb, null)
    } catch (error) {
      console.warn(`Could not start the chat for ${awb}, the desk can: ${error}`)
    }
  }
}
