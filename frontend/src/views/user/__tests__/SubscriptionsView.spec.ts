import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import SubscriptionsView from '../SubscriptionsView.vue'
import type { UserSubscription } from '@/types'
import { notifyLocaleChanged } from '@/utils/localeRefresh'

const { getSubscriptions, push, showError } = vi.hoisted(() => ({ getSubscriptions: vi.fn(), push: vi.fn(), showError: vi.fn() }))
vi.mock('@/api/subscriptions', () => ({ default: { getMySubscriptions: getSubscriptions } }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ cachedPublicSettings: null, showError }) }))
vi.mock('vue-i18n', async original => ({ ...await original<typeof import('vue-i18n')>(), useI18n: () => ({
  t: (key: string, params?: Record<string, unknown>) => key === 'userSubscriptions.count' ? `${params?.count} subscriptions` : key,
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

describe('user subscription cards', () => {
  // Show all cards in order, even beyond nine. Empty and failed loads have no
  // footer. Only an explicit renewal navigates, including on the last card.
  it('shows all 28 cards beneath a fixed heading without pagination', async () => {
    const wrapper = render(); await flushPromises()
    expect(wrapper.getComponent({ name: 'AppLayout' }).props('workspace')).toBe(true)
    const activity = wrapper.get('[data-testid="subscriptions-activity"]')
    const heading = wrapper.get('[data-testid="subscriptions-heading"]')
    expect(activity.element.contains(heading.element)).toBe(false)
    expect(activity.findAll('[data-testid="subscription-card"] h3').map(title => title.text())).toEqual(
      Array.from({ length: 28 }, (_, index) => `Group #${index + 1}`)
    )
    expect(activity.text()).toContain('28 subscriptions')
    expect(wrapper.text()).not.toContain('userSubscriptions.pageSize')
    expect(wrapper.find('.pagination-container').exists()).toBe(false)
    expect(wrapper.find('[role="combobox"]').exists()).toBe(false)
    expect(getSubscriptions).toHaveBeenCalledTimes(1)
    expect(push).not.toHaveBeenCalled()
  })

  it('renews the last subscription and replaces all cards on reload', async () => {
    const wrapper = render(); await flushPromises()
    await wrapper.findAll('[data-testid="subscription-card"]')[27].get('button').trigger('click')
    expect(push).toHaveBeenCalledWith({ path: '/purchase', query: { tab: 'subscription', group: '28' } })
    getSubscriptions.mockResolvedValueOnce(subscriptions(10))
    notifyLocaleChanged(); await flushPromises()
    const cards = wrapper.findAll('[data-testid="subscription-card"]')
    expect(cards).toHaveLength(10)
    expect(cards[9].get('h3').text()).toBe('Group #10')
    expect(push).toHaveBeenCalledTimes(1)
  })

  it('keeps the empty state inside the scroll area without a footer', async () => {
    getSubscriptions.mockResolvedValueOnce([])
    const wrapper = render(); await flushPromises()
    expect(wrapper.findAll('[data-testid="subscription-card"]')).toHaveLength(0)
    expect(wrapper.get('[data-testid="subscriptions-activity"]').text()).toContain('userSubscriptions.noActiveSubscriptions')
    expect(wrapper.find('footer, .pagination-container').exists()).toBe(false)
  })

  it('reports a failed load without adding a footer or navigating', async () => {
    expectConsoleDiagnostic('error', 'Failed to load subscriptions:')
    getSubscriptions.mockRejectedValueOnce(new Error('offline'))
    const wrapper = render(); await flushPromises()
    expect(showError).toHaveBeenCalledWith('userSubscriptions.failedToLoad')
    expect(wrapper.find('footer, .pagination-container, [data-testid="subscription-history"]').exists()).toBe(false)
    expect(push).not.toHaveBeenCalled()
  })
})

describe('subscription history', () => {
  // Mixed results keep current cards and their actions. History shows only
  // identification and expiration, including rows with usage or missing group
  // details. All history follows the last card in descending expiration order.
  // A renewed subscription returns to the current section on refresh.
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

  it('places all expired rows after every current card and moves renewed plans back on refresh', async () => {
    const old = Array.from({ length: 10 }, (_, index) =>
      expiredSubscription(21 + index, `2026-02-${String(index + 1).padStart(2, '0')}T12:00:00Z`))
    getSubscriptions.mockResolvedValueOnce([...old, ...subscriptions(10)])
    const wrapper = render(); await flushPromises()
    const history = () => wrapper.get('[data-testid="subscription-history"]')
    const cards = wrapper.findAll('[data-testid="subscription-card"]')
    const names = () => history().findAll('tbody td[data-field="name"]').map(cell => cell.text())

    expect(cards).toHaveLength(10)
    expect(cards[9].element.compareDocumentPosition(history().element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(names()).toEqual(['Group #30', 'Group #29', 'Group #28', 'Group #27', 'Group #26', 'Group #25', 'Group #24', 'Group #23', 'Group #22', 'Group #21'])
    expect(history().text()).toContain('10 subscriptions')
    expect(wrapper.find('.pagination-container').exists()).toBe(false)
    expect(getSubscriptions).toHaveBeenCalledTimes(1)

    getSubscriptions.mockResolvedValueOnce([subscription(21), old[1]])
    notifyLocaleChanged(); await flushPromises()
    expect(wrapper.get('[data-testid="subscription-card"] h3').text()).toBe('Group #21')
    expect(names()).toEqual(['Group #22'])
    expect(wrapper.findAll('[data-testid="subscription-card"]')).toHaveLength(1)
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
