import DOMPurify from 'dompurify'
import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import { notifyLocaleChanged } from '@/utils/localeRefresh'

export type LocaleCode = 'en' | 'zh'
export const LOCALE_KEY = 'sub2api_locale'
const DEFAULT_LOCALE: LocaleCode = 'en'
const loaders: Record<LocaleCode, () => Promise<{ default: Record<string, unknown> }>> = {
  en: () => import('./locales/en'),
  zh: () => import('./locales/zh'),
}
const loaded = new Set<LocaleCode>()

// legacy dictionaries also use pipes in shell commands, field hints and character
// sets. Split only a pair of word forms or variants sharing the same counter, and
// normalize the legacy literal brace and at-sign escapes into plain characters.
export function pluralCompatible(value: unknown): unknown {
  if (typeof value === 'string') return value.replaceAll("{'@'}", '@').replaceAll("{'{'}", '{').replaceAll("{'}'}", '}')
  if (Array.isArray(value)) return value.map(pluralCompatible)
  if (!value || typeof value !== 'object') return value
  const output: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) {
    const forms = typeof child === 'string' ? child.split(/\s+\|\s+/) : []
    const [one, other] = forms
    if (forms.length === 2 && (['{count}', '{n}'].some(counter => one.includes(counter) && other.includes(counter))
      || forms.every(form => /^\p{L}+$/u.test(form)))) {
      output[`${key}_one`] = one
      output[`${key}_other`] = other
    } else output[key] = pluralCompatible(child)
  }
  return output
}

function isLocale(value: string): value is LocaleCode { return value === 'en' || value === 'zh' }
function defaultLocale(): LocaleCode {
  try {
    const saved = localStorage.getItem(LOCALE_KEY)
    if (saved && isLocale(saved)) return saved
  } catch { /* storage can be unavailable */ }
  return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : DEFAULT_LOCALE
}

export async function loadLocaleMessages(locale: LocaleCode): Promise<void> {
  if (loaded.has(locale)) return
  const module = await loaders[locale]()
  i18next.addResourceBundle(locale, 'translation', pluralCompatible(module.default), true, true)
  loaded.add(locale)
}

// The tour renders translated markup as HTML. Preserve its formatting and
// inert placeholders, but never give an embedded frame a document or URL.
const translatedMarkup = {
  type: 'postProcessor' as const,
  name: 'translatedMarkup',
  process(value: string) {
    if (!/<iframe\b/i.test(value)) return value
    const clean = DOMPurify.sanitize(value, {
      ADD_TAGS: ['iframe'], FORBID_ATTR: ['srcdoc', 'src'], RETURN_DOM: true,
    })
    if (!clean) return ''
    clean.querySelectorAll('iframe').forEach(frame => {
      const inert = document.createElement('iframe')
      inert.setAttribute('sandbox', '')
      frame.replaceWith(inert)
    })
    return clean.innerHTML
  },
}

export async function initI18n(): Promise<void> {
  const locale = defaultLocale()
  await i18next.use(translatedMarkup).use(initReactI18next).init({
    postProcess: translatedMarkup.name,
    lng: locale,
    fallbackLng: DEFAULT_LOCALE,
    resources: {},
    interpolation: { escapeValue: false, prefix: '{', suffix: '}' },
    returnNull: false,
    react: { useSuspense: false },
  })
  await loadLocaleMessages(locale)
  document.documentElement.lang = locale
}

export async function setLocale(locale: string): Promise<void> {
  if (!isLocale(locale)) return
  const changed = getLocale() !== locale
  await loadLocaleMessages(locale)
  await i18next.changeLanguage(locale)
  try { localStorage.setItem(LOCALE_KEY, locale) } catch { /* ignore unavailable storage */ }
  document.documentElement.lang = locale
  if (changed) notifyLocaleChanged()
}

export function getLocale(): LocaleCode {
  const current = i18next.resolvedLanguage || i18next.language
  return isLocale(current || '') ? current as LocaleCode : DEFAULT_LOCALE
}

export function t(key: string, options?: Record<string, unknown>): string {
  return String(i18next.t(key, options as never))
}

export const availableLocales = [{ code: 'en', name: 'English' }, { code: 'zh', name: '中文' }] as const
export default i18next
