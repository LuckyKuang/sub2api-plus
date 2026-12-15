import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { PublicSettings } from '@/types'
import { DingTalkOAuthSection } from '../DingTalkOAuthSection'
import { LinuxDoOAuthSection } from '../LinuxDoOAuthSection'
import { OidcOAuthSection } from '../OidcOAuthSection'
import { OAuthOptions } from '../OAuthOptions'

vi.mock('react-i18next', () => ({ useTranslation: () => ({
  t: (key: string, options?: { providerName: string }) => options?.providerName ?? key, i18n: { language: 'en' },
}) }))

// Successful starts keep the original location. Check registration, backend-only
// mode and disabled buttons, including the absence of unintended referral writes.
describe('OAuth login sections', () => {
  const onStart = vi.fn()
  const routes = ['/login?redirect=%2Fbilling%3Fplan%3Dpro&aff=AFF123']
  beforeEach(() => { onStart.mockClear(); sessionStorage.clear() })
  it.each([
    ['linuxdo', LinuxDoOAuthSection], ['dingtalk', DingTalkOAuthSection], ['oidc', OidcOAuthSection],
  ] as const)('emits a %s start request from the original button', (provider, Section) => {
    const original = location.href
    render(<MemoryRouter initialEntries={routes}><Section affCode="AFF456" onStart={onStart} /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button'))
    expect(onStart).toHaveBeenCalledExactlyOnceWith({ provider, params: { redirect: '/billing?plan=pro' } })
    expect(sessionStorage.getItem('oauth_aff_code')).toBe('AFF456')
    expect(location.href).toBe(original)
  })
  it('includes a trimmed promo code in the LinuxDo OAuth request', () => {
    render(<MemoryRouter initialEntries={routes}><LinuxDoOAuthSection promoCode=" PROMO789 " onStart={onStart} /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button'))
    expect(onStart).toHaveBeenCalledExactlyOnceWith({ provider: 'linuxdo', params: { redirect: '/billing?plan=pro', promo_code: 'PROMO789' } })
  })
  it('orders providers after a single divider and omits DingTalk on registration', () => {
    const settings = { github_oauth_enabled: true, google_oauth_enabled: true, linuxdo_oauth_enabled: true,
      dingtalk_oauth_enabled: true, wechat_oauth_open_enabled: true, oidc_oauth_enabled: true, oidc_oauth_provider_name: ' SSO ',
    } as PublicSettings
    const view = (register: boolean) => <MemoryRouter initialEntries={routes}>
      <OAuthOptions disabled settings={settings} onStart={onStart} registration={register ? { affCode: '', promoCode: '' } : undefined} />
    </MemoryRouter>
    const { rerender } = render(view(false))
    expect(screen.getAllByText('auth.oauthOrContinue')).toHaveLength(1)
    const labels = ['GitHub', 'Google', 'auth.linuxdo.signIn', 'auth.dingtalk.signIn', 'auth.wechatProviderName', 'SSO']
    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(6)
    buttons.forEach((button, i) => {
      expect(button).toHaveTextContent(labels[i])
      expect(button).toBeDisabled()
      fireEvent.click(button)
    })
    expect(onStart).not.toHaveBeenCalled()
    expect(sessionStorage.getItem('oauth_aff_code')).toBeNull()
    rerender(view(true))
    expect(screen.getAllByRole('button')).toHaveLength(5)
    expect(screen.queryByText('auth.dingtalk.signIn')).toBeNull()
  })
  it('hides providers and divider on backend-only login without passkeys', () => {
    const settings = { backend_mode_enabled: true, github_oauth_enabled: true } as PublicSettings
    const { container } = render(<MemoryRouter><OAuthOptions disabled={false} settings={settings} onStart={onStart} /></MemoryRouter>)
    expect(container).toBeEmptyDOMElement()
  })
})
