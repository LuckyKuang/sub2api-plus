import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useNavigate } from 'react-router-dom'
import { useAuthStore } from '@/stores/auth'
import { deferred, renderWithLocale } from './helpers'
import MCPOAuthAuthorizePage from '../MCPOAuthAuthorizePage'

function RouteChanger({ to }: { to: string }) {
  const navigate = useNavigate()
  return <button type="button" onClick={() => navigate(to)}>change route</button>
}

const mocks = vi.hoisted(() => ({ preview: vi.fn(), authorize: vi.fn(), stepUp: vi.fn() }))
vi.mock('@/components/common', async () => ({ ...(await import('@/components/common/primitives')), ...(await import('@/components/common/Select')) }))
vi.mock('@/api/mcp', () => ({ mcpAPI: { previewAuthorization: mocks.preview, authorize: mocks.authorize } }))
vi.mock('@/api/totp', () => ({ stepUp: mocks.stepUp }))
const challenge = 'a'.repeat(43)
const consent = { client_id: 'client', client_name: 'Trusted App', redirect_uri: 'https://client.example/callback', resource: 'https://api.example/mcp', scope: 'mcp' }
const query = `response_type=code&client_id=client&redirect_uri=${encodeURIComponent(consent.redirect_uri)}&code_challenge=${challenge}&code_challenge_method=S256&resource=${encodeURIComponent(consent.resource)}&scope=mcp&state=state`
beforeEach(() => {
  vi.clearAllMocks(); mocks.preview.mockResolvedValue(consent); mocks.authorize.mockResolvedValue({ redirect_url: `${consent.redirect_uri}?code=auth-code&state=state` }); mocks.stepUp.mockResolvedValue({ verified: true, expires_in: 60 })
  useAuthStore.setState({ user: { email: 'admin@example.com', role: 'admin' } as never, isAdmin: true, isAuthenticated: true })
  Object.defineProperty(window, 'location', { writable: true, value: { ...window.location, assign: vi.fn() } })
})

