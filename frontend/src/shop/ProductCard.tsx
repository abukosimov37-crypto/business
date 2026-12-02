import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { formatMoney } from '../lib/money'
import { fullName } from '../lib/productName'
import { isNew, type Card } from './api'

export function ProductCard({ p, eager }: { p: Card; eager?: boolean }) {
  const { t } = useI18n()
  const [hover, setHover] = useState(false)
  const sub = [p.category, p.audience && p.audience !== 'unisex' ? t(`shop.aud.${p.audience as 'men'}`) : ''].filter(Boolean).join(' · ')
  return (
    <Link to={`/shop/p/${p.id}`} className="sf-card" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <div className="sf-card-img">
        {p.thumb ? (
          <>
            <img src={p.thumb} alt={p.name} loading={eager ? 'eager' : 'lazy'} decoding="async" />
            {p.thumb2 && <img src={p.thumb2} alt="" aria-hidden="true" loading="lazy" decoding="async" className="sf-card-alt" data-on={hover || undefined} />}
          </>
        ) : (
          <span className="sf-card-empty" aria-hidden="true"><Icon name="shoe" size={40} /></span>
        )}
      </div>
      <div className="sf-card-body">
        {isNew(p) && <span className="sf-new">{t('shop.newBadge')}</span>}
        <span className="sf-card-name">{fullName(p)}</span>
        {sub && <span className="sf-card-sub">{sub}</span>}
        <span className="sf-card-sub">{t('shop.sizesN', { n: p.sizes.length })}</span>
        <span className="sf-card-price">
          {p.price_from_minor !== p.price_to_minor && `${t('shop.from')} `}
          {formatMoney(p.price_from_minor)}
        </span>
      </div>
    </Link>
  )
}

// Горизонтальная лента карточек со стрелками на компьютере
export function Rail({ items, label }: { items: Card[]; label: string }) {
  const { t } = useI18n()
  const ref = useRef<HTMLDivElement>(null)
  const go = (dir: number) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.8, behavior: 'smooth' })
  return (
    <div className="sf-rail-wrap">
      <div className="sf-rail-arrows">
        <button type="button" className="sf-round" onClick={() => go(-1)} aria-label={t('shop.prev')}><Icon name="chevronLeft" size={20} /></button>
        <button type="button" className="sf-round" onClick={() => go(1)} aria-label={t('shop.next')}><Icon name="chevronRight" size={20} /></button>
      </div>
      <div className="sf-rail" ref={ref} role="list" aria-label={label}>
        {items.map((p, i) => (
          <div key={p.id} role="listitem" className="sf-rail-item"><ProductCard p={p} eager={i < 3} /></div>
        ))}
      </div>
    </div>
  )
}
