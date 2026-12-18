import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/stores/app'
import type { PublicSettings } from '@/types'
import { PendingOAuthCreateAccountForm } from '../PendingOAuthCreateAccountForm'

const { send, verify, reset } = vi.hoisted(() => ({ send: vi.fn(), verify: vi.fn(), reset: vi.fn() }))
vi.mock('@/api/auth', async original => ({ ...await original<typeof import('@/api/auth')>(), sendPendingOAuthVerifyCode: send }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/features/auth/components/CaptchaWidget', async () => {
  const { forwardRef, useImperativeHandle } = await import('react')
  return { CaptchaWidget: forwardRef((props: { onVerify(proof: { token: string; randstr: string }): void }, ref) => {
    useImperativeHandle(ref, () => ({ verifyAction: verify, reset }))
    return <button type="button" onClick={() => props.onVerify({ token: 'proof', randstr: '' })}>Verify</button>
  }) }
})

// Creating an account and sending a code are separate operations. Check trimmed
// values, optional fields, short passwords, failed sends, disabled controls,
// implicit submit and late completion after leaving the form.
describe('PendingOAuthCreateAccountForm', () => {
  const submit = vi.fn()
  const switchToBind = vi.fn()
  const email = 'person@example.test'
  const turnstile = { turnstile_enabled: true, turnstile_site_key: 'fixture' }
  beforeEach(() => {
    vi.clearAllMocks()
    send.mockResolvedValue({ countdown: 0 })
    submit.mockResolvedValue(undefined)
  })
  afterEach(() => { useAppStore.getState().clearAllToasts(); vi.useRealTimers() })
  const field = (name: string) => screen.getByTestId('linuxdo-create-account-' + name)
  const change = (name: string, value: string) => fireEvent.change(field(name), { target: { value } })
  function mount(settings: Partial<PublicSettings> = {}) {
    const view = render(<PendingOAuthCreateAccountForm provider="linuxdo" initialEmail={email} settings={settings as PublicSettings}
      busy={false} onSubmit={submit} onSwitchToBind={switchToBind} />)
    change('password', 'sample')
    return view
  }
  function verifyChallenge() { fireEvent.click(screen.getByText('Verify')) }
  function implicitSubmit() { fireEvent.submit(field('submit').closest('form')!) }

  it('coalesces pending submissions and restores the form after failure', async () => {
    let finish!: () => void
    submit.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve }))
    mount()
    fireEvent.click(field('submit'))
    expect(field('submit')).toBeDisabled()
    expect(field('submit')).toHaveTextContent('common.processing')
    implicitSubmit()
    expect(submit).toHaveBeenCalledTimes(1)
    await act(async () => finish())
    expect(field('submit')).toBeEnabled()
    submit.mockRejectedValueOnce(new Error('create failed'))
    await act(async () => implicitSubmit())
    expect(useAppStore.getState().toasts).toMatchObject([{ type: 'error', message: 'create failed' }])
    expect(field('submit')).toBeEnabled()
    expect(field('password')).toHaveValue('sample')
  })

  it('does not restart the code cooldown after switching away during a send', async () => {
    vi.useFakeTimers()
    let complete!: () => void
    send.mockReturnValueOnce(new Promise(resolve => { complete = () => resolve({ countdown: 60 }) }))
    const view = mount()
    fireEvent.click(field('send-code'))
    expect(send).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByText('auth.alreadyHaveAccount'))
    expect(switchToBind).toHaveBeenCalledExactlyOnceWith(email)
    view.unmount()
    await act(async () => complete())
    expect(vi.getTimerCount()).toBe(0)
    expect(submit).not.toHaveBeenCalled()
  })
  it('acquires separate proofs for pending OAuth send-code and create-account', async () => {
    verify.mockResolvedValueOnce({ token: 'first', randstr: 'one' }).mockResolvedValueOnce({ token: 'second', randstr: 'two' })
    mount({ tencent_captcha_enabled: true, tencent_captcha_app_id: 'fixture' })
    change('verify-code', '246810')
    fireEvent.click(field('send-code'))
    await waitFor(() => expect(reset).toHaveBeenCalledTimes(1))
    expect(send).toHaveBeenCalledExactlyOnceWith({ email, tencent_captcha_ticket: 'first', tencent_captcha_randstr: 'one' })
    fireEvent.click(field('submit'))
    await waitFor(() => expect(submit).toHaveBeenCalledExactlyOnceWith({ email, password: 'sample', verifyCode: '246810',
      tencentCaptchaTicket: 'second', tencentCaptchaRandstr: 'two' }))
    expect(verify).toHaveBeenCalledTimes(2)
    expect(reset).toHaveBeenCalledTimes(2)
  })
  it('emits trimmed email, password, and verify code on submit', async () => {
    mount()
    change('email', ' other@example.test ')
    change('verify-code', ' 246810 ')
    change('password', ' sample ')
    await act(async () => implicitSubmit())
    expect(submit).toHaveBeenCalledExactlyOnceWith({ email: 'other@example.test', password: ' sample ', verifyCode: '246810' })
  })
  it('renders action labels through i18n keys', () => {
    mount()
    expect(field('submit')).toHaveTextContent('auth.createAccount')
    expect(screen.getByText('auth.alreadyHaveAccount')).toHaveAttribute('type', 'button')
  })
  it('hides email verification controls when public settings disable email verification', async () => {
    mount({ email_verify_enabled: false })
    expect(screen.queryByText('auth.sendCode')).toBeNull()
    expect(screen.queryByPlaceholderText('123456')).toBeNull()
    await act(async () => implicitSubmit())
    expect(submit).toHaveBeenCalledExactlyOnceWith({ email, password: 'sample', verifyCode: '' })
    expect(send).not.toHaveBeenCalled()
  })
  it('shows and emits invitation code when invitation-only signup is enabled', async () => {
    mount({ invitation_code_enabled: true })
    expect(field('submit')).toBeDisabled()
    implicitSubmit()
    expect(submit).not.toHaveBeenCalled()
    change('invitation-code', ' WELCOME ')
    await act(async () => implicitSubmit())
    expect(submit).toHaveBeenCalledExactlyOnceWith({ email, password: 'sample', verifyCode: '', invitationCode: 'WELCOME' })
  })
  it('sends a verify code for the trimmed email value', async () => {
    mount()
    change('email', ' other@example.test ')
    fireEvent.click(field('send-code'))
    expect(await screen.findByText('auth.codeSentSuccess')).toBeVisible()
    expect(send).toHaveBeenCalledExactlyOnceWith({ email: 'other@example.test' })
    expect(submit).not.toHaveBeenCalled()
  })
  it('shows send-code failures via toast without rendering inline error text', async () => {
    send.mockRejectedValueOnce(new Error('send failed'))
    mount()
    fireEvent.click(field('send-code'))
    await waitFor(() => expect(useAppStore.getState().toasts).toMatchObject([{ type: 'error', message: 'send failed' }]))
    expect(screen.queryByText('send failed')).toBeNull()
    expect(screen.queryByText('auth.codeSentSuccess')).toBeNull()
  })
  it('consumes the captcha proof when sending a verify code fails', async () => {
    send.mockRejectedValueOnce(new Error('offline'))
    mount(turnstile)
    verifyChallenge()
    fireEvent.click(field('send-code'))
    await waitFor(() => expect(reset).toHaveBeenCalledTimes(1))
    expect(field('send-code')).toBeDisabled()
    expect(field('submit')).toBeDisabled()
  })
  it('requires a turnstile token before sending a verify code when turnstile is enabled', async () => {
    mount(turnstile)
    fireEvent.click(field('send-code'))
    expect(send).not.toHaveBeenCalled()
    verifyChallenge()
    fireEvent.click(field('send-code'))
    await waitFor(() => expect(send).toHaveBeenCalledExactlyOnceWith({ email, turnstile_token: 'proof' }))
  })
  it('requires a turnstile token before submitting when turnstile is enabled', async () => {
    mount(turnstile)
    expect(field('submit')).toBeDisabled()
    implicitSubmit()
    expect(submit).not.toHaveBeenCalled()
    verifyChallenge()
    await act(async () => implicitSubmit())
    expect(submit).toHaveBeenCalledExactlyOnceWith({ email, password: 'sample', verifyCode: '', turnstileToken: 'proof' })
  })
  it('blocks submit again after sending a verify code consumes the turnstile proof', async () => {
    mount(turnstile)
    verifyChallenge()
    expect(field('submit')).toBeEnabled()
    fireEvent.click(field('send-code'))
    await waitFor(() => expect(reset).toHaveBeenCalledTimes(1))
    expect(field('submit')).toBeDisabled()
    implicitSubmit()
    expect(submit).not.toHaveBeenCalled()
    verifyChallenge()
    expect(field('submit')).toBeEnabled()
  })
})
