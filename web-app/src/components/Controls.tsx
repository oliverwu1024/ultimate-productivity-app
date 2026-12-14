import { useTranslation } from 'react-i18next'
import { Moon, Sun } from 'lucide-react'
import { useTheme } from '@/lib/theme'
import { LOCALES, setLanguage, type LocaleTag } from '@/lib/i18n'
import { syncLanguage } from '@/lib/auth'

export function LanguageSelect() {
  const { t, i18n } = useTranslation()
  return (
    <>
      <label className="sr-only" htmlFor="lang">{t('common.language')}</label>
      <select
        id="lang"
        value={i18n.language}
        onChange={(e) => {
          void setLanguage(e.target.value as LocaleTag)
          void syncLanguage(e.target.value)
        }}
        className="h-11.5 w-28 rounded-full border border-line bg-card px-4 text-sm font-semibold text-text"
      >
        {LOCALES.map((l) => (
          <option key={l.tag} value={l.tag}>{l.endonym}</option>
        ))}
      </select>
    </>
  )
}

export function ThemeToggle() {
  const { t } = useTranslation()
  const { dark, toggle } = useTheme()
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? t('theme.light') : t('theme.dark')}
      className="flex size-11.5 shrink-0 items-center justify-center rounded-full border border-line bg-card text-brand"
    >
      {dark ? <Sun size={20} aria-hidden /> : <Moon size={20} aria-hidden />}
    </button>
  )
}

export function Logo({ className = 'text-2xl' }: { className?: string }) {
  return (
    <div className={`font-display font-bold tracking-tight text-brand ${className}`}>
      ultiq<span className="text-danger">.</span>
    </div>
  )
}
