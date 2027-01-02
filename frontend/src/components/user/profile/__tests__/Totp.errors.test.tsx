import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import TotpSetupModal from '../TotpSetupModal'
import TotpDisableDialog from '../TotpDisableDialog'

const mocks = vi.hoisted(() => ({
  showError: vi.fn(), showSuccess: vi.fn(),
  totpAPI: { getVerificationMethod: vi.fn(), sendVerifyCode: vi.fn(), initiateSetup: vi.fn(), enable: vi.fn(), disable: vi.fn() },
}))
vi.mock('@/api', () => ({ totpAPI: mocks.totpAPI }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: object) => unknown) => selector({ showError: mocks.showError, showSuccess: mocks.showSuccess }), { getState: () => ({ showError: mocks.showError, showSuccess: mocks.showSuccess }), subscribe: () => () => {} }) }))
vi.mock('i18next', () => ({
  default: { t: (key: string) => key, resolvedLanguage: 'en', language: 'en', on: vi.fn(), off: vi.fn() },
}))
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,qr') } }))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.totpAPI.getVerificationMethod.mockResolvedValue({ method: 'password' })
})

describe.each([
  { name: 'setup', Component: TotpSetupModal, action: mocks.totpAPI.initiateSetup, fallback: 'profile.totp.setupFailed' },
  { name: 'disable', Component: TotpDisableDialog, action: mocks.totpAPI.disable, fallback: 'profile.totp.disableFailed' },
])('TOTP $name errors', ({ name, Component, action, fallback }) => {
  it('shows the verification-method API error before closing', async () => {
    mocks.totpAPI.getVerificationMethod.mockRejectedValue({ status: 503, message: 'Verification is temporarily unavailable' })
    const onClose = vi.fn()
    render(<Component onClose={onClose} />)
    await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith('Verification is temporarily unavailable'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('shows why the email verification code cannot be sent', async () => {
    mocks.totpAPI.getVerificationMethod.mockResolvedValue({ method: 'email' })
    mocks.totpAPI.sendVerifyCode.mockRejectedValue({ status: 429, message: 'Please wait before requesting another code' })
    render(<Component />)
    fireEvent.click(await screen.findByRole('button', { name: 'profile.totp.sendCode' }))
    await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith('Please wait before requesting another code'))
  })

  it.each([
    [{ status: 400, message: 'Incorrect password' }, 'Incorrect password'],
    [{ response: { data: { message: 'Legacy message' } } }, 'Legacy message'],
    [{}, fallback],
  ])('preserves the action error or localized fallback: %j', async (error, expected) => {
    action.mockRejectedValue(error)
    const onSuccess = vi.fn()
    const { container } = render(<Component onSuccess={onSuccess} />)
    await waitFor(() => expect(mocks.totpAPI.getVerificationMethod).toHaveBeenCalled())
    const password = await waitFor(() => {
      const input = container.querySelector<HTMLInputElement>('input[type="password"]')
      if (!input) throw new Error('password input not ready')
      return input
    })
    fireEvent.change(password, { target: { value: 'incorrect-password' } })
    if (name === 'setup') fireEvent.click(container.querySelector<HTMLButtonElement>('.btn-primary')!)
    else fireEvent.submit(container.querySelector('form')!)
    await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith(expected))
    expect(onSuccess).not.toHaveBeenCalled()
  })
})

it('shows the reason a TOTP code was rejected', async () => {
  mocks.totpAPI.initiateSetup.mockResolvedValue({ secret: 'EXAMPLE', qr_code_url: '', setup_token: 'setup-token' })
  mocks.totpAPI.enable.mockRejectedValue({ status: 400, message: 'Invalid TOTP code' })
  const onSuccess = vi.fn()
  const { container } = render(<TotpSetupModal onSuccess={onSuccess} />)
  const password = await waitFor(() => {
    const input = container.querySelector<HTMLInputElement>('input[type="password"]')
    if (!input) throw new Error('password input not ready')
    return input
  })
  fireEvent.change(password, { target: { value: 'password' } })
  fireEvent.click(container.querySelector<HTMLButtonElement>('.btn-primary')!)
  await waitFor(() => expect(container.querySelector('img[alt="QR Code"]')).not.toBeNull())
  fireEvent.click(container.querySelector<HTMLButtonElement>('.btn-primary')!)
  const inputs = await waitFor(() => {
    const found = Array.from(container.querySelectorAll<HTMLInputElement>('input[maxlength="1"]'))
    if (found.length !== 6) throw new Error('code inputs not ready')
    return found
  })
  inputs.forEach(input => fireEvent.input(input, { target: { value: '1' } }))
  fireEvent.submit(container.querySelector('form')!)
  await waitFor(() => expect(mocks.totpAPI.enable).toHaveBeenCalledWith({ totp_code: '111111', setup_token: 'setup-token' }))
  expect(mocks.showError).toHaveBeenCalledWith('Invalid TOTP code')
  expect(onSuccess).not.toHaveBeenCalled()
})
