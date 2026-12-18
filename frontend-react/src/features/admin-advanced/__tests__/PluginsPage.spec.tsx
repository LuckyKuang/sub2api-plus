import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import PluginsPage from '../PluginsPage'
import { useAppStore } from '@/stores/app'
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

  // Boundary: header upload/page guidance stays outside the scrolling plugin cards.
  it('keeps upload and page guidance outside the scrollable plugin cards', async () => {
    renderWithQuery(<PluginsPage />)
    await screen.findByText('Transport')
    const scroll = document.querySelector('[data-test="plugin-list-scroll"]') as HTMLElement
    expect(scroll.querySelector('article')).not.toBeNull()
    expect(scroll.textContent).toContain('Transport')
    expect(scroll.textContent).not.toContain('admin.plugins.uploadHint')
    expect(scroll.querySelector('h2')).toBeNull()
    expect(scroll.querySelector('input[type="file"]')).toBeNull()
    expect(document.querySelector('.card.workspace-fixed')?.textContent).toContain('admin.plugins.uploadHint')
    expect(document.querySelector('.card.workspace-fixed')?.querySelector('input[type="file"]')).not.toBeNull()
  })

  // Cancellation: a pending configuration session is dropped when the dialog closes.
  it('does not restore a session after the configuration dialog closes', async () => {
    let resolveSession!: (value: ReturnType<typeof session>) => void
    api.createUISession.mockReturnValueOnce(new Promise(resolve => { resolveSession = resolve }))
    renderWithQuery(<PluginsPage />)
    fireEvent.click(await screen.findByText('admin.plugins.configure'))
    fireEvent.click(await screen.findByRole('button', { name: 'Close modal' }))
    await act(async () => { resolveSession(session('/closed-session', 'old')); await Promise.resolve() })
    expect(screen.queryByTitle('admin.plugins.configTitle')).not.toBeInTheDocument()
  })

  // Security/bridge: messages from other origins, windows, tokens and invalid or duplicate requests are ignored.
  it('ignores bridge messages from other origins, windows, tokens and unregistered or duplicate requests', async () => {
    api.getConfig.mockResolvedValue({ prompt: 'ok' })
    renderWithQuery(<PluginsPage />)
    fireEvent.click(await screen.findByText('admin.plugins.configure'))
    const iframe = await screen.findByTitle('admin.plugins.configTitle') as HTMLIFrameElement
    const frameWindow = iframe.contentWindow!
    const postMessage = vi.fn()
    Object.defineProperty(frameWindow, 'postMessage', { configurable: true, value: postMessage })
    const send = (data: Record<string, unknown>, overrides: { origin?: string; source?: Window } = {}) => {
      window.dispatchEvent(new MessageEvent('message', { data, origin: overrides.origin ?? 'null', source: overrides.source ?? frameWindow }))
    }
    const base = { source: 'sub2api-plugin-ui', bridge_token: 'current', type: 'config.load', request_id: 'r1' }
    send({ ...base, request_id: 'bad-origin' }, { origin: 'https://evil.test' })
    send({ ...base, request_id: 'bad-source' }, { source: window })
    send({ ...base, bridge_token: 'wrong', request_id: 'bad-token' })
    send({ ...base, request_id: '   ' })
    await act(async () => { await Promise.resolve() })
    expect(api.getConfig).not.toHaveBeenCalled()
    expect(postMessage).not.toHaveBeenCalled()

    let resolveConfig!: (value: unknown) => void
    api.getConfig.mockReturnValueOnce(new Promise(resolve => { resolveConfig = resolve }))
    send(base)
    send(base)
    await act(async () => { await Promise.resolve() })
    expect(api.getConfig).toHaveBeenCalledTimes(1)
    await act(async () => { resolveConfig({ prompt: 'loaded' }); await Promise.resolve() })
    expect(postMessage).toHaveBeenCalledTimes(1)
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({
      source: 'sub2api-plugin-host', bridge_token: 'current', type: 'config.load.result',
      request_id: 'r1', ok: true, config: { prompt: 'loaded' },
    }), '*')
  })

  // Success/failure: bridge config save, test and status validate and respond through the session token.
  it('validates and executes bridge config save, test and status requests', async () => {
    renderWithQuery(<PluginsPage />)
    fireEvent.click(await screen.findByText('admin.plugins.configure'))
    const iframe = await screen.findByTitle('admin.plugins.configTitle') as HTMLIFrameElement
    const frameWindow = iframe.contentWindow!
    const postMessage = vi.fn()
    Object.defineProperty(frameWindow, 'postMessage', { configurable: true, value: postMessage })
    const send = (data: Record<string, unknown>) => {
      window.dispatchEvent(new MessageEvent('message', { data, origin: 'null', source: frameWindow }))
    }
    const base = { source: 'sub2api-plugin-ui', bridge_token: 'current' }
    send({ ...base, type: 'config.save', request_id: 'bad-save', config: [] })
    await waitFor(() => expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({
      type: 'config.save.result', request_id: 'bad-save', ok: false, error: 'admin.plugins.bridgeRejected',
    }), '*'))
    expect(api.saveConfig).not.toHaveBeenCalled()

    postMessage.mockClear()
    api.saveConfig.mockResolvedValueOnce({ saved: true })
    send({ ...base, type: 'config.save', request_id: 'save-1', config: { prompt: 'new' } })
    await waitFor(() => expect(api.saveConfig).toHaveBeenCalledWith(7, { prompt: 'new' }))
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'config.save.result', request_id: 'save-1', ok: true, config: { saved: true },
    }), '*')

    postMessage.mockClear()
    api.test.mockResolvedValueOnce({ success: false, message: 'probe rejected' })
    send({ ...base, type: 'config.test', request_id: 'test-1' })
    await waitFor(() => expect(api.test).toHaveBeenCalledWith(7))
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'config.test.result', request_id: 'test-1', ok: false }), '*')

    postMessage.mockClear()
    api.test.mockResolvedValueOnce({ success: true, message: '' })
    send({ ...base, type: 'config.test', request_id: 'test-2' })
    await waitFor(() => expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'config.test.result', request_id: 'test-2', ok: true }), '*'))

    postMessage.mockClear()
    api.status.mockResolvedValueOnce({ healthy: false, message: 'degraded' })
    send({ ...base, type: 'plugin.status', request_id: 'status-1' })
    await waitFor(() => expect(api.status).toHaveBeenCalledWith(7))
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'plugin.status.result', request_id: 'status-1', ok: true, result: { healthy: false, message: 'degraded' },
    }), '*')
  })

  // Boundary: ready, resize and notification messages apply within their bounds.
  it('applies ready, resize and notification bridge messages within bounds', async () => {
    renderWithQuery(<PluginsPage />)
    fireEvent.click(await screen.findByText('admin.plugins.configure'))
    const iframe = await screen.findByTitle('admin.plugins.configTitle') as HTMLIFrameElement
    const frameWindow = iframe.contentWindow!
    const send = (data: Record<string, unknown>) => {
      window.dispatchEvent(new MessageEvent('message', {
        data: { source: 'sub2api-plugin-ui', bridge_token: 'current', ...data },
        origin: 'null',
        source: frameWindow,
      }))
    }
    const wrapper = () => iframe.closest('.relative') as HTMLElement
    expect(wrapper().style.height).toBe('640px')
    await act(async () => { send({ type: 'sub2api.plugin.ready' }) })
    await waitFor(() => expect(screen.queryByText('admin.plugins.loadingUI')).not.toBeInTheDocument())
    await act(async () => { send({ type: 'ui.resize', height: 200 }) })
    expect(wrapper().style.height).toBe('520px')
    await act(async () => { send({ type: 'ui.resize', height: 9000 }) })
    expect(wrapper().style.height).toBe('960px')
    await act(async () => { send({ type: 'ui.resize', height: 'not-a-number' }) })
    expect(wrapper().style.height).toBe('960px')
    await act(async () => { send({ type: 'ui.resize', height: 720.4 }) })
    expect(wrapper().style.height).toBe('720px')
    const toasts = useAppStore.getState().toasts
    useAppStore.getState().clearAllToasts()
    await act(async () => { send({ type: 'ui.notify', level: 'error', message: 'x'.repeat(600) }) })
    expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'error', message: 'x'.repeat(500) })
    await act(async () => { send({ type: 'ui.notify', level: 'success', message: 'done' }) })
    expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'success', message: 'done' })
    await act(async () => { send({ type: 'ui.notify', level: 'info', message: 'hello' }) })
    expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'info', message: 'hello' })
    useAppStore.getState().clearAllToasts()
    await act(async () => { send({ type: 'ui.notify', level: 'info', message: '' }) })
    expect(useAppStore.getState().toasts).toHaveLength(0)
    expect(toasts).toBeDefined()
  })
})
