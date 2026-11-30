import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ApiError } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { LangSwitch } from '../components/LangSwitch'
import { Alert, Button, EmptyState, TextField, useErrorText } from '../components/ui'
import { ProductImage, SearchField } from '../components/product'
import { formatMoney, parseMoney } from '../lib/money'
import { newClientUuid } from '../api/sales'
import { cart, useCart } from './cart'

// --------------------------------------------------------------- типы и запросы

type Card = { id: number; name: string; brand: string; category: string; photo: string | null; thumb: string | null; price_from_minor: number; price_to_minor: number; sizes: string[] }
type PVariant = { id: number; size: string; price_minor: number; available: boolean; label: 'in_stock' | 'few' | 'нет'; left: number | null }
type Full = Card & { description: string; photos: { url: string; thumb: string }[]; variants: PVariant[] }
type Meta = { sizes: string[]; brands: string[]; price_min_minor: number; price_max_minor: number }

async function get<T>(path: string): Promise<T> {
  let res: Response
  try {
    res = await fetch(path)
  } catch {
    throw new ApiError(0, 'network')
  }
  if (!res.ok) {
    const b = await res.json().catch(() => null)
    throw new ApiError(res.status, b?.detail?.code ?? 'unknown', b?.detail ?? {})
  }
  return res.json()
}

function useTitle(title: string, description?: string) {
  useEffect(() => {
    document.title = title
    if (description) document.querySelector('meta[name="description"]')?.setAttribute('content', description)
  }, [title, description])
}

// --------------------------------------------------------------- каркас

