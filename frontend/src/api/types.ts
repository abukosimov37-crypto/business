export type Photo = { id: number; url: string; thumb_url: string }

export type Variant = {
  id: number
  product_id: number
  barcode: string
  barcode_generated: boolean
  size: string
  price_minor: number
  cost_minor?: number // приходит только при праве cost.view
  stock: number
}

export type Product = {
  id: number
  name: string
  brand: string
  category: string
  audience?: string
  color?: string
  featured?: boolean
  description: string
  archived: boolean
  is_published: boolean
  photos: Photo[]
  variants: Variant[]
  total_stock: number
}

export type ProductList = { total: number; items: Product[] }
export type ProductsMeta = { brands: string[]; categories: string[]; low_stock: number }
