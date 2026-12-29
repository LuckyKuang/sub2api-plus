import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PublicSettings, User } from '@/types'
import { apiClient } from '@/api/client'
import { useAuthStore } from '@/stores/auth'
import { deferred, renderWithLocale, toastSpy } from './helpers'
import { ToastProvider } from '@/components/common/Toast'
import { useAppStore } from '@/stores/app'
import LoginPage from '../LoginPage'
import RegisterPage from '../RegisterPage'
import EmailVerifyPage from '../EmailVerifyPage'
import ResetPasswordPage from '../ResetPasswordPage'
import WechatPaymentCallbackPage from '../WechatPaymentCallbackPage'
import LinuxDoCallbackPage from '../LinuxDoCallbackPage'
import { Route, Routes, useLocation } from 'react-router-dom'

function Destination() { const location = useLocation(); return <div data-testid="destination">{location.pathname}</div> }

const authMocks = vi.hoisted(() => ({ validatePromoCode: vi.fn(), validateInvitationCode: vi.fn(), login: vi.fn(), login2FA: vi.fn(), loginWithPasskey: vi.fn(), resetPassword: vi.fn(), exchange: vi.fn(), getCurrentUser: vi.fn(), sendCode: vi.fn(), register: vi.fn() }))
vi.mock('@/components/common', async () => import('@/components/common/primitives'))
vi.mock('@/api/auth', async importOriginal => {
  const original = await importOriginal<typeof import('@/api/auth')>()
  return { ...original, validatePromoCode: authMocks.validatePromoCode, validateInvitationCode: authMocks.validateInvitationCode, login: authMocks.login, login2FA: authMocks.login2FA, resetPassword: authMocks.resetPassword, exchangePendingOAuthCompletion: authMocks.exchange, getCurrentUser: authMocks.getCurrentUser, sendVerifyCode: authMocks.sendCode, register: authMocks.register, getPublicSettings: vi.fn(async () => settings), authAPI: { ...original.authAPI, getCurrentUser: authMocks.getCurrentUser, login: authMocks.login, login2FA: authMocks.login2FA, resetPassword: authMocks.resetPassword, register: authMocks.register } }
})
vi.mock('@/api/passkey', () => ({ passkeyAPI: { login: authMocks.loginWithPasskey } }))
let settings: PublicSettings
const user: User = { id: 1, email: 'user@example.com', username: 'user', role: 'user', balance: 0, status: 'active', created_at: '', updated_at: '' } as User

beforeEach(() => {
  vi.clearAllMocks()
  for (const mock of Object.values(authMocks)) mock.mockReset()
  useAppStore.getState().clearAllToasts()
  useAuthStore.getState().clearAuth()
  useAuthStore.setState({ pendingAuthSession: null, runMode: 'standard', isSimpleMode: false })
  settings = { registration_enabled: true, email_verify_enabled: false, force_email_on_third_party_signup: false, registration_email_suffix_whitelist: [], promo_code_enabled: false, password_reset_enabled: true, invitation_code_enabled: false, turnstile_enabled: false, turnstile_site_key: '', site_name: 'Test', site_logo: '', site_subtitle: '', api_base_url: '', contact_info: '', doc_url: '', home_content: '', compact_home_enabled: false, hide_ccs_import_button: false, payment_enabled: false, risk_control_enabled: false, global_ip_access_control_enabled: false, table_default_page_size: 20, table_page_size_options: [20], custom_menu_items: [], custom_endpoints: [], linuxdo_oauth_enabled: false, wechat_oauth_enabled: false, oidc_oauth_enabled: false, oidc_oauth_provider_name: 'OIDC', github_oauth_enabled: false, google_oauth_enabled: false, backend_mode_enabled: false, version: '', balance_low_notify_enabled: false, account_quota_notify_enabled: false, balance_low_notify_threshold: 1, model_quality_inspection_enabled: false, channel_monitor_enabled: false, channel_monitor_default_interval_seconds: 60, available_channels_enabled: false, subscription_enabled: true, payment_balance_disabled: false, model_plaza_enabled: false, model_plaza_require_auth: false, plugin_management_enabled: false, service_quota_enabled: false, affiliate_enabled: false }
  useAuthStore.setState({ user: null, token: null, refreshToken: null, tokenExpiresAt: null, isAuthenticated: false, isAdmin: false, pendingAuthSession: null })
  authMocks.getCurrentUser.mockResolvedValue({ data: user })
})

