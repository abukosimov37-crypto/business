import { api, ApiError } from './client'
import { enqueueSale } from '../offline/queue'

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
  payments: { method: 'cash' | 'card' | 'transfer'; amount_minor: number }[]
  debt_minor: number
}

export type PaymentChoice = {
  method: 'cash' | 'card' | 'transfer' | 'credit'
  prepaid_minor?: number
  prepaid_method?: 'cash' | 'card' | 'transfer'
  customer_name?: string
  customer_phone?: string
  due_date?: string
  installments?: number
}

export function newClientUuid(): string {
  return crypto.randomUUID?.() ?? '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
    (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16),
  )
}

export type SellOutcome = { kind: 'online'; sale: SaleResult } | { kind: 'queued'; total_minor: number }

/**
 * Продажа одной пары. Нет сети — продажа сохраняется на телефоне и уйдёт позже.
 * client_uuid защищает от двойной записи, если ответ сервера потерялся.
 */
export async function sellNow(
  ownerId: number,
  v: { id: number; price_minor: number; size: string },
  productName: string,
  priceMinor?: number,
  payment?: PaymentChoice,
): Promise<SellOutcome> {
  const payload = {
    client_uuid: newClientUuid(),
    items: [{ variant_id: v.id, quantity: 1, ...(priceMinor !== undefined ? { price_minor: priceMinor } : {}) }],
    sold_at: new Date().toISOString(),
    ...(payment ? { payment } : {}),
  }
  try {
    return { kind: 'online', sale: await api<SaleResult>('/api/sales', { method: 'POST', body: JSON.stringify(payload) }) }
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== 'network') throw e
    const total = priceMinor ?? v.price_minor
    await enqueueSale({ client_uuid: payload.client_uuid, payload, owner_id: ownerId, label: `${productName} · ${v.size}`, total_minor: total })
    return { kind: 'queued', total_minor: total }
  }
}
