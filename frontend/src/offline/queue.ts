// Офлайн-режим (ТЗ, раздел 8):
// * продажа без сети сохраняется в IndexedDB со статусом «ожидает отправки»;
// * у каждой записи свой client_uuid — повторная отправка не создаёт дубль;
// * при появлении сети очередь уходит на сервер; отклонённые остаются видны;
// * справочник товаров хранится на телефоне, чтобы сканер работал без интернета.
import { useSyncExternalStore } from 'react'
import { api, ApiError } from '../api/client'
import type { Product, Variant } from '../api/types'
import { idb, STORES } from './idb'

export type QueuedSale = {
  client_uuid: string
  payload: { client_uuid: string; items: { variant_id: number; quantity: number; price_minor?: number }[]; sold_at: string; payment?: unknown }
  label: string
  total_minor: number
  owner_id: number // кто продал: отправляем только под его входом
  created_at: string
  status: 'pending' | 'rejected'
  error?: string
  available?: number
}

type Snapshot = { pending: number; rejected: number; items: QueuedSale[]; syncing: boolean; catalogAt: string | null }

let snap: Snapshot = { pending: 0, rejected: 0, items: [], syncing: false, catalogAt: null }
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

async function refreshSnapshot(extra: Partial<Snapshot> = {}) {
  let items: QueuedSale[] = []
  try {
    items = (await idb.all<QueuedSale>(STORES.queue)).sort((a, b) => a.created_at.localeCompare(b.created_at))
  } catch {
    /* IndexedDB недоступна (приватный режим) */
  }
  snap = {
    ...snap,
    ...extra,
    items,
    pending: items.filter((i) => i.status === 'pending').length,
    rejected: items.filter((i) => i.status === 'rejected').length,
  }
  emit()
}

export function useOfflineQueue(): Snapshot {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => snap,
  )
}

export async function enqueueSale(q: Omit<QueuedSale, 'status' | 'created_at'>) {
  await idb.put(STORES.queue, { ...q, status: 'pending', created_at: new Date().toISOString() })
  // Остаток в сохранённом справочнике тоже уменьшаем — чтобы не продать пару дважды без сети
  for (const it of q.payload.items) await bumpCatalogStock(it.variant_id, -it.quantity)
  await refreshSnapshot()
}

export async function dismissSale(uuid: string) {
  await idb.del(STORES.queue, uuid)
  await refreshSnapshot()
}

let syncing: Promise<void> | null = null

/** Отправляет очередь по одной продаже, в порядке создания */
export function syncQueue(): Promise<void> {
  syncing ??= (async () => {
    await refreshSnapshot({ syncing: true })
    let changed = false
    for (const item of snap.items.filter((i) => i.status === 'pending' && i.owner_id === currentUser)) {
      try {
        await api('/api/sales', { method: 'POST', body: JSON.stringify(item.payload), headers: { 'X-Offline-Sync': '1' } })
        await idb.del(STORES.queue, item.client_uuid)
        changed = true
      } catch (e) {
        if (e instanceof ApiError && [403, 404, 409, 422].includes(e.status)) {
          await idb.put(STORES.queue, { ...item, status: 'rejected', error: e.code, available: e.data.available as number | undefined })
          changed = true
        } else break // нет сети или сервер недоступен — попробуем позже
      }
    }
    await refreshSnapshot({ syncing: false })
    if (changed) refreshCatalog().catch(() => {})
  })().finally(() => {
    syncing = null
  })
  return syncing
}

// ------------------------------------------------------------ справочник

type Catalog = { at: string; items: Product[] }
let memCatalog: Catalog | null = null

async function loadCatalog(): Promise<Catalog | null> {
  if (memCatalog) return memCatalog
  try {
    memCatalog = (await idb.get<Catalog>(STORES.kv, 'catalog')) ?? null
  } catch {
    memCatalog = null
  }
  return memCatalog
}

export async function refreshCatalog() {
  const r = await api<{ items: Product[] }>('/api/catalog/offline')
  memCatalog = { at: new Date().toISOString(), items: r.items }
  await idb.put(STORES.kv, memCatalog, 'catalog')
  await refreshSnapshot({ catalogAt: memCatalog.at })
  prefetchThumbs(r.items).catch(() => {})
}

async function bumpCatalogStock(variantId: number, delta: number) {
  const c = await loadCatalog()
  if (!c) return
  for (const p of c.items) {
    const v = p.variants.find((x) => x.id === variantId)
    if (v) {
      v.stock = Math.max(0, v.stock + delta)
      p.total_stock = p.variants.reduce((a, x) => a + x.stock, 0)
      await idb.put(STORES.kv, c, 'catalog')
      return
    }
  }
}

/** Поиск по штрихкоду в сохранённом справочнике (когда нет сети) */
export async function findOffline(barcode: string): Promise<{ variant: Variant; product: Product } | null> {
  const c = await loadCatalog()
  for (const p of c?.items ?? []) {
    const v = p.variants.find((x) => x.barcode === barcode)
    // Копия: справочник меняется при продаже без сети, карточка не должна меняться вместе с ним
    if (v) return structuredClone({ variant: v, product: p })
  }
  return null
}

/** Фото-превью в кэш браузера, чтобы они были видны без сети (по одному, не спеша) */
async function prefetchThumbs(items: Product[]) {
  if (!('caches' in window)) return
  const cache = await caches.open('thumbs')
  for (const p of items.slice(0, 1500)) {
    const url = p.photos[0]?.thumb_url
    if (!url || (await cache.match(url))) continue
    try {
      await cache.add(url)
    } catch {
      return // сеть пропала
    }
    await new Promise((r) => setTimeout(r, 30))
  }
}

// ------------------------------------------------------------ запуск

let started = false
let currentUser = 0

export function startOffline(userId: number, canScan: boolean) {
  currentUser = userId
  if (started) return
  started = true
  refreshSnapshot().then(async () => {
    const c = await loadCatalog()
    if (c) await refreshSnapshot({ catalogAt: c.at })
  })
  const kick = () => {
    syncQueue().catch(() => {})
    if (canScan) refreshCatalog().catch(() => {})
  }
  window.addEventListener('online', kick)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && navigator.onLine && kick())
  setInterval(() => {
    if (snap.pending && navigator.onLine) syncQueue().catch(() => {})
  }, 20_000)
  setInterval(() => canScan && navigator.onLine && refreshCatalog().catch(() => {}), 10 * 60_000)
  kick()
}

/** Неотправленные продажи этого сотрудника — предупреждаем перед выходом */
export const pendingOf = (userId: number) => snap.items.filter((i) => i.status === 'pending' && i.owner_id === userId).length

export async function clearOffline() {
  currentUser = 0
  memCatalog = null
  try {
    await idb.clear(STORES.kv)
  } catch {
    /* ignore */
  }
}
