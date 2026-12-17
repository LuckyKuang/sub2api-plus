import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import SubscriptionsView from '../SubscriptionsView.vue'
import type { UserSubscription } from '@/types'
import { notifyLocaleChanged } from '@/utils/localeRefresh'

const { getSubscriptions, push, showError } = vi.hoisted(() => ({ getSubscriptions: vi.fn(), push: vi.fn(), showError: vi.fn() }))
vi.mock('@/api/subscriptions', () => ({ default: { getMySubscriptions: getSubscriptions } }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ cachedPublicSettings: null, showError }) }))
vi.mock('vue-i18n', async original => ({ ...await original<typeof import('vue-i18n')>(), useI18n: () => ({
  t: (key: string, params?: Record<string, unknown>) => key === 'pagination.goToPage' ? `Page ${params?.page}` : key,
}) }))
enableAutoUnmount(afterEach)

const subscription = (id: number): UserSubscription => ({
  id, user_id: 7, group_id: id, status: 'active', starts_at: '2026-10-01T00:00:00Z', expires_at: null,
  daily_usage_usd: 0, weekly_usage_usd: 0, monthly_usage_usd: 0, five_hour_usage_usd: 0,
  daily_window_start: null, weekly_window_start: null, monthly_window_start: null, five_hour_window_start: null,
  created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z',
})
const subscriptions = (count: number) => Array.from({ length: count }, (_, index) => subscription(index + 1))
const expiredSubscription = (id: number, expiresAt: string | null): UserSubscription => ({
  ...subscription(id),
  status: 'expired',
  expires_at: expiresAt
})
const render = () => mount(SubscriptionsView, { global: { stubs: {
  AppLayout: { name: 'AppLayout', props: { workspace: Boolean }, template: '<div><slot /></div>' },
  Icon: true,
} } })
beforeEach(() => { vi.clearAllMocks(); getSubscriptions.mockResolvedValue(subscriptions(28)) })

