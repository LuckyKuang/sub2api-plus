import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import OpsConcurrencyCard from '../OpsConcurrencyCard.vue'

const opsAPI = vi.hoisted(() => ({
  getConcurrencyStats: vi.fn(), getAccountAvailabilityStats: vi.fn(), getUserConcurrencyStats: vi.fn(),
}))
vi.mock('@/api/admin/ops', () => ({ opsAPI }))
vi.mock('vue-i18n', async () => ({
  ...await vi.importActual<typeof import('vue-i18n')>('vue-i18n'),
  useI18n: () => ({ t: (key: string, params?: { count?: number }) => params ? `${key}:${params.count}` : key }),
}))
enableAutoUnmount(afterEach)
afterEach(() => vi.restoreAllMocks())

async function mountCard(props: Record<string, unknown> = {}) {
  const wrapper = mount(OpsConcurrencyCard, { props: { refreshToken: 0, ...props } })
  await flushPromises()
  return wrapper
}
const concurrency = {
  enabled: true,
  platform: {
    openai: { max_capacity: 10, current_in_use: 9, waiting_in_queue: 2 },
    claude: { max_capacity: 0, current_in_use: 0 },
    anthropic: { max_capacity: 'invalid', current_in_use: 4 },
  },
  group: {
    '1': { group_name: 'Shared', platform: 'openai', max_capacity: 10, current_in_use: 5 },
    '2': { group_name: 'Claude only', platform: 'claude', max_capacity: 10, current_in_use: 10 },
  },
  account: {
    '1': { account_name: 'Available', platform: 'openai', group_id: 1, group_name: 'Shared', max_capacity: 10, current_in_use: 2, load_percentage: 20 },
    '2': { account_name: 'Rate limited', platform: 'openai', group_id: 1, group_name: 'Shared', max_capacity: 10, current_in_use: 1, load_percentage: 95 },
    '3': { account_name: 'Error', platform: 'openai', group_id: 1, group_name: 'Shared', max_capacity: 10, current_in_use: 9, load_percentage: 90 },
    '4': { account_name: 'Other group', platform: 'openai', group_id: 2, max_capacity: 10, current_in_use: 10, load_percentage: 100 },
  },
}
const availability = {
  enabled: true,
  platform: {
    openai: { total_accounts: 4, available_count: 1, rate_limit_count: 1, error_count: 1 },
    claude: { total_accounts: 0, available_count: 0 },
  },
  group: {
    '1': { group_name: 'Shared', platform: 'openai', total_accounts: 4, available_count: 2, rate_limit_count: 1, error_count: 1 },
    '2': { group_name: 'Claude only', platform: 'claude', total_accounts: 1, available_count: 1 },
  },
  account: {
    '1': { account_name: 'Available', platform: 'openai', group_id: 1, group_name: 'Shared', is_available: true, load_percentage: 20 },
    '2': { account_name: 'Rate limited', platform: 'openai', group_id: 1, group_name: 'Shared', is_rate_limited: true, rate_limit_remaining_sec: 125, load_percentage: 95 },
    '3': { account_name: 'Error', platform: 'openai', group_id: 1, group_name: 'Shared', has_error: true, error_message: 'upstream', load_percentage: 90 },
    '4': { account_name: 'Other group', platform: 'openai', group_id: 2, load_percentage: 100 },
  },
}

