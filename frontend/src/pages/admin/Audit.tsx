import { useCallback, useEffect, useState } from 'react'
import { api } from '../../api/client'
import { useI18n, type MessageKey } from '../../i18n'
import { Alert, Button, EmptyState, useErrorText } from '../../components/ui'
import { fmtDateTime } from '../../lib/time'

type Entry = {
  id: number
  at: string
  user_id: number | null
  user_name: string | null
  action: string
  entity: string
  entity_id: string | null
  old_values: Record<string, unknown> | null
  new_values: Record<string, unknown> | null
  ip: string | null
}

const ACTIONS = ['price_change', 'stock_change', 'sale_create', 'sale_cancel', 'sale_price_override', 'purchase_create', 'product_create', 'product_update', 'variant_create', 'user_create', 'user_update', 'login', 'expense_create', 'expense_delete']

// Поля, которые показываем как деньги
const MONEY = /_minor$/

// Понятные названия полей и объектов вместо технических
const FIELD: Record<string, string> = {
  price_minor: 'Цена', cost_minor: 'Себестоимость', landed_minor: 'Себест. партии', stock: 'Остаток',
  reason: 'Причина', kind: 'Тип', sale_id: 'Продажа', purchase_id: 'Приход', name: 'Название',
  brand: 'Бренд', category: 'Категория', size: 'Размер', barcode: 'Штрихкод', role: 'Роль',
  is_active: 'Доступ', full_name: 'Имя', login: 'Логин', password: 'Пароль', status: 'Статус',
  archived: 'Архив', channel: 'Канал', amount_minor: 'Сумма', category_: 'Категория',
  expense_date: 'Дата', comment: 'Комментарий', product_id: 'Товар', variant_id: 'Размер (id)',
  permissions: 'Права', currency: 'Валюта', rate: 'Курс', qty: 'Пар', url: 'Файл', photo_id: 'Фото',
}
const ENTITY: Record<string, string> = {
  variant: 'Размер', product: 'Товар', sale: 'Продажа', user: 'Сотрудник', role: 'Роль',
  purchase: 'Приход', expense: 'Расход', order: 'Заказ',
}
const KIND: Record<string, string> = { sale: 'продажа', cancel: 'отмена', purchase: 'приход', adjustment: 'корректировка', initial: 'начальный' }

function show(k: string, v: unknown): string {
  if (v === null || v === undefined) return '—'
  if (typeof v === 'number' && MONEY.test(k)) return (v / 100).toLocaleString('ru-RU', { maximumFractionDigits: 2 })
  if (typeof v === 'boolean') return v ? 'да' : 'нет'
  if (k === 'kind' && typeof v === 'string') return KIND[v] ?? v
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

function Diff({ e }: { e: Entry }) {
  const keys = [...new Set([...Object.keys(e.old_values ?? {}), ...Object.keys(e.new_values ?? {})])].filter(
    (k) => !['items', 'id', 'created_by'].includes(k) && (e.new_values?.[k] ?? e.old_values?.[k]) !== null,
  )
  if (!keys.length) return null
  return (
    <div className="diff">
      {keys.map((k) => {
        const o = e.old_values?.[k]
        const n = e.new_values?.[k]
        return (
          <div key={k}>
            <b>{FIELD[k] ?? k}</b>: {o !== undefined && <del>{show(k, o)}</del>}{o !== undefined && n !== undefined && ' → '}{n !== undefined && <ins>{show(k, n)}</ins>}
          </div>
        )
      })}
    </div>
  )
}

export default function Audit() {
  const { t } = useI18n()
  const errorText = useErrorText()
  const [action, setAction] = useState('')
  const [items, setItems] = useState<Entry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [hasMore, setHasMore] = useState(false)

  const fetchPage = useCallback(
    (before?: number) => {
      const p = new URLSearchParams({ limit: '100' })
      if (action) p.set('action', action)
      if (before) p.set('before_id', String(before))
      return api<Entry[]>(`/api/audit?${p}`)
    },
    [action],
  )

  useEffect(() => {
    setItems(null)
    fetchPage()
      .then((r) => {
        setItems(r)
        setHasMore(r.length === 100)
      })
      .catch((e) => setError(errorText(e)))
  }, [fetchPage, errorText])

  async function more() {
    if (!items?.length) return
    const r = await fetchPage(items[items.length - 1].id)
    setItems([...items, ...r])
    setHasMore(r.length === 100)
  }

  const label = (a: string) => {
    const key = `audit.a.${a}` as MessageKey
    const v = t(key)
    return v === key ? a : v
  }

  return (
    <main className="page">
      <header className="page-header">
        <h1 className="page-title">{t('audit.title')}</h1>
      </header>
      <div className="filters">
        <select className="select" value={action} onChange={(e) => setAction(e.target.value)} aria-label={t('audit.what')}>
          <option value="">{t('audit.all')}</option>
          {ACTIONS.map((a) => <option key={a} value={a}>{label(a)}</option>)}
        </select>
      </div>
      {error && <Alert>{error}</Alert>}
      {!items && !error && <div className="table-box skeleton" style={{ height: 300 }} />}
      {items?.length === 0 && <EmptyState icon="history" title={t('audit.empty')} />}
      {items && items.length > 0 && (
        <>
          <div className="table-box">
            <table className="admin-table">
              <thead>
                <tr><th>{t('audit.when')}</th><th>{t('audit.who')}</th><th>{t('audit.what')}</th><th>{t('audit.changes')}</th></tr>
              </thead>
              <tbody>
                {items.map((e) => (
                  <tr key={e.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{fmtDateTime.format(new Date(e.at))}</td>
                    <td>{e.user_name ?? <span className="list-item-sub">{t('audit.system')}</span>}</td>
                    <td>
                      <b>{label(e.action)}</b>
                      <div className="list-item-sub">{ENTITY[e.entity] ?? e.entity}{e.entity_id && ` #${e.entity_id}`}</div>
                    </td>
                    <td><Diff e={e} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {hasMore && <Button variant="secondary" block onClick={more} style={{ marginTop: 'var(--s-3)' }}>{t('audit.more')}</Button>}
        </>
      )}
    </main>
  )
}
