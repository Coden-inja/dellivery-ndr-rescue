import type pg from 'pg'

export const PARCEL_STATUSES = ['needs desk', 'chatting', 'booked', 'cancelled', 'stopped', 'not contacted'] as const
export type ParcelStatus = (typeof PARCEL_STATUSES)[number]

const PER_PAGE = 50

// Parcels from the test endpoints are left out of everything the desk sees.
const PARCELS = `
  select ndrs.id, awb, brand, reason_code as "reasonCode", customer_name as "customerName", phone,
    ndrs.language as "tmsLanguage", address, cod_amount as "codAmount", failed_at as "failedAt",
    chats.id as "chatId", handled_by as "handledBy", draft,
    case
      when chats.id is null then 'not contacted'
      when outcome = 'stopped' then 'stopped'
      when needs_desk or handled_by = 'desk' then 'needs desk'
      when outcome = 'booked' then 'booked'
      when outcome = 'returned' then 'cancelled'
      else 'chatting'
    end as status,
    last_message.text as "lastMessage", last_message.sent_at as "lastMessageAt"
  from ndrs left join chats on chats.ndr_id = ndrs.id
    left join lateral (
      select text, sent_at from messages where chat_id = chats.id order by messages.id desc limit 1
    ) last_message on true
  where tms_key is null`

export type DeskDb = ReturnType<typeof createDeskDb>

export function createDeskDb(pool: pg.Pool) {
  async function listParcels({ status, search, page }: { status: ParcelStatus | null; search: string; page: number }) {
    const { rows } = await pool.query(
      `with parcels as (${PARCELS})
       select *, count(*) over ()::int as total from parcels
       where ($1::text is null or status = $1)
         and ($2 = '' or awb ilike '%' || $2 || '%' or "customerName" ilike '%' || $2 || '%' or phone like '%' || $2 || '%')
       order by "lastMessageAt" desc nulls last, "failedAt" desc, id
       limit ${PER_PAGE} offset $3`,
      [status, search, (page - 1) * PER_PAGE],
    )
    const total: number = rows[0]?.total ?? 0
    return { parcels: rows.map(({ total, ...parcel }) => parcel), pages: Math.ceil(total / PER_PAGE) }
  }

  async function getParcel(id: number) {
    const { rows } = await pool.query(`with parcels as (${PARCELS}) select * from parcels where id = $1`, [id])
    return rows[0]
  }

  async function getMessages(chatId: string) {
    const { rows } = await pool.query(
      'select id, sender, text, sent_at as "sentAt" from messages where chat_id = $1 order by messages.id',
      [chatId],
    )
    return rows
  }

  // What we asked the TMS to change, including what it never confirmed.
  async function getWrites(chatId: string) {
    const { rows } = await pool.query(
      'select action, body, state, created_at as "createdAt" from writes where chat_id = $1 order by created_at',
      [chatId],
    )
    return rows
  }

  async function getNumbers() {
    const statuses = await pool.query(`with parcels as (${PARCELS}) select status, count(*)::int from parcels group by status`)
    const byStatus = Object.fromEntries(statuses.rows.map(row => [row.status, row.count]))

    // From our first message to the customer's yes. "Booked" is as far as the TMS lets us see.
    const { rows } = await pool.query(
      `select count(*)::int as contacted,
         count(*) filter (where outcome in ('booked', 'returned'))::int as resolved,
         count(*) filter (where outcome = 'booked')::int as booked,
         percentile_cont(0.5) within group (order by extract(epoch from solved_at - started_at) / 60) as "medianMinutes"
       from chats join ndrs on ndrs.id = chats.ndr_id
         cross join lateral (select min(sent_at) as started_at from messages where chat_id = chats.id) first_message
         cross join lateral (
           select max(created_at) as solved_at from writes
           where chat_id = chats.id and state = 'done' and action in ('reattempt', 'rto')
         ) last_write
       where tms_key is null`,
    )
    return { byStatus, ...rows[0] }
  }

  async function setHandler(chatId: string, handledBy: 'agent' | 'desk') {
    // The next "haan" may answer the desk's question, so an old plan has to be shown again first.
    await pool.query(
      `update chats set handled_by = $2, needs_desk = false, draft = draft || '{"isShown": false}' where id = $1`,
      [chatId, handledBy],
    )
  }

  return { listParcels, getParcel, getMessages, getWrites, getNumbers, setHandler }
}
