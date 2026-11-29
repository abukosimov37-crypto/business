import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import type { ProductList } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { Alert, Button, EmptyState, useErrorText } from '../components/ui'
import { Chips, ProductImage, SearchField, StockBadge } from '../components/product'
import { formatMoney } from '../lib/money'

type Filter = 'all' | 'low' | 'out'
const PAGE = 30
const LOW = 2

export default function Stock() {
  const { t } = useI18n()
  const { can } = useAuth()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const [params, setParams] = useSearchParams()
  const filter = (params.get('f') as Filter) || 'all'
  const [query, setQuery] = useState(params.get('q') ?? '')
  const [debounced, setDebounced] = useState(query)
  const [data, setData] = useState<ProductList | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const req = useRef(0)

  useEffect(() => {
    const id = setTimeout(() => setDebounced(query.trim()), 250)
    return () => clearTimeout(id)
  }, [query])

  // Фильтр и поиск хранятся в адресе — после возврата из карточки они на месте
  useEffect(() => {
    const next = new URLSearchParams()
    if (debounced) next.set('q', debounced)
    if (filter !== 'all') next.set('f', filter)
    setParams(next, { replace: true })
  }, [debounced, filter, setParams])

  function url(offset: number) {
    const p = new URLSearchParams({ limit: String(PAGE), offset: String(offset) })
    if (debounced) p.set('q', debounced)
    if (filter !== 'all') p.set('stock', filter)
    return `/api/products?${p}`
  }

  useEffect(() => {
    const id = ++req.current
    setError(null)
    api<ProductList>(url(0))
      .then((d) => id === req.current && setData(d))
      .catch((e) => id === req.current && setError(errorText(e)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, filter])

  async function more() {
    if (!data) return
    setLoadingMore(true)
    try {
      const d = await api<ProductList>(url(data.items.length))
      setData({ total: d.total, items: [...data.items, ...d.items] })
    } catch (e) {
      setError(errorText(e))
    } finally {
      setLoadingMore(false)
    }
  }

  const setFilter = (f: Filter) => {
    setData(null)
    const next = new URLSearchParams(params)
    if (f === 'all') next.delete('f')
    else next.set('f', f)
    setParams(next, { replace: true })
  }

  const searching = !!debounced || filter !== 'all'

  return (
    <main className="page">
      <header className="page-header">
        <h1 className="page-title">{t('stock.title')}</h1>
        <div className="row" style={{ flex: 'none', gap: 'var(--s-2)' }}>
          <Button variant="secondary" onClick={() => navigate('/admin/stock')} aria-label={t('adm.stockTitle')} className="hide-desktop btn-icon-mobile">
            <Icon name="table" size={20} />
          </Button>
          {(can('purchase.create') || can('report.finance')) && (
            <Button variant="secondary" className="btn-icon-mobile" onClick={() => navigate('/purchases')} aria-label={t('purchase.list')}>
              <Icon name="truck" size={20} />
              <span className="btn-text">{t('purchase.short')}</span>
            </Button>
          )}
          {can('product.edit') && (
            <Button onClick={() => navigate('/stock/new')} aria-label={t('stock.addLong')}>
              <Icon name="plus" size={20} />
              {t('stock.add')}
            </Button>
          )}
        </div>
      </header>

      <div className="stock-tools">
        <SearchField value={query} onChange={setQuery} placeholder={t('stock.search')} />
        <Chips<Filter>
          label={t('stock.title')}
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: t('stock.all') },
            { value: 'low', label: t('stock.low') },
            { value: 'out', label: t('stock.out') },
          ]}
        />
      </div>

      {error && (
        <div className="stack">
          <Alert>{error}</Alert>
          <Button variant="secondary" onClick={() => setFilter(filter)}>
            {t('common.retry')}
          </Button>
        </div>
      )}

      {!data && !error && <ListSkeleton />}

      {data && data.items.length === 0 &&
        (searching ? (
          <EmptyState icon="search" title={t('stock.notFound')} text={t('stock.notFoundHint')} />
        ) : (
          <EmptyState icon="box" title={t('stock.empty')} text={can('product.edit') ? t('stock.emptyHint') : undefined} />
        ))}

      {data && data.items.length > 0 && (
        <>
          <p className="stock-count">{t('stock.total', { n: data.total })}</p>
          <ul className="list card">
            {data.items.map((p) => {
                            const prices = p.variants.map((v) => v.price_minor)
              const min = Math.min(...prices)
              return (
                <li key={p.id}>
                  <Link to={`/stock/${p.id}`} className="list-item list-link stock-item">
                    <ProductImage src={p.photos[0]?.thumb_url} alt="" className="thumb-sm" />
                    <span className="list-item-body">
                      <span className="list-item-title">{p.name}</span>
                      <span className="list-item-sub" style={{ display: 'block' }}>
                        {p.variants.length === 0
                          ? t('stock.noSizes')
                          : p.variants.map((v, i) => (
                              <span key={v.id} className={v.stock === 0 ? 'size-out' : undefined}>
                                {i > 0 && ', '}
                                {v.size}
                              </span>
                            ))}
                        {prices.length > 0 && <> · {formatMoney(min)}</>}
                      </span>
                    </span>
                    <StockBadge
                      n={p.total_stock}
                      low={LOW}
                      text={p.total_stock ? t('stock.pcs', { n: p.total_stock }) : t('stock.outShort')}
                    />
                  </Link>
                </li>
              )
            })}
          </ul>
          {data.items.length < data.total && (
            <Button variant="secondary" block loading={loadingMore} onClick={more} style={{ marginTop: 'var(--s-4)' }}>
              {t('stock.more')}
            </Button>
          )}
        </>
      )}
    </main>
  )
}

function ListSkeleton() {
  const { t } = useI18n()
  return (
    <div className="card" aria-busy="true" aria-label={t('common.loading')}>
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="list-item">
          <div className="skeleton thumb-sm" />
          <div className="list-item-body stack" style={{ gap: 6 }}>
            <div className="skeleton" style={{ height: 14, width: '60%' }} />
            <div className="skeleton" style={{ height: 12, width: '40%' }} />
          </div>
        </div>
      ))}
    </div>
  )
}
