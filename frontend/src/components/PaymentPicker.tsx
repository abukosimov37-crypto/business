/* eslint-disable react-refresh/only-export-components */
import { useI18n, type MessageKey } from '../i18n'
import { useAuth } from '../auth/AuthContext'
import { Chips } from './product'
import { TextField, SelectField } from './ui'
import type { PaymentChoice } from '../api/sales'
import { addDays, shopDay } from '../lib/time'

export type PayState = {
  method: PaymentChoice['method']
  name: string
  phone: string
  prepaid: string
  prepaidMethod: 'cash' | 'card' | 'transfer'
  due: string
  installments: number
}

const KEY = 'pay.lastMethod'

export function initialPay(): PayState {
  let method: PayState['method'] = 'cash'
  try {
    const m = localStorage.getItem(KEY)
    if (m === 'cash' || m === 'card' || m === 'transfer') method = m
  } catch {
    /* ignore */
  }
  return { method, name: '', phone: '', prepaid: '', prepaidMethod: 'cash', due: addDays(shopDay(), 30), installments: 1 }
}

export function rememberMethod(m: PayState['method']) {
  if (m === 'credit') return
  try {
    localStorage.setItem(KEY, m)
  } catch {
    /* ignore */
  }
}

/** Способ оплаты при продаже; «В долг» — только с правом sale.credit */
export function PaymentPicker({ value, onChange }: { value: PayState; onChange: (v: PayState) => void }) {
  const { t } = useI18n()
  const { can } = useAuth()
  const set = (p: Partial<PayState>) => onChange({ ...value, ...p })
  const methods: PayState['method'][] = ['cash', 'card', 'transfer', ...(can('sale.credit') ? (['credit'] as const) : [])]
  return (
    <div className="stack" style={{ gap: 'var(--s-3)' }}>
      <Chips<PayState['method']> label={t('pay.method')} value={value.method} onChange={(m) => set({ method: m })}
        options={methods.map((m) => ({ value: m, label: t(`pay.${m}` as MessageKey) }))} />
      {value.method === 'credit' && (
        <div className="credit-box stack" style={{ gap: 'var(--s-3)' }}>
          <div className="grid-2">
            <TextField label={t('pay.customer')} value={value.name} autoComplete="off" onChange={(e) => set({ name: e.target.value })} />
            <TextField label={t('pay.customerPhone')} value={value.phone} type="tel" inputMode="tel" placeholder="93 123 45 67" onChange={(e) => set({ phone: e.target.value })} />
          </div>
          <div className="grid-2">
            <TextField label={t('pay.prepaid')} value={value.prepaid} inputMode="decimal" placeholder="0" onChange={(e) => set({ prepaid: e.target.value })} />
            <TextField label={t('pay.due')} type="date" value={value.due} min={shopDay()} onChange={(e) => set({ due: e.target.value })} />
          </div>
          <SelectField label={t('pay.installments')} value={String(value.installments)} onChange={(e) => set({ installments: Number(e.target.value) })}>
            {[1, 2, 3, 4, 6, 12].map((n) => <option key={n} value={n}>{n}</option>)}
          </SelectField>
        </div>
      )}
    </div>
  )
}
