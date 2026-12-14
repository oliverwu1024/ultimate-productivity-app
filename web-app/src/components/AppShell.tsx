import { NavLink, Outlet } from 'react-router'
import { useTranslation } from 'react-i18next'
import { LogOut } from 'lucide-react'
import clsx from 'clsx'
import { useLogout, useMe } from '@/lib/auth'
import { useSyncEvents } from '@/lib/sse'
import { LanguageSelect, Logo, ThemeToggle } from './Controls'
import { VerifyBanner } from './VerifyBanner'

const NAV = [
  { to: '/', key: 'nav.overview' },
  { to: '/checklist', key: 'nav.checklist' },
  { to: '/calendar', key: 'nav.calendar' },
  { to: '/sleep', key: 'nav.sleep' },
  { to: '/focus', key: 'nav.focus' },
  { to: '/correlations', key: 'nav.correlations' },
  { to: '/reports', key: 'nav.reports' },
  { to: '/chat', key: 'nav.coach' },
] as const

export function AppShell() {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const logout = useLogout()
  const connected = useSyncEvents()
  const nav = me?.is_admin ? [...NAV, { to: '/admin', key: 'nav.admin' } as const] : NAV

  return (
    <div className="min-h-screen bg-bg text-text print:bg-white">
      <div className="mx-auto flex max-w-[1320px] flex-col gap-6 px-4 pt-6 pb-12 sm:px-8">
        <header className="flex flex-wrap items-center gap-x-6 gap-y-3 print:hidden">
          <Logo />
          <nav
            aria-label="Main"
            className="flex max-w-full gap-1.5 overflow-x-auto rounded-full border border-line bg-card p-1.5 [scrollbar-width:none]"
          >
            {nav.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.to === '/'}
                className={({ isActive }) =>
                  clsx(
                    'flex min-h-9.5 shrink-0 items-center rounded-full px-3.5 text-sm font-semibold transition-colors',
                    isActive ? 'bg-nav-on text-on-nav-on' : 'text-muted hover:text-text',
                  )
                }
              >
                {t(n.key)}
              </NavLink>
            ))}
          </nav>
          <div className="grow" />
          <div className="flex items-center gap-3">
            <span
              className="flex items-center gap-2 text-xs font-semibold text-muted"
              title={connected ? t('conn.realtime') : t('conn.offline')}
            >
              <span className={clsx('size-2 rounded-full', connected ? 'bg-[#2ECC71]' : 'bg-done')} aria-hidden />
              <span className="hidden lg:inline">{connected ? t('conn.realtime') : t('conn.offline')}</span>
            </span>
            <LanguageSelect />
            <ThemeToggle />
            <button
              type="button"
              onClick={logout}
              aria-label={t('common.sign_out')}
              title={me?.email}
              className="flex size-11.5 shrink-0 items-center justify-center rounded-full border border-line bg-card text-brand"
            >
              <LogOut size={19} aria-hidden />
            </button>
          </div>
        </header>
        <VerifyBanner />
        <Outlet />
      </div>
    </div>
  )
}
