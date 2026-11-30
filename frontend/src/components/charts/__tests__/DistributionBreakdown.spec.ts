import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import postcss from 'postcss'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import ModelDistributionChart from '../ModelDistributionChart.vue'
import GroupDistributionChart from '../GroupDistributionChart.vue'
import EndpointDistributionChart from '../EndpointDistributionChart.vue'

enableAutoUnmount(afterEach)
const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const distributionStylesheet = postcss.parse(readFileSync(resolve(sourceRoot, 'styles/distribution.css'), 'utf8'))

function matchedDecls(element: Element): Map<string, string> {
  const result = new Map<string, string>()
  distributionStylesheet.walkRules(rule => {
    if (rule.parent?.type === 'atrule') return
    const matches = rule.selectors.some(selector => {
      if (selector.includes(':') || selector.includes('::')) return false
      return element.matches(selector)
    })
    if (matches) {
      rule.walkDecls(decl => { result.set(decl.prop, decl.value) })
    }
  })
  return result
}

const { getUserBreakdown } = vi.hoisted(() => ({ getUserBreakdown: vi.fn() }))
vi.mock('@/api/admin/dashboard', () => ({ getUserBreakdown }))
vi.mock('vue-chartjs', () => ({ Doughnut: { template: '<div />' } }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))

const usage = { requests: 7, total_tokens: 800, actual_cost: 1.25, account_cost: 2.5, cost: 3.75 }
const user = { user_id: 42, email: 'long-user-name@example.com', ...usage }
const cases = [
  { name: 'model with account cost', component: ModelDistributionChart, props: { modelStats: [{ model: 'model-a', input_tokens: 600, output_tokens: 200, cache_creation_tokens: 0, cache_read_tokens: 0, ...usage }] }, accountCost: true },
  { name: 'model without account cost', component: ModelDistributionChart, props: { modelStats: [{ model: 'model-a', input_tokens: 600, output_tokens: 200, cache_creation_tokens: 0, cache_read_tokens: 0, ...usage }], showAccountCost: false }, accountCost: false },
  { name: 'group with account cost', component: GroupDistributionChart, props: { groupStats: [{ group_id: 1, group_name: 'group-a', ...usage }] }, accountCost: true },
  { name: 'group without account cost', component: GroupDistributionChart, props: { groupStats: [{ group_id: 1, group_name: 'group-a', ...usage }], showAccountCost: false }, accountCost: false },
  { name: 'endpoint', component: EndpointDistributionChart, props: { endpointStats: [{ endpoint: '/v1/messages', ...usage }] }, accountCost: false },
  { name: 'endpoint with account cost', component: EndpointDistributionChart, props: { endpointStats: [{ endpoint: '/v1/messages', ...usage }], showAccountCost: true }, accountCost: true },
] as const

describe.each(cases)('$name expanded user breakdown cards', ({ component, props, accountCost }) => {
  beforeEach(() => {
    getUserBreakdown.mockReset()
  })

  function mountChart() {
    return mount(component, { attachTo: document.body, props: { ...props, startDate: '2026-10-01', endDate: '2026-10-08' } })
  }

  it('renders labeled summary and expanded user breakdown cards with four rounded corners, then collapses', async () => {
    getUserBreakdown.mockResolvedValue({ users: [user] })
    const wrapper = mountChart()
    expect(wrapper.find('table').exists()).toBe(false)

    const card = wrapper.get('[data-testid="distribution-card"]')
    const trigger = card.get('[data-testid="distribution-card-trigger"]')
    expect(trigger.get('.dist-primary-val').text()).toBe('800')
    expect(trigger.get('.dist-share-pill').text()).toBe('100.0%')
    expect(trigger.findAll('.dist-metric').map(metric => [
      metric.get('.dist-metric-label').text(),
      metric.get('.dist-metric-val').text(),
    ])).toEqual([
      ['admin.dashboard.requests', '7'],
      ['admin.dashboard.actual', '$1.25'],
      ...(accountCost ? [['admin.dashboard.accountCost', '$2.50']] : []),
      ['admin.dashboard.standard', '$3.75'],
    ])

    await trigger.trigger('click')
    await flushPromises()

    expect(getUserBreakdown).toHaveBeenCalledTimes(1)
    const leaf = card.get('[data-testid="distribution-breakdown-item"]')
    expect(leaf.get('.dist-leaf-email').text()).toBe(user.email)
    expect(leaf.get('.dist-primary-val').text()).toBe('800')
    expect(leaf.get('.dist-share-pill').text()).toBe('100.0%')
    expect(leaf.findAll('.dist-metric').map(metric => [
      metric.get('.dist-metric-label').text(),
      metric.get('.dist-metric-val').text(),
    ])).toEqual([
      ['admin.dashboard.requests', '7'],
      ['admin.dashboard.actual', '$1.25'],
      ...(accountCost ? [['admin.dashboard.accountCost', '$2.50']] : []),
      ['admin.dashboard.standard', '$3.75'],
    ])

    const cardStyle = matchedDecls(card.element)
    expect(cardStyle.get('border-radius')).toBe('var(--surface-radius-item)')
    expect(cardStyle.get('border')).toBe('1px solid var(--surface-edge)')

    const leafStyle = matchedDecls(leaf.element)
    expect(leafStyle.get('border-radius')).toBe('var(--surface-radius-item)')
    expect(leafStyle.get('border')).toBe('1px solid var(--surface-edge)')
    expect(leafStyle.get('border-left-width')).toBeUndefined()

    await trigger.trigger('click')
    expect(card.find('[data-testid="distribution-breakdown"]').exists()).toBe(false)
    expect(card.text()).not.toContain(user.email)
  })

  it('shows loading and empty states inside the expanded card', async () => {
    let resolve!: (value: { users: typeof user[] }) => void
    getUserBreakdown.mockReturnValue(new Promise(done => { resolve = done }))
    const wrapper = mountChart()
    const card = wrapper.get('[data-testid="distribution-card"]')
    await card.get('[data-testid="distribution-card-trigger"]').trigger('click')
    expect(card.find('[data-testid="distribution-breakdown-loading"]').exists()).toBe(true)

    resolve({ users: [] })
    await flushPromises()
    expect(card.get('[data-testid="distribution-breakdown-empty"]').text()).toContain('admin.dashboard.noDataAvailable')
    expect(wrapper.find('table').exists()).toBe(false)
  })
})