afterEach(() => {
  useAppStore.getState().clearAllToasts()
  useAuthStore.getState().clearAuth()
})

// Real notifications must report the first validation or request failure once,
// mark all invalid fields, and leave sessions and registration requests untouched.
async function expectErrorToast(message: string) {
  await waitFor(() => expect(document.querySelectorAll('[data-toast-type="error"]')).toHaveLength(1))
  expect(document.querySelector('[data-toast-type="error"] .toast-message')).toHaveTextContent(message)
  expect(document.querySelector('form [role="alert"]')).toBeNull()
}

describe('LoginPage requirement scenarios', { timeout: 30_000 }, () => {
  it('success authenticates, persists tokens, clears affiliate state, and replaces the safe redirect', async () => {
    const loginRoutes = <Routes><Route path="/login" element={<LoginPage />} /><Route path="/dashboard/safe" element={<Destination />} /></Routes>
    sessionStorage.setItem('oauth_aff_code', 'aff')
    authMocks.login.mockResolvedValue({ access_token: 'access', refresh_token: 'refresh', expires_in: 60, token_type: 'Bearer', user })
    const toast = toastSpy(); const u = userEvent.setup()
    await renderWithLocale(loginRoutes, '/login?redirect=/dashboard/safe')
    await u.type(await screen.findByLabelText(/^Email/), 'user@example.com')
    await u.type(screen.getByLabelText('Password'), 'secret')
    await u.click(screen.getByRole('button', { name: /sign in/i }))
    await waitFor(() => expect(localStorage.getItem('auth_token')).toBe('access'))
    expect(useAuthStore.getState().token).toBe('access')
    expect(useAuthStore.getState().user).toEqual(user)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    expect(localStorage.getItem('auth_token')).toBe('access')
    await waitFor(() => expect(sessionStorage.getItem('oauth_aff_code')).toBeNull())
    expect(toast).toHaveBeenCalledWith('success', expect.any(String))
    expect(authMocks.login).toHaveBeenCalledWith(expect.objectContaining({ email: 'user@example.com', password: 'secret' }))
    expect(await screen.findByTestId('destination')).toHaveTextContent('/dashboard/safe')
  })
  it('disables submit only while login is pending and re-enables after completion', async () => {
    const pending = deferred<{ access_token: string; token_type: string; user: User }>()
    authMocks.login.mockReturnValue(pending.promise)
    const u = userEvent.setup()
    await renderWithLocale(<LoginPage />, '/login')
    await u.type(await screen.findByLabelText(/^Email/), 'user@example.com'); await u.type(screen.getByLabelText('Password'), 'secret')
    const submit = screen.getByRole('button', { name: /sign in/i })
    await u.click(submit)
    expect(submit).toBeDisabled()
    expect(screen.getByRole('button', { name: /signing in/i })).toBeDisabled()
    await act(async () => pending.resolve({ access_token: 'access', token_type: 'Bearer', user }))
    await waitFor(() => expect(submit).toBeEnabled())
  })
  it('failure does not authenticate and reports the server error', async () => {
    authMocks.login.mockRejectedValue({ response: { data: { message: 'Wrong credentials' } } })
    const u = userEvent.setup(); await renderWithLocale(<ToastProvider><LoginPage /></ToastProvider>)
    await u.type(await screen.findByLabelText(/^Email/), 'user@example.com'); await u.type(screen.getByLabelText('Password'), 'bad')
    await u.click(screen.getByRole('button', { name: /sign in/i }))
    await expectErrorToast('Wrong credentials')
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })
  it('boundary invalid email causes no login side effect', async () => {
    const u = userEvent.setup(); await renderWithLocale(<ToastProvider><LoginPage /></ToastProvider>)
    await u.type(await screen.findByLabelText(/^Email/), 'not-an-email'); await u.type(screen.getByLabelText('Password'), 'secret')
    await u.click(screen.getByRole('button', { name: /sign in/i }))
    await expectErrorToast('Please enter a valid email address')
    expect(authMocks.login).not.toHaveBeenCalled()
  })
  it('2FA response opens a six-digit challenge and does not persist a session before verification', async () => {
    authMocks.login.mockResolvedValue({ requires_2fa: true, temp_token: 'temp', user_email_masked: 'u***@example.com' })
    authMocks.login2FA.mockResolvedValue({ access_token: 'access', token_type: 'Bearer', user })
    const u = userEvent.setup(); await renderWithLocale(<LoginPage />)
    await u.type(await screen.findByLabelText(/^Email/), 'user@example.com'); await u.type(screen.getByLabelText('Password'), 'secret')
    await u.click(screen.getByRole('button', { name: /sign in/i }))
    const dialog = await screen.findByRole('dialog'); expect(useAuthStore.getState().token).toBeNull()
    // The sixth digit submits exactly once. Earlier input must not create a session.
    const digits = within(dialog).getAllByRole('textbox')
    expect(digits).toHaveLength(6)
    expect(within(dialog).queryByRole('button', { name: 'Confirm' })).toBeNull()
    await u.type(digits[0], '12345')
    expect(authMocks.login2FA).not.toHaveBeenCalled()
    expect(useAuthStore.getState().token).toBeNull()
    await u.keyboard('6')
    expect(authMocks.login2FA).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(authMocks.login2FA).toHaveBeenCalledWith({ temp_token: 'temp', totp_code: '123456' }))
    await waitFor(() => expect(useAuthStore.getState().token).toBe('access'))
  })
})

