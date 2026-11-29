import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { api } from '../../api/client'
import type { SaleResult } from '../../api/sales'
import { useAuth } from '../../auth/AuthContext'
import { useI18n } from '../../i18n'
import { Icon } from '../../components/Icon'
import { Alert, Button, EmptyState, Sheet, TextField, useErrorText } from '../../components/ui'
import { formatMoney } from '../../lib/money'
import { addDays, fmtDateTime, shopDay } from '../../lib/time'

type User = { id: number; full_name: string }

export default function AdminSales() {
  const { t } = useI18n()
  const { can } = useAuth()
  const errorText = useErrorText()
  const [from, setFrom] = useState(() => addDays(shopDay(), -6))
  const [to, setTo] = useState(() => shopDay())
  const [status, setStatus] = useState('')
  const [channel, setChannel] = useState('')
  const [seller, setSeller] = useState('')
  const [users, setUsers] = useState<User[]>([])
  const [sales, setSales] = useState<SaleResult[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState<SaleResult | null>(null)

  useEffect(() => {
    if (can('user.manage')) api<User[]>('/api/users').then(setUsers).catch(() => {})
  }, [can])

  const load = useCallback(() => {
    setSales(null)
    setError(null)
    const p = new URLSearchParams({ date_from: from, date_to: to, limit: '500' })
    if (status) p.set('status', status)
    if (channel) p.set('channel', channel)
    if (seller) p.set('seller_id', seller)
    api<{ items: SaleResult[] }>(`/api/sales?${p}`)
      .then((r) => setSales(r.items))
      .catch((e) => setError(errorText(e)))
  }, [from, to, status, channel, seller, errorText])
  useEffect(load, [load])

  // Продавцы из самих продаж — если нет права на список сотрудников
  const sellers = useMemo(() => {
    const m = new Map<number, string>()
    users.forEach((u) => m.set(u.id, u.full_name))
    sales?.forEach((s) => s.seller_name && m.set(s.seller_id, s.seller_name))
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]))
  }, [users, sales])

  const done = sales?.filter((s) => s.status === 'completed') ?? []
  const total = done.reduce((a, s) => a + s.total_minor, 0)
  const profit = done.reduce((a, s) => a + (s.profit_minor ?? 0), 0)
  const showProfit = sales?.some((s) => s.profit_minor !== undefined)

  return (
    <main className="page">
      <header className="page-header">
        <h1 className="page-title">{t('adm.salesTitle')}</h1>
      </header>
      <div className="filters">
        <label className="field"><span className="field-label">{t('reports.from')}</span>
          <input type="date" className="input" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="field"><span className="field-label">{t('reports.to')}</span>
          <input type="date" className="input" value={to} min={from} max={shopDay()} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        <label className="field"><span className="field-label">{t('adm.status')}</span>
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">{t('adm.allStatuses')}</option>
            <option value="completed">{t('adm.completed')}</option>
            <option value="cancelled">{t('adm.cancelledOnly')}</option>
          </select></label>
        <label className="field"><span className="field-label">{t('adm.channel')}</span>
          <select className="select" value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="">{t('adm.allChannels')}</option>
            <option value="store">{t('sales.store')}</option>
            <option value="online">{t('sales.online')}</option>
          </select></label>
        <label className="field"><span className="field-label">{t('adm.seller')}</span>
          <select className="select" value={seller} onChange={(e) => setSeller(e.target.value)}>
            <option value="">{t('adm.allSellers')}</option>
            {sellers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select></label>
      </div>

      {sales && (
        <div className="summary-row">
          <div className="kpi"><span>{t('reports.revenue')}</span><b className="money">{formatMoney(total)}</b></div>
          <div className="kpi"><span>{t('reports.sales')}</span><b>{done.length}</b></div>
          {showProfit && <div className="kpi"><span>{t('reports.grossProfit')}</span><b className="money">{formatMoney(profit)}</b></div>}
        </div>
      )}

      {error && <Alert>{error}</Alert>}
      {!sales && !error && <div className="table-box skeleton" style={{ height: 300 }} />}
      {sales?.length === 0 && <EmptyState icon="receipt" title={t('reports.noSales')} />}
      {sales && sales.length > 0 && (
        <div className="table-box">
          <table className="admin-table">
            <thead>
              <tr>
                <th>№</th><th>{t('adm.time')}</th><th>{t('adm.items')}</th><th>{t('adm.seller')}</th><th>{t('adm.channel')}</th>
                <th className="num">{t('adm.sum')}</th>{showProfit && <th className="num">{t('adm.profit')}</th>}<th>{t('adm.status')}</th><th />
              </tr>
            </thead>
            <tbody>
              {sales.map((s) => {
                const cancelled = s.status === 'cancelled'
                return (
                  <tr key={s.id} className={cancelled ? 'sale-cancelled' : undefined}>
                    <td className="list-item-sub">{s.id}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{fmtDateTime.format(new Date(s.sold_at))}</td>
                    <td>{s.items.map((i) => <div key={i.id}>{i.name} · <b>{i.size}</b>{i.quantity > 1 && ` × ${i.quantity}`}</div>)}</td>
                    <td>{s.seller_name}</td>
                    <td>{t(s.channel === 'store' ? 'sales.store' : 'sales.online')}</td>
                    <td className="num money">{formatMoney(s.total_minor)}</td>
                    {showProfit && <td className="num">{s.profit_minor !== undefined ? formatMoney(s.profit_minor) : ''}</td>}
                    <td>{cancelled ? <span className="badge badge-danger" title={s.cancel_reason ?? ''}>{t('sales.cancelled')}</span> : <span className="badge badge-success">{t('adm.done')}</span>}</td>
                    <td>
                      {can('sale.cancel') && !cancelled && (
                        <button type="button" className="icon-btn" onClick={() => setCancelling(s)} aria-label={t('sales.cancel')}><Icon name="undo" size={16} /></button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {cancelling && <CancelSale sale={cancelling} onClose={() => setCancelling(null)} onDone={() => { setCancelling(null); load() }} />}
    </main>
  )
}

function CancelSale({ sale, onClose, onDone }: { sale: SaleResult; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await api(`/api/sales/${sale.id}/cancel`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) })
      onDone()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet title={t('sales.cancelTitle', { id: sale.id })} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <p className="list-item-sub">{t('sales.cancelHint')}</p>
        <TextField label={t('sales.cancelReason')} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        {error && <Alert>{error}</Alert>}
        <Button type="submit" variant="danger" size="lg" block loading={busy} disabled={!reason.trim()}>{t('sales.confirmCancel')}</Button>
      </form>
    </Sheet>
  )
}
