import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { sanitizeUrl } from '@/utils/url'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { Link as RouterLink } from 'react-router-dom'
import { LocaleButton } from '@/features/public/components/LocaleButton'
import { Icon } from '@/components/common/Icon'

export default function PlazaNavBar(props: any) {
  const { t } = useTranslation()
  const settings = useAppStore(state => state.cachedPublicSettings)
  const storeSiteName = useAppStore(state => state.siteName)
  const isAuthenticated = useAuthStore(state => state.isAuthenticated)
  const isAdmin = useAuthStore(state => state.isAdmin)
  const siteName = settings?.site_name || storeSiteName || 'Sub2API Plus'
  const siteLogo = sanitizeUrl(settings?.site_logo || '', { allowRelative: true, allowDataUrl: true })
  const backTarget = isAdmin ? '/admin/dashboard' : '/dashboard'
  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains('dark'))

  function toggleTheme() {
    const next = !isDark
    setIsDark(next)
    document.documentElement.classList.toggle('dark', next)
    localStorage.setItem('theme', next ? 'dark' : 'light')
  }

  return (
    <header className={cls("card plaza-nav sticky top-[var(--shell-inset-top)] z-30", props.className)}>
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2 sm:px-4">
        <RouterLink className="flex min-w-0 items-center gap-2" to="/home">
          {settings ? <>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-inset bg-linear-to-br from-primary-500/[0.12] to-transparent p-1">
              <img className="h-full w-full object-contain" src={siteLogo || '/logo.svg'} alt="Logo" />
            </span>
            <span className="truncate text-[15px] font-semibold text-gray-950 dark:text-white">{siteName}</span>
          </> : <>
            <span className="h-8 w-8 shrink-0 animate-pulse rounded-lg surface-inset" aria-hidden="true"></span>
            <span className="h-4 w-24 animate-pulse rounded-md surface-inset" aria-hidden="true"></span>
          </>}
        </RouterLink>
        <div className="flex shrink-0 items-center gap-1.5">
          <LocaleButton />
          <button className="theme-toggle flex h-8 w-8 items-center justify-center rounded-lg surface-control transition-colors"
            type="button"
            title={isDark ? t('home.switchToLight') : t('home.switchToDark')}
            aria-label={isDark ? t('home.switchToLight') : t('home.switchToDark')}
            onClick={toggleTheme}>{isDark ? <Icon name="sun" size="sm" /> : <Icon name="moon" size="sm" />}</button>
          {isAuthenticated ? <RouterLink className="btn btn-primary shrink-0" to={backTarget}>{t('modelPlaza.nav.backToDashboard')}</RouterLink> : <RouterLink className="btn btn-primary shrink-0" to="/login?redirect=%2Fmodel-plaza">{t('modelPlaza.nav.login')}</RouterLink>}
        </div>
      </div>
    </header>
  )
}
