import { Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { useTranslation } from 'react-i18next'
import { LogOut, Menu, X } from 'lucide-react'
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

const pillClass = 'flex min-h-9.5 shrink-0 items-center rounded-full px-3.5 text-sm font-semibold transition-colors'
const iconButtonClass = 'flex size-11.5 shrink-0 items-center justify-center rounded-full border border-line bg-card text-brand'
const GAP = 24 // gap-x-6
// Full controls row when expanded, all fixed sizes: dot 8 + language 112 +
// theme 46 + sign-out 46 + 3 × gap-3. Constant, so the fit check below
// can't flip-flop when the layout itself changes.
const CONTROLS_W = 8 + 112 + 46 + 46 + 3 * 12

/** True when logo + the full nav + the controls don't fit on one row. */
function useCollapsed(deps: unknown[]) {
  const headerRef = useRef<HTMLElement>(null)
  const logoRef = useRef<HTMLDivElement>(null)
  const measureRef = useRef<HTMLDivElement>(null)
  const [collapsed, setCollapsed] = useState(false)

  useLayoutEffect(() => {
    const header = headerRef.current, logo = logoRef.current, measure = measureRef.current
    if (!header || !logo || !measure) return
    const check = () => {
      const need = logo.offsetWidth + GAP + measure.offsetWidth + GAP + CONTROLS_W
      setCollapsed(need > header.clientWidth)
    }
    check()
    const ro = new ResizeObserver(check)
    ro.observe(header)
    ro.observe(measure) // nav width changes with language, admin tab, web fonts
    void document.fonts?.ready.then(check)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  return { headerRef, logoRef, measureRef, collapsed }
}

/** `fallback` shows inside the shell (header stays put) while a page chunk loads. */
export function AppShell({ fallback = null }: { fallback?: ReactNode }) {
  const { t, i18n } = useTranslation()
  const { data: me } = useMe()
  const logout = useLogout()
  const connected = useSyncEvents()
  const location = useLocation()
  const nav = me?.is_admin ? [...NAV, { to: '/admin', key: 'nav.admin' } as const] : NAV
  const { headerRef, logoRef, measureRef, collapsed } = useCollapsed([nav.length, i18n.language])
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)

  // Close the menu on navigation, on Esc, on an outside click, and when the
  // layout goes back to one row. Route/layout changes are handled while
  // rendering (React's "adjust state on prop change"), not in an effect.
  const closeKey = `${location.pathname}|${collapsed}`
  const [prevCloseKey, setPrevCloseKey] = useState(closeKey)
  if (prevCloseKey !== closeKey) {
    setPrevCloseKey(closeKey)
    setMenuOpen(false)
  }
  useEffect(() => {
    if (!menuOpen) return
    menuRef.current?.querySelector<HTMLElement>('a, button, select')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false)
        menuButtonRef.current?.focus()
      }
    }
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (!menuRef.current?.contains(target) && !menuButtonRef.current?.contains(target)) setMenuOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown)
    }
  }, [menuOpen])

  const status = connected ? t('conn.realtime') : t('conn.offline')
  const links = (vertical: boolean) =>
    nav.map((n) => (
      <NavLink
        key={n.to}
        to={n.to}
        end={n.to === '/'}
        className={({ isActive }) =>
          clsx(pillClass, vertical && 'min-h-11 w-full', isActive ? 'bg-nav-on text-on-nav-on' : 'text-muted hover:text-text')
        }
      >
        {t(n.key)}
      </NavLink>
    ))

  return (
    <div className="min-h-screen bg-bg text-text print:bg-white">
      <div className="mx-auto flex max-w-[1320px] flex-col gap-6 px-4 pt-6 pb-12 sm:px-8">
        <header ref={headerRef} className="relative flex items-center gap-x-6 print:hidden">
          <div ref={logoRef}><Logo /></div>

          {/* Invisible copy of the nav pill, measured for the fit check. */}
          <div ref={measureRef} aria-hidden inert className="pointer-events-none invisible absolute top-0 left-0 flex w-max gap-1.5 border p-1.5">
            {nav.map((n) => <span key={n.to} className={pillClass}>{t(n.key)}</span>)}
          </div>

          {!collapsed && (
            <nav aria-label="Main" className="flex gap-1.5 rounded-full border border-line bg-card p-1.5">
              {links(false)}
            </nav>
          )}
          <div className="grow" />
          <div className="flex items-center gap-3">
            {/* Dot only (text as tooltip / for screen readers): a changing
                "Offline" ↔ "Realtime sync" label used to shift the layout. */}
            <span className="flex size-2 shrink-0 rounded-full" title={status}>
              <span className={clsx('size-2 rounded-full', connected ? 'bg-[#2ECC71]' : 'bg-done')} aria-hidden />
              <span className="sr-only">{status}</span>
            </span>
            {!collapsed && <LanguageSelect />}
            <ThemeToggle />
            {collapsed ? (
              <button
                ref={menuButtonRef}
                type="button"
                aria-expanded={menuOpen}
                aria-controls="main-menu"
                aria-label={t('common.open_menu')}
                onClick={() => setMenuOpen((o) => !o)}
                className={iconButtonClass}
              >
                {menuOpen ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}
              </button>
            ) : (
              <button type="button" onClick={logout} aria-label={t('common.sign_out')} title={me?.email} className={iconButtonClass}>
                <LogOut size={19} aria-hidden />
              </button>
            )}
          </div>

          {collapsed && menuOpen && (
            <div ref={menuRef} id="main-menu" className="absolute inset-x-0 top-full z-30 mt-3 flex flex-col gap-3 rounded-tile border border-line bg-card p-3 shadow-xl shadow-[#0E0A24]/10">
              <nav aria-label="Main" className="flex flex-col gap-1">{links(true)}</nav>
              <div className="flex items-center justify-between gap-3 border-t border-line px-1 pt-3">
                <LanguageSelect />
                <button type="button" onClick={logout} title={me?.email} className="flex h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold text-brand hover:bg-bg">
                  <LogOut size={18} aria-hidden />{t('common.sign_out')}
                </button>
              </div>
            </div>
          )}
        </header>
        <VerifyBanner />
        <Suspense fallback={fallback}>
          <Outlet />
        </Suspense>
      </div>
    </div>
  )
}
