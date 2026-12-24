import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { initI18n } from '@/i18n'
import RedeemShopPage from '../RedeemShopPage'

const api = vi.hoisted(() => ({ getCheckoutInfo: vi.fn() }))
vi.mock('@/api/payment', () => ({ paymentAPI: api }))

// Requirement: the embedded redeem shop is shown only for an explicitly enabled
// iframe purchase URL; missing configuration, failed reads and other modes are
// reported as unavailable without rendering an iframe.
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RedeemShopPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeAll(async () => { await initI18n() })
beforeEach(() => { vi.clearAllMocks() })

describe('RedeemShopPage', () => {
  it('renders the sandboxed iframe only for an enabled iframe purchase URL', async () => {
    api.getCheckoutInfo.mockResolvedValue({ data: { redeem_purchase_enabled: true, redeem_purchase_mode: 'iframe', redeem_purchase_url: 'https://shop.example.com/embed' } })
    mount()
    expect(await screen.findByTitle('Buy redeem codes')).toBeInTheDocument()
    const frame = screen.getByTitle('Buy redeem codes')
    expect(frame).toHaveAttribute('src', 'https://shop.example.com/embed')
    expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer')
    expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-forms allow-same-origin allow-popups allow-popups-to-escape-sandbox')
    expect(screen.getByRole('link', { name: 'Open purchase in a new tab' })).toHaveAttribute('href', 'https://shop.example.com/embed')
    expect(screen.getByRole('link', { name: 'Open purchase in a new tab' })).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.getByRole('link', { name: 'Back to recharge/subscription' })).toHaveAttribute('href', '/purchase')
    expect(screen.getByRole('link', { name: 'Go to redemption' })).toHaveAttribute('href', '/redeem')
  })

  it('shows loading without an iframe until the checkout response resolves', async () => {
    let resolve!: (value: { data: { redeem_purchase_enabled: boolean; redeem_purchase_mode: string; redeem_purchase_url: string } }) => void
    api.getCheckoutInfo.mockReturnValue(new Promise(done => { resolve = done }))
    mount()
    expect(screen.getByText('Loading...')).toBeInTheDocument()
    expect(screen.queryByTitle('Buy redeem codes')).not.toBeInTheDocument()
    resolve({ data: { redeem_purchase_enabled: true, redeem_purchase_mode: 'iframe', redeem_purchase_url: 'https://shop.example.com/embed' } })
    expect(await screen.findByTitle('Buy redeem codes')).toBeInTheDocument()
  })

  it.each([
    ['disabled', { redeem_purchase_enabled: false, redeem_purchase_mode: 'iframe', redeem_purchase_url: 'https://shop.example.com/embed' }],
    ['new-tab mode', { redeem_purchase_enabled: true, redeem_purchase_mode: 'new_tab', redeem_purchase_url: 'https://shop.example.com/embed' }],
    ['missing URL', { redeem_purchase_enabled: true, redeem_purchase_mode: 'iframe', redeem_purchase_url: '' }],
  ])('reports purchase as unavailable for %s', async (_label, data) => {
    api.getCheckoutInfo.mockResolvedValue({ data })
    mount()
    expect(await screen.findByRole('alert')).toHaveTextContent('The purchase entry is disabled or unavailable.')
    expect(screen.queryByTitle('Buy redeem codes')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Open purchase in a new tab' })).not.toBeInTheDocument()
  })

  it('reports unavailable on a failed checkout read without rendering an iframe', async () => {
    api.getCheckoutInfo.mockRejectedValue(new Error('offline'))
    mount()
    expect(await screen.findByRole('alert')).toHaveTextContent('The purchase entry is disabled or unavailable.')
    expect(screen.queryByTitle('Buy redeem codes')).not.toBeInTheDocument()
    await waitFor(() => expect(api.getCheckoutInfo).toHaveBeenCalledTimes(1))
  })
})
