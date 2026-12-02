import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ApiError } from '../api/client'
import { newClientUuid } from '../api/sales'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { Alert, TextField, useErrorText } from '../components/ui'
import { formatMoney } from '../lib/money'
import { useTitle } from './api'
import { cart, useCart } from './cart'
import { MapPicker } from './MapPicker'
import { ALIF_PAY_ON, loadLastOrder, saveLastOrder, type PayMethod } from './pay'
import { PayBox } from './PayBox'
import type { Point } from './maps'

export function Cart() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const items = useCart()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [comment, setComment] = useState('')
  const [hp, setHp] = useState('')
  const [consent, setConsent] = useState(false)
  const [point, setPoint] = useState<Point | null>(null)
  const [aptHint, setAptHint] = useState(false)
  const [pay, setPay] = useState<PayMethod>('cod')
  const [token] = useState(newClientUuid)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useTitle(`${t('shop.cart')} — NYXO`)
  const total = items.reduce((a, i) => a + i.price_minor * i.qty, 0)
  const count = items.reduce((a, i) => a + i.qty, 0)
  const digits = phone.replace(/\D/g, '')
  const phoneOk = digits.length === 9 || (digits.length === 12 && digits.startsWith('992'))

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!phoneOk) return setError(t('shop.badPhone'))
    if (!consent) return setError(t('error.consent_required'))
    setBusy(true)
    try {
      const res = await fetch('/api/public/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_token: token, name, phone, address, comment, website: hp, consent, lat: point?.lat ?? null, lng: point?.lng ?? null, pay_method: pay, items: items.map((i) => ({ variant_id: i.variant_id, quantity: i.qty })) }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new ApiError(res.status, body?.detail?.code ?? (res.status === 422 ? 'validation' : 'unknown'), body?.detail ?? {})
      cart.clear()
      saveLastOrder({ id: body.id, token, total_minor: body.total_minor, pay_method: body.pay_method, pay_claimed_at: body.pay_claimed_at })
      navigate(`/shop/order/${body.id}`, { replace: true, state: body })
    } catch (err) {
      if (err instanceof ApiError && err.code === 'insufficient_stock') setError(t('shop.outNow', { size: String(err.data.size ?? '') }))
      else if (err instanceof ApiError && err.code === 'validation') {
        // FastAPI: detail = [{loc: ['body', 'address'], ...}] — называем поле
        const d = err.data as unknown
        const loc = Array.isArray(d) ? (d[0] as { loc?: unknown[] })?.loc : undefined
        const field = String(loc?.[1] ?? '')
        const label = ({ name: 'shop.yourName', phone: 'shop.phone', address: 'shop.address', comment: 'shop.comment' } as const)[field as 'name']
        setError(label ? t('shop.checkField', { field: t(label) }) : t('shop.checkFields'))
      }
      else setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  if (!items.length) {
    return (
      <div className="sf-wrap sf-empty">
        <Icon name="bag" size={48} />
        <h1 className="sf-h1">{t('shop.cartEmpty')}</h1>
        <p className="sf-muted">{t('shop.cartEmptyHint')}</p>
        <Link to="/shop/c/all" className="sf-btn sf-btn-dark">{t('shop.shopNow')}</Link>
      </div>
    )
  }

  const ready = name.trim().length >= 2 && address.trim().length >= 5 && !!phone && consent

  return (
    <div className="sf-wrap sf-checkout">
      <section>
        <h1 className="sf-h1">{t('shop.cart')} <span className="sf-muted sf-count">{t('shop.itemsN', { n: count })}</span></h1>
        <ul className="sf-lines">
          {items.map((i) => (
            <li key={i.variant_id} className="sf-line">
              <Link to={`/shop/p/${i.product_id}`} className="sf-line-img">
                {i.thumb ? <img src={i.thumb} alt="" /> : <Icon name="shoe" size={32} />}
              </Link>
              <div className="sf-line-body">
                <div className="sf-line-top">
                  <Link to={`/shop/p/${i.product_id}`} className="sf-line-name">{i.name}</Link>
                  <b className="sf-line-price">{formatMoney(i.price_minor * i.qty)}</b>
                </div>
                <span className="sf-muted">{t('shop.size')} {i.size}</span>
                <div className="sf-line-tools">
                  <span className="sf-qty" role="group" aria-label={t('product.qty')}>
                    <button type="button" onClick={() => cart.setQty(i.variant_id, i.qty - 1)} aria-label={i.qty === 1 ? t('shop.remove') : t('shop.less')}>
                      <Icon name={i.qty === 1 ? 'trash' : 'minus'} size={16} />
                    </button>
                    <b aria-live="polite">{i.qty}</b>
                    <button type="button" disabled={i.qty >= i.max} onClick={() => cart.setQty(i.variant_id, i.qty + 1)} aria-label={t('shop.more')}><Icon name="plus" size={16} /></button>
                  </span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <aside className="sf-summary">
        <h2 className="sf-h3">{t('shop.summary')}</h2>
        <div className="sf-sum-row"><span>{t('shop.subtotal')}</span><span>{formatMoney(total)}</span></div>
        <div className="sf-sum-row"><span>{t('shop.delivery')}</span><span>{t('shop.deliveryByCall')}</span></div>
        <div className="sf-sum-row sf-sum-total"><span>{t('sales.total')}</span><b>{formatMoney(total)}</b></div>

        <form className="sf-form" onSubmit={submit}>
          <h2 className="sf-h3">{t('shop.checkout')}</h2>
          <TextField label={t('shop.yourName')} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required minLength={2} />
          <TextField label={t('shop.phone')} value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" placeholder="+992 __ ___ __ __" required />
          <TextField label={t('shop.address')} value={address} onChange={(e) => { setAddress(e.target.value); setAptHint(false) }} autoComplete="street-address" required minLength={5}
            hint={aptHint ? t('shop.mapAptHint') : undefined} />
          <MapPicker value={point} onPick={(p, a) => {
            setPoint(p)
            if (p && a) { setAddress(a); setAptHint(true) }
          }} />
          <TextField label={t('shop.comment')} value={comment} onChange={(e) => setComment(e.target.value)} />
          <label className="hp" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={hp} onChange={(e) => setHp(e.target.value)} /></label>
          {ALIF_PAY_ON ? (
            <fieldset className="sf-pay-choice">
              <legend className="sf-h3">{t('shop.payHow')}</legend>
              <label><input type="radio" name="pay" checked={pay === 'cod'} onChange={() => setPay('cod')} />
                <span><b>{t('shop.payCod')}</b><small className="sf-muted">{t('shop.payNote')}</small></span></label>
              <label><input type="radio" name="pay" checked={pay === 'alif'} onChange={() => setPay('alif')} />
                <span><b>{t('shop.payAlif')}</b><small className="sf-muted">{t('shop.payAlifNote')}</small></span></label>
            </fieldset>
          ) : (
            <p className="sf-muted sf-small">{t('shop.payNote')}</p>
          )}
          <label className="sf-consent">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />
            <span>
              {t('shop.consent')}{' '}
              <Link to="/shop/privacy" target="_blank" rel="noopener">{t('shop.privacyLink')}</Link>{t('shop.consentEnd')}
            </span>
          </label>
          {error && <Alert>{error}</Alert>}
          <button type="submit" className="sf-btn sf-btn-dark sf-btn-block" disabled={!ready || busy} aria-busy={busy}>
            {busy ? t('common.loading') : `${t('shop.placeOrder')} · ${formatMoney(total)}`}
          </button>
        </form>
      </aside>
    </div>
  )
}

export function Done() {
  const { id } = useParams()
  const { t } = useI18n()
  useTitle(`${t('shop.thanks')} — NYXO`)
  const last = loadLastOrder(Number(id))
  return (
    <div className="sf-wrap sf-empty">
      <span className="sold-check" aria-hidden="true"><svg viewBox="0 0 52 52" width="80" height="80"><circle cx="26" cy="26" r="24" /><path d="M15 27l7 7 15-15" /></svg></span>
      <h1 className="sf-h1">{t('shop.thanks')}</h1>
      <p className="sf-lead">{t('shop.orderNo', { id: id ?? '' })}</p>
      {last?.pay_method === 'alif' && ALIF_PAY_ON && <PayBox order={last} />}
      <p className="sf-muted" style={{ maxWidth: 440 }}>{t('shop.weCall')}</p>
      <Link to="/shop" className="sf-btn sf-btn-dark">{t('shop.continue')}</Link>
    </div>
  )
}
