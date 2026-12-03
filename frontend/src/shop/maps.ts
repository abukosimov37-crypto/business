// Яндекс Карты в корзине: покупатель отмечает точку доставки.
// Ключ «JavaScript API и HTTP Геокодер» из кабинета developer.tech.yandex.ru.
// Ключ всё равно виден в коде страницы — его защищает ограничение
// «HTTP Referer: nyxostore.com» в кабинете Яндекса. Пустой ключ — кнопки карты нет.
export const YANDEX_MAPS_KEY = '5816c435-0a8d-4d7c-8b00-7d1a04caf9c0'
// Отдельный ключ «HTTP Геокодер» — адрес по точке (ключ JavaScript API этого не умеет)
export const YANDEX_GEOCODER_KEY = 'bb91e814-ace5-435a-98a9-43b114e1a280'

export type Point = { lat: number; lng: number }

// Центр Душанбе — откуда карта открывается по умолчанию
export const DUSHANBE: Point = { lat: 38.5598, lng: 68.787 }

/** Точка в Таджикистане (примерно) — доставляем только туда. */
export function inTajikistan(p: Point): boolean {
  return p.lat >= 36 && p.lat <= 41.5 && p.lng >= 67 && p.lng <= 75.5
}

/** Ссылка «открыть точку в Яндекс Картах» — для курьера, ключ не нужен. */
export function mapLink(p: Point): string {
  return `https://yandex.ru/maps/?pt=${p.lng},${p.lat}&z=17&l=map`
}

/** «Таджикистан, Душанбе, проспект Рудаки, 45» → «Душанбе, проспект Рудаки, 45» */
export function shortAddress(line: string): string {
  return line.replace(/^\s*(Таджикистан|Tajikistan)\s*,\s*/i, '').trim()
}

// --- минимальные типы API Яндекс Карт 2.1 (только то, чем пользуемся)
type Coords = [number, number]
export interface YMap {
  getCenter(): Coords
  setCenter(c: Coords, zoom?: number, opts?: { duration?: number }): void
  panTo(c: Coords, opts?: { duration?: number }): void
  events: { add(name: string, cb: (e: { get(k: 'coords'): Coords }) => void): void }
  destroy(): void
}
interface GeoResult { geoObjects: { get(i: number): { getAddressLine(): string } | undefined } }
export interface YMaps {
  ready(cb: () => void): void
  Map: new (el: HTMLElement, state: { center: Coords; zoom: number; controls: string[] },
    opts?: Record<string, unknown>) => YMap
  geocode(q: Coords, opts?: { results?: number }): Promise<GeoResult>
}

let loading: Promise<YMaps> | null = null

/** Загружает скрипт Яндекс Карт один раз — только когда покупатель открыл карту. */
export function loadYmaps(): Promise<YMaps> {
  const w = window as unknown as { ymaps?: YMaps }
  if (w.ymaps) return new Promise((ok) => w.ymaps!.ready(() => ok(w.ymaps!)))
  loading ??= new Promise<YMaps>((ok, fail) => {
    const s = document.createElement('script')
    s.src = `https://api-maps.yandex.ru/2.1/?apikey=${encodeURIComponent(YANDEX_MAPS_KEY)}&lang=ru_RU`
    s.async = true
    s.onload = () => (w.ymaps ? w.ymaps.ready(() => ok(w.ymaps!)) : fail(new Error('ymaps')))
    s.onerror = () => { loading = null; fail(new Error('ymaps')) }
    document.head.appendChild(s)
  })
  return loading
}

type GeocoderJson = { response?: { GeoObjectCollection?: { featureMember?: {
  GeoObject?: { metaDataProperty?: { GeocoderMetaData?: { text?: string } } } }[] } } }

/** Адрес из ответа HTTP Геокодера (первый найденный дом). */
export function addressFromGeocoder(json: GeocoderJson): string {
  const text = json.response?.GeoObjectCollection?.featureMember?.[0]?.GeoObject
    ?.metaDataProperty?.GeocoderMetaData?.text
  return text ? shortAddress(text) : ''
}

/** Адрес точки по координатам (обратный геокодер Яндекса). */
export async function addressAt(ymaps: YMaps, p: Point): Promise<string> {
  if (YANDEX_GEOCODER_KEY) {
    const u = `https://geocode-maps.yandex.ru/1.x/?apikey=${encodeURIComponent(YANDEX_GEOCODER_KEY)}` +
      `&geocode=${p.lng},${p.lat}&format=json&results=1&lang=ru_RU`
    try {
      const ctl = new AbortController()
      const timer = setTimeout(() => ctl.abort(), 7000)
      const r = await fetch(u, { signal: ctl.signal }).finally(() => clearTimeout(timer))
      if (r.ok) {
        const a = addressFromGeocoder(await r.json())
        if (a) return a
      }
    } catch {
      // сеть или блокировщик — пробуем геокодер из скрипта карты
    }
  }
  const res = await ymaps.geocode([p.lat, p.lng], { results: 1 })
  const line = res.geoObjects.get(0)?.getAddressLine()
  return line ? shortAddress(line) : ''
}
