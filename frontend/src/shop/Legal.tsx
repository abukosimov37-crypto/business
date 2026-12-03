import { useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useI18n, type MessageKey } from '../i18n'
import { useTitle } from './api'
import { COMPANY } from './company'
import { DOC_KEYS, LEGAL_LINKS, RU, TG, type Doc, type DocKey } from './legalDocs'
import { setStatsOff, statsOff } from './visit'
import Home from './Home'
import { BRAND } from '../brand'

/** Общая разметка юридической страницы. */
/** Подставляет данные магазина в текст документа: {brand}, {site}, {city}, {cityName}, {about}. */
function fill(text: string, lang: 'ru' | 'tg'): string {
  return text.replaceAll('{brand}', BRAND.name).replaceAll('{site}', BRAND.site)
    .replaceAll('{cityName}', BRAND.city.name[lang]).replaceAll('{city}', BRAND.city[lang])
    .replaceAll('{about}', BRAND.about[lang])
}

export function DocView({ doc: raw, before, after }: { doc: Doc; before?: ReactNode; after?: ReactNode }) {
  const { t, lang } = useI18n()
  const doc = { ...raw, sections: raw.sections.map((s) => ({ h: fill(s.h, lang), p: s.p.map((x) => fill(x, lang)) })) }
  useTitle(`${doc.title} — ${BRAND.name}`)
  return (
    <article className="sf-wrap sf-legal">
      <h1 className="sf-h1">{doc.title}</h1>
      <p className="sf-muted">{doc.date}</p>
      {before}
      {doc.sections.map((s) => (
        <section key={s.h}>
          <h2 className="sf-h3">{s.h}</h2>
          {s.p.map((x) => <p key={x}>{x}</p>)}
        </section>
      ))}
      {after}
      <nav className="sf-legal-nav" aria-label={t('shop.docs')}>
        {LEGAL_LINKS.map((l) => <Link key={l.to} to={l.to} className="sf-link">{t(l.label)}</Link>)}
      </nav>
      <p><Link to="/shop" className="sf-link">{t('shop.continue')}</Link></p>
    </article>
  )
}

function CompanyCard() {
  const { t } = useI18n()
  const rows: [MessageKey, ReactNode][] = [
    ['shop.coBrand', COMPANY.brand],
    ['shop.coSeller', COMPANY.legalName],
    ['shop.coTaxId', COMPANY.taxId],
    ['shop.coAddress', COMPANY.address || COMPANY.city],
    ['shop.coPhone', COMPANY.phone && <a href={`tel:${COMPANY.phone.replace(/[^\d+]/g, '')}`}>{COMPANY.phone}</a>],
    ['shop.coEmail', COMPANY.email && <a href={`mailto:${COMPANY.email}`}>{COMPANY.email}</a>],
    ['shop.coHours', COMPANY.hours],
    ['shop.coSite', COMPANY.site],
  ]
  return (
    <section>
      <h2 className="sf-h3">{t('shop.coTitle')}</h2>
      <dl className="sf-legal-dl">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k}><dt>{t(k)}</dt><dd>{v}</dd></div>
        ))}
      </dl>
    </section>
  )
}

function StatsSwitch() {
  const { t } = useI18n()
  const [off, setOff] = useState(statsOff)
  return (
    <section className="sf-legal-box">
      <p>{off ? t('shop.statsIsOff') : t('shop.statsIsOn')}</p>
      <button type="button" className="sf-btn sf-btn-light"
        onClick={() => { setStatsOff(!off); setOff(!off) }}>
        {off ? t('shop.statsEnable') : t('shop.statsDisable')}
      </button>
    </section>
  )
}

export default function Legal() {
  const { doc: key } = useParams()
  const { lang } = useI18n()
  if (!DOC_KEYS.includes(key as DocKey)) return <Home />
  const k = key as DocKey
  const doc = (lang === 'tg' ? TG : RU)[k]
  return (
    <DocView key={k} doc={doc}
      before={k === 'about' ? <CompanyCard /> : undefined}
      after={k === 'cookies' ? <StatsSwitch /> : undefined} />
  )
}
