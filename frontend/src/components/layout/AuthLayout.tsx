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
  return <main className="auth-layout relative flex min-h-screen flex-col">
    <header className="auth-topbar relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-4 py-4 sm:px-6">
      <Link to="/home" className="inline-flex items-center gap-2 rounded-lg px-1 py-1 text-sm font-semibold text-gray-950 transition-opacity hover:opacity-80 dark:text-white">
        <span className="auth-logo flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-inset p-1">
          <img src={logo || '/logo.svg'} alt="" className="h-full w-full object-contain" />
        </span>
        <span className="max-w-[14rem] truncate">{siteName}</span>
      </Link>
      <div className="flex items-center gap-1.5">
        <Link to="/home" className="hidden h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium surface-muted transition-colors hover:surface-hover hover:text-gray-900 sm:inline-flex dark:hover:text-white">
          <Icon name="arrowLeft" />{t('errors.backToHome')}
        </Link>
        <LocaleButton />
        <ThemeToggle />
      </div>
    </header>
    <div className="relative z-10 mx-auto flex w-full max-w-[480px] flex-1 flex-col justify-center px-4 py-8 sm:px-6">
      <div className="mb-6">
        <h1 id="auth-title" className={cx('font-semibold tracking-tight text-gray-950 dark:text-white', spacious ? 'text-2xl sm:text-3xl' : 'text-2xl')}>{title}</h1>
        {subtitle && <p className={spacious ? 'mt-2 text-sm leading-relaxed surface-muted' : 'mt-1.5 text-sm leading-relaxed surface-muted'}>{subtitle}</p>}
        {settings && <p className="mt-1 text-xs surface-muted">{settings.site_subtitle || 'Subscription to API Conversion Platform'}</p>}
      </div>
      {children}
      {footer && <div className="mt-6 text-center text-[13px] surface-muted">{footer}</div>}
      <p className="mt-8 text-center text-xs surface-muted">
        © {new Date().getFullYear()} {siteName}. {t('home.footer.allRightsReserved')}
      </p>
    </div>
  </main>
}
