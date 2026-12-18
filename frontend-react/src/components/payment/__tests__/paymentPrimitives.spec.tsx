import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { PaymentMethodSelector } from '../PaymentMethodSelector'
import { SubscriptionPlanCard } from '../SubscriptionPlanCard'
import ToggleSwitch from '../ToggleSwitch'
import { OrderTable } from '../OrderTable'
import { planValidityLabel } from '../validity'
import { canRefund, formatOrderDateTime, statusBadgeClass } from '../orderUtils'
import { PaymentLoadError } from '@/features/payment/components/PaymentLoadError'
import type { PaymentOrder, SubscriptionPlan } from '@/types/payment'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => params?.code ? `${key}:${params.code}` : key, i18n: { language: 'en' } }) }))
vi.mock('@/stores/app', () => ({ useAppStore: (selector: (state: { cachedPublicSettings: { server_utc_offset: string } }) => unknown) => selector({ cachedPublicSettings: { server_utc_offset: '+08:00' } }) }))

// Requirement: payment cards and tables show the server quote, limits, renewal
// and order amounts without inventing data; selectors honor method order, fees
// and disabled states; helper utilities classify every documented status.
const plan: SubscriptionPlan = {
  id: 1, group_id: 10, group_platform: 'openai', name: 'Pro', description: 'Plan desc', price: 80,
  original_price: 100, currency: 'USD', validity_days: 30, validity_unit: 'day', rate_multiplier: 0.8,
  monthly_limit_usd: 100, weekly_limit_usd: 20, daily_limit_usd: 5, five_hour_limit_usd: 1,
  peak_rate_enabled: true, peak_start: '14:00', peak_end: '18:00', peak_rate_multiplier: 1.5,
  features: ['Feature one'], for_sale: true, sort_order: 1,
  model_catalog: {
    policy_version: 1, as_of: '2026-01-01T00:00:00Z', platforms: ['openai'], rate_min: 0.8, rate_max: 1.2,
    models: [{ offer_key: 'gpt', name: 'gpt-5', platform: 'openai', billing_unit: 'token', billing_mode: 'token', price_status: 'resolved', source: { name: 's', description: 'd' } }] as never[],
  },
}
const order: PaymentOrder = {
  id: 7, user_id: 3, amount: 20, pay_amount: 20, currency: 'CNY', fee_rate: 0, payment_type: 'alipay',
  out_trade_no: 'trade-7', status: 'COMPLETED', order_source: 'payment', order_type: 'balance',
  created_at: '2026-01-01T00:00:00Z', expires_at: '2026-01-02T00:00:00Z', refund_amount: 0,
} as PaymentOrder

beforeEach(() => { vi.clearAllMocks() })

describe('payment helper utilities', () => {
  it('formats validity labels for month, week and default day units', () => {
    expect(planValidityLabel({ validity_days: 2, validity_unit: 'month' }, key => key)).toBe('2payment.months')
    expect(planValidityLabel({ validity_days: 3, validity_unit: 'weeks' }, key => key)).toBe('3payment.weeks')
    expect(planValidityLabel({ validity_days: 5, validity_unit: '' }, key => key)).toBe('5payment.days')
  })

  it('classifies order status badges, refundability and missing dates', () => {
    expect(statusBadgeClass('PENDING')).toBe('badge-warning')
    expect(statusBadgeClass('COMPLETED')).toBe('badge-success')
    expect(statusBadgeClass('FAILED')).toBe('badge-danger')
    expect(statusBadgeClass('UNKNOWN')).toBe('badge-secondary')
    expect(canRefund('COMPLETED')).toBe(true)
    expect(canRefund('PARTIALLY_REFUNDED')).toBe(true)
    expect(canRefund('REFUND_FAILED')).toBe(true)
    expect(canRefund('PENDING')).toBe(false)
    expect(formatOrderDateTime('')).toBe('-')
    expect(formatOrderDateTime(null)).toBe('-')
    expect(formatOrderDateTime('2026-01-01T00:00:00Z')).not.toBe('-')
  })
})

