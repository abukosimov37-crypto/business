import type { IconName } from './components/Icon'
import type { MessageKey } from './i18n'

// match — дополнительные пути, при которых вкладка подсвечена
export type Tab = { to: string; label: MessageKey; icon: IconName; perm?: string; match?: string[] }

// Вкладки показываются только при наличии права (сервер всё равно проверяет сам)
export const TABS: Tab[] = [
  { to: '/scanner', label: 'nav.scanner', icon: 'scan', perm: 'scan' },
  { to: '/stock', label: 'nav.stock', icon: 'box', perm: 'product.view', match: ['/labels', '/purchases', '/admin/stock'] },
  { to: '/orders', label: 'nav.orders', icon: 'bag', perm: 'order.manage' },
  { to: '/reports', label: 'nav.reports', icon: 'chart', perm: 'report.sales', match: ['/expenses', '/debts'] },
  { to: '/profile', label: 'nav.profile', icon: 'user', match: ['/users', '/notifications', '/audit', '/admin/sales', '/promos'] },
]

// Боковое меню на компьютере (админ-панель, ТЗ 5.1). perms — достаточно любого из прав
export type SideItem = { to: string; label: MessageKey; icon: IconName; perms?: string[]; match?: string[] }
export const SIDE: { title?: MessageKey; items: SideItem[] }[] = [
  {
    items: [
      { to: '/scanner', label: 'nav.scanner', icon: 'scan', perms: ['scan'] },
      { to: '/stock', label: 'nav.catalog', icon: 'box', perms: ['product.view'], match: ['/labels'] },
      { to: '/admin/stock', label: 'nav.stockTable', icon: 'table', perms: ['product.view'] },
    ],
  },
  {
    title: 'nav.groupMoney',
    items: [
      { to: '/admin/sales', label: 'nav.sales', icon: 'receipt', perms: ['report.sales'] },
      { to: '/purchases', label: 'purchase.list', icon: 'truck', perms: ['purchase.create', 'report.finance'] },
      { to: '/orders', label: 'nav.orders', icon: 'bag', perms: ['order.manage'] },
      { to: '/reports', label: 'nav.reports', icon: 'chart', perms: ['report.sales'] },
      { to: '/debts', label: 'debts.title', icon: 'wallet', perms: ['debt.view'] },
      { to: '/expenses', label: 'exp.title', icon: 'receipt', perms: ['report.finance'] },
      { to: '/promos', label: 'promo.title', icon: 'tag', perms: ['price.edit'] },
    ],
  },
  {
    title: 'nav.groupAdmin',
    items: [
      { to: '/users', label: 'users.title', icon: 'users', perms: ['user.manage'] },
      { to: '/audit', label: 'audit.title', icon: 'history', perms: ['audit.view'] },
      { to: '/profile', label: 'nav.profile', icon: 'user', match: ['/notifications'] },
    ],
  },
]
