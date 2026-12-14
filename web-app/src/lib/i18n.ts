import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from '@/locales/en.json'

export const LOCALES = [
  { tag: 'en', endonym: 'English' },
  { tag: 'zh-Hans', endonym: '简体中文' },
  { tag: 'zh-Hant', endonym: '繁體中文' },
] as const
export type LocaleTag = (typeof LOCALES)[number]['tag']

const KEY = 'ultiq_lang' // shared with the landing site

// English is bundled (it's also the fallback); other catalogs are separate
// chunks fetched only when that language is used.
const LOADERS: Record<Exclude<LocaleTag, 'en'>, () => Promise<{ default: Record<string, string> }>> = {
  'zh-Hans': () => import('@/locales/zh-Hans.json'),
  'zh-Hant': () => import('@/locales/zh-Hant.json'),
}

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

/** Make sure a language's catalog is loaded (no-op for English / already loaded). */
async function ensureLocale(tag: LocaleTag): Promise<void> {
  if (tag === 'en' || i18n.hasResourceBundle(tag, 'translation')) return
  const mod = await LOADERS[tag]()
  i18n.addResourceBundle(tag, 'translation', mod.default)
}

/** Switch language, loading its catalog first so nothing renders as English keys. */
export async function setLanguage(tag: LocaleTag): Promise<void> {
  await ensureLocale(tag)
  await i18n.changeLanguage(tag)
}

// Catalogs are flat "a.b" keys with {name} placeholders and _one/_other
// plural suffixes, so keySeparator is off and interpolation uses single braces.
void i18n.use(initReactI18next).init({
  resources: { en: { translation: en } },
  lng: 'en',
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

/** Resolves once the starting language is ready; main.tsx renders after it,
 *  so Chinese users never see an English flash. */
export const i18nReady: Promise<void> = (async () => {
  const tag = initialLocale()
  try {
    await setLanguage(tag)
  } catch {
    document.documentElement.lang = 'en' // catalog fetch failed: stay on English
  }
})()

export default i18n
