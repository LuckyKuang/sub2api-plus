import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'

const routeState = vi.hoisted(() => ({ query: {} as Record<string, unknown> }))
const push = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const pollOrderStatus = vi.hoisted(() => vi.fn())
const cancelOrder = vi.hoisted(() => vi.fn())
const showError = vi.hoisted(() => vi.fn())
const toCanvas = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))

vi.mock('vue-router', () => ({
  useRoute: () => routeState,
  useRouter: () => ({ push }),
}))
vi.mock('vue-i18n', () => ({
  createI18n: () => ({ global: { t: (key: string) => key } }),
  useI18n: () => ({ t: (key: string) => key }),
}))
vi.mock('qrcode', () => ({ default: { toCanvas } }))
vi.mock('@/stores/payment', () => ({ usePaymentStore: () => ({ pollOrderStatus }) }))
vi.mock('@/api/payment', () => ({ paymentAPI: { cancelOrder } }))
vi.mock('@/stores', () => ({ useAppStore: () => ({ showError }) }))
vi.mock('@/utils/apiError', () => ({
  extractI18nErrorMessage: (error: Error) => error.message,
}))

import PaymentQRCodeView from '../PaymentQRCodeView.vue'

enableAutoUnmount(afterEach)

function mountView() {
  return mount(PaymentQRCodeView, {
    global: { stubs: { AppLayout: { template: '<main><slot /></main>' } } },
  })
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

describe('PaymentQRCodeView payment lifecycle', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-17T12:00:00Z'))
    routeState.query = {}
    push.mockClear()
    pollOrderStatus.mockReset().mockResolvedValue(null)
    cancelOrder.mockReset()
    showError.mockReset()
    toCanvas.mockClear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders the QR and expires at the exact countdown boundary without an order action', async () => {
    routeState.query = {
      order_id: 'not-a-number',
      qr: 'https://pay.example.test/qr',
      payment_type: 'card',
      expires_at: '2026-12-17T12:00:02Z',
    }
    const wrapper = mountView()
    await flushPromises()

    expect(toCanvas).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), 'https://pay.example.test/qr', expect.objectContaining({
      errorCorrectionLevel: 'L',
    }))
    expect(wrapper.text()).toContain('00:02')
    expect(wrapper.find('button').exists()).toBe(false)

    await vi.advanceTimersByTimeAsync(1999)
    expect(wrapper.text()).not.toContain('payment.qr.expired')
    await vi.advanceTimersByTimeAsync(1)
    expect(wrapper.text()).toContain('payment.qr.expired')
    expect(pollOrderStatus).not.toHaveBeenCalled()
    expect(cancelOrder).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not overlap slow polls or navigate twice after payment completes', async () => {
    routeState.query = { order_id: '42', expires_at: '2026-12-17T12:30:00Z' }
    const pending = deferred<{ status: string }>()
    pollOrderStatus.mockReturnValueOnce(pending.promise)
    mountView()
    await flushPromises()

    await vi.advanceTimersByTimeAsync(3000)
    await vi.advanceTimersByTimeAsync(3000)
    expect(pollOrderStatus).toHaveBeenCalledOnce()
    expect(pollOrderStatus).toHaveBeenCalledWith(42)

    pending.resolve({ status: 'PAID' })
    await flushPromises()
    expect(push).toHaveBeenCalledOnce()
    expect(push).toHaveBeenCalledWith({ path: '/payment/result', query: { order_id: '42', status: 'success' } })
    await vi.advanceTimersByTimeAsync(9000)
    expect(pollOrderStatus).toHaveBeenCalledOnce()
    expect(push).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('ignores a payment response that arrives after leaving the page', async () => {
    routeState.query = { order_id: '42', expires_at: '2026-12-17T12:30:00Z' }
    const pending = deferred<{ status: string }>()
    pollOrderStatus.mockReturnValueOnce(pending.promise)
    const wrapper = mountView()
    await flushPromises()
    await vi.advanceTimersByTimeAsync(3000)

    wrapper.unmount()
    pending.resolve({ status: 'COMPLETED' })
    await flushPromises()
    await vi.advanceTimersByTimeAsync(9000)
    expect(push).not.toHaveBeenCalled()
    expect(pollOrderStatus).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps cancellation retryable after rejection and submits it only once while pending', async () => {
    routeState.query = { order_id: '42', expires_at: '2026-12-17T12:30:00Z' }
    const pending = deferred<void>()
    cancelOrder.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(undefined)
    const wrapper = mountView()
    await flushPromises()
    const button = wrapper.findAll('button').find(item => item.text() === 'payment.qr.cancelOrder')!

    await button.trigger('click')
    await button.trigger('click')
    expect(cancelOrder).toHaveBeenCalledOnce()
    expect(cancelOrder).toHaveBeenCalledWith(42)
    expect(button.attributes('disabled')).toBeDefined()

    pending.reject(new Error('cancel failed'))
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('cancel failed')
    expect(push).not.toHaveBeenCalled()
    expect(button.attributes('disabled')).toBeUndefined()
    expect(vi.getTimerCount()).toBe(2)

    await button.trigger('click')
    await flushPromises()
    expect(cancelOrder).toHaveBeenCalledTimes(2)
    expect(push).toHaveBeenCalledWith('/purchase')
    expect(vi.getTimerCount()).toBe(0)
  })
})
