import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ErrorBoundary } from '@/app/ErrorBoundary'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import GroupCapacityBadge from '@/components/common/GroupCapacityBadge'
import QuotaBadge from '@/components/account/QuotaBadge'
import ToggleSwitch from '@/components/payment/ToggleSwitch'
import { SubscriptionProgressMini } from '@/components/common/SubscriptionProgressMini'
import { useSubscriptionStore } from '@/stores/subscriptions'
import { useAppStore } from '@/stores/app'
import { renderWithLocale } from '@/features/auth/__tests__/helpers'
import type { PublicSettings, UserSubscription } from '@/types'

afterEach(() => {
  vi.restoreAllMocks()
  useSubscriptionStore.getState().clear()
})

describe('shared status primitives', () => {
  it('announces loading and applies the requested size and color', () => {
    const { rerender } = render(<LoadingSpinner />)
    expect(screen.getByRole('status', { name: 'Loading' })).toHaveClass('w-8', 'h-8', 'text-primary-500')
    rerender(<LoadingSpinner size="xl" color="white" />)
    expect(screen.getByRole('status', { name: 'Loading' })).toHaveClass('w-16', 'h-16', 'border-4', 'text-white')
  })

  it('shows capacity chips only for configured session and RPM limits and marks exhaustion', () => {
    const { container } = render(<GroupCapacityBadge concurrencyUsed={2} concurrencyMax={2} sessionsUsed={1} sessionsMax={3} rpmUsed={4} rpmMax={5} />)
    expect(screen.getAllByText('2')).toHaveLength(2)
    expect(screen.getByText('1')).toBeInTheDocument()
    expect(screen.getByText('4')).toBeInTheDocument()
    expect(container.querySelectorAll('[class*="bg-red-100"]')).toHaveLength(1)
    expect(container.querySelectorAll('[class*="bg-yellow-100"]')).toHaveLength(2)
  })

  it('renders quota warning and exceeded states with precise values and labels', async () => {
    const { rerender } = await renderWithLocale(<QuotaBadge used={79.99} limit={100} label="Daily" />)
    expect(screen.getByTitle('Quota normal')).toHaveClass('bg-emerald-100/[0.15]')
    expect(screen.getByText('Daily')).toBeInTheDocument()
    expect(screen.getByText('$79.99')).toBeInTheDocument()
    rerender(<QuotaBadge used={80} limit={100} />)
    expect(screen.getByTitle('Quota normal')).toHaveClass('bg-yellow-100/[0.15]')
    rerender(<QuotaBadge used={100} limit={100} />)
    expect(screen.getByTitle('Quota exceeded, account paused')).toHaveClass('bg-red-100/[0.15]')
  })

  it('emits a toggle without mutating the controlled checked value', () => {
    const onToggle = vi.fn()
    const { rerender } = render(<ToggleSwitch label="Enabled" checked={false} onToggle={onToggle} />)
    fireEvent.click(screen.getByRole('switch', { name: 'Enabled' }))
    expect(onToggle).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('switch', { name: 'Enabled' })).toHaveAttribute('aria-checked', 'false')
    rerender(<ToggleSwitch label="Enabled" checked onToggle={onToggle} />)
    expect(screen.getByRole('switch', { name: 'Enabled' })).toHaveAttribute('aria-checked', 'true')
  })
})

describe('ErrorBoundary', () => {
  it('renders children until an error and exposes a reload action for ordinary failures', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    function Broken(): JSX.Element { throw new Error('render failed') }
    render(<ErrorBoundary><Broken /></ErrorBoundary>)
    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument()
    expect(screen.getByText('render failed')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument()
  })
})

describe('SubscriptionProgressMini', () => {
  const baseSettings = { subscription_enabled: true } as PublicSettings

  function subscription(id: number, overrides: Record<string, unknown> = {}): UserSubscription {
    return {
      id, group_id: 1, status: 'active', daily_usage_usd: 1, weekly_usage_usd: 2,
      monthly_usage_usd: 3, five_hour_usage_usd: 4, expires_at: null,
      group: { id: 1, name: `Group ${id}`, daily_limit_usd: 10, weekly_limit_usd: 20, monthly_limit_usd: 30, five_hour_limit_usd: 40 },
      ...overrides,
    } as UserSubscription
  }

  it('hides when the feature is disabled or no active subscription exists', async () => {
    useAppStore.setState({ cachedPublicSettings: { ...baseSettings, subscription_enabled: false } })
    useSubscriptionStore.setState({ activeSubscriptions: [subscription(1)], loaded: true, lastFetchedAt: Date.now() })
    const view = await renderWithLocale(<SubscriptionProgressMini />)
    expect(view.container).toBeEmptyDOMElement()
    useAppStore.setState({ cachedPublicSettings: baseSettings })
    useSubscriptionStore.setState({ activeSubscriptions: [] })
    const empty = await renderWithLocale(<SubscriptionProgressMini />)
    expect(empty.container).toBeEmptyDOMElement()
  })

  it('sorts by highest utilization, caps visible dots, and closes on outside click', async () => {
    useAppStore.setState({ cachedPublicSettings: baseSettings })
    useSubscriptionStore.setState({
      activeSubscriptions: [subscription(1), subscription(2, { daily_usage_usd: 9 }), subscription(3), subscription(4)],
      loaded: true, lastFetchedAt: Date.now(),
    })
    await renderWithLocale(<SubscriptionProgressMini />)
    const trigger = screen.getByTitle('View subscription details')
    expect(trigger).toHaveTextContent('4')
    expect(trigger.querySelectorAll('.console-data-mark')).toHaveLength(3)
    fireEvent.click(trigger)
    expect(screen.getByText('Group 2')).toBeInTheDocument()
    expect(screen.getByText('$9.00/$10.00')).toBeInTheDocument()
    fireEvent.click(document.body)
    expect(screen.queryByText('Group 2')).not.toBeInTheDocument()
  })

  it('keeps the summary usable and reports a failed background refresh without an unhandled rejection', async () => {
    const api = await import('@/api/subscriptions')
    const getActive = vi.spyOn(api, 'getActiveSubscriptions').mockRejectedValueOnce(new Error('offline'))
    useAppStore.setState({ cachedPublicSettings: baseSettings })
    useSubscriptionStore.setState({
      activeSubscriptions: [subscription(1)], loaded: false, lastFetchedAt: null,
    })
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await renderWithLocale(<SubscriptionProgressMini />)
    await vi.waitFor(() => expect(consoleError).toHaveBeenCalledWith('Failed to load subscriptions in SubscriptionProgressMini:', expect.objectContaining({ message: 'offline' })))
    expect(screen.getByTitle('View subscription details')).toHaveTextContent('1')
    expect(getActive).toHaveBeenCalled()
  })

  it('renders unlimited subscriptions and relative expiry labels', async () => {
    useAppStore.setState({ cachedPublicSettings: baseSettings })
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
    useSubscriptionStore.setState({
      activeSubscriptions: [subscription(1, {
        group: { id: 1, name: 'Unlimited' }, expires_at: tomorrow,
      })], loaded: true, lastFetchedAt: Date.now(),
    })
    await renderWithLocale(<SubscriptionProgressMini inline />)
    fireEvent.click(screen.getByTitle('View subscription details'))
    expect(screen.getAllByText('Unlimited')).toHaveLength(2)
    expect(screen.getByText('Expires tomorrow')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View all subscriptions' })).toHaveAttribute('href', '/subscriptions')
  })
})
