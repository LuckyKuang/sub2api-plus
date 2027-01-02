import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { PaymentOrder } from '@/types/payment'
import { AdminRefundDialog } from '../AdminRefundDialog'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

function openRefund(overrides: Partial<PaymentOrder> = {}) {
  const order: PaymentOrder = {
    id: 1, user_id: 10, amount: 100, pay_amount: 100, fee_rate: 0,
    payment_type: 'stripe', out_trade_no: 'order-1', status: 'COMPLETED',
    order_type: 'balance', created_at: '2026-09-01', expires_at: '2026-09-02',
    refund_amount: 0, ...overrides,
  }
  render(<AdminRefundDialog show order={order} userBalance={50} onConfirm={vi.fn()} onCancel={vi.fn()} />)
}

const warning = 'payment.admin.insufficientBalance'

describe('refund balance warning', () => {
  it('compares the available balance with the edited refund amount', () => {
    openRefund()
    expect(screen.getByText(warning)).toBeInTheDocument()
    fireEvent.change(document.querySelector('input[type="number"]')!, { target: { value: '20' } })
    expect(screen.queryByText(warning)).toBeNull()
    fireEvent.change(document.querySelector('input[type="number"]')!, { target: { value: '75' } })
    expect(screen.getByText(warning)).toBeInTheDocument()
  })

  it('does not warn when the balance exactly covers the refund', () => {
    openRefund()
    fireEvent.change(document.querySelector('input[type="number"]')!, { target: { value: '50' } })
    expect(screen.queryByText(warning)).toBeNull()
  })

  it('uses the remaining amount for an already partially refunded order', () => {
    openRefund({ status: 'PARTIALLY_REFUNDED', refund_amount: 80 })
    expect((document.querySelector('input[type="number"]') as HTMLInputElement).value).toBe('20')
    expect(screen.queryByText(warning)).toBeNull()
  })

  it('keeps the warning hidden when balance deduction is disabled', () => {
    openRefund()
    fireEvent.click(document.getElementById('deduct-balance')!)
    expect(screen.queryByText(warning)).toBeNull()
  })
})
