import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { get, useTitle, type Home as HomeData } from './api'
import { Rail } from './ProductCard'

export default function Home() {
  const { t } = useI18n()
  const [d, setD] = useState<HomeData | null>(null)
  const [failed, setFailed] = useState(false)
  useTitle(`NYXO — ${t('shop.tagline')}`, t('shop.metaDescription'))

  useEffect(() => {
    get<HomeData>('/api/public/home').then(setD).catch(() => setFailed(true))
  }, [])

  const hero = d?.new.find((p) => p.photo)
  const sections = d?.sections.filter((s) => s.count > 0) ?? []

  return (
    <>
      <section className="sf-hero">
        <div className="sf-wrap sf-hero-in">
          <div className="sf-hero-text">
            <p className="sf-kicker">{t('shop.heroKicker')}</p>
            <h1 className="sf-display">{t('shop.heroTitle')}</h1>
            <p className="sf-hero-sub">{t('shop.heroText')}</p>
            <div className="sf-hero-cta">
              <Link to="/shop/c/all" className="sf-btn sf-btn-dark">{t('shop.shopNow')}</Link>
              <Link to="/shop/c/new" className="sf-btn sf-btn-light">{t('shop.navNew')}</Link>
            </div>
          </div>
          <div className="sf-hero-media" aria-hidden={!hero}>
            <span className="sf-hero-word" aria-hidden="true">NYXO</span>
            {hero ? (
              <Link to={`/shop/p/${hero.id}`} className="sf-hero-shot" aria-label={hero.name}>
                <img src={hero.photo!} alt={hero.name} fetchPriority="high" />
              </Link>
            ) : (
              <span className="sf-hero-shot sf-hero-placeholder"><Icon name="shoe" size={120} /></span>
            )}
          </div>
        </div>
      </section>

      {failed && <p className="sf-wrap sf-muted" style={{ padding: '24px 16px' }}>{t('shop.loadFailed')}</p>}

      {d && d.new.length > 0 && (
        <section className="sf-section">
          <div className="sf-wrap">
            <div className="sf-section-head">
              <h2 className="sf-h2">{t('shop.navNew')}</h2>
              <Link to="/shop/c/new" className="sf-more">{t('shop.seeAll')}<Icon name="arrowRight" size={18} /></Link>
            </div>
            <Rail items={d.new} label={t('shop.navNew')} />
          </div>
        </section>
      )}

      {sections.length > 0 && (
        <section className="sf-section">
          <div className="sf-wrap">
            <h2 className="sf-h2">{t('shop.forWhom')}</h2>
            <div className={`sf-tiles sf-tiles-${sections.length}`}>
              {sections.map((s) => (
                <Link key={s.key} to={`/shop/c/${s.key}`} className="sf-tile">
                  {s.photo ? <img src={s.photo} alt="" loading="lazy" /> : <span className="sf-tile-empty"><Icon name="shoe" size={64} /></span>}
                  <span className="sf-tile-label">
                    <span className="sf-tile-title">{t(`shop.aud.${s.key}`)}</span>
                    <span className="sf-btn sf-btn-light sf-btn-sm">{t('shop.look')}</span>
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {d && d.brands.length > 0 && (
        <section className="sf-section">
          <div className="sf-wrap">
            <h2 className="sf-h2">{t('shop.brands')}</h2>
            <div className="sf-brands">
              {d.brands.map((b) => <Link key={b} to={`/shop/c/all?brand=${encodeURIComponent(b)}`}>{b}</Link>)}
            </div>
          </div>
        </section>
      )}

      <section className="sf-section sf-perks-wrap">
        <div className="sf-wrap sf-perks">
          <div><Icon name="truck" size={28} /><h3>{t('shop.perkDelivery')}</h3><p>{t('shop.infoDelivery')}</p></div>
          <div><Icon name="wallet" size={28} /><h3>{t('shop.perkPay')}</h3><p>{t('shop.payNote')}</p></div>
          <div><Icon name="phone" size={28} /><h3>{t('shop.perkCall')}</h3><p>{t('shop.weCall')}</p></div>
        </div>
      </section>
    </>
  )
}
