import { useAppStore } from '@/stores/app'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SettingsPageView, useSettingsPageController } from '../SettingsPage'
import { renderWithQuery } from '../testUtils'

const api = vi.hoisted(() => ({ identity: vi.fn(), updateIdentity: vi.fn(), get: vi.fn(), update: vi.fn(), checkUpdates: vi.fn(), rollbackVersions: vi.fn(), list: vi.fn(), getS3: vi.fn(), getSchedule: vi.fn(), updateS3: vi.fn(), updateSchedule: vi.fn(), templates: vi.fn(), updateTemplate: vi.fn(), errorCatalog: vi.fn(), patchErrors: vi.fn(), panel: vi.fn(), updatePanel: vi.fn(), ollama: vi.fn(), updateOllama: vi.fn(), webGet: vi.fn(), webUpdate: vi.fn(), webTest: vi.fn(), webReset: vi.fn(), providers: vi.fn(), createProvider: vi.fn(), updateProvider: vi.fn(), deleteProvider: vi.fn(), affiliateUsers: vi.fn(), affiliateLookup: vi.fn(), affiliateUpdate: vi.fn(), affiliateClear: vi.fn(), affiliateBatch: vi.fn(), groups: vi.fn(), adminKey: vi.fn(), regenerateKey: vi.fn(), deleteKey: vi.fn(), smtpTest: vi.fn(), sendTestEmail: vi.fn(), overloadGet: vi.fn(), overloadUpdate: vi.fn(), rl429Get: vi.fn(), rl429Update: vi.fn(), streamGet: vi.fn(), streamUpdate: vi.fn(), rectifierGet: vi.fn(), rectifierUpdate: vi.fn(), betaGet: vi.fn(), betaUpdate: vi.fn(), proxiesList: vi.fn() }))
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
    proxies: { ...actual.adminAPI.proxies, list: api.proxiesList },
    payment: { ...actual.adminAPI.payment, getProviders: api.providers, createProvider: api.createProvider, updateProvider: api.updateProvider, deleteProvider: api.deleteProvider },
  } }
})
vi.mock('@/api/admin/affiliates', async importOriginal => {
  const actual = await importOriginal<typeof import('@/api/admin/affiliates')>()
  const affiliatesAPI = {
    ...actual.affiliatesAPI,
    listUsers: api.affiliateUsers, lookupUsers: api.affiliateLookup, updateUserSettings: api.affiliateUpdate,
    clearUserSettings: api.affiliateClear, batchSetRate: api.affiliateBatch,
  }
  return { ...actual, affiliatesAPI, default: affiliatesAPI }
})
vi.mock('@/api/admin/adminAccessKeys', async importOriginal => ({ ...(await importOriginal<typeof import('@/api/admin/adminAccessKeys')>()), list: vi.fn().mockResolvedValue({ items: [], permissions: [] }), create: vi.fn().mockResolvedValue({ key: 'once', item: { id: 'key-1' } }) }))
vi.mock('@/api/admin/groups', async importOriginal => ({ ...(await importOriginal<typeof import('@/api/admin/groups')>()), getAllIncludingInactive: api.groups }))
vi.mock('@/api/admin/codexCliRuntime', () => ({ getCodexCLIRuntime: vi.fn().mockResolvedValue({ target_version: '0.180.0', installed_version: '', path: '', source: '', source_verified: false, platform: 'linux-arm64', installed: false, version_match: false, can_install: true, execution_available: false, bridge_enabled: false, unavailable_code: 'not_installed' }), installCodexCLI: vi.fn(), updateCodexCLIBridge: vi.fn() }))
vi.mock('@/api/imageTasks', () => ({ getImageTaskSettings: vi.fn().mockResolvedValue({ ordinary_enabled: true, batch_enabled: false, storage_secret_configured: false, storage: { reuse_backup_s3: false, prefix: 'images/' } }), updateImageTaskSettings: vi.fn(), testImageTaskStorage: vi.fn(), getImageTaskModes: vi.fn().mockResolvedValue({ ordinary: { can_view: true, can_submit: true }, batch: { can_view: true, can_submit: true } }) }))
vi.mock('@/api/admin/backup', () => {
  const backupAPI = { listBackups: api.list, getS3Config: api.getS3, getSchedule: api.getSchedule, updateS3Config: api.updateS3, updateSchedule: api.updateSchedule }
  return { backupAPI, default: backupAPI }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: 'en' }, t: (key: string) => key }) }))
