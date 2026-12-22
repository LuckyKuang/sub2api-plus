import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { adminSupportContext } from '@/utils/adminSupportContext'
import { useAppStore } from '@/stores/app'
import MCPPage from '../MCPPage'
import { deferred, renderUser } from './helpers'

const mocks = vi.hoisted(() => ({ config: vi.fn(), grants: vi.fn(), revoke: vi.fn() }))
vi.mock('@/api/mcp', () => ({ mcpAPI: { getConnectionConfig: mocks.config, listGrants: mocks.grants, revokeGrant: mocks.revoke } }))
const grant = { id: 'grant-1', client_id: 'client', client_name: 'Codex', scope: 'user', read_only: true, created_at: '2026-01-01T00:00:00Z', expires_at: '2099-01-01T00:00:00Z', last_used_at: null, revoked_at: null, invalidated: false }
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('isSecureContext', true)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } }); mocks.config.mockResolvedValue({ resource: 'https://mcp.example.com' }); mocks.grants.mockResolvedValue([grant]); mocks.revoke.mockResolvedValue(undefined)
})

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('MCPPage requirement scenarios', () => {
  it('loads connection and grants independently and allows copying the endpoint', async () => {
    const u = userEvent.setup(); await renderUser(<MCPPage />)
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
    expect(await screen.findByDisplayValue('https://mcp.example.com')).toBeInTheDocument()
    await u.click(screen.getByTestId('copy-endpoint'))
    expect(write).toHaveBeenCalledWith('https://mcp.example.com')
    expect(screen.getByText('Codex')).toBeInTheDocument()
  })

  it('successful revocation invalidates grants and closes confirmation', async () => {
    mocks.grants.mockResolvedValueOnce([grant]).mockResolvedValue([{ ...grant, revoked_at: '2026-01-02T00:00:00Z' }])
    const u = userEvent.setup(); await renderUser(<MCPPage />)
    await u.click(await screen.findByRole('button', { name: /^Revoke(?: access)? Codex$/ }))
    await u.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Revoke(?: access)?$/ }))
    await waitFor(() => expect(mocks.revoke).toHaveBeenCalledWith('grant-1'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByText('Revoked')).toBeInTheDocument()
  })

  it('failure keeps the selected grant and displays the server error without refetching', async () => {
    mocks.revoke.mockRejectedValue({ message: 'Revocation unavailable' })
    const u = userEvent.setup(); await renderUser(<MCPPage />)
    await u.click(await screen.findByRole('button', { name: /^Revoke(?: access)? Codex$/ }))
    await u.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Revoke(?: access)?$/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Revocation unavailable')
    expect(screen.getByRole('dialog')).toBeInTheDocument(); expect(mocks.grants).toHaveBeenCalledTimes(1)
  })

  // Requirement: read-only assistance must disable revocation; the locale owns the exact button copy.
  it('read-only assistance cannot revoke a grant', async () => {
    await renderUser(<MCPPage />)
    await screen.findByRole('button', { name: /^Revoke(?: access)? Codex$/ })
    act(() => { adminSupportContext.value = { userId: 99, actorId: 1 } })
    await waitFor(() => expect(screen.getByRole('button', { name: /^Revoke(?: access)? Codex$/ })).toBeDisabled())
    expect(mocks.revoke).not.toHaveBeenCalled()
  })

  it('late connection response after unmount cannot render an endpoint', async () => {
    const pending = deferred<{ resource: string }>(); mocks.config.mockReturnValue(pending.promise)
    const view = await renderUser(<MCPPage />)
    view.unmount(); pending.resolve({ resource: 'https://late.example.com' })
    await Promise.resolve()
    expect(screen.queryByDisplayValue('https://late.example.com')).not.toBeInTheDocument()
  })
})

