import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import type { PublicSettings, User } from '@/types'
import { buildOAuthLoginStartURL, type OAuthLoginStart } from '@/api/auth'
import { useAuthStore } from '@/stores/auth'
import { renderWithLocale } from './helpers'
import LoginPage from '../LoginPage'
import OAuthCallbackPage from '../OAuthCallbackPage'
import { EmailOAuthButtons } from '@/components/auth/EmailOAuthButtons'
import { LinuxDoOAuthSection } from '@/components/auth/LinuxDoOAuthSection'
import { OidcOAuthSection } from '@/components/auth/OidcOAuthSection'
import { DingTalkOAuthSection } from '@/components/auth/DingTalkOAuthSection'
import { WechatOAuthSection } from '@/components/auth/WechatOAuthSection'

const mocks = vi.hoisted(() => ({ settings: vi.fn(), login: vi.fn(), exchange: vi.fn(), currentUser: vi.fn() }))
vi.mock('@/api/auth', async original => ({
  ...await original<typeof import('@/api/auth')>(),
  getPublicSettings: mocks.settings,
  exchangePendingOAuthCompletion: mocks.exchange,
  getCurrentUser: mocks.currentUser,
}))

const authorizationPath = '/oauth/mcp/authorize?' + new URLSearchParams({
  response_type: 'code', client_id: 'desktop', redirect_uri: 'http://127.0.0.1:54321/callback',
  resource: 'https://api.example.com/api/v1/mcp', state: 'opaque+a&b=c',
  code_challenge: 'a'.repeat(43), code_challenge_method: 'S256',
}).toString()
const user = { id: 1, email: 'user@example.com', username: 'user', role: 'user' } as User
const tokens = { access_token: 'test-session', refresh_token: 'refresh', expires_in: 3600, token_type: 'Bearer' }

function Destination() {
  const location = useLocation()
  return <div data-testid="destination">{location.pathname + location.search}</div>
}

function providerElement(provider: string, onStart: (request: OAuthLoginStart) => void) {
  switch (provider) {
    case 'github': return <EmailOAuthButtons githubEnabled onStart={onStart} />
    case 'google': return <EmailOAuthButtons googleEnabled onStart={onStart} />
    case 'linuxdo': return <LinuxDoOAuthSection onStart={onStart} />
    case 'oidc': return <OidcOAuthSection onStart={onStart} />
    case 'dingtalk': return <DingTalkOAuthSection onStart={onStart} />
    default: return <WechatOAuthSection settings={{ wechat_oauth_enabled: true, wechat_oauth_open_enabled: true, wechat_oauth_mp_enabled: false } as PublicSettings} onStart={onStart} />
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  window.location.hash = ''
  sessionStorage.clear(); localStorage.clear()
  useAuthStore.getState().clearAuth()
  useAuthStore.setState({ login: mocks.login })
  mocks.settings.mockResolvedValue({
    registration_enabled: false, backend_mode_enabled: false, password_reset_enabled: false, passkey_enabled: false,
    github_oauth_enabled: false, google_oauth_enabled: false, linuxdo_oauth_enabled: false, wechat_oauth_enabled: false,
    oidc_oauth_enabled: false, dingtalk_oauth_enabled: false, turnstile_enabled: false, tencent_captcha_enabled: false,
    login_agreement_enabled: false,
  } as PublicSettings)
  mocks.login.mockResolvedValue({})
  mocks.exchange.mockResolvedValue({ ...tokens, redirect: authorizationPath })
  mocks.currentUser.mockResolvedValue({ data: user })
})

describe('MCP authorization through existing sign-in flows', () => {
  it('returns to the original OAuth query after password login', async () => {
    const u = userEvent.setup()
    const routes = <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/oauth/mcp/authorize" element={<Destination />} />
    </Routes>
    await renderWithLocale(routes, `/login?redirect=${encodeURIComponent(authorizationPath)}`)
    await u.type(await screen.findByLabelText(/^Email/), 'user@example.com')
    await u.type(screen.getByLabelText('Password'), 'local-test-password')
    await u.click(screen.getByRole('button', { name: /^sign in$/i }))
    await waitFor(() => expect(screen.getByTestId('destination').textContent).toBe(authorizationPath))
    expect(mocks.login).toHaveBeenCalledOnce()
    expect(mocks.login).toHaveBeenCalledWith(expect.objectContaining({ email: 'user@example.com', password: 'local-test-password' }))
  })

  it.each(['github', 'google', 'linuxdo', 'oidc', 'dingtalk', 'wechat'])('preserves the entire return path when starting %s sign-in', async provider => {
    const onStart = vi.fn()
    await renderWithLocale(providerElement(provider, onStart), `/login?redirect=${encodeURIComponent(authorizationPath)}`)
    await userEvent.setup().click(screen.getByRole('button'))
    expect(onStart).toHaveBeenCalledOnce()
    const event = onStart.mock.calls[0][0] as OAuthLoginStart
    expect(event.provider).toBe(provider)
    expect(event.params?.redirect).toBe(authorizationPath)
    const start = new URL(buildOAuthLoginStartURL(event), 'https://platform.example.com')
    expect(start.searchParams.get('redirect')).toBe(authorizationPath)
  })

  it('returns from successful social sign-in to the intact OAuth consent request', async () => {
    await renderWithLocale(<Routes>
      <Route path="/auth/oauth/callback" element={<OAuthCallbackPage />} />
      <Route path="/oauth/mcp/authorize" element={<Destination />} />
    </Routes>, '/auth/oauth/callback')
    await waitFor(() => expect(screen.getByTestId('destination').textContent).toBe(authorizationPath))
    expect(mocks.exchange).toHaveBeenCalledOnce()
    expect(useAuthStore.getState().token).toBe('test-session')
  })
})
