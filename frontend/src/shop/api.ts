import { useEffect } from 'react'
import { ApiError } from '../api/client'

export type Audience = 'men' | 'women' | 'kids'
export const AUDIENCES: Audience[] = ['men', 'women', 'kids']

export type Card = {
  id: number
  name: string
  brand: string
  category: string
  audience: string
  color: string
  photo: string | null
  thumb: string | null
  thumb2: string | null
  created_at: string | null
  price_from_minor: number
  price_to_minor: number
  sizes: string[]
}
export type PVariant = { id: number; size: string; price_minor: number; available: boolean; label: 'in_stock' | 'few' | 'нет'; left: number | null }
export type Full = Card & { description: string; photos: { url: string; thumb: string }[]; variants: PVariant[]; related: Card[]; colors: { id: number; color: string; thumb: string | null }[] }
export type Meta = { sizes: string[]; brands: string[]; categories: string[]; price_min_minor: number; price_max_minor: number }
export type HeroItem = { id: number; color: string; photo: string; price_from_minor: number }
export type HeroSlide = { brand: string; name: string; items: HeroItem[] }
export type Home = { new: Card[]; sections: { key: Audience; count: number; photo: string | null }[]; brands: string[]; hero: HeroSlide[] }

export async function get<T>(path: string): Promise<T> {
  let res: Response
  try {
    res = await fetch(path)
  } catch {
    // Мобильная сеть могла моргнуть — одна повторная попытка через секунду
    await new Promise((r) => setTimeout(r, 1000))
    try {
      res = await fetch(path)
    } catch {
      throw new ApiError(0, 'network')
    }
  }
  if (!res.ok) {
    const b = await res.json().catch(() => null)
    throw new ApiError(res.status, b?.detail?.code ?? 'unknown', b?.detail ?? {})
  }
  return res.json()
}

export function useTitle(title: string, description?: string) {
  useEffect(() => {
    document.title = title
    if (description) document.querySelector('meta[name="description"]')?.setAttribute('content', description)
  }, [title, description])
}

// «Новинка» — товар добавлен за последние 21 день
export function isNew(c: Card) {
  return !!c.created_at && Date.now() - new Date(c.created_at).getTime() < 21 * 86400_000
}
