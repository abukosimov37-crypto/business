import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { useI18n, type MessageKey } from '../i18n'
import { Icon } from '../components/Icon'
import { Alert, Button, EmptyState, Sheet, TextField, useErrorText } from '../components/ui'
import { Chips, SearchField } from '../components/product'
import { formatMoney, moneyInput, parseMoney } from '../lib/money'
import { dayToDate, fmtDateTime, fmtDay } from '../lib/time'

type Debt = {
  id: number
  sale_id: number | null
  amount_minor: number
  paid_minor: number
  left_minor: number
  due_date: string | null
  overdue: boolean
  installments: number
  per_installment_minor: number
  status: 'open' | 'closed' | 'cancelled'
  comment: string
  created_at: string
  customer: { id: number; name: string; phone: string } | null
  payments: { id: number; amount_minor: number; method: 'cash' | 'card' | 'transfer'; paid_at: string }[]
  items: { name: string; size: string; quantity: number }[]
}
type Resp = { items: Debt[]; open_total_minor: number; overdue_count: number }
type St = 'open' | 'closed' | 'cancelled'

export default function Debts() {
  const { t } = useI18n()
  const { can } = useAuth()
  const errorText = useErrorText()
  const [st, setSt] = useState<St>('open')
  const [q, setQ] = useState('')
  const [data, setData] = useState<Resp | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [paying, setPaying] = useState<Debt | null>(null)

  const load = useCallback(() => {
    setError(null)
    const p = new URLSearchParams({ status: st })
    if (q.trim()) p.set('q', q.trim())
    api<Resp>(`/api/debts?${p}`).then(setData).catch((e) => setError(errorText(e)))
  }, [st, q, errorText])

  useEffect(() => {
    const id = setTimeout(load, 250)
    return () => clearTimeout(id)
  }, [load])

  return (
    <main className="page">
      <header className="page-header">
        <h1 className="page-title">{t('debts.title')}</h1>
      </header>
      <div className="stack">
        {data && (
          <div className="summary-row" style={{ marginBottom: 0 }}>
            <div className="kpi"><span>{t('debts.total')}</span><b className="money">{formatMoney(data.open_total_minor)}</b></div>
            <div className="kpi"><span>{t('debts.overdue')}</span><b style={{ color: data.overdue_count ? 'var(--danger)' : undefined }}>{data.overdue_count}</b></div>
          </div>
        )}
        <SearchField value={q} onChange={setQ} placeholder={t('debts.search')} />
        <Chips<St> label={t('debts.title')} value={st} onChange={(s) => { setData(null); setSt(s) }}
          options={(['open', 'closed', 'cancelled'] as St[]).map((s) => ({ value: s, label: t(`debts.${s}` as MessageKey) }))} />
        {error && <Alert>{error}</Alert>}
        {!data && !error && <div className="card skeleton" style={{ height: 200 }} />}
        {data?.items.length === 0 && <EmptyState icon="wallet" title={t('debts.empty')} />}
        {data?.items.map((d) => {
          const share = d.amount_minor ? d.paid_minor / d.amount_minor : 0
          return (
            <article key={d.id} className="card order">
              <header className="order-head">
                <div>
                  <h2 className="order-no">{d.customer?.name ?? '—'}</h2>
                  {d.customer && (
                    <a href={`tel:${d.customer.phone}`} className="order-line"><Icon name="phone" size={16} />{d.customer.phone}</a>
                  )}
                </div>
                {d.status === 'open' ? (
                  <span className={`badge ${d.overdue ? 'badge-danger' : 'badge-warning'}`}>
                    {d.due_date ? t('debts.due', { date: fmtDay.format(dayToDate(d.due_date)) }) : t('debts.open')}
                  </span>
                ) : (
                  <span className={`badge ${d.status === 'closed' ? 'badge-success' : ''}`}>{t(`debts.${d.status}` as MessageKey)}</span>
                )}
              </header>
              <div className="debt-amount">
                <div>
                  <span className="list-item-sub">{t('debts.left')}</span>
                  <b className="money" style={{ fontSize: 'var(--text-2xl)' }}>{formatMoney(d.left_minor)}</b>
                </div>
                <span className="list-item-sub">{t('debts.of', { sum: formatMoney(d.amount_minor) })}{d.installments > 1 && ` · ${d.installments} × ${formatMoney(d.per_installment_minor)}`}</span>
              </div>
              <div className="share-track" aria-hidden="true"><div className="share-fill" style={{ width: `${share * 100}%`, background: 'var(--success)' }} /></div>
              {d.items.length > 0 && (
                <p className="list-item-sub">
                  {d.items.map((i) => `${i.name} · ${i.size}${i.quantity > 1 ? ` × ${i.quantity}` : ''}`).join('; ')}
                  {d.sale_id && <> · <Link to="/admin/sales" className="list-link" style={{ textDecoration: 'underline' }}>{t('debts.sale', { id: d.sale_id })}</Link></>}
                </p>
              )}
              {d.payments.length > 0 && (
                <details>
                  <summary className="list-item-sub" style={{ cursor: 'pointer', minHeight: 32 }}>{t('debts.history')} ({d.payments.length})</summary>
                  <ul className="list">
                    {d.payments.map((p) => (
                      <li key={p.id} className="list-item" style={{ paddingLeft: 0, paddingRight: 0, minHeight: 40 }}>
                        <span className="list-item-body list-item-sub">{fmtDateTime.format(new Date(p.paid_at))} · {t(`pay.${p.method}` as MessageKey)}</span>
                        <b className="money">{formatMoney(p.amount_minor)}</b>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {d.status === 'open' && can('debt.manage') && (
                <Button onClick={() => setPaying(d)}><Icon name="wallet" size={18} />{t('debts.accept')}</Button>
              )}
            </article>
          )
        })}
      </div>
      {paying && <PaySheet debt={paying} onClose={() => setPaying(null)} onDone={() => { setPaying(null); load() }} />}
    </main>
  )
}

function PaySheet({ debt, onClose, onDone }: { debt: Debt; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const suggested = Math.min(debt.per_installment_minor, debt.left_minor)
  const [amount, setAmount] = useState(moneyInput(suggested))
  const [method, setMethod] = useState<'cash' | 'card' | 'transfer'>('cash')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const m = parseMoney(amount)
    if (!m) return setError(t('product.badMoney'))
    setBusy(true)
    setError(null)
    try {
      await api(`/api/debts/${debt.id}/payments`, { method: 'POST', body: JSON.stringify({ amount_minor: m, method }) })
      onDone()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title={t('debts.acceptTitle', { id: debt.id })} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <p className="list-item-sub">{debt.customer?.name} · {t('debts.left')} {formatMoney(debt.left_minor)}</p>
        <TextField label={t('debts.amount')} value={amount} inputMode="decimal" onChange={(e) => setAmount(e.target.value)} autoFocus />
        {suggested !== debt.left_minor && (
          <Button type="button" variant="ghost" onClick={() => setAmount(moneyInput(debt.left_minor))}>{t('debts.all', { sum: formatMoney(debt.left_minor) })}</Button>
        )}
        <Chips<'cash' | 'card' | 'transfer'> label={t('pay.method')} value={method} onChange={setMethod}
          options={(['cash', 'card', 'transfer'] as const).map((m) => ({ value: m, label: t(`pay.${m}`) }))} />
        {error && <Alert>{error}</Alert>}
        <Button type="submit" size="lg" block loading={busy}>{t('debts.accept')}</Button>
      </form>
    </Sheet>
  )
}
