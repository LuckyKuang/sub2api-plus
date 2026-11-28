import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import GroupEndpointDistributionCard from '../GroupEndpointDistributionCard.vue'

vi.mock('vue-chartjs', () => ({
  Doughnut: { name: 'Doughnut', props: ['data', 'options'], template: '<div class="doughnut-chart" />' },
}))

vi.mock('vue-i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-i18n')>()
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key }),
  }
})

describe('GroupEndpointDistributionCard', () => {
  it('defaults to group distribution and switches cleanly to endpoint distribution with inline source & metric toggles', async () => {
    const wrapper = mount(GroupEndpointDistributionCard, {
      props: {
        workspace: true,
        groupStats: [{ group_id: 1, group_name: 'default', requests: 3, total_tokens: 100, actual_cost: 0.5, account_cost: 0.4, cost: 0.6 }],
        inboundEndpointStats: [{ endpoint: '/v1/messages', requests: 2, total_tokens: 80, actual_cost: 0.3, account_cost: 0.2, cost: 0.4 }],
        upstreamEndpointStats: [{ endpoint: 'https://api.example.com', requests: 1, total_tokens: 50, actual_cost: 0.2, account_cost: 0.1, cost: 0.3 }],
        endpointPathStats: [{ endpoint: '/messages', requests: 1, total_tokens: 40, actual_cost: 0.1, account_cost: 0.1, cost: 0.2 }],
      },
      global: {
        stubs: { LoadingSpinner: true },
      },
    })

    expect(wrapper.get('h3').text()).toBe('admin.dashboard.groupDistribution')
    expect(wrapper.text()).toContain('default')
    expect(wrapper.text()).not.toContain('usage.inbound')

    const endpointBtn = wrapper.findAll('button').find(b => b.text() === 'admin.dashboard.viewEndpointDistribution')!
    await endpointBtn.trigger('click')

    expect(wrapper.get('h3').text()).toBe('usage.endpointDistribution')
    expect(wrapper.text()).toContain('usage.inbound')
    expect(wrapper.text()).toContain('/v1/messages')

    const upstreamBtn = wrapper.findAll('button').find(b => b.text() === 'usage.upstream')!
    await upstreamBtn.trigger('click')
    expect(wrapper.text()).toContain('https://api.example.com')

    const costBtn = wrapper.findAll('button').find(b => b.text() === 'admin.dashboard.metricActualCost')!
    await costBtn.trigger('click')
    expect(costBtn.attributes('aria-pressed')).toBe('true')
  })
})
