import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import SubscriptionsPage from '../SubscriptionsPage'
import type { UserSubscription } from '@/types'

const api = vi.hoisted(() => ({ list: vi.fn() }))
const notices = vi.hoisted(() => ({ showError: vi.fn() }))
vi.mock('@/api/subscriptions', () => ({ getMySubscriptions: api.list }))
vi.mock('@/stores/app', () => ({
  useAppStore: (selector: (state: object) => unknown) => selector({ showError: notices.showError, cachedPublicSettings: { server_utc_offset: '+08:00' } }),
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key,
    i18n: { language: 'en' },
  }),
}))

// Requirement: active cards show expiration relations, per-window progress and
// reset/quota durations with server-time peak windows; history sorts newest
// first, renders missing metadata safely and paginates independently.
function makeSubscription(overrides: Record<string, unknown> = {}): UserSubscription {
  return {
    id: 1, user_id: 7, group_id: 10, status: 'active', starts_at: new Date(Date.now() - 30 * 86400000).toISOString(),
    created_at: '', updated_at: '', daily_usage_usd: 5, weekly_usage_usd: 20, monthly_usage_usd: 40, five_hour_usage_usd: 3,
    daily_window_start: null, weekly_window_start: null, monthly_window_start: null, five_hour_window_start: null,
    expires_at: new Date(Date.now() + 10 * 86400000).toISOString(),
    group: {
      id: 10, name: 'Plus', platform: 'anthropic', description: 'Claude access', rate_multiplier: 2,
      daily_limit_usd: 10, weekly_limit_usd: 40, monthly_limit_usd: 100, five_hour_limit_usd: 5,
      peak_rate_enabled: true, peak_start: '14:00', peak_end: '18:00', peak_rate_multiplier: 1.5,
    } as UserSubscription['group'],
    ...overrides,
  } as UserSubscription
}

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  return render(<QueryClientProvider client={client}><MemoryRouter><SubscriptionsPage /></MemoryRouter></QueryClientProvider>)
}

