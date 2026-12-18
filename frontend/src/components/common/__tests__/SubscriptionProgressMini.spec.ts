import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import SubscriptionProgressMini from '../SubscriptionProgressMini.vue'

const { store, flags, fetchActiveSubscriptions } = vi.hoisted(() => ({
  store: {
    activeSubscriptions: [] as unknown[],
    hasActiveSubscriptions: false,
    fetchActiveSubscriptions: vi.fn(),
  },
  flags: { subscription: true },
  fetchActiveSubscriptions: vi.fn(),
}))
store.fetchActiveSubscriptions = fetchActiveSubscriptions
vi.mock('@/stores', () => ({ useSubscriptionStore: () => store }))
vi.mock('@/utils/featureFlags', () => ({
  FeatureFlags: { subscription: 'subscription' },
  isFeatureFlagEnabled: (flag: string) => flags[flag as keyof typeof flags],
}))
vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key,
  }),
}))
enableAutoUnmount(afterEach)

function subscription(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    group_id: id,
    group: {
      name: `Group ${id}`,
      daily_limit_usd: 10,
      weekly_limit_usd: null,
      monthly_limit_usd: null,
      five_hour_limit_usd: null,
    },
    daily_usage_usd: 0,
    weekly_usage_usd: 0,
    monthly_usage_usd: 0,
    five_hour_usage_usd: 0,
    expires_at: null,
    ...overrides,
  }
}

function mountMini(props: { inline?: boolean } = {}) {
  return mount(SubscriptionProgressMini, {
    props,
    attachTo: document.body,
    global: {
      stubs: {
        Icon: { template: '<span />' },
        RouterLink: { props: ['to'], emits: ['click'], template: '<a :href="to" @click.prevent="$emit(\'click\', $event)"><slot /></a>' },
        transition: { template: '<div><slot /></div>' },
      },
    },
  })
}

