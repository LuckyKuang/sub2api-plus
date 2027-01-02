import type { ComponentProps } from 'react'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GroupPlatform, PublicSettings } from '@/types'
import { useAppStore } from '@/stores/app'
import { GroupBadge } from '../GroupBadge'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${Object.values(params).join(',')}` : key,
  }),
}))

vi.mock('../PlatformIcon', () => ({
  PlatformIcon: ({ platform }: { platform?: string }) => (
    <i data-testid="platform-icon" data-platform={platform} />
  ),
}))

type BadgeProps = ComponentProps<typeof GroupBadge>

function mountBadge(props: Partial<BadgeProps> = {}) {
  return render(<GroupBadge name="Group A" platform="openai" {...props} />)
}

afterEach(() => {
  cleanup()
  useAppStore.setState({ cachedPublicSettings: null })
})

describe('GroupBadge label and rate presentation', () => {
  it('shows the standard multiplier and platform logo while allowing full-width wrapping on request', () => {
    const badge = mountBadge({ rateMultiplier: 1.5 })
    expect(badge.container.textContent).toContain('Group A')
    expect(badge.container.textContent).toContain('1.5x')
    expect(
      badge.container.querySelector('[data-testid="platform-icon"]')?.getAttribute('data-platform')
    ).toBe('openai')
    expect(badge.container.querySelector('span.truncate')).not.toBeNull()
    badge.unmount()

    const wrapping = mountBadge({ rateMultiplier: 1.5, truncate: false })
    expect(wrapping.container.querySelector('span.min-w-0')).not.toBeNull()
    expect(wrapping.container.querySelector('span.truncate')).toBeNull()
  })

  it('shows both the original rate and the user-specific rate only when they differ', () => {
    const custom = mountBadge({ rateMultiplier: 2, userRateMultiplier: 1.25 })
    expect(custom.container.textContent).toContain('2x')
    expect(custom.container.textContent).toContain('1.25x')
    expect(custom.container.querySelector('span.line-through')?.textContent).toBe('2x')
    expect(custom.container.querySelector('span.font-bold')?.textContent).toBe('1.25x')
    custom.unmount()

    const same = mountBadge({ rateMultiplier: 2, userRateMultiplier: 2 })
    expect(same.container.querySelector('span.line-through')).toBeNull()
    expect(same.container.textContent).toContain('2x')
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
    expect(badge.container.textContent).not.toContain('2x')
    expect(badge.container.textContent).not.toContain('09:00-18:00')
  })

  it('renders subscription duration states and respects alwaysShowRate', () => {
    const noDays = mountBadge({ subscriptionType: 'subscription', rateMultiplier: 2 })
    expect(noDays.container.textContent).toContain('groups.subscription')
    noDays.unmount()

    const alwaysRate = mountBadge({
      subscriptionType: 'subscription',
      rateMultiplier: 2,
      alwaysShowRate: true,
    })
    expect(alwaysRate.container.textContent).toContain('2x')
    alwaysRate.unmount()

    const expired = mountBadge({ subscriptionType: 'subscription', daysRemaining: 0 })
    expect(expired.container.textContent).toContain('admin.users.expired')
    expect(expired.container.innerHTML).toContain('bg-red-200/80')
    expired.unmount()

    const negative = mountBadge({ subscriptionType: 'subscription', daysRemaining: -1 })
    expect(negative.container.textContent).toContain('admin.users.expired')
    negative.unmount()

    const urgent = mountBadge({ subscriptionType: 'subscription', daysRemaining: 3 })
    expect(urgent.container.textContent).toContain('admin.users.daysRemaining:3')
    expect(urgent.container.innerHTML).toContain('bg-red-200/80')
    urgent.unmount()

    const warning = mountBadge({ subscriptionType: 'subscription', daysRemaining: 4 })
    expect(warning.container.innerHTML).toContain('bg-amber-200/80')
    warning.unmount()

    const normal = mountBadge({ subscriptionType: 'subscription', daysRemaining: 7 })
    expect(normal.container.innerHTML).toContain('bg-amber-200/80')
    normal.unmount()

    const healthy = mountBadge({
      subscriptionType: 'subscription',
      platform: 'openai',
      daysRemaining: 8,
    })
    expect(healthy.container.innerHTML).toContain('bg-emerald-200/60')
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
  ])(
    'uses platform theme colors for %s in subscription and standard badges',
    (platform, subscriptionLabel, subscriptionBadge, standardBadge) => {
      const subscription = mountBadge({
        platform: platform as GroupPlatform,
        subscriptionType: 'subscription',
        daysRemaining: 10,
      })
      expect(subscription.container.innerHTML).toContain(subscriptionLabel)

      const standard = mountBadge({
        platform: platform as GroupPlatform,
        rateMultiplier: 1,
      })
      expect(standard.container.innerHTML).toContain(standardBadge)
      subscription.unmount()
      standard.unmount()
    }
  )

  it('renders the peak-rate window with the server timezone annotation and tooltip', () => {
    useAppStore.setState({
      cachedPublicSettings: { server_utc_offset: '+08:00' } as PublicSettings,
    })
    const badge = mountBadge({
      rateMultiplier: 1,
      peakRateEnabled: true,
      peakStart: '14:00',
      peakEnd: '18:00',
      peakRateMultiplier: 2,
    })
    expect(badge.container.textContent).toContain('14:00-18:00 ×2 (UTC+08:00)')
    expect(
      badge.container.querySelector(
        '[title="common.peakRateTooltip:14:00-18:00 ×2 (UTC+08:00)"]'
      )
    ).not.toBeNull()
    badge.unmount()

    useAppStore.setState({ cachedPublicSettings: null })
    const noTimezone = mountBadge({
      rateMultiplier: 1,
      peakRateEnabled: true,
      peakStart: '14:00',
      peakEnd: '18:00',
    })
    expect(noTimezone.container.textContent).toContain('14:00-18:00 ×1')
    noTimezone.unmount()

    const incompleteWindow = mountBadge({
      rateMultiplier: 1,
      peakRateEnabled: true,
      peakStart: '14:00',
    })
    expect(incompleteWindow.container.textContent).not.toContain('14:00-')
  })
})
