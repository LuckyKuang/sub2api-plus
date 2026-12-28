import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'

enableAutoUnmount(afterEach)

const routeState = vi.hoisted(() => ({
  query: {} as Record<string, unknown>,
}))

const routerPush = vi.hoisted(() => vi.fn())
const pollOrderStatus = vi.hoisted(() => vi.fn())
const verifyOrder = vi.hoisted(() => vi.fn())
const verifyOrderPublic = vi.hoisted(() => vi.fn())
const resolveOrderPublicByResumeToken = vi.hoisted(() => vi.fn())
const refreshUser = vi.hoisted(() => vi.fn())
const fetchActiveSubscriptions = vi.hoisted(() => vi.fn())
const session = vi.hoisted(() => ({ authenticated: true }))

vi.mock('vue-router', async () => {
  const actual = await vi.importActual<typeof import('vue-router')>('vue-router')
  return {
    ...actual,
    useRoute: () => routeState,
    useRouter: () => ({ push: routerPush }),
  }
})

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string) => key,
    }),
  }
})

vi.mock('@/stores/payment', () => ({
  usePaymentStore: () => ({
    pollOrderStatus,
  }),
}))

vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({
    refreshUser,
    isAuthenticated: session.authenticated,
  }),
}))

vi.mock('@/stores/subscriptions', () => ({
  useSubscriptionStore: () => ({ fetchActiveSubscriptions }),
}))

vi.mock('@/api/payment', () => ({
  paymentAPI: {
    verifyOrder,
    verifyOrderPublic,
    resolveOrderPublicByResumeToken,
  },
}))

import PaymentResultView from '../PaymentResultView.vue'
import { PAYMENT_RECOVERY_STORAGE_KEY } from '@/components/payment/paymentFlow'
import { formatPaymentAmount } from '@/components/payment/currency'

const orderFactory = (status: string) => ({
  id: 42,
  user_id: 9,
  amount: 88,
  pay_amount: 88,
  fee_rate: 0,
  payment_type: 'alipay',
  out_trade_no: 'sub2_20260420abcd1234',
  status,
  order_type: 'balance',
  created_at: '2026-04-20T12:00:00Z',
  expires_at: '2026-04-20T12:30:00Z',
  refund_amount: 0,
})

const recoverySnapshotFactory = (resumeToken: string) => ({
  orderId: 42,
  amount: 88,
  qrCode: '',
  expiresAt: '2099-01-01T00:10:00.000Z',
  paymentType: 'alipay',
  payUrl: 'https://pay.example.com/session/42',
  outTradeNo: 'sub2_20260420abcd1234',
  clientSecret: '',
  intentId: '',
  currency: '',
  countryCode: '',
  paymentEnv: '',
  payAmount: 88,
  orderType: 'balance',
  paymentMode: 'popup',
  resumeToken,
  createdAt: Date.UTC(2099, 0, 1, 0, 0, 0),
})

