import { describe, expect, it } from 'vitest'
import { fullName, modelName } from './productName'

describe('название товара без повтора бренда', () => {
  it('не дублирует бренд, если название с него начинается', () => {
    const p = { brand: 'Nike', name: 'Nike Air Jordan 1 Low Supreme White Navy' }
    expect(fullName(p)).toBe('Nike Air Jordan 1 Low Supreme White Navy')
    expect(modelName(p)).toBe('Air Jordan 1 Low Supreme White Navy')
  })
  it('без учёта регистра и для брендов из нескольких слов', () => {
    expect(fullName({ brand: 'Nike', name: 'NIKE air max' })).toBe('Nike air max')
    expect(fullName({ brand: 'New Balance', name: 'new balance 530' })).toBe('New Balance 530')
    expect(fullName({ brand: 'Nike', name: 'Nike - Dunk' })).toBe('Nike Dunk')
  })
  it('добавляет бренд, если его нет в названии', () => {
    expect(fullName({ brand: 'Nike', name: 'Air Force 1' })).toBe('Nike Air Force 1')
    expect(modelName({ brand: 'Nike', name: 'Air Force 1' })).toBe('Air Force 1')
  })
  it('не режет бренд внутри слова и не теряет название', () => {
    expect(fullName({ brand: 'Nike', name: 'Nikeland 2' })).toBe('Nike Nikeland 2')
    expect(fullName({ brand: 'Nike', name: 'Nike' })).toBe('Nike')
    expect(fullName({ brand: '', name: 'сок' })).toBe('сок')
  })
})
