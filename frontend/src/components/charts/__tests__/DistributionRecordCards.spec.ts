import { defineComponent, h } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import GroupDistributionChart from '../GroupDistributionChart.vue'
import EndpointDistributionChart from '../EndpointDistributionChart.vue'
import ModelDistributionChart from '../ModelDistributionChart.vue'
import { getUserBreakdown, type UserBreakdownResponse } from '@/api/admin/dashboard'
import type { UserBreakdownItem } from '@/types'

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return { ...actual, useI18n: () => ({ t: (key: string) => key }) }
})
vi.mock('vue-chartjs', () => ({ Doughnut: { template: '<div />' } }))
vi.mock('@/api/admin/dashboard', () => ({ getUserBreakdown: vi.fn() }))

const stats = { requests: 10, total_tokens: 1000, actual_cost: 0.2, account_cost: 0.1, cost: 1 }
const cases = [
  {
    name: 'group', component: GroupDistributionChart,
    props: { groupStats: [{ ...stats, group_id: 1, group_name: 'Group A' }, { ...stats, group_id: 2, group_name: 'Group B' }] },
  },
  {
    name: 'endpoint', component: EndpointDistributionChart,
    props: { endpointStats: [{ ...stats, endpoint: '/v1/responses' }, { ...stats, endpoint: '/v1/messages' }] },
  },
  {
    name: 'model', component: ModelDistributionChart,
    props: {
      modelStats: ['model-a', 'model-b'].map(model => ({
        ...stats, model, input_tokens: 700, output_tokens: 300, cache_creation_tokens: 0, cache_read_tokens: 0,
      })),
    },
  },
]

const users: UserBreakdownItem[] = [1, 2].map(user_id => ({
  ...stats, user_id, email: `user${user_id}@example.com`, input_tokens: 400, output_tokens: 100,
  cache_tokens: 0, total_tokens: 500,
}))

// User audit: collapsed or expanded, every distribution item is a native rounded card.
// Expanding shows per-user breakdown leaf cards inside an inset container.
describe.each(cases)('$name distribution record cards', (config) => {
  function mountChart() {
    return mount(defineComponent({ setup: () => () => h(config.component, config.props) }))
  }

  it('renders summary and user rows as separate parent and leaf cards', async () => {
    let resolveResponse!: (response: UserBreakdownResponse) => void
    vi.mocked(getUserBreakdown).mockReturnValueOnce(new Promise(resolve => { resolveResponse = resolve }))
    const wrapper = mountChart()
    expect(wrapper.find('table').exists()).toBe(false)
    expect(wrapper.find('.record-group').exists()).toBe(false)
    expect(wrapper.find('[data-record-edges]').exists()).toBe(false)
    const cards = wrapper.findAll('[data-testid="distribution-card"]')
    expect(cards).toHaveLength(2)
    const record = cards[0]
    const trigger = record.get('[data-testid="distribution-card-trigger"]')
    expect(record.classes()).toContain('dist-card')
    expect(record.classes()).toContain('is-clickable')
    expect(trigger.attributes('aria-expanded')).toBe('false')

    await trigger.trigger('click')
    expect(record.classes()).toContain('is-expanded')
    expect(trigger.attributes('aria-expanded')).toBe('true')
    expect(record.find('[data-testid="distribution-breakdown-loading"]').exists()).toBe(true)

    resolveResponse({ users, start_date: '2026-10-01', end_date: '2026-10-24' })
    await flushPromises()
    const items = record.findAll('[data-testid="distribution-breakdown-item"]')
    expect(items).toHaveLength(2)
    expect(items[0].text()).toContain('user1@example.com')
    expect(items[1].text()).toContain('user2@example.com')
    expect(items.every(item => item.classes().includes('dist-leaf'))).toBe(true)
    expect(cards[1].find('[data-testid="distribution-breakdown"]').exists()).toBe(false)

    await trigger.trigger('click')
    expect(record.classes()).not.toContain('is-expanded')
    expect(trigger.attributes('aria-expanded')).toBe('false')
    expect(record.find('[data-testid="distribution-breakdown"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('shows an empty details response inside the expanded container', async () => {
    vi.mocked(getUserBreakdown).mockResolvedValueOnce({ users: [], start_date: '', end_date: '' })
    const wrapper = mountChart()
    const record = wrapper.get('[data-testid="distribution-card"]')
    await record.get('[data-testid="distribution-card-trigger"]').trigger('click')
    await flushPromises()
    const empty = record.get('[data-testid="distribution-breakdown-empty"]')
    expect(empty.text()).toBe('admin.dashboard.noDataAvailable')
    expect(empty.classes()).toContain('dist-leaf-empty')
    wrapper.unmount()
  })
})
