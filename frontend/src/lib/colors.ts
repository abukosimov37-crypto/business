// Цвета товара: код хранится в базе (products.color), название — в переводах shop.color.*,
// оттенок — для кружков в баннере, на странице товара и в форме товара.
export const COLORS = {
  white: '#ffffff',
  black: '#161616',
  grey: '#9b9b9b',
  beige: '#dcc9a8',
  brown: '#7a4a26',
  blue: '#2f5bea',
  lightblue: '#93c5fd',
  green: '#2f6b4f',
  red: '#c8102e',
  pink: '#f3b5c3',
  yellow: '#ffcc00',
  orange: '#ff7a1a',
  purple: '#7a5cff',
  multi: 'conic-gradient(#c8102e, #ffcc00, #2f6b4f, #2f5bea, #7a5cff, #c8102e)',
} as const

export type ColorCode = keyof typeof COLORS
export const COLOR_CODES = Object.keys(COLORS) as ColorCode[]
export const isColor = (c: string | undefined | null): c is ColorCode => !!c && c in COLORS
