import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'

// Учёт посетителей сайта для «Отчётов»: браузеру выдаётся случайный номер,
// при каждом открытии страницы он отправляется на сервер. Без имени и IP.
// Сотрудники (вошли в приложение на этом телефоне) не считаются.

const KEY = 'shop.visitor'
let memory: string | null = null
let lastPath: string | null = null // одна отметка на открытие страницы, без повторов

function newId(): string {
  // randomUUID нет в старых Safari (до 15.4)
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = new Uint8Array(16)
  crypto.getRandomValues(b)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

function visitorId(): string {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved) return saved
    const id = newId()
    localStorage.setItem(KEY, id)
    return id
  } catch {
    // Приватный режим без хранилища — номер живёт до закрытия вкладки
    return (memory ??= newId())
  }
}

export function useVisitTracking() {
  const { pathname } = useLocation()
  const { me } = useAuth()
  useEffect(() => {
    if (me || navigator.webdriver || lastPath === pathname) return
    lastPath = pathname
    fetch('/api/public/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitor: visitorId() }),
      keepalive: true,
    }).catch(() => {})
  }, [pathname, me])
}
