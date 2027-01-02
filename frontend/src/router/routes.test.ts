import { describe, expect, it } from 'vitest'
import { router } from './index'

function paths(routes: typeof router.routes): string[] {
  return routes.flatMap(route => [route.path!, ...paths(route.children || [])])
}

describe('React route inventory parity', () => {
  const routePaths = paths(router.routes)
  it('contains every public entry, alias and legacy image redirect', () => {
    for (const path of ['/setup', '/home', '/login', '/register', '/email-verify', '/auth/callback', '/auth/oauth/callback', '/auth/linuxdo/callback', '/auth/wechat/callback', '/auth/wechat/payment/callback', '/auth/dingtalk/callback', '/auth/dingtalk/email-completion', '/auth/oidc/callback', '/forgot-password', '/reset-password', '/key-usage', '/legal/:documentId', '/model-plaza', '/async-image', '/batch-image', '/docs/batch-image']) expect(routePaths).toContain(path)
  })
  it('contains all user and admin static routes', () => {
    for (const path of ['/dashboard', '/keys', '/image-tasks', '/usage', '/redeem', '/affiliate', '/available-channels', '/settings/mcp', '/oauth/mcp/authorize', '/profile', '/subscriptions', '/purchase/redeem-shop', '/purchase', '/orders', '/payment/qrcode', '/payment/result', '/payment/stripe', '/payment/airwallex', '/payment/stripe-popup', '/custom/:id', '/monitor', '/admin/dashboard', '/admin/ops', '/admin/audit-logs', '/admin/ip-access-control', '/admin/users', '/admin/groups', '/admin/channels/pricing', '/admin/channels/monitor', '/admin/quality-inspection', '/admin/subscriptions', '/admin/accounts', '/admin/plugins', '/admin/announcements', '/admin/proxies', '/admin/redeem', '/admin/promo-codes', '/admin/settings', '/admin/risk-control', '/admin/prompt-audit', '/admin/usage', '/admin/affiliates/invites', '/admin/affiliates/rebates', '/admin/affiliates/transfers', '/admin/orders/dashboard', '/admin/orders', '/admin/orders/plans']) expect(routePaths).toContain(path)
  })
  it('contains all fourteen dynamic assistance resources and one fallback', () => {
    for (const resource of ['overview', 'api-keys', 'async-images', 'usage', 'channels', 'channel-status', 'subscriptions', 'orders', 'profile', 'batch-images', 'purchase', 'redeem', 'affiliate', 'custom']) expect(routePaths).toContain(`/admin/support/users/:user_id/${resource}${resource === 'custom' ? '/:id' : ''}`)
    expect(routePaths.filter(path => path === '*')).toHaveLength(1)
  })
})
