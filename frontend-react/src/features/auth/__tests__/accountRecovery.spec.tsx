import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PublicSettings, User } from '@/types'
import { apiClient } from '@/api/client'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import ForgotPasswordPage from '../ForgotPasswordPage'
import DingTalkEmailCompletionPage from '../DingTalkEmailCompletionPage'
import { deferred, renderWithLocale } from './helpers'

const mocks = vi.hoisted(() => ({
  settings: vi.fn(), forgot: vi.fn(), currentUser: vi.fn(), sendCode: vi.fn(), navigate: vi.fn(),
  proof: vi.fn(), verify: vi.fn(), reset: vi.fn(),
}))
vi.mock('react-router-dom', async original => ({ ...await original<typeof import('react-router-dom')>(), useNavigate: () => mocks.navigate }))
vi.mock('@/api/auth', async original => ({
  ...await original<typeof import('@/api/auth')>(),
  getPublicSettings: mocks.settings,
  forgotPassword: mocks.forgot,
  getCurrentUser: mocks.currentUser,
  sendPendingOAuthVerifyCode: mocks.sendCode,
}))
vi.mock('../components/CaptchaWidget', async () => {
  const { forwardRef, useImperativeHandle } = await import('react')
  return {
    CaptchaWidget: forwardRef((_props: unknown, ref: React.ForwardedRef<unknown>) => {
      useImperativeHandle(ref, () => ({
        getProof: mocks.proof,
        verifyAction: mocks.verify,
        reset: mocks.reset,
      }))
      return null
    }),
  }
})

const settings = { email_verify_enabled: false, invitation_code_enabled: false, turnstile_enabled: false } as PublicSettings
const user = { id: 9, email: 'person@example.test', username: 'person', role: 'user' } as User
const tokens = { access_token: 'access', refresh_token: 'refresh', expires_in: 3600, token_type: 'Bearer' }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.settings.mockResolvedValue(settings)
  mocks.forgot.mockResolvedValue(undefined)
  mocks.currentUser.mockResolvedValue({ data: user })
  mocks.sendCode.mockResolvedValue({ countdown: 60 })
  mocks.proof.mockReturnValue({ token: 'turnstile', randstr: 'rand' })
  mocks.verify.mockResolvedValue({ token: 'captcha', randstr: 'rand' })
  vi.spyOn(apiClient, 'post').mockResolvedValue({ data: tokens })
  useAuthStore.getState().clearAuth()
  useAuthStore.getState().setPendingAuthSession({ token: 'pending-token', token_field: 'pending_oauth_token', provider: 'dingtalk' })
  useAppStore.getState().clearAllToasts()
  localStorage.clear()
  sessionStorage.clear()
})

async function renderDingTalk(query = '?email=person%40example.test&redirect=%2Fdashboard') {
  const view = await renderWithLocale(<DingTalkEmailCompletionPage />, `/auth/dingtalk/email-completion${query}`)
  await screen.findByLabelText('Password')
  return view
}

async function fillPassword(value = 'secret-123') {
  fireEvent.change(screen.getByLabelText('Password'), { target: { value } })
}

describe('ForgotPasswordPage requirements', () => {
  it.each(['', 'not-an-email'])('rejects invalid email %j without a request', async email => {
    await renderWithLocale(<ForgotPasswordPage />, '/forgot-password')
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } })
    fireEvent.submit(screen.getByRole('button', { name: 'Send Reset Link' }).closest('form')!)
    expect(mocks.forgot).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(email ? 'Please enter a valid email address' : 'Email is required')
  })

  it('sends a trimmed email once and shows the non-enumerating success state', async () => {
    const pending = deferred<void>()
    mocks.forgot.mockReturnValue(pending.promise)
    await renderWithLocale(<ForgotPasswordPage />, '/forgot-password')
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: '  person@example.test  ' } })
    const form = screen.getByRole('button', { name: 'Send Reset Link' }).closest('form')!
    fireEvent.submit(form)
    fireEvent.submit(form)
    expect(mocks.forgot).toHaveBeenCalledExactlyOnceWith({ email: 'person@example.test', turnstile_token: undefined, tencent_captcha_ticket: undefined, tencent_captcha_randstr: undefined })
    await act(async () => pending.resolve())
    expect(await screen.findByRole('status')).toHaveTextContent('Reset Link Sent')
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument()
    expect(mocks.reset).toHaveBeenCalled()
  })

  it('retains the email and reports a failed reset request', async () => {
    mocks.forgot.mockRejectedValue({ response: { data: { message: 'Mail unavailable' } } })
    await renderWithLocale(<ForgotPasswordPage />, '/forgot-password')
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'person@example.test' } })
    fireEvent.submit(screen.getByRole('button', { name: 'Send Reset Link' }).closest('form')!)
    expect(await screen.findByRole('alert')).toHaveTextContent('Mail unavailable')
    expect(screen.getByLabelText('Email')).toHaveValue('person@example.test')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('requires captcha proof when enabled and omits it when disabled', async () => {
    mocks.settings.mockResolvedValue({ ...settings, turnstile_enabled: true, turnstile_site_key: 'site' })
    mocks.proof.mockReturnValue(null)
    await renderWithLocale(<ForgotPasswordPage />, '/forgot-password')
    await screen.findByLabelText('Email')
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'person@example.test' } })
    fireEvent.submit(screen.getByRole('button', { name: 'Send Reset Link' }).closest('form')!)
    expect(screen.getByRole('alert')).toHaveTextContent('Please complete the verification')
    expect(mocks.forgot).not.toHaveBeenCalled()
  })
})