vi.mock('../stepUp', async importOriginal => ({ ...(await importOriginal<typeof import('../stepUp')>()), useStepUp: () => ({ run: (action: () => unknown) => action(), dialog: null }) }))
vi.mock('@/lib/stepUp', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/stepUp')>()), useStepUp: () => ({ run: (action: () => unknown) => action(), dialog: null }) }))
vi.mock('@/components/auth/TotpStepUpDialog', () => ({ default: () => null }))

const state = () => setups.filter(candidate => typeof candidate.removeRegistrationEmailSuffixWhitelistTag === 'function').at(-1)!
function Harness(props: any) {
  const controller = useSettingsPageController(props)
  setups.push(controller)
  return <SettingsPageView props={props} controller={controller} />
}
async function tab(key: string) {
  const button = await screen.findByRole('tab', { name: 'admin.settings.tabs.' + key })
  await act(async () => { fireEvent.click(button) })
}
function submit() { fireEvent.click(screen.getByText('admin.settings.saveSettings')) }
async function toastError(message: string) {
  await waitFor(() => expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'error', message }))
}
const baseGet = () => ({ site_name: 'Sub2API', future_field: { retained: true }, smtp_host: 'mail.example.test', gateway_ingress_timeouts: [] })

beforeEach(() => {
  vi.clearAllMocks()
  setups.length = 0
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true })
  useAppStore.getState().clearAllToasts()
  api.get.mockResolvedValue(baseGet())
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
    { key: 'rate_limit_exceeded', group: 'service', public_code: 'rate_limit_exceeded', default_message: 'Rate limited', custom_message: null, effective_message: 'Rate limited' },
    { key: 'output_length_limit', group: 'media', public_code: null, default_message: 'Output limit', custom_message: null, effective_message: 'Output limit' },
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
  api.proxiesList.mockResolvedValue({ items: [] })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(() => useAppStore.getState().clearAllToasts())

