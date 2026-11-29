import type { IconName } from './components/Icon'
import type { MessageKey } from './i18n'

// match — дополнительные пути, при которых вкладка подсвечена
export type Tab = { to: string; label: MessageKey; icon: IconName; perm?: string; match?: string[] }

// Вкладки показываются только при наличии права (сервер всё равно проверяет сам)
export const TABS: Tab[] = [
  { to: '/scanner', label: 'nav.scanner', icon: 'scan', perm: 'scan' },
  { to: '/stock', label: 'nav.stock', icon: 'box', perm: 'product.view', match: ['/labels', '/purchases'] },
  { to: '/orders', label: 'nav.orders', icon: 'bag', perm: 'order.manage' },
  { to: '/reports', label: 'nav.reports', icon: 'chart', perm: 'report.sales', match: ['/expenses'] },
  { to: '/profile', label: 'nav.profile', icon: 'user', match: ['/users', '/notifications'] },
]
