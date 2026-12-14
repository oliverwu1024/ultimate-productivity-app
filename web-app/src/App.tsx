import { Route, Routes } from 'react-router'
import { AppShell } from '@/components/AppShell'
import { RequireAuth } from '@/lib/auth'
import { Login } from '@/pages/Login'
import { ForgotPassword } from '@/pages/ForgotPassword'
import { ResetPassword } from '@/pages/ResetPassword'
import { VerifyEmail } from '@/pages/VerifyEmail'
import { Overview } from '@/pages/overview/Overview'
import { Checklist } from '@/pages/checklist/Checklist'
import { Calendar } from '@/pages/calendar/Calendar'
import { Sleep } from '@/pages/sleep/Sleep'
import { Focus } from '@/pages/focus/Focus'
import { Correlations } from '@/pages/correlations/Correlations'
import { Reports } from '@/pages/reports/Reports'
import { Coach } from '@/pages/coach/Coach'
import { Admin } from '@/pages/admin/Admin'
import { Placeholder } from '@/pages/Placeholder'

export default function App() {
  return (
    <Routes>
      {/* Public: signed-out flows and the one-time-token links from emails. */}
      <Route path="login" element={<Login />} />
      <Route path="forgot-password" element={<ForgotPassword />} />
      <Route path="reset" element={<ResetPassword />} />
      <Route path="verify-email" element={<VerifyEmail />} />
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
          <Route path="admin" element={<Admin />} />
          <Route path="*" element={<Placeholder titleKey="common.page_not_found" />} />
        </Route>
      </Route>
    </Routes>
  )
}
