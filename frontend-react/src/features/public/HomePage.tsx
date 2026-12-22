import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { sanitizeUrl } from '@/utils/url'
import DOMPurify from 'dompurify'
import { ThemeToggle } from '@/components/common/ThemeToggle'
import { Icon } from '@/components/common/Icon'
import './home.css'
import { LocaleButton } from './components/LocaleButton'

export default function HomePage() {
  const defaultLogo = useAppStore(state => state.siteLogo)
  const { t } = useTranslation()
  const settings = useAppStore(state => state.cachedPublicSettings)
  const fetchPublicSettings = useAppStore(state => state.fetchPublicSettings)
  const defaultSiteName = useAppStore(state => state.siteName)
  const checkAuth = useAuthStore(state => state.checkAuth)
  const isAuthenticated = useAuthStore(state => state.isAuthenticated); const isAdmin = useAuthStore(state => state.isAdmin)
  const userInitial = useAuthStore(state => state.user?.email?.charAt(0).toUpperCase() || '')
  const loaded = useAppStore(state => state.publicSettingsLoaded)
  useEffect(() => {
    checkAuth()
  }, [checkAuth])
  useEffect(() => {
    if (!loaded) void fetchPublicSettings()
  }, [loaded, fetchPublicSettings])
  const siteName = settings?.site_name || defaultSiteName || 'Sub2API Plus'
  const siteLogo = sanitizeUrl(settings?.site_logo || defaultLogo || '', { allowRelative: true, allowDataUrl: true })
  const siteSubtitle = settings?.site_subtitle || 'AI API Gateway Platform'
  const docUrl = sanitizeUrl(settings?.doc_url || '')
  const content = settings?.home_content?.trim() || ''
  const registrationEnabled = settings?.registration_enabled === true
  const showModelPlazaEntry = settings?.model_plaza_enabled === true && (isAuthenticated || settings?.model_plaza_require_auth !== true)
  const dashboardPath = isAdmin ? '/admin/dashboard' : '/dashboard'
  const currentYear = new Date().getFullYear()
  const githubUrl = 'https://github.com/luckykuang/sub2api-plus'

  if (content) {
    const url = /^https?:\/\//i.test(content) ? sanitizeUrl(content) : ''
    // Only the administrator's public home setting can supply this markup.
    // Keep layout markup, strip executable content and never interpret Markdown here.
    return <div className="home-page min-h-screen p-[var(--shell-gutter)]">
      <div className="card overflow-hidden">
        {url ? <iframe title={siteName} src={url} allowFullScreen className="h-[calc(100dvh-var(--shell-gutter)*2)] w-full border-0" />
          : <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(content, { USE_PROFILES: { html: true } }) }} />}
      </div>
    </div>
  }

  const compact = settings?.compact_home_enabled === true
  const header = <header className="shell-surface sticky top-[var(--shell-inset-top)] z-20 px-3 py-2 sm:px-4">
      <nav className={compact ? 'mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 sm:gap-3' : 'mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2'}>

        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-inset p-1">
            <img src={siteLogo || '/logo.svg'} alt="Logo" className="h-full w-full object-contain" />
          </div>
          <span className="max-w-[14rem] truncate text-[15px] font-semibold tracking-tight text-gray-950 dark:text-white">{siteName}</span>
        </div>

        <div className="flex max-w-full flex-wrap items-center gap-1.5">

          <LocaleButton />

          {docUrl && <a
            href={docUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-8 w-8 items-center justify-center rounded-lg surface-muted transition-colors hover:surface-hover hover:text-gray-900 dark:hover:text-white"
            title={t('home.viewDocs')}
          >
            <Icon name="book" />
          </a>}

          {showModelPlazaEntry && <Link
            to="/model-plaza"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium surface-muted transition-colors hover:surface-hover hover:text-gray-900 dark:hover:text-white"
            title={t('nav.modelPlaza')}
          >
            <Icon name="grid" />
            <span className="hidden sm:inline">{t('nav.modelPlaza')}</span>
          </Link>}

          <ThemeToggle />

          {isAuthenticated && <Link
            to={dashboardPath}
            className="btn btn-primary gap-1.5 pl-2 pr-2.5"
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-md bg-white/20 text-[10px] font-semibold text-white">
              {userInitial}
            </span>
            <span>{t('home.dashboard')}</span>
            <Icon name="arrowRight" size="xs" strokeWidth={2} />
          </Link>}
          {!isAuthenticated && <Link to="/login"
            className="btn btn-primary"
          >
            {t('home.login')}
          </Link>}
        </div>
      </nav>
    </header>

  if (compact) return <div
    data-testid="compact-home"
    className="home-page home-compact flex min-h-screen flex-col gap-[var(--shell-gap)] p-[var(--shell-gutter)] text-gray-900 dark:text-white"
  >
    {header}

    <main className="flex min-w-0 flex-1 items-center justify-center">
      <div className="card w-full min-w-0 max-w-2xl px-5 py-8 text-center sm:px-8 sm:py-10">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center overflow-hidden rounded-xl border border-[var(--surface-edge)] surface-inset p-2 shadow-sm">
          <img
            src={siteLogo || '/logo.svg'}
            alt="Logo"
            className="h-full w-full object-contain"
          />
        </div>
        <h1 className="[overflow-wrap:anywhere] text-2xl font-bold tracking-tight text-gray-950 dark:text-white md:text-3xl">{siteName}</h1>
        <p className="mt-3 whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed surface-muted">{siteSubtitle}</p>
        <Link
          to={isAuthenticated ? dashboardPath : '/login'}
          className="btn btn-primary mt-5 px-5"
        >
          {isAuthenticated ? t('home.goToDashboard') : t('home.login')}
          <Icon name="arrowRight" className="ml-1.5" strokeWidth={2} />
        </Link>
      </div>
    </main>

    <footer className="shell-surface min-w-0 px-3 py-3 text-center text-xs [overflow-wrap:anywhere] sm:px-4 surface-muted">
      &copy; {currentYear} {siteName}
    </footer>
  </div>

  return <div className="home-page home-default relative flex min-h-screen flex-col gap-[var(--shell-gap)] p-[var(--shell-gutter)]">

    {header}

    <main className="relative z-10 min-w-0 flex-1">
      <div className="mx-auto flex max-w-6xl flex-col gap-[var(--shell-gap)]">

        <section className="card home-hero flex min-w-0 flex-col items-center justify-between gap-6 p-4 sm:p-6 lg:flex-row lg:gap-8 lg:p-8">

          <div className="min-w-0 flex-1 text-center lg:text-left">
            <div className="mb-3 inline-flex items-center gap-1.5 rounded-md border border-[var(--surface-edge)] surface-inset px-2.5 py-0.5 text-xs font-medium text-primary-700 dark:text-primary-300">
              <span className="h-1.5 w-1.5 rounded-full bg-primary-500"></span>
              <span>{t('home.heroSubtitle')}</span>
            </div>
            <h1
              className="mb-3 break-words text-2xl font-bold tracking-tight text-gray-950 dark:text-white sm:text-3xl lg:text-4xl"
            >
              {siteName}
            </h1>
            <p className="mb-5 whitespace-pre-wrap text-sm leading-relaxed md:text-base surface-muted">
              {siteSubtitle}
            </p>

            <div className="flex flex-wrap items-center justify-center gap-2.5 lg:justify-start">
              <Link
                to={isAuthenticated ? dashboardPath : '/login'}
                className="btn btn-primary px-5"
              >
                {isAuthenticated ? t('home.goToDashboard') : t('home.getStarted')}
                <Icon name="arrowRight" className="ml-1.5" strokeWidth={2} />
              </Link>
              {showModelPlazaEntry && <Link
                to="/model-plaza"
                className="btn btn-secondary px-4"
              >
                <Icon name="grid" className="mr-1.5" />
                {t('nav.modelPlaza')}
              </Link>}
              {!showModelPlazaEntry && docUrl && <a
                href={docUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary px-4"
              >
                <Icon name="book" className="mr-1.5" />
                {t('home.docs')}
              </a>}
            </div>
          </div>

          <div className="flex w-full min-w-0 flex-1 justify-center lg:justify-end">
            <div className="terminal-container">
              <div className="terminal-window">

                <div className="terminal-header">
                  <div className="terminal-buttons">
                    <span className="btn-close"></span>
                    <span className="btn-minimize"></span>
                    <span className="btn-maximize"></span>
                  </div>
                  <span className="terminal-title">terminal</span>
                </div>

                <div className="terminal-body">
                  <div className="code-line line-1">
                    <span className="code-prompt">$</span>
                    <span className="code-cmd">curl</span>
                    <span className="code-flag">-X POST</span>
                    <span className="code-url">/v1/messages</span>
                  </div>
                  <div className="code-line line-2">
                    <span className="code-comment"># Routing to upstream...</span>
                  </div>
                  <div className="code-line line-3">
                    <span className="code-success">200 OK</span>
                    <span className="code-response">{'{ "content": "Hello!" }'}</span>
                  </div>
                  <div className="code-line line-4">
                    <span className="code-prompt">$</span>
                    <span className="cursor"></span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-center gap-2">
          <div className="surface-subcard inline-flex items-center gap-2 px-3 py-1.5">
            <Icon name="swap" className="text-primary-500" />
            <span className="text-[13px] font-medium text-gray-800 dark:text-gray-200">{t('home.tags.subscriptionToApi')}</span>
          </div>
          <div className="surface-subcard inline-flex items-center gap-2 px-3 py-1.5">
            <Icon name="shield" className="text-primary-500" />
            <span className="text-[13px] font-medium text-gray-800 dark:text-gray-200">{t('home.tags.stickySession')}</span>
          </div>
          <div className="surface-subcard inline-flex items-center gap-2 px-3 py-1.5">
            <Icon name="chart" className="text-primary-500" />
            <span className="text-[13px] font-medium text-gray-800 dark:text-gray-200">{t('home.tags.realtimeBilling')}</span>
          </div>
        </div>

        <div className="grid gap-[var(--shell-gap)] md:grid-cols-3">

          <div className="card home-feature p-4">
            <div className="home-feature-icon mb-3 flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--surface-edge)]">
              <Icon name="server" />
            </div>
            <h3 className="mb-1.5 text-base font-semibold text-gray-900 dark:text-white">
              {t('home.features.unifiedGateway')}
            </h3>
            <p className="text-[13px] leading-relaxed surface-muted">
              {t('home.features.unifiedGatewayDesc')}
            </p>
          </div>

          <div className="card home-feature p-4">
            <div className="home-feature-icon mb-3 flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--surface-edge)]">
              <svg
                className="h-4 w-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0zm6 3a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0zm-13.5 0a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0z"
                />
              </svg>
            </div>
            <h3 className="mb-1.5 text-base font-semibold text-gray-900 dark:text-white">
              {t('home.features.multiAccount')}
            </h3>
            <p className="text-[13px] leading-relaxed surface-muted">
              {t('home.features.multiAccountDesc')}
            </p>
          </div>

          <div className="card home-feature p-4">
            <div className="home-feature-icon mb-3 flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--surface-edge)]">
              <svg
                className="h-4 w-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M2.25 18.75a60.07 60.07 0 0115.797 2.101c.727.198 1.453-.342 1.453-1.096V18.75M3.75 4.5v.75A.75.75 0 013 6h-.75m0 0v-.375c0-.621.504-1.125 1.125-1.125H20.25M2.25 6v9m18-10.5v.75c0 .414.336.75.75.75h.75m-1.5-1.5h.375c.621 0 1.125.504 1.125 1.125v9.75c0 .621-.504 1.125-1.125 1.125h-.375m1.5-1.5H21a.75.75 0 00-.75.75v.75m0 0H3.75m0 0h-.375a1.125 1.125 0 01-1.125-1.125V15m1.5 1.5v-.75A.75.75 0 003 15h-.75M15 10.5a3 3 0 11-6 0 3 3 0 016 0zm3 0h.008v.008H18V10.5zm-12 0h.008v.008H6V10.5z"
                />
              </svg>
            </div>
            <h3 className="mb-1.5 text-base font-semibold text-gray-900 dark:text-white">
              {t('home.features.balanceQuota')}
            </h3>
            <p className="text-[13px] leading-relaxed surface-muted">
              {t('home.features.balanceQuotaDesc')}
            </p>
          </div>
        </div>

        <section className="card p-4 sm:p-5">
          <div className="mb-4 text-center">
            <h2 className="mb-1 text-xl font-bold tracking-tight text-gray-950 dark:text-white">
              {t('home.providers.title')}
            </h2>
            <p className="text-[13px] surface-muted">
              {t('home.providers.description')}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">

            <div className="surface-subcard flex items-center gap-2 px-3 py-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-orange-400 to-orange-500">
                <span className="text-xs font-bold text-white">C</span>
              </div>
              <span className="text-[13px] font-medium text-gray-900 dark:text-white">{t('home.providers.claude')}</span>
              <span className="rounded-md bg-primary-500/10 px-1.5 py-0.5 text-[10px] font-medium text-primary-700 dark:text-primary-300">{t('home.providers.supported')}</span>
            </div>

            <div className="surface-subcard flex items-center gap-2 px-3 py-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-green-500 to-green-600">
                <span className="text-xs font-bold text-white">G</span>
              </div>
              <span className="text-[13px] font-medium text-gray-900 dark:text-white">GPT</span>
              <span className="rounded-md bg-primary-500/10 px-1.5 py-0.5 text-[10px] font-medium text-primary-700 dark:text-primary-300">{t('home.providers.supported')}</span>
            </div>

            <div className="surface-subcard flex items-center gap-2 px-3 py-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-blue-600">
                <span className="text-xs font-bold text-white">G</span>
              </div>
              <span className="text-[13px] font-medium text-gray-900 dark:text-white">{t('home.providers.gemini')}</span>
              <span className="rounded-md bg-primary-500/10 px-1.5 py-0.5 text-[10px] font-medium text-primary-700 dark:text-primary-300">{t('home.providers.supported')}</span>
            </div>

            <div className="surface-subcard flex items-center gap-2 px-3 py-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-rose-500 to-pink-600">
                <span className="text-xs font-bold text-white">A</span>
              </div>
              <span className="text-[13px] font-medium text-gray-900 dark:text-white">{t('home.providers.antigravity')}</span>
              <span className="rounded-md bg-primary-500/10 px-1.5 py-0.5 text-[10px] font-medium text-primary-700 dark:text-primary-300">{t('home.providers.supported')}</span>
            </div>

            <div className="surface-subcard flex items-center gap-2 px-3 py-2 opacity-70">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-gray-500 to-gray-600">
                <span className="text-xs font-bold text-white">+</span>
              </div>
              <span className="text-[13px] font-medium surface-muted">{t('home.providers.more')}</span>
              <span className="rounded-md surface-inset px-1.5 py-0.5 text-[10px] font-medium surface-muted">{t('home.providers.soon')}</span>
            </div>
          </div>
        </section>

        {!isAuthenticated && <section className="card flex flex-col items-center justify-between gap-4 p-4 text-center sm:flex-row sm:p-5 sm:text-left">
          <div className="min-w-0">
            <h2 className="text-lg font-bold tracking-tight text-gray-950 dark:text-white sm:text-xl">
              {t('home.cta.title')}
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed surface-muted">
              {t('home.cta.description')}
            </p>
          </div>
          <Link
            to={registrationEnabled ? '/register' : '/login'}
            className="btn btn-primary shrink-0 px-5"
          >
            {registrationEnabled ? t('home.cta.button') : t('home.login')}
            <Icon name="arrowRight" className="ml-1.5" strokeWidth={2} />
          </Link>
        </section>}
      </div>
    </main>

    <footer className="shell-surface relative z-10 px-3 py-3 sm:px-4">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 text-center sm:flex-row sm:text-left">
        <p className="text-xs surface-muted">
          &copy; {currentYear} {siteName}. {t('home.footer.allRightsReserved')}
        </p>
        <div className="flex items-center gap-3">
          {docUrl && <a
            href={docUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs transition-colors hover:text-gray-900 dark:hover:text-white surface-muted"
          >
            {t('home.docs')}
          </a>}
          <a
            href={githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs transition-colors hover:text-gray-900 dark:hover:text-white surface-muted"
          >
            GitHub
          </a>
        </div>
      </div>
    </footer>
  </div>
}
