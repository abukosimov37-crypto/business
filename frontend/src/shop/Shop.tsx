import '@fontsource-variable/oswald'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { LangSwitch } from '../components/LangSwitch'
import { useCart } from './cart'
import { AUDIENCES } from './api'
import Home from './Home'
import Catalog from './Catalog'
import ProductPage from './ProductPage'
import { Cart, Done } from './Cart'
import Privacy from './Privacy'
import Legal from './Legal'
import Support from './Support'
import { LEGAL_LINKS } from './legalDocs'
import { useVisitTracking } from './visit'
import { BRAND } from '../brand'

// --------------------------------------------------------------- каркас витрины

function Header() {
  const { t } = useI18n()
  const items = useCart()
  const count = items.reduce((a, i) => a + i.qty, 0)
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [menu, setMenu] = useState(false)
  const [search, setSearch] = useState(false)
  const [q, setQ] = useState('')

  useEffect(() => {
    setMenu(false)
    setSearch(false)
  }, [pathname])
  // Если на телефоне остался офлайн-кэш приложения сотрудников, сразу проверяем новую версию сайта
  useEffect(() => {
    navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {})
  }, [])
  useEffect(() => {
    document.body.style.overflow = menu ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [menu])

  function find(e: FormEvent) {
    e.preventDefault()
    if (!q.trim()) return
    navigate(`/shop/c/all?q=${encodeURIComponent(q.trim())}`)
    setSearch(false)
  }

  const links = [
    { to: '/shop/c/new', label: t('shop.navNew') },
    ...AUDIENCES.map((a) => ({ to: `/shop/c/${a}`, label: t(`shop.aud.${a}`) })),
    { to: '/shop/c/all', label: t('shop.navAll') },
  ]

  return (
    <>
      <div className="sf-promo">{t('shop.promo')}</div>
      <header className="sf-header">
        <div className="sf-wrap sf-header-in">
          <button type="button" className="sf-icon sf-only-mobile" onClick={() => setMenu(true)} aria-label={t('shop.menu')}>
            <Icon name="menu" size={24} />
          </button>
          <Link to="/shop" className="sf-logo" aria-label={`${BRAND.name} — ${t('shop.home')}`}>{BRAND.name}</Link>
          <nav className="sf-nav sf-only-desktop" aria-label={t('shop.catalog')}>
            {links.map((l) => <NavLink key={l.to} to={l.to}>{l.label}</NavLink>)}
          </nav>
          <div className="sf-tools">
            <button type="button" className="sf-icon" onClick={() => setSearch((x) => !x)} aria-label={t('shop.searchBtn')} aria-expanded={search}>
              <Icon name="search" size={22} />
            </button>
            <Link to="/shop/cart" className="sf-icon sf-bag" aria-label={t('shop.cartN', { n: count })}>
              <Icon name="bag" size={22} />
              {count > 0 && <span className="sf-bag-n">{count}</span>}
            </Link>
          </div>
        </div>
        {search && (
          <form className="sf-search" onSubmit={find} role="search">
            <div className="sf-wrap sf-search-in">
              <Icon name="search" size={20} />
              <input autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('shop.search')} aria-label={t('shop.search')} enterKeyHint="search" />
              <button type="button" className="sf-icon" onClick={() => setSearch(false)} aria-label={t('common.close')}><Icon name="close" size={20} /></button>
            </div>
          </form>
        )}
      </header>

      {menu && (
        <div className="sf-drawer" role="dialog" aria-modal="true" aria-label={t('shop.menu')}>
          <div className="sf-drawer-top">
            <Link to="/shop" className="sf-logo" onClick={() => setMenu(false)} aria-label={`${BRAND.name} — ${t('shop.home')}`}>{BRAND.name}</Link>
            <button type="button" className="sf-icon" onClick={() => setMenu(false)} aria-label={t('common.close')}><Icon name="close" size={24} /></button>
          </div>
          <nav className="sf-drawer-nav">
            {links.map((l) => (
              <Link key={l.to} to={l.to}>{l.label}<Icon name="chevronRight" size={22} /></Link>
            ))}
            <Link to="/shop/support">{t('shop.support')}<Icon name="chevronRight" size={22} /></Link>
          </nav>
          <div className="sf-drawer-foot">
            <LangSwitch />
            <Link to="/shop/cart" className="sf-btn sf-btn-dark">{t('shop.cart')}{count > 0 && ` · ${count}`}</Link>
          </div>
        </div>
      )}
    </>
  )
}

