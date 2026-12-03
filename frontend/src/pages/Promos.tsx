import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api/client'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { Alert, Button, EmptyState, Sheet, Switch, TextField, useErrorText } from '../components/ui'
import { Chips } from '../components/product'
import { formatMoney, parseMoney } from '../lib/money'
import { dayToDate, fmtDay, shopDay } from '../lib/time'
import { BRAND } from '../brand'

type Promo = {
  id: number; code: string; percent: number | null; amount_minor: number | null
  min_total_minor: number; expires_on: string | null; max_uses: number | null; uses: number; active: boolean
}

/** Промокоды для сайта: скидка процентом или суммой, срок, лимит, минимальная сумма. */
export default function Promos() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const [items, setItems] = useState<Promo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  const load = useCallback(() => {
    api<{ items: Promo[] }>('/api/promos').then((r) => setItems(r.items)).catch((e) => setError(errorText(e)))
  }, [errorText])
  useEffect(load, [load])

  async function toggle(p: Promo, active: boolean) {
    try {
      const upd = await api<Promo>(`/api/promos/${p.id}`, { method: 'PATCH', body: JSON.stringify({ active }) })
      setItems((xs) => xs?.map((x) => (x.id === p.id ? upd : x)) ?? null)
    } catch (e) {
      setError(errorText(e))
    }
  }

  const expired = (p: Promo) => !!p.expires_on && p.expires_on < shopDay()
  const usedUp = (p: Promo) => p.max_uses != null && p.uses >= p.max_uses

  return (
    <main className="page">
      <Button variant="ghost" className="page-back" onClick={() => navigate('/profile')}>
        <Icon name="chevronLeft" size={20} />
        {t('nav.profile')}
      </Button>
      <header className="page-header" style={{ marginTop: 0 }}>
        <h1 className="page-title">{t('promo.title')}</h1>
        <Button onClick={() => setAdding(true)}><Icon name="plus" size={20} />{t('promo.add')}</Button>
      </header>
      <p className="muted" style={{ marginTop: 0 }}>{t('promo.hint')}</p>
      {error && <Alert>{error}</Alert>}
      {!items && !error && <div className="card skeleton" style={{ height: 140 }} />}
      {items?.length === 0 && <EmptyState icon="tag" title={t('promo.empty')} />}
      {items && items.length > 0 && (
        <ul className="list card">
          {items.map((p) => (
            <li key={p.id} className="list-item">
              <span className="list-item-body">
                <span className="list-item-title" style={{ display: 'block' }}>
                  <b className="promo-code">{p.code}</b>{' '}
                  {p.percent != null ? `−${p.percent}%` : `−${formatMoney(p.amount_minor ?? 0)}`}
                </span>
                <span className="list-item-sub">
                  {[
                    t('promo.usesN', { n: p.uses }) + (p.max_uses != null ? ` / ${p.max_uses}` : ''),
                    p.min_total_minor > 0 && t('promo.fromSum', { sum: formatMoney(p.min_total_minor) }),
                    p.expires_on && t('promo.until', { date: fmtDay.format(dayToDate(p.expires_on)) }),
                    expired(p) && t('promo.expired'),
                    usedUp(p) && t('promo.usedUp'),
                  ].filter(Boolean).join(' · ')}
                </span>
              </span>
              <Switch label={t('promo.active')} hideLabel checked={p.active} onChange={(v) => toggle(p, v)} />
            </li>
          ))}
        </ul>
      )}
      {adding && <AddPromo onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load() }} />}
    </main>
  )
}

function AddPromo({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const [code, setCode] = useState('')
  const [kind, setKind] = useState<'percent' | 'amount'>('percent')
  const [value, setValue] = useState('')
  const [minTotal, setMinTotal] = useState('')
  const [until, setUntil] = useState('')
  const [maxUses, setMaxUses] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const clean = code.replace(/\s/g, '').toUpperCase()
    if (!/^[A-Z0-9_-]{3,32}$/.test(clean)) return setError(t('promo.badCode'))
    const body: Record<string, unknown> = { code: clean }
    if (kind === 'percent') {
      const n = Number(value)
      if (!Number.isInteger(n) || n < 1 || n > 90) return setError(t('promo.badPercent'))
      body.percent = n
    } else {
      const m = parseMoney(value)
      if (!m) return setError(t('product.badMoney'))
      body.amount_minor = m
    }
    if (minTotal) {
      const m = parseMoney(minTotal)
      if (m == null) return setError(t('product.badMoney'))
      body.min_total_minor = m
    }
    if (until) body.expires_on = until
    if (maxUses) {
      const n = Number(maxUses)
      if (!Number.isInteger(n) || n < 1) return setError(t('promo.badUses'))
      body.max_uses = n
    }
    setBusy(true)
    try {
      await api('/api/promos', { method: 'POST', body: JSON.stringify(body) })
      onSaved()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title={t('promo.new')} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <TextField label={t('promo.code')} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
          autoCapitalize="characters" autoCorrect="off" spellCheck={false} placeholder={`${BRAND.name.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8) || 'SALE'}10`} autoFocus />
        <Chips<'percent' | 'amount'> label={t('promo.kind')} value={kind} onChange={setKind}
          options={[{ value: 'percent', label: t('promo.kindPercent') }, { value: 'amount', label: t('promo.kindAmount') }]} />
        <TextField label={kind === 'percent' ? t('promo.percent') : t('promo.amount')} value={value}
          inputMode={kind === 'percent' ? 'numeric' : 'decimal'} onChange={(e) => setValue(e.target.value)} />
        <div className="grid-2">
          <TextField label={t('promo.minTotal')} value={minTotal} inputMode="decimal" onChange={(e) => setMinTotal(e.target.value)} />
          <TextField label={t('promo.maxUses')} value={maxUses} inputMode="numeric" onChange={(e) => setMaxUses(e.target.value)} />
        </div>
        <TextField label={t('promo.untilLabel')} type="date" value={until} min={shopDay()} onChange={(e) => setUntil(e.target.value)} />
        {error && <Alert>{error}</Alert>}
        <Button type="submit" size="lg" block loading={busy} disabled={!code || !value}>{t('product.save')}</Button>
      </form>
    </Sheet>
  )
}
