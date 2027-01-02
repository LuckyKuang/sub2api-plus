import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TotpSetupModal from '../TotpSetupModal'
import TotpDisableDialog from '../TotpDisableDialog'

const mocks = vi.hoisted(() => ({
  showSuccess: vi.fn(), showError: vi.fn(),
  getVerificationMethod: vi.fn(), sendVerifyCode: vi.fn(), initiateSetup: vi.fn(), enable: vi.fn(), disable: vi.fn(),
}))
vi.mock('@/api', () => ({
  totpAPI: {
    getVerificationMethod: mocks.getVerificationMethod, sendVerifyCode: mocks.sendVerifyCode,
    initiateSetup: mocks.initiateSetup, enable: mocks.enable, disable: mocks.disable,
  },
}))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: object) => unknown) => selector({ showSuccess: mocks.showSuccess, showError: mocks.showError }), { getState: () => ({ showSuccess: mocks.showSuccess, showError: mocks.showError }), subscribe: () => () => {} }) }))
vi.mock('i18next', () => ({
  default: { t: (key: string) => key, resolvedLanguage: 'en', language: 'en', on: vi.fn(), off: vi.fn() },
}))
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,qr') } }))

describe('TOTP dialog timer cleanup', () => {
  let intervalSeed = 1000
  let setIntervalSpy: ReturnType<typeof vi.spyOn>
  let clearIntervalSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    vi.clearAllMocks()
    intervalSeed = 1000
    mocks.getVerificationMethod.mockResolvedValue({ method: 'email' })
    mocks.sendVerifyCode.mockResolvedValue({ success: true })
    mocks.initiateSetup.mockResolvedValue({ qr_code_url: 'otpauth://totp/Sub2API:test?secret=ABC123', secret: 'ABC123', setup_token: 'setup-token' })
    mocks.enable.mockResolvedValue({ success: true })
    mocks.disable.mockResolvedValue({ success: true })
    setIntervalSpy = vi.spyOn(window, 'setInterval').mockImplementation(((handler: TimerHandler) => {
      void handler
      intervalSeed += 1
      return intervalSeed as unknown as number
    }) as typeof window.setInterval)
    clearIntervalSpy = vi.spyOn(window, 'clearInterval')
  })

  afterEach(() => {
    setIntervalSpy.mockRestore()
    clearIntervalSpy.mockRestore()
  })

  it.each([
    ['TotpSetupModal', TotpSetupModal],
    ['TotpDisableDialog', TotpDisableDialog],
  ])('%s clears its cooldown interval on unmount', async (_name, Component) => {
    const view = render(<Component />)
    const send = await screen.findByRole('button', { name: 'profile.totp.sendCode' })
    setIntervalSpy.mockClear()
    fireEvent.click(send)
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
    expect(setIntervalSpy).toHaveBeenCalledTimes(1)
    const timerId = setIntervalSpy.mock.results[0]?.value
    view.unmount()
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(clearIntervalSpy).toHaveBeenCalledWith(timerId)
  })

  it('TotpSetupModal reports setup failure as a toast without an inline error', async () => {
    mocks.getVerificationMethod.mockResolvedValue({ method: 'password' })
    mocks.initiateSetup.mockRejectedValue({ response: { data: { message: 'setup failed' } } })
    const { container } = render(<TotpSetupModal />)
    const password = await waitFor(() => {
      const input = container.querySelector<HTMLInputElement>('input[type="password"]')
      if (!input) throw new Error('password input not ready')
      return input
    })
    fireEvent.change(password, { target: { value: 'correct horse battery staple' } })
    fireEvent.click(container.querySelector<HTMLButtonElement>('button[type="button"].btn-primary')!)
    await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith('setup failed'))
    expect(container.textContent).not.toContain('setup failed')
    expect(container.querySelector('.bg-red-50')).toBeNull()
  })

  it('TotpDisableDialog reports disable failure as a toast without an inline error', async () => {
    mocks.getVerificationMethod.mockResolvedValue({ method: 'password' })
    mocks.disable.mockRejectedValue({ response: { data: { message: 'disable failed' } } })
    const { container } = render(<TotpDisableDialog />)
    const password = await waitFor(() => {
      const input = container.querySelector<HTMLInputElement>('input[type="password"]')
      if (!input) throw new Error('password input not ready')
      return input
    })
    fireEvent.change(password, { target: { value: 'correct horse battery staple' } })
    fireEvent.submit(container.querySelector('form')!)
    await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith('disable failed'))
    expect(container.textContent).not.toContain('disable failed')
    expect(container.querySelector('.bg-red-50')).toBeNull()
  })
})
