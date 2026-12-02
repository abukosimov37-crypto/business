import { describe, expect, it } from 'vitest'
import { addressFromGeocoder, mapLink, shortAddress } from './maps'

describe('maps', () => {
  it('ссылка для курьера: долгота, затем широта', () => {
    expect(mapLink({ lat: 38.5598, lng: 68.787 })).toBe('https://yandex.ru/maps/?pt=68.787,38.5598&z=17&l=map')
  })
  it('убирает страну из адреса', () => {
    expect(shortAddress('Таджикистан, Душанбе, проспект Рудаки, 45')).toBe('Душанбе, проспект Рудаки, 45')
    expect(shortAddress('Душанбе, улица Айни, 1')).toBe('Душанбе, улица Айни, 1')
  })
  it('адрес из ответа HTTP Геокодера', () => {
    const json = { response: { GeoObjectCollection: { featureMember: [{ GeoObject: { metaDataProperty: { GeocoderMetaData: { text: 'Таджикистан, Душанбе, проспект Рудаки, 42' } } } }] } } }
    expect(addressFromGeocoder(json)).toBe('Душанбе, проспект Рудаки, 42')
    expect(addressFromGeocoder({})).toBe('')
  })
})
