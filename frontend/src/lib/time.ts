// Все даты в учёте — по времени магазина (Душанбе), а не по часам телефона.
export const SHOP_TZ = 'Asia/Dushanbe'

const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: SHOP_TZ, year: 'numeric', month: '2-digit', day: '2-digit' })

/** «2026-11-30» — день в Душанбе для момента времени */
export const shopDay = (d: Date = new Date()) => ymd.format(d)

/** Сдвиг дня «YYYY-MM-DD» на n дней */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return t.toISOString().slice(0, 10)
}

/** Полдень дня в Душанбе — безопасная точка для форматирования даты */
export const dayToDate = (day: string) => new Date(`${day}T12:00:00+05:00`)

export const fmtTime = new Intl.DateTimeFormat('ru-RU', { timeZone: SHOP_TZ, hour: '2-digit', minute: '2-digit' })
export const fmtDay = new Intl.DateTimeFormat('ru-RU', { timeZone: SHOP_TZ, day: 'numeric', month: 'long', weekday: 'short' })
export const fmtDateTime = new Intl.DateTimeFormat('ru-RU', { timeZone: SHOP_TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
