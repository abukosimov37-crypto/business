// Корзина покупателя — в localStorage, без входа
import { useSyncExternalStore } from 'react'

export type CartItem = { variant_id: number; product_id: number; name: string; size: string; price_minor: number; thumb: string | null; qty: number; max: number }

const KEY = 'shop.cart'
let items: CartItem[] = read()
const listeners = new Set<() => void>()

function read(): CartItem[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as CartItem[]
  } catch {
    return []
  }
}

function save(next: CartItem[]) {
  items = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l())
}

export const cart = {
  add(it: Omit<CartItem, 'qty'>) {
    const has = items.find((x) => x.variant_id === it.variant_id)
    if (has) save(items.map((x) => (x.variant_id === it.variant_id ? { ...x, qty: Math.min(x.qty + 1, x.max) } : x)))
    else save([...items, { ...it, qty: 1 }])
  },
  setQty(vid: number, qty: number) {
    save(items.flatMap((x) => (x.variant_id !== vid ? [x] : qty <= 0 ? [] : [{ ...x, qty: Math.min(qty, x.max) }])))
  },
  clear: () => save([]),
}

export function useCart() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => items,
  )
}
