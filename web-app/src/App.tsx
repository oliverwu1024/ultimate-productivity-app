import { Route, Routes } from 'react-router'
import { AppShell } from '@/components/AppShell'
import { RequireAuth } from '@/lib/auth'
import { Login } from '@/pages/Login'
import { ForgotPassword } from '@/pages/ForgotPassword'
import { Overview } from '@/pages/overview/Overview'
import { Placeholder } from '@/pages/Placeholder'
import { Checklist } from '@/pages/checklist/Checklist'
import { Calendar } from '@/pages/calendar/Calendar'
import { Sleep } from '@/pages/sleep/Sleep'
import { Focus } from '@/pages/focus/Focus'
import { Correlations } from '@/pages/correlations/Correlations'
import { Reports } from '@/pages/reports/Reports'
import { Coach } from '@/pages/coach/Coach'

const PLACEHOLDERS = [
  ['admin', 'nav.admin'],
] as const

export default function App() {
  return (
    <Routes>
      <Route path="login" element={<Login />} />
      <Route path="forgot-password" element={<ForgotPassword />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route index element={<Overview />} />
          <Route path="checklist" element={<Checklist />} />
          <Route path="calendar" element={<Calendar />} />
          <Route path="sleep" element={<Sleep />} />
          <Route path="focus" element={<Focus />} />
          <Route path="correlations" element={<Correlations />} />
          <Route path="reports" element={<Reports />} />
          <Route path="chat" element={<Coach />} />
          {PLACEHOLDERS.map(([path, key]) => (
            <Route key={path} path={path} element={<Placeholder titleKey={key} />} />
          ))}
          <Route path="*" element={<Placeholder titleKey="common.page_not_found" />} />
        </Route>
      </Route>
    </Routes>
  )
}
