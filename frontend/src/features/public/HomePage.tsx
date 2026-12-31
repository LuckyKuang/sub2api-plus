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
  const apiBase = sanitizeUrl(settings?.api_base_url || '', { allowRelative: true })
    || (typeof window !== 'undefined' ? window.location.origin : '') + '/v1'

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
  const header = <header className="home-nav sticky top-0 z-30">
      <nav className={compact ? 'home-nav-inner mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-3 py-2 sm:gap-3 sm:px-4' : 'home-nav-inner mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-6'}>

        <div className="flex min-w-0 items-center gap-2">
          <div className="home-nav-logo flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-inset p-1">
            <img src={siteLogo || '/logo.svg'} alt="Logo" className="h-full w-full object-contain" />
          </div>
          <span className="max-w-[14rem] truncate text-[15px] font-semibold tracking-tight text-gray-950 dark:text-white">{siteName}</span>
        </div>

        <div className="flex max-w-full flex-wrap items-center gap-1.5">
          {docUrl && <a
            href={docUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="home-nav-link hidden h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium surface-muted transition-colors hover:surface-hover hover:text-gray-900 sm:inline-flex dark:hover:text-white"
            title={t('home.viewDocs')}
          >
            <Icon name="book" /><span>{t('home.docs')}</span>
          </a>}

          {showModelPlazaEntry && <Link
            to="/model-plaza"
            className="home-nav-link inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium surface-muted transition-colors hover:surface-hover hover:text-gray-900 dark:hover:text-white"
            title={t('nav.modelPlaza')}
          >
            <Icon name="grid" />
            <span className="hidden sm:inline">{t('nav.modelPlaza')}</span>
          </Link>}

          <a
            href={githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="home-nav-link hidden h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium surface-muted transition-colors hover:surface-hover hover:text-gray-900 md:inline-flex dark:hover:text-white"
            title={t('home.viewOnGithub')}
          >
            <Icon name="externalLink" /><span>GitHub</span>
          </a>

          <LocaleButton />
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
    className="home-page home-compact flex min-h-screen flex-col text-gray-900 dark:text-white"
  >
    {header}

    <main className="flex min-w-0 flex-1 items-center justify-center px-4 py-8">
      <div className="home-compact-card w-full min-w-0 max-w-2xl px-5 py-8 text-center sm:px-8 sm:py-10">
        <div className="home-nav-logo mx-auto mb-4 flex h-16 w-16 items-center justify-center overflow-hidden rounded-xl border p-2 shadow-sm">
          <img
            src={siteLogo || '/logo.svg'}
            alt="Logo"
            className="h-full w-full object-contain"
          />
        </div>
        <h1 className="home-compact-title [overflow-wrap:anywhere] text-2xl font-bold tracking-tight md:text-3xl">{siteName}</h1>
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

    <footer className="home-footer-mini px-4 py-4 text-center text-xs [overflow-wrap:anywhere] surface-muted">
      &copy; {currentYear} {siteName}
    </footer>
  </div>

  return <div className="home-page home-default relative flex min-h-screen flex-col">

    {header}

    <main className="relative z-10 min-w-0 flex-1">
      <div className="home-container mx-auto flex max-w-6xl flex-col">

        <section className="home-hero card">
          <span className="home-badge">
            <span className="home-badge-dot" />
            {t('home.heroBadge')}
          </span>
          <h1 className="home-title">{siteName}</h1>
          <p className="home-tagline">{t('home.heroSubtitle')}</p>
          <p className="home-description">{t('home.heroDescription')}</p>

          <div className="home-actions">
            <Link
              to={isAuthenticated ? dashboardPath : '/login'}
              className="btn btn-primary home-action-primary"
            >
              {isAuthenticated ? t('home.goToDashboard') : t('home.getStarted')}
              <Icon name="arrowRight" className="ml-1.5" strokeWidth={2} />
            </Link>
            {showModelPlazaEntry && <Link
              to="/model-plaza"
              className="btn btn-secondary home-action-secondary"
            >
              <Icon name="grid" className="mr-1.5" />
              {t('nav.modelPlaza')}
            </Link>}
            {!showModelPlazaEntry && docUrl && <a
              href={docUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary home-action-secondary"
            >
              <Icon name="book" className="mr-1.5" />
              {t('home.docs')}
            </a>}
          </div>

          <div className="home-tags">
            <span className="home-tag"><Icon name="swap" className="text-primary-500" />{t('home.tags.subscriptionToApi')}</span>
            <span className="home-tag"><Icon name="shield" className="text-primary-500" />{t('home.tags.stickySession')}</span>
            <span className="home-tag"><Icon name="chart" className="text-primary-500" />{t('home.tags.realtimeBilling')}</span>
          </div>

          <div className="home-stats">
            <div className="home-stat">
              <div className="home-stat-value">{t('home.stats.protocols.value')}</div>
              <div className="home-stat-label">{t('home.stats.protocols.label')}</div>
            </div>
            <div className="home-stat">
              <div className="home-stat-value">{t('home.stats.accounts.value')}</div>
              <div className="home-stat-label">{t('home.stats.accounts.label')}</div>
            </div>
            <div className="home-stat">
              <div className="home-stat-value">{t('home.stats.billing.value')}</div>
              <div className="home-stat-label">{t('home.stats.billing.label')}</div>
            </div>
          </div>
        </section>

        <section className="home-preview" aria-label={t('home.previewLabel')}>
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
                  <span className="code-url">{apiBase}/messages</span>
                </div>
                <div className="code-line line-2">
                  <span className="code-comment"># routing to upstream account pool...</span>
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
        </section>

        <section className="home-section">
          <div className="home-section-head">
            <h2>{t('home.featuresSection.title')}</h2>
            <p>{t('home.featuresSection.subtitle')}</p>
          </div>

          <div className="home-bento">
            <article className="home-bento-card home-bento-wide tone-indigo">
              <span className="home-feature-icon"><Icon name="server" /></span>
              <h3>{t('home.features.unifiedGateway')}</h3>
              <p>{t('home.features.unifiedGatewayDesc')}</p>
              <div className="home-endpoint">
                <span className="home-endpoint-method">POST</span>
                <code>{apiBase}/messages</code>
                <span className="home-endpoint-status">200 OK</span>
              </div>
            </article>

            <article className="home-bento-card tone-emerald">
              <span className="home-feature-icon"><Icon name="swap" /></span>
              <h3>{t('home.features.multiAccount')}</h3>
              <p>{t('home.features.multiAccountDesc')}</p>
            </article>

            <article className="home-bento-card tone-amber">
              <span className="home-feature-icon"><Icon name="chart" /></span>
              <h3>{t('home.features.balanceQuota')}</h3>
              <p>{t('home.features.balanceQuotaDesc')}</p>
            </article>

            <article className="home-bento-card tone-pink">
              <span className="home-feature-icon"><Icon name="ticket" /></span>
              <h3>{t('home.features.subscription')}</h3>
              <p>{t('home.features.subscriptionDesc')}</p>
            </article>

            <article className="home-bento-card tone-cyan">
              <span className="home-feature-icon"><Icon name="signal" /></span>
              <h3>{t('home.features.channelMonitor')}</h3>
              <p>{t('home.features.channelMonitorDesc')}</p>
            </article>

            <article className="home-bento-card tone-rose">
              <span className="home-feature-icon"><Icon name="grid" /></span>
              <h3>{t('home.features.modelPlaza')}</h3>
              <p>{t('home.features.modelPlazaDesc')}</p>
            </article>
          </div>
        </section>

        <section className="home-section">
          <div className="home-section-head">
            <h2>{t('home.providers.title')}</h2>
            <p>{t('home.providers.description')}</p>
          </div>

          <div className="home-providers">
            <div className="home-provider-chip">
              <span className="home-provider-mark bg-linear-to-br from-orange-400 to-orange-500">C</span>
              <span>{t('home.providers.claude')}</span>
              <span className="home-provider-state">{t('home.providers.supported')}</span>
            </div>
            <div className="home-provider-chip">
              <span className="home-provider-mark bg-linear-to-br from-green-500 to-green-600">G</span>
              <span>GPT</span>
              <span className="home-provider-state">{t('home.providers.supported')}</span>
            </div>
            <div className="home-provider-chip">
              <span className="home-provider-mark bg-linear-to-br from-blue-500 to-blue-600">G</span>
              <span>{t('home.providers.gemini')}</span>
              <span className="home-provider-state">{t('home.providers.supported')}</span>
            </div>
            <div className="home-provider-chip">
              <span className="home-provider-mark bg-linear-to-br from-rose-500 to-pink-600">A</span>
              <span>{t('home.providers.antigravity')}</span>
              <span className="home-provider-state">{t('home.providers.supported')}</span>
            </div>
            <div className="home-provider-chip home-provider-chip-muted">
              <span className="home-provider-mark bg-linear-to-br from-gray-500 to-gray-600">+</span>
              <span>{t('home.providers.more')}</span>
              <span className="home-provider-state home-provider-state-soon">{t('home.providers.soon')}</span>
            </div>
          </div>
        </section>

        <section className="home-section">
          <div className="home-section-head">
            <h2>{t('home.steps.title')}</h2>
            <p>{t('home.steps.subtitle')}</p>
          </div>

          <ol className="home-steps">
            <li className="home-step tone-indigo">
              <span className="home-step-number">1</span>
              <h3>{t('home.steps.one.title')}</h3>
              <p>{t('home.steps.one.desc')}</p>
            </li>
            <li className="home-step tone-cyan">
              <span className="home-step-number">2</span>
              <h3>{t('home.steps.two.title')}</h3>
              <p>{t('home.steps.two.desc')}</p>
            </li>
            <li className="home-step tone-pink">
              <span className="home-step-number">3</span>
              <h3>{t('home.steps.three.title')}</h3>
              <p>{t('home.steps.three.desc')}</p>
            </li>
          </ol>
        </section>

        {!isAuthenticated && <section className="home-cta">
          <div className="home-cta-copy">
            <h2>{t('home.cta.title')}</h2>
            <p>{t('home.cta.description')}</p>
          </div>
          <Link
            to={registrationEnabled ? '/register' : '/login'}
            className="btn btn-lg home-cta-button shrink-0 px-5"
          >
            {registrationEnabled ? t('home.cta.button') : t('home.login')}
            <Icon name="arrowRight" className="ml-1.5" strokeWidth={2} />
          </Link>
        </section>}
      </div>
    </main>

    <footer className="home-footer">
      <div className="home-container mx-auto max-w-6xl">
        <div className="home-footer-grid">
          <div className="home-footer-brand">
            <div className="flex items-center gap-2">
              <div className="home-nav-logo flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-inset p-1">
                <img src={siteLogo || '/logo.svg'} alt="" className="h-full w-full object-contain" />
              </div>
              <span className="text-sm font-semibold text-gray-950 dark:text-white">{siteName}</span>
            </div>
            <p className="mt-2 max-w-xs text-[13px] leading-relaxed surface-muted">{siteSubtitle}</p>
            <p className="mt-3 text-xs surface-muted">
              &copy; {currentYear} {siteName}. {t('home.footer.allRightsReserved')}
            </p>
          </div>

          <div className="home-footer-col">
            <h3>{t('home.footer.product')}</h3>
            <Link to={isAuthenticated ? dashboardPath : '/login'}>{isAuthenticated ? t('home.dashboard') : t('home.login')}</Link>
            {showModelPlazaEntry && <Link to="/model-plaza">{t('nav.modelPlaza')}</Link>}
            <Link to="/key-usage">{t('home.footer.keyUsage')}</Link>
          </div>

          <div className="home-footer-col">
            <h3>{t('home.footer.resources')}</h3>
            {docUrl && <a href={docUrl} target="_blank" rel="noopener noreferrer">{t('home.docs')}</a>}
            <a href={githubUrl} target="_blank" rel="noopener noreferrer">GitHub</a>
          </div>
        </div>
      </div>
    </footer>
  </div>
}
