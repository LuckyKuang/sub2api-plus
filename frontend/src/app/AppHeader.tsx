import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { useUiChrome } from '@/stores/uiChrome'
import { AnnouncementBell } from '@/components/common/AnnouncementBell'
import { SubscriptionProgressMini } from '@/components/common/SubscriptionProgressMini'
import { ThemeToggle } from '@/components/common/ThemeToggle'
import { Icon } from '@/components/common/Icon'
import { useUserView } from '@/hooks/useUserView'
import { usePortalArea } from '@/hooks/usePortalArea'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { usePageMeta } from '@/router/pageMeta'
import { LocaleButton } from '@/features/public/components/LocaleButton'
import { useSignal } from '@/lib/useSignal'
import { adminSupportContext } from '@/utils/adminSupportContext'
import { supportPathForPersonalPath } from '@/utils/adminSupport'
import { FeatureFlags, resolveFeatureFlag } from '@/utils/featureFlags'
import { sanitizeUrl } from '@/utils/url'
import { replayOnboarding } from './Onboarding'

function money(amount: number) {
  return Number.isFinite(amount) ? '$' + amount.toFixed(2) : '$0.00'
}

function Balance({ available, frozen, compact }: { available: number; frozen: number; compact: boolean }) {
  const { t } = useTranslation()
  const frozenLabel = t('common.frozenBalance') + ' ' + money(frozen)
  if (compact) return <div className="border-b border-[var(--surface-edge)] px-3 py-2">
    <div className="text-xs surface-muted">{t('common.balance')}</div>
    <div className="tabular-nums text-[13px] font-semibold text-primary-600 dark:text-primary-400">{money(available)}</div>
    {frozen > 0 && <div className="mt-0.5 tabular-nums text-xs text-amber-600 dark:text-amber-300">{frozenLabel}</div>}
  </div>
  return <div className="group relative hidden items-center gap-1.5 rounded-lg border border-[var(--surface-edge)] bg-primary-50/[0.15] px-2.5 py-1 dark:bg-primary-900/20 sm:flex">
    <svg className="h-4 w-4 text-primary-600 dark:text-primary-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 18.75a60.07 60.07 0 0115.797 2.101c.727.198 1.453-.342 1.453-1.096V18.75M3.75 4.5v.75A.75.75 0 013 6h-.75m0 0v-.375c0-.621.504-1.125 1.125-1.125H20.25M2.25 6v9m18-10.5v.75c0 .414.336.75.75.75h.75m-1.5-1.5h.375c.621 0 1.125.504 1.125 1.125v9.75c0 .621-.504 1.125-1.125 1.125h-.375m1.5-1.5H21a.75.75 0 00-.75.75v.75m0 0H3.75m0 0h-.375a1.125 1.125 0 01-1.125-1.125V15m1.5 1.5v-.75A.75.75 0 003 15h-.75M15 10.5a3 3 0 11-6 0 3 3 0 016 0zm3 0h.008v.008H18V10.5zm-12 0h.008v.008H6V10.5z" />
    </svg>
    <span className="tabular-nums text-[13px] font-semibold text-primary-700 dark:text-primary-300">{money(available)}</span>
    {frozen > 0 && <span className="rounded-md bg-amber-100/[0.15] px-1.5 py-0.5 tabular-nums text-xs font-medium text-amber-700 dark:bg-amber-900/40 dark:text-amber-200">{frozenLabel}</span>}
    <div className="pointer-events-none absolute right-0 top-full mt-2 hidden w-56 rounded-xl border border-[var(--surface-edge)] p-2.5 text-xs shadow-lg group-hover:block surface-panel">
      <div className="flex items-center justify-between">
        <span className="surface-muted">{t('common.availableBalance')}</span>
        <span className="tabular-nums font-medium text-gray-900 dark:text-white">{money(available)}</span>
      </div>
      <div className="mt-2 flex items-center justify-between">
        <span className="surface-muted">{t('common.frozenBalance')}</span>
        <span className="tabular-nums font-medium text-amber-700 dark:text-amber-200">{money(frozen)}</span>
      </div>
      <div className="mt-2 border-t border-[var(--surface-edge)] pt-2">
        <div className="flex items-center justify-between">
          <span className="surface-muted">{t('common.totalBalance')}</span>
          <span className="tabular-nums font-semibold text-gray-900 dark:text-white">{money(available + frozen)}</span>
        </div>
      </div>
    </div>
  </div>
}

