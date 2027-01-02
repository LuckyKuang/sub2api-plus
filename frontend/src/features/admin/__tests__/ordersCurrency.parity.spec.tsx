import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OrdersPage from '../OrdersPage'
import { AdminRefundDialog } from '@/components/admin/payment/AdminRefundDialog'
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
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const orderFactory = (overrides: Partial<PaymentOrder> = {}): PaymentOrder => ({
  id: 1, user_id: 10, amount: 100, pay_amount: 108, currency: 'USD', fee_rate: 8, payment_type: 'stripe',
  out_trade_no: 'sub2_202606250001', status: 'COMPLETED', order_type: 'subscription',
  created_at: '2026-06-25T10:00:00Z', expires_at: '2026-06-25T10:30:00Z', refund_amount: 25, ...overrides,
} as PaymentOrder)

beforeEach(() => {
  vi.clearAllMocks()
  api.getOrders.mockResolvedValue({ data: { items: [], total: 0 } })
  api.getOrder.mockResolvedValue({ data: { order: null, audit_logs: [] } })
})

describe('admin order currency display parity', () => {
  it('uses order currency for paid/base/fee amounts and USD for credited/refund amounts', async () => {
    const order = orderFactory({ currency: 'CNY' })
    api.getOrders.mockResolvedValue({ data: { items: [order], total: 1 } })
    api.getOrder.mockResolvedValue({ data: { order, audit_logs: [] } })
    render(<OrdersPage />)
    await waitFor(() => expect(api.getOrders).toHaveBeenCalled())
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'common.view' })) })
    const detail = await screen.findByRole('dialog')
    const text = detail.textContent ?? ''
    expect(text).toContain('¥100.00')
    expect(text).toContain('¥8.00')
    expect(text).toContain('¥108.00')
    expect(text).toContain('$100.00')
    expect(text).toContain('$25.00')
  })

  it('uses order currency for pay_amount and USD for refundable balance amounts', () => {
    render(<AdminRefundDialog show order={orderFactory({ currency: 'USD', status: 'PARTIALLY_REFUNDED', refund_amount: 20 })} userBalance={200} onConfirm={vi.fn()} onCancel={vi.fn()} />)
    const text = document.body.textContent ?? ''
    expect(text).toContain('$108.00')
    expect(text).toContain('$100.00')
    expect(text).toContain('$20.00')
    expect(text).toContain('$80.00')
    expect(text).toContain('$200.00')
  })

  it('renders payment currency consistently in the admin order table', async () => {
    api.getOrders.mockResolvedValue({
      data: {
        items: [
          orderFactory({ id: 1, currency: 'USD', amount: 100, pay_amount: 108 }),
          orderFactory({ id: 2, currency: 'CNY', amount: 100, pay_amount: 108 }),
        ],
        total: 2,
      },
    })
    render(<OrdersPage />)
    await waitFor(() => expect(screen.getByText('#2')).toBeInTheDocument())
    const text = document.body.textContent ?? ''
    expect(text).toContain('$108.00')
    expect(text).toContain('¥108.00')
    expect(text).toContain('$100.00')
  })
})
