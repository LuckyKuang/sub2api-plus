import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OrdersPage from '../OrdersPage'
import type { PaymentOrder } from '@/types/payment'

const api = vi.hoisted(() => ({
  getOrders: vi.fn(), getOrder: vi.fn(), cancelOrder: vi.fn(), retryRecharge: vi.fn(), refundOrder: vi.fn(), queryRefund: vi.fn(),
  showError: vi.fn(), showSuccess: vi.fn(),
}))
vi.mock('@/api/admin/payment', () => ({ default: api, adminPaymentAPI: api }))
vi.mock('@/stores/app', () => {
  const state = { showError: api.showError, showSuccess: api.showSuccess, showInfo: vi.fn(), showToast: vi.fn() }
  const useAppStore = (selector: (s: typeof state) => unknown) => selector(state)
  Object.assign(useAppStore, { getState: () => state })
  return { useAppStore }
})
vi.mock('@/components/admin/payment/AdminRefundDialog', () => ({
  AdminRefundDialog: ({ show, onConfirm }: { show: boolean; onConfirm: (data: { amount: number; reason: string; deduct_balance: boolean; force: boolean }) => void }) => show
    ? <div data-testid="refund-dialog">
      <button type="button" onClick={() => onConfirm({ amount: 15, reason: 'Duplicate payment', deduct_balance: true, force: false })}>confirm-refund</button>
    </div>
    : null,
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

function order(id: number, status: PaymentOrder['status']): PaymentOrder {
  return {
    id, user_id: 10, amount: 100, pay_amount: 100, currency: 'USD', fee_rate: 0,
    payment_type: 'stripe', out_trade_no: `order-${id}`, status, order_source: 'payment',
    order_type: 'balance', created_at: '2026-10-24T12:00:00Z', expires_at: '2026-10-24T13:00:00Z', refund_amount: 0,
  }
}

async function choose(trigger: HTMLElement, optionName: string) {
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('option', { name: optionName }))
}

beforeEach(() => {
  vi.clearAllMocks()
  api.getOrders.mockResolvedValue({ data: { items: [], total: 100 } })
  api.cancelOrder.mockResolvedValue({})
  api.retryRecharge.mockResolvedValue({})
  api.refundOrder.mockResolvedValue({ data: { success: true } })
  api.queryRefund.mockResolvedValue({ data: { success: true } })
})

describe('admin orders workspace', () => {
  it('keeps queries and pagination outside the rounded order-data viewport', async () => {
    render(<OrdersPage />)
    await waitFor(() => expect(api.getOrders).toHaveBeenCalled())
    const filters = document.querySelector<HTMLElement>('[data-test="admin-orders-filters"]')!
    const table = document.querySelector<HTMLElement>('[data-test="admin-orders-table"]')!
    const pagination = document.querySelector<HTMLElement>('[data-test="admin-orders-pagination"]')!
    expect(filters.parentElement).toBe(table.parentElement)
    expect(pagination.parentElement).toBe(table.parentElement)
    expect(filters).toHaveClass('workspace-fixed')
    expect(pagination).toHaveClass('workspace-fixed')
    expect(table).toHaveClass('workspace-table-card')
    expect(table).toHaveClass('workspace-shell')
    expect(table.querySelector('.workspace-table-viewport')).toBeInTheDocument()
    expect(table.textContent).toContain('payment.admin.colUser')
    expect(table.querySelector('[data-test="admin-orders-filters"]')).toBeNull()
    expect(table.querySelector('[data-test="admin-orders-pagination"]')).toBeNull()
  })

  it('preserves combined filters, debounced and cleared keywords, refresh, and page-size changes', async () => {
    render(<OrdersPage />)
    await waitFor(() => expect(api.getOrders).toHaveBeenCalled())
    const pageNav = document.querySelector<HTMLElement>('.pagination-pages')!
    fireEvent.click(within(pageNav).getByText('3'))
    await waitFor(() => expect(api.getOrders).toHaveBeenLastCalledWith(expect.objectContaining({ page: 3 })))

    const selects = Array.from(document.querySelectorAll<HTMLElement>('.filter-field .select-trigger'))
    await choose(selects[1]!, 'payment.status.failed')
    await choose(selects[2]!, 'payment.methods.stripe')
    await choose(selects[3]!, 'payment.admin.subscriptionOrder')
    await choose(selects[0]!, 'featureExtensions.redeemOrder')
    const filters = { status: 'FAILED', payment_type: 'stripe', order_type: 'subscription', order_source: 'redeem' }
    await waitFor(() => expect(api.getOrders).toHaveBeenLastCalledWith(expect.objectContaining({
      page: 1, page_size: 20, keyword: undefined, ...filters,
    })))

    const callsBeforeSearch = api.getOrders.mock.calls.length
    const search = screen.getByPlaceholderText('payment.admin.searchOrders')
    fireEvent.change(search, { target: { value: 'order-42' } })
    expect(api.getOrders.mock.calls.length).toBe(callsBeforeSearch)
    await waitFor(() => expect(api.getOrders).toHaveBeenLastCalledWith(expect.objectContaining({
      page: 1, page_size: 20, keyword: 'order-42', ...filters,
    })), { timeout: 1500 })

    fireEvent.change(search, { target: { value: '' } })
    await waitFor(() => expect(api.getOrders).toHaveBeenLastCalledWith(expect.objectContaining({
      page: 1, page_size: 20, keyword: undefined, ...filters,
    })), { timeout: 1500 })

    await choose(document.querySelector<HTMLElement>('.page-size-select .select-trigger')!, '50')
    await waitFor(() => expect(api.getOrders).toHaveBeenLastCalledWith(expect.objectContaining({
      page: 1, page_size: 50, keyword: undefined, ...filters,
    })))
    const pageTwo = Array.from(document.querySelectorAll<HTMLElement>('.pagination-pages button')).find(button => button.textContent === '2')!
    fireEvent.click(pageTwo)
    await waitFor(() => expect(api.getOrders).toHaveBeenLastCalledWith(expect.objectContaining({
      page: 2, page_size: 50, keyword: undefined, ...filters,
    })))
    fireEvent.click(screen.getByTitle('common.refresh'))
    await waitFor(() => expect(api.getOrders).toHaveBeenLastCalledWith(expect.objectContaining({
      page: 2, page_size: 50, keyword: undefined, ...filters,
    })))
  })

  it('preserves cancellation, retries, details and refund dialogs outside the data scroller', async () => {
    api.getOrders.mockResolvedValue({ data: { items: [order(1, 'PENDING'), order(2, 'FAILED'), order(3, 'COMPLETED')], total: 3 } })
    api.getOrder.mockResolvedValue({ data: { order: order(3, 'COMPLETED'), audit_logs: [] } })
    render(<OrdersPage />)
    await screen.findByText('#1')

    const row = (id: number) => document.querySelector<HTMLElement>(`tr[data-row-id="${id}"]`)!
    fireEvent.click(within(row(1)).getByRole('button', { name: 'payment.orders.cancel' }))
    await waitFor(() => expect(api.cancelOrder).toHaveBeenCalledWith(1))
    fireEvent.click(within(row(2)).getByRole('button', { name: 'payment.admin.retry' }))
    await waitFor(() => expect(api.retryRecharge).toHaveBeenCalledWith(2))
    fireEvent.click(within(row(3)).getByRole('button', { name: 'common.view' }))
    await waitFor(() => expect(api.getOrder).toHaveBeenCalledWith(3))
    const detail = await screen.findByRole('dialog')
    expect(detail.closest('[data-test="admin-orders-table"]')).toBeNull()
    fireEvent.click(within(detail).getByRole('button', { name: 'Close modal' }))

    fireEvent.click(within(row(3)).getByRole('button', { name: 'payment.admin.refund' }))
    const refund = await screen.findByTestId('refund-dialog')
    expect(refund.closest('[data-test="admin-orders-table"]')).toBeNull()
    fireEvent.click(within(refund).getByText('confirm-refund'))
    await waitFor(() => expect(api.refundOrder).toHaveBeenCalledWith(3, {
      amount: 15, reason: 'Duplicate payment', deduct_balance: true, force: false,
    }))
    await waitFor(() => expect(api.getOrders).toHaveBeenCalledTimes(4))
    expect(api.showError).not.toHaveBeenCalled()
  })

  // Requirement: frozen subscription names remain visible on redeem orders and
  // admin order details expose no refund action for them.
  it('keeps frozen subscription names visible and omits the detail refund button', async () => {
    const redeemOrder = {
      ...order(9, 'COMPLETED'), order_source: 'redeem', order_type: 'subscription',
      payment_type: 'redeem', currency: 'CNY', plan_name: 'Frozen monthly plan',
    }
    api.getOrders.mockResolvedValue({ data: { items: [redeemOrder], total: 1 } })
    api.getOrder.mockResolvedValue({ data: { order: redeemOrder, audit_logs: [] } })
    render(<OrdersPage />)
    await screen.findByText('#9')
    fireEvent.click(screen.getByRole('button', { name: 'common.view' }))
    const detail = await screen.findByRole('dialog')
    expect(detail).toHaveTextContent('Frozen monthly plan')
    expect(detail).toHaveTextContent('featureExtensions.orderPlan')
    expect(within(detail).queryByRole('button', { name: /refund/i })).not.toBeInTheDocument()
    expect(within(detail).queryByRole('button', { name: 'payment.admin.refund' })).not.toBeInTheDocument()
    expect(api.refundOrder).not.toHaveBeenCalled()
  })
})
