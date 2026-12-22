import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '@/stores/auth'
import MCPOAuthAuthorizePage from '../MCPOAuthAuthorizePage'

const state = vi.hoisted(() => {
  const s = { entries: [] as Array<[string, unknown]>, params: { [Symbol.iterator]: () => s.entries[Symbol.iterator]() }, setParams: vi.fn() }
  return s
})
const mocks = vi.hoisted(() => ({ preview: vi.fn(), authorize: vi.fn() }))
vi.mock('react-router-dom', async original => ({
  ...await original<typeof import('react-router-dom')>(),
  useSearchParams: () => [state.params, state.setParams],
  Link: 'a',
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/api/mcp', () => ({ mcpAPI: { previewAuthorization: mocks.preview, authorize: mocks.authorize } }))

const challenge = 'a'.repeat(43)
const consent = { client_id: 'client', client_name: 'Trusted App', redirect_uri: 'https://client.example/callback', resource: 'https://api.example/mcp', scope: 'mcp' }
const baseEntries = (): Array<[string, unknown]> => [
  ['response_type', 'code'],
  ['client_id', 'client'],
  ['redirect_uri', consent.redirect_uri],
  ['code_challenge', challenge],
  ['code_challenge_method', 'S256'],
  ['resource', consent.resource],
  ['scope', 'mcp'],
  ['state', 'state'],
]
function withOverride(override: Record<string, unknown>) {
  const entries: Array<[string, unknown]> = []
  for (const [key, value] of baseEntries()) {
    if (key in override) continue
    entries.push([key, value])
  }
  for (const [key, value] of Object.entries(override)) entries.push([key, value])
  return entries
}

beforeEach(() => {
  vi.clearAllMocks()
  state.entries = baseEntries()
  mocks.preview.mockResolvedValue(consent)
  mocks.authorize.mockResolvedValue({ redirect_url: `${consent.redirect_uri}?code=auth-code&state=state` })
  useAuthStore.setState({ user: { email: 'user@example.com', role: 'user' } as never, isAdmin: false, isAuthenticated: true })
  Object.defineProperty(window, 'location', { writable: true, configurable: true, value: { ...window.location, assign: vi.fn() } })
})

describe('MCPOAuthAuthorizePage malformed and frozen request handling', () => {
  it.each([
    { client_id: ['client-1', 'attacker'] },
    { state: null },
    { response_type: 'token' },
    { code_challenge: 'short' },
    { scope: 'mcp admin' },
    { extra: 'unsupported' },
  ])('blocks malformed requests before preview: %j', async override => {
    state.entries = withOverride(override)
    render(<MCPOAuthAuthorizePage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('mcp.invalidRequest')
    expect(mocks.preview).not.toHaveBeenCalled()
    expect(screen.queryByTestId('approve')).not.toBeInTheDocument()
    expect(mocks.authorize).not.toHaveBeenCalled()
    expect(window.location.assign).not.toHaveBeenCalled()
  })

  it('submits the query captured at preview even if its source object changes', async () => {
    render(<MCPOAuthAuthorizePage />)
    expect(await screen.findByTestId('client-name')).toHaveTextContent('Trusted App')
    const stateEntry = state.entries.find(([key]) => key === 'state')!
    stateEntry[1] = 'changed-after-preview'
    fireEvent.click(screen.getByTestId('approve'))
    await waitFor(() => expect(mocks.authorize).toHaveBeenCalledTimes(1))
    expect(mocks.authorize.mock.calls[0][0].authorization).toMatchObject({ state: 'state', client_id: 'client' })
  })
})
