import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { useI18n, type MessageKey } from '../i18n'
import { dismissSale, syncQueue, useOfflineQueue } from '../offline/queue'
import { formatMoney } from '../lib/money'
import { fmtDateTime } from '../lib/time'
import { Icon } from './Icon'
import { Button, Sheet } from './ui'

/** Плашки сверху: «Нет сети», «Не отправлено: N», новые уведомления */
export default function OfflineBar({ online, lowered }: { online: boolean; lowered?: boolean }) {
  const { t } = useI18n()
  const { me } = useAuth()
  const q = useOfflineQueue()
  const [open, setOpen] = useState(false)
  const [unread, setUnread] = useState(0)

  // Уведомления: проверяем раз в минуту и после синхронизации
  useEffect(() => {
    if (!me || !online) return
    let alive = true
    const load = () =>
      api<{ unread: number }>('/api/notifications?unread=true&limit=1')
        .then((r) => alive && setUnread(r.unread))
        .catch(() => {})
    load()
    const id = setInterval(load, 60_000)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [me, online, q.rejected, q.pending])

  const mine = q.items.filter((i) => i.owner_id === me?.id)
  const pending = mine.filter((i) => i.status === 'pending').length
  const rejected = mine.filter((i) => i.status === 'rejected').length

  return (
    <>
      <div className={`top-pills${lowered ? ' top-pills-low' : ''}`} role="status" aria-live="polite">
        {!online && <span className="pill pill-dark">{t('profile.offline')}</span>}
        {pending > 0 && (
          <button type="button" className="pill pill-warning" onClick={() => setOpen(true)}>
            <Icon name="history" size={14} /> {t('offline.pending', { n: pending })}
          </button>
        )}
        {rejected > 0 && (
          <button type="button" className="pill pill-danger" onClick={() => setOpen(true)}>
            {t('offline.rejected', { n: rejected })}
          </button>
        )}
        {unread > 0 && (
          <Link to="/notifications" className="pill pill-dark list-link">
            <Icon name="bell" size={14} /> {unread}
          </Link>
        )}
      </div>
      {open && (
        <Sheet title={t('offline.title')} onClose={() => setOpen(false)}>
          <div className="stack">
            <p className="list-item-sub">{t('offline.hint')}</p>
            <ul className="list card">
              {mine.map((i) => (
                <li key={i.client_uuid} className="list-item">
                  <span className="list-item-body">
                    <span className="list-item-title" style={{ display: 'block', whiteSpace: 'normal' }}>{i.label}</span>
                    <span className="list-item-sub" style={{ display: 'block' }}>{fmtDateTime.format(new Date(i.created_at))} · {formatMoney(i.total_minor)}</span>
                    {i.status === 'rejected' ? (
                      <span className="list-item-sub" style={{ color: 'var(--danger)', display: 'block' }}>
                        {t('offline.statusRejected')}: {t(`offline.reason.${i.error}` as MessageKey, { available: i.available ?? 0 })}
                      </span>
                    ) : (
                      <span className="badge badge-warning">{t('offline.statusPending')}</span>
                    )}
                  </span>
                  {i.status === 'rejected' && (
                    <Button variant="secondary" onClick={() => dismissSale(i.client_uuid)}>{t('offline.dismiss')}</Button>
                  )}
                </li>
              ))}
            </ul>
            {pending > 0 && (
              <Button size="lg" block loading={q.syncing} disabled={!online} onClick={() => syncQueue()}>
                {t('offline.send')}
              </Button>
            )}
          </div>
        </Sheet>
      )}
    </>
  )
}