describe('DingTalkEmailCompletionPage requirements', () => {
  it('sends a verification code with the pending token and enforces the resend countdown', async () => {
    mocks.settings.mockResolvedValue({ ...settings, email_verify_enabled: true })
    const pending = deferred<{ countdown: number }>()
    mocks.sendCode.mockReturnValue(pending.promise)
    await renderDingTalk()
    const send = screen.getByRole('button', { name: 'Send code' })
    fireEvent.click(send)
    fireEvent.click(send)
    expect(mocks.sendCode).toHaveBeenCalledTimes(1)
    expect(mocks.sendCode).toHaveBeenCalledWith({ email: 'person@example.test', pending_oauth_token: 'pending-token', turnstile_token: undefined, tencent_captcha_ticket: undefined, tencent_captcha_randstr: undefined })
    expect(send).toBeDisabled()
    await act(async () => pending.resolve({ countdown: 60 }))
    expect(await screen.findByRole('status')).toHaveTextContent('Verification code sent')
    expect(screen.getByRole('button', { name: /Resend code in 60s/ })).toBeDisabled()
  })

  it('creates an account without unavailable invitation or verification fields', async () => {
    await renderDingTalk()
    await fillPassword()
    expect(screen.queryByLabelText('Verification Code')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Invitation Code')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    await waitFor(() => expect(useAuthStore.getState().token).toBe('access'))
    expect(apiClient.post).toHaveBeenCalledExactlyOnceWith('/auth/oauth/pending/create-account', {
      email: 'person@example.test', password: 'secret-123', verify_code: undefined, invitation_code: undefined,
    })
    expect(mocks.navigate).toHaveBeenCalledExactlyOnceWith('/dashboard', { replace: true })
    expect(useAuthStore.getState().pendingAuthSession).toBeNull()
  })

  it('keeps only digits in the verification code and includes it when email verification is enabled', async () => {
    mocks.settings.mockResolvedValue({ ...settings, email_verify_enabled: true })
    await renderDingTalk()
    await fillPassword()
    fireEvent.change(screen.getByLabelText('Verification Code'), { target: { value: '12x34' } })
    expect(screen.getByLabelText('Verification Code')).toHaveValue('1234')
    await userEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    await waitFor(() => expect(apiClient.post).toHaveBeenCalled())
    expect(apiClient.post).toHaveBeenCalledWith('/auth/oauth/pending/create-account', expect.objectContaining({ verify_code: '1234' }))
  })

  it('requires an invitation only when the site enables invitations', async () => {
    mocks.settings.mockResolvedValue({ ...settings, invitation_code_enabled: true })
    await renderDingTalk()
    await fillPassword()
    const submit = screen.getByRole('button', { name: 'Create Account' })
    expect(submit).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Invitation Code'), { target: { value: '  INVITE  ' } })
    expect(submit).toBeEnabled()
    await userEvent.click(submit)
    await waitFor(() => expect(apiClient.post).toHaveBeenCalled())
    expect(apiClient.post).toHaveBeenCalledWith('/auth/oauth/pending/create-account', expect.objectContaining({ invitation_code: 'INVITE' }))
  })

  it('routes an existing bindable account to binding instead of creating a duplicate', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ data: { step: 'choose_account_action_required', existing_account_bindable: true } })
    await renderDingTalk('?email=person%40example.test&redirect=%2Fdashboard')
    await fillPassword()
    await userEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/auth/dingtalk/callback?bind=1&email=person%40example.test&redirect=%2Fdashboard', { replace: true }))
    expect(mocks.currentUser).not.toHaveBeenCalled()
    expect(useAuthStore.getState().token).toBeNull()
  })

  it('routes disabled registration to binding and preserves the pending session', async () => {
    vi.mocked(apiClient.post).mockRejectedValue({ response: { data: { reason: 'REGISTRATION_DISABLED' } } })
    await renderDingTalk()
    await fillPassword()
    await userEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/auth/dingtalk/callback?bind=1&email=person%40example.test&redirect=%2Fdashboard', { replace: true }))
    expect(useAuthStore.getState().pendingAuthSession?.token).toBe('pending-token')
    expect(useAuthStore.getState().token).toBeNull()
  })

  it('ignores a late account-creation response after unmount', async () => {
    const pending = deferred<{ data: typeof tokens }>()
    vi.mocked(apiClient.post).mockReturnValue(pending.promise)
    const view = await renderDingTalk()
    await fillPassword()
    fireEvent.submit(screen.getByRole('button', { name: 'Create Account' }).closest('form')!)
    expect(apiClient.post).toHaveBeenCalledTimes(1)
    view.unmount()
    await act(async () => pending.resolve({ data: tokens }))
    expect(mocks.currentUser).not.toHaveBeenCalled()
    expect(mocks.navigate).not.toHaveBeenCalled()
    expect(useAuthStore.getState().token).toBeNull()
    expect(useAuthStore.getState().pendingAuthSession?.token).toBe('pending-token')
  })
})
