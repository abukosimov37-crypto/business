import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { TABS } from '../nav'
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
  const { can } = useAuth()
  const { pathname } = useLocation()
  const { t } = useI18n()
  const online = useOnline()
  const tabs = TABS.filter((tab) => !tab.perm || can(tab.perm))

  return (
    <div className="app">
      {!online && (
        <div className="offline-pill" role="status">
          {t('profile.offline')}
        </div>
      )}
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
