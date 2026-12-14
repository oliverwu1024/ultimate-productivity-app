import { Suspense, useEffect } from 'react'
import { Route, Routes } from 'react-router'
import { AppShell } from '@/components/AppShell'
import { RequireAuth } from '@/components/RequireAuth'
import { lazyRoute, preloadWhenIdle } from '@/lib/lazyRoute'
import { Login } from '@/pages/Login'
import { Placeholder } from '@/pages/Placeholder'

// Login stays in the main bundle (first paint when signed out). Every other
// page is its own chunk, fetched on first visit and warmed when idle.
const ForgotPassword = lazyRoute(() => import('@/pages/ForgotPassword'), 'ForgotPassword')
const ResetPassword = lazyRoute(() => import('@/pages/ResetPassword'), 'ResetPassword')
const VerifyEmail = lazyRoute(() => import('@/pages/VerifyEmail'), 'VerifyEmail')
const Overview = lazyRoute(() => import('@/pages/overview/Overview'), 'Overview')
const Checklist = lazyRoute(() => import('@/pages/checklist/Checklist'), 'Checklist')
const Calendar = lazyRoute(() => import('@/pages/calendar/Calendar'), 'Calendar')
const Sleep = lazyRoute(() => import('@/pages/sleep/Sleep'), 'Sleep')
const Focus = lazyRoute(() => import('@/pages/focus/Focus'), 'Focus')
const Correlations = lazyRoute(() => import('@/pages/correlations/Correlations'), 'Correlations')
const Reports = lazyRoute(() => import('@/pages/reports/Reports'), 'Reports')
const Coach = lazyRoute(() => import('@/pages/coach/Coach'), 'Coach')
const Admin = lazyRoute(() => import('@/pages/admin/Admin'), 'Admin')

const DASHBOARD_PAGES = [Overview, Checklist, Calendar, Sleep, Focus, Correlations, Reports, Coach]

/** Placeholder while a page chunk loads — same shape as a page heading. */
function PageLoading() {
  return (
    <div className="flex flex-col gap-5 pt-2" aria-busy="true">
      <div className="h-12 w-64 animate-pulse rounded-2xl bg-card" />
      <div className="h-72 animate-pulse rounded-tile bg-card" />
    </div>
  )
}

/** Warms the other dashboard pages once signed in and idle. */
function PreloadPages() {
  useEffect(() => preloadWhenIdle(DASHBOARD_PAGES.map((p) => p.preload)), [])
  return null
}

export default function App() {
  return (
    <Suspense fallback={null}>
      <Routes>
        {/* Public: signed-out flows and the one-time-token links from emails. */}
        <Route path="login" element={<Login />} />
        <Route path="forgot-password" element={<ForgotPassword />} />
        <Route path="reset" element={<ResetPassword />} />
        <Route path="verify-email" element={<VerifyEmail />} />
        <Route element={<RequireAuth />}>
          <Route element={<><PreloadPages /><AppShell fallback={<PageLoading />} /></>}>
            <Route index element={<Overview />} />
            <Route path="checklist" element={<Checklist />} />
            <Route path="calendar" element={<Calendar />} />
            <Route path="sleep" element={<Sleep />} />
            <Route path="focus" element={<Focus />} />
            <Route path="correlations" element={<Correlations />} />
            <Route path="reports" element={<Reports />} />
            <Route path="chat" element={<Coach />} />
            <Route path="admin" element={<Admin />} />
            <Route path="*" element={<Placeholder titleKey="common.page_not_found" />} />
          </Route>
        </Route>
      </Routes>
    </Suspense>
  )
}
