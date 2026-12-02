import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, downloadFile } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { Alert, Button, useErrorText } from '../components/ui'
import { Chips } from '../components/product'
import { BarChart } from '../components/BarChart'
import { formatMoney } from '../lib/money'
import { addDays, dayToDate, fmtDayShort, fmtMonthOnly, fmtMonthShort, shopDay } from '../lib/time'

type Row = { revenue_minor: number; items: number; sales: number; profit_minor?: number }
type Report = {
  date_from: string
  date_to: string
  group: 'day' | 'week' | 'month'
  total: Row & { avg_check_minor: number }
  by_period: (Row & { period: string })[]
  by_channel: (Row & { channel: 'store' | 'online' })[]
  by_seller: (Row & { seller_id: number; name: string })[]
  top_products: (Row & { product_id: number; name: string })[]
  expenses?: { total_minor: number; by_category: Record<string, number> }
  by_method: Partial<Record<'cash' | 'card' | 'transfer', number>>
  credit_given_minor: number
  net_profit_minor?: number
  site?: { visitors: number; views: number; by_period: { period: string; visitors: number; views: number }[] }
}
type Range = 'today' | 'week' | 'month' | 'custom'

const dShort = fmtDayShort
const mShort = fmtMonthShort
const dNum = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Dushanbe', day: 'numeric' })
const mNum = fmtMonthOnly
const compactWith = (thousand: string) => (minor: number) => {
  const v = minor / 100
  if (v >= 1000) return `${(v / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} ${thousand}`
  return String(Math.round(v))
}

function rangeOf(r: Range, custom: { from: string; to: string }) {
  const today = shopDay()
  if (r === 'today') return { from: today, to: today }
  if (r === 'week') return { from: addDays(today, -6), to: today }
  if (r === 'month') return { from: addDays(today, -29), to: today }
  return custom
}

/** Заполняем дни без продаж нулями — иначе на графике «пропадают» дни */
function fillDays(rep: Report) {
  if (rep.group !== 'day') return rep.by_period
  const by = new Map(rep.by_period.map((p) => [p.period, p]))
  const out = []
  for (let d = rep.date_from; d <= rep.date_to; d = addDays(d, 1)) out.push(by.get(d) ?? { period: d, revenue_minor: 0, items: 0, sales: 0 })
  return out
}

/** Посетители по периодам; пустые дни — нули, чтобы на графике был виден провал */
function fillVisits(rep: Report) {
  const rows = rep.site?.by_period ?? []
  if (rep.group !== 'day') return rows
  const by = new Map(rows.map((p) => [p.period, p]))
  const out = []
  for (let d = rep.date_from; d <= rep.date_to; d = addDays(d, 1)) out.push(by.get(d) ?? { period: d, visitors: 0, views: 0 })
  return out
}

