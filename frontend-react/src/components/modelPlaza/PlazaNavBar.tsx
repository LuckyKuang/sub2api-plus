/* eslint-disable @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/modelPlaza/PlazaNavBar.vue
import { useSetup, ref, computed, useI18n, cls } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { sanitizeUrl } from '@/utils/url'
import { useAppStore } from '@/lib/vueCompatServices'
import { useAuthStore } from '@/lib/vueCompatServices'
import { Link as RouterLink } from 'react-router-dom'
import { LocaleButton } from '@/features/public/components/LocaleButton'
import { Icon } from '@/components/common/Icon'

export default function PlazaNavBar(props: any) {
  const $s = useSetup(function useSetupState(_props: any) {


    const { t } = useI18n()
    const appStore = useAppStore()
    const authStore = useAuthStore()

    const settings = computed(() => appStore.cachedPublicSettings)
    const siteName = computed(() => settings.value?.site_name || appStore.siteName || 'Sub2API Plus')
    const siteLogo = computed(() =>
      sanitizeUrl(settings.value?.site_logo || '', { allowRelative: true, allowDataUrl: true })
    )
    const isAuthenticated = computed(() => authStore.isAuthenticated)
    const backTarget = computed(() => (authStore.isAdmin ? '/admin/dashboard' : '/dashboard'))
    const isDark = ref(document.documentElement.classList.contains('dark'))

    function toggleTheme() {
      isDark.value = !isDark.value
      document.documentElement.classList.toggle('dark', isDark.value)
      localStorage.setItem('theme', isDark.value ? 'dark' : 'light')
    }

    return { t, toggleTheme, siteLogo, siteName, settings, isDark, backTarget, isAuthenticated }
  }, props)
  const { t, toggleTheme, siteLogo, siteName, settings, isDark, backTarget, isAuthenticated } = $s
  return (
    <>
      <header className={cls("shell-surface sticky top-[var(--shell-inset-top)] z-30", props.className)}>
              <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2 sm:px-4">
                <RouterLink className="flex min-w-0 items-center gap-2" to="/home">
                  {settings.value ? <Fragment><span className="flex h-8 w-8 flex-shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-inset p-1">
                        <img className="h-full w-full object-contain" src={siteLogo.value || '/logo.svg'} alt="Logo" />
                      </span><span className="truncate text-[15px] font-semibold text-gray-950 dark:text-white">{siteName.value}</span></Fragment> : <Fragment><span className="h-8 w-8 flex-shrink-0 animate-pulse rounded-lg surface-inset" aria-hidden="true"></span><span className="h-4 w-24 animate-pulse rounded surface-inset" aria-hidden="true"></span></Fragment>}
                </RouterLink>
                <div className="flex shrink-0 items-center gap-1.5">
                  <LocaleButton />
                  <button className="theme-toggle flex h-8 w-8 items-center justify-center rounded-lg surface-control transition-colors"
                    type="button"
                    title={isDark.value ? t('home.switchToLight') : t('home.switchToDark')}
                    aria-label={isDark.value ? t('home.switchToLight') : t('home.switchToDark')}
                    onClick={toggleTheme}>{isDark.value ? <Icon name="sun" size="sm" /> : <Icon name="moon" size="sm" />}</button>
                  {isAuthenticated.value ? <RouterLink className="btn btn-primary shrink-0" to={backTarget.value}>{t('modelPlaza.nav.backToDashboard')}</RouterLink> : <RouterLink className="btn btn-primary shrink-0" to="/login?redirect=%2Fmodel-plaza">{t('modelPlaza.nav.login')}</RouterLink>}
                </div>
              </div>
            </header>
    </>
  )
}
