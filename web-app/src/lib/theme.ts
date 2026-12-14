import { createContext, useContext } from 'react'

export type ThemePref = 'light' | 'dark' | 'system'
export const THEME_KEY = 'ultiq_theme' // shared with preinit.js and the old dashboard

export const darkMedia = () => window.matchMedia('(prefers-color-scheme: dark)')

export function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY)
    if (v === 'light' || v === 'dark') return v
  } catch { /* storage blocked */ }
  return 'system'
}

export interface ThemeCtx {
  pref: ThemePref
  dark: boolean
  setPref: (p: ThemePref) => void
  toggle: () => void
}

export const ThemeContext = createContext<ThemeCtx | null>(null)

export function useTheme() {
  const v = useContext(ThemeContext)
  if (!v) throw new Error('useTheme outside ThemeProvider')
  return v
}
