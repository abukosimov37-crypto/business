import { createElement, useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'

// 3D-кроссовок на главной. Просмотрщик (model-viewer + three.js) грузится отдельно и
// только здесь; пока он загружается — видна картинка-заставка той же модели.
// Модель: «Materials Variants Shoe» © 2021 Shopify, CC BY 4.0 (см. public/3d/LICENSE.txt).

// Расцветки внутри модели (KHR_materials_variants)
const VARIANTS = [
  { name: 'midnight', color: '#1f7fb4', label: 'shop.v3dMidnight' },
  { name: 'street', color: 'linear-gradient(135deg, #1a1a1a 60%, #ff4b55 60%)', label: 'shop.v3dStreet' },
  { name: 'beach', color: '#dba3aa', label: 'shop.v3dBeach' },
] as const

type ModelViewerEl = HTMLElement & { variantName: string | null; loaded?: boolean }

// Экономия трафика, 2G или очень слабый телефон — 3D только по кнопке
function lightMode() {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string }; deviceMemory?: number }
  return !!nav.connection?.saveData || /(^|-)2g$/.test(nav.connection?.effectiveType ?? '') || (nav.deviceMemory !== undefined && nav.deviceMemory < 2)
}

export function Hero3D() {
  const { t } = useI18n()
  const ref = useRef<ModelViewerEl>(null)
  const [ready, setReady] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [variant, setVariant] = useState<string>('midnight')
  const [manual] = useState(lightMode)
  const [wanted, setWanted] = useState(false)

  useEffect(() => {
    if (manual && !wanted) return
    let alive = true
    let timer = 0
    // Просмотрщик тяжёлый (~300 КБ): грузим, когда страница уже открылась и браузер
    // свободен. До этого покупатель видит заставку и может пользоваться сайтом.
    const start = () => {
      const go = () => import('@google/model-viewer').then(() => alive && setReady(true)).catch(() => {})
      if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(go, { timeout: 3000 })
      else timer = window.setTimeout(go, 1200)
    }
    const onLoad = () => { timer = window.setTimeout(start, 600) }
    if (document.readyState === 'complete') onLoad()
    else window.addEventListener('load', onLoad, { once: true })
    return () => {
      alive = false
      window.clearTimeout(timer)
      window.removeEventListener('load', onLoad)
    }
  }, [manual, wanted])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onLoad = () => {
      setLoaded(true)
      el.variantName = variant
    }
    el.addEventListener('load', onLoad)
    return () => el.removeEventListener('load', onLoad)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  function pick(name: string) {
    setVariant(name)
    if (ref.current) ref.current.variantName = name
  }

  return (
    <div className="sf-3d">
      {ready ? (
        createElement('model-viewer', {
          ref,
          class: 'sf-3d-viewer',
          src: '/3d/sneaker.glb',
          poster: '/3d/sneaker-poster.webp',
          alt: t('shop.model3d'),
          'camera-controls': '',
          'disable-zoom': '',
          'disable-pan': '',
          'auto-rotate': '',
          'auto-rotate-delay': '0',
          'rotation-per-second': '24deg',
          'interaction-prompt': 'none',
          'touch-action': 'pan-y',
          'camera-orbit': '-30deg 75deg 105%',
          'field-of-view': '28deg',
          'shadow-intensity': '1',
          'shadow-softness': '0.9',
          exposure: '1.05',
          'environment-image': 'neutral',
          loading: 'eager',
          reveal: 'auto',
        },
        // Перемещение выключено — убираем служебную точку в центре, иначе она ловит нажатия
        createElement('span', { slot: 'pan-target', style: { pointerEvents: 'none' } }),
        )
      ) : (
        <>
          <img className="sf-3d-viewer sf-3d-poster" src="/3d/sneaker-poster.webp" alt={t('shop.model3d')} fetchPriority="high" />
          {manual && !wanted && (
            <button type="button" className="sf-btn sf-btn-light sf-btn-sm sf-3d-open" onClick={() => setWanted(true)}>{t('shop.v3dOpen')}</button>
          )}
        </>
      )}
      <div className="sf-3d-bar">
        <div className="sf-3d-swatches" role="radiogroup" aria-label={t('shop.v3dColor')}>
          {VARIANTS.map((v) => (
            <button key={v.name} type="button" role="radio" aria-checked={variant === v.name} aria-label={t(v.label)}
              title={t(v.label)} className={variant === v.name ? 'on' : ''} style={{ background: v.color }}
              disabled={!loaded} onClick={() => pick(v.name)} />
          ))}
        </div>
        <span className="sf-3d-hint">{loaded ? t('shop.v3dHint') : manual && !wanted ? '' : t('shop.v3dLoading')}</span>
      </div>
      <a className="sf-3d-credit" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer license">
        3D: Shopify · CC BY 4.0
      </a>
    </div>
  )
}