describe('MCPOAuthAuthorizePage requirement scenarios', () => {
  it('approve sends the frozen authorization and opens only the validated redirect', async () => {
    const u = userEvent.setup(); await renderWithLocale(<MCPOAuthAuthorizePage />, `/oauth/mcp/authorize?${query}`)
    expect(await screen.findByTestId('client-name')).toHaveTextContent('Trusted App')
    await u.click(screen.getByTestId('approve'))
    await waitFor(() => expect(mocks.authorize).toHaveBeenCalledWith(expect.objectContaining({ approved: true, scope: 'user', read_only: true, authorization: expect.objectContaining({ code_challenge: challenge, state: 'state' }) })))
    await waitFor(() => expect(window.location.assign).toHaveBeenCalledWith(`${consent.redirect_uri}?code=auth-code&state=state`))
  })
  it('deny forces user scope and read-only without opening a redirect', async () => {
    mocks.authorize.mockResolvedValue({ redirect_url: 'https://evil.example/steal' })
    const u = userEvent.setup(); await renderWithLocale(<MCPOAuthAuthorizePage />, `/oauth/mcp/authorize?${query}`)
    await u.click(await screen.findByTestId('deny'))
    await waitFor(() => expect(mocks.authorize).toHaveBeenCalledWith(expect.objectContaining({ approved: false, scope: 'user', read_only: true })))
    expect(await screen.findByRole('alert')).toHaveTextContent('unexpected return address')
    expect(window.location.assign).not.toHaveBeenCalled()
  })
  it('invalid PKCE method is rejected before preview side effects', async () => {
    await renderWithLocale(<MCPOAuthAuthorizePage />, `/oauth/mcp/authorize?${query.replace('S256', 'plain')}`)
    expect(await screen.findByRole('alert')).toBeInTheDocument(); expect(mocks.preview).not.toHaveBeenCalled(); expect(mocks.authorize).not.toHaveBeenCalled()
  })
  // Missing parameters must show the recovery link without a preview, consent
  // actions or a request. Successful step-up must resume the original callback.
  it('returns to connections for an incomplete request without retrying it', async () => {
    await renderWithLocale(<MCPOAuthAuthorizePage />, '/oauth/mcp/authorize')
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(screen.getByRole('link')).toHaveAttribute('href', '/settings/mcp')
    expect(screen.queryByRole('button')).toBeNull()
    expect(mocks.preview).not.toHaveBeenCalled()
    expect(mocks.authorize).not.toHaveBeenCalled()
  })
  it('admin step-up retries the same frozen consent only after verification', async () => {
    mocks.authorize.mockRejectedValueOnce({ response: { data: { code: 'STEP_UP_REQUIRED' } } })
    const u = userEvent.setup(); await renderWithLocale(<MCPOAuthAuthorizePage />, `/oauth/mcp/authorize?${query}`)
    const scope = await screen.findByLabelText('Access scope')
    await u.click(scope); await u.click(await screen.findByRole('option', { name: 'Platform management' }))
    await u.click(screen.getByTestId('approve'))
    expect(await screen.findByRole('dialog')).toBeInTheDocument(); expect(mocks.stepUp).not.toHaveBeenCalled()
    await u.type(screen.getByLabelText(/Enter 6-digit code/), '123456'); await u.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(mocks.stepUp).toHaveBeenCalledWith('123456'))
    await waitFor(() => expect(mocks.authorize).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(window.location.assign).toHaveBeenCalledExactlyOnceWith(`${consent.redirect_uri}?code=auth-code&state=state`))
    expect(mocks.authorize.mock.calls[1][0].authorization).toEqual(mocks.authorize.mock.calls[0][0].authorization)
  })
  it('late preview after unmount cannot render consent or authorize', async () => {
    const pending = deferred<typeof consent>(); mocks.preview.mockReturnValue(pending.promise)
    const view = await renderWithLocale(<MCPOAuthAuthorizePage />, `/oauth/mcp/authorize?${query}`)
    view.unmount(); pending.resolve(consent); await Promise.resolve()
    expect(mocks.authorize).not.toHaveBeenCalled()
  })
  it('allows an omitted OAuth scope without adding or changing request parameters', async () => {
    const noScope = query.replace('&scope=mcp', '')
    const u = userEvent.setup(); await renderWithLocale(<MCPOAuthAuthorizePage />, `/oauth/mcp/authorize?${noScope}`)
    expect(await screen.findByTestId('client-name')).toHaveTextContent('Trusted App')
    await u.click(screen.getByTestId('approve'))
    await waitFor(() => expect(mocks.authorize).toHaveBeenCalledTimes(1))
    expect(mocks.preview).toHaveBeenCalledTimes(1)
    expect(mocks.preview.mock.calls[0][0]).not.toHaveProperty('scope')
    expect(mocks.authorize.mock.calls[0][0].authorization).not.toHaveProperty('scope')
  })
  it('escapes untrusted application names', async () => {
    mocks.preview.mockResolvedValue({ ...consent, client_name: '<img src=x onerror=alert(1)>' })
    await renderWithLocale(<MCPOAuthAuthorizePage />, `/oauth/mcp/authorize?${query}`)
    const name = await screen.findByTestId('client-name')
    expect(name).toHaveTextContent('<img src=x onerror=alert(1)>')
    expect(name.querySelector('img')).toBeNull()
  })
  it('does not offer approval or follow client redirect when preview is rejected', async () => {
    mocks.preview.mockRejectedValue({ message: 'Unregistered redirect URI' })
    await renderWithLocale(<MCPOAuthAuthorizePage />, `/oauth/mcp/authorize?${query}`)
    expect(await screen.findByRole('alert')).toHaveTextContent('Unregistered redirect URI')
    expect(screen.queryByTestId('approve')).toBeNull()
    expect(mocks.authorize).not.toHaveBeenCalled()
    expect(window.location.assign).not.toHaveBeenCalled()
  })
  it('rejects a preview whose client or redirect differs from the request', async () => {
    mocks.preview.mockResolvedValue({ ...consent, redirect_uri: 'https://unexpected.example/callback' })
    await renderWithLocale(<MCPOAuthAuthorizePage />, `/oauth/mcp/authorize?${query}`)
    expect(await screen.findByRole('alert')).toHaveTextContent('This authorization request is invalid or incomplete')
    expect(document.querySelector('form')).toBeNull()
  })
  it('explains that administrator write access always needs two-factor verification', async () => {
    const u = userEvent.setup(); await renderWithLocale(<MCPOAuthAuthorizePage />, `/oauth/mcp/authorize?${query}`)
    await screen.findByTestId('client-name')
    expect(screen.queryByTestId('admin-write-hint')).toBeNull()
    await u.click(screen.getByLabelText('Permissions'))
    await u.click(await screen.findByRole('option', { name: 'Allow changes' }))
    expect(screen.queryByTestId('admin-write-hint')).toBeNull()
    await u.click(screen.getByLabelText('Access scope'))
    await u.click(await screen.findByRole('option', { name: 'Platform management' }))
    expect(screen.getByTestId('admin-write-hint')).toHaveTextContent('two-factor authentication')
    await u.click(screen.getByLabelText('Permissions'))
    await u.click(await screen.findByRole('option', { name: 'Read only' }))
    expect(screen.queryByTestId('admin-write-hint')).toBeNull()
  })
  it('cancels admin step-up without granting access', async () => {
    mocks.authorize.mockRejectedValue({ response: { data: { code: 'STEP_UP_REQUIRED' } } })
    const u = userEvent.setup(); await renderWithLocale(<MCPOAuthAuthorizePage />, `/oauth/mcp/authorize?${query}`)
    await screen.findByTestId('client-name')
    await u.click(screen.getByLabelText('Access scope'))
    await u.click(await screen.findByRole('option', { name: 'Platform management' }))
    await u.click(screen.getByTestId('approve'))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(mocks.authorize).toHaveBeenCalledTimes(1)
    expect(window.location.assign).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByTestId('approve')).toBeEnabled()
  })
  it('reports submission failures without navigating', async () => {
    mocks.authorize.mockRejectedValue({ message: 'Permission denied' })
    const u = userEvent.setup(); await renderWithLocale(<MCPOAuthAuthorizePage />, `/oauth/mcp/authorize?${query}`)
    await screen.findByTestId('client-name')
    await u.click(screen.getByTestId('approve'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Permission denied')
    expect(window.location.assign).not.toHaveBeenCalled()
  })
  it.each(['https://attacker.example/callback', 'javascript:alert(1)', 'https://client.example.com/other'])('rejects unexpected server redirects: %s', async destination => {
    mocks.authorize.mockResolvedValue({ redirect_url: destination })
    const u = userEvent.setup(); await renderWithLocale(<MCPOAuthAuthorizePage />, `/oauth/mcp/authorize?${query}`)
    await screen.findByTestId('client-name')
    await u.click(screen.getByTestId('approve'))
    expect(await screen.findByRole('alert')).toHaveTextContent('unexpected return address')
    expect(window.location.assign).not.toHaveBeenCalled()
  })
  it('clears old consent on route changes and ignores a late preview response', async () => {
    const first = deferred<typeof consent>()
    const second = deferred<typeof consent>()
    mocks.preview.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const query2 = query.replace('client_id=client', 'client_id=client2')
    const u = userEvent.setup()
    await renderWithLocale(<><MCPOAuthAuthorizePage /><RouteChanger to={`/oauth/mcp/authorize?${query2}`} /></>, `/oauth/mcp/authorize?${query}`)
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledTimes(1))
    await u.click(screen.getByRole('button', { name: 'change route' }))
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledTimes(2))
    await act(async () => second.resolve({ ...consent, client_id: 'client2', client_name: 'Second client' }))
    expect(await screen.findByText('Second client')).toBeInTheDocument()
    await act(async () => first.resolve(consent))
    expect(screen.getByTestId('client-name')).toHaveTextContent('Second client')
  })
})
