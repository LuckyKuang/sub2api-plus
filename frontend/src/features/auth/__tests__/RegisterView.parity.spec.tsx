import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router-dom'
import type { PublicSettings } from '@/types'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { renderWithLocale, toastSpy } from './helpers'
import RegisterPage from '../RegisterPage'

const mocks = vi.hoisted(() => ({
  getPublicSettings: vi.fn(),
  register: vi.fn(),
  validatePromoCode: vi.fn(),
  validateInvitationCode: vi.fn(),
  startOAuthLogin: vi.fn(),
  buildOAuthLoginStartURL: vi.fn(),
}))

const captcha = vi.hoisted(() => ({
  verify: vi.fn(),
  reset: vi.fn(),
  getProof: vi.fn(),
  onVerify: undefined as undefined | (() => void),
  onExpire: undefined as undefined | (() => void),
  onError: undefined as undefined | (() => void),
}))

const oauth = vi.hoisted(() => ({
  start: undefined as undefined | ((request: { provider: string; params: Record<string, string> }) => Promise<void> | void),
}))

vi.mock('@/api/auth', async importOriginal => {
  const actual = await importOriginal<typeof import('@/api/auth')>()
  return {
    ...actual,
    getPublicSettings: mocks.getPublicSettings,
    validatePromoCode: mocks.validatePromoCode,
    validateInvitationCode: mocks.validateInvitationCode,
    startOAuthLogin: mocks.startOAuthLogin,
    buildOAuthLoginStartURL: mocks.buildOAuthLoginStartURL,
  }
})

vi.mock('../components/CaptchaWidget', async () => {
  const React = await import('react')
  const CaptchaWidget = React.forwardRef(function CaptchaWidget(
    props: { onVerify?: () => void; onExpire?: () => void; onError?: () => void },
    ref: React.ForwardedRef<unknown>,
  ) {
    captcha.onVerify = props.onVerify
    captcha.onExpire = props.onExpire
    captcha.onError = props.onError
    React.useImperativeHandle(ref, () => ({
      verifyAction: captcha.verify,
      reset: captcha.reset,
      getProof: () => captcha.getProof(),
    }))
    return <div data-testid="captcha-widget" />
  })
  return { CaptchaWidget }
})

vi.mock('@/components/auth/OAuthOptions', async () => {
  const React = await import('react')
  return {
    OAuthOptions: (props: { onStart: (request: { provider: string; params: Record<string, string> }) => Promise<void> | void }) => {
      oauth.start = props.onStart
      return React.createElement('div', { 'data-testid': 'oauth-options' })
    },
  }
})

const publicSettings = {
  registration_enabled: true,
  email_verify_enabled: false,
  promo_code_enabled: false,
  invitation_code_enabled: false,
  affiliate_enabled: true,
  turnstile_enabled: true,
  turnstile_site_key: 'site-key',
  site_name: 'Sub2API',
  registration_email_suffix_whitelist: [],
  linuxdo_oauth_enabled: false,
  wechat_oauth_enabled: false,
  oidc_oauth_enabled: false,
  github_oauth_enabled: false,
  google_oauth_enabled: false,
} as unknown as PublicSettings

let settings: PublicSettings

function Destination() {
  const location = useLocation()
  return <div data-testid="destination">{location.pathname}</div>
}

function RegisterApp() {
  return (
    <Routes>
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/email-verify" element={<Destination />} />
      <Route path="/dashboard" element={<Destination />} />
      <Route path="*" element={<RegisterPage />} />
    </Routes>
  )
}

function fillCredentials(email = 'user@example.com', password = 'secret-123', confirm = password) {
  fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: email } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } })
  fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: confirm } })
}

function submitForm() {
  fireEvent.submit(document.querySelector('form')!)
}