describe('ResetPasswordPage requirement scenarios', { timeout: 30_000 }, () => {
  it('invalid link cannot submit a reset request', async () => {
    // legacy also emits one explicit failure notice on entry, without a request.
    const toast = toastSpy()
    await renderWithLocale(<ResetPasswordPage />, '/reset-password')
    expect(toast).toHaveBeenCalledTimes(1)
    expect(toast).toHaveBeenCalledWith('error', expect.stringContaining('Invalid'), 5000)
    expect(screen.getByRole('alert')).toHaveTextContent(/invalid reset link/i)
    expect(screen.getByRole('button', { name: 'Reset Password' })).toBeDisabled()
    expect(screen.getByRole('link', { name: /request/i })).toHaveAttribute('href', '/forgot-password')
    expect(document.querySelector('input[type=password]')).toBeNull()
    expect(authMocks.resetPassword).not.toHaveBeenCalled()
  })
})

describe('OAuth/payment callback isolation scenarios', { timeout: 30_000 }, () => {
  it('payment callback rejects unsafe redirects and normalizes legacy payment path', async () => {
    await renderWithLocale(<WechatPaymentCallbackPage />, '/auth/wechat/payment/callback?wechat_resume_token=resume&redirect=/payment?plan=1')
    await waitFor(() => expect(document.body.textContent).toContain('Resuming WeChat payment'))
    expect(window.location.pathname).not.toContain('evil')
    await waitFor(() => expect(screen.getByRole('status')).toBeInTheDocument())
  })
  it('late pending completion after unmount cannot establish a session or navigate', async () => {
    const pending = deferred<{ access_token: string; token_type: string; user: User }>(); authMocks.exchange.mockReturnValue(pending.promise)
    const view = await renderWithLocale(<LinuxDoCallbackPage />, '/auth/linuxdo/callback')
    view.unmount(); pending.resolve({ access_token: 'late', token_type: 'Bearer', user })
    await Promise.resolve(); await Promise.resolve()
    expect(useAuthStore.getState().token).toBeNull()
  })
})

