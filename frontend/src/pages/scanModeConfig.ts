import { useAuth } from '../auth/AuthContext'
import { beep } from '../lib/scanner'

export type ScanMode = 'sell' | 'receive' | 'order'
export const MODE_KEY = 'scanner.mode'

export const MODES: { mode: ScanMode; perm: string; label: 'scan.mode.sell' | 'scan.mode.receive' | 'scan.mode.order' }[] = [
  { mode: 'sell', perm: 'sale.create', label: 'scan.mode.sell' },
  { mode: 'receive', perm: 'stock.adjust', label: 'scan.mode.receive' },
  { mode: 'order', perm: 'order.manage', label: 'scan.mode.order' },
]

/** Режимы, доступные сотруднику по правам. */
export function useModes(): ScanMode[] {
  const { can } = useAuth()
  return MODES.filter((m) => can(m.perm)).map((m) => m.mode)
}

export function errorBeep() {
  beep(330)
  setTimeout(() => beep(330), 160)
}

