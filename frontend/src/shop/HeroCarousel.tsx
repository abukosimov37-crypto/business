import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { COLORS, isColor } from '../lib/colors'
import { formatMoney } from '../lib/money'
import { fullName, modelName } from '../lib/productName'
import type { HeroSlide } from './api'
import { BRAND } from '../brand'

// Баннер-карусель главной: одна модель — один слайд (свайп влево/вправо), её цвета — кружки.
// Слайды — товары с галочкой «в баннере». Пока таких нет — фото по умолчанию (белые кроссовки).
// Фото товаров на белом фоне: фон «растворяется» в сером баннере (mix-blend-mode: multiply).

type Item = { id?: number; color: string; photo: string; srcSet?: string; price_from_minor?: number; cutout?: boolean }
type Slide = { brand: string; name: string; items: Item[] }

const FALLBACK: Slide[] = [
  {
    brand: 'Nike',
    name: 'Air Force 1',
    items: [
      { color: 'white', photo: '/hero/af1.webp', srcSet: '/hero/af1-800.webp 800w, /hero/af1.webp 1600w', cutout: true },
      { color: 'black', photo: '/hero/af1-black.webp', srcSet: '/hero/af1-black-800.webp 800w, /hero/af1-black.webp 1103w', cutout: true },
    ],
  },
  { brand: 'New Balance', name: '530', items: [{ color: 'white', photo: '/hero/nb530.webp', srcSet: '/hero/nb530-640.webp 640w, /hero/nb530.webp 945w', cutout: true }] },
]
const AUTO_MS = 7000
const MAX_TILT = 12

export function HeroCarousel({ slides: fromServer }: { slides: HeroSlide[] | null }) {
  const { t } = useI18n()
  const slides: Slide[] = fromServer && fromServer.length ? fromServer : FALLBACK
  const track = useRef<HTMLDivElement>(null)
  const [index, setIndex] = useState(0)
  const [colorOf, setColorOf] = useState<Record<number, number>>({})
  const paused = useRef(false)

  // Текущий слайд — по прокрутке ленты (свайп пальцем или кнопки)
  function onScroll() {
    const el = track.current
    if (el) setIndex(Math.round(el.scrollLeft / el.clientWidth))
  }
  function go(i: number) {
    const el = track.current
    if (!el) return
    const n = (i + slides.length) % slides.length
    el.scrollTo({ left: n * el.clientWidth, behavior: 'smooth' })
  }

  // Сами листаются раз в 7 секунд; пауза, пока покупатель смотрит/трогает
  useEffect(() => {
    if (slides.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const id = window.setInterval(() => { if (!paused.current && !document.hidden) go(index + 1) }, AUTO_MS)
    return () => window.clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, slides.length])

  useEffect(() => { setIndex(0); setColorOf({}); track.current?.scrollTo({ left: 0 }) }, [fromServer])

  return (
    <div className="sf-hc" onPointerEnter={() => { paused.current = true }} onPointerLeave={() => { paused.current = false }}
      onTouchStart={() => { paused.current = true }}>
      {slides === FALLBACK && <span className="sf-hero-word" aria-hidden="true">{BRAND.name}</span>}
      <div className="sf-hc-track" ref={track} onScroll={onScroll} role="group" aria-roledescription="carousel">
        {slides.map((s, i) => (
          <SlideView key={`${s.brand}|${s.name}`} slide={s} n={i + 1} active={i === index}
            color={colorOf[i] ?? 0} onColor={(c) => setColorOf((m) => ({ ...m, [i]: c }))} />
        ))}
      </div>
      {slides.length > 1 && (
        <div className="sf-hc-nav">
          <button type="button" className="sf-round sf-only-desktop" onClick={() => go(index - 1)} aria-label={t('shop.prevSlide')}><Icon name="chevronLeft" size={20} /></button>
          <div className="sf-hc-dots">
            {slides.map((s, i) => (
              <button key={i} type="button" className={i === index ? 'on' : ''} aria-label={fullName(s)}
                aria-current={i === index} onClick={() => go(i)} />
            ))}
          </div>
          <button type="button" className="sf-round sf-only-desktop" onClick={() => go(index + 1)} aria-label={t('shop.nextSlide')}><Icon name="chevronRight" size={20} /></button>
        </div>
      )}
    </div>
  )
}

function SlideView({ slide, n, active, color, onColor }: { slide: Slide; n: number; active: boolean; color: number; onColor: (i: number) => void }) {
  const { t } = useI18n()
  const ref = useRef<HTMLDivElement>(null)
  const item = slide.items[Math.min(color, slide.items.length - 1)]
  // Фото по умолчанию не привязано к товару — ведём в каталог этого бренда
  const href = item.id ? `/shop/p/${item.id}` : `/shop/c/all?brand=${encodeURIComponent(slide.brand)}`

  // Наклон за мышкой (на телефоне палец листает слайды — наклон не нужен)
  function tilt(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== 'mouse' || !ref.current) return
    const r = ref.current.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width - 0.5
    const y = (e.clientY - r.top) / r.height - 0.5
    ref.current.style.setProperty('--ry', `${(x * 2 * MAX_TILT).toFixed(2)}deg`)
    ref.current.style.setProperty('--rx', `${(-y * 2 * MAX_TILT * 0.6).toFixed(2)}deg`)
  }
  function reset() {
    ref.current?.style.setProperty('--ry', '0deg')
    ref.current?.style.setProperty('--rx', '0deg')
  }

  return (
    <div className="sf-hc-slide" aria-roledescription="slide" aria-label={t('shop.slideN', { n })} aria-hidden={!active || undefined}>
      <div ref={ref} className="sf-shoe" onPointerMove={tilt} onPointerLeave={reset}>
        <Link to={href} className="sf-shoe-tilt" tabIndex={active ? 0 : -1} aria-label={fullName(slide)}>
          <div className={`sf-shoe-float${slide.items.some((it) => !it.cutout) ? ' sf-shoe-bg' : ''}`}>
            {slide.items.map((it, i) => (
              <img key={it.photo} src={it.photo} srcSet={it.srcSet} sizes={it.srcSet ? '(max-width: 959px) 92vw, 640px' : undefined}
                alt={i === color ? fullName(slide) : ''}
                className={`sf-shoe-img${it.cutout ? ' cutout' : ' blend'}${i === color ? ' on' : ''}`}
                fetchPriority={n === 1 && i === 0 ? 'high' : 'auto'} loading={n === 1 ? 'eager' : 'lazy'} draggable={false} />
            ))}
          </div>
        </Link>
        <span className="sf-shoe-shadow" aria-hidden="true" />
      </div>
      <div className="sf-hc-info">
        <Link to={href} className="sf-hc-name" tabIndex={active ? 0 : -1}>
          <span className="sf-hc-brand">{slide.brand}</span> {modelName(slide)}
        </Link>
        {item.price_from_minor !== undefined && <span className="sf-hc-price">{formatMoney(item.price_from_minor)}</span>}
        {slide.items.length > 1 && (
          <div className="sf-hc-colors" role="radiogroup" aria-label={t('shop.color')}>
            {slide.items.map((it, i) => (
              <button key={it.photo} type="button" role="radio" aria-checked={i === color} tabIndex={active ? 0 : -1}
                aria-label={isColor(it.color) ? t(`shop.color.${it.color}`) : t('shop.colorNone')}
                title={isColor(it.color) ? t(`shop.color.${it.color}`) : undefined}
                className={`color-dot${i === color ? ' on' : ''}`}
                style={{ background: isColor(it.color) ? COLORS[it.color] : '#ddd' }}
                onClick={() => onColor(i)} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
