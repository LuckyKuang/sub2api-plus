import { useAppStore } from '@/stores/app'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SettingsPageView, useSettingsPageController } from '../SettingsPage'
import { renderWithQuery } from '../testUtils'
import { StepUpCancelledError } from '@/lib/stepUp'
import i18next from 'i18next'
import enCommon from '@/i18n/locales/en/common'
import zhCommon from '@/i18n/locales/zh/common'
import enSettings from '@/i18n/locales/en/admin/settings'
import zhSettings from '@/i18n/locales/zh/admin/settings'

const api = vi.hoisted(() => ({ identity: vi.fn(), updateIdentity: vi.fn(), get: vi.fn(), update: vi.fn(), checkUpdates: vi.fn(), rollbackVersions: vi.fn(), list: vi.fn(), getS3: vi.fn(), getSchedule: vi.fn(), updateS3: vi.fn(), updateSchedule: vi.fn(), templates: vi.fn(), updateTemplate: vi.fn(), errorCatalog: vi.fn(), patchErrors: vi.fn(), panel: vi.fn(), updatePanel: vi.fn(), ollama: vi.fn(), updateOllama: vi.fn(), webGet: vi.fn(), webUpdate: vi.fn(), webTest: vi.fn(), webReset: vi.fn(), providers: vi.fn(), createProvider: vi.fn(), updateProvider: vi.fn(), deleteProvider: vi.fn(), affiliateUsers: vi.fn(), affiliateLookup: vi.fn(), affiliateUpdate: vi.fn(), affiliateClear: vi.fn(), affiliateBatch: vi.fn(), groups: vi.fn(), adminKey: vi.fn(), regenerateKey: vi.fn(), deleteKey: vi.fn(), smtpTest: vi.fn(), sendTestEmail: vi.fn(), overloadGet: vi.fn(), overloadUpdate: vi.fn(), rl429Get: vi.fn(), rl429Update: vi.fn(), streamGet: vi.fn(), streamUpdate: vi.fn(), rectifierGet: vi.fn(), rectifierUpdate: vi.fn(), betaGet: vi.fn(), betaUpdate: vi.fn() }))
const setups = vi.hoisted(() => [] as Record<string, any>[])
vi.mock('@/api/admin/settings', async original => ({ ...await original<typeof import('@/api/admin/settings')>(), getCodexErrorMessages: api.errorCatalog, patchCodexErrorMessages: api.patchErrors }))
vi.mock('@/api/admin/outboundIdentity', async original => ({
  ...await original<typeof import('@/api/admin/outboundIdentity')>(),
  getOutboundIdentity: api.identity, updateOutboundIdentity: api.updateIdentity,
}))
vi.mock('@/api/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/api/client')>()), apiClient: { get: vi.fn(async (url: string) => ({ data: url.endsWith('admin-api-keys') ? { items: [], permissions: [] } : { background_url: '', light_mask: 30, dark_mask: 48, accent_color: '#14B8A6', card_transparency: 0 } })), put: vi.fn(async () => ({ data: {} })) } }))
vi.mock('@/api', async importOriginal => {
  const actual = await importOriginal<typeof import('@/api')>()
  return { ...actual, adminAPI: { ...actual.adminAPI,
    settings: { ...actual.adminAPI.settings,
      getSettings: api.get, updateSettings: api.update,
      getWebSearchEmulationConfig: api.webGet, updateWebSearchEmulationConfig: api.webUpdate,
      testWebSearchEmulation: api.webTest, resetWebSearchUsage: api.webReset,
      getPanelRateLimitSettings: api.panel, updatePanelRateLimitSettings: api.updatePanel,
      getAdminApiKey: api.adminKey, regenerateAdminApiKey: api.regenerateKey, deleteAdminApiKey: api.deleteKey,
      testSmtpConnection: api.smtpTest, sendTestEmail: api.sendTestEmail,
      getOverloadCooldownSettings: api.overloadGet, updateOverloadCooldownSettings: api.overloadUpdate,
      getRateLimit429CooldownSettings: api.rl429Get, updateRateLimit429CooldownSettings: api.rl429Update,
      getStreamTimeoutSettings: api.streamGet, updateStreamTimeoutSettings: api.streamUpdate,
      getRectifierSettings: api.rectifierGet, updateRectifierSettings: api.rectifierUpdate,
      getBetaPolicySettings: api.betaGet, updateBetaPolicySettings: api.betaUpdate,
      getEmailTemplates: api.templates,
      getEmailTemplate: vi.fn().mockResolvedValue({ subject: 'Verify', html: '<p>Code</p>', placeholders: ['verification_code'] }),
      previewEmailTemplate: vi.fn().mockResolvedValue({ subject: 'Preview', html: '<p>Preview</p>' }),
      updateEmailTemplate: api.updateTemplate,
      restoreOfficialEmailTemplate: vi.fn(),
    },
    groups: { ...actual.adminAPI.groups, getAll: api.groups },
    accounts: { ...actual.adminAPI.accounts, getOllamaCloudUsageSettings: api.ollama, updateOllamaCloudUsageSettings: api.updateOllama },
    proxies: { ...actual.adminAPI.proxies, list: vi.fn().mockResolvedValue({ items: [] }) },
    payment: { ...actual.adminAPI.payment, getProviders: api.providers, createProvider: api.createProvider, updateProvider: api.updateProvider, deleteProvider: api.deleteProvider },
  } }
})
vi.mock('@/api/admin/affiliates', async importOriginal => {
  const actual = await importOriginal<typeof import('@/api/admin/affiliates')>()
  const affiliatesAPI = {
    ...actual.affiliatesAPI,
    listUsers: api.affiliateUsers,
    lookupUsers: api.affiliateLookup,
    updateUserSettings: api.affiliateUpdate,
    clearUserSettings: api.affiliateClear,
    batchSetRate: api.affiliateBatch,
  }
  return { ...actual, affiliatesAPI, default: affiliatesAPI }
})
vi.mock('@/api/admin/adminAccessKeys', async importOriginal => ({ ...(await importOriginal<typeof import('@/api/admin/adminAccessKeys')>()), list: vi.fn().mockResolvedValue({ items: [], permissions: [] }), create: vi.fn().mockResolvedValue({ key: 'once', item: { id: 'key-1' } }) }))
vi.mock('@/api/admin/groups', async importOriginal => ({ ...(await importOriginal<typeof import('@/api/admin/groups')>()), getAllIncludingInactive: api.groups }))
vi.mock('@/api/admin/codexCliRuntime', () => ({ getCodexCLIRuntime: vi.fn().mockResolvedValue({ target_version: '0.180.0', installed_version: '', path: '', source: '', source_verified: false, platform: 'linux-arm64', installed: false, version_match: false, can_install: true, execution_available: false, bridge_enabled: false, unavailable_code: 'not_installed' }), installCodexCLI: vi.fn(), updateCodexCLIBridge: vi.fn() }))
vi.mock('@/api/imageTasks', () => ({ getImageTaskSettings: vi.fn().mockResolvedValue({ ordinary_enabled: true, batch_enabled: false, storage_secret_configured: false, storage: { reuse_backup_s3: false, prefix: 'images/' } }), updateImageTaskSettings: vi.fn(), testImageTaskStorage: vi.fn(), getImageTaskModes: vi.fn().mockResolvedValue({ ordinary: { can_view: true, can_submit: true }, batch: { can_view: true, can_submit: true } }) }))
vi.mock('@/api/admin/backup', () => {
  const backupAPI = {
    listBackups: api.list, getS3Config: api.getS3, getSchedule: api.getSchedule,
    updateS3Config: api.updateS3, updateSchedule: api.updateSchedule,
  }
  return { backupAPI, default: backupAPI }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: 'en' }, t: (key: string) => key }) }))
