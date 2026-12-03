import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError } from '../api/client'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { Button, useErrorText } from '../components/ui'
import { ProductImage } from '../components/product'
import { beep } from '../lib/scanner'
import { MODES, errorBeep, useModes, type ScanMode } from './scanModeConfig'

export function ModeSwitch({ mode, onChange }: { mode: ScanMode; onChange: (m: ScanMode) => void }) {
  const { t } = useI18n()
  const allowed = useModes()
  if (allowed.length < 2) return null
  return (
    <div className="scan-modes" role="tablist" aria-label={t('scan.mode.title')}>
      {MODES.filter((m) => allowed.includes(m.mode)).map((m) => (
        <button key={m.mode} type="button" role="tab" aria-selected={mode === m.mode}
          className={`scan-mode${mode === m.mode ? ' on' : ''}`} onClick={() => onChange(m.mode)}>
          {t(m.label)}
        </button>
      ))}
    </div>
  )
}

/** Короткое сообщение поверх камеры, сканирование при этом не останавливается. */
export type Toast = { tone: 'ok' | 'err' | 'info'; title: string; sub?: string; actions?: { label: string; run: () => void }[] }

export function ScanToast({ toast, top = false }: { toast: Toast | null; top?: boolean }) {
  if (!toast) return null
  return (
    <div className={`scan-toast scan-toast-${toast.tone}${top ? ' scan-toast-top' : ''}`} role="status" aria-live="polite">
      <Icon name={toast.tone === 'err' ? 'alert' : 'check'} size={22} />
      <div className="scan-toast-text">
        <b>{toast.title}</b>
        {toast.sub && <span>{toast.sub}</span>}
      </div>
      {toast.actions?.map((a) => (
        <button key={a.label} type="button" className="scan-toast-btn" onClick={a.run}>{a.label}</button>
      ))}
    </div>
  )
}

// ------------------------------------------------------------ сборка заказа

type OrderItem = { variant_id: number; name: string; size: string; quantity: number; barcode: string; thumb: string | null }
type Order = { id: number; status: string; name: string; items: OrderItem[]; created_at: string }

/**
 * Сборка заказа с сайта: выбрать заказ «Новый», отсканировать каждую пару.
 * Когда всё отсканировано — заказ сам переходит в «Собран», можно отдавать курьеру.
 */
