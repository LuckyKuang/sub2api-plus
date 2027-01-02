import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Icon, RechargeSubscriptionIcon } from '@/components/common/Icon'
import { VersionBadge } from '@/components/common/VersionBadge'
import { useFocusStack } from '@/components/common/overlay'
import { AdminSupportUserSelector } from '@/components/layout/AdminSupportUserSelector'
import { useSidebarNav, type NavItem, type NavSection } from '@/components/layout/useSidebarNav'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useAppStore } from '@/stores/app'
import { advanceOnboarding } from '@/stores/onboarding'
import { prefetchRoute } from '@/app/prefetch'
import { beginSupportTransition, endSupportTransition, setAdminSupportContext } from '@/utils/adminSupportContext'
import { ADMIN_PORTAL_HOME, USER_PORTAL_HOME } from '@/utils/portalArea'
import { sanitizeSvg } from '@/utils/sanitize'
import { sanitizeUrl } from '@/utils/url'

type NavIconName = Parameters<typeof Icon>[0]['name'] | 'rechargeSubscription'

function NavIcon({ name, small = false }: { name: NavIconName; small?: boolean }): ReactNode {
  if (name === 'rechargeSubscription') return <RechargeSubscriptionIcon className={(small ? 'h-4 w-4' : 'h-5 w-5') + ' shrink-0'} />
  return <Icon name={name as Parameters<typeof Icon>[0]['name']} size={small ? 'sm' : 'md'} className="shrink-0" />
}

const sectionTitleClass = (collapsed: boolean) => 'sidebar-section-title' + (collapsed ? ' sidebar-section-title-collapsed' : '')
const hidden = (collapsed: boolean) => collapsed ? 'true' : 'false'

