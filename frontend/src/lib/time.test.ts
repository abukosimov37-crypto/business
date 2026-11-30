import { describe, expect, it } from 'vitest'
import { addDays, shopDay } from './time'

describe('время магазина', () => {
  it('день считается по Душанбе, а не по часам телефона', () => {
    // 22:31 UTC 29 ноября = 03:31 30 ноября в Душанбе
    expect(shopDay(new Date('2026-11-29T22:31:00Z'))).toBe('2026-11-30')
    expect(shopDay(new Date('2026-11-29T18:59:00Z'))).toBe('2026-11-29')
  })
  it('сдвиг дней через границу месяца и года', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01')
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31')
  })
})

describe('даты по-таджикски', () => {
  it('свои названия месяцев, не зависящие от браузера', async () => {
    const { fmtDay, fmtMonthYear, setDateLang } = await import('./time')
    const d = new Date('2026-11-30T07:00:00Z') // понедельник в Душанбе
    setDateLang('tg')
    expect(fmtDay.format(d)).toBe('Дш, 30 ноябр')
    expect(fmtMonthYear.format(d)).toBe('ноябр 2026')
    setDateLang('ru')
    expect(fmtDay.format(d)).toMatch(/30 ноября/)
  })
})
