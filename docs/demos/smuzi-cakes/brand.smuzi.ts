// ═══════════════════════════════════════════════════════════════════════════
//  НАСТРОЙКИ МАГАЗИНА — единственный файл, который меняют для нового клиента.
//  Инструкция: docs/TEMPLATE.md
// ═══════════════════════════════════════════════════════════════════════════
import type { MessageKey } from './i18n/ru'

type Texts = Partial<Record<MessageKey, string>>

export const BRAND = {
  name: 'Smuzi Cakes',
  site: 'smuzicakes.tj',
  color: '#6b4c9a',
  city: { ru: 'г. Душанбе', tg: 'ш. Душанбе', name: { ru: 'Душанбе', tg: 'Душанбе' } },
  mapCenter: { lat: 38.5598, lng: 68.787 },
  company: {
    legalName: '', taxId: '', address: '',
    phone: '+992 00 000 00 00',
    telegram: 'smuzi_cakes',
    whatsapp: true,
    email: '',
    hours: '09:00–21:00',
  },
  alif: { number: '+992 00 000 00 00', receiverName: '', payLink: '' },
  yandex: {
    mapsKey: '5816c435-0a8d-4d7c-8b00-7d1a04caf9c0',
    geocoderKey: 'bb91e814-ace5-435a-98a9-43b114e1a280',
  },
  about: {
    ru: 'Smuzi Cakes — домашняя кондитерская в Душанбе: бенто-торты, капкейки, трайфлы и блинные тортики. Закажите на сайте — мы перезвоним, уточним надпись и время доставки.',
    tg: 'Smuzi Cakes — қаннодии хонагӣ дар Душанбе: бенто-торт, капкейк, трайфл ва тортҳои блинӣ. Дар сомона фармоиш диҳед — занг зада, навиштаҷот ва вақти расониданро аниқ мекунем.',
  },
  texts: {
    ru: {
      'shop.name': 'Smuzi Cakes',
      'shop.tagline': 'Десерты на заказ в Душанбе',
      'shop.metaDescription': 'Бенто-торты, капкейки, трайфлы и блинные тортики на заказ в Душанбе. Доставка, оплата при получении или через Алиф.',
      'shop.metaProduct': 'Свежие десерты на заказ, доставка по Душанбе.',
      'shop.footer': 'кондитерская, Душанбе',
      'shop.footerAbout': 'Домашние десерты на заказ в Душанбе: бенто, капкейки, трайфлы.',
      'shop.promo': 'Доставка по Душанбе · Надпись на торте бесплатно',
      'shop.infoDelivery': 'Привозим по Душанбе к нужному времени. После заказа позвоним и уточним надпись.',
      'shop.cartEmptyHint': 'Выберите десерт в меню',
      'shop.faqReturnQ': 'Можно ли изменить или отменить заказ?',
      'shop.heroKicker': 'Свежее каждый день',
      'shop.heroTitle': 'Сладкий повод',
      'shop.heroText': 'Бенто-торты, капкейки и трайфлы на заказ. Выберите десерт — мы позвоним, уточним надпись и привезём к празднику.',
      'shop.shopNow': 'Смотреть меню',
      'shop.navAll': 'Всё меню',
      'shop.forWhom': 'Меню',
      'shop.aud.men': 'Бенто и капкейки',
      'shop.aud.women': 'Трайфлы',
      'shop.aud.kids': 'Блинные тортики',
      'shop.size': 'Вес',
      'shop.chooseSize': 'Выберите вес',
      'shop.sizesN': 'Вариантов: {n}',
      'shop.about': 'Состав',
    },
    tg: {
      'shop.name': 'Smuzi Cakes',
      'shop.tagline': 'Ширинӣ бо фармоиш дар Душанбе',
      'shop.aud.men': 'Бенто ва капкейк',
      'shop.aud.women': 'Трайфл',
      'shop.aud.kids': 'Тортҳои блинӣ',
      'shop.size': 'Вазн',
      'shop.chooseSize': 'Вазнро интихоб кунед',
    },
  } as { ru: Texts; tg: Texts },
}
