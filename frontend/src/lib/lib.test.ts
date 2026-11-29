import { describe, expect, it } from 'vitest'
import { formatMoney, moneyInput, parseMoney } from './money'
import { ean13CheckDigit, ean13Modules, isEan13 } from './ean13'

describe('деньги', () => {
  it('переводит ввод в дирамы без ошибок округления', () => {
    expect(parseMoney('450')).toBe(45000)
    expect(parseMoney('450,5')).toBe(45050)
    expect(parseMoney('0.29')).toBe(29) // 0.29*100 в float = 28.999…
    expect(parseMoney('1 200,99')).toBe(120099)
    expect(parseMoney('12,345')).toBeNull()
    expect(parseMoney('-5')).toBeNull()
    expect(parseMoney('abc')).toBeNull()
    expect(parseMoney('')).toBeNull()
  })
  it('форматирует и возвращает в поле ввода', () => {
    expect(formatMoney(45000).replace(/\s/g, ' ')).toBe('450 смн')
    expect(formatMoney(120050).replace(/\s/g, ' ')).toBe('1 200,5 смн')
    expect(moneyInput(45050)).toBe('450,50')
    expect(moneyInput(45000)).toBe('450')
  })
})

describe('EAN-13', () => {
  it('контрольная цифра совпадает с серверной', () => {
    expect(ean13CheckDigit('400638133393')).toBe(1)
    expect(isEan13('4006381333931')).toBe(true)
    expect(isEan13('4006381333932')).toBe(false)
  })
  it('даёт 95 модулей с охранными знаками', () => {
    const m = ean13Modules('4006381333931')!
    expect(m).toHaveLength(95)
    expect(m.startsWith('101')).toBe(true)
    expect(m.slice(45, 50)).toBe('01010')
    expect(m.endsWith('101')).toBe(true)
    expect(ean13Modules('123')).toBeNull()
  })
})
