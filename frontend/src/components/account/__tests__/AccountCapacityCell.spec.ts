import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import type { Account } from '@/types'
import AccountCapacityCell from '../AccountCapacityCell.vue'

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
const stubs = {
  CapacityBadge: {
    props: ['colorClass', 'current', 'max', 'tooltip', 'suffix'],
    template: '<div class="capacity" :class="colorClass" :data-current="current" :data-max="max" :data-tooltip="tooltip" :data-suffix="suffix"><slot /></div>'
  },
  QuotaBadge: {
    props: ['used', 'limit', 'label'],
    template: '<div class="quota" :data-used="used" :data-limit="limit" :data-label="label" />'
  }
}
function account(overrides: Partial<Account> = {}): Account {
  return {
    id: 1, platform: 'anthropic', type: 'oauth', concurrency: 5,
    current_concurrency: 0, window_cost_limit: 10, window_cost_sticky_reserve: 2,
    current_window_cost: 0, max_sessions: 5, active_sessions: 0,
    session_idle_timeout_minutes: 7, base_rpm: 10, current_rpm: 0,
    ...overrides
  } as Account
}
const badges = (wrapper: ReturnType<typeof mount>) => wrapper.findAll('.capacity')

// Capacity is advisory only: thresholds must not hide or invent quota badges,
// and disabled limits must not render a capacity row.
describe('AccountCapacityCell', () => {
  it('renders threshold boundaries, strategy suffixes, and only eligible positive quotas', async () => {
    for (const [current, color] of [[0, 'surface-muted'], [1, 'text-yellow-700'], [5, 'text-red-700']] as const) {
      const wrapper = mount(AccountCapacityCell, { props: { account: account({ current_concurrency: current }) }, global: { stubs } })
      expect(badges(wrapper)[0].classes()).toContain(color)
      expect(badges(wrapper)[0].attributes('data-current')).toBe(String(current))
      expect(badges(wrapper)[0].attributes('data-max')).toBe('5')
      wrapper.unmount()
    }

    for (const [current, color, tooltip] of [
      [7.99, 'text-emerald-700', 'admin.accounts.capacity.windowCost.normal'],
      [8, 'text-yellow-700', 'admin.accounts.capacity.windowCost.normal'],
      [10, 'text-orange-700', 'admin.accounts.capacity.windowCost.stickyOnly'],
      [12, 'text-red-700', 'admin.accounts.capacity.windowCost.blocked']
    ] as const) {
      const wrapper = mount(AccountCapacityCell, { props: { account: account({ current_window_cost: current }) }, global: { stubs } })
      expect(badges(wrapper)[1].classes()).toContain(color)
      expect(badges(wrapper)[1].attributes('data-tooltip')).toBe(tooltip)
      expect(badges(wrapper)[1].attributes('data-current')).toBe(`$${current.toFixed(2)}`)
      wrapper.unmount()
    }

    for (const [sessions, color, tooltip] of [
      [3, 'text-emerald-700', 'admin.accounts.capacity.sessions.normal'],
      [4, 'text-yellow-700', 'admin.accounts.capacity.sessions.normal'],
      [5, 'text-red-700', 'admin.accounts.capacity.sessions.full']
    ] as const) {
      const wrapper = mount(AccountCapacityCell, { props: { account: account({ active_sessions: sessions }) }, global: { stubs } })
      expect(badges(wrapper)[2].classes()).toContain(color)
      expect(badges(wrapper)[2].attributes('data-tooltip')).toBe(`${tooltip}`)
      wrapper.unmount()
    }

    for (const [rpm, strategy, color, tooltip, suffix] of [
      [7, 'tiered', 'text-emerald-700', 'admin.accounts.capacity.rpm.tieredNormal', '[T]'],
      [8, 'tiered', 'text-yellow-700', 'admin.accounts.capacity.rpm.tieredWarning', '[T]'],
      [10, 'tiered', 'text-orange-700', 'admin.accounts.capacity.rpm.tieredStickyOnly', '[T]'],
      [12, 'tiered', 'text-red-700', 'admin.accounts.capacity.rpm.tieredBlocked', '[T]'],
      [10, 'sticky_exempt', 'text-orange-700', 'admin.accounts.capacity.rpm.stickyExemptOver', '[S]'],
      [20, 'sticky_exempt', 'text-orange-700', 'admin.accounts.capacity.rpm.stickyExemptOver', '[S]']
    ] as const) {
      const wrapper = mount(AccountCapacityCell, { props: { account: account({ current_rpm: rpm, rpm_strategy: strategy }) }, global: { stubs } })
      expect(badges(wrapper)[3].classes()).toContain(color)
      expect(badges(wrapper)[3].attributes('data-tooltip')).toBe(tooltip)
      expect(badges(wrapper)[3].attributes('data-suffix')).toBe(suffix)
      wrapper.unmount()
    }

    const quotaWrapper = mount(AccountCapacityCell, {
      props: { account: account({ type: 'apikey', window_cost_limit: null, max_sessions: 0, base_rpm: -1, quota_daily_limit: 5, quota_daily_used: 2, quota_weekly_limit: 0, quota_limit: 9 }) },
      global: { stubs }
    })
    expect(badges(quotaWrapper)).toHaveLength(1)
    expect(quotaWrapper.findAll('.quota').map(node => node.attributes())).toEqual([
      expect.objectContaining({ 'data-used': '2', 'data-limit': '5', 'data-label': 'D' }),
      expect.objectContaining({ 'data-used': '0', 'data-limit': '9' })
    ])
    await quotaWrapper.setProps({ account: account({ type: 'oauth', quota_daily_limit: 5, quota_limit: 9 }) })
    expect(quotaWrapper.findAll('.quota')).toHaveLength(0)
    quotaWrapper.unmount()
    await flushPromises()
  })
})
