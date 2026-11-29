import { lazy, Suspense, type ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './auth/AuthContext'
import { useI18n } from './i18n'
import Login from './pages/Login'
import Shell from './pages/Shell'
import { TABS } from './nav'
import Stub from './pages/Stub'
import Profile from './pages/Profile'
import Users from './pages/Users'
import Stock from './pages/Stock'
import ProductDetail from './pages/ProductDetail'
import ProductNew from './pages/ProductNew'
import Labels from './pages/Labels'
import Sales from './pages/Sales'
import Notifications from './pages/Notifications'
import Reports from './pages/Reports'
import Expenses from './pages/Expenses'
import AdminStock from './pages/admin/AdminStock'
import AdminSales from './pages/admin/AdminSales'
import Audit from './pages/admin/Audit'
import Purchases, { PurchaseDetail } from './pages/Purchases'
import PurchaseNew from './pages/PurchaseNew'
// Сканер (ZXing ~400 КБ) грузится отдельно, только когда нужен
const Scanner = lazy(() => import('./pages/Scanner'))

function RequirePerm({ perm, children }: { perm: string; children: ReactNode }) {
  const { can } = useAuth()
  return can(perm) ? children : <Navigate to="/" replace />
}

function RequireAny({ perms, children }: { perms: string[]; children: ReactNode }) {
  const { can } = useAuth()
  return perms.some(can) ? children : <Navigate to="/" replace />
}

function Home() {
  const { can } = useAuth()
  const first = TABS.find((tab) => !tab.perm || can(tab.perm))
  return <Navigate to={first?.to ?? '/profile'} replace />
}

export default function App() {
  const { me, loading } = useAuth()
  const { t } = useI18n()

  if (loading) return <div className="boot">{t('common.loading')}</div>
  if (!me) return <Login />

  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<Home />} />
        <Route path="scanner" element={<RequirePerm perm="scan"><Suspense fallback={<div className="scanner" />}><Scanner /></Suspense></RequirePerm>} />
        <Route path="purchases" element={<RequireAny perms={['purchase.create', 'report.finance']}><Purchases /></RequireAny>} />
        <Route path="purchases/new" element={<RequirePerm perm="purchase.create"><PurchaseNew /></RequirePerm>} />
        <Route path="purchases/:id" element={<RequireAny perms={['purchase.create', 'report.finance']}><PurchaseDetail /></RequireAny>} />
        <Route path="sales" element={<RequirePerm perm="sale.create"><Sales /></RequirePerm>} />
        <Route path="stock" element={<RequirePerm perm="product.view"><Stock /></RequirePerm>} />
        <Route path="stock/new" element={<RequirePerm perm="product.edit"><ProductNew /></RequirePerm>} />
        <Route path="stock/:id" element={<RequirePerm perm="product.view"><ProductDetail /></RequirePerm>} />
        <Route path="labels/:productId" element={<RequirePerm perm="product.view"><Labels /></RequirePerm>} />
        <Route path="orders" element={<RequirePerm perm="order.manage"><Stub title="nav.orders" text="stub.orders" icon="bag" /></RequirePerm>} />
        <Route path="reports" element={<RequirePerm perm="report.sales"><Reports /></RequirePerm>} />
        <Route path="expenses" element={<RequirePerm perm="report.finance"><Expenses /></RequirePerm>} />
        <Route path="admin/stock" element={<RequirePerm perm="product.view"><AdminStock /></RequirePerm>} />
        <Route path="admin/sales" element={<RequirePerm perm="report.sales"><AdminSales /></RequirePerm>} />
        <Route path="audit" element={<RequirePerm perm="audit.view"><Audit /></RequirePerm>} />
        <Route path="profile" element={<Profile />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="users" element={<RequirePerm perm="user.manage"><Users /></RequirePerm>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
