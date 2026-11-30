import { createElement, useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'

// 3D-кроссовок на главной. Просмотрщик (model-viewer + three.js) грузится отдельно и
// только здесь; пока он загружается — видна картинка-заставка той же модели.
// Модель: белые кроссовки, построены нейросетью TripoSR из фото, на бока наложено само фото
// (см. public/3d/README.txt).
const MODEL = '/3d/af1.glb?v=2'
const POSTER = '/3d/af1-poster.webp?v=2'
// Плавное покачивание вокруг бокового вида: лучшие ракурсы модели из одного фото
const BASE_THETA = 180
const SWAY = 35
const PHI = 74
const orbit = (theta: number) => `${theta}deg ${PHI}deg 105%`

type ModelViewerEl = HTMLElement & { loaded?: boolean; cameraOrbit: string }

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

  // Покачивание; пока покупатель крутит модель сам — пауза, через 2,5 с продолжаем
  useEffect(() => {
    const el = ref.current
    if (!el || !loaded || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let raf = 0
    let pausedUntil = 0
    const start = performance.now()
    const tick = (now: number) => {
      if (now > pausedUntil) el.cameraOrbit = orbit(BASE_THETA + SWAY * Math.sin((now - start) / 2600))
      raf = requestAnimationFrame(tick)
    }
    const pause = () => { pausedUntil = Infinity }
    const resume = () => { pausedUntil = performance.now() + 2500 }
    el.addEventListener('pointerdown', pause)
    window.addEventListener('pointerup', resume)
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      el.removeEventListener('pointerdown', pause)
      window.removeEventListener('pointerup', resume)
    }
  }, [loaded])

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
          'interaction-prompt': 'none',
          'touch-action': 'pan-y',
          'camera-orbit': orbit(BASE_THETA),
          'field-of-view': '28deg',
          // На модели уже фото со своим светом — освещение мягкое, тень подчёркивает объём
          'shadow-intensity': '1.2',
          'shadow-softness': '0.7',
          exposure: '0.9',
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
