import { useId, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../api/client'
import { useI18n, type MessageKey } from '../i18n'
import { Alert, TextField, useErrorText } from '../components/ui'
import { Icon } from '../components/Icon'
import { useTitle } from './api'
import { COMPANY } from './company'
import { BRAND } from '../brand'

const FAQ: [MessageKey, MessageKey][] = [
  ['shop.faqOrderQ', 'shop.faqOrderA'],
  ['shop.faqMapQ', 'shop.faqMapA'],
  ['shop.faqAlifQ', 'shop.faqAlifA'],
  ['shop.faqReturnQ', 'shop.faqReturnA'],
  ['shop.faqSiteQ', 'shop.faqSiteA'],
]

const digits = COMPANY.phone.replace(/\D/g, '')

/** Поддержка покупателей: позвонить, WhatsApp, частые вопросы и форма обращения. */
export default function Support() {
  const { t } = useI18n()
  const errorText = useErrorText()
  useTitle(`${t('shop.support')} — ${BRAND.name}`)
  const msgId = useId()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [orderId, setOrderId] = useState('')
  const [message, setMessage] = useState('')
  const [consent, setConsent] = useState(false)
  const [hp, setHp] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (!consent) return setError(t('shop.supportConsentNeed'))
    setBusy(true)
    try {
      const res = await fetch('/api/public/support', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, phone, message, consent, website: hp, order_id: Number(orderId) || null }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => null)
        throw new ApiError(res.status, body?.detail?.code ?? (res.status === 422 ? 'validation' : 'unknown'), body?.detail ?? {})
      }
      setSent(true)
    } catch (err) {
      if (err instanceof ApiError && err.code === 'validation') setError(t('shop.checkFields'))
      else if (err instanceof ApiError && err.code === 'too_many_requests') setError(t('shop.supportTooMany'))
      else setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className="sf-wrap sf-legal sf-support">
      <h1 className="sf-h1">{t('shop.support')}</h1>
      <p>{t('shop.supportLead')}</p>

      {digits && (
        <div className="sf-support-actions">
          <a className="sf-btn sf-btn-dark" href={`tel:+${digits}`}><Icon name="phone" size={18} />{t('shop.supportCall')}</a>
          {COMPANY.whatsapp && <a className="sf-btn sf-btn-light" href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer">{t('shop.supportWhatsapp')}</a>}
          {COMPANY.telegram && (
            <a className="sf-btn sf-btn-light" href={`https://t.me/${COMPANY.telegram.replace(/^@/, '')}`} target="_blank" rel="noopener noreferrer">{t('shop.supportTelegram')}</a>
          )}
        </div>
      )}
      <p className="sf-muted">
        {COMPANY.phone}{COMPANY.hours && ` · ${t('shop.coHours')}: ${COMPANY.hours}`}
      </p>

      <section>
        <h2 className="sf-h3">{t('shop.faq')}</h2>
        {FAQ.map(([q, a]) => (
          <details key={q} className="sf-faq">
            <summary>{t(q)}</summary>
            <p>{t(a)}</p>
          </details>
        ))}
      </section>

      <section>
        <h2 className="sf-h3">{t('shop.supportWrite')}</h2>
        {sent ? (
          <p className="sf-legal-box" role="status">{t('shop.supportSent')}</p>
        ) : (
          <form className="sf-form" onSubmit={submit}>
            <TextField label={t('shop.yourName')} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required minLength={2} maxLength={128} />
            <TextField label={t('shop.phone')} value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" placeholder="+992 __ ___ __ __" required />
            <TextField label={t('shop.supportOrder')} value={orderId} onChange={(e) => setOrderId(e.target.value.replace(/\D/g, ''))} inputMode="numeric" />
            <div className="field">
              <label className="field-label" htmlFor={msgId}>{t('shop.supportMessage')}</label>
              <textarea id={msgId} className="input sf-textarea" value={message} onChange={(e) => setMessage(e.target.value)} required minLength={5} maxLength={1000} rows={5} />
            </div>
            <label className="hp" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={hp} onChange={(e) => setHp(e.target.value)} /></label>
            <label className="sf-consent">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />
              <span>{t('shop.supportConsent')} <Link to="/shop/privacy" target="_blank" rel="noopener">{t('shop.privacyLink')}</Link>.</span>
            </label>
            {error && <Alert>{error}</Alert>}
            <button type="submit" className="sf-btn sf-btn-dark sf-btn-block" disabled={busy} aria-busy={busy}>
              {busy ? t('common.loading') : t('shop.supportSend')}
            </button>
          </form>
        )}
      </section>
    </article>
  )
}
