import { useState } from 'react'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { Alert } from '../components/ui'
import { formatMoney } from '../lib/money'
import { ALIF_PAY_LINK, ALIF_PAY_NAME, ALIF_PAY_NUMBER, alifAppUrl, alifNumberDigits, copyText, saveLastOrder, type LastOrder } from './pay'

/** Оплата заказа переводом в Alif Mobi: сумма, номер, «Скопировать», «Я оплатил». */
export function PayBox({ order }: { order: LastOrder }) {
  const { t } = useI18n()
  const [copied, setCopied] = useState<'num' | 'sum' | 'note' | null>(null)
  const [claimed, setClaimed] = useState(!!order.pay_claimed_at)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const amount = String(Math.round(order.total_minor / 100))

  const note = t('shop.payNoteText', { id: String(order.id) })

  async function copy(what: 'num' | 'sum' | 'note') {
    if (await copyText(what === 'num' ? alifNumberDigits() : what === 'sum' ? amount : note)) {
      setCopied(what)
      setTimeout(() => setCopied(null), 2000)
    }
  }

  // Одно нажатие: номер в буфер обмена и сразу в приложение Alif
  async function openAlif() {
    await copyText(alifNumberDigits())
    setCopied('num')
    window.location.href = alifAppUrl()
  }

  async function paid() {
    setBusy(true)
    setError(false)
    try {
      const r = await fetch(`/api/public/orders/${order.id}/paid`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_token: order.token }),
      })
      if (!r.ok) throw new Error(String(r.status))
      const body = await r.json()
      saveLastOrder({ ...order, pay_claimed_at: body.pay_claimed_at })
      setClaimed(true)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  if (claimed) {
    return (
      <div className="sf-paybox sf-paybox-done" role="status">
        <Icon name="check" size={20} />
        <span>{t('shop.payClaimed')}</span>
      </div>
    )
  }

  return (
    <section className="sf-paybox" aria-labelledby="paybox-h">
      <h2 id="paybox-h" className="sf-h3">{t('shop.payTitle')}</h2>
      <div className="sf-paybox-row">
        <span className="sf-muted">{t('shop.paySum')}</span>
        <b className="sf-paybox-big">{formatMoney(order.total_minor)}</b>
        <button type="button" className="sf-btn sf-btn-light sf-btn-sm" onClick={() => copy('sum')}>
          {copied === 'sum' ? t('shop.copied') : t('shop.copy')}
        </button>
      </div>
      {ALIF_PAY_LINK ? (
        <a href={ALIF_PAY_LINK} target="_blank" rel="noopener noreferrer" className="sf-btn sf-btn-dark sf-btn-block">
          {t('shop.payOpenAlif')}
        </a>
      ) : ALIF_PAY_NUMBER && (
        <button type="button" className="sf-btn sf-btn-dark sf-btn-block" onClick={openAlif}>
          {t('shop.payCopyOpen')}
        </button>
      )}
      {ALIF_PAY_NUMBER && <div className="sf-paybox-row">
        <span className="sf-muted">{t('shop.payTo')}</span>
        <b className="sf-paybox-big">{ALIF_PAY_NUMBER}</b>
        <button type="button" className="sf-btn sf-btn-light sf-btn-sm" onClick={() => copy('num')}>
          {copied === 'num' ? t('shop.copied') : t('shop.copy')}
        </button>
      </div>}
      <div className="sf-paybox-row">
        <span className="sf-muted">{t('shop.payComment')}</span>
        <b className="sf-paybox-big">{note}</b>
        <button type="button" className="sf-btn sf-btn-light sf-btn-sm" onClick={() => copy('note')}>
          {copied === 'note' ? t('shop.copied') : t('shop.copy')}
        </button>
      </div>
      {ALIF_PAY_NAME && <p className="sf-small sf-muted">{t('shop.payName', { name: ALIF_PAY_NAME })}</p>}
      <ol className="sf-paybox-steps">
        <li>{ALIF_PAY_LINK ? t('shop.payStepLink') : t('shop.payStep1')}</li>
        <li>{t('shop.payStep2')}</li>
        <li>{t('shop.payStep3', { id: String(order.id) })}</li>
      </ol>
      {error && <Alert>{t('shop.payClaimError')}</Alert>}
      <button type="button" className={`sf-btn sf-btn-block ${ALIF_PAY_LINK ? 'sf-btn-light' : 'sf-btn-dark'}`} onClick={paid} disabled={busy} aria-busy={busy}>
        {busy ? t('common.loading') : t('shop.payDone')}
      </button>
    </section>
  )
}
