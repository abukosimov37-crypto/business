import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { Alert, useErrorText } from '../components/ui'
import { COLORS, isColor } from '../lib/colors'
import { formatMoney } from '../lib/money'
import { fullName, modelName } from '../lib/productName'
import { get, isNew, useTitle, type Full } from './api'
import { cart } from './cart'
import { Rail } from './ProductCard'
import { BRAND } from '../brand'

export default function ProductPage() {
  const { id } = useParams()
  const { t } = useI18n()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const [p, setP] = useState<Full | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sel, setSel] = useState<number | null>(null)
  const [photo, setPhoto] = useState(0)
  const [added, setAdded] = useState(false)
  const [needSize, setNeedSize] = useState(false)
  useTitle(p ? `${fullName(p)} — ${BRAND.name}` : BRAND.name, p ? `${fullName(p)}. ${t('shop.metaProduct')}` : undefined)

  useEffect(() => {
    setP(null)
    setSel(null)
    setPhoto(0)
    setAdded(false)
    get<Full>(`/api/public/products/${id}`)
      .then((d) => {
        setP(d)
        const avail = d.variants.filter((v) => v.available)
        if (avail.length === 1) setSel(avail[0].id)
      })
      .catch((e) => setError(errorText(e)))
  }, [id, errorText])

  if (error) return <div className="sf-wrap" style={{ padding: '32px 16px' }}><Alert>{error}</Alert></div>
  if (!p) {
    return (
      <div className="sf-wrap sf-pdp">
        <div className="skeleton" style={{ aspectRatio: '1', borderRadius: 4 }} />
        <div><div className="skeleton" style={{ height: 36, width: '80%' }} /><div className="skeleton" style={{ height: 24, width: '30%', marginTop: 16 }} /></div>
      </div>
    )
  }
  const v = p.variants.find((x) => x.id === sel)
  const photos = p.photos.length ? p.photos : null
  const sub = [p.category, p.audience ? t(`shop.aud.${p.audience as 'men'}`) : ''].filter(Boolean).join(' · ')

  function add() {
    if (!p) return
    if (!v) {
      setNeedSize(true)
      return
    }
    cart.add({ variant_id: v.id, product_id: p.id, name: fullName(p), size: v.size, price_minor: v.price_minor, thumb: p.thumb, max: v.left ?? 10 })
    setAdded(true)
  }

  function slide(i: number) {
    setPhoto(i)
    document.getElementById('sf-slides')?.scrollTo({ left: i * (document.getElementById('sf-slides')?.clientWidth ?? 0), behavior: 'smooth' })
  }

  return (
    <>
      <div className="sf-wrap sf-pdp">
        <div className="sf-gallery">
          {photos && photos.length > 1 && (
            <div className="sf-thumbs">
              {photos.map((ph, i) => (
                <button key={ph.url} type="button" className={i === photo ? 'on' : ''} onMouseEnter={() => slide(i)} onClick={() => slide(i)} aria-label={`${t('lookup.photo', { n: i + 1 })}`}>
                  <img src={ph.thumb} alt="" />
                </button>
              ))}
            </div>
          )}
          <div className="sf-stage">
            {photos ? (
              <div id="sf-slides" className="sf-slides" onScroll={(e) => setPhoto(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
                {photos.map((ph, i) => <img key={ph.url} src={ph.url} alt={`${p.name} · ${i + 1}`} loading={i === 0 ? 'eager' : 'lazy'} fetchPriority={i === 0 ? 'high' : 'auto'} />)}
              </div>
            ) : (
              <div className="sf-slides sf-slides-empty"><Icon name="shoe" size={96} /></div>
            )}
            {photos && photos.length > 1 && (
              <div className="sf-dots sf-only-mobile" aria-hidden="true">{photos.map((_, i) => <span key={i} className={i === photo ? 'on' : ''} />)}</div>
            )}
          </div>
        </div>

        <div className="sf-buy">
          {isNew(p) && <span className="sf-new">{t('shop.newBadge')}</span>}
          <h1 className="sf-pdp-title">{p.brand && <span className="sf-pdp-brand">{p.brand}</span>}{modelName(p)}</h1>
          {sub && <p className="sf-muted">{sub}</p>}
          <p className="sf-pdp-price">{formatMoney(v?.price_minor ?? p.price_from_minor)}</p>

          {p.colors.length > 1 && (
            <div className="sf-pdp-colors">
              <span className="sf-size-head">{t('shop.color')}{isColor(p.color) ? `: ${t(`shop.color.${p.color}`)}` : ''}</span>
              <div className="sf-pdp-swatches">
                {p.colors.map((c) => (
                  <Link key={c.id} to={`/shop/p/${c.id}`} replace className={c.id === p.id ? 'on' : ''} aria-current={c.id === p.id || undefined}
                    aria-label={isColor(c.color) ? t(`shop.color.${c.color}`) : t('shop.otherColors')}>
                    {c.thumb ? <img src={c.thumb} alt="" /> : <span className="color-dot" style={{ background: isColor(c.color) ? COLORS[c.color] : '#ddd' }} />}
                  </Link>
                ))}
              </div>
            </div>
          )}

          <div className="sf-size-head">
            <span className={needSize && !v ? 'sf-warn' : ''}>{t('shop.chooseSize')}</span>
            {v && <span className="sf-muted">{v.label === 'few' ? t('shop.left', { n: v.left ?? 0 }) : t('shop.inStock')}</span>}
          </div>
          <div className={`sf-size-grid${needSize && !v ? ' sf-size-need' : ''}`} role="radiogroup" aria-label={t('shop.size')}>
            {p.variants.map((x) => (
              <button key={x.id} type="button" role="radio" aria-checked={sel === x.id} disabled={!x.available}
                className={sel === x.id ? 'on' : ''} onClick={() => { setSel(x.id); setAdded(false); setNeedSize(false) }}>
                {x.size}
              </button>
            ))}
          </div>
          {needSize && !v && <p className="sf-warn" role="alert">{t('shop.pickSize')}</p>}

          {added ? (
            <div className="sf-added" role="status">
              <span><Icon name="check" size={18} />{t('shop.added')}</span>
              <button type="button" className="sf-btn sf-btn-dark sf-btn-block" onClick={() => navigate('/shop/cart')}>{t('shop.toCart')}</button>
              <Link to="/shop/c/all" className="sf-btn sf-btn-light sf-btn-block">{t('shop.continue')}</Link>
            </div>
          ) : (
            <button type="button" className="sf-btn sf-btn-dark sf-btn-block sf-btn-lg" onClick={add}>{t('shop.add')}</button>
          )}

          <div className="sf-acc">
            {p.description && (
              <details open>
                <summary>{t('shop.about')}<Icon name="chevronRight" size={18} /></summary>
                <p>{p.description}</p>
              </details>
            )}
            <details>
              <summary>{t('shop.deliveryPay')}<Icon name="chevronRight" size={18} /></summary>
              <p>{t('shop.infoDelivery')}</p>
              <p>{t('shop.payNote')}</p>
            </details>
          </div>
        </div>
      </div>

      {p.related.length > 0 && (
        <section className="sf-section">
          <div className="sf-wrap">
            <h2 className="sf-h2">{t('shop.related')}</h2>
            <Rail items={p.related} label={t('shop.related')} />
          </div>
        </section>
      )}
    </>
  )
}
