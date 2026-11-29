import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { Alert, Button, EmptyState, useErrorText } from '../components/ui'
import { formatMoney, moneyInput } from '../lib/money'
import { dayToDate, fmtDay } from '../lib/time'

export type PurchaseOut = {
  id: number
  purchase_date: string
  supplier: string
  currency: 'TJS' | 'USD' | 'CNY'
  exchange_rate: string
  note: string
  created_by_name: string | null
  items: { variant_id: number; product_id: number; name: string; size: string; barcode: string; quantity: number; unit_price_minor?: number }[]
  total_qty: number
  delivery_cost_minor?: number
  total_minor?: number
  total_tjs_minor?: number
}

const SYMBOL = { TJS: 'смн', USD: '$', CNY: '¥' } as const
const inCur = (minor: number, c: PurchaseOut['currency']) => (c === 'TJS' ? formatMoney(minor) : `${moneyInput(minor)} ${SYMBOL[c]}`)

export default function Purchases() {
  const { t } = useI18n()
  const { can } = useAuth()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const [items, setItems] = useState<PurchaseOut[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<{ items: PurchaseOut[] }>('/api/purchases?limit=100')
      .then((r) => setItems(r.items))
      .catch((e) => setError(errorText(e)))
  }, [errorText])

  return (
    <main className="page">
      <Button variant="ghost" className="page-back" onClick={() => navigate('/stock')}>
        <Icon name="chevronLeft" size={20} />
        {t('stock.title')}
      </Button>
      <header className="page-header" style={{ marginTop: 0 }}>
        <h1 className="page-title">{t('purchase.list')}</h1>
        {can('purchase.create') && (
          <Button onClick={() => navigate('/purchases/new')}>
            <Icon name="plus" size={20} />
            {t('purchase.short')}
          </Button>
        )}
      </header>
      {error && <Alert>{error}</Alert>}
      {!items && !error && <div className="card skeleton" style={{ height: 180 }} />}
      {items?.length === 0 && <EmptyState icon="box" title={t('purchase.none')} />}
      {items && items.length > 0 && (
        <ul className="list card">
          {items.map((p) => (
            <li key={p.id}>
              <Link to={`/purchases/${p.id}`} className="list-item list-link">
                <span className="list-item-body">
                  <span className="list-item-title" style={{ display: 'block' }}>
                    #{p.id} · {fmtDay.format(dayToDate(p.purchase_date))}
                  </span>
                  <span className="list-item-sub">
                    {[p.supplier, t('purchase.pairsN', { n: p.total_qty }), p.created_by_name].filter(Boolean).join(' · ')}
                  </span>
                </span>
                {p.total_minor !== undefined && <b className="money">{inCur(p.total_minor, p.currency)}</b>}
                <span className="chevron"><Icon name="chevronRight" size={20} /></span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}

export function PurchaseDetail() {
  const { id } = useParams()
  const { t } = useI18n()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const [p, setP] = useState<PurchaseOut | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<PurchaseOut>(`/api/purchases/${id}`).then(setP).catch((e) => setError(errorText(e)))
  }, [id, errorText])

  return (
    <main className="page">
      <Button variant="ghost" className="page-back" onClick={() => navigate('/purchases')}>
        <Icon name="chevronLeft" size={20} />
        {t('purchase.list')}
      </Button>
      {error && <Alert>{error}</Alert>}
      {p && (
        <div className="stack">
          <header>
            <h1 className="product-title">{t('purchase.title', { id: p.id })}</h1>
            <p className="product-sub">{fmtDay.format(dayToDate(p.purchase_date))}{p.supplier && ` · ${p.supplier}`}</p>
          </header>
          <div className="card purchase-total">
            <div><span>{t('purchase.pairs')}</span><b>{p.total_qty}</b></div>
            {p.total_minor !== undefined && <div><span>{t('purchase.sum', { cur: SYMBOL[p.currency] })}</span><b className="money">{inCur(p.total_minor, p.currency)}</b></div>}
            {p.currency !== 'TJS' && <div><span>{t('purchase.rateShort')}</span><b>{p.exchange_rate}</b></div>}
            {p.currency !== 'TJS' && p.total_tjs_minor !== undefined && <div><span>{t('purchase.inTjs')}</span><b className="money">{formatMoney(p.total_tjs_minor)}</b></div>}
            {!!p.delivery_cost_minor && <div><span>{t('purchase.deliveryShort')}</span><b className="money">{inCur(p.delivery_cost_minor, p.currency)}</b></div>}
          </div>
          <ul className="list card">
            {p.items.map((it) => (
              <li key={it.variant_id}>
                <Link to={`/stock/${it.product_id}`} className="list-item list-link">
                  <span className="size-pill">{it.size}</span>
                  <span className="list-item-body">
                    <span className="list-item-title" style={{ display: 'block', whiteSpace: 'normal' }}>{it.name}</span>
                    <span className="list-item-sub mono">{it.barcode}</span>
                  </span>
                  <span style={{ textAlign: 'right' }}>
                    <b>× {it.quantity}</b>
                    {it.unit_price_minor !== undefined && <span className="list-item-sub" style={{ display: 'block' }}>{inCur(it.unit_price_minor, p.currency)}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {p.created_by_name && <p className="list-item-sub">{t('purchase.by', { name: p.created_by_name })}</p>}
        </div>
      )}
    </main>
  )
}
