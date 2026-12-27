import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { Message, StoredChat } from '../src/db.ts'
import type { Ndr, Write } from '../src/tms/types.ts'
import type { SavedWrite } from '../src/tms/writes.ts'

// The same functions as db.ts for the agent, kept in memory.
export function createMemoryDb(now: () => number) {
  const chats = new Map<string, StoredChat & { needsDesk: boolean }>()
  const messages: { chatId: string; sender: Message['sender']; text: string }[] = []
  const writes: { saved: SavedWrite; chatId: string; state: string }[] = []
  const stoppedPhones = new Set<string>()
  const knownNdrs = new Set<string>()
  let backlogLoaded = false

  async function addMessage(chatId: string, sender: Message['sender'], text: string) {
    messages.push({ chatId, sender, text })
    const chat = chats.get(chatId)!
    chat.lastMessageAt = new Date(now())
    if (sender === 'customer') chat.hasCustomerWritten = true
  }

  return {
    chats,
    messages,
    writes,
    addMessage,
    openChat: async (ndr: Ndr, tmsKey: string | null, language: StoredChat['language']) => {
      const existing = [...chats.values()].find(chat => chat.awb === ndr.awb && tmsKey === null)
      if (existing) return { id: existing.id, isNew: false }
      const id = randomUUID()
      chats.set(id, {
        id, tmsKey, language, draft: null, outcome: null, visit: null, handledBy: 'agent', needsDesk: false,
        lastMessageAt: null, hasCustomerWritten: false, awb: ndr.awb, brand: ndr.brand, reasonCode: ndr.reason_code,
        customerName: ndr.customer.name, phone: ndr.customer.phone, address: ndr.address, codAmount: ndr.cod_amount,
      })
      return { id, isNew: true }
    },
    saveNewNdrs: async (ndrs: Ndr[]) => {
      const added = ndrs.filter(ndr => !knownNdrs.has(ndr.ndr_id))
      added.forEach(ndr => knownNdrs.add(ndr.ndr_id))
      return added
    },
    isBacklogLoaded: async () => backlogLoaded,
    markBacklogLoaded: async () => {
      backlogLoaded = true
    },
    getRecentMessages: async (id: string) => messages.filter(message => message.chatId === id).slice(-10),
    getChat: async (id: string) => structuredClone(chats.get(id)),
    saveTurn: async (
      chatId: string,
      result: Pick<StoredChat, 'draft' | 'language'> & { needsDesk: boolean },
      saved?: SavedWrite,
    ) => {
      const chat = chats.get(chatId)!
      Object.assign(chat, result, { needsDesk: chat.needsDesk || result.needsDesk })
      if (saved) writes.push({ saved, chatId, state: 'pending' })
    },
    stopChat: async (chat: StoredChat, text: string, saved: SavedWrite) => {
      Object.assign(chats.get(chat.id)!, { outcome: 'stopped', draft: null })
      writes.push({ saved, chatId: chat.id, state: 'pending' })
      if (chat.tmsKey === null) stoppedPhones.add(chat.phone)
      await addMessage(chat.id, 'customer', text)
    },
    allowChat: async (chat: StoredChat, text: string) => {
      Object.assign(chats.get(chat.id)!, { outcome: null, needsDesk: true })
      stoppedPhones.delete(chat.phone)
      await addMessage(chat.id, 'customer', text)
    },
    isStopped: async (phone: string) => stoppedPhones.has(phone),
    getSilentChats: async (silentSince: Date) =>
      [...chats.values()]
        .filter(chat => !chat.needsDesk && !chat.outcome && chat.handledBy === 'agent' && chat.lastMessageAt! < silentSince)
        .map(({ id }) => {
          const senders = messages.filter(message => message.chatId === id).map(message => message.sender)
          return { id, unanswered: senders.length - 1 - senders.lastIndexOf('customer') }
        })
        .filter(({ unanswered }) => unanswered > 0),
    markForDesk: async (chatId: string) => {
      chats.get(chatId)!.needsDesk = true
    },
    findWaitingKey: async (chatId: string, { action, body }: Write) => {
      const newest = writes.findLast(row => row.chatId === chatId && [action, 'rto', 'opt-out'].includes(row.saved.write.action))
      const isSame = newest?.saved.write.action === action && isDeepStrictEqual(newest.saved.write.body, body)
      return isSame && newest.state === 'pending' ? newest.saved.key : undefined
    },
    getPendingWrites: async () =>
      writes
        .filter(row => row.state === 'pending')
        .map(({ saved, chatId }) => ({ saved, chatId, tmsKey: chats.get(chatId)!.tmsKey })),
    setWriteState: async (saved: SavedWrite, state: 'done' | 'rejected') => {
      const row = writes.find(row => row.saved.key === saved.key)!
      row.state = state
      const outcomes = { reattempt: 'booked', rto: 'returned' } as const
      const { action } = saved.write
      if (state === 'done' && saved.write.action === 'reattempt') chats.get(row.chatId)!.visit = saved.write.body
      if (state === 'done' && (action === 'reattempt' || action === 'rto')) chats.get(row.chatId)!.outcome = outcomes[action]
    },
  }
}
