import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PurchasePage from '../PurchasePage'
import { paymentAPI } from '@/api/payment'
import { useAppStore } from '@/stores/app'

const i18nState = vi.hoisted(() => ({ language: 'en' }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: i18nState.language } }) }))
vi.mock('@/api/payment', () => ({ paymentAPI: { getCheckoutInfo: vi.fn(), createOrder: vi.fn(), getConfig: vi.fn(), getOrder: vi.fn(), verifyOrder: vi.fn(), cancelOrder: vi.fn() } }))
vi.mock('@/api/subscriptions', () => ({ getActiveSubscriptions: vi.fn().mockResolvedValue([]) }))
vi.mock('@/utils/device', async importOriginal => ({ ...await importOriginal<typeof import('@/utils/device')>(), isMobileDevice: () => false }))
vi.mock('qrcode', () => ({ default: { toCanvas: vi.fn().mockResolvedValue(undefined) } }))
vi.mock('@/components/payment/SubscriptionPlanCard', () => ({
  SubscriptionPlanCard: ({ plan, onSelect }: { plan: { name: string; group_name?: string; price: number }; onSelect: (plan: unknown) => void }) =>
    <button type="button" onClick={() => onSelect(plan)} data-plan={`${plan.name}|${plan.group_name}|${plan.price}`}>{plan.name} {plan.group_name} {plan.price}</button>,
}))

const alipay = { currency: 'CNY', daily_limit: 0, daily_used: 0, daily_remaining: 0, single_min: 0, single_max: 0, fee_rate: 0, available: true }
const plan = (overrides: Record<string, unknown> = {}) => ({
  id: 3, group_id: 9, group_platform: 'openai', name: 'Starter', description: '', price: 9.99,
  validity_days: 30, validity_unit: 'day', features: [], for_sale: true, sort_order: 1, group_name: 'Original group', ...overrides,
})
const checkoutWith = (planOverrides: Record<string, unknown> = {}) => ({
  methods: { alipay }, global_min: 0, global_max: 0, plans: [plan(planOverrides)],
  balance_disabled: false, balance_recharge_multiplier: 1, subscription_usd_to_cny_rate: 0, recharge_fee_rate: 0,
  help_text: '', help_image_url: '', stripe_publishable_key: '',
})

function mountWithRerender(search = '/purchase?tab=subscription') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const tree = () => <QueryClientProvider client={client}><MemoryRouter initialEntries={[search]}><PurchasePage /></MemoryRouter></QueryClientProvider>
  const view = render(tree())
  return { view, rerender: () => view.rerender(tree()) }
}

beforeEach(() => {
  vi.clearAllMocks()
  i18nState.language = 'en'
  localStorage.clear()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  useAppStore.setState({ cachedPublicSettings: { server_utc_offset: '+08:00', subscription_enabled: true } as never })
  vi.mocked(paymentAPI.getCheckoutInfo).mockReset()
  vi.mocked(paymentAPI.createOrder).mockReset()
  vi.mocked(paymentAPI.createOrder).mockResolvedValue({ data: { order_id: 7, amount: 9.99, pay_amount: 9.99, fee_rate: 0, expires_at: '2099-01-01T00:00:00Z', qr_code: 'qr', out_trade_no: 'trade', payment_mode: 'qrcode' } } as never)
})
afterEach(() => { vi.restoreAllMocks() })

describe('PurchasePage subscription quote identity by locale', () => {
  it('refreshes group names without changing the selected plan or creating an order', async () => {
    vi.mocked(paymentAPI.getCheckoutInfo)
      .mockResolvedValueOnce({ data: checkoutWith({ group_name: 'Original group' }) } as never)
      .mockResolvedValue({ data: { ...checkoutWith({ group_name: 'Translated group', price: 999, name: 'Changed remotely' }), subscription_usd_to_cny_rate: 99 } } as never)
    const { rerender } = mountWithRerender('/purchase?tab=subscription&group=9')
    await screen.findByTestId('subscription-checkout-action')
    expect(document.body.textContent).toContain('Starter')
    expect(document.body.textContent).toContain('9.99')

    i18nState.language = 'zh'
    rerender()
    await waitFor(() => expect(paymentAPI.getCheckoutInfo).toHaveBeenCalledTimes(2))
    expect(document.body.textContent).toContain('Starter')
    expect(document.body.textContent).toContain('9.99')
    expect(document.body.textContent).not.toContain('Changed remotely')
    expect(document.body.textContent).not.toContain('999')
    expect(paymentAPI.createOrder).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    const card = await screen.findByRole('button', { name: /Starter/ })
    await waitFor(() => expect(card).toHaveAttribute('data-plan', 'Starter|Translated group|9.99'))
  }, 15_000)

  it('keeps the latest translated names when the initial checkout response arrives last', async () => {
    let resolveInitial!: (value: { data: ReturnType<typeof checkoutWith> }) => void
    vi.mocked(paymentAPI.getCheckoutInfo).mockReset()
      .mockReturnValueOnce(new Promise(resolve => { resolveInitial = resolve }) as never)
      .mockResolvedValue({ data: checkoutWith({ name: 'Latest plan', group_name: 'Latest language', price: 999 }) } as never)
    const { rerender } = mountWithRerender('/purchase?tab=subscription')
    i18nState.language = 'zh'
    rerender()
    await waitFor(() => expect(paymentAPI.getCheckoutInfo).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(document.body.textContent).toContain('Latest language'))
    resolveInitial({ data: checkoutWith({ name: 'Old plan', group_name: 'Old language', price: 128 }) })
    await act(async () => { await Promise.resolve() })
    expect(document.body.textContent).toContain('Latest language')
    expect(document.body.textContent).not.toContain('Old language')
    expect(paymentAPI.createOrder).not.toHaveBeenCalled()
  }, 15_000)
})
