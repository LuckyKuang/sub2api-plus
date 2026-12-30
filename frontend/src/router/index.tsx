import { RouteQueries } from '@/app/RouteQueries'
import { accessRedirect } from './access'
import { resolveDocumentTitle } from './title'
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { createBrowserRouter, Link, Navigate, Outlet, RouterProvider, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { useTranslation } from 'react-i18next'
import { LoadingSpinner } from '@/components/common'
import { pageMeta, usePageMeta } from './pageMeta'
import { FeatureFlags, resolveFeatureFlag } from '@/utils/featureFlags'
import { Icon } from '@/components/common/Icon'
import { NavigationProgress } from '@/components/common/NavigationProgress'
import { startNavigation, endNavigation } from '@/hooks/useNavigationLoading'
import { __setCompatLocation } from '@/lib/compatServices'
import { SessionEffects } from '@/app/SessionEffects'
import { AppShell } from '@/app/AppShell'

const page = (loader: () => Promise<{ default: React.ComponentType }>) => lazy(loader)
const pages = {
  setup: page(() => import('@/features/public/SetupWizardPage')),
  home: page(() => import('@/features/public/HomePage')),
  login: page(() => import('@/features/auth/LoginPage')),
  register: page(() => import('@/features/auth/RegisterPage')),
  emailVerify: page(() => import('@/features/auth/EmailVerifyPage')),
  oauth: page(() => import('@/features/auth/OAuthCallbackPage')),
  linuxdo: page(() => import('@/features/auth/LinuxDoCallbackPage')),
  wechat: page(() => import('@/features/auth/WechatCallbackPage')),
  wechatPayment: page(() => import('@/features/auth/WechatPaymentCallbackPage')),
  dingtalk: page(() => import('@/features/auth/DingTalkCallbackPage')),
  dingtalkEmail: page(() => import('@/features/auth/DingTalkEmailCompletionPage')),
  oidc: page(() => import('@/features/auth/OidcCallbackPage')),
  forgot: page(() => import('@/features/auth/ForgotPasswordPage')),
  reset: page(() => import('@/features/auth/ResetPasswordPage')),
  keyUsage: page(() => import('@/features/public/KeyUsagePage')),
  legal: page(() => import('@/features/public/LegalDocumentPage')),
  modelPlaza: page(() => import('@/features/public/ModelPlazaPage')),
  dashboard: page(() => import('@/features/user/DashboardPage')),
  keys: page(() => import('@/features/user/KeysPage')),
  imageTasks: page(() => import('@/features/user/ImageTasksPage')),
  usage: page(() => import('@/features/user/UsagePage')),
  redeem: page(() => import('@/features/user/RedeemPage')),
  affiliate: page(() => import('@/features/user/AffiliateViewPage')),
  channels: page(() => import('@/features/user/AvailableChannelsPage')),
  mcp: page(() => import('@/features/user/MCPPage')),
  mcpAuthorize: page(() => import('@/features/auth/MCPOAuthAuthorizePage')),
  profile: page(() => import('@/features/user/ProfilePage')),
  subscriptions: page(() => import('@/features/payment/SubscriptionsPage')),
  redeemShop: page(() => import('@/features/payment/RedeemShopPage')),
  purchase: page(() => import('@/features/payment/PurchasePage')),
  orders: page(() => import('@/features/payment/OrdersPage')),
  qrcode: page(() => import('@/features/payment/PaymentQRCodePage')),
  paymentResult: page(() => import('@/features/payment/PaymentResultPage')),
  stripe: page(() => import('@/features/payment/StripePaymentPage')),
  airwallex: page(() => import('@/features/payment/AirwallexPaymentPage')),
  stripePopup: page(() => import('@/features/payment/StripePopupPage')),
  custom: page(() => import('@/features/user/CustomPagePage')),
  adminDashboard: page(() => import('@/features/admin/DashboardPage')),
  ops: page(() => import('@/features/admin/OpsDashboardView')),
  audit: page(() => import('@/features/admin/AuditLogPage')),
  ip: page(() => import('@/features/admin/IPAccessControlPage')),
  users: page(() => import('@/features/admin/UsersView')),
  groups: page(() => import('@/features/admin/GroupsView')),
  adminChannels: page(() => import('@/features/admin/ChannelsView')),
  channelMonitor: page(() => import('@/features/admin/ChannelMonitorPage')),
  quality: page(() => import('@/features/admin/QualityInspectionView')),
  monitor: page(() => import('@/features/user/ChannelStatusPage')),
  adminSubscriptions: page(() => import('@/features/admin/SubscriptionsPage')),
  accounts: page(() => import('@/features/admin/AccountsPage')),
  plugins: page(() => import('@/features/admin-advanced/PluginsPage')),
  announcements: page(() => import('@/features/admin-advanced/AnnouncementsPage')),
  proxies: page(() => import('@/features/admin/ProxiesPage')),
  adminRedeem: page(() => import('@/features/admin/RedeemPage')),
  promoCodes: page(() => import('@/features/admin/PromoCodesPage')),
  settings: page(() => import('@/features/admin-advanced/SettingsPage')),
  risk: page(() => import('@/features/admin-advanced/RiskControlPage')),
  promptAudit: page(() => import('@/features/admin-advanced/PromptAuditPage')),
  adminUsage: page(() => import('@/features/admin/UsagePage')),
  affiliateInvites: page(() => import('@/features/admin/AffiliateInvitesPage')),
  affiliateRebates: page(() => import('@/features/admin/AffiliateRebatesPage')),
  affiliateTransfers: page(() => import('@/features/admin/AffiliateTransfersPage')),
  paymentDashboard: page(() => import('@/features/admin/PaymentDashboardPage')),
  adminOrders: page(() => import('@/features/admin/OrdersPage')),
  paymentPlans: page(() => import('@/features/admin/PaymentPlansPage')),
  support: page(() => import('@/features/admin/SupportPage')),
  backup: page(() => import('@/features/admin-advanced/BackupPage')),
}

function NotFoundPage(): ReactNode {
  const { t } = useTranslation()
  return <main className="auth-layout relative flex min-h-screen items-center justify-center overflow-hidden p-[var(--shell-gutter)]">
    <div className="card relative z-10 w-full max-w-md p-6 text-center sm:p-8">
      <div className="mb-6">
        <div className="relative inline-flex items-center justify-center">
          <span className="select-none text-[7.5rem] font-bold leading-none tracking-tight text-gray-200/80 dark:text-dark-700/70 sm:text-[9.5rem]">404</span>
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-xl bg-linear-to-br from-primary-500 to-primary-600 shadow-lg shadow-primary-500/25">
              <Icon name="exclamationTriangle" size="xl" className="text-white" />
            </div>
          </div>
        </div>
      </div>
      <div className="mb-7">
        <h1 className="mb-2 text-2xl font-bold tracking-tight text-gray-900 dark:text-white">{t('errors.pageNotFound')}</h1>
        <p className="text-sm leading-relaxed surface-muted">{t('errors.pageNotFoundDescription')}</p>
      </div>
      <div className="flex flex-col justify-center gap-3 sm:flex-row">
        <button type="button" className="btn btn-secondary" onClick={() => history.back()}><Icon name="arrowLeft" size="sm" className="mr-1.5" />{t('errors.goBack')}</button>
        <Link to="/home" className="btn btn-primary"><Icon name="home" size="sm" className="mr-1.5" />{t('errors.backToHome')}</Link>
      </div>
    </div>
  </main>
}

function RouteEffects(): null {
  const location = useLocation()
  const navigate = useNavigate()
  const navigationType = useNavigationType()
  __setCompatLocation(location, (to: any, options?: any) => navigate(to, options))
  useEffect(() => { __setCompatLocation(location, (to: any, options?: any) => navigate(to, options)) }, [location, navigate])
  const { title } = usePageMeta()
  const siteName = useAppStore(state => state.siteName.trim() || 'Sub2API Plus')
  useEffect(() => { document.title = resolveDocumentTitle(title, siteName) }, [title, siteName])
  useEffect(() => {
    if (navigationType === 'POP') window.scrollTo({ top: 0, behavior: 'instant' })
  }, [location.pathname, navigationType])
  return null
}

function LegacyImageRedirect({ mode }: { mode: 'batch' | 'ordinary' }) {
  const { search, hash } = useLocation()
  const query = new URLSearchParams(search)
  query.set('mode', mode)
  return <Navigate replace to={{ pathname: '/image-tasks', search: query.toString(), hash }} />
}

function FeatureGate({ path, admin }: { path: string; admin: boolean }) {
  const settings = useAppStore(state => state.cachedPublicSettings)
  const loaded = useAppStore(state => state.publicSettingsLoaded)
  const monitor = path === '/monitor' || (path.startsWith('/admin/support/') && path.endsWith('/channel-status'))
  const { requires } = pageMeta(path)
  // Loaded settings mount the shell immediately; the monitor route revalidates
  // in the background instead of replacing the shell with a full-page spinner.
  const [ready, setReady] = useState(loaded)
  const refreshed = useRef(false)
  useEffect(() => {
    if (ready) {
      if (monitor && !refreshed.current) {
        refreshed.current = true
        void useAppStore.getState().fetchPublicSettings(true)
      }
      return
    }
    refreshed.current = true
    let active = true
    const finish = () => { if (active) setReady(true) }
    void useAppStore.getState().fetchPublicSettings(monitor).then(finish, finish)
    return () => { active = false }
  }, [ready, monitor])
  if (!ready) return <LoadingSpinner />
  const dashboard = admin ? '/admin/dashboard' : '/dashboard'
  if (monitor && !settings?.channel_monitor_enabled) return <Navigate to={dashboard} replace />
  if (requires) {
    const disabled = requires === 'promoCode' ? !resolveFeatureFlag(settings, FeatureFlags.promoCode)
      : settings?.[FeatureFlags[requires].key] === false
    if (disabled) return <Navigate to={admin && requires !== 'payment' && requires !== 'subscription' ? '/admin/settings' : dashboard} replace />
  }
  return <AppShell />
}

function PublicLayout() {
  const { pathname, search } = useLocation()
  const authenticated = useAuthStore(state => state.isAuthenticated)
  const query = new URLSearchParams(search)
  const embedded = pathname === '/model-plaza' ? authenticated && query.get('embedded') === '1'
    : pathname === '/payment/airwallex' || !query.get('method')
  return embedded ? <AppShell /> : <Outlet />
}

export function Protected({ admin = false }: { admin?: boolean }): ReactNode {
  const location = useLocation()
  const isAuthenticated = useAuthStore(state => state.isAuthenticated)
  const isAdmin = useAuthStore(state => state.isAdmin)
  const isSimpleMode = useAuthStore(state => state.isSimpleMode)
  const path = location.pathname
  const redirect = accessRedirect(path, { requiresAdmin: admin }, {
    isAuthenticated, isAdmin, isSimpleMode, backendModeEnabled: false, hasPendingAuthSession: false,
  })
  if (redirect === '/login') return <Navigate to={`/login?redirect=${encodeURIComponent(path + location.search + location.hash)}`} replace />
  if (redirect) return <Navigate to={redirect} replace />
  if (path === '/oauth/mcp/authorize') return <Outlet />
  const guarded = pageMeta(path).requires || path === '/monitor' || path.endsWith('/channel-status')
  return guarded ? <FeatureGate key={path} path={path} admin={isAdmin} /> : <AppShell />
}

function RoutePending() {
  useEffect(() => {
    startNavigation()
    return endNavigation
  }, [])
  return <div className="flex min-h-screen items-center justify-center"><LoadingSpinner /></div>
}

function Shell(): ReactNode {
  const location = useLocation()
  const isAdmin = useAuthStore(state => state.isAdmin)
  const pending = useAuthStore(state => state.pendingAuthSession)
  const settings = useAppStore(state => state.cachedPublicSettings)
  const settingsLoading = useAppStore(state => state.publicSettingsLoading)
  const isAuthenticated = useAuthStore(state => state.isAuthenticated)
  const redirect = accessRedirect(location.pathname, { requiresAuth: false }, {
    isAuthenticated, isAdmin, isSimpleMode: false, hasPendingAuthSession: !!pending,
    backendModeEnabled: settings?.backend_mode_enabled === true,
  })
  if (redirect) return <Navigate to={redirect} replace />
  if (location.pathname === '/model-plaza') {
    if (!settings && settingsLoading) return <LoadingSpinner />
    if (settings?.model_plaza_enabled === false) {
      return <Navigate to={isAuthenticated ? isAdmin ? '/admin/dashboard' : '/dashboard' : '/home'} replace />
    }
    if (settings?.model_plaza_require_auth && !isAuthenticated) {
      return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname + location.search + location.hash)}`} replace />
    }
  }
  return <><RouteEffects /><SessionEffects /><NavigationProgress /><RouteQueries><Suspense fallback={<RoutePending />}><Outlet /></Suspense></RouteQueries></>
}

const route = (path: string, Component: React.LazyExoticComponent<React.ComponentType>, titleKey?: string) => ({ path, element: <Component />, handle: { titleKey } })
const publicRoutes = [
  route('/setup', pages.setup), route('/home', pages.home), route('/login', pages.login), route('/register', pages.register),
  route('/email-verify', pages.emailVerify), route('/auth/callback', pages.oauth), route('/auth/oauth/callback', pages.oauth),
  route('/auth/linuxdo/callback', pages.linuxdo), route('/auth/wechat/callback', pages.wechat), route('/auth/wechat/payment/callback', pages.wechatPayment),
  route('/auth/dingtalk/callback', pages.dingtalk), route('/auth/dingtalk/email-completion', pages.dingtalkEmail), route('/auth/oidc/callback', pages.oidc),
  route('/forgot-password', pages.forgot), route('/reset-password', pages.reset), route('/key-usage', pages.keyUsage), route('/legal/:documentId', pages.legal), route('/payment/result', pages.paymentResult), route('/payment/stripe-popup', pages.stripePopup),
]
const userRoutes = [
  route('/dashboard', pages.dashboard), route('/keys', pages.keys), route('/image-tasks', pages.imageTasks), route('/usage', pages.usage), route('/redeem', pages.redeem),
  route('/affiliate', pages.affiliate), route('/available-channels', pages.channels), route('/settings/mcp', pages.mcp), route('/oauth/mcp/authorize', pages.mcpAuthorize),
  route('/profile', pages.profile), route('/subscriptions', pages.subscriptions), route('/purchase/redeem-shop', pages.redeemShop), route('/purchase', pages.purchase),
  route('/orders', pages.orders), route('/payment/qrcode', pages.qrcode), route('/custom/:id', pages.custom), route('/monitor', pages.monitor),
]
const adminRoutes = [
  route('/admin/dashboard', pages.adminDashboard), route('/admin/ops', pages.ops), route('/admin/audit-logs', pages.audit), route('/admin/ip-access-control', pages.ip),
  route('/admin/users', pages.users), route('/admin/groups', pages.groups), route('/admin/channels/pricing', pages.adminChannels), route('/admin/channels/monitor', pages.channelMonitor),
  route('/admin/quality-inspection', pages.quality), route('/admin/subscriptions', pages.adminSubscriptions), route('/admin/accounts', pages.accounts), route('/admin/plugins', pages.plugins),
  route('/admin/announcements', pages.announcements), route('/admin/proxies', pages.proxies), route('/admin/redeem', pages.adminRedeem), route('/admin/promo-codes', pages.promoCodes),
  route('/admin/settings', pages.settings), route('/admin/risk-control', pages.risk), route('/admin/prompt-audit', pages.promptAudit), route('/admin/usage', pages.adminUsage),
  route('/admin/affiliates/invites', pages.affiliateInvites), route('/admin/affiliates/rebates', pages.affiliateRebates), route('/admin/affiliates/transfers', pages.affiliateTransfers),
  route('/admin/orders/dashboard', pages.paymentDashboard), route('/admin/orders', pages.adminOrders), route('/admin/orders/plans', pages.paymentPlans),
]

export const router = createBrowserRouter([
  { element: <Shell />, children: [
    ...publicRoutes,
    { element: <PublicLayout />, children: [route('/model-plaza', pages.modelPlaza), route('/payment/stripe', pages.stripe), route('/payment/airwallex', pages.airwallex)] },
    { element: <Protected />, children: userRoutes },
    { element: <Protected admin />, children: adminRoutes },
    { element: <Protected admin />, children: ['overview', 'api-keys', 'async-images', 'usage', 'channels', 'channel-status', 'subscriptions', 'orders', 'profile', 'batch-images', 'purchase', 'redeem', 'affiliate', 'custom'].map(resource => ({ path: `/admin/support/users/:user_id/${resource}${resource === 'custom' ? '/:id' : ''}`, element: <pages.support /> })) },
    { path: '/admin', element: <Navigate to="/admin/dashboard" replace /> },
    { path: '/', element: <Navigate to="/home" replace /> },
    { path: '/async-image', element: <LegacyImageRedirect mode="ordinary" /> },
    { path: '/batch-image', element: <LegacyImageRedirect mode="batch" /> },
    { path: '/docs/batch-image', element: <LegacyImageRedirect mode="batch" /> },
    { path: '/admin/channels', element: <Navigate to="/admin/channels/pricing" replace /> },
    { path: '/admin/affiliates', element: <Navigate to="/admin/affiliates/invites" replace /> },
    { path: '*', element: <NotFoundPage /> },
  ] },
])

export function AppRouter(): ReactNode { return <RouterProvider router={router} /> }