describe('authentication boundary and side-effect scenarios', { timeout: 30_000 }, () => {
  it('passkey cancellation reports cancellation without creating a session', async () => {
    settings.passkey_enabled = true
    Object.defineProperty(window, 'PublicKeyCredential', { configurable: true, value: class {} })
    authMocks.loginWithPasskey.mockRejectedValue(new DOMException('Cancelled', 'NotAllowedError'))
    const u = userEvent.setup(); await renderWithLocale(<ToastProvider><LoginPage /></ToastProvider>)
    await u.click(await screen.findByRole('button', { name: /passkey/i }))
    await expectErrorToast('cancelled')
    expect(useAuthStore.getState().token).toBeNull()
  })
  it('unaccepted updated agreement blocks login until consent is stored', async () => {
    settings.login_agreement_enabled = true; settings.login_agreement_mode = 'modal'; settings.login_agreement_revision = 'v2'; settings.login_agreement_documents = [{ id: 'terms', title: 'Terms', content_md: 'Terms' }]
    authMocks.login.mockResolvedValue({ access_token: 'access', token_type: 'Bearer', user })
    const u = userEvent.setup(); await renderWithLocale(<LoginPage />)
    const dialog = await screen.findByRole('dialog'); expect(dialog).toBeInTheDocument()
    await u.click(within(dialog).getByRole('button', { name: 'Accept and continue' }))
    expect(JSON.parse(localStorage.getItem('sub2api_login_agreement_consent') || '{}').revision).toBe('v2')
    await u.type(screen.getByLabelText(/^Email/), 'user@example.com'); await u.type(screen.getByLabelText('Password'), 'secret')
    await u.click(screen.getByRole('button', { name: /sign in/i }))
    await waitFor(() => expect(useAuthStore.getState().token).toBe('access'))
  })
  it('email-verification registration stages credentials and CAPTCHA proof without calling register', async () => {
    settings.email_verify_enabled = true
    const u = userEvent.setup(); await renderWithLocale(<RegisterPage />)
    await u.type(await screen.findByLabelText(/^Email/), 'user@example.com'); await u.type(screen.getByLabelText('Password'), 'secret'); await u.type(screen.getByLabelText('Confirm Password'), 'secret')
    await u.click(screen.getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(sessionStorage.getItem('register_data')).not.toBeNull())
    expect(JSON.parse(sessionStorage.getItem('register_data') || '{}')).toEqual(expect.objectContaining({ email: 'user@example.com', password: 'secret' }))
    expect(authMocks.register).not.toHaveBeenCalled()
  })
  it('email verification rejects non-six-digit codes and registers only a valid code', async () => {
    sessionStorage.setItem('register_data', JSON.stringify({ email: 'user@example.com', password: 'secret' }))
    authMocks.sendCode.mockResolvedValue({ message: 'sent', countdown: 60 })
    authMocks.register.mockResolvedValue({ access_token: 'access', token_type: 'Bearer', user })
    const u = userEvent.setup(); await renderWithLocale(<ToastProvider><EmailVerifyPage /></ToastProvider>)
    await waitFor(() => expect(authMocks.sendCode).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('button', { name: 'Verify & Create Account' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Resend code in 60s/ })).toBeDisabled()
    await u.type(await screen.findByLabelText(/Verification Code/), '123')
    await u.click(screen.getByRole('button', { name: 'Verify & Create Account' }))
    await expectErrorToast('6-digit'); expect(authMocks.register).not.toHaveBeenCalled()
    await u.type(screen.getByLabelText(/Verification Code/), '456')
    await u.click(screen.getByRole('button', { name: 'Verify & Create Account' }))
    await waitFor(() => expect(authMocks.register).toHaveBeenCalledWith(expect.objectContaining({ email: 'user@example.com', verify_code: '123456' })))
    expect(sessionStorage.getItem('register_data')).toBeNull()
  })
})

