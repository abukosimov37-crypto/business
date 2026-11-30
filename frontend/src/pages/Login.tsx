import { useState, type FormEvent } from 'react'
import { useAuth } from '../auth/AuthContext'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { LangSwitch } from '../components/LangSwitch'
import { Alert, Button, TextField, useErrorText } from '../components/ui'

// Кириллица в поле (русская/таджикская раскладка): буквы выглядят как латинские,
// но для сервера это другие символы — подсказываем сменить раскладку.
const CYRILLIC = /[\u0400-\u04FF]/

export default function Login() {
  const { login } = useAuth()
  const { t } = useI18n()
  const errorText = useErrorText()
  const [loginName, setLoginName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await login(loginName.trim(), password)
    } catch (err) {
      setError(errorText(err))
      setPassword('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="login">
      <div className="login-card">
        <div className="login-logo">
          <Icon name="shoe" size={38} />
        </div>
        <h1 className="login-title">{t('login.title')}</h1>
        <p className="login-subtitle">{t('login.subtitle')}</p>
        <form className="login-form" onSubmit={submit} noValidate>
          <TextField
            label={t('login.login')}
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={loginName}
            onChange={(e) => setLoginName(e.target.value)}
            hint={CYRILLIC.test(loginName) ? t('login.cyrillicLogin') : undefined}
            required
          />
          <TextField
            label={t('login.password')}
            type="password"
            name="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            hint={CYRILLIC.test(password) ? t('login.cyrillicPassword') : undefined}
            required
          />
          {error && <Alert>{error}</Alert>}
          <Button type="submit" size="lg" block loading={busy} disabled={!loginName || !password}>
            {t('login.submit')}
          </Button>
        </form>
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 'var(--s-8)' }}>
          <LangSwitch />
        </div>
      </div>
    </main>
  )
}
