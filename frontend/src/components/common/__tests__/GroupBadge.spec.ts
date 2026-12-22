import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import GroupBadge from '../GroupBadge.vue'

const appStore = vi.hoisted(() => ({
  cachedPublicSettings: null as { server_utc_offset?: string } | null,
}))

vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${Object.values(params).join(',')}` : key,
  }),
}))

vi.mock('@/stores/app', () => ({
  useAppStore: () => appStore,
}))

const PlatformIconStub = {
  props: ['platform', 'size'],
  template: '<i data-testid="platform-icon" :data-platform="platform" />',
}

function mountBadge(props: Record<string, unknown> = {}) {
  return mount(GroupBadge, {
    props: { name: 'Group A', platform: 'openai', ...props },
    global: { stubs: { PlatformIcon: PlatformIconStub } },
  })
}

afterEach(() => {
  appStore.cachedPublicSettings = null
})

describe('GroupBadge label and rate presentation', () => {
  it('shows the standard multiplier and platform logo while allowing full-width wrapping on request', () => {
    const badge = mountBadge({ rateMultiplier: 1.5 })
    expect(badge.text()).toContain('Group A')
    expect(badge.text()).toContain('1.5x')
    expect(badge.get('[data-testid="platform-icon"]').attributes('data-platform')).toBe('openai')
    expect(badge.find('span.truncate').exists()).toBe(true)

    const wrapping = mountBadge({ rateMultiplier: 1.5, truncate: false })
    expect(wrapping.find('span.min-w-0').exists()).toBe(true)
    expect(wrapping.find('span.truncate').exists()).toBe(false)
  })

  it('shows both the original rate and the user-specific rate only when they differ', () => {
    const custom = mountBadge({ rateMultiplier: 2, userRateMultiplier: 1.25 })
    expect(custom.text()).toContain('2x')
    expect(custom.text()).toContain('1.25x')
    expect(custom.find('span.line-through').text()).toBe('2x')
    expect(custom.find('span.font-bold').text()).toBe('1.25x')

    const same = mountBadge({ rateMultiplier: 2, userRateMultiplier: 2 })
    expect(same.find('span.line-through').exists()).toBe(false)
    expect(same.text()).toContain('2x')
  })

  it('hides the label and peak rate when showRate is disabled', () => {
    const badge = mountBadge({
      rateMultiplier: 2,
      showRate: false,
      peakRateEnabled: true,
      peakStart: '09:00',
      peakEnd: '18:00',
      peakRateMultiplier: 2,
    })
    expect(badge.text()).not.toContain('2x')
    expect(badge.text()).not.toContain('09:00-18:00')
  })

  it('renders subscription duration states and respects alwaysShowRate', () => {
    const noDays = mountBadge({ subscriptionType: 'subscription', rateMultiplier: 2 })
    expect(noDays.text()).toContain('groups.subscription')

    const alwaysRate = mountBadge({
      subscriptionType: 'subscription',
      rateMultiplier: 2,
      alwaysShowRate: true,
    })
    expect(alwaysRate.text()).toContain('2x')

    const expired = mountBadge({ subscriptionType: 'subscription', daysRemaining: 0 })
    expect(expired.text()).toContain('admin.users.expired')
    expect(expired.html()).toContain('bg-red-200/80')

    const negative = mountBadge({ subscriptionType: 'subscription', daysRemaining: -1 })
    expect(negative.text()).toContain('admin.users.expired')

    const urgent = mountBadge({ subscriptionType: 'subscription', daysRemaining: 3 })
    expect(urgent.text()).toContain('admin.users.daysRemaining:3')
    expect(urgent.html()).toContain('bg-red-200/80')

    const warning = mountBadge({ subscriptionType: 'subscription', daysRemaining: 4 })
    expect(warning.html()).toContain('bg-amber-200/80')

    const normal = mountBadge({ subscriptionType: 'subscription', daysRemaining: 7 })
    expect(normal.html()).toContain('bg-amber-200/80')

    const healthy = mountBadge({ subscriptionType: 'subscription', platform: 'openai', daysRemaining: 8 })
    expect(healthy.html()).toContain('bg-emerald-200/60')
  })

  it.each([
    ['anthropic', 'bg-orange-200/60', 'bg-orange-100/[0.15]', 'bg-amber-50/[0.15]'],
    ['openai', 'bg-emerald-200/60', 'bg-emerald-100/[0.15]', 'bg-green-50/[0.15]'],
    ['gemini', 'bg-blue-200/60', 'bg-blue-100/[0.15]', 'bg-sky-50/[0.15]'],
    ['antigravity', 'bg-purple-200/60', 'bg-purple-100/[0.15]', 'bg-fuchsia-50/[0.15]'],
    ['grok', 'bg-zinc-300/70', 'bg-zinc-200', 'bg-zinc-100'],
    ['kimi', 'bg-pink-200/60', 'bg-pink-100/[0.15]', 'bg-pink-50/[0.15]'],
    ['zhipu', 'bg-indigo-200/60', 'bg-indigo-100/[0.15]', 'bg-indigo-50/[0.15]'],
    ['deepseek', 'bg-teal-200/60', 'bg-teal-100/[0.15]', 'bg-teal-50/[0.15]'],
    ['stepfun', 'bg-cyan-200/60', 'bg-cyan-100/[0.15]', 'bg-cyan-50/[0.15]'],
    ['minimax', 'bg-rose-200/60', 'bg-rose-100/[0.15]', 'bg-rose-50/[0.15]'],
    ['composite', 'bg-cyan-200/70', 'bg-cyan-100/[0.15]', 'bg-cyan-50/[0.15]'],
    ['unknown-platform', 'bg-violet-200/60', 'bg-violet-100/[0.15]', 'bg-emerald-100/[0.15]'],
  ])('uses platform theme colors for %s in subscription and standard badges', async (platform, subscriptionLabel, subscriptionBadge, standardBadge) => {
    const subscription = mountBadge({ platform, subscriptionType: 'subscription', daysRemaining: 10 })
    expect(subscription.html()).toContain(subscriptionLabel)

    const standard = mountBadge({ platform, rateMultiplier: 1 })
    expect(standard.html()).toContain(standardBadge)
    subscription.unmount()
    standard.unmount()
  })

  it('renders the peak-rate window with the server timezone annotation and tooltip', () => {
    appStore.cachedPublicSettings = { server_utc_offset: '+08:00' }
    const badge = mountBadge({
      rateMultiplier: 1,
      peakRateEnabled: true,
      peakStart: '14:00',
      peakEnd: '18:00',
      peakRateMultiplier: 2,
    })
    expect(badge.text()).toContain('14:00-18:00 ×2 (UTC+08:00)')
    expect(badge.find(`[title="common.peakRateTooltip:14:00-18:00 ×2 (UTC+08:00)"]`).exists()).toBe(true)

    appStore.cachedPublicSettings = null
    const noTimezone = mountBadge({
      rateMultiplier: 1,
      peakRateEnabled: true,
      peakStart: '14:00',
      peakEnd: '18:00',
    })
    expect(noTimezone.text()).toContain('14:00-18:00 ×1')

    const incompleteWindow = mountBadge({
      rateMultiplier: 1,
      peakRateEnabled: true,
      peakStart: '14:00',
    })
    expect(incompleteWindow.text()).not.toContain('14:00-')
  })
})
