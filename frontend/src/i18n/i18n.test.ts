import { describe, expect, it } from 'vitest'
import ru from './ru'
import tg from './tg'
import { translate } from './index'

describe('i18n', () => {
  it('подставляет переменные', () => {
    expect(translate('ru', 'error.too_many_attempts', { minutes: 15 })).toContain('15')
    expect(translate('tg', 'error.too_many_attempts', { minutes: 15 })).toContain('15')
  })
  it('таджикский перевод полный и без пустых строк', () => {
    expect(Object.keys(tg).sort()).toEqual(Object.keys(ru).sort())
    for (const [k, v] of Object.entries(tg)) expect(v.trim(), k).not.toBe('')
  })
  it('в переводе те же переменные {…}, что и в русском', () => {
    const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join()
    for (const k of Object.keys(ru) as (keyof typeof ru)[]) expect(vars(tg[k]), k).toBe(vars(ru[k]))
  })
  it('таджикский — это не скопированный русский', () => {
    const same = (Object.keys(ru) as (keyof typeof ru)[]).filter((k) => ru[k] === tg[k] && /[а-яё]{4,}/i.test(ru[k]))
    // Одинаковыми могут быть только слова, общие для двух языков
    expect(same.length).toBeLessThan(25)
  })
  it('у каждого права и роли с сервера есть перевод', () => {
    const perms = ['scan', 'product.view', 'sale.create', 'cost.view', 'product.edit', 'price.edit',
      'sale.price_override', 'sale.cancel', 'purchase.create', 'stock.adjust', 'order.manage',
      'report.sales', 'report.finance', 'expense.manage', 'debt.view', 'export', 'user.manage', 'audit.view']
    for (const p of perms) expect(Object.keys(ru)).toContain(`perm.${p}`)
    for (const r of ['seller', 'manager', 'accountant', 'owner']) expect(Object.keys(ru)).toContain(`role.${r}`)
  })
})
