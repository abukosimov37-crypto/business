import { describe, expect, it } from 'vitest'
import ru from './ru'
import { translate } from './index'

describe('i18n', () => {
  it('подставляет переменные', () => {
    expect(translate('ru', 'error.too_many_attempts', { minutes: 15 })).toContain('15')
  })
  it('таджикский без перевода откатывается на русский', () => {
    expect(translate('tg', 'login.submit')).toBe(ru['login.submit'])
  })
  it('у каждого права и роли с сервера есть перевод', () => {
    const perms = ['scan', 'product.view', 'sale.create', 'cost.view', 'product.edit', 'price.edit',
      'sale.price_override', 'sale.cancel', 'purchase.create', 'stock.adjust', 'order.manage',
      'report.sales', 'report.finance', 'expense.manage', 'debt.view', 'export', 'user.manage', 'audit.view']
    for (const p of perms) expect(Object.keys(ru)).toContain(`perm.${p}`)
    for (const r of ['seller', 'manager', 'accountant', 'owner']) expect(Object.keys(ru)).toContain(`role.${r}`)
  })
})