beforeEach(() => {
  vi.clearAllMocks()
  api.list.mockResolvedValue([])
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('SubscriptionsPage cards', () => {
  it('renders usage windows, progress bars, peak rate, reset durations and one-time quota expiry', async () => {
    const now = Date.now()
    const sub = makeSubscription({
      five_hour_usage_usd: 4.5, daily_usage_usd: 7.5, weekly_usage_usd: 10, monthly_usage_usd: 50,
      five_hour_window_start: new Date(now - 4 * 3600000).toISOString(),
      daily_window_start: new Date(now - 23 * 3600000).toISOString(),
      weekly_window_start: new Date(now - 167 * 3600000).toISOString(),
      monthly_window_start: new Date(now - 719 * 3600000).toISOString(),
    })
    api.list.mockResolvedValue([sub])
    mount()
    const card = await screen.findByTestId('subscription-card')
    expect(card).toHaveTextContent('Plus')
    expect(card).toHaveTextContent('Claude access')
    expect(card).toHaveTextContent('payment.planCard.rate: ×2')
    expect(card).toHaveTextContent('payment.planCard.peakRate: 14:00-18:00 ×1.5 (UTC+08:00)')
    expect(card).toHaveTextContent('userSubscriptions.fiveHour')
    expect(card).toHaveTextContent('$4.50 / $5.00')
    expect(card.textContent?.match(/userSubscriptions\.resetIn/g)?.length).toBe(4)
    const bars = card.querySelectorAll('.console-data-mark.absolute')
    expect(bars.length).toBeGreaterThanOrEqual(4)
    expect(bars[0].className).toContain('bg-red-500')
    expect(bars[1].className).toContain('bg-orange-500')
    expect(bars[2].className).toContain('bg-green-500')
    expect(bars[3].className).toContain('bg-green-500')
    expect(bars[1].getAttribute('style')).toContain('width')
    expect(card.querySelector('.bg-orange-500')).toBeTruthy()
  })

  it('shows one-time quota duration, active windows and missing/expired/unlimited states', async () => {
    const now = Date.now()
    api.list.mockResolvedValue([
      makeSubscription({
        id: 1, group_id: 10, starts_at: new Date(now - 3600000).toISOString(), expires_at: new Date(now + 13 * 3600000).toISOString(),
        daily_window_start: new Date(now - 2 * 3600000).toISOString(), group: { id: 10, name: 'One day', platform: 'gemini', rate_multiplier: 1, daily_limit_usd: 10 } as never,
      }),
      makeSubscription({
        id: 2, group_id: 11, expires_at: new Date(now + 2 * 86400000).toISOString(),
        group: { id: 11, name: 'Unlimited', platform: 'openai', rate_multiplier: 1, five_hour_limit_usd: null, daily_limit_usd: 0, weekly_limit_usd: null, monthly_limit_usd: null } as never,
      }),
      makeSubscription({
        id: 3, group_id: 12, expires_at: null, status: 'active',
        group: { id: 12, name: 'No expiry', platform: 'antigravity', rate_multiplier: 1, daily_limit_usd: 5, five_hour_limit_usd: 5 } as never,
      }),
      makeSubscription({
        id: 4, group_id: 13, expires_at: new Date(now - 86400000).toISOString(),
        group: { id: 13, platform: 'zhipu', rate_multiplier: 1, daily_limit_usd: 5 } as never,
      }),
    ])
    mount()
    const cards = await screen.findAllByTestId('subscription-card')
    expect(cards[0]).toHaveTextContent('userSubscriptions.quotaEndsIn:{"time":"')
    expect(cards[1]).toHaveTextContent('userSubscriptions.unlimited')
    expect(cards[1]).toHaveTextContent('userSubscriptions.unlimitedDesc')
    expect(cards[2]).toHaveTextContent('userSubscriptions.noExpiration')
    expect(cards[2]).toHaveTextContent('userSubscriptions.windowNotActive')
    expect(cards[3]).toHaveTextContent('Group #13')
    expect(cards[3]).toHaveTextContent('userSubscriptions.status.expired')
    expect(cards[3].querySelector('.bg-gray-400')).toBeTruthy()
  })

  it('shows loading state before the subscription response resolves', async () => {
    let resolve!: (value: UserSubscription[]) => void
    api.list.mockReturnValue(new Promise(done => { resolve = done }))
    mount()
    expect(screen.getByText('common.loading')).toBeInTheDocument()
    await act(async () => resolve([makeSubscription()]))
    expect(await screen.findByTestId('subscription-card')).toBeInTheDocument()
  })
})

describe('SubscriptionsPage history and pagination', () => {
  it('sorts history newest-first, handles missing metadata and paginates history separately', async () => {
    const now = Date.now()
    const history = Array.from({ length: 10 }, (_, index) => makeSubscription({
      id: index + 1, group_id: index + 1, status: 'expired',
      expires_at: index === 0 ? null : new Date(now - (index + 1) * 86400000).toISOString(),
      group: index === 0 ? undefined : { id: index + 1, name: `Old ${index + 1}`, platform: index % 2 ? 'openai' : 'anthropic', rate_multiplier: 1 } as never,
    }))
    api.list.mockResolvedValue(history)
    mount()
    const section = await screen.findByTestId('subscription-history')
    const rows = section.querySelectorAll('tbody tr')
    expect(rows).toHaveLength(9)
    expect(section).not.toHaveTextContent('Group #1')
    expect(screen.getByText('userSubscriptions.count:{"count":10}')).toBeInTheDocument()
    fireEvent.click(within(section).getAllByRole('button', { name: /"page":2/ })[0])
    expect(section.querySelectorAll('tbody tr')).toHaveLength(1)
    expect(section).toHaveTextContent('Group #1')
    expect(section).toHaveTextContent('–')
  })

  it('renders the empty history footer when there are no subscriptions', async () => {
    mount()
    expect(await screen.findByText('userSubscriptions.noActiveSubscriptions')).toBeInTheDocument()
    expect(screen.getByText('userSubscriptions.count:{"count":0}')).toBeInTheDocument()
    expect(notices.showError).not.toHaveBeenCalled()
  })

  // Approved user review: exactly nine active subscriptions per page, in the
  // existing order; the final partial page remains reachable and fixed chrome
  // stays outside the scrolling activity area.
  it('paginates 28 subscriptions as 9, 9, 9 and 1 with fixed header and footer', async () => {
    api.list.mockResolvedValue(Array.from({ length: 28 }, (_, index) => makeSubscription({
      id: index + 1, group_id: index + 1,
      group: { id: index + 1, name: `Group #${index + 1}`, platform: 'openai', rate_multiplier: 1 } as UserSubscription['group'],
    })))
    mount()
    const cards = await screen.findAllByTestId('subscription-card')
    expect(cards).toHaveLength(9)
    const heading = screen.getByTestId('subscriptions-heading')
    const activity = screen.getByTestId('subscriptions-activity')
    const pager = document.querySelector<HTMLElement>('.subscriptions-pagination')!
    expect(activity.contains(heading)).toBe(false)
    expect(activity.contains(pager)).toBe(false)
    expect(Array.from(activity.querySelectorAll('[data-testid="subscription-card"] h3')).map(node => node.textContent)).toEqual([
      'Group #1', 'Group #2', 'Group #3', 'Group #4', 'Group #5', 'Group #6', 'Group #7', 'Group #8', 'Group #9',
    ])
    for (const number of [2, 3]) {
      fireEvent.click(within(pager.querySelector('.pagination-desktop')!).getByText(String(number)))
      expect(screen.getAllByTestId('subscription-card')).toHaveLength(9)
    }
    fireEvent.click(within(pager.querySelector('.pagination-desktop')!).getByText('4'))
    expect(screen.getAllByTestId('subscription-card')).toHaveLength(1)
    expect(screen.getByTestId('subscription-card')).toHaveTextContent('Group #28')
    expect(within(pager.querySelector('.pagination-desktop')!).getByRole('button', { name: /nextPage/ })).toBeDisabled()
    expect(api.list).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('shows the current empty state alongside history and hides the history section when empty', async () => {
    const now = Date.now()
    const expired = makeSubscription({
      id: 1, group_id: 1, status: 'expired', expires_at: new Date(now - 86400000).toISOString(),
      group: { id: 1, name: 'Old plan', platform: 'openai', rate_multiplier: 1 } as UserSubscription['group'],
    })
    const active = makeSubscription({
      id: 2, group_id: 2, status: 'active', expires_at: new Date(now + 86400000).toISOString(),
      group: { id: 2, name: 'Active plan', platform: 'openai', rate_multiplier: 1 } as UserSubscription['group'],
    })
    api.list.mockResolvedValueOnce([expired]).mockResolvedValueOnce([active])
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
    render(<QueryClientProvider client={client}><MemoryRouter><SubscriptionsPage /></MemoryRouter></QueryClientProvider>)
    expect(await screen.findByText('userSubscriptions.noActiveSubscriptions')).toBeInTheDocument()
    expect(screen.queryByTestId('subscription-card')).not.toBeInTheDocument()
    expect(await screen.findByTestId('subscription-history')).toHaveTextContent('Old plan')

    await act(async () => { await client.invalidateQueries({ queryKey: ['user'] }) })
    expect(await screen.findByText('Active plan')).toBeInTheDocument()
    expect(screen.queryByTestId('subscription-history')).not.toBeInTheDocument()
  })
})
