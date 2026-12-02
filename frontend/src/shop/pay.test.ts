import { describe, expect, it } from 'vitest'
import { alifAppUrl, alifNumberDigits } from './pay'

describe('pay', () => {
  it('номер для Alif — 9 цифр', () => {
    expect(alifNumberDigits('+992 55 415 00 09')).toBe('554150009')
    expect(alifNumberDigits('55 415 00 09')).toBe('554150009')
  })
  it('ссылка на приложение Alif по телефону', () => {
    expect(alifAppUrl('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('https://apps.apple.com/app/id1331374853')
    const a = alifAppUrl('Mozilla/5.0 (Linux; Android 14; SM-A546)')
    expect(a.startsWith('intent://#Intent;package=tj.alif.mobi;')).toBe(true)
    expect(a).toContain(encodeURIComponent('https://play.google.com/store/apps/details?id=tj.alif.mobi'))
  })
})
