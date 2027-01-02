import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { PaymentStatusPanel } from '../components/PaymentStatusPanel'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('qrcode', () => ({ default: { toCanvas: vi.fn().mockResolvedValue(undefined) } }))
vi.mock('@/api/payment', () => ({ paymentAPI: { getOrder: vi.fn(), verifyOrder: vi.fn(), cancelOrder: vi.fn() } }))
import { paymentAPI } from '@/api/payment'

// Success/failure/boundary/cancellation scenarios: terminal callbacks fire once,
// late responses after unmount are ignored, and duplicate cancel clicks write once.
const base = { orderId: 7, amount: 100, payAmount: 100, qrCode: '', expiresAt: new Date(Date.now() + 600000).toISOString(), paymentType: 'alipay', onDone: vi.fn(), onSuccess: vi.fn(), onSettled: vi.fn() }
async function flush() { await act(async () => { await Promise.resolve() }) }
describe('PaymentStatusPanel lifecycle', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.clearAllMocks(); vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null) })
  afterEach(() => vi.useRealTimers())

  it('settles success once and does not process a late second response', async () => {
    let resolve!: (value: { data: Awaited<ReturnType<typeof paymentAPI.getOrder>>['data'] }) => void
    vi.mocked(paymentAPI.getOrder).mockReturnValue(new Promise(done => { resolve = done }))
    const props = { ...base, onDone: vi.fn(), onSuccess: vi.fn(), onSettled: vi.fn() }
    const view = render(<PaymentStatusPanel {...props} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    await act(async () => { resolve({ data: { id: 7, status: 'COMPLETED' } as never }) })
    expect(props.onSuccess).toHaveBeenCalledTimes(1)
    expect(props.onSettled).toHaveBeenCalledWith('success')
    view.unmount()
    await act(async () => { await vi.advanceTimersByTimeAsync(9000) })
    expect(paymentAPI.getOrder).toHaveBeenCalledTimes(1)
  })

  it('ignores a response that arrives after unmount', async () => {
    let resolve!: (value: { data: never }) => void
    vi.mocked(paymentAPI.getOrder).mockReturnValue(new Promise(done => { resolve = done }))
    const onSuccess = vi.fn()
    const view = render(<PaymentStatusPanel {...base} onSuccess={onSuccess} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    view.unmount()
    await act(async () => { resolve({ data: { id: 7, status: 'PAID' } as never }) })
    expect(onSuccess).not.toHaveBeenCalled()
  })

  it('cancels once under repeated clicks and exposes cancellation', async () => {
    vi.mocked(paymentAPI.cancelOrder).mockResolvedValue({ data: {} } as never)
    const onSettled = vi.fn()
    render(<MemoryRouter><PaymentStatusPanel {...base} onSettled={onSettled} /></MemoryRouter>)
    const button = screen.getByRole('button', { name: 'payment.qr.cancelOrder' })
    fireEvent.click(button); fireEvent.click(button)
    await flush()
    expect(paymentAPI.cancelOrder).toHaveBeenCalledTimes(1)
    expect(paymentAPI.cancelOrder).toHaveBeenCalledWith(7)
    expect(onSettled).toHaveBeenCalledWith('cancelled')
  })

  it('expires at the boundary without issuing another payment write', async () => {
    render(<PaymentStatusPanel {...base} expiresAt={new Date(Date.now() + 1000).toISOString()} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(screen.getByText('payment.qr.expired')).toBeInTheDocument()
    expect(paymentAPI.getOrder).not.toHaveBeenCalled()
    expect(paymentAPI.cancelOrder).not.toHaveBeenCalled()
  })
})
