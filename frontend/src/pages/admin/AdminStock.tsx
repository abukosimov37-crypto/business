import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, downloadFile } from '../../api/client'
import type { Variant } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { useI18n } from '../../i18n'
import { Icon } from '../../components/Icon'
import { Alert, Button, EmptyState, useErrorText } from '../../components/ui'
import { Chips, SearchField, StockBadge } from '../../components/product'
import { formatMoney } from '../../lib/money'

type Row = Variant & { name: string; brand: string; category: string; stock_cost_minor?: number }
type Resp = { total: number; items: Row[]; summary: { pairs: number; retail_minor: number; cost_minor?: number } }
type F = 'all' | 'in' | 'low' | 'out'
type Sort = 'name' | 'stock' | 'price'
const PAGE = 100

export default function AdminStock() {
  const { t } = useI18n()
  const { can } = useAuth()
  const errorText = useErrorText()
  const [q, setQ] = useState('')
  const [dq, setDq] = useState('')
  const [f, setF] = useState<F>('all')
  const [sort, setSort] = useState<Sort>('name')
  const [data, setData] = useState<Resp | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const id = setTimeout(() => setDq(q.trim()), 250)
    return () => clearTimeout(id)
  }, [q])

  const url = (offset: number) => {
    const p = new URLSearchParams({ limit: String(PAGE), offset: String(offset), sort })
    if (dq) p.set('q', dq)
    if (f !== 'all') p.set('stock', f)
    return `/api/variants?${p}`
  }

  useEffect(() => {
    let alive = true
    setData(null)
    api<Resp>(url(0))
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(errorText(e)))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dq, f, sort])

  async function more() {
    if (!data) return
    const d = await api<Resp>(url(data.items.length))
    setData({ ...d, items: [...data.items, ...d.items] })
  }

  const showCost = data?.items[0]?.cost_minor !== undefined || data?.summary.cost_minor !== undefined

  return (
    <main className="page">
      <header className="page-header">
        <h1 className="page-title">{t('adm.stockTitle')}</h1>
        {can('export') && (
          <Button variant="secondary" onClick={() => downloadFile('/api/reports/stock.xlsx', 'ostatki.xlsx').catch((e) => setError(errorText(e)))}>
            <Icon name="download" size={20} />Excel
          </Button>
        )}
      </header>

      {data && (
        <div className="summary-row">
          <div className="kpi"><span>{t('adm.pairs')}</span><b>{data.summary.pairs.toLocaleString('ru-RU')}</b></div>
          <div className="kpi"><span>{t('adm.retail')}</span><b className="money">{formatMoney(data.summary.retail_minor)}</b></div>
          {data.summary.cost_minor !== undefined && (
            <div className="kpi"><span>{t('adm.costValue')}</span><b className="money">{formatMoney(data.summary.cost_minor)}</b></div>
          )}
        </div>
      )}

      <div className="filters">
        <SearchField value={q} onChange={setQ} placeholder={t('stock.search')} />
        <Chips<F> label={t('stock.title')} value={f} onChange={setF} options={[
          { value: 'all', label: t('stock.all') },
          { value: 'in', label: t('adm.inStock') },
          { value: 'low', label: t('stock.low') },
          { value: 'out', label: t('stock.out') },
        ]} />
        <label className="field">
          <span className="sr-only">{t('adm.sort')}</span>
          <select className="select" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={t('adm.sort')}>
            <option value="name">{t('adm.sortName')}</option>
            <option value="stock">{t('adm.sortStock')}</option>
            <option value="price">{t('adm.sortPrice')}</option>
          </select>
        </label>
      </div>

      {error && <Alert>{error}</Alert>}
      {!data && !error && <div className="table-box skeleton" style={{ height: 320 }} />}
      {data?.items.length === 0 && <EmptyState icon="search" title={t('stock.notFound')} />}
      {data && data.items.length > 0 && (
        <>
          <div className="table-box">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>{t('adm.product')}</th>
                  <th>{t('adm.size')}</th>
                  <th>{t('adm.barcode')}</th>
                  <th className="num">{t('adm.price')}</th>
                  {showCost && <th className="num">{t('adm.cost')}</th>}
                  <th className="num">{t('adm.stock')}</th>
                  {showCost && <th className="num">{t('adm.stockCost')}</th>}
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link to={`/stock/${r.product_id}`} className="list-link">
                        <b>{r.name}</b>
                        {r.brand && <span className="list-item-sub"> · {r.brand}</span>}
                      </Link>
                    </td>
                    <td><b>{r.size}</b></td>
                    <td className="mono list-item-sub">{r.barcode}</td>
                    <td className="num">{formatMoney(r.price_minor)}</td>
                    {showCost && <td className="num">{formatMoney(r.cost_minor ?? 0)}</td>}
                    <td className="num"><StockBadge n={r.stock} low={2} text={r.stock ? String(r.stock) : t('stock.outShort')} /></td>
                    {showCost && <td className="num">{formatMoney(r.stock_cost_minor ?? 0)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="stock-count" style={{ marginTop: 'var(--s-3)' }}>{t('adm.shown', { n: `${data.items.length} / ${data.total}` })}</p>
          {data.items.length < data.total && <Button variant="secondary" block onClick={more}>{t('stock.more')}</Button>}
        </>
      )}
    </main>
  )
}
