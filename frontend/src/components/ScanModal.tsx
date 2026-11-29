import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useI18n } from '../i18n'
import { Icon } from './Icon'
import { beep, startScanner, type ScanHandle } from '../lib/scanner'

/** Камера поверх экрана: сканирует один код и закрывается (приход, поиск) */
export default function ScanModal({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const { t } = useI18n()
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState(false)
  const done = useRef(false)

  useEffect(() => {
    let h: ScanHandle | null = null
    let cancelled = false
    if (!video.current) return
    startScanner(video.current, (code) => {
      if (done.current) return
      done.current = true
      beep()
      onCode(code)
    })
      .then((x) => (cancelled ? x.stop() : (h = x)))
      .catch(() => setError(true))
    return () => {
      cancelled = true
      h?.stop()
    }
  }, [onCode])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <div className="scanner scan-modal" role="dialog" aria-modal="true" aria-label={t('nav.scanner')}>
      <video ref={video} className="scanner-video" muted playsInline autoPlay aria-hidden="true" />
      {!error && (
        <div className="scanner-shade" aria-hidden="true" style={{ paddingBottom: 0 }}>
          <div className="scanner-frame scanning">
            <span className="scanner-line" />
          </div>
        </div>
      )}
      <header className="scanner-top">
        <h2 className="scanner-title">{t('nav.scanner')}</h2>
        <button type="button" className="glass-btn" onClick={onClose} aria-label={t('users.cancel')}>
          <Icon name="close" size={22} />
        </button>
      </header>
      {error && (
        <div className="scanner-msg">
          <p className="scanner-msg-title">{t('scanner.unavailable')}</p>
        </div>
      )}
    </div>,
    document.body,
  )
}
