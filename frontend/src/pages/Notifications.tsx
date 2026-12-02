import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api/client'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { Alert, Button, EmptyState, useErrorText } from '../components/ui'
import { fmtDateTime } from '../lib/time'

type N = { id: number; kind: string; title: string; body: string; created_at: string; read_at: string | null; data: Record<string, unknown> | null }

export default function Notifications() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const [items, setItems] = useState<N[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    api<{ items: N[] }>('/api/notifications')
      .then((r) => setItems(r.items))
      .catch((e) => setError(errorText(e)))
  }, [errorText])
  useEffect(load, [load])

  async function readAll() {
    await api('/api/notifications/read-all', { method: 'POST' }).catch(() => {})
    load()
  }

  const unread = items?.some((n) => !n.read_at)
  // Заголовок — на языке интерфейса по типу уведомления (текст с сервера — по-русски)
  const title = (n: N) => {
    if (n.kind === 'offline_sale_rejected') return t('notif.k.offline_sale_rejected')
    if (n.kind === 'order_new') return t('notif.k.order_new', { id: String(n.data?.order_id ?? '') })
    if (n.kind === 'order_paid_claim') return t('notif.k.order_paid_claim', { id: String(n.data?.order_id ?? '') })
    return n.title
  }

  return (
    <main className="page">
      <Button variant="ghost" className="page-back" onClick={() => navigate(-1)}>
        <Icon name="chevronLeft" size={20} />
        {t('common.back')}
      </Button>
      <header className="page-header" style={{ marginTop: 0 }}>
        <h1 className="page-title">{t('notif.title')}</h1>
        {unread && <Button variant="secondary" onClick={readAll}>{t('notif.readAll')}</Button>}
      </header>
      {error && <Alert>{error}</Alert>}
      {!items && !error && <div className="card skeleton" style={{ height: 160 }} />}
      {items?.length === 0 && <EmptyState icon="bell" title={t('notif.empty')} />}
      {items && items.length > 0 && (
        <ul className="list card">
          {items.map((n) => (
            <li key={n.id} className={`list-item notif${n.read_at ? '' : ' notif-unread'}`}>
              <span className="notif-dot" aria-hidden="true" />
              <span className="list-item-body">
                <span style={{ display: 'block', fontWeight: 600 }}>{title(n)}</span>
                <span style={{ display: 'block' }}>{n.body}</span>
                <span className="list-item-sub">{fmtDateTime.format(new Date(n.created_at))}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
