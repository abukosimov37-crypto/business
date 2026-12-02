import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { useI18n, type MessageKey } from '../i18n'
import { api } from '../api/client'
import { pendingOf, useOfflineQueue } from '../offline/queue'
import { fmtDateTime } from '../lib/time'
import { Icon } from '../components/Icon'
import { LangSwitch } from '../components/LangSwitch'
import { PushSettings } from '../components/PushSettings'
import { Alert, Button, Sheet, TextField, initials, useErrorText } from '../components/ui'

export default function Profile() {
  const { me, logout, can } = useAuth()
  const { t } = useI18n()
  const [pwOpen, setPwOpen] = useState(false)
  const q = useOfflineQueue()
  if (!me) return null

  return (
    <main className="page">
      <header className="page-header">
        <h1 className="page-title">{t('profile.title')}</h1>
      </header>

      <div className="stack">
        <section className="card">
          <div className="profile-head">
            <div className="avatar avatar-lg" aria-hidden="true">
              {initials(me.full_name)}
            </div>
            <div className="list-item-body">
              <p className="profile-name">{me.full_name}</p>
              <p className="list-item-sub">
                @{me.login} · {t(`role.${me.role.code}` as MessageKey)}
              </p>
            </div>
          </div>
        </section>

        <section>
          <h2 className="section-title">{t('profile.permissions')}</h2>
          <div className="card">
            <div className="chips">
              {me.role.code === 'owner' ? (
                <span className="badge badge-accent">{t('profile.fullAccess')}</span>
              ) : (
                me.permissions.map((p) => (
                  <span key={p} className="badge badge-accent">
                    {t(`perm.${p}` as MessageKey)}
                  </span>
                ))
              )}
            </div>
          </div>
        </section>

        <section className="card">
          <ul className="list">
            <li>
              <Link to="/shop" className="list-item list-link">
                <Icon name="bag" />
                <span className="list-item-body">{t('profile.shop')}</span>
                <span className="chevron"><Icon name="chevronRight" size={20} /></span>
              </Link>
            </li>
            {can('user.manage') && (
              <li>
                <Link to="/users" className="list-item list-link">
                  <Icon name="users" />
                  <span className="list-item-body">{t('profile.users')}</span>
                  <span className="chevron">
                    <Icon name="chevronRight" size={20} />
                  </span>
                </Link>
              </li>
            )}
            {can('price.edit') && (
              <li>
                <Link to="/promos" className="list-item list-link">
                  <Icon name="tag" />
                  <span className="list-item-body">{t('promo.title')}</span>
                  <span className="chevron"><Icon name="chevronRight" size={20} /></span>
                </Link>
              </li>
            )}
            {can('audit.view') && (
              <li>
                <Link to="/audit" className="list-item list-link">
                  <Icon name="history" />
                  <span className="list-item-body">{t('audit.title')}</span>
                  <span className="chevron"><Icon name="chevronRight" size={20} /></span>
                </Link>
              </li>
            )}
            {can('report.sales') && (
              <li>
                <Link to="/admin/sales" className="list-item list-link">
                  <Icon name="receipt" />
                  <span className="list-item-body">{t('nav.sales')}</span>
                  <span className="chevron"><Icon name="chevronRight" size={20} /></span>
                </Link>
              </li>
            )}
            <li>
              <Link to="/notifications" className="list-item list-link">
                <Icon name="bell" />
                <span className="list-item-body">{t('notif.title')}</span>
                <span className="chevron">
                  <Icon name="chevronRight" size={20} />
                </span>
              </Link>
            </li>
            <li>
              <button className="list-item" onClick={() => setPwOpen(true)}>
                <Icon name="key" />
                <span className="list-item-body">{t('profile.changePassword')}</span>
                <span className="chevron">
                  <Icon name="chevronRight" size={20} />
                </span>
              </button>
            </li>
          </ul>
        </section>

        <PushSettings />

        <section className="card lang-row">
          <span>{t('lang.title')}</span>
          <LangSwitch />
        </section>

        {q.catalogAt && can('scan') && <p className="list-item-sub" style={{ textAlign: 'center' }}>{t('offline.catalogAt', { time: fmtDateTime.format(new Date(q.catalogAt)) })}</p>}

        <Button variant="danger" size="lg" block onClick={() => { const n = pendingOf(me.id); if (!n || confirm(t('offline.logoutWarn', { n }))) logout() }}>
          <Icon name="logout" size={20} />
          {t('profile.logout')}
        </Button>
      </div>

      {pwOpen && <ChangePassword onClose={() => setPwOpen(false)} onDone={logout} />}
    </main>
  )
}

function ChangePassword({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: current, new_password: next }),
      })
      alert(t('password.changed'))
      onDone()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title={t('profile.changePassword')} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <TextField label={t('password.current')} type="password" autoComplete="current-password"
          value={current} onChange={(e) => setCurrent(e.target.value)} />
        <TextField label={t('password.new')} type="password" autoComplete="new-password" minLength={8}
          value={next} onChange={(e) => setNext(e.target.value)} />
        {error && <Alert>{error}</Alert>}
        <Button type="submit" size="lg" block loading={busy} disabled={!current || next.length < 8}>
          {t('users.save')}
        </Button>
      </form>
    </Sheet>
  )
}
