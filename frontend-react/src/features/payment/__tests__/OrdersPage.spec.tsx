import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { setAdminSupportContext, beginSupportTransition, endSupportTransition } from '@/utils/adminSupportContext'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import OrdersPage from '../OrdersPage'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/api/payment', () => ({ paymentAPI: { getMyOrders: vi.fn(), getRefundEligibleProviders: vi.fn(), cancelOrder: vi.fn(), requestRefund: vi.fn() } }))
import { paymentAPI } from '@/api/payment'

// Success/failure/side effects: cancel/refund writes are deduplicated; eligibility
// failures hide refund actions; redeem and unapproved providers cannot refund.
const order = { id: 7, user_id: 1, amount: 20, pay_amount: 20, fee_rate: 0, payment_type: 'alipay', out_trade_no: 'trade', status: 'PENDING', order_type: 'balance', created_at: '2026-01-01', expires_at: '2026-01-02', refund_amount: 0, provider_instance_id: 'provider' }
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter><OrdersPage /></MemoryRouter></QueryClientProvider>)
}
describe('OrdersPage mutations and refund boundaries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(paymentAPI.getMyOrders).mockResolvedValue({ data: { items: [order], total: 1 } } as never)
    vi.mocked(paymentAPI.getRefundEligibleProviders).mockResolvedValue({ data: { provider_instance_ids: ['provider'] } } as never)
  })
  afterEach(() => act(() => { setAdminSupportContext(null); endSupportTransition() }))
  // Support is read-only even during a context change with an open dialog.
  // Redeem credits use USD, including when their numeric amount equals the payment.
  it('disables cancellation and refunds in the assisted order list without making writes', async () => {
    setAdminSupportContext({ userId: 8, actorId: 76 })
    vi.mocked(paymentAPI.getMyOrders).mockResolvedValue({ data: { items: [order, { ...order, id: 8, status: 'COMPLETED' }], total: 2 } } as never)
    mount()
    const cancel = await screen.findByRole('button', { name: 'payment.orders.cancel' })
    const refund = await screen.findByRole('button', { name: 'payment.orders.requestRefund' })
    expect(cancel).toBeDisabled()
    expect(refund).toBeDisabled()
    fireEvent.click(cancel)
    fireEvent.click(refund)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(paymentAPI.cancelOrder).not.toHaveBeenCalled()
    expect(paymentAPI.requestRefund).not.toHaveBeenCalled()
  })
  it('prevents a pending confirmation from writing during a support transition', async () => {
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'payment.orders.cancel' }))
    const confirm = within(screen.getByRole('dialog')).getByRole('button', { name: 'payment.orders.cancel' })
    act(() => beginSupportTransition())
    expect(confirm).toBeDisabled()
    fireEvent.click(confirm)
    expect(paymentAPI.cancelOrder).not.toHaveBeenCalled()
  })
  it('shows credited USD separately on equal-amount balance redemption orders', async () => {
    vi.mocked(paymentAPI.getMyOrders).mockResolvedValue({ data: { items: [{ ...order, currency: 'CNY', payment_type: 'redeem', order_source: 'redeem', status: 'COMPLETED' }], total: 1 } } as never)
    mount()
    expect(await screen.findByText('¥20.00')).toBeVisible()
    expect(screen.getByText('payment.orders.creditedAmount: $20.00')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'payment.orders.requestRefund' })).toBeNull()
  })
  it('deduplicates repeated cancel confirmation clicks', async () => {
    let resolve!: (value: object) => void
    vi.mocked(paymentAPI.cancelOrder).mockReturnValue(new Promise(done => { resolve = done }))
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'payment.orders.cancel' }))
    const dialog = screen.getByRole('dialog')
    const confirm = within(dialog).getByRole('button', { name: 'payment.orders.cancel' })
    fireEvent.click(confirm); fireEvent.click(confirm)
    await waitFor(() => expect(paymentAPI.cancelOrder).toHaveBeenCalledTimes(1))
    await act(async () => { resolve({}) })
  })
  it('hides refund for redeem orders and when eligibility lookup fails', async () => {
    vi.mocked(paymentAPI.getMyOrders).mockResolvedValue({ data: { items: [{ ...order, status: 'COMPLETED', order_source: 'redeem' }], total: 1 } } as never)
    vi.mocked(paymentAPI.getRefundEligibleProviders).mockRejectedValue(new Error('offline'))
    mount()
    expect(await screen.findByText('#7')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'payment.orders.requestRefund' })).not.toBeInTheDocument()
  })
  it('allows one trimmed refund request for an eligible completed order', async () => {
    vi.mocked(paymentAPI.getMyOrders).mockResolvedValue({ data: { items: [{ ...order, status: 'COMPLETED' }], total: 1 } } as never)
    vi.mocked(paymentAPI.requestRefund).mockResolvedValue({} as never)
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'payment.orders.requestRefund' }))
    fireEvent.change(screen.getByLabelText('payment.refundReason'), { target: { value: '  duplicate charge  ' } })
    const dialog = screen.getByRole('dialog')
    const confirm = within(dialog).getByRole('button', { name: 'payment.orders.requestRefund' })
    fireEvent.click(confirm); fireEvent.click(confirm)
    await waitFor(() => expect(paymentAPI.requestRefund).toHaveBeenCalledTimes(1))
    expect(paymentAPI.requestRefund).toHaveBeenCalledWith(7, { reason: 'duplicate charge' })
  })
})

