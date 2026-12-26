export type Slot = 'morning' | 'afternoon' | 'evening'

export type Address = { line1: string; landmark?: string; city: string; pincode: string }

export type Ndr = {
  ndr_id: string
  awb: string
  brand: string
  reason_code: string // five known ones, but the TMS will happily send us BANANA
  courier_remark: string
  attempt_no: number
  attempted_at: string
  payment_mode: string
  cod_amount: number
  customer: { name: string; phone: string; preferred_language: string | null }
  address: Address
  items: { sku: string; name: string; qty: number }[]
  status?: 'open' | 'closed' // only when you ask by awb
}

export type NdrPage = { data: Ndr[]; page: number; per_page: number; total: number; next_page: number | null }

type ParcelState = {
  awb: string
  status: string
  payment_mode: string
  address: Address
  next_attempt: { date: string; slot: Slot } | null
  opted_out: boolean
}

export type Shipment = ParcelState & {
  brand: string
  cod_amount: number
  payment_link?: string
  timeline: { at: string; event: string; detail: string }[]
}

export type WriteResult = ParcelState & { payment_link: string | null }

export type Write =
  | { action: 'reattempt'; body: { date: string; slot: Slot; note?: string } }
  | { action: 'address'; body: Address }
  | { action: 'payment-mode'; body: { mode: 'prepaid' } }
  | { action: 'rto'; body: { reason: string } }
  | { action: 'opt-out'; body: Record<string, never> }
