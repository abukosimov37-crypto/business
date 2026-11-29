import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './auth/AuthContext'
import { useI18n } from './i18n'
import Login from './pages/Login'

// Две независимые части: витрина для покупателей и приложение сотрудников
const Shop = lazy(() => import('./shop/Shop'))
const StaffApp = lazy(() => import('./StaffApp'))

export default function App() {
  const { me, loading } = useAuth()
  const { pathname } = useLocation()
  const { t } = useI18n()
  const boot = <div className="boot">{t('common.loading')}</div>

  // Витрина открыта всем, без входа
  if (pathname.startsWith('/shop')) {
    return (
      <Suspense fallback={boot}>
        <Routes>
          <Route path="/shop/*" element={<Shop />} />
        </Routes>
      </Suspense>
    )
  }
  if (loading) return boot
  if (!me) return pathname === '/' ? <Navigate to="/shop" replace /> : <Login />
  return (
    <Suspense fallback={boot}>
      <StaffApp />
    </Suspense>
  )
}