function Footer() {
  const { t } = useI18n()
  const { me } = useAuth()
  return (
    <footer className="sf-footer">
      <div className="sf-wrap sf-footer-grid">
        <div>
          <div className="sf-logo sf-logo-light">{BRAND.name}</div>
          <p>{t('shop.footerAbout')}</p>
        </div>
        <div>
          <h2>{t('shop.catalog')}</h2>
          <Link to="/shop/c/new">{t('shop.navNew')}</Link>
          {AUDIENCES.map((a) => <Link key={a} to={`/shop/c/${a}`}>{t(`shop.aud.${a}`)}</Link>)}
        </div>
        <div>
          <h2>{t('shop.buyers')}</h2>
          <p>{t('shop.infoDelivery')}</p>
          <p>{t('shop.payNote')}</p>
          <Link to="/shop/support">{t('shop.support')}</Link>
        </div>
        <div>
          <h2>{t('shop.docs')}</h2>
          {LEGAL_LINKS.map((l) => <Link key={l.to} to={l.to}>{t(l.label)}</Link>)}
        </div>
        <div>
          <h2>{t('shop.language')}</h2>
          <LangSwitch compact />
        </div>
      </div>
      <div className="sf-wrap sf-footer-bottom">
        <span>© {new Date().getFullYear()} {BRAND.name} · {t('shop.footer')}</span>
        {me ? <Link to="/">{t('shop.toApp')}</Link> : <Link to="/login">{t('shop.staff')}</Link>}
      </div>
    </footer>
  )
}

const NOTICE_KEY = 'shop.noticeSeen'

/** Короткое уведомление о хранилище браузера: показывается один раз. */
function StorageNotice() {
  const { t } = useI18n()
  const [seen, setSeen] = useState(() => {
    try { return localStorage.getItem(NOTICE_KEY) === '1' } catch { return true }
  })
  if (seen) return null
  const ok = () => {
    try { localStorage.setItem(NOTICE_KEY, '1') } catch { /* приватный режим */ }
    setSeen(true)
  }
  return (
    <div className="sf-notice" role="region" aria-label={t('shop.docCookies')}>
      <p>{t('shop.notice')} <Link to="/shop/legal/cookies" onClick={ok}>{t('shop.noticeMore')}</Link></p>
      <button type="button" className="sf-btn sf-btn-dark" onClick={ok}>{t('shop.noticeOk')}</button>
    </div>
  )
}

function Layout({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  return (
    <div className="sf">
      <a href="#main" className="sf-skip">{t('shop.skip')}</a>
      <Header />
      <main id="main" className="sf-main" tabIndex={-1}>{children}</main>
      <Footer />
      <StorageNotice />
    </div>
  )
}

// Старые ссылки вида /shop?q=… ведут в каталог
function Index() {
  const [params] = useSearchParams()
  return [...params.keys()].length ? <Catalog section="all" /> : <Home />
}

export default function Shop() {
  useVisitTracking()
  useEffect(() => { document.documentElement.style.setProperty('--sf-brand', BRAND.color) }, [])
  return (
    <Layout>
      <Routes>
        <Route index element={<Index />} />
        <Route path="c/:section" element={<Catalog />} />
        <Route path="p/:id" element={<ProductPage />} />
        <Route path="cart" element={<Cart />} />
        <Route path="order/:id" element={<Done />} />
        <Route path="privacy" element={<Privacy />} />
        <Route path="legal/:doc" element={<Legal />} />
        <Route path="support" element={<Support />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </Layout>
  )
}
