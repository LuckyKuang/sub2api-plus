import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import QRCode from 'qrcode'
import { paymentAPI } from '@/api/payment'
import PaymentQRCodePage from '../PaymentQRCodePage'

const mocks = vi.hoisted(() => ({ showToast: vi.fn() }))
vi.mock('@/api/payment', () => ({ paymentAPI: { getOrder: vi.fn(), cancelOrder: vi.fn() } }))
vi.mock('@/stores/app', () => ({ useAppStore: (selector: (state: { showToast: typeof mocks.showToast }) => unknown) => selector({ showToast: mocks.showToast }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('qrcode', () => ({ default: { toCanvas: vi.fn().mockResolvedValue(undefined) } }))

function show(search = '') {
  return render(<MemoryRouter initialEntries={['/payment/qrcode' + search]}><Routes>
    <Route path="/payment/qrcode" element={<PaymentQRCodePage />} />
    <Route path="/purchase" element={<p>Purchase</p>} />
    <Route path="/payment/result" element={<p>Result</p>} />
  </Routes></MemoryRouter>)
}

// Requirement: a missing/expired order never starts polling or writes; terminal
// poll states stop the countdown; cancellation must surface server errors and
// remain single-flight; built-in scan types draw their brand logo.
beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  vi.mocked(QRCode.toCanvas).mockResolvedValue(undefined)
  vi.mocked(paymentAPI.getOrder).mockResolvedValue({ data: { status: 'PENDING' } } as never)
  vi.mocked(paymentAPI.cancelOrder).mockResolvedValue({} as never)
})
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals() })

describe('PaymentQRCodePage behavior', () => {
  it('expires immediately for past or invalid timestamps without polling or cancelling', async () => {
    const first = show('?order_id=7&expires_at=2000-01-01T00:00:00Z&qr=code')
    expect(screen.getByText('payment.qr.expired')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'payment.qr.cancelOrder' })).not.toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(6000))
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(paymentAPI.cancelOrder).not.toHaveBeenCalled()
    first.unmount()

    show('?order_id=8&expires_at=not-a-date')
    expect(screen.getByText('30:00')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'payment.qr.cancelOrder' })).toBeEnabled()
  })

  it.each(['EXPIRED', 'CANCELLED', 'FAILED'])('marks %s terminal responses as expired and stops polling', async status => {
    vi.mocked(paymentAPI.getOrder).mockResolvedValue({ data: { status } } as never)
    show('?order_id=7&qr=code')
    await act(() => vi.advanceTimersByTimeAsync(3000))
    expect(screen.getByText('payment.qr.expired')).toBeInTheDocument()
    expect(screen.queryByText('Result')).not.toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(6000))
    expect(paymentAPI.getOrder).toHaveBeenCalledTimes(1)
  })

  it('reports a rejected cancellation, unlocks the button and keeps the page', async () => {
    vi.mocked(paymentAPI.cancelOrder).mockRejectedValueOnce({ message: 'cancel denied' })
    show('?order_id=7&qr=code')
    const button = screen.getByRole('button', { name: 'payment.qr.cancelOrder' })
    await act(async () => { fireEvent.click(button) })
    expect(mocks.showToast).toHaveBeenCalledWith('error', 'cancel denied')
    expect(button).toBeEnabled()
    expect(screen.queryByText('Purchase')).not.toBeInTheDocument()
    expect(screen.getByText('payment.qr.cancelOrder')).toBeInTheDocument()
  })

  it('draws supported and custom QR codes with the matching logo policy', async () => {
    const context = { fillStyle: '', beginPath: vi.fn(), roundRect: vi.fn(), fill: vi.fn(), drawImage: vi.fn() }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never)
    const images: Array<{ onload: (() => void) | null; src: string }> = []
    vi.stubGlobal('Image', class {
      onload: (() => void) | null = null
      src = ''
      constructor() { images.push(this) }
    })
    show('?order_id=7&qr=code&payment_type=alipay')
    await act(async () => { await Promise.resolve() })
    expect(QRCode.toCanvas).toHaveBeenLastCalledWith(expect.any(HTMLCanvasElement), 'code', { width: 256, margin: 2, errorCorrectionLevel: 'M' })
    expect(images).toHaveLength(1)
    act(() => images[0].onload?.())
    expect(context.roundRect).toHaveBeenCalled()
    expect(context.drawImage).toHaveBeenCalledWith(images[0], expect.any(Number), expect.any(Number), 48, 48)

    vi.mocked(QRCode.toCanvas).mockClear()
    const second = show('?order_id=8&qr=code&payment_type=custom')
    await act(async () => { await Promise.resolve() })
    expect(QRCode.toCanvas).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), 'code', { width: 256, margin: 2, errorCorrectionLevel: 'L' })
    second.unmount()
  })

  it('ignores a QR draw failure and uses the generic title without pay_url', async () => {
    vi.mocked(QRCode.toCanvas).mockRejectedValueOnce(new Error('canvas failed'))
    show('?qr=code&payment_type=custom')
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('payment.qr.scanToPay')
    expect(screen.getByText('payment.qr.waitingPayment')).toBeInTheDocument()
    await act(async () => { await Promise.resolve() })
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  // Cancellation: a poll response arriving after unmount must not navigate and
  // polling must stop.
  it('ignores a payment response that arrives after leaving the page', async () => {
    let resolve!: (value: { data: { status: string } }) => void
    vi.mocked(paymentAPI.getOrder).mockReturnValueOnce(new Promise(done => { resolve = done }) as never)
    const view = show('?order_id=42')
    await act(() => vi.advanceTimersByTimeAsync(3000))
    expect(paymentAPI.getOrder).toHaveBeenCalledTimes(1)
    view.unmount()
    await act(async () => resolve({ data: { status: 'COMPLETED' } }))
    await act(() => vi.advanceTimersByTimeAsync(9000))
    expect(paymentAPI.getOrder).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Result')).not.toBeInTheDocument()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('catches up after timers were suspended', async () => {
    vi.setSystemTime(new Date('2026-09-30T12:00:00Z'))
    show('?order_id=42&qr=code&expires_at=' + encodeURIComponent(new Date(Date.now() + 120_000).toISOString()))
    expect(screen.getByText('02:00')).toBeInTheDocument()
    vi.setSystemTime(Date.now() + 65_000)
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(screen.getByText('00:54')).toBeInTheDocument()
  })

  it('still counts down normally', async () => {
    vi.setSystemTime(new Date('2026-09-30T12:00:00Z'))
    show('?order_id=42&qr=code&expires_at=' + encodeURIComponent(new Date(Date.now() + 120_000).toISOString()))
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(screen.getByText('01:59')).toBeInTheDocument()
  })
})