// The URL and grant list load independently. Each section can retry only
// its own failure. Revocation needs confirmation, blocks repeated actions,
// updates only the selected row, and cannot publish after leaving.
describe('MCP OAuth connections', () => {
  it('shows OAuth instructions and only copies the server URL, without static credential creation', async () => {
    mocks.grants.mockResolvedValue([])
    const user = userEvent.setup()
    const view = await renderUser(<MCPPage />)
    const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
    expect(await screen.findByText(/No authorized applications/)).toBeVisible()
    expect(screen.getByText(/Choose Connect or Sign in/)).toBeVisible()
    expect(screen.getByLabelText('Server URL')).toHaveValue('https://mcp.example.com')
    expect(view.container.querySelector('form, textarea, [data-testid="create-token"]')).toBeNull()
    expect(view.container.innerHTML).not.toMatch(/Bearer|mcp-new-token|mcp-secret/)
    await user.click(screen.getByTestId('copy-endpoint'))
    expect(copy).toHaveBeenCalledExactlyOnceWith('https://mcp.example.com')
    expect(mocks.grants).toHaveBeenCalledOnce()
    expect(mocks.config).toHaveBeenCalledOnce()
  })

  it('does not guess the resource when server configuration fails and keeps grants usable', async () => {
    mocks.config.mockRejectedValueOnce(new Error('URL unavailable'))
    await renderUser(<MCPPage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('URL unavailable')
    expect(screen.getByLabelText('Server URL')).toHaveValue('')
    expect(screen.getByTestId('copy-endpoint')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Revoke access Codex' })).toBeEnabled()
    await userEvent.click(screen.getByTestId('retry-connection'))
    expect(await screen.findByDisplayValue('https://mcp.example.com')).toBeVisible()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByTestId('copy-endpoint')).toBeEnabled()
    expect(mocks.grants).toHaveBeenCalledOnce()
  })

  it('disables URL copying while configuration is loading independently from grants', async () => {
    const pending = deferred<{ resource: string }>()
    mocks.config.mockReturnValueOnce(pending.promise)
    mocks.grants.mockResolvedValue([])
    await renderUser(<MCPPage />)
    expect(await screen.findByText(/No authorized applications/)).toBeVisible()
    expect(screen.getByTestId('copy-endpoint')).toBeDisabled()
    expect(screen.getByRole('region', { name: 'Connect your AI assistant' })).toHaveAttribute('aria-busy', 'true')
    pending.resolve({ resource: 'https://configured.example.test/' })
    expect(await screen.findByDisplayValue('https://configured.example.test/')).toBeVisible()
  })

  it('loads authorized applications and shows their permissions', async () => {
    mocks.grants.mockResolvedValue([grant, { ...grant, id: 'g2', client_name: 'Portal', scope: 'admin', read_only: false }])
    await renderUser(<MCPPage />)
    const first = (await screen.findByText('Codex')).closest('li')
    expect(first).toHaveTextContent('Read only')
    expect(first).toHaveTextContent('Personal account')
    const second = screen.getByText('Portal').closest('li')
    expect(second).toHaveTextContent('Platform management')
    expect(second).toHaveTextContent('Allow changes')
  })

  it('keeps loading failures visible and can refresh', async () => {
    mocks.grants.mockRejectedValueOnce(new Error('Unavailable'))
    await renderUser(<MCPPage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Unavailable')
    await userEvent.click(screen.getByTestId('refresh-grants'))
    expect(await screen.findByText('Codex')).toBeVisible()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(mocks.config).toHaveBeenCalledOnce()
  })

  it('revokes only after confirmation and updates the application state', async () => {
    const success = vi.spyOn(useAppStore.getState(), 'showSuccess')
    const pending = deferred<void>()
    mocks.revoke.mockReturnValueOnce(pending.promise)
    const user = userEvent.setup()
    await renderUser(<MCPPage />)
    await user.click(await screen.findByRole('button', { name: 'Revoke access Codex' }))
    expect(mocks.revoke).not.toHaveBeenCalled()
    await user.dblClick(screen.getByTestId('confirm-revoke'))
    expect(screen.getByTestId('refresh-grants')).toBeDisabled()
    expect(screen.getByTestId('confirm-revoke')).toBeDisabled()
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog')).toBeVisible()
    expect(mocks.revoke).toHaveBeenCalledExactlyOnceWith('grant-1')
    pending.resolve()
    expect(await screen.findByText('Revoked')).toBeVisible()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Revoke access Codex' })).toBeNull()
    expect(success).toHaveBeenCalledWith('Application access revoked')
    expect(mocks.grants).toHaveBeenCalledOnce()
    expect(mocks.config).toHaveBeenCalledOnce()
  })

  it('keeps the revoke dialog and grant active when revocation fails', async () => {
    mocks.revoke.mockRejectedValueOnce(new Error('Try again later'))
    const user = userEvent.setup()
    await renderUser(<MCPPage />)
    await user.click(await screen.findByRole('button', { name: 'Revoke access Codex' }))
    await user.click(screen.getByTestId('confirm-revoke'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again later')
    expect(screen.getByText('Active')).toBeInTheDocument()
    expect(screen.getByTestId('confirm-revoke')).toBeEnabled()
  })

  it('shows invalidated and expired grants as inactive while allowing revocation', async () => {
    mocks.grants.mockResolvedValue([{ ...grant, invalidated: true }, { ...grant, id: 'g2', expires_at: '2000-01-01' }])
    await renderUser(<MCPPage />)
    expect(await screen.findByText(/^Invalidated/)).toBeVisible()
    expect(screen.getByText('Expired')).toBeVisible()
    expect(screen.getAllByRole('button', { name: 'Revoke access Codex' })).toHaveLength(2)
    expect(screen.queryByText('Active')).toBeNull()
  })

  it('does not announce success after leaving the page during a revoke', async () => {
    const success = vi.spyOn(useAppStore.getState(), 'showSuccess')
    const pending = deferred<void>()
    mocks.revoke.mockReturnValueOnce(pending.promise)
    const user = userEvent.setup()
    const view = await renderUser(<MCPPage />)
    await user.click(await screen.findByRole('button', { name: 'Revoke access Codex' }))
    await user.click(screen.getByTestId('confirm-revoke'))
    view.unmount()
    await act(async () => pending.resolve())
    expect(success).not.toHaveBeenCalled()
  })
})
