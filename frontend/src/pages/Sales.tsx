import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api/client'
import type { SaleResult } from '../api/sales'
import { useAuth } from '../auth/AuthContext'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { Alert, Button, EmptyState, Sheet, TextField, useErrorText } from '../components/ui'
import { ProductImage } from '../components/product'
import { formatMoney } from '../lib/money'
import { addDays, dayToDate, fmtDay, fmtTime, shopDay } from '../lib/time'


export default function Sales() {
  const { t } = useI18n()
  const { can } = useAuth()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const [day, setDay] = useState(() => shopDay())
  const [sales, setSales] = useState<SaleResult[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState<SaleResult | null>(null)

  const load = useCallback(() => {
    setError(null)
    setSales(null)
    const d = day
    api<{ items: SaleResult[] }>(`/api/sales?date_from=${d}&date_to=${d}`)
      .then((r) => setSales(r.items))
      .catch((e) => setError(errorText(e)))
  }, [day, errorText])

  useEffect(load, [load])

  const done = sales?.filter((s) => s.status === 'completed') ?? []
  const total = done.reduce((a, s) => a + s.total_minor, 0)
  const profit = done.reduce((a, s) => a + (s.profit_minor ?? 0), 0)
  const showProfit = done.some((s) => s.profit_minor !== undefined)
  const isToday = day === shopDay()
  const shift = (n: number) => setDay((d) => addDays(d, n))

  return (
    <main className="page">
      <Button variant="ghost" className="page-back" onClick={() => navigate(-1)}>
        <Icon name="chevronLeft" size={20} />
        {t('common.back')}
      </Button>
      <header className="page-header" style={{ marginTop: 0 }}>
        <h1 className="page-title">{t('sales.title')}</h1>
      </header>

      <div className="day-nav">
        <button type="button" className="icon-btn" onClick={() => shift(-1)} aria-label={t('sales.prevDay')}>
          <Icon name="chevronLeft" size={20} />
        </button>
        <span className="day-nav-label">{fmtDay.format(dayToDate(day))}</span>
        <button type="button" className="icon-btn" onClick={() => shift(1)} disabled={isToday} aria-label={t('sales.nextDay')}>
          <Icon name="chevronRight" size={20} />
        </button>
      </div>

      {sales && sales.length > 0 && (
        <div className="kpis">
          <div className="kpi">
            <span>{t('sales.total')}</span>
            <b className="money">{formatMoney(total)}</b>
          </div>
          <div className="kpi">
            <span>{t('sales.count', { n: done.length })}</span>
            {showProfit && <b className="money" style={{ color: 'var(--success)' }}>+{formatMoney(profit)}</b>}
          </div>
        </div>
      )}

      {error && <Alert>{error}</Alert>}
      {!sales && !error && <div className="card skeleton" style={{ height: 200 }} />}
      {sales && sales.length === 0 && <EmptyState icon="receipt" title={t('sales.empty')} />}

      {sales && sales.length > 0 && (
        <ul className="list card">
          {sales.map((s) => {
            const it = s.items[0]
            const cancelled = s.status === 'cancelled'
            return (
              <li key={s.id} className={`list-item sale-row stock-item${cancelled ? ' sale-cancelled' : ''}`}>
                <ProductImage src={it?.thumb_url ?? undefined} alt="" className="thumb-sm" />
                <span className="list-item-body">
                  <span className="list-item-title">
                    {it?.name}
                    {s.items.length > 1 && ` +${s.items.length - 1}`}
                  </span>
                  <span className="list-item-sub" style={{ display: 'block' }}>
                    {fmtTime.format(new Date(s.sold_at))} · {t('product.size')} {it?.size}
                    {s.seller_name && ` · ${s.seller_name}`}
                    {s.channel === 'online' && ` · ${t('sales.online')}`}
                  </span>
                  {cancelled && (
                    <span className="list-item-sub" style={{ display: 'block', color: 'var(--danger)' }}>
                      {t('sales.cancelled')}: {s.cancel_reason}
                    </span>
                  )}
                </span>
                <span className="sale-right">
                  <b className="money">{formatMoney(s.total_minor)}</b>
                  {can('sale.cancel') && !cancelled && (
                    <button type="button" className="icon-btn" onClick={() => setCancelling(s)} aria-label={t('sales.cancel')}>
                      <Icon name="undo" size={18} />
                    </button>
                  )}
                </span>
              </li>
            )
          })}
        </ul>
      )}

      {cancelling && (
        <CancelSheet sale={cancelling} onClose={() => setCancelling(null)} onDone={() => { setCancelling(null); load() }} />
      )}
    </main>
  )
}

function CancelSheet({ sale, onClose, onDone }: { sale: SaleResult; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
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
        <Button type="submit" variant="danger" size="lg" block loading={busy} disabled={!reason.trim()}>
          {t('sales.confirmCancel')}
        </Button>
      </form>
    </Sheet>
  )
}
