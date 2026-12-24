import { act, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AirwallexPaymentPage from '../AirwallexPaymentPage'
import { PAYMENT_RECOVERY_STORAGE_KEY, emptyPaymentState } from '../paymentFlow'

const { init, redirectToCheckout } = vi.hoisted(() => ({ init: vi.fn(), redirectToCheckout: vi.fn() }))
vi.mock('@airwallex/components-sdk', () => ({ init }))
const translate = (key: string) => key
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: translate, i18n: { language: 'en' } }) }))

// Only a matching, current browser snapshot initializes checkout. Query-only
// and mismatched orders show the in-page failure card. No redirects after leave.
describe('AirwallexPaymentView', () => {
  const snapshot = { ...emptyPaymentState(), orderId: 7, paymentType: 'airwallex', intentId: 'demo', clientSecret: 'fixture', currency: 'USD', countryCode: 'US', outTradeNo: 'test-order' }
  const show = (query = 'order_id=7') => render(<MemoryRouter initialEntries={['/payment/airwallex?' + query]}><AirwallexPaymentPage /></MemoryRouter>)
  beforeEach(() => {
    vi.clearAllMocks()
    init.mockResolvedValue({ payments: { redirectToCheckout } })
    localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, JSON.stringify(snapshot))
  })
  afterEach(() => localStorage.removeItem(PAYMENT_RECOVERY_STORAGE_KEY))
  it('从本地恢复快照读取支付参数，避免在 URL 中暴露 client_secret', async () => {
    show()
    await waitFor(() => expect(redirectToCheckout).toHaveBeenCalledOnce())
    expect(redirectToCheckout).toHaveBeenCalledWith({
      intent_id: 'demo', client_secret: 'fixture', currency: 'USD', country_code: 'US',
      successUrl: window.location.origin + '/payment/result?order_id=7&out_trade_no=test-order',
    })
    expect(init).toHaveBeenCalledOnce()
  })
  it('拒绝只从 URL query 读取 Airwallex 支付密钥', async () => {
    localStorage.removeItem(PAYMENT_RECOVERY_STORAGE_KEY)
    show('order_id=7&intent_id=demo&client_secret=ignored')
    expect(await screen.findByRole('heading', { level: 3 })).toHaveTextContent('payment.airwallexLoadFailed')
    expect(screen.getByText('payment.airwallexMissingParams').closest('.workspace-shell')).toBeVisible()
    expect(init).not.toHaveBeenCalled()
  })
  it('rejects an order mismatch before loading the SDK', async () => {
    show('order_id=10')
    expect(await screen.findByRole('alert')).toHaveTextContent('payment.airwallexMissingParams')
    expect(init).not.toHaveBeenCalled()
  })
  it('does not redirect if the SDK finishes after unmount', async () => {
    let finish!: (value: unknown) => void
    init.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const view = show()
    await waitFor(() => expect(init).toHaveBeenCalledOnce())
    view.unmount()
    await act(async () => finish({ payments: { redirectToCheckout } }))
    expect(redirectToCheckout).not.toHaveBeenCalled()
  })
})

// Both async boundaries matter. No initialization after leaving during import,
// and no redirect after leaving during initialization. Only one live redirect.
describe('Airwallex checkout lifecycle', () => {
  function mountView() {
    localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, JSON.stringify({
      ...emptyPaymentState(), orderId: 9, paymentType: 'airwallex', intentId: 'demo', clientSecret: 'fixture',
    }))
    return render(<MemoryRouter initialEntries={['/payment/airwallex?order_id=9']}><AirwallexPaymentPage /></MemoryRouter>)
  }
  beforeEach(() => { vi.clearAllMocks() })
  afterEach(() => localStorage.removeItem(PAYMENT_RECOVERY_STORAGE_KEY))
  it('does not initialize checkout after leaving during the SDK import', async () => {
    init.mockResolvedValue({ payments: { redirectToCheckout } })
    mountView().unmount()
    await act(async () => { await vi.dynamicImportSettled() })
    expect(init).not.toHaveBeenCalled()
    expect(redirectToCheckout).not.toHaveBeenCalled()
  })

  it.each([true, false])('redirects after SDK initialization only while mounted (leave=%s)', async leave => {
    let finish!: (result: unknown) => void
    init.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const view = mountView()
    await waitFor(() => expect(init).toHaveBeenCalledOnce())
    if (leave) view.unmount()
    await act(async () => finish({ payments: { redirectToCheckout } }))
    expect(redirectToCheckout).toHaveBeenCalledTimes(leave ? 0 : 1)
  })
})
