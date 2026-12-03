import { BRAND } from '../brand'
// Оплата переводом в Alif Mobi: покупатель после заказа видит сумму и номер,
// копирует номер, переводит в приложении Алифа и жмёт «Я оплатил».
// Пустой номер — выбора способа оплаты в корзине нет (только при получении).
export const ALIF_PAY_NUMBER = BRAND.alif.number
// Как получатель отображается в Alif Mobi — покупатель сверит перед переводом
export const ALIF_PAY_NAME = BRAND.alif.receiverName
// Платёжная ссылка Alif Business (PayLink) — кнопка «Оплатить в Алиф» откроет её.
// Пока ссылки нет — покупатель копирует номер и переводит в Alif Mobi сам.
export const ALIF_PAY_LINK = BRAND.alif.payLink

/** Способ оплаты онлайн включён, если есть ссылка или номер. */
export const ALIF_PAY_ON = !!(ALIF_PAY_LINK || ALIF_PAY_NUMBER)

export type PayMethod = 'cod' | 'alif'

// Последний заказ во вкладке — чтобы «Я оплатил» работало и после обновления страницы
const KEY = 'shop.lastOrder'
export type LastOrder = { id: number; token: string; total_minor: number; pay_method: PayMethod; pay_claimed_at: string | null }

export function saveLastOrder(o: LastOrder) {
  try { sessionStorage.setItem(KEY, JSON.stringify(o)) } catch { /* приватный режим */ }
}

export function loadLastOrder(id: number): LastOrder | null {
  try {
    const o = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as LastOrder | null
    return o && o.id === id ? o : null
  } catch {
    return null
  }
}

/** Копирует текст; на старых телефонах без Clipboard API — через выделение. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  }
}

// Приложение Alif: id в App Store и пакет в Google Play
const ALIF_IOS = 'https://apps.apple.com/app/id1331374853'
const ALIF_ANDROID = 'https://play.google.com/store/apps/details?id=tj.alif.mobi'

/**
 * Ссылка, которая открывает Alif на телефоне. Официальной ссылки «перевод на номер»
 * у Алифа нет, поэтому открываем само приложение: на Android — напрямую
 * (если не установлено — Google Play), на iPhone — через App Store («Открыть»).
 */
export function alifAppUrl(ua = navigator.userAgent): string {
  if (/android/i.test(ua)) {
    return `intent://#Intent;package=tj.alif.mobi;S.browser_fallback_url=${encodeURIComponent(ALIF_ANDROID)};end`
  }
  if (/iphone|ipad|ipod|macintosh/i.test(ua)) return ALIF_IOS
  return ALIF_ANDROID
}

/** Номер для вставки в Alif: 9 цифр без +992. */
export function alifNumberDigits(n = ALIF_PAY_NUMBER): string {
  return n.replace(/\D/g, '').replace(/^992(?=\d{9}$)/, '')
}
