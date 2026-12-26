export type Message = {
  id: string
  sender: 'customer' | 'agent' | 'desk'
  text: string
  sentAt: string
}

export type CustomerChat = {
  awb: string
  brand: string
  language: 'en' | 'hi' | 'hinglish' | 'ta'
  choices: string[]
  messages: Message[]
}

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export const getChat = (id: string): Promise<CustomerChat> => call('GET', `/chat/${id}`)
export const sendMessage = (id: string, text: string) => call('POST', `/chat/${id}/messages`, { text })

export type ParcelStatus = 'needs desk' | 'chatting' | 'booked' | 'cancelled' | 'stopped' | 'not contacted'
export type Address = { line1: string; landmark?: string; city: string; pincode: string }

export type Parcel = {
  id: string
  awb: string
  brand: string
  reasonCode: string
  customerName: string
  phone: string
  tmsLanguage: string | null
  address: Address
  codAmount: number
  chatId: string | null
  handledBy: 'agent' | 'desk' | null
  status: ParcelStatus
  lastMessage: string | null
  lastMessageAt: string | null
  failedAt: string
}

export type Write = {
  action: string
  body: { date?: string; slot?: string; line1?: string; pincode?: string; reason?: string }
  state: 'pending' | 'done' | 'rejected'
  createdAt: string
}

export type OpenParcel = { parcel: Parcel; messages: Message[]; writes: Write[] }

export type TmsView = {
  status: string
  nextAttempt: { date: string; slot: string } | null
  paymentMode: string
  address: Address
  timeline: { at: string; event: string; detail: string }[]
}

export type Numbers = {
  byStatus: { [status in ParcelStatus]?: number }
  contacted: number
  resolved: number
  booked: number
  medianMinutes: number | null
}

export type ParcelFilter = { status: ParcelStatus | null; search: string; page: number }

export const logIn = (password: string) => call('POST', '/desk/login', { password })
export const getNumbers = (): Promise<Numbers> => call('GET', '/desk/numbers')
export const getParcel = (id: string): Promise<OpenParcel> => call('GET', `/desk/parcels/${id}`)
export const getTmsView = (id: string): Promise<TmsView> => call('GET', `/desk/parcels/${id}/tms`)
export const startChat = (parcelId: string) => call('POST', `/desk/parcels/${parcelId}/start`)
export const takeOver = (chatId: string) => call('POST', `/desk/chats/${chatId}/take-over`)
export const giveBack = (chatId: string) => call('POST', `/desk/chats/${chatId}/give-back`)
export const sendAsDesk = (chatId: string, text: string) => call('POST', `/desk/chats/${chatId}/messages`, { text })

export function listParcels({ status, search, page }: ParcelFilter): Promise<{ parcels: Parcel[]; pages: number }> {
  const query = new URLSearchParams({ status: status ?? '', search, page: String(page) })
  return call('GET', `/desk/parcels?${query}`)
}

async function call(method: 'GET' | 'POST', path: string, body?: unknown) {
  const response = await fetch(`/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (response.status === 204) return undefined
  const answer = await response.json().catch(() => ({ error: 'The server did not answer properly' }))
  if (!response.ok) throw new ApiError(response.status, answer.error)
  return answer
}
