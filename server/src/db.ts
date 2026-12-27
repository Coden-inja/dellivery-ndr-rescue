import { readFileSync } from 'node:fs'
import pg from 'pg'
import type { Language } from './agent/language.ts'
import type { Chat, Draft } from './agent/plan.ts'
import type { Address, Ndr, Write } from './tms/types.ts'
import type { SavedWrite } from './tms/writes.ts'

type Sender = 'customer' | 'agent' | 'desk'
export type Message = { sender: Sender; text: string }

export type StoredChat = Chat & {
  id: string
  handledBy: 'agent' | 'desk'
  language: Language
  lastMessageAt: Date | null
  hasCustomerWritten: boolean
  awb: string
  tmsKey: string | null
  brand: string
  reasonCode: string
  customerName: string
  phone: string
  address: Address
  codAmount: number
}

export type TurnResult = { draft: Draft | null; language: Language; needsDesk: boolean }

export function connect(url: string) {
  // Supabase signs its own certificate, so we have to say which one to trust.
  const ca = readFileSync(new URL('../db/prod-ca-2021.crt', import.meta.url), 'utf8')
  const pool = new pg.Pool({ connectionString: url, ssl: { ca }, max: 5 })
  // Without a listener, one dropped idle connection stops the whole server.
  pool.on('error', error => console.warn(`Lost a database connection: ${error.message}`))
  return pool
}

export type Db = ReturnType<typeof createDb>

