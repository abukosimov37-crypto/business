import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { SIDE, TABS } from '../nav'
import OfflineBar from '../components/OfflineBar'
import { useAuth } from '../auth/AuthContext'
import { useI18n } from '../i18n'

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return online
}

export default function Shell() {
  const { can, me } = useAuth()
  const { pathname } = useLocation()
  const { t } = useI18n()
  const online = useOnline()
  const tabs = TABS.filter((tab) => !tab.perm || can(tab.perm))

  return (
    <div className="app">
      <OfflineBar online={online} lowered={pathname === '/scanner'} />
      {/* Компьютер: боковое меню вместо нижней панели */}
      <aside className="sidebar" aria-label="Menu">
        <div className="sidebar-brand">
          <span className="sidebar-logo" aria-hidden="true"><Icon name="shoe" size={22} /></span>
          <span>
            <b>{t('app.name')}</b>
            <small>{me?.full_name}</small>
          </span>
        </div>
        {SIDE.map((g, gi) => {
          const items = g.items.filter((it) => !it.perms || it.perms.some(can))
          if (!items.length) return null
          return (
            <div key={gi} className="sidebar-group">
              {g.title && <p className="sidebar-title">{t(g.title)}</p>}
              {items.map((it) => (
                <NavLink key={it.to} to={it.to} end={it.to === '/stock'} className={({ isActive }) =>
                  `sidebar-link${isActive || it.match?.some((m) => pathname.startsWith(m)) ? ' active' : ''}`}>
                  <Icon name={it.icon} size={20} />
                  {t(it.label)}
                </NavLink>
              ))}
            </div>
          )
        })}
      </aside>
      <Outlet />
      <nav className={`tabbar${pathname === '/scanner' ? ' tabbar-dark' : ''}`} aria-label="Main">
        <div className="tabbar-inner">
          {tabs.map((tab) => (
            <NavLink key={tab.to} to={tab.to} className={({ isActive }) =>
                `tab${isActive || tab.match?.some((m) => pathname.startsWith(m)) ? ' active' : ''}`
              }>
              <Icon name={tab.icon} size={26} />
              <span>{t(tab.label)}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}
