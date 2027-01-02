import { resolveCompletedSetupRedirectPath } from './setupRedirect'

export interface AccessState {
  isAuthenticated: boolean
  isAdmin: boolean
  isSimpleMode: boolean
  backendModeEnabled: boolean
  hasPendingAuthSession: boolean
  setupNeedsSetup?: boolean
}

const publicPaths = ['/login', '/key-usage', '/setup', '/payment/result', '/payment/airwallex', '/legal']
const callbacks = ['/auth/callback', '/auth/linuxdo/callback', '/auth/wechat/callback',
  '/auth/wechat/payment/callback', '/auth/dingtalk/callback', '/auth/dingtalk/email-completion', '/auth/oidc/callback']
const restricted = ['/admin/subscriptions', '/admin/redeem', '/subscriptions', '/redeem']

export function accessRedirect(path: string, meta: { requiresAuth?: boolean; requiresAdmin?: boolean }, state: AccessState) {
  const { isAuthenticated, isAdmin, isSimpleMode, backendModeEnabled, hasPendingAuthSession } = state
  const dashboard = isAdmin ? '/admin/dashboard' : '/dashboard'
  if (path === '/setup' && state.setupNeedsSetup === false) return resolveCompletedSetupRedirectPath(isAuthenticated, isAdmin)
  if (meta.requiresAuth !== false) {
    if (!isAuthenticated) return '/login'
    if (meta.requiresAdmin && !isAdmin) return '/dashboard'
    if (isSimpleMode && restricted.includes(path)) return dashboard
  } else if (isAuthenticated && (path === '/login' || path === '/register')) {
    return backendModeEnabled && !isAdmin ? null : dashboard
  }
  if (backendModeEnabled && !isAdmin && !publicPaths.some(prefix => path.startsWith(prefix))
      && !callbacks.includes(path) && !(hasPendingAuthSession && ['/register', '/email-verify'].includes(path))) {
    return '/login'
  }
  return null
}
