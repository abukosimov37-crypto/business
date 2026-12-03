import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { DUSHANBE, YANDEX_MAPS_KEY, addressAt, inTajikistan, loadYmaps, type Point, type YMap, type YMaps } from './maps'

type Props = {
  value: Point | null
  /** Покупатель нажал «Готово»: точка и адрес по ней (может быть пустым). */
  onPick: (p: Point | null, address: string) => void
}

/**
 * Карта в корзине: в центре неподвижная булавка, покупатель двигает карту под ней.
 * Скрипт Яндекса грузится, только когда карту открыли.
 */
export function MapPicker({ value, onPick }: Props) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  if (!YANDEX_MAPS_KEY) return null

  if (!open) {
    return (
      <div className="sf-map-row">
        {value ? (
          <>
            <span className="sf-map-ok"><Icon name="pin" size={16} />{t('shop.mapChosen')}</span>
            <button type="button" className="sf-link" onClick={() => setOpen(true)}>{t('shop.mapChange')}</button>
            <button type="button" className="sf-link" onClick={() => onPick(null, '')}>{t('shop.mapRemove')}</button>
          </>
        ) : (
          <button type="button" className="sf-btn sf-btn-light sf-map-open" onClick={() => setOpen(true)}>
            <Icon name="pin" size={18} />{t('shop.mapPick')}
          </button>
        )}
      </div>
    )
  }
  return <MapBox start={value ?? DUSHANBE} zoom={value ? 17 : 13} onCancel={() => setOpen(false)}
    onDone={(p, a) => { setOpen(false); onPick(p, a) }} />
}

function MapBox({ start, zoom, onDone, onCancel }: {
  start: Point; zoom: number; onDone: (p: Point, a: string) => void; onCancel: () => void
}) {
  const { t } = useI18n()
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<YMap | null>(null)
  const api = useRef<YMaps | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [preview, setPreview] = useState('')
  const [locating, setLocating] = useState(false)
  const [far, setFar] = useState(false)
  const [busy, setBusy] = useState(false)
  const seq = useRef(0)

  useEffect(() => {
    let alive = true
    loadYmaps().then((ymaps) => {
      if (!alive || !el.current) return
      api.current = ymaps
      const m = new ymaps.Map(el.current, { center: [start.lat, start.lng], zoom, controls: ['zoomControl'] },
        { suppressMapOpenBlock: true, yandexMapDisablePoiInteractivity: true })
      map.current = m
      const update = () => {
        const [lat, lng] = m.getCenter()
        const n = ++seq.current
        addressAt(ymaps, { lat, lng }).then((a) => { if (n === seq.current) setPreview(a) }).catch(() => {})
      }
      m.events.add('actionend', update)
      // Нажатие на карту переносит булавку в это место
      m.events.add('click', (e) => { m.panTo(e.get('coords'), { duration: 250 }) })
      update()
      setState('ready')
    }).catch(() => alive && setState('error'))
    return () => { alive = false; map.current?.destroy(); map.current = null }
    // карта создаётся один раз при открытии
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function locate() {
    if (!navigator.geolocation) return
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => { setLocating(false); map.current?.setCenter([pos.coords.latitude, pos.coords.longitude], 17, { duration: 300 }) },
      () => setLocating(false),
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  async function done() {
    const m = map.current
    if (!m) return
    const [lat, lng] = m.getCenter()
    const p = { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 }
    if (!inTajikistan(p)) {
      setFar(true)
      m.setCenter([DUSHANBE.lat, DUSHANBE.lng], 13, { duration: 300 })
      return
    }
    setFar(false)
    let a = preview
    if (!a && api.current) {
      setBusy(true)
      a = await addressAt(api.current, p).catch(() => '')
      setBusy(false)
    }
    onDone(p, a)
  }

  return (
    <div className="sf-map">
      <div className="sf-map-box">
        <div ref={el} className="sf-map-canvas" />
        {state === 'ready' && <span className="sf-map-pin" aria-hidden="true"><Icon name="pin" size={36} /></span>}
        {state !== 'ready' && <p className="sf-map-msg sf-muted">{state === 'error' ? t('shop.mapError') : t('common.loading')}</p>}
      </div>
      <p className={`sf-small sf-map-hint${far ? ' sf-map-far' : ' sf-muted'}`}>{far ? t('shop.mapFar') : preview || t('shop.mapHint')}</p>
      <div className="sf-map-tools">
        <button type="button" className="sf-btn sf-btn-light" onClick={locate} disabled={state !== 'ready' || locating}>
          {locating ? t('common.loading') : t('shop.mapMe')}
        </button>
        <button type="button" className="sf-btn sf-btn-light" onClick={onCancel}>{t('shop.mapCancel')}</button>
        <button type="button" className="sf-btn sf-btn-dark" onClick={done} disabled={state !== 'ready' || busy}>
          {busy ? t('common.loading') : t('shop.mapDone')}</button>
      </div>
    </div>
  )
}
