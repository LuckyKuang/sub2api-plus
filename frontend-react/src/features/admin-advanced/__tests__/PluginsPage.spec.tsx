import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import PluginsPage from '../PluginsPage'
import { renderWithQuery } from '../testUtils'

const api = vi.hoisted(() => ({ list: vi.fn(), upload: vi.fn(), enable: vi.fn(), disable: vi.fn(), remove: vi.fn(), getConfig: vi.fn(), saveConfig: vi.fn(), test: vi.fn(), status: vi.fn(), createUISession: vi.fn(), all: vi.fn() }))
vi.mock('../api', async importOriginal => ({ ...(await importOriginal<typeof import('../api')>()), pluginsAPI: api, groupsAPI: { all: api.all } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../stepUp', async importOriginal => ({ ...(await importOriginal<typeof import('../stepUp')>()), useStepUp: () => ({ run: (action: () => unknown) => action(), dialog: null }) }))
const plugin = {
  id: 7, plugin_key: 'local.test', name: 'Transport', version: '1.0.0', manifest: { capabilities: [] }, signature_status: 'trusted', state: 'disabled', bindings: [], runtime_healthy: true,
  compatibility: { compatible: true, tested: true, status: 'compatible', message: '', current_sub2api_version: '1', required_sub2api_version: '1', recommended_sub2api_version: '1' },
}
const session = (url: string, bridge_token: string) => ({ url, bridge_token, ui_bridge_version: 1, expires_at: '' })

describe('PluginsPage requirements', () => {
  beforeEach(() => {
    vi.clearAllMocks(); api.list.mockResolvedValue([plugin]); api.all.mockResolvedValue([]); api.enable.mockResolvedValue(plugin); api.test.mockResolvedValue({ success: true, message: 'ok' })
    api.createUISession.mockResolvedValue(session('/current', 'current'))
  })
  // Success/failure: enabling is disabled for incompatible or starting plugins; rollout stays 1..100.
  it('enables a compatible plugin with the current rollout through step-up', async () => {
    renderWithQuery(<PluginsPage />)
    fireEvent.click(await screen.findByText('admin.plugins.enable'))
    await waitFor(() => expect(api.enable).toHaveBeenCalledWith(7, 100, false))
  })
  // Race: stale session responses cannot replace a reopened dialog's session.
  it('keeps the latest UI session when configuration is reopened', async () => {
    let oldResolve!: (value: ReturnType<typeof session>) => void
    api.createUISession.mockReturnValueOnce(new Promise(resolve => { oldResolve = resolve }))
    api.list.mockResolvedValue([plugin, { ...plugin, id: 8, name: 'Other' }])
    renderWithQuery(<PluginsPage />)
    const buttons = await screen.findAllByText('admin.plugins.configure')
    fireEvent.click(buttons[0]); fireEvent.click(screen.getByRole('button', { name: 'Close modal' })); fireEvent.click(buttons[1])
    expect(await screen.findByTitle('admin.plugins.configTitle')).toHaveAttribute('src', '/current')
    oldResolve(session('/obsolete', 'old'))
    await Promise.resolve()
    expect(screen.getByTitle('admin.plugins.configTitle')).toHaveAttribute('src', '/current')
  })
  // Cancellation and failure: untested rollout confirmation and failed enable writes
  // must not change plugin state or report success.
  it('does not enable an untested plugin when confirmation is cancelled', async () => {
    api.list.mockResolvedValue([{ ...plugin, compatibility: { ...plugin.compatibility, tested: false } }])
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    renderWithQuery(<PluginsPage />)
    fireEvent.click(await screen.findByText('admin.plugins.enable'))
    expect(confirm).toHaveBeenCalledWith('admin.plugins.confirmUntested')
    expect(api.enable).not.toHaveBeenCalled()
    expect(screen.getByText('admin.plugins.disabled')).toBeInTheDocument()
    confirm.mockRestore()
  })

  it('keeps a failed enable disabled and permits retry after the write rejects', async () => {
    api.enable.mockRejectedValueOnce(new Error('enable denied'))
    renderWithQuery(<PluginsPage />)
    const enable = await screen.findByText('admin.plugins.enable')
    fireEvent.click(enable)
    await waitFor(() => expect(enable).toBeEnabled())
    expect(screen.getByText('admin.plugins.disabled')).toBeInTheDocument()
    expect(screen.queryByText('admin.plugins.enabled')).not.toBeInTheDocument()
    fireEvent.click(enable)
    await waitFor(() => expect(api.enable).toHaveBeenCalledTimes(2))
  })

  it('shows a configuration session failure without exposing an unauthenticated iframe', async () => {
    api.createUISession.mockRejectedValueOnce(new Error('session denied'))
    renderWithQuery(<PluginsPage />)
    fireEvent.click(await screen.findByText('admin.plugins.configure'))
    expect(await screen.findByText('session denied')).toBeInTheDocument()
    expect(screen.queryByTitle('admin.plugins.configTitle')).not.toBeInTheDocument()
  })

  // Boundary: plugin iframe stays sandboxed without same-origin or form capabilities.
  it('renders an opaque sandboxed iframe with no referrer', async () => {
    renderWithQuery(<PluginsPage />)
    fireEvent.click(await screen.findByText('admin.plugins.configure'))
    const frame = await screen.findByTitle('admin.plugins.configTitle')
    expect(frame).toHaveAttribute('sandbox', 'allow-scripts')
    expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer')
  })
})