function Layout({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  const { me } = useAuth()
  const items = useCart()
  const count = items.reduce((a, i) => a + i.qty, 0)
  return (
    <div className="shop">
      <header className="shop-header">
        <div className="shop-wrap shop-header-in">
          <Link to="/shop" className="shop-logo" aria-label={t('shop.home')}>
            <span className="shop-logo-mark" aria-hidden="true"><Icon name="shoe" size={20} /></span>
            {t('shop.name')}
          </Link>
          <nav className="shop-nav">
            <LangSwitch compact />
            {me ? (
              <Link to="/" className="shop-link">{t('shop.toApp')}</Link>
            ) : (
              <Link to="/login" className="shop-link">{t('shop.staff')}</Link>
            )}
            <Link to="/shop/cart" className="shop-cart" aria-label={t('shop.cartN', { n: count })}>
              <Icon name="bag" size={22} />
              {count > 0 && <span className="shop-cart-n">{count}</span>}
            </Link>
          </nav>
        </div>
      </header>
      <main className="shop-wrap shop-main">{children}</main>
      <footer className="shop-footer">
        <div className="shop-wrap">
          <p><b>{t('shop.name')}</b> · {t('shop.footer')}</p>
          <p className="list-item-sub">{t('shop.payNote')}</p>
        </div>
      </footer>
    </div>
  )
}

export default function Shop() {
  return (
    <Layout>
      <Routes>
        <Route index element={<Catalog />} />
        <Route path="p/:id" element={<ProductPage />} />
        <Route path="cart" element={<Cart />} />
        <Route path="order/:id" element={<Done />} />
        <Route path="*" element={<Catalog />} />
      </Routes>
    </Layout>
  )
}

// --------------------------------------------------------------- каталог

const PAGE = 24

function Catalog() {
  const { t } = useI18n()
  const errorText = useErrorText()
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') ?? '')
  const [meta, setMeta] = useState<Meta | null>(null)
  const [data, setData] = useState<{ total: number; items: Card[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const size = params.get('size') ?? ''
  const brand = params.get('brand') ?? ''
  const sort = params.get('sort') ?? 'new'
  const pmin = params.get('pmin') ?? ''
  const pmax = params.get('pmax') ?? ''
  useTitle(`${t('shop.name')} — ${t('shop.tagline')}`, t('shop.metaDescription'))

  useEffect(() => {
    get<Meta>('/api/public/meta').then(setMeta).catch(() => {})
  }, [])

  useEffect(() => {
    const id = setTimeout(() => {
      const next = new URLSearchParams(params)
      if (q.trim()) next.set('q', q.trim())
      else next.delete('q')
      if (next.toString() !== params.toString()) setParams(next, { replace: true })
    }, 300)
    return () => clearTimeout(id)
  }, [q, params, setParams])

  const query = useMemo(() => {
    const p = new URLSearchParams({ limit: String(PAGE), sort })
    for (const k of ['q', 'size', 'brand']) if (params.get(k)) p.set(k, params.get(k)!)
    const a = parseMoney(pmin)
    const b = parseMoney(pmax)
    if (a !== null && pmin) p.set('price_min', String(a))
    if (b !== null && pmax) p.set('price_max', String(b))
    return p
  }, [params, sort, pmin, pmax])

  useEffect(() => {
    setData(null)
    setError(null)
    get<{ total: number; items: Card[] }>(`/api/public/products?${query}`)
      .then(setData)
      .catch((e) => setError(errorText(e)))
  }, [query, errorText])

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    setParams(next, { replace: true })
  }

  async function more() {
    if (!data) return
    const p = new URLSearchParams(query)
    p.set('offset', String(data.items.length))
    const d = await get<{ total: number; items: Card[] }>(`/api/public/products?${p}`)
    setData({ total: d.total, items: [...data.items, ...d.items] })
  }

  const active = [size, brand, pmin, pmax].filter(Boolean).length

  return (
    <>
      <section className="shop-hero">
        <h1>{t('shop.tagline')}</h1>
        <p>{t('shop.heroText')}</p>
      </section>
      <div className="shop-tools">
        <SearchField value={q} onChange={setQ} placeholder={t('shop.search')} />
        <Button variant="secondary" onClick={() => setOpen((x) => !x)} aria-expanded={open}>
          <Icon name="filter" size={18} />
          {t('shop.filters')}{active > 0 && ` · ${active}`}
        </Button>
      </div>
      {meta && meta.sizes.length > 0 && (
        <div className="chips-row shop-sizes" role="radiogroup" aria-label={t('shop.size')}>
          <button type="button" role="radio" aria-checked={!size} className={`chip${!size ? ' chip-on' : ''}`} onClick={() => set('size', '')}>{t('shop.anySize')}</button>
          {meta.sizes.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={size === s} className={`chip${size === s ? ' chip-on' : ''}`} onClick={() => set('size', size === s ? '' : s)}>{s}</button>
          ))}
        </div>
      )}
      {open && (
        <div className="card shop-filters">
          <label className="field"><span className="field-label">{t('shop.brand')}</span>
            <select className="select" value={brand} onChange={(e) => set('brand', e.target.value)}>
              <option value="">{t('shop.anyBrand')}</option>
              {meta?.brands.map((b) => <option key={b} value={b}>{b}</option>)}
            </select></label>
          <TextField label={t('shop.priceFrom')} value={pmin} inputMode="numeric" placeholder={meta ? String(meta.price_min_minor / 100) : ''} onChange={(e) => set('pmin', e.target.value.replace(/[^\d]/g, ''))} />
          <TextField label={t('shop.priceTo')} value={pmax} inputMode="numeric" placeholder={meta ? String(meta.price_max_minor / 100) : ''} onChange={(e) => set('pmax', e.target.value.replace(/[^\d]/g, ''))} />
          <label className="field"><span className="field-label">{t('shop.sort')}</span>
            <select className="select" value={sort} onChange={(e) => set('sort', e.target.value === 'new' ? '' : e.target.value)}>
              <option value="new">{t('shop.sortNew')}</option>
              <option value="cheap">{t('shop.sortCheap')}</option>
              <option value="expensive">{t('shop.sortExpensive')}</option>
            </select></label>
          {active > 0 && <Button variant="ghost" onClick={() => setParams(q ? { q } : {}, { replace: true })}>{t('shop.reset')}</Button>}
        </div>
      )}

      {error && <Alert>{error}</Alert>}
      {!data && !error && (
        <div className="shop-grid" aria-busy="true">
          {Array.from({ length: 8 }, (_, i) => <div key={i} className="shop-card"><div className="skeleton shop-card-img" /><div className="skeleton" style={{ height: 14, width: '70%', marginTop: 10 }} /></div>)}
        </div>
      )}
      {data?.items.length === 0 && <EmptyState icon="search" title={t('shop.nothing')} text={t('shop.nothingHint')} />}
      {data && data.items.length > 0 && (
        <>
          <div className="shop-grid">
            {data.items.map((p, i) => (
              <Link key={p.id} to={`/shop/p/${p.id}`} className="shop-card list-link">
                <ProductImage src={p.thumb ?? undefined} alt={p.name} className="shop-card-img" eager={i < 4} />
                <span className="shop-card-brand">{p.brand}</span>
                <span className="shop-card-name">{p.name}</span>
                <span className="shop-card-price">{p.price_from_minor !== p.price_to_minor && `${t('shop.from')} `}{formatMoney(p.price_from_minor)}</span>
                <span className="shop-card-sizes">{p.sizes.join(' · ')}</span>
              </Link>
            ))}
          </div>
          {data.items.length < data.total && <Button variant="secondary" block onClick={more} style={{ marginTop: 'var(--s-6)' }}>{t('stock.more')}</Button>}
        </>
      )}
    </>
  )
}

