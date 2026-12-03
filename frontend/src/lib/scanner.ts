// Камера + ZXing. Встроенный BarcodeDetector в Safari не работает (ТЗ, раздел 2).
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser'
import { BarcodeFormat, DecodeHintType } from '@zxing/library'

export type ScanHandle = { stop: () => void }

export async function startScanner(video: HTMLVideoElement, onCode: (code: string) => void): Promise<ScanHandle> {
  const hints = new Map<DecodeHintType, unknown>()
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
  ])
  hints.set(DecodeHintType.TRY_HARDER, true)
  const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 120 })
  // iOS: без playsinline/muted видео открывается во весь экран и не стартует само
  video.setAttribute('playsinline', 'true')
  video.muted = true
  const controls: IScannerControls = await reader.decodeFromConstraints(
    { audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } },
    video,
    (result) => {
      if (result) onCode(result.getText())
    },
  )
  return { stop: () => controls.stop() }
}

let ctx: AudioContext | null = null

/** Короткий сигнал скана (по желанию, ТЗ 12.1) */
export function beep(freq = 1760) {
  try {
    ctx ??= new AudioContext()
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.frequency.value = freq
    g.gain.setValueAtTime(0.0001, ctx.currentTime)
    g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.12)
    o.connect(g).connect(ctx.destination)
    o.start()
    o.stop(ctx.currentTime + 0.13)
  } catch {
    /* звук недоступен */
  }
}
