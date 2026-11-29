import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { useI18n, type MessageKey } from '../i18n'
import { Icon } from '../components/Icon'
import {
  Alert,
  Button,
  EmptyState,
  SelectField,
  Sheet,
  Switch,
  TextField,
  initials,
  useErrorText,
} from '../components/ui'

type UserRow = {
  id: number
  login: string
  full_name: string
  role: { code: string; name: string }
  is_active: boolean
}

const ROLE_CODES = ['seller', 'manager', 'accountant', 'owner'] as const

export default function Users() {
  const { t } = useI18n()
  const { me } = useAuth()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const [users, setUsers] = useState<UserRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<UserRow | 'new' | null>(null)

  const load = useCallback(() => {
    setError(null)
    api<UserRow[]>('/api/users')
      .then(setUsers)
      .catch((e) => setError(errorText(e)))
  }, [errorText])

  useEffect(load, [load])

  return (
    <main className="page">
      <Button variant="ghost" className="page-back" onClick={() => navigate('/profile')}>
        <Icon name="chevronLeft" size={20} />
        {t('common.back')}
      </Button>
      <header className="page-header" style={{ marginTop: 0 }}>
        <h1 className="page-title">{t('users.title')}</h1>
        <Button onClick={() => setEditing('new')}>
          <Icon name="plus" size={20} />
          {t('users.add')}
        </Button>
      </header>

      {error && (
        <div className="stack">
          <Alert>{error}</Alert>
          <Button variant="secondary" onClick={load}>
            {t('common.retry')}
          </Button>
        </div>
      )}

      {!users && !error && (
        <div className="card" aria-busy="true" aria-label={t('common.loading')}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="list-item">
              <div className="skeleton" style={{ width: 40, height: 40, borderRadius: 20 }} />
              <div className="list-item-body stack" style={{ gap: 6 }}>
                <div className="skeleton" style={{ height: 14, width: '55%' }} />
                <div className="skeleton" style={{ height: 12, width: '35%' }} />
              </div>
            </div>
          ))}
        </div>
      )}

      {users && users.length === 0 && <EmptyState icon="users" title={t('users.empty')} />}

      {users && users.length > 0 && (
        <ul className="list card">
          {users.map((u) => (
            <li key={u.id}>
              <button className="list-item" onClick={() => setEditing(u)}>
                <span className="avatar" aria-hidden="true" data-inactive={!u.is_active || undefined}>
                  {initials(u.full_name)}
                </span>
                <span className="list-item-body">
                  <span className="list-item-title list-item-title-wrap">
                    {u.full_name}
                    {u.id === me?.id && <span className="list-item-sub"> · {t('users.you')}</span>}
                  </span>
                  <span className="list-item-meta">
                    <span className="list-item-sub">@{u.login}</span>
                    {u.is_active ? (
                      <span className="badge">{t(`role.${u.role.code}` as MessageKey)}</span>
                    ) : (
                      <span className="badge badge-danger">{t('users.blocked')}</span>
                    )}
                  </span>
                </span>
                <span className="chevron">
                  <Icon name="chevronRight" size={20} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <UserForm
          user={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            load()
          }}
        />
      )}
    </main>
  )
}

function UserForm({ user, onClose, onSaved }: { user: UserRow | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const [fullName, setFullName] = useState(user?.full_name ?? '')
  const [login, setLogin] = useState(user?.login ?? '')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState(user?.role.code ?? 'seller')
  const [active, setActive] = useState(user?.is_active ?? true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const isNew = user === null
  const valid = fullName.trim() && (isNew ? login.length >= 3 && password.length >= 8 : !password || password.length >= 8)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (isNew) {
        await api('/api/users', {
          method: 'POST',
          body: JSON.stringify({ login, full_name: fullName, password, role }),
        })
      } else {
        const patch: Record<string, unknown> = {}
        if (fullName.trim() !== user.full_name) patch.full_name = fullName.trim()
        if (role !== user.role.code) patch.role = role
        if (active !== user.is_active) patch.is_active = active
        if (password) patch.password = password
        await api(`/api/users/${user.id}`, { method: 'PATCH', body: JSON.stringify(patch) })
      }
      onSaved()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title={isNew ? t('users.new') : t('users.edit')} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <TextField label={t('users.fullName')} value={fullName} onChange={(e) => setFullName(e.target.value)}
          autoComplete="off" />
        <TextField label={t('users.login')} value={login} disabled={!isNew} autoCapitalize="none"
          autoCorrect="off" spellCheck={false} autoComplete="off"
          onChange={(e) => setLogin(e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, ''))} />
        <TextField label={isNew ? t('users.password') : t('users.newPassword')} type="password"
          autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)}
          hint={isNew ? undefined : t('users.newPasswordHint')} />
        <SelectField label={t('users.role')} value={role} onChange={(e) => setRole(e.target.value)}>
          {ROLE_CODES.map((r) => (
            <option key={r} value={r}>
              {t(`role.${r}` as MessageKey)}
            </option>
          ))}
        </SelectField>
        {!isNew && <Switch label={t('users.active')} checked={active} onChange={setActive} />}
        {error && <Alert>{error}</Alert>}
        <Button type="submit" size="lg" block loading={busy} disabled={!valid}>
          {isNew ? t('users.create') : t('users.save')}
        </Button>
      </form>
    </Sheet>
  )
}
