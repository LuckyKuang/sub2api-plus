import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, waitFor } from '@testing-library/react'
import TotpSetupModal from '../TotpSetupModal'

const api = vi.hoisted(() => ({ getVerificationMethod: vi.fn(), initiateSetup: vi.fn(), enable: vi.fn(), getStatus: vi.fn() }))
vi.mock('@/api', () => ({ totpAPI: api }))
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,') } }))

beforeEach(() => {
  vi.clearAllMocks()
  api.getVerificationMethod.mockResolvedValue({ method: 'password' })
  api.initiateSetup.mockResolvedValue({ secret: 'EXAMPLE', qr_code_url: '', setup_token: 'setup-token' })
  api.enable.mockResolvedValue({ success: true })
})

async function openCodeStep(onSuccess = vi.fn()) {
  const view = render(<TotpSetupModal onClose={vi.fn()} onSuccess={onSuccess} />)
  const root = () => view.container.querySelector('.fixed.inset-0.z-50') as HTMLElement
  const password = await waitFor(() => {
    const input = root().querySelector<HTMLInputElement>('input[type="password"]')
    if (!input) throw new Error('password input not ready')
    return input
  })
  fireEvent.change(password, { target: { value: 'password' } })
  fireEvent.click(root().querySelector<HTMLButtonElement>('button.btn-primary')!)
  await waitFor(() => expect(root().querySelector('img[alt="QR Code"]')).not.toBeNull())
  fireEvent.click(root().querySelector<HTMLButtonElement>('button.btn-primary')!)
  const inputs = await waitFor(() => {
    const found = Array.from(root().querySelectorAll<HTMLInputElement>('input[maxlength="1"]'))
    if (found.length !== 6) throw new Error('code inputs not ready')
    return found
  })
  return { view, inputs, onSuccess, root }
}

describe('TOTP setup input synchronization (port parity)', () => {
  it('clears displayed digits after verification fails and focuses the first cell', async () => {
    api.enable.mockRejectedValueOnce(new Error('Invalid code'))
    const { inputs, root } = await openCodeStep()
    inputs.forEach((input, index) => fireEvent.input(input, { target: { value: String(index + 1) } }))
    fireEvent.submit(root().querySelector('form')!)
    await waitFor(() => expect(api.enable).toHaveBeenCalledWith({ totp_code: '123456', setup_token: 'setup-token' }))
    await waitFor(() => expect(inputs.every(input => input.value === '')).toBe(true))
    expect(document.activeElement).toBe(inputs[0])
    expect(root().querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true)
  })

  it('submits normally entered digits and reports success', async () => {
    const { inputs, onSuccess, root } = await openCodeStep()
    inputs.forEach((input, index) => fireEvent.input(input, { target: { value: String(index + 1) } }))
    fireEvent.submit(root().querySelector('form')!)
    await waitFor(() => expect(api.enable).toHaveBeenCalledWith({ totp_code: '123456', setup_token: 'setup-token' }))
    expect(onSuccess).toHaveBeenCalledTimes(1)
  })

  it('retains entered digits across the back/next step round-trip', async () => {
    const { inputs, root } = await openCodeStep()
    inputs.forEach((input, index) => fireEvent.input(input, { target: { value: String(index + 1) } }))
    fireEvent.click(root().querySelectorAll<HTMLButtonElement>('button.btn-secondary')[0])
    await waitFor(() => expect(root().querySelector('img[alt="QR Code"]')).not.toBeNull())
    fireEvent.click(root().querySelector<HTMLButtonElement>('button.btn-primary')!)
    const again = await waitFor(() => {
      const found = Array.from(root().querySelectorAll<HTMLInputElement>('input[maxlength="1"]'))
      if (found.length !== 6) throw new Error('code inputs not ready')
      return found
    })
    expect(again.map(input => input.value).join('')).toBe('123456')
  })
})