describe('OpsConcurrencyCard', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    opsAPI.getConcurrencyStats.mockResolvedValue(concurrency)
    opsAPI.getAccountAvailabilityStats.mockResolvedValue(availability)
    opsAPI.getUserConcurrencyStats.mockResolvedValue({
      user: {
        '1': { user_id: 1, username: 'Alice', user_email: 'alice@example.com', current_in_use: 3, max_capacity: 4, waiting_in_queue: 2, load_percentage: 75 },
        '2': { user_id: 2, user_email: 'fallback@example.com', current_in_use: 5, max_capacity: 2, waiting_in_queue: 0, load_percentage: 250 },
      },
    })
  })

  it('aggregates platform and group data without dividing by zero or trusting non-finite numbers', async () => {
    const wrapper = await mountCard()
    const cards = wrapper.findAll('.surface-subcard')
    expect(cards.map(card => card.text())).toEqual([
      expect.stringContaining('OPENAI'), expect.stringContaining('CLAUDE'), expect.stringContaining('ANTHROPIC'),
    ])
    expect(cards[0].text()).toContain('9/10')
    expect(cards[0].text()).toContain('90%')
    expect(cards[0].text()).toContain('1/4')
    expect(cards[0].text()).toContain('admin.ops.concurrency.queued:2')
    expect(cards[1].text()).toContain('0/0')
    expect(cards[1].text()).toContain('0%')

    await wrapper.setProps({ platformFilter: 'openai' })
    await wrapper.setProps({ refreshToken: 1 })
    await flushPromises()
    expect(opsAPI.getConcurrencyStats).toHaveBeenLastCalledWith('openai', null)
    expect(wrapper.findAll('.surface-subcard')).toHaveLength(1)
    expect(wrapper.get('.surface-subcard').text()).toContain('Shared')
    expect(wrapper.get('.surface-subcard').text()).toContain('OPENAI')
    expect(wrapper.get('.console-data-mark').attributes('style')).toContain('width: 50%')
  })

  it('prioritizes unhealthy accounts, formats cooldowns, clamps bars, and filters by group', async () => {
    const wrapper = await mountCard({ groupIdFilter: 1 })
    expect(opsAPI.getAccountAvailabilityStats).toHaveBeenCalledWith('', 1)
    const cards = wrapper.findAll('.surface-subcard')
    expect(cards).toHaveLength(3)
    expect(cards.map(card => card.text())).toEqual([
      expect.stringContaining('Error'), expect.stringContaining('Rate limited'), expect.stringContaining('Available'),
    ])
    expect(cards[0].text()).not.toContain('Other group')
    expect(cards[0].text()).toContain('admin.ops.accountAvailability.accountError')
    expect(cards[1].text()).toContain('2m')
    expect(cards[2].text()).toContain('admin.ops.accountAvailability.available')
    expect(cards[0].get('.console-data-mark').classes()).toContain('bg-red-500')
    expect(cards[0].get('.console-data-mark').attributes('style')).toContain('width: 90%')
  })

  it('loads only user stats in user view and keeps prior rows visible when a refresh fails', async () => {
    expectConsoleDiagnostic('error', '[OpsConcurrencyCard] Failed to load data')
    opsAPI.getConcurrencyStats.mockResolvedValueOnce({ enabled: false })
    const disabled = await mountCard()
    expect(disabled.text()).toContain('admin.ops.concurrency.disabledHint')
    opsAPI.getConcurrencyStats.mockClear()
    opsAPI.getAccountAvailabilityStats.mockClear()
    await disabled.setProps({ refreshToken: 1 })
    expect(opsAPI.getConcurrencyStats).not.toHaveBeenCalled()
    expect(opsAPI.getAccountAvailabilityStats).not.toHaveBeenCalled()
    disabled.unmount()

    const wrapper = await mountCard()
    opsAPI.getUserConcurrencyStats.mockRejectedValueOnce({ response: { data: { detail: 'user stats unavailable' } } })
    await wrapper.get('button[title="admin.ops.concurrency.switchToUser"]').trigger('click')
    await flushPromises()
    expect(opsAPI.getUserConcurrencyStats).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('user stats unavailable')
    expect(wrapper.text()).toContain('admin.ops.concurrency.empty')

    await wrapper.get('button[title="admin.ops.concurrency.switchToPlatform"]').trigger('click')
    await flushPromises()
    expect(opsAPI.getConcurrencyStats).toHaveBeenCalledTimes(2)
    expect(opsAPI.getAccountAvailabilityStats).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).not.toContain('user stats unavailable')
    expect(wrapper.findAll('.surface-subcard')).toHaveLength(3)

    await wrapper.get('button[title="admin.ops.concurrency.switchToUser"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Alice')
    expect(wrapper.text()).toContain('fallback@example.com')
    expect(wrapper.text()).toContain('admin.ops.concurrency.queued:2')
    expect(wrapper.findAll('.console-data-mark')[0].attributes('style')).toContain('width: 100%')
    expect(wrapper.findAll('.console-data-mark')[0].classes()).toContain('bg-red-500')
  })
})