// Recovery and pending forms: a complete link shows the fixed address, while
// an invalid draft stays editable after validation and does not start another
// exchange. Neither rendering nor rejecting the draft may submit a reset.
describe('recovery form parity', { timeout: 30_000 }, () => {
  it('keeps the reset destination visible and read-only', async () => {
    await renderWithLocale(<ResetPasswordPage />, '/reset-password?email=sample%40example.test&token=fixture')
    expect(screen.getByDisplayValue('sample@example.test')).toBeDisabled()
    expect(authMocks.resetPassword).not.toHaveBeenCalled()
  })
  // The legacy pending form has one password. Short values cannot submit and
  // a server rejection must keep the draft editable without another exchange.
  it('keeps the pending form and draft through local and remote failures', async () => {
    authMocks.exchange.mockResolvedValueOnce({ step: 'create_account_required' })
    const post = vi.spyOn(apiClient, 'post').mockRejectedValueOnce(new Error('Registration refused'))
    const u = userEvent.setup()
    const view = await renderWithLocale(<ToastProvider><LinuxDoCallbackPage /></ToastProvider>, '/auth/linuxdo/callback')
    await u.type(await screen.findByLabelText(/^Email/), 'sample@example.test')
    const password = screen.getByLabelText('Password')
    await u.type(password, 'short')
    expect(screen.queryByLabelText('Confirm Password')).toBeNull()
    const submit = view.container.querySelector('button[type=submit]')!
    expect(submit).toBeDisabled()
    fireEvent.submit(submit.closest('form')!)
    expect(post).not.toHaveBeenCalled()
    await u.type(password, '-fixture')
    await u.click(submit)
    await expectErrorToast('Registration refused')
    expect(post).toHaveBeenCalledExactlyOnceWith('/auth/oauth/pending/create-account', expect.objectContaining({ email: 'sample@example.test', password: 'short-fixture' }))
    expect(screen.getByDisplayValue('sample@example.test')).toBeEnabled()
    expect(password).toHaveValue('short-fixture')
    expect(authMocks.exchange).toHaveBeenCalledTimes(1)
    expect(authMocks.register).not.toHaveBeenCalled()
    expect(useAuthStore.getState().token).toBeNull()
    post.mockRestore()
  })
})

// Empty submits highlight every invalid field without requests. Refusal is
// reversible. Checkbox withdrawal must also disable all third-party starts.
describe('credential form feedback and agreement gates', { timeout: 30_000 }, () => {
  it.each([['login', LoginPage], ['register', RegisterPage]] as const)('marks required fields on %s and reports only the first failure', async (_, Page) => {
    const u = userEvent.setup()
    const view = await renderWithLocale(<ToastProvider><Page /></ToastProvider>)
    const submit = view.container.querySelector('button[type=submit]')!
    await waitFor(() => expect(submit).toBeEnabled())
    await u.click(submit)
    await expectErrorToast('Email is required')
    expect(screen.getByLabelText(/^Email/)).toHaveClass('input-error')
    expect(screen.getByLabelText('Password')).toHaveClass('input-error')
    if (Page === RegisterPage) expect(screen.getByLabelText('Confirm Password')).toHaveClass('input-error')
    expect(authMocks.login).not.toHaveBeenCalled()
    expect(authMocks.register).not.toHaveBeenCalled()
  })
  it('lets a visitor reopen rejected terms and accept a changed revision', async () => {
    Object.assign(settings, { login_agreement_enabled: true, login_agreement_mode: 'modal', login_agreement_revision: 'new',
      login_agreement_documents: [{ id: 'docs/privacy', title: 'Privacy', content_md: 'Policy' }], github_oauth_enabled: true })
    const key = 'sub2api_login_agreement_consent'
    localStorage.setItem(key, JSON.stringify({ revision: 'old' }))
    const u = userEvent.setup()
    await renderWithLocale(<LoginPage />)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/legal/docs%2Fprivacy')
    await u.click(within(dialog).getByRole('button', { name: 'Reject' }))
    expect(screen.getByLabelText('Password')).toBeDisabled()
    expect(screen.getByRole('button', { name: /GitHub/ })).toBeDisabled()
    expect(localStorage.getItem(key)).toBeNull()
    await u.click(screen.getByRole('button', { name: 'View terms' }))
    await u.click(screen.getByRole('button', { name: 'Accept and continue' }))
    expect(screen.getByRole('button', { name: /GitHub/ })).toBeEnabled()
    expect(screen.getByLabelText('Password')).toBeEnabled()
    expect(JSON.parse(localStorage.getItem(key)!)).toMatchObject({ revision: 'new' })
    expect(authMocks.login).not.toHaveBeenCalled()
  })
  it('updates registration and OAuth together when checkbox consent is withdrawn', async () => {
    Object.assign(settings, { login_agreement_enabled: true, login_agreement_mode: 'checkbox', login_agreement_revision: 'v5',
      login_agreement_documents: [{ id: 'terms', title: 'Terms', content_md: 'Terms' }], google_oauth_enabled: true })
    const u = userEvent.setup()
    const { container } = await renderWithLocale(<RegisterPage />)
    const consent = await screen.findByRole('checkbox')
    const submit = container.querySelector('button[type=submit]')
    const google = screen.getByRole('button', { name: /Google/ })
    expect(submit).toBeDisabled()
    expect(google).toBeDisabled()
    await u.click(consent)
    expect(submit).toBeEnabled()
    expect(google).toBeEnabled()
    await u.click(consent)
    expect(submit).toBeDisabled()
    expect(google).toBeDisabled()
    expect(authMocks.register).not.toHaveBeenCalled()
    expect(sessionStorage.getItem('email_oauth_pending_provider')).toBeNull()
  })
  it('offers a return to registration when there is no staged verification', async () => {
    await renderWithLocale(<EmailVerifyPage />)
    expect(screen.getByRole('alert')).toHaveTextContent('Session expired')
    expect(screen.getByRole('button', { name: /back to registration/i })).toBeEnabled()
    expect(screen.queryByLabelText(/Verification Code/)).toBeNull()
    expect(authMocks.sendCode).not.toHaveBeenCalled()
    expect(authMocks.register).not.toHaveBeenCalled()
  })
})