export default function Reports() {
  const { t, lang } = useI18n()
  const { can } = useAuth()
  const errorText = useErrorText()
  const [range, setRange] = useState<Range>('week')
  const [custom, setCustom] = useState(() => ({ from: addDays(shopDay(), -6), to: shopDay() }))
  const [rep, setRep] = useState<Report | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [table, setTable] = useState(false)
  const [visitTable, setVisitTable] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const { from, to } = rangeOf(range, custom)
  const long = (Date.parse(to) - Date.parse(from)) / 86400000 > 62
  const group = long ? 'month' : 'day'

  useEffect(() => {
    setError(null)
    setRep(null)
    api<Report>(`/api/reports/summary?date_from=${from}&date_to=${to}&group=${group}`)
      .then(setRep)
      .catch((e) => setError(errorText(e)))
  }, [from, to, group, errorText])

  const bars = useMemo(
    () =>
      rep
        ? fillDays(rep).map((p) => ({
            key: p.period,
            // под столбиком — коротко (число или месяц), полная дата — в подсказке
            label: group === 'day' ? dNum.format(dayToDate(p.period)) : mNum.format(dayToDate(p.period)),
            full: group === 'day' ? dShort.format(dayToDate(p.period)) : mShort.format(dayToDate(p.period)),
            value: p.revenue_minor,
            detail: `${formatMoney(p.revenue_minor)} · ${t('reports.salesN', { n: p.sales })}`,
          }))
        : [],
    // lang: подписи дат меняются вместе с языком
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rep, group, t, lang],
  )

  const visitBars = useMemo(
    () =>
      rep?.site
        ? fillVisits(rep).map((p) => ({
            key: p.period,
            label: group === 'day' ? dNum.format(dayToDate(p.period)) : mNum.format(dayToDate(p.period)),
            full: group === 'day' ? dShort.format(dayToDate(p.period)) : mShort.format(dayToDate(p.period)),
            value: p.visitors,
            detail: `${t('reports.visitorsN', { n: p.visitors })} · ${t('reports.viewsN', { n: p.views })}`,
          }))
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rep, group, t, lang],
  )

  async function download(kind: 'xlsx' | 'pdf' | 'stock') {
    setBusy(kind)
    try {
      if (kind === 'stock') await downloadFile('/api/reports/stock.xlsx', 'ostatki.xlsx')
      else await downloadFile(`/api/reports/export.${kind}?date_from=${from}&date_to=${to}`, `otchet_${from}_${to}.${kind}`)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  const tot = rep?.total
  const storeRev = rep?.by_channel.reduce((a, c) => a + c.revenue_minor, 0) || 1

  return (
    <main className="page">
      <header className="page-header">
        <h1 className="page-title">{t('nav.reports')}</h1>
        <div className="row" style={{ flex: 'none', gap: 'var(--s-2)' }}>
          {can('debt.view') && (
            <Link to="/debts" className="btn btn-secondary list-link">{t('debts.title')}</Link>
          )}
          {can('report.finance') && (
            <Link to="/expenses" className="btn btn-secondary list-link btn-icon-mobile" aria-label={t('exp.title')}>
              <Icon name="wallet" size={20} />
              <span className="btn-text">{t('exp.title')}</span>
            </Link>
          )}
        </div>
      </header>

      <div className="stack">
        <Chips<Range>
          label={t('reports.period')}
          value={range}
          onChange={setRange}
          options={[
            { value: 'today', label: t('reports.today') },
            { value: 'week', label: t('reports.week') },
            { value: 'month', label: t('reports.month') },
            { value: 'custom', label: t('reports.custom') },
          ]}
        />
        {range === 'custom' && (
          <div className="grid-2">
            <label className="field"><span className="field-label">{t('reports.from')}</span>
              <input type="date" className="input" value={custom.from} max={custom.to} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, from: e.target.value }))} /></label>
            <label className="field"><span className="field-label">{t('reports.to')}</span>
              <input type="date" className="input" value={custom.to} min={custom.from} max={shopDay()} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, to: e.target.value }))} /></label>
          </div>
        )}

        {error && <Alert>{error}</Alert>}
        {!rep && !error && (
          <div className="kpi-grid">{[0, 1, 2, 3].map((i) => <div key={i} className="kpi skeleton" style={{ height: 76 }} />)}</div>
        )}

        {rep && tot && (
          <>
            <div className="kpi-grid">
              <div className="kpi kpi-hero">
                <span>{t('reports.revenue')}</span>
                <b className="money">{formatMoney(tot.revenue_minor)}</b>
              </div>
              {tot.profit_minor !== undefined && (
                <div className="kpi">
                  <span>{t('reports.grossProfit')}</span>
                  <b className="money">{formatMoney(tot.profit_minor)}</b>
                </div>
              )}
              <div className="kpi">
                <span>{t('reports.sales')}</span>
                <b>{tot.sales} <small className="list-item-sub">· {t('reports.pairsN', { n: tot.items })}</small></b>
              </div>
              <div className="kpi">
                <span>{t('reports.avgCheck')}</span>
                <b className="money">{formatMoney(tot.avg_check_minor)}</b>
              </div>
              {rep.expenses && (
                <>
                  <div className="kpi">
                    <span>{t('reports.expenses')}</span>
                    <b className="money">{formatMoney(rep.expenses.total_minor)}</b>
                  </div>
                  <div className="kpi">
                    <span>{t('reports.netProfit')}</span>
                    <b className="money" style={{ color: (rep.net_profit_minor ?? 0) < 0 ? 'var(--danger)' : undefined }}>{formatMoney(rep.net_profit_minor ?? 0)}</b>
                  </div>
                </>
              )}
              {rep.site && (
                <div className="kpi">
                  <span>{t('reports.siteVisitors')}</span>
                  <b>{rep.site.visitors} <small className="list-item-sub">· {t('reports.viewsN', { n: rep.site.views })}</small></b>
                </div>
              )}
            </div>

            {range !== 'today' && (
              <section className="card chart-card">
                <div className="chart-head">
                  <h2 className="chart-title">{t('reports.revenueBy', { by: group === 'day' ? t('reports.byDay') : t('reports.byMonth') })}</h2>
                  <button type="button" className="btn btn-ghost" style={{ minHeight: 36 }} onClick={() => setTable((x) => !x)} aria-pressed={table}>
                    {table ? t('reports.chart') : t('reports.table')}
                  </button>
                </div>
                {table ? (
                  <table className="data-table">
                    <thead><tr><th>{t('reports.date')}</th><th>{t('reports.revenue')}</th><th>{t('reports.sales')}</th>{tot.profit_minor !== undefined && <th>{t('reports.grossProfit')}</th>}</tr></thead>
                    <tbody>
                      {fillDays(rep).map((p, i) => (
                        <tr key={p.period}><td>{bars[i]?.full}</td><td>{formatMoney(p.revenue_minor)}</td><td>{p.sales}</td>{tot.profit_minor !== undefined && <td>{formatMoney(p.profit_minor ?? 0)}</td>}</tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <BarChart bars={bars} format={compactWith(t('reports.thousand'))} label={t('reports.revenueBy', { by: '' })} />
                )}
              </section>
            )}

            {range !== 'today' && rep.site && (
              <section className="card chart-card">
                <div className="chart-head">
                  <h2 className="chart-title">{t('reports.visitorsBy', { by: group === 'day' ? t('reports.byDay') : t('reports.byMonth') })}</h2>
                  <button type="button" className="btn btn-ghost" style={{ minHeight: 36 }} onClick={() => setVisitTable((x) => !x)} aria-pressed={visitTable}>
                    {visitTable ? t('reports.chart') : t('reports.table')}
                  </button>
                </div>
                {visitTable ? (
                  <table className="data-table">
                    <thead><tr><th>{t('reports.date')}</th><th>{t('reports.siteVisitors')}</th><th>{t('reports.views')}</th></tr></thead>
                    <tbody>
                      {fillVisits(rep).map((p, i) => (
                        <tr key={p.period}><td>{visitBars[i]?.full}</td><td>{p.visitors}</td><td>{p.views}</td></tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <BarChart bars={visitBars} format={(v) => String(v)} label={t('reports.visitorsBy', { by: '' })} />
                )}
              </section>
            )}

            {(Object.keys(rep.by_method).length > 0 || rep.credit_given_minor > 0) && (
              <section>
                <h2 className="section-title">{t('reports.cash')}</h2>
                <div className="card purchase-total">
                  {(['cash', 'card', 'transfer'] as const).map((m) => (
                    <div key={m}><span>{t(`pay.${m}`)}</span><b className="money">{formatMoney(rep.by_method[m] ?? 0)}</b></div>
                  ))}
                  {rep.credit_given_minor > 0 && <div><span>{t('reports.creditGiven')}</span><b className="money">{formatMoney(rep.credit_given_minor)}</b></div>}
                </div>
              </section>
            )}

            {rep.by_channel.length > 0 && (
              <section>
                <h2 className="section-title">{t('reports.byChannel')}</h2>
                <div className="card share-list">
                  {(['store', 'online'] as const).map((ch) => {
                    const r = rep.by_channel.find((c) => c.channel === ch)
                    const share = (r?.revenue_minor ?? 0) / storeRev
                    return (
                      <div key={ch} className="share-row">
                        <div className="share-head">
                          <span>{t(ch === 'store' ? 'sales.store' : 'sales.online')}</span>
                          <b className="money">{formatMoney(r?.revenue_minor ?? 0)}</b>
                        </div>
                        <div className="share-track" aria-hidden="true"><div className="share-fill" style={{ width: `${share * 100}%` }} /></div>
                        <span className="list-item-sub">{Math.round(share * 100)}% · {t('reports.salesN', { n: r?.sales ?? 0 })}</span>
                      </div>
                    )
                  })}
                </div>
              </section>
            )}

            {rep.by_seller.length > 0 && (
              <section>
                <h2 className="section-title">{t('reports.bySeller')}</h2>
                <ul className="list card">
                  {rep.by_seller.map((s) => (
                    <li key={s.seller_id} className="list-item">
                      <span className="list-item-body">
                        <span className="list-item-title" style={{ display: 'block' }}>{s.name}</span>
                        <span className="list-item-sub">{t('reports.salesN', { n: s.sales })} · {t('reports.pairsN', { n: s.items })}</span>
                      </span>
                      <span style={{ textAlign: 'right' }}>
                        <b className="money">{formatMoney(s.revenue_minor)}</b>
                        {s.profit_minor !== undefined && <span className="list-item-sub" style={{ display: 'block' }}>+{formatMoney(s.profit_minor)}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {rep.top_products.length > 0 && (
              <section>
                <h2 className="section-title">{t('reports.top')}</h2>
                <ul className="list card">
                  {rep.top_products.map((p, i) => (
                    <li key={p.product_id}>
                      <Link to={`/stock/${p.product_id}`} className="list-item list-link">
                        <span className="rank">{i + 1}</span>
                        <span className="list-item-body"><span className="list-item-title" style={{ display: 'block', whiteSpace: 'normal' }}>{p.name}</span></span>
                        <span style={{ textAlign: 'right' }}>
                          <b>{t('reports.pairsN', { n: p.items })}</b>
                          <span className="list-item-sub" style={{ display: 'block' }}>{formatMoney(p.revenue_minor)}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {tot.sales === 0 && <p className="list-item-sub" style={{ textAlign: 'center' }}>{t('reports.noSales')}</p>}

            {can('export') && (
              <section>
                <h2 className="section-title">{t('reports.export')}</h2>
                <div className="actions-row">
                  <Button variant="secondary" loading={busy === 'xlsx'} onClick={() => download('xlsx')}><Icon name="download" size={20} />Excel</Button>
                  <Button variant="secondary" loading={busy === 'pdf'} onClick={() => download('pdf')}><Icon name="download" size={20} />PDF</Button>
                  <Button variant="secondary" loading={busy === 'stock'} onClick={() => download('stock')}><Icon name="download" size={20} />{t('reports.stockFile')}</Button>
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  )
}