async function flushPromises() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  for (const mock of Object.values(mocks)) mock.mockReset()
  captcha.verify.mockReset().mockResolvedValue({ token: 'ticket', randstr: 'randstr' })
  captcha.reset.mockReset()
  captcha.getProof.mockReset().mockReturnValue(null)
  captcha.onVerify = undefined
  captcha.onExpire = undefined
  captcha.onError = undefined
  oauth.start = undefined
  settings = { ...publicSettings }
  mocks.getPublicSettings.mockImplementation(async () => settings)
  mocks.register.mockResolvedValue({})
  mocks.validatePromoCode.mockResolvedValue({ valid: true, bonus_amount: 5 })
  mocks.validateInvitationCode.mockResolvedValue({ valid: true })
  mocks.startOAuthLogin.mockResolvedValue({ authorize_url: 'https://oauth.example/authorize' })
  mocks.buildOAuthLoginStartURL.mockReturnValue('https://oauth.example/start')
  useAppStore.getState().clearAllToasts()
  useAppStore.getState().clearPublicSettingsCache()
  useAuthStore.getState().clearAuth()
  useAuthStore.setState({ register: mocks.register, pendingAuthSession: null })
  sessionStorage.removeItem('register_data')
  localStorage.removeItem('sub2api_login_agreement_consent')
  localStorage.removeItem('affiliate_referral_code')
})

afterEach(() => {
  useAppStore.getState().clearAllToasts()
  useAuthStore.getState().clearAuth()
  vi.useRealTimers()
})

