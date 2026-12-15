import { PURCHASE_ROUTE_NAME, resolveRouteMetaKeys } from './title'
import { useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAdminSettingsStore } from '@/stores/adminSettings'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { selfPaths, supportResourceFromPath } from '@/utils/adminSupport'
import { resolveSiteBillingMode } from '@/utils/siteBillingMode'

type PageMeta = { title?: string; titleKey?: string; descriptionKey?: string; requires?: 'payment' | 'subscription' | 'riskControl' | 'globalIpAccessControl' | 'promoCode' }

const pages: Record<string, PageMeta> = {
  '/setup': { title: 'Setup' },
  '/home': { title: 'Home' },
  '/login': { title: 'Login', titleKey: 'home.login' },
  '/register': { title: 'Register', titleKey: 'auth.createAccount' },
  '/email-verify': { title: 'Verify Email' },
  '/auth/callback': { title: 'OAuth Callback', titleKey: 'auth.oauthCallbackPageTitle' },
  '/auth/linuxdo/callback': { title: 'LinuxDo OAuth Callback', titleKey: 'auth.linuxdoCallbackPageTitle' },
  '/auth/wechat/callback': { title: 'WeChat OAuth Callback', titleKey: 'auth.wechatCallbackPageTitle' },
  '/auth/wechat/payment/callback': { title: 'WeChat Payment Callback', titleKey: 'auth.wechatPaymentCallbackPageTitle' },
  '/auth/dingtalk/callback': { title: 'DingTalk OAuth Callback', titleKey: 'auth.dingtalkCallbackPageTitle' },
  '/auth/dingtalk/email-completion': { title: 'DingTalk Email Completion' },
  '/auth/oidc/callback': { title: 'OIDC OAuth Callback', titleKey: 'auth.oidcCallbackPageTitle' },
  '/forgot-password': { title: 'Forgot Password', titleKey: 'auth.forgotPasswordTitle' },
  '/reset-password': { title: 'Reset Password' },
  '/key-usage': { title: 'Key Usage' },
  '/legal/:documentId': { title: 'Legal Document' },
  '/model-plaza': { title: 'Model Plaza', titleKey: 'modelPlaza.title' },
  '/dashboard': { title: 'Dashboard', titleKey: 'dashboard.title', descriptionKey: 'dashboard.welcomeMessage' },
  '/keys': { title: 'API Keys', titleKey: 'keys.title', descriptionKey: 'keys.description' },
  '/image-tasks': { title: 'Image Tasks', titleKey: 'imageTasks.title', descriptionKey: 'imageTasks.description' },
  '/usage': { title: 'Usage Records', titleKey: 'usage.title', descriptionKey: 'usage.description' },
  '/redeem': { title: 'Redeem Code', titleKey: 'redeem.title', descriptionKey: 'redeem.description' },
  '/affiliate': { title: 'Affiliate', titleKey: 'affiliate.title', descriptionKey: 'affiliate.description' },
  '/available-channels': { title: 'Available Channels', titleKey: 'availableChannels.title', descriptionKey: 'availableChannels.description' },
  '/settings/mcp': { title: 'MCP Connection', titleKey: 'mcp.title', descriptionKey: 'mcp.description' },
  '/oauth/mcp/authorize': { title: 'Authorize MCP Application', titleKey: 'mcp.consentTitle' },
  '/profile': { title: 'Profile', titleKey: 'profile.title', descriptionKey: 'profile.description' },
  '/subscriptions': { title: 'My Subscriptions', titleKey: 'userSubscriptions.title', descriptionKey: 'userSubscriptions.description', requires: 'subscription' },
  '/purchase/redeem-shop': { titleKey: 'featureExtensions.purchaseTitle', requires: 'payment' },
  '/purchase': { title: 'Purchase Subscription', titleKey: 'nav.buySubscription', descriptionKey: 'purchase.description', requires: 'payment' },
  '/orders': { title: 'My Orders', titleKey: 'nav.myOrders', requires: 'payment' },
  '/payment/qrcode': { title: 'Payment', titleKey: 'payment.qr.scanToPay', requires: 'payment' },
  '/payment/result': { title: 'Payment Result', titleKey: 'payment.result.success' },
  '/payment/stripe': { title: 'Stripe Payment', titleKey: 'payment.stripePay' },
  '/payment/airwallex': { title: 'Airwallex Payment', titleKey: 'payment.airwallexPay' },
  '/payment/stripe-popup': { title: 'Payment' },
  '/custom/:id': { title: 'Custom Page', titleKey: 'customPage.title' },
  '/admin/dashboard': { title: 'Admin Dashboard', titleKey: 'admin.dashboard.title', descriptionKey: 'admin.dashboard.description' },
  '/admin/ops': { title: 'Ops Monitoring', titleKey: 'admin.ops.title', descriptionKey: 'admin.ops.description' },
  '/admin/audit-logs': { title: 'Audit Logs', titleKey: 'admin.audit.title', descriptionKey: 'admin.audit.description' },
  '/admin/ip-access-control': { title: 'IP Access Control', titleKey: 'admin.ipAccessControl.title', descriptionKey: 'admin.ipAccessControl.description', requires: 'globalIpAccessControl' },
  '/admin/users': { title: 'User Management', titleKey: 'admin.users.title', descriptionKey: 'admin.users.description' },
  '/admin/groups': { title: 'Group Management', titleKey: 'admin.groups.title', descriptionKey: 'admin.groups.description' },
  '/admin/channels/pricing': { title: 'Channel Management', titleKey: 'admin.channels.title', descriptionKey: 'admin.channels.description' },
  '/admin/channels/monitor': { title: 'Channel Monitor', titleKey: 'admin.channelMonitor.title', descriptionKey: 'admin.channelMonitor.description' },
  '/admin/quality-inspection': { title: 'Model Quality Inspection', titleKey: 'nav.qualityInspection' },
  '/monitor': { title: 'Channel Status', titleKey: 'nav.channelStatus' },
  '/admin/subscriptions': { title: 'Subscription Management', titleKey: 'admin.subscriptions.title', descriptionKey: 'admin.subscriptions.description' },
  '/admin/accounts': { title: 'Account Management', titleKey: 'admin.accounts.title', descriptionKey: 'admin.accounts.description' },
  '/admin/plugins': { title: 'Plugin Management', titleKey: 'admin.plugins.title', descriptionKey: 'admin.plugins.description' },
  '/admin/announcements': { title: 'Announcements', titleKey: 'admin.announcements.title', descriptionKey: 'admin.announcements.description' },
  '/admin/proxies': { title: 'Proxy Management', titleKey: 'admin.proxies.title', descriptionKey: 'admin.proxies.description' },
  '/admin/redeem': { title: 'Redeem Code Management', titleKey: 'admin.redeem.title', descriptionKey: 'admin.redeem.description' },
  '/admin/promo-codes': { title: 'Promo Code Management', titleKey: 'admin.promo.title', descriptionKey: 'admin.promo.description', requires: 'promoCode' },
  '/admin/settings': { title: 'System Settings', titleKey: 'admin.settings.title', descriptionKey: 'admin.settings.description' },
  '/admin/risk-control': { title: 'Risk Control', titleKey: 'admin.riskControl.title', descriptionKey: 'admin.riskControl.description', requires: 'riskControl' },
  '/admin/prompt-audit': { title: 'Prompt Audit', titleKey: 'admin.promptAudit.title', descriptionKey: 'admin.promptAudit.description', requires: 'riskControl' },
  '/admin/usage': { title: 'Usage Records', titleKey: 'admin.usage.title', descriptionKey: 'admin.usage.description' },
  '/admin/affiliates/invites': { title: 'Affiliate Invite Records', titleKey: 'nav.affiliateInviteRecords', descriptionKey: 'admin.affiliates.invitesDescription' },
  '/admin/affiliates/rebates': { title: 'Affiliate Rebate Records', titleKey: 'nav.affiliateRebateRecords', descriptionKey: 'admin.affiliates.rebatesDescription' },
  '/admin/affiliates/transfers': { title: 'Affiliate Transfer Records', titleKey: 'nav.affiliateTransferRecords', descriptionKey: 'admin.affiliates.transfersDescription' },
  '/admin/orders/dashboard': { title: 'Payment Dashboard', titleKey: 'nav.paymentDashboard', requires: 'payment' },
  '/admin/orders': { title: 'Order Management', titleKey: 'nav.orderManagement', requires: 'payment' },
  '/admin/orders/plans': { title: 'Subscription Plans', titleKey: 'nav.paymentPlans', requires: 'payment' },
  '/:pathMatch(.*)*': { title: '404 Not Found' },
}