export function OrderMode({ orderId, onOrder, register, sound }: {
  orderId: number | null
  onOrder: (id: number | null) => void
  register: (fn: ((code: string) => void) | null) => void
  sound: boolean
}) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const [list, setList] = useState<Order[] | null>(null)
  const [order, setOrder] = useState<Order | null>(null)
  const [got, setGot] = useState<Record<number, number>>({})
  const [msg, setMsg] = useState<Toast | null>(null)
  const [state, setState] = useState<'picking' | 'scanning' | 'saving' | 'done'>('picking')
  const [error, setError] = useState<string | null>(null)
  const gotRef = useRef(got)
  gotRef.current = got

  // Список новых заказов
  useEffect(() => {
    if (orderId !== null) return
    setState('picking')
    setOrder(null)
    api<{ items: Order[] }>('/api/orders?status=new')
      .then((d) => setList(d.items))
      .catch((e) => setError(errorText(e)))
  }, [orderId, errorText])

  // Выбранный заказ
  useEffect(() => {
    if (orderId === null) return
    setError(null)
    setGot({})
    api<Order>(`/api/orders/${orderId}`)
      .then((o) => {
        setOrder(o)
        setState(o.status === 'new' ? 'scanning' : 'done')
      })
      .catch((e) => setError(errorText(e)))
  }, [orderId, errorText])

  const finish = useCallback(async (o: Order) => {
    setState('saving')
    try {
      await api(`/api/orders/${o.id}/status`, { method: 'POST', body: JSON.stringify({ status: 'assembled' }) })
      setState('done')
    } catch (e) {
      // Кто-то уже отметил заказ на другом телефоне — тоже считаем собранным
      if (e instanceof ApiError && e.code === 'bad_transition') setState('done')
      else { setState('scanning'); setError(errorText(e)) }
    }
  }, [errorText])

  const onScan = useCallback((code: string) => {
    if (!order || state !== 'scanning') return
    const cur = gotRef.current
    const item = order.items.find((i) => i.barcode === code && (cur[i.variant_id] ?? 0) < i.quantity)
    if (!item) {
      if (sound) errorBeep()
      const inOrder = order.items.some((i) => i.barcode === code)
      setMsg({ tone: 'err', title: inOrder ? t('scan.order.already') : t('scan.order.notIn'), sub: code })
      return
    }
    if (sound) beep()
    const next = { ...cur, [item.variant_id]: (cur[item.variant_id] ?? 0) + 1 }
    setGot(next)
    setMsg({ tone: 'ok', title: `${item.name} · ${item.size}` })
    if (order.items.every((i) => (next[i.variant_id] ?? 0) >= i.quantity)) finish(order)
  }, [order, state, sound, t, finish])

  useEffect(() => {
    register(onScan)
    return () => register(null)
  }, [onScan, register])

  useEffect(() => {
    if (!msg) return
    const id = setTimeout(() => setMsg(null), 2500)
    return () => clearTimeout(id)
  }, [msg])

  if (orderId === null) {
    return (
      <section className="scan-panel" aria-label={t('scan.order.pick')}>
        <h2 className="scan-panel-title">{t('scan.order.pick')}</h2>
        {error && <p className="scan-panel-err">{error}</p>}
        {list === null && !error && <p className="scan-panel-sub">{t('common.loading')}</p>}
        {list?.length === 0 && <p className="scan-panel-sub">{t('scan.order.none')}</p>}
        <ul className="scan-orders">
          {list?.map((o) => (
            <li key={o.id}>
              <button type="button" onClick={() => onOrder(o.id)}>
                <b>№{o.id} · {o.name}</b>
                <span>{o.items.map((i) => `${i.name} ${i.size}${i.quantity > 1 ? ` ×${i.quantity}` : ''}`).join(', ')}</span>
                <Icon name="chevronRight" size={20} />
              </button>
            </li>
          ))}
        </ul>
      </section>
    )
  }

  const total = order?.items.reduce((s, i) => s + i.quantity, 0) ?? 0
  const done = order?.items.reduce((s, i) => s + Math.min(got[i.variant_id] ?? 0, i.quantity), 0) ?? 0
  return (
    <>
      <ScanToast toast={msg} top />
      <section className="scan-panel" aria-label={t('scan.order.title', { id: String(orderId) })}>
        <div className="scan-panel-head">
          <h2 className="scan-panel-title">{t('scan.order.title', { id: String(orderId) })}</h2>
          <button type="button" className="scan-panel-link" onClick={() => onOrder(null)}>{t('scan.order.other')}</button>
        </div>
        {error && <p className="scan-panel-err">{error}</p>}
        {!order && !error && <p className="scan-panel-sub">{t('common.loading')}</p>}
        {order && state === 'done' ? (
          <div className="scan-done" role="status">
            <Icon name="check" size={28} />
            <b>{t('scan.order.assembled')}</b>
            <span>{t('scan.order.toCourier')}</span>
            <div className="scan-done-actions">
              <Button onClick={() => onOrder(null)}>{t('scan.order.next')}</Button>
              <Link to="/orders" className="btn btn-secondary">{t('scan.order.toOrders')}</Link>
            </div>
          </div>
        ) : order && (
          <>
            <p className="scan-panel-sub">{order.name} · {t('scan.order.progress', { done: String(done), total: String(total) })}</p>
            <ul className="scan-items">
              {order.items.map((i) => {
                const n = Math.min(got[i.variant_id] ?? 0, i.quantity)
                const ok = n >= i.quantity
                return (
                  <li key={i.variant_id} className={ok ? 'ok' : ''}>
                    <ProductImage src={i.thumb ?? undefined} alt="" className="scan-item-photo" />
                    <span className="scan-item-text">
                      <b>{i.name}</b>
                      <span>{t('product.size')} {i.size} · {n}/{i.quantity}</span>
                    </span>
                    <span className="scan-item-mark" aria-label={ok ? t('scan.order.itemOk') : t('scan.order.itemWait')}>
                      {ok ? <Icon name="check" size={20} /> : null}
                    </span>
                  </li>
                )
              })}
            </ul>
            {state === 'saving' && <p className="scan-panel-sub">{t('common.loading')}</p>}
          </>
        )}
      </section>
    </>
  )
}
