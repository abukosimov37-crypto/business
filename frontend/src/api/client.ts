// HTTP-клиент: подставляет токен, сам обновляет его по refresh-токену,
// приводит ошибки сервера к коду (переводится в интерфейсе через error.<code>).

export type Tokens = { access_token: string; refresh_token: string; expires_in: number }

export class ApiError extends Error {
  status: number
  code: string
  data: Record<string, unknown>
  constructor(status: number, code: string, data: Record<string, unknown> = {}) {
    super(code)
    this.status = status
    this.code = code
    this.data = data
  }
}

const STORAGE_KEY = 'auth.tokens'

function readTokens(): Tokens | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as Tokens) : null
  } catch {
    return null
  }
}

let tokens: Tokens | null = readTokens()
let onLogout: (() => void) | null = null
let refreshing: Promise<boolean> | null = null

export function setTokens(t: Tokens | null) {
  tokens = t
  try {
    if (t) localStorage.setItem(STORAGE_KEY, JSON.stringify(t))
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* ignore */
  }
}

export const getTokens = () => tokens
export const setOnLogout = (fn: (() => void) | null) => {
  onLogout = fn
}

async function parseError(res: Response): Promise<ApiError> {
  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    /* не JSON */
  }
  const detail = (body as { detail?: unknown } | null)?.detail
  if (res.status === 422) return new ApiError(422, 'validation', { detail })
  if (detail && typeof detail === 'object' && 'code' in detail) {
    const d = detail as Record<string, unknown>
    return new ApiError(res.status, String(d.code), d)
  }
  return new ApiError(res.status, res.status === 403 ? 'forbidden' : 'unknown')
}

async function rawFetch(path: string, init: RequestInit = {}, auth = true): Promise<Response> {
  const headers = new Headers(init.headers)
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json')
  if (auth && tokens) headers.set('Authorization', `Bearer ${tokens.access_token}`)
  try {
    return await fetch(path, { ...init, headers })
  } catch {
    throw new ApiError(0, 'network')
  }
}

async function refreshTokens(): Promise<boolean> {
  if (!tokens) return false
  // Один общий запрос обновления, даже если параллельно упало несколько запросов
  refreshing ??= (async () => {
    const res = await rawFetch(
      '/api/auth/refresh',
      { method: 'POST', body: JSON.stringify({ refresh_token: tokens!.refresh_token }) },
      false,
    )
    if (!res.ok) return false
    setTokens(await res.json())
    return true
  })().finally(() => {
    refreshing = null
  })
  return refreshing
}

export async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  let res = await rawFetch(path, init)
  if (res.status === 401 && tokens) {
    let ok = false
    try {
      ok = await refreshTokens()
    } catch (e) {
      // Нет сети — не выкидываем пользователя, просто сообщаем об ошибке
      if (e instanceof ApiError && e.code === 'network') throw e
    }
    if (ok) res = await rawFetch(path, init)
    else {
      setTokens(null)
      onLogout?.()
      throw new ApiError(401, 'not_authenticated')
    }
  }
  if (!res.ok) throw await parseError(res)
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

export async function loginRequest(login: string, password: string): Promise<Tokens> {
  const res = await rawFetch(
    '/api/auth/login',
    { method: 'POST', body: JSON.stringify({ login, password }) },
    false,
  )
  if (!res.ok) throw await parseError(res)
  const t = (await res.json()) as Tokens
  setTokens(t)
  return t
}

export async function logoutRequest() {
  const t = tokens
  setTokens(null)
  if (t) {
    try {
      await rawFetch(
        '/api/auth/logout',
        { method: 'POST', body: JSON.stringify({ refresh_token: t.refresh_token }) },
        false,
      )
    } catch {
      /* офлайн — токен просто истечёт */
    }
  }
}

/** Скачивание файла (Excel/PDF) с авторизацией. На iPhone откроется просмотр с «Поделиться» */
export async function downloadFile(path: string, filename: string) {
  // Убеждаемся, что токен свежий (при необходимости обновится)
  await api('/api/auth/me')
  const res = await rawFetch(path)
  if (!res.ok) throw await parseError(res)
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
