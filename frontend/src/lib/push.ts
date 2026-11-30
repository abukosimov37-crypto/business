// Push-уведомления на телефон (Web Push). На iPhone — только в приложении с экрана «Домой»
// (iOS 16.4+): в обычной вкладке Safari подписаться нельзя.
import { api } from '../api/client'

export type PushState = 'unsupported' | 'need-install' | 'denied' | 'off' | 'on'

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

function supported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

async function registration(timeoutMs = 4000): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((res) => setTimeout(() => res(null), timeoutMs)),
  ])
}

function keyBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4)
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return isIOS() && !isStandalone() ? 'need-install' : 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  const reg = await registration()
  if (!reg) return 'unsupported'
  const sub = await reg.pushManager.getSubscription()
  if (sub && Notification.permission === 'granted') {
    // Сервер мог «забыть» подписку (новая база, смена сотрудника) — напоминаем
    api('/api/push/subscribe', { method: 'POST', body: JSON.stringify(sub.toJSON()) }).catch(() => {})
    return 'on'
  }
  return 'off'
}

/** Вызывать прямо из нажатия кнопки: iPhone спрашивает разрешение только в ответ на нажатие. */
export async function enablePush(serverKey: string): Promise<PushState> {
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'off'
  const reg = await registration(10000)
  if (!reg) throw new Error('no service worker')
  const sub = (await reg.pushManager.getSubscription())
    ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(serverKey) }))
  await api('/api/push/subscribe', { method: 'POST', body: JSON.stringify(sub.toJSON()) })
  return 'on'
}

export async function disablePush(): Promise<void> {
  const reg = await registration(2000)
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return
  await api('/api/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {})
  await sub.unsubscribe().catch(() => false)
}

export const serverKey = () => api<{ key: string }>('/api/push/key').then((r) => r.key)
export const sendTestPush = () => api<{ sent: number; failed: number }>('/api/push/test', { method: 'POST' })