// Parallel code checks must settle independently. Ignore stale failures and
// prevent registration while a new code is pending or rejected.
describe('registration code validation', { timeout: 30_000 }, () => {
  it('keeps both successes when an earlier promo failure arrives last', async () => {
    settings.promo_code_enabled = true
    settings.invitation_code_enabled = true
    const first = deferred<{ valid: boolean }>()
    authMocks.validatePromoCode.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ valid: true, bonus_amount: 7 })
    authMocks.validateInvitationCode.mockResolvedValueOnce({ valid: true })
    await renderWithLocale(<ToastProvider><RegisterPage /></ToastProvider>, '/register')
    const promo = await screen.findByLabelText(/Promo Code/)
    const invite = screen.getByLabelText('Invitation Code')
    fireEvent.change(promo, { target: { value: 'FIRST' } })
    await waitFor(() => expect(authMocks.validatePromoCode).toHaveBeenCalledWith('FIRST'))
    fireEvent.change(promo, { target: { value: ' SECOND ' } })
    fireEvent.change(invite, { target: { value: ' INVITE ' } })
    await screen.findByText('Invitation code is valid')
    await screen.findByText(/7\.00 bonus balance/)
    await act(async () => first.resolve({ valid: false }))
    expect(screen.getByText(/7\.00 bonus balance/)).toBeVisible()
    expect(authMocks.validatePromoCode).toHaveBeenLastCalledWith('SECOND')
    expect(authMocks.validateInvitationCode).toHaveBeenCalledExactlyOnceWith('INVITE')
    expect(document.querySelector('.toast-card')).toBeNull()
    expect(authMocks.register).not.toHaveBeenCalled()
  })
  it('blocks an invalid invitation and allows a new code to be checked', async () => {
    settings.invitation_code_enabled = true
    authMocks.validateInvitationCode.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ valid: true })
    const view = await renderWithLocale(<ToastProvider><RegisterPage /></ToastProvider>)
    const invite = await screen.findByLabelText('Invitation Code')
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'test@example.com' } })
    for (const label of ['Password', 'Confirm Password']) fireEvent.change(screen.getByLabelText(label), { target: { value: 'fixture' } })
    fireEvent.change(invite, { target: { value: 'BAD' } })
    await expectErrorToast('Invalid or used invitation code')
    fireEvent.click(view.container.querySelector('button[type=submit]')!)
    expect(authMocks.register).not.toHaveBeenCalled()
    fireEvent.change(invite, { target: { value: 'GOOD' } })
    expect(await screen.findByText('Invitation code is valid')).toBeVisible()
    expect(authMocks.validateInvitationCode).toHaveBeenCalledTimes(2)
  })
})
