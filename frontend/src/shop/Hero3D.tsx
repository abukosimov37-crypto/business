import { createElement, useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'

// 3D-кроссовок на главной. Просмотрщик (model-viewer + three.js) грузится отдельно и
// только здесь; пока он загружается — видна картинка-заставка той же модели.
// Модель: белые кроссовки, построены нейросетью TripoSR из фото (см. public/3d/README.txt).
const MODEL = '/3d/af1.glb'
const POSTER = '/3d/af1-poster.webp'

type ModelViewerEl = HTMLElement & { loaded?: boolean }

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
    const onLoad = () => setLoaded(true)
    el.addEventListener('load', onLoad)
    return () => el.removeEventListener('load', onLoad)
  }, [ready])

  return (
    <div className="sf-3d">
      {ready ? (
        createElement('model-viewer', {
          ref,
          class: 'sf-3d-viewer',
          src: MODEL,
          poster: POSTER,
          alt: t('shop.model3d'),
          'camera-controls': '',
          'disable-zoom': '',
          'disable-pan': '',
          'auto-rotate': '',
          'auto-rotate-delay': '0',
          'rotation-per-second': '24deg',
          'interaction-prompt': 'none',
          'touch-action': 'pan-y',
          'camera-orbit': '-40deg 72deg 105%',
          'field-of-view': '28deg',
          // Белая модель без текстуры: мягкий свет и тень показывают объём
          'shadow-intensity': '1.4',
          'shadow-softness': '0.6',
          exposure: '0.5',
          'tone-mapping': 'neutral',
          'environment-image': 'neutral',
          loading: 'eager',
          reveal: 'auto',
        },
        // Перемещение выключено — убираем служебную точку в центре, иначе она ловит нажатия
        createElement('span', { slot: 'pan-target', style: { pointerEvents: 'none' } }),
        )
      ) : (
        <>
          <img className="sf-3d-viewer sf-3d-poster" src={POSTER} alt={t('shop.model3d')} fetchPriority="high" />
          {manual && !wanted && (
            <button type="button" className="sf-btn sf-btn-light sf-btn-sm sf-3d-open" onClick={() => setWanted(true)}>{t('shop.v3dOpen')}</button>
          )}
        </>
      )}
      <div className="sf-3d-bar">
        <span className="sf-3d-hint">{loaded ? t('shop.v3dHint') : manual && !wanted ? '' : t('shop.v3dLoading')}</span>
      </div>
    </div>
  )
}