describe('user subscription card pagination', () => {
  // Approved user review: exactly nine real subscriptions per page, in the
  // existing order; the final partial page must remain reachable.
  it('paginates 28 subscriptions as 9, 9, 9 and 1 with fixed header and footer', async () => {
    const wrapper = render(); await flushPromises()
    expect(wrapper.getComponent({ name: 'AppLayout' }).props('workspace')).toBe(true)
    const activity = wrapper.get('[data-testid="subscriptions-activity"]')
    const heading = wrapper.get('[data-testid="subscriptions-heading"]')
    const pager = wrapper.get('.subscriptions-pagination')
    expect(activity.element.contains(heading.element)).toBe(false)
    expect(activity.element.contains(pager.element)).toBe(false)
    expect(wrapper.findAll('[data-testid="subscription-card"]')).toHaveLength(9)
    expect(wrapper.findAll('[data-testid="subscription-card"] h3').map(title => title.text())).toEqual([
      'Group #1', 'Group #2', 'Group #3', 'Group #4', 'Group #5', 'Group #6', 'Group #7', 'Group #8', 'Group #9',
    ])
    for (const number of [2, 3]) {
      await wrapper.get(`button[aria-label="Page ${number}"]`).trigger('click')
      expect(wrapper.findAll('[data-testid="subscription-card"]')).toHaveLength(9)
    }
    await wrapper.get('button[aria-label="Page 4"]').trigger('click')
    expect(wrapper.findAll('[data-testid="subscription-card"]')).toHaveLength(1)
    expect(wrapper.get('[data-testid="subscription-card"] h3').text()).toBe('Group #28')
    expect(wrapper.get('button[aria-label="pagination.next"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('[role="combobox"]').exists()).toBe(false)
    expect(getSubscriptions).toHaveBeenCalledTimes(1)
    expect(push).not.toHaveBeenCalled()
  })

  it('retains working renewal actions on later pages and clamps pagination after a reload', async () => {
    const wrapper = render(); await flushPromises()
    await wrapper.get('button[aria-label="Page 4"]').trigger('click')
    await wrapper.get('[data-testid="subscription-card"] button').trigger('click')
    expect(push).toHaveBeenCalledWith({ path: '/purchase', query: { tab: 'subscription', group: '28' } })
    getSubscriptions.mockResolvedValueOnce(subscriptions(10))
    notifyLocaleChanged(); await flushPromises()
    expect(wrapper.findAll('[data-testid="subscription-card"]')).toHaveLength(1)
    expect(wrapper.get('[data-testid="subscription-card"] h3').text()).toBe('Group #10')
    expect(wrapper.get('button[aria-current="page"]').text()).toBe('2')
  })

  it('keeps the empty list inside the card scroll area with a fixed zero-count footer', async () => {
    getSubscriptions.mockResolvedValueOnce([])
    const wrapper = render(); await flushPromises()
    expect(wrapper.findAll('[data-testid="subscription-card"]')).toHaveLength(0)
    expect(wrapper.get('[data-testid="subscriptions-activity"]').text()).toContain('userSubscriptions.noActiveSubscriptions')
    expect(wrapper.get('.subscriptions-pagination').text()).toContain('userSubscriptions.count')
    expect(wrapper.find('button[aria-label="pagination.next"]').exists()).toBe(false)

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    getSubscriptions.mockRejectedValueOnce(new Error('offline'))
    notifyLocaleChanged(); await flushPromises()
    expect(showError).toHaveBeenCalledWith('userSubscriptions.failedToLoad')
    expect(wrapper.get('[data-testid="subscriptions-activity"]').text()).toContain('userSubscriptions.noActiveSubscriptions')
    expect(wrapper.get('.subscriptions-pagination').text()).toContain('userSubscriptions.count')
    expect(wrapper.find('.animate-spin').exists()).toBe(false)
    consoleError.mockRestore()
  })
})

describe('subscription history', () => {
  // Mixed results keep current cards and their actions. History shows only
  // identification and expiration, including rows with usage or missing group
  // details. Each section pages independently and clamps when refreshed. An
  // expired subscription that becomes active belongs to the current section.
  it('lists expired subscriptions below current cards without usage or renewal controls', async () => {
    const expiresAt = '2026-03-15T12:00:00Z'
    const limited = {
      ...expiredSubscription(3, expiresAt),
      daily_usage_usd: 46.25,
      daily_window_start: '2026-03-15T00:00:00Z',
      group: {
        id: 3, name: 'Previous plan', platform: 'openai', daily_limit_usd: 50
      } as UserSubscription['group']
    }
    const suspended = { ...subscription(2), status: 'suspended', expires_at: expiresAt }
    getSubscriptions.mockResolvedValueOnce([limited, subscription(1), expiredSubscription(4, null), suspended])
    const wrapper = render(); await flushPromises()
    const cards = wrapper.findAll('[data-testid="subscription-card"]')
    const history = wrapper.get('[data-testid="subscription-history"]')

    expect(cards.map(card => card.get('h3').text())).toEqual(['Group #1', 'Group #2'])
    expect(cards[0].text()).toContain('userSubscriptions.unlimited')
    expect(cards[0].find('button').exists()).toBe(true)
    expect(cards[1].text()).toContain('userSubscriptions.status.suspended')
    expect(cards[1].find('button').exists()).toBe(false)
    expect(cards[1].element.compareDocumentPosition(history.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(history.findAll('tbody tr')).toHaveLength(2)
    expect(history.get('tbody tr').findAll('td').map(cell => cell.attributes('data-field'))).toEqual(['name', 'platform', 'status', 'expires_at'])
    expect(history.text()).toContain('Previous plan')
    expect(history.text()).toContain('OpenAI')
    expect(history.text()).toContain('userSubscriptions.status.expired')
    expect(history.get('time').attributes('datetime')).toBe(expiresAt)
    expect(history.get('time').text()).toContain('2026')
    expect(history.findAll('time')).toHaveLength(1)
    expect(history.text()).toContain('Group #4')
    expect(history.text()).not.toContain('46.25')
    expect(history.text()).not.toContain('userSubscriptions.unlimited')
    expect(history.find('button').exists()).toBe(false)
  })

  it('paginates by expiration independently and moves a renewed subscription back on refresh', async () => {
    const old = Array.from({ length: 10 }, (_, index) =>
      expiredSubscription(21 + index, `2026-02-${String(index + 1).padStart(2, '0')}T12:00:00Z`))
    getSubscriptions.mockResolvedValueOnce([...subscriptions(10), ...old])
    const wrapper = render(); await flushPromises()
    const history = () => wrapper.get('[data-testid="subscription-history"]')
    const currentPager = () => wrapper.get('.subscriptions-pagination')
    const names = () => history().findAll('tbody td[data-field="name"]').map(cell => cell.text())

    expect(names()).toEqual(['Group #30', 'Group #29', 'Group #28', 'Group #27', 'Group #26', 'Group #25', 'Group #24', 'Group #23', 'Group #22'])
    await history().get('button[aria-label="Page 2"]').trigger('click')
    expect(names()).toEqual(['Group #21'])
    expect(wrapper.findAll('[data-testid="subscription-card"]')).toHaveLength(9)
    await currentPager().get('button[aria-label="Page 2"]').trigger('click')
    expect(wrapper.get('[data-testid="subscription-card"] h3').text()).toBe('Group #10')
    expect(names()).toEqual(['Group #21'])
    expect(getSubscriptions).toHaveBeenCalledTimes(1)

    getSubscriptions.mockResolvedValueOnce([subscription(21), old[1]])
    notifyLocaleChanged(); await flushPromises()
    expect(wrapper.get('[data-testid="subscription-card"] h3').text()).toBe('Group #21')
    expect(names()).toEqual(['Group #22'])
    expect(history().find('button[aria-label="Page 2"]').exists()).toBe(false)
    expect(currentPager().get('button[aria-current="page"]').text()).toBe('1')
    expect(push).not.toHaveBeenCalled()
  })

  it('shows the current empty state alongside history and hides the history section when empty', async () => {
    getSubscriptions.mockResolvedValueOnce([expiredSubscription(1, '2026-02-01T12:00:00Z')])
    const wrapper = render(); await flushPromises()
    expect(wrapper.find('[data-testid="subscription-card"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('userSubscriptions.noActiveSubscriptions')
    expect(wrapper.get('[data-testid="subscription-history"]').text()).toContain('Group #1')

    getSubscriptions.mockResolvedValueOnce([subscription(1)])
    notifyLocaleChanged(); await flushPromises()
    expect(wrapper.find('[data-testid="subscription-history"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="subscription-card"] h3').text()).toBe('Group #1')
  })
})
