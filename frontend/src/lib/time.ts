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

// Язык дат. Таджикские названия месяцев задаём сами: в Chromium и, возможно,
// в Safari нет данных для локали tg — вместо них выводится английский.
let lang: 'ru' | 'tg' = 'ru'
export const setDateLang = (l: 'ru' | 'tg') => {
  lang = l
}
const TG_MONTHS = ['январ', 'феврал', 'март', 'апрел', 'май', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр']
const TG_MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
const TG_WEEK = ['Яш', 'Дш', 'Сш', 'Чш', 'Пш', 'Ҷм', 'Шб']

/** Части даты по времени Душанбе */
function parts(d: Date) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: SHOP_TZ, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short' }).formatToParts(d)
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? ''
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'))
  return { y: Number(get('year')), m: Number(get('month')) - 1, d: Number(get('day')), wd }
}

function langFmt(ru: Intl.DateTimeFormat, tg: (x: ReturnType<typeof parts>) => string) {
  return { format: (d: Date) => (lang === 'tg' ? tg(parts(d)) : ru.format(d)) }
}

/** «пн, 30 ноября» / «Дш, 30 ноябр» */
export const fmtDay = langFmt(
  new Intl.DateTimeFormat('ru-RU', { timeZone: SHOP_TZ, day: 'numeric', month: 'long', weekday: 'short' }),
  (x) => `${TG_WEEK[x.wd]}, ${x.d} ${TG_MONTHS[x.m]}`,
)
/** «30 нояб.» */
export const fmtDayShort = langFmt(
  new Intl.DateTimeFormat('ru-RU', { timeZone: SHOP_TZ, day: 'numeric', month: 'short' }),
  (x) => `${x.d} ${TG_MONTHS_SHORT[x.m]}`,
)
/** «нояб. 26» */
export const fmtMonthShort = langFmt(
  new Intl.DateTimeFormat('ru-RU', { timeZone: SHOP_TZ, month: 'short', year: '2-digit' }),
  (x) => `${TG_MONTHS_SHORT[x.m]} ${String(x.y).slice(2)}`,
)
/** «ноябрь 2026 г.» / «ноябр 2026» */
export const fmtMonthYear = langFmt(
  new Intl.DateTimeFormat('ru-RU', { timeZone: SHOP_TZ, month: 'long', year: 'numeric' }),
  (x) => `${TG_MONTHS[x.m]} ${x.y}`,
)
/** «нояб.» — подпись месяца под столбиком */
export const fmtMonthOnly = langFmt(
  new Intl.DateTimeFormat('ru-RU', { timeZone: SHOP_TZ, month: 'short' }),
  (x) => TG_MONTHS_SHORT[x.m],
)
export const fmtDateTime = new Intl.DateTimeFormat('ru-RU', { timeZone: SHOP_TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