describe('admin SettingsView second-wave panel workflows', () => {
  it('loads web-search providers when the proxy list fails and tolerates a missing config', async () => {
    api.webGet.mockResolvedValueOnce({ enabled: true, providers: [{ type: 'brave', api_key: 'key', quota_limit: 100, quota_used: 5 }] })
    api.proxiesList.mockRejectedValueOnce(new Error('proxy offline'))
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await screen.findByDisplayValue('Sub2API')
    const s = state()
    await waitFor(() => expect(s.stateRef.current.webSearchConfig.enabled).toBe(true))
    expect(s.stateRef.current.webSearchConfig.providers).toHaveLength(1)
    expect(s.stateRef.current.webSearchProxies).toEqual([])

    api.webTest.mockClear()
    api.webTest.mockResolvedValueOnce({ success: true })
    s.update({ wsTestQuery: '   ' })
    await act(async () => { await s.testWebSearchProvider() })
    expect(api.webTest).toHaveBeenCalledWith('admin.settings.webSearchEmulation.testDefaultQuery')
    expect(s.stateRef.current.wsTestResult).toEqual({ success: true })

    await act(async () => { await s.resetWebSearchUsage(99) })
    expect(s.stateRef.current.webSearchConfig.providers).toHaveLength(1)

    useAppStore.getState().clearAllToasts()
    api.webGet.mockRejectedValueOnce({ status: 404 })
    await act(async () => { await s.loadWebSearchConfig() })
    expect(useAppStore.getState().toasts).toHaveLength(0)

    api.webGet.mockRejectedValueOnce({ status: 500 })
    await act(async () => { await s.loadWebSearchConfig() })
    expect(useAppStore.getState().toasts.at(-1)?.type).toBe('error')
  })

  it('filters blank quota notification emails and clears DingTalk internal-only flags when policy changes', async () => {
    api.get.mockResolvedValueOnce({
      ...baseGet(),
      account_quota_notify_enabled: true,
      account_quota_notify_emails: [
        { email: 'ops@example.test', disabled: false, verified: true },
        { email: '   ', disabled: false, verified: true },
        { email: '', disabled: true, verified: false },
      ],
      dingtalk_connect_enabled: true,
      dingtalk_connect_corp_restriction_policy: 'internal_only',
      dingtalk_connect_bypass_registration: true,
      dingtalk_connect_sync_corp_email: true,
      dingtalk_connect_sync_display_name: true,
      dingtalk_connect_sync_dept: true,
    })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await screen.findByDisplayValue('Sub2API')
    const s = state()
    expect(s.stateRef.current.form.dingtalk_connect_bypass_registration).toBe(true)

    await tab('security')
    const policyNone = document.querySelector<HTMLInputElement>('input[type="radio"][value="none"]')!
    await act(async () => { fireEvent.click(policyNone) })
    await waitFor(() => expect(s.stateRef.current.form.dingtalk_connect_corp_restriction_policy).toBe('none'))
    expect(s.stateRef.current.form.dingtalk_connect_bypass_registration).toBe(false)
    expect(s.stateRef.current.form.dingtalk_connect_sync_corp_email).toBe(false)
    expect(s.stateRef.current.form.dingtalk_connect_sync_display_name).toBe(false)
    expect(s.stateRef.current.form.dingtalk_connect_sync_dept).toBe(false)

    await act(async () => { fireEvent.submit(document.querySelector('form.settings-workspace-form')!) })
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1))
    expect(api.update.mock.calls[0]![0].account_quota_notify_emails).toEqual([
      { email: 'ops@example.test', disabled: false, verified: true },
    ])
  })

  it('updates site billing mode flags together and submits the derived switches', async () => {
    api.get.mockResolvedValueOnce({ ...baseGet(), subscription_enabled: true, payment_balance_disabled: false })
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await screen.findByDisplayValue('Sub2API')
    const s = state()
    await tab('features')
    expect(state().siteBillingModeOptions.map((option: { value: string }) => option.value)).toContain('subscription_only')

    await act(async () => { s.setSiteBillingMode('subscription_only')})
    expect(s.stateRef.current.form.subscription_enabled).toBe(true)
    expect(s.stateRef.current.form.payment_balance_disabled).toBe(true)
    await act(async () => { s.setSiteBillingMode('recharge_only')})
    expect(s.stateRef.current.form.subscription_enabled).toBe(false)
    expect(s.stateRef.current.form.payment_balance_disabled).toBe(false)

    await act(async () => { fireEvent.submit(document.querySelector('form.settings-workspace-form')!) })
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({
      subscription_enabled: false, payment_balance_disabled: false,
    })))
  })
})

