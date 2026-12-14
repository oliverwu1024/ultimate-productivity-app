import { Navigate, Outlet, useLocation } from 'react-router'
import { auth } from '@/lib/api'
import { useMe } from '@/lib/auth'

/** Route guard: no token → /login; token but /auth/me failed → clear + /login. */
export function RequireAuth() {
  const location = useLocation()
  const me = useMe()
  if (!auth.token() || me.isError) {
    if (me.isError) auth.clear()
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }
  if (me.isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg">
        <div className="font-display text-3xl font-bold text-brand">
          ultiq<span className="text-danger">.</span>
        </div>
      </div>
    )
  }
  return <Outlet />
}