describe('PaymentResultView', () => {
  beforeEach(() => {
    routeState.query = {}
    routerPush.mockReset()
    pollOrderStatus.mockReset()
    verifyOrder.mockReset()
    verifyOrderPublic.mockReset()
    resolveOrderPublicByResumeToken.mockReset()
    refreshUser.mockReset()
    refreshUser.mockResolvedValue({})
    session.authenticated = true
    fetchActiveSubscriptions.mockReset().mockResolvedValue([])
    window.localStorage.clear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders a pending state instead of a failure state when the restored order is still pending', async () => {
    routeState.query = {
      resume_token: 'resume-42',
      order_id: '999',
      status: 'success',
    }
    window.localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, JSON.stringify({
      orderId: 42,
      amount: 88,
      qrCode: '',
      expiresAt: '2099-01-01T00:10:00.000Z',
      paymentType: 'alipay',
      payUrl: 'https://pay.example.com/session/42',
      outTradeNo: 'sub2_20260420abcd1234',
      clientSecret: '',
      intentId: '',
      currency: '',
      countryCode: '',
      paymentEnv: '',
      payAmount: 88,
      orderType: 'balance',
      paymentMode: 'redirect',
      resumeToken: 'resume-42',
      createdAt: Date.UTC(2099, 0, 1, 0, 0, 0),
    }))
    resolveOrderPublicByResumeToken.mockResolvedValue({
      data: orderFactory('PENDING'),
    })

    const wrapper = mount(PaymentResultView, {
      global: {
        stubs: {
          OrderStatusBadge: true,
        },
      },
    })

    await flushPromises()

    expect(resolveOrderPublicByResumeToken).toHaveBeenCalledWith('resume-42')
    expect(pollOrderStatus).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('payment.result.processing')
    expect(wrapper.text()).not.toContain('payment.result.success')
    expect(wrapper.text()).not.toContain('payment.result.failed')
  })

  it('prefers the public resume-token result over a stale restored DB snapshot', async () => {
    routeState.query = {
      resume_token: 'resume-authoritative',
      order_id: '42',
      status: 'success',
    }
    window.localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, JSON.stringify({
      orderId: 42,
      amount: 88,
      qrCode: '',
      expiresAt: '2099-01-01T00:10:00.000Z',
      paymentType: 'alipay',
      payUrl: 'https://pay.example.com/session/42',
      outTradeNo: 'sub2_20260420abcd1234',
      clientSecret: '',
      intentId: '',
      currency: '',
      countryCode: '',
      paymentEnv: '',
      payAmount: 88,
      orderType: 'balance',
      paymentMode: 'popup',
      resumeToken: 'resume-authoritative',
      createdAt: Date.UTC(2099, 0, 1, 0, 0, 0),
    }))
    resolveOrderPublicByResumeToken.mockResolvedValue({
      data: {
        ...orderFactory('COMPLETED'),
        amount: 100,
        pay_amount: 103,
        fee_rate: 3,
      },
    })

    const wrapper = mount(PaymentResultView, {
      global: {
        stubs: {
          OrderStatusBadge: true,
        },
      },
    })

    await flushPromises()

    expect(pollOrderStatus).not.toHaveBeenCalled()
    expect(resolveOrderPublicByResumeToken).toHaveBeenCalledWith('resume-authoritative')
    expect(refreshUser).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('payment.result.success')
    expect(wrapper.text()).toContain('103.00')
    expect(wrapper.text()).toContain('100.00')
    expect(window.localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY)).toBeNull()
  })

  it('waits for completed fulfillment before refreshing the user balance', async () => {
    vi.useFakeTimers()
    routeState.query = {
      resume_token: 'resume-77',
    }
    window.localStorage.setItem(
      PAYMENT_RECOVERY_STORAGE_KEY,
      JSON.stringify(recoverySnapshotFactory('resume-77')),
    )
    resolveOrderPublicByResumeToken
      .mockResolvedValueOnce({
        data: orderFactory('PENDING'),
      })
      .mockResolvedValueOnce({
        data: orderFactory('COMPLETED'),
      })

    const wrapper = mount(PaymentResultView, {
      global: {
        stubs: {
          OrderStatusBadge: true,
        },
      },
    })

    await flushPromises()

    expect(resolveOrderPublicByResumeToken).toHaveBeenCalledTimes(1)
    expect(refreshUser).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('payment.result.processing')
    expect(window.localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY)).not.toBeNull()

    await vi.advanceTimersByTimeAsync(2000)
    await flushPromises()

    expect(resolveOrderPublicByResumeToken).toHaveBeenCalledTimes(2)
    expect(refreshUser).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('payment.result.success')
    expect(wrapper.text()).not.toContain('payment.result.failed')
    expect(window.localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY)).toBeNull()
  })

  it('continues through PAID and RECHARGING before refreshing the fulfilled balance once', async () => {
    vi.useFakeTimers()
    routeState.query = { resume_token: 'paid' }
    for (const status of ['PAID', 'RECHARGING', 'COMPLETED']) {
      resolveOrderPublicByResumeToken.mockResolvedValueOnce({ data: orderFactory(status) })
    }
    const wrapper = mount(PaymentResultView, { global: { stubs: { OrderStatusBadge: true } } })
    await flushPromises()
    expect(wrapper.text()).toContain('payment.result.success')
    await vi.advanceTimersByTimeAsync(2000)
    expect(resolveOrderPublicByResumeToken).toHaveBeenCalledTimes(2)
    expect(refreshUser).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(8000)
    expect(resolveOrderPublicByResumeToken).toHaveBeenCalledTimes(3)
    expect(refreshUser).toHaveBeenCalledTimes(1)
    expect(fetchActiveSubscriptions).not.toHaveBeenCalled()
  })

  it.each([true, false])('refreshes a fulfilled subscription only when logged in (%s)', async (authenticated) => {
    session.authenticated = authenticated
    routeState.query = { resume_token: 'subscription' }
    resolveOrderPublicByResumeToken.mockResolvedValueOnce({
      data: { ...orderFactory('COMPLETED'), order_type: 'subscription' },
    })
    const wrapper = mount(PaymentResultView, { global: { stubs: { OrderStatusBadge: true } } })
    await flushPromises()
    expect(fetchActiveSubscriptions).toHaveBeenCalledTimes(authenticated ? 1 : 0)
    if (authenticated) expect(fetchActiveSubscriptions).toHaveBeenCalledWith(true)
    expect(refreshUser).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('payment.result.success')
  })

  it('bounds polling for an order that stays in RECHARGING', async () => {
    vi.useFakeTimers()
    routeState.query = { order_id: '42' }
    pollOrderStatus.mockResolvedValue(orderFactory('RECHARGING'))
    mount(PaymentResultView, { global: { stubs: { OrderStatusBadge: true } } })
    await flushPromises()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(pollOrderStatus).toHaveBeenCalledTimes(16)
    expect(refreshUser).not.toHaveBeenCalled()
  })

  it('does not clear another checkout when the previous result arrives late', async () => {
    routeState.query = { resume_token: 'first' }
    window.localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, JSON.stringify(recoverySnapshotFactory('first')))
    resolveOrderPublicByResumeToken.mockResolvedValueOnce({ data: orderFactory('COMPLETED') })
    mount(PaymentResultView, { global: { stubs: { OrderStatusBadge: true } } })
    const next = JSON.stringify({ ...recoverySnapshotFactory('second'), orderId: 99 })
    window.localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, next)
    await flushPromises()
    expect(window.localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY)).toBe(next)
  })

  it.each(['PENDING', 'COMPLETED'])('ignores a late %s response after leaving the page', async (status) => {
    vi.useFakeTimers()
    routeState.query = { resume_token: 'late' }
    resolveOrderPublicByResumeToken.mockResolvedValue({ data: orderFactory(status) })
    const wrapper = mount(PaymentResultView, { global: { stubs: { OrderStatusBadge: true } } })
    wrapper.unmount()
    await flushPromises()
    await vi.advanceTimersByTimeAsync(4000)
    expect(resolveOrderPublicByResumeToken).toHaveBeenCalledTimes(1)
    expect(refreshUser).not.toHaveBeenCalled()
  })

  it('ignores an in-flight polling response when the result page is unmounted', async () => {
    vi.useFakeTimers()
    routeState.query = { resume_token: 'first' }
    const snapshot = JSON.stringify(recoverySnapshotFactory('first'))
    window.localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, snapshot)
    let complete!: (response: { data: ReturnType<typeof orderFactory> }) => void
    resolveOrderPublicByResumeToken
      .mockResolvedValueOnce({ data: orderFactory('PENDING') })
      .mockReturnValueOnce(new Promise((resolve) => { complete = resolve }))
    const wrapper = mount(PaymentResultView, { global: { stubs: { OrderStatusBadge: true } } })
    await flushPromises()
    await vi.advanceTimersByTimeAsync(2000)
    expect(resolveOrderPublicByResumeToken).toHaveBeenCalledTimes(2)
    wrapper.unmount()
    complete({ data: orderFactory('COMPLETED') })
    await flushPromises()
    expect(refreshUser).not.toHaveBeenCalled()
    expect(window.localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY)).toBe(snapshot)
  })

  it('keeps the successful result when refreshing the user balance fails', async () => {
    routeState.query = {
      resume_token: 'resume-refresh-failure',
    }
    resolveOrderPublicByResumeToken.mockResolvedValue({
      data: orderFactory('COMPLETED'),
    })
    refreshUser.mockRejectedValueOnce(new Error('profile refresh failed'))

    const wrapper = mount(PaymentResultView, {
      global: {
        stubs: {
          OrderStatusBadge: true,
        },
      },
    })

    await flushPromises()

    expect(refreshUser).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('payment.result.success')
    expect(wrapper.text()).not.toContain('payment.result.failed')
  })

  it('falls back to order_id polling when resume-token recovery fails', async () => {
    routeState.query = {
      resume_token: 'resume-fail',
      order_id: '77',
    }
    window.localStorage.setItem(
      PAYMENT_RECOVERY_STORAGE_KEY,
      JSON.stringify({
        ...recoverySnapshotFactory('resume-fail'),
        orderId: 42,
      }),
    )
    resolveOrderPublicByResumeToken.mockRejectedValueOnce(new Error('resume failed'))
    pollOrderStatus.mockResolvedValueOnce({
      ...orderFactory('PAID'),
      id: 77,
    })

    const wrapper = mount(PaymentResultView, {
      global: {
        stubs: {
          OrderStatusBadge: true,
        },
      },
    })

    await flushPromises()

    expect(resolveOrderPublicByResumeToken).toHaveBeenCalledWith('resume-fail')
    expect(pollOrderStatus).toHaveBeenCalledWith(77)
    expect(verifyOrderPublic).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('payment.result.success')
    expect(window.localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY)).toBeNull()
  })

  it('falls back to public out_trade_no verification when resume_token recovery fails in legacy return flows', async () => {
    routeState.query = {
      resume_token: 'resume-fail',
      out_trade_no: 'legacy-should-not-run',
      trade_status: 'TRADE_SUCCESS',
    }
    resolveOrderPublicByResumeToken.mockRejectedValueOnce(new Error('resume failed'))
    verifyOrderPublic.mockResolvedValueOnce({
      data: {
        ...orderFactory('PAID'),
        out_trade_no: 'legacy-should-not-run',
      },
    })

    const wrapper = mount(PaymentResultView, {
      global: {
        stubs: {
          OrderStatusBadge: true,
        },
      },
    })

    await flushPromises()

    expect(resolveOrderPublicByResumeToken).toHaveBeenCalledWith('resume-fail')
    expect(verifyOrderPublic).toHaveBeenCalledWith('legacy-should-not-run')
    expect(pollOrderStatus).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('payment.result.success')
  })

  it('ignores a stale global recovery snapshot when legacy return markers do not identify the order', async () => {
    routeState.query = {
      trade_status: 'TRADE_SUCCESS',
    }
    window.localStorage.setItem(
      PAYMENT_RECOVERY_STORAGE_KEY,
      JSON.stringify(recoverySnapshotFactory('resume-stale')),
    )

    const wrapper = mount(PaymentResultView, {
      global: {
        stubs: {
          OrderStatusBadge: true,
        },
      },
    })

    await flushPromises()

    expect(resolveOrderPublicByResumeToken).not.toHaveBeenCalled()
    expect(verifyOrderPublic).not.toHaveBeenCalled()
    expect(pollOrderStatus).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('payment.result.failed')
    expect(wrapper.text()).not.toContain('sub2_20260420abcd1234')
  })

  it('uses public out_trade_no verification when no signed resume context is available', async () => {
    routeState.query = {
      out_trade_no: 'legacy-123',
      trade_status: 'TRADE_SUCCESS',
    }
    verifyOrder.mockRejectedValue(new Error('auth required'))
    verifyOrderPublic.mockResolvedValue({
      data: orderFactory('PAID'),
    })

    const wrapper = mount(PaymentResultView, {
      global: {
        stubs: {
          OrderStatusBadge: true,
        },
      },
    })

    await flushPromises()

    expect(verifyOrder).toHaveBeenCalledWith('legacy-123')
    expect(verifyOrderPublic).toHaveBeenCalledWith('legacy-123')
    expect(pollOrderStatus).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('payment.result.success')
  })

  it('renders the minimal public out_trade_no verification result without payment_type', async () => {
    routeState.query = {
      out_trade_no: 'legacy-minimal',
      trade_status: 'TRADE_SUCCESS',
    }
    verifyOrder.mockRejectedValue(new Error('auth required'))
    verifyOrderPublic.mockResolvedValue({
      data: {
        out_trade_no: 'legacy-minimal',
        status: 'PAID',
        paid: true,
        created_at: '2026-04-20T12:00:00Z',
        expires_at: '2026-04-20T12:30:00Z',
      },
    })

    const wrapper = mount(PaymentResultView, {
      global: {
        stubs: {
          OrderStatusBadge: true,
        },
      },
    })

    await flushPromises()

    expect(wrapper.text()).toContain('payment.result.success')
    expect(wrapper.text()).toContain('legacy-minimal')
    expect(wrapper.text()).not.toContain('payment.orders.paymentMethod')
  })

  it('prefers authenticated order verification before falling back to public lookup', async () => {
    routeState.query = {
      out_trade_no: 'auth-verify-123',
      trade_status: 'TRADE_SUCCESS',
    }
    verifyOrder.mockResolvedValue({
      data: orderFactory('COMPLETED'),
    })

    const wrapper = mount(PaymentResultView, {
      global: {
        stubs: {
          OrderStatusBadge: true,
        },
      },
    })

    await flushPromises()

    expect(verifyOrder).toHaveBeenCalledWith('auth-verify-123')
    expect(verifyOrderPublic).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('payment.result.success')
  })

  it('does not use public out_trade_no verification for bare order numbers without legacy return markers', async () => {
    routeState.query = {
      out_trade_no: 'legacy-bare',
    }

    mount(PaymentResultView, {
      global: {
        stubs: {
          OrderStatusBadge: true,
        },
      },
    })

    await flushPromises()

    expect(verifyOrderPublic).not.toHaveBeenCalled()
  })

  it('resolves order by resume token when local recovery snapshot is missing', async () => {
    routeState.query = {
      resume_token: 'resume-77',
    }
    resolveOrderPublicByResumeToken.mockResolvedValue({
      data: orderFactory('PAID'),
    })

    const wrapper = mount(PaymentResultView, {
      global: {
        stubs: {
          OrderStatusBadge: true,
        },
      },
    })

    await flushPromises()

    expect(resolveOrderPublicByResumeToken).toHaveBeenCalledWith('resume-77')
    expect(wrapper.text()).toContain('payment.result.success')
  })

  it('uses the currency returned by the order API when rendering amounts', async () => {
    routeState.query = {
      resume_token: 'resume-hkd',
    }
    resolveOrderPublicByResumeToken.mockResolvedValue({
      data: {
        ...orderFactory('PAID'),
        currency: 'HKD',
        amount: 100,
        pay_amount: 103,
        fee_rate: 3,
      },
    })

    const wrapper = mount(PaymentResultView, {
      global: {
        stubs: {
          OrderStatusBadge: true,
        },
      },
    })

    await flushPromises()

    expect(wrapper.text()).toContain(formatPaymentAmount(103, 'HKD'))
  })

  it('normalizes aliased payment methods before rendering the label', async () => {
    routeState.query = {
      resume_token: 'resume-88',
    }
    resolveOrderPublicByResumeToken.mockResolvedValueOnce({
      data: {
        ...orderFactory('PAID'),
        payment_type: 'alipay_direct',
      },
    })

    const wrapper = mount(PaymentResultView, {
      global: {
        stubs: {
          OrderStatusBadge: true,
        },
      },
    })

    await flushPromises()

    expect(wrapper.text()).toContain('payment.methods.alipay')
    expect(wrapper.text()).not.toContain('payment.methods.alipay_direct')
  })
})

