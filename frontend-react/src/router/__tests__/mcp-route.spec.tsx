import { initI18n } from '@/i18n'
import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { router } from '../index'
import { useAuthStore } from '@/stores/auth'

beforeAll(initI18n)
vi.mock('@/features/auth/LoginPage', () => ({ default: () => <div>Guest login</div> }))
vi.mock('@/features/auth/MCPOAuthAuthorizePage', () => ({ default: () => <div>Authorize client</div> }))

// Anonymous requests must retain all nested URL characters. A signed-in
// non-admin can reach the consent screen without another redirect.
describe('MCP OAuth route', () => {
  it('requires login and preserves the entire authorization query in the login redirect', async () => {
    useAuthStore.setState({ isAuthenticated: false, isAdmin: false })
    const path = '/oauth/mcp/authorize?' + new URLSearchParams({
      response_type: 'code', client_id: 'desktop', redirect_uri: 'http://127.0.0.1:54321/callback',
      resource: 'https://api.example.com/api/v1/mcp', state: 'a+b&x=1',
      code_challenge: 'a'.repeat(43), code_challenge_method: 'S256'
    }).toString()
    const guest = createMemoryRouter(router.routes, { initialEntries: [path] })
    const view = render(<RouterProvider router={guest} />)
    expect(await screen.findByText('Guest login')).toBeVisible()
    expect(guest.state.location.pathname).toBe('/login')
    expect(new URLSearchParams(guest.state.location.search).get('redirect')).toBe(path)
    view.unmount()
    useAuthStore.setState({ isAuthenticated: true, isAdmin: false })
    const member = createMemoryRouter(router.routes, { initialEntries: [path] })
    render(<RouterProvider router={member} />)
    expect(await screen.findByText('Authorize client')).toBeVisible()
    expect(member.state.location.pathname).toBe('/oauth/mcp/authorize')
  })
})
