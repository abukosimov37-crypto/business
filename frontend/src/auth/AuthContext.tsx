/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { api, ApiError, getTokens, loginRequest, logoutRequest, setOnLogout } from '../api/client'
import { clearOffline, startOffline } from '../offline/queue'
import { disablePush } from '../lib/push'

export type Me = {
  id: number
  login: string
  full_name: string
  role: { code: string; name: string }
  permissions: string[]
}

type Ctx = {
  me: Me | null
  loading: boolean
  login: (login: string, password: string) => Promise<void>
  logout: () => Promise<void>
  can: (perm: string) => boolean
}

const AuthContext = createContext<Ctx | null>(null)
const ME_CACHE = 'auth.me'

function cachedMe(): Me | null {
  try {
    const raw = localStorage.getItem(ME_CACHE)
    return raw && getTokens() ? (JSON.parse(raw) as Me) : null
  } catch {
    return null
  }
}

function storeMe(me: Me | null) {
  try {
    if (me) localStorage.setItem(ME_CACHE, JSON.stringify(me))
    else localStorage.removeItem(ME_CACHE)
  } catch {
    /* ignore */
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // Профиль кэшируется, чтобы приложение открывалось без сети
  const [me, setMe] = useState<Me | null>(cachedMe)
  const [loading, setLoading] = useState<boolean>(() => !!getTokens() && !cachedMe())

  const clear = useCallback(() => {
    storeMe(null)
    setMe(null)
  }, [])

  useEffect(() => {
    setOnLogout(clear)
    return () => setOnLogout(null)
  }, [clear])

  useEffect(() => {
    if (!getTokens()) return
    api<Me>('/api/auth/me')
      .then((m) => {
        storeMe(m)
        setMe(m)
      })
      .catch((e) => {
        if (e instanceof ApiError && e.code !== 'network') clear()
      })
      .finally(() => setLoading(false))
  }, [clear])

  const login = useCallback(async (login: string, password: string) => {
    await loginRequest(login, password)
    const m = await api<Me>('/api/auth/me')
    storeMe(m)
    setMe(m)
  }, [])

  const logout = useCallback(async () => {
    // Телефон перестаёт получать уведомления этого сотрудника (пока ещё есть токен)
    await disablePush().catch(() => {})
    await logoutRequest()
    await clearOffline()
    clear()
  }, [clear])

  const can = useCallback((perm: string) => !!me?.permissions.includes(perm), [me])

  // Офлайн-очередь и справочник на телефоне — после входа
  useEffect(() => {
    if (me) startOffline(me.id, me.permissions.includes('scan'))
  }, [me])

  const value = useMemo(() => ({ me, loading, login, logout, can }), [me, loading, login, logout, can])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth outside AuthProvider')
  return ctx
}
