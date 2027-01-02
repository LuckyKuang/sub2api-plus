import { describe, expect, it } from 'vitest'
import { router } from '../index'

const adminPages = [
  '/admin/dashboard', '/admin/ops', '/admin/usage', '/admin/accounts', '/admin/groups',
  '/admin/channels/pricing', '/admin/channels/monitor', '/admin/quality-inspection', '/admin/proxies', '/admin/plugins',
  '/admin/users', '/admin/subscriptions', '/admin/orders/dashboard', '/admin/orders', '/admin/orders/plans',
  '/admin/redeem', '/admin/promo-codes', '/admin/affiliates/invites', '/admin/affiliates/rebates', '/admin/affiliates/transfers',
  '/admin/announcements', '/admin/risk-control', '/admin/prompt-audit', '/admin/ip-access-control', '/admin/audit-logs', '/admin/settings',
]
const userPages = [
  '/dashboard', '/keys', '/image-tasks', '/usage', '/available-channels', '/monitor', '/subscriptions', '/purchase', '/orders', '/redeem', '/affiliate', '/profile',
]
const globalPages = ['/model-plaza', '/model-plaza?embedded=1']

function paths(routes: typeof router.routes): string[] {
  return routes.flatMap(route => [route.path!, ...paths(route.children || [])]).filter(Boolean)
}

describe('secondary menu release inventory', () => {
  const routePaths = paths(router.routes)

  it('contains the complete 26-page admin release scope', () => {
    expect(adminPages).toHaveLength(26)
    for (const path of adminPages) expect(routePaths).toContain(path)
  })

  it('contains the complete 12-page user release scope', () => {
    expect(userPages).toHaveLength(12)
    for (const path of userPages) expect(routePaths).toContain(path)
  })

  it('contains both global Model Plaza contexts', () => {
    expect(globalPages).toHaveLength(2)
    expect(routePaths).toContain('/model-plaza')
    expect(new URL(globalPages[1]!, 'https://example.test').pathname).toBe('/model-plaza')
  })

  it('keeps the full release scope at 40 page entries without duplicate static routes', () => {
    expect(adminPages.length + userPages.length + globalPages.length).toBe(40)
    expect(new Set(routePaths).size).toBe(routePaths.length)
  })
})