export function AppHeader() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const area = usePortalArea()
  const personal = area === 'user'
  const { user } = useUserView()
  const support = useSignal(adminSupportContext)
  const isAdmin = useAuthStore(state => state.isAdmin)
  const simple = useAuthStore(state => state.isSimpleMode)
  const settings = useAppStore(state => state.cachedPublicSettings)
  const sidebarCollapsed = useAppStore(state => state.sidebarCollapsed)
  const mobileOpen = useAppStore(state => state.mobileOpen)
  const isDesktop = useMediaQuery('(min-width: 1024px)')
  const { title: pageTitle, description: pageDescription } = usePageMeta()
  const railAvailable = useUiChrome(state => state.railAvailable)
  const railOpen = useUiChrome(state => state.railOpen)
  const toggleRail = useUiChrome(state => state.toggleRail)
  const header = useRef<HTMLElement>(null)
  const mobileTrigger = useRef<HTMLButtonElement>(null)
  const wasMobileOpen = useRef(false)
  useLayoutEffect(() => {
    // The content becomes focusable only after the sidebar and its inert sibling commit.
    if (wasMobileOpen.current && !mobileOpen) mobileTrigger.current?.focus({ preventScroll: true })
    wasMobileOpen.current = mobileOpen
  }, [mobileOpen])
  const menu = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [compact, setCompact] = useState(false)
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  useLayoutEffect(() => {
    const element = header.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setCompact(entry.contentRect.width < 1000))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!open) return
    const outside = (event: MouseEvent) => {
      if (!menu.current?.contains(event.target as Node)) close()
    }
    document.addEventListener('click', outside)
    return () => document.removeEventListener('click', outside)
  }, [open])
  useEffect(close, [user?.id, area])

  const docs = sanitizeUrl(settings?.doc_url || '')
  const name = user?.username || user?.email?.split('@')[0] || ''
  const avatar = user?.avatar_url?.trim()
  const balance = user && personal && <Balance compact={compact} available={Number(user.balance || 0)} frozen={Number(user.frozen_balance || 0)} />
  const subscription = user && personal && resolveFeatureFlag(settings, FeatureFlags.subscription) && <SubscriptionProgressMini inline={compact} />
  const navClass = 'items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-medium transition-colors hover:surface-hover hover:text-gray-900 dark:hover:text-white surface-muted'
  const links = <>
    {docs && <a className={compact ? 'dropdown-item' : 'hidden sm:flex ' + navClass} href={docs} target="_blank" rel="noopener noreferrer" onClick={close}>
      <Icon name="book" /><span className={compact ? undefined : 'hidden sm:inline'}>{t('nav.docs')}</span>
    </a>}
    {user && resolveFeatureFlag(settings, FeatureFlags.modelPlaza) && <Link to="/model-plaza?embedded=1" onClick={close}
      title={compact ? undefined : t('nav.modelPlaza')} aria-label={t('nav.modelPlaza')} className={compact ? 'dropdown-item' : 'flex ' + navClass}>
      <Icon name="grid" /><span className={compact ? undefined : 'hidden sm:inline'}>{t('nav.modelPlaza')}</span>
    </Link>}
  </>
  const userPath = (path: string) => support ? supportPathForPersonalPath(support.userId, path) || path : path
  const logout = async () => {
    close()
    try { await useAuthStore.getState().logout() } finally { await navigate('/login') }
  }
  const toggleNav = () => {
    if (isDesktop) useAppStore.getState().toggleSidebar()
    else useAppStore.getState().toggleMobileSidebar()
  }
  const navExpanded = isDesktop ? !sidebarCollapsed : mobileOpen

  return <header ref={header} className="app-header shell-surface">
    <div className="app-header-inner">
      <div className="app-header-heading">
        <button ref={mobileTrigger} type="button" className="app-header-menu btn-ghost btn-icon surface-control" aria-label={t('common.toggleMenu')} aria-controls="app-navigation"
          aria-expanded={navExpanded} onClick={toggleNav}><Icon name="menu" size="md" /></button>
        <div className="app-header-title-block">
          <h1 className="app-header-title">{pageTitle}</h1>
          {pageDescription && <p className="app-header-desc">{pageDescription}</p>}
        </div>
      </div>
      <div className="app-header-actions">
        {railAvailable && <button type="button" className="btn-ghost btn-icon surface-control app-header-rail-toggle"
          aria-label={railOpen ? t('commandPalette.collapseRail') : t('commandPalette.expandRail')}
          title={railOpen ? t('commandPalette.collapseRail') : t('commandPalette.expandRail')}
          aria-pressed={railOpen} onClick={toggleRail}>
          <Icon name={railOpen ? 'chevronDoubleRight' : 'chevronDoubleLeft'} size="md" />
        </button>}
        {user && personal && <AnnouncementBell key={user.id} />}
        {!compact && <>{links}<LocaleButton /></>}
        <ThemeToggle />
        {!compact && <>{subscription}{balance}</>}
        {user && <div ref={menu} className="relative" onKeyDown={event => {
          if (event.key === 'Escape' && !event.defaultPrevented) { event.stopPropagation(); close(); trigger.current?.focus() }
        }}>
          <button ref={trigger} type="button" className="flex items-center gap-1.5 rounded-lg p-1 transition-colors hover:surface-hover surface-control"
            aria-label={t('common.userMenu')} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(value => !value)}>
            <div className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-md bg-linear-to-br from-primary-500 to-primary-600 text-xs font-medium text-white shadow-sm">
              {avatar ? <img src={avatar} alt="" className="h-full w-full object-cover" /> : <span>{name.slice(0, 2).toUpperCase()}</span>}
            </div>
            {!compact && <><div className="max-w-32 text-left">
              <div className="truncate text-[13px] font-medium leading-tight text-gray-900 dark:text-white">{name}</div>
              <div className="text-[11px] leading-tight surface-muted">{t('admin.users.roles.' + user.role)}</div>
            </div><Icon name="chevronDown" className="text-gray-400" /></>}
          </button>
          {open && <div className="dropdown header-user-dropdown">
            <div className="border-b border-[var(--surface-edge)] px-3 py-2">
              <div className="text-[13px] font-medium text-gray-900 dark:text-white">{name}</div>
              <div className="text-xs surface-muted">{user.email}</div>
            </div>
            {compact && balance}
            <div className="py-1">
              {compact && <>{links}<div className="flex flex-col items-start gap-2 px-3 py-1.5"><LocaleButton />{subscription}</div></>}
              {personal && <>
                <Link className="dropdown-item" to={userPath('/profile')} onClick={close}><Icon name="user" />{t('nav.profile')}</Link>
                <Link className="dropdown-item" to={userPath('/keys')} onClick={close}><Icon name="key" />{t('nav.apiKeys')}</Link>
              </>}
              {isAdmin && !personal && <a href="https://github.com/luckykuang/sub2api-plus" target="_blank" rel="noopener noreferrer" onClick={close} className="dropdown-item">
                <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 24 24"><path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.477 2 12c0 4.42 2.865 8.17 6.839 9.49.5.092.682-.217.682-.482 0-.237-.008-.866-.013-1.7-2.782.604-3.369-1.34-3.369-1.34-.454-1.156-1.11-1.464-1.11-1.464-.908-.62.069-.608.069-.608 1.003.07 1.531 1.03 1.531 1.03.892 1.529 2.341 1.087 2.91.831.092-.646.35-1.086.636-1.336-2.22-.253-4.555-1.11-4.555-4.943 0-1.091.39-1.984 1.029-2.683-.103-.253-.446-1.27.098-2.647 0 0 .84-.269 2.75 1.025A9.578 9.578 0 0112 6.836c.85.004 1.705.114 2.504.336 1.909-1.294 2.747-1.025 2.747-1.025.546 1.377.203 2.394.1 2.647.64.699 1.028 1.592 1.028 2.683 0 3.842-2.339 4.687-4.566 4.935.359.309.678.919.678 1.852 0 1.336-.012 2.415-.012 2.743 0 .267.18.578.688.48C19.138 20.167 22 16.418 22 12c0-5.523-4.477-10-10-10z" /></svg>
                {t('nav.github')}
              </a>}
            </div>
            {settings?.contact_info && <div className="border-t border-[var(--surface-edge)] px-4 py-2.5">
              <div className="flex items-center gap-2 text-xs surface-muted">
                <svg className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M20.25 8.511c.884.284 1.5 1.128 1.5 2.097v4.286c0 1.136-.847 2.1-1.98 2.193-.34.027-.68.052-1.02.072v3.091l-3-3c-1.354 0-2.694-.055-4.02-.163a2.115 2.115 0 01-.825-.242m9.345-8.334a2.126 2.126 0 00-.476-.095 48.64 48.64 0 00-8.048 0c-1.131.094-1.976 1.057-1.976 2.192v4.286c0 .837.46 1.58 1.155 1.951m9.345-8.334V6.637c0-1.621-1.152-3.026-2.76-3.235A48.455 48.455 0 0011.25 3c-2.115 0-4.198.137-6.24.402-1.608.209-2.76 1.614-2.76 3.235v6.226c0 1.621 1.152 3.026 2.76 3.235.577.075 1.157.14 1.74.194V21l4.155-4.155" />
                </svg>
                <span>{t('common.contactSupport')}:</span><span className="font-medium surface-muted">{settings.contact_info}</span>
              </div>
            </div>}
            {isAdmin && !simple && !support && <div className="border-t border-[var(--surface-edge)] py-1">
              <button type="button" onClick={() => { close(); replayOnboarding() }} className="dropdown-item w-full surface-control">
                <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2a10 10 0 100 20 10 10 0 000-20zm0 14a1 1 0 110 2 1 1 0 010-2zm1.07-7.75c0-.6-.49-1.25-1.32-1.25-.7 0-1.22.4-1.43 1.02a1 1 0 11-1.9-.62A3.41 3.41 0 0111.8 5c2.02 0 3.25 1.4 3.25 2.9 0 2-1.83 2.55-2.43 3.12-.43.4-.47.75-.47 1.23a1 1 0 01-2 0c0-1 .16-1.82 1.1-2.7.69-.64 1.82-1.05 1.82-2.06z" /></svg>
                {t('onboarding.restartTour')}
              </button>
            </div>}
            <div className="border-t border-[var(--surface-edge)] py-1">
              <button type="button" onClick={() => void logout()} className="dropdown-item w-full text-red-600 hover:bg-red-50/25 dark:text-red-400 dark:hover:bg-red-900/20 surface-control">
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15M12 9l-3 3m0 0l3 3m-3-3h12.75" />
                </svg>
                {t('nav.logout')}
              </button>
            </div>
          </div>}
        </div>}
      </div>
    </div>
  </header>
}
