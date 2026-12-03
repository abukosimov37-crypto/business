import { useEffect, useState, type FormEvent } from 'react'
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
import { BRAND } from '../brand'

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
  const [aptHint, setAptHint] = useState<'' | 'apt' | 'none'>('')
  const [pay, setPay] = useState<PayMethod>('cod')
  const [promoOpen, setPromoOpen] = useState(false)
  const [promoText, setPromoText] = useState('')
  const [promo, setPromo] = useState<{ code: string; discount_minor: number; total_minor: number } | null>(null)
  const [promoError, setPromoError] = useState<string | null>(null)
  const [promoBusy, setPromoBusy] = useState(false)
  const [token] = useState(newClientUuid)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useTitle(`${t('shop.cart')} — ${BRAND.name}`)
  const total = items.reduce((a, i) => a + i.price_minor * i.qty, 0)
  const count = items.reduce((a, i) => a + i.qty, 0)
  const promoErrorText = (err: unknown) => {
    if (err instanceof ApiError && err.code === 'promo_min_total')
      return t('error.promo_min_total', { sum: formatMoney(Number(err.data.min_total_minor ?? 0)) })
    return errorText(err)
  }
  const lineKey = items.map((i) => `${i.variant_id}x${i.qty}`).join(',')

  async function applyPromo(code = promoText) {
    if (!code.trim()) return
    setPromoBusy(true)
    setPromoError(null)
    try {
      const res = await fetch('/api/public/promo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, items: items.map((i) => ({ variant_id: i.variant_id, quantity: i.qty })) }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new ApiError(res.status, body?.detail?.code ?? 'unknown', body?.detail ?? {})
      setPromo({ code: body.code, discount_minor: body.discount_minor, total_minor: body.total_minor })
    } catch (err) {
      setPromo(null)
      setPromoError(promoErrorText(err))
    } finally {
      setPromoBusy(false)
    }
  }

  // Корзина изменилась — пересчитываем скидку по уже применённому коду
  useEffect(() => {
    if (promo && items.length) void applyPromo(promo.code)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineKey])

  const toPay = promo ? promo.total_minor : total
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
        body: JSON.stringify({ client_token: token, name, phone, address, comment, website: hp, consent, lat: point?.lat ?? null, lng: point?.lng ?? null, pay_method: pay, promo: promo?.code ?? null, items: items.map((i) => ({ variant_id: i.variant_id, quantity: i.qty })) }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new ApiError(res.status, body?.detail?.code ?? (res.status === 422 ? 'validation' : 'unknown'), body?.detail ?? {})
      cart.clear()
      saveLastOrder({ id: body.id, token, total_minor: body.total_minor, pay_method: body.pay_method, pay_claimed_at: body.pay_claimed_at })
      navigate(`/shop/order/${body.id}`, { replace: true, state: body })
    } catch (err) {
      if (err instanceof ApiError && err.code === 'insufficient_stock') setError(t('shop.outNow', { size: String(err.data.size ?? '') }))
      else if (err instanceof ApiError && err.code.startsWith('promo_')) {
        setPromo(null)
        setPromoError(promoErrorText(err))
        setError(promoErrorText(err))
      }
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
        {promo && (
          <div className="sf-sum-row sf-sum-discount"><span>{t('shop.promoDiscount', { code: promo.code })}</span><span>−{formatMoney(promo.discount_minor)}</span></div>
        )}
        <div className="sf-sum-row"><span>{t('shop.delivery')}</span><span>{t('shop.deliveryByCall')}</span></div>
        <div className="sf-sum-row sf-sum-total"><span>{t('sales.total')}</span><b>{formatMoney(toPay)}</b></div>
        <div className="sf-promo">
          {promo ? (
            <p className="sf-promo-ok">
              <Icon name="tag" size={16} />{t('shop.promoApplied', { code: promo.code })}
              <button type="button" className="sf-link" onClick={() => { setPromo(null); setPromoText('') }}>{t('shop.mapRemove')}</button>
            </p>
          ) : !promoOpen ? (
            <button type="button" className="sf-link" onClick={() => setPromoOpen(true)}>{t('shop.promoHave')}</button>
          ) : (
            <div className="sf-promo-row">
              <input className="input" value={promoText} onChange={(e) => setPromoText(e.target.value.toUpperCase())}
                placeholder={t('shop.promoPlaceholder')} aria-label={t('shop.promoPlaceholder')} autoCapitalize="characters"
                autoCorrect="off" spellCheck={false} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void applyPromo() } }} />
              <button type="button" className="sf-btn sf-btn-light" onClick={() => applyPromo()} disabled={!promoText.trim() || promoBusy}>
                {promoBusy ? '…' : t('shop.promoApply')}
              </button>
            </div>
          )}
          {promoError && <p className="sf-promo-err" role="alert">{promoError}</p>}
        </div>

        <form className="sf-form" onSubmit={submit}>
          <h2 className="sf-h3">{t('shop.checkout')}</h2>
          <TextField label={t('shop.yourName')} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required minLength={2} />
          <TextField label={t('shop.phone')} value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" placeholder="+992 __ ___ __ __" required />
          <TextField label={t('shop.address')} value={address} onChange={(e) => { setAddress(e.target.value); setAptHint('') }} autoComplete="street-address" required minLength={5}
            hint={aptHint === 'apt' ? t('shop.mapAptHint') : aptHint === 'none' ? t('shop.mapNoAddress') : undefined} />
          <MapPicker value={point} onPick={(p, a) => {
            setPoint(p)
            if (p && a) { setAddress(a); setAptHint('apt') } else setAptHint(p ? 'none' : '')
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
              {t('shop.agree').split(/(\{\w+\})/).map((part, i) => {
                const links: Record<string, [string, string]> = {
                  '{terms}': ['/shop/legal/terms', t('shop.agreeTerms')],
                  '{consent}': ['/shop/legal/consent', t('shop.agreeConsent')],
                  '{privacy}': ['/shop/privacy', t('shop.privacyLink')],
                }
                const l = links[part]
                return l ? <Link key={i} to={l[0]} target="_blank" rel="noopener">{l[1]}</Link> : part
              })}
            </span>
          </label>
          {error && <Alert>{error}</Alert>}
          <button type="submit" className="sf-btn sf-btn-dark sf-btn-block" disabled={!ready || busy} aria-busy={busy}>
            {busy ? t('common.loading') : `${t('shop.placeOrder')} · ${formatMoney(toPay)}`}
          </button>
        </form>
      </aside>
    </div>
  )
}

export function Done() {
  const { id } = useParams()
  const { t } = useI18n()
  useTitle(`${t('shop.thanks')} — ${BRAND.name}`)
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
