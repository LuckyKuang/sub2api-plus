import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Icon } from '@/components/common/Icon'
import { VersionBadge } from '@/components/common/VersionBadge'
import { useFocusStack } from '@/components/common/overlay'
import { AdminSupportUserSelector } from '@/components/layout/AdminSupportUserSelector'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { usePortalArea } from '@/composables/usePortalArea'
import { useSignal } from '@/lib/useSignal'
import { useAdminSettingsStore } from '@/stores/adminSettings'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { advanceOnboarding } from '@/stores/onboarding'
import { userQueryKey } from '@/features/user/hooks/useUserData'
import { getImageTaskModes } from '@/api/imageTasks'
import { prefetchRoute } from '@/app/prefetch'
import { adminSupportContext, beginSupportTransition, endSupportTransition, setAdminSupportContext } from '@/utils/adminSupportContext'
import { supportPathForPersonalPath } from '@/utils/adminSupport'
import { FeatureFlags, getChannelMonitorMode, makeSidebarFlag } from '@/utils/featureFlags'
import { ADMIN_PORTAL_HOME, USER_PORTAL_HOME } from '@/utils/portalArea'
import { resolveSiteBillingMode } from '@/utils/siteBillingMode'
import { sanitizeSvg } from '@/utils/sanitize'
import { sanitizeUrl } from '@/utils/url'

type NavIconName = Parameters<typeof Icon>[0]['name'] | 'rechargeSubscription'

interface NavItem {
  path: string
  label: string
  icon: NavIconName | null
  iconSvg?: string
  section?: string
  hideInSimpleMode?: boolean
  children?: NavItem[]
  /** When true the parent only toggles expand/collapse; `path` is a stable key. */
  expandOnly?: boolean
  /** Hidden when it returns false; undefined/true shows (no flicker while settings load). */
  featureFlag?: () => boolean | undefined
}

interface NavSection { key: string; title: string; items: NavItem[] }

// 简易模式不显示管理员的个人区，两种布局仍使用相同的渠道入口和开关。
function channelNavItems(t: (key: string) => string, flagAvailableChannels: () => boolean | undefined, flagChannelMonitor: () => boolean | undefined): NavItem[] {
  return [
    { path: '/available-channels', label: t('nav.availableChannels'), icon: 'channel', featureFlag: flagAvailableChannels },
    { path: '/monitor', label: t(getChannelMonitorMode() === 'v3' ? 'channelMonitorV3.title' : 'nav.channelStatus'), icon: 'signal', featureFlag: flagChannelMonitor },
  ]
}

// Recursively drops nodes whose featureFlag() is false (including children).
function applyFeatureFlags(items: NavItem[]): NavItem[] {
  const out: NavItem[] = []
  for (const item of items) {
    if (item.featureFlag && item.featureFlag() === false) continue
    if (item.children) {
      const children = applyFeatureFlags(item.children)
      if (item.expandOnly && children.length === 0) continue
      out.push({ ...item, children })
    } else {
      out.push(item)
    }
  }
  return out
}

function groupNavSections(items: NavItem[], defs: ReadonlyArray<{ key: string; title: string }>): NavSection[] {
  const buckets = new Map<string, NavItem[]>()
  for (const item of items) {
    const key = item.section || defs[0]!.key
    const list = buckets.get(key)
    if (list) list.push(item)
    else buckets.set(key, [item])
  }
  const sections: NavSection[] = []
  for (const def of defs) {
    const grouped = buckets.get(def.key)
    if (grouped && grouped.length > 0) sections.push({ key: def.key, title: def.title, items: grouped })
  }
  return sections
}

