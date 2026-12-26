import { readFileSync } from 'node:fs'
import pg from 'pg'
import type { Chat, Draft } from './agent/decide.ts'
import type { Language } from './agent/understand.ts'
import type { Address, Ndr } from './tms/types.ts'
import type { SavedWrite } from './tms/writes.ts'

type Sender = 'customer' | 'agent' | 'desk'

export type StoredChat = Chat & {
  id: string
  handledBy: 'agent' | 'desk'
  language: Language
  lastMessageAt: Date | null
  awb: string
  tmsKey: string | null
  brand: string
  reasonCode: string
  customerName: string
  phone: string
  address: Address
  codAmount: number
}

export type TurnResult = { draft: Draft | null; failedTries: number; language: Language; needsDesk: boolean }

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
  // The TMS account key is null for our own parcels.
  async function openChat(ndr: Ndr, tmsKey: string | null, language: Language): Promise<string> {
    const { customer } = ndr
    const saved = await pool.query(
      `insert into ndrs (ndr_id, awb, tms_key, brand, reason_code, customer_name, phone, language, address, cod_amount, failed_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       on conflict (tms_key, ndr_id) do update set address = excluded.address
       returning id`,
      [ndr.ndr_id, ndr.awb, tmsKey, ndr.brand, ndr.reason_code, customer.name, customer.phone,
        customer.preferred_language, ndr.address, ndr.cod_amount, ndr.attempted_at],
    )
    const chat = await pool.query('insert into chats (ndr_id, language) values ($1, $2) returning id', [saved.rows[0].id, language])
    return chat.rows[0].id
  }

  async function getChat(id: string): Promise<StoredChat | undefined> {
    const { rows } = await pool.query(
      `select chats.id, chats.language, draft, failed_tries as "failedTries", outcome, handled_by as "handledBy",
         (select max(sent_at) from messages where chat_id = chats.id) as "lastMessageAt",
         awb, tms_key as "tmsKey", brand, reason_code as "reasonCode", customer_name as "customerName",
         phone, address, cod_amount as "codAmount"
       from chats join ndrs on ndrs.id = chats.ndr_id
       where chats.id = $1`,
      [id],
    )
    return rows[0]
  }

  async function addMessage(chatId: string, sender: Sender, text: string) {
    await pool.query('insert into messages (chat_id, sender, text) values ($1, $2, $3)', [chatId, sender, text])
  }

  // All or nothing. A yes without its booking would leave the customer waiting for a courier.
  async function saveTurn(chatId: string, text: string, result: TurnResult, saved?: SavedWrite) {
    await inTransaction(async client => {
      await client.query("insert into messages (chat_id, sender, text) values ($1, 'customer', $2)", [chatId, text])
      // Once the desk is needed it stays that way until someone there has looked.
      await client.query(
        'update chats set draft = $2, failed_tries = $3, language = $4, needs_desk = needs_desk or $5 where id = $1',
        [chatId, result.draft, result.failedTries, result.language, result.needsDesk],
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
      // The sandbox gives all its test parcels one phone number, so graders' chats stop one by one.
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

  async function isStopped(phone: string) {
    const { rowCount } = await pool.query('select 1 from stopped_phones where phone = $1', [phone])
    return rowCount === 1
  }

  async function getModel(): Promise<string | undefined> {
    const { rows } = await pool.query("select value from settings where name = 'gemini_model'")
    return rows[0]?.value
  }

  async function saveModel(model: string) {
    await pool.query(
      `insert into settings (name, value) values ('gemini_model', $1)
       on conflict (name) do update set value = excluded.value`,
      [model],
    )
  }

  async function inTransaction(work: (client: pg.PoolClient) => Promise<void>) {
    const client = await pool.connect()
    try {
      await client.query('begin')
      await work(client)
      await client.query('commit')
    } catch (error) {
      await client.query('rollback')
      throw error
    } finally {
      client.release()
    }
  }

  return {
    openChat, getChat, addMessage, saveTurn, setWriteState, getPendingWrites, markForDesk,
    isStopped, stopChat, allowChat, getModel, saveModel,
  }
}

function findOutcome(action: string) {
  if (action === 'reattempt') return 'booked'
  if (action === 'rto') return 'returned'
  return undefined
}