describe('RegisterView', () => {
  it('validates required fields, short passwords, and toggles password visibility', async () => {
    settings = { ...publicSettings, turnstile_enabled: false }
    const toast = toastSpy()
    const view = await renderWithLocale(<RegisterApp />, '/register')
    await waitFor(() => expect(screen.getByLabelText(/^Email/)).toBeEnabled())
    submitForm()
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', 'Email is required', 5000))
    expect(screen.getByLabelText(/^Email/)).toHaveClass('input-error')
    expect(screen.getByLabelText('Password')).toHaveClass('input-error')
    expect(screen.getByLabelText('Confirm Password')).toHaveClass('input-error')
    expect(mocks.register).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'not-an-email' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: '123' } })
    fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: '123' } })
    submitForm()
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', 'Please enter a valid email address', 5000))

    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'user@example.com' } })
    submitForm()
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', 'Password must be at least 6 characters', 5000))
    expect(mocks.register).not.toHaveBeenCalled()

    const form = view.container.querySelector('form')!
    const toggles = form.querySelectorAll('button[type="button"]')
    expect(toggles).toHaveLength(2)
    const password = document.querySelector('#register-password') as HTMLInputElement
    const confirm = document.querySelector('#register-confirm') as HTMLInputElement
    expect(password).toHaveAttribute('type', 'password')
    expect(confirm).toHaveAttribute('type', 'password')
    fireEvent.click(toggles[0])
    fireEvent.click(toggles[1])
    expect(password).toHaveAttribute('type', 'text')
    expect(confirm).toHaveAttribute('type', 'text')
    view.unmount()
  })

  it('keeps registration disabled when public settings disable registration or fail to load', async () => {
    mocks.getPublicSettings.mockResolvedValueOnce({ ...publicSettings, registration_enabled: false })
    const disabled = await renderWithLocale(<RegisterApp />, '/register')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Registration is currently disabled. Please contact the administrator.',
    )
    expect(disabled.container.querySelector('form')).toBeNull()
    disabled.unmount()

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.getPublicSettings.mockRejectedValueOnce(new Error('settings down'))
    const failed = await renderWithLocale(<RegisterApp />, '/register')
    await waitFor(() =>
      expect(consoleError).toHaveBeenCalledWith('Failed to load public settings:', expect.any(Error)),
    )
    expect(failed.container.querySelector('form')).not.toBeNull()
    await waitFor(() => expect(screen.getByLabelText(/^Email/)).not.toBeDisabled())
    failed.unmount()
    consoleError.mockRestore()
  })

  it('applies affiliate referral codes from the URL and stored referral and clears the stored code after registration', async () => {
    settings = { ...publicSettings, turnstile_enabled: false }
    const fromUrl = await renderWithLocale(<RegisterApp />, '/register?aff=%20AFF-URL%20')
    await waitFor(() => expect(screen.getByLabelText(/^Email/)).toBeEnabled())
    expect((document.querySelector('#affiliate_code') as HTMLInputElement).value).toBe('AFF-URL')
    fillCredentials()
    submitForm()
    await waitFor(() =>
      expect(mocks.register).toHaveBeenCalledWith(expect.objectContaining({ aff_code: 'AFF-URL' })),
    )
    expect(localStorage.getItem('affiliate_referral_code')).toBeNull()
    fromUrl.unmount()

    localStorage.setItem(
      'affiliate_referral_code',
      JSON.stringify({ code: 'STORED-AFF', expiresAt: Date.now() + 60_000 }),
    )
    const fromStorage = await renderWithLocale(<RegisterApp />, '/register')
    await waitFor(() => expect(screen.getByLabelText(/^Email/)).toBeEnabled())
    expect((document.querySelector('#affiliate_code') as HTMLInputElement).value).toBe('STORED-AFF')
    fillCredentials('stored@example.com')
    submitForm()
    await waitFor(() =>
      expect(mocks.register).toHaveBeenLastCalledWith(expect.objectContaining({ aff_code: 'STORED-AFF' })),
    )
    expect(localStorage.getItem('affiliate_referral_code')).toBeNull()
    fromStorage.unmount()
  })

  it('includes affiliate, promo, invitation, and action-captcha fields in pending email verification data', async () => {
    settings = {
      ...publicSettings,
      turnstile_enabled: false,
      tencent_captcha_enabled: true,
      tencent_captcha_app_id: 'app-id',
      email_verify_enabled: true,
      promo_code_enabled: true,
      invitation_code_enabled: true,
    }
    mocks.validatePromoCode.mockResolvedValueOnce({ valid: true, bonus_amount: 2 })
    mocks.validateInvitationCode.mockResolvedValueOnce({ valid: true })
    const view = await renderWithLocale(<RegisterApp />, '/register?aff=AFF-VERIFY')
    await waitFor(() => expect(screen.getByLabelText(/^Email/)).toBeEnabled())
    await waitFor(() => expect(document.querySelector('#promo_code')).not.toBeNull())
    try {
      vi.useFakeTimers()
      fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'verify@example.com' } })
      fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret-123' } })
      fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: 'secret-123' } })
      fireEvent.change(document.querySelector('#invitation_code')!, { target: { value: 'INV-1' } })
      fireEvent.change(document.querySelector('#promo_code')!, { target: { value: 'SAVE' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(500) })
      await flushPromises()
    } finally {
      vi.useRealTimers()
    }
    await waitFor(() => expect(mocks.validateInvitationCode).toHaveBeenCalledWith('INV-1'))
    expect(mocks.validatePromoCode).toHaveBeenCalledWith('SAVE')
    expect(await screen.findByText('Invitation code is valid')).toBeInTheDocument()
    expect(await screen.findByText(/2\.00 bonus balance/)).toBeInTheDocument()
    submitForm()
    await waitFor(() => expect(sessionStorage.getItem('register_data')).not.toBeNull())
    expect(mocks.register).not.toHaveBeenCalled()
    expect(await screen.findByTestId('destination')).toHaveTextContent('/email-verify')
    expect(JSON.parse(sessionStorage.getItem('register_data')!)).toEqual({
      email: 'verify@example.com',
      password: 'secret-123',
      tencent_captcha_ticket: 'ticket',
      tencent_captcha_randstr: 'randstr',
      promo_code: 'SAVE',
      invitation_code: 'INV-1',
      aff_code: 'AFF-VERIFY',
    })
    view.unmount()
  })

  it.each([
    ['PROMO_CODE_NOT_FOUND', 'auth.promoCodeNotFound', 'Promo code not found'],
    ['PROMO_CODE_EXPIRED', 'auth.promoCodeExpired', 'This promo code has expired'],
    ['PROMO_CODE_DISABLED', 'auth.promoCodeDisabled', 'This promo code is disabled'],
    ['PROMO_CODE_MAX_USED', 'auth.promoCodeMaxUsed', 'This promo code has reached its usage limit'],
    ['PROMO_CODE_ALREADY_USED', 'auth.promoCodeAlreadyUsed', 'You have already used this promo code'],
    ['UNKNOWN_CODE', 'auth.promoCodeInvalid', 'Invalid promo code'],
  ])('maps promo error %s to %s', async (errorCode, _messageKey, message) => {
    settings = { ...publicSettings, turnstile_enabled: false, promo_code_enabled: true }
    mocks.validatePromoCode.mockResolvedValueOnce({ valid: false, error_code: errorCode })
    const toast = toastSpy()
    const view = await renderWithLocale(<RegisterApp />, '/register')
    await waitFor(() => expect(document.querySelector('#promo_code')).not.toBeNull())
    try {
      vi.useFakeTimers()
      fireEvent.change(document.querySelector('#promo_code')!, { target: { value: 'SAVE' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(500) })
      await flushPromises()
    } finally {
      vi.useRealTimers()
    }
    await waitFor(() => expect(mocks.validatePromoCode).toHaveBeenCalledWith('SAVE'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', message, 5000))
    expect(document.querySelector('#promo_code')).toHaveClass('border-red-500')
    view.unmount()
  })

  it('validates promo codes with debouncing, clears them on input, and blocks registration while validating or invalid', async () => {
    settings = { ...publicSettings, turnstile_enabled: false, promo_code_enabled: true }
    const toast = toastSpy()
    const view = await renderWithLocale(<RegisterApp />, '/register')
    await waitFor(() => expect(document.querySelector('#promo_code')).not.toBeNull())
    const promoInput = document.querySelector('#promo_code') as HTMLInputElement
    const emailInput = screen.getByLabelText(/^Email/)
    try {
      vi.useFakeTimers()
      fireEvent.change(promoInput, { target: { value: '' } })
      expect(mocks.validatePromoCode).not.toHaveBeenCalled()

      mocks.validatePromoCode.mockResolvedValueOnce({ valid: true, bonus_amount: 5 })
      fireEvent.change(promoInput, { target: { value: 'SAVE10' } })
      fireEvent.change(promoInput, { target: { value: 'SAVE11' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(499) })
      expect(mocks.validatePromoCode).not.toHaveBeenCalled()
      await act(async () => { await vi.advanceTimersByTimeAsync(1) })
      await flushPromises()
      expect(mocks.validatePromoCode).toHaveBeenCalledTimes(1)
      expect(mocks.validatePromoCode).toHaveBeenCalledWith('SAVE11')
      expect(document.body.textContent).toContain('Valid! You will receive $5.00 bonus balance')
      expect(promoInput.className).toContain('border-green-500')

      let resolveValidation!: (value: { valid: boolean }) => void
      mocks.validatePromoCode.mockReturnValueOnce(new Promise(resolve => { resolveValidation = resolve }))
      fireEvent.change(promoInput, { target: { value: 'PENDING' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(500) })
      fireEvent.change(emailInput, { target: { value: 'user@example.com' } })
      fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret-123' } })
      fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: 'secret-123' } })
      submitForm()
      await flushPromises()
      expect(mocks.register).not.toHaveBeenCalled()
      expect(toast).toHaveBeenLastCalledWith(
        'error',
        'Promo code is being validated, please wait',
        5000,
      )

      await act(async () => { resolveValidation({ valid: false }) })
      await flushPromises()
      expect(toast).toHaveBeenLastCalledWith('error', 'Invalid promo code', 5000)
      submitForm()
      await flushPromises()
      expect(mocks.register).not.toHaveBeenCalled()
      expect(toast).toHaveBeenLastCalledWith(
        'error',
        'Invalid promo code. Please check and try again or clear the promo code field',
        5000,
      )

      mocks.validatePromoCode.mockRejectedValueOnce(new Error('network'))
      fireEvent.change(promoInput, { target: { value: '' } })
      fireEvent.change(promoInput, { target: { value: 'NETWORK' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(500) })
      await flushPromises()
      expect(toast).toHaveBeenLastCalledWith('error', 'Invalid promo code', 5000)
    } finally {
      vi.useRealTimers()
    }
    view.unmount()
  })

  it('loads a promo code from the URL only when promo codes are enabled', async () => {
    settings = { ...publicSettings, turnstile_enabled: false, promo_code_enabled: true }
    const view = await renderWithLocale(<RegisterApp />, '/register?promo=URLPROMO')
    await waitFor(() => expect(mocks.validatePromoCode).toHaveBeenCalledWith('URLPROMO'))
    expect((document.querySelector('#promo_code') as HTMLInputElement).value).toBe('URLPROMO')
    view.unmount()

    settings = { ...publicSettings, turnstile_enabled: false, promo_code_enabled: false }
    const disabled = await renderWithLocale(<RegisterApp />, '/register?promo=URLPROMO')
    await waitFor(() => expect(screen.getByLabelText(/^Email/)).toBeEnabled())
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 600)) })
    expect(document.querySelector('#promo_code')).toBeNull()
    expect(mocks.validatePromoCode).toHaveBeenCalledTimes(1)
    disabled.unmount()
  })

  it('validates invitation codes, blocks submission while validating or invalid, and accepts valid codes', async () => {
    settings = { ...publicSettings, turnstile_enabled: false, invitation_code_enabled: true }
    mocks.validateInvitationCode.mockReset().mockResolvedValueOnce({ valid: false, error_code: 'INVITATION_CODE_USED' })
    const toast = toastSpy()
    const invalid = await renderWithLocale(<RegisterApp />, '/register')
    await waitFor(() => expect(document.querySelector('#invitation_code')).not.toBeNull())
    try {
      vi.useFakeTimers()
      fireEvent.change(document.querySelector('#invitation_code')!, { target: { value: 'USED' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(500) })
      await flushPromises()
    } finally {
      vi.useRealTimers()
    }
    await waitFor(() => expect(mocks.validateInvitationCode).toHaveBeenCalledWith('USED'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', 'Invalid or used invitation code', 5000))
    expect(document.querySelector('#invitation_code')).toHaveClass('border-red-500')
    fillCredentials()
    submitForm()
    await waitFor(() =>
      expect(toast).toHaveBeenLastCalledWith(
        'error',
        'Invalid invitation code. Please check and try again',
        5000,
      ),
    )
    expect(mocks.register).not.toHaveBeenCalled()
    invalid.unmount()

    mocks.validateInvitationCode.mockReset().mockResolvedValueOnce({ valid: true })
    const valid = await renderWithLocale(<RegisterApp />, '/register')
    await waitFor(() => expect(document.querySelector('#invitation_code')).not.toBeNull())
    fireEvent.change(document.querySelector('#invitation_code')!, { target: { value: 'INV-OK' } })
    fillCredentials('invited@example.com')
    submitForm()
    await waitFor(() => expect(mocks.validateInvitationCode).toHaveBeenCalledWith('INV-OK'))
    await waitFor(() =>
      expect(mocks.register).toHaveBeenCalledWith(expect.objectContaining({ invitation_code: 'INV-OK' })),
    )
    valid.unmount()

    mocks.validateInvitationCode.mockReset()
    const missing = await renderWithLocale(<RegisterApp />, '/register')
    await waitFor(() => expect(document.querySelector('#invitation_code')).not.toBeNull())
    fillCredentials('missing@example.com')
    submitForm()
    await waitFor(() =>
      expect(toast).toHaveBeenLastCalledWith('error', 'Invitation code is required', 5000),
    )
    expect(mocks.register).toHaveBeenCalledTimes(1)
    const missingInput = document.querySelector('#invitation_code') as HTMLInputElement
    fireEvent.change(missingInput, { target: { value: '' } })
    expect(missingInput.value).toBe('')
    missing.unmount()

    mocks.validateInvitationCode.mockReset().mockReturnValueOnce(new Promise(() => {}))
    const pending = await renderWithLocale(<RegisterApp />, '/register')
    await waitFor(() => expect(document.querySelector('#invitation_code')).not.toBeNull())
    try {
      vi.useFakeTimers()
      fireEvent.change(document.querySelector('#invitation_code')!, { target: { value: 'PENDING' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(500) })
      await flushPromises()
    } finally {
      vi.useRealTimers()
    }
    fillCredentials('pending@example.com')
    submitForm()
    await waitFor(() =>
      expect(toast).toHaveBeenLastCalledWith('error', 'Validating invitation code...', 5000),
    )
    expect(mocks.register).toHaveBeenCalledTimes(1)
    pending.unmount()

    mocks.validateInvitationCode.mockReset().mockRejectedValueOnce(new Error('down'))
    const failed = await renderWithLocale(<RegisterApp />, '/register')
    await waitFor(() => expect(document.querySelector('#invitation_code')).not.toBeNull())
    try {
      vi.useFakeTimers()
      fireEvent.change(document.querySelector('#invitation_code')!, { target: { value: 'ERR' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(500) })
      await flushPromises()
    } finally {
      vi.useRealTimers()
    }
    await waitFor(() =>
      expect(toast).toHaveBeenLastCalledWith('error', 'Invalid or used invitation code', 5000),
    )
    failed.unmount()
  })

  it('requires login agreement acceptance before submitting and persists acceptance', async () => {
    settings = {
      ...publicSettings,
      turnstile_enabled: false,
      login_agreement_enabled: true,
      login_agreement_mode: 'modal',
      login_agreement_updated_at: '2026-01-01',
      login_agreement_documents: [
        { id: '1', title: 'Terms', content_md: 'terms' },
        { id: '2', title: '   ', content_md: 'empty' },
      ],
    }
    const toast = toastSpy()
    const view = await renderWithLocale(<RegisterApp />, '/register')
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getAllByRole('link')).toHaveLength(1)
    expect(within(dialog).getByRole('link', { name: 'Terms' })).toBeInTheDocument()

    submitForm()
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'warning',
        'Please read and accept the latest terms before registering.',
        4000,
      ),
    )
    expect(mocks.register).not.toHaveBeenCalled()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Accept and continue' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const stored = JSON.parse(localStorage.getItem('sub2api_login_agreement_consent')!)
    expect(stored.revision).toBe('2026-01-01:1:Terms')
    expect(screen.queryByText('Accept the latest terms before continuing.')).toBeNull()

    fillCredentials('agreed@example.com')
    submitForm()
    await waitFor(() =>
      expect(mocks.register).toHaveBeenCalledWith(expect.objectContaining({ email: 'agreed@example.com' })),
    )
    view.unmount()
  })

  it('handles login agreement rejection and checkbox mode without opening a modal', async () => {
    settings = {
      ...publicSettings,
      turnstile_enabled: false,
      login_agreement_enabled: true,
      login_agreement_mode: 'checkbox',
      login_agreement_documents: [{ id: '3', title: 'Terms', content_md: 'Terms' }],
    }
    const toast = toastSpy()
    const checkboxView = await renderWithLocale(<RegisterApp />, '/register')
    const checkbox = await screen.findByRole('checkbox')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(checkbox).not.toBeChecked()

    submitForm()
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'warning',
        'Please read and accept the latest terms before registering.',
        4000,
      ),
    )
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(mocks.register).not.toHaveBeenCalled()

    fireEvent.click(checkbox)
    await waitFor(() => expect(checkbox).toBeChecked())
    expect(JSON.parse(localStorage.getItem('sub2api_login_agreement_consent')!).revision).toBe(':3:Terms')
    checkboxView.unmount()
    toast.mockClear()

    localStorage.removeItem('sub2api_login_agreement_consent')
    settings = {
      ...publicSettings,
      turnstile_enabled: false,
      login_agreement_enabled: true,
      login_agreement_documents: [{ id: '3', title: 'Terms', content_md: 'Terms' }],
    }
    const rejected = await renderWithLocale(<RegisterApp />, '/register')
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(screen.getByRole('button', { name: 'View terms' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(toast).toHaveBeenLastCalledWith(
      'warning',
      'Registration and quick sign-in are disabled until you accept the latest terms.',
      4000,
    )
    expect(localStorage.getItem('sub2api_login_agreement_consent')).toBeNull()
    expect(screen.getByRole('button', { name: 'View terms' })).toBeInTheDocument()
    rejected.unmount()
  })

  it('accepts matching stored consent, rejects malformed or stale consent, and disables the gate without documents', async () => {
    localStorage.setItem(
      'sub2api_login_agreement_consent',
      JSON.stringify({ revision: '2026-02-02:5:Terms' }),
    )
    settings = {
      ...publicSettings,
      turnstile_enabled: false,
      login_agreement_enabled: true,
      login_agreement_updated_at: '2026-02-02',
      login_agreement_documents: [{ id: '5', title: 'Terms', content_md: 'Terms' }],
    }
    const accepted = await renderWithLocale(<RegisterApp />, '/register')
    await waitFor(() => expect(screen.getByLabelText(/^Email/)).toBeEnabled())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByText('Accept the latest terms before continuing.')).toBeNull()
    fillCredentials('accepted@example.com')
    submitForm()
    await waitFor(() =>
      expect(mocks.register).toHaveBeenCalledWith(expect.objectContaining({ email: 'accepted@example.com' })),
    )
    accepted.unmount()
    mocks.register.mockClear()

    localStorage.setItem('sub2api_login_agreement_consent', '{bad json')
    settings = {
      ...publicSettings,
      turnstile_enabled: false,
      login_agreement_enabled: true,
      login_agreement_documents: [{ id: '5', title: 'Terms', content_md: 'Terms' }],
    }
    const malformed = await renderWithLocale(<RegisterApp />, '/register')
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    malformed.unmount()

    localStorage.removeItem('sub2api_login_agreement_consent')
    settings = {
      ...publicSettings,
      turnstile_enabled: false,
      login_agreement_enabled: true,
      login_agreement_documents: [{ id: '6', title: '  ', content_md: 'blank' }],
    }
    const noDocuments = await renderWithLocale(<RegisterApp />, '/register')
    await waitFor(() => expect(screen.getByLabelText(/^Email/)).toBeEnabled())
    expect(noDocuments.container.querySelector('form')).not.toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('button', { name: 'View terms' })).toBeNull()
    noDocuments.unmount()
  })

  it('handles turnstile verify/expire/error events and submits only with a verified token', async () => {
    const toast = toastSpy()
    const view = await renderWithLocale(<RegisterApp />, '/register')
    await waitFor(() => expect(screen.getByLabelText(/^Email/)).toBeEnabled())
    expect(captcha.onVerify).toBeTypeOf('function')

    act(() => captcha.onExpire?.())
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith('error', 'Verification expired, please try again', 5000),
    )
    act(() => captcha.onError?.())
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith('error', 'Verification failed, please try again', 5000),
    )

    fillCredentials('turnstile@example.com')
    submitForm()
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith('error', 'Please complete the verification', 5000),
    )
    expect(mocks.register).not.toHaveBeenCalled()

    captcha.getProof.mockReturnValue({ token: 'verified-token', randstr: 'rand' })
    act(() => captcha.onVerify?.())
    const button = document.querySelector('form button[type="submit"]') as HTMLButtonElement
    await waitFor(() => expect(button).toBeEnabled())
    submitForm()
    await waitFor(() =>
      expect(mocks.register).toHaveBeenCalledWith(
        expect.objectContaining({ email: 'turnstile@example.com', turnstile_token: 'verified-token' }),
      ),
    )
    await waitFor(() => expect(captcha.reset).toHaveBeenCalled())
    view.unmount()
  })

  it('starts OAuth with action captcha proof and handles cancelled or failed proofs', async () => {
    const originalLocation = window.location
    const assign = vi.fn()
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { ...originalLocation, assign },
    })
    const toast = toastSpy()
    try {
      settings = {
        ...publicSettings,
        github_oauth_enabled: true,
        tencent_captcha_enabled: true,
        tencent_captcha_app_id: 'app-id',
      }
      const view = await renderWithLocale(<RegisterApp />, '/register')
      await waitFor(() => expect(screen.getByLabelText(/^Email/)).toBeEnabled())
      expect(oauth.start).toBeTypeOf('function')

      captcha.verify.mockResolvedValueOnce(null)
      await act(async () => { await oauth.start?.({ provider: 'github', params: {} }) })
      expect(captcha.verify).toHaveBeenCalled()
      expect(mocks.startOAuthLogin).not.toHaveBeenCalled()
      await waitFor(() => expect(captcha.reset).toHaveBeenCalled())

      captcha.verify.mockResolvedValueOnce({ token: 'ticket', randstr: 'randstr' })
      await act(async () => {
        await oauth.start?.({ provider: 'github', params: { aff_code: 'AFF' } })
      })
      await waitFor(() =>
        expect(mocks.startOAuthLogin).toHaveBeenCalledWith(
          { provider: 'github', params: { aff_code: 'AFF', redirect: '/dashboard' } },
          { tencent_captcha_ticket: 'ticket', tencent_captcha_randstr: 'randstr' },
        ),
      )
      expect(assign).toHaveBeenCalledWith('https://oauth.example/authorize')
      expect(captcha.reset).toHaveBeenCalledTimes(2)
      view.unmount()

      settings = {
        ...publicSettings,
        github_oauth_enabled: true,
        aliyun_captcha_enabled: true,
        aliyun_captcha_scene_id: 'scene',
        aliyun_captcha_prefix: 'prefix',
      }
      mocks.startOAuthLogin.mockRejectedValueOnce(new Error('oauth failed'))
      const failed = await renderWithLocale(<RegisterApp />, '/register')
      await waitFor(() => expect(screen.getByLabelText(/^Email/)).toBeEnabled())
      captcha.reset.mockClear()
      captcha.verify.mockResolvedValueOnce({ token: 'aliyun-ticket', randstr: '' })
      await act(async () => { await oauth.start?.({ provider: 'github', params: {} }) })
      await waitFor(() =>
        expect(mocks.startOAuthLogin).toHaveBeenLastCalledWith(
          { provider: 'github', params: { redirect: '/dashboard' } },
          { turnstile_token: 'aliyun-ticket' },
        ),
      )
      await waitFor(() =>
        expect(toast).toHaveBeenLastCalledWith('error', 'oauth failed', 5000),
      )
      expect(captcha.reset).toHaveBeenCalled()
      failed.unmount()
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        writable: true,
        value: originalLocation,
      })
    }
  })

  it('maps backend registration errors to localized messages and shows success details', async () => {
    settings = { ...publicSettings, turnstile_enabled: false }
    mocks.register.mockRejectedValueOnce({ reason: 'EMAIL_BLOCKED' })
    const toast = toastSpy()
    const blocked = await renderWithLocale(<RegisterApp />, '/register')
    await waitFor(() => expect(screen.getByLabelText(/^Email/)).toBeEnabled())
    fillCredentials('blocked@example.com')
    submitForm()
    await waitFor(() =>
      expect(toast).toHaveBeenLastCalledWith(
        'error',
        'This email address is not allowed. Please use a different one.',
        5000,
      ),
    )
    blocked.unmount()
    toast.mockClear()

    mocks.register.mockRejectedValueOnce(new Error('backend exploded'))
    const generic = await renderWithLocale(<RegisterApp />, '/register')
    await waitFor(() => expect(screen.getByLabelText(/^Email/)).toBeEnabled())
    fillCredentials('generic@example.com')
    submitForm()
    await waitFor(() => expect(toast).toHaveBeenLastCalledWith('error', 'backend exploded', 5000))
    generic.unmount()
    toast.mockClear()

    const success = await renderWithLocale(<RegisterApp />, '/register')
    await waitFor(() => expect(screen.getByLabelText(/^Email/)).toBeEnabled())
    fillCredentials('success@example.com')
    submitForm()
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'success',
        'Account created successfully! Welcome to Sub2API.',
        3000,
      ),
    )
    success.unmount()
  })
})
