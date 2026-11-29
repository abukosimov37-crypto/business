import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { useI18n, type MessageKey } from '../i18n'
import { Icon } from '../components/Icon'
import { Alert, Button, EmptyState, Sheet, TextField, useErrorText } from '../components/ui'
import { Chips } from '../components/product'
import { formatMoney, parseMoney } from '../lib/money'
import { addDays, dayToDate, fmtDay, shopDay } from '../lib/time'

type Expense = { id: number; expense_date: string; category: 'rent' | 'salary' | 'other'; amount_minor: number; comment: string }

const monthStart = (day: string) => `${day.slice(0, 8)}01`
const monthFmt = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Dushanbe', month: 'long', year: 'numeric' })

function monthEnd(start: string) {
  const [y, m] = start.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}

export default function Expenses() {
  const { t } = useI18n()
  const { can } = useAuth()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const [month, setMonth] = useState(() => monthStart(shopDay()))
  const [items, setItems] = useState<Expense[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  const load = useCallback(() => {
    setItems(null)
    api<{ items: Expense[] }>(`/api/expenses?date_from=${month}&date_to=${monthEnd(month)}`)
      .then((r) => setItems(r.items))
      .catch((e) => setError(errorText(e)))
  }, [month, errorText])
  useEffect(load, [load])

  async function remove(e: Expense) {
    if (!confirm(t('exp.deleteConfirm'))) return
    try {
      await api(`/api/expenses/${e.id}`, { method: 'DELETE' })
      load()
    } catch (err) {
      setError(errorText(err))
    }
  }

  const total = items?.reduce((a, e) => a + e.amount_minor, 0) ?? 0
  const shift = (n: number) => setMonth((m) => monthStart(addDays(n < 0 ? m : monthEnd(m), n)))
  const isCurrent = month === monthStart(shopDay())

  return (
    <main className="page">
      <Button variant="ghost" className="page-back" onClick={() => navigate('/reports')}>
        <Icon name="chevronLeft" size={20} />
        {t('nav.reports')}
      </Button>
      <header className="page-header" style={{ marginTop: 0 }}>
        <h1 className="page-title">{t('exp.title')}</h1>
        {can('expense.manage') && (
          <Button onClick={() => setAdding(true)}><Icon name="plus" size={20} />{t('exp.add')}</Button>
        )}
      </header>
      <div className="day-nav">
        <button type="button" className="icon-btn" onClick={() => shift(-1)} aria-label={t('exp.prev')}><Icon name="chevronLeft" size={20} /></button>
        <span className="day-nav-label">{monthFmt.format(dayToDate(month))}</span>
        <button type="button" className="icon-btn" onClick={() => shift(1)} disabled={isCurrent} aria-label={t('exp.next')}><Icon name="chevronRight" size={20} /></button>
      </div>
      {error && <Alert>{error}</Alert>}
      {items && items.length > 0 && (
        <div className="kpi" style={{ marginBottom: 'var(--s-4)' }}>
          <span>{t('exp.total')}</span>
          <b className="money">{formatMoney(total)}</b>
        </div>
      )}
      {!items && !error && <div className="card skeleton" style={{ height: 140 }} />}
      {items?.length === 0 && <EmptyState icon="wallet" title={t('exp.empty')} />}
      {items && items.length > 0 && (
        <ul className="list card">
          {items.map((e) => (
            <li key={e.id} className="list-item">
              <span className="list-item-body">
                <span className="list-item-title" style={{ display: 'block' }}>{t(`exp.cat.${e.category}` as MessageKey)}</span>
                <span className="list-item-sub">{fmtDay.format(dayToDate(e.expense_date))}{e.comment && ` · ${e.comment}`}</span>
              </span>
              <b className="money">{formatMoney(e.amount_minor)}</b>
              {can('expense.manage') && (
                <button type="button" className="icon-btn" onClick={() => remove(e)} aria-label={t('exp.delete')}><Icon name="trash" size={16} /></button>
              )}
            </li>
          ))}
        </ul>
      )}
      {adding && <AddExpense onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load() }} />}
    </main>
  )
}

function AddExpense({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const [date, setDate] = useState(shopDay())
  const [category, setCategory] = useState<Expense['category']>('rent')
  const [amount, setAmount] = useState('')
  const [comment, setComment] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const minor = parseMoney(amount)
    if (!minor) return setError(t('product.badMoney'))
    setBusy(true)
    setError(null)
    try {
      await api('/api/expenses', { method: 'POST', body: JSON.stringify({ expense_date: date, category, amount_minor: minor, comment }) })
      onSaved()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title={t('exp.new')} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <Chips<Expense['category']> label={t('exp.category')} value={category} onChange={setCategory}
          options={(['rent', 'salary', 'other'] as const).map((c) => ({ value: c, label: t(`exp.cat.${c}`) }))} />
        <div className="grid-2">
          <TextField label={t('exp.amount')} value={amount} inputMode="decimal" onChange={(e) => setAmount(e.target.value)} autoFocus />
          <TextField label={t('exp.date')} type="date" value={date} max={shopDay()} onChange={(e) => setDate(e.target.value)} />
        </div>
        <TextField label={t('exp.comment')} value={comment} onChange={(e) => setComment(e.target.value)} />
        {error && <Alert>{error}</Alert>}
        <Button type="submit" size="lg" block loading={busy} disabled={!amount}>{t('product.save')}</Button>
      </form>
    </Sheet>
  )
}
