import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PluginsPage from '../PluginsPage'
import { renderWithQuery } from '../testUtils'

const api = vi.hoisted(() => ({
  list: vi.fn(), upload: vi.fn(), enable: vi.fn(), disable: vi.fn(), remove: vi.fn(),
  getConfig: vi.fn(), saveConfig: vi.fn(), test: vi.fn(), status: vi.fn(), createUISession: vi.fn(),
  all: vi.fn(), toast: vi.fn(),
}))
vi.mock('../api', async importOriginal => ({ ...(await importOriginal<typeof import('../api')>()), pluginsAPI: api, groupsAPI: { all: api.all } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, values?: unknown) => values && typeof values === 'object' && Object.keys(values as object).length ? `${key}:${JSON.stringify(values)}` : key }) }))
vi.mock('../stepUp', async importOriginal => ({ ...(await importOriginal<typeof import('../stepUp')>()), useStepUp: () => ({ run: <T,>(action: () => Promise<T>) => action(), dialog: null }) }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: typeof api.toast }) => unknown) => selector({ showToast: api.toast }), { getState: () => ({ showToast: api.toast }) }) }))

const click = async (el: Element) => { await act(async () => { fireEvent.click(el) }) }
const change = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }) }) }
const plugin = (over: Record<string, unknown> = {}) => ({
  id: 7, plugin_key: 'local.test', name: 'Transport', version: '1.0.0', manifest: { capabilities: [] },
  signature_status: 'trusted', state: 'disabled', bindings: [], runtime_healthy: true,
  compatibility: { compatible: true, tested: true, status: 'compatible', message: 'ok', current_sub2api_version: '1', required_sub2api_version: '1', recommended_sub2api_version: '1' },
  ...over,
})
const rolePlugin = () => plugin({
  id: 9, plugin_key: 'local.coding-assistant', name: 'Role plugin', state: 'enabled',
  manifest: { capabilities: [
    { id: 'request.instructions.prepend.v1', platform: 'openai', account_type: 'oauth' },
    { id: 'request.instructions.prepend.v1', platform: 'openai', account_type: 'api_key' },
  ] },
  bindings: [{ id: 1, capability: 'request.instructions.prepend.v1', platform: 'openai', account_type: 'oauth', enabled: true, rollout_percent: 80 }],
})
const session = { url: '/plugin-ui', bridge_token: 'bridge-token', ui_bridge_version: 1, expires_at: '' }