// --------------------------------------------------------------- карточка

function ProductPage() {
  const { id } = useParams()
  const { t } = useI18n()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const [p, setP] = useState<Full | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sel, setSel] = useState<number | null>(null)
  const [photo, setPhoto] = useState(0)
  const [added, setAdded] = useState(false)
  useTitle(p ? `${p.name} — ${t('shop.name')}` : t('shop.name'), p ? `${p.name}${p.brand ? `, ${p.brand}` : ''}. ${t('shop.metaProduct')}` : undefined)

  useEffect(() => {
    get<Full>(`/api/public/products/${id}`)
      .then((d) => {
        setP(d)
        const first = d.variants.filter((v) => v.available)
        if (first.length === 1) setSel(first[0].id)
      })
      .catch((e) => setError(errorText(e)))
  }, [id, errorText])

  if (error) return <Alert>{error}</Alert>
  if (!p) return <div className="shop-product"><div className="skeleton" style={{ aspectRatio: '1', borderRadius: 'var(--r-lg)' }} /><div /></div>
  const v = p.variants.find((x) => x.id === sel)

  function add() {
    if (!p || !v) return
    cart.add({ variant_id: v.id, product_id: p.id, name: p.name, size: v.size, price_minor: v.price_minor, thumb: p.thumb, max: v.left ?? 10 })
    setAdded(true)
  }

  return (
    <>
      <Link to="/shop" className="shop-back list-link"><Icon name="chevronLeft" size={18} />{t('shop.catalog')}</Link>
      <div className="shop-product">
        <div className="shop-gallery">
          <div className="shop-gallery-main">
            {p.photos.length ? (
              <div className="shop-slides" onScroll={(e) => setPhoto(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
                {p.photos.map((ph, i) => <ProductImage key={ph.url} src={ph.url} alt={`${p.name} · ${i + 1}`} className="shop-slide" eager={i === 0} />)}
              </div>
            ) : (
              <ProductImage alt={p.name} className="shop-slide" />
            )}
          </div>
          {p.photos.length > 1 && (
            <div className="shop-dots" aria-hidden="true">{p.photos.map((_, i) => <span key={i} className={i === photo ? 'on' : ''} />)}</div>
          )}
        </div>
        <div className="shop-info">
          {p.brand && <p className="shop-card-brand">{p.brand}</p>}
          <h1 className="shop-title">{p.name}</h1>
          <p className="shop-price">{formatMoney(v?.price_minor ?? p.price_from_minor)}</p>
          <div>
            <p className="field-label" style={{ marginBottom: 8 }}>{t('shop.chooseSize')}</p>
            <div className="shop-size-grid" role="radiogroup" aria-label={t('shop.size')}>
              {p.variants.map((x) => (
                <button key={x.id} type="button" role="radio" aria-checked={sel === x.id} disabled={!x.available}
                  className={`size-btn${sel === x.id ? ' on' : ''}`} onClick={() => { setSel(x.id); setAdded(false) }}>
                  {x.size}
                </button>
              ))}
            </div>
            <p className="shop-avail" aria-live="polite">
              {v ? (v.label === 'few' ? t('shop.left', { n: v.left ?? 0 }) : t('shop.inStock')) : t('shop.pickSize')}
            </p>
          </div>
          {added ? (
            <div className="actions-row">
              <Button size="lg" onClick={() => navigate('/shop/cart')}><Icon name="check" size={20} />{t('shop.toCart')}</Button>
              <Button size="lg" variant="secondary" onClick={() => navigate('/shop')}>{t('shop.continue')}</Button>
            </div>
          ) : (
            <Button size="lg" block disabled={!v} onClick={add}>{t('shop.add')}</Button>
          )}
          {p.description && <p className="shop-desc">{p.description}</p>}
        </div>
      </div>
    </>
  )
}

// --------------------------------------------------------------- корзина и заказ

function Cart() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const items = useCart()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [comment, setComment] = useState('')
  const [hp, setHp] = useState('')
  const [token] = useState(newClientUuid)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useTitle(`${t('shop.cart')} — ${t('shop.name')}`)
  const total = items.reduce((a, i) => a + i.price_minor * i.qty, 0)
  const digits = phone.replace(/\D/g, '')
  const phoneOk = digits.length === 9 || (digits.length === 12 && digits.startsWith('992'))

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!phoneOk) return setError(t('shop.badPhone'))
    setBusy(true)
    try {
      const res = await fetch('/api/public/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_token: token, name, phone, address, comment, website: hp, items: items.map((i) => ({ variant_id: i.variant_id, quantity: i.qty })) }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new ApiError(res.status, body?.detail?.code ?? (res.status === 422 ? 'validation' : 'unknown'), body?.detail ?? {})
      cart.clear()
      navigate(`/shop/order/${body.id}`, { replace: true, state: body })
    } catch (err) {
      if (err instanceof ApiError && err.code === 'insufficient_stock') setError(t('shop.outNow', { size: String(err.data.size ?? '') }))
      else setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  if (!items.length) {
    return (
      <EmptyState icon="bag" title={t('shop.cartEmpty')} text={t('shop.cartEmptyHint')} />
    )
  }

  return (
    <div className="shop-checkout">
      <section>
        <h1 className="shop-title" style={{ marginBottom: 'var(--s-4)' }}>{t('shop.cart')}</h1>
        <ul className="list card">
          {items.map((i) => (
            <li key={i.variant_id} className="list-item">
              <ProductImage src={i.thumb ?? undefined} alt="" className="thumb-sm" />
              <span className="list-item-body">
                <Link to={`/shop/p/${i.product_id}`} className="list-item-title list-link" style={{ display: 'block', whiteSpace: 'normal' }}>{i.name}</Link>
                <span className="list-item-sub">{t('shop.size')} {i.size} · {formatMoney(i.price_minor)}</span>
              </span>
              <span className="qty" role="group" aria-label={t('product.qty')}>
                <button type="button" className="icon-btn" onClick={() => cart.setQty(i.variant_id, i.qty - 1)} aria-label={t('shop.less')}><Icon name="minus" size={16} /></button>
                <b aria-live="polite">{i.qty}</b>
                <button type="button" className="icon-btn" disabled={i.qty >= i.max} onClick={() => cart.setQty(i.variant_id, i.qty + 1)} aria-label={t('shop.more')}><Icon name="plus" size={16} /></button>
              </span>
            </li>
          ))}
        </ul>
        <div className="shop-total"><span>{t('sales.total')}</span><b className="money">{formatMoney(total)}</b></div>
      </section>
      <form className="card stack shop-form" onSubmit={submit}>
        <h2 className="chart-title">{t('shop.checkout')}</h2>
        <TextField label={t('shop.yourName')} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required minLength={2} />
        <TextField label={t('shop.phone')} value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" placeholder="+992 __ ___ __ __" required />
        <TextField label={t('shop.address')} value={address} onChange={(e) => setAddress(e.target.value)} autoComplete="street-address" required minLength={5} />
        <TextField label={t('shop.comment')} value={comment} onChange={(e) => setComment(e.target.value)} />
        <label className="hp" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={hp} onChange={(e) => setHp(e.target.value)} /></label>
        <p className="list-item-sub">{t('shop.payNote')}</p>
        {error && <Alert>{error}</Alert>}
        <Button type="submit" size="lg" block loading={busy} disabled={name.trim().length < 2 || address.trim().length < 5 || !phone}>
          {t('shop.placeOrder')} · {formatMoney(total)}
        </Button>
      </form>
    </div>
  )
}

function Done() {
  const { id } = useParams()
  const { t } = useI18n()
  useTitle(`${t('shop.thanks')} — ${t('shop.name')}`)
  return (
    <div className="sold" style={{ padding: 'var(--s-12) 0' }}>
      <span className="sold-check" aria-hidden="true"><svg viewBox="0 0 52 52" width="80" height="80"><circle cx="26" cy="26" r="24" /><path d="M15 27l7 7 15-15" /></svg></span>
      <h1 className="sold-title">{t('shop.thanks')}</h1>
      <p>{t('shop.orderNo', { id: id ?? '' })}</p>
      <p className="list-item-sub" style={{ maxWidth: 420 }}>{t('shop.weCall')}</p>
      <Link to="/shop" className="btn btn-primary btn-lg list-link" style={{ marginTop: 'var(--s-4)' }}>{t('shop.continue')}</Link>
    </div>
  )
}