// UserOrdersView.filters and RedeemOrderPresentation. Filter and clear from page four,
// refresh without a page change, resize pages, handle empty/error lists and separate
// fixed controls from scrolling data. Failed reads and assistance never trigger writes.
describe('order status filtering', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(paymentAPI.getMyOrders).mockResolvedValue({ data: { items: [order], total: 100 } } as never)
    vi.mocked(paymentAPI.getRefundEligibleProviders).mockResolvedValue({ data: { provider_instance_ids: ['provider'] } } as never)
  })
  async function pageFour() {
    mount()
    await screen.findByText('#7')
    fireEvent.click(within(document.querySelector<HTMLElement>('.pagination-desktop')!).getByText('4'))
    await waitFor(() => expect(paymentAPI.getMyOrders).toHaveBeenLastCalledWith({ page: 4, page_size: 20, status: undefined, order_source: undefined, order_type: undefined }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'common.refresh' })).toBeEnabled())
  }
  async function choose(name: string, option: string) {
    fireEvent.click(screen.getByRole('combobox', { name }))
    fireEvent.click(await screen.findByRole('option', { name: option }))
  }
  it('keeps the filters and pagination outside the orders viewport in the fixed workspace', async () => {
    await pageFour()
    const table = screen.getByTestId('user-orders-table')
    expect(table).toHaveClass('workspace-table-card')
    expect(table.querySelector('.workspace-table-viewport')).toBeInTheDocument()
    expect(table.parentElement).toHaveClass('workspace-page')
    const filters = screen.getByTestId('user-orders-filters')
    const pagination = document.querySelector('[data-test="user-orders-pagination"]')
    for (const fixed of [filters, pagination]) {
      expect(fixed).toHaveClass('workspace-fixed')
      expect(fixed?.parentElement).toBe(table.parentElement)
    }
    expect(within(filters).getAllByRole('combobox')).toHaveLength(3)
    expect(screen.queryByRole('heading', { name: 'payment.orders.title' })).toBeNull()
  })
  it('loads the first page with the selected status', async () => {
    await pageFour()
    await choose('common.status', 'payment.status.pending')
    expect(paymentAPI.getMyOrders).toHaveBeenLastCalledWith({ page: 1, page_size: 20, status: 'PENDING', order_source: undefined, order_type: undefined })
    expect(paymentAPI.getMyOrders).toHaveBeenCalledTimes(3)
    expect(document.querySelector('.pagination-desktop [aria-current="page"]')).toHaveTextContent('1')
  })
  it('combines source and type filters and resets pagination', async () => {
    await pageFour()
    await choose('featureExtensions.orderSource', 'featureExtensions.redeemOrder')
    await choose('featureExtensions.orderType', 'payment.tabSubscribe')
    expect(paymentAPI.getMyOrders).toHaveBeenLastCalledWith({ page: 1, page_size: 20, order_source: 'redeem', order_type: 'subscription', status: undefined })
  })
  it('keeps the current page on manual refresh', async () => {
    await pageFour()
    fireEvent.click(screen.getByRole('button', { name: 'common.refresh' }))
    expect(paymentAPI.getMyOrders).toHaveBeenCalledTimes(3)
    expect(paymentAPI.getMyOrders).toHaveBeenLastCalledWith({ page: 4, page_size: 20, order_source: undefined, order_type: undefined, status: undefined })
  })
  it('clears a selected filter and resets the page, then preserves the page-size change', async () => {
    await pageFour()
    await choose('common.status', 'payment.status.pending')
    await choose('common.status', 'common.all')
    expect(paymentAPI.getMyOrders).toHaveBeenLastCalledWith({ page: 1, page_size: 20, order_source: undefined, order_type: undefined, status: undefined })
    await choose('pagination.perPage', '50')
    expect(paymentAPI.getMyOrders).toHaveBeenLastCalledWith({ page: 1, page_size: 50, order_source: undefined, order_type: undefined, status: undefined })
  })
  it('keeps cancellation and refund confirmation dialogs outside the scrolling orders card', async () => {
    vi.mocked(paymentAPI.getMyOrders).mockResolvedValue({ data: { items: [order, { ...order, id: 8, status: 'COMPLETED' }], total: 2 } } as never)
    vi.mocked(paymentAPI.cancelOrder).mockResolvedValue({} as never)
    vi.mocked(paymentAPI.requestRefund).mockResolvedValue({} as never)
    mount()
    for (const action of ['payment.orders.cancel', 'payment.orders.requestRefund']) {
      fireEvent.click(await screen.findByRole('button', { name: action }))
      const dialog = screen.getByRole('dialog')
      expect(screen.getByTestId('user-orders-table')).not.toContainElement(dialog)
      const confirm = within(dialog).getByRole('button', { name: action })
      if (action === 'payment.orders.cancel') expect(paymentAPI.cancelOrder).not.toHaveBeenCalled()
      else {
        expect(paymentAPI.requestRefund).not.toHaveBeenCalled()
        expect(confirm).toBeDisabled()
        fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: ' Duplicate payment ' } })
      }
      fireEvent.click(confirm)
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
    expect(paymentAPI.cancelOrder).toHaveBeenCalledWith(7)
    expect(paymentAPI.requestRefund).toHaveBeenCalledWith(8, { reason: 'Duplicate payment' })
    expect(paymentAPI.getMyOrders).toHaveBeenCalledTimes(3)
  })
  it('allows retry after a failed list request and shows the empty table without writing', async () => {
    vi.mocked(paymentAPI.getMyOrders).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ data: { items: [], total: 0 } } as never)
    mount()
    await waitFor(() => expect(screen.getByRole('button', { name: 'common.refresh' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'common.refresh' }))
    await screen.findByText('empty.noData')
    expect(paymentAPI.getMyOrders).toHaveBeenCalledTimes(2)
    expect(paymentAPI.cancelOrder).not.toHaveBeenCalled()
    expect(paymentAPI.requestRefund).not.toHaveBeenCalled()
  })
})
