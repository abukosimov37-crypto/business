import { api } from './client'

export type SaleItem = {
  id: number
  variant_id: number
  product_id: number
  name: string
  size: string
  barcode: string
  quantity: number
  price_minor: number
  cost_minor?: number
  thumb_url: string | null
}

export type SaleResult = {
  id: number
  client_uuid: string | null
  sold_at: string
  seller_id: number
  seller_name: string | null
  channel: 'store' | 'online'
  status: 'completed' | 'cancelled'
  note: string
  cancelled_at: string | null
  cancel_reason: string | null
  items: SaleItem[]
  total_minor: number
  profit_minor?: number
}

export function newClientUuid(): string {
  return crypto.randomUUID?.() ?? '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
    (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16),
  )
}

/** Продажа одной пары. client_uuid защищает от двойной записи при повторе запроса */
export function sellNow(variantId: number, priceMinor?: number) {
  return api<SaleResult>('/api/sales', {
    method: 'POST',
    body: JSON.stringify({
      client_uuid: newClientUuid(),
      items: [{ variant_id: variantId, quantity: 1, ...(priceMinor !== undefined ? { price_minor: priceMinor } : {}) }],
    }),
  })
}
