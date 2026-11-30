import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, ApiError } from '../api/client'
import type { Product, ProductList, Variant } from '../api/types'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { Alert, Button, Sheet, TextField, useErrorText } from '../components/ui'
import { Chips, ProductImage, SearchField } from '../components/product'
import ScanModal from '../components/ScanModal'
import { formatMoney, moneyInput, parseMoney } from '../lib/money'

type Currency = 'TJS' | 'USD' | 'CNY'
type Line = { variant_id: number; name: string; size: string; barcode: string; thumb?: string; qty: string; price: string }
type Draft = { supplier: string; currency: Currency; rate: string; delivery: string; note: string; lines: Line[] }

const DRAFT_KEY = 'purchase.draft'
const SYMBOL: Record<Currency, string> = { TJS: 'смн', USD: '$', CNY: '¥' }
const empty: Draft = { supplier: '', currency: 'TJS', rate: '1', delivery: '', note: '', lines: [] }

function loadDraft(): Draft {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY)
    return raw ? { ...empty, ...(JSON.parse(raw) as Draft) } : empty
  } catch {
    return empty
  }
}

/** Курс: число > 0, до 6 знаков после запятой */
function parseRate(s: string): string | null {
  const v = s.replace(/\s/g, '').replace(',', '.')
  return /^\d{1,6}(\.\d{1,6})?$/.test(v) && Number(v) > 0 ? v : null
}

