import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PublicSettings } from '@/types'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { deferred, renderWithLocale, toastSpy } from './helpers'
import { ToastProvider } from '@/components/common/Toast'
import LoginPage from '../LoginPage'
import RegisterPage from '../RegisterPage'
import { MemoryRouter } from 'react-router-dom'

const mocks = vi.hoisted(() => ({ settings: vi.fn(), login: vi.fn(), passkey: vi.fn(), register: vi.fn(), startOAuth: vi.fn() }))
vi.mock('@/components/common', async () => import('@/components/common/primitives'))
vi.mock('@/api/auth', async importOriginal => { const actual = await importOriginal<typeof import('@/api/auth')>(); return { ...actual, getPublicSettings: mocks.settings, startOAuthLogin: mocks.startOAuth } })
vi.mock('@/api/passkey', () => ({ passkeyAPI: { login: mocks.passkey } }))
const captcha = vi.hoisted(() => ({ verify: vi.fn(), reset: vi.fn(), proof: { token: 'turnstile-token', randstr: '' } }))
vi.mock('../components/CaptchaWidget', async () => {
  const React = await import('react')
  const CaptchaWidget = React.forwardRef(function CaptchaWidget(_props: unknown, ref: React.ForwardedRef<unknown>) {
    React.useImperativeHandle(ref, () => ({ verifyAction: captcha.verify, reset: captcha.reset, getProof: () => captcha.proof }))
    return <div data-testid="captcha-widget" />
  })
  return { CaptchaWidget }
})
let settings: PublicSettings
beforeEach(() => {
  vi.clearAllMocks(); for (const mock of Object.values(mocks)) mock.mockReset(); captcha.verify.mockReset(); captcha.reset.mockReset()
  useAuthStore.getState().clearAuth(); useAppStore.getState().clearAllToasts(); sessionStorage.clear()
  settings = { registration_enabled: true, email_verify_enabled: false, registration_email_suffix_whitelist: [], promo_code_enabled: false, invitation_code_enabled: false, affiliate_enabled: true, turnstile_enabled: false, turnstile_site_key: '', tencent_captcha_enabled: false, tencent_captcha_app_id: '', password_reset_enabled: false, passkey_enabled: false, github_oauth_enabled: true, google_oauth_enabled: false, linuxdo_oauth_enabled: false, wechat_oauth_enabled: false, oidc_oauth_enabled: false, login_agreement_enabled: false } as PublicSettings
  mocks.settings.mockImplementation(async () => settings); mocks.register.mockResolvedValue({}); mocks.login.mockResolvedValue({}); mocks.passkey.mockResolvedValue({}); mocks.startOAuth.mockResolvedValue({ authorize_url: 'https://github.example/authorize' })
  captcha.verify.mockResolvedValue({ token: 'ticket-1', randstr: '@rand-1' })
  useAuthStore.setState({ login: mocks.login, loginWithPasskey: mocks.passkey, register: mocks.register })
  Object.defineProperty(window, 'PublicKeyCredential', { configurable: true, value: class {} })
})
afterEach(() => { useAuthStore.getState().clearAuth(); useAppStore.getState().clearAllToasts() })
async function fillRegister(email = 'user@example.com') {
  const u = userEvent.setup(); await renderWithLocale(<RegisterPage />)
  await u.type(await screen.findByLabelText(/^Email/), email); await u.type(screen.getByLabelText('Password'), 'secret-123'); await u.type(screen.getByLabelText('Confirm Password'), 'secret-123')
  return u
}
describe('account/auth parity scenarios', () => {
  it('does not flash the promo-code field before disabled settings finish loading', async () => {
    const pending = deferred<PublicSettings>(); mocks.settings.mockReturnValue(pending.promise)
    render(<MemoryRouter><RegisterPageWrapper /></MemoryRouter>)
    expect(screen.queryByDisplayValue(/promo/i)).not.toBeInTheDocument()
    await act(async () => pending.resolve(settings))
    expect(document.querySelector('#promo_code')).not.toBeInTheDocument()
  })
  it('shows enabled optional affiliate field before the captcha and uses one mandatory invitation field', async () => {
    await fillRegister()
    const field = screen.getByTestId('affiliate-invitation-field'), widget = screen.getByTestId('captcha-widget')
    expect(field).toHaveTextContent(/optional/i); expect(field.compareDocumentPosition(widget) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
  it('uses the mandatory invitation field without duplicating the affiliate field', async () => {
    settings.invitation_code_enabled = true; await fillRegister()
    expect(screen.queryByTestId('affiliate-invitation-field')).not.toBeInTheDocument()
    expect(document.querySelector('#invitation_code')).toBeInTheDocument()
  })
  it.each([true, false])('registration quota switch %s controls non-whitelist submission', async enabled => {
    settings.registration_email_suffix_whitelist = ['allowed.com']; settings.registration_email_domain_quota_enabled = enabled
    const toast = toastSpy(); const u = await fillRegister('first@custom.example'); await u.click(screen.getByRole('button', { name: /create account/i }))
    if (enabled) { await waitFor(() => expect(mocks.register).toHaveBeenCalledWith(expect.objectContaining({ email: 'first@custom.example' }))); expect(toast).not.toHaveBeenCalledWith('error', expect.anything(), expect.anything()) }
    else { await waitFor(() => expect(toast).toHaveBeenCalledWith('error', expect.stringContaining('allowed.com'), 5000)); expect(mocks.register).not.toHaveBeenCalled(); expect(screen.getByLabelText(/^Email/)).toHaveClass('input-error') }
  })
  it('submits whitelisted email with the quota switch disabled', async () => {
    settings.registration_email_suffix_whitelist = ['allowed.com']; const toast = toastSpy(); const u = await fillRegister('user@allowed.com'); await u.click(screen.getByRole('button', { name: /create account/i }))
    await waitFor(() => expect(mocks.register).toHaveBeenCalledWith(expect.objectContaining({ email: 'user@allowed.com' }))); expect(toast).not.toHaveBeenCalledWith('error', expect.anything(), expect.anything())
  })
  it('shows the localized domain quota error returned by registration', async () => {
    settings.registration_email_suffix_whitelist = ['allowed.com']; settings.registration_email_domain_quota_enabled = true
    mocks.register.mockRejectedValue({ reason: 'EMAIL_DOMAIN_REGISTRATION_LIMIT', message: 'raw backend message' })
    const toast = toastSpy(); const u = await fillRegister('second@custom.example'); await u.click(screen.getByRole('button', { name: /create account/i }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', expect.stringContaining('domain'), 5000))
  })
  it.each(['中中中', '😀😀', 'a'.repeat(72)])('authenticates valid setup password %s without character restrictions', async password => {
    const u = userEvent.setup(); await renderWithLocale(<LoginPage />); await u.type(await screen.findByLabelText(/^Email/), 'owner@example.com'); await u.type(screen.getByLabelText('Password'), password); await u.click(screen.getByRole('button', { name: /^sign in$/i }))
    await waitFor(() => expect(mocks.login).toHaveBeenCalledWith(expect.objectContaining({ email: 'owner@example.com', password })))
  })
  it('keeps empty passwords local and reports a nonempty server rejection', async () => {
    const toast = toastSpy(); const u = userEvent.setup(); await renderWithLocale(<ToastProvider><LoginPage /></ToastProvider>); await u.type(await screen.findByLabelText(/^Email/), 'owner@example.com'); await u.click(screen.getByRole('button', { name: /^sign in$/i }))
    await waitFor(() => expect(toast).toHaveBeenCalled()); expect(mocks.login).not.toHaveBeenCalled(); expect(screen.getByLabelText('Password')).toHaveClass('input-error')
    mocks.login.mockRejectedValue({ response: { data: { message: 'Invalid credentials' } } }); await u.type(screen.getByLabelText('Password'), 'wrong'); await u.click(screen.getByRole('button', { name: /^sign in$/i }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', 'Invalid credentials', 5000))
  })
  it.each([true, false])('registration entry visibility follows registration_enabled=%s', async enabled => {
    settings.registration_enabled = enabled; await renderWithLocale(<LoginPage />); await screen.findByLabelText(/^Email/)
    expect(!!screen.queryByRole('link', { name: /sign up/i })).toBe(enabled)
  })
  it.each([true, false])('Tencent gate proof=%s controls login and validates before CAPTCHA', async valid => {
    settings.tencent_captcha_enabled = true; settings.tencent_captcha_app_id = 'app'; captcha.verify.mockResolvedValue(valid ? { token: 'ticket-1', randstr: '@rand-1' } : null)
    const u = userEvent.setup(); await renderWithLocale(<LoginPage />); await u.type(await screen.findByLabelText(/^Email/), 'user@example.com'); await u.type(screen.getByLabelText('Password'), 'secret-123')
    await u.click(screen.getByRole('button', { name: /^sign in$/i }))
    await waitFor(() => expect(captcha.verify).toHaveBeenCalledOnce())
    if (valid) expect(mocks.login).toHaveBeenCalledWith(expect.objectContaining({ tencent_captcha_ticket: 'ticket-1', tencent_captcha_randstr: '@rand-1' }))
    else expect(mocks.login).not.toHaveBeenCalled()
    captcha.verify.mockClear(); await u.clear(screen.getByLabelText('Password')); await u.click(screen.getByRole('button', { name: /^sign in$/i })); expect(captcha.verify).not.toHaveBeenCalled()
  })
  it.each([true, false])('Tencent gate proof=%s controls OAuth and Passkey', async valid => {
    settings.tencent_captcha_enabled = true; settings.tencent_captcha_app_id = 'app'; settings.passkey_enabled = true; captcha.verify.mockResolvedValue(valid ? { token: 'ticket-1', randstr: '@rand-1' } : null)
    const assign = vi.fn()
    Object.defineProperty(window, 'location', { configurable: true, writable: true, value: { ...window.location, assign } })
    const u = userEvent.setup(); await renderWithLocale(<LoginPage />); await screen.findByLabelText(/^Email/)
    await u.click(screen.getByRole('button', { name: /github/i }))
    await waitFor(() => expect(captcha.verify).toHaveBeenCalledOnce())
    if (valid) { await waitFor(() => expect(mocks.startOAuth).toHaveBeenCalledWith(expect.objectContaining({ provider: 'github' }), { tencent_captcha_ticket: 'ticket-1', tencent_captcha_randstr: '@rand-1' })); expect(assign).toHaveBeenCalledWith('https://github.example/authorize') }
    else expect(mocks.startOAuth).not.toHaveBeenCalled()
    captcha.verify.mockClear(); await u.click(screen.getByRole('button', { name: /passkey/i })); await waitFor(() => expect(captcha.verify).toHaveBeenCalledOnce())
    if (valid) await waitFor(() => expect(mocks.passkey).toHaveBeenCalledWith({ tencent_captcha_ticket: 'ticket-1', tencent_captcha_randstr: '@rand-1' })); else expect(mocks.passkey).not.toHaveBeenCalled()
    await waitFor(() => expect(captcha.reset).toHaveBeenCalled())
  })
  it('uses injected public settings to show an enabled promo-code field on first render', () => {
    mocks.settings.mockReturnValue(new Promise(() => {}))
    useAppStore.setState({ cachedPublicSettings: { promo_code_enabled: true } as PublicSettings })
    render(<MemoryRouter><RegisterPage /></MemoryRouter>)
    expect(document.querySelector('#promo_code')).toBeInTheDocument()
    useAppStore.getState().clearPublicSettingsCache()
  })
  it.each([
    ['', 'Please confirm your password'],
    ['different-password', 'Passwords do not match'],
  ])('blocks invalid confirmation %j before captcha and allows correction', async (confirmation, error) => {
    settings.turnstile_enabled = false; settings.tencent_captcha_enabled = true; settings.tencent_captcha_app_id = 'app'
    const toast = toastSpy(); const u = userEvent.setup()
    await renderWithLocale(<ToastProvider><RegisterPage /></ToastProvider>)
    await u.type(await screen.findByLabelText(/^Email/), 'user@example.com')
    await u.type(screen.getByLabelText('Password'), 'secret-123')
    if (confirmation) await u.type(screen.getByLabelText('Confirm Password'), confirmation)
    await u.click(screen.getByRole('button', { name: /create account/i }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', error, 5000))
    expect(screen.getByLabelText('Confirm Password')).toHaveClass('input-error')
    expect(mocks.register).not.toHaveBeenCalled()
    expect(captcha.verify).not.toHaveBeenCalled()
    expect(sessionStorage.getItem('register_data')).toBeNull()

    await u.clear(screen.getByLabelText('Confirm Password'))
    await u.type(screen.getByLabelText('Confirm Password'), 'secret-123')
    captcha.verify.mockResolvedValueOnce(null)
    await u.click(screen.getByRole('button', { name: /create account/i }))
    await waitFor(() => expect(captcha.verify).toHaveBeenCalledTimes(1))
    expect(mocks.register).not.toHaveBeenCalled()
    await u.click(screen.getByRole('button', { name: /create account/i }))
    await waitFor(() => expect(mocks.register).toHaveBeenCalledWith(expect.objectContaining({
      email: 'user@example.com', password: 'secret-123',
      tencent_captcha_ticket: 'ticket-1', tencent_captcha_randstr: '@rand-1',
    })))
    expect(screen.getByLabelText('Confirm Password')).not.toHaveClass('input-error')
  })
  it('cancels a two-factor challenge without verifying or bypassing verification', async () => {
    mocks.login.mockResolvedValue({ requires_2fa: true, temp_token: 'temp', user_email_masked: 'u***@example.com' })
    const login2FA = vi.fn()
    useAuthStore.setState({ login2FA })
    const u = userEvent.setup(); await renderWithLocale(<LoginPage />)
    await u.type(await screen.findByLabelText(/^Email/), 'user@example.com'); await u.type(screen.getByLabelText('Password'), 'secret-123')
    await u.click(screen.getByRole('button', { name: /^sign in$/i }))
    const dialog = await screen.findByRole('dialog')
    expect(useAuthStore.getState().token).toBeNull()
    await u.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(login2FA).not.toHaveBeenCalled()
    expect(useAuthStore.getState().token).toBeNull()
  })
})
function RegisterPageWrapper() { return <RegisterPage /> }