describe('PaymentResultView rendering and recovery branches', () => {
  beforeEach(() => {
    routeState.query = {}
    routerPush.mockReset()
    pollOrderStatus.mockReset()
    verifyOrder.mockReset()
    verifyOrderPublic.mockReset()
    resolveOrderPublicByResumeToken.mockReset()
    refreshUser.mockReset()
    refreshUser.mockResolvedValue({})
    window.localStorage.clear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  function mountView() {
    return mount(PaymentResultView, {
      global: { stubs: { OrderStatusBadge: true } },
    })
  }

  it('renders fee, bonus, credited amounts and subscription order rows', async () => {
    routeState.query = { resume_token: 'r1' }
    resolveOrderPublicByResumeToken.mockResolvedValue({
      data: {
        ...orderFactory('COMPLETED'),
        amount: 90,
        pay_amount: 103,
        fee_rate: 3,
        bonus_amount: 5,
        order_type: 'subscription',
        payment_type: 'alipay',
      },
    })
    const wrapper = mountView()
    await flushPromises()
    const text = wrapper.text()
    expect(text).toContain('payment.orders.orderId')
    expect(text).toContain('#42')
    expect(text).toContain('payment.orders.orderNo')
    expect(text).toContain('sub2_20260420abcd1234')
    expect(text).toContain('payment.orders.baseAmount')
    expect(text).toContain('payment.orders.fee')
    expect(text).toContain('(3%)')
    expect(text).toContain('payment.orders.payAmount')
    expect(text).toContain('payment.orders.bonusAmount')
    expect(text).toContain('+$5.00')
    expect(text).toContain('payment.orders.creditedAmount')
    expect(text).toContain('payment.orders.paymentMethod')
    expect(text).toContain('payment.orders.status')
    expect(refreshUser).not.toHaveBeenCalled()
    await wrapper.get('button.btn-secondary').trigger('click')
    await wrapper.get('button.btn-primary').trigger('click')
    expect(routerPush).toHaveBeenNthCalledWith(1, '/purchase')
    expect(routerPush).toHaveBeenNthCalledWith(2, '/orders')
    wrapper.unmount()
  })

  it('renders balance credited amount and skips hidden optional fields', async () => {
    routeState.query = { resume_token: 'r2' }
    resolveOrderPublicByResumeToken.mockResolvedValue({
      data: {
        ...orderFactory('RECHARGING'),
        amount: 88,
        pay_amount: 90,
        fee_rate: 0,
        payment_type: '',
        bonus_amount: -1,
      },
    })
    const wrapper = mountView()
    await flushPromises()
    const text = wrapper.text()
    expect(text).toContain('payment.result.success')
    expect(text).toContain('$88.00')
    expect(text).toContain('payment.orders.creditedAmount')
    expect(text).not.toContain('payment.orders.fee')
    expect(text).not.toContain('payment.orders.bonusAmount')
    expect(text).not.toContain('payment.orders.paymentMethod')
    wrapper.unmount()
  })

  it.each([
    ['CREATED', 'payment.result.processing'],
    ['PROCESSING', 'payment.result.processing'],
    ['FAILED', 'payment.result.failed'],
    ['REFUNDED', 'payment.result.failed'],
  ])('renders status %s with title %s', async (status, title) => {
    routeState.query = { resume_token: `r-${status}` }
    resolveOrderPublicByResumeToken.mockResolvedValue({
      data: orderFactory(status),
    })
    const wrapper = mountView()
    await flushPromises()
    expect(wrapper.text()).toContain(title)
    wrapper.unmount()
  })

  it('renders legacy return info and preserves a different checkout recovery snapshot', async () => {
    window.localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, JSON.stringify(recoverySnapshotFactory('old')))
    routeState.query = {
      out_trade_no: 'legacy-trade',
      trade_status: 'WAIT',
      money: '12.5',
      type: 'alipay_direct',
    }
    verifyOrder.mockRejectedValue(new Error('auth unavailable'))
    verifyOrderPublic.mockRejectedValue(new Error('missing'))
    const wrapper = mountView()
    await flushPromises()
    const text = wrapper.text()
    expect(text).toContain('legacy-trade')
    expect(text).toContain('payment.orders.payAmount')
    expect(text).toContain('payment.methods.alipay')
    expect(text).toContain('payment.result.failed')
    expect(pollOrderStatus).not.toHaveBeenCalled()
    expect(window.localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY)).not.toBeNull()
    wrapper.unmount()
  })

  it('renders legacy return info without optional money or payment type', async () => {
    routeState.query = {
      out_trade_no: 'legacy-min',
      trade_status: 'WAIT',
      money: '',
      type: '',
    }
    verifyOrder.mockRejectedValue(new Error('auth unavailable'))
    verifyOrderPublic.mockRejectedValue(new Error('missing'))
    const wrapper = mountView()
    await flushPromises()
    const text = wrapper.text()
    expect(text).toContain('legacy-min')
    expect(text).not.toContain('payment.orders.payAmount')
    expect(text).not.toContain('payment.orders.paymentMethod')
    wrapper.unmount()
  })

  it('falls back from failed resume token to public trade verification then public endpoint', async () => {
    routeState.query = {
      resume_token: 'stale-token',
      out_trade_no: 'legacy-trade',
      trade_status: 'OK',
    }
    resolveOrderPublicByResumeToken.mockRejectedValue(new Error('stale'))
    verifyOrder.mockRejectedValue(new Error('auth'))
    verifyOrderPublic.mockResolvedValueOnce({
      data: { ...orderFactory('PAID'), payment_type: 'wxpay' },
    })
    const wrapper = mountView()
    await flushPromises()
    expect(verifyOrder).toHaveBeenCalledWith('legacy-trade')
    expect(verifyOrderPublic).toHaveBeenCalledWith('legacy-trade')
    expect(wrapper.text()).toContain('payment.result.success')
    expect(wrapper.text()).toContain('payment.methods.wxpay')
    wrapper.unmount()
  })

  it('restores matching recovery snapshots with currency and out trade no', async () => {
    window.localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, JSON.stringify({
      ...recoverySnapshotFactory('old'),
      currency: 'usd',
    }))
    routeState.query = { out_trade_no: 'sub2_20260420abcd1234' }
    pollOrderStatus.mockResolvedValueOnce(orderFactory('COMPLETED'))
    const wrapper = mountView()
    await flushPromises()
    expect(pollOrderStatus).toHaveBeenCalledWith(42)
    expect(wrapper.text()).toContain(formatPaymentAmount(88, 'USD'))
    expect(window.localStorage.getItem(PAYMENT_RECOVERY_STORAGE_KEY)).toBeNull()
    wrapper.unmount()
  })

  it('ignores snapshots whose order id or trade number does not match the route', async () => {
    window.localStorage.setItem(PAYMENT_RECOVERY_STORAGE_KEY, JSON.stringify(recoverySnapshotFactory('old')))
    routeState.query = { order_id: '99', trade_status: 'OK' }
    pollOrderStatus.mockResolvedValueOnce(orderFactory('COMPLETED'))
    const first = mountView()
    await flushPromises()
    expect(pollOrderStatus).toHaveBeenCalledWith(99)
    first.unmount()

    pollOrderStatus.mockReset()
    routeState.query = { out_trade_no: 'other-trade', trade_status: '' }
    verifyOrder.mockRejectedValue(new Error('auth'))
    verifyOrderPublic.mockRejectedValue(new Error('missing'))
    const second = mountView()
    await flushPromises()
    expect(pollOrderStatus).not.toHaveBeenCalled()
    expect(second.text()).toContain('payment.result.failed')
    second.unmount()

    routeState.query = {}
    pollOrderStatus.mockResolvedValueOnce(orderFactory('COMPLETED'))
    const third = mountView()
    await flushPromises()
    expect(pollOrderStatus).not.toHaveBeenCalled()
    third.unmount()
  })

  it('keeps polling pending orders until completion and clears timers on unmount', async () => {
    vi.useFakeTimers()
    routeState.query = { order_id: '42' }
    pollOrderStatus
      .mockResolvedValueOnce(orderFactory('PENDING'))
      .mockResolvedValueOnce(orderFactory('PROCESSING'))
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(orderFactory('COMPLETED'))
    const wrapper = mountView()
    await flushPromises()
    expect(wrapper.text()).toContain('payment.result.processing')

    await vi.advanceTimersByTimeAsync(2000)
    expect(pollOrderStatus).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(2000)
    await vi.advanceTimersByTimeAsync(2000)
    expect(wrapper.text()).toContain('payment.result.success')
    wrapper.unmount()

    pollOrderStatus.mockReset()
    pollOrderStatus.mockResolvedValue(orderFactory('PENDING'))
    const pending = mountView()
    await flushPromises()
    expect(pollOrderStatus).toHaveBeenCalledTimes(1)
    pending.unmount()
    await vi.advanceTimersByTimeAsync(2000)
    expect(pollOrderStatus).toHaveBeenCalledTimes(1)
  })

  it('stops polling pending orders after the maximum refresh attempts', async () => {
    vi.useFakeTimers()
    routeState.query = { order_id: '42' }
    pollOrderStatus.mockResolvedValue(orderFactory('PENDING'))
    const wrapper = mountView()
    await flushPromises()
    for (let i = 0; i < 20; i += 1) {
      await vi.advanceTimersByTimeAsync(2000)
    }
    expect(pollOrderStatus).toHaveBeenCalledTimes(16)
    wrapper.unmount()
  })

  it('refreshes balances for completed public orders and polls after resume fallback', async () => {
    routeState.query = { resume_token: 'r3' }
    resolveOrderPublicByResumeToken.mockResolvedValueOnce({
      data: { status: 'COMPLETED', out_trade_no: 'pub', amount: 1, pay_amount: 1 },
    })
    const wrapper = mountView()
    await flushPromises()
    expect(refreshUser).toHaveBeenCalledTimes(1)
    await wrapper.get('button.btn-primary').trigger('click')
    expect(routerPush).toHaveBeenCalledWith('/orders')
    wrapper.unmount()
  })

  it('keeps order result when profile refresh fails', async () => {
    refreshUser.mockRejectedValueOnce(new Error('down'))
    routeState.query = { resume_token: 'r4' }
    resolveOrderPublicByResumeToken.mockResolvedValue({
      data: { ...orderFactory('COMPLETED'), order_type: 'balance' },
    })
    const wrapper = mountView()
    await flushPromises()
    expect(refreshUser).toHaveBeenCalled()
    expect(wrapper.text()).toContain('payment.result.success')
    wrapper.unmount()
  })
})
