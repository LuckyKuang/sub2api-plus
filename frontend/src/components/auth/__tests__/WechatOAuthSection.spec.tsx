import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { PublicSettings } from '@/types'
import { WechatOAuthSection } from '../WechatOAuthSection'

vi.mock('react-i18next', () => ({ useTranslation: () => ({
  t: (key: string, options?: { providerName: string }) => options?.providerName ?? key, i18n: { language: 'en' },
}) }))

// Open and MP each require the corresponding browser. Legacy flags work when
// per-mode flags are absent. Unavailable modes explain why and never start.
describe('WechatOAuthSection', () => {
  const onStart = vi.fn()
  afterEach(() => { vi.restoreAllMocks(); onStart.mockClear(); sessionStorage.clear() })
  function mount(settings: Partial<PublicSettings>, inWechat = false) {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(inWechat ? 'Mozilla/5.0 MicroMessenger' : 'Mozilla/5.0')
    render(<MemoryRouter initialEntries={['/login?redirect=%2Fbilling%3Fplan%3Dpro&aff=AFF123']}>
      <WechatOAuthSection settings={settings as PublicSettings} onStart={onStart} />
    </MemoryRouter>)
  }
  function starts(mode: 'mp' | 'open') {
    fireEvent.click(screen.getByRole('button', { name: /auth.wechatProviderName/ }))
    expect(onStart).toHaveBeenCalledExactlyOnceWith({ provider: 'wechat', params: { mode, redirect: '/billing?plan=pro' } })
    expect(sessionStorage.getItem('oauth_aff_code')).toBe('AFF123')
  }
  function blocked(hint: string) {
    expect(screen.getByTestId('wechat-oauth-hint')).toHaveTextContent('auth.oauthFlow.' + hint)
    const button = screen.getByRole('button')
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(onStart).not.toHaveBeenCalled()
    expect(sessionStorage.getItem('oauth_aff_code')).toBeNull()
  }
  const open = { wechat_oauth_open_enabled: true, wechat_oauth_mp_enabled: false }
  const mp = { wechat_oauth_open_enabled: false, wechat_oauth_mp_enabled: true }

  it('starts the open WeChat OAuth flow with the current redirect target when open mode is configured', () => {
    mount(open)
    starts('open')
  })
  it('uses mp mode inside the WeChat browser when mp mode is configured', () => {
    mount(mp, true)
    starts('mp')
  })
  it('disables the button outside the WeChat browser when only mp mode is configured', () => {
    mount(mp)
    blocked('wechatBrowserOnly')
  })
  it('disables the button inside the WeChat browser when only open mode is configured', () => {
    mount(open, true)
    blocked('wechatSystemBrowserOnly')
  })
  it('uses the legacy overall enabled flag when per-mode settings are not present', () => {
    mount({ wechat_oauth_enabled: true })
    starts('open')
  })
  it('shows the localized not-configured hint when WeChat OAuth is unavailable', () => {
    mount({ wechat_oauth_enabled: false, wechat_oauth_open_enabled: false, wechat_oauth_mp_enabled: false })
    blocked('wechatNotConfigured')
  })
})
