import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import { useI18n, type MessageKey } from '../i18n'
import { Icon } from '../components/Icon'
import { Alert, Button, EmptyState, Sheet, TextField, useErrorText } from '../components/ui'
import { Chips, ProductImage } from '../components/product'
import { formatMoney } from '../lib/money'
import { fmtDateTime } from '../lib/time'
import { mapLink } from '../shop/maps'

type Status = 'new' | 'assembled' | 'delivered' | 'paid' | 'cancelled'
type Order = {
  id: number
  status: Status
  name: string
  phone: string
  address: string
  comment: string
  lat: number | null
  lng: number | null
  pay_method: 'cod' | 'alif'
  pay_claimed_at: string | null
  promo_code: string | null
  discount_minor: number
  created_at: string
  total_minor: number
  next: Status[]
  items: { variant_id: number; product_id: number; name: string; size: string; quantity: number; price_minor: number; barcode: string; thumb: string | null }[]
}

const FLOW: Status[] = ['new', 'assembled', 'delivered', 'paid']

export default function Orders() {
  const { t } = useI18n()
  const errorText = useErrorText()
  const [filter, setFilter] = useState<Status | 'active'>('active')
  const [data, setData] = useState<{ items: Order[]; counts: Record<Status, number> } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const [cancelling, setCancelling] = useState<Order | null>(null)
  const [paying, setPaying] = useState<Order | null>(null)

  const load = useCallback(() => {
    setError(null)
    api<{ items: Order[]; counts: Record<Status, number> }>(`/api/orders${filter !== 'active' ? `?status=${filter}` : ''}`)
      .then(setData)
      .catch((e) => setError(errorText(e)))
  }, [filter, errorText])
  useEffect(load, [load])

  async function move(o: Order, status: Status, method?: string) {
    setBusy(o.id)
    try {
      await api(`/api/orders/${o.id}/status`, { method: 'POST', body: JSON.stringify({ status, ...(method ? { method } : {}) }) })
      load()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  const items = data?.items.filter((o) => filter !== 'active' || (o.status !== 'paid' && o.status !== 'cancelled')) ?? null
  const c = data?.counts
  const active = c ? c.new + c.assembled + c.delivered : 0

  return (
    <main className="page">
      <header className="page-header">
        <h1 className="page-title">{t('orders.title')}</h1>
        <Link to="/shop" className="btn btn-secondary list-link btn-icon-mobile" aria-label={t('orders.openShop')}>
          <Icon name="bag" size={20} /><span className="btn-text">{t('orders.openShop')}</span>
        </Link>
      </header>
      <div className="stack">
        <Chips<Status | 'active'>
          label={t('adm.status')}
          value={filter}
          onChange={(f) => { setData(null); setFilter(f) }}
          options={[
            { value: 'active', label: `${t('orders.active')}${c ? ` · ${active}` : ''}` },
            ...(['new', 'assembled', 'delivered', 'paid', 'cancelled'] as Status[]).map((s) => ({ value: s, label: `${t(`orders.s.${s}` as MessageKey)}${c ? ` · ${c[s]}` : ''}` })),
          ]}
        />
        {error && <Alert>{error}</Alert>}
        {!items && !error && <div className="card skeleton" style={{ height: 220 }} />}
        {items?.length === 0 && <EmptyState icon="bag" title={t('orders.empty')} text={t('orders.emptyHint')} />}
        {items?.map((o) => {
          const next = FLOW[FLOW.indexOf(o.status) + 1]
          return (
            <article key={o.id} className="card order">
              <header className="order-head">
                <div>
                  <h2 className="order-no">{t('orders.no', { id: o.id })}</h2>
                  <span className="list-item-sub">{fmtDateTime.format(new Date(o.created_at))}</span>
                </div>
                <span className={`badge order-${o.status}`}>{t(`orders.s.${o.status}` as MessageKey)}</span>
              </header>
              <div className="order-who">
                <b>{o.name}</b>
                <a href={`tel:${o.phone}`} className="order-line"><Icon name="phone" size={16} />{o.phone}</a>
                <span className="order-line"><Icon name="pin" size={16} />{o.address}</span>
                {o.lat != null && o.lng != null && (
                  <a href={mapLink({ lat: o.lat, lng: o.lng })} target="_blank" rel="noopener noreferrer" className="order-line">
                    <Icon name="pin" size={16} />{t('orders.onMap')}
                  </a>
                )}
                {o.comment && <span className="list-item-sub">«{o.comment}»</span>}
                {o.promo_code && (
                  <span className="order-pay">{t('orders.promo', { code: o.promo_code, sum: formatMoney(o.discount_minor) })}</span>
                )}
                {o.pay_method === 'alif' && (
                  <span className={`order-pay${o.pay_claimed_at ? ' order-pay-claimed' : ''}`}>
                    {o.pay_claimed_at && o.status !== 'paid' ? t('orders.payClaimed') : t('orders.payAlif')}
                  </span>
                )}
              </div>
              <ul className="list">
                {o.items.map((i) => (
                  <li key={i.variant_id}>
                    <Link to={`/stock/${i.product_id}`} className="list-item list-link" style={{ paddingLeft: 0, paddingRight: 0 }}>
                      <ProductImage src={i.thumb ?? undefined} alt="" className="thumb-sm" />
                      <span className="list-item-body">
                        <span className="list-item-title" style={{ display: 'block', whiteSpace: 'normal' }}>{i.name}</span>
                        <span className="list-item-sub">{t('product.size')} {i.size}{i.quantity > 1 && ` × ${i.quantity}`} · <span className="mono">{i.barcode}</span></span>
                      </span>
                      <b className="money">{formatMoney(i.price_minor * i.quantity)}</b>
                    </Link>
                  </li>
                ))}
              </ul>
              <div className="order-total"><span>{t('sales.total')}</span><b className="money">{formatMoney(o.total_minor)}</b></div>
              {o.next.length > 0 && (
                <div className="actions-row">
                  {next && o.next.includes(next) && (
                    <Button loading={busy === o.id} onClick={() => (next === 'paid' ? setPaying(o) : move(o, next))}>
                      <Icon name="check" size={18} />{t(`orders.to.${next}` as MessageKey)}
                    </Button>
                  )}
                  {o.status === 'new' && (
                    <Link to={`/scanner?mode=order&order=${o.id}`} className="btn btn-secondary">
                      <Icon name="scan" size={18} />{t('scan.order.byScanner')}
                    </Link>
                  )}
                  {o.next.includes('cancelled') && (
                    <Button variant="danger" onClick={() => setCancelling(o)}>{t('orders.cancelShort')}</Button>
                  )}
                </div>
              )}
            </article>
          )
        })}
      </div>
      {paying && (
        <Sheet title={t('orders.payTitle', { id: paying.id })} onClose={() => setPaying(null)}>
          <div className="stack">
            <p className="list-item-sub">{paying.name} · <b className="money">{formatMoney(paying.total_minor)}</b></p>
            {(['cash', 'card', 'transfer'] as const).map((m) => (
              <Button key={m} size="lg" variant="secondary" block onClick={() => { const o = paying; setPaying(null); move(o, 'paid', m) }}>
                {t(`pay.${m}`)}
              </Button>
            ))}
          </div>
        </Sheet>
      )}
      {cancelling && <CancelOrder order={cancelling} onClose={() => setCancelling(null)} onDone={() => { setCancelling(null); load() }} />}
    </main>
  )
}

function CancelOrder({ order, onClose, onDone }: { order: Order; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await api(`/api/orders/${order.id}/status`, { method: 'POST', body: JSON.stringify({ status: 'cancelled', reason }) })
      onDone()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet title={t('orders.cancelTitle', { id: order.id })} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <p className="list-item-sub">{t('orders.cancelHint')}</p>
        <TextField label={t('sales.cancelReason')} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        {error && <Alert>{error}</Alert>}
        <Button type="submit" variant="danger" size="lg" block loading={busy} disabled={!reason.trim()}>{t('orders.cancel')}</Button>
      </form>
    </Sheet>
  )
}
