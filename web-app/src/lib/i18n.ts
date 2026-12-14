import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from '@/locales/en.json'
import zhHans from '@/locales/zh-Hans.json'
import zhHant from '@/locales/zh-Hant.json'

export const LOCALES = [
  { tag: 'en', endonym: 'English' },
  { tag: 'zh-Hans', endonym: '简体中文' },
  { tag: 'zh-Hant', endonym: '繁體中文' },
] as const
export type LocaleTag = (typeof LOCALES)[number]['tag']

const KEY = 'ultiq_lang' // shared with the landing site and old dashboard

function initialLocale(): LocaleTag {
  try {
    const stored = localStorage.getItem(KEY)
    if (stored && LOCALES.some((l) => l.tag === stored)) return stored as LocaleTag
  } catch { /* storage blocked */ }
  const nav = navigator.language.toLowerCase()
  if (nav.startsWith('zh')) {
    return /tw|hk|mo|hant/.test(nav) ? 'zh-Hant' : 'zh-Hans'
  }
  return 'en'
}

// Catalogs are flat "a.b" keys with {name} placeholders and _one/_other
// plural suffixes, so keySeparator is off and interpolation uses single braces.
void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    'zh-Hans': { translation: zhHans },
    'zh-Hant': { translation: zhHant },
  },
  lng: initialLocale(),
  fallbackLng: 'en',
  keySeparator: false,
  nsSeparator: false,
  interpolation: { escapeValue: false, prefix: '{', suffix: '}' },
  returnNull: false,
})

i18n.on('languageChanged', (lng) => {
  document.documentElement.lang = lng
  try { localStorage.setItem(KEY, lng) } catch { /* storage blocked */ }
})
document.documentElement.lang = i18n.language

export default i18n