export function createDb(pool: pg.Pool) {
  // Our own parcel gets one chat, however often someone starts it. Testers may start as many as
  // they like. The TMS account key is null for our own parcels.
  async function openChat(ndr: Ndr, tmsKey: string | null, language: Language): Promise<{ id: string; isNew: boolean }> {
    return inTransaction(async client => {
      // The update locks the row, so two clicks on "Start chat" wait for each other here.
      const saved = await client.query(
        `insert into ndrs (${NDR_COLUMNS}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         on conflict (tms_key, ndr_id) do update set address = excluded.address
         returning id`,
        toRow(ndr, tmsKey),
      )
      const ndrId = saved.rows[0].id
      if (tmsKey === null) {
        const existing = await client.query('select id from chats where ndr_id = $1', [ndrId])
        if (existing.rows[0]) return { id: existing.rows[0].id, isNew: false }
      }
      const chat = await client.query('insert into chats (ndr_id, language) values ($1, $2) returning id', [ndrId, language])
      return { id: chat.rows[0].id, isNew: true }
    })
  }

  // Returns only the ones we didn't have yet.
  async function saveNewNdrs(ndrs: Ndr[]): Promise<Ndr[]> {
    return inTransaction(async client => {
      const added: Ndr[] = []
      for (const ndr of ndrs) {
        const { rowCount } = await client.query(
          `insert into ndrs (${NDR_COLUMNS}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) on conflict do nothing`,
          toRow(ndr, null),
        )
        if (rowCount === 1) added.push(ndr)
      }
      return added
    })
  }

  async function getChat(id: string): Promise<StoredChat | undefined> {
    const { rows } = await pool.query(
      `select chats.id, chats.language, draft, outcome, handled_by as "handledBy",
         (select max(sent_at) from messages where chat_id = chats.id) as "lastMessageAt",
         exists (select 1 from messages where chat_id = chats.id and sender = 'customer') as "hasCustomerWritten",
         (select body from writes where chat_id = chats.id and action = 'reattempt' and state = 'done'
          order by created_at desc limit 1) as visit,
         awb, tms_key as "tmsKey", brand, reason_code as "reasonCode", customer_name as "customerName",
         phone, address, cod_amount as "codAmount"
       from chats join ndrs on ndrs.id = chats.ndr_id
       where chats.id = $1`,
      [id],
    )
    return rows[0]
  }

  async function getRecentMessages(chatId: string): Promise<Message[]> {
    const { rows } = await pool.query(
      'select sender, text from messages where chat_id = $1 order by sent_at desc, id desc limit 20',
      [chatId],
    )
    return rows.reverse()
  }

  async function addMessage(chatId: string, sender: Sender, text: string) {
    await pool.query('insert into messages (chat_id, sender, text) values ($1, $2, $3)', [chatId, sender, text])
  }

  // All or nothing. A plan that is gone without its booking would leave the customer waiting for a courier.
  async function saveTurn(chatId: string, result: TurnResult, saved?: SavedWrite) {
    await inTransaction(async client => {
      // Once the desk is needed it stays that way until someone there has looked.
      await client.query(
        'update chats set draft = $2, language = $3, needs_desk = needs_desk or $4 where id = $1',
        [chatId, result.draft, result.language, result.needsDesk],
      )
      if (saved) await addWrite(client, chatId, saved)
    })
  }

  // Our silence can't depend on the TMS being up, so it is saved here before we tell them.
  async function stopChat(chat: StoredChat, text: string, saved: SavedWrite) {
    await inTransaction(async client => {
      await client.query("insert into messages (chat_id, sender, text) values ($1, 'customer', $2)", [chat.id, text])
      await client.query("update chats set outcome = 'stopped', draft = null where id = $1", [chat.id])
      await addWrite(client, chat.id, saved)
      // The sandbox gives all its test parcels one phone number, so testers' chats stop one by one.
      if (chat.tmsKey === null) {
        await client.query('insert into stopped_phones (phone) values ($1) on conflict do nothing', [chat.phone])
      }
    })
  }

  // The TMS has no way to undo an opt-out, so the desk has to take these.
  async function allowChat(chat: StoredChat, text: string) {
    await inTransaction(async client => {
      await client.query("insert into messages (chat_id, sender, text) values ($1, 'customer', $2)", [chat.id, text])
      await client.query('update chats set outcome = null, needs_desk = true where id = $1', [chat.id])
      if (chat.tmsKey === null) await client.query('delete from stopped_phones where phone = $1', [chat.phone])
    })
  }

  // Chats where we spoke last, and how many of our messages are still unanswered.
  // Leaves out the testers' chats, a surprise message there would confuse their script.
  async function getSilentChats(silentSince: Date): Promise<{ id: string; unanswered: number }[]> {
    const { rows } = await pool.query(
      `select chats.id, count(messages.id)::int as unanswered
       from chats join ndrs on ndrs.id = chats.ndr_id join messages on messages.chat_id = chats.id
       where tms_key is null and handled_by = 'agent' and not needs_desk and outcome is null
         and messages.id > coalesce((select max(id) from messages old where old.chat_id = chats.id and sender = 'customer'), 0)
       group by chats.id
       having max(sent_at) < $1`,
      [silentSince],
    )
    return rows
  }

  async function markForDesk(chatId: string) {
    await pool.query('update chats set needs_desk = true where id = $1', [chatId])
  }

  async function addWrite(client: pg.PoolClient, chatId: string, { key, write }: SavedWrite) {
    await client.query('insert into writes (key, chat_id, action, body) values ($1, $2, $3, $4)', [
      key, chatId, write.action, write.body,
    ])
  }

  async function setWriteState({ key, write }: SavedWrite, state: 'done' | 'rejected') {
    await inTransaction(async client => {
      const { rows } = await client.query('update writes set state = $2 where key = $1 returning chat_id', [key, state])
      const outcome = findOutcome(write.action)
      if (state === 'done' && outcome) {
        await client.query('update chats set outcome = $2 where id = $1', [rows[0].chat_id, outcome])
      }
    })
  }

  // Leaves out writes from the last two minutes, which may still be on their way,
  // and old plans: resending "morning" after the customer moved to "evening" would undo it.
  async function getPendingWrites(): Promise<{ saved: SavedWrite; chatId: string; tmsKey: string | null }[]> {
    const { rows } = await pool.query(
      `select key, action, body, chat_id, awb, tms_key
       from writes join chats on chats.id = chat_id join ndrs on ndrs.id = chats.ndr_id
       where writes.state = 'pending' and created_at < now() - interval '2 minutes'
         and not exists (
           select 1 from writes newer
           where newer.chat_id = writes.chat_id and newer.created_at > writes.created_at
             and newer.action in (writes.action, 'rto', 'opt-out')
         )
       order by created_at`,
    )
    return rows.map(({ key, awb, action, body, chat_id, tms_key }) => ({
      saved: { key, awb, write: { action, body } },
      chatId: chat_id,
      tmsKey: tms_key,
    }))
  }

  // The key of this same change, when the TMS hasn't answered yet and nothing newer replaced it.
  async function findWaitingKey(chatId: string, { action, body }: Write): Promise<string | undefined> {
    const { rows } = await pool.query(
      `select key, state = 'pending' and action = $2 and body = $3 as "isSameAndWaiting"
       from writes where chat_id = $1 and action in ($2, 'rto', 'opt-out')
       order by created_at desc limit 1`,
      [chatId, action, body],
    )
    return rows[0]?.isSameAndWaiting ? rows[0].key : undefined
  }

  async function isStopped(phone: string) {
    const { rowCount } = await pool.query('select 1 from stopped_phones where phone = $1', [phone])
    return rowCount === 1
  }

  const getModel = (provider: 'gemini' | 'groq') => getSetting(`${provider}_model`)
  const saveModel = (provider: 'gemini' | 'groq', model: string) => saveSetting(`${provider}_model`, model)
  const isBacklogLoaded = async () => (await getSetting('backlog_loaded')) === 'yes'
  const markBacklogLoaded = () => saveSetting('backlog_loaded', 'yes')

  async function getSetting(name: string): Promise<string | undefined> {
    const { rows } = await pool.query('select value from settings where name = $1', [name])
    return rows[0]?.value
  }

  async function saveSetting(name: string, value: string) {
    await pool.query(
      `insert into settings (name, value) values ($1, $2)
       on conflict (name) do update set value = excluded.value`,
      [name, value],
    )
  }

  async function inTransaction<Result>(work: (client: pg.PoolClient) => Promise<Result>) {
    const client = await pool.connect()
    try {
      await client.query('begin')
      const result = await work(client)
      await client.query('commit')
      return result
    } catch (error) {
      await client.query('rollback')
      throw error
    } finally {
      client.release()
    }
  }

  return {
    openChat, getChat, getRecentMessages, addMessage, saveTurn, setWriteState, getPendingWrites, findWaitingKey, getSilentChats, markForDesk,
    isStopped, stopChat, allowChat, getModel, saveModel, saveNewNdrs, isBacklogLoaded, markBacklogLoaded,
  }
}

const NDR_COLUMNS =
  'ndr_id, awb, tms_key, brand, reason_code, customer_name, phone, language, address, cod_amount, failed_at'

function toRow(ndr: Ndr, tmsKey: string | null) {
  const { customer } = ndr
  return [
    ndr.ndr_id, ndr.awb, tmsKey, ndr.brand, ndr.reason_code, customer.name, customer.phone,
    customer.preferred_language, ndr.address, ndr.cod_amount, ndr.attempted_at,
  ]
}

function findOutcome(action: string) {
  if (action === 'reattempt') return 'booked'
  if (action === 'rto') return 'returned'
  return undefined
}