describe('PaymentMethodSelector and ToggleSwitch', () => {
  it('orders methods, renders fees and custom labels and selects only available methods', () => {
    const select = vi.fn()
    render(<PaymentMethodSelector selected="stripe" onSelect={select} methods={[
      { type: 'custom_card', fee_rate: 0, available: true },
      { type: 'airwallex', fee_rate: 2, available: true },
      { type: 'stripe', fee_rate: 0, available: true },
      { type: 'wxpay_direct', display_name: 'WeChat', fee_rate: 0, available: false },
      { type: 'alipay_direct', fee_rate: 0, available: true },
    ]} />)
    const buttons = within(screen.getByTestId('payment-method-grid')).getAllByRole('button')
    expect(buttons.map(button => button.getAttribute('title'))).toEqual(['payment.methods.alipay_direct', 'WeChat', 'payment.methods.stripe', 'payment.methods.airwallex', 'payment.methods.custom_card'])
    expect(buttons[2].className).toContain('border-[#676BE5]')
    expect(buttons[3].className).not.toContain('border-[#FF6B3D]')
    expect(buttons[1]).toBeDisabled()
    expect(buttons[1]).toHaveTextContent('WeChat')
    expect(buttons[3]).toHaveTextContent('payment.fee 2%')
    fireEvent.click(buttons[0])
    fireEvent.click(buttons[1])
    fireEvent.click(buttons[3])
    expect(select.mock.calls).toEqual([['alipay_direct'], ['airwallex']])
    buttons.forEach(button => expect(button.querySelector('img')).toBeInTheDocument())
  })

  it('wraps large custom method collections without letting labels widen the selector', () => {
    const methods = Array.from({ length: 12 }, (_, index) => ({
      type: `custom_${index}`, display_name: `CUSTOM_PAYMENT_METHOD_${index}`, fee_rate: 0, available: true,
    }))
    render(<PaymentMethodSelector selected="custom_0" onSelect={vi.fn()} methods={methods} />)
    const grid = screen.getByTestId('payment-method-grid')
    expect(grid.className).toContain('grid')
    expect(grid.className).toContain('sm:grid-cols-3')
    expect(grid.className).toContain('lg:grid-cols-4')
    expect(grid.className).not.toContain('sm:flex')
    const buttons = Array.from(grid.querySelectorAll('button'))
    expect(buttons).toHaveLength(methods.length)
    expect(buttons.every(button => button.className.includes('min-w-0'))).toBe(true)
    expect(buttons.every((button, index) => button.getAttribute('title') === methods[index]!.display_name)).toBe(true)
    const labels = Array.from(grid.querySelectorAll('[data-testid="payment-method-label"]'))
    expect(labels.every(label => label.className.includes('truncate'))).toBe(true)
  })

  it('selects green, airwallex and fallback classes for each selected method', () => {
    const { rerender } = render(<PaymentMethodSelector selected="wxpay" onSelect={vi.fn()} methods={[{ type: 'wxpay', fee_rate: 0, available: true }]} />)
    expect(screen.getByRole('button').className).toContain('border-[#09BB07]')
    rerender(<PaymentMethodSelector selected="airwallex" onSelect={vi.fn()} methods={[{ type: 'airwallex', fee_rate: 0, available: true }]} />)
    expect(screen.getByRole('button').className).toContain('border-[#FF6B3D]')
    rerender(<PaymentMethodSelector selected="alipay_direct" onSelect={vi.fn()} methods={[{ type: 'alipay_direct', fee_rate: 0, available: true }]} />)
    expect(screen.getByRole('button').className).toContain('border-[#02A9F1]')
    rerender(<PaymentMethodSelector selected="custom_card" onSelect={vi.fn()} methods={[{ type: 'custom_card', fee_rate: 0, available: true }]} />)
    expect(screen.getByRole('button').className).toContain('border-primary-500')
  })

  it('emits toggle changes from ToggleSwitch and mirrors checked state', () => {
    const toggle = vi.fn()
    render(<ToggleSwitch label="Refunds" checked onToggle={toggle} className="extra" />)
    const control = screen.getByRole('switch', { name: 'Refunds' })
    expect(control).toHaveAttribute('aria-checked', 'true')
    expect(control.parentElement?.className).toContain('extra')
    fireEvent.click(control)
    expect(toggle).toHaveBeenCalledTimes(1)
  })
})

