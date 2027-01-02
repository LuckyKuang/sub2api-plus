import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import en from '@/i18n/locales/en'
import zh from '@/i18n/locales/zh'

const read = (path: string) => readFileSync(resolve(__dirname, path), 'utf8')
const keys = (value: unknown, prefix = ''): string[] => !value || typeof value !== 'object' ? [prefix] : Object.entries(value).flatMap(([key, child]) => keys(child, prefix ? `${prefix}.${key}` : key)).sort()

describe('Prompt Audit React integration surface', () => {
  it('registers Prompt Audit in the authenticated admin routes with risk-control metadata', () => {
    const router = read('../../../router/index.tsx')
    const route = router.slice(router.indexOf("route('/admin/prompt-audit'"), router.indexOf("route('/admin/usage'"))
    expect(route).toContain("route('/admin/prompt-audit'")
    expect(router).toContain('{ element: <Protected admin />, children: adminRoutes }')
    expect(read('../../../router/pageMeta.ts')).toContain("'/admin/prompt-audit': { title: 'Prompt Audit', titleKey: 'admin.promptAudit.title', descriptionKey: 'admin.promptAudit.description', requires: 'riskControl' }")
  })

  it('keeps both security pages under the expand-only security group', () => {
    // The navigation tree lives in useSidebarNav, shared by the sidebar and the command palette.
    const sidebar = read('../../../components/layout/useSidebarNav.ts')
    const group = sidebar.slice(sidebar.indexOf("path: '/admin/security-audit'"), sidebar.indexOf("path: '/admin/redeem'"))
    expect(group).toContain('expandOnly: true')
    expect(group).toContain("path: '/admin/risk-control'")
    expect(group).toContain("path: '/admin/prompt-audit'")
  })

  it('keeps locale trees symmetric and operational controls accessible', () => {
    expect(keys(zh.admin.promptAudit)).toEqual(keys(en.admin.promptAudit))
    expect(zh.nav.securityAudit).toBeTruthy(); expect(en.nav.securityAudit).toBeTruthy()
    const endpoint = read('../components/EndpointPool.tsx')
    const events = read('../components/EventWorkspace.tsx')
    expect(endpoint).toContain('aria-label'); expect(events).toContain('aria-label')
    expect(events).toContain('overflow-x-auto')
    expect(events).toContain('event-filters-primary filter-bar')
    expect(events).toContain('event-filters-advanced filter-bar')
  })
})
