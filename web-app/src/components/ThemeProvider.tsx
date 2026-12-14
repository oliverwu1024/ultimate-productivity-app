import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { darkMedia, readPref, THEME_KEY, ThemeContext, type ThemePref } from '@/lib/theme'

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [pref, setPrefState] = useState<ThemePref>(readPref)
  const [systemDark, setSystemDark] = useState(() => darkMedia().matches)

  useEffect(() => {
    const m = darkMedia()
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches)
    m.addEventListener('change', onChange)
    return () => m.removeEventListener('change', onChange)
  }, [])

  const dark = pref === 'dark' || (pref === 'system' && systemDark)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
  }, [dark])

  const setPref = useCallback((p: ThemePref) => {
    setPrefState(p)
    try {
      if (p === 'system') localStorage.removeItem(THEME_KEY)
      else localStorage.setItem(THEME_KEY, p)
    } catch { /* storage blocked */ }
  }, [])

  const toggle = useCallback(() => setPref(dark ? 'light' : 'dark'), [dark, setPref])

  return <ThemeContext.Provider value={{ pref, dark, setPref, toggle }}>{children}</ThemeContext.Provider>
}
