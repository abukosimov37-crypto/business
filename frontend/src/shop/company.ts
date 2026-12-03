// Сведения о продавце — берутся из настроек магазина (src/brand.ts)
import { BRAND } from '../brand'

export const COMPANY = {
  brand: BRAND.name,
  site: BRAND.site,
  city: BRAND.city.ru,
  ...BRAND.company,
}
