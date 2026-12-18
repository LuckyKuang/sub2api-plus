import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PublicSettings } from '@/types'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { apiClient } from '@/api/client'
import EmailVerifyPage from '../EmailVerifyPage'
import { initI18n } from '@/i18n'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
const mocks = vi.hoisted(() => ({ settings: vi.fn(), send: vi.fn(), pendingSend: vi.fn(), register: vi.fn(), currentUser: vi.fn() }))
vi.mock('@/components/common', async () => import('@/components/common/primitives'))
vi.mock('@/api/auth', async importOriginal => { const actual = await importOriginal<typeof import('@/api/auth')>(); return { ...actual, getPublicSettings: mocks.settings, sendVerifyCode: mocks.send, sendPendingOAuthVerifyCode: mocks.pendingSend, getCurrentUser: mocks.currentUser } })
vi.mock('@/api/client', () => ({ apiClient: { post: vi.fn() } }))
const captcha = vi.hoisted(() => ({ verify: vi.fn(), reset: vi.fn(), proof: null as null | { token: string; randstr: string } }))
vi.mock('../components/CaptchaWidget', async () => {
  const React = await import('react')
  const CaptchaWidget = React.forwardRef(function CaptchaWidget(props: { onVerify?: (proof: { token: string; randstr: string }) => void }, ref: React.ForwardedRef<unknown>) {
    React.useImperativeHandle(ref, () => ({ verifyAction: captcha.verify, reset: () => { captcha.proof = null; captcha.reset() }, getProof: () => captcha.proof }))
    return <div data-testid="captcha" onClick={() => { const proof = { token: 'create-token', randstr: '' }; captcha.proof = proof; props.onVerify?.(proof) }} />
  })
  return { CaptchaWidget }
})
let settings: PublicSettings
let i18nReady: Promise<void> | undefined
const completion = { access_token: 'access', refresh_token: 'refresh', expires_in: 3600, token_type: 'Bearer' }
beforeEach(async () => {
  i18nReady ||= initI18n(); await i18nReady
  vi.clearAllMocks(); for (const mock of Object.values(mocks)) mock.mockReset(); captcha.verify.mockReset().mockResolvedValue({ token: 'ticket', randstr: '@rand' }); captcha.reset.mockReset(); captcha.proof = null
  sessionStorage.clear(); localStorage.clear(); useAuthStore.getState().clearAuth(); useAuthStore.setState({ pendingAuthSession: null, register: mocks.register }); useAppStore.getState().clearAllToasts()
  settings = { site_name: 'Sub2API', registration_email_suffix_whitelist: ['allowed.com'], registration_email_domain_quota_enabled: true, tencent_captcha_enabled: true, tencent_captcha_app_id: 'app', turnstile_enabled: false } as PublicSettings
  mocks.settings.mockImplementation(async () => settings); mocks.send.mockResolvedValue({ countdown: 0 }); mocks.pendingSend.mockResolvedValue({ countdown: 0 }); mocks.currentUser.mockResolvedValue({ data: { id: 1, email: 'fresh@example.com', username: 'fresh', role: 'user', run_mode: 'standard' } })
})
afterEach(() => { useAuthStore.getState().clearAuth(); useAuthStore.setState({ pendingAuthSession: null }); useAppStore.getState().clearAllToasts() })
async function mountData(data: Record<string, unknown>) { sessionStorage.setItem('register_data', JSON.stringify(data)); const view = render(<MemoryRouter><EmailVerifyPage /></MemoryRouter>); await waitFor(() => expect(mocks.settings).toHaveBeenCalled()); return view }
async function mountDataRouted(data: Record<string, unknown>) {
  sessionStorage.setItem('register_data', JSON.stringify(data))
  const view = render(<MemoryRouter initialEntries={['/email-verify']}><Routes>
    <Route path="/email-verify" element={<EmailVerifyPage />} />
    <Route path="/auth/oidc/callback" element={<div data-testid="oidc-callback" />} />
    <Route path="/auth/wechat/callback" element={<div data-testid="wechat-callback" />} />
  </Routes></MemoryRouter>)
  await waitFor(() => expect(mocks.settings).toHaveBeenCalled())
  return view
}
async function submitCode() { const u = userEvent.setup(); await u.type(await screen.findByLabelText(/Verification Code/), '123456'); await u.click(screen.getByRole('button', { name: /Verify & Create Account/ })) }
describe('EmailVerifyPage parity scenarios', () => {
  it('acquires a fresh Tencent proof for each resend action', async () => {
    await mountData({ email: 'fresh@example.com', password: 'secret', tencent_captcha_ticket: 'initial' })
    captcha.verify.mockResolvedValueOnce({ token: 'ticket-1', randstr: '@rand-1' }).mockResolvedValueOnce({ token: 'ticket-2', randstr: '@rand-2' })
    const u = userEvent.setup(); const resend = await screen.findByRole('button', { name: /resend|click to resend/i }); await u.click(resend); await u.click(await screen.findByRole('button', { name: /resend|click to resend/i }))
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(3)); expect(captcha.verify).toHaveBeenCalledTimes(2)
    expect(mocks.send.mock.calls[1][0]).toMatchObject({ tencent_captcha_ticket: 'ticket-1', tencent_captcha_randstr: '@rand-1' })
    expect(mocks.send.mock.calls[2][0]).toMatchObject({ tencent_captcha_ticket: 'ticket-2', tencent_captcha_randstr: '@rand-2' })
  })
  it('skips the registration suffix whitelist for pending OAuth verification', async () => {
    useAuthStore.setState({ pendingAuthSession: { token: 'pending-2', token_field: 'pending_auth_token', provider: 'oidc', redirect: '/profile' } })
    await mountData({ email: 'fresh@example.com', password: 'secret' })
    await waitFor(() => expect(mocks.pendingSend).toHaveBeenCalledWith(expect.objectContaining({ email: 'fresh@example.com', pending_auth_token: 'pending-2' })))
    expect(mocks.send).not.toHaveBeenCalled(); expect(useAppStore.getState().toasts).toHaveLength(0)
  })
  it('sends a code for non-whitelist email when quota is enabled and blocks it locally otherwise', async () => {
    const view = await mountData({ email: 'first@custom.example', password: 'secret' })
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ email: 'first@custom.example' })))
    view.unmount(); mocks.send.mockClear(); sessionStorage.setItem('register_data', JSON.stringify({ email: 'first@custom.example', password: 'secret' }))
    settings = { ...settings, registration_email_domain_quota_enabled: false }; render(<MemoryRouter><EmailVerifyPage /></MemoryRouter>)
    await waitFor(() => expect(screen.getByRole('button', { name: /Verify & Create Account/ })).toBeInTheDocument()); expect(mocks.send).not.toHaveBeenCalled()
    await waitFor(() => expect(useAppStore.getState().toasts.some(toast => toast.message.includes('allowed.com'))).toBe(true))
  })
  it.each(['send', 'register'])('shows the localized domain quota error from %s', async stage => {
    if (stage === 'send') mocks.send.mockRejectedValue({ reason: 'EMAIL_DOMAIN_REGISTRATION_LIMIT', message: 'raw' }); else mocks.register.mockRejectedValue({ reason: 'EMAIL_DOMAIN_REGISTRATION_LIMIT', message: 'raw' })
    await mountData({ email: 'second@custom.example', password: 'secret' })
    if (stage === 'register') { await waitFor(() => expect(mocks.send).toHaveBeenCalled()); await submitCode(); await waitFor(() => expect(mocks.register).toHaveBeenCalled()) }
    await waitFor(() => expect(useAppStore.getState().toasts.some(toast => toast.message.includes('domain') || toast.message.includes('域名'))).toBe(true))
    expect(JSON.stringify(useAppStore.getState().toasts)).not.toContain('raw backend message')
  })
  it('returns to the OAuth callback when pending send-code detects an existing account', async () => {
    useAuthStore.setState({ pendingAuthSession: { token: '', token_field: 'pending_oauth_token', provider: 'oidc', redirect: '/profile/security' } })
    mocks.pendingSend.mockResolvedValue({ auth_result: 'pending_session', provider: 'oidc', redirect: '/profile/security' })
    await mountData({ email: 'fresh@example.com', password: 'secret' })
    await waitFor(() => expect(mocks.pendingSend).toHaveBeenCalled())
    await waitFor(() => expect(sessionStorage.getItem('register_data')).toBeNull())
    expect(useAuthStore.getState().pendingAuthSession).toMatchObject({ token: '', provider: 'oidc', redirect: '/profile/security' })
  })
  it('submits pending account creation from auth-store metadata and establishes the session', async () => {
    useAuthStore.setState({ pendingAuthSession: { token: 'pending-1', token_field: 'pending_auth_token', provider: 'wechat', redirect: '/profile' } }); settings.tencent_captcha_enabled = false
    vi.mocked(apiClient.post).mockResolvedValue({ data: completion }); await mountData({ email: 'fresh@example.com', password: 'secret', aff_code: 'AFF123' })
    await submitCode()
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/auth/oauth/pending/create-account', { email: 'fresh@example.com', password: 'secret', verify_code: '123456', aff_code: 'AFF123' }))
    await waitFor(() => expect(useAuthStore.getState().token).toBe('access')); expect(useAuthStore.getState().pendingAuthSession).toBeNull(); expect(mocks.register).not.toHaveBeenCalled()
  })
  it('resets the pending create-account proof after submit failure and prevents resubmission', async () => {
    useAuthStore.setState({ pendingAuthSession: { token: 'pending-4', token_field: 'pending_auth_token', provider: 'oidc', redirect: '/profile' } }); settings.turnstile_enabled = true; settings.turnstile_site_key = 'key'; settings.tencent_captcha_enabled = false
    captcha.verify.mockResolvedValue({ token: 'create-token', randstr: '' }); vi.mocked(apiClient.post).mockRejectedValue(new Error('invalid verify code'))
    await mountData({ email: 'fresh@example.com', password: 'secret', turnstile_token: 'send-code-token' })
    const u = userEvent.setup()
    await u.type(await screen.findByLabelText(/Verification Code/), '123456')
    const submit = screen.getByRole('button', { name: /Verify & Create Account/ }); expect(submit).toBeDisabled()
    fireEvent.click(screen.getAllByTestId('captcha').at(-1)!); expect(submit).toBeEnabled()
    await u.click(submit)
    await waitFor(() => expect(captcha.reset).toHaveBeenCalled()); expect(submit).toBeDisabled(); expect(useAuthStore.getState().token).toBeNull()
  })
  it('does not require another Tencent proof for final email registration', async () => {
    await mountData({ email: 'normal@example.com', password: 'secret', tencent_captcha_ticket: 'send-code-ticket', tencent_captcha_randstr: '@rand' })
    await waitFor(() => expect(mocks.send).toHaveBeenCalled()); expect(JSON.parse(sessionStorage.getItem('register_data')!)).toEqual({ email: 'normal@example.com', password: 'secret' })
    captcha.verify.mockClear(); await submitCode()
    await waitFor(() => expect(mocks.register).toHaveBeenCalledWith(expect.objectContaining({ email: 'normal@example.com', verify_code: '123456', tencent_captcha_ticket: undefined, tencent_captcha_randstr: undefined })))
    expect(captcha.verify).not.toHaveBeenCalled()
  })
  it('requires a fresh captcha proof after the initial send-code request fails', async () => {
    settings = { ...settings, turnstile_enabled: true, turnstile_site_key: 'site-key', tencent_captcha_enabled: false }
    mocks.send.mockRejectedValueOnce(new Error('send failed'))
    await mountData({ email: 'fresh@example.com', password: 'secret', turnstile_token: 'initial-proof' })
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ turnstile_token: 'initial-proof' })))
    const widget = await screen.findByTestId('captcha')
    expect(screen.getByRole('button', { name: /resend/i })).toBeDisabled()
    fireEvent.click(widget)
    expect(screen.getByRole('button', { name: /resend/i })).toBeEnabled()
    await userEvent.setup().click(screen.getByRole('button', { name: /resend/i }))
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2))
    expect(mocks.send.mock.calls[1][0]).toMatchObject({ turnstile_token: 'create-token' })
  })
  it('skips the registration email suffix whitelist for pending OAuth verification', async () => {
    settings = { ...settings, registration_email_suffix_whitelist: ['allowed.com'], registration_email_domain_quota_enabled: false }
    useAuthStore.setState({ pendingAuthSession: { token: 'pending-2', token_field: 'pending_auth_token', provider: 'oidc', redirect: '/profile' } })
    await mountData({ email: 'fresh@example.com', password: 'secret' })
    await waitFor(() => expect(mocks.pendingSend).toHaveBeenCalledWith(expect.objectContaining({ email: 'fresh@example.com', pending_auth_token: 'pending-2' })))
    expect(mocks.send).not.toHaveBeenCalled()
    expect(useAppStore.getState().toasts).toHaveLength(0)
  })
  it('uses the pending oauth verify-code endpoint when auth store only carries the pending provider', async () => {
    settings = { ...settings, registration_email_suffix_whitelist: ['allowed.com'], registration_email_domain_quota_enabled: false }
    useAuthStore.setState({ pendingAuthSession: { token: '', token_field: 'pending_oauth_token', provider: 'oidc', redirect: '/profile' } })
    await mountData({ email: 'fresh@example.com', password: 'secret' })
    await waitFor(() => expect(mocks.pendingSend).toHaveBeenCalled())
    expect(mocks.pendingSend).toHaveBeenCalledWith(expect.objectContaining({ email: 'fresh@example.com', pending_oauth_token: undefined }))
    expect(mocks.send).not.toHaveBeenCalled()
    expect(useAppStore.getState().toasts).toHaveLength(0)
  })
  it('returns to the oauth callback flow when pending send-code detects an existing account email', async () => {
    useAuthStore.setState({ pendingAuthSession: { token: '', token_field: 'pending_oauth_token', provider: 'oidc', redirect: '/profile/security' } })
    mocks.pendingSend.mockResolvedValue({ auth_result: 'pending_session', provider: 'oidc', redirect: '/profile/security' })
    await mountDataRouted({ email: 'fresh@example.com', password: 'secret' })
    expect(await screen.findByTestId('oidc-callback')).toBeInTheDocument()
    expect(sessionStorage.getItem('register_data')).toBeNull()
    expect(useAuthStore.getState().pendingAuthSession).toMatchObject({ token: '', provider: 'oidc', redirect: '/profile/security' })
  })
  it('requires and submits a fresh turnstile token for pending oauth account creation', async () => {
    settings = { ...settings, turnstile_enabled: true, turnstile_site_key: 'site-key', tencent_captcha_enabled: false }
    useAuthStore.setState({ pendingAuthSession: { token: 'pending-token-3', token_field: 'pending_auth_token', provider: 'oidc', redirect: '/profile' } })
    vi.mocked(apiClient.post).mockResolvedValue({ data: completion })
    await mountData({ email: 'fresh@example.com', password: 'secret', turnstile_token: 'send-code-token' })
    await waitFor(() => expect(mocks.pendingSend).toHaveBeenCalledWith(expect.objectContaining({ email: 'fresh@example.com', pending_auth_token: 'pending-token-3', turnstile_token: 'send-code-token' })))
    const u = userEvent.setup()
    await u.type(await screen.findByLabelText(/Verification Code/), '123456')
    const submit = screen.getByRole('button', { name: /Verify & Create Account/ })
    expect(submit).toBeDisabled()
    fireEvent.click(screen.getByTestId('captcha'))
    expect(submit).toBeEnabled()
    await u.click(submit)
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/auth/oauth/pending/create-account', {
      email: 'fresh@example.com', password: 'secret', verify_code: '123456', turnstile_token: 'create-token',
    }))
    await waitFor(() => expect(useAuthStore.getState().token).toBe('access'))
  })
  it('returns to the oauth callback flow when pending account creation becomes bind-login', async () => {
    settings = { ...settings, turnstile_enabled: false, tencent_captcha_enabled: false }
    useAuthStore.setState({ pendingAuthSession: { token: '', token_field: 'pending_oauth_token', provider: 'oidc', redirect: '/profile/security' } })
    vi.mocked(apiClient.post).mockResolvedValue({ data: { auth_result: 'pending_session', provider: 'oidc', step: 'bind_login_required', redirect: '/profile/security', email: 'fresh@example.com' } })
    await mountDataRouted({ email: 'fresh@example.com', password: 'secret' })
    await waitFor(() => expect(mocks.pendingSend).toHaveBeenCalled())
    await submitCode()
    expect(await screen.findByTestId('oidc-callback')).toBeInTheDocument()
    expect(apiClient.post).toHaveBeenCalledWith('/auth/oauth/pending/create-account', { email: 'fresh@example.com', password: 'secret', verify_code: '123456' })
    expect(useAuthStore.getState().pendingAuthSession).toMatchObject({ token: '', token_field: 'pending_oauth_token', provider: 'oidc', redirect: '/profile/security' })
    expect(useAuthStore.getState().token).toBeNull()
  })
})
