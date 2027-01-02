import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PublicSettings } from '@/types'
import { renderWithLocale } from './helpers'
import ForgotPasswordPage from '../ForgotPasswordPage'

const mocks = vi.hoisted(() => ({
  settings: vi.fn(),
  forgot: vi.fn(),
  verify: vi.fn(),
  reset: vi.fn(),
  captured: { settings: null as unknown },
}))
vi.mock('@/api/auth', async original => ({
  ...await original<typeof import('@/api/auth')>(),
  getPublicSettings: mocks.settings,
  forgotPassword: mocks.forgot,
}))
vi.mock('../components/CaptchaWidget', async () => {
  const { forwardRef, useImperativeHandle } = await import('react')
  return {
    CaptchaWidget: forwardRef((props: { settings: unknown }, ref: React.ForwardedRef<unknown>) => {
      mocks.captured.settings = props.settings
      useImperativeHandle(ref, () => ({ getProof: () => null, verifyAction: mocks.verify, reset: mocks.reset }))
      return <div data-testid="captcha-challenge" />
    }),
  }
})

const settings = {
  turnstile_enabled: false, turnstile_site_key: '', tencent_captcha_enabled: true,
  tencent_captcha_app_id: '123456789', tencent_captcha_region: 'intl', aliyun_captcha_enabled: false,
} as PublicSettings

beforeEach(() => {
  vi.clearAllMocks()
  mocks.captured.settings = null
  mocks.settings.mockResolvedValue(settings)
  mocks.forgot.mockResolvedValue({ message: 'ok' })
  mocks.verify.mockResolvedValue({ token: 'ticket-value', randstr: '@rand-value' })
})

describe('ForgotPasswordPage Tencent captcha gate', () => {
  it('passes the public settings site to the captcha component', async () => {
    await renderWithLocale(<ForgotPasswordPage />, '/forgot-password')
    await waitFor(() => expect(mocks.captured.settings).not.toBeNull())
    expect(mocks.captured.settings).toMatchObject({
      tencent_captcha_enabled: true, tencent_captcha_app_id: '123456789', tencent_captcha_region: 'intl',
    })
    expect(screen.getByTestId('captcha-challenge')).toBeInTheDocument()
  })

  it('acquires a fresh ticket before submitting and sends it unchanged', async () => {
    await renderWithLocale(<ForgotPasswordPage />, '/forgot-password')
    await waitFor(() => expect(mocks.captured.settings).not.toBeNull())
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'user@example.com' } })
    fireEvent.submit(screen.getByRole('button', { name: 'Send Reset Link' }).closest('form')!)
    await waitFor(() => expect(mocks.forgot).toHaveBeenCalledExactlyOnceWith({
      email: 'user@example.com', turnstile_token: undefined,
      tencent_captcha_ticket: 'ticket-value', tencent_captcha_randstr: '@rand-value',
    }))
    expect(mocks.verify).toHaveBeenCalledOnce()
    expect(mocks.reset).toHaveBeenCalledOnce()
  })
})