// The 1024-unit purchase glyph keeps Vue's own filled drawing.
function RechargeSubscriptionIcon({ className }: { className: string }) {
  return <svg className={className} fill="currentColor" viewBox="0 0 1024 1024">
    <path d="M512 992C247.3 992 32 776.7 32 512S247.3 32 512 32s480 215.3 480 480c0 84.4-22.2 167.4-64.2 240-8.9 15.3-28.4 20.6-43.7 11.7-15.3-8.8-20.5-28.4-11.7-43.7 36.4-62.9 55.6-134.8 55.6-208 0-229.4-186.6-416-416-416S96 282.6 96 512s186.6 416 416 416c17.7 0 32 14.3 32 32s-14.3 32-32 32z" />
    <path d="M640 512H384c-17.7 0-32-14.3-32-32s14.3-32 32-32h256c17.7 0 32 14.3 32 32s-14.3 32-32 32zM640 640H384c-17.7 0-32-14.3-32-32s14.3-32 32-32h256c17.7 0 32 14.3 32 32s-14.3 32-32 32z" />
    <path d="M512 480c-8.2 0-16.4-3.1-22.6-9.4l-128-128c-12.5-12.5-12.5-32.8 0-45.3s32.8-12.5 45.3 0l128 128c12.5 12.5 12.5 32.8 0 45.3-6.3 6.3-14.5 9.4-22.7 9.4z" />
    <path d="M512 480c-8.2 0-16.4-3.1-22.6-9.4-12.5-12.5-12.5-32.8 0-45.3l128-128c12.5-12.5 32.8-12.5 45.3 0s12.5 32.8 0 45.3l-128 128c-6.3 6.3-14.5 9.4-22.7 9.4z" />
    <path d="M512 736c-17.7 0-32-14.3-32-32V448c0-17.7 14.3-32 32-32s32 14.3 32 32v256c0 17.7-14.3 32-32 32zM896 992H512c-17.7 0-32-14.3-32-32s14.3-32 32-32h306.8l-73.4-73.4c-12.5-12.5-12.5-32.8 0-45.3s32.8-12.5 45.3 0l128 128c9.2 9.2 11.9 22.9 6.9 34.9S908.9 992 896 992z" />
  </svg>
}

function NavIcon({ name, small = false }: { name: NavIconName; small?: boolean }): ReactNode {
  if (name === 'rechargeSubscription') return <RechargeSubscriptionIcon className={(small ? 'h-4 w-4' : 'h-5 w-5') + ' flex-shrink-0'} />
  return <Icon name={name} size={small ? 'sm' : 'md'} className="flex-shrink-0" />
}

const sectionTitleClass = (collapsed: boolean) => 'sidebar-section-title' + (collapsed ? ' sidebar-section-title-collapsed' : '')
const hidden = (collapsed: boolean) => collapsed ? 'true' : 'false'

