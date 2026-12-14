import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'
import i18n, { LOCALES, setLanguage, type LocaleTag } from './i18n'
import { api, auth } from './api'
import { keys } from './queries'
import type { AuthResponse, User } from './types'

/** Follow the language synced in preferences.app_language (set on Android or
 *  here). Empty / unknown tags are ignored. */
export function adoptLanguage(user: User) {
  const tag = user.preferences?.app_language
  if (typeof tag === 'string' && LOCALES.some((l) => l.tag === tag) && tag !== i18n.language) {
    void setLanguage(tag as LocaleTag)
  }
}

export function useMe() {
  return useQuery({
    queryKey: keys.me,
    queryFn: async () => {
      const u = await api.get<User>('/auth/me')
      adoptLanguage(u)
      return u
    },
    enabled: auth.token() != null,
    staleTime: 5 * 60_000,
    retry: false,
  })
}

export function useLogin() {
  const qc = useQueryClient()
  return useCallback(
    async (email: string, password: string) => {
      const resp = await api.post<AuthResponse>('/auth/login', { email, password })
      auth.setToken(resp.token)
      adoptLanguage(resp.user)
      qc.setQueryData(keys.me, resp.user)
      return resp.user
    },
    [qc],
  )
}

export function useLogout() {
  const qc = useQueryClient()
  return useCallback(() => {
    auth.clear()
    qc.clear()
    window.location.assign('/login')
  }, [qc])
}

/** Persist a language pick into the synced preferences (best effort). */
export async function syncLanguage(tag: string) {
  if (!auth.token()) return
  try {
    await api.patch('/auth/me', { preferences: { app_language: tag } })
  } catch { /* server keeps its previous value until the next change */ }
}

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