// Requirement: the subscription feature flag gates both the progress entry and
// its fetch; active subscriptions are ordered by usage and expiry urgency.
describe('SubscriptionProgressMini observable subscription state', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    vi.clearAllMocks()
    store.activeSubscriptions = []
    store.hasActiveSubscriptions = false
    flags.subscription = true
    fetchActiveSubscriptions.mockResolvedValue([])
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('hides existing subscriptions and skips fetching when the feature is disabled', async () => {
    flags.subscription = false
    store.activeSubscriptions = [subscription(1)]
    store.hasActiveSubscriptions = true
    const wrapper = mountMini()
    await flushPromises()
    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.find('a').exists()).toBe(false)
    expect(fetchActiveSubscriptions).not.toHaveBeenCalled()
  })

  it('orders the three summary dots by highest usage and clamps limited progress bars', async () => {
    store.activeSubscriptions = [
      subscription(1, { daily_usage_usd: 2 }),
      subscription(2, { daily_usage_usd: 12 }),
      subscription(3, {
        group: { name: 'Weekly', daily_limit_usd: null, weekly_limit_usd: 20, monthly_limit_usd: null, five_hour_limit_usd: null },
        weekly_usage_usd: 15,
      }),
      subscription(4, { daily_usage_usd: 1 }),
    ]
    store.hasActiveSubscriptions = true
    const wrapper = mountMini()
    await wrapper.get('button').trigger('click')
    const dots = wrapper.findAll('.console-data-mark.h-2')
    expect(dots.map(dot => dot.classes())).toEqual([
      expect.arrayContaining(['bg-red-500']),
      expect.arrayContaining(['bg-orange-500']),
      expect.arrayContaining(['bg-green-500']),
    ])
    expect(wrapper.text()).toContain('Group 2')
    expect(wrapper.text()).toContain('Weekly')
    expect(wrapper.text()).toContain('Group 1')
    expect(wrapper.text()).toContain('Group 4')
    const limitedBars = wrapper.findAll('.console-data-mark.h-1\\.5')
    expect(limitedBars[0].attributes('style')).toContain('width: 100%;')
    expect(limitedBars[1].attributes('style')).toContain('width: 75%;')
  })

  it('shows unlimited and expiration boundary labels with their urgency classes', async () => {
    store.activeSubscriptions = [
      subscription(1, {
        group: { name: 'Unlimited', daily_limit_usd: null, weekly_limit_usd: null, monthly_limit_usd: null, five_hour_limit_usd: null },
        expires_at: '2025-12-31T23:59:59Z',
      }),
      subscription(2, { expires_at: '2026-01-01T00:00:00Z' }),
      subscription(3, { expires_at: '2026-01-02T00:00:00Z' }),
      subscription(4, { expires_at: '2026-01-04T00:00:00.001Z' }),
      subscription(5, { expires_at: '2026-01-06T00:00:00.001Z' }),
      subscription(6, { expires_at: '2026-01-08T00:00:00.001Z' }),
    ]
    store.hasActiveSubscriptions = true
    const wrapper = mountMini()
    await wrapper.get('button').trigger('click')
    expect(wrapper.text()).toContain('subscriptionProgress.unlimited')
    expect(wrapper.text()).toContain('subscriptionProgress.expired')
    expect(wrapper.text()).toContain('subscriptionProgress.expiresToday')
    expect(wrapper.text()).toContain('subscriptionProgress.expiresTomorrow')
    expect(wrapper.text()).toContain('subscriptionProgress.daysRemaining:{"days":4}')
    expect(wrapper.text()).toContain('subscriptionProgress.daysRemaining:{"days":6}')
    expect(wrapper.text()).toContain('subscriptionProgress.daysRemaining:{"days":8}')
    const urgency = (key: string) => wrapper.findAll('span').find(span => span.text() === key)!
    expect(urgency('subscriptionProgress.expired').classes()).toContain('text-red-600')
    expect(urgency('subscriptionProgress.expiresToday').classes()).toContain('text-red-600')
    expect(urgency('subscriptionProgress.expiresTomorrow').classes()).toContain('text-red-600')
    expect(urgency('subscriptionProgress.daysRemaining:{"days":4}').classes()).toContain('text-orange-600')
    expect(urgency('subscriptionProgress.daysRemaining:{"days":6}').classes()).toContain('text-orange-600')
    expect(urgency('subscriptionProgress.daysRemaining:{"days":8}').classes()).toContain('surface-muted')
  })

  it('closes on outside click and on the subscriptions link, with inline layout preserved', async () => {
    store.activeSubscriptions = [subscription(1)]
    store.hasActiveSubscriptions = true
    const add = vi.spyOn(document, 'addEventListener')
    const remove = vi.spyOn(document, 'removeEventListener')
    const wrapper = mountMini({ inline: true })
    const clickHandler = add.mock.calls.find(([type]) => type === 'click')?.[1]
    await wrapper.get('button').trigger('click')
    expect(wrapper.find('a').attributes('href')).toBe('/subscriptions')
    expect(wrapper.find('a').classes()).toContain('w-full')
    await wrapper.get('a').trigger('click')
    expect(wrapper.find('a').exists()).toBe(false)

    await wrapper.get('button').trigger('click')
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('a').exists()).toBe(false)
    wrapper.unmount()
    expect(remove).toHaveBeenCalledWith('click', clickHandler)
  })

  it('keeps the summary usable and reports a failed background refresh without an unhandled rejection', async () => {
    store.activeSubscriptions = [subscription(1)]
    store.hasActiveSubscriptions = true
    const error = new Error('offline')
    fetchActiveSubscriptions.mockRejectedValueOnce(error)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const wrapper = mountMini()
    await flushPromises()
    expect(wrapper.get('button').text()).toContain('1')
    expect(consoleError).toHaveBeenCalledWith('Failed to load subscriptions in SubscriptionProgressMini:', error)
  })
})