vi.mock('../stepUp', async importOriginal => ({ ...(await importOriginal<typeof import('../stepUp')>()), useStepUp: () => ({ run: (action: () => unknown) => action(), dialog: null }) }))
vi.mock('@/lib/stepUp', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/stepUp')>()), useStepUp: () => ({ run: (action: () => unknown) => action(), dialog: null }) }))
vi.mock('@/components/auth/TotpStepUpDialog', () => ({ default: () => null }))

describe('admin SettingsView payment visible method controls', { timeout: 30_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks()
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true })
  useAppStore.getState().clearAllToasts()
    api.get.mockResolvedValue({ site_name: 'Sub2API', future_field: { retained: true }, smtp_host: 'mail.example.test', gateway_ingress_timeouts: [] })
    api.webGet.mockResolvedValue({ enabled: true, providers: [] })
    api.webUpdate.mockResolvedValue({ enabled: true, providers: [] })
    api.webTest.mockResolvedValue({ provider: 'brave', results: [] })
    api.webReset.mockResolvedValue({ message: 'reset' })
    api.update.mockImplementation(async payload => payload)
    const identity = { settings: { profiles: {}, defaults: {} }, effective: [], account_policies: [], declarations: [], presets: [] }
    api.identity.mockResolvedValue(identity)
    api.updateIdentity.mockImplementation(async settings => ({ ...identity, settings }))
    api.checkUpdates.mockResolvedValue({ current_version: '1', latest_version: '1', has_update: false, build_type: 'source' })
    api.rollbackVersions.mockResolvedValue({ versions: [] })
    api.getS3.mockResolvedValue({ endpoint: '', region: 'auto', bucket: '', access_key_id: '', prefix: 'backups/', append_date_path: true, force_path_style: false })
    api.getSchedule.mockResolvedValue({ enabled: false, cron_expr: '0 2 * * *', retain_days: 14, retain_count: 10 })
    api.list.mockResolvedValue({ items: [] })
    api.templates.mockRejectedValue(new Error('missing templates'))
    api.updateTemplate.mockImplementation(async (_event, _locale, value) => value)
    api.errorCatalog.mockResolvedValue({ revision: 'r1', custom_enabled: false, items: [
      { key: 'rate_limit_exceeded', group: 'service', public_code: 'rate_limit_exceeded', default_message: 'Rate limited', custom_message: null, effective_message: 'Rate limited', auto_switch_allowed: true, auto_switch: false },
      { key: 'output_length_limit', group: 'media', public_code: null, default_message: 'Output limit', custom_message: null, effective_message: 'Output limit', auto_switch_allowed: false, auto_switch: false },
    ] })
    api.patchErrors.mockImplementation(async payload => ({ ...await api.errorCatalog(), ...payload }))
    api.panel.mockResolvedValue({ enabled: true, user_rpm: 240, heavy_rpm: 60, exempt_admin: true, public_ip_rpm: 300 })
    api.updatePanel.mockImplementation(async payload => payload)
    api.ollama.mockResolvedValue({ enabled: false, interval_minutes: 60, debounce_minutes: 1 })
    api.updateOllama.mockImplementation(async payload => payload)
    api.providers.mockResolvedValue({ data: [] })
    api.affiliateUsers.mockResolvedValue({ items: [], total: 0 })
    api.groups.mockResolvedValue([])
    api.adminKey.mockResolvedValue({ exists: false, masked_key: '' })
    api.regenerateKey.mockResolvedValue({ key: 'generated-admin-key-123456' })
    api.deleteKey.mockResolvedValue({ message: 'deleted' })
    api.smtpTest.mockResolvedValue({ message: 'smtp ok' })
    api.sendTestEmail.mockResolvedValue({ message: 'sent ok' })
    api.overloadGet.mockResolvedValue({ enabled: true, cooldown_minutes: 10 })
    api.overloadUpdate.mockImplementation(async payload => payload)
    api.rl429Get.mockResolvedValue({ enabled: true, cooldown_seconds: 5 })
    api.rl429Update.mockImplementation(async payload => payload)
    api.streamGet.mockResolvedValue({ enabled: true, action: 'temp_unsched', temp_unsched_minutes: 5, threshold_count: 3, threshold_window_minutes: 10 })
    api.streamUpdate.mockImplementation(async payload => payload)
    api.rectifierGet.mockResolvedValue({ enabled: true, thinking_signature_enabled: true, thinking_budget_enabled: true, apikey_signature_enabled: false, apikey_signature_patterns: [] })
    api.rectifierUpdate.mockImplementation(async payload => payload)
    api.betaGet.mockResolvedValue({ rules: [] })
    api.betaUpdate.mockImplementation(async payload => payload)
  })
  afterEach(() => useAppStore.getState().clearAllToasts())
  // Round-trip unknown fields and other tabs. Unchanged gateway rules must be omitted to avoid replacing a concurrent edit.
  // A broken template list cannot initialize a template, but the global draft
  // must remain usable when navigating back. Switching tabs must never save.
  it('handles a missing email template list without losing the site draft', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    fireEvent.change(await screen.findByDisplayValue('Sub2API'), { target: { value: 'Draft site' } })
    fireEvent.click(screen.getByRole('tab', { name: 'admin.settings.tabs.email' }))
    expect(await screen.findByText('admin.settings.emailTemplates.empty')).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: 'admin.settings.tabs.general' }))
    expect(screen.getByDisplayValue('Draft site')).toBeVisible()
    expect(api.update).not.toHaveBeenCalled()
  })
  it('retains unknown fields and fields owned by other tabs when saving', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    const input = await screen.findByLabelText('admin.settings.site.siteName')
    fireEvent.change(input, { target: { value: 'Renamed' } })
    fireEvent.click(screen.getByText('admin.settings.saveSettings'))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ site_name: 'Renamed', future_field: { retained: true }, smtp_host: 'mail.example.test' })))
    expect(api.update.mock.calls[0][0]).not.toHaveProperty('gateway_ingress_timeouts')
  })
  it('only sends a security switch when the operator changed it in this view', async () => {
    api.get.mockResolvedValue({ site_name: 'Sub2API', totp_enabled: false, passkey_enabled: true, session_binding_enabled: false, step_up_enabled: true })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await screen.findByLabelText('admin.settings.site.siteName')
    fireEvent.click(screen.getByText('admin.settings.saveSettings'))
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1))
    const untouched = api.update.mock.calls[0][0]
    for (const key of ['totp_enabled', 'passkey_enabled', 'session_binding_enabled', 'step_up_enabled']) expect(untouched).not.toHaveProperty(key)

    const state = settingsState()
    act(() => { state.updatePath(['form', 'totp_enabled'], true)})
    await act(async () => { await state.saveSettings() })
    const changed = api.update.mock.calls[1][0]
    expect(changed).toMatchObject({ totp_enabled: true })
    for (const key of ['passkey_enabled', 'session_binding_enabled', 'step_up_enabled']) expect(changed).not.toHaveProperty(key)
  })
  // Ownership: structured editors save through the global settings owner and preserve unknown fields.
  it('edits OpenAI Fast policy rules without a raw JSON editor', async () => {
    api.get.mockResolvedValue({ site_name: 'Sub2API', future_field: { retained: true }, openai_fast_policy_settings: { rules: [], future_policy: true } })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('tab', { name: 'admin.settings.tabs.features' }))
    expect(screen.queryByLabelText('openai_fast_policy_settings')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('admin.settings.openaiFastPolicy.addRule'))
    fireEvent.click(screen.getByText('admin.settings.saveSettings'))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ openai_fast_policy_settings: expect.objectContaining({ future_policy: true, rules: [expect.objectContaining({ action: 'filter' })] }) })))
  })
  // Ownership: the backup tab has its own fetch/save surface and must not invoke global settings update.
  it('mounts the backup owner independently of global settings', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('tab', { name: 'admin.settings.tabs.backup' }))
    expect(await screen.findByTestId('backup-page')).toBeInTheDocument()
    await waitFor(() => expect(api.list).toHaveBeenCalled())
    expect(api.update).not.toHaveBeenCalled()
  })
  // The embedded tab loads both backup forms and preserves unsaved changes
  // when switching tabs. Zero retention must reach only the schedule API.
  // A failed schedule save keeps its draft. Neither operation saves the site.
  it('keeps storage and schedule drafts independent across settings tabs and failed saves', async () => {
    api.updateSchedule.mockRejectedValueOnce(new Error('unavailable'))
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    const tab = await screen.findByRole('tab', { name: 'admin.settings.tabs.backup' })
    fireEvent.click(tab)
    const bucket = await screen.findByLabelText('admin.backup.s3.bucket')
    expect(bucket).toBeVisible()
    expect(api.getS3).toHaveBeenCalledOnce()
    expect(api.getSchedule).toHaveBeenCalledOnce()
    fireEvent.change(bucket, { target: { value: 'draft' } })
    fireEvent.change(screen.getByLabelText('admin.backup.schedule.retainDays'), { target: { value: '0' } })
    fireEvent.click(screen.getByRole('tab', { name: 'admin.settings.tabs.general' }))
    expect(bucket).not.toBeVisible()
    fireEvent.click(tab)
    expect(screen.getByLabelText('admin.backup.s3.bucket')).toHaveValue('draft')
    expect(screen.queryByText('admin.settings.saveSettings')).toBeNull()
    fireEvent.click(screen.getByTestId('save-backup-schedule'))
    await waitFor(() => expect(api.updateSchedule).toHaveBeenCalledExactlyOnceWith({
      enabled: false, cron_expr: '0 2 * * *', retain_days: 0, retain_count: 10,
    }))
    await waitFor(() => expect(screen.getByTestId('save-backup-schedule')).toBeEnabled())
    expect(screen.getByLabelText('admin.backup.schedule.retainDays')).toHaveValue(0)
    expect(api.updateS3).not.toHaveBeenCalled()
    expect(api.update).not.toHaveBeenCalled()
  })
  it('saves the retained storage draft without invoking global settings', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    const tab = await screen.findByRole('tab', { name: 'admin.settings.tabs.backup' })
    fireEvent.click(tab)
    const bucket = await screen.findByLabelText('admin.backup.s3.bucket')
    fireEvent.change(bucket, { target: { value: 'draft' } })
    fireEvent.click(screen.getByRole('tab', { name: 'admin.settings.tabs.general' }))
    fireEvent.click(tab)
    expect(screen.getByLabelText('admin.backup.s3.bucket')).toHaveValue('draft')
    fireEvent.click(screen.getByTestId('save-backup-s3'))
    await waitFor(() => expect(api.updateS3).toHaveBeenCalledExactlyOnceWith({
      endpoint: '', region: 'auto', bucket: 'draft', access_key_id: '', secret_access_key: '',
      prefix: 'backups/', append_date_path: true, force_path_style: false,
    }))
    expect(api.update).not.toHaveBeenCalled()
    expect(api.updateSchedule).not.toHaveBeenCalled()
  })
  // Failure: a failed save keeps the draft and surfaces an error rather than resetting fields.
  it('retains the draft after a failed save', async () => {
    api.update.mockRejectedValue(new Error('save failed'))
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    const input = await screen.findByLabelText('admin.settings.site.siteName')
    fireEvent.change(input, { target: { value: 'Draft stays' } })
    fireEvent.click(screen.getByText('admin.settings.saveSettings'))
    await waitFor(() => expect(api.update).toHaveBeenCalled())
    expect(input).toHaveValue('Draft stays')
  })
  // The scroll area must contain the active editor only. Focus wraps across
  // tabs, independent owners hide the global save button, navigation never writes.
  async function tab(key: string) {
    const button = await screen.findByRole('tab', { name: 'admin.settings.tabs.' + key })
    await act(async () => { fireEvent.click(button) })
  }
  function submit() {
    fireEvent.click(screen.getByText('admin.settings.saveSettings'))
  }
  function expandWebProvider() {
    fireEvent.click(screen.getByText('Brave Search').closest('.cursor-pointer') as HTMLElement)
  }
  const error = (message: string) => waitFor(() => expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'error', message }))
  const settingsState = () => setups.filter(state => typeof state.removeRegistrationEmailSuffixWhitelistTag === 'function').at(-1)!
  const Harness = (props: any) => {
    const controller = useSettingsPageController(props)
    setups.push(controller)
    return <SettingsPageView props={props} controller={controller} />
  }
  it('keeps all security and gateway sections in the scroll area while tabs and saving remain outside', async () => {
    const { container } = renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    const first = await screen.findByRole('tab', { name: 'admin.settings.tabs.general' })
    const body = screen.getByRole('tabpanel')
    expect(body).not.toContainElement(first)
    const saveBar = container.querySelector('[data-test="settings-save-bar"]')
    expect(body).not.toContainElement(saveBar)
    expect(saveBar).toHaveTextContent('admin.settings.saveHint')
    expect(saveBar).toHaveTextContent('admin.settings.saveSettings')
    fireEvent.keyDown(first, { key: 'ArrowUp' })
    const last = screen.getByRole('tab', { name: 'admin.settings.tabs.backup' })
    await waitFor(() => expect(last).toHaveFocus())
    fireEvent.click(last)
    expect(screen.queryByText('admin.settings.saveSettings')).toBeNull()
    fireEvent.keyDown(last, { key: 'ArrowDown' })
    await waitFor(() => expect(first).toHaveFocus())
    await tab('security')
    expect(body).toContainElement(await screen.findByRole('region', { name: 'adminAccessKeys.title' }))
    body.scrollTop = 700
    await tab('gateway')
    expect(body.scrollTop).toBe(0)
    expect(body).toContainElement(screen.getByText('admin.settings.gatewayIngressTimeouts.title'))
    expect(body).not.toContainElement(screen.getByText('admin.settings.saveSettings'))
    await tab('identity')
    expect(body).toContainElement(await screen.findByTestId('codex-cli-runtime-settings'))
    expect(api.update).not.toHaveBeenCalled()
  })
  it('allows a failed load to be retried without submitting defaults', async () => {
    api.get.mockRejectedValueOnce(new Error('offline'))
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    expect(await screen.findByRole('alert')).toHaveTextContent('admin.settings.failedToLoad')
    expect(screen.queryByText('admin.settings.saveSettings')).toBeNull()
    fireEvent.click(screen.getByText('common.retry'))
    expect(await screen.findByDisplayValue('Sub2API')).toBeVisible()
    expect(api.update).not.toHaveBeenCalled()
  })

  // General settings: round-trip visible switches, preserve menu identity and
  // unknown metadata when reordering, validate bounds before any write.
  it('submits the compact home page toggle', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    fireEvent.click(await screen.findByTestId('compact-home-toggle'))
    await tab('agreement')
    submit()
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ compact_home_enabled: true })))
  })
  it('loads and saves the open button visibility for each custom menu', async () => {
    const first = { id: 'a', label: 'First', visibility: 'user', url: '/one', sort_order: 0, icon_svg: '', hide_open_button: true, page_slug: 'one' }
    const last = { ...first, id: 'b', label: 'Second', hide_open_button: false, sort_order: 1 }
    api.get.mockResolvedValue({ custom_menu_items: [first, last] })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    const checkboxes = await screen.findAllByTestId('custom-menu-hide-open-button')
    expect(checkboxes[0]).toBeChecked()
    expect(checkboxes[1]).not.toBeChecked()
    fireEvent.click(checkboxes[1])
    fireEvent.click(screen.getByTitle('admin.settings.customMenu.moveUp'))
    submit()
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({
      custom_menu_items: [{ ...last, hide_open_button: true, sort_order: 0 }, { ...first, sort_order: 1 }],
    })))
  })
  it('accepts both page size limits and sorts deduplicated choices before saving', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    fireEvent.change(await screen.findByLabelText('admin.settings.site.tableDefaultPageSize'), { target: { value: '1000' } })
    fireEvent.change(screen.getByLabelText('admin.settings.site.tablePageSizeOptions'), { target: { value: '1000, 20,, 5, 20' } })
    submit()
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ table_default_page_size: 1000, table_page_size_options: [5, 20, 1000] })))
  })
  it.each(['', '4, 5', '10,1001', '10.5,20', '10,a'])('rejects invalid page sizes %s across tabs without overwriting the draft', async value => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    fireEvent.change(await screen.findByLabelText('admin.settings.site.tablePageSizeOptions'), { target: { value } })
    await tab('features')
    submit()
    await error('admin.settings.site.tablePageSizeOptionsFormatError')
    expect(api.update).not.toHaveBeenCalled()
    await tab('general')
    expect(screen.getByLabelText('admin.settings.site.tablePageSizeOptions')).toHaveValue(value)
  })

  // Gateway rules are an atomic replacement. Unchanged rules are omitted,
  // explicitly clearing writes [], invalid rows never reach either API.
  it('replaces ingress timeout rules from the Gateway tab', async () => {
    api.get.mockResolvedValue({ gateway_ingress_timeouts: [{ domain: 'a.demo.com', timeout_seconds: 120 }] })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('gateway')
    fireEvent.change(screen.getByDisplayValue('a.demo.com'), { target: { value: ' b.demo.com ' } })
    submit()
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({
      gateway_ingress_timeouts: [{ domain: 'b.demo.com', timeout_seconds: 120 }],
    })))
    fireEvent.click(await screen.findByRole('button', { name: 'common.remove b.demo.com' }))
    submit()
    await waitFor(() => expect(api.update).toHaveBeenLastCalledWith(expect.objectContaining({ gateway_ingress_timeouts: [] })))
  })
  it.each([[' ', '120'], ['a.demo.com', '0'], ['a.demo.com', '1.5'], ['a.demo.com', '']])('rejects invalid timeout row %s / %s', async (domain, seconds) => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('gateway')
    fireEvent.click(screen.getByText('admin.settings.gatewayIngressTimeouts.add'))
    fireEvent.change(screen.getByPlaceholderText('a.demo.com'), { target: { value: domain } })
    fireEvent.change(screen.getByDisplayValue('120'), { target: { value: seconds } })
    submit()
    await error('admin.settings.gatewayIngressTimeouts.invalid')
    expect(api.update).not.toHaveBeenCalled()
    expect(api.updateIdentity).not.toHaveBeenCalled()
  })

  // Agreement documents retain Markdown and use the same slug for preview
  // and save. An enabled agreement cannot lose its last document.
  it('normalizes document routes, removes empty drafts and saves the checkbox mode', async () => {
    api.get.mockResolvedValue({ login_agreement_enabled: true, login_agreement_documents: [{ id: ' Terms__OF Service ', title: ' Terms ', content_md: '  # Hi  ' }] })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('agreement')
    expect(screen.getByText('/legal/terms-of-service')).toBeVisible()
    expect(screen.getByRole('button', { name: 'common.remove Terms' })).toBeDisabled()
    fireEvent.click(screen.getByText('admin.settings.agreementEditor.checkbox'))
    fireEvent.click(screen.getByText('admin.settings.agreementEditor.add'))
    submit()
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({
      login_agreement_mode: 'checkbox', login_agreement_documents: [{ id: 'terms-of-service', title: 'Terms', content_md: '# Hi' }],
    })))
  })
  it.each([
    ['required', [{ id: 'a', title: '', content_md: '' }]],
    ['emptyTitle', [{ id: 'b', title: ' ', content_md: 'Body' }]],
    ['duplicate', [{ id: 'terms', title: 'A', content_md: '' }, { id: 'TERMS', title: 'B', content_md: '' }]],
  ] as const)('blocks invalid agreement documents with %s before submitting', async (reason, documents) => {
    api.get.mockResolvedValue({ login_agreement_enabled: true, login_agreement_documents: documents })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('agreement')
    submit()
    await error('admin.settings.agreementEditor.' + reason)
    expect(api.update).not.toHaveBeenCalled()
  })

  // Pending identity changes must survive navigation and a rejected save.
  // Never commit the global draft if the identity update failed.
  async function editIdentity() {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('identity')
    const fields = await screen.findAllByLabelText('admin.settings.outboundIdentity.version')
    fireEvent.change(fields[0], { target: { value: '3.9.1' } })
    await tab('gateway')
  }
  it('saves pending identity edits after switching settings tabs', async () => {
    await editIdentity()
    await act(async () => submit())
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'success', message: 'admin.settings.settingsSaved' }))
    expect(api.update).toHaveBeenCalledTimes(1)
    expect(api.updateIdentity).toHaveBeenCalledWith(expect.objectContaining({ profiles: expect.objectContaining({ claude: expect.objectContaining({ version: '3.9.1' }) }) }))
    expect(api.updateIdentity).toHaveBeenCalledBefore(api.update)
  })
  it('keeps pending identity edits after a failed cross-tab save and retries them', async () => {
    api.updateIdentity.mockRejectedValueOnce(new Error('identity save failed'))
    await editIdentity()
    await act(async () => submit())
    await error('identity save failed')
    expect(api.update).not.toHaveBeenCalled()
    expect(useAppStore.getState().toasts.some(toast => toast.type === 'success')).toBe(false)
    await act(async () => submit())
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'success', message: 'admin.settings.settingsSaved' }))
    expect(api.update).toHaveBeenCalledTimes(1)
    expect(api.updateIdentity).toHaveBeenCalledTimes(2)
    expect(api.updateIdentity.mock.calls[1][0].profiles.claude.version).toBe('3.9.1')
  })
  it('does not start a second save while identity persistence is pending', async () => {
    let resolveIdentity!: (value: unknown) => void
    const pendingIdentity = new Promise(resolve => { resolveIdentity = resolve })
    api.updateIdentity.mockReturnValueOnce(pendingIdentity)
    const { container } = renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('identity')
    const fields = await screen.findAllByLabelText('admin.settings.outboundIdentity.version')
    fireEvent.change(fields[0], { target: { value: '3.9.1' } })
    await tab('general')
    const form = container.querySelector('form')!
    fireEvent.submit(form)
    await waitFor(() => expect(api.updateIdentity).toHaveBeenCalledTimes(1))
    fireEvent.submit(form)
    expect(api.updateIdentity).toHaveBeenCalledTimes(1)
    await act(async () => resolveIdentity({ settings: { profiles: { claude: { version: '3.9.1' } }, defaults: {} }, effective: [], account_policies: [], declarations: [], presets: [] }))
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'success', message: 'admin.settings.settingsSaved' }))
    expect(api.update).toHaveBeenCalledTimes(1)
  })
  it('does not rewrite unchanged identity settings after visiting the identity tab', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('identity')
    await screen.findByTestId('outbound-identity-settings')
    await tab('gateway')
    await act(async () => submit())
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'success', message: 'admin.settings.settingsSaved' }))
    expect(api.update).toHaveBeenCalledTimes(1)
    expect(api.updateIdentity).not.toHaveBeenCalled()
  })

  // Success/forbidden side effect: reset sends {}, then the server defaults replace the draft.
  it('resets pricing fallback defaults and renders the server defaults after saving', async () => {
    const defaults = { openai: 'gpt-default' }
    api.get.mockResolvedValue({ pricing_fallback_models: { openai: 'custom', future_platform: 'keep' } })
    api.update.mockResolvedValue({ pricing_fallback_models: defaults })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('gateway')
    fireEvent.click(await screen.findByTestId('pricing-fallback-restore'))
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ pricing_fallback_models: {} })))
    await waitFor(() => expect(screen.queryByTestId('pricing-fallback-defaults-pending')).not.toBeInTheDocument())
  })

  // Boundary/forbidden side effect: an unavailable structured field is omitted, not reset to defaults.
  it('omits unavailable pricing fallback settings on an unrelated save', async () => {
    api.get.mockResolvedValue({ site_name: 'Sub2API', future_field: 1 })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('gateway')
    expect(screen.getByTestId('pricing-fallback-restore')).toBeDisabled()
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledOnce())
    expect(api.update.mock.calls[0][0]).not.toHaveProperty('pricing_fallback_models')
  })

  // Failure: pricing validation errors retain the rejected SKU draft for correction.
  it('retains a rejected pricing fallback draft', async () => {
    api.get.mockResolvedValue({ pricing_fallback_models: { openai: 'custom' } })
    api.update.mockRejectedValueOnce(new Error('Pricing SKU has no system price'))
    const { container } = renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('gateway')
    const select = container.querySelector('#pricing-fallback-model-openai')!
    expect(select).toBeVisible()
    fireEvent.click(select)
    const search = await screen.findByPlaceholderText('admin.settings.pricingFallback.searchPlaceholder')
    fireEvent.change(search, { target: { value: 'unpriced-sku' } })
    fireEvent.click(screen.getByRole('option', { name: 'admin.settings.pricingFallback.useModel "unpriced-sku"' }))
    await act(async () => submit())
    await error('Pricing SKU has no system price')
    expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ pricing_fallback_models: expect.objectContaining({ openai: 'unpriced-sku' }) }))
  })

  // Success/boundary: manual Codex identity remains editable without retired synchronization controls.
  it('saves the manual Codex version without retired synchronization fields', async () => {
    api.get.mockResolvedValue({ openai_codex_client_version: '', openai_codex_client_version_effective: '0.165.0', openai_codex_client_version_synced: '9.9.9', openai_codex_version_auto_sync_enabled: true })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('identity')
    const version = await screen.findByPlaceholderText('admin.settings.gatewayForwarding.openaiCodexClientVersionPlaceholder')
    fireEvent.change(version, { target: { value: '0.177.3' } })
    expect(screen.getByText('admin.settings.gatewayForwarding.openaiCodexVersionEffective')).toBeVisible()
    expect(screen.queryByText('9.9.9')).not.toBeInTheDocument()
    expect(screen.queryByText('admin.settings.gatewayForwarding.openaiCodexVersionAutoSync')).not.toBeInTheDocument()
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ openai_codex_client_version: '0.177.3' })))
    expect(api.update.mock.calls[0][0]).not.toHaveProperty('openai_codex_client_version_synced')
    expect(api.update.mock.calls[0][0]).not.toHaveProperty('openai_codex_version_auto_sync_enabled')
  })

  // Success/failure boundary: WeChat legacy fields map to the mode flags and the secret is cleared after save.
  it('loads, saves, and clears WeChat Connect secrets through the backend contract', async () => {
    api.get.mockResolvedValue({ wechat_connect_enabled: true, wechat_connect_app_id: 'wx-old', wechat_connect_open_enabled: false, wechat_connect_mp_enabled: true, wechat_connect_mp_app_id: 'wx-mp', wechat_connect_mp_app_secret_configured: true, wechat_connect_redirect_url: 'https://old/callback', wechat_connect_frontend_redirect_url: '/auth/wechat/callback' })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('security')
    expect(await screen.findByTestId('wechat-connect-mp-app-id')).toHaveValue('wx-mp')
    expect(screen.getByTestId('wechat-connect-mp-enabled')).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('wechat-connect-open-enabled')).toHaveAttribute('aria-checked', 'false')
    expect(screen.queryByTestId('wechat-connect-scopes')).not.toBeInTheDocument()
    expect(screen.getByTestId('wechat-connect-mp-app-secret')).toHaveAttribute('placeholder', expect.stringContaining('密钥已配置'))
    fireEvent.change(screen.getByTestId('wechat-connect-mp-app-id'), { target: { value: 'wx-updated' } })
    fireEvent.change(screen.getByTestId('wechat-connect-mp-app-secret'), { target: { value: 'new-secret' } })
    fireEvent.click(screen.getByTestId('wechat-connect-open-enabled'))
    fireEvent.change(screen.getByTestId('wechat-connect-redirect-url'), { target: { value: 'https://new/callback' } })
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ wechat_connect_enabled: true, wechat_connect_app_id: 'wx-updated', wechat_connect_open_enabled: true, wechat_connect_mp_enabled: true, wechat_connect_mp_app_id: 'wx-updated', wechat_connect_mp_app_secret: 'new-secret', wechat_connect_redirect_url: 'https://new/callback', wechat_connect_frontend_redirect_url: '/auth/wechat/callback' })))
    expect(screen.getByTestId('wechat-connect-mp-app-secret')).toHaveValue('')
    expect(screen.getByTestId('wechat-connect-mp-app-secret')).toHaveAttribute('placeholder', expect.stringContaining('密钥已配置'))
  })

  // Draft isolation: email owner survives tab switches; its Save never invokes global settings.
  it('keeps an email template draft across tabs without a global save', async () => {
    api.templates.mockResolvedValue({ events: [{ value: 'auth.verify_code' }], locales: ['en'], placeholders: ['verification_code'] })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    fireEvent.change(await screen.findByDisplayValue('Sub2API'), { target: { value: 'Site draft' } })
    await tab('email')
    const subject = await screen.findByDisplayValue('Verify')
    fireEvent.change(subject, { target: { value: 'Email draft' } })
    await tab('general')
    expect(screen.getByDisplayValue('Site draft')).toBeVisible()
    await tab('email')
    expect(screen.getByDisplayValue('Email draft')).toBeVisible()
    fireEvent.click(screen.getByText('admin.settings.emailTemplates.save'))
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'success', message: 'admin.settings.emailTemplates.saveSuccess' }))
    expect(api.update).not.toHaveBeenCalled()
    expect(screen.getByDisplayValue('Email draft')).toBeVisible()
  })

  // Owner isolation: access keys are managed on the security tab, never through global settings.
  it('keeps access-key saves independent of global settings', async () => {
    const { container } = renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('security')
    await waitFor(() => expect(screen.getByRole('button', { name: 'adminAccessKeys.create' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'adminAccessKeys.create' }))
    fireEvent.change(container.querySelector('[data-test="name"]')!, { target: { value: 'Scoped key' } })
    fireEvent.click(container.querySelector('[data-test="save"]')!)
    await waitFor(() => expect(screen.getByText('adminAccessKeys.saved')).toBeVisible())
    expect(api.update).not.toHaveBeenCalled()
    expect(api.updateIdentity).not.toHaveBeenCalled()
  })

  // Owner isolation: image task persistence never invokes global settings; its local save button owns the tab.
  it('keeps image-task saves independent of global settings', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('imageTasks')
    const toggle = await screen.findByTestId('image-task-ordinary-toggle')
    fireEvent.click(toggle)
    expect(screen.queryByText('admin.settings.saveSettings')).not.toBeInTheDocument()
    expect(screen.getByTestId('save-image-task-settings')).toBeVisible()
    expect(api.update).not.toHaveBeenCalled()
  })

  // Success/failure boundary: V1 probe timeouts default to 30/45 and require header <= total.
  it('defaults V1 probe timeouts and saves only a valid pair', async () => {
    api.get.mockResolvedValue({ channel_monitor_enabled: true, channel_monitor_mode: 'v1' })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('features')
    const header = screen.getByLabelText('admin.settings.features.channelMonitor.probeResponseHeaderTimeout')
    const total = screen.getByLabelText('admin.settings.features.channelMonitor.probeTotalTimeout')
    expect(header).toHaveValue(30)
    expect(total).toHaveValue(45)
    fireEvent.change(header, { target: { value: '60' } })
    await act(async () => submit())
    await error('admin.settings.features.channelMonitor.probeTimeoutsError')
    expect(api.update).not.toHaveBeenCalled()
    fireEvent.change(total, { target: { value: '90' } })
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ channel_monitor_probe_response_header_timeout_seconds: 60, channel_monitor_probe_total_timeout_seconds: 90 })))
  })
  it('retains stored V3 probe timeouts and omits them for V2', async () => {
    api.get.mockResolvedValue({ channel_monitor_enabled: true, channel_monitor_mode: 'v3', channel_monitor_v1_enabled: true, channel_monitor_probe_response_header_timeout_seconds: 75, channel_monitor_probe_total_timeout_seconds: 100 })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('features')
    expect(screen.getByLabelText('admin.settings.features.channelMonitor.probeResponseHeaderTimeout')).toHaveValue(75)
    expect(screen.getByLabelText('admin.settings.features.channelMonitor.probeTotalTimeout')).toHaveValue(100)
    fireEvent.click(within(screen.getByTestId('channel-monitor-mode')).getByRole('button', { name: 'admin.settings.features.channelMonitor.modeV2' }))
    expect(screen.queryByLabelText('admin.settings.features.channelMonitor.probeTotalTimeout')).not.toBeInTheDocument()
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledOnce())
    expect(api.update.mock.calls[0][0].channel_monitor_probe_total_timeout_seconds).toBeUndefined()
  })
  it.each(['v1', 'v2', 'v3'])('saves monitor mode %s and refreshes invalidated public settings', async mode => {
    const store = useAppStore.getState()
    const clear = vi.spyOn(store, 'clearPublicSettingsCache')
    const refresh = vi.spyOn(store, 'fetchPublicSettings').mockResolvedValue(undefined)
    api.get.mockResolvedValue({ channel_monitor_enabled: true, channel_monitor_mode: mode })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('features')
    const modes = screen.getByTestId('channel-monitor-mode')
    expect(within(modes).getAllByRole('button')).toHaveLength(3)
    expect(within(modes).getByRole('button', { name: `admin.settings.features.channelMonitor.mode${mode.toUpperCase()}` })).toHaveAttribute('aria-pressed', 'true')
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ channel_monitor_enabled: true, channel_monitor_mode: mode })))
    expect(clear).toHaveBeenCalledOnce()
    expect(refresh).toHaveBeenCalledWith(true)
    expect(clear.mock.invocationCallOrder[0]).toBeLessThan(refresh.mock.invocationCallOrder[0])
    clear.mockRestore(); refresh.mockRestore()
  })
  it('allows an existing V2 monitor configuration to switch to V3', async () => {
    api.get.mockResolvedValue({ channel_monitor_enabled: true, channel_monitor_mode: 'v2' })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('features')
    const modes = screen.getByTestId('channel-monitor-mode')
    expect(within(modes).getByRole('button', { name: 'admin.settings.features.channelMonitor.modeV2' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(within(modes).getByRole('button', { name: 'admin.settings.features.channelMonitor.modeV3' }))
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ channel_monitor_mode: 'v3' })))
  })

  // Success/boundary: transport flags are independent; the disabled dependent preference retains its draft.
  it('saves Codex transport and safety switches independently', async () => {
    api.get.mockResolvedValue({ openai_codex_safety_buffering_suppressed: true })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('identity')
    const http = screen.getByTestId('codex-http-ws')
    expect(screen.getByTestId('codex-safety-buffering-suppressed')).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(http)
    fireEvent.click(screen.getByTestId('codex-upstream-ws'))
    expect(http).toBeDisabled()
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ openai_codex_ws_enabled: false, openai_codex_http_ws_enabled: true, openai_codex_safety_buffering_suppressed: true })))
    fireEvent.click(screen.getByTestId('codex-safety-buffering-suppressed'))
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenLastCalledWith(expect.objectContaining({ openai_codex_safety_buffering_suppressed: false })))
  })

  // Ownership/success: the catalog is dialog-only and persists through its dedicated revisioned API.
  it('opens the error catalog dialog and saves custom mode outside global settings', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('identity')
    const panel = screen.getByTestId('codex-error-messages-panel')
    expect(within(panel).queryByTestId('codex-error-messages-save')).not.toBeInTheDocument()
    expect(within(panel).queryByText('Rate limited')).not.toBeInTheDocument()
    fireEvent.click(within(panel).getByTestId('codex-error-messages-open'))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Rate limited')).toBeVisible()
    fireEvent.click(within(dialog).getByTestId('codex-error-messages-custom-enabled'))
    fireEvent.click(within(dialog).getByTestId('codex-error-messages-save'))
    await waitFor(() => expect(api.patchErrors).toHaveBeenCalledWith({ revision: 'r1', custom_enabled: true, changes: {} }))
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledOnce())
    expect(api.update.mock.calls[0][0]).not.toHaveProperty('openai_error_messages_normalized')
  })
  it('filters and saves per-error auto-switch changes without enabling custom messages', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('identity')
    fireEvent.click(screen.getByTestId('codex-error-messages-open'))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('admin.settings.gatewayForwarding.codexErrorMessages.switchOff')).toBeVisible()
    fireEvent.click((await within(dialog).findAllByRole('button', { name: 'admin.settings.gatewayForwarding.codexErrorMessages.edit' }))[0]!)
    fireEvent.click(within(dialog).getByTestId('codex-auto-switch'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'admin.settings.gatewayForwarding.codexErrorMessages.apply' }))
    fireEvent.click(within(dialog).getByTestId('codex-only-auto-switch'))
    expect(within(dialog).queryByText('Output limit')).not.toBeInTheDocument()
    const save = within(dialog).getByTestId('codex-error-messages-save')
    expect(save).toHaveTextContent('admin.settings.gatewayForwarding.codexErrorMessages.save')
    expect(within(dialog).getByTestId('codex-error-messages-custom-enabled')).not.toBeChecked()
    fireEvent.click(save)
    await waitFor(() => expect(api.patchErrors).toHaveBeenCalledWith({
      revision: 'r1', custom_enabled: false, changes: {}, auto_switch: { rate_limit_exceeded: true },
    }))
  })
  it('discards auto-switch drafts, applies saved snapshots and hides the toggle when switching is not allowed', async () => {
    api.patchErrors.mockImplementationOnce(async payload => {
      const snapshot = await api.errorCatalog()
      return {
        ...snapshot,
        items: snapshot.items.map(item => payload.auto_switch?.[item.key] === undefined
          ? item
          : { ...item, auto_switch: payload.auto_switch[item.key] }),
      }
    })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('identity')
    fireEvent.click(screen.getByTestId('codex-error-messages-open'))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click((await within(dialog).findAllByRole('button', { name: 'admin.settings.gatewayForwarding.codexErrorMessages.edit' }))[0]!)
    fireEvent.click(within(dialog).getByTestId('codex-auto-switch'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'admin.settings.gatewayForwarding.codexErrorMessages.apply' }))
    expect(within(dialog).getByText('admin.settings.gatewayForwarding.codexErrorMessages.switchOn')).toBeVisible()
    fireEvent.click(within(dialog).getByRole('button', { name: 'admin.settings.gatewayForwarding.codexErrorMessages.discard' }))
    expect(within(dialog).getByText('admin.settings.gatewayForwarding.codexErrorMessages.switchOff')).toBeVisible()
    expect(within(dialog).getByTestId('codex-error-messages-save')).toBeDisabled()
    fireEvent.click((await within(dialog).findAllByRole('button', { name: 'admin.settings.gatewayForwarding.codexErrorMessages.edit' }))[0]!)
    fireEvent.click(within(dialog).getByTestId('codex-auto-switch'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'admin.settings.gatewayForwarding.codexErrorMessages.apply' }))
    fireEvent.click(within(dialog).getByTestId('codex-error-messages-save'))
    await waitFor(() => expect(within(dialog).getByText('admin.settings.gatewayForwarding.codexErrorMessages.switchOn')).toBeVisible())
    expect(within(dialog).getByTestId('codex-error-messages-save')).toBeDisabled()
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'admin.settings.gatewayForwarding.codexErrorMessages.edit' })[1]!)
    expect(within(dialog).queryByTestId('codex-auto-switch')).not.toBeInTheDocument()
  })
  it('saves and enables one default-mode error edit in a single revisioned PATCH', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('identity')
    fireEvent.click(screen.getByTestId('codex-error-messages-open'))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click((await within(dialog).findAllByRole('button', { name: 'admin.settings.gatewayForwarding.codexErrorMessages.edit' }))[0]!)
    fireEvent.change(within(dialog).getByTestId('codex-error-messages-editor'), { target: { value: 'Custom limit' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'admin.settings.gatewayForwarding.codexErrorMessages.apply' }))
    const save = within(dialog).getByTestId('codex-error-messages-save')
    expect(save).toHaveTextContent('admin.settings.gatewayForwarding.codexErrorMessages.saveAndEnable')
    fireEvent.click(save)
    await waitFor(() => expect(api.patchErrors).toHaveBeenCalledWith({ revision: 'r1', custom_enabled: true, changes: { rate_limit_exceeded: 'Custom limit' } }))
  })
  it('retains the error draft and offers conflict reload after a 409', async () => {
    api.patchErrors.mockRejectedValueOnce({ status: 409 })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('identity')
    fireEvent.click(screen.getByTestId('codex-error-messages-open'))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click((await within(dialog).findAllByRole('button', { name: 'admin.settings.gatewayForwarding.codexErrorMessages.edit' }))[0]!)
    fireEvent.change(within(dialog).getByTestId('codex-error-messages-editor'), { target: { value: 'Keep draft' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'admin.settings.gatewayForwarding.codexErrorMessages.apply' }))
    fireEvent.click(within(dialog).getByTestId('codex-error-messages-save'))
    expect(await within(dialog).findByTestId('codex-error-messages-conflict')).toBeVisible()
    expect(within(dialog).getByTestId('codex-error-messages-conflict-reload')).toBeVisible()
    expect(within(dialog).getByText('admin.settings.gatewayForwarding.codexErrorMessages.customDraft')).toBeVisible()
    expect(useAppStore.getState().toasts.some(toast => toast.type === 'success')).toBe(false)
  })
  it('counts error editor Unicode code points rather than UTF-16 units', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('identity')
    fireEvent.click(screen.getByTestId('codex-error-messages-open'))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click((await within(dialog).findAllByRole('button', { name: 'admin.settings.gatewayForwarding.codexErrorMessages.edit' }))[0]!)
    const editor = within(dialog).getByTestId('codex-error-messages-editor')
    fireEvent.change(editor, { target: { value: '😀'.repeat(501) } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'admin.settings.gatewayForwarding.codexErrorMessages.apply' }))
    expect(within(dialog).getByText('admin.settings.gatewayForwarding.codexErrorMessages.limitExceeded')).toBeVisible()
    fireEvent.change(editor, { target: { value: '😀'.repeat(500) } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'admin.settings.gatewayForwarding.codexErrorMessages.apply' }))
    expect(within(dialog).getByText('admin.settings.gatewayForwarding.codexErrorMessages.customDraft')).toBeVisible()
  })

  it('links the GitHub OAuth Apps guide to developer settings', async () => {
    api.get.mockResolvedValue({ github_oauth_enabled: true })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('security')
    expect(screen.getByTestId('github-oauth-apps-guide-link')).toHaveAttribute('href', 'https://github.com/settings/developers')
  })
  // Success/boundary: valid RP configuration permits sign-in changes; missing configuration blocks them.
  it.each([true, false])('renders passkey availability and persists sign-in when configured=%s', async configured => {
    api.get.mockResolvedValue({ passkey_configured: configured, passkey_enabled: configured, passkey_rp_id: configured ? 'sub3.nebula-spaces.com' : '', passkey_rp_origins: configured ? ['https://sub3.nebula-spaces.com'] : [] })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('security')
    const section = screen.getByTestId('passkey-settings')
    const toggle = within(section).getByTestId('passkey-toggle')
    if (configured) {
      expect(toggle).toBeEnabled()
      expect(section).toHaveTextContent('sub3.nebula-spaces.com')
      expect(section).toHaveTextContent('https://sub3.nebula-spaces.com')
      fireEvent.click(toggle)
    } else {
      expect(toggle).toBeDisabled()
      expect(within(section).getByText('admin.settings.security.passkeyNotConfigured')).toBeVisible()
    }
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalled())
    if (configured) expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ passkey_enabled: false }))
    else expect(api.update.mock.calls[0][0]).not.toHaveProperty('passkey_enabled')
  })

  // Success/boundary: provider switches are exclusive, region-specific links follow the selection.
  it('saves Tencent captcha credentials with provider exclusivity and console links', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('security')
    fireEvent.click(screen.getByTestId('captcha-enabled-toggle'))
    expect(screen.getByText('admin.settings.turnstile.siteKey')).toBeVisible()
    fireEvent.click(screen.getByTestId('captcha-provider-tencent'))
    expect(screen.queryByText('admin.settings.turnstile.siteKey')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'admin.settings.tencentCaptcha.openCaptchaConsole' })).toHaveAttribute('href', 'https://console.cloud.tencent.com/captcha')
    expect(screen.getByRole('link', { name: 'admin.settings.tencentCaptcha.createCloudKeys' })).toHaveAttribute('href', 'https://console.cloud.tencent.com/cam/capi')
    const fields = screen.getAllByPlaceholderText(/123456789|admin.settings.tencentCaptcha.keepExisting/)
    fireEvent.change(fields[0]!, { target: { value: '123456789' } })
    fireEvent.change(fields[1]!, { target: { value: 'app-secret' } })
    fireEvent.change(fields[2]!, { target: { value: 'cloud-id' } })
    fireEvent.change(fields[3]!, { target: { value: 'cloud-secret' } })
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ turnstile_enabled: false, tencent_captcha_enabled: true, aliyun_captcha_enabled: false, tencent_captcha_app_id: '123456789', tencent_captcha_app_secret_key: 'app-secret', tencent_captcha_cloud_secret_id: 'cloud-id', tencent_captcha_cloud_secret_key: 'cloud-secret', tencent_captcha_region: 'cn' })))
  })
  it('saves Tencent international region and updates console links', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('security')
    fireEvent.click(screen.getByTestId('captcha-enabled-toggle'))
    fireEvent.click(screen.getByTestId('captcha-provider-tencent'))
    fireEvent.click(screen.getByTestId('tencent-captcha-region-intl'))
    expect(screen.getByRole('link', { name: 'admin.settings.tencentCaptcha.openCaptchaConsole' })).toHaveAttribute('href', 'https://console.tencentcloud.com/captcha/graphical')
    expect(screen.getByRole('link', { name: 'admin.settings.tencentCaptcha.createCloudKeys' })).toHaveAttribute('href', 'https://console.tencentcloud.com/cam/capi')
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ tencent_captcha_enabled: true, tencent_captcha_region: 'intl' })))
  })
  it('saves Aliyun captcha credentials exclusively', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('security')
    fireEvent.click(screen.getByTestId('captcha-enabled-toggle'))
    fireEvent.click(screen.getByTestId('captcha-provider-aliyun'))
    expect(screen.queryByText('admin.settings.turnstile.siteKey')).not.toBeInTheDocument()
    const fields = screen.getAllByPlaceholderText(/14xxxxx|1cxxxxxx|LTAI/)
    fireEvent.change(fields[0]!, { target: { value: 'prefix-1' } })
    fireEvent.change(fields[1]!, { target: { value: 'scene-1' } })
    fireEvent.change(fields[2]!, { target: { value: 'ak-id' } })
    fireEvent.change(screen.getByPlaceholderText('••••••••'), { target: { value: 'ak-secret' } })
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ turnstile_enabled: false, tencent_captcha_enabled: false, aliyun_captcha_enabled: true, aliyun_captcha_prefix: 'prefix-1', aliyun_captcha_scene_id: 'scene-1', aliyun_captcha_access_key_id: 'ak-id', aliyun_captcha_access_key_secret: 'ak-secret', aliyun_captcha_region: 'cn' })))
  })
  it('disables every captcha provider when the master switch is turned off', async () => {
    api.get.mockResolvedValue({ tencent_captcha_enabled: true, tencent_captcha_app_id: '123456789', tencent_captcha_app_secret_key_configured: true, tencent_captcha_cloud_secret_id_configured: true, tencent_captcha_cloud_secret_key_configured: true })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('security')
    expect(screen.getByTestId('captcha-enabled-toggle')).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText('admin.settings.tencentCaptcha.appId')).toBeVisible()
    fireEvent.click(screen.getByTestId('captcha-enabled-toggle'))
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ turnstile_enabled: false, tencent_captcha_enabled: false, aliyun_captcha_enabled: false })))
  })

  it('loads, validates, edits, and saves forwarded client-IP headers', async () => {
    api.get.mockResolvedValue({ api_key_acl_trust_forwarded_ip: true, forwarded_client_ip_headers: ['X-Client-Ip'] })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('security')
    expect(screen.getByText('X-Client-Ip')).toBeVisible()
    const input = screen.getByTestId('forwarded-client-ip-headers-input')
    fireEvent.change(input, { target: { value: 'Bad Header' } })
    fireEvent.blur(input)
    await error('admin.settings.apiKeyAcl.forwardedClientIpHeaderInvalid')
    expect(api.update).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: 'Cf-Connecting-Ip' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ forwarded_client_ip_headers: ['X-Client-Ip', 'Cf-Connecting-Ip'] })))
  })

  // Success/boundary: tiers sort, inline validation rejects duplicates and invalid discounts, incomplete rows are dropped.
  it('round-trips recharge tiers, validates duplicates and discounts, and saves the notice', async () => {
    api.get.mockResolvedValue({ payment_enabled: true, payment_recharge_bonus_tiers: [{ min_amount: 500, bonus_percent: 30 }, { min_amount: 100, bonus_percent: 20 }], payment_recharge_bonus_notice: 'Old notice' })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('payment')
    expect(screen.getAllByTestId('recharge-bonus-tier-min-input').map(input => input.getAttribute('value'))).toEqual(['100', '500'])
    expect(screen.getByTestId('recharge-bonus-notice-input')).toHaveValue('Old notice')
    expect(screen.getByTestId('recharge-bonus-tier-preview')).toHaveTextContent('admin.settings.payment.rechargeBonus.previewRangeNone')
    fireEvent.click(screen.getByTestId('recharge-bonus-tier-add'))
    expect(screen.getByTestId('recharge-bonus-tier-incomplete')).toBeVisible()
    fireEvent.input(screen.getAllByTestId('recharge-bonus-tier-min-input')[2]!, { target: { value: '100' } })
    fireEvent.input(screen.getAllByTestId('recharge-bonus-tier-percent-input')[2]!, { target: { value: '25' } })
    expect(screen.getAllByTestId('recharge-bonus-tier-error').at(-1)).toHaveTextContent('duplicateMinAmount')
    fireEvent.input(screen.getAllByTestId('recharge-bonus-tier-min-input')[2]!, { target: { value: '1000' } })
    expect(screen.queryByTestId('recharge-bonus-tier-error')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('recharge-bonus-mode-discount'))
    fireEvent.input(screen.getAllByTestId('recharge-bonus-tier-percent-input')[2]!, { target: { value: '100' } })
    expect(screen.getByTestId('recharge-bonus-tier-error')).toHaveTextContent('invalidDiscountPercent')
    fireEvent.input(screen.getAllByTestId('recharge-bonus-tier-percent-input')[2]!, { target: { value: '25' } })
    expect(screen.queryByTestId('recharge-bonus-tier-error')).not.toBeInTheDocument()
    expect(screen.getByTestId('recharge-bonus-tier-preview')).toHaveTextContent('admin.settings.payment.rechargeBonus.previewRangeDiscount')
    fireEvent.input(screen.getByTestId('recharge-bonus-notice-input'), { target: { value: '**New notice**' } })
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ payment_recharge_bonus_tiers: [{ min_amount: 100, bonus_percent: 20 }, { min_amount: 500, bonus_percent: 30 }, { min_amount: 1000, bonus_percent: 25 }], payment_recharge_bonus_mode: 'discount', payment_recharge_bonus_notice: '**New notice**' })))
  })
  it('drops an incomplete recharge row and submits an empty list when cleared', async () => {
    api.get.mockResolvedValue({ payment_enabled: true, payment_recharge_bonus_tiers: [{ min_amount: 100, bonus_percent: 20 }] })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('payment')
    fireEvent.click(screen.getByTestId('recharge-bonus-tier-remove'))
    fireEvent.click(screen.getByTestId('recharge-bonus-tier-add'))
    expect(screen.getAllByTestId('recharge-bonus-tier-row')).toHaveLength(1)
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ payment_recharge_bonus_tiers: [] })))
  })

  // Success/failure boundary: rebate settings round-trip and order rebates require a positive FX rate.
  it('submits the admin recharge affiliate rebate setting', async () => {
    api.get.mockResolvedValue({ affiliate_enabled: true, affiliate_admin_recharge_enabled: true })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('features')
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ affiliate_admin_recharge_enabled: true })))
  })
  it('requires a positive exchange rate for enabled order rebates', async () => {
    api.get.mockResolvedValue({ affiliate_enabled: true, affiliate_order_required: true, affiliate_cny_per_usd: '' })
    const { container } = renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await screen.findByLabelText('admin.settings.site.siteName')
    await tab('features')
    await act(async () => fireEvent.submit(container.querySelector('form')!))
    expect(api.update).not.toHaveBeenCalled()
    const rate = container.querySelector('#affiliate-cny-per-usd')!
    fireEvent.change(rate, { target: { value: '0' } })
    await act(async () => fireEvent.submit(container.querySelector('form')!))
    expect(api.update).not.toHaveBeenCalled()
    fireEvent.change(rate, { target: { value: '7.15' } })
    await act(async () => fireEvent.submit(container.querySelector('form')!))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ affiliate_order_required: true, affiliate_cny_per_usd: '7.15' })))
  })

  it.each([
    ['enable_anthropic_cache_ttl_1h_injection', true],
    ['rewrite_message_cache_control', true],
    ['enable_claude_oauth_system_prompt_injection', false],
    ['antigravity_user_agent_version', '1.23.2'],
  ])('round-trips gateway field %s', async (field, value) => {
    const settings = field === 'enable_claude_oauth_system_prompt_injection'
      ? { [field]: value, claude_oauth_system_prompt_blocks: '[{"type":"text","text":"custom block","cache_control":true}]' }
      : { [field]: value }
    api.get.mockResolvedValue(settings)
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('gateway')
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ [field]: value })))
    if (field === 'enable_claude_oauth_system_prompt_injection') {
      expect(JSON.parse(api.update.mock.calls[0][0].claude_oauth_system_prompt_blocks)).toEqual([{ enabled: true, type: 'text', text: 'custom block', cache_control: { type: 'ephemeral', ttl: '5m' } }])
    }
  })
  it('loads and saves the legacy Codex client profile compatibility switch', async () => {
    api.get.mockResolvedValue({ codex_legacy_client_profile_compatibility_enabled: true })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('gateway')
    const toggle = screen.getByTestId('codex-legacy-client-profile-compatibility-toggle')
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(toggle)
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ codex_legacy_client_profile_compatibility_enabled: false })))
  })

  // Success/boundary: scheduler modes expose different explanations and rate controls in the required order.
  it('renders experimental scheduler copy and switches rate-control explanations by mode', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('gateway')
    expect(screen.getByText('admin.settings.openaiExperimentalScheduler.title')).toBeVisible()
    expect(screen.getByText('admin.settings.openaiExperimentalScheduler.description')).toBeVisible()
    expect(screen.queryByTestId('openai-ttft-mode')).not.toBeInTheDocument()
    expect(screen.queryByTestId('openai-oauth-scheduling-rate-multiplier')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('openai-low-rate-priority-toggle'))
    const lowRate = screen.getByTestId('openai-low-rate-priority-toggle')
    const priorityRate = screen.getByTestId('openai-oauth-scheduling-rate-multiplier')
    expect(lowRate.compareDocumentPosition(priorityRate) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(priorityRate.compareDocumentPosition(screen.getByTestId('openai-advanced-scheduler-toggle')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('admin.settings.openaiExperimentalScheduler.oauthRatePriorityDescription')).toBeVisible()
    fireEvent.change(priorityRate, { target: { value: '0.05' } })
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ openai_low_upstream_rate_priority_enabled: true, openai_oauth_scheduling_rate_multiplier: 0.05 })))
    fireEvent.click(screen.getByTestId('openai-advanced-scheduler-toggle'))
    expect(screen.queryByTestId('openai-low-rate-priority-toggle')).not.toBeInTheDocument()
    expect(screen.getByText('admin.settings.openaiExperimentalScheduler.oauthRateWeightedDescription')).toBeVisible()
    expect(screen.queryByText('admin.settings.openaiExperimentalScheduler.oauthRatePriorityDescription')).not.toBeInTheDocument()
    expect(screen.getByText('admin.settings.openaiExperimentalScheduler.subscriptionPriorityTitle')).toBeVisible()
    const weightedRate = screen.getByTestId('openai-oauth-scheduling-rate-multiplier')
    const weights = screen.getByText('admin.settings.openaiExperimentalScheduler.weightsTitle')
    expect(screen.getByText('admin.settings.openaiExperimentalScheduler.subscriptionPriorityTitle').compareDocumentPosition(weightedRate) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(weightedRate.compareDocumentPosition(weights) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(weights).toBeVisible()
  })
  it('round-trips Grok model mapping and omits retired TTFT mode', async () => {
    api.get.mockResolvedValue({ grok_default_text_model: 'grok-4.1-fast', grok_cross_client_model_map_enabled: true })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('gateway')
    const model = screen.getByTestId('grok-default-text-model')
    const toggle = screen.getByTestId('grok-cross-client-model-map-toggle')
    expect(model).toHaveValue('grok-4.1-fast')
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    fireEvent.change(model, { target: { value: 'grok-custom-text' } })
    fireEvent.click(toggle)
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ grok_default_text_model: 'grok-custom-text', grok_cross_client_model_map_enabled: false })))
    expect(api.update.mock.calls[0][0]).not.toHaveProperty('openai_ttft_mode')
  })
  // Owner isolation/success: Ollama refresh defaults off and writes only its account API after explicit opt-in.
  it('loads fail-safe-off Ollama refresh and saves explicit opt-in separately', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('gateway')
    const card = screen.getByTestId('ollama-cloud-usage-global-settings')
    expect(within(card).getByTestId('ollama-cloud-usage-global-enabled')).toHaveAttribute('aria-checked', 'false')
    expect(within(card).queryByTestId('ollama-cloud-usage-global-interval')).not.toBeInTheDocument()
    fireEvent.click(within(card).getByTestId('ollama-cloud-usage-global-enabled'))
    fireEvent.change(within(card).getByTestId('ollama-cloud-usage-global-debounce'), { target: { value: '3' } })
    fireEvent.change(within(card).getByTestId('ollama-cloud-usage-global-interval'), { target: { value: '90' } })
    fireEvent.click(within(card).getByTestId('ollama-cloud-usage-global-save'))
    await waitFor(() => expect(api.updateOllama).toHaveBeenCalledWith({ enabled: true, interval_minutes: 90, debounce_minutes: 3 }))
    expect(api.update).not.toHaveBeenCalled()
  })
  it('loads and saves the panel rate-limit owner without global settings', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('security')
    expect(await screen.findByTestId('panel-rate-limit-user-rpm')).toHaveValue(240)
    fireEvent.change(screen.getByTestId('panel-rate-limit-user-rpm'), { target: { value: '300' } })
    fireEvent.click(screen.getByTestId('panel-rate-limit-save'))
    await waitFor(() => expect(api.updatePanel).toHaveBeenCalledWith({ enabled: true, user_rpm: 300, heavy_rpm: 60, exempt_admin: true, public_ip_rpm: 300 }))
    expect(api.update).not.toHaveBeenCalled()
  })
  it('round-trips consecutive client disconnect ban settings', async () => {
    api.get.mockResolvedValue({ client_disconnect_consecutive_ban_enabled: true, client_disconnect_consecutive_ban_threshold: 7 })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('features')
    expect(screen.getByTestId('client-disconnect-ban-toggle')).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('client-disconnect-ban-threshold')).toHaveValue(7)
    fireEvent.change(screen.getByTestId('client-disconnect-ban-threshold'), { target: { value: '8' } })
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ client_disconnect_consecutive_ban_enabled: true, client_disconnect_consecutive_ban_threshold: 8 })))
  })

  // Success/boundary: auth defaults stay collapsed until enabled; optional OIDC flags remain false.
  it('collapses auth source defaults until enabled', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('users')
    expect(screen.getByTestId('auth-source-email-enabled')).toHaveAttribute('aria-checked', 'false')
    expect(screen.queryByTestId('auth-source-email-panel')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('auth-source-email-enabled'))
    expect(screen.getByTestId('auth-source-email-panel')).toBeVisible()
    expect(screen.getByText('admin.settings.authSourceDefaults.enabledHint')).toBeVisible()
  })
  it('preserves optional OIDC compatibility flags on save', async () => {
    api.get.mockResolvedValue({ oidc_connect_enabled: true, oidc_connect_use_pkce: false, oidc_connect_validate_id_token: false })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('security')
    expect(screen.getByTestId('oidc-connect-use-pkce')).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByTestId('oidc-connect-validate-id-token')).toHaveAttribute('aria-checked', 'false')
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ oidc_connect_use_pkce: false, oidc_connect_validate_id_token: false })))
  })

  // Success/boundary: nested quota objects preserve null vs zero, unknown platforms, and source isolation.
  it('round-trips all six platform quotas and preserves unknown platform rows', async () => {
    const quotas = { anthropic: { daily: 5, weekly: null, monthly: null }, openai: { daily: null, weekly: 12.5, monthly: null }, ollama_cloud: { daily: 3, weekly: 30, monthly: 300 }, kimi: { daily: 1, weekly: null, monthly: null }, future_platform: { daily: 0, weekly: null, monthly: 2 } }
    api.get.mockResolvedValue({ default_platform_quotas: quotas })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('users')
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ default_platform_quotas: expect.objectContaining({ ...quotas, gemini: { daily: null, weekly: null, monthly: null }, antigravity: { daily: null, weekly: null, monthly: null }, typesafe: { daily: null, weekly: null, monthly: null } }) })))
    expect(api.update.mock.calls[0][0]).not.toHaveProperty('default_platform_quota_openai_weekly')
  })
  it('keeps seven auth-source quota matrices independent and preserves zero versus blank', async () => {
    const sources = ['email', 'linuxdo', 'oidc', 'wechat', 'github', 'google', 'dingtalk']
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('users')
    for (const [index, source] of sources.entries()) {
      fireEvent.click(screen.getByTestId(`auth-source-${source}-enabled`))
      const table = within(screen.getByTestId(`auth-source-${source}-panel`)).getByRole('table')
      const row = within(table).getByText('openai').closest('tr')!
      const inputs = within(row).getAllByRole('spinbutton')
      fireEvent.change(inputs[0]!, { target: { value: String(index + 1.25) } })
      fireEvent.change(inputs[1]!, { target: { value: '0' } })
      fireEvent.change(inputs[2]!, { target: { value: '' } })
    }
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledOnce())
    sources.forEach((source, index) => expect(api.update.mock.calls[0][0][`auth_source_default_${source}_platform_quotas`].openai).toEqual({ daily: index + 1.25, weekly: 0, monthly: null }))
  })

  // Web-search provider contract: a fractional quota is invalid and must not reach the provider API.
  it('rejects a fractional web-search quota without writing provider configuration', async () => {
    api.webGet.mockResolvedValue({ enabled: true, providers: [{ type: 'brave', api_key: '', api_key_configured: false, quota_limit: 0.5, quota_used: 0, subscribed_at: null, proxy_id: null, expires_at: null }] })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('features')
    expandWebProvider()
    const quota = screen.getByDisplayValue('0.5')
    fireEvent.change(quota, { target: { value: '0.25' } })
    await act(async () => submit())
    await error('admin.settings.webSearchEmulation.quotaLimitMustBePositive')
    expect(api.webUpdate).not.toHaveBeenCalled()
    expect(quota).toHaveValue(0.25)
  })

  // Boundary/success: zero quota means unlimited (null), and a confirmed usage reset is independent of global settings.
  it('serializes zero quota as unlimited and resets usage without saving global settings', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    api.webGet.mockResolvedValue({ enabled: true, providers: [{ type: 'brave', api_key: '', api_key_configured: false, quota_limit: 100, quota_used: 25, subscribed_at: null, proxy_id: null, expires_at: null }] })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('features')
    expandWebProvider()
    expect(await screen.findByPlaceholderText('∞')).toBeInTheDocument()
    fireEvent.click(await screen.findByText('admin.settings.webSearchEmulation.resetUsage'))
    await waitFor(() => expect(api.webReset).toHaveBeenCalledExactlyOnceWith({ provider_type: 'brave' }))
    expect(confirm).toHaveBeenCalledWith('admin.settings.webSearchEmulation.resetUsageConfirm')
    expect(api.update).not.toHaveBeenCalled()
    fireEvent.change(screen.getByPlaceholderText('∞'), { target: { value: '0' } })
    await act(async () => submit())
    await waitFor(() => expect(api.webUpdate).toHaveBeenCalledWith({ enabled: true, providers: [expect.objectContaining({ type: 'brave', quota_limit: null, quota_used: 0 })] }))
  })

  // Cancellation: declining the usage reset leaves both usage and configuration untouched.
  it('does not reset web-search usage when confirmation is cancelled', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    api.webGet.mockResolvedValue({ enabled: true, providers: [{ type: 'brave', api_key: '', api_key_configured: false, quota_limit: 100, quota_used: 25, subscribed_at: null, proxy_id: null, expires_at: null }] })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('features')
    expandWebProvider()
    expect(await screen.findByPlaceholderText('∞')).toBeInTheDocument()
    fireEvent.click(await screen.findByText('admin.settings.webSearchEmulation.resetUsage'))
    expect(api.webReset).not.toHaveBeenCalled()
    expect(api.webUpdate).not.toHaveBeenCalled()
    expect(api.update).not.toHaveBeenCalled()
    expect(screen.getByText('Brave Search').closest('.cursor-pointer')).toHaveTextContent(/25\s*\/\s*100/)
  })

  // Success/failure: a blank query uses the localized default; failures clear any prior result and do not save config.
  it('tests the default web-search query and clears results after a failed retry', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('features')
    fireEvent.click(screen.getByText('admin.settings.webSearchEmulation.addProvider'))
    fireEvent.click((await screen.findAllByText('admin.settings.webSearchEmulation.test'))[0]!)
    const dialog = screen.getByText('admin.settings.webSearchEmulation.testResultTitle').parentElement!
    fireEvent.change(document.querySelector<HTMLInputElement>('input[placeholder="admin.settings.webSearchEmulation.testDefaultQuery"]')!, { target: { value: '   ' } })
    fireEvent.click(within(dialog).getByText('admin.settings.webSearchEmulation.test'))
    expect(await within(dialog).findByText('admin.settings.webSearchEmulation.testNoResults')).toBeInTheDocument()
    expect(api.webTest).toHaveBeenCalledWith('admin.settings.webSearchEmulation.testDefaultQuery')
    api.webTest.mockRejectedValueOnce(new Error('search unavailable'))
    fireEvent.click(within(dialog).getByText('admin.settings.webSearchEmulation.test'))
    await error('search unavailable')
    expect(within(dialog).queryByText('admin.settings.webSearchEmulation.testNoResults')).toBeNull()
    expect(api.webUpdate).not.toHaveBeenCalled()
    expect(api.update).not.toHaveBeenCalled()
  })

  it('covers web-search helper branches, provider expansion state, trimmed test queries and missing-key copy fallback', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('features')
    const state = settingsState()
    await waitFor(() => expect(state.stateRef.current.loading).toBe(false))
    await act(async () => {
      state.updatePath(['webSearchConfig', 'providers'], [{ type: 'brave', api_key: 'key', quota_limit: 100, quota_used: 25, subscribed_at: null, proxy_id: null, expires_at: null }])
    })
    expect(state.formatSubscribedAt(null)).toBe('')
    expect(state.parseSubscribedAt('')).toBeNull()
    expect(state.parseSubscribedAt('2026-01-02')).toBe(1767312000)
    expect(state.quotaPercentage(state.stateRef.current.webSearchConfig.providers[0])).toBe(25)
    expect(state.quotaPercentage({ quota_limit: 0 })).toBe(0)
    await act(async () => {
      state.toggleProviderExpand(0)
      state.updatePath(['apiKeyVisible', 0], true)
      state.addWebSearchProvider()
    })
    expect(state.stateRef.current.webSearchConfig.providers).toHaveLength(2)
    await act(async () => {
      state.updatePath(['webSearchConfig', 'providers', 1, 'quota_used'], 25)
      state.removeWebSearchProvider(0)
    })
    expect(state.stateRef.current.expandedProviders[0]).toBe(true)
    api.webTest.mockResolvedValueOnce({ success: true })
    await act(async () => { state.update({ wsTestQuery: ' query ' })})
    await act(async () => { await state.testWebSearchProvider() })
    expect(api.webTest).toHaveBeenCalledWith('query')
    expect(state.stateRef.current.wsTestResult).toEqual({ success: true })
    await act(async () => { await state.copyApiKey(99) })
    await error('admin.settings.webSearchEmulation.apiKeyPlaceholder')
    expect(api.webUpdate).not.toHaveBeenCalled()
    expect(api.update).not.toHaveBeenCalled()
  })

  // Second-wave requirements are the matching panels and handlers in
  // frontend/src/features/admin-advanced/SettingsPage.tsx (prompt blocks, tag editors,
  // web search, affiliate users, payment providers, defaults and notifications).
  // Gateway prompt blocks: malformed JSON must recover to the documented defaults;
  // edits, reorder, removal and reset are draft-only until the single global save.
  it.each(['not json', '{}', '[]'])('recovers default Claude prompt blocks from %s and resets an edited draft', async raw => {
    api.get.mockResolvedValue({ claude_oauth_system_prompt_blocks: raw })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('gateway')
    const promptSection = screen.getByText('admin.settings.gatewayForwarding.resetSystemBlocks').closest('.card') as HTMLElement
    expect(within(promptSection).getAllByRole('textbox')).toHaveLength(3)
    expect(within(promptSection).getByDisplayValue('{billing_header}')).toBeVisible()
    fireEvent.click(within(promptSection).getByText('admin.settings.gatewayForwarding.addSystemBlock'))
    const blocks = within(promptSection).getAllByRole('textbox')
    fireEvent.change(blocks[3]!, { target: { value: 'Custom fourth block' } })
    const addedCard = within(promptSection).getAllByText(/admin.settings.gatewayForwarding.systemBlockTitle/).at(-1)!.closest('.surface-subcard') as HTMLElement
    expect(within(addedCard).getAllByRole('button')[2]).toBeDisabled()
    fireEvent.click(within(promptSection).getByText('admin.settings.gatewayForwarding.resetSystemBlocks'))
    expect(within(promptSection).getAllByRole('textbox')).toHaveLength(3)
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledOnce())
    const saved = JSON.parse(api.update.mock.calls[0][0].claude_oauth_system_prompt_blocks)
    expect(saved.map((block: { text: string }) => block.text)).toEqual(['{billing_header}', expect.any(String), expect.any(String)])
    expect(saved[2]).toMatchObject({ enabled: true, cache_control: { type: 'ephemeral', ttl: '5m' } })
  })

  it('serializes Claude prompt block disable, removal and addition before saving', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('gateway')
    const cards = screen.getAllByText(/admin.settings.gatewayForwarding.systemBlockTitle/).map(node => node.closest('.surface-subcard') as HTMLElement)
    fireEvent.click(within(cards[2]!).getAllByRole('switch')[0]!)
    fireEvent.click(within(cards[1]!).getAllByRole('button')[3]!)
    fireEvent.click(screen.getByText('admin.settings.gatewayForwarding.addSystemBlock'))
    const added = screen.getAllByText(/admin.settings.gatewayForwarding.systemBlockTitle/).map(node => node.closest('.surface-subcard') as HTMLElement).at(-1)!
    fireEvent.change(within(added).getByRole('textbox'), { target: { value: 'Tail block' } })
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledOnce())
    const saved = JSON.parse(api.update.mock.calls[0][0].claude_oauth_system_prompt_blocks)
    expect(saved).toHaveLength(3)
    expect(saved[0].text).toBe('{billing_header}')
    expect(saved[1]).toMatchObject({ enabled: false, cache_control: { type: 'ephemeral', ttl: '5m' } })
    expect(saved[2]).toEqual({ enabled: true, type: 'text', text: 'Tail block' })
  })

  // Forwarded header boundary: case-insensitive dedupe, 16-header ceiling, paste and Backspace.
  it('normalizes, deduplicates and caps forwarded client-IP headers at sixteen', async () => {
    const stored = Array.from({ length: 16 }, (_, i) => `X-Header-${i}`)
    api.get.mockResolvedValue({ forwarded_client_ip_headers: ['x-header-0', 'X-Header-0', 'Bad Header', ...stored.slice(1), 'X-Extra'] })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('security')
    const input = screen.getByTestId('forwarded-client-ip-headers-input')
    fireEvent.change(input, { target: { value: 'x-custom-ip' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await error('admin.settings.apiKeyAcl.forwardedClientIpHeadersLimit')
    expect(input).toHaveValue('')
    fireEvent.change(input, { target: { value: 'X-Custom-Ip, X-Other-IP' } })
    fireEvent.paste(input, { clipboardData: { getData: () => 'X-Custom-Ip, X-Other-IP' } })
    await error('admin.settings.apiKeyAcl.forwardedClientIpHeadersLimit')
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.keyDown(input, { key: 'Backspace' })
    expect(screen.queryByText('X-Header-15')).not.toBeInTheDocument()
    fireEvent.change(input, { target: { value: 'x-new-ip' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.getByText('X-New-Ip')).toBeVisible()
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledOnce())
    expect(api.update.mock.calls[0][0].forwarded_client_ip_headers).toHaveLength(16)
    expect(api.update.mock.calls[0][0].forwarded_client_ip_headers.at(-1)).toBe('X-New-Ip')
  })

  // Registration suffix draft: paste normalizes and deduplicates; empty Backspace removes the last tag.
  it('commits normalized email suffix drafts by paste and keyboard without duplicates', async () => {
    api.get.mockResolvedValue({ registration_email_suffix_whitelist: ['example.com'] })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('security')
    const input = screen.getByPlaceholderText('admin.settings.registration.emailSuffixWhitelistPlaceholder')
    fireEvent.change(input, { target: { value: '@Example.COM' } })
    fireEvent.paste(input, { clipboardData: { getData: () => '@Example.COM, school.edu\ninvalid domain, school.edu' } })
    expect(screen.getByText('example.com')).toBeVisible()
    expect(screen.getByText('school.edu')).toBeVisible()
    expect(screen.queryByText('invalid domain')).not.toBeInTheDocument()
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.keyDown(input, { key: 'Backspace' })
    expect(screen.queryByText('school.edu')).not.toBeInTheDocument()
    fireEvent.change(input, { target: { value: 'new.edu' } })
    fireEvent.keyDown(input, { key: ',' })
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ registration_email_suffix_whitelist: ['@example.com', '@new.edu'] })))
  })

  // Web-search draft identity: removal must not move the remaining provider's expansion/key visibility.
  it('removes one web-search provider while retaining the other provider draft and UTC dates', async () => {
    api.webGet.mockResolvedValue({ enabled: true, providers: [
      { type: 'brave', api_key: 'secret-key', api_key_configured: true, quota_limit: 100, quota_used: 20, subscribed_at: 1767225600, proxy_id: null, expires_at: null },
      { type: 'tavily', api_key: 'tavily-key', api_key_configured: true, quota_limit: 50, quota_used: 10, subscribed_at: 1767225600, proxy_id: null, expires_at: null },
    ] })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('features')
    expandWebProvider()
    fireEvent.click(screen.getAllByTitle('admin.settings.webSearchEmulation.showApiKey')[0]!)
    expect(screen.getAllByDisplayValue('secret-key')).toHaveLength(1)
    fireEvent.click(screen.getAllByText('admin.settings.webSearchEmulation.removeProvider')[0]!)
    expect(screen.queryByText('Brave Search')).not.toBeInTheDocument()
    expect(screen.getByText('Tavily')).toBeInTheDocument()
    expect(screen.queryByDisplayValue('secret-key')).not.toBeInTheDocument()
    fireEvent.click(screen.getAllByText('admin.settings.webSearchEmulation.removeProvider')[0]!.closest('.cursor-pointer') as HTMLElement)
    const tavilyCard = screen.getByText('Tavily').closest('.surface-subcard') as HTMLElement
    fireEvent.click(tavilyCard.querySelector('.date-time-trigger') as HTMLElement)
    const dateDialog = await screen.findByRole('dialog')
    fireEvent.click(within(dateDialog).getAllByRole('button')[1]!)
    fireEvent.click(document.querySelector('[data-date="2026-02-03"]') as HTMLElement)
    fireEvent.click(within(dateDialog).getByRole('button', { name: 'dates.apply' }))
    await act(async () => submit())
    await waitFor(() => expect(api.webUpdate).toHaveBeenCalledWith({ enabled: true, providers: [expect.objectContaining({ type: 'tavily', quota_limit: 50, subscribed_at: 1770076800 })] }))
    expect(api.update).toHaveBeenCalledOnce()
  })

  // Clipboard failure is observable and must not alter the stored key or save configuration.
  it('reports a failed web-search key copy without writing settings', async () => {
    api.webGet.mockResolvedValue({ enabled: true, providers: [{ type: 'brave', api_key: 'secret-key', api_key_configured: true, quota_limit: 100, quota_used: 20, subscribed_at: null, proxy_id: null, expires_at: null }] })
    const writeText = vi.fn().mockRejectedValueOnce(new Error('denied'))
    const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    try {
      renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
      await tab('features')
      expandWebProvider()
      fireEvent.click(await screen.findByTitle('admin.settings.webSearchEmulation.copyApiKey'))
      await error('common.error')
      expect(writeText).toHaveBeenCalledWith('secret-key')
      expect(api.webUpdate).not.toHaveBeenCalled()
      expect(api.update).not.toHaveBeenCalled()
    } finally {
      if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor)
      else Reflect.deleteProperty(navigator, 'clipboard')
    }
  })

  async function openAffiliateUsers() {
    await tab('features')
    await act(async () => {})
    const toggle = screen.getByText('admin.settings.features.affiliate.enabled').parentElement!.parentElement!.lastElementChild as HTMLElement
    if (toggle.getAttribute('aria-checked') === 'false') fireEvent.click(toggle)
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'))
    await waitFor(() => expect(api.affiliateUsers).toHaveBeenCalled())
    await screen.findByRole('button', { name: /admin.settings.features.affiliate.customUsers.addButton/ })
  }

  // Affiliate add: no user/change means no write; rate bounds are inclusive and codes are uppercased.
  it('selects an affiliate user, rejects out-of-range rates and saves normalized custom settings', async () => {
    api.get.mockResolvedValue({ affiliate_enabled: false })
    api.affiliateLookup.mockResolvedValue([{ id: 42, email: 'affiliate@example.test', username: 'affiliate' }])
    api.affiliateUpdate.mockResolvedValue({ user_id: 42 })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await openAffiliateUsers()
    fireEvent.click(screen.getByRole('button', { name: /admin.settings.features.affiliate.customUsers.addButton/ }))
    const dialog = screen.getByText('admin.settings.features.affiliate.modal.addTitle').closest('.fixed') as HTMLElement
    expect(within(dialog).getByRole('button', { name: 'common.save' })).toBeDisabled()
    fireEvent.change(within(dialog).getByPlaceholderText('admin.settings.features.affiliate.modal.userPlaceholder'), { target: { value: 'affiliate' } })
    fireEvent.click(await within(dialog).findByRole('button', { name: /affiliate@example.test/ }, { timeout: 3000 }))
    fireEvent.change(within(dialog).getByPlaceholderText('admin.settings.features.affiliate.modal.codePlaceholder'), { target: { value: ' invite-code ' } })
    const rate = within(dialog).getByPlaceholderText('admin.settings.features.affiliate.modal.ratePlaceholder')
    fireEvent.change(rate, { target: { value: '101' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'common.save' }))
    await error('admin.settings.features.affiliate.modal.errorBadRate')
    expect(api.affiliateUpdate).not.toHaveBeenCalled()
    fireEvent.change(rate, { target: { value: '100' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.affiliateUpdate).toHaveBeenCalledExactlyOnceWith(42, { aff_code: 'INVITE-CODE', aff_rebate_rate_percent: 100 }))
    expect(screen.queryByText('admin.settings.features.affiliate.modal.addTitle')).not.toBeInTheDocument()
    expect(api.update).not.toHaveBeenCalled()
  })

  // Affiliate edit: cancellation preserves the draft; blank rate explicitly clears only after confirmation via Save.
  it('retains an affiliate edit after cancellation and clears an exclusive rate explicitly', async () => {
    const entry = { user_id: 7, email: 'editor@example.test', username: 'editor', aff_code: 'CUSTOM', aff_code_custom: true, aff_rebate_rate_percent: 25, aff_count: 0 }
    api.get.mockResolvedValue({ affiliate_enabled: false })
    api.affiliateUsers.mockResolvedValue({ items: [entry], total: 1 })
    api.affiliateUpdate.mockResolvedValue({ user_id: 7 })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await openAffiliateUsers()
    await screen.findByText('editor@example.test')
    fireEvent.click(await screen.findByRole('button', { name: 'common.edit' }))
    let dialog = screen.getByText('admin.settings.features.affiliate.modal.editTitle').closest('.fixed') as HTMLElement
    const rate = within(dialog).getByPlaceholderText('admin.settings.features.affiliate.modal.ratePlaceholder')
    expect(rate).toHaveValue(25)
    fireEvent.change(rate, { target: { value: '' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'common.cancel' }))
    expect(api.affiliateUpdate).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'common.edit' }))
    dialog = screen.getByText('admin.settings.features.affiliate.modal.editTitle').closest('.fixed') as HTMLElement
    fireEvent.change(within(dialog).getByPlaceholderText('admin.settings.features.affiliate.modal.ratePlaceholder'), { target: { value: '' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.affiliateUpdate).toHaveBeenCalledExactlyOnceWith(7, { aff_code: 'CUSTOM', clear_rebate_rate: true }))
    expect(api.update).not.toHaveBeenCalled()
  })

  // Batch boundary: blank means clear; failed batch preserves selection/modal for retry.
  it('clears selected affiliate rates in one batch and retains the draft after failure', async () => {
    const entries = [1, 2].map(id => ({ user_id: id, email: `u${id}@example.test`, username: `u${id}`, aff_code: `C${id}`, aff_code_custom: true, aff_rebate_rate_percent: 10, aff_count: 0 }))
    api.get.mockResolvedValue({ affiliate_enabled: false })
    api.affiliateUsers.mockResolvedValue({ items: entries, total: 2 })
    api.affiliateBatch.mockRejectedValueOnce(new Error('batch unavailable')).mockResolvedValueOnce({ affected: 2 })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await openAffiliateUsers()
    await screen.findByText('u1@example.test')
    fireEvent.click(screen.getAllByRole('checkbox')[0]!)
    fireEvent.click(screen.getByRole('button', { name: 'admin.settings.features.affiliate.customUsers.batchButton' }))
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    await error('batch unavailable')
    expect(screen.getByText('admin.settings.features.affiliate.batchModal.title')).toBeVisible()
    expect(api.affiliateBatch).toHaveBeenCalledWith({ user_ids: [1, 2], clear: true })
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.affiliateBatch).toHaveBeenCalledTimes(2))
    expect(screen.queryByText('admin.settings.features.affiliate.batchModal.title')).not.toBeInTheDocument()
    expect(screen.getAllByRole('checkbox')[0]).not.toBeChecked()
    expect(api.update).not.toHaveBeenCalled()
  })

  // Affiliate reset: cancel is side-effect free; failed confirmed delete keeps the row and surfaces the error.
  it('cancels and retries a confirmed affiliate reset without touching global settings', async () => {
    const entry = { user_id: 9, email: 'reset@example.test', username: 'reset', aff_code: 'RESET', aff_code_custom: true, aff_rebate_rate_percent: 15, aff_count: 1 }
    api.get.mockResolvedValue({ affiliate_enabled: false })
    api.affiliateUsers.mockResolvedValue({ items: [entry], total: 1 })
    api.affiliateClear.mockRejectedValueOnce(new Error('reset failed')).mockResolvedValueOnce({ user_id: 9 })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await openAffiliateUsers()
    await screen.findByText('reset@example.test')
    fireEvent.click(await screen.findByRole('button', { name: 'common.delete' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'common.cancel' }))
    expect(api.affiliateClear).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'common.delete' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'common.delete' }))
    await error('reset failed')
    expect(screen.getByText('reset@example.test')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'common.delete' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(api.affiliateClear).toHaveBeenCalledTimes(2))
    expect(api.affiliateClear).toHaveBeenLastCalledWith(9)
    expect(api.update).not.toHaveBeenCalled()
  })

  // Stale selections must be dropped when a different page no longer contains those users.
  it('drops affiliate selections that disappear after pagination', async () => {
    const first = { user_id: 1, email: 'first@example.test', username: 'first', aff_code: 'FIRST', aff_code_custom: false, aff_count: 0 }
    const second = { user_id: 21, email: 'second@example.test', username: 'second', aff_code: 'SECOND', aff_code_custom: false, aff_count: 0 }
    api.get.mockResolvedValue({ affiliate_enabled: false })
    api.affiliateUsers.mockResolvedValueOnce({ items: [first], total: 21 }).mockResolvedValue({ items: [second], total: 21 })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await openAffiliateUsers()
    await screen.findByText('first@example.test')
    fireEvent.click(screen.getAllByRole('checkbox')[0]!)
    expect(screen.getByRole('button', { name: 'admin.settings.features.affiliate.customUsers.batchButton' })).toBeVisible()
    fireEvent.click(within(screen.getAllByRole('navigation', { name: 'Pagination' })[0]!).getByText('2'))
    await screen.findByText('second@example.test')
    expect(screen.queryByText('first@example.test')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'admin.settings.features.affiliate.customUsers.batchButton' })).not.toBeInTheDocument()
    expect(api.affiliateUsers).toHaveBeenLastCalledWith({ page: 2, page_size: 20, search: '' })
    expect(api.affiliateBatch).not.toHaveBeenCalled()
    expect(api.update).not.toHaveBeenCalled()
  })

  // Payment provider drafts: type cascade and refund cascade stay local until global save succeeds.
  it('defers provider cascades until the global save and sends only changed provider fields', async () => {
    const provider = { id: 1, name: 'Primary', provider_key: 'alipay', supported_types: ['alipay'], enabled: true, refund_enabled: true, allow_user_refund: true, sort_order: 0 }
    api.get.mockResolvedValue({ payment_enabled: true, payment_enabled_types: ['alipay', 'wxpay'] })
    api.providers.mockResolvedValue({ data: [provider] })
    api.updateProvider.mockResolvedValue(provider)
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('payment')
    expect(await screen.findByText('Primary')).toBeVisible()
    const primaryCard = () => screen.getByText('Primary').closest('.group') as HTMLElement
    const globalAlipay = () => screen.getAllByRole('button', { name: 'payment.methods.alipay' }).find(button => !primaryCard().contains(button))!
    fireEvent.click(globalAlipay())
    expect(api.updateProvider).not.toHaveBeenCalled()
    expect(api.update).not.toHaveBeenCalled()
    await act(async () => submit())
    await waitFor(() => expect(api.updateProvider).toHaveBeenCalledExactlyOnceWith(1, { enabled: false }))
    expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ payment_enabled_types: ['wxpay'] }))
    expect(api.update.mock.invocationCallOrder[0]).toBeLessThan(api.updateProvider.mock.invocationCallOrder[0]!)
    fireEvent.click(globalAlipay())
    fireEvent.click(screen.getByRole('switch', { name: 'admin.settings.payment.refundEnabled' }))
    await act(async () => submit())
    await waitFor(() => expect(api.updateProvider).toHaveBeenLastCalledWith(1, { refund_enabled: false, allow_user_refund: false }))
  })

  // Forbidden write: enabling a second provider claiming the same visible method must be rejected.
  it('blocks conflicting provider enablement without a provider or settings write', async () => {
    const providers = [
      { id: 1, name: 'Existing', provider_key: 'alipay', supported_types: ['alipay'], enabled: true, refund_enabled: false, allow_user_refund: false, sort_order: 0 },
      { id: 2, name: 'Candidate', provider_key: 'alipay', supported_types: ['alipay'], enabled: false, refund_enabled: false, allow_user_refund: false, sort_order: 1 },
    ]
    api.get.mockResolvedValue({ payment_enabled: true, payment_enabled_types: ['alipay'] })
    api.providers.mockResolvedValue({ data: providers })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('payment')
    await screen.findByText('Candidate')
    fireEvent.click(screen.getAllByRole('switch', { name: 'common.enabled' })[1]!)
    await error('admin.settings.payment.enableConflict')
    expect(screen.getAllByRole('switch', { name: 'common.enabled' })[1]).toHaveAttribute('aria-checked', 'false')
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledOnce())
    expect(api.updateProvider).not.toHaveBeenCalled()
  })

  // Deletion owner: cancel and failure cannot delete; success refreshes only payment providers.
  it('keeps a payment provider after cancelled and failed deletion, then deletes explicitly', async () => {
    const provider = { id: 3, name: 'Disposable', provider_key: 'stripe', supported_types: [], enabled: false, refund_enabled: false, allow_user_refund: false, sort_order: 0 }
    api.get.mockResolvedValue({ payment_enabled: true, payment_enabled_types: ['stripe'] })
    api.providers.mockResolvedValueOnce({ data: [provider] }).mockResolvedValue({ data: [] })
    api.deleteProvider.mockRejectedValueOnce(new Error('delete failed')).mockResolvedValueOnce({})
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('payment')
    await screen.findByText('Disposable')
    fireEvent.click(within(screen.getByText('Disposable').closest('.group') as HTMLElement).getByRole('button', { name: 'common.delete' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'common.cancel' }))
    expect(api.deleteProvider).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByText('Disposable').closest('.group') as HTMLElement).getByRole('button', { name: 'common.delete' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'common.delete' }))
    await error('delete failed')
    expect(screen.getByText('Disposable')).toBeVisible()
    fireEvent.click(within(screen.getByText('Disposable').closest('.group') as HTMLElement).getByRole('button', { name: 'common.delete' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(api.deleteProvider).toHaveBeenCalledTimes(2))
    expect(api.deleteProvider).toHaveBeenLastCalledWith(3)
    expect(api.update).not.toHaveBeenCalled()
  })

  // Users defaults: a group may appear only once; removing the duplicate permits an atomic save.
  it('rejects duplicate default subscription groups and saves the deduplicated draft', async () => {
    api.groups.mockResolvedValue([{ id: 4, name: 'Default group', platform: 'openai', subscription_type: 'subscription', status: 'active', rate_multiplier: 1 }])
    let resolveSettings!: (value: unknown) => void
    api.get.mockReturnValueOnce(new Promise(resolve => { resolveSettings = resolve }))
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await waitFor(() => expect(api.groups).toHaveBeenCalled())
    await act(async () => {})
    await act(async () => resolveSettings({ default_subscriptions: [{ group_id: 4, validity_days: 30 }, { group_id: 4, validity_days: 60 }] }))
    await tab('users')
    const add = screen.getByText('admin.settings.defaults.addDefaultSubscription')
    const rows = add.closest('.border-t')!.querySelectorAll('.default-sub-delete-btn')
    expect(rows).toHaveLength(2)
    await act(async () => submit())
    await error('admin.settings.defaults.defaultSubscriptionsDuplicate')
    expect(api.update).not.toHaveBeenCalled()
    fireEvent.click(rows[1]!)
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ default_subscriptions: [{ group_id: 4, validity_days: 30 }] })))
  })

  // Notification emails: an absent list is initialized locally and persisted as one settings payload.
  it('adds, edits and disables quota notification recipients before one save', async () => {
    api.get.mockResolvedValue({ account_quota_notify_enabled: false })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('email')
    await act(async () => {})
    const notifyToggle = screen.getByText('admin.settings.quotaNotify.enabled').closest('.flex')!.querySelector('[role="switch"]') as HTMLElement
    fireEvent.click(notifyToggle)
    await waitFor(() => expect(notifyToggle).toHaveAttribute('aria-checked', 'true'))
    fireEvent.click(await screen.findByRole('button', { name: /admin.settings.quotaNotify.addEmail/ }))
    const email = screen.getByPlaceholderText('admin.settings.quotaNotify.emailPlaceholder')
    fireEvent.change(email, { target: { value: 'ops@example.test' } })
    fireEvent.click(screen.getByRole('switch', { name: 'ops@example.test' }))
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ account_quota_notify_emails: [{ email: 'ops@example.test', disabled: true, verified: true }] })))
  })
  // Success/failure/cancellation: SMTP and legacy admin key actions stay independent of global settings.
  it('manages the legacy admin API key and SMTP test flows without saving global settings', async () => {
    api.adminKey.mockResolvedValue({ exists: true, masked_key: 'sk-***1234' })
    api.get.mockResolvedValue({ email_verify_enabled: true, smtp_host: 'smtp.example.test', smtp_port: 587, smtp_username: 'smtp-user', smtp_from_email: 'from@example.test', smtp_from_name: 'Sender', smtp_use_tls: true, smtp_password_configured: true })
    const confirm = vi.spyOn(window, 'confirm')
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'))
    const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    try {
      renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
      await tab('security')
      fireEvent.click(await screen.findByText('adminAccessKeys.legacy'))
      expect(await screen.findByText('sk-***1234')).toBeVisible()
      confirm.mockReturnValueOnce(false)
      fireEvent.click(screen.getByRole('button', { name: 'admin.settings.adminApiKey.regenerate' }))
      expect(api.regenerateKey).not.toHaveBeenCalled()
      confirm.mockReturnValue(true)
      fireEvent.click(screen.getByRole('button', { name: 'admin.settings.adminApiKey.regenerate' }))
      await waitFor(() => expect(api.regenerateKey).toHaveBeenCalledOnce())
      expect(await screen.findByText('generated-admin-key-123456')).toBeVisible()
      expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'success', message: 'admin.settings.adminApiKey.keyGenerated' })
      fireEvent.click(screen.getByRole('button', { name: 'admin.settings.adminApiKey.copyKey' }))
      await waitFor(() => expect(writeText).toHaveBeenCalledWith('generated-admin-key-123456'))
      await waitFor(() => expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ message: 'admin.settings.adminApiKey.keyCopied' }))
      fireEvent.click(screen.getByRole('button', { name: 'admin.settings.adminApiKey.copyKey' }))
      await waitFor(() => expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'error', message: 'common.copyFailed' }))

      api.deleteKey.mockRejectedValueOnce(new Error('delete failed'))
      fireEvent.click(screen.getByRole('button', { name: 'admin.settings.adminApiKey.delete' }))
      await error('delete failed')
      expect(screen.getByText('generated-admin-key-123456')).toBeVisible()
      fireEvent.click(screen.getByRole('button', { name: 'admin.settings.adminApiKey.delete' }))
      await waitFor(() => expect(api.deleteKey).toHaveBeenCalledTimes(2))
      await waitFor(() => expect(screen.queryByText('admin.settings.adminApiKey.title')).not.toBeInTheDocument())

      await tab('email')
      const smtpButton = screen.getByRole('button', { name: 'admin.settings.smtp.testConnection' })
      fireEvent.click(smtpButton)
      await waitFor(() => expect(api.smtpTest).toHaveBeenCalledWith({
        smtp_host: 'smtp.example.test', smtp_port: 587, smtp_username: 'smtp-user', smtp_password: '', smtp_use_tls: true,
      }))
      expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'success', message: 'smtp ok' })
      const password = screen.getByPlaceholderText('admin.settings.smtp.passwordConfiguredPlaceholder')
      fireEvent.keyDown(password, { key: 'a' })
      fireEvent.change(password, { target: { value: 'secret-pass' } })
      fireEvent.click(smtpButton)
      await waitFor(() => expect(api.smtpTest).toHaveBeenLastCalledWith(expect.objectContaining({ smtp_password: 'secret-pass' })))
      api.smtpTest.mockRejectedValueOnce(new Error('smtp down'))
      fireEvent.click(smtpButton)
      await waitFor(() => expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'error', message: 'smtp down' }))

      const send = screen.getByRole('button', { name: 'admin.settings.testEmail.sendTestEmail' })
      expect(send).toBeDisabled()
      fireEvent.change(screen.getByPlaceholderText('admin.settings.testEmail.recipientEmailPlaceholder'), { target: { value: 'ops@example.test' } })
      expect(send).toBeEnabled()
      fireEvent.click(send)
      await waitFor(() => expect(api.sendTestEmail).toHaveBeenCalledWith({
        email: 'ops@example.test', smtp_host: 'smtp.example.test', smtp_port: 587, smtp_username: 'smtp-user',
        smtp_password: 'secret-pass', smtp_from_email: 'from@example.test', smtp_from_name: 'Sender', smtp_use_tls: true,
      }))
      expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'success', message: 'sent ok' })
      api.sendTestEmail.mockRejectedValueOnce(new Error('mail down'))
      fireEvent.click(send)
      await waitFor(() => expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'error', message: 'mail down' }))
      expect(api.update).not.toHaveBeenCalled()
    } finally {
      confirm.mockRestore()
      if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor)
      else Reflect.deleteProperty(navigator, 'clipboard')
    }
  })

  // Success/boundary: cooldown, stream timeout, rectifier and Ollama owners persist independently.
  it('saves cooldown, stream timeout, rectifier and Ollama owner settings independently', async () => {
    api.ollama.mockResolvedValue({ enabled: true, interval_minutes: 60, debounce_minutes: 1 })
    api.updateOllama.mockImplementation(async payload => payload)
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('gateway')
    const card = (title: string) => screen.getByText(title).closest('.card') as HTMLElement

    const overload = card('admin.settings.overloadCooldown.title')
    await waitFor(() => expect(within(overload).getByText('common.save')).toBeEnabled())
    const overloadInput = overload.querySelector('input[type="number"]') as HTMLInputElement
    fireEvent.change(overloadInput, { target: { value: '15' } })
    fireEvent.click(within(overload).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.overloadUpdate).toHaveBeenCalledWith({ enabled: true, cooldown_minutes: 15 }))
    expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ message: 'admin.settings.overloadCooldown.saved' })

    const cooldown429 = card('admin.settings.rateLimit429Cooldown.title')
    const cooldown429Input = cooldown429.querySelector('input[type="number"]') as HTMLInputElement
    fireEvent.change(cooldown429Input, { target: { value: '8' } })
    fireEvent.click(within(cooldown429).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.rl429Update).toHaveBeenCalledWith({ enabled: true, cooldown_seconds: 8 }))
    expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ message: 'admin.settings.rateLimit429Cooldown.saved' })

    const stream = card('admin.settings.streamTimeout.title')
    const streamInputs = stream.querySelectorAll<HTMLInputElement>('input[type="number"]')
    fireEvent.change(streamInputs[1]!, { target: { value: '4' } })
    fireEvent.change(streamInputs[2]!, { target: { value: '15' } })
    fireEvent.click(within(stream).getByRole('combobox'))
    fireEvent.click(await screen.findByRole('option', { name: 'admin.settings.streamTimeout.actionError' }))
    expect(within(stream).queryByText('admin.settings.streamTimeout.tempUnschedMinutes')).not.toBeInTheDocument()
    fireEvent.click(within(stream).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.streamUpdate).toHaveBeenCalledWith({ enabled: true, action: 'error', temp_unsched_minutes: 5, threshold_count: 4, threshold_window_minutes: 15 }))
    expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ message: 'admin.settings.streamTimeout.saved' })

    const rectifier = card('admin.settings.rectifier.title')
    fireEvent.click(within(rectifier).getByText('admin.settings.rectifier.apikeySignature').parentElement!.parentElement!.querySelector('[role="switch"]') as HTMLElement)
    expect(await within(rectifier).findByText(/admin.settings.rectifier.addPattern/)).toBeVisible()
    fireEvent.click(within(rectifier).getByText(/admin.settings.rectifier.addPattern/))
    const patternInput = within(rectifier).getByPlaceholderText('admin.settings.rectifier.apikeyPatternPlaceholder')
    fireEvent.change(patternInput, { target: { value: 'sk-*' } })
    fireEvent.click(within(rectifier).getByText(/admin.settings.rectifier.addPattern/))
    fireEvent.click(within(rectifier).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.rectifierUpdate).toHaveBeenCalledWith({ enabled: true, thinking_signature_enabled: true, thinking_budget_enabled: true, apikey_signature_enabled: true, apikey_signature_patterns: ['sk-*'] }))
    expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ message: 'admin.settings.rectifier.saved' })

    const ollama = screen.getByTestId('ollama-cloud-usage-global-settings')
    const ollamaInputs = ollama.querySelectorAll<HTMLInputElement>('input[type="number"]')
    fireEvent.change(ollamaInputs[0]!, { target: { value: '2' } })
    fireEvent.change(ollamaInputs[1]!, { target: { value: '30' } })
    fireEvent.click(within(ollama).getByTestId('ollama-cloud-usage-global-save'))
    await waitFor(() => expect(api.updateOllama).toHaveBeenCalledWith({ enabled: true, interval_minutes: 30, debounce_minutes: 2 }))
    expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ message: 'admin.settings.ollamaCloudUsage.saved' })
    expect(api.update).not.toHaveBeenCalled()
  })

  // Success/cleanup: beta policy save sends only non-empty whitelist patterns and block fallback metadata.
  it('cleans beta policy rules before saving and preserves block fallback details', async () => {
    api.betaGet.mockResolvedValue({ rules: [{ beta_token: 'context-1m-2025-08-07', action: 'pass', scope: 'all', model_whitelist: ['claude-opus-4-6'], fallback_action: 'filter' }] })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('gateway')
    const beta = screen.getByText('admin.settings.betaPolicy.title').closest('.card') as HTMLElement
    expect(await within(beta).findByText('context-1m-2025-08-07')).toBeVisible()
    const selects = within(beta).getAllByRole('combobox')
    fireEvent.click(selects[0]!)
    fireEvent.click(await screen.findByRole('option', { name: 'admin.settings.betaPolicy.actionBlock' }))
    fireEvent.change(within(beta).getByPlaceholderText('admin.settings.betaPolicy.errorMessagePlaceholder'), { target: { value: 'Blocked beta' } })
    fireEvent.click(within(beta).getByText('admin.settings.betaPolicy.addModelPattern'))
    const patterns = within(beta).getAllByPlaceholderText('admin.settings.betaPolicy.modelPatternPlaceholder')
    fireEvent.change(patterns[patterns.length - 1]!, { target: { value: 'claude-*' } })
    fireEvent.click(within(beta).getByRole('button', { name: 'claude-sonnet-4-6' }))
    const allSelects = within(beta).getAllByRole('combobox')
    fireEvent.click(allSelects[allSelects.length - 1]!)
    fireEvent.click(await screen.findByRole('option', { name: 'admin.settings.betaPolicy.actionBlock' }))
    fireEvent.change(within(beta).getByPlaceholderText('admin.settings.betaPolicy.fallbackErrorMessagePlaceholder'), { target: { value: 'Fallback blocked' } })
    fireEvent.click(within(beta).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.betaUpdate).toHaveBeenCalledWith({ rules: [{
      beta_token: 'context-1m-2025-08-07', action: 'block', scope: 'all', error_message: 'Blocked beta',
      model_whitelist: ['claude-opus-4-6', 'claude-*', 'claude-sonnet-4-6'], fallback_action: 'block', fallback_error_message: 'Fallback blocked',
    }] }))
    expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ message: 'admin.settings.betaPolicy.saved' })
    expect(api.update).not.toHaveBeenCalled()
  })

  // Success/boundary: custom menu ordering, custom endpoints, redirect copy and WeChat mode exclusivity round-trip.
  it('manages custom menu items, endpoints, redirect URLs and WeChat mode toggles', async () => {
    api.get.mockResolvedValue({
      site_name: 'Sub2API', api_base_url: 'https://api.example.test', future_field: 1,
      custom_menu_items: [{ id: 'a', label: 'First', visibility: 'user', url: '/one', sort_order: 0, icon_svg: '', hide_open_button: false }],
      custom_endpoints: [{ name: 'Docs', endpoint: 'https://docs.example.test', description: 'Docs' }],
      linuxdo_connect_enabled: true, wechat_connect_enabled: true, wechat_connect_open_enabled: true,
    })
    const writeText = vi.fn().mockResolvedValue(undefined)
    const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    try {
      renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
      fireEvent.click(await screen.findByText('admin.settings.site.customEndpoints.add'))
      const endpointNames = screen.getAllByPlaceholderText('admin.settings.site.customEndpoints.namePlaceholder')
      fireEvent.change(endpointNames[endpointNames.length - 1]!, { target: { value: 'Status' } })
      const endpointUrls = screen.getAllByPlaceholderText('admin.settings.site.customEndpoints.endpointUrlPlaceholder')
      fireEvent.change(endpointUrls[endpointUrls.length - 1]!, { target: { value: 'https://status.example.test' } })
      const endpointDescriptions = screen.getAllByPlaceholderText('admin.settings.site.customEndpoints.descriptionPlaceholder')
      fireEvent.change(endpointDescriptions[endpointDescriptions.length - 1]!, { target: { value: 'Status page' } })

      fireEvent.click(screen.getByText('admin.settings.customMenu.add'))
      const names = screen.getAllByPlaceholderText('admin.settings.customMenu.namePlaceholder')
      fireEvent.change(names[names.length - 1]!, { target: { value: 'Second' } })
      const urls = screen.getAllByPlaceholderText('admin.settings.customMenu.urlPlaceholder')
      fireEvent.change(urls[urls.length - 1]!, { target: { value: '/two' } })
      fireEvent.click(screen.getByTitle('admin.settings.customMenu.moveUp'))
      fireEvent.click(screen.getByTitle('admin.settings.customMenu.moveDown'))
      submit()
      await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({
        custom_endpoints: [
          { name: 'Docs', endpoint: 'https://docs.example.test', description: 'Docs' },
          { name: 'Status', endpoint: 'https://status.example.test', description: 'Status page' },
        ],
        custom_menu_items: [
          expect.objectContaining({ label: 'First', url: '/one', sort_order: 0 }),
          expect.objectContaining({ label: 'Second', url: '/two', sort_order: 1 }),
        ],
      })))

      await tab('security')
      fireEvent.click(screen.getByText('admin.settings.linuxdo.quickSetCopy'))
      await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://api.example.test/api/v1/auth/oauth/linuxdo/callback'))
      fireEvent.click(screen.getByText('admin.settings.wechatConnect.generateAndCopy'))
      await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://api.example.test/api/v1/auth/oauth/wechat/callback'))
      expect(screen.getByTestId('wechat-connect-redirect-url')).toHaveValue('https://api.example.test/api/v1/auth/oauth/wechat/callback')
      fireEvent.click(screen.getByTestId('wechat-connect-mp-enabled'))
      expect(screen.getByTestId('wechat-connect-mp-enabled')).toHaveAttribute('aria-checked', 'true')
      fireEvent.click(screen.getByTestId('wechat-connect-mobile-enabled'))
      expect(screen.getByTestId('wechat-connect-mp-enabled')).toHaveAttribute('aria-checked', 'false')
      expect(screen.getByTestId('wechat-connect-mobile-enabled')).toHaveAttribute('aria-checked', 'true')
      fireEvent.click(screen.getByTestId('wechat-connect-open-enabled'))
      expect(screen.getByTestId('wechat-connect-open-enabled')).toHaveAttribute('aria-checked', 'false')
    } finally {
      if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor)
      else Reflect.deleteProperty(navigator, 'clipboard')
    }
  })

  it('round-trips Codex client rows and fingerprint signals with legacy JSON normalization', async () => {
    api.get.mockResolvedValue({
      site_name: 'Sub2API',
      codex_cli_only_allow_app_server_clients: true,
      codex_cli_only_blacklist: JSON.stringify([
        { originator: 'curl', ua_contains: ['a', 3, 'b'], skip_engine_fingerprint: true },
        { originator: 5, ua_contains: 'invalid' },
      ]),
      codex_cli_only_whitelist: 'not-json',
      codex_cli_only_engine_fingerprint_signals: JSON.stringify([
        { type: 'header_prefix', match: ['x-codex-', 'x-other-'], required: true },
        { type: 'unknown', match: 'bad', required: false },
      ]),
    })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await screen.findByDisplayValue('Sub2API')
    const state = settingsState()
    expect(state.stateRef.current.codexBlacklistRows).toEqual([
      { originator: 'curl', uaContains: 'a, b', skipEngineFingerprint: true },
      { originator: '', uaContains: '', skipEngineFingerprint: false },
    ])
    expect(state.stateRef.current.codexWhitelistRows).toEqual([])
    expect(state.stateRef.current.codexFingerprintRows).toEqual([
      { type: 'header_prefix', match: 'x-codex- / x-other-', required: true },
      { type: 'header_exact', match: '', required: false },
    ])
    expect(settingsState().codexFingerprintNoRequired).toBe(false)
    await act(async () => {
      state.removeCodexBlacklistRow(1)
      state.addCodexBlacklistRow()
      state.addCodexWhitelistRow()
      state.updatePath(['codexWhitelistRows', 0], { originator: ' app ', uaContains: ' x, , y ', skipEngineFingerprint: true })
      state.addCodexWhitelistRow()
      state.removeCodexWhitelistRow(1)
      state.addCodexFingerprintRow()
      state.updatePath(['codexFingerprintRows', 2, 'match'], 'extra / field')
      state.removeCodexFingerprintRow(2)
    })
    await act(async () => { submit() })
    await waitFor(() => expect(api.update).toHaveBeenCalledOnce())
    expect(api.update.mock.calls[0][0]).toMatchObject({
      codex_cli_only_allow_app_server_clients: true,
      codex_cli_only_blacklist: JSON.stringify([{ originator: 'curl', ua_contains: ['a', 'b'], skip_engine_fingerprint: true }]),
      codex_cli_only_whitelist: JSON.stringify([{ originator: 'app', ua_contains: ['x', 'y'], skip_engine_fingerprint: true }]),
      codex_cli_only_engine_fingerprint_signals: JSON.stringify([{ type: 'header_prefix', match: ['x-codex-', 'x-other-'], required: true }]),
    })
  })

  it('applies Claude prompt block presets, reordering, custom detection and removal', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await screen.findByDisplayValue('Sub2API')
    const state = settingsState()
    const blocks = state.stateRef.current.claudeOAuthSystemPromptBlocks
    expect(blocks).toHaveLength(3)
    const initialExpanded = blocks[0].expanded
    await act(async () => {
      state.toggleClaudeOAuthSystemPromptBlock(0)
      state.toggleClaudeOAuthSystemPromptBlock(99)
      state.moveClaudeOAuthSystemPromptBlock(0, -1)
      state.moveClaudeOAuthSystemPromptBlock(2, 1)
      state.applyClaudeOAuthSystemPromptPreset(0, 'billing')
      state.applyClaudeOAuthSystemPromptPreset(1, 'system')
      state.updatePath(['form', 'claude_oauth_system_prompt'], 'Custom expansion prompt')
      state.applyClaudeOAuthSystemPromptPreset(2, 'expansion')
      state.applyClaudeOAuthSystemPromptPreset(0, '')
      state.applyClaudeOAuthSystemPromptPreset(99, 'billing')
      state.markClaudeOAuthSystemPromptBlockCustom(blocks[0])
    })
    expect(blocks[0].expanded).toBe(!initialExpanded)
    expect(blocks[0]).toMatchObject({ preset: 'billing', text: '{billing_header}', cacheControlEnabled: false, cacheControlTTL: '5m' })
    expect(blocks[1]).toMatchObject({ preset: 'system', cacheControlEnabled: false, cacheControlTTL: '5m' })
    expect(blocks[2]).toMatchObject({ preset: 'expansion', text: 'Custom expansion prompt', cacheControlEnabled: true, cacheControlTTL: '5m' })
    await act(async () => {
      state.moveClaudeOAuthSystemPromptBlock(0, 1)
      state.addClaudeOAuthSystemPromptBlock()
      const added = state.stateRef.current.claudeOAuthSystemPromptBlocks.at(-1)!
      added.text = 'Unrecognized custom block'
      state.markClaudeOAuthSystemPromptBlockCustom(added)
      expect(added.preset).toBe('custom')
      state.removeClaudeOAuthSystemPromptBlock(state.stateRef.current.claudeOAuthSystemPromptBlocks.length - 1)
    })
    expect(blocks[0].preset).toBe('system')
    expect(blocks[1].preset).toBe('billing')
    expect(state.stateRef.current.claudeOAuthSystemPromptBlocks).toHaveLength(3)
    const serialized = JSON.parse(state.stateRef.current.form.claude_oauth_system_prompt_blocks)
    expect(serialized).toHaveLength(3)
    expect(serialized[0]).toMatchObject({ enabled: true, type: 'text' })
    expect(serialized[2]).toMatchObject({ enabled: true, type: 'text', text: 'Custom expansion prompt', cache_control: { type: 'ephemeral', ttl: '5m' } })
    await act(async () => { submit() })
    await waitFor(() => expect(api.update).toHaveBeenCalledOnce())
    expect(JSON.parse(api.update.mock.calls[0][0].claude_oauth_system_prompt_blocks)).toHaveLength(3)
  })

  it('adds and removes subscription defaults per site and auth source, and switches captcha and WeChat modes', async () => {
    api.get.mockResolvedValue({ site_name: 'Sub2API', wechat_connect_open_enabled: true })
    api.groups.mockResolvedValue([
      { id: 10, name: 'Monthly', platform: 'openai', subscription_type: 'subscription', status: 'active', rate_multiplier: 1 },
      { id: 11, name: 'Annual', platform: 'openai', subscription_type: 'subscription', status: 'active', rate_multiplier: 1 },
      { id: 12, name: 'Inactive', platform: 'openai', subscription_type: 'subscription', status: 'inactive', rate_multiplier: 1 },
    ])
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await screen.findByDisplayValue('Sub2API')
    await waitFor(() => expect(api.groups).toHaveBeenCalled())
    await act(async () => {})
    const state = settingsState()
    expect(state.stateRef.current.subscriptionGroups.map(group => group.id)).toEqual([10, 11])
    await act(async () => {
      state.addDefaultSubscription()
      state.addDefaultSubscription()
      state.addDefaultSubscription()
      state.removeDefaultSubscription(0)
      state.addAuthSourceDefaultSubscription('email')
      state.addAuthSourceDefaultSubscription('email')
      state.addAuthSourceDefaultSubscription('email')
      state.removeAuthSourceDefaultSubscription('email', 0)
      state.selectCaptchaProvider('tencent')
      state.selectCaptchaProvider('turnstile')
      state.updatePath(['form', 'wechat_connect_mp_enabled'], true)
      state.updatePath(['form', 'wechat_connect_mobile_enabled'], true)
      state.handleWeChatOpenEnabledChange(true)
      state.handleWeChatMobileEnabledChange(true)
    })
    expect(state.stateRef.current.form.default_subscriptions).toEqual([{ group_id: 11, validity_days: 30 }])
    expect(state.stateRef.current.authSourceDefaults.email.subscriptions).toEqual([{ group_id: 11, validity_days: 30 }])
    expect(state.stateRef.current.form.turnstile_enabled).toBe(true)
    expect(state.stateRef.current.form.tencent_captcha_enabled).toBe(false)
    expect(state.stateRef.current.form.aliyun_captcha_enabled).toBe(false)
    expect(state.stateRef.current.form.wechat_connect_mp_enabled).toBe(false)
    expect(state.stateRef.current.form.wechat_connect_mobile_enabled).toBe(true)
    await act(async () => { submit() })
    await waitFor(() => expect(api.update).toHaveBeenCalledOnce())
    expect(api.update.mock.calls[0][0]).toMatchObject({
      default_subscriptions: [{ group_id: 11, validity_days: 30 }],
      auth_source_default_email_subscriptions: [{ group_id: 11, validity_days: 30 }],
      turnstile_enabled: true,
      tencent_captcha_enabled: false,
      aliyun_captcha_enabled: false,
      wechat_connect_mp_enabled: false,
      wechat_connect_mobile_enabled: true,
    })
  })

  it('covers helper edge cases for tags, headers, redirects, menus and settings tabs', async () => {
    api.get.mockResolvedValue({
      site_name: 'Sub2API',
      api_base_url: 'https://api.example.test',
      registration_email_suffix_whitelist: ['example.com'],
      forwarded_client_ip_headers: ['X-Client-Ip', 7, 'Bad Header'],
      custom_menu_items: [
        { id: 'a', label: 'First', visibility: 'user', url: '/one', sort_order: 0, icon_svg: '' },
        { id: 'b', label: 'Second', visibility: 'user', url: '/two', sort_order: 1, icon_svg: '' },
      ],
      custom_endpoints: [
        { name: 'Docs', endpoint: 'https://docs.example.test', description: 'Docs' },
        { name: 'Status', endpoint: 'https://status.example.test', description: 'Status' },
      ],
      login_agreement_documents: [
        { id: 'terms', title: 'Terms', content_md: 'Terms body' },
        { id: 'privacy', title: 'Privacy', content_md: 'Privacy body' },
      ],
    })
    const writeText = vi.fn().mockResolvedValue(undefined)
    const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    try {
      renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
      await screen.findByDisplayValue('Sub2API')
      const state = settingsState()
      expect(state.stateRef.current.form.forwarded_client_ip_headers).toEqual(['X-Client-Ip'])
      expect(state.stateRef.current.registrationEmailSuffixWhitelistTags).toEqual(['example.com'])
      await act(async () => {
        state.update({ registrationEmailSuffixWhitelistDraft: ' @New.Edu ' })
        state.handleRegistrationEmailSuffixWhitelistDraftInput()
        expect(state.stateRef.current.registrationEmailSuffixWhitelistDraft).toBe('new.edu')
        state.commitRegistrationEmailSuffixWhitelistDraft()
        state.removeRegistrationEmailSuffixWhitelistTag('new.edu')
        state.update({ registrationEmailSuffixWhitelistDraft: '' })
        state.handleRegistrationEmailSuffixWhitelistDraftKeydown({ nativeEvent: { isComposing: true }, key: 'Enter', preventDefault: vi.fn() } as never)
        state.handleRegistrationEmailSuffixWhitelistDraftKeydown({ nativeEvent: { isComposing: false }, key: 'Backspace', preventDefault: vi.fn() } as never)
        state.handleRegistrationEmailSuffixWhitelistPaste({ clipboardData: { getData: () => '   ' }, preventDefault: vi.fn() } as never)

        state.update({ forwardedClientIpHeaderDraft: '' })
        state.commitForwardedClientIpHeaderDraft()
        state.handleForwardedClientIpHeaderKeydown({ nativeEvent: { isComposing: true }, key: 'Enter', preventDefault: vi.fn() } as never)
        state.handleForwardedClientIpHeaderKeydown({ nativeEvent: { isComposing: false }, key: 'Backspace', preventDefault: vi.fn() } as never)
        state.handleForwardedClientIpHeaderPaste({ clipboardData: { getData: () => '  ' }, preventDefault: vi.fn() } as never)
        state.handleForwardedClientIpHeaderPaste({ clipboardData: { getData: () => 'bad header, x-good' }, preventDefault: vi.fn() } as never)
        state.removeForwardedClientIpHeader('X-Good')

        state.addMenuItem()
        state.removeMenuItem(2)
        state.addEndpoint()
        state.removeEndpoint(1)
        state.addLoginAgreementDocument()
        state.removeLoginAgreementDocument(1)
        await state.setAndCopyEmailOAuthRedirectUrl('github')
        await state.setAndCopyEmailOAuthRedirectUrl('google')
        await state.setAndCopyOIDCRedirectUrl()
        state.handleSettingsTabKeydown({ key: 'Escape', preventDefault: vi.fn() } as never, 'general')
        state.handleSettingsTabKeydown({ key: 'End', preventDefault: vi.fn() } as never, 'general')
        expect(state.stateRef.current.activeTab).toBe('backup')
        state.handleSettingsTabKeydown({ key: 'Home', preventDefault: vi.fn() } as never, 'backup')
        expect(state.stateRef.current.activeTab).toBe('general')
      })
      expect(state.stateRef.current.registrationEmailSuffixWhitelistTags).toEqual([])
      expect(state.stateRef.current.form.forwarded_client_ip_headers).toEqual([])
      expect(state.stateRef.current.form.custom_menu_items).toHaveLength(2)
      expect(state.stateRef.current.form.custom_endpoints).toHaveLength(2)
      expect(state.stateRef.current.form.login_agreement_documents).toHaveLength(2)
      expect(state.stateRef.current.form.github_oauth_redirect_url).toBe('https://api.example.test/api/v1/auth/oauth/github/callback')
      expect(state.stateRef.current.form.google_oauth_redirect_url).toBe('https://api.example.test/api/v1/auth/oauth/google/callback')
      expect(state.stateRef.current.form.oidc_connect_redirect_url).toBe('https://api.example.test/api/v1/auth/oauth/oidc/callback')
      await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://api.example.test/api/v1/auth/oauth/oidc/callback'))
      expect(writeText).toHaveBeenCalledWith('https://api.example.test/api/v1/auth/oauth/github/callback')
    } finally {
      if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor)
      else Reflect.deleteProperty(navigator, 'clipboard')
    }
  })

  it('manages payment provider drafts through create, edit, toggle, reorder and conflict guards', async () => {
    const providers = [
      { id: 1, name: 'Existing', provider_key: 'alipay', supported_types: ['alipay'], enabled: true, refund_enabled: true, allow_user_refund: true, sort_order: 0 },
      { id: 2, name: 'Second', provider_key: 'easypay', supported_types: ['wxpay'], enabled: false, refund_enabled: true, allow_user_refund: true, sort_order: 1 },
    ]
    api.get.mockResolvedValue({ site_name: 'Sub2API', payment_enabled: true, payment_enabled_types: ['alipay', 'wxpay'] })
    api.providers.mockResolvedValue({ data: providers })
    api.createProvider.mockResolvedValue({})
    api.updateProvider.mockResolvedValue({})
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('payment')
    await screen.findByText('Existing')
    const state = settingsState()
    await act(async () => {
      state.openCreateProvider()
      expect(state.stateRef.current.showProviderDialog).toBe(true)
      expect(state.stateRef.current.editingProvider).toBeNull()
      state.openEditProvider(state.stateRef.current.providers[1])
      expect(state.stateRef.current.editingProvider?.id).toBe(2)
    })
    await act(async () => {
      await state.handleSaveProvider({ provider_key: 'alipay', supported_types: ['alipay'], enabled: true, name: 'Conflict' })
    })
    await error('admin.settings.payment.enableConflict')
    expect(api.createProvider).not.toHaveBeenCalled()
    await act(async () => {
      state.openCreateProvider()
      await state.handleSaveProvider({ provider_key: 'stripe', supported_types: ['stripe'], enabled: true, name: 'Stripe' })
    })
    expect(api.createProvider).toHaveBeenCalledWith({ provider_key: 'stripe', supported_types: ['stripe'], enabled: true, name: 'Stripe' })
    await act(async () => {
      state.update({ editingProvider: state.stateRef.current.providers[0] })
      await state.handleSaveProvider({ enabled: false })
    })
    expect(api.updateProvider).toHaveBeenCalledWith(1, { enabled: false })

    await act(async () => {
      state.update({ providers: providers.map(provider => ({ ...provider, supported_types: [...provider.supported_types], enabled: provider.id === 2 ? true : provider.enabled })) })
      state.handleToggleType(state.stateRef.current.providers[1], 'alipay')
    })
    await error('admin.settings.payment.enableConflict')
    expect(state.stateRef.current.providers[1].supported_types).toEqual(['wxpay'])
    await act(async () => {
      state.handleToggleType(state.stateRef.current.providers[1], 'stripe')
      state.handleToggleType(state.stateRef.current.providers[1], 'wxpay')
    })
    expect(state.stateRef.current.providers[1].supported_types).toEqual(['stripe'])
    await act(async () => {
      state.handleToggleField(state.stateRef.current.providers[1], 'enabled')
      state.handleToggleField(state.stateRef.current.providers[1], 'enabled')
      state.handleToggleField(state.stateRef.current.providers[1], 'refund_enabled')
      state.handleToggleField(state.stateRef.current.providers[1], 'allow_user_refund')
      state.handleReorderProviders([{ id: 2, sort_order: -1 }, { id: 99, sort_order: 0 }])
    })
    expect(state.stateRef.current.providers[0].id).toBe(2)
    expect(state.stateRef.current.providers[1].id).toBe(1)
    expect(state.stateRef.current.providers[0]).toMatchObject({ enabled: true, refund_enabled: false, allow_user_refund: true })
  })

  it('handles beta presets, quick patterns, fast-policy rules and affiliate helper edges', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await screen.findByDisplayValue('Sub2API')
    const state = settingsState()
    await act(async () => {
      const rule = { beta_token: 'context-1m-2025-08-07', action: 'pass', scope: 'all', error_message: '', model_whitelist: [], fallback_action: 'pass', fallback_error_message: '' }
      state.updatePath(['betaPolicyForm', 'rules'], [rule])
      state.applyBetaPreset(rule, state.betaPresets['context-1m-2025-08-07'][0])
      state.addQuickPattern(rule, 'claude-opus-4-6')
      state.addQuickPattern(rule, 'claude-opus-4-6')
      state.addQuickPattern(rule, 'claude-sonnet-*')
      expect(state.getBetaDisplayName('context-1m-2025-08-07')).toBe('Context 1M')
      expect(state.getBetaDisplayName('custom-token')).toBe('custom-token')
      expect(rule).toMatchObject({ action: 'pass', fallback_action: 'filter', model_whitelist: ['claude-opus-4-6', 'claude-sonnet-*'] })

      state.updatePath(['openaiFastPolicyForm', 'rules'], [])
      state.addOpenAIFastPolicyRule()
      const fastRule = state.stateRef.current.openaiFastPolicyForm.rules[0]
      expect(state.hasOpenAIFastPolicyTargetModels(fastRule)).toBe(false)
      state.addOpenAIFastPolicyModelPattern(fastRule)
      fastRule.model_whitelist![0] = 'gpt-*'
      expect(state.hasOpenAIFastPolicyTargetModels(fastRule)).toBe(true)
      expect(state.openaiFastPolicyActionSummary('pass')).toBe('admin.settings.openaiFastPolicy.summaryAction.pass')
      state.removeOpenAIFastPolicyModelPattern(fastRule, 0)
      expect(fastRule.model_whitelist).toEqual([])
      state.removeOpenAIFastPolicyRule(0)
      expect(state.stateRef.current.openaiFastPolicyForm.rules).toEqual([])

      state.updatePath(['affiliateState', 'selected'], [])
      state.toggleAffiliateSelect(12)
      state.toggleAffiliateSelect(12)
      expect(state.stateRef.current.affiliateState.selected).toEqual([])
      state.updatePath(['affiliateState', 'selected'], [12])
      state.toggleAffiliateSelect(12)
      expect(state.stateRef.current.affiliateState.selected).toEqual([])
      state.toggleAffiliateSelect(15)
      expect(state.stateRef.current.affiliateState.selected).toEqual([15])
      state.updatePath(['affiliateModal', 'selectedUser'], { id: 15, email: 'u@example.test', username: 'u' })
      state.clearSelectedAffiliateUser()
      expect(state.stateRef.current.affiliateModal.selectedUser).toBeNull()
      state.updatePath(['affiliateModal', 'userQuery'], '   ')
      state.onAffiliateUserSearchInput()
      expect(state.stateRef.current.affiliateModal.userResults).toEqual([])
      state.updatePath(['affiliateModal', 'open'], true)
      state.openAffiliateModal({ user_id: 1, email: 'a@example.test', username: 'a', aff_code: 'CODE', aff_code_custom: true, aff_rebate_rate_percent: 25, aff_count: 0 })
      expect(state.stateRef.current.affiliateModal).toMatchObject({ open: true, mode: 'edit', code: 'CODE', rate: '25' })
      state.closeAffiliateModal()
      expect(state.stateRef.current.affiliateModal.open).toBe(false)
      const originalPage = state.stateRef.current.affiliateState.page
      state.changeAffiliatePage(0)
      expect(state.stateRef.current.affiliateState.page).toBe(originalPage)
    })
  })

  it('validates subscriptions, page sizes, WeChat mode, URLs, suffix wildcards and audit retention', async () => {
    api.groups.mockResolvedValue([
      { id: 5, name: 'Pro Monthly', platform: 'openai', status: 'active', subscription_type: 'subscription' },
      { id: 8, name: 'Pro Yearly', platform: 'openai', status: 'active', subscription_type: 'subscription' },
    ])
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await screen.findByDisplayValue('Sub2API')
    const state = settingsState()
    const submitAndSettle = async () => {
      await act(async () => { submit(); await Promise.resolve() })
      await waitFor(() => expect(state.stateRef.current.saving).toBe(false))
    }
    await act(async () => {
      state.updatePath(['form', 'default_subscriptions'], [{ group_id: 5, validity_days: 30 }, { group_id: 5, validity_days: 7 }])
    })
    await submitAndSettle()
    await error('admin.settings.defaults.defaultSubscriptionsDuplicate')
    expect(api.update).not.toHaveBeenCalled()

    await act(async () => {
      state.updatePath(['form', 'default_subscriptions'], [])
      state.updatePath(['authSourceDefaults', 'email', 'subscriptions'], [{ group_id: 8, validity_days: 1 }, { group_id: 8, validity_days: 2 }])
    })
    await submitAndSettle()
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)?.message).toContain('admin.settings.defaults.defaultSubscriptionsDuplicate'))

    await act(async () => {
      state.updatePath(['authSourceDefaults', 'email', 'subscriptions'], [])
      state.updatePath(['form', 'table_default_page_size'], 2)
    })
    await submitAndSettle()
    await error('admin.settings.site.tableDefaultPageSizeRangeError')

    await act(async () => {
      state.updatePath(['form', 'table_default_page_size'], 20)
      state.update({ tablePageSizeOptionsInput: '10, nope' })
    })
    await submitAndSettle()
    await error('admin.settings.site.tablePageSizeOptionsFormatError')

    await act(async () => {
      state.update({ tablePageSizeOptionsInput: '10, 20' })
      state.updatePath(['form', 'channel_monitor_enabled'], true)
      state.updatePath(['form', 'channel_monitor_mode'], 'v1')
      state.updatePath(['form', 'channel_monitor_probe_response_header_timeout_seconds'], 120)
      state.updatePath(['form', 'channel_monitor_probe_total_timeout_seconds'], 30)
    })
    await submitAndSettle()
    await error('admin.settings.features.channelMonitor.probeTimeoutsError')

    await act(async () => {
      state.updatePath(['form', 'channel_monitor_enabled'], false)
      state.updatePath(['form', 'wechat_connect_mp_enabled'], true)
      state.updatePath(['form', 'wechat_connect_mobile_enabled'], true)
    })
    await submitAndSettle()
    await waitFor(() => {
      const message = useAppStore.getState().toasts.at(-1)?.message ?? ''
      expect(message === '公众号和移动应用不能同时启用。' || message.includes('Official Account and Mobile App cannot be enabled at the same time.')).toBe(true)
    })

    await act(async () => {
      state.updatePath(['form', 'wechat_connect_mp_enabled'], false)
      state.updatePath(['form', 'wechat_connect_mobile_enabled'], false)
      state.updatePath(['form', 'frontend_url'], 'javascript:alert(1)')
      state.updatePath(['form', 'doc_url'], 'not-a-url')
      state.updatePath(['form', 'audit_log_retention_days'], Number.NaN)
      state.update({ registrationEmailSuffixWhitelistTags: ['*.example.edu', 'plain.example'] })
    })
    await submitAndSettle()
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({
      frontend_url: '',
      doc_url: '',
      registration_email_suffix_whitelist: ['*.example.edu', '@plain.example'],
      audit_log_retention_days: 180,
    })))
  })

  it('normalizes frontend URL allowlist entries and rejects invalid origins before saving', async () => {
    api.get.mockResolvedValue({
      site_name: 'Sub2API',
      email_verify_enabled: true,
      password_reset_enabled: true,
      frontend_url: 'https://default.example.com',
      frontend_url_allowlist: ['https://mirror.example.com', 'https://sub.example.com:8443/app'],
    })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await screen.findByDisplayValue('Sub2API')
    const state = settingsState()
    const textarea = screen.getByTestId('frontend-url-allowlist-input') as HTMLTextAreaElement
    expect(textarea.value).toBe('https://mirror.example.com\nhttps://sub.example.com:8443/app')
    const submitAndSettle = async () => {
      await act(async () => { submit(); await Promise.resolve() })
      await waitFor(() => expect(state.stateRef.current.saving).toBe(false))
    }
    await act(async () => {
      state.update({ frontendUrlAllowlistInput: [
        'https://mirror.example.com/',
        'https://sub.example.com:8443/app/',
        'https://mirror.example.com',
        '',
      ].join('\n') })
    })
    await submitAndSettle()
    expect(api.update).toHaveBeenCalledWith(expect.objectContaining({
      frontend_url: 'https://default.example.com',
      frontend_url_allowlist: ['https://mirror.example.com', 'https://sub.example.com:8443/app'],
    }))

    api.update.mockClear()
    await act(async () => {
      state.update({ frontendUrlAllowlistInput: 'https://bad.example.com/path?x=1' })
    })
    await submitAndSettle()
    await error('admin.settings.registration.frontendUrlAllowlistInvalid')
    expect(api.update).not.toHaveBeenCalled()
  })

  it('classifies save step-up cancellation, blocking reasons and failures', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await screen.findByDisplayValue('Sub2API')
    const toastCount = useAppStore.getState().toasts.length

    api.update.mockRejectedValueOnce(new StepUpCancelledError())
    await act(async () => { submit() })
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(settingsState().stateRef.current.saving).toBe(false))
    expect(useAppStore.getState().toasts).toHaveLength(toastCount)

    api.update.mockRejectedValueOnce({ code: 'STEP_UP_ADMIN_API_KEY_FORBIDDEN' })
    await act(async () => { submit() })
    await error('stepUp.adminApiKeyForbidden')

    api.update.mockRejectedValueOnce({ reason: 'STEP_UP_TOTP_NOT_ENABLED' })
    await act(async () => { submit() })
    await error('stepUp.notEnabled')

    api.update.mockRejectedValueOnce({ reason: 'STEP_UP_ENABLE_REQUIRES_TOTP' })
    await act(async () => { submit() })
    await error('admin.settings.security.stepUpEnableRequiresTotp')

    api.update.mockRejectedValueOnce(new Error('boom'))
    await act(async () => { submit() })
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)?.message).toContain('boom'))
  })

  it('covers SMTP test, test email and admin API key step-up boundaries', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await screen.findByDisplayValue('Sub2API')
    const state = settingsState()
    await waitFor(() => expect(api.adminKey).toHaveBeenCalled())

    api.smtpTest.mockResolvedValueOnce({ message: '' })
    await act(async () => { await state.testSmtpConnection() })
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)?.message).toContain('admin.settings.smtpConnectionSuccess'))
    api.smtpTest.mockRejectedValueOnce(new Error('smtp down'))
    await act(async () => { await state.testSmtpConnection() })
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)?.message).toContain('smtp down'))

    state.update({ testEmailAddress: '' })
    await act(async () => { await state.sendTestEmail() })
    await error('admin.settings.testEmail.enterRecipientHint')
    state.update({ testEmailAddress: 'admin@example.test' })
    state.updatePath(['form', 'smtp_password'], 'smtp-secret')
    state.update({ smtpPasswordManuallyEdited: true })
    api.sendTestEmail.mockResolvedValueOnce({ message: '' })
    await act(async () => { await state.sendTestEmail() })
    expect(api.sendTestEmail).toHaveBeenCalledWith(expect.objectContaining({ email: 'admin@example.test', smtp_password: 'smtp-secret' }))
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)?.message).toContain('admin.settings.testEmailSent'))
    api.sendTestEmail.mockRejectedValueOnce(new Error('mail down'))
    await act(async () => { await state.sendTestEmail() })
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)?.message).toContain('mail down'))

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    try {
      expect(state.stateRef.current.adminApiKeyExists).toBe(false)
      await act(async () => { await state.regenerateAdminApiKey() })
      expect(api.regenerateKey).not.toHaveBeenCalled()
      confirm.mockReturnValue(true)
      await act(async () => { await state.regenerateAdminApiKey() })
      expect(api.regenerateKey).not.toHaveBeenCalled()

      state.update({ adminApiKeyExists: true })
      api.regenerateKey.mockRejectedValueOnce(new StepUpCancelledError())
      await act(async () => { await state.regenerateAdminApiKey() })
      expect(api.regenerateKey).toHaveBeenCalledTimes(1)
      api.regenerateKey.mockRejectedValueOnce(new Error('regen failed'))
      await act(async () => { await state.regenerateAdminApiKey() })
      await waitFor(() => expect(useAppStore.getState().toasts.at(-1)?.message).toContain('regen failed'))

      confirm.mockReturnValue(false)
      await act(async () => { await state.deleteAdminApiKey() })
      expect(api.deleteKey).not.toHaveBeenCalled()
      confirm.mockReturnValue(true)
      api.deleteKey.mockRejectedValueOnce(new StepUpCancelledError())
      await act(async () => { await state.deleteAdminApiKey() })
      api.deleteKey.mockRejectedValueOnce(new Error('delete failed'))
      await act(async () => { await state.deleteAdminApiKey() })
      await waitFor(() => expect(useAppStore.getState().toasts.at(-1)?.message).toContain('delete failed'))
    } finally {
      confirm.mockRestore()
    }
  })

  it('serializes loaded fast-policy rules, beta rules and rectifier pattern fallbacks', async () => {
    api.get.mockResolvedValue({
      site_name: 'Sub2API',
      openai_fast_policy_settings: {
        future_policy: true,
        rules: [
          { service_tier: 'priority', action: 'block', scope: 'all', user_ids: [5, 6], error_message: 'no fast', model_whitelist: [' gpt-* ', '', ' '], fallback_action: 'block', fallback_error_message: 'fb' },
          { service_tier: 'flex', action: 'pass', scope: 'oauth', error_message: 'ignored', model_whitelist: ['  '], fallback_action: '', fallback_error_message: 'never' },
          { service_tier: 'missing', action: 'filter', scope: 'apikey' },
        ],
      },
    })
    api.rectifierGet.mockResolvedValue({ enabled: true, thinking_signature_enabled: true, thinking_budget_enabled: true, apikey_signature_enabled: true, apikey_signature_patterns: null })
    api.rectifierUpdate.mockResolvedValue({ enabled: true, thinking_signature_enabled: true, thinking_budget_enabled: true, apikey_signature_enabled: false, apikey_signature_patterns: null })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await screen.findByDisplayValue('Sub2API')
    const state = settingsState()
    await waitFor(() => expect(state.stateRef.current.openaiFastPolicyForm.rules).toHaveLength(3))
    await waitFor(() => expect(state.stateRef.current.rectifierForm.apikey_signature_patterns).toEqual([]))

    state.updatePath(['openaiFastPolicyForm', 'rules', 2, 'model_whitelist'], undefined as any)
    state.addOpenAIFastPolicyModelPattern(state.stateRef.current.openaiFastPolicyForm.rules[2])
    expect(state.stateRef.current.openaiFastPolicyForm.rules[2].model_whitelist).toEqual([''])
    state.updatePath(['openaiFastPolicyForm', 'rules', 2, 'model_whitelist'], undefined as any)

    state.updatePath(['betaPolicyForm', 'rules'], [
      { beta_token: 'context-1m-2025-08-07', action: 'pass', scope: 'all', error_message: '', model_whitelist: undefined as any, fallback_action: 'pass', fallback_error_message: '' },
      { beta_token: 'fast-mode-2026-02-01', action: 'block', scope: 'oauth', error_message: 'blocked', model_whitelist: ['claude-*', ' '], fallback_action: 'block', fallback_error_message: 'fb' },
      { beta_token: 'custom', action: 'pass', scope: 'all', error_message: '', model_whitelist: ['m'], fallback_action: '', fallback_error_message: 'never' },
      { beta_token: 'empty', action: 'pass', scope: 'all', error_message: '', model_whitelist: ['  '], fallback_action: 'block', fallback_error_message: 'ignored' },
    ] as any)
    state.addQuickPattern(state.stateRef.current.betaPolicyForm.rules[0], 'claude-opus-4-6')
    expect(state.stateRef.current.betaPolicyForm.rules[0].model_whitelist).toEqual(['claude-opus-4-6'])
    api.betaUpdate.mockImplementation(async payload => ({ rules: payload.rules }))
    await act(async () => { await state.saveBetaPolicySettings() })
    expect(api.betaUpdate).toHaveBeenCalledWith({
      rules: [
        expect.objectContaining({ beta_token: 'context-1m-2025-08-07', model_whitelist: ['claude-opus-4-6'], fallback_action: 'pass', fallback_error_message: undefined }),
        expect.objectContaining({ beta_token: 'fast-mode-2026-02-01', model_whitelist: ['claude-*'], fallback_action: 'block', fallback_error_message: 'fb' }),
        expect.objectContaining({ beta_token: 'custom', model_whitelist: ['m'], fallback_action: 'pass', fallback_error_message: undefined }),
        expect.objectContaining({ beta_token: 'empty', model_whitelist: undefined, fallback_action: undefined, fallback_error_message: undefined }),
      ],
    })

    state.updatePath(['rectifierForm', 'apikey_signature_patterns'], [' a ', '', 'b'])
    await act(async () => { await state.saveRectifierSettings() })
    expect(api.rectifierUpdate).toHaveBeenCalledWith(expect.objectContaining({ apikey_signature_patterns: [' a ', 'b'] }))
    expect(state.stateRef.current.rectifierForm.apikey_signature_patterns).toEqual([])

    state.updatePath(['openaiFastPolicyForm', 'rules'], [
      { service_tier: 'priority', action: 'block', scope: 'all', user_ids: [5, 6], error_message: 'no', model_whitelist: [' gpt-* ', ' '], fallback_action: 'block', fallback_error_message: 'fb' },
      { service_tier: 'flex', action: 'pass', scope: 'oauth', user_ids: [], error_message: 'ignored', model_whitelist: [' '], fallback_action: '', fallback_error_message: 'never' },
      { service_tier: 'missing', action: 'filter', scope: 'apikey', model_whitelist: undefined as any },
    ] as any)
    await act(async () => { submit() })
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({
      openai_fast_policy_settings: {
        future_policy: true,
        rules: [
          expect.objectContaining({ user_ids: [5, 6], error_message: 'no', model_whitelist: ['gpt-*'], fallback_action: 'block', fallback_error_message: 'fb' }),
          expect.objectContaining({ user_ids: undefined, error_message: undefined, model_whitelist: undefined, fallback_action: undefined, fallback_error_message: undefined }),
          expect.objectContaining({ service_tier: 'missing', user_ids: undefined, error_message: undefined, model_whitelist: undefined, fallback_action: undefined, fallback_error_message: undefined }),
        ],
      },
    })))
  })

  it('covers payment provider defaults, deletion failures, affiliate confirmations and DingTalk policy flags', async () => {
    const providers = [
      { id: 1, name: 'Alipay', provider_key: 'alipay', supported_types: ['alipay'], enabled: true, refund_enabled: true, allow_user_refund: true, sort_order: 0 },
      { id: 2, name: 'WeChat', provider_key: 'wxpay', supported_types: null as any, enabled: false, refund_enabled: false, allow_user_refund: false, sort_order: undefined },
    ]
    api.get.mockResolvedValue({
      site_name: 'Sub2API',
      payment_enabled: true,
      payment_enabled_types: ['alipay', 'wxpay'],
      affiliate_enabled: false,
      dingtalk_connect_corp_restriction_policy: 'internal_only',
      dingtalk_connect_bypass_registration: true,
      dingtalk_connect_sync_corp_email: true,
      dingtalk_connect_sync_display_name: true,
      dingtalk_connect_sync_dept: true,
    })
    api.providers.mockResolvedValue({ data: providers })
    api.createProvider.mockResolvedValue({})
    api.updateProvider.mockResolvedValue({})
    api.deleteProvider.mockResolvedValue({})
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await screen.findByDisplayValue('Sub2API')
    await tab('payment')
    await screen.findByText('Alipay')
    const state = settingsState()
    await waitFor(() => expect(state.stateRef.current.providers).toHaveLength(2))
    expect(state.stateRef.current.providers[1].supported_types).toEqual([])

    await act(async () => { await state.handleSaveProvider({ provider_key: 'wxpay', enabled: true, name: 'WeChat New' }) })
    expect(api.createProvider).toHaveBeenCalledWith({ provider_key: 'wxpay', enabled: true, name: 'WeChat New' })

    await act(async () => {
      state.updatePath(['providers', 1, 'supported_types'], undefined as any)
      state.handleToggleField(state.stateRef.current.providers[1], 'enabled')
      state.handleToggleType(state.stateRef.current.providers[1], 'stripe')
    })
    expect(state.stateRef.current.providers[1]).toMatchObject({ enabled: true, supported_types: ['stripe'] })

    api.createProvider.mockClear()
    await act(async () => { await state.handleSaveProvider({ provider_key: 'alipay', supported_types: ['alipay'], enabled: true, name: 'Conflict2' }) })
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)?.message).toContain('admin.settings.payment.enableConflict'))
    expect(api.createProvider).not.toHaveBeenCalled()

    state.update({ providers: [
      { ...state.stateRef.current.providers[0], enabled: false },
      { ...state.stateRef.current.providers[1], sort_order: undefined },
    ] })
    await act(async () => { submit() })
    await waitFor(() => expect(api.updateProvider).toHaveBeenCalledWith(1, { enabled: false }))

    api.updateProvider.mockRejectedValueOnce(new Error('update provider failed'))
    state.update({ providers: [{ ...state.stateRef.current.providers[0], refund_enabled: false }] })
    await act(async () => { submit() })
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)?.message).toContain('update provider failed'))

    await act(async () => { await state.handleDeleteProvider() })
    expect(api.deleteProvider).not.toHaveBeenCalled()
    state.confirmDeleteProvider(state.stateRef.current.providers[0])
    api.deleteProvider.mockRejectedValueOnce(new Error('delete provider failed'))
    await act(async () => { await state.handleDeleteProvider() })
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)?.message).toContain('delete provider failed'))
    state.confirmDeleteProvider(state.stateRef.current.providers[0])
    await act(async () => { await state.handleDeleteProvider() })
    await waitFor(() => expect(api.deleteProvider).toHaveBeenCalled())

    state.update({ providers: [{ ...state.stateRef.current.providers[0], provider_key: 'alipay', enabled: true }] })
    await act(async () => { state.togglePaymentType('alipay') })
    expect(state.stateRef.current.form.payment_enabled_types).not.toContain('alipay')
    expect(state.stateRef.current.providers[0].enabled).toBe(false)

    await act(async () => {
      state.updatePath(['affiliateState', 'selected'], [])
      state.openAffiliateBatchModal()
      expect(state.stateRef.current.affiliateBatchModal.open).toBe(false)
      state.updatePath(['affiliateState', 'selected'], [1, 2])
      state.openAffiliateBatchModal()
      state.updatePath(['affiliateBatchModal', 'rate'], 'bad')
      await state.submitAffiliateBatchModal()
    })
    await error('admin.settings.features.affiliate.modal.errorBadRate')
    await act(async () => {
      state.updatePath(['affiliateBatchModal', 'rate'], '')
      api.affiliateBatch.mockRejectedValueOnce(new Error('batch failed'))
      await state.submitAffiliateBatchModal()
    })
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)?.message).toContain('batch failed'))
    await act(async () => {
      api.affiliateBatch.mockResolvedValueOnce({})
      state.updatePath(['affiliateBatchModal', 'rate'], 15)
      await state.submitAffiliateBatchModal()
    })
    expect(api.affiliateBatch).toHaveBeenLastCalledWith({ user_ids: [1, 2], aff_rebate_rate_percent: 15 })

    await act(async () => {
      state.updatePath(['affiliateModal', 'mode'], 'add')
      state.updatePath(['affiliateModal', 'selectedUser'], null)
      state.updatePath(['affiliateModal', 'code'], '')
      state.updatePath(['affiliateModal', 'rate'], '')
      await state.submitAffiliateModal()
    })
    await error('admin.settings.features.affiliate.modal.errorEmpty')
    api.affiliateUpdate.mockResolvedValue({})
    await act(async () => {
      state.updatePath(['affiliateModal', 'mode'], 'add')
      state.updatePath(['affiliateModal', 'selectedUser'], { id: 5, email: 'u@example.test', username: 'u' })
      state.updatePath(['affiliateModal', 'code'], ' abcd ')
      state.updatePath(['affiliateModal', 'rate'], '20')
      await state.submitAffiliateModal()
    })
    expect(api.affiliateUpdate).toHaveBeenLastCalledWith(5, { aff_code: 'ABCD', aff_rebate_rate_percent: 20 })
    await act(async () => {
      state.updatePath(['affiliateModal', 'mode'], 'edit')
      state.updatePath(['affiliateModal', 'editingEntry'], { user_id: 6, email: 'e@example.test', username: 'u', aff_code_custom: true, aff_code: 'OLD', aff_rebate_rate_percent: 10, aff_count: 0 } as any)
      state.updatePath(['affiliateModal', 'code'], '')
      state.updatePath(['affiliateModal', 'rate'], '')
      await state.submitAffiliateModal()
    })
    expect(api.affiliateUpdate).toHaveBeenLastCalledWith(6, { clear_rebate_rate: true })

    await act(async () => { await state.handleAffiliateConfirm() })
    api.affiliateClear.mockResolvedValue({})
    await act(async () => {
      state.askResetAffiliateUser({ user_id: 9, email: '', username: 'x', aff_code_custom: false, aff_code: '', aff_rebate_rate_percent: null, aff_count: 0 } as any)
      await state.handleAffiliateConfirm()
    })
    expect(api.affiliateClear).toHaveBeenCalledWith(9)

    await act(async () => { state.updatePath(['form', 'dingtalk_connect_corp_restriction_policy'], 'none')})
    await waitFor(() => expect(state.stateRef.current.form.dingtalk_connect_bypass_registration).toBe(false))
    expect(state.stateRef.current.form.dingtalk_connect_sync_corp_email).toBe(false)
    expect(state.stateRef.current.form.dingtalk_connect_sync_display_name).toBe(false)
    expect(state.stateRef.current.form.dingtalk_connect_sync_dept).toBe(false)
  })


  // Success/failure: optional gateway reads fail safe and a rejected stream write retries cleanly.
  it('keeps fail-safe gateway defaults when optional reads fail and retries stream writes', async () => {
    api.overloadGet.mockRejectedValue(new Error('offline'))
    api.rl429Get.mockRejectedValue(new Error('offline'))
    api.streamGet.mockRejectedValue(new Error('offline'))
    api.streamUpdate.mockRejectedValueOnce(new Error('rejected'))
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('gateway')
    const state = settingsState()
    await waitFor(() => expect(state.stateRef.current.streamTimeoutLoading).toBe(false))
    expect(state.stateRef.current.overloadCooldownLoading).toBe(false)
    expect(state.stateRef.current.rateLimit429CooldownLoading).toBe(false)
    expect(state.stateRef.current.overloadCooldownForm).toMatchObject({ enabled: true, cooldown_minutes: 10 })
    expect(state.stateRef.current.rateLimit429CooldownForm).toMatchObject({ enabled: true, cooldown_seconds: 5 })
    expect(state.stateRef.current.streamTimeoutForm).toMatchObject({ enabled: true, action: 'temp_unsched', temp_unsched_minutes: 5, threshold_count: 3, threshold_window_minutes: 10 })
    const stream = screen.getByText('admin.settings.streamTimeout.title').closest('.card') as HTMLElement
    fireEvent.click(within(stream).getByRole('combobox'))
    fireEvent.click(await screen.findByRole('option', { name: 'admin.settings.streamTimeout.actionError' }))
    fireEvent.click(within(stream).getByRole('button', { name: 'common.save' }))
    await error('rejected')
    expect(state.stateRef.current.streamTimeoutForm.action).toBe('error')
    expect(state.stateRef.current.streamTimeoutSaving).toBe(false)
    fireEvent.click(within(stream).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.streamUpdate).toHaveBeenLastCalledWith({ enabled: true, action: 'error', temp_unsched_minutes: 5, threshold_count: 3, threshold_window_minutes: 10 }))
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'success', message: 'admin.settings.streamTimeout.saved' }))
  })

  // Failure/cancellation: legacy rectifier null patterns normalize and failed beta saves retain drafts.
  it('normalizes legacy rectifier patterns and preserves beta drafts when saving fails', async () => {
    api.rectifierGet.mockResolvedValue({ enabled: true, thinking_signature_enabled: true, thinking_budget_enabled: true, apikey_signature_enabled: true, apikey_signature_patterns: null })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('gateway')
    const state = settingsState()
    await waitFor(() => expect(state.stateRef.current.rectifierForm.apikey_signature_patterns).toEqual([]))
    state.updatePath(['rectifierForm', 'apikey_signature_patterns'], [' sk-* ', '', '  '])
    await act(async () => { await state.saveRectifierSettings() })
    expect(api.rectifierUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ apikey_signature_patterns: [' sk-* '] }))
    state.updatePath(['betaPolicyForm', 'rules'], [{ beta_token: 'context-1m-2025-08-07', action: 'pass', scope: 'oauth', error_message: 'No', model_whitelist: [' claude-opus-4-6 ', ''], fallback_action: 'block', fallback_error_message: 'Fallback' }] as any)
    api.betaUpdate.mockRejectedValueOnce(new Error('rejected'))
    await act(async () => { await state.saveBetaPolicySettings() })
    expect(state.stateRef.current.betaPolicyForm.rules[0].model_whitelist).toEqual([' claude-opus-4-6 ', ''])
    expect(state.stateRef.current.betaPolicySaving).toBe(false)
    api.betaUpdate.mockResolvedValueOnce({ rules: [] })
    await act(async () => { await state.saveBetaPolicySettings() })
    expect(api.betaUpdate).toHaveBeenLastCalledWith({ rules: [expect.objectContaining({ model_whitelist: [' claude-opus-4-6 '] })] })
    expect(state.stateRef.current.betaPolicyForm.rules).toEqual([])
  })

  // Failure/boundary: failed web-search writes retain drafts and numeric quotas normalize on retry.
  it('keeps web-search drafts after failed saves and normalizes numeric quotas on retry', async () => {
    api.webGet.mockRejectedValueOnce(new Error('offline'))
    api.webUpdate.mockRejectedValueOnce(new Error('rejected'))
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('features')
    const state = settingsState()
    await waitFor(() => expect(state.stateRef.current.loading).toBe(false))
    state.updatePath(['webSearchConfig', 'providers'], [{ type: 'brave', api_key: ' key ', quota_limit: '100' as any, quota_used: 25, subscribed_at: '2026-01-02' as any, proxy_url: ' http://proxy.example.test:8080 ' }])
    await act(async () => { submit() })
    await error('rejected')
    expect(state.stateRef.current.webSearchConfig.providers[0].api_key).toBe(' key ')
    expect(state.stateRef.current.webSearchConfig.providers[0].quota_limit).toBe('100')
    api.webUpdate.mockResolvedValueOnce({ enabled: true, providers: [] })
    await act(async () => { submit() })
    await waitFor(() => expect(api.webUpdate).toHaveBeenLastCalledWith({ enabled: false, providers: [expect.objectContaining({ type: 'brave', api_key: ' key ', quota_limit: 100, quota_used: 25, proxy_url: ' http://proxy.example.test:8080 ' })] }))
  })

  // Failure/side effect: provider reorder failures reload server order and empty deletion is forbidden.
  it('surfaces provider reorder failures, reloads server order, and forbids an empty delete', async () => {
    api.get.mockResolvedValue({ site_name: 'Sub2API', payment_enabled: true, payment_enabled_types: ['alipay'] })
    api.providers.mockResolvedValue({ data: [{ id: 9, name: 'Provider', provider_key: 'alipay', enabled: true, refund_enabled: true, allow_user_refund: true, supported_types: ['alipay'], sort_order: 0 }] })
    api.updateProvider.mockRejectedValueOnce(new Error('rejected'))
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('payment')
    await screen.findByText('Provider')
    const state = settingsState()
    await act(async () => { state.handleReorderProviders([{ id: 9, sort_order: 4 }]) })
    expect(state.stateRef.current.providers[0].sort_order).toBe(4)
    await act(async () => { submit() })
    await error('rejected')
    await waitFor(() => expect(api.updateProvider).toHaveBeenCalledWith(9, { sort_order: 4 }))
    await waitFor(() => expect(api.providers).toHaveBeenCalledTimes(2))
    expect(state.stateRef.current.providers[0].sort_order).toBe(0)
    await act(async () => { await state.handleDeleteProvider() })
    expect(api.deleteProvider).not.toHaveBeenCalled()
    state.confirmDeleteProvider(state.stateRef.current.providers[0])
    api.deleteProvider.mockRejectedValueOnce(new Error('rejected'))
    await act(async () => { await state.handleDeleteProvider() })
    expect(state.stateRef.current.showDeleteProviderDialog).toBe(true)
    api.deleteProvider.mockResolvedValueOnce({})
    await act(async () => { await state.handleDeleteProvider() })
    expect(state.stateRef.current.showDeleteProviderDialog).toBe(false)
  })

  // Copy: email domain quota and empty-whitelist behavior are documented in both locales.
  it('documents the email domain quota and empty-whitelist behavior in both locales', () => {
    expect(zhCommon.auth.emailDomainRegistrationLimit).toContain('主流邮箱')
    expect(zhCommon.auth.emailDomainRegistrationLimit).toContain('联系客服')
    expect(enCommon.auth.emailDomainRegistrationLimit).toContain('mainstream email')
    expect(enCommon.auth.emailDomainRegistrationLimit).toContain('contact support')
    expect(zhSettings.settings.registration.emailSuffixWhitelistHint).toContain('留空则不限制')
    expect(enSettings.settings.registration.emailSuffixWhitelistHint).toContain('leave empty for no restriction')
    expect(zhSettings.settings.registration.emailDomainQuotaHint).toContain('其他可注册主域名各限注册一个账户')
    expect(zhSettings.settings.registration.emailDomainQuotaHint).toContain('关闭时非白名单域名直接拒绝')
    expect(enSettings.settings.registration.emailDomainQuotaHint).toContain('one account')
    expect(enSettings.settings.registration.emailDomainQuotaHint).toContain('When disabled')
  })

  // Success/boundary: platform pricing fallbacks save without changing routing fallbacks.
  it('loads and saves platform pricing fallbacks without changing routing fallbacks', async () => {
    const saved = { openai: 'gpt-6.1-sol', command_code: 'gpt-6.1-terra' }
    api.get.mockResolvedValue({ ...saved && { site_name: 'Sub2API' }, pricing_fallback_models: saved, enable_model_fallback: false, fallback_model_openai: 'gpt-4o' })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('gateway')
    const state = settingsState()
    await waitFor(() => expect(state.stateRef.current.pricingFallbackLoaded).toBe(true))
    expect(state.stateRef.current.form.pricing_fallback_models).toEqual(saved)
    const edited = { ...saved, openai: '', cline: 'claude-opus-4-8' }
    await act(async () => { state.updatePath(['form', 'pricing_fallback_models'], edited)})
    await act(async () => { submit() })
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({
      pricing_fallback_models: edited,
      enable_model_fallback: false,
      fallback_model_openai: 'gpt-4o',
    })))
  })

  // Forbidden side effect: legacy visible payment method controls remain absent.
  it('does not render legacy visible payment method controls', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('payment')
    expect(screen.queryByText('可见方式')).toBeNull()
    expect(screen.queryByText('支付来源')).toBeNull()
  })

  // Copy/success: payment guidance links point to current payment docs in both locales.
  it('links payment guidance to README sections instead of removed payment docs', async () => {
    api.get.mockResolvedValue({ site_name: 'Sub2API', payment_enabled: true, payment_enabled_types: ['alipay'] })
    const originalLanguage = i18next.language
    try {
      i18next.language = 'zh'
      const first = renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
      await tab('payment')
      const zhLinks = screen.getAllByRole('link').filter(link => link.getAttribute('href')?.includes('docs/PAYMENT'))
      expect(zhLinks.map(link => link.getAttribute('href'))).toEqual([
        'https://github.com/luckykuang/sub2api-plus/blob/main/docs/PAYMENT_CN.md',
        'https://github.com/luckykuang/sub2api-plus/blob/main/docs/PAYMENT_CN.md#支持的支付方式',
      ])
      first.unmount()

      i18next.language = 'en'
      renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
      await tab('payment')
      const enLinks = screen.getAllByRole('link').filter(link => link.getAttribute('href')?.includes('docs/PAYMENT'))
      expect(enLinks.map(link => link.getAttribute('href'))).toEqual([
        'https://github.com/luckykuang/sub2api-plus/blob/main/docs/PAYMENT.md',
        'https://github.com/luckykuang/sub2api-plus/blob/main/docs/PAYMENT.md#supported-payment-methods',
      ])
    } finally {
      i18next.language = originalLanguage
    }
  })

  // Forbidden side effect: legacy visible payment fields are never submitted.
  it('does not submit legacy visible payment method settings', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('payment')
    await act(async () => { submit() })
    await waitFor(() => expect(api.update).toHaveBeenCalledOnce())
    const payload = api.update.mock.calls[0][0]
    for (const field of ['payment_visible_method_alipay_source', 'payment_visible_method_wxpay_source', 'payment_visible_method_alipay_enabled', 'payment_visible_method_wxpay_enabled']) {
      expect(payload).not.toHaveProperty(field)
    }
  })

  // Success/copy: translated upload and remove labels reach the payment help image uploader.
  it('passes translated upload and remove labels to the payment help image uploader', async () => {
    api.get.mockResolvedValue({ site_name: 'Sub2API', payment_enabled: true, payment_help_image_url: 'https://example.test/help.png' })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await tab('payment')
    const label = await screen.findByText('admin.settings.payment.helpImage')
    const container = label.parentElement as HTMLElement
    expect(within(container).getByText('admin.settings.site.uploadImage')).toBeInTheDocument()
    expect(within(container).getByText('admin.settings.site.remove')).toBeInTheDocument()
  })
})