export function AppSidebar() {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const portalArea = usePortalArea()
  const isDesktop = useMediaQuery('(min-width: 1024px)')
  const sidebarCollapsedState = useAppStore(state => state.sidebarCollapsed)
  const mobileOpen = useAppStore(state => state.mobileOpen)
  const siteName = useAppStore(state => state.siteName)
  const siteLogoRaw = useAppStore(state => state.siteLogo)
  const settingsLoaded = useAppStore(state => state.publicSettingsLoaded)
  const publicSettings = useAppStore(state => state.cachedPublicSettings)
  const isAdminUser = useAuthStore(state => state.isAdmin)
  const isSimpleMode = useAuthStore(state => state.isSimpleMode)
  const authenticated = useAuthStore(state => state.isAuthenticated)
  const actorId = useAuthStore(state => state.user?.id)
  const support = useSignal(adminSupportContext)
  const opsEnabled = useAdminSettingsStore(state => state.opsMonitoringEnabled)
  const paymentEnabled = useAdminSettingsStore(state => state.paymentEnabled)
  const adminCustomItems = useAdminSettingsStore(state => state.customMenuItems)

  const sidebarCollapsed = isDesktop && sidebarCollapsedState
  const mobileVisible = !isDesktop && mobileOpen
  const isAdmin = isAdminUser && portalArea === 'admin'
  const isAdminUserPortal = isAdminUser && portalArea === 'user'
  const sidebarRef = useRef<HTMLElement>(null)
  const navRef = useRef<HTMLElement>(null)
  const [groupOverrides, setGroupOverrides] = useState<Record<string, boolean>>({})
  const homePath = isAdmin ? ADMIN_PORTAL_HOME : USER_PORTAL_HOME
  const siteLogo = sanitizeUrl(siteLogoRaw || '', { allowRelative: true, allowDataUrl: true })

  const closeMobile = () => useAppStore.getState().setMobileOpen(false)
  useFocusStack({ open: mobileVisible, panelRef: sidebarRef, onClose: closeMobile, makeInert: false })
  useEffect(() => { if (isDesktop) closeMobile() }, [isDesktop])
  useEffect(() => { closeMobile() }, [pathname])

  // Administrator switch changes (ops, payment, custom menu) arrive through this
  // query: the settings page invalidates ['admin-navigation'] after saving.
  useQuery({
    queryKey: ['admin-navigation', actorId], enabled: isAdminUser,
    queryFn: async () => { await useAdminSettingsStore.getState().fetch(true); return true },
  })

  // The assistance target is known from the route before its profile resolves.
  const pathTarget = Number(pathname.match(/^\/admin\/support\/users\/(\d+)\//)?.[1]) || 0
  const supportUserId = support?.userId ?? (pathTarget && pathTarget !== actorId ? pathTarget : undefined)
  const modesKey = userQueryKey('image-task-modes')
  const { data: modes } = useQuery({
    queryKey: modesKey, queryFn: () => getImageTaskModes(),
    enabled: authenticated && portalArea === 'user' && (pathTarget ? support?.userId === pathTarget : !support),
  })
  // Navigation re-reads the capability (30s cache) so an administrator's switch shows up without a reload.
  useEffect(() => { void queryClient.refetchQueries({ queryKey: modesKey, stale: true }) }, [pathname]) // eslint-disable-line react-hooks/exhaustive-deps

  const flagImageTasks = () => !!(modes?.ordinary?.can_view || modes?.batch?.can_view)
  const billing = resolveSiteBillingMode(publicSettings)

  const userNavSections = useMemo((): NavSection[] => {
    const flagChannelMonitor = makeSidebarFlag(FeatureFlags.channelMonitor)
    const flagPayment = makeSidebarFlag(FeatureFlags.payment)
    const flagAvailableChannels = makeSidebarFlag(FeatureFlags.availableChannels)
    const flagSubscription = makeSidebarFlag(FeatureFlags.subscription)
    const flagAffiliate = makeSidebarFlag(FeatureFlags.affiliate)
    const flagMCP = makeSidebarFlag(FeatureFlags.mcp)
    // 购买入口文案随站点计费模式切换：仅充值 → 「充值」，仅订阅 → 「订阅」，否则「充值/订阅」。
    const purchaseNavLabel = billing === 'recharge_only' ? t('nav.recharge') : billing === 'subscription_only' ? t('nav.subscribe') : t('nav.buySubscription')
    const customItems = (publicSettings?.custom_menu_items ?? []).filter(item => item.visibility === 'user').sort((a, b) => a.sort_order - b.sort_order)
    const items: NavItem[] = [
      { path: '/dashboard', label: t('nav.dashboard'), icon: 'grid', section: 'workspace' },
      { path: '/keys', label: t('nav.apiKeys'), icon: 'key', section: 'workspace' },
      { path: '/image-tasks', label: t('nav.imageTasks'), icon: 'batchImage', hideInSimpleMode: true, featureFlag: flagImageTasks, section: 'workspace' },
      { path: '/usage', label: t('nav.usage'), icon: 'chart', hideInSimpleMode: true, section: 'workspace' },
      ...channelNavItems(t, flagAvailableChannels, flagChannelMonitor).map((item): NavItem => ({ ...item, section: 'workspace' })),
      { path: '/subscriptions', label: t('nav.mySubscriptions'), icon: 'creditCard', hideInSimpleMode: true, featureFlag: flagSubscription, section: 'billing' },
      { path: '/purchase', label: purchaseNavLabel, icon: 'rechargeSubscription', hideInSimpleMode: true, featureFlag: flagPayment, section: 'billing' },
      { path: '/orders', label: t('nav.myOrders'), icon: 'orderList', hideInSimpleMode: true, featureFlag: flagPayment, section: 'billing' },
      { path: '/redeem', label: t('nav.redeem'), icon: 'gift', hideInSimpleMode: true, section: 'billing' },
      { path: '/affiliate', label: t('nav.affiliate'), icon: 'usersNav', hideInSimpleMode: true, featureFlag: flagAffiliate, section: 'billing' },
      { path: '/profile', label: t('nav.profile'), icon: 'user', section: 'account' },
      { path: '/settings/mcp', label: t('mcp.title'), icon: 'mcp', featureFlag: flagMCP, section: 'account' },
      ...customItems.map((item): NavItem => ({ path: `/custom/${item.id}`, label: item.label, icon: null, iconSvg: item.icon_svg, section: 'account' })),
    ]
    const visible = applyFeatureFlags(items)
    const finalized = isSimpleMode ? visible.filter(item => !item.hideInSimpleMode) : visible
    const mapped = supportUserId ? finalized.map(item => ({ ...item, path: supportPathForPersonalPath(supportUserId, item.path) || item.path })) : finalized
    return groupNavSections(mapped, [
      { key: 'workspace', title: t('nav.sectionWorkspace') },
      { key: 'billing', title: t('nav.sectionBilling') },
      { key: 'account', title: t('nav.sectionAccount') },
    ])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, billing, publicSettings, isSimpleMode, supportUserId, modes])

  const adminNavSections = useMemo((): NavSection[] => {
    const flagChannelMonitor = makeSidebarFlag(FeatureFlags.channelMonitor)
    const flagAvailableChannels = makeSidebarFlag(FeatureFlags.availableChannels)
    const flagSubscription = makeSidebarFlag(FeatureFlags.subscription)
    const flagAffiliate = makeSidebarFlag(FeatureFlags.affiliate)
    const flagPromoCode = makeSidebarFlag(FeatureFlags.promoCode)
    const flagRiskControl = makeSidebarFlag(FeatureFlags.riskControl)
    const flagQualityInspection = makeSidebarFlag(FeatureFlags.qualityInspection)
    const flagGlobalIpAccessControl = makeSidebarFlag(FeatureFlags.globalIpAccessControl)
    const flagPluginManagement = makeSidebarFlag(FeatureFlags.pluginManagement)
    const monitor: NavItem = { path: '/admin/channels/monitor', label: t('nav.channelMonitor'), icon: 'signal', featureFlag: flagChannelMonitor, section: 'resources' }
    const base: NavItem[] = [
      { path: '/admin/dashboard', label: t('nav.dashboard'), icon: 'grid', section: 'overview' },
      { path: '/admin/ops', label: t('nav.ops'), icon: 'chart', featureFlag: () => opsEnabled, section: 'overview' },
      { path: '/admin/usage', label: t('nav.usage'), icon: 'chart', section: 'overview' },
      { path: '/admin/accounts', label: t('nav.accounts'), icon: 'globe', section: 'resources' },
      { path: '/admin/groups', label: t('nav.groups'), icon: 'folder', section: 'resources' },
      { path: '/admin/channels', label: t('nav.channelManagement'), icon: 'channel', hideInSimpleMode: true, expandOnly: true, section: 'resources', children: [
        { path: '/admin/channels/pricing', label: t('nav.channelPricing'), icon: 'priceTag' },
        monitor,
        { path: '/admin/quality-inspection', label: t('nav.qualityInspection'), icon: 'shield', featureFlag: flagQualityInspection },
      ] },
      { path: '/admin/proxies', label: t('nav.proxies'), icon: 'server', section: 'resources' },
      { path: '/admin/plugins', label: t('nav.plugins'), icon: 'cube', featureFlag: flagPluginManagement, section: 'resources' },
      { path: '/admin/users', label: t('nav.users'), icon: 'usersNav', hideInSimpleMode: true, section: 'commerce' },
      // 「仅充值」站点连管理端的「订阅管理」入口也一并收起（路由本身不拦截）。
      { path: '/admin/subscriptions', label: t('nav.subscriptions'), icon: 'creditCard', hideInSimpleMode: true, featureFlag: flagSubscription, section: 'commerce' },
      { path: '/admin/orders', label: t('nav.orderManagement'), icon: 'order', hideInSimpleMode: true, expandOnly: true, featureFlag: () => paymentEnabled, section: 'commerce', children: [
        { path: '/admin/orders/dashboard', label: t('nav.paymentDashboard'), icon: 'chart' },
        { path: '/admin/orders', label: t('nav.orderManagement'), icon: 'order' },
        { path: '/admin/orders/plans', label: t('nav.paymentPlans'), icon: 'creditCard' },
      ] },
      { path: '/admin/security-audit', label: t('nav.securityAudit'), icon: 'shield', expandOnly: true, section: 'governance', children: [
        { path: '/admin/risk-control', label: t('nav.contentModeration'), icon: 'shield', featureFlag: flagRiskControl },
        { path: '/admin/prompt-audit', label: t('nav.promptAudit'), icon: 'shield', featureFlag: flagRiskControl },
        { path: '/admin/ip-access-control', label: t('nav.ipAccessControl'), icon: 'shield', featureFlag: flagGlobalIpAccessControl },
      ] },
      { path: '/admin/redeem', label: t('nav.redeemCodes'), icon: 'ticket', hideInSimpleMode: true, section: 'commerce' },
      { path: '/admin/promo-codes', label: t('nav.promoCodes'), icon: 'gift', hideInSimpleMode: true, featureFlag: flagPromoCode, section: 'commerce' },
      { path: '/admin/affiliates', label: t('nav.affiliateManagement'), icon: 'usersNav', hideInSimpleMode: true, expandOnly: true, featureFlag: flagAffiliate, section: 'commerce', children: [
        { path: '/admin/affiliates/invites', label: t('nav.affiliateInviteRecords'), icon: 'usersNav' },
        { path: '/admin/affiliates/rebates', label: t('nav.affiliateRebateRecords'), icon: 'order' },
        { path: '/admin/affiliates/transfers', label: t('nav.affiliateTransferRecords'), icon: 'creditCard' },
      ] },
      { path: '/admin/announcements', label: t('nav.announcements'), icon: 'bellNav', section: 'commerce' },
      { path: '/admin/audit-logs', label: t('nav.auditLogs'), icon: 'shield', hideInSimpleMode: true, section: 'governance' },
    ]
    const visible = applyFeatureFlags(base)
    // 简易模式保留监控配置，不展开渠道定价、订阅等完整管理菜单。
    const kept = isSimpleMode ? visible.filter(item => !item.hideInSimpleMode) : visible
    if (isSimpleMode) {
      if (flagChannelMonitor()) kept.push(monitor)
      for (const item of applyFeatureFlags(channelNavItems(t, flagAvailableChannels, flagChannelMonitor))) {
        kept.push({ ...item, section: 'resources' })
      }
    }
    kept.push({ path: '/admin/settings', label: t('nav.settings'), icon: 'cog', section: 'governance' })
    for (const item of adminCustomItems.filter(entry => entry.visibility === 'admin').sort((a, b) => a.sort_order - b.sort_order)) {
      kept.push({ path: `/custom/${item.id}`, label: item.label, icon: null, iconSvg: item.icon_svg, section: 'governance' })
    }
    return groupNavSections(kept, [
      { key: 'overview', title: t('nav.sectionOverview') },
      { key: 'resources', title: t('nav.sectionResources') },
      { key: 'commerce', title: t('nav.sectionCommerce') },
      { key: 'governance', title: t('nav.sectionGovernance') },
    ])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, publicSettings, isSimpleMode, opsEnabled, paymentEnabled, adminCustomItems])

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
    ? <span className="h-5 w-5 flex-shrink-0 sidebar-svg-icon" dangerouslySetInnerHTML={{ __html: sanitizeSvg(item.iconSvg) }} />
    : item.icon ? <NavIcon name={item.icon} /> : null

  const renderGroup = (item: NavItem) => {
    const expanded = isGroupExpanded(item)
    return <Fragment key={item.path}>
      <button type="button" className={'sidebar-link mb-0.5 w-full surface-control' + (isGroupActive(item) && !expanded ? ' sidebar-link-active' : '') + linkCollapsed}
        aria-expanded={!sidebarCollapsed && expanded} aria-label={item.label} title={sidebarCollapsed ? item.label : undefined} onClick={() => handleGroupClick(item)}>
        {item.icon && <NavIcon name={item.icon} />}
        <span className={labelClass + ' sidebar-label-flex'} aria-hidden={hidden(sidebarCollapsed)}>
          <span className="min-w-0 truncate">{item.label}</span>
          <svg className={'h-4 w-4 flex-shrink-0 transition-transform duration-200' + (expanded ? ' rotate-180' : '')} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
          </svg>
        </span>
      </button>
      {!sidebarCollapsed && expanded && <div className="sidebar-subnav mb-1 mt-0.5 ml-3.5 border-l border-[var(--surface-edge)] pl-1.5">
        {item.children!.map(child => <Link key={child.path} to={child.path} className={'sidebar-link mb-0.5 last:mb-0' + (pathname === child.path ? ' sidebar-link-active' : '')}
          onClick={() => handleMenuItemClick(child.path)}>
          {child.icon && <NavIcon name={child.icon} small />}
          <span>{child.label}</span>
        </Link>)}
      </div>}
    </Fragment>
  }

  const renderLeaf = (item: NavItem, admin: boolean) => <Link key={item.path} to={item.path}
    id={admin ? adminIds[item.path] : undefined}
    data-tour={!admin && item.path === '/keys' ? 'sidebar-my-keys' : undefined}
    className={'sidebar-link mb-0.5 last:mb-0' + (isActive(item.path) ? ' sidebar-link-active' : '') + linkCollapsed}
    aria-label={item.label} title={sidebarCollapsed ? item.label : undefined}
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
      <div className={'sidebar-header shell-surface' + (sidebarCollapsed ? ' sidebar-header-collapsed' : '')}>
        <Link to={homePath} className="sidebar-logo flex h-9 w-9 items-center justify-center overflow-hidden rounded-lg shadow-glow transition-opacity hover:opacity-80"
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
        {mobileVisible && <button type="button" className="sidebar-mobile-close btn-ghost btn-icon surface-control" aria-label={t('common.close')} onClick={closeMobile}><Icon name="x" size="md" /></button>}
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
              <Icon name="user" size="md" className="flex-shrink-0" />
              <span className={labelClass} aria-hidden={hidden(sidebarCollapsed)}>{t('nav.userPortal')}</span>
            </button>
            : isAdminUserPortal && <button id="sidebar-back-to-admin" type="button" onClick={() => void exitToAdmin()} className={footerButtonClass}
              title={sidebarCollapsed ? t('nav.backToAdmin') : undefined} aria-label={t('nav.backToAdmin')}>
              <Icon name="arrowLeft" size="md" className="flex-shrink-0" />
              <span className={labelClass} aria-hidden={hidden(sidebarCollapsed)}>{t('nav.backToAdmin')}</span>
            </button>}

          <button type="button" onClick={toggleTheme} className={'sidebar-link theme-toggle mb-0.5 w-full surface-control' + linkCollapsed}
            aria-label={isDark ? t('nav.lightMode') : t('nav.darkMode')} title={sidebarCollapsed ? (isDark ? t('nav.lightMode') : t('nav.darkMode')) : undefined}>
            <Icon name={isDark ? 'sun' : 'moon'} size="md" className="flex-shrink-0" />
            <span className={labelClass} aria-hidden={hidden(sidebarCollapsed)}>{isDark ? t('nav.lightMode') : t('nav.darkMode')}</span>
          </button>

          {isDesktop && <button type="button" onClick={() => useAppStore.getState().toggleSidebar()} className={'sidebar-link w-full surface-control' + linkCollapsed} aria-label={collapseTitle} title={collapseTitle}>
            <Icon name={sidebarCollapsed ? 'chevronDoubleRight' : 'chevronDoubleLeft'} size="md" className="flex-shrink-0" />
            <span className={labelClass} aria-hidden={hidden(sidebarCollapsed)}>{t('nav.collapse')}</span>
          </button>}
        </div>
      </div>
    </aside>

    {mobileVisible && <div className="sidebar-backdrop fixed inset-0 z-[35] lg:hidden surface-overlay" aria-hidden="true" onClick={closeMobile}></div>}
  </>
}
