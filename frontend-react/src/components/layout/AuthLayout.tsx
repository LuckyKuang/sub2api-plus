import { type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ThemeToggle } from '@/components/common/ThemeToggle'
import { LocaleButton } from '@/features/public/components/LocaleButton'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/stores/app'
import { sanitizeUrl } from '@/utils/url'
import { cx } from '@/components/common/primitives'

export function AuthLayout({ title, subtitle, children, footer, spacious }: { spacious?: boolean; title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  const { t } = useTranslation()
  const settings = useAppStore(state => state.cachedPublicSettings)
  const siteName = useAppStore(state => state.siteName) || 'Sub2API Plus'
  const siteLogo = useAppStore(state => state.siteLogo)
  const logo = sanitizeUrl(siteLogo || settings?.site_logo || '', { allowRelative: true, allowDataUrl: true })
  return <main className="auth-layout relative flex min-h-screen flex-col p-[var(--shell-gutter)]">
    <header className="shell-surface relative z-10 mx-auto flex w-full max-w-5xl items-center justify-between gap-2 px-3 py-1.5 sm:px-4">
      <Link to="/home" className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-gray-700 transition-colors hover:surface-hover hover:text-gray-900 dark:text-dark-200 dark:hover:text-white">
        <Icon name="arrowLeft" />{t('errors.backToHome')}
      </Link>
      <div className="flex items-center gap-1.5"><LocaleButton /><ThemeToggle /></div>
    </header>
    <div className="relative z-10 m-auto flex w-full max-w-md flex-col gap-3.5 py-4">
      <section className="card auth-card p-4 sm:p-6" aria-labelledby="auth-title">
        {settings && <div className="auth-brand mb-4 flex flex-col items-center border-b border-[var(--surface-edge)] pb-4 text-center">
          <div className="surface-inset mb-2.5 inline-flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl border border-[var(--surface-edge)] p-1 shadow-sm">
            <img src={logo || '/logo.svg'} alt="" className="h-full w-full object-contain" />
          </div>
          <h1 className="break-words text-lg font-semibold tracking-tight text-gray-900 dark:text-white">{siteName}</h1>
          <p className="mt-0.5 text-xs surface-muted">{settings.site_subtitle || 'Subscription to API Conversion Platform'}</p>
        </div>}
        <div className={spacious ? 'text-center [&:not(:last-child)]:mb-6' : 'mb-4 text-center'}>
          <h2 id="auth-title" className={cx('font-bold text-gray-900 dark:text-white', spacious ? 'text-2xl' : 'text-xl')}>{title}</h2>
          {subtitle && <p className={spacious ? "mt-2 text-sm surface-muted" : "mt-1 text-[13px] surface-muted"}>{subtitle}</p>}
        </div>
        {children}
        {footer && <div className="mt-4 border-t border-[var(--surface-edge)] pt-3.5 text-center text-[13px] surface-muted">{footer}</div>}
      </section>
      <footer className="text-center text-xs surface-muted">
        <span className="shell-surface inline-block px-2.5 py-1">{' '}© {new Date().getFullYear()} {siteName}. {t('home.footer.allRightsReserved')}</span>
      </footer>
    </div>
  </main>
}
