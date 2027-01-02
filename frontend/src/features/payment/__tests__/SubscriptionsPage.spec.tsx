import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import SubscriptionsPage from '../SubscriptionsPage'
import type { UserSubscription } from '@/types'

// Requirement: only active subscriptions offer renewal; expired records are newest-first history;
// all current and historical records render without pagination and failed reads expose no records.
const api = vi.hoisted(() => ({ list: vi.fn() }))
const notices = vi.hoisted(() => ({ showError: vi.fn() }))
vi.mock('@/api/subscriptions', () => ({ getMySubscriptions: api.list }))
vi.mock('@/stores/app', () => ({ useAppStore: (selector: (state: object) => unknown) => selector({ showError: notices.showError, cachedPublicSettings: {} }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, params?: { count?: number }) => params?.count == null ? key : `${key}:${params.count}`, i18n: { language: 'en' } }) }))

const subscription: UserSubscription = {
  id: 1, user_id: 7, group_id: 10, status: 'active', starts_at: '2026-12-01T00:00:00Z', created_at: '', updated_at: '',
  daily_usage_usd: 5, weekly_usage_usd: 20, monthly_usage_usd: 40, five_hour_usage_usd: 3,
  daily_window_start: null, weekly_window_start: null, monthly_window_start: null, five_hour_window_start: null,
  expires_at: '2027-01-01T00:00:00Z', group: { id: 10, name: 'Plus', platform: 'openai', rate_multiplier: 1, daily_limit_usd: 10, weekly_limit_usd: 40, monthly_limit_usd: 100, five_hour_limit_usd: 5 } as UserSubscription['group'],
}
function Location() { const location = useLocation(); return <output data-testid="location">{location.pathname}{location.search}</output> }
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  return render(<QueryClientProvider client={client}><MemoryRouter><SubscriptionsPage /><Location /></MemoryRouter></QueryClientProvider>)
}

beforeEach(() => { vi.clearAllMocks(); api.list.mockResolvedValue([]); vi.spyOn(console, 'error').mockImplementation(() => undefined) })

describe('SubscriptionsPage observable state', () => {
  it('shows the actionable empty state without inventing renewal actions', async () => {
    mount()
    expect(await screen.findByText('userSubscriptions.noActiveSubscriptions')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'payment.renewNow' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('subscription-history')).not.toBeInTheDocument()
    expect(document.querySelector('.subscriptions-pagination')).toBeNull()
    expect(screen.getByTestId('location')).toHaveTextContent('/')
  })

  it('renews the selected group through the subscription tab and preserves its numeric id', async () => {
    api.list.mockResolvedValue([subscription])
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'payment.renewNow' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/purchase?tab=subscription&group=10')
    expect(screen.getByTestId('subscription-card')).toHaveTextContent('Plus')
    expect(screen.getByText('userSubscriptions.fiveHour')).toBeInTheDocument()
    expect(screen.getByText('$3.00 / $5.00')).toBeInTheDocument()
  })

  it('separates expired subscriptions into newest-first history without renewal actions', async () => {
    api.list.mockResolvedValue([
      { ...subscription, id: 2, status: 'expired', expires_at: '2026-10-01T00:00:00Z', group: { ...subscription.group, id: 2, name: 'Older plan' } },
      { ...subscription, id: 3, status: 'expired', expires_at: '2026-12-01T00:00:00Z', group: { ...subscription.group, id: 3, name: 'Newer plan' } },
    ])
    mount()
    const history = await screen.findByTestId('subscription-history')
    const toggle = history.querySelector<HTMLButtonElement>('.subscription-history-toggle')!
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(history.querySelectorAll('[data-testid="subscription-history-item"]')).toHaveLength(0)
    fireEvent.click(toggle)
    const items = history.querySelectorAll('[data-testid="subscription-history-item"]')
    expect(Array.from(items).map(item => item.querySelector('.subscription-history-name')?.textContent)).toEqual([
      'Newer plan', 'Older plan',
    ])
    expect(items[0]).toHaveTextContent('userSubscriptions.expiredOn')
    expect(items[0]).toHaveTextContent('userSubscriptions.buyAgain')
    expect(screen.queryByRole('button', { name: 'payment.renewNow' })).not.toBeInTheDocument()
  })

  it('collapses history by default and toggles the ended list with a buy-again action', async () => {
    api.list.mockResolvedValue([{
      ...subscription, id: 3, group_id: 33, status: 'expired', expires_at: '2026-12-01T00:00:00Z',
      group: { ...subscription.group, id: 33, name: 'Ended plan', platform: 'openai' },
    }])
    mount()
    const history = await screen.findByTestId('subscription-history')
    const toggle = history.querySelector<HTMLButtonElement>('.subscription-history-toggle')!
    expect(history.querySelector('.subscription-history-count')).toHaveTextContent('1')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(history.querySelector('#subscription-history-list')).toBeNull()

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const item = history.querySelector<HTMLElement>('[data-testid="subscription-history-item"]')!
    expect(item).toHaveTextContent('Ended plan')
    expect(item).toHaveTextContent('userSubscriptions.expiredOn')
    fireEvent.click(within(item).getByRole('button', { name: 'userSubscriptions.buyAgain' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/purchase?tab=subscription&group=33')

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(history.querySelector('#subscription-history-list')).toBeNull()
  })

  it('reports a failed read once and leaves no active or historical subscription records', async () => {
    api.list.mockRejectedValue(new Error('offline'))
    mount()
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('userSubscriptions.failedToLoad'))
    expect(notices.showError).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('subscription-card')).not.toBeInTheDocument()
    expect(screen.queryByTestId('subscription-history')).not.toBeInTheDocument()
    expect(document.querySelector('.subscriptions-pagination')).toBeNull()
    expect(screen.getByTestId('location')).toHaveTextContent('/')
  })

  it('renders every current subscription and removes stale cards after refresh', async () => {
    api.list.mockResolvedValue(Array.from({ length: 28 }, (_, index) => ({ ...subscription, id: index + 1, group_id: index + 1, group: { ...subscription.group, id: index + 1, name: `Plan ${index + 1}` } })))
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
    render(<QueryClientProvider client={client}><MemoryRouter><SubscriptionsPage /><Location /></MemoryRouter></QueryClientProvider>)
    await screen.findByText('Plan 1')
    const cards = await screen.findAllByTestId('subscription-card')
    expect(cards).toHaveLength(28)
    expect(screen.getByText('Plan 28')).toBeInTheDocument()
    expect(document.querySelector('.pagination-desktop')).toBeNull()
    fireEvent.click(within(cards[27]).getByRole('button', { name: 'payment.renewNow' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/purchase?tab=subscription&group=28')

    api.list.mockResolvedValue([
      ...Array.from({ length: 27 }, (_, index) => ({ ...subscription, id: index + 1, group_id: index + 1, group: { ...subscription.group, id: index + 1, name: `Plan ${index + 1}` } })),
      { ...subscription, id: 28, group_id: 28, status: 'expired', expires_at: '2026-10-01T00:00:00Z', group: { ...subscription.group, id: 28, name: 'Plan 28' } },
    ])
    await act(async () => { await client.invalidateQueries({ queryKey: ['user'] }) })
    const history = await screen.findByTestId('subscription-history')
    fireEvent.click(history.querySelector('.subscription-history-toggle')!)
    expect(history).toHaveTextContent('Plan 28')
    expect(screen.getAllByTestId('subscription-card')).toHaveLength(27)
    expect(document.querySelector('.pagination-desktop')).toBeNull()
    expect(screen.getByTestId('location')).toHaveTextContent('/purchase?tab=subscription&group=28')
  })
})
