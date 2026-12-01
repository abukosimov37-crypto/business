import { useEffect, useState } from 'react'
import { useI18n } from '../i18n'
import { disablePush, enablePush, pushState, sendTestPush, serverKey, type PushState } from '../lib/push'
import { Icon } from './Icon'
import { Alert, Button, Switch, useErrorText } from './ui'

/** Профиль → «Уведомления на телефоне» (новые заказы с сайта и важные события). */
export function PushSettings() {
  const { t } = useI18n()
  const errorText = useErrorText()
  const [state, setState] = useState<PushState | null>(null)
  const [key, setKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ kind: 'success' | 'danger'; text: string } | null>(null)

  useEffect(() => {
    pushState().then(setState).catch(() => setState('unsupported'))
    // Ключ заранее: на iPhone между нажатием и запросом разрешения не должно быть ожидания
    serverKey().then(setKey).catch(() => {})
  }, [])

  async function toggle(on: boolean) {
    setNote(null)
    setBusy(true)
    try {
      if (on) {
        const s = await enablePush(key ?? (await serverKey()))
        setState(s)
        if (s === 'on') setNote({ kind: 'success', text: t('push.enabled') })
      } else {
        await disablePush()
        setState('off')
      }
    } catch (e) {
      setNote({ kind: 'danger', text: e instanceof Error && e.message === 'no service worker' ? t('push.noSw') : errorText(e) })
    } finally {
      setBusy(false)
    }
  }

  async function test() {
    setNote(null)
    setBusy(true)
    try {
      const r = await sendTestPush()
      setNote(r.sent > 0 ? { kind: 'success', text: t('push.testSent') } : { kind: 'danger', text: t('push.testFailed') })
    } catch (e) {
      setNote({ kind: 'danger', text: errorText(e) })
    } finally {
      setBusy(false)
    }
  }

  if (state === null) return null

  return (
    <section className="card stack push-card">
      <div className="push-head">
        <Icon name="bell" />
        <div className="list-item-body">
          <p className="push-title">{t('push.title')}</p>
          <p className="list-item-sub">{t('push.hint')}</p>
        </div>
        {(state === 'on' || state === 'off') && (
          <Switch label={t('push.title')} hideLabel checked={state === 'on'} disabled={busy} onChange={toggle} />
        )}
      </div>
      {state === 'need-install' && <p className="list-item-sub">{t('push.needInstall')}</p>}
      {state === 'unsupported' && <p className="list-item-sub">{t('push.unsupported')}</p>}
      {state === 'denied' && <p className="list-item-sub">{t('push.denied')}</p>}
      {state === 'on' && (
        <Button variant="secondary" onClick={test} loading={busy}>
          {t('push.test')}
        </Button>
      )}
      {note && <Alert kind={note.kind}>{note.text}</Alert>}
    </section>
  )
}