export function pageMeta(path: string): PageMeta {
  const resource = supportResourceFromPath(path)
  if (resource) return pages[selfPaths[resource]] ?? {}
  if (path.startsWith('/legal/')) return pages['/legal/:documentId']
  if (path.startsWith('/custom/')) return pages['/custom/:id']
  if (path === '/auth/oauth/callback') return pages['/auth/callback']
  return pages[path] ?? pages['/:pathMatch(.*)*']
}

export function usePageMeta() {
  const { pathname } = useLocation()
  const { t } = useTranslation()
  const settings = useAppStore(state => state.cachedPublicSettings)
  const adminItems = useAdminSettingsStore(state => state.customMenuItems)
  const isAdmin = useAuthStore(state => state.isAdmin)
  const resource = supportResourceFromPath(pathname)
  const meta = pageMeta(pathname)
  const { titleKey, descriptionKey } = resolveRouteMetaKeys({
    name: pathname === '/purchase' || resource === 'purchase' ? PURCHASE_ROUTE_NAME : undefined, meta,
  }, { billingMode: resolveSiteBillingMode(settings) })
  const title = meta.title
  if (pathname.startsWith('/custom/') || resource === 'custom') {
    const id = pathname.split('/').at(-1)
    const personal = settings?.custom_menu_items?.find(item => item.id === id && item.visibility !== 'admin')
    const admin = isAdmin && !resource ? adminItems.find(item => item.id === id && item.visibility === 'admin') : undefined
    const label = (personal ?? admin)?.label.trim()
    if (label) return { title: label, description: '' }
  }
  return {
    title: titleKey ? t(titleKey, { defaultValue: title ?? '' }) : title ?? '',
    description: descriptionKey ? t(descriptionKey, { defaultValue: '' }) : '',
  }
}
