import { useAppStore } from '@/stores/app'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import SettingsPage from '../SettingsPage'
import { renderWithQuery } from '../testUtils'

const api = vi.hoisted(() => ({ identity: vi.fn(), updateIdentity: vi.fn(), get: vi.fn(), update: vi.fn(), checkUpdates: vi.fn(), rollbackVersions: vi.fn(), list: vi.fn(), getS3: vi.fn(), getSchedule: vi.fn(), updateS3: vi.fn(), updateSchedule: vi.fn(), templates: vi.fn(), updateTemplate: vi.fn() }))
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
      getEmailTemplates: api.templates,
      getEmailTemplate: vi.fn().mockResolvedValue({ subject: 'Verify', html: '<p>Code</p>', placeholders: ['verification_code'] }),
      previewEmailTemplate: vi.fn().mockResolvedValue({ subject: 'Preview', html: '<p>Preview</p>' }),
      updateEmailTemplate: api.updateTemplate,
      restoreOfficialEmailTemplate: vi.fn(),
    },
    groups: { ...actual.adminAPI.groups, getAll: vi.fn().mockResolvedValue([]) },
    proxies: { ...actual.adminAPI.proxies, list: vi.fn().mockResolvedValue({ items: [] }) },
    payment: { ...actual.adminAPI.payment, getProviders: vi.fn().mockResolvedValue({ items: [] }) },
  } }
})
vi.mock('@/api/admin/adminAccessKeys', async importOriginal => ({ ...(await importOriginal<typeof import('@/api/admin/adminAccessKeys')>()), list: vi.fn().mockResolvedValue({ items: [], permissions: [] }), create: vi.fn().mockResolvedValue({ key: 'once', item: { id: 'key-1' } }) }))
vi.mock('@/api/admin/groups', async importOriginal => ({ ...(await importOriginal<typeof import('@/api/admin/groups')>()), getAllIncludingInactive: vi.fn().mockResolvedValue([]) }))
vi.mock('@/api/admin/codexCliRuntime', () => ({ getCodexCLIRuntime: vi.fn().mockResolvedValue({ target_version: '0.177.3', installed_version: '', path: '', source: '', source_verified: false, platform: 'linux-arm64', installed: false, version_match: false, can_install: true, execution_available: false, bridge_enabled: false, unavailable_code: 'not_installed' }), installCodexCLI: vi.fn(), updateCodexCLIBridge: vi.fn() }))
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
vi.mock('@/lib/vueStepUp', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/vueStepUp')>()), useStepUp: () => ({ run: (action: () => unknown) => action(), dialog: null }) }))
vi.mock('@/components/auth/TotpStepUpDialog', () => ({ default: () => null }))

describe('admin SettingsView payment visible method controls', { timeout: 30_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAppStore.getState().clearAllToasts()
    api.get.mockResolvedValue({ site_name: 'Sub2API', future_field: { retained: true }, smtp_host: 'mail.example.test', gateway_ingress_timeouts: [] })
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
  })
  afterEach(() => useAppStore.getState().clearAllToasts())
  // Round-trip unknown fields and other tabs. Unchanged gateway rules must be omitted to avoid replacing a concurrent edit.
  // A broken template list cannot initialize a template, but the global draft
  // must remain usable when navigating back. Switching tabs must never save.
  it('handles a missing email template list without losing the site draft', async () => {
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
    fireEvent.change(await screen.findByDisplayValue('Sub2API'), { target: { value: 'Draft site' } })
    fireEvent.click(screen.getByRole('tab', { name: 'admin.settings.tabs.email' }))
    expect(await screen.findByText('admin.settings.emailTemplates.empty')).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: 'admin.settings.tabs.general' }))
    expect(screen.getByDisplayValue('Draft site')).toBeVisible()
    expect(api.update).not.toHaveBeenCalled()
  })
  it('retains unknown fields and fields owned by other tabs when saving', async () => {
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
    const input = await screen.findByLabelText('admin.settings.site.siteName')
    fireEvent.change(input, { target: { value: 'Renamed' } })
    fireEvent.click(screen.getByText('admin.settings.saveSettings'))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ site_name: 'Renamed', future_field: { retained: true }, smtp_host: 'mail.example.test' })))
    expect(api.update.mock.calls[0][0]).not.toHaveProperty('gateway_ingress_timeouts')
  })
  // Ownership: structured editors save through the global settings owner and preserve unknown fields.
  it('edits OpenAI Fast policy rules without a raw JSON editor', async () => {
    api.get.mockResolvedValue({ site_name: 'Sub2API', future_field: { retained: true }, openai_fast_policy_settings: { rules: [], future_policy: true } })
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('tab', { name: 'admin.settings.tabs.features' }))
    expect(screen.queryByLabelText('openai_fast_policy_settings')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('admin.settings.openaiFastPolicy.addRule'))
    fireEvent.click(screen.getByText('admin.settings.saveSettings'))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ openai_fast_policy_settings: expect.objectContaining({ future_policy: true, rules: [expect.objectContaining({ action: 'filter' })] }) })))
  })
  // Ownership: the backup tab has its own fetch/save surface and must not invoke global settings update.
  it('mounts the backup owner independently of global settings', async () => {
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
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
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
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
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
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
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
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
  const error = (message: string) => waitFor(() => expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'error', message }))
  it('keeps all security and gateway sections in the scroll area while tabs and saving remain outside', async () => {
    const { container } = renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
    const first = await screen.findByRole('tab', { name: 'admin.settings.tabs.general' })
    const body = screen.getByRole('tabpanel')
    expect(body).not.toContainElement(first)
    expect(body).not.toContainElement(container.querySelector('[data-test="settings-save-bar"]'))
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
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
    expect(await screen.findByRole('alert')).toHaveTextContent('admin.settings.failedToLoad')
    expect(screen.queryByText('admin.settings.saveSettings')).toBeNull()
    fireEvent.click(screen.getByText('common.retry'))
    expect(await screen.findByDisplayValue('Sub2API')).toBeVisible()
    expect(api.update).not.toHaveBeenCalled()
  })

  // General settings: round-trip visible switches, preserve menu identity and
  // unknown metadata when reordering, validate bounds before any write.
  it('submits the compact home page toggle', async () => {
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
    fireEvent.click(await screen.findByTestId('compact-home-toggle'))
    await tab('agreement')
    submit()
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ compact_home_enabled: true })))
  })
  it('loads and saves the open button visibility for each custom menu', async () => {
    const first = { id: 'a', label: 'First', visibility: 'user', url: '/one', sort_order: 0, icon_svg: '', hide_open_button: true, page_slug: 'one' }
    const last = { ...first, id: 'b', label: 'Second', hide_open_button: false, sort_order: 1 }
    api.get.mockResolvedValue({ custom_menu_items: [first, last] })
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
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
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
    fireEvent.change(await screen.findByLabelText('admin.settings.site.tableDefaultPageSize'), { target: { value: '1000' } })
    fireEvent.change(screen.getByLabelText('admin.settings.site.tablePageSizeOptions'), { target: { value: '1000, 20,, 5, 20' } })
    submit()
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ table_default_page_size: 1000, table_page_size_options: [5, 20, 1000] })))
  })
  it.each(['', '4, 5', '10,1001', '10.5,20', '10,a'])('rejects invalid page sizes %s across tabs without overwriting the draft', async value => {
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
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
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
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
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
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
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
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
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
    await tab('agreement')
    submit()
    await error('admin.settings.agreementEditor.' + reason)
    expect(api.update).not.toHaveBeenCalled()
  })

  // Pending identity changes must survive navigation and a rejected save.
  // Never commit the global draft if the identity update failed.
  async function editIdentity() {
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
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
    const { container } = renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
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
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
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
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
    await tab('gateway')
    fireEvent.click(await screen.findByTestId('pricing-fallback-restore'))
    await act(async () => submit())
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ pricing_fallback_models: {} })))
    await waitFor(() => expect(screen.queryByTestId('pricing-fallback-defaults-pending')).not.toBeInTheDocument())
  })

  // Boundary/forbidden side effect: an unavailable structured field is omitted, not reset to defaults.
  it('omits unavailable pricing fallback settings on an unrelated save', async () => {
    api.get.mockResolvedValue({ site_name: 'Sub2API', future_field: 1 })
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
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
    const { container } = renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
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
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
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
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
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
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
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
    const { container } = renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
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
    renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
    await tab('imageTasks')
    const toggle = await screen.findByTestId('image-task-ordinary-toggle')
    fireEvent.click(toggle)
    expect(screen.queryByText('admin.settings.saveSettings')).not.toBeInTheDocument()
    expect(screen.getByTestId('save-image-task-settings')).toBeVisible()
    expect(api.update).not.toHaveBeenCalled()
  })
})