export default function PurchaseNew() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const [d, setD] = useState<Draft>(loadDraft)
  const [scan, setScan] = useState(false)
  const [picker, setPicker] = useState(false)
  const [missing, setMissing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Черновик переживает переход в «Новый товар» и обратно
  useEffect(() => {
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d))
    } catch {
      /* ignore */
    }
  }, [d])

  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }))
  const setLine = (vid: number, patch: Partial<Line>) =>
    setD((x) => ({ ...x, lines: x.lines.map((l) => (l.variant_id === vid ? { ...l, ...patch } : l)) }))

  const addVariant = useCallback((p: Product, v: Variant) => {
    setD((x) => {
      const has = x.lines.find((l) => l.variant_id === v.id)
      if (has) return { ...x, lines: x.lines.map((l) => (l.variant_id === v.id ? { ...l, qty: String((parseInt(l.qty) || 0) + 1) } : l)) }
      const last = x.lines[x.lines.length - 1]
      return {
        ...x,
        lines: [...x.lines, { variant_id: v.id, name: p.name, size: v.size, barcode: v.barcode, thumb: p.photos[0]?.thumb_url, qty: '1', price: last?.price ?? '' }],
      }
    })
  }, [])

  const onScan = useCallback(
    async (code: string) => {
      setScan(false)
      setError(null)
      try {
        const r = await api<{ variant: Variant; product: Product }>(`/api/variants/by-barcode/${encodeURIComponent(code)}`)
        addVariant(r.product, r.variant)
      } catch (e) {
        if (e instanceof ApiError && e.code === 'barcode_not_found') setMissing(code)
        else setError(errorText(e))
      }
    },
    [addVariant, errorText],
  )

  const [params, setParams] = useSearchParams()
  useEffect(() => {
    const add = params.get('add')
    if (add) {
      setParams({}, { replace: true })
      setMissing(null)
      onScan(add)
    }
  }, [params, setParams, onScan])

  const rate = d.currency === 'TJS' ? '1' : parseRate(d.rate)
  const totals = useMemo(() => {
    let qty = 0
    let goods = 0
    let ok = true
    for (const l of d.lines) {
      const q = parseInt(l.qty, 10)
      const p = parseMoney(l.price)
      if (!q || q < 1 || p === null) ok = false
      else {
        qty += q
        goods += q * p
      }
    }
    const delivery = d.delivery.trim() ? parseMoney(d.delivery) : 0
    if (delivery === null) ok = false
    const r = rate ? Number(rate) : 0
    return { qty, goods, delivery: delivery ?? 0, ok: ok && !!rate && d.lines.length > 0, tjs: Math.round((goods + (delivery ?? 0)) * r), perUnitDelivery: qty ? Math.round(((delivery ?? 0) * r) / qty) : 0, r }
  }, [d, rate])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!totals.ok) return setError(t('purchase.checkFields'))
    setBusy(true)
    try {
      const r = await api<{ id: number }>('/api/purchases', {
        method: 'POST',
        body: JSON.stringify({
          supplier: d.supplier,
          currency: d.currency,
          exchange_rate: rate,
          delivery_cost_minor: totals.delivery,
          note: d.note,
          items: d.lines.map((l) => ({ variant_id: l.variant_id, quantity: parseInt(l.qty, 10), unit_price_minor: parseMoney(l.price) })),
        }),
      })
      sessionStorage.removeItem(DRAFT_KEY)
      navigate(`/purchases/${r.id}`, { replace: true })
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const sym = SYMBOL[d.currency]

  return (
    <main className="page">
      <Button variant="ghost" className="page-back" onClick={() => navigate('/purchases')}>
        <Icon name="chevronLeft" size={20} />
        {t('purchase.list')}
      </Button>
      <header className="page-header" style={{ marginTop: 0 }}>
        <h1 className="page-title">{t('purchase.new')}</h1>
      </header>

      <form className="stack" onSubmit={submit} noValidate>
        <div className="actions-row">
          <Button type="button" size="lg" onClick={() => setScan(true)}>
            <Icon name="scan" size={22} />
            {t('purchase.scanBox')}
          </Button>
          <Button type="button" size="lg" variant="secondary" onClick={() => setPicker(true)}>
            <Icon name="search" size={20} />
            {t('purchase.find')}
          </Button>
        </div>

        {missing && (
          <div className="card stack" style={{ padding: 'var(--s-4)' }}>
            <p><b>{t('scanner.notFound')}</b> <span className="mono list-item-sub">{missing}</span></p>
            <p className="list-item-sub">{t('purchase.missingHint')}</p>
            <div className="actions-row">
              <Link className="btn btn-primary list-link" to={`/stock/new?barcode=${encodeURIComponent(missing)}&back=purchase`}>
                <Icon name="plus" size={20} />
                {t('scanner.addToCatalog')}
              </Link>
              <Button type="button" variant="secondary" onClick={() => setMissing(null)}>{t('users.cancel')}</Button>
            </div>
          </div>
        )}

        {d.lines.length === 0 ? (
          <div className="card empty" style={{ padding: 'var(--s-8) var(--s-4)' }}>
            <span className="empty-icon"><Icon name="box" size={30} /></span>
            <p>{t('purchase.empty')}</p>
          </div>
        ) : (
          <ul className="list card">
            {d.lines.map((l) => {
              const p = parseMoney(l.price)
              const landed = p !== null && rate ? Math.round(p * totals.r) + totals.perUnitDelivery : null
              return (
                <li key={l.variant_id} className="list-item purchase-line">
                  <ProductImage src={l.thumb} alt="" className="thumb-sm" />
                  <div className="list-item-body stack" style={{ gap: 'var(--s-2)' }}>
                    <div className="purchase-line-head">
                      <span className="list-item-title" style={{ whiteSpace: 'normal' }}>{l.name} · <b>{l.size}</b></span>
                      <button type="button" className="icon-btn" onClick={() => set({ lines: d.lines.filter((x) => x.variant_id !== l.variant_id) })} aria-label={t('product.removeRow')}>
                        <Icon name="trash" size={16} />
                      </button>
                    </div>
                    <div className="grid-2">
                      <TextField label={t('product.qty')} value={l.qty} inputMode="numeric" onChange={(e) => setLine(l.variant_id, { qty: e.target.value.replace(/\D/g, '') })} />
                      <TextField label={t('purchase.price', { cur: sym })} value={l.price} inputMode="decimal" onChange={(e) => setLine(l.variant_id, { price: e.target.value })} />
                    </div>
                    {landed !== null && <span className="list-item-sub">{t('purchase.landed', { sum: formatMoney(landed) })}</span>}
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        <h2 className="section-title" style={{ padding: 'var(--s-2) 0 0' }}>{t('purchase.details')}</h2>
        <Chips<Currency>
          label={t('purchase.currency')}
          value={d.currency}
          onChange={(c) => set({ currency: c, rate: c === 'TJS' ? '1' : d.currency === 'TJS' ? '' : d.rate })}
          options={[
            { value: 'TJS', label: t('cur.TJS') },
            { value: 'USD', label: t('cur.USD') },
            { value: 'CNY', label: t('cur.CNY') },
          ]}
        />
        <div className="grid-2">
          {d.currency !== 'TJS' && (
            <TextField label={t('purchase.rate', { cur: sym })} value={d.rate} inputMode="decimal" onChange={(e) => set({ rate: e.target.value })} />
          )}
          <TextField label={t('purchase.delivery', { cur: sym })} value={d.delivery} inputMode="decimal" onChange={(e) => set({ delivery: e.target.value })} />
        </div>
        <TextField label={t('purchase.supplier')} value={d.supplier} onChange={(e) => set({ supplier: e.target.value })} />

        {d.lines.length > 0 && (
          <div className="card purchase-total">
            <div><span>{t('purchase.pairs')}</span><b>{totals.qty}</b></div>
            <div><span>{t('purchase.sum', { cur: sym })}</span><b className="money">{d.currency === 'TJS' ? formatMoney(totals.goods + totals.delivery) : `${moneyInput(totals.goods + totals.delivery)} ${sym}`}</b></div>
            {d.currency !== 'TJS' && rate && <div><span>{t('purchase.inTjs')}</span><b className="money">{formatMoney(totals.tjs)}</b></div>}
          </div>
        )}

        {error && <Alert>{error}</Alert>}
        <div className="sticky-save">
          <Button type="submit" size="lg" block loading={busy} disabled={d.lines.length === 0}>
            {t('purchase.save')}
          </Button>
        </div>
      </form>

      {scan && <ScanModal onCode={onScan} onClose={() => setScan(false)} />}
      {picker && <VariantPicker onPick={(p, v) => { addVariant(p, v); setPicker(false) }} onClose={() => setPicker(false)} />}
    </main>
  )
}

function VariantPicker({ onPick, onClose }: { onPick: (p: Product, v: Variant) => void; onClose: () => void }) {
  const { t } = useI18n()
  const [q, setQ] = useState('')
  const [items, setItems] = useState<Product[] | null>(null)

  useEffect(() => {
    const id = setTimeout(() => {
      api<ProductList>(`/api/products?limit=20${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`)
        .then((r) => setItems(r.items))
        .catch(() => setItems([]))
    }, 250)
    return () => clearTimeout(id)
  }, [q])

  return (
    <Sheet title={t('purchase.find')} onClose={onClose}>
      <div className="stack">
        <SearchField value={q} onChange={setQ} placeholder={t('stock.search')} />
        {items === null && <div className="skeleton" style={{ height: 120 }} />}
        {items?.length === 0 && <p className="list-item-sub">{t('stock.notFound')}</p>}
        {items?.map((p) => (
          <div key={p.id} className="card" style={{ padding: 'var(--s-3)' }}>
            <div className="row" style={{ alignItems: 'center', marginBottom: 'var(--s-2)' }}>
              <ProductImage src={p.photos[0]?.thumb_url} alt="" className="thumb-sm" />
              <span className="list-item-title" style={{ flex: 1, whiteSpace: 'normal' }}>{p.name}</span>
            </div>
            <div className="chips-row" style={{ margin: 0, padding: 0, flexWrap: 'wrap' }}>
              {p.variants.map((v) => (
                <button key={v.id} type="button" className="chip" onClick={() => onPick(p, v)}>
                  {v.size} · {v.stock}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Sheet>
  )
}