export function AppSidebar() {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const isDesktop = useMediaQuery('(min-width: 1024px)')
  const sidebarCollapsedState = useAppStore(state => state.sidebarCollapsed)
  const mobileOpen = useAppStore(state => state.mobileOpen)
  const siteName = useAppStore(state => state.siteName)
  const siteLogoRaw = useAppStore(state => state.siteLogo)
  const settingsLoaded = useAppStore(state => state.publicSettingsLoaded)
  const { isAdmin, isAdminUserPortal, userNavSections, adminNavSections, homePath } = useSidebarNav()
  const siteLogo = sanitizeUrl(siteLogoRaw || '', { allowRelative: true, allowDataUrl: true })

  const sidebarCollapsed = isDesktop && sidebarCollapsedState
  const mobileVisible = !isDesktop && mobileOpen
  const sidebarRef = useRef<HTMLElement>(null)
  const navRef = useRef<HTMLElement>(null)
  const [groupOverrides, setGroupOverrides] = useState<Record<string, boolean>>({})

  const closeMobile = () => useAppStore.getState().setMobileOpen(false)
  useFocusStack({ open: mobileVisible, panelRef: sidebarRef, onClose: closeMobile, makeInert: false })
  useEffect(() => { if (isDesktop) closeMobile() }, [isDesktop])
  useEffect(() => { closeMobile() }, [pathname])

  // Sidebar scroll position survives the layout re-mounting between routes.
  useLayoutEffect(() => {
    const top = useAppStore.getState().sidebarScrollTop
    const nav = navRef.current
    if (top > 0 && nav) nav.scrollTop = top
    return () => { if (nav) useAppStore.getState().setSidebarScrollTop(nav.scrollTop) }
  }, [])

  const isActive = (path: string) => pathname === path || pathname.startsWith(path + '/')
  const isGroupActive = (item: NavItem) => !!item.children?.some(child => pathname === child.path)
  const isGroupExpanded = (item: NavItem) => groupOverrides[item.path] ?? isGroupActive(item)

  // Collapsed: expand the sidebar and force the group open. expandOnly parents
  // only toggle; others navigate to their path and stay expanded.
  const handleGroupClick = (item: NavItem) => {
    if (sidebarCollapsed) {
      useAppStore.getState().toggleSidebar()
      setGroupOverrides(current => ({ ...current, [item.path]: true }))
      return
    }
    if (item.expandOnly) {
      setGroupOverrides(current => ({ ...current, [item.path]: !isGroupExpanded(item) }))
      return
    }
    if (pathname !== item.path) void navigate(item.path)
    setGroupOverrides(current => ({ ...current, [item.path]: true }))
  }

  const handleMenuItemClick = (itemPath: string) => {
    if (mobileOpen) closeMobile()
    const selector = ({ '/admin/groups': '#sidebar-group-manage', '/admin/accounts': '#sidebar-channel-manage', '/keys': '[data-tour="sidebar-my-keys"]' } as Record<string, string>)[itemPath]
    if (selector) advanceOnboarding(selector)
  }

  // The console entry always starts from the administrator's own dashboard, even
  // after a previous assistance session. Clearing the target here also drops any
  // stale context that could redirect the personal route back to another account.
  const enterUserPortal = () => {
    closeMobile()
    setAdminSupportContext(null)
    void navigate(USER_PORTAL_HOME)
  }
  const exitToAdmin = async () => {
    closeMobile()
    beginSupportTransition()
    try { await navigate(ADMIN_PORTAL_HOME) } finally { endSupportTransition() }
  }

  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains('dark'))
  useEffect(() => {
    const observer = new MutationObserver(() => setIsDark(document.documentElement.classList.contains('dark')))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])
  const toggleTheme = () => {
    const next = !document.documentElement.classList.contains('dark')
    document.documentElement.classList.toggle('dark', next)
    localStorage.setItem('theme', next ? 'dark' : 'light')
    setIsDark(next)
  }

  const labelClass = 'sidebar-label' + (sidebarCollapsed ? ' sidebar-label-collapsed' : '')
  const linkCollapsed = sidebarCollapsed ? ' sidebar-link-collapsed' : ''
  const adminIds: Record<string, string> = { '/admin/accounts': 'sidebar-channel-manage', '/admin/groups': 'sidebar-group-manage', '/admin/redeem': 'sidebar-wallet' }

  const sectionTitle = (section: NavSection, count: number) => count > 1 && <div className={sectionTitleClass(sidebarCollapsed)}>
    <span className={'sidebar-section-title-text' + (sidebarCollapsed ? ' sidebar-section-title-text-collapsed' : '')} aria-hidden={hidden(sidebarCollapsed)}>{section.title}</span>
  </div>
  const leafIcon = (item: NavItem) => item.iconSvg
    ? <span className="h-5 w-5 shrink-0 sidebar-svg-icon" dangerouslySetInnerHTML={{ __html: sanitizeSvg(item.iconSvg) }} />
    : item.icon ? <NavIcon name={item.icon as NavIconName} /> : null

  const renderGroup = (item: NavItem) => {
    const expanded = isGroupExpanded(item)
    return <Fragment key={item.path}>
      <button type="button" className={'sidebar-link mb-0.5 w-full surface-control' + (isGroupActive(item) && !expanded ? ' sidebar-link-active' : '') + linkCollapsed}
        aria-expanded={!sidebarCollapsed && expanded} aria-label={item.label} title={sidebarCollapsed ? item.label : undefined} onClick={() => handleGroupClick(item)}>
        {item.icon && <NavIcon name={item.icon as NavIconName} />}
        <span className={labelClass + ' sidebar-label-flex'} aria-hidden={hidden(sidebarCollapsed)}>
          <span className="min-w-0 truncate">{item.label}</span>
          <svg className={'h-4 w-4 shrink-0 transition-transform duration-200' + (expanded ? ' rotate-180' : '')} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
          </svg>
        </span>
      </button>
      {!sidebarCollapsed && expanded && <div className="sidebar-subnav mb-1 mt-0.5 ml-3.5 border-l border-[var(--surface-edge)] pl-1.5">
        {item.children!.map(child => <Link key={child.path} to={child.path} className={'sidebar-link mb-0.5 last:mb-0' + (pathname === child.path ? ' sidebar-link-active' : '')}
          onClick={() => handleMenuItemClick(child.path)}>
          {child.icon && <NavIcon name={child.icon as NavIconName} small />}
          <span>{child.label}</span>
        </Link>)}
      </div>}
    </Fragment>
  }

  const renderLeaf = (item: NavItem, admin: boolean) => <Link key={item.path} to={item.path}
    id={admin ? adminIds[item.path] : undefined}
    data-tour={!admin && item.path === '/keys' ? 'sidebar-my-keys' : undefined}
    className={'sidebar-link mb-0.5 last:mb-0' + (isActive(item.path) ? ' sidebar-link-active' : '') + linkCollapsed}
    aria-label={item.label} aria-current={isActive(item.path) ? 'page' : undefined} title={sidebarCollapsed ? item.label : undefined}
    onMouseEnter={() => prefetchRoute(item.path)} onFocus={() => prefetchRoute(item.path)}
    onClick={() => handleMenuItemClick(item.path)}>
    {leafIcon(item)}
    <span className={labelClass} aria-hidden={hidden(sidebarCollapsed)}>{item.label}</span>
  </Link>

  const footerButtonClass = 'sidebar-link mb-0.5 w-full surface-control' + linkCollapsed
  const collapseTitle = sidebarCollapsed ? t('nav.expand') : t('nav.collapse')

  return <>
    <aside id="app-navigation" ref={sidebarRef} className={'sidebar' + (sidebarCollapsed ? ' sidebar-collapsed' : '') + (mobileVisible ? ' sidebar-mobile-open' : '')}
      inert={!isDesktop && !mobileVisible ? true : undefined} aria-hidden={!isDesktop && !mobileVisible ? true : undefined}
      role={mobileVisible ? 'dialog' : 'complementary'} aria-modal={mobileVisible ? true : undefined} aria-label={t('common.toggleMenu')} tabIndex={-1}>
      {/* Brand card: first grid row next to the top bar on desktop; top of the
          mobile drawer, which closes through the backdrop, Escape or navigation. */}
      <div className={'sidebar-header shell-surface' + (sidebarCollapsed ? ' sidebar-header-collapsed' : '')}>
        <Link to={homePath} className="sidebar-logo flex h-9 w-9 items-center justify-center transition-opacity hover:opacity-80"
          onClick={() => handleMenuItemClick(homePath)}>
          {settingsLoaded && <img src={siteLogo || '/logo.svg'} alt="Logo" className="h-full w-full object-contain" />}
        </Link>
        <div className={'sidebar-brand' + (sidebarCollapsed ? ' sidebar-brand-collapsed' : '')} aria-hidden={hidden(sidebarCollapsed)} inert={sidebarCollapsed ? true : undefined}>
          <Link to={homePath} className="sidebar-brand-title text-base font-bold leading-tight text-gray-900 transition-colors hover:text-primary-600 dark:text-white dark:hover:text-primary-400"
            onClick={() => handleMenuItemClick(homePath)}>
            {siteName}
          </Link>
          {isAdmin && <VersionBadge />}
        </div>
      </div>

      <div className="sidebar-panel shell-surface">
        <nav ref={navRef} aria-label={t('common.navigation')} className="sidebar-nav scrollbar-hide">
          {isAdmin
            // Admin console: management menu only
            ? adminNavSections.map(section => <div key={section.key} className="sidebar-section">
              {sectionTitle(section, adminNavSections.length)}
              {section.items.map(item => item.children?.length ? renderGroup(item) : renderLeaf(item, true))}
            </div>)
            // Personal / assistance view (also used by administrators in the user portal)
            : <>
              {isAdminUserPortal && <div className="mb-2.5 px-0.5"><AdminSupportUserSelector collapsed={sidebarCollapsed} /></div>}
              {userNavSections.map(section => <div key={section.key} className="sidebar-section">
                {sectionTitle(section, userNavSections.length)}
                {section.items.map(item => renderLeaf(item, false))}
              </div>)}
            </>}
        </nav>

        <div className="sidebar-footer mt-auto border-t border-[var(--surface-edge)] p-2">
          {/* The portal switch sits directly above the theme toggle. */}
          {isAdmin
            ? <button id="sidebar-user-portal" type="button" onClick={enterUserPortal} className={footerButtonClass}
              title={sidebarCollapsed ? t('nav.userPortal') : undefined} aria-label={t('nav.userPortal')}>
              <Icon name="user" size="md" className="shrink-0" />
              <span className={labelClass} aria-hidden={hidden(sidebarCollapsed)}>{t('nav.userPortal')}</span>
            </button>
            : isAdminUserPortal && <button id="sidebar-back-to-admin" type="button" onClick={() => void exitToAdmin()} className={footerButtonClass}
              title={sidebarCollapsed ? t('nav.backToAdmin') : undefined} aria-label={t('nav.backToAdmin')}>
              <Icon name="arrowLeft" size="md" className="shrink-0" />
              <span className={labelClass} aria-hidden={hidden(sidebarCollapsed)}>{t('nav.backToAdmin')}</span>
            </button>}

          <button type="button" onClick={toggleTheme} className={'sidebar-link theme-toggle mb-0.5 w-full surface-control' + linkCollapsed}
            aria-label={isDark ? t('nav.lightMode') : t('nav.darkMode')} title={sidebarCollapsed ? (isDark ? t('nav.lightMode') : t('nav.darkMode')) : undefined}>
            <Icon name={isDark ? 'sun' : 'moon'} size="md" className="shrink-0" />
            <span className={labelClass} aria-hidden={hidden(sidebarCollapsed)}>{isDark ? t('nav.lightMode') : t('nav.darkMode')}</span>
          </button>

          {isDesktop && <button type="button" onClick={() => useAppStore.getState().toggleSidebar()} className={'sidebar-link w-full surface-control' + linkCollapsed} aria-label={collapseTitle} title={collapseTitle}>
            <Icon name={sidebarCollapsed ? 'chevronDoubleRight' : 'chevronDoubleLeft'} size="md" className="shrink-0" />
            <span className={labelClass} aria-hidden={hidden(sidebarCollapsed)}>{t('nav.collapse')}</span>
          </button>}
        </div>
      </div>
    </aside>

    {mobileVisible && <div className="sidebar-backdrop fixed inset-0 z-[35] lg:hidden surface-overlay" aria-hidden="true" onClick={closeMobile}></div>}
  </>
}
