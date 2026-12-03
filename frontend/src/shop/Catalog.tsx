import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { Alert, useErrorText } from '../components/ui'
import { parseMoney } from '../lib/money'
import { AUDIENCES, get, useTitle, type Audience, type Card, type Meta } from './api'
import { ProductCard } from './ProductCard'
import { BRAND } from '../brand'

const PAGE = 24
type Section = 'all' | 'new' | Audience

export default function Catalog({ section: forced }: { section?: Section }) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const route = useParams().section as Section | undefined
  const section: Section = forced ?? (route && ['all', 'new', ...AUDIENCES].includes(route) ? route : 'all')
  const [params, setParams] = useSearchParams()
  const [meta, setMeta] = useState<Meta | null>(null)
  const [data, setData] = useState<{ total: number; items: Card[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sheet, setSheet] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)

  const f = {
    q: params.get('q') ?? '',
    size: params.get('size') ?? '',
    brand: params.get('brand') ?? '',
    category: params.get('category') ?? '',
    pmin: params.get('pmin') ?? '',
    pmax: params.get('pmax') ?? '',
    sort: params.get('sort') ?? 'new',
  }
  const title = f.q ? t('shop.results', { q: f.q }) : section === 'all' ? t('shop.navAll') : section === 'new' ? t('shop.navNew') : t(`shop.aud.${section}`)
  useTitle(`${title} — ${BRAND.name}`, t('shop.metaDescription'))

  // Размеры, бренды и категории — только те, что есть в этом разделе
  useEffect(() => {
    setMeta(null)
    const aud = AUDIENCES.includes(section as Audience) ? `?audience=${section}` : ''
    get<Meta>(`/api/public/meta${aud}`).then(setMeta).catch(() => {})
  }, [section])

  const query = useMemo(() => {
    const p = new URLSearchParams({ limit: String(PAGE), sort: f.sort })
    if (AUDIENCES.includes(section as Audience)) p.set('audience', section)
    for (const k of ['q', 'size', 'brand', 'category'] as const) if (f[k]) p.set(k, f[k])
    const a = f.pmin ? parseMoney(f.pmin) : null
    const b = f.pmax ? parseMoney(f.pmax) : null
    if (a !== null) p.set('price_min', String(a))
    if (b !== null) p.set('price_max', String(b))
    return p.toString()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, params])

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
  const reset = () => setParams(f.q ? { q: f.q } : {}, { replace: true })
  const active = [f.size, f.brand, f.category, f.pmin, f.pmax].filter(Boolean).length

  async function more() {
    if (!data) return
    setLoadingMore(true)
    try {
      const p = new URLSearchParams(query)
      p.set('offset', String(data.items.length))
      const d = await get<{ total: number; items: Card[] }>(`/api/public/products?${p}`)
      setData({ total: d.total, items: [...data.items, ...d.items] })
    } finally {
      setLoadingMore(false)
    }
  }

  const panel = (
    <div className="sf-filters">
      {meta && meta.categories.length > 0 && (
        <fieldset>
          <legend>{t('shop.category')}</legend>
          <div className="sf-filter-list">
            <button type="button" className={!f.category ? 'on' : ''} onClick={() => set('category', '')}>{t('shop.anyCategory')}</button>
            {meta.categories.map((c) => (
              <button key={c} type="button" className={f.category === c ? 'on' : ''} onClick={() => set('category', f.category === c ? '' : c)}>{c}</button>
            ))}
          </div>
        </fieldset>
      )}
      {meta && meta.sizes.length > 0 && (
        <fieldset>
          <legend>{t('shop.size')}</legend>
          <div className="sf-size-grid sf-size-grid-sm">
            {meta.sizes.map((s) => (
              <button key={s} type="button" aria-pressed={f.size === s} className={f.size === s ? 'on' : ''} onClick={() => set('size', f.size === s ? '' : s)}>{s}</button>
            ))}
          </div>
        </fieldset>
      )}
      {meta && meta.brands.length > 0 && (
        <fieldset>
          <legend>{t('shop.brand')}</legend>
          <div className="sf-filter-list">
            <button type="button" className={!f.brand ? 'on' : ''} onClick={() => set('brand', '')}>{t('shop.anyBrand')}</button>
            {meta.brands.map((b) => (
              <button key={b} type="button" className={f.brand === b ? 'on' : ''} onClick={() => set('brand', f.brand === b ? '' : b)}>{b}</button>
            ))}
          </div>
        </fieldset>
      )}
      <fieldset>
        <legend>{t('shop.price')}</legend>
        <div className="sf-price">
          <input inputMode="numeric" value={f.pmin} placeholder={meta ? String(Math.floor(meta.price_min_minor / 100)) : t('shop.priceMin')} aria-label={t('shop.priceFrom')} onChange={(e) => set('pmin', e.target.value.replace(/\D/g, ''))} />
          <span>—</span>
          <input inputMode="numeric" value={f.pmax} placeholder={meta ? String(Math.ceil(meta.price_max_minor / 100)) : t('shop.priceMax')} aria-label={t('shop.priceTo')} onChange={(e) => set('pmax', e.target.value.replace(/\D/g, ''))} />
        </div>
      </fieldset>
      {active > 0 && <button type="button" className="sf-link" onClick={reset}>{t('shop.reset')}</button>}
    </div>
  )

  return (
    <div className="sf-wrap sf-catalog">
      <div className="sf-catalog-head">
        <nav className="sf-crumbs" aria-label={t('shop.catalog')}>
          <Link to="/shop">{BRAND.name}</Link><span>/</span><span>{title}</span>
        </nav>
        <h1 className="sf-h1">{title} {data && <span className="sf-muted sf-count">({data.total})</span>}</h1>
        <div className="sf-catalog-bar">
          <button type="button" className="sf-chip sf-only-mobile" onClick={() => setSheet(true)}>
            <Icon name="filter" size={18} />{t('shop.filters')}{active > 0 && ` · ${active}`}
          </button>
          <label className="sf-sort">
            <span className="sf-only-desktop">{t('shop.sort')}:</span>
            <select value={f.sort} onChange={(e) => set('sort', e.target.value === 'new' ? '' : e.target.value)} aria-label={t('shop.sort')}>
              <option value="new">{t('shop.sortNew')}</option>
              <option value="cheap">{t('shop.sortCheap')}</option>
              <option value="expensive">{t('shop.sortExpensive')}</option>
            </select>
          </label>
        </div>
      </div>

      <div className="sf-catalog-body">
        <aside className="sf-side sf-only-desktop" aria-label={t('shop.filters')}>{panel}</aside>
        <div>
          {error && <Alert>{error}</Alert>}
          {!data && !error && (
            <div className="sf-grid" aria-busy="true">
              {Array.from({ length: 6 }, (_, i) => <div key={i}><div className="skeleton sf-card-img" /><div className="skeleton" style={{ height: 14, width: '70%', marginTop: 12 }} /></div>)}
            </div>
          )}
          {data?.items.length === 0 && (
            <div className="sf-empty">
              <Icon name="search" size={40} />
              <h2 className="sf-h3">{t('shop.nothing')}</h2>
              <p className="sf-muted">{t('shop.nothingHint')}</p>
              {active > 0 && <button type="button" className="sf-btn sf-btn-dark" onClick={reset}>{t('shop.reset')}</button>}
            </div>
          )}
          {data && data.items.length > 0 && (
            <>
              <div className="sf-grid">
                {data.items.map((p, i) => <ProductCard key={p.id} p={p} eager={i < 4} />)}
              </div>
              {data.items.length < data.total && (
                <div className="sf-center">
                  <button type="button" className="sf-btn sf-btn-light" onClick={more} disabled={loadingMore}>{t('stock.more')}</button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {sheet && createPortal(
        <div className="sf-sheet" role="dialog" aria-modal="true" aria-label={t('shop.filters')}>
          <div className="sf-sheet-head">
            <h2 className="sf-h3">{t('shop.filters')}</h2>
            <button type="button" className="sf-icon" onClick={() => setSheet(false)} aria-label={t('common.close')}><Icon name="close" size={24} /></button>
          </div>
          <div className="sf-sheet-body">{panel}</div>
          <div className="sf-sheet-foot">
            <button type="button" className="sf-btn sf-btn-dark sf-btn-block" onClick={() => setSheet(false)}>
              {t('shop.showN', { n: data?.total ?? 0 })}
            </button>
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}
