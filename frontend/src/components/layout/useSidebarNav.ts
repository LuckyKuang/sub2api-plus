import { useEffect, useMemo } from 'react'
import { useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { usePortalArea } from '@/hooks/usePortalArea'
import { useSignal } from '@/lib/useSignal'
import { useAdminSettingsStore } from '@/stores/adminSettings'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { userQueryKey } from '@/features/user/hooks/useUserData'
import { getImageTaskModes } from '@/api/imageTasks'
import { adminSupportContext } from '@/utils/adminSupportContext'
import { supportPathForPersonalPath } from '@/utils/adminSupport'
import { FeatureFlags, getChannelMonitorMode, makeSidebarFlag } from '@/utils/featureFlags'
import { ADMIN_PORTAL_HOME, USER_PORTAL_HOME } from '@/utils/portalArea'
import { resolveSiteBillingMode } from '@/utils/siteBillingMode'

export type NavIconName = string | null

export interface NavItem {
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

export interface NavSection { key: string; title: string; items: NavItem[] }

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

/** Single source of the sidebar navigation tree (admin 5 groups / user 3 groups),
 * shared by the left navigation card and the ⌘K command palette so both stay
 * filtered identically by feature flags, simple mode and support-view paths. */
export function useSidebarNav() {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const queryClient = useQueryClient()
  const portalArea = usePortalArea()
  const publicSettings = useAppStore(state => state.cachedPublicSettings)
  const isAdminUser = useAuthStore(state => state.isAdmin)
  const isSimpleMode = useAuthStore(state => state.isSimpleMode)
  const authenticated = useAuthStore(state => state.isAuthenticated)
  const actorId = useAuthStore(state => state.user?.id)
  const support = useSignal(adminSupportContext)

  // Administrator switch changes (ops, payment, custom menu) arrive through this
  // query: the settings page invalidates ['admin-navigation'] after saving.
  useQuery({
    queryKey: ['admin-navigation', actorId], enabled: isAdminUser,
    queryFn: async () => { await useAdminSettingsStore.getState().fetch(true); return true },
  })

  const opsEnabled = useAdminSettingsStore(state => state.opsMonitoringEnabled)
  const paymentEnabled = useAdminSettingsStore(state => state.paymentEnabled)
  const adminCustomItems = useAdminSettingsStore(state => state.customMenuItems)

  const isAdmin = isAdminUser && portalArea === 'admin'
  const isAdminUserPortal = isAdminUser && portalArea === 'user'
  const homePath = isAdmin ? ADMIN_PORTAL_HOME : USER_PORTAL_HOME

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
    kept.push({ path: '/admin/settings', label: t('nav.settings'), icon: 'cog', section: 'system' })
    for (const item of adminCustomItems.filter(entry => entry.visibility === 'admin').sort((a, b) => a.sort_order - b.sort_order)) {
      kept.push({ path: `/custom/${item.id}`, label: item.label, icon: null, iconSvg: item.icon_svg, section: 'system' })
    }
    return groupNavSections(kept, [
      { key: 'overview', title: t('nav.sectionOverview') },
      { key: 'resources', title: t('nav.sectionResources') },
      { key: 'commerce', title: t('nav.sectionCommerce') },
      { key: 'governance', title: t('nav.sectionGovernance') },
      { key: 'system', title: t('nav.sectionSystem') },
    ])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, publicSettings, isSimpleMode, opsEnabled, paymentEnabled, adminCustomItems])

  return { isAdmin, isAdminUserPortal, isAdminUser, userNavSections, adminNavSections, homePath, supportUserId }
}
