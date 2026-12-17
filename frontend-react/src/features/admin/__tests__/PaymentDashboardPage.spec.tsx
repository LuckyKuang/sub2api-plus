import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PaymentDashboardPage from '../PaymentDashboardPage'
import { renderUser } from '@/features/user/__tests__/helpers'
import { useAppStore } from '@/stores/app'

const mocks = vi.hoisted(() => ({ dashboard: vi.fn() }))
vi.mock('@/api/admin/payment', () => ({ default: { getDashboard: mocks.dashboard } }))
vi.mock('@/components/admin/payment/DailyRevenueChart', () => ({ DailyRevenueChart: () => null }))
vi.mock('@/components/admin/payment/OrderStatsCards', () => ({ OrderStatsCards: () => null }))

const stats = {
  daily_series: [],
  payment_methods: [{ type: 'alipay', count: 2, amount: { USD: 12.5, CNY: 88 } }],
  top_users: { USD: [{ user_id: 2, email: 'second@example.test', amount: 5 }, { user_id: 1, email: 'first@example.test', amount: 10 }] },
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.dashboard.mockResolvedValue({ data: stats })
  useAppStore.getState().clearAllToasts()
})

describe('PaymentDashboardPage requirements', () => {
  it('loads the default 30-day all-source dashboard and sorts currencies and users', async () => {
    await renderUser(<PaymentDashboardPage />)
    expect(await screen.findByText('first@example.test')).toBeInTheDocument()
    expect(mocks.dashboard).toHaveBeenCalledWith(30, '')
    expect(screen.getByText('CN¥88.00')).toBeInTheDocument()
    expect(screen.getByText('$12.50')).toBeInTheDocument()
    expect(screen.getAllByText('USD')).toHaveLength(1)
    expect(screen.getByText('second@example.test')).toBeInTheDocument()
  })

  it('changes days and source through explicit controls and reloads with both filters', async () => {
    const u = userEvent.setup()
    await renderUser(<PaymentDashboardPage />)
    await screen.findByText('first@example.test')
    await u.click(screen.getByRole('button', { name: '7d' }))
    await waitFor(() => expect(mocks.dashboard).toHaveBeenLastCalledWith(7, ''))
    await u.click(screen.getByRole('combobox'))
    await u.click(screen.getByRole('option', { name: 'Redemption order' }))
    await waitFor(() => expect(mocks.dashboard).toHaveBeenLastCalledWith(7, 'redeem'))
  })

  it('shows independent empty states for payment methods and top users', async () => {
    mocks.dashboard.mockResolvedValue({ data: { daily_series: [], payment_methods: [], top_users: { USD: [] } } })
    await renderUser(<PaymentDashboardPage />)
    expect(await screen.findAllByText('No data')).toHaveLength(2)
  })

  it('keeps the prior successful snapshot when a refresh fails and reports the error', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const u = userEvent.setup()
    await renderUser(<PaymentDashboardPage />)
    await screen.findByText('first@example.test')
    mocks.dashboard.mockRejectedValueOnce(new Error('dashboard offline'))
    await u.click(screen.getByTitle('Refresh'))
    await waitFor(() => expect(error).toHaveBeenCalledWith('dashboard offline'))
    expect(screen.getByText('first@example.test')).toBeInTheDocument()
  })

  it('announces loading and disables refresh while the request is pending', async () => {
    let resolve!: (value: { data: typeof stats }) => void
    mocks.dashboard.mockReturnValue(new Promise(value => { resolve = value }))
    const u = userEvent.setup()
    await renderUser(<PaymentDashboardPage />)
    expect(await screen.findByRole('status', { name: /Loading/ })).toBeInTheDocument()
    expect(screen.getByTitle('Refresh')).toBeDisabled()
    resolve({ data: stats })
    await screen.findByText('first@example.test')
    expect(screen.getByTitle('Refresh')).toBeEnabled()
  })
})
