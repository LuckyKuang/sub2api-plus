import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { CaptchaWidget, resetTurnstileLoaderForTest, type CaptchaHandle } from '../components/CaptchaWidget'
import { initI18n } from '@/i18n'
import type { PublicSettings } from '@/types'

const selector = 'script[src*="challenges.cloudflare.com/turnstile"]'
function settings(overrides: Partial<PublicSettings> = {}): PublicSettings {
  return { turnstile_enabled: true, turnstile_site_key: 'site-key', tencent_captcha_enabled: false, aliyun_captcha_enabled: false, ...overrides } as PublicSettings
}
function installSDK() {
  const renderSDK = vi.fn(() => 'widget-1')
  window.turnstile = { render: renderSDK, reset: vi.fn(), remove: vi.fn() }
  return renderSDK
}
afterEach(() => {
  delete window.turnstile
  document.querySelectorAll(selector).forEach(script => script.remove())
  resetTurnstileLoaderForTest()
  vi.restoreAllMocks()
})

describe('Turnstile SDK lifecycle', () => {
  beforeAll(async () => { await initI18n() }, 30_000)
  it('shows loading until the script initializes the widget in the same container', async () => {
    render(<CaptchaWidget settings={settings()} />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading')
    expect(document.querySelector(selector)).not.toBeNull()
    const container = screen.getByTestId('captcha')
    const renderSDK = installSDK()
    await act(async () => document.querySelector(selector)!.dispatchEvent(new Event('load')))
    expect(renderSDK).toHaveBeenCalledWith(container, expect.objectContaining({ sitekey: 'site-key' }))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByTestId('captcha')).toBe(container)
  })

  it('uses an already loaded SDK and forwards verification and expiry', async () => {
    const renderSDK = installSDK(); const onVerify = vi.fn(); const onExpire = vi.fn()
    const ref = createRef<CaptchaHandle>()
    render(<CaptchaWidget ref={ref} settings={settings()} onVerify={onVerify} onExpire={onExpire} />)
    await act(async () => { await Promise.resolve() })
    expect(renderSDK).toHaveBeenCalledTimes(1)
    expect(document.querySelector(selector)).toBeNull()
    act(() => renderSDK.mock.calls[0][1].callback('verified-token'))
    expect(onVerify).toHaveBeenCalledWith({ token: 'verified-token', randstr: '' })
    expect(ref.current?.getProof()).toEqual({ token: 'verified-token', randstr: '' })
    act(() => renderSDK.mock.calls[0][1]['expired-callback']())
    expect(onExpire).toHaveBeenCalledTimes(1)
    expect(ref.current?.getProof()).toBeNull()
  })

  it('ends loading and reports script failure without a proof', async () => {
    const onError = vi.fn(); const ref = createRef<CaptchaHandle>()
    render(<CaptchaWidget ref={ref} settings={settings()} onError={onError} />)
    await act(async () => document.querySelector(selector)!.dispatchEvent(new Event('error')))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(ref.current?.getProof()).toBeNull()
  })

  it('renders nothing and injects no script without a site key', async () => {
    const { container } = render(<CaptchaWidget settings={settings({ turnstile_site_key: '' })} />)
    expect(container).toBeEmptyDOMElement()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(document.querySelector(selector)).toBeNull()
  })
})
