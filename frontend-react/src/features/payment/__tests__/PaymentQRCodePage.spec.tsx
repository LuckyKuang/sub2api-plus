import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import QRCode from 'qrcode'
import { paymentAPI } from '@/api/payment'
import PaymentQRCodePage from '../PaymentQRCodePage'

vi.mock('@/api/payment', () => ({ paymentAPI: { getOrder: vi.fn(), cancelOrder: vi.fn() } }))
vi.mock('@/stores/app', () => ({ useAppStore: () => vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('qrcode', () => ({ default: { toCanvas: vi.fn().mockResolvedValue(undefined) } }))

function show(search = '') {
  return render(<MemoryRouter initialEntries={['/payment/qrcode' + search]}><Routes>
    <Route path="/payment/qrcode" element={<PaymentQRCodePage />} />
    <Route path="/purchase" element={<p>Purchase</p>} />
    <Route path="/payment/result" element={<p>Result</p>} />
  </Routes></MemoryRouter>)
}

// Waiting, scanned, expired, failed and paid orders have separate actions.
// Without an order there is no cancel or poll. A slow read cannot overlap,
// or navigate after expiry. Queries never start payment automatically.
describe('PaymentQRCodePage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  })
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })
  it('shows the new window hint without an order, cancel button or extra full-screen shell', async () => {
    const view = show()
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('payment.qr.payInNewWindow')
    expect(screen.getByText('payment.qr.payInNewWindowHint')).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()
    expect(view.container.querySelector('main')).toBeNull()
    expect(screen.getByText('30:00')).toBeVisible()
    await act(() => vi.advanceTimersByTimeAsync(3100))
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(paymentAPI.cancelOrder).not.toHaveBeenCalled()
  })
  it.each([['wxpay_direct', 'Wxpay'], ['alipay', 'Alipay']])('shows the %s scan instructions and no extra link', (type, key) => {
    show('?order_id=7&qr=sample&payment_type=' + type + '&pay_url=https://example.test/')
    expect(QRCode.toCanvas).toHaveBeenCalledExactlyOnceWith(expect.any(HTMLCanvasElement), 'sample', {
      width: 256, margin: 2, errorCorrectionLevel: 'M',
    })
    expect(screen.getByText('payment.qr.scan' + key + 'Hint')).toBeVisible()
    expect(screen.getByRole('button', { name: 'payment.qr.cancelOrder' })).toBeEnabled()
    expect(screen.queryByRole('link')).toBeNull()
  })
  it('offers a safe new tab and only one cancellation for a pending order', async () => {
    vi.mocked(paymentAPI.cancelOrder).mockResolvedValueOnce({} as never)
    show('?order_id=9&pay_url=https://example.test/')
    expect(screen.getByRole('link')).toHaveAttribute('rel', 'noopener noreferrer')
    const cancel = screen.getByRole('button', { name: 'payment.qr.cancelOrder' })
    await act(async () => { fireEvent.click(cancel); fireEvent.click(cancel) })
    expect(paymentAPI.cancelOrder).toHaveBeenCalledExactlyOnceWith(9)
    expect(screen.getByText('Purchase')).toBeVisible()
  })
  it('stops polling after expiry and ignores a late paid response', async () => {
    let resolve!: (value: never) => void
    vi.mocked(paymentAPI.getOrder).mockReturnValueOnce(new Promise(done => { resolve = done }))
    show('?order_id=7&expires_at=' + new Date(Date.now() + 8000).toISOString())
    await act(() => vi.advanceTimersByTimeAsync(9000))
    expect(paymentAPI.getOrder).toHaveBeenCalledExactlyOnceWith(7)
    await act(async () => resolve({ data: { status: 'PAID' } } as never))
    expect(screen.getByText('payment.qr.expired')).toBeVisible()
    expect(screen.queryByText('Result')).toBeNull()
    expect(screen.queryByText('payment.qr.cancelOrder')).toBeNull()
  })
  it('retries a transient read and navigates exactly when paid', async () => {
    vi.mocked(paymentAPI.getOrder).mockRejectedValueOnce(new Error('Transient')).mockResolvedValueOnce({ data: { status: 'PAID' } } as never)
    show('?order_id=8')
    await act(() => vi.advanceTimersByTimeAsync(3000))
    expect(screen.queryByText('Result')).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(3000))
    expect(screen.getByText('Result')).toBeVisible()
    expect(paymentAPI.getOrder).toHaveBeenCalledTimes(2)
  })
})
