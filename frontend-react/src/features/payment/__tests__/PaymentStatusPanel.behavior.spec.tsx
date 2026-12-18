import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { paymentAPI } from '@/api/payment'
import { createAlipayDeepLinkLauncher } from '../alipayDeepLink'
import { PaymentStatusPanel } from '../components/PaymentStatusPanel'

const mocks = vi.hoisted(() => ({ launcher: { launch: vi.fn(), dispose: vi.fn() }, onState: null as null | ((state: string) => void), showToast: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/api/payment', () => ({ paymentAPI: { getOrder: vi.fn(), verifyOrder: vi.fn(), cancelOrder: vi.fn() } }))
vi.mock('@/stores/app', () => ({ useAppStore: (selector: (state: { showToast: typeof mocks.showToast }) => unknown) => selector({ showToast: mocks.showToast }) }))
vi.mock('../alipayDeepLink', () => ({
  createAlipayDeepLinkLauncher: (options: { onStateChange: (state: string) => void }) => {
    mocks.onState = options.onStateChange
    return mocks.launcher
  },
}))

// Requirement: the status panel polls and verifies until terminal outcome,
// settles once, renders QR/redirect/deep-link states, ignores late/canceled
// responses, and reports cancel/verification failures without false success.
vi.mock('qrcode', () => ({ default: { toCanvas: vi.fn().mockResolvedValue(undefined) } }))
import QRCode from 'qrcode'

const base = {
  orderId: 7, amount: 100, payAmount: 100, qrCode: '', expiresAt: new Date(Date.now() + 600000).toISOString(),
  paymentType: 'alipay', onDone: vi.fn(), onSuccess: vi.fn(), onSettled: vi.fn(),
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  mocks.onState = null
  vi.mocked(QRCode.toCanvas).mockResolvedValue(undefined)
  vi.mocked(paymentAPI.getOrder).mockResolvedValue({ data: { id: 7, status: 'PENDING' } } as never)
  vi.mocked(paymentAPI.verifyOrder).mockResolvedValue({ data: { id: 7, status: 'PENDING' } } as never)
  vi.mocked(paymentAPI.cancelOrder).mockResolvedValue({ data: {} } as never)
})
afterEach(() => { vi.useRealTimers() })

describe('PaymentStatusPanel rendering and outcomes', () => {
  it('renders the QR canvas, payment logos, hints and reopens the pay window', async () => {
    const popup = vi.spyOn(window, 'open').mockReturnValue({ closed: false } as never)
    const { rerender } = render(<PaymentStatusPanel {...base} qrCode="qr" payUrl="https://pay.example/start" paymentType="alipay_direct" />)
    await act(async () => { await Promise.resolve() })
    expect(QRCode.toCanvas).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), 'qr', { width: 220, margin: 2, errorCorrectionLevel: 'M' })
    expect(screen.getByText('payment.qr.scanAlipay')).toBeInTheDocument()
    expect(screen.getByText('payment.qr.scanAlipayHint')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'payment.qr.openPayWindow' }))
    expect(popup).toHaveBeenCalledWith('https://pay.example/start', 'paymentPopup', expect.any(String))

    rerender(<PaymentStatusPanel {...base} qrCode="qr" paymentType="wxpay_direct" />)
    expect(screen.getByText('payment.qr.scanWxpay')).toBeInTheDocument()
    expect(screen.getByText('payment.qr.scanWxpayHint')).toBeInTheDocument()
    rerender(<PaymentStatusPanel {...base} qrCode="" paymentType="custom" />)
    expect(screen.getByText('payment.qr.payInNewWindowHint')).toBeInTheDocument()
    expect(screen.queryByText('payment.qr.scanToPay')).not.toBeInTheDocument()
    rerender(<PaymentStatusPanel {...base} qrCode="qr" paymentType="custom" />)
    expect(screen.getByText('payment.qr.scanToPay')).toBeInTheDocument()
    expect(screen.queryByText('payment.qr.scanAlipayHint')).not.toBeInTheDocument()
  })

  it('settles success with order details, confirms done and renders subscription success text', async () => {
    const props = { ...base, orderType: 'subscription', currency: 'CNY', onDone: vi.fn() }
    vi.mocked(paymentAPI.getOrder).mockResolvedValue({ data: { id: 7, status: 'PAID', amount: 88, pay_amount: 90, currency: 'USD', out_trade_no: 'trade-7' } } as never)
    const { rerender } = render(<PaymentStatusPanel {...props} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(screen.getByText('payment.result.subscriptionSuccess')).toBeInTheDocument()
    expect(screen.getByText('#7')).toBeInTheDocument()
    expect(screen.getByText('trade-7')).toBeInTheDocument()
    expect(screen.getByText('$88.00')).toBeInTheDocument()
    expect(screen.getByText(/90\.00/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'common.confirm' }))
    expect(props.onDone).toHaveBeenCalledTimes(1)
    rerender(<PaymentStatusPanel {...props} orderType="balance" />)
    expect(screen.getByText('payment.result.success')).toBeInTheDocument()
  })

  it('settles canceled and failed terminal states from polling without duplicate callbacks', async () => {
    vi.mocked(paymentAPI.getOrder).mockResolvedValueOnce({ data: { id: 7, status: 'CANCELLED' } } as never)
    const onSettled = vi.fn(); const onSuccess = vi.fn()
    const first = render(<PaymentStatusPanel {...base} onSettled={onSettled} onSuccess={onSuccess} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(onSettled).toHaveBeenCalledWith('cancelled')
    expect(screen.getByText('payment.qr.cancelled')).toBeInTheDocument()
    expect(screen.getByText('payment.qr.cancelledDesc')).toBeInTheDocument()
    expect(onSuccess).not.toHaveBeenCalled()
    first.unmount()

    vi.mocked(paymentAPI.getOrder).mockResolvedValueOnce({ data: { id: 7, status: 'FAILED' } } as never)
    render(<PaymentStatusPanel {...base} onSettled={onSettled} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(screen.getByText('payment.qr.expired')).toBeInTheDocument()
    expect(onSettled).toHaveBeenLastCalledWith('expired')
  })

  it('retries verification for pending Alipay/WeChat orders and falls back to the original order on verify errors', async () => {
    vi.mocked(paymentAPI.getOrder).mockResolvedValueOnce({ data: { id: 7, status: 'PENDING', out_trade_no: 'trade-7' } } as never)
      .mockResolvedValueOnce({ data: { id: 7, status: 'COMPLETED' } } as never)
    vi.mocked(paymentAPI.verifyOrder).mockRejectedValueOnce(new Error('verify offline'))
    const props = { ...base, paymentType: 'wxpay' }
    render(<PaymentStatusPanel {...props} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(paymentAPI.verifyOrder).toHaveBeenCalledWith('trade-7')
    expect(screen.queryByText('payment.result.success')).not.toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(paymentAPI.getOrder).toHaveBeenCalledTimes(2)
    expect(screen.getByText('payment.result.success')).toBeInTheDocument()
  })

  it('ignores a transient getOrder failure and an initial already-expired timestamp', async () => {
    vi.mocked(paymentAPI.getOrder).mockRejectedValueOnce(new Error('network')) .mockResolvedValueOnce({ data: { id: 7, status: 'PAID' } } as never)
    const onSettled = vi.fn()
    const view = render(<PaymentStatusPanel {...base} onSettled={onSettled} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(onSettled).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(onSettled).toHaveBeenCalledWith('success')
    view.unmount()

    const expired = vi.fn()
    render(<PaymentStatusPanel {...base} expiresAt="2000-01-01T00:00:00Z" onSettled={expired} />)
    expect(expired).toHaveBeenCalledWith('expired')
    expect(paymentAPI.getOrder).toHaveBeenCalledTimes(2)
  })

  it('reports cancellation failures without settling and keeps the button usable', async () => {
    vi.mocked(paymentAPI.cancelOrder).mockRejectedValueOnce({ response: { data: { detail: 'cancel blocked' } } })
    const onSettled = vi.fn()
    render(<PaymentStatusPanel {...base} onSettled={onSettled} />)
    fireEvent.click(screen.getByRole('button', { name: 'payment.qr.cancelOrder' }))
    await act(async () => { await Promise.resolve() })
    expect(mocks.showToast).toHaveBeenCalledWith('error', 'cancel blocked')
    expect(onSettled).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'payment.qr.cancelOrder' })).toBeEnabled()
  })

  it('shows mobile Alipay deep-link states, falls back to QR with reopen/save controls', async () => {
    const toDataUrl = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA==')
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    const view = render(<PaymentStatusPanel {...base} qrCode="qr-alipay" mobileAlipayDeepLink outTradeNo="trade-9" />)
    expect(createAlipayDeepLinkLauncher).toBeDefined()
    expect(mocks.launcher.launch).toHaveBeenCalled()
    expect(screen.getByText('payment.qr.alipayWaitingHint')).toBeInTheDocument()
    act(() => { mocks.onState!('launching') })
    expect(screen.getByText('payment.qr.alipayOpening')).toBeInTheDocument()
    act(() => { mocks.onState!('backgrounded') })
    fireEvent.click(screen.getByRole('button', { name: 'payment.qr.reopenAlipay' }))
    expect(screen.getByText('payment.qr.alipayWaitingHint')).toBeInTheDocument()
    act(() => { mocks.onState!('fallback') })
    expect(screen.getByText('payment.qr.scanAlipay')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'payment.qr.saveQRCode' }))
    expect(toDataUrl).toHaveBeenCalledWith('image/png')
    expect(click).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'payment.qr.reopenAlipay' }))
    expect(screen.getByText('payment.qr.scanAlipay')).toBeInTheDocument()
    view.unmount()
    expect(mocks.launcher.dispose).toHaveBeenCalled()
  })
})