beforeEach(() => {
  vi.clearAllMocks()
  api.list.mockResolvedValue([plugin()])
  api.all.mockResolvedValue([{ id: 1, name: 'Primary group' }, { id: 2, name: 'Second group' }])
  api.upload.mockResolvedValue(plugin())
  api.enable.mockResolvedValue(plugin())
  api.disable.mockResolvedValue(plugin())
  api.remove.mockResolvedValue({})
  api.test.mockResolvedValue({ success: true, message: 'test ok' })
  api.getConfig.mockResolvedValue({})
  api.saveConfig.mockResolvedValue({})
  api.createUISession.mockResolvedValue(session)
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('PluginsPage upload and lifecycle', () => {
  it('validates upload extension, uploads a valid plugin archive and refreshes', async () => {
    const { container } = renderWithQuery(<PluginsPage />)
    await screen.findByText('Transport')
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!
    const bad = new File(['x'], 'bad.zip', { type: 'application/zip' })
    await act(async () => { fireEvent.change(input, { target: { files: [bad] } }) })
    expect(api.toast).toHaveBeenCalledWith('error', 'admin.plugins.fileRequired')
    expect(api.upload).not.toHaveBeenCalled()
    const good = new File(['x'], 'plugin.s2plugin', { type: 'application/zip' })
    await act(async () => { fireEvent.change(input, { target: { files: [good] } }) })
    await waitFor(() => expect(api.upload).toHaveBeenCalledWith(good))
    expect(api.toast).toHaveBeenCalledWith('success', 'admin.plugins.uploadSuccess')
    await waitFor(() => expect(api.list.mock.calls.length).toBeGreaterThan(1))
  })

  it('disables incompatible or starting plugins and enables with the current rollout', async () => {
    api.list.mockResolvedValue([
      plugin({ id: 1, name: 'Incompatible', compatibility: { ...plugin().compatibility, compatible: false, status: 'incompatible' } }),
      plugin({ id: 2, name: 'Starting', state: 'starting' }),
      plugin({ id: 3, name: 'Ready' }),
    ])
    renderWithQuery(<PluginsPage />)
    await screen.findByText('Ready')
    const enableButtons = screen.getAllByRole('button', { name: 'admin.plugins.enable' })
    expect(enableButtons[0]).toBeDisabled()
    expect(enableButtons[1]).toBeDisabled()
    const range = document.querySelectorAll<HTMLInputElement>('input[type="range"]')[2]!
    await change(range, '35')
    await click(enableButtons[2]!)
    await waitFor(() => expect(api.enable).toHaveBeenCalledWith(3, 35, false))
  })

  it('tests plugins and reports success, failure results and thrown errors', async () => {
    renderWithQuery(<PluginsPage />)
    await screen.findByText('Transport')
    await click(screen.getByRole('button', { name: 'admin.plugins.test' }))
    await waitFor(() => expect(api.test).toHaveBeenCalledWith(7))
    expect(api.toast).toHaveBeenCalledWith('success', 'test ok')
    api.test.mockResolvedValueOnce({ success: false, message: 'probe failed' })
    await click(screen.getByRole('button', { name: 'admin.plugins.test' }))
    await waitFor(() => expect(api.toast).toHaveBeenCalledWith('error', 'probe failed'))
    api.test.mockRejectedValueOnce(new Error('offline'))
    await click(screen.getByRole('button', { name: 'admin.plugins.test' }))
    await waitFor(() => expect(api.toast).toHaveBeenCalledWith('error', 'offline'))
  })

  it('requires confirmation for disable and uninstall and guards enabled or cancelled actions', async () => {
    api.list.mockResolvedValue([
      plugin({ id: 1, name: 'Enabled plugin', state: 'enabled', bindings: [{ id: 1, capability: 'x', platform: 'openai', account_type: 'api_key', enabled: true, rollout_percent: 50 }] }),
      plugin({ id: 2, name: 'Disabled plugin' }),
    ])
    const confirm = vi.mocked(window.confirm)
    confirm.mockReturnValue(false)
    renderWithQuery(<PluginsPage />)
    await screen.findByText('Disabled plugin')
    expect(screen.getAllByRole('button', { name: 'admin.plugins.uninstall' })[0]).toBeDisabled()
    expect(document.querySelectorAll<HTMLInputElement>('input[type="range"]')[0]).toBeDisabled()
    expect(document.querySelectorAll<HTMLInputElement>('input[type="range"]')[0]).toHaveValue('50')
    await click(screen.getAllByRole('button', { name: 'admin.plugins.disable' })[0]!)
    expect(api.disable).not.toHaveBeenCalled()
    await click(screen.getAllByRole('button', { name: 'admin.plugins.uninstall' })[1]!)
    expect(api.remove).not.toHaveBeenCalled()

    confirm.mockReturnValue(true)
    await click(screen.getAllByRole('button', { name: 'admin.plugins.disable' })[0]!)
    await waitFor(() => expect(api.disable).toHaveBeenCalledWith(1))
    expect(api.toast).toHaveBeenCalledWith('success', 'admin.plugins.disableSuccess')
    await click(screen.getAllByRole('button', { name: 'admin.plugins.uninstall' })[1]!)
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith(2))
    expect(api.toast).toHaveBeenCalledWith('success', 'admin.plugins.uninstallSuccess')

    api.disable.mockRejectedValueOnce(new Error('disable denied'))
    await click(screen.getAllByRole('button', { name: 'admin.plugins.disable' })[0]!)
    await waitFor(() => expect(api.toast).toHaveBeenCalledWith('error', 'disable denied'))
  })

  it('shows runtime details, empty and loading states', async () => {
    api.list.mockResolvedValueOnce([])
    const view = renderWithQuery(<PluginsPage />)
    expect(await screen.findByText('admin.plugins.empty')).toBeInTheDocument()
    view.unmount()
    api.list.mockResolvedValueOnce([plugin({ runtime_healthy: false, runtime_message: 'not ready', last_error: 'boom', signature_status: 'unsigned', description: 'A plugin', author: 'me' })])
    renderWithQuery(<PluginsPage />)
    expect(await screen.findByText('boom')).toBeInTheDocument()
    expect(screen.getByText('admin.plugins.unhealthy')).toBeInTheDocument()
    expect(screen.getByText('admin.plugins.signature: admin.plugins.unsigned')).toBeInTheDocument()
  })
})

describe('PluginsPage request-only role configuration', () => {
  it('loads role config, edits prompts/scopes and saves the configuration', async () => {
    api.list.mockResolvedValue([rolePlugin()])
    api.getConfig.mockResolvedValue({
      name: 'Role', description: 'Expert', prompt: 'Default prompt', group_ids: [1],
      platform_overrides: { openai: 'Platform prompt' },
      account_overrides: [{ platform: 'openai', account_type: 'oauth', text: 'OAuth prompt' }],
    })
    renderWithQuery(<PluginsPage />)
    await screen.findByText('Role plugin')
    await click(screen.getByRole('button', { name: 'admin.plugins.configure' }))
    expect(await screen.findByTestId('plugin-role-name')).toHaveValue('Role')
    expect(screen.getByTestId('plugin-role-expertise')).toHaveValue('Expert')
    expect(screen.getByTestId('plugin-role-prompt')).toHaveValue('Default prompt')
    expect(api.getConfig).toHaveBeenCalledWith(9)
    expect(screen.getByTestId('plugin-role-configured-platforms')).toHaveTextContent('OpenAI')
    expect(screen.getByText('admin.plugins.roleGroupWhitelistHint')).toBeInTheDocument()
    await change(screen.getByTestId('plugin-role-name'), 'New role')
    await change(screen.getByTestId('plugin-role-prompt'), 'New default')
    // Configured platform button selects the platform override.
    await click(screen.getByRole('button', { name: /OpenAI/ }))
    expect(screen.getByTestId('plugin-role-scoped-prompt')).toHaveValue('Platform prompt')
    await change(screen.getByTestId('plugin-role-scoped-prompt'), 'OpenAI prompt')
    // Select the api_key account scope and add an override.
    const selects = screen.getAllByRole('combobox')
    const scopeSelect = selects[selects.length - 1]!
    await click(scopeSelect)
    await click(await screen.findByRole('option', { name: 'admin.plugins.roleAccountTypes.api_key' }))
    expect(screen.getByText('admin.plugins.roleAccountOverride')).toBeInTheDocument()
    await click(screen.getByRole('checkbox'))
    await change(screen.getByTestId('plugin-role-scoped-prompt'), 'API key prompt')
    await click(screen.getByTestId('plugin-request-config-save'))
    await waitFor(() => expect(api.saveConfig).toHaveBeenCalledWith(9, expect.objectContaining({
      name: 'New role', prompt: 'New default',
      platform_overrides: { openai: 'OpenAI prompt' },
      account_overrides: [
        { platform: 'openai', account_type: 'oauth', text: 'OAuth prompt' },
        { platform: 'openai', account_type: 'api_key', text: 'API key prompt' },
      ],
    })))
    expect(api.toast).toHaveBeenCalledWith('success', 'admin.plugins.requestConfigSaved')
    expect(screen.queryByTestId('plugin-role-name')).toBeNull()
  })

  it('shows config load errors with retry and group catalog failures', async () => {
    api.list.mockResolvedValue([rolePlugin()])
    api.getConfig.mockRejectedValueOnce(new Error('config offline')).mockResolvedValueOnce({ name: 'Recovered' })
    renderWithQuery(<PluginsPage />)
    await screen.findByText('Role plugin')
    await click(screen.getByRole('button', { name: 'admin.plugins.configure' }))
    expect(await screen.findByTestId('plugin-request-config-error')).toHaveTextContent('config offline')
    api.all.mockRejectedValueOnce(new Error('groups offline'))
    await click(screen.getByRole('button', { name: 'common.retry' }))
    expect(await screen.findByTestId('plugin-role-name')).toHaveValue('Recovered')
    await waitFor(() => expect(screen.getByText('admin.plugins.roleGroupCatalogError')).toBeInTheDocument())
  })

  it('saves failed configurations with an error toast and keeps the form open', async () => {
    api.list.mockResolvedValue([rolePlugin()])
    api.getConfig.mockResolvedValue({ name: 'Role', prompt: 'Prompt' })
    api.saveConfig.mockRejectedValueOnce(new Error('save denied'))
    renderWithQuery(<PluginsPage />)
    await screen.findByText('Role plugin')
    await click(screen.getByRole('button', { name: 'admin.plugins.configure' }))
    await screen.findByTestId('plugin-role-name')
    await click(screen.getByTestId('plugin-request-config-save'))
    await waitFor(() => expect(api.toast).toHaveBeenCalledWith('error', 'save denied'))
    expect(screen.getByTestId('plugin-role-name')).toBeInTheDocument()
  })

  it('selects a coding assistant group from the searchable list and saves its ID with the prompts', async () => {
    api.list.mockResolvedValue([rolePlugin()])
    api.all.mockResolvedValue([{ id: 7, name: 'Alpha' }, { id: 23, name: 'Beta' }])
    api.getConfig.mockResolvedValue({ prompt: 'Common', platform_overrides: { stepfun: 'StepFun' } })
    renderWithQuery(<PluginsPage />)
    await screen.findByText('Role plugin')
    await click(screen.getByRole('button', { name: 'admin.plugins.configure' }))
    const whitelist = await screen.findByTestId('plugin-role-group-whitelist')
    expect(whitelist).toHaveTextContent('admin.plugins.roleGroupWhitelistEmpty')
    await click(whitelist.querySelector('button')!)
    const panel = await screen.findByRole('dialog', { name: 'admin.plugins.roleSelectGroups' })
    const search = panel.querySelector('input[type="search"]') as HTMLInputElement
    await change(search, 'beta')
    const choices = panel.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
    expect(choices).toHaveLength(1)
    expect(choices[0]!.getAttribute('aria-label')).toBe('Beta')
    await click(choices[0]!)
    expect(whitelist).toHaveTextContent('admin.plugins.roleGroupWhitelistHint')
    await click(screen.getByTestId('plugin-request-config-save'))
    await waitFor(() => expect(api.saveConfig).toHaveBeenCalledWith(9, { prompt: 'Common', platform_overrides: { stepfun: 'StepFun' }, group_ids: [23] }))
  })

  it('loads and clears a saved coding assistant group without deleting the saved prompts', async () => {
    api.list.mockResolvedValue([rolePlugin()])
    api.all.mockResolvedValue([{ id: 7, name: 'Alpha' }])
    api.getConfig.mockResolvedValue({ prompt: 'Common', platform_overrides: { stepfun: 'StepFun' }, group_ids: [7] })
    renderWithQuery(<PluginsPage />)
    await screen.findByText('Role plugin')
    await click(screen.getByRole('button', { name: 'admin.plugins.configure' }))
    const whitelist = await screen.findByTestId('plugin-role-group-whitelist')
    expect(whitelist.querySelector('button')).toHaveTextContent('Alpha')
    await click(whitelist.querySelector('button')!)
    const panel = await screen.findByRole('dialog', { name: 'admin.plugins.roleSelectGroups' })
    const option = panel.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    expect(option.checked).toBe(true)
    await click(option)
    expect(whitelist).toHaveTextContent('admin.plugins.roleGroupWhitelistEmpty')
    await click(screen.getByTestId('plugin-request-config-save'))
    await waitFor(() => expect(api.saveConfig).toHaveBeenCalledWith(9, { prompt: 'Common', platform_overrides: { stepfun: 'StepFun' }, group_ids: [] }))
  })

  it('lets a user remove an explicit empty account override and retain an untouched legacy prompt', async () => {
    api.list.mockResolvedValue([{ ...rolePlugin(), manifest: { capabilities: [
      { id: 'request.instructions.prepend.v1', platform: 'openai', account_type: 'oauth' },
      { id: 'request.instructions.prepend.v1', platform: 'deepseek', account_type: 'oauth' },
      { id: 'request.instructions.prepend.v1', platform: 'deepseek', account_type: 'api_key' },
    ] } }])
    api.getConfig.mockResolvedValue({ default_text: 'Legacy default', account_overrides: [{ platform: 'deepseek', account_type: 'api_key', text: '' }] })
    renderWithQuery(<PluginsPage />)
    await screen.findByText('Role plugin')
    await click(screen.getByRole('button', { name: 'admin.plugins.configure' }))
    const platformSelect = document.querySelector('#plugin-role-platform') as HTMLElement
    await click(platformSelect)
    await click(await screen.findByRole('option', { name: /DeepSeek/i }))
    const scopeSelect = document.querySelector('#plugin-role-scope') as HTMLElement
    await click(scopeSelect)
    await click(await screen.findByRole('option', { name: 'admin.plugins.roleAccountTypes.api_key' }))
    const override = screen.getByRole('checkbox') as HTMLInputElement
    expect(override.checked).toBe(true)
    expect(screen.getByTestId('plugin-role-scoped-prompt')).toHaveValue('')
    await click(override)
    expect(screen.queryByTestId('plugin-role-scoped-prompt')).not.toBeInTheDocument()
    await click(screen.getByTestId('plugin-request-config-save'))
    await waitFor(() => expect(api.saveConfig).toHaveBeenCalledWith(9, { default_text: 'Legacy default', account_overrides: [] }))
  })

  it('handles blocked and cancelled step-up on mutations without reporting success', async () => {
    const { StepUpCancelledError } = await import('../stepUp')
    renderWithQuery(<PluginsPage />)
    await screen.findByText('Transport')
    api.enable.mockRejectedValueOnce({ code: 'STEP_UP_TOTP_NOT_ENABLED' })
    await click(screen.getByText('admin.plugins.enable'))
    await waitFor(() => expect(api.toast).toHaveBeenCalledWith('error', 'stepUp.notEnabled'))
    expect(api.toast).not.toHaveBeenCalledWith('success', 'admin.plugins.enableSuccess')
    api.toast.mockClear()
    api.enable.mockRejectedValueOnce({ code: 'STEP_UP_ADMIN_API_KEY_FORBIDDEN' })
    await click(screen.getByText('admin.plugins.enable'))
    await waitFor(() => expect(api.toast).toHaveBeenCalledWith('error', 'stepUp.adminApiKeyForbidden'))
    api.toast.mockClear()
    api.enable.mockRejectedValueOnce(new StepUpCancelledError())
    await click(screen.getByText('admin.plugins.enable'))
    await waitFor(() => expect(api.enable).toHaveBeenCalledTimes(3))
    expect(api.toast).not.toHaveBeenCalled()
  })
})
