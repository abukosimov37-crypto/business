import { useRef, type PointerEvent } from 'react'
import { useI18n } from '../i18n'

// Кроссовок в баннере главной — само фото (вырезано без фона), поэтому всегда точная копия.
// Объём даёт движение: парит, под ним «дышит» тень, наклоняется за мышкой или пальцем.
const MAX_TILT = 12 // градусов

export function HeroShoe() {
  const { t } = useI18n()
  const ref = useRef<HTMLDivElement>(null)

  function tilt(e: PointerEvent<HTMLDivElement>) {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width - 0.5
    const y = (e.clientY - r.top) / r.height - 0.5
    el.style.setProperty('--ry', `${(x * 2 * MAX_TILT).toFixed(2)}deg`)
    el.style.setProperty('--rx', `${(-y * 2 * MAX_TILT * 0.6).toFixed(2)}deg`)
    el.style.setProperty('--gx', `${(50 + x * 60).toFixed(1)}%`)
  }

  function reset() {
    const el = ref.current
    if (!el) return
    el.style.setProperty('--ry', '0deg')
    el.style.setProperty('--rx', '0deg')
    el.style.setProperty('--gx', '50%')
  }

  return (
    <div ref={ref} className="sf-shoe" onPointerMove={tilt} onPointerLeave={reset} onPointerUp={reset} onPointerCancel={reset}>
      <div className="sf-shoe-tilt">
        <div className="sf-shoe-float">
          <img
            className="sf-shoe-img"
            src="/hero/af1.webp"
            srcSet="/hero/af1-800.webp 800w, /hero/af1.webp 1600w"
            sizes="(max-width: 959px) 92vw, 52vw"
            alt={t('shop.heroShoe')}
            fetchPriority="high"
            draggable={false}
          />
          <span className="sf-shoe-glare" aria-hidden="true" />
        </div>
      </div>
      <span className="sf-shoe-shadow" aria-hidden="true" />
    </div>
  )
}
