/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import ru, { type MessageKey } from './ru'
import tg from './tg'
import { setDateLang } from '../lib/time'
import { BRAND } from '../brand'

export type Lang = 'ru' | 'tg'
export type { MessageKey }

const dictionaries: Record<Lang, Partial<Record<MessageKey, string>>> = { ru, tg }
const LANG_KEY = 'lang'

export function translate(lang: Lang, key: MessageKey, vars?: Record<string, string | number>) {
  let s: string = BRAND.texts[lang][key] ?? dictionaries[lang][key] ?? BRAND.texts.ru[key] ?? ru[key] ?? key
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v))
  return s
}

type Ctx = {
  lang: Lang
  setLang: (l: Lang) => void
  t: (key: MessageKey, vars?: Record<string, string | number>) => string
}

const I18nContext = createContext<Ctx | null>(null)

function initialLang(): Lang {
  try {
    const v = localStorage.getItem(LANG_KEY)
    if (v === 'ru' || v === 'tg') {
      setDateLang(v)
      document.documentElement.lang = v
      return v
    }
  } catch {
    /* хранилище недоступно */
  }
  return 'ru'
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang)
  const setLang = useCallback((l: Lang) => {
    setDateLang(l)
    setLangState(l)
    document.documentElement.lang = l
    try {
      localStorage.setItem(LANG_KEY, l)
    } catch {
      /* ignore */
    }
  }, [])
  const t = useCallback<Ctx['t']>((key, vars) => translate(lang, key, vars), [lang])
  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n() {
  const ctx = useContext(I18nContext)
  if (!ctx) throw new Error('useI18n outside I18nProvider')
  return ctx
}