describe('admin SettingsView interactive form coverage', () => {
  it('edits every settings control and blocks an invalid combined draft from persisting', async () => {
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await screen.findByDisplayValue('Sub2API')
    const form = document.querySelector<HTMLElement>('form.settings-workspace-form')!
    const flush = async () => { await act(async () => { await Promise.resolve() }) }

    const toggled = new WeakSet<Element>()
    for (let pass = 0; pass < 4; pass += 1) {
      let changed = false
      for (const box of [...form.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]) {
        if (toggled.has(box) || box.disabled) continue
        toggled.add(box)
        fireEvent.click(box)
        changed = true
      }
      for (const toggle of [...form.querySelectorAll<HTMLElement>('[role="switch"]')]) {
        if (toggled.has(toggle) || (toggle as HTMLButtonElement).disabled) continue
        toggled.add(toggle)
        fireEvent.click(toggle)
        changed = true
      }
      if (!changed) break
      await flush()
    }

    const edited = new WeakSet<Element>()
    for (let pass = 0; pass < 3; pass += 1) {
      let changed = false
      for (const control of [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select')]) {
        if (edited.has(control) || control.disabled || control.readOnly) continue
        const tag = control.tagName.toLowerCase()
        if (tag === 'input') {
          const input = control as HTMLInputElement
          if (['checkbox', 'radio', 'file', 'color', 'hidden', 'submit', 'button'].includes(input.type)) continue
          edited.add(control)
          if (input.type === 'number') {
            const min = input.min !== '' ? Number(input.min) : Number.NEGATIVE_INFINITY
            const max = input.max !== '' ? Number(input.max) : Number.POSITIVE_INFINITY
            const step = input.step && input.step !== 'any' ? Number(input.step) : 1
            const current = input.value === '' ? Number.NaN : Number(input.value)
            let next = Number.isFinite(current) ? current + (Number.isFinite(step) ? step : 1) : 1
            if (Number.isFinite(min) && next < min) next = min
            if (Number.isFinite(max) && next > max) next = Number.isFinite(min) ? min : max
            if (next === current) next = current === 0 ? 1 : 0
            fireEvent.change(control, { target: { value: String(Number(next.toFixed(6))) } })
          } else if (input.type === 'date') {
            fireEvent.change(control, { target: { value: '2026-02-03' } })
          } else if (input.type === 'time') {
            fireEvent.change(control, { target: { value: '12:34' } })
          } else if (input.type === 'url') {
            fireEvent.change(control, { target: { value: 'https://admin.example.test/settings' } })
          } else if (input.type === 'email') {
            fireEvent.change(control, { target: { value: 'operator@example.test' } })
          } else {
            fireEvent.change(control, { target: { value: 'updated-value' } })
          }
        } else if (tag === 'textarea') {
          edited.add(control)
          fireEvent.change(control, { target: { value: 'updated-text' } })
        } else {
          const select = control as HTMLSelectElement
          const options = Array.from(select.options).filter(option => !option.disabled)
          if (options.length === 0) continue
          edited.add(control)
          const choice = options.find(option => option.value !== select.value) ?? options[0]!
          fireEvent.change(control, { target: { value: choice.value } })
        }
        changed = true
        await flush()
      }
      if (!changed) break
      await flush()
    }

    const providerButtons = [...document.querySelectorAll<HTMLElement>('[data-testid="captcha-provider-tencent"], [data-testid="captcha-provider-aliyun"]')]
    for (const button of providerButtons) fireEvent.click(button)
    await flush()

    const editedTextInputs = [...form.querySelectorAll<HTMLInputElement>('input')].filter(input => input.value === 'updated-value')
    expect(editedTextInputs.length).toBeGreaterThan(0)

    api.update.mockClear()
    useAppStore.getState().clearAllToasts()
    await act(async () => { fireEvent.submit(form) })
    expect(api.update).not.toHaveBeenCalled()
    await toastError('admin.settings.features.affiliate.fxInvalid')
  }, 60_000)
})

describe('admin SettingsView web search and policy interactions', () => {
  it('expands, edits, tests, resets, and removes web search providers', async () => {
    api.webGet.mockResolvedValue({
      enabled: true,
      providers: [
        { type: 'tavily', api_key: '', api_key_configured: true, quota_limit: 1000, quota_used: 950, subscribed_at: 1700000000, proxy_id: null },
        { type: 'brave', api_key: 'brave-secret', api_key_configured: false, quota_limit: 100, quota_used: 75, subscribed_at: null, proxy_id: null },
        { type: 'brave', api_key: '', api_key_configured: false, quota_limit: null, quota_used: 0, subscribed_at: null, proxy_id: null },
      ],
    })
    const writeText = vi.fn().mockResolvedValue(undefined)
    const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    api.webTest.mockReset()
    api.webReset.mockReset().mockResolvedValue({})
    try {
      renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
      await screen.findByDisplayValue('Sub2API')
      await tab('gateway')
      const section = screen.getByText('admin.settings.webSearchEmulation.title').closest('.card') as HTMLElement
      // legacy's test stubs Toggle; the real Toggle also carries cursor-pointer.
      const headers = [...section.querySelectorAll<HTMLElement>('.cursor-pointer')].filter(node => node.getAttribute('role') !== 'switch')
      expect(headers.length).toBeGreaterThanOrEqual(2)
      fireEvent.click(headers[0]!)

      const showHide = [...section.querySelectorAll<HTMLButtonElement>('button')].find(btn => (btn.title || '').includes('admin.settings.webSearchEmulation.showApiKey') || (btn.title || '').includes('admin.settings.webSearchEmulation.hideApiKey'))
      expect(showHide).toBeDefined()
      fireEvent.click(showHide!)
      const apiKeyInput = [...section.querySelectorAll<HTMLInputElement>('input')].find(input => (input.type === 'password' || input.type === 'text') && input.placeholder !== '')
      expect(apiKeyInput).toBeDefined()
      fireEvent.change(apiKeyInput!, { target: { value: 'search-secret' } })
      const copyButton = [...section.querySelectorAll<HTMLButtonElement>('button')].find(btn => (btn.title || '').includes('admin.settings.webSearchEmulation.copyApiKey'))
      expect(copyButton).toBeDefined()
      fireEvent.click(copyButton!)
      await waitFor(() => expect(writeText).toHaveBeenCalledWith('search-secret'))
      expect(useAppStore.getState().toasts.at(-1)?.type).toBe('success')
      writeText.mockRejectedValueOnce(new Error('clipboard failed'))
      fireEvent.click(copyButton!)
      await waitFor(() => expect(useAppStore.getState().toasts.at(-1)?.type).toBe('error'))

      const providerSelect = [...section.querySelectorAll<HTMLElement>('[role="combobox"]')][0]!
      fireEvent.click(providerSelect)
      fireEvent.click(await screen.findByRole('option', { name: 'Brave Search' }))
      expect(state().stateRef.current.webSearchConfig.providers[0].type).toBe('brave')
      const quotaInput = [...section.querySelectorAll<HTMLInputElement>('input[type="number"]')].find(input => input.placeholder === '∞' || input.value === '1000')
      if (quotaInput) fireEvent.change(quotaInput, { target: { value: '200' } })

      const resetButton = [...section.querySelectorAll<HTMLButtonElement>('button')].find(btn => btn.textContent?.includes('admin.settings.webSearchEmulation.resetUsage'))
      expect(resetButton).toBeDefined()
      confirmSpy.mockReturnValueOnce(false)
      fireEvent.click(resetButton!)
      await act(async () => {})
      expect(api.webReset).not.toHaveBeenCalled()
      confirmSpy.mockReturnValue(true)
      api.webReset.mockRejectedValueOnce(new Error('reset failed'))
      fireEvent.click(resetButton!)
      await waitFor(() => expect(useAppStore.getState().toasts.at(-1)?.type).toBe('error'))
      fireEvent.click(resetButton!)
      await waitFor(() => expect(api.webReset).toHaveBeenCalledWith({ provider_type: 'brave' }))

      const addProvider = [...section.querySelectorAll<HTMLButtonElement>('button')].find(btn => btn.textContent?.includes('admin.settings.webSearchEmulation.addProvider'))
      expect(addProvider).toBeDefined()
      fireEvent.click(addProvider!)
      const removeButtons = [...section.querySelectorAll<HTMLButtonElement>('button')].filter(btn => btn.textContent?.includes('admin.settings.webSearchEmulation.removeProvider'))
      expect(removeButtons.length).toBe(4)
      fireEvent.click(removeButtons[removeButtons.length - 1]!)

      api.webTest
        .mockResolvedValueOnce({ provider: 'tavily', results: [{ title: 'Result', url: 'https://example.test', snippet: 'Snippet' }] })
        .mockResolvedValueOnce({ provider: 'tavily', results: [] })
        .mockRejectedValueOnce(new Error('search failed'))
      const testButton = [...section.querySelectorAll<HTMLButtonElement>('button')].find(btn => btn.textContent?.trim() === 'admin.settings.webSearchEmulation.test')
      expect(testButton).toBeDefined()
      fireEvent.click(testButton!)
      const dialogInput = document.querySelector<HTMLInputElement>('input[placeholder="admin.settings.webSearchEmulation.testDefaultQuery"]')
      expect(dialogInput).not.toBeNull()
      fireEvent.change(dialogInput!, { target: { value: 'grok pricing' } })
      const dialog = screen.getByText('admin.settings.webSearchEmulation.testResultTitle').parentElement!
      const dialogTestButton = [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(btn => btn.textContent?.trim() === 'admin.settings.webSearchEmulation.test')
      expect(dialogTestButton).toBeDefined()
      fireEvent.click(dialogTestButton!)
      await waitFor(() => expect(api.webTest).toHaveBeenCalledWith('grok pricing'))
      expect(await screen.findByText('Result')).toBeVisible()
      fireEvent.click(dialogTestButton!)
      expect(await screen.findByText('admin.settings.webSearchEmulation.testNoResults')).toBeVisible()
      fireEvent.click(dialogTestButton!)
      await waitFor(() => expect(useAppStore.getState().toasts.at(-1)?.type).toBe('error'))
      const closeButton = [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(btn => btn.textContent === 'common.close')
      expect(closeButton).toBeDefined()
      fireEvent.click(closeButton!)
      await act(async () => {})
      expect(document.querySelector('input[placeholder="admin.settings.webSearchEmulation.testDefaultQuery"]')).toBeNull()
    } finally {
      if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor)
      else Reflect.deleteProperty(navigator, 'clipboard')
    }
  }, 30_000)
})

describe('admin SettingsView save validation boundaries', () => {
  it('rejects invalid settings combinations and normalizes optional values on a valid save', async () => {
    api.groups.mockResolvedValue([])
    renderWithQuery(<MemoryRouter><Harness /></MemoryRouter>)
    await screen.findByDisplayValue('Sub2API')
    const s = state()
    const expectRejected = async (mutate: () => void, message?: string) => {
      api.update.mockClear()
      useAppStore.getState().clearAllToasts()
      await act(async () => { mutate() })
      await act(async () => {
        submit()
        await new Promise(resolve => setTimeout(resolve, 0))
      })
      await waitFor(() => expect(s.stateRef.current.saving).toBe(false))
      expect(api.update).not.toHaveBeenCalled()
      expect(useAppStore.getState().toasts.some(toast => toast.type === 'error')).toBe(true)
      if (message) expect(useAppStore.getState().toasts.at(-1)?.message).toContain(message)
    }

    await expectRejected(() => {
      s.updatePath(['form', 'affiliate_order_required'], true)
      s.updatePath(['form', 'affiliate_cny_per_usd'], 'bad')
    }, 'admin.settings.features.affiliate.fxInvalid')
    await act(async () => {
      s.updatePath(['form', 'affiliate_order_required'], false)
      s.updatePath(['form', 'affiliate_cny_per_usd'], '')
    })

    await expectRejected(() => { s.updatePath(['form', 'gateway_ingress_timeouts'], [{ domain: '', timeout_seconds: 1 }])}, 'admin.settings.gatewayIngressTimeouts.invalid')
    await act(async () => { s.updatePath(['form', 'gateway_ingress_timeouts'], [])})

    await expectRejected(() => {
      s.updatePath(['form', 'channel_monitor_enabled'], true)
      s.updatePath(['form', 'channel_monitor_mode'], 'v1')
      s.updatePath(['form', 'channel_monitor_probe_response_header_timeout_seconds'], 20)
      s.updatePath(['form', 'channel_monitor_probe_total_timeout_seconds'], 10)
    }, 'admin.settings.features.channelMonitor.probeTimeoutsError')
    await act(async () => {
      s.updatePath(['form', 'channel_monitor_probe_response_header_timeout_seconds'], 5)
      s.updatePath(['form', 'channel_monitor_probe_total_timeout_seconds'], 10)
    })

    await expectRejected(() => { s.updatePath(['form', 'table_default_page_size'], 0)}, 'admin.settings.site.tableDefaultPageSizeRangeError')
    await act(async () => { s.updatePath(['form', 'table_default_page_size'], 20)})

    await expectRejected(() => { s.update({ tablePageSizeOptionsInput: 'bad' })}, 'admin.settings.site.tablePageSizeOptionsFormatError')
    await act(async () => { s.update({ tablePageSizeOptionsInput: '10,20,50,100' })})

    await expectRejected(() => { s.updatePath(['form', 'login_agreement_enabled'], true); s.updatePath(['form', 'login_agreement_documents'], [])})
    await expectRejected(() => { s.updatePath(['form', 'login_agreement_documents'], [{ id: 'a', title: '', content_md: '' }])})
    await expectRejected(() => {
      s.updatePath(['form', 'login_agreement_documents'], [{ id: 'a', title: 'A', content_md: '' }, { id: 'a', title: 'B', content_md: '' }])
    })
    await act(async () => {
      s.updatePath(['form', 'login_agreement_documents'], [{ id: 'a', title: 'A', content_md: '' }, { id: 'b', title: 'B', content_md: '' }])
    })

    await expectRejected(() => {
      s.updatePath(['form', 'default_subscriptions'], [{ group_id: 1, validity_days: 30 }, { group_id: 1, validity_days: 30 }])
    }, 'admin.settings.defaults.defaultSubscriptionsDuplicate')
    await act(async () => { s.updatePath(['form', 'default_subscriptions'], [])})

    await expectRejected(() => {
      s.updatePath(['authSourceDefaults', 'email', 'subscriptions'], [{ group_id: 2, validity_days: 30 }, { group_id: 2, validity_days: 30 }])
    })
    await act(async () => { s.updatePath(['authSourceDefaults', 'email', 'subscriptions'], [])})

    await expectRejected(() => {
      s.updatePath(['form', 'wechat_connect_mp_enabled'], true)
      s.updatePath(['form', 'wechat_connect_mobile_enabled'], true)
    })
    await act(async () => { s.updatePath(['form', 'wechat_connect_mobile_enabled'], false)})

    useAppStore.getState().clearAllToasts()
    api.update.mockClear()
    await act(async () => {
      s.updatePath(['form', 'frontend_url'], 'ftp://bad')
      s.updatePath(['form', 'doc_url'], 'not-a-url')
      s.updatePath(['form', 'login_agreement_mode'], 'checkbox')
      s.updatePath(['form', 'audit_log_retention_days'], Number.NaN)
      s.updatePath(['form', 'affiliate_rebate_rate'], 0)
      s.updatePath(['form', 'grok_default_text_model'], '')
      s.updatePath(['form', 'claude_oauth_system_prompt'], '')
      s.updatePath(['form', 'codex_residency'], 'us')
      s.updatePath(['form', 'client_disconnect_consecutive_ban_threshold'], 0)
      s.updatePath(['form', 'cyber_session_block_ttl_seconds'], 0)
      s.updatePath(['form', 'payment_min_amount'], 0)
      s.updatePath(['form', 'payment_max_amount'], 0)
      s.updatePath(['form', 'payment_daily_limit'], 0)
      s.updatePath(['form', 'payment_max_pending_orders'], 0)
      s.updatePath(['form', 'payment_order_timeout_minutes'], 0)
      s.updatePath(['form', 'payment_balance_recharge_multiplier'], 0)
      s.updatePath(['form', 'payment_cancel_rate_limit_max'], 0)
      s.updatePath(['form', 'payment_cancel_rate_limit_window'], 0)
      s.updatePath(['form', 'account_quota_notify_emails'], null as never)
      s.updatePath(['form', 'quality_inspection_quarantine_cooldown_minutes'], 0)
      s.updatePath(['form', 'quality_inspection_max_requests_per_round'], 0)
      s.updatePath(['form', 'quality_inspection_stability_rounds'], 0)
      s.updatePath(['form', 'channel_monitor_default_interval_seconds'], 0)
    })
    await act(async () => {
      submit()
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1))
    expect(useAppStore.getState().toasts.some(toast => toast.type === 'error')).toBe(false)
    const payload = api.update.mock.calls[0]![0] as Record<string, any>
    expect(payload.frontend_url).toBe('')
    expect(payload.doc_url).toBe('')
    expect(payload.login_agreement_mode).toBe('checkbox')
    expect(payload.grok_default_text_model).toBe('grok-4.5')
    expect(payload.codex_residency).toBe('us')
    expect(payload.client_disconnect_consecutive_ban_threshold).toBe(10)
    expect(payload.cyber_session_block_ttl_seconds).toBe(3600)
    expect(payload.payment_min_amount).toBe(0)
    expect(payload.payment_balance_recharge_multiplier).toBe(1)
    expect(payload.payment_cancel_rate_limit_max).toBe(10)
    expect(payload.payment_cancel_rate_limit_window).toBe(1)
    expect(payload.quality_inspection_quarantine_cooldown_minutes).toBe(60)
    expect(payload.quality_inspection_max_requests_per_round).toBe(30)
    expect(payload.quality_inspection_stability_rounds).toBe(5)
    expect(payload.channel_monitor_default_interval_seconds).toBe(60)
    expect(payload.affiliate_rebate_rate).toBe(0)
  }, 30_000)
})