describe('SubscriptionPlanCard', () => {
  it('renders quote, discount, limit bars, peak window, model scopes, catalog dialog and selection', () => {
    const select = vi.fn()
    const antigravity = { ...plan, group_platform: 'antigravity', supported_model_scopes: ['claude', 'gemini_text', 'gemini_image', 'custom'], original_price: 100, currency: '' }
    render(<MemoryRouter><SubscriptionPlanCard plan={antigravity} catalog onSelect={select} /></MemoryRouter>)
    expect(screen.getByText('payment.planCard.rate')).toBeInTheDocument()
    expect(screen.getByText('0.8x–1.2x')).toBeInTheDocument()
    expect(screen.getByText('-20%')).toBeInTheDocument()
    expect(screen.getByText('payment.planCard.monthlyLimit')).toBeInTheDocument()
    expect(screen.getByText('payment.planCard.fiveHourLimit')).toBeInTheDocument()
    expect(screen.getAllByText('$100').length).toBeGreaterThan(0)
    expect(screen.getByText('14:00-18:00 ×1.5 (UTC+08:00)')).toBeInTheDocument()
    for (const scope of ['Claude', 'Gemini', 'Imagen', 'custom']) expect(screen.getByText(scope)).toBeInTheDocument()
    expect(screen.getByText('Feature one')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'billingRates.models · 1' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'billingRates.models · 1' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'billingRates.viewAvailableChannels' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'payment.subscribeNow' }))
    expect(select).toHaveBeenCalledExactlyOnceWith(antigravity)
  })

  it('handles renewal, unknown composite rate, unlimited plans and equal min/max catalog rates', () => {
    const { rerender } = render(<MemoryRouter><SubscriptionPlanCard plan={{ ...plan, group_platform: 'composite', model_catalog: undefined } as never} activeSubscriptions={[{ id: 1, group_id: 10, status: 'active' } as never]} onSelect={vi.fn()} /></MemoryRouter>)
    expect(screen.getByText('payment.renewNow')).toBeInTheDocument()
    expect(screen.getByText('billingRates.unknown')).toBeInTheDocument()

    rerender(<MemoryRouter><SubscriptionPlanCard plan={{ ...plan, monthly_limit_usd: 0, weekly_limit_usd: null, daily_limit_usd: 0, five_hour_limit_usd: 0, original_price: 0, model_catalog: { ...plan.model_catalog!, rate_min: 0.9, rate_max: 0.9 } } as never} onSelect={vi.fn()} /></MemoryRouter>)
    expect(screen.getByText('0.9x')).toBeInTheDocument()
    expect(screen.queryByText(/-[0-9]+%/)).not.toBeInTheDocument()
    expect(screen.getByText('∞')).toBeInTheDocument()
    expect(screen.getByText('payment.planCard.unlimited')).toBeInTheDocument()
  })

  it('falls back to rate_multiplier when the catalog has no priced models', () => {
    render(<MemoryRouter><SubscriptionPlanCard plan={{ ...plan, monthly_limit_usd: null, weekly_limit_usd: null, daily_limit_usd: null, five_hour_limit_usd: null, model_catalog: { ...plan.model_catalog!, models: [], rate_min: null, rate_max: null } } as never} onSelect={vi.fn()} /></MemoryRouter>)
    expect(screen.getByText('0.8x')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'billingRates.models · 0' })).toBeInTheDocument()
  })
})

describe('OrderTable and PaymentLoadError', () => {
  it('renders user identity fallbacks, order source/type, fees, credited bonus and actions', () => {
    const rows: PaymentOrder[] = [
      { ...order, id: 1, user_id: 9, user_email: 'a@example.com', user_name: 'A', user_notes: 'VIP', amount: 25, pay_amount: 24, bonus_amount: 2, fee_rate: 1.5, order_source: 'redeem', order_type: 'balance', payment_type: 'redeem' } as never,
      { ...order, id: 2, user_id: 10, user_name: 'Bob', amount: 10, pay_amount: 9, order_type: 'subscription', plan_name: 'Monthly', payment_type: 'card' } as never,
      { ...order, id: 3, user_id: 11, amount: 5, pay_amount: 5 } as never,
    ]
    render(<MemoryRouter><OrderTable orders={rows} loading={false} showUser actions={row => <button type="button">Act {row.id}</button>} /></MemoryRouter>)
    const table = screen.getByRole('table')
    expect(within(table).getByText('a@example.com')).toBeInTheDocument()
    expect(within(table).getByText('(VIP)')).toBeInTheDocument()
    expect(within(table).getByText('Bob')).toBeInTheDocument()
    expect(within(table).getByText('#11')).toBeInTheDocument()
    expect(within(table).getAllByText('featureExtensions.redeemOrder').length).toBeGreaterThan(0)
    expect(within(table).getByText('Monthly')).toBeInTheDocument()
    expect(within(table).getByText(/\(payment.orders.fee 1\.5%\)/)).toBeInTheDocument()
    expect(within(table).getByText(/payment.orders.creditedAmount: \$25\.00/)).toBeInTheDocument()
    expect(within(table).getByText(/payment.orders.bonusIncluded/)).toBeInTheDocument()
    expect(within(table).getByText('payment.methods.card')).toBeInTheDocument()
    expect(within(table).getByRole('button', { name: 'Act 1' })).toBeInTheDocument()
  })

  it('navigates back to purchase from the load error card', () => {
    render(<MemoryRouter initialEntries={['/payment/result']}><PaymentLoadError title="Load failed" message="Try later" workspace /></MemoryRouter>)
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Load failed')
    expect(alert).toHaveTextContent('Try later')
    expect(alert.className).toContain('workspace-shell')
    expect(screen.getByRole('button', { name: 'payment.result.backToRecharge' })).toBeInTheDocument()
  })
})
