import { Icon } from '@/components/common/Icon'
import { useDocumentDarkMode } from '@/hooks/useDocumentDarkMode'
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { getLocale } from '@/i18n'
import { useAppStore } from '@/stores/app'
import { sanitizeUrl } from '@/utils/url'
import enAdminCompliance from '../../../../docs/legal/admin-compliance.en.md?raw'
import zhAdminCompliance from '../../../../docs/legal/admin-compliance.zh.md?raw'
import { SafeMarkdown } from './components/SafeMarkdown'
import { LocaleButton } from './components/LocaleButton'
import './home.css'

export interface LegalHeading { id: string; text: string; level: 2 | 3 }
// shortcut: ATX h2/h3 headings only; extend when legal documents use setext or HTML headings.
export function extractLegalHeadings(content: string): LegalHeading[] {
  const headings: LegalHeading[] = []
  let inFence = false
  for (const line of content.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; continue }
    if (inFence) continue
    const match = /^(#{2,3})\s+(.+?)\s*#*\s*$/.exec(line)
    if (!match) continue
    headings.push({ id: `section-${headings.length}`, text: match[2]!.replace(/[*_`]/g, '').trim(), level: match[1]!.length as 2 | 3 })
  }
  return headings
}

export default function LegalDocumentPage() {
  const { documentId = '' } = useParams(); const { t } = useTranslation()
  const isDark = useDocumentDarkMode()
  const toggleTheme = () => { const next = !document.documentElement.classList.contains('dark'); document.documentElement.classList.toggle('dark', next); localStorage.setItem('theme', next ? 'dark' : 'light') }
  const settings = useAppStore(state => state.cachedPublicSettings)
  const fetchPublicSettings = useAppStore(state => state.fetchPublicSettings)
  const [loading, setLoading] = useState(!settings); const [failed, setFailed] = useState(false)
  useEffect(() => { let active = true; setFailed(false); setLoading(!useAppStore.getState().cachedPublicSettings); void fetchPublicSettings().then(value => { if (active && !value) setFailed(true) }).finally(() => { if (active) setLoading(false) }); return () => { active = false } }, [fetchPublicSettings, documentId])
  const admin = documentId === 'admin-compliance'
  const doc = admin ? { id: documentId, title: t('adminCompliance.title'), content_md: getLocale() === 'zh' ? zhAdminCompliance : enAdminCompliance } : settings?.login_agreement_documents?.find(item => item.id === documentId) || null
  const updatedAt = admin ? '' : settings?.login_agreement_updated_at || ''
  const logo = sanitizeUrl(settings?.site_logo || '', { allowRelative: true, allowDataUrl: true })
  const title = doc?.title || ''
  const icon = /政策|隐私/.test(title) ? 'shield' : /国家|地区/.test(title) ? 'globe' : title.includes('特定') ? 'cog' : 'document'
  const headings = useMemo(() => extractLegalHeadings(doc?.content_md || ''), [doc?.content_md])
  const article = doc ? <article className="card min-w-0 p-5 sm:p-8">
    <header className="mb-8 flex items-start gap-4 border-b border-[var(--surface-edge)] pb-6">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-primary-500 to-primary-700 text-white shadow-lg shadow-primary-500/25"><Icon name={icon} size="md" /></span>
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wider text-primary-700 dark:text-primary-300">{t(admin ? 'legal.adminCompliance' : 'legal.loginAgreement')}</p>
        <h1 className="text-gradient mt-1.5 break-words text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        {updatedAt && <p className="mt-2.5 text-sm surface-muted">{t('legal.updatedAt', { date: updatedAt })}</p>}
      </div>
    </header>
    {doc.content_md?.trim() ? <SafeMarkdown headingIds className="legal-document-content space-y-4 leading-7 [overflow-wrap:anywhere] [&_a]:text-primary-600 [&_a]:underline [&_h1]:mt-8 [&_h1]:mb-4 [&_h1]:text-3xl [&_h1]:font-bold [&_h2]:mt-7 [&_h2]:mb-3 [&_h2]:text-2xl [&_h2]:font-bold [&_h3]:mt-6 [&_h3]:mb-2 [&_h3]:text-xl [&_h3]:font-semibold [&_li]:surface-muted [&_ol]:mb-4 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:surface-muted [&_pre]:my-5 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:surface-inset [&_pre]:p-4 [&_table]:my-5 [&_table]:block [&_table]:w-full [&_table]:overflow-x-auto [&_table]:border-collapse [&_td]:border [&_td]:border-[var(--surface-edge)] [&_td]:px-3 [&_td]:py-2 [&_th]:border [&_th]:border-[var(--surface-edge)] [&_th]:bg-[var(--surface-soft)] [&_th]:px-3 [&_th]:py-2 [&_ul]:mb-4 [&_ul]:list-disc [&_ul]:pl-6" content={doc.content_md} /> : <p className="rounded-xl border border-dashed border-[var(--surface-edge)] surface-inset px-6 py-14 text-center text-sm surface-muted">{t('legal.empty')}</p>}
  </article> : null
  return <div className="home-page flex min-h-screen flex-col gap-[var(--shell-gap)] p-[var(--shell-gutter)] text-gray-900 dark:text-white">
    <header className="card sticky top-[var(--shell-inset-top)] z-20">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
        <Link to="/home" className="flex min-w-0 items-center gap-3">
          <span className="home-nav-logo flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border p-1">
            {settings && <img src={logo || '/logo.svg'} alt="Logo" className="h-full w-full object-contain" />}
          </span>
          <span className="truncate text-base font-semibold text-gray-950 dark:text-white">{settings && (settings.site_name || 'Sub2API Plus')}</span>
        </Link>
        <div className="flex shrink-0 items-center gap-2">
          <LocaleButton />
          <button type="button" className="theme-toggle flex h-9 w-9 items-center justify-center rounded-lg surface-control transition-colors" title={isDark ? t('home.switchToLight') : t('home.switchToDark')} aria-label={isDark ? t('home.switchToLight') : t('home.switchToDark')} onClick={toggleTheme}>
            <Icon name={isDark ? 'sun' : 'moon'} size="md" />
          </button>
          <Link className="btn btn-primary" to="/login">{t('home.login')}</Link>
        </div>
      </div>
    </header>
    <main className="mx-auto w-full min-w-0 max-w-5xl">
      {loading ? <div className="card state-card min-h-[320px]"><div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary-600"></div></div>
        : failed ? <section className="card state-card border-red-200 text-red-700 dark:border-red-500/30 dark:text-red-200"><h1 className="text-lg font-semibold">{t('legal.loadFailed')}</h1><p className="mt-2 text-sm">{t('legal.retryLater')}</p></section>
        : !doc ? <section className="card state-card">
          <div className="flex items-start gap-3 text-left">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-primary-500 to-primary-700 text-white shadow-lg shadow-primary-500/25"><Icon name="document" /></span>
            <div>
              <h1 className="text-lg font-semibold text-gray-900 dark:text-white">{t('legal.notFound')}</h1>
              <p className="mt-2 text-sm leading-6 surface-muted">{t('legal.notFoundDescription')}</p>
            </div>
          </div>
        </section> : headings.length > 0 ? <div className="grid min-w-0 items-start gap-[var(--shell-gap)] lg:grid-cols-[minmax(0,220px)_minmax(0,1fr)]">
          <aside className="card min-w-0 p-4 lg:sticky lg:top-[calc(var(--shell-sticky-offset)_+_0.5rem)]">
            <nav aria-label={t('customPage.tableOfContents')}>
              <p className="mb-2 px-2 text-xs font-semibold uppercase tracking-wider surface-muted">{t('customPage.tableOfContents')}</p>
              <ul className="space-y-1">
                {headings.map(heading => <li key={heading.id} className={heading.level === 3 ? 'pl-3' : ''}>
                  <a href={`#${heading.id}`} className="block rounded-lg px-2 py-1 text-[13px] leading-snug surface-muted transition-colors hover:bg-primary-500/10 hover:text-primary-700 dark:hover:text-primary-300 [overflow-wrap:anywhere]">{heading.text}</a>
                </li>)}
              </ul>
            </nav>
          </aside>
          {article}
        </div> : article}
    </main></div>
}
