import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminGroup, CreateAccountRequest } from '@/types'
import {
  BUILTIN_PLATFORM_CATALOG,
  resetPlatformCatalog,
  setPlatformCatalog,
} from '@/constants/platformCatalog'
import { CreateAccountModalView, useCreateAccountModalController } from '../CreateAccountModal'

const mocks = vi.hoisted(() => ({
  create: vi.fn(), sync: vi.fn(), warning: vi.fn(), error: vi.fn(), success: vi.fn(),
  importSession: vi.fn(), importPAT: vi.fn(), runtime: vi.fn(),
  refresh: vi.fn(), startDevice: vi.fn(), pollDevice: vi.fn(), preview: vi.fn(),
  mixedRisk: vi.fn(), close: vi.fn(), created: vi.fn(), generateAuthUrl: vi.fn(),
  grokRefresh: vi.fn(), grokSSO: vi.fn(), exchangeCode: vi.fn(), webSearch: vi.fn(), tlsProfiles: vi.fn(),
  grokGenerate: vi.fn(), grokExchange: vi.fn(), grokAuthorize: vi.fn(),
  geminiGenerate: vi.fn(), geminiExchange: vi.fn(),
  antigravityGenerate: vi.fn(), antigravityExchange: vi.fn(), antigravityRefresh: vi.fn(),
  antigravityMapping: vi.fn(),
  simpleMode: { value: true },
  identity: { id: 7, name: 'Workspace identity' },
  setups: [] as Record<string, any>[],
}))

function ModalHarness(props: any) {
  const controller = useCreateAccountModalController(props)
  mocks.setups.push(controller)
  return <CreateAccountModalView props={props} controller={controller} />
}
function currentController() { return mocks.setups.at(-1)! }
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/stores/app', () => ({
  useAppStore: { getState: () => ({ showError: mocks.error, showWarning: mocks.warning, showSuccess: mocks.success, showInfo: vi.fn() }) },
}))
vi.mock('@/api/admin', () => ({ adminAPI: {
  accounts: {
    create: mocks.create, syncUpstreamModels: mocks.sync, importCodexSession: mocks.importSession,
    generateAuthUrl: mocks.generateAuthUrl,
    createOpenAICodexPAT: mocks.importPAT, checkMixedChannelRisk: mocks.mixedRisk, exchangeCode: mocks.exchangeCode,
    refreshOpenAIToken: mocks.refresh, startOpenAIDeviceCode: mocks.startDevice, pollOpenAIDeviceCode: mocks.pollDevice,
  },
  settings: { getWebSearchEmulationConfig: mocks.webSearch, getSettings: vi.fn().mockResolvedValue({}) },
  tlsFingerprintProfiles: { list: mocks.tlsProfiles },
  grok: {
    getCapabilities: vi.fn().mockResolvedValue({ password_auth_enabled: false }), createFromSSO: mocks.grokSSO,
    refreshGrokToken: mocks.grokRefresh, generateAuthUrl: mocks.grokGenerate, exchangeCode: mocks.grokExchange,
    authorizePassword: mocks.grokAuthorize,
  },
  gemini: { generateAuthUrl: mocks.geminiGenerate, exchangeCode: mocks.geminiExchange },
  antigravity: { generateAuthUrl: mocks.antigravityGenerate, exchangeCode: mocks.antigravityExchange, refreshAntigravityToken: mocks.antigravityRefresh },
} }))
vi.mock('@/api/admin/codexCliRuntime', () => ({ getCodexCLIRuntime: mocks.runtime }))
vi.mock('@/api/admin/accounts', () => ({
  default: { syncUpstreamModelsPreview: mocks.preview },
  getAntigravityDefaultModelMapping: mocks.antigravityMapping,
  accountsAPI: { syncUpstreamModelsPreview: mocks.preview },
}))
vi.mock('@/components/common/Select', () => ({ Select: ({ value, options, onChange, 'data-testid': testId }: {
  value: string; options: { value: string; label: string }[]; onChange: (value: string) => void; 'data-testid'?: string
}) => <select data-testid={testId} value={value} onChange={(event) => onChange(event.target.value)}>
  {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
</select> }))
vi.mock('@/components/common/DateTimePicker', () => ({ DateTimePicker: ({ value, onChange }: { value: string; onChange: (value: string) => void }) =>
  <input type="datetime-local" value={value ?? ''} onChange={(event) => onChange(event.target.value)} /> }))
vi.mock('@/components/common/ProxySelector', () => ({ default: () => null }))
vi.mock('../HeaderOverrideEditor', () => ({ default: ({ onUpdateRows }: { onUpdateRows: (rows: { name: string; value: string }[]) => void }) =>
  <button type="button" data-testid="header-override-editor" onClick={() => onUpdateRows([{ name: 'X-Test', value: 'synthetic' }])}>headers</button> }))
vi.mock('../OutboundIdentityEditor', () => ({ default: ({ onUpdateModelValue }: { onUpdateModelValue: (value: unknown) => void }) =>
  <button type="button" data-testid="identity-editor" onClick={() => onUpdateModelValue(mocks.identity)}>identity</button> }))
vi.mock('@/components/common/overlay', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/components/common/overlay')>(),
  Dialog: ({ open, title, footer, children }: { open: boolean; title: string; footer: React.ReactNode; children: React.ReactNode }) =>
    open ? <div role="dialog" aria-label={title}>{children}{footer}</div> : null,
  ConfirmDialog: ({ open, onConfirm, onClose, message }: { open: boolean; onConfirm: () => void; onClose: () => void; message: React.ReactNode }) => open ? <div role="alertdialog"><span>{message}</span><button type="button" onClick={onConfirm}>confirm-risk</button><button type="button" onClick={onClose}>cancel-risk</button></div> : null,
}))
vi.mock('@/components/common/GroupSelector', () => ({ GroupSelector: ({ onChange }: { onChange: (value: number[]) => void }) =>
  <button type="button" data-testid="select-pricing-groups" onClick={() => onChange([1, 2])}>groups</button> }))
vi.mock('../ModelWhitelistSelector', () => ({ default: ({ modelMappings, syncCredentials, onUpdateModelValue, onUpstreamSynced }: {
  modelMappings: { from: string; to: string }[]; syncCredentials?: Record<string, unknown>
  onUpdateModelValue: (value: string[]) => void; onUpstreamSynced: () => void
}) => <button type="button" data-testid="model-whitelist-selector" data-sync={JSON.stringify(syncCredentials)}
  onClick={() => { onUpdateModelValue(['public-glm']); onUpstreamSynced() }}>models {modelMappings.map(m => m.to).join(',')}</button> }))

const defaultConfig = 'sandbox_mode = "danger-full-access"\napproval_policy = "never"\ncli_auth_credentials_store = "file"\n'
const zenRules = [
  { pattern: 'grok-*', protocol: 'responses' }, { pattern: 'gpt-*', protocol: 'responses' },
  { pattern: 'muse-spark-*', protocol: 'responses' }, { pattern: 'claude-*', protocol: 'anthropic' },
  { pattern: 'qwen3.8-max', protocol: 'chat_completions' }, { pattern: 'qwen*', protocol: 'anthropic' },
]

function mountModal(groups: AdminGroup[] = []) {
  return render(<ModalHarness show proxies={[]} groups={groups} onClose={mocks.close} onCreated={mocks.created} />)
}
function byTestId(id: string) { return screen.getByTestId(id) }
function byTour(id: string) { return document.querySelector<HTMLElement>(`[data-tour="${id}"]`)! }
async function clickElement(element: Element) { await act(async () => { fireEvent.click(element) }) }
async function changeElement(element: Element, value: string | { target: { value: string } }) { await act(async () => { fireEvent.change(element, { target: { value: typeof value === 'string' ? value : value.target.value } }) }) }
async function inputElement(element: Element, value: string | { target: { value: string } }) { await act(async () => { fireEvent.input(element, { target: { value: typeof value === 'string' ? value : value.target.value } }) }) }
async function clickText(text: string, scope: HTMLElement = document.body) {
  const element = Array.from(scope.querySelectorAll('button')).find((button) => button.textContent?.includes(text))
  expect(element, `button containing ${text}; available: ${Array.from(scope.querySelectorAll('button')).map(button => button.textContent).join('|')}`).toBeDefined()
  await clickElement(element!)
  return element!
}
async function choosePlatform(name: string) { await clickText(name) }
async function chooseType(name: string) { await clickText(name, byTour('account-form-type')) }
async function chooseMode(name: string) { const mode = document.querySelector<HTMLElement>('[data-tour="account-form-mode"]'); await clickText(name, mode ?? document.body) }
async function chooseSelect(testId: string, label: string) {
  const select = byTestId(testId) as HTMLSelectElement
  const option = Array.from(select.options).find((item) => item.textContent === label)
  expect(option, `option ${label}`).toBeDefined()
  await changeElement(select, option!.value)
}
async function fillApiKey(value = 'test-api-key') { await changeElement(document.querySelector('form#create-account-form input[type="password"]')!, value) }
async function fillName(value = 'account') { await changeElement(screen.getByPlaceholderText('admin.accounts.enterAccountName'), value) }
async function submit() { await act(async () => { fireEvent.submit(document.querySelector('form#create-account-form')!) }) }
function payload(index = 0) { return mocks.create.mock.calls[index]?.[0] as CreateAccountRequest }
async function openOpenAI() { mountModal(); await choosePlatform('OpenAI') }
async function openCodexImport(toggleClicks = 0) {
  await openOpenAI()
  for (let i = 0; i < toggleClicks; i++) await clickElement(byTestId('openai-long-context-billing-toggle'))
  await fillName('Codex import')
  await submit()
}
async function openAPIKey(platform: 'OpenAI' | 'Grok' | 'Gemini' = 'OpenAI') {
  const view = mountModal(); await choosePlatform(platform)
  expect(byTour('account-form-type').textContent).toContain(platform === 'Gemini' ? 'admin.accounts.gemini.accountType.apiKeyTitle' : 'API Key')
  await chooseType(platform === 'Gemini' ? 'admin.accounts.gemini.accountType.apiKeyTitle' : 'API Key')
  await fillName(); await fillApiKey()
  return view
}
async function importSession(content = '{"access_token":"synthetic-session"}') {
  await clickElement(screen.getByDisplayValue('codex_session'))
  await changeElement(screen.getByPlaceholderText('admin.accounts.oauth.openai.codexSessionPlaceholder'), { target: { value: content } })
  await clickElement(screen.getByText('admin.accounts.oauth.openai.codexSessionImportAndCreate'))
  await waitFor(() => expect(mocks.importSession).toHaveBeenCalled())
}
async function importPAT() {
  await clickElement(screen.getByDisplayValue('codex_pat'))
  await changeElement(screen.getByPlaceholderText('admin.accounts.oauth.openai.codexPatPlaceholder'), { target: { value: 'pat-token' } })
  await clickElement(screen.getByText('admin.accounts.oauth.openai.codexPatImportAndCreate'))
  await waitFor(() => expect(mocks.importPAT).toHaveBeenCalled())
}

beforeEach(() => {
  cleanup()
  vi.clearAllMocks()
  mocks.setups.length = 0
  mocks.simpleMode.value = true
  mocks.create.mockResolvedValue({ id: 42, platform: 'openai', type: 'apikey' })
  mocks.sync.mockResolvedValue({ models: [], metadata: {} })
  mocks.webSearch.mockResolvedValue({ enabled: false, providers: [] })
  mocks.tlsProfiles.mockResolvedValue([])
  mocks.exchangeCode.mockResolvedValue({ access_token: 'anthropic-access', refresh_token: 'anthropic-refresh' })
  mocks.mixedRisk.mockResolvedValue({ has_risk: false })
  mocks.runtime.mockResolvedValue({ execution_available: true, bridge_enabled: true, default_config_toml: defaultConfig })
  mocks.importSession.mockResolvedValue({ created: 1, updated: 0, skipped: 0, failed: 0, errors: [], warnings: [] })
  mocks.importPAT.mockResolvedValue({})
  mocks.refresh.mockReset(); mocks.startDevice.mockReset(); mocks.pollDevice.mockReset()
  mocks.grokRefresh.mockReset().mockResolvedValue({ access_token: 'grok-access', refresh_token: 'grok-refresh', email: 'grok@example.test' })
  mocks.grokSSO.mockReset().mockResolvedValue({ created: [{ id: 42 }], failed: [] })
  mocks.generateAuthUrl.mockReset().mockResolvedValue({ auth_url: 'https://example.test/auth?state=state', session_id: 'session', state: 'state' })
  mocks.grokGenerate.mockReset().mockResolvedValue({ auth_url: 'https://grok.example/auth', session_id: 'grok-session', state: 'grok-state' })
  mocks.grokExchange.mockReset().mockResolvedValue({ access_token: 'grok-exchange-access', refresh_token: 'grok-exchange-refresh', email: 'grok-exchange@example.test' })
  mocks.grokAuthorize.mockReset().mockResolvedValue({ access_token: 'grok-password-access', email: 'grok-password@example.test' })
  mocks.geminiGenerate.mockReset().mockResolvedValue({ auth_url: 'https://gemini.example/auth', session_id: 'gemini-session', state: 'gemini-state' })
  mocks.geminiExchange.mockReset().mockResolvedValue({ access_token: 'gemini-access', refresh_token: 'gemini-refresh' })
  mocks.antigravityGenerate.mockReset().mockResolvedValue({ auth_url: 'https://ag.example/auth', session_id: 'ag-session', state: 'ag-state' })
  mocks.antigravityExchange.mockReset().mockResolvedValue({ access_token: 'ag-access', refresh_token: 'ag-refresh', email: 'ag@example.test' })
  mocks.antigravityRefresh.mockReset().mockResolvedValue({ access_token: 'ag-access', refresh_token: 'ag-refresh', email: 'ag@example.test', expires_at: 123 })
  mocks.antigravityMapping.mockReset().mockResolvedValue({ 'gemini-2.5-flash': 'gemini-2.5-flash' })
})
afterEach(() => { cleanup(); resetPlatformCatalog() })

describe('CreateAccountModal gap coverage: provider capabilities and batch auth', () => {
  const setup = () => mocks.setups.filter(state => typeof state.handleCookieAuth === 'function').at(-1)!
  const openModal = async () => {
    const view = render(<ModalHarness show={false} proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
    await act(async () => {
      view.rerender(<ModalHarness show proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
      await Promise.resolve()
    })
    return { view, state: setup() }
  }
  const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }

  it('covers capability flags, tier selection, mapping helpers, and no-op handlers', async () => {
    const { view, state } = await openModal()
    try {
      expect(currentController().headerOverrideAllowVariables).toBe(false)
      await act(async () => { state.updateForm({ type: 'apikey' })})
      expect(currentController().headerOverrideAllowVariables).toBe(true)

      await act(async () => { state.updateForm({ platform: 'openai' }); state.update({ accountCategory: 'apikey' })})
      await settle()
      await act(async () => { state.setOpenaiResponsesWebSocketV2Mode('passthrough')})
      expect(currentController().openaiResponsesWebSocketV2Mode).toBe('passthrough')
      await act(async () => { state.update({ accountCategory: 'oauth-based' }); state.updateForm({ type: 'oauth' })})
      await settle()
      expect(currentController().openaiResponsesWebSocketV2Mode).toBe('off')
      await act(async () => { state.setOpenaiResponsesWebSocketV2Mode('http_bridge'); state.update({ accountCategory: 'apikey' }); state.updateForm({ type: 'apikey' })})
      await settle()
      expect(currentController().openaiResponsesWebSocketV2Mode).toBe('passthrough')

      await act(async () => { state.updateForm({ platform: 'gemini' }) })
      await settle()
      await act(async () => {
        state.update({ accountCategory: 'apikey' })
        state.update({ geminiTierAIStudio: 'aistudio_paid' })
      })
      expect(currentController().geminiSelectedTier).toBe('aistudio_paid')
      await act(async () => {
        state.update({ accountCategory: 'oauth-based' })
        state.update({ geminiOAuthType: 'google_one' })
        state.update({ geminiTierGoogleOne: 'google_ai_pro' })
      })
      expect(currentController().geminiSelectedTier).toBe('google_ai_pro')
      await act(async () => {
        state.update({ geminiOAuthType: 'code_assist' })
        state.update({ geminiTierGcp: 'gcp_enterprise' })
      })
      expect(currentController().geminiSelectedTier).toBe('gcp_enterprise')
      await act(async () => { state.update({ geminiOAuthType: 'ai_studio' }) })
      expect(currentController().geminiSelectedTier).toBe('aistudio_paid')
      await act(async () => { state.updateForm({ platform: 'anthropic' }) })
      expect(currentController().geminiSelectedTier).toBe('')

      await act(async () => {
        state.update({ geminiAIStudioOAuthEnabled: false })
        state.update({ geminiOAuthType: 'google_one' })
        state.handleSelectGeminiOAuthType('ai_studio')
      })
      expect(mocks.error).toHaveBeenCalledWith('admin.accounts.oauth.gemini.aiStudioNotConfigured')
      expect(state.stateRef.current.geminiOAuthType).toBe('google_one')
      await act(async () => {
        state.update({ geminiAIStudioOAuthEnabled: true })
        state.handleSelectGeminiOAuthType('ai_studio')
      })
      expect(state.stateRef.current.geminiOAuthType).toBe('ai_studio')

      expect(currentController().bedrockPresets.length).toBeGreaterThan(0)

      await act(async () => {
        state.update({ openAICompactModelMappings: [] })
        state.addOpenAICompactModelMapping()
        state.update({ openAICompactModelMappings: [{ from: 'compact-a', to: 'compact-b' }] })
        state.removeOpenAICompactModelMapping(0)
      })
      expect(state.stateRef.current.openAICompactModelMappings).toEqual([])

      await act(async () => {
        state.update({ antigravityModelMappings: [] })
        state.addAntigravityModelMapping()
        state.update({ antigravityModelMappings: [{ from: 'x-model', to: 'y-model' }] })
        state.addAntigravityPresetMapping('x-model', 'other')
      })
      expect(state.stateRef.current.antigravityModelMappings).toEqual([{ from: 'x-model', to: 'y-model' }])
      state.addAntigravityPresetMapping('m-model', 'n-model')
      expect(state.stateRef.current.antigravityModelMappings).toHaveLength(2)
      state.removeAntigravityModelMapping(1)
      expect(state.stateRef.current.antigravityModelMappings).toEqual([{ from: 'x-model', to: 'y-model' }])

      await act(async () => {
        state.update({ tempUnschedRules: [] })
        state.addTempUnschedRule({ error_code: 529, keywords: 'busy', duration_minutes: 10, description: '', scope: 'model' } as any)
        state.addTempUnschedRule()
      })
      expect(state.stateRef.current.tempUnschedRules).toHaveLength(2)
      expect(state.stateRef.current.tempUnschedRules[1]).toMatchObject({ error_code: null, scope: 'model', duration_minutes: 30 })

      state.handleValidateSessionToken('ignored-token')
      expect(mocks.create).not.toHaveBeenCalled()
      await act(async () => { state.handleZhipuLinkCreated() })
      expect(mocks.success).toHaveBeenCalledWith('admin.accounts.accountCreated')
      expect(mocks.created).toHaveBeenCalledTimes(1)
    } finally {
      view.unmount()
    }
  })

  it('loads TLS profiles, falls back on config errors, and applies antigravity default mappings', async () => {
    mocks.webSearch.mockRejectedValueOnce(new Error('settings offline'))
    mocks.tlsProfiles.mockResolvedValueOnce([{ id: 7, name: 'Chrome-120' }])
    const view = mountModal()
    const state = setup()
    try {
      await vi.waitFor(() => expect(mocks.webSearch).toHaveBeenCalled())
      await act(async () => { await Promise.resolve() })
      expect(state.stateRef.current.webSearchGlobalEnabled).toBe(false)
      await act(async () => {
        view.rerender(<ModalHarness show={false} proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
        await Promise.resolve()
      })
      await act(async () => { state.updateForm({ platform: 'antigravity' }); await Promise.resolve() })
      await act(async () => {
        view.rerender(<ModalHarness show proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
        await Promise.resolve()
        await Promise.resolve()
      })
      await vi.waitFor(() => expect(state.stateRef.current.tlsFingerprintProfiles).toEqual([{ id: 7, name: 'Chrome-120' }]))
      expect(currentController().tlsFingerprintProfileOptions).toContainEqual({ value: 7, label: 'Chrome-120' })
      expect(Array.isArray(state.stateRef.current.antigravityModelMappings)).toBe(true)
      expect(state.stateRef.current.antigravityModelMappings).toEqual([{ from: 'gemini-2.5-flash', to: 'gemini-2.5-flash' }])
      expect(mocks.antigravityMapping).toHaveBeenCalled()

      mocks.tlsProfiles.mockRejectedValueOnce(new Error('profiles offline'))
      await act(async () => {
        view.rerender(<ModalHarness show={false} proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
        await Promise.resolve()
      })
      await act(async () => { state.updateForm({ platform: 'antigravity' }); await Promise.resolve() })
      await act(async () => {
        view.rerender(<ModalHarness show proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
        await Promise.resolve()
        await Promise.resolve()
      })
      await vi.waitFor(() => expect(state.stateRef.current.tlsFingerprintProfiles).toEqual([]))
      expect(state.stateRef.current.tlsFingerprintLoadFailed).toBe(true)
    } finally {
      view.unmount()
    }
  })

  it('warns for partial metadata and requires explicit antigravity mixed-channel confirmation', async () => {
    mocks.sync.mockResolvedValueOnce({
      models: ['preview-model'],
      warnings: [{ code: 'upstream_model_metadata_partial', message: 'metadata partial' }],
    })
    const { view, state } = await openModal()
    try {
      await act(async () => { state.updateForm({ platform: 'openai' }); await Promise.resolve() })
      await settle()
      await act(async () => {
        state.update({ accountCategory: 'apikey' })
        state.updateForm({ type: 'apikey' })
        state.updateForm({ name: 'Partial account' })
        state.update({ apiKeyValue: 'test-api-key' })
        state.update({ apiKeyBaseUrl: 'https://api.openai.com' })
      })
      await settle()
      await clickElement(byTestId('model-whitelist-selector'))
      await act(async () => { await currentController().handleSubmit() })
      await waitFor(() => expect(mocks.warning).toHaveBeenCalledWith('admin.accounts.syncUpstreamModelsMetadataPartial'))
    } finally {
      view.unmount()
    }

    mocks.create.mockClear()
    const mixed = await openModal()
    const mixedState = mixed.state
    try {
      await act(async () => {
        mixedState.updateForm({ platform: 'antigravity' })
        mixedState.update({ accountCategory: 'oauth-based' })
        mixedState.updateForm({ name: 'Antigravity OAuth' })
        await Promise.resolve()
      })
      await settle()
      mocks.mixedRisk.mockResolvedValueOnce({
        has_risk: true,
        details: { group_name: 'Mixed', current_platform: 'anthropic', other_platform: 'antigravity' },
      })
      await act(async () => { await currentController().handleSubmit() })
      expect(mixedState.stateRef.current.showMixedChannelWarning).toBe(true)
      expect(mixedState.stateRef.current.step).toBe(1)
      await act(async () => { await currentController().handleMixedChannelConfirm(); await Promise.resolve() })
      expect(mixedState.stateRef.current.step).toBe(2)

      await act(async () => { mixedState.update({ antigravityMixedChannelConfirmed: false }) })
      mocks.mixedRisk.mockResolvedValueOnce({ has_risk: true })
      mixedState.oauthFlowRef.current = null
      await act(async () => { await currentController().handleGenerateUrl() })
      await act(async () => {
        mixedState.oauthFlowRef.current = { authCode: 'code', oauthState: '' } as never
        await currentController().handleExchangeCode()
      })
      expect(mocks.create).not.toHaveBeenCalled()
      expect(mixedState.stateRef.current.showMixedChannelWarning).toBe(true)
      await act(async () => { await currentController().handleMixedChannelConfirm(); await Promise.resolve(); await Promise.resolve() })
      await waitFor(() => expect(mocks.create).toHaveBeenCalled())
      expect(mocks.create.mock.calls.at(-1)![0]).toMatchObject({
        name: 'Antigravity OAuth',
        platform: 'antigravity',
        type: 'oauth',
        confirm_mixed_channel_risk: true,
      })
    } finally {
      mixed.view.unmount()
    }
  })
})

describe('OpenAI API-key creation and exact optional payloads', async () => {
  it('creates an API-key account when the wall clock moves backwards', async () => {
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now - 1000)
    await openAPIKey(); await submit()
    await waitFor(() => expect(payload()).toMatchObject({ platform: 'openai', type: 'apikey' }))
  })

  it('persists passthrough model filtering with concrete selected models', async () => {
    await openAPIKey()
    await clickElement(byTestId('create-openai-passthrough-toggle'))
    await clickElement(byTestId('create-openai-passthrough-model-filter'))
    await clickElement(byTestId('model-whitelist-selector'))
    await submit()
    await waitFor(() => expect(payload().credentials.model_mapping).toEqual({ 'public-glm': 'public-glm' }))
    expect(payload().extra).toMatchObject({ openai_passthrough: true, openai_passthrough_model_filter: true })
  })

  it('sets month/year expiry presets without submitting, then persists a manual override', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-01-31T12:34:00'))
    mountModal(); await choosePlatform('OpenAI'); await chooseType('API Key'); await fillName(); await fillApiKey()
    const month = await clickText('payment.oneMonth')
    expect(month).toHaveAttribute('type', 'button')
    expect(document.querySelector('input[type="datetime-local"]')).toHaveValue('2026-02-28T12:34')
    expect(mocks.create).not.toHaveBeenCalled()
    await clickText('payment.oneYear')
    expect(document.querySelector('input[type="datetime-local"]')).toHaveValue('2027-01-31T12:34')
    await changeElement(document.querySelector('input[type="datetime-local"]')!, { target: { value: '2030-04-15T09:20' } })
    await submit()
    await waitFor(() => expect(payload().expires_at).toBe(new Date('2030-04-15T09:20:00').getTime() / 1000))
  })

  it.each([
    { longContext: true, toggle: false, hidden: false },
    { longContext: false, toggle: true, hidden: false },
  ])('shows/hides the redundant billing toggle according to every selected group: %j', async ({ longContext, toggle, hidden }) => {
    mocks.simpleMode.value = false
    mountModal([{ id: 1, long_context_pricing_enabled: longContext }, { id: 2, long_context_pricing_enabled: toggle }] as AdminGroup[])
    await choosePlatform('OpenAI'); await clickElement(byTestId('select-pricing-groups'))
    expect(!!document.querySelector('[data-testid="openai-long-context-billing-toggle"]')).toBe(!hidden)
    expect(byTestId('create-openai-ws-mode')).toBeVisible()
  })

  it.each([
    { key: 'openai_long_context_billing_enabled', value: false },
    { key: 'upstream_request_id_header', value: undefined },
    { key: 'images_url_to_b64_json', value: undefined },
    { key: 'openai_image_size_tiers', value: undefined },
    { key: 'codex_fingerprint_mode', value: undefined },
  ])('omits or explicitly defaults $key in the first write', async ({ key, value }) => {
    await openAPIKey(); await submit()
    await waitFor(() => expect(mocks.create).toHaveBeenCalled())
    expect(payload().extra?.[key]).toBe(value)
  })

  it('trims the upstream request ID header', async () => {
    await openAPIKey()
    await changeElement(screen.getByPlaceholderText('admin.accounts.upstreamRequestIdHeaderPlaceholder'), { target: { value: '  X-Oneapi-Request-Id  ' } })
    await submit(); await waitFor(() => expect(payload().extra?.upstream_request_id_header).toBe('X-Oneapi-Request-Id'))
  })

  it('opts into URL image conversion', async () => {
    await openAPIKey(); await clickElement(byTestId('openai-images-url-to-b64-json-toggle')); await submit()
    await waitFor(() => expect(payload().extra?.images_url_to_b64_json).toBe(true))
  })

  it('sends only selected image size tiers', async () => {
    await openAPIKey(); await clickElement(byTestId('openai-image-size-tier-1K')); await clickElement(byTestId('openai-image-size-tier-2K')); await submit()
    await waitFor(() => expect(payload().extra?.openai_image_size_tiers).toEqual(['4K']))
  })

  it('persists explicit image routing opt-out and hides size controls', async () => {
    await openAPIKey()
    expect(byTestId('openai-image-generation-toggle')).toHaveAttribute('aria-checked', 'true')
    await clickElement(byTestId('openai-image-generation-toggle'))
    expect(screen.queryByTestId('openai-image-size-tier-1K')).toBeNull()
    await submit(); await waitFor(() => expect(payload().extra?.openai_image_generation_enabled).toBe(false))
  })

  it('sends true when long-context billing is enabled', async () => {
    await openAPIKey(); await clickElement(byTestId('openai-long-context-billing-toggle')); await submit()
    await waitFor(() => expect(payload().extra?.openai_long_context_billing_enabled).toBe(true))
  })

  it('shows namespace flattening only on OAuth, not API Key', async () => {
    mountModal(); await choosePlatform('OpenAI')
    expect(byTestId('create-openai-flatten-namespaces-toggle')).toBeVisible()
    await chooseType('API Key'); expect(screen.queryByTestId('create-openai-flatten-namespaces-toggle')).toBeNull()
  })
})

describe('upstream metadata and identity declarations', async () => {
  it('passes current concrete mappings to preview and syncs after preview-based creation', async () => {
    await openAPIKey(); await clickElement(byTestId('model-whitelist-selector'))
    expect(byTestId('model-whitelist-selector')).toHaveAttribute('data-sync', expect.stringContaining('"model_mapping":{"public-glm":"public-glm"}'))
    await submit(); await waitFor(() => expect(mocks.sync).toHaveBeenCalledWith(42))
  })

  it('syncs after creating an explicitly mapped account', async () => {
    await openAPIKey()
    await clickElement(byTestId('model-whitelist-selector'))
    await clickElement(screen.getByText('admin.accounts.modelMapping'))
    await clickElement(screen.getByText('admin.accounts.addMapping'))
    const inputs = screen.getAllByPlaceholderText('admin.accounts.requestModel')
    await changeElement(inputs[inputs.length - 1]!, { target: { value: 'public-glm' } })
    const targets = screen.getAllByPlaceholderText('admin.accounts.actualModel')
    await changeElement(targets[targets.length - 1]!, { target: { value: 'glm-5.3' } })
    await submit()
    await waitFor(() => expect(payload().credentials.model_mapping).toEqual({ 'public-glm': 'glm-5.3' }))
    expect(mocks.sync).toHaveBeenCalledWith(42)
  })

  it('warns without claiming success when post-create metadata is incomplete', async () => {
    mocks.sync.mockResolvedValue({ models: ['x-preview-f-free'], warnings: [{ code: 'upstream_model_metadata_incomplete' }] })
    await openAPIKey(); await clickElement(byTestId('model-whitelist-selector')); await submit()
    await waitFor(() => expect(mocks.warning).toHaveBeenCalledWith('admin.accounts.syncUpstreamModelsMetadataIncomplete'))
  })

  it('applies an explicit outbound identity and user agent to the first write', async () => {
    await openAPIKey()
    await changeElement(byTestId('create-openai-account-user-agent'), { target: { value: '  official-agent/1.0  ' } })
    await clickElement(byTestId('identity-editor')); await submit()
    await waitFor(() => expect(payload().credentials.user_agent).toBe('official-agent/1.0'))
    expect(payload().credentials.outbound_identity).toEqual(mocks.identity)
  })

  it('does not persist the draft identity or user agent after cancellation and reopening', async () => {
    const view = await openAPIKey()
    await changeElement(byTestId('create-openai-account-user-agent'), { target: { value: 'draft-agent' } })
    fireEvent.click(byTestId('identity-editor'))
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    await clickElement(screen.getByText('common.cancel'))
    view.rerender(<ModalHarness show={false} proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
    await act(async () => {})
    view.rerender(<ModalHarness show proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
    await act(async () => {})
    await choosePlatform('OpenAI')
    expect(byTestId('create-openai-account-user-agent')).toHaveValue('')
    expect(screen.getByPlaceholderText('admin.accounts.enterAccountName')).toHaveValue('')
    expect(mocks.create).not.toHaveBeenCalled()
  })
})

describe('OpenAI OAuth, session, PAT and CLI creation', async () => {
  it('exposes manual, session, Agent Identity and PAT methods', async () => {
    await openCodexImport()
    for (const key of ['admin.accounts.oauth.openai.codexSessionAuth', 'admin.accounts.oauth.openai.agentIdentityAuth', 'admin.accounts.oauth.openai.codexPatAuth']) {
      expect(screen.getByText(key)).toBeVisible()
    }
    expect(screen.getByDisplayValue('manual')).toBeVisible()
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it.each([
    { authMode: 'agentIdentity', agentIdentity: { agentRuntimeId: 'runtime' } },
    { agent_identity: { agent_runtime_id: 'runtime' } },
  ])('accepts backend-compatible Agent Identity content %j', async (content) => {
    await openCodexImport()
    await clickElement(screen.getByDisplayValue('agent_identity'))
    await changeElement(screen.getByPlaceholderText('admin.accounts.oauth.openai.agentIdentityPlaceholder'), { target: { value: JSON.stringify(content) } })
    await clickElement(screen.getByText('admin.accounts.oauth.openai.codexSessionImportAndCreate'))
    await waitFor(() => expect(mocks.importSession).toHaveBeenCalled())
  })

  it.each([0, 1, 2])('preserves billing ownership/touched state for session imports (%s toggles)', async (toggles) => {
    await openCodexImport(toggles); await importSession()
    expect(mocks.importSession.mock.calls[0][0].extra?.openai_long_context_billing_enabled).toBe(toggles === 0 ? undefined : toggles === 1)
  })

  it.each([0, 1, 2])('preserves billing ownership/touched state for PAT imports (%s toggles)', async (toggles) => {
    await openCodexImport(toggles); await importPAT()
    expect(mocks.importPAT.mock.calls[0][0].extra?.openai_long_context_billing_enabled).toBe(toggles === 0 ? undefined : toggles === 1)
  })

  it.each(['off', 'unknown', 'failed'])('hides official CLI settings without leaking diagnostics when bridge is %s', async (state) => {
    if (state === 'off') mocks.runtime.mockResolvedValue({ execution_available: true, bridge_enabled: false })
    if (state === 'unknown') mocks.runtime.mockResolvedValue({ execution_available: true })
    if (state === 'failed') mocks.runtime.mockRejectedValue(new Error('private-runtime-diagnostic'))
    mountModal(); await choosePlatform('OpenAI')
    await act(async () => {})
    expect(screen.queryByTestId('codex-cli-create-settings')).toBeNull()
    expect(document.body).not.toHaveTextContent('private-runtime-diagnostic')
  })

  it('initializes the official CLI config and saves it with a new OAuth session import', async () => {
    await openCodexImport()
    expect(byTestId('codex-cli-create-config')).toHaveValue(defaultConfig)
    await clickElement(byTestId('codex-cli-create-mode')); await importSession()
    expect(mocks.importSession.mock.calls[0][0].credential_extras.codex_cli).toEqual({ enabled: true, config_toml: defaultConfig })
  })

  it('retains an edited CLI config across both OAuth steps', async () => {
    mountModal(); await choosePlatform('OpenAI')
    await clickElement(byTestId('codex-cli-create-mode'))
    await inputElement(byTestId('codex-cli-create-config'), { target: { value: 'sandbox_mode = "read-only"' } })
    await fillName('CLI OAuth'); await submit()
    expect(byTestId('codex-cli-create-config')).toHaveValue('sandbox_mode = "read-only"')
    await importSession()
    expect(mocks.importSession.mock.calls[0][0].credential_extras.codex_cli).toEqual({ enabled: true, config_toml: 'sandbox_mode = "read-only"' })
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('does not copy an enabled CLI draft into PAT imports', async () => {
    await openCodexImport(); await clickElement(byTestId('codex-cli-create-mode')); await importPAT()
    expect(screen.queryByTestId('codex-cli-create-settings')).toBeNull()
    expect(mocks.importPAT.mock.calls[0][0].credential_extras?.codex_cli).toBeUndefined()
  })

  it('does not copy an enabled CLI draft into Agent Identity imports', async () => {
    await openCodexImport(); await clickElement(byTestId('codex-cli-create-mode'))
    await clickElement(screen.getByDisplayValue('agent_identity'))
    expect(screen.queryByTestId('codex-cli-create-settings')).toBeNull()
    await importSession(JSON.stringify({ auth_mode: 'agentIdentity', agent_identity: { agent_runtime_id: 'runtime' } }))
    expect(mocks.importSession.mock.calls[0][0].credential_extras?.codex_cli).toBeUndefined()
  })

  it('saves an API-key CLI switch and server default in the first write', async () => {
    await openAPIKey(); expect(byTestId('codex-cli-create-config')).toHaveValue(defaultConfig)
    await clickElement(byTestId('codex-cli-create-mode')); await submit()
    await waitFor(() => expect(payload().credentials.codex_cli).toEqual({ enabled: true, config_toml: defaultConfig }))
  })

  it.each(['off', 'pending', 'failed'])('omits hidden API-key CLI configuration while status is %s', async (state) => {
    if (state === 'off') mocks.runtime.mockResolvedValue({ execution_available: true, bridge_enabled: false })
    if (state === 'pending') mocks.runtime.mockReturnValue(new Promise(() => {}))
    if (state === 'failed') mocks.runtime.mockRejectedValue(new Error('private-runtime-error'))
    await openAPIKey(); await submit(); await waitFor(() => expect(mocks.create).toHaveBeenCalled())
    expect(screen.queryByTestId('codex-cli-create-settings')).toBeNull()
    expect(payload().credentials.codex_cli).toBeUndefined()
  })

  it.each(['device', 'off'])('persists the explicit %s fingerprint default for new imports', async (mode) => {
    await openCodexImport()
    if (mode === 'off') {
      await chooseSelect('create-codex-fingerprint-mode-select', 'admin.accounts.openai.codexFingerprintOff')
    } else expect(byTestId('create-codex-fingerprint-mode-select')).toHaveTextContent('admin.accounts.openai.codexFingerprintDevice')
    await importSession()
    expect(mocks.importSession.mock.calls[0][0].extra.codex_fingerprint_mode).toBe(mode)
  })

  it.each(['refresh', 'mobile-refresh'])('saves CLI settings in the first %s OAuth writes', async (method) => {
    mocks.refresh.mockResolvedValueOnce({ access_token: 'access-one', refresh_token: 'refresh-one', chatgpt_account_id: 'workspace-one' })
      .mockResolvedValueOnce({ access_token: 'access-two', refresh_token: 'refresh-two', chatgpt_account_id: 'workspace-two' })
    await openCodexImport(); await clickElement(byTestId('codex-cli-create-mode'))
    await inputElement(byTestId('codex-cli-create-config'), { target: { value: 'sandbox_mode = "read-only"' } })
    await clickElement(screen.getByDisplayValue(method === 'refresh' ? 'refresh_token' : 'mobile_refresh_token'))
    await inputElement(screen.getByPlaceholderText('admin.accounts.oauth.openai.refreshTokenPlaceholder'), { target: { value: 'refresh-one\nrefresh-two' } })
    expect(screen.getByDisplayValue(method === 'refresh' ? 'refresh_token' : 'mobile_refresh_token')).toBeChecked()
    expect(screen.getByPlaceholderText('admin.accounts.oauth.openai.refreshTokenPlaceholder')).toHaveValue('refresh-one\nrefresh-two')
    expect(screen.getByText('admin.accounts.oauth.openai.validateAndCreate')).toBeEnabled()
    await clickElement(screen.getByText('admin.accounts.oauth.openai.validateAndCreate'))
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2))
    expect(payload(0).credentials).toMatchObject({ access_token: 'access-one', chatgpt_account_id: 'workspace-one', codex_cli: { enabled: true, config_toml: 'sandbox_mode = "read-only"' } })
    expect(payload(1).credentials).toMatchObject({ access_token: 'access-two', chatgpt_account_id: 'workspace-two', codex_cli: { enabled: true, config_toml: 'sandbox_mode = "read-only"' } })
  })

  it('saves CLI settings in the first device OAuth write', async () => {
    mocks.startDevice.mockResolvedValue({ session_id: 'device-session', user_code: 'code', verification_url: 'https://example.test/device', interval_seconds: 1 })
    mocks.pollDevice.mockResolvedValue({ access_token: 'device-access', refresh_token: 'device-refresh', chatgpt_account_id: 'device-workspace' })
    await openCodexImport(); await clickElement(byTestId('codex-cli-create-mode'))
    await inputElement(byTestId('codex-cli-create-config'), { target: { value: 'sandbox_mode = "read-only"' } })
    await clickElement(screen.getByDisplayValue('device_code'))
    await clickElement(screen.getByText('admin.accounts.oauth.openai.startDeviceCode'))
    await waitFor(() => expect(mocks.create).toHaveBeenCalled(), { timeout: 3000 })
    expect(payload().credentials.codex_cli).toEqual({ enabled: true, config_toml: 'sandbox_mode = "read-only"' })
  })

  it.each(['agent_identity', 'codex_pat'])('hides the task reservation for %s input', async (method) => {
    await openCodexImport()
    await clickElement(screen.getByDisplayValue(method === 'agent_identity' ? 'agent_identity' : 'codex_pat'))
    expect(screen.queryByTestId('codex-cli-task-only')).toBeNull()
  })

  it('hides the task reservation for API Key and gates OAuth reservation on the account bridge', async () => {
    mountModal(); await choosePlatform('OpenAI'); await chooseType('API Key')
    expect(screen.queryByTestId('codex-cli-task-only')).toBeNull()
    await chooseType('OAuth'); await fillName(); await submit()
    expect(byTestId('codex-cli-task-only')).toBeDisabled()
    await clickElement(byTestId('codex-cli-create-mode'))
    expect(byTestId('codex-cli-task-only')).toBeEnabled()
  })
})

describe('Gemini upstream cache, tiers and Vertex API key auth', async () => {
  it('offers explicit cache only for a custom URL and persists its TTL', async () => {
    await openAPIKey('Gemini')
    expect(screen.queryByTestId('explicit-cache-upstream-section')).toBeNull()
    await changeElement(screen.getByPlaceholderText('https://generativelanguage.googleapis.com'), { target: { value: 'https://upstream.example.com' } })
    await clickElement(byTestId('explicit-cache-upstream-toggle'))
    await changeElement(byTestId('explicit-cache-upstream-max-ttl'), { target: { value: '1800' } })
    await submit(); await waitFor(() => expect(payload().credentials).toMatchObject({ base_url: 'https://upstream.example.com', explicit_cache_upstream: true, explicit_cache_upstream_max_ttl_seconds: 1800 }))
  })

  it('offers AI Studio tier only for the official URL and omits a stale tier on custom URLs', async () => {
    await openAPIKey('Gemini'); expect(byTestId('gemini-apikey-note')).toBeVisible()
    await chooseSelect('gemini-apikey-tier', 'admin.accounts.gemini.tier.aiStudio.paid')
    await changeElement(screen.getByPlaceholderText('https://generativelanguage.googleapis.com'), { target: { value: 'https://upstream.example.com' } })
    expect(screen.queryByTestId('gemini-apikey-tier')).toBeNull()
    expect(screen.queryByTestId('gemini-apikey-note')).toBeNull()
    await submit(); await waitFor(() => expect(payload().credentials).not.toHaveProperty('tier_id'))
  })

  it('shows the OAuth tier fallback only on OAuth', async () => {
    mountModal(); await choosePlatform('Gemini'); await chooseType('admin.accounts.gemini.accountType.oauthTitle')
    expect(byTestId('gemini-oauth-tier')).toBeVisible(); expect(screen.queryByTestId('gemini-apikey-note')).toBeNull()
  })

  it('retains the selected AI Studio tier for the official URL', async () => {
    await openAPIKey('Gemini'); await chooseSelect('gemini-apikey-tier', 'admin.accounts.gemini.tier.aiStudio.paid')
    await submit(); await waitFor(() => expect(payload().credentials).toMatchObject({ base_url: 'https://generativelanguage.googleapis.com', tier_id: 'aistudio_paid' }))
  })

  it.each([false, true])('creates Gemini Vertex API-key credentials (project present: %s)', async (withProject) => {
    mountModal(); await choosePlatform('Gemini'); await chooseType('admin.accounts.vertexLabel'); await clickElement(byTestId('vertex-auth-mode-apikey')); await fillName()
    await changeElement(byTestId('vertex-api-key-input'), { target: { value: ' vertex-key ' } })
    if (withProject) await changeElement(byTestId('vertex-api-key-project-id-input'), { target: { value: ' my-project ' } })
    await submit(); await waitFor(() => expect(payload()).toMatchObject({ platform: 'gemini', type: 'service_account' }))
    expect(payload().credentials).toEqual({ auth_mode: 'apikey', api_key: 'vertex-key', location: 'global', tier_id: 'vertex', ...(withProject ? { project_id: 'my-project' } : {}) })
  })

  it('keeps Anthropic Vertex on Service Account JSON only', async () => {
    mountModal(); await clickText('admin.accounts.vertexLabel', byTour('account-form-type'))
    expect(screen.queryByTestId('vertex-auth-mode-apikey')).toBeNull(); expect(screen.queryByTestId('vertex-api-key-input')).toBeNull()
  })
})

describe('Ollama Cloud protocol and credit boundaries', async () => {
  async function openOllama() { mountModal(); await choosePlatform('Ollama'); await fillName(); await fillApiKey('sk-ollama') }

  it('defaults to adaptive native endpoints with Anthropic lacking /v1', async () => {
    mountModal(); await choosePlatform('Ollama')
    expect(byTestId('cn-adaptive-base-url-chat_completions')).toHaveValue('https://ollama.com/v1')
    expect(byTestId('cn-adaptive-base-url-anthropic')).toHaveValue('https://ollama.com')
    expect(byTestId('cn-adaptive-base-url-responses')).toHaveValue('https://ollama.com/v1')
  })

  it('creates adaptive legacy credentials with a priced model whitelist and no credit', async () => {
    await openOllama(); await submit(); await waitFor(() => expect(payload().credentials).toMatchObject({ account_mode: 'ollama_legacy', api_protocol: 'adaptive', base_url: 'https://ollama.com/v1', api_base_urls: { chat_completions: 'https://ollama.com/v1', anthropic: 'https://ollama.com', responses: 'https://ollama.com/v1' } }))
    expect(payload().credentials).not.toHaveProperty('monthly_credit_usd')
    expect(Object.keys(payload().credentials.model_mapping as object).length).toBeGreaterThan(0)
  })

  it('locks Anthropic base URL without a duplicate /v1', async () => {
    await openOllama(); await clickText('admin.accounts.cnProviders.apiProtocol.anthropic')
    expect(document.querySelector('form#create-account-form input[type="text"][value^="https://ollama.com"]')).toHaveValue('https://ollama.com')
  })

  it.each([60, 300])('creates credits mode with %s USD', async (amount) => {
    await openOllama(); await clickText('admin.accounts.ollamaCloud.accountMode.credits')
    if (amount === 300) await clickElement(byTestId('ollama-credit-preset-300'))
    await submit(); await waitFor(() => expect(payload().credentials).toMatchObject({ account_mode: 'ollama_credits', monthly_credit_usd: amount }))
  })

  it.each(['0', '-1', ''])('rejects credits mode without a positive amount (%s)', async (amount) => {
    await openOllama(); await clickText('admin.accounts.ollamaCloud.accountMode.credits')
    await changeElement(byTestId('ollama-monthly-credit-usd'), { target: { value: amount } }); await submit()
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('admin.accounts.ollamaCloud.accountMode.monthlyCreditUsdInvalid'))
    expect(mocks.create).not.toHaveBeenCalled()
    expect(screen.getByPlaceholderText('admin.accounts.enterAccountName')).toHaveValue('account')
  })

  it('creates a locked protocol without adaptive URLs or credit', async () => {
    await openOllama(); await clickText('admin.accounts.cnProviders.apiProtocol.chatCompletions'); await submit()
    await waitFor(() => expect(payload().credentials).toMatchObject({ account_mode: 'ollama_legacy', api_protocol: 'chat_completions', base_url: 'https://ollama.com/v1' }))
    expect(payload().credentials).not.toHaveProperty('api_base_urls'); expect(payload().credentials).not.toHaveProperty('monthly_credit_usd')
  })
})

describe('OpenAI default service-tier downgrade override', async () => {
  it('defaults off on official URL and omits it', async () => {
    await openAPIKey()
    expect(byTestId('openai-ignore-default-service-tier-downgrade-toggle')).toBeDisabled()
    expect(byTestId('openai-ignore-default-service-tier-downgrade-toggle')).toHaveAttribute('aria-checked', 'false')
    await submit(); await waitFor(() => expect(mocks.create).toHaveBeenCalled())
    expect(payload().extra).not.toHaveProperty('openai_ignore_default_service_tier_downgrade')
  })

  it('shows the custom URL hint and persists an explicit opt-in', async () => {
    await openAPIKey(); await changeElement(screen.getByPlaceholderText('https://api.openai.com'), { target: { value: 'http://127.0.0.1:8080/v1' } })
    expect(byTestId('openai-ignore-default-service-tier-downgrade-custom-base-url-hint')).toBeVisible()
    await clickElement(byTestId('openai-ignore-default-service-tier-downgrade-toggle')); await submit()
    await waitFor(() => expect(payload().extra?.openai_ignore_default_service_tier_downgrade).toBe(true))
  })

  it.each(['platform', 'type'])('resets on %s switch and omits the stale value', async (switchKind) => {
    await openAPIKey(); await changeElement(screen.getByPlaceholderText('https://api.openai.com'), { target: { value: 'https://relay.example/v1' } })
    await clickElement(byTestId('openai-ignore-default-service-tier-downgrade-toggle'))
    if (switchKind === 'platform') await choosePlatform('Kimi'); else await chooseType('OAuth')
    expect(screen.queryByTestId('openai-ignore-default-service-tier-downgrade-toggle')).toBeNull()
    if (switchKind === 'platform') { await choosePlatform('OpenAI'); await chooseType('API Key') } else await chooseType('API Key')
    expect(byTestId('openai-ignore-default-service-tier-downgrade-toggle')).toHaveAttribute('aria-checked', 'false')
    await submit(); await waitFor(() => expect(mocks.create).toHaveBeenCalled())
    expect(payload().extra).not.toHaveProperty('openai_ignore_default_service_tier_downgrade')
  })
})

describe('platform catalog and provider-specific creation', async () => {
  const customCatalog = {
    platforms: [...BUILTIN_PLATFORM_CATALOG.platforms,
      { id: 'acme_router', display_name: 'Acme Router', gateway: 'openai', cn_provider: false, multi_protocol: { default_mode: 'standard', routing: 'by_model', modes: [
        { mode: 'standard', base_urls: { chat_completions: 'https://api.acme-router.example/provider/v1', anthropic: 'https://api.acme-router.example/provider' }, protocol_rules: [{ pattern: 'claude-*', protocol: 'anthropic' }] },
        { mode: 'team', base_urls: { chat_completions: 'https://team.acme-router.example/provider/v1', anthropic: 'https://team.acme-router.example/provider' }, protocol_rules: [{ pattern: 'sonnet-*', protocol: 'anthropic' }] },
      ] } },
      { id: 'acme_chat', display_name: 'Acme Chat', gateway: 'openai', cn_provider: false, multi_protocol: { default_mode: 'pass', routing: 'by_inbound', modes: [{ mode: 'pass', base_urls: { chat_completions: 'https://api.acme-chat.example/v1' } }] } },
    ], composite_precedence: [...BUILTIN_PLATFORM_CATALOG.composite_precedence, 'acme_router', 'acme_chat'],
  }

  it('groups CN providers above aggregators', async () => {
    mountModal()
    expect(within(byTestId('platform-row-cn')).getAllByRole('button').map(b => b.textContent?.trim())).toEqual(['Kimi', 'Zhipu GLM', 'DeepSeek', 'MiniMax', 'StepFun'])
    expect(within(byTestId('platform-row-aggregators')).getAllByRole('button').map(b => b.textContent?.trim())).toEqual(['OpenCode', 'Command Code', 'Cline', 'Ollama'])
  })

  it('creates a by-model provider from profile defaults without unsupported endpoints or model restrictions', async () => {
    setPlatformCatalog(customCatalog); mountModal(); await clickElement(byTestId('platform-button-acme_router')); await fillName(); await fillApiKey('sk-cc'); await submit()
    await waitFor(() => expect(payload()).toMatchObject({ platform: 'acme_router', type: 'apikey', credentials: { api_key: 'sk-cc', account_mode: 'standard', api_protocol: 'adaptive', base_url: 'https://api.acme-router.example/provider/v1', api_base_urls: { chat_completions: 'https://api.acme-router.example/provider/v1', anthropic: 'https://api.acme-router.example/provider' }, protocol_rules: [{ pattern: 'claude-*', protocol: 'anthropic' }] } }))
    expect(payload().credentials.api_base_urls).not.toHaveProperty('responses'); expect(payload().credentials).not.toHaveProperty('model_mapping')
  })

  it('switches provider endpoints and default rules with mode', async () => {
    setPlatformCatalog(customCatalog); mountModal(); await clickElement(byTestId('platform-button-acme_router'))
    await clickElement(within(byTestId('generic-account-mode')).getAllByRole('button')[1]!); await fillName(); await fillApiKey('sk-cc'); await submit()
    await waitFor(() => expect(payload().credentials).toMatchObject({ account_mode: 'team', base_url: 'https://team.acme-router.example/provider/v1', api_base_urls: { chat_completions: 'https://team.acme-router.example/provider/v1', anthropic: 'https://team.acme-router.example/provider' }, protocol_rules: [{ pattern: 'sonnet-*', protocol: 'anthropic' }] }))
  })

  it('creates a single-mode by-inbound provider without mode selector or rules', async () => {
    setPlatformCatalog(customCatalog); mountModal(); await clickElement(byTestId('platform-button-acme_chat'))
    expect(screen.queryByTestId('generic-account-mode')).toBeNull(); await fillName(); await fillApiKey('sk-acme-chat'); await submit()
    await waitFor(() => expect(payload().credentials).toMatchObject({ account_mode: 'pass', api_protocol: 'adaptive', base_url: 'https://api.acme-chat.example/v1', api_base_urls: { chat_completions: 'https://api.acme-chat.example/v1' } }))
    expect(payload().credentials).not.toHaveProperty('protocol_rules')
  })

  it('restores Kimi defaults after a server-only provider', async () => {
    setPlatformCatalog(customCatalog); mountModal(); await clickElement(byTestId('platform-button-acme_router')); await choosePlatform('Kimi'); await fillName(); await fillApiKey('sk-kimi'); await submit()
    await waitFor(() => expect(payload().credentials).toMatchObject({ account_mode: 'payg', base_url: 'https://api.moonshot.cn/v1' }))
    expect(payload().credentials).not.toHaveProperty('protocol_rules')
  })

  it('creates Cline with only Chat Completions and no account type', async () => {
    mountModal(); await choosePlatform('Cline'); expect(screen.queryByTestId('generic-account-mode')).toBeNull(); await fillName(); await fillApiKey('sk-cline'); await submit()
    await waitFor(() => expect(payload()).toMatchObject({ platform: 'cline', credentials: { account_mode: 'payg', api_protocol: 'adaptive', base_url: 'https://api.cline.bot/api/v1', api_base_urls: { chat_completions: 'https://api.cline.bot/api/v1' } } }))
    expect(payload().credentials).not.toHaveProperty('protocol_rules')
    expect(payload().credentials.api_base_urls).not.toHaveProperty('responses'); expect(payload().credentials.api_base_urls).not.toHaveProperty('anthropic')
  })

  it.each([
    ['Kimi', 'payg', { account_mode: 'payg', api_protocol: 'adaptive', base_url: 'https://api.moonshot.cn/v1', api_base_urls: { chat_completions: 'https://api.moonshot.cn/v1', anthropic: 'https://api.moonshot.cn/anthropic', responses: 'https://api.moonshot.cn/v1' } }],
    ['Kimi', 'coding', { account_mode: 'coding', api_protocol: 'adaptive', base_url: 'https://api.kimi.com/coding/v1', api_base_urls: { chat_completions: 'https://api.kimi.com/coding/v1', anthropic: 'https://api.kimi.com/coding', responses: 'https://api.kimi.com/coding/v1' } }],
    ['MiniMax', 'payg', { account_mode: 'payg', api_protocol: 'adaptive', base_url: 'https://api.minimaxi.com/v1', api_base_urls: { chat_completions: 'https://api.minimaxi.com/v1', anthropic: 'https://api.minimaxi.com/anthropic', responses: 'https://api.minimaxi.com/v1' } }],
  ] as const)('creates adaptive %s %s endpoints', async (platform, mode, expected) => {
    const view = mountModal(); await choosePlatform(platform); if (mode === 'coding') await chooseMode('admin.accounts.cnProviders.accountMode.coding'); await fillName(); await fillApiKey('sk-provider'); await submit()
    await waitFor(() => expect(payload().credentials).toMatchObject(expected))
    view.unmount()
  })

  it('saves international Step Plan as Chat Completions after region preset and mode change', async () => {
    const view = mountModal()
    const root = view.container
    const dialog = within(root)
    await clickText('StepFun', root)
    const regionSelect = Array.from(root.querySelectorAll('select')).find(select => select.parentElement?.parentElement?.textContent?.includes('admin.accounts.baseUrl'))!
    await changeElement(regionSelect, 'global')
    const mode = root.querySelector<HTMLElement>('[data-tour="account-form-mode"]')!
    await clickText('admin.accounts.cnProviders.accountMode.coding', mode)
    await changeElement(dialog.getByPlaceholderText('admin.accounts.enterAccountName'), 'account')
    await changeElement(root.querySelector('form#create-account-form input[type="password"]')!, 'step-key')
    await act(async () => { fireEvent.submit(root.querySelector('form#create-account-form')!) })
    await waitFor(() => expect(payload()).toMatchObject({ platform: 'stepfun', type: 'apikey', credentials: { region: 'global', api_key: 'step-key', account_mode: 'coding', api_protocol: 'chat_completions', base_url: 'https://api.stepfun.ai/step_plan/v1' } }))
    expect(payload().credentials.api_base_urls).toBeUndefined()
  })

  it('uses the edited adaptive Chat endpoint in preview credentials', async () => {
    mountModal(); await choosePlatform('Kimi'); await changeElement(byTestId('cn-adaptive-base-url-chat_completions'), { target: { value: 'https://relay.example.com/v1' } }); await fillApiKey('sk-relay')
    expect(byTestId('model-whitelist-selector')).toHaveAttribute('data-sync', expect.stringContaining('"base_url":"https://relay.example.com/v1"'))
  })

  it('submits OpenCode Zen default rules and endpoints', async () => {
    mountModal(); await choosePlatform('OpenCode'); await fillName(); await fillApiKey('sk-opencode-zen'); await submit()
    await waitFor(() => expect(payload().credentials).toMatchObject({ account_mode: 'zen', api_protocol: 'adaptive', base_url: 'https://opencode.ai/zen/v1', api_base_urls: { chat_completions: 'https://opencode.ai/zen/v1', anthropic: 'https://opencode.ai/zen', responses: 'https://opencode.ai/zen/v1' }, protocol_rules: zenRules }))
  })

  it('submits OpenCode GO rules and endpoints after mode switch', async () => {
    mountModal(); await choosePlatform('OpenCode'); await chooseMode('admin.accounts.opencodeGo.accountMode.go'); await fillName(); await fillApiKey('sk-opencode-go'); await submit()
    await waitFor(() => expect(payload().credentials).toMatchObject({ account_mode: 'go', api_protocol: 'adaptive', base_url: 'https://opencode.ai/zen/go/v1', api_base_urls: { chat_completions: 'https://opencode.ai/zen/go/v1', anthropic: 'https://opencode.ai/zen/go', responses: 'https://opencode.ai/zen/go/v1' }, protocol_rules: [
      { pattern: 'grok-*', protocol: 'responses' }, { pattern: 'gpt-*', protocol: 'responses' }, { pattern: 'muse-spark-*', protocol: 'responses' }, { pattern: 'minimax-*', protocol: 'anthropic' }, { pattern: 'qwen*', protocol: 'anthropic' },
    ] }))
  })
})

describe('Anthropic setup-token branch', () => {
  it('generates the setup-token URL rather than the OAuth URL', async () => {
    mountModal(); await clickElement(screen.getByDisplayValue('setup-token')); await fillName('setup token'); await submit()
    await clickElement(screen.getByText('admin.accounts.oauth.generateAuthUrl'))
    await waitFor(() => expect(mocks.generateAuthUrl).toHaveBeenCalledWith('/admin/accounts/generate-setup-token-url', {}))
    expect(mocks.create).not.toHaveBeenCalled()
  })
})

describe('Grok account creation', () => {
  it('offers API Key beside OAuth with the official xAI default and exact payload', async () => {
    mountModal(); await choosePlatform('Grok')
    expect(byTour('account-form-type')).toHaveTextContent('OAuth')
    await clickElement(byTestId('grok-account-type-api-key'))
    expect(screen.getByPlaceholderText('https://api.x.ai/v1')).toHaveValue('https://api.x.ai/v1')
    expect(screen.getByPlaceholderText('xai-...')).toHaveAttribute('type', 'password')
    await fillName('Grok key'); await fillApiKey('xai-synthetic'); await submit()
    await waitFor(() => expect(payload()).toMatchObject({ platform: 'grok', type: 'apikey', credentials: { api_key: 'xai-synthetic', base_url: 'https://api.x.ai/v1' } }))
  })

  it('exposes custom upstream URL and header override only for OAuth', async () => {
    mountModal(); await choosePlatform('Grok')
    expect(byTestId('grok-custom-base-url-toggle')).toBeVisible()
    expect(screen.getByText('admin.accounts.headerOverride.title')).toBeVisible()
    await clickElement(byTestId('grok-account-type-api-key'))
    expect(screen.queryByTestId('grok-custom-base-url-toggle')).toBeNull()
    expect(screen.queryByTestId('grok-custom-base-url-input')).toBeNull()
  })

  it.each(['refresh', 'sso'])('validates and applies Grok upstream config on the %s create path', async (method) => {
    mountModal(); await choosePlatform('Grok'); await fillName('Grok OAuth')
    await clickElement(byTestId('grok-custom-base-url-toggle'))
    await changeElement(byTestId('grok-custom-base-url-input'), 'https://grok-relay.example/v1')
    const headerSection = screen.getByText('admin.accounts.headerOverride.title').closest('div.border-t') as HTMLElement
    await clickElement(within(headerSection).getByRole('switch'))
    await clickElement(byTestId('header-override-editor'))
    await submit()
    await clickElement(screen.getByDisplayValue(method === 'refresh' ? 'refresh_token' : 'sso_cookie'))
    const placeholder = method === 'refresh' ? 'admin.accounts.oauth.grok.refreshTokenPlaceholder' : 'admin.accounts.oauth.grok.ssoCookiePlaceholder'
    await inputElement(screen.getByPlaceholderText(placeholder), method === 'refresh' ? 'synthetic-refresh' : 'synthetic-sso')
    await clickElement(screen.getByText(method === 'refresh' ? 'admin.accounts.oauth.grok.validateAndCreate' : 'admin.accounts.oauth.grok.convertSSOAndCreate'))
    if (method === 'refresh') {
      await waitFor(() => expect(payload().credentials).toMatchObject({ base_url: 'https://grok-relay.example/v1', header_override_enabled: true, header_overrides: { 'x-test': 'synthetic' } }))
      expect(JSON.stringify(payload())).not.toContain('synthetic-refresh')
    } else {
      await waitFor(() => expect(mocks.grokSSO).toHaveBeenCalled())
      expect(mocks.grokSSO.mock.calls[0][0].credentials).toMatchObject({ base_url: 'https://grok-relay.example/v1', header_override_enabled: true, header_overrides: { 'x-test': 'synthetic' } })
      expect(mocks.grokSSO.mock.calls[0][0].credentials).not.toHaveProperty('sso_tokens')
      expect(mocks.grokSSO.mock.calls[0][0].credentials).not.toHaveProperty('password')
    }
  })

  it.each(['refresh', 'sso'])('rejects invalid Grok upstream config before %s side effects', async (method) => {
    mountModal(); await choosePlatform('Grok'); await fillName('Grok invalid')
    await clickElement(byTestId('grok-custom-base-url-toggle'))
    await changeElement(byTestId('grok-custom-base-url-input'), 'file:///etc/passwd')
    await submit()
    await clickElement(screen.getByDisplayValue(method === 'refresh' ? 'refresh_token' : 'sso_cookie'))
    const placeholder = method === 'refresh' ? 'admin.accounts.oauth.grok.refreshTokenPlaceholder' : 'admin.accounts.oauth.grok.ssoCookiePlaceholder'
    await inputElement(screen.getByPlaceholderText(placeholder), 'synthetic-secret')
    await clickElement(screen.getByText(method === 'refresh' ? 'admin.accounts.oauth.grok.validateAndCreate' : 'admin.accounts.oauth.grok.convertSSOAndCreate'))
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('admin.accounts.grokCustomBaseUrl.invalid'))
    expect(mocks.grokRefresh).not.toHaveBeenCalled(); expect(mocks.grokSSO).not.toHaveBeenCalled(); expect(mocks.create).not.toHaveBeenCalled()
  })

  it('hides the password authorization option', async () => {
    mountModal(); await choosePlatform('Grok'); await fillName('Grok OAuth'); await submit()
    expect(screen.queryByText('admin.accounts.oauth.grok.emailPasswordAuth')).toBeNull()
  })
})

describe('validation, failure retention and duplicate prevention', async () => {
  it.each(['name', 'key'])('blocks API-key creation when %s is missing', async (missing) => {
    mountModal(); await choosePlatform('OpenAI'); await chooseType('API Key')
    if (missing === 'name') await fillApiKey(); else await fillName()
    await submit(); await waitFor(() => expect(mocks.error).toHaveBeenCalledWith(missing === 'name' ? 'admin.accounts.pleaseEnterAccountName' : 'admin.accounts.pleaseEnterApiKey'))
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('requires an OAuth account name before advancing', async () => {
    mountModal(); await choosePlatform('OpenAI'); await submit()
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('admin.accounts.pleaseEnterAccountName'))
    expect(screen.getByPlaceholderText('admin.accounts.enterAccountName')).toBeVisible()
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('retains the failed draft and permits a successful retry', async () => {
    mocks.create.mockRejectedValueOnce({ response: { data: { message: 'upstream rejected synthetic key' } } })
    await openAPIKey(); await submit()
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('upstream rejected synthetic key'))
    expect(screen.getByPlaceholderText('admin.accounts.enterAccountName')).toHaveValue('account')
    expect(document.querySelector('form#create-account-form input[type="password"]')).toHaveValue('test-api-key')
    await submit(); await waitFor(() => expect(mocks.created).toHaveBeenCalledOnce())
    expect(mocks.create).toHaveBeenCalledTimes(2)
  })

  it('prevents duplicate creation while the first submission is pending', async () => {
    let resolve!: (value: { id: number }) => void
    mocks.create.mockReturnValue(new Promise<void>((yes) => { resolve = yes }))
    await openAPIKey(); await submit(); await submit()
    expect(mocks.create).toHaveBeenCalledOnce()
    await act(async () => resolve({ id: 42 }))
  })
})

// Provider payloads below follow the legacy counterpart's create contract. Each
// case pairs an accepted payload with rejected input or a forbidden side effect.
describe('second wave: provider and credential partitions', () => {
  async function openAnthropicKey() {
    mountModal(); await clickText('admin.accounts.claudeConsole'); await fillName(); await fillApiKey('sk-ant-synthetic')
  }
  async function openBedrock() {
    mountModal(); await clickText('admin.accounts.bedrockLabel', byTour('account-form-type')); await fillName()
  }
  async function openVertexSA() {
    mountModal(); await choosePlatform('Gemini'); await chooseType('admin.accounts.vertexLabel'); await fillName()
  }
  async function toggleLabel(key: string) {
    const label = screen.getByText(key, { selector: 'label' })
    const container = label.closest('div.flex.items-center.justify-between') ?? label.parentElement!.parentElement!
    const toggle = container.querySelector<HTMLElement>('[role="switch"]')
    expect(toggle, `switch for ${key}`).not.toBeNull()
    await clickElement(toggle!)
  }
  async function chooseSelectByOption(label: string, value: string) {
    const select = Array.from(document.querySelectorAll('select')).find(item => Array.from(item.options).some(option => option.textContent === label))
    expect(select, `select containing ${label}`).toBeDefined()
    await changeElement(select!, value)
  }

  it('persists Anthropic bearer auth, passthrough and web-search override without retired defaults', async () => {
    mocks.webSearch.mockResolvedValue({ enabled: true, providers: ['anthropic'] })
    await openAnthropicKey()
    await toggleLabel('admin.accounts.anthropic.apiKeyPassthrough')
    await chooseSelectByOption('admin.accounts.anthropic.apiKeyAuthSchemeBearer', 'authorization_bearer')
    await chooseSelectByOption('admin.accounts.anthropic.webSearchDisabled', 'disabled')
    await submit()
    await waitFor(() => expect(payload()).toMatchObject({ platform: 'anthropic', type: 'apikey', credentials: { api_key: 'sk-ant-synthetic' } }))
    expect(payload().extra).toEqual({ anthropic_passthrough: true, anthropic_apikey_auth_scheme: 'authorization_bearer', web_search_emulation: 'disabled' })
  })

  it.each([
    ['', '', 'admin.accounts.bedrockAccessKeyIdRequired'],
    ['AKIA-SYNTHETIC', '', 'admin.accounts.bedrockSecretAccessKeyRequired'],
  ])('rejects incomplete Bedrock SigV4 credentials (%s)', async (access, secret, errorKey) => {
    await openBedrock()
    await changeElement(screen.getByPlaceholderText('AKIA...'), access)
    await changeElement(document.querySelectorAll<HTMLInputElement>('form#create-account-form input[type="password"]')[0]!, secret)
    await submit()
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith(errorKey))
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('creates trimmed Bedrock SigV4 credentials and omits an empty session token', async () => {
    await openBedrock()
    await changeElement(screen.getByPlaceholderText('AKIA...'), ' AKIA-SYNTHETIC ')
    await changeElement(document.querySelectorAll<HTMLInputElement>('form#create-account-form input[type="password"]')[0]!, ' synthetic-secret ')
    const region = document.querySelector('select:has(option[value="us-west-2"])')!
    expect(region).not.toBeNull()
    await changeElement(region, 'us-west-2')
    await submit()
    await waitFor(() => expect(payload().credentials).toEqual({ auth_mode: 'sigv4', aws_region: 'us-west-2', aws_access_key_id: 'AKIA-SYNTHETIC', aws_secret_access_key: 'synthetic-secret' }))
  })

  it('requires a Bedrock API key and creates it without SigV4 fields', async () => {
    await openBedrock(); await clickElement(screen.getByDisplayValue('apikey')); await submit()
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('admin.accounts.bedrockApiKeyRequired'))
    expect(mocks.create).not.toHaveBeenCalled()
    await changeElement(document.querySelector<HTMLInputElement>('form#create-account-form input[type="password"]')!, ' bedrock-key ')
    await submit()
    await waitFor(() => expect(payload().credentials).toEqual({ auth_mode: 'apikey', aws_region: 'us-east-1', api_key: 'bedrock-key' }))
  })

  it.each(['{', '{}', JSON.stringify({ project_id: 'p', client_email: 'e', private_key: '' })])('rejects invalid Vertex JSON %j before creation', async json => {
    await openVertexSA()
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
    Object.defineProperty(input, 'files', { configurable: true, value: [{ text: async () => json }] })
    await act(async () => { fireEvent.change(input); await new Promise(resolve => setTimeout(resolve, 0)) })
    await submit()
    expect(mocks.create).not.toHaveBeenCalled()
    expect(mocks.error).toHaveBeenCalledWith(json === '{' ? 'admin.accounts.vertexSaJsonInvalid' : 'admin.accounts.vertexSaJsonMissingFields')
    expect(screen.getByPlaceholderText('admin.accounts.vertexProjectIdPlaceholder')).toHaveValue('')
  })

  it('creates Vertex SA credentials from an uploaded JSON and resets the file input', async () => {
    await openVertexSA()
    const json = JSON.stringify({ project_id: ' project-a ', client_email: ' sa@example.test ', private_key: ' private-key ' })
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
    Object.defineProperty(input, 'files', { configurable: true, value: [{ text: async () => json }] })
    await act(async () => { fireEvent.change(input); await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(screen.getByPlaceholderText('admin.accounts.vertexProjectIdPlaceholder')).toHaveValue('project-a')
    await submit()
    await waitFor(() => expect(payload().credentials).toEqual({ service_account_json: JSON.stringify(JSON.parse(json)), project_id: 'project-a', client_email: 'sa@example.test', location: 'global', tier_id: 'vertex' }))
    expect(input.value).toBe('')
  })

  it.each([
    ['', '', 'admin.accounts.upstream.pleaseEnterBaseUrl'],
    ['https://relay.example/v1', '', 'admin.accounts.upstream.pleaseEnterApiKey'],
  ])('validates Antigravity upstream credentials before any write', async (baseUrl, key, errorKey) => {
    mountModal(); await choosePlatform('Antigravity'); await clickText('API Key'); await fillName()
    await changeElement(screen.getByPlaceholderText('https://cloudcode-pa.googleapis.com'), baseUrl)
    await changeElement(screen.getByPlaceholderText('sk-...'), key)
    await submit()
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith(errorKey))
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('creates an Antigravity upstream account with trimmed URL and key', async () => {
    mountModal(); await choosePlatform('Antigravity'); await clickText('API Key'); await fillName()
    await changeElement(screen.getByPlaceholderText('https://cloudcode-pa.googleapis.com'), ' https://relay.example/v1 ')
    await changeElement(screen.getByPlaceholderText('sk-...'), ' upstream-key ')
    await submit()
    await waitFor(() => expect(payload()).toMatchObject({ platform: 'antigravity', type: 'apikey', credentials: { base_url: 'https://relay.example/v1', api_key: 'upstream-key' } }))
  })

  it('persists scheduling, groups and auto-pause without implicit expiry', async () => {
    mountModal([{ id: 3, name: 'Group', platform: 'openai', status: 'active' }] as AdminGroup[])
    await choosePlatform('OpenAI'); await chooseType('API Key'); await fillName(); await fillApiKey()
    await clickElement(byTestId('select-pricing-groups'))
    await changeElement(document.querySelector('form#create-account-form input[type="number"][value="10"]')!, '12')
    await changeElement(byTour('account-form-priority'), '7')
    await changeElement(document.querySelector('input[step="0.001"]')!, '1.25')
    await toggleLabel('admin.accounts.autoPauseOnExpired')
    await submit()
    await waitFor(() => expect(payload()).toMatchObject({ group_ids: [1, 2], concurrency: 12, priority: 7, rate_multiplier: 1.25, auto_pause_on_expired: false, expires_at: null }))
  })
})

describe('second wave: advanced credential validation and cancellation', () => {
  async function toggleLabel(key: string) {
    const label = screen.getByText(key, { selector: 'label' })
    const container = label.closest('div.flex.items-center.justify-between') ?? label.parentElement!.parentElement!
    await clickElement(container.querySelector<HTMLElement>('[role="switch"]')!)
  }
  async function openKey() { return openAPIKey() }

  it('normalizes pool retries and filters malformed or duplicate status codes', async () => {
    await openKey(); await toggleLabel('admin.accounts.poolMode')
    await changeElement(document.querySelector('input[max="10"]')!, '99')
    await changeElement(screen.getByPlaceholderText('401, 403, 429'), '503,401,401,99,600,1.5,x')
    await submit()
    await waitFor(() => expect(payload().credentials).toMatchObject({ pool_mode: true, pool_mode_retry_count: 10, pool_mode_retry_status_codes: [401, 503] }))
  })

  it('removes pool retry settings when the feature is switched back off', async () => {
    await openKey(); await toggleLabel('admin.accounts.poolMode'); await submit()
    await waitFor(() => expect(payload(0).credentials.pool_mode).toBe(true))
    await toggleLabel('admin.accounts.poolMode'); await submit()
    await waitFor(() => expect(payload(1).credentials).not.toHaveProperty('pool_mode'))
    expect(payload(1).credentials).not.toHaveProperty('pool_mode_retry_count')
  })

  it('requires explicit confirmation for destructive custom error codes and rejects duplicates', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    try {
      await openKey(); await toggleLabel('admin.accounts.customErrorCodes')
      await clickElement(screen.getByRole('button', { name: /^429/ }))
      const input = screen.getByPlaceholderText('admin.accounts.enterErrorCode')
      await changeElement(input, '429'); await clickElement(input.parentElement!.querySelector('button')!)
      await submit()
      await waitFor(() => expect(payload().credentials.custom_error_codes).toEqual([]))
      confirm.mockReturnValue(true)
      await clickElement(screen.getByRole('button', { name: /^429/ }))
      await submit()
      await waitFor(() => expect(payload(1).credentials.custom_error_codes).toEqual([429]))
      expect(confirm).toHaveBeenCalled()
    } finally { confirm.mockRestore() }
  })

  it('rejects an enabled temporary-unschedulable section without valid rules', async () => {
    await openKey(); await toggleLabel('admin.accounts.tempUnschedulable.title'); await submit()
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('admin.accounts.tempUnschedulable.rulesInvalid'))
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('saves normalized temporary rules and strips them when disabled', async () => {
    await openKey(); await toggleLabel('admin.accounts.tempUnschedulable.title')
    await clickElement(screen.getByRole('button', { name: /admin.accounts.tempUnschedulable.presets.overloadLabel/ }))
    const keywords = screen.getByPlaceholderText('admin.accounts.tempUnschedulable.keywordsPlaceholder')
    await changeElement(keywords, ' overloaded, too many; ')
    await changeElement(screen.getByPlaceholderText('admin.accounts.tempUnschedulable.descriptionPlaceholder'), ' test ')
    await submit()
    await waitFor(() => expect(payload().credentials.temp_unschedulable_rules).toEqual([{ error_code: 529, keywords: ['overloaded', 'too many'], duration_minutes: 60, description: 'test', scope: 'model' }]))
    await toggleLabel('admin.accounts.tempUnschedulable.title'); await submit()
    await waitFor(() => expect(payload(1).credentials).not.toHaveProperty('temp_unschedulable_enabled'))
    expect(payload(1).credentials).not.toHaveProperty('temp_unschedulable_rules')
  })

  it('reports TLS profile load failure without exposing the API error and still permits creation', async () => {
    mocks.tlsProfiles.mockRejectedValue(new Error('private-profile-diagnostic'))
    const view = render(<ModalHarness show={false} proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
    await act(async () => { view.rerender(<ModalHarness show proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />) })
    await choosePlatform('OpenAI'); await chooseType('API Key'); await fillName(); await fillApiKey()
    expect(byTestId('create-tls-fingerprint')).toBeVisible()
    await submit()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('admin.tlsFingerprintProfiles.loadFailed'))
    expect(document.body).not.toHaveTextContent('private-profile-diagnostic')
    await waitFor(() => expect(payload().credentials.api_key).toBe('test-api-key'))
  })

  it('ignores a create response that finishes after cancellation and reopening', async () => {
    let resolve!: (value: { id: number }) => void
    mocks.create.mockReturnValueOnce(new Promise<void>(yes => { resolve = yes }))
    const view = await openKey(); await submit()
    expect(mocks.create).toHaveBeenCalledOnce()
    await clickElement(screen.getByText('common.cancel'))
    view.rerender(<ModalHarness show={false} proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
    await act(async () => {})
    view.rerender(<ModalHarness show proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
    await act(async () => resolve({ id: 42 }))
    expect(mocks.created).not.toHaveBeenCalled()
    expect(mocks.sync).not.toHaveBeenCalled()
    expect(mocks.success).not.toHaveBeenCalled()
    expect(screen.getByPlaceholderText('admin.accounts.enterAccountName')).toHaveValue('')
  })

  it('creates an Anthropic OAuth account with quota controls and never treats back-navigation as a write', async () => {
    mountModal(); await fillName('Anthropic OAuth'); await submit()
    await clickElement(screen.getByText('admin.accounts.oauth.generateAuthUrl'))
    await waitFor(() => expect(mocks.generateAuthUrl).toHaveBeenCalledWith('/admin/accounts/generate-auth-url', {}))
    expect(mocks.create).not.toHaveBeenCalled()
    const costLabel = screen.getByText('admin.accounts.quotaControl.windowCost.label', { selector: 'label' })
    await clickElement(costLabel.closest('div.flex.items-center.justify-between')!.querySelector('[role="switch"]')!)
    await changeElement(screen.getByPlaceholderText('admin.accounts.quotaControl.windowCost.limitPlaceholder'), '25')
    await changeElement(screen.getByPlaceholderText('admin.accounts.quotaControl.windowCost.stickyReservePlaceholder'), '5')
    await clickText('common.back')
    expect(screen.getByPlaceholderText('admin.accounts.enterAccountName')).toHaveValue('Anthropic OAuth')
    expect(mocks.create).not.toHaveBeenCalled()
    await submit(); await clickElement(screen.getByText('admin.accounts.oauth.generateAuthUrl'))
    await changeElement(screen.getByPlaceholderText('admin.accounts.oauth.authCodePlaceholder'), ' synthetic-code ')
    await clickElement(screen.getByText('admin.accounts.oauth.completeAuth'))
    await waitFor(() => expect(mocks.create).toHaveBeenCalled())
    expect(mocks.exchangeCode).toHaveBeenCalledWith('/admin/accounts/exchange-code', { session_id: 'session', code: 'synthetic-code' })
    expect(payload().extra).toMatchObject({ window_cost_limit: 25, window_cost_sticky_reserve: 5 })
  })

  it('stops device authorization on denial without creating an account', async () => {
    mocks.startDevice.mockResolvedValue({ session_id: 'denied-session', user_code: 'code', verification_url: 'https://example.test/device', interval_seconds: 1 })
    mocks.pollDevice.mockRejectedValue({ response: { data: { error: 'access_denied' } } })
    await openCodexImport(); await clickElement(screen.getByDisplayValue('device_code')); await clickElement(screen.getByText('admin.accounts.oauth.openai.startDeviceCode'))
    await waitFor(() => expect(mocks.pollDevice).toHaveBeenCalled())
    await waitFor(() => expect(mocks.error).toHaveBeenCalled())
    expect(mocks.create).not.toHaveBeenCalled()
    expect(mocks.created).not.toHaveBeenCalled()
  })

  it('rejects blank Codex session imports without calling the backend', async () => {
    await openCodexImport(); await clickElement(screen.getByDisplayValue('codex_session'))
    await changeElement(screen.getByPlaceholderText('admin.accounts.oauth.openai.codexSessionPlaceholder'), '   ')
    await clickElement(screen.getByText('admin.accounts.oauth.openai.codexSessionImportAndCreate'))
    expect(screen.getByText('admin.accounts.oauth.openai.codexSessionImportAndCreate')).toBeDisabled()
    expect(mocks.importSession).not.toHaveBeenCalled()
    expect(mocks.created).not.toHaveBeenCalled()
  })

  it('reports partial Codex session import without claiming full success or closing the draft', async () => {
    mocks.importSession.mockResolvedValueOnce({ created: 1, updated: 0, skipped: 0, failed: 1, errors: [{ index: 2, message: 'synthetic import failure' }], warnings: [] })
    await openCodexImport(); await importSession()
    await waitFor(() => expect(mocks.warning).toHaveBeenCalled())
    expect(mocks.warning.mock.calls[0][0]).toBe('admin.accounts.oauth.openai.codexSessionImportPartial')
    expect(mocks.success).not.toHaveBeenCalled()
    expect(mocks.created).toHaveBeenCalledOnce()
    expect(mocks.close).not.toHaveBeenCalled()
    expect(screen.getByPlaceholderText('admin.accounts.oauth.openai.codexSessionPlaceholder')).toHaveValue('{"access_token":"synthetic-session"}')
  })

  it('retains a rejected Codex PAT draft and permits retry without duplicate success', async () => {
    mocks.importPAT.mockRejectedValueOnce({ response: { data: { detail: 'PAT rejected' } } })
    await openCodexImport(); await clickElement(screen.getByDisplayValue('codex_pat'))
    await changeElement(screen.getByPlaceholderText('admin.accounts.oauth.openai.codexPatPlaceholder'), 'pat-token')
    await clickElement(screen.getByText('admin.accounts.oauth.openai.codexPatImportAndCreate'))
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('PAT rejected'))
    expect(mocks.created).not.toHaveBeenCalled()
    expect(screen.getByPlaceholderText('admin.accounts.oauth.openai.codexPatPlaceholder')).toHaveValue('pat-token')
    await clickElement(screen.getByText('admin.accounts.oauth.openai.codexPatImportAndCreate'))
    await waitFor(() => expect(mocks.created).toHaveBeenCalledOnce())
    expect(mocks.importPAT).toHaveBeenCalledTimes(2)
  })

  it('cancels a mixed-channel warning without retrying the rejected write', async () => {
    mocks.create.mockRejectedValueOnce({ response: { status: 409, data: { error: 'mixed_channel_warning', message: 'Mixed channel warning' } } })
    await openAnthropicKeyForRisk(); await submit()
    await waitFor(() => expect(screen.getByRole('alertdialog')).toHaveTextContent('Mixed channel warning'))
    await clickElement(screen.getByText('cancel-risk'))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(mocks.create).toHaveBeenCalledOnce()
    expect(payload()).not.toHaveProperty('confirm_mixed_channel_risk')
  })

  it('retries a mixed-channel write exactly once only after explicit confirmation', async () => {
    mocks.create.mockRejectedValueOnce({ response: { status: 409, data: { error: 'mixed_channel_warning', message: 'Mixed channel warning' } } })
    await openAnthropicKeyForRisk(); await submit()
    await waitFor(() => expect(screen.getByRole('alertdialog')).toBeInTheDocument())
    await clickElement(screen.getByText('confirm-risk'))
    await waitFor(() => expect(mocks.created).toHaveBeenCalledOnce())
    expect(mocks.create).toHaveBeenCalledTimes(2)
    expect(payload(1).confirm_mixed_channel_risk).toBe(true)
  })

  it('fails closed when the mixed-channel preflight fails and preserves the draft', async () => {
    mocks.mixedRisk.mockRejectedValueOnce({ response: { data: { message: 'risk unavailable' } } })
    await openAnthropicKeyForRisk(); await submit()
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('risk unavailable'))
    expect(mocks.create).not.toHaveBeenCalled()
    expect(screen.getByPlaceholderText('admin.accounts.enterAccountName')).toHaveValue('account')
  })

  async function openAnthropicKeyForRisk() {
    mountModal(); await clickText('admin.accounts.claudeConsole'); await fillName(); await fillApiKey('sk-ant-synthetic')
  }
})

describe('CreateAccountModal provider and credential parity boundaries', () => {
  const setup = () => mocks.setups.filter(state => typeof state.buildOpenAIExtra === 'function').at(-1)!
  const providers = [
    ['anthropic', 'https://api.anthropic.com', 'sk-ant-...'],
    ['openai', 'https://api.openai.com', 'sk-proj-...'],
    ['gemini', 'https://generativelanguage.googleapis.com', 'AQ.Ab...'],
    ['kimi', 'https://api.moonshot.cn/v1', 'sk-...'],
    ['zhipu', 'https://open.bigmodel.cn/api/paas/v4', '<api-key>.<secret>'],
    ['deepseek', 'https://api.deepseek.com', 'sk-...'],
    ['stepfun', 'https://api.stepfun.com/v1', 'sk-...'],
    ['minimax', 'https://api.minimaxi.com/v1', 'sk-...'],
    ['opencode_go', 'https://opencode.ai/zen/v1', 'sk-...'],
    ['typesafe', 'https://api.typesafe.ai', 'ts-...'],
  ] as const

  it.each(providers)('renders %s API-key requirements without sending credentials', async (platform, baseUrl, placeholder) => {
    mountModal()
    const state = setup()
    await act(async () => {
      state.updateForm({ platform: platform }); state.updateForm({ type: 'apikey' }); state.update({ accountCategory: 'apikey' })
      state.updateForm({ name: `${platform} key` }); state.update({ apiKeyValue: 'secret' })
    })
    expect(document.querySelector('form#create-account-form')).not.toBeNull()
    expect(currentController().apiKeyBaseUrlPlaceholder).toBe(baseUrl)
    expect(currentController().apiKeyValuePlaceholder).toBe(placeholder)
    expect(state.stateRef.current.form.credentials.api_key).toBeUndefined()
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('renders OAuth titles and advanced alternatives without creating accounts', async () => {
    mountModal()
    const state = setup()
    for (const [platform, title] of [
      ['openai', 'admin.accounts.oauth.openai.title'], ['gemini', 'admin.accounts.oauth.gemini.title'],
      ['antigravity', 'admin.accounts.oauth.antigravity.title'], ['grok', 'admin.accounts.oauth.grok.title'],
      ['anthropic', 'admin.accounts.oauth.title'],
    ]) {
      await act(async () => { state.updateForm({ platform: platform }); state.update({ step: 2 })})
      expect(currentController().oauthStepTitle).toBe(title)
      expect(document.body).toHaveTextContent(title)
    }
    await act(async () => { state.updateForm({ platform: 'gemini' }); state.update({ accountCategory: 'service_account' })})
    await act(async () => { state.update({ vertexAuthMode: 'apikey' })})
    expect(currentController().vertexUsesApiKey).toBe(true)
    await act(async () => { state.update({ vertexAuthMode: 'service_account' })})
    expect(currentController().vertexUsesApiKey).toBe(false)
    await act(async () => { state.updateForm({ platform: 'antigravity' }); state.update({ antigravityAccountType: 'upstream' })})
    expect(state.buildAntigravityExtra?.()).toBeUndefined()
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('builds provider extras without retired compatibility keys', () => {
    mountModal()
    const state = setup()
    state.updateForm({ platform: 'openai' }); state.update({ accountCategory: 'oauth-based' }); state.updateForm({ type: 'oauth' }); state.updateForm({ group_ids: [1, 2] })
    state.setOpenaiResponsesWebSocketV2Mode('passthrough'); state.update({ openaiOAuthSessionSharingEnabled: true })
    state.update({ openaiFlattenNamespacesEnabled: true }); state.update({ codexCLIOnlyEnabled: true })
    state.update({ codexFingerprintMode: 'full' }); state.update({ codexEnvironmentTimezone: ' UTC ' }); state.update({ codexEgressCountry: ' us ' })
    const oauth = state.buildOpenAIExtra({ responses_websockets_v2_enabled: true, openai_ws_enabled: true, codex_cli_only_allowed_clients: ['old'], codex_cli_only_allow_app_server: true })
    expect(oauth).toMatchObject({ openai_oauth_responses_websockets_v2_mode: 'passthrough', openai_oauth_responses_websockets_v2_enabled: true,
      openai_oauth_session_policy: { enabled: true, allowed_group_ids: [1, 2] }, openai_responses_flatten_namespaces: true,
      codex_cli_only: true, codex_fingerprint_mode: 'full', codex_environment_timezone: 'UTC', egress_country: 'US' })
    for (const key of ['responses_websockets_v2_enabled', 'openai_ws_enabled', 'codex_cli_only_allowed_clients', 'codex_cli_only_allow_app_server']) expect(oauth).not.toHaveProperty(key)
    state.update({ accountCategory: 'apikey' }); state.updateForm({ type: 'apikey' }); state.update({ openaiPassthroughEnabled: true })
    state.update({ openaiPassthroughModelFilterEnabled: true }); state.setOpenaiResponsesWebSocketV2Mode('http_bridge')
    state.update({ openAIImagesUrlToB64JsonEnabled: true }); state.update({ openAIImageGenerationEnabled: false })
    const apiKey = state.buildOpenAIExtra({ openai_passthrough: true, codex_fingerprint_mode: 'full' })
    expect(apiKey).toMatchObject({ openai_passthrough: true, openai_passthrough_model_filter: true, openai_apikey_responses_websockets_v2_mode: 'http_bridge', images_url_to_b64_json: true, openai_image_generation_enabled: false })
    expect(apiKey).not.toHaveProperty('codex_fingerprint_mode')
    expect(state.buildOpenAIExtra()).not.toHaveProperty('openai_oauth_session_policy')
    state.updateForm({ platform: 'anthropic' }); state.update({ anthropicPassthroughEnabled: true })
    state.update({ anthropicAPIKeyAuthScheme: 'authorization_bearer' }); state.update({ webSearchEmulationMode: 'always' })
    expect(state.buildAnthropicExtra({ anthropic_passthrough: true })).toEqual({ anthropic_passthrough: true, anthropic_apikey_auth_scheme: 'authorization_bearer', web_search_emulation: 'always' })
    state.update({ upstreamRequestIdHeader: ' x-request-id ' })
    expect(state.withUpstreamRequestIdHeader({ a: 1 })).toEqual({ a: 1, upstream_request_id_header: 'x-request-id' })
  })

  it('normalizes pool retry counts and filters malformed or duplicate status codes', () => {
    mountModal(); const state = setup()
    expect(state.parsePoolModeRetryStatusCodes('')).toEqual([])
    expect(state.parsePoolModeRetryStatusCodes('429, 401,429,99,600,403.5,foo, 503')).toEqual([401, 429, 503])
    expect(state.normalizePoolModeRetryCount(Number.NaN)).toBe(3)
    expect(state.normalizePoolModeRetryCount(-1)).toBe(0)
    expect(state.normalizePoolModeRetryCount(4.9)).toBe(4)
    expect(state.normalizePoolModeRetryCount(99)).toBe(10)
  })

  it('requires confirmation for destructive error codes and rejects duplicates', () => {
    mountModal(); const state = setup(); const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    state.update({ selectedErrorCodes: [] })
    state.toggleErrorCode(429); state.addCustomErrorCode(); state.update({ customErrorCodeInput: 529 }); state.addCustomErrorCode()
    expect(state.stateRef.current.selectedErrorCodes).toEqual([])
    confirm.mockReturnValue(true); state.toggleErrorCode(429); state.update({ customErrorCodeInput: 429 }); state.addCustomErrorCode()
    state.update({ customErrorCodeInput: 99 }); state.addCustomErrorCode()
    expect(state.stateRef.current.selectedErrorCodes).toEqual([429])
    state.removeErrorCode(429); state.removeErrorCode(429)
    expect(state.stateRef.current.selectedErrorCodes).toEqual([])
    confirm.mockRestore()
  })

  it('builds only valid temporary rules and applies cancellation state', () => {
    mountModal(); const state = setup()
    const valid = { error_code: 529, keywords: 'overload, busy; quota', duration_minutes: 30.9, description: ' test ', scope: 'model' }
    expect(state.buildTempUnschedRules([valid, { ...valid, error_code: 99 }, { ...valid, duration_minutes: 0 }, { ...valid, keywords: ' , ; ' }]))
      .toEqual([{ error_code: 529, keywords: ['overload', 'busy', 'quota'], duration_minutes: 30, description: 'test', scope: 'model' }])
    state.update({ tempUnschedEnabled: false })
    const credentials: Record<string, unknown> = { temp_unschedulable_enabled: true, temp_unschedulable_rules: [1] }
    expect(state.applyTempUnschedConfig(credentials)).toBe(true); expect(credentials).toEqual({})
    state.update({ tempUnschedEnabled: true })
    expect(state.applyTempUnschedConfig(credentials)).toBe(false); expect(credentials).toEqual({})
    state.update({ tempUnschedRules: [valid] })
    expect(state.applyTempUnschedConfig(credentials)).toBe(true); expect(credentials.temp_unschedulable_enabled).toBe(true)
    state.update({ tempUnschedRules: [{ ...valid }, { ...valid }] })
    state.moveTempUnschedRule(0, 1); state.moveTempUnschedRule(0, -1)
    expect(state.stateRef.current.tempUnschedRules).toHaveLength(2)
    state.removeTempUnschedRule(1); expect(state.stateRef.current.tempUnschedRules).toHaveLength(1)
  })

  it('validates Vertex service-account JSON before exposing project identity', async () => {
    mountModal(); const state = setup()
    expect(state.applyVertexServiceAccountJson('')).toBe(false); expect(state.stateRef.current.vertexProjectId).toBe('')
    expect(state.applyVertexServiceAccountJson('{')).toBe(false); expect(state.applyVertexServiceAccountJson('{}')).toBe(false)
    expect(state.applyVertexServiceAccountJson(JSON.stringify({ project_id: ' p ', client_email: ' e ', private_key: ' k ' }))).toBe(true)
    expect(state.stateRef.current.vertexProjectId).toBe('p'); expect(state.stateRef.current.vertexClientEmail).toBe('e')
    expect(JSON.parse(state.stateRef.current.vertexServiceAccountJson).private_key).toBe(' k ')
    const input = { files: [{ text: async () => '{}' }], value: 'selected' }
    await act(async () => { await state.handleVertexServiceAccountFile({ target: input, currentTarget: input }) })
    expect(input.value).toBe('')
    state.update({ vertexServiceAccountDragActive: true })
    await act(async () => { await state.handleVertexServiceAccountDrop({ dataTransfer: { files: [] } }) })
    expect(state.stateRef.current.vertexServiceAccountDragActive).toBe(false)
  })

  it('validates Grok upstream before OAuth and clears cancelled mixed-channel actions', async () => {
    mountModal(); const state = setup()
    state.update({ grokOAuthCustomBaseUrlEnabled: true })
    expect(state.validateGrokOAuthUpstreamConfig()).toBe(false)
    state.update({ grokOAuthBaseUrl: 'file:///tmp' }); expect(state.validateGrokOAuthUpstreamConfig()).toBe(false)
    state.update({ grokOAuthBaseUrl: ' https://upstream.test/v1 ' }); expect(state.validateGrokOAuthUpstreamConfig()).toBe(true)
    const credentials: Record<string, unknown> = {}; state.applyGrokOAuthUpstreamConfig(credentials)
    expect(credentials.base_url).toBe('https://upstream.test/v1')
    const action = vi.fn(); state.openMixedChannelDialog({ onConfirm: action })
    expect(state.stateRef.current.mixedChannelWarningDetails).toBeNull(); expect(state.stateRef.current.showMixedChannelWarning).toBe(true)
    await act(async () => { await state.handleMixedChannelConfirm() })
    expect(action).toHaveBeenCalledOnce(); expect(state.stateRef.current.mixedChannelWarningAction).toBeNull()
    state.openMixedChannelDialog({ response: { details: {} }, onConfirm: action })
    expect(state.stateRef.current.mixedChannelWarningDetails).toEqual({ groupName: 'Unknown', currentPlatform: 'Unknown', otherPlatform: 'Unknown' })
    state.handleMixedChannelCancel()
    expect(state.stateRef.current.showMixedChannelWarning).toBe(false); expect(state.stateRef.current.mixedChannelWarningAction).toBeNull()
    expect(state.buildMixedChannelDetails()).toBeNull(); expect(state.needsMixedChannelCheck('openai')).toBe(false)
  })

  it('preserves existing Codex CLI preferences on untouched session import', async () => {
    await openCodexImport()
    await importSession()
    expect(mocks.importSession).toHaveBeenCalledOnce()
    expect(mocks.importSession.mock.calls[0][0].credential_extras?.codex_cli).toBeUndefined()
  })
})


describe('CreateAccountModal provider presets, helpers and validation boundaries', () => {
  const setup = () => mocks.setups.filter(state => typeof state.buildOpenAIExtra === 'function').at(-1)!
  const openModal = async () => {
    const view = render(<ModalHarness show={false} proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
    await act(async () => {
      view.rerender(<ModalHarness show proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
      await Promise.resolve()
    })
    return { view, state: setup() }
  }

  it('applies TypeSafe, CN, OpenCode, Ollama and preset selections to form defaults', async () => {
    const { state } = await openModal()
    await act(async () => { state.selectTypeSafePlatform() })
    expect(state.stateRef.current.form.platform).toBe('typesafe')
    expect(state.stateRef.current.form.type).toBe('apikey')
    expect(state.stateRef.current.accountCategory).toBe('apikey')
    expect(state.stateRef.current.apiKeyBaseUrl).toBe('https://api.typesafe.ai')
    expect(state.stateRef.current.allowedModels).toEqual(['jev-latest'])

    await act(async () => {
      state.update({ accountMode: 'coding' })
      state.selectCNPlatform('deepseek')
    })
    expect(state.stateRef.current.form.platform).toBe('deepseek')
    expect(state.stateRef.current.accountMode).toBe('payg')
    expect(state.stateRef.current.apiProtocol).toBe('adaptive')
    expect(state.stateRef.current.apiKeyBaseUrl).toBe('https://api.deepseek.com')
    expect(state.stateRef.current.adaptiveBaseUrls.chat_completions).toBe('https://api.deepseek.com')

    await act(async () => { state.selectOpenCodeGoPlatform() })
    expect(state.stateRef.current.form.platform).toBe('opencode_go')
    expect(state.stateRef.current.openCodeAccountMode).toBe('zen')
    await act(async () => { state.update({ openCodeAccountMode: 'go' })})
    expect(state.stateRef.current.apiKeyBaseUrl).toBe('https://opencode.ai/zen/go/v1')
    await act(async () => { state.update({ apiProtocol: 'chat_completions' })})
    await act(async () => { state.update({ openCodeAccountMode: 'zen' })})
    expect(state.stateRef.current.apiKeyBaseUrl).toBe('https://opencode.ai/zen/v1')

    await act(async () => {
      state.updateForm({ platform: 'openai' }); state.updateForm({ type: 'apikey' }); state.update({ accountMode: 'payg' })
      state.update({ apiProtocol: 'chat_completions' })
    })
    await act(async () => {
      state.selectCNPlatform('kimi')
      state.update({ adaptiveBaseUrls: { chat_completions: '', anthropic: '', responses: '' } })
      state.update({ apiProtocol: 'chat_completions' })
    })
    await act(async () => { state.update({ apiProtocol: 'adaptive' })})
    expect(state.stateRef.current.adaptiveBaseUrls.chat_completions).toBe('https://api.moonshot.cn/v1')
    expect(state.stateRef.current.apiKeyBaseUrl).toBe('https://api.moonshot.cn/v1')

    await act(async () => { state.update({ accountMode: 'coding' })})
    await act(async () => { state.onCnPresetSelect({ mode: 'coding', protocol: 'adaptive', url: 'https://relay.example/v1' }) })
    expect(state.stateRef.current.accountMode).toBe('coding')
    expect(state.stateRef.current.apiProtocol).toBe('adaptive')
    expect(state.stateRef.current.apiKeyBaseUrl).toBe('https://relay.example/v1')
  })

  it('guards Gemini AI Studio OAuth, mapping helpers, error codes and temporary rules', async () => {
    const { state } = await openModal()
    await act(async () => { state.handleSelectGeminiOAuthType('ai_studio') })
    expect(mocks.error).toHaveBeenCalledWith('admin.accounts.oauth.gemini.aiStudioNotConfigured')
    expect(state.stateRef.current.geminiOAuthType).toBe('google_one')
    state.update({ geminiAIStudioOAuthEnabled: true })
    await act(async () => { state.handleSelectGeminiOAuthType('ai_studio') })
    expect(state.stateRef.current.geminiOAuthType).toBe('ai_studio')
    await act(async () => { state.handleSelectGeminiOAuthType('code_assist') })
    expect(state.stateRef.current.geminiOAuthType).toBe('code_assist')
    await act(async () => {
      state.update({ geminiOAuthType: 'ai_studio' })
      state.updateForm({ platform: 'gemini' }); state.update({ accountCategory: 'oauth-based' })
    })
    await waitFor(() => expect(state.stateRef.current.geminiOAuthType).toBe('code_assist'))

    await act(async () => {
      state.addModelMapping()
      state.addPresetMapping('m1', 'm2')
      state.addPresetMapping('m1', 'm3')
      state.removeModelMapping(0)
    })
    expect(mocks.error).toHaveBeenCalledWith('admin.accounts.oauth.gemini.aiStudioNotConfigured')
    expect(state.stateRef.current.modelMappings).toEqual([{ from: 'm1', to: 'm2' }])
    await act(async () => {
      state.addAntigravityModelMapping()
      state.addAntigravityPresetMapping('a1', 'a2')
      state.addAntigravityPresetMapping('a1', 'a3')
      state.removeAntigravityModelMapping(0)
      state.addOpenAICompactModelMapping()
      state.removeOpenAICompactModelMapping(0)
    })
    expect(state.stateRef.current.antigravityModelMappings).toEqual([{ from: 'a1', to: 'a2' }])
    expect(state.stateRef.current.openAICompactModelMappings).toEqual([])

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    try {
      state.update({ selectedErrorCodes: [] })
      await act(async () => {
        state.toggleErrorCode(529)
        state.update({ customErrorCodeInput: 529 })
        state.addCustomErrorCode()
      })
      expect(state.stateRef.current.selectedErrorCodes).toEqual([])
      confirm.mockReturnValue(true)
      await act(async () => {
        state.toggleErrorCode(529)
        state.update({ customErrorCodeInput: 600 })
        state.addCustomErrorCode()
        state.update({ customErrorCodeInput: 529 })
        state.addCustomErrorCode()
        state.removeErrorCode(999)
      })
      expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.invalidErrorCode')
      expect(mocks.success).not.toHaveBeenCalled()
      expect(state.stateRef.current.selectedErrorCodes).toEqual([529])
    } finally { confirm.mockRestore() }

    await act(async () => {
      state.addTempUnschedRule()
      state.addTempUnschedRule({ error_code: 529, keywords: 'overload', duration_minutes: 30, description: 'd', scope: 'model' })
      state.moveTempUnschedRule(0, -1)
      state.moveTempUnschedRule(1, 1)
      state.removeTempUnschedRule(1)
    })
    expect(state.stateRef.current.tempUnschedRules).toHaveLength(1)
    expect(state.stateRef.current.tempUnschedRules[0]).toMatchObject({ duration_minutes: 30, scope: 'model' })
  })

  it('loads valid TLS profiles, flags invalid profile payloads and toggles endpoint capabilities', async () => {
    mocks.tlsProfiles.mockResolvedValueOnce([{ id: 9, name: 'Chrome' }])
    const { state } = await openModal()
    await waitFor(() => expect(currentController().tlsFingerprintProfileOptions).toContainEqual({ value: 9, label: 'Chrome' }))
    expect(currentController().tlsFingerprintProfileOptions).toContainEqual({ value: -1, label: 'admin.accounts.quotaControl.tlsFingerprint.randomProfile' })

    await act(async () => {
      state.update({ openAIEndpointCapabilities: ['chat_completions'] })
    })
    await act(async () => {
      currentController().toggleOpenAIEndpointCapability('chat_completions', { target: { checked: false } } as never)
    })
    expect(state.stateRef.current.openAIEndpointCapabilities).toEqual(['chat_completions'])
    await act(async () => {
      state.update({ openAIEndpointCapabilities: ['chat_completions', 'embeddings', 'seedance'] })
      state.update({ openAIResponsesMode: 'force_responses' })
    })
    await act(async () => {
      currentController().toggleOpenAIEndpointCapability('chat_completions', { target: { checked: false } } as never)
    })
    expect(state.stateRef.current.openAIEndpointCapabilities).toEqual(['embeddings', 'seedance'])
    expect(state.stateRef.current.openAIResponsesMode).toBe('auto')
    await act(async () => {
      state.update({ openAIEndpointCapabilities: ['chat_completions'] })
    })
    await act(async () => {
      currentController().toggleOpenAIEndpointCapability('embeddings', { target: { checked: true } } as never)
    })
    expect(state.stateRef.current.openAIEndpointCapabilities).toEqual(['chat_completions', 'embeddings'])
    await act(async () => { currentController().toggleOpenAIEndpointCapability('embeddings', { target: { checked: false } } as never) })
    expect(state.stateRef.current.openAIEndpointCapabilities).toEqual(['chat_completions'])

    mocks.tlsProfiles.mockResolvedValueOnce({ not: 'an array' })
    const view = render(<ModalHarness show={false} proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
    await act(async () => {
      view.rerender(<ModalHarness show proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
      await Promise.resolve()
    })
    await waitFor(() => expect(setup().stateRef.current.tlsFingerprintLoadFailed).toBe(true))
  })

  it('submits Bedrock session/global/pool/mapping options and validates Antigravity upstream and Vertex keys', async () => {
    const { state } = await openModal()
    const submitFresh = async () => { await act(async () => { await currentController().handleSubmit() }) }
    await act(async () => {
      state.updateForm({ platform: 'anthropic' }); state.update({ accountCategory: 'bedrock' }); state.updateForm({ type: 'apikey' }); state.updateForm({ name: 'Bedrock' })
      state.update({ bedrockAuthMode: 'sigv4' }); state.update({ bedrockAccessKeyId: ' AKIA ' }); state.update({ bedrockSecretAccessKey: ' secret ' })
      state.update({ bedrockSessionToken: ' session ' }); state.update({ bedrockForceGlobal: true })
      state.update({ poolModeEnabled: true }); state.update({ poolModeRetryCount: 2 }); state.update({ poolModeRetryStatusCodesInput: '401,429' })
      state.update({ modelRestrictionMode: 'mapping' }); state.update({ modelMappings: [{ from: 'm', to: 'n' }] })
    })
    await submitFresh()
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    expect(payload().credentials).toMatchObject({
      auth_mode: 'sigv4', aws_region: 'us-east-1', aws_access_key_id: 'AKIA', aws_secret_access_key: 'secret',
      aws_session_token: 'session', aws_force_global: 'true', pool_mode: true, pool_mode_retry_count: 2,
      pool_mode_retry_status_codes: [401, 429], model_mapping: { m: 'n' },
    })

    mocks.error.mockClear()
    await act(async () => {
      state.updateForm({ platform: 'antigravity' }); state.update({ accountCategory: 'oauth-based' })
      await Promise.resolve()
    })
    await act(async () => {
      state.update({ antigravityAccountType: 'upstream' }); state.updateForm({ name: '' })
    })
    await submitFresh()
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.pleaseEnterAccountName')
    await act(async () => {
      state.updateForm({ name: 'Antigravity upstream' }); state.update({ upstreamBaseUrl: 'https://ag.example' }); state.update({ upstreamApiKey: ' ag-key ' })
      state.update({ antigravityModelMappings: [{ from: 'req', to: 'act' }] })
    })
    await submitFresh()
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2))
    expect(payload(1)).toMatchObject({ platform: 'antigravity', type: 'apikey', credentials: { base_url: 'https://ag.example', api_key: 'ag-key', model_mapping: { req: 'act' } } })

    mocks.error.mockClear()
    await act(async () => {
      state.updateForm({ platform: 'gemini' }); state.update({ accountCategory: 'service_account' }); state.updateForm({ name: 'Vertex' })
      await Promise.resolve()
    })
    await act(async () => { state.update({ vertexAuthMode: 'apikey' })})
    await act(async () => {
      state.update({ vertexApiKey: '' }); state.update({ vertexProjectId: 'proj' }); state.update({ vertexLocation: '' })
    })
    await submitFresh()
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.vertexApiKeyRequired')
    await act(async () => {
      state.update({ vertexApiKey: ' key ' }); state.update({ vertexLocation: '' })
    })
    await submitFresh()
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.vertexLocationRequired')
    await act(async () => {
      state.update({ vertexProjectId: '' })
      state.update({ vertexLocation: '' })
    })
    await submitFresh()
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(3))
    expect(payload(2)).toMatchObject({ platform: 'gemini', type: 'service_account', credentials: { auth_mode: 'apikey', api_key: 'key', location: 'global', tier_id: 'vertex' } })
    expect(payload(2).credentials).not.toHaveProperty('project_id')

    await act(async () => { state.update({ vertexAuthMode: 'service_account' })})
    await act(async () => {
      state.applyVertexServiceAccountJson(JSON.stringify({ project_id: 'p', client_email: 'e', private_key: 'k' }))
      state.update({ vertexLocation: '' })
    })
    await submitFresh()
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.vertexLocationRequired')
    expect(mocks.create).toHaveBeenCalledTimes(3)
  })

  it('rejects invalid API-key header overrides before creating an account', async () => {
    const { state } = await openModal()
    mocks.error.mockClear()
    await act(async () => {
      state.updateForm({ platform: 'kimi' }); state.updateForm({ type: 'apikey' }); state.update({ accountCategory: 'apikey' }); state.updateForm({ name: 'Kimi' })
      state.update({ apiKeyValue: 'sk-key' })
    })
    await act(async () => {
      state.update({ headerOverrideEnabled: true })
      state.update({ headerOverrideRows: [{ name: 'Bad Header', value: 'x' }] })
    })
    await act(async () => { await currentController().handleSubmit() })
    expect(mocks.error).toHaveBeenCalledWith(expect.stringMatching(/^admin\.accounts\.headerOverride\./))
    expect(mocks.create).not.toHaveBeenCalled()
  })
})

describe('CreateAccountModal OAuth, cookie and import boundary flows', () => {
  const setup = () => mocks.setups.filter(state => typeof state.handleCookieAuth === 'function').at(-1)!
  const openModal = async () => {
    const view = render(<ModalHarness show={false} proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
    await act(async () => {
      view.rerender(<ModalHarness show proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
      await Promise.resolve()
    })
    return { view, state: setup() }
  }

  it('batches Antigravity refresh tokens across partial, single and multi-token outcomes', async () => {
    mocks.antigravityRefresh
      .mockRejectedValueOnce({ response: { data: { detail: 'bad token' } } })
      .mockResolvedValueOnce({ access_token: 'ag-access', refresh_token: 'ag-refresh', email: 'ag@example.test', expires_at: 123 })
      .mockRejectedValueOnce({ response: { data: { detail: 'second bad' } } })
      .mockResolvedValue({ access_token: 'ag-access', refresh_token: 'ag-refresh', email: 'ag@example.test' })
    const { state } = await openModal()
    await act(async () => {
      state.updateForm({ platform: 'antigravity' })
      state.update({ accountCategory: 'oauth-based' })
      state.updateForm({ name: 'Antigravity' })
      await Promise.resolve()
    })
    await act(async () => {
      state.update({ antigravityProjectId: 'proj-1' })
      state.handleValidateSessionToken('removed')
      await state.handleValidateRefreshToken('   ')
    })
    expect(mocks.antigravityRefresh).not.toHaveBeenCalled()

    await act(async () => { await state.handleValidateRefreshToken('bad') })
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('admin.accounts.oauth.batchFailed'))
    expect(currentController().currentOAuthError).toContain('#1: bad token')
    expect(mocks.create).not.toHaveBeenCalled()

    mocks.error.mockClear(); mocks.warning.mockClear(); mocks.created.mockClear(); mocks.success.mockClear()
    await act(async () => { await state.handleValidateRefreshToken('good\nbad') })
    await waitFor(() => expect(mocks.warning).toHaveBeenCalledWith('admin.accounts.oauth.batchPartialSuccess'))
    expect(mocks.create).toHaveBeenCalledTimes(1)
    expect(payload()).toMatchObject({ name: 'Antigravity #1', platform: 'antigravity', type: 'oauth', credentials: { access_token: 'ag-access', antigravity_project_id: 'proj-1' } })
    expect(mocks.created).toHaveBeenCalledTimes(1)
    expect(mocks.close).not.toHaveBeenCalled()
    expect(currentController().currentOAuthError).toContain('#2: second bad')

    mocks.create.mockClear(); mocks.created.mockClear(); mocks.success.mockClear(); mocks.close.mockClear()
    await act(async () => { await state.handleValidateRefreshToken('solo') })
    await waitFor(() => expect(mocks.close).toHaveBeenCalledTimes(1))
    expect(mocks.create).toHaveBeenCalledTimes(1)
    expect(payload()).toMatchObject({ name: 'Antigravity', platform: 'antigravity', type: 'oauth' })
    expect(mocks.success).toHaveBeenCalledWith('admin.accounts.accountCreated')
    expect(mocks.created).toHaveBeenCalledTimes(1)
    expect(mocks.close).toHaveBeenCalledTimes(1)

    mocks.create.mockClear(); mocks.created.mockClear(); mocks.success.mockClear(); mocks.close.mockClear()
    await act(async () => { await state.handleValidateRefreshToken('r1\nr2') })
    await waitFor(() => expect(mocks.close).toHaveBeenCalledTimes(1))
    expect(mocks.create).toHaveBeenCalledTimes(2)
    expect(mocks.create.mock.calls.map(call => call[0].name)).toEqual(['Antigravity #1', 'Antigravity #2'])
    expect(mocks.success).toHaveBeenCalledWith('admin.accounts.oauth.batchSuccess')
    expect(mocks.created).toHaveBeenCalledTimes(1)
    expect(mocks.close).toHaveBeenCalledTimes(1)
  })

  it('handles Gemini and Antigravity exchange success, missing state, provider errors and mixed-channel confirmation', async () => {
    const { state } = await openModal()
    await act(async () => {
      state.updateForm({ platform: 'gemini' })
      state.update({ accountCategory: 'oauth-based' })
      state.updateForm({ name: 'Gemini' })
      await Promise.resolve()
    })
    mocks.geminiGenerate.mockResolvedValueOnce({ auth_url: '', session_id: 'gem-session-1', state: '' })
    await act(async () => { await state.handleGenerateUrl() })
    await act(async () => {
      state.oauthFlowRef.current = { authCode: 'gem-code-1', oauthState: '' } as never
      await state.handleExchangeCode()
    })
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.oauth.authFailed')
    expect(currentController().currentOAuthError).toBe('admin.accounts.oauth.authFailed')
    expect(mocks.geminiExchange).not.toHaveBeenCalled()

    mocks.geminiGenerate.mockResolvedValueOnce({ auth_url: 'https://gemini.example/auth', session_id: 'gem-session-2', state: 'gem-state-2' })
    mocks.geminiExchange.mockResolvedValueOnce({ access_token: 'gem-access', refresh_token: 'gem-refresh', expires_at: 456, extra: { email: 'gem@example.test' } })
    await act(async () => { await state.handleGenerateUrl() })
    await act(async () => {
      state.oauthFlowRef.current = { authCode: 'gem-code-2', oauthState: '' } as never
      await state.handleExchangeCode()
    })
    expect(mocks.geminiExchange).toHaveBeenCalledWith(expect.objectContaining({ code: 'gem-code-2', session_id: 'gem-session-2', state: 'gem-state-2' }))
    expect(payload()).toMatchObject({ name: 'Gemini', platform: 'gemini', type: 'oauth', credentials: { access_token: 'gem-access', refresh_token: 'gem-refresh' }, extra: { email: 'gem@example.test' } })
    expect(mocks.success).toHaveBeenCalledWith('admin.accounts.accountCreated')
    expect(mocks.created).toHaveBeenCalledTimes(1)
    expect(mocks.close).toHaveBeenCalledTimes(1)

    mocks.create.mockClear(); mocks.created.mockClear(); mocks.success.mockClear(); mocks.close.mockClear(); mocks.error.mockClear()
    mocks.geminiGenerate.mockResolvedValueOnce({ auth_url: 'https://gemini.example/auth', session_id: 'gem-session-3', state: 'gem-state-3' })
    mocks.geminiExchange.mockRejectedValueOnce({ response: { data: { message: 'gemini failure' } } })
    await act(async () => { await state.handleGenerateUrl() })
    await act(async () => {
      state.oauthFlowRef.current = { authCode: 'gem-code-3', oauthState: '' } as never
      await state.handleExchangeCode()
    })
    expect(mocks.error).toHaveBeenCalledWith('gemini failure')
    expect(currentController().currentOAuthError).toBe('gemini failure')
    expect(mocks.create).not.toHaveBeenCalled()

    await act(async () => {
      state.updateForm({ platform: 'antigravity' })
      state.update({ accountCategory: 'oauth-based' })
      state.updateForm({ name: 'Antigravity' })
      await Promise.resolve()
    })
    await act(async () => {
      await Promise.resolve()
      state.update({ antigravityProjectId: 'ag-proj' })
      state.update({ antigravityModelMappings: [{ from: 'req', to: 'act' }] })
    })
    mocks.antigravityGenerate.mockResolvedValueOnce({ auth_url: 'https://ag.example/auth', session_id: 'ag-session-1', state: 'ag-state-1' })
    await act(async () => { await state.handleGenerateUrl() })
    mocks.antigravityExchange.mockResolvedValueOnce({ access_token: 'ag-access', refresh_token: 'ag-refresh', email: 'ag@example.test' })
    mocks.mixedRisk.mockResolvedValueOnce({ has_risk: true, message: 'mixed risk', details: { group_name: 'Group', current_platform: 'anthropic', other_platform: 'antigravity' } })
    await act(async () => {
      state.oauthFlowRef.current = { authCode: 'ag-code', oauthState: '' } as never
      await state.handleExchangeCode()
    })
    expect(state.stateRef.current.showMixedChannelWarning).toBe(true)
    expect(currentController().mixedChannelWarningMessageText).toContain('admin.accounts.mixedChannelWarning')
    expect(state.stateRef.current.mixedChannelWarningDetails).toEqual({ groupName: 'Group', currentPlatform: 'anthropic', otherPlatform: 'antigravity' })
    expect(mocks.create).not.toHaveBeenCalled()
    await act(async () => { state.handleMixedChannelCancel() })
    expect(state.stateRef.current.showMixedChannelWarning).toBe(false)
    expect(mocks.create).not.toHaveBeenCalled()

    mocks.mixedRisk.mockResolvedValueOnce({ has_risk: true })
    await act(async () => { await state.handleExchangeCode() })
    await act(async () => { await state.handleMixedChannelConfirm() })
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    expect(payload()).toMatchObject({
      name: 'Antigravity', platform: 'antigravity', type: 'oauth', confirm_mixed_channel_risk: true,
      credentials: { access_token: 'ag-access', antigravity_project_id: 'ag-proj', model_mapping: { req: 'act' } },
    })
    expect(mocks.success).toHaveBeenCalledWith('admin.accounts.accountCreated')
    expect(mocks.created).toHaveBeenCalled()
    expect(mocks.close).toHaveBeenCalled()

    await act(async () => { state.openMixedChannelDialog({ response: { has_risk: true, message: 'response message', details: {} } }) })
    expect(state.stateRef.current.mixedChannelWarningDetails).toEqual({ groupName: 'Unknown', currentPlatform: 'Unknown', otherPlatform: 'Unknown' })
    expect(currentController().mixedChannelWarningMessageText).toContain('admin.accounts.mixedChannelWarning')
    await act(async () => { state.openMixedChannelDialog({} as never) })
    expect(state.stateRef.current.mixedChannelWarningDetails).toBeNull()
    expect(currentController().mixedChannelWarningMessageText).toContain('admin.accounts.failedToCreate')
    await act(async () => { await state.handleMixedChannelConfirm() })
    expect(state.stateRef.current.showMixedChannelWarning).toBe(false)
  })

  it('validates cookie auth batches, applies quota controls and supports setup-token endpoint', async () => {
    const cookieToken = { access_token: 'cookie-access', refresh_token: 'cookie-refresh', org_uuid: 'org-1', email_address: 'cookie@example.test' }
    mocks.exchangeCode.mockResolvedValue(cookieToken)
    const { state } = await openModal()
    await act(async () => {
      state.updateForm({ platform: 'anthropic' })
      state.update({ accountCategory: 'oauth-based' })
      state.update({ addMethod: 'oauth' })
      state.updateForm({ name: 'Cookie' })
      state.updateForm({ proxy_id: 3 })
      await Promise.resolve()
    })
    await act(async () => { await state.handleCookieAuth('   ') })
    expect(currentController().currentOAuthError).toBe('admin.accounts.oauth.pleaseEnterSessionKey')
    expect(mocks.exchangeCode).not.toHaveBeenCalled()

    await act(async () => {
      state.update({ tempUnschedEnabled: true })
      state.update({ tempUnschedRules: [] })
      await state.handleCookieAuth('cookie-key')
    })
    expect(mocks.error).toHaveBeenCalledWith('admin.accounts.tempUnschedulable.rulesInvalid')
    expect(mocks.exchangeCode).not.toHaveBeenCalled()

    await act(async () => {
      state.update({ tempUnschedEnabled: false })
      state.update({ windowCostEnabled: true }); state.update({ windowCostLimit: 20 }); state.update({ windowCostStickyReserve: null })
      state.update({ sessionLimitEnabled: true }); state.update({ maxSessions: 4 }); state.update({ sessionIdleTimeout: null })
      state.update({ rpmLimitEnabled: true }); state.update({ baseRpm: 0 }); state.update({ rpmStrategy: 'sticky_exempt' }); state.update({ rpmStickyBuffer: 7 })
      state.update({ userMsgQueueMode: 'throttle' })
      state.update({ tlsFingerprintEnabled: true }); state.update({ tlsFingerprintProfileId: 9 })
      state.update({ codexCLITaskOnlyEnabled: true })
      state.update({ sessionIdMaskingEnabled: true })
      state.update({ cacheTTLOverrideEnabled: true }); state.update({ cacheTTLOverrideTarget: '1h' })
      state.update({ customBaseUrlEnabled: true }); state.update({ customBaseUrl: ' https://relay.example ' })
      state.update({ interceptWarmupRequests: true })
    })
    mocks.error.mockClear(); mocks.create.mockClear(); mocks.created.mockClear(); mocks.close.mockClear()
    await act(async () => { await state.handleCookieAuth('key-1\nkey-2') })
    expect(mocks.exchangeCode).toHaveBeenCalledTimes(2)
    expect(mocks.exchangeCode).toHaveBeenNthCalledWith(1, '/admin/accounts/cookie-auth', { session_id: '', code: 'key-1', proxy_id: 3 })
    expect(mocks.create).toHaveBeenCalledTimes(2)
    expect(mocks.create.mock.calls.map(call => call[0].name)).toEqual(['Cookie #1', 'Cookie #2'])
    expect(payload()).toMatchObject({
      platform: 'anthropic', type: 'oauth',
      credentials: { access_token: 'cookie-access', refresh_token: 'cookie-refresh', intercept_warmup_requests: true },
      extra: {
        org_uuid: 'org-1', email_address: 'cookie@example.test',
        window_cost_limit: 20, window_cost_sticky_reserve: 10,
        max_sessions: 4, session_idle_timeout_minutes: 5,
        base_rpm: 15, rpm_strategy: 'sticky_exempt', rpm_sticky_buffer: 7,
        user_msg_queue_mode: 'throttle',
        enable_tls_fingerprint: true, tls_fingerprint_profile_id: 9,
        codex_cli_task_only: true, session_id_masking_enabled: true,
        cache_ttl_override_enabled: true, cache_ttl_override_target: '1h',
        custom_base_url_enabled: true, custom_base_url: 'https://relay.example',
      },
    })
    expect(mocks.success).toHaveBeenCalledWith('admin.accounts.oauth.successCreated')
    expect(mocks.created).toHaveBeenCalledTimes(1)
    expect(mocks.close).toHaveBeenCalledTimes(1)

    mocks.error.mockClear(); mocks.create.mockClear(); mocks.created.mockClear(); mocks.close.mockClear(); mocks.exchangeCode.mockClear()
    mocks.exchangeCode.mockResolvedValueOnce(cookieToken).mockRejectedValueOnce({ response: { data: { detail: 'bad cookie' } } })
    await act(async () => { await state.handleCookieAuth('good-key\nbad-key') })
    expect(mocks.create).toHaveBeenCalledTimes(1)
    expect(mocks.created).toHaveBeenCalledTimes(1)
    expect(mocks.close).not.toHaveBeenCalled()
    expect(currentController().currentOAuthError).toContain('admin.accounts.oauth.keyAuthFailed')

    mocks.create.mockClear(); mocks.close.mockClear(); mocks.exchangeCode.mockClear()
    mocks.exchangeCode.mockResolvedValue(cookieToken)
    await act(async () => {
      state.update({ addMethod: 'setup-token' })
      await state.handleCookieAuth('setup-key')
    })
    expect(mocks.exchangeCode).toHaveBeenCalledWith('/admin/accounts/setup-token-cookie-auth', expect.objectContaining({ code: 'setup-key' }))
    expect(payload()).toMatchObject({ name: 'Cookie', platform: 'anthropic', type: 'setup-token' })
  })

  it('validates Codex session and PAT imports, agent identity payloads and warning-only outcomes', async () => {
    const { state } = await openModal()
    await act(async () => {
      state.updateForm({ platform: 'openai' })
      state.update({ accountCategory: 'oauth-based' })
      state.updateForm({ name: 'Codex' })
      await Promise.resolve()
    })
    await act(async () => { await state.handleOpenAIImportCodexSession('   ') })
    expect(currentController().currentOAuthError).toBe('admin.accounts.oauth.openai.codexSessionEmpty')
    expect(mocks.importSession).not.toHaveBeenCalled()

    await act(async () => {
      state.update({ oauthInputMethod: 'agent_identity' })
      await state.handleOpenAIImportCodexSession('{}')
    })
    expect(currentController().currentOAuthError).toBe('admin.accounts.oauth.openai.agentIdentityInvalid')
    expect(mocks.importSession).not.toHaveBeenCalled()

    await act(async () => { await state.handleOpenAIImportCodexSession('[]') })
    expect(currentController().currentOAuthError).toBe('admin.accounts.oauth.openai.agentIdentityInvalid')

    await act(async () => { await state.handleOpenAIImportCodexSession('bad\nstill bad') })
    expect(currentController().currentOAuthError).toBe('admin.accounts.oauth.openai.agentIdentityInvalid')

    await act(async () => { await state.handleOpenAIImportCodexSession('{"auth_mode":"AgentIdentity"}') })
    expect(mocks.importSession).toHaveBeenCalledWith(expect.objectContaining({ content: '{"auth_mode":"AgentIdentity"}', update_existing: true }))

    mocks.importSession.mockClear(); mocks.created.mockClear(); mocks.close.mockClear()
    await act(async () => { await state.handleOpenAIImportCodexSession('{"auth_mode":"agent_identity"}\n{"agent_identity":{"id":"second"}}') })
    expect(mocks.importSession).toHaveBeenCalledWith(expect.objectContaining({ content: '{"auth_mode":"agent_identity"}\n{"agent_identity":{"id":"second"}}' }))
    expect(mocks.created).toHaveBeenCalledTimes(1)
    expect(mocks.close).toHaveBeenCalledTimes(1)

    mocks.importSession.mockClear(); mocks.created.mockClear(); mocks.close.mockClear(); mocks.warning.mockClear(); mocks.success.mockClear()
    mocks.importSession.mockResolvedValueOnce({ created: 0, updated: 0, skipped: 1, failed: 0, errors: [{ index: 1, name: 'row', message: 'bad row' }], warnings: [{ index: 2, message: 'warn row' }] })
    await act(async () => {
      state.update({ oauthInputMethod: 'manual' })
      await state.handleOpenAIImportCodexSession('{}')
    })
    expect(currentController().currentOAuthError).toBe('#1 row: bad row\n#2: warn row')
    expect(mocks.warning).toHaveBeenCalledWith('admin.accounts.oauth.openai.codexSessionImportSuccess')
    expect(mocks.created).not.toHaveBeenCalled()

    mocks.error.mockClear(); mocks.importPAT.mockClear()
    await act(async () => { await state.handleOpenAIImportCodexPAT('   ') })
    expect(currentController().currentOAuthError).toBe('admin.accounts.oauth.openai.codexPatEmpty')
    expect(mocks.importPAT).not.toHaveBeenCalled()

    await act(async () => {
      state.update({ tempUnschedEnabled: true })
      state.update({ tempUnschedRules: [] })
      await state.handleOpenAIImportCodexPAT('pat-token')
    })
    expect(mocks.error).toHaveBeenCalledWith('admin.accounts.tempUnschedulable.rulesInvalid')
    expect(mocks.importPAT).not.toHaveBeenCalled()

    await act(async () => {
      state.update({ tempUnschedEnabled: false })
      mocks.importPAT.mockRejectedValueOnce({ response: { data: { message: 'pat message' } } })
      await state.handleOpenAIImportCodexPAT('pat-token')
    })
    expect(currentController().currentOAuthError).toBe('pat message')
    expect(mocks.error).toHaveBeenCalledWith('pat message')
    expect(mocks.importPAT).toHaveBeenCalledWith(expect.objectContaining({ access_token: 'pat-token' }))
  })

  it('validates Grok upstream config and reports partial or failed SSO, password and refresh batches', async () => {
    const { state } = await openModal()
    await act(async () => {
      state.updateForm({ platform: 'grok' })
      state.updateForm({ name: 'Grok Batch' })
      await Promise.resolve()
    })
    await act(async () => {
      state.update({ grokOAuthCustomBaseUrlEnabled: true })
      state.update({ grokOAuthBaseUrl: 'ftp://invalid.example' })
      await state.handleGrokImportSSO('token')
    })
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.grokCustomBaseUrl.invalid')
    expect(mocks.grokSSO).not.toHaveBeenCalled()
    await act(async () => {
      state.update({ grokOAuthCustomBaseUrlEnabled: false })
      state.update({ grokOAuthBaseUrl: '' })
      state.update({ headerOverrideEnabled: true })
      state.update({ headerOverrideRows: [{ name: 'Bad Header', value: 'value' }] })
      await state.handleGrokAuthorizePassword('a@example.test----password')
    })
    expect(mocks.error).toHaveBeenLastCalledWith(expect.stringMatching(/^admin\.accounts\.headerOverride\./))
    expect(mocks.grokAuthorize).not.toHaveBeenCalled()

    await act(async () => {
      state.update({ headerOverrideEnabled: false })
      state.update({ headerOverrideRows: [] })
    })
    await act(async () => { await state.handleGrokImportSSO('   ') })
    expect(mocks.grokSSO).not.toHaveBeenCalled()

    mocks.warning.mockClear(); mocks.created.mockClear(); mocks.close.mockClear()
    mocks.grokSSO.mockResolvedValueOnce({ created: [{ id: 1 }], failed: [{ index: 2, error: '' }] })
    await act(async () => { await state.handleGrokImportSSO('sso-1\nsso-2') })
    expect(mocks.warning).toHaveBeenCalledWith('admin.accounts.oauth.batchPartialSuccess')
    expect(currentController().currentOAuthError).toBe('#2: Unknown error')
    expect(mocks.created).toHaveBeenCalledTimes(1)
    expect(mocks.close).not.toHaveBeenCalled()

    mocks.error.mockClear(); mocks.created.mockClear()
    mocks.grokSSO.mockResolvedValueOnce({ created: [], failed: [] })
    await act(async () => { await state.handleGrokImportSSO('sso-fail') })
    expect(currentController().currentOAuthError).toBe('admin.accounts.oauth.grok.failedToConvertSSO')
    expect(mocks.error).toHaveBeenCalledWith('admin.accounts.oauth.batchFailed')
    expect(mocks.created).not.toHaveBeenCalled()

    mocks.error.mockClear()
    mocks.grokSSO.mockRejectedValueOnce(new Error('sso offline'))
    await act(async () => { await state.handleGrokImportSSO('sso-error') })
    expect(mocks.error).toHaveBeenCalledWith('sso offline')

    mocks.grokRefresh.mockReset()
    mocks.grokRefresh.mockResolvedValueOnce({ access_token: 'grok-access', refresh_token: 'grok-refresh', email: 'grok@example.test' }).mockRejectedValueOnce({})
    mocks.create.mockClear(); mocks.warning.mockClear(); mocks.created.mockClear(); mocks.close.mockClear()
    await act(async () => { state.handleValidateRefreshToken('rt-1\nrt-2') })
    await waitFor(() => expect(mocks.warning).toHaveBeenCalledWith('admin.accounts.oauth.batchPartialSuccess'))
    expect(mocks.create).toHaveBeenCalledTimes(1)
    expect(payload()).toMatchObject({ name: 'Grok Batch #1', platform: 'grok', type: 'oauth', credentials: { access_token: 'grok-access' } })
    expect(currentController().currentOAuthError).toContain('#2: admin.accounts.oauth.grok.failedToValidateRT')
    expect(mocks.created).toHaveBeenCalledTimes(1)

    mocks.error.mockClear(); mocks.created.mockClear()
    mocks.grokRefresh.mockRejectedValueOnce({ response: { data: { detail: 'rt rejected' } } })
    await act(async () => { state.handleValidateRefreshToken('rt-bad') })
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('admin.accounts.oauth.batchFailed'))
    expect(currentController().currentOAuthError).toContain('#1: rt rejected')
    expect(mocks.created).not.toHaveBeenCalled()

    mocks.error.mockClear()
    await act(async () => { await state.handleGrokAuthorizePassword('invalid-line') })
    expect(currentController().currentOAuthError).toBe('admin.accounts.oauth.grok.pleaseEnterPassword')
    expect(mocks.grokAuthorize).not.toHaveBeenCalled()

    mocks.grokAuthorize.mockResolvedValueOnce({ access_token: 'pw-access', email: 'pw@example.test' }).mockRejectedValueOnce({ message: 'password denied' })
    mocks.create.mockClear(); mocks.warning.mockClear(); mocks.created.mockClear(); mocks.close.mockClear()
    await act(async () => { await state.handleGrokAuthorizePassword('a@example.test----pw1\nb@example.test----pw2') })
    expect(mocks.grokAuthorize).toHaveBeenCalledTimes(2)
    expect(mocks.create).toHaveBeenCalledTimes(1)
    expect(payload()).toMatchObject({ name: 'Grok Batch #1', platform: 'grok', type: 'oauth', credentials: { access_token: 'pw-access' } })
    expect(mocks.warning).toHaveBeenCalledWith('admin.accounts.oauth.batchPartialSuccess')
    expect(currentController().currentOAuthError).toContain('#2: password denied')
    expect(mocks.created).toHaveBeenCalledTimes(1)

    mocks.create.mockClear(); mocks.success.mockClear(); mocks.created.mockClear(); mocks.close.mockClear()
    await act(async () => {
      state.updateForm({ name: '' })
      mocks.grokAuthorize.mockResolvedValueOnce({ access_token: 'pw-access', email: 'pw@example.test' })
      await state.handleGrokAuthorizePassword('solo@example.test----pw')
    })
    expect(payload()).toMatchObject({ name: 'pw@example.test', platform: 'grok', type: 'oauth' })
    expect(mocks.success).toHaveBeenCalledWith('admin.accounts.accountCreated')
    expect(mocks.created).toHaveBeenCalledTimes(1)
    expect(mocks.close).toHaveBeenCalledTimes(1)
  })

  it('completes Zhipu link creation and Grok/OpenAI OAuth code exchanges', async () => {
    const { state } = await openModal()
    await act(async () => { state.handleZhipuLinkCreated() })
    expect(mocks.success).toHaveBeenCalledWith('admin.accounts.accountCreated')
    expect(mocks.created).toHaveBeenCalledTimes(1)
    expect(mocks.close).toHaveBeenCalledTimes(1)

    mocks.error.mockClear(); mocks.create.mockClear(); mocks.success.mockClear(); mocks.created.mockClear(); mocks.close.mockClear()
    await act(async () => {
      state.updateForm({ platform: 'grok' })
      state.updateForm({ name: 'Grok OAuth' })
      await Promise.resolve()
    })
    mocks.grokGenerate.mockResolvedValueOnce({ auth_url: 'https://grok.example/auth', session_id: 'grok-sess', state: 'grok-state' })
    await act(async () => { await state.handleGenerateUrl() })
    await act(async () => {
      state.oauthFlowRef.current = { authCode: 'grok-code', oauthState: '', reset: vi.fn() } as never
      await state.handleExchangeCode()
    })
    expect(mocks.grokExchange).toHaveBeenCalledWith(expect.objectContaining({ code: 'grok-code', session_id: 'grok-sess', state: 'grok-state' }))
    expect(payload()).toMatchObject({ name: 'Grok OAuth', platform: 'grok', type: 'oauth', credentials: { access_token: 'grok-exchange-access' } })
    expect(mocks.success).toHaveBeenCalledWith('admin.accounts.accountCreated')
    expect(mocks.created).toHaveBeenCalledTimes(1)
    expect(mocks.close).toHaveBeenCalledTimes(1)

    mocks.error.mockClear(); mocks.create.mockClear(); mocks.success.mockClear(); mocks.created.mockClear(); mocks.close.mockClear()
    mocks.grokGenerate.mockResolvedValueOnce({ auth_url: '', session_id: 'grok-sess-2', state: '' })
    await act(async () => { await state.handleGenerateUrl() })
    await act(async () => {
      state.oauthFlowRef.current = { authCode: 'grok-code-2', oauthState: '', reset: vi.fn() } as never
      await state.handleExchangeCode()
    })
    expect(mocks.error).toHaveBeenCalledWith('admin.accounts.oauth.authFailed')
    expect(mocks.create).not.toHaveBeenCalled()

    mocks.error.mockClear()
    mocks.grokGenerate.mockResolvedValueOnce({ auth_url: 'https://grok.example/auth', session_id: 'grok-sess-3', state: 'grok-state-3' })
    mocks.grokExchange.mockRejectedValueOnce({ response: { data: { detail: 'grok failure' } } })
    await act(async () => { await state.handleGenerateUrl() })
    await act(async () => {
      state.oauthFlowRef.current = { authCode: 'grok-code-3', oauthState: '', reset: vi.fn() } as never
      await state.handleExchangeCode()
    })
    expect(mocks.error).toHaveBeenCalledWith('grok failure')
    expect(currentController().currentOAuthError).toBe('grok failure')
    expect(mocks.create).not.toHaveBeenCalled()

    mocks.error.mockClear(); mocks.create.mockClear(); mocks.success.mockClear(); mocks.created.mockClear(); mocks.close.mockClear()
    mocks.exchangeCode.mockResolvedValueOnce({ access_token: 'openai-access', refresh_token: 'openai-refresh', expires_at: 111, email: 'openai@example.test' })
    await act(async () => {
      state.updateForm({ platform: 'openai' })
      state.updateForm({ name: 'OpenAI OAuth' })
      await Promise.resolve()
    })
    mocks.generateAuthUrl.mockResolvedValueOnce({ auth_url: 'https://openai.example/auth?state=openai-state', session_id: 'openai-sess', state: 'openai-state' })
    await act(async () => { await state.handleGenerateUrl() })
    await act(async () => {
      state.oauthFlowRef.current = { authCode: 'openai-code', oauthState: '', reset: vi.fn() } as never
      await state.handleExchangeCode()
    })
    expect(mocks.exchangeCode).toHaveBeenCalledWith(expect.stringContaining('/exchange-code'), expect.objectContaining({ session_id: 'openai-sess', code: 'openai-code', state: 'openai-state' }))
    expect(payload()).toMatchObject({ name: 'OpenAI OAuth', platform: 'openai', type: 'oauth', credentials: { access_token: 'openai-access', refresh_token: 'openai-refresh' } })
    expect(mocks.success).toHaveBeenCalledWith('admin.accounts.accountCreated')
    expect(mocks.created).toHaveBeenCalledTimes(1)
    expect(mocks.close).toHaveBeenCalledTimes(1)
  })
})

describe('CreateAccountModal additional branch coverage', () => {
  const setup = () => mocks.setups.filter(state => typeof state.buildOpenAIExtra === 'function').at(-1)!
  const openModal = async () => {
    const view = render(<ModalHarness show={false} proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
    await act(async () => {
      view.rerender(<ModalHarness show proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
      await Promise.resolve()
    })
    return { view, state: setup() }
  }
  const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }

  it('requires 429 and 529 confirmation for toggle and custom error codes', async () => {
    const { state } = await openModal()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    try {
      await act(async () => {
        state.toggleErrorCode(429)
        state.toggleErrorCode(529)
        state.update({ customErrorCodeInput: 429 })
        state.addCustomErrorCode()
        state.update({ customErrorCodeInput: 529 })
        state.addCustomErrorCode()
      })
      expect(state.stateRef.current.selectedErrorCodes).toEqual([])
      confirm.mockReturnValue(true)
      await act(async () => {
        state.toggleErrorCode(529)
        state.update({ customErrorCodeInput: 429 })
        state.addCustomErrorCode()
        state.update({ customErrorCodeInput: 429 })
        state.addCustomErrorCode()
      })
      expect(state.stateRef.current.selectedErrorCodes).toEqual([529, 429])
      await act(async () => { state.toggleErrorCode(429) })
      expect(state.stateRef.current.selectedErrorCodes).toEqual([529])
      await act(async () => { state.toggleErrorCode(529) })
      expect(state.stateRef.current.selectedErrorCodes).toEqual([])
      await act(async () => {
        state.update({ customErrorCodeInput: 99 })
        state.addCustomErrorCode()
      })
      expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.invalidErrorCode')
    } finally {
      confirm.mockRestore()
    }
  })

  it('covers OpenAI capability labels, empty capability normalization and Antigravity extra flags', async () => {
    const { view, state } = await openModal()
    expect(currentController().openAIEndpointCapabilityOptions[0].label).toBe('admin.accounts.openai.capabilityTextAuto')
    await act(async () => { state.update({ openAIResponsesMode: 'force_responses' }) })
    expect(currentController().openAIEndpointCapabilityOptions[0].label).toBe('admin.accounts.openai.capabilityResponses')
    await act(async () => { state.update({ openAIResponsesMode: 'force_chat_completions' }) })
    expect(currentController().openAIEndpointCapabilityOptions[0].label).toBe('admin.accounts.openai.capabilityChatCompletions')
    expect(state.buildAntigravityExtra()).toBeUndefined()
    state.update({ mixedScheduling: true })
    expect(state.buildAntigravityExtra()).toEqual({ mixed_scheduling: true })
    state.update({ allowOverages: true })
    expect(state.buildAntigravityExtra()).toEqual({ mixed_scheduling: true, allow_overages: true })

    await act(async () => { state.updateForm({ platform: 'openai' })})
    await settle()
    await act(async () => {
      state.update({ accountCategory: 'apikey' })
      state.updateForm({ type: 'apikey' })
      state.updateForm({ name: 'Caps' })
      state.update({ apiKeyValue: 'sk-caps' })
      state.update({ apiKeyBaseUrl: 'https://api.openai.com' })
      state.update({ openAIEndpointCapabilities: [] as any })
    })
    await settle()
    await act(async () => { await currentController().handleSubmit() })
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    expect(payload(0).credentials).not.toHaveProperty('openai_capabilities')
    view.unmount()

    mocks.create.mockClear()
    const second = await openModal()
    await act(async () => { second.state.updateForm({ platform: 'openai' })})
    await settle()
    await act(async () => {
      second.state.update({ accountCategory: 'apikey' })
      second.state.updateForm({ type: 'apikey' })
      second.state.updateForm({ name: 'Caps seeded' })
      second.state.update({ apiKeyValue: 'sk-caps' })
      second.state.update({ apiKeyBaseUrl: 'https://api.openai.com' })
      second.state.update({ openAIEndpointCapabilities: ['chat_completions', 'embeddings', 'seedance'] })
    })
    await settle()
    await act(async () => { await currentController().handleSubmit() })
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    expect(payload(0).credentials).toMatchObject({ openai_capabilities: ['chat_completions', 'embeddings', 'seedance'] })
  })

  it('validates direct Bedrock creation and quota extras while rejecting invalid temporary rules', async () => {
    const { state } = await openModal()
    const submitFresh = async () => { await act(async () => { await currentController().handleSubmit() }) }
    await act(async () => {
      state.updateForm({ platform: 'anthropic' })
      state.update({ accountCategory: 'bedrock' })
      state.updateForm({ type: 'apikey' })
      state.update({ bedrockAuthMode: 'sigv4' })
      state.update({ bedrockAccessKeyId: 'AKIA' })
      state.update({ bedrockSecretAccessKey: 'secret' })
      state.update({ bedrockRegion: '' })
      state.updateForm({ name: '' })
    })
    await submitFresh()
    await waitFor(() => expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.pleaseEnterAccountName'))
    expect(mocks.create).not.toHaveBeenCalled()

    await act(async () => {
      state.updateForm({ name: 'Bedrock direct' })
      state.update({ poolModeEnabled: true })
      state.update({ poolModeRetryStatusCodesInput: '401, oops, 429' })
      state.update({ tempUnschedEnabled: true })
      state.update({ tempUnschedRules: [{ error_code: 529, keywords: 'overload', duration_minutes: 0, description: '', scope: 'model' } as any] })
    })
    await submitFresh()
    await waitFor(() => expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.tempUnschedulable.rulesInvalid'))
    expect(mocks.create).not.toHaveBeenCalled()

    await act(async () => {
      state.update({ tempUnschedRules: [{ error_code: 529, keywords: ' overload ', duration_minutes: 30, description: 'd', scope: 'model' } as any] })
      state.update({ poolModeRetryCount: 2 })
      state.update({ editQuotaLimit: 100 })
      state.update({ editQuotaDailyLimit: 50 })
      state.update({ editQuotaWeeklyLimit: 25 })
      state.update({ editDailyResetMode: 'fixed' })
      state.update({ editDailyResetHour: null })
      state.update({ editWeeklyResetMode: 'fixed' })
      state.update({ editWeeklyResetDay: null })
      state.update({ editWeeklyResetHour: null })
      state.update({ editResetTimezone: '' })
    })
    await submitFresh()
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    expect(payload(0)).toMatchObject({
      name: 'Bedrock direct',
      platform: 'anthropic',
      type: 'bedrock',
      credentials: {
        aws_region: 'us-east-1',
        pool_mode: true,
        pool_mode_retry_count: 2,
        pool_mode_retry_status_codes: [401, 429],
        temp_unschedulable_enabled: true,
        temp_unschedulable_rules: [{ error_code: 529, keywords: ['overload'], duration_minutes: 30, description: 'd', scope: 'model' }],
      },
      extra: expect.objectContaining({
        quota_limit: 100,
        quota_daily_limit: 50,
        quota_weekly_limit: 25,
        quota_daily_reset_mode: 'fixed',
        quota_daily_reset_hour: 0,
        quota_weekly_reset_mode: 'fixed',
        quota_weekly_reset_day: 1,
        quota_weekly_reset_hour: 0,
        quota_reset_timezone: 'UTC',
      }),
    })
  })

  it('validates Antigravity upstream and Vertex API-key creation paths', async () => {
    const { state } = await openModal()
    const submitFresh = async () => { await act(async () => { await currentController().handleSubmit() }) }
    await act(async () => { state.updateForm({ platform: 'antigravity' })})
    await settle()
    await act(async () => {
      state.update({ antigravityAccountType: 'upstream' })
      state.updateForm({ name: '' })
    })
    await settle()
    await submitFresh()
    await waitFor(() => expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.pleaseEnterAccountName'))
    await act(async () => {
      state.updateForm({ name: 'Antigravity upstream' })
      state.update({ upstreamBaseUrl: '' })
    })
    await submitFresh()
    await waitFor(() => expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.upstream.pleaseEnterBaseUrl'))
    await act(async () => {
      state.update({ upstreamBaseUrl: ' https://relay.example ' })
      state.update({ upstreamApiKey: '' })
    })
    await submitFresh()
    await waitFor(() => expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.upstream.pleaseEnterApiKey'))
    await act(async () => {
      state.update({ upstreamApiKey: ' sk-upstream ' })
      state.update({ interceptWarmupRequests: true })
    })
    await submitFresh()
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    expect(payload(0)).toMatchObject({
      platform: 'antigravity',
      type: 'apikey',
      credentials: { base_url: 'https://relay.example', api_key: 'sk-upstream', intercept_warmup_requests: true },
    })

    mocks.create.mockClear(); mocks.error.mockClear()
    await act(async () => { state.updateForm({ platform: 'gemini' })})
    await settle()
    await act(async () => {
      state.update({ accountCategory: 'service_account' })
      state.update({ vertexAuthMode: 'apikey' })
      state.updateForm({ name: 'Vertex key' })
    })
    await settle()
    await act(async () => {
      state.update({ vertexProjectId: 'project-1' })
      state.update({ vertexLocation: '' })
      state.update({ vertexApiKey: 'vertex-key' })
    })
    await settle()
    await submitFresh()
    await waitFor(() => expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.vertexLocationRequired'))
    await act(async () => {
      state.update({ vertexLocation: 'us-central1' })
      state.update({ vertexApiKey: '' })
    })
    await submitFresh()
    await waitFor(() => expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.vertexApiKeyRequired'))
    await act(async () => {
      state.update({ vertexApiKey: ' vertex-key ' })
    })
    await submitFresh()
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    expect(payload(0)).toMatchObject({
      platform: 'gemini',
      type: 'service_account',
      credentials: { auth_mode: 'apikey', api_key: 'vertex-key', project_id: 'project-1', location: 'us-central1', tier_id: 'vertex' },
    })
  })

  it('builds CN provider credentials for StepFun, Zhipu and TypeSafe with header override validation', async () => {
    const { state } = await openModal()
    const submitFresh = async () => { await act(async () => { await currentController().handleSubmit() }) }
    await act(async () => { state.updateForm({ platform: 'stepfun' })})
    await settle()
    await act(async () => {
      state.update({ accountCategory: 'apikey' })
      state.updateForm({ type: 'apikey' })
      state.updateForm({ name: 'Step' })
      state.update({ apiKeyValue: 'sk-step' })
      state.update({ accountMode: 'coding' })
      state.update({ apiProtocol: 'chat_completions' })
    })
    await settle()
    await act(async () => {
      state.update({ apiKeyBaseUrl: 'https://api.stepfun.ai/step_plan/v1' })
      state.update({ stepFunUsageQuery: 'coding' })
    })
    await submitFresh()
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    expect(payload(0).credentials).toMatchObject({
      region: 'global',
      base_url: 'https://api.stepfun.ai/step_plan/v1',
    })
    expect(payload(0).credentials).not.toHaveProperty('stepfun_usage_query')

    mocks.create.mockClear()
    await act(async () => {
      state.update({ apiKeyBaseUrl: 'https://api.stepfun.com/step_plan/v1' })
    })
    await submitFresh()
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    expect(payload(0).credentials).toMatchObject({
      region: 'cn',
      stepfun_usage_query: 'coding',
      base_url: 'https://api.stepfun.com/step_plan/v1',
    })

    mocks.create.mockClear()
    await act(async () => {
      state.update({ apiKeyBaseUrl: 'https://cn.relay.example/v1' })
    })
    await submitFresh()
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    expect(payload(0).credentials).toMatchObject({ region: 'cn' })
    expect(payload(0).credentials).not.toHaveProperty('stepfun_usage_query')

    mocks.create.mockClear()
    await act(async () => { state.updateForm({ platform: 'zhipu' })})
    await settle()
    await act(async () => {
      state.update({ accountCategory: 'apikey' })
      state.updateForm({ type: 'apikey' })
      state.updateForm({ name: 'Zhipu' })
      state.update({ apiKeyValue: 'sk-zhipu' })
      state.update({ accountMode: 'coding' })
      state.update({ apiProtocol: 'chat_completions' })
    })
    await settle()
    await act(async () => {
      state.update({ apiKeyBaseUrl: '' })
      state.update({ zhipuOrganization: ' org ' })
      state.update({ zhipuProject: ' proj ' })
    })
    await submitFresh()
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    expect(payload(0).credentials).toMatchObject({
      account_mode: 'coding',
      base_url: 'https://open.bigmodel.cn/api/coding/paas/v4',
      zhipu_organization: 'org',
      zhipu_project: 'proj',
    })

    mocks.create.mockClear(); mocks.error.mockClear()
    await act(async () => { state.updateForm({ platform: 'openai' })})
    await settle()
    await act(async () => {
      state.update({ accountCategory: 'apikey' })
      state.updateForm({ type: 'apikey' })
      state.updateForm({ name: 'Header' })
      state.update({ apiKeyValue: 'sk-header' })
      state.update({ apiKeyBaseUrl: '' })
      state.update({ headerOverrideEnabled: true })
      state.update({ headerOverrideRows: [{ name: 'X-Bad', value: 'bad\nvalue' }] })
    })
    await settle()
    await submitFresh()
    await waitFor(() => expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.headerOverride.invalidValue'))
    expect(mocks.create).not.toHaveBeenCalled()
    await act(async () => {
      state.update({ headerOverrideEnabled: false })
    })
    await submitFresh()
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    expect(payload(0).credentials).toMatchObject({ base_url: 'https://api.openai.com', api_key: 'sk-header' })

    mocks.create.mockClear()
    await act(async () => { state.updateForm({ platform: 'typesafe' })})
    await settle()
    await act(async () => {
      state.updateForm({ type: 'apikey' })
      state.updateForm({ name: 'TypeSafe' })
      state.update({ apiKeyValue: 'sk-typesafe' })
      state.update({ apiKeyBaseUrl: '' })
    })
    await settle()
    await submitFresh()
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    expect(payload(0).credentials).toMatchObject({ base_url: 'https://api.typesafe.ai', api_key: 'sk-typesafe' })
  })

  it('covers quick platform buttons, category switches and general account fields through rendered controls', async () => {
    const view = mountModal()
    await clickText('Anthropic')
    expect(setup().form.platform).toBe('anthropic')
    await clickText('Zhipu GLM')
    expect(setup().form.platform).toBe('zhipu')
    await clickText('DeepSeek')
    expect(setup().form.platform).toBe('deepseek')
    await clickText('StepFun')
    expect(setup().form.platform).toBe('stepfun')
    await clickText('OpenCode')
    expect(setup().form.platform).toBe('opencode_go')
    await clickText('Ollama')
    expect(setup().form.platform).toBe('ollama_cloud')
    await clickText('OpenAI')
    expect(setup().form.platform).toBe('openai')
    await chooseType('API Key')
    expect(setup().stateRef.current.accountCategory).toBe('apikey')

    await changeElement(screen.getByPlaceholderText('admin.accounts.notesPlaceholder'), 'notes')
    expect(setup().form.notes).toBe('notes')
    const concurrency = screen.getByText('admin.accounts.concurrency').parentElement!.querySelector('input')!
    await inputElement(concurrency, '5')
    await changeElement(concurrency, '6')
    expect(setup().form.concurrency).toBe(6)
    const loadFactor = screen.getByText('admin.accounts.loadFactor').parentElement!.querySelector('input')!
    await inputElement(loadFactor, '2')
    await changeElement(loadFactor, '3')
    expect(setup().form.load_factor).toBe(3)

    await clickElement(byTestId('openai-endpoint-capability-embeddings'))
    expect(setup().stateRef.current.openAIEndpointCapabilities).toEqual(['chat_completions'])
    await clickElement(byTestId('openai-endpoint-capability-seedance'))
    expect(setup().stateRef.current.openAIEndpointCapabilities).toEqual(['chat_completions', 'seedance'])
    await clickElement(byTestId('openai-endpoint-capability-embeddings'))
    await clickElement(byTestId('create-openai-passthrough-toggle'))
    expect(setup().stateRef.current.openaiPassthroughEnabled).toBe(true)

    await clickText('Antigravity')
    expect(setup().form.platform).toBe('antigravity')
    const mixed = screen.getByText('admin.accounts.mixedScheduling').closest('label')!.querySelector('input')!
    fireEvent.click(mixed)
    expect(setup().stateRef.current.mixedScheduling).toBe(true)
    const overages = screen.getByText('admin.accounts.allowOverages').closest('label')!.querySelector('input')!
    fireEvent.click(overages)
    expect(setup().stateRef.current.allowOverages).toBe(true)
    view.unmount()
  }, 20_000)
})

describe('CreateAccountModal remaining OAuth batch and exchange paths', () => {
  const setup = () => mocks.setups.filter(state => typeof state.handleCookieAuth === 'function').at(-1)!
  const openModal = async () => {
    const view = render(<ModalHarness show={false} proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
    await act(async () => {
      view.rerender(<ModalHarness show proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
      await Promise.resolve()
    })
    return { view, state: setup() }
  }
  const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }

  it('imports Grok SSO batches with partial-failure diagnostics and closes only on full success', async () => {
    const { view, state } = await openModal()
    try {
      await act(async () => { state.updateForm({ platform: 'grok' }); await Promise.resolve() })
      await settle()
      await act(async () => { await state.handleGrokImportSSO(' \n ') })
      expect(mocks.grokSSO).not.toHaveBeenCalled()

      await act(async () => {
        state.update({ grokOAuthCustomBaseUrlEnabled: true })
        state.update({ grokOAuthBaseUrl: 'file:///tmp' })
        await state.handleGrokImportSSO('sso-one')
      })
      expect(mocks.grokSSO).not.toHaveBeenCalled()
      await act(async () => {
        state.update({ grokOAuthCustomBaseUrlEnabled: false })
        state.update({ grokOAuthBaseUrl: '' })
      })

      await act(async () => {
        state.update({ tempUnschedEnabled: true })
        state.update({ tempUnschedRules: [] })
        await state.handleGrokImportSSO('sso-one')
      })
      expect(mocks.grokSSO).not.toHaveBeenCalled()
      expect(state.grokOAuth.loading).toBe(false)
      await act(async () => { state.update({ tempUnschedEnabled: false })})

      mocks.grokSSO.mockResolvedValueOnce({ created: [{ index: 1, name: 'one' }], failed: [{ index: 2, error: 'token rejected' }] })
      await act(async () => { await state.handleGrokImportSSO(' sso-one \n\n sso-two ') })
      expect(mocks.grokSSO).toHaveBeenCalledTimes(1)
      expect(mocks.grokSSO.mock.calls[0][0].sso_tokens).toEqual(['sso-one', 'sso-two'])
      expect(mocks.grokSSO.mock.calls[0][0].name).toBeUndefined()
      expect(mocks.warning).toHaveBeenCalledWith('admin.accounts.oauth.batchPartialSuccess')
      expect(currentController().currentOAuthError).toBe('#2: token rejected')
      expect(mocks.created).toHaveBeenCalledTimes(1)
      expect(mocks.close).not.toHaveBeenCalled()

      mocks.grokSSO.mockResolvedValueOnce({ created: [], failed: [] })
      await act(async () => { await state.handleGrokImportSSO('sso-three') })
      expect(currentController().currentOAuthError).toBe('admin.accounts.oauth.grok.failedToConvertSSO')
      expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.oauth.batchFailed')

      mocks.grokSSO.mockRejectedValueOnce({})
      await act(async () => { await state.handleGrokImportSSO('sso-four') })
      expect(currentController().currentOAuthError).toBe('admin.accounts.oauth.grok.failedToConvertSSO')
      expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.oauth.grok.failedToConvertSSO')

      mocks.grokSSO.mockResolvedValueOnce({ created: [{ index: 1 }], failed: [] })
      await act(async () => { await state.handleGrokImportSSO('single') })
      expect(mocks.success).toHaveBeenCalledWith('admin.accounts.accountCreated')
      expect(mocks.created).toHaveBeenCalledTimes(2)
      expect(mocks.close).toHaveBeenCalledTimes(1)
    } finally {
      view.unmount()
    }
  })

  it('exchanges Gemini authorization codes with the selected OAuth type and tier', async () => {
    const { view, state } = await openModal()
    let exchangeSpy: any
    try {
      await act(async () => {
        state.updateForm({ platform: 'gemini' })
        state.update({ accountCategory: 'oauth-based' })
        state.updateForm({ name: 'Gemini OAuth' })
        state.updateForm({ proxy_id: 3 })
        state.update({ geminiOAuthType: 'code_assist' })
        state.update({ geminiTierGcp: 'gcp_enterprise' })
        await Promise.resolve()
      })
      await settle()
      await act(async () => {
        await currentController().handleGeminiExchange('')
        await currentController().handleGeminiExchange('code')
      })
      expect(mocks.geminiExchange).not.toHaveBeenCalled()

      await act(async () => { state.geminiOAuth.setSessionId('gem-session')})
      await act(async () => { await currentController().handleGeminiExchange('code') })
      expect(mocks.geminiExchange).not.toHaveBeenCalled()
      expect(state.geminiOAuth.error).toBe('admin.accounts.oauth.authFailed')
      expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.oauth.authFailed')

      await act(async () => { state.geminiOAuth.setOauthState('gem-state')})
      mocks.geminiExchange.mockResolvedValueOnce({
        access_token: 'gem-access',
        refresh_token: 'gem-refresh',
        token_type: 'Bearer',
        expires_at: 1700000000,
        scope: 'scope',
        project_id: 'proj',
        oauth_type: 'code_assist',
        tier_id: 'gcp_enterprise',
        extra: { source: 'gemini' },
      })
      await act(async () => { await currentController().handleGeminiExchange(' auth-code ') })
      expect(mocks.geminiExchange).toHaveBeenCalledWith({
        session_id: 'gem-session',
        state: 'gem-state',
        code: 'auth-code',
        proxy_id: 3,
        oauth_type: 'code_assist',
        tier_id: 'gcp_enterprise',
      })
      expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
        name: 'Gemini OAuth',
        platform: 'gemini',
        type: 'oauth',
        credentials: expect.objectContaining({
          access_token: 'gem-access',
          refresh_token: 'gem-refresh',
          expires_at: '1700000000',
          scope: 'scope',
          project_id: 'proj',
          oauth_type: 'code_assist',
          tier_id: 'gcp_enterprise',
        }),
        extra: { source: 'gemini' },
      }))
      expect(mocks.success).toHaveBeenCalledWith('admin.accounts.accountCreated')
      expect(mocks.created).toHaveBeenCalledTimes(1)

      exchangeSpy = vi.spyOn(state.geminiOAuth, 'exchangeAuthCode')
      exchangeSpy.mockRejectedValueOnce({ response: { data: { detail: 'gemini rejected' } } })
      await act(async () => { await currentController().handleGeminiExchange('second-code') })
      expect(state.geminiOAuth.error).toBe('gemini rejected')
      expect(mocks.error).toHaveBeenLastCalledWith('gemini rejected')
      exchangeSpy.mockRejectedValueOnce({})
      await act(async () => { await currentController().handleGeminiExchange('third-code') })
      expect(state.geminiOAuth.error).toBe('admin.accounts.oauth.authFailed')
      exchangeSpy.mockRestore()
      exchangeSpy = undefined

      mocks.geminiExchange.mockResolvedValueOnce(null)
      await act(async () => { await currentController().handleGeminiExchange('null-code') })
      expect(mocks.create).toHaveBeenCalledTimes(1)
      expect(state.geminiOAuth.loading).toBe(false)
    } finally {
      exchangeSpy?.mockRestore()
      view.unmount()
    }
  })

  it('exchanges Antigravity authorization codes with project, warmup, and mapping credentials', async () => {
    const { view, state } = await openModal()
    let exchangeSpy: any
    try {
      await act(async () => { state.updateForm({ platform: 'antigravity' }); await Promise.resolve() })
      await settle()
      await act(async () => {
        state.update({ accountCategory: 'oauth-based' })
        state.updateForm({ name: 'Antigravity OAuth' })
        state.updateForm({ proxy_id: 4 })
        state.update({ antigravityProjectId: 'configured-project' })
        state.update({ interceptWarmupRequests: true })
        state.update({ antigravityModelMappings: [{ from: 'm1', to: 't1' }, { from: '', to: '' }] })
      })
      await settle()
      await act(async () => { await state.handleAntigravityExchange('code') })
      expect(mocks.antigravityExchange).not.toHaveBeenCalled()

      await act(async () => { state.antigravityOAuth.setSessionId('ag-session')})
      await act(async () => { await state.handleAntigravityExchange('code') })
      expect(mocks.antigravityExchange).not.toHaveBeenCalled()
      expect(state.antigravityOAuth.error).toBe('admin.accounts.oauth.authFailed')
      expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.oauth.authFailed')

      await act(async () => { state.antigravityOAuth.setOauthState('ag-state')})
      mocks.antigravityExchange.mockResolvedValueOnce({
        access_token: 'ag-access',
        refresh_token: 'ag-refresh',
        token_type: 'Bearer',
        expires_at: 1700000001,
        project_id: 'token-project',
        email: 'ag@example.test',
        plan_type: 'pro',
      })
      await act(async () => { await state.handleAntigravityExchange(' auth-code ') })
      expect(mocks.antigravityExchange).toHaveBeenCalledWith({
        session_id: 'ag-session',
        state: 'ag-state',
        code: 'auth-code',
        proxy_id: 4,
      })
      expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
        name: 'Antigravity OAuth',
        platform: 'antigravity',
        type: 'oauth',
        credentials: expect.objectContaining({
          access_token: 'ag-access',
          refresh_token: 'ag-refresh',
          expires_at: '1700000001',
          project_id: 'token-project',
          email: 'ag@example.test',
          plan_type: 'pro',
          antigravity_project_id: 'configured-project',
          intercept_warmup_requests: true,
          model_mapping: { m1: 't1' },
        }),
      }))
      expect(mocks.success).toHaveBeenCalledWith('admin.accounts.accountCreated')
      expect(mocks.created).toHaveBeenCalledTimes(1)

      exchangeSpy = vi.spyOn(state.antigravityOAuth, 'exchangeAuthCode')
      exchangeSpy.mockRejectedValueOnce({ response: { data: { detail: 'antigravity rejected' } } })
      await act(async () => { await state.handleAntigravityExchange('second-code') })
      expect(state.antigravityOAuth.error).toBe('antigravity rejected')
      expect(mocks.error).toHaveBeenLastCalledWith('antigravity rejected')
      exchangeSpy.mockRejectedValueOnce({})
      await act(async () => { await state.handleAntigravityExchange('third-code') })
      expect(state.antigravityOAuth.error).toBe('admin.accounts.oauth.authFailed')
    } finally {
      exchangeSpy?.mockRestore()
      view.unmount()
    }
  })
})

describe('CreateAccountModal interactive provider forms', () => {
  async function exerciseCreateForm(label: string, seen: Set<Element>) {
    for (let pass = 0; pass < 2; pass += 1) {
      const form = document.querySelector('form#create-account-form') as HTMLFormElement | null
      if (!form) return
      let changed = false
      for (const box of Array.from(form.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))) {
        if (seen.has(box) || box.disabled) continue
        seen.add(box)
        if (!box.checked) {
          await clickElement(box)
          changed = true
        }
      }
      for (const radio of Array.from(form.querySelectorAll<HTMLInputElement>('input[type="radio"]'))) {
        if (seen.has(radio) || radio.disabled) continue
        seen.add(radio)
        await clickElement(radio)
        changed = true
      }
      for (const button of Array.from(form.querySelectorAll<HTMLButtonElement>('button[role="switch"]'))) {
        if (seen.has(button) || button.disabled) continue
        seen.add(button)
        if (button.getAttribute('aria-checked') !== 'true') {
          await clickElement(button)
          changed = true
        }
      }
      for (const control of Array.from(form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select'))) {
        if (seen.has(control) || control.disabled || control.getAttribute('readonly') !== null) continue
        const tag = control.tagName.toLowerCase()
        if (tag === 'input') {
          const input = control as HTMLInputElement
          if (['checkbox', 'radio', 'file', 'color', 'hidden', 'submit', 'button'].includes(input.type)) continue
          seen.add(control)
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
          } else if (input.type === 'password') {
            fireEvent.change(control, { target: { value: 'sk-test-secret' } })
          } else if (input.type === 'datetime-local') {
            fireEvent.change(control, { target: { value: '2026-03-04T12:30' } })
          } else if (input.type === 'time') {
            fireEvent.change(control, { target: { value: '12:30' } })
          } else if (input.type === 'date') {
            fireEvent.change(control, { target: { value: '2026-03-04' } })
          } else {
            fireEvent.change(control, { target: { value: input.type === 'url' ? 'https://api.example.test/v1' : `updated-${label}` } })
          }
        } else if (tag === 'textarea') {
          seen.add(control)
          fireEvent.change(control, { target: { value: `notes-${label}` } })
        } else {
          const select = control as HTMLSelectElement
          const options = Array.from(select.options).filter((option) => !option.disabled)
          if (options.length === 0) continue
          seen.add(control)
          const choice = options.find((option) => option.value !== select.value) ?? options[0]
          fireEvent.change(select, { target: { value: choice.value } })
        }
        changed = true
        await act(async () => { await Promise.resolve() })
      }
      for (const selector of ['[data-testid="rewrite-to-snapshot"]', '[data-testid="clear-whitelist"]', '[data-testid="fill-whitelist"]', '[data-testid="add-custom-model"]', '[data-testid="header-override-editor"]', '[data-testid="identity-editor"]', '[data-testid="select-pricing-groups"]', '[data-testid="model-whitelist-selector"]']) {
        const button = form.querySelector<HTMLButtonElement>(selector)
        if (!button || button.disabled || seen.has(button)) continue
        seen.add(button)
        await clickElement(button)
        changed = true
      }
      for (const button of Array.from(form.querySelectorAll<HTMLButtonElement>('button')).filter((item) => !item.disabled && !seen.has(item) && (item.textContent || '').trim().startsWith('+')).slice(0, 20)) {
        seen.add(button)
        await clickElement(button)
        changed = true
      }
      if (!changed) break
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
    }
  }

  it('edits every provider form, mode, and conditional section without submitting a draft', async () => {
    const view = mountModal()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const seen = new Set<Element>()
    try {
      await act(async () => { await Promise.resolve() })
      const platformLabels = Array.from(document.querySelectorAll('[data-tour="account-form-platform"] button, [data-testid="platform-row-cn"] button, [data-testid="platform-row-aggregators"] button')).map((button) => (button.textContent || '').trim())
      expect(platformLabels.length).toBeGreaterThan(5)

      const clickOptional = async (label: string) => {
        const button = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((candidate) => (candidate.textContent || '').includes(label) && !candidate.disabled)
        if (button) {
          await clickElement(button)
          await act(async () => { await Promise.resolve() })
        }
      }

      for (const label of platformLabels) {
        const platformButton = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-tour="account-form-platform"] button, [data-testid="platform-row-cn"] button, [data-testid="platform-row-aggregators"] button')).find((button) => (button.textContent || '').trim() === label)
        if (!platformButton) continue
        await clickElement(platformButton)
        await act(async () => { await Promise.resolve() })

        const typeLabels = Array.from(document.querySelectorAll('[data-tour="account-form-type"] button')).map((button) => (button.textContent || '').trim())
        if (typeLabels.length > 0) {
          for (const typeLabel of typeLabels) {
            const typeButton = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-tour="account-form-type"] button')).find((button) => (button.textContent || '').trim() === typeLabel)
            if (!typeButton) continue
            await clickElement(typeButton)
            await exerciseCreateForm(label, seen)
          }
        } else {
          await exerciseCreateForm(label, seen)
        }

        for (const key of [
          'admin.accounts.opencodeGo.accountMode.zen',
          'admin.accounts.opencodeGo.accountMode.go',
          'admin.accounts.ollamaCloud.accountMode.legacy',
          'admin.accounts.ollamaCloud.accountMode.credits',
          'admin.accounts.cnProviders.accountMode.payg',
          'admin.accounts.cnProviders.accountMode.coding',
          'admin.accounts.cnProviders.apiProtocol.adaptive',
          'admin.accounts.cnProviders.apiProtocol.anthropic',
          'admin.accounts.cnProviders.apiProtocol.responses',
          'admin.accounts.gemini.oauthType.showAdvanced',
          'admin.accounts.gemini.oauthType.hideAdvanced',
        ]) {
          const before = document.querySelectorAll('[data-tour="account-form-type"] button').length
          await clickOptional(key)
          if (document.querySelectorAll('[data-tour="account-form-type"] button').length !== before || key.includes('accountMode') || key.includes('apiProtocol')) {
            await exerciseCreateForm(label, seen)
          }
        }
        for (const testId of ['ollama-credit-preset-60', 'ollama-credit-preset-300', 'grok-account-type-api-key']) {
          const button = screen.queryByTestId(testId) as HTMLButtonElement | null
          if (button && !button.disabled) {
            await clickElement(button)
            await exerciseCreateForm(label, seen)
          }
        }
        await clickOptional('admin.accounts.gemini.helpButton')
        await clickOptional('common.close')
      }

      await act(async () => { await Promise.resolve() })
      expect(mocks.create).not.toHaveBeenCalled()
      expect(mocks.error).not.toHaveBeenCalled()
    } finally {
      confirm.mockRestore()
      view.unmount()
    }
  }, 60000)
})

describe('CreateAccountModal submit validation and OAuth batch boundaries', () => {
  const setup = () => mocks.setups.filter(state => typeof state.handleCookieAuth === 'function').at(-1)!
  const openModal = async () => {
    const view = render(<ModalHarness show={false} proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
    await act(async () => {
      view.rerender(<ModalHarness show proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
      await Promise.resolve()
    })
    return { view, state: setup() }
  }
  const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }

  it('covers Grok refresh-token and password batch success, partial, failure, and validation paths', async () => {
    const { view, state } = await openModal()
    const validateSpy = vi.spyOn(state.grokOAuth, 'validateRefreshToken')
    const buildCredentialsSpy = vi.spyOn(state.grokOAuth, 'buildCredentials').mockReturnValue({ access_token: 'grok-access' })
    const buildExtraSpy = vi.spyOn(state.grokOAuth, 'buildExtraInfo').mockReturnValue({ email: 'grok@example.test' })
    const passwordSpy = vi.spyOn(state.grokOAuth, 'authorizePassword')
    try {
      await act(async () => {
        state.updateForm({ platform: 'grok' })
        state.updateForm({ name: '' })
        state.updateForm({ proxy_id: 7 })
        state.updateForm({ load_factor: null })
        await Promise.resolve()
      })
      await settle()
      await act(async () => { await state.handleGrokValidateRT('   ') })
      expect(validateSpy).not.toHaveBeenCalled()

      await act(async () => {
        state.update({ grokOAuthCustomBaseUrlEnabled: true })
        state.update({ grokOAuthBaseUrl: 'file:///invalid' })
        await state.handleGrokValidateRT('rt-invalid-base')
      })
      expect(validateSpy).not.toHaveBeenCalled()
      await act(async () => { state.update({ grokOAuthCustomBaseUrlEnabled: false }); state.update({ grokOAuthBaseUrl: '' })})

      await act(async () => {
        state.update({ tempUnschedEnabled: true })
        state.update({ tempUnschedRules: [] })
        validateSpy.mockResolvedValueOnce({ access_token: 'a' })
        await state.handleGrokValidateRT('rt-invalid-rules')
      })
      expect(mocks.create).not.toHaveBeenCalled()
      await act(async () => { state.update({ tempUnschedEnabled: false })})

      validateSpy
        .mockResolvedValueOnce(null)
        .mockImplementationOnce(async () => { state.grokOAuth.setError('provider failure'); return null })
        .mockRejectedValueOnce({ response: { data: { detail: 'detail failure' } } })
        .mockRejectedValueOnce(new Error('network failure'))
        .mockRejectedValueOnce({})
      await act(async () => { await state.handleGrokValidateRT('t1\nt2\nt3\nt4\nt5') })
      expect(mocks.create).not.toHaveBeenCalled()
      expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.oauth.batchFailed')
      expect(state.grokOAuth.error).toContain('#1: Validation failed')
      expect(state.grokOAuth.error).toContain('#2: provider failure')
      expect(state.grokOAuth.error).toContain('#3: detail failure')
      expect(state.grokOAuth.error).toContain('#4: network failure')
      expect(state.grokOAuth.error).toContain('#5: Unknown error')

      await act(async () => {
        state.update({ modelRestrictionMode: 'mapping' })
        state.update({ modelMappings: [{ from: 'grok-a', to: 'grok-b' }] })
      })
      validateSpy.mockResolvedValue({ access_token: 'ok', email: 'ok@example.test' })
      await act(async () => { await state.handleGrokValidateRT('ok-1\nok-2') })
      expect(mocks.create).toHaveBeenCalledTimes(2)
      expect(mocks.create.mock.calls[0][0]).toMatchObject({
        platform: 'grok',
        type: 'oauth',
        credentials: { access_token: 'grok-access', model_mapping: { 'grok-a': 'grok-b' } },
      })
      expect(mocks.create.mock.calls[0][0].name).toBe('ok@example.test #1')
      expect(mocks.success).toHaveBeenLastCalledWith('admin.accounts.oauth.batchSuccess')

      await act(async () => {
        state.update({ modelRestrictionMode: 'whitelist' })
        state.update({ allowedModels: [] })
        state.updateForm({ name: 'Named Grok' })
        validateSpy.mockResolvedValueOnce({ access_token: 'single' })
        await state.handleGrokValidateRT('single')
      })
      expect(mocks.create.mock.calls.at(-1)![0]).toMatchObject({ name: 'Named Grok' })
      expect(mocks.success).toHaveBeenLastCalledWith('admin.accounts.accountCreated')

      await act(async () => { await state.handleGrokAuthorizePassword('  ') })
      expect(passwordSpy).not.toHaveBeenCalled()
      await act(async () => {
        state.update({ grokOAuthCustomBaseUrlEnabled: true })
        state.update({ grokOAuthBaseUrl: 'ftp://invalid' })
        await state.handleGrokAuthorizePassword('u@example.test----p')
      })
      expect(passwordSpy).not.toHaveBeenCalled()
      await act(async () => { state.update({ grokOAuthCustomBaseUrlEnabled: false }); state.update({ grokOAuthBaseUrl: '' })})

      await act(async () => { await state.handleGrokAuthorizePassword('missing-separator') })
      expect(state.grokOAuth.error).toBe('admin.accounts.oauth.grok.pleaseEnterPassword')

      passwordSpy
        .mockResolvedValueOnce(null)
        .mockRejectedValueOnce({ response: { data: { detail: 'denied' } } })
        .mockRejectedValueOnce(new Error('boom'))
        .mockRejectedValueOnce({})
      await act(async () => { await state.handleGrokAuthorizePassword('a----b\nc----d\ne----f\ng----h') })
      expect(state.grokOAuth.error).toContain('#1: Authorization failed')
      expect(state.grokOAuth.error).toContain('#2: denied')
      expect(state.grokOAuth.error).toContain('#3: boom')
      expect(state.grokOAuth.error).toContain('#4: Unknown error')

      passwordSpy.mockResolvedValue({ access_token: 'pw', email: 'pw@example.test' })
      await act(async () => {
        state.updateForm({ name: '' })
        state.update({ modelRestrictionMode: 'mapping' })
        state.update({ modelMappings: [{ from: 'p1', to: 'p2' }] })
        await state.handleGrokAuthorizePassword('u1----p1\nu2----p2')
      })
      expect(mocks.create.mock.calls.at(-1)![0]?.name).toBe('pw@example.test #2')
      expect(mocks.success).toHaveBeenLastCalledWith('admin.accounts.oauth.batchSuccess')

      await act(async () => {
        state.update({ modelRestrictionMode: 'whitelist' })
        state.updateForm({ name: 'PW Single' })
        passwordSpy.mockResolvedValueOnce({ access_token: 'pw-single' })
        await state.handleGrokAuthorizePassword('single@example.test----pw')
      })
      expect(mocks.success).toHaveBeenLastCalledWith('admin.accounts.accountCreated')
    } finally {
      validateSpy.mockRestore()
      buildCredentialsSpy.mockRestore()
      buildExtraSpy.mockRestore()
      passwordSpy.mockRestore()
      view.unmount()
    }
  }, 60000)

  it('covers provider auth URL generation and OpenAI batch/exchange boundaries', async () => {
    const { view, state } = await openModal()
    const spies: any[] = []
    try {
      const generated: string[] = []
      for (const clientName of ['oauth', 'openaiOAuth', 'geminiOAuth', 'antigravityOAuth', 'grokOAuth']) {
        spies.push(vi.spyOn((state as any)[clientName], 'generateAuthUrl').mockImplementation(async () => {
          generated.push(clientName)
          return true
        }))
      }
      for (const platform of ['openai', 'gemini', 'antigravity', 'grok', 'anthropic']) {
        await act(async () => {
          state.updateForm({ platform: platform })
          state.updateForm({ proxy_id: 3 })
          await Promise.resolve()
        })
        await settle()
        await act(async () => { await state.handleGenerateUrl() })
      }
      expect(generated).toEqual(['openaiOAuth', 'geminiOAuth', 'antigravityOAuth', 'grokOAuth', 'oauth'])

      const validateSpy = vi.spyOn(state.openaiOAuth, 'validateRefreshToken')
      spies.push(validateSpy)
      spies.push(vi.spyOn(state.openaiOAuth, 'buildCredentials').mockReturnValue({ access_token: 'oa' }))
      spies.push(vi.spyOn(state.openaiOAuth, 'buildExtraInfo').mockReturnValue({ email: 'oa@example.test' }))
      await act(async () => {
        state.updateForm({ platform: 'openai' })
        state.updateForm({ name: '' })
        state.updateForm({ proxy_id: 4 })
        state.updateForm({ load_factor: null })
        state.oauthFlowRef.current = null
        await Promise.resolve()
      })
      await settle()
      await act(async () => { await state.handleOpenAIBatchRT('   ') })
      expect(validateSpy).not.toHaveBeenCalled()

      validateSpy
        .mockRejectedValueOnce({ response: { data: { detail: 'bad detail' } } })
        .mockResolvedValueOnce({ email: 'ok@example.test', access_token: 'ok' })
      await act(async () => { await state.handleOpenAIBatchRT('bad\ngood') })
      expect(mocks.create).toHaveBeenCalledTimes(1)
      expect(mocks.create.mock.calls[0][0]).toMatchObject({ name: 'ok@example.test #2', platform: 'openai', type: 'oauth' })
      expect(mocks.warning).toHaveBeenLastCalledWith('admin.accounts.oauth.batchPartialSuccess')
      expect(state.openaiOAuth.error).toContain('bad detail')

      validateSpy
        .mockRejectedValueOnce(new Error('net'))
        .mockRejectedValueOnce({})
        .mockResolvedValueOnce(null)
      await act(async () => { await state.handleOpenAIBatchRT('e1\ne2\ne3') })
      expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.oauth.batchFailed')
      expect(state.openaiOAuth.error).toContain('net')
      expect(state.openaiOAuth.error).toContain('Unknown error')

      await act(async () => {
        state.update({ modelRestrictionMode: 'mapping' })
        state.update({ modelMappings: [{ from: 'm1', to: 'm2' }] })
        state.update({ openAICompactMode: 'force_on' })
        state.update({ openAICompactModelMappings: [{ from: 'c1', to: 'c2' }] })
      })
      validateSpy.mockResolvedValue({ email: 'ok@example.test', access_token: 'ok' })
      await act(async () => { await state.handleOpenAIBatchRT('ok1\nok2') })
      expect(mocks.create.mock.calls.at(-1)![0].credentials).toMatchObject({
        model_mapping: { m1: 'm2' },
        compact_model_mapping: { c1: 'c2' },
      })
      expect(mocks.success).toHaveBeenLastCalledWith('admin.accounts.oauth.batchSuccess')

      await act(async () => {
        state.updateForm({ name: 'OA Single' })
        state.update({ modelRestrictionMode: 'whitelist' })
        state.update({ allowedModels: [] })
        validateSpy.mockResolvedValueOnce({ email: 'single@example.test', access_token: 's' })
        await state.handleOpenAIBatchRT('single')
      })
      expect(mocks.success).toHaveBeenLastCalledWith('admin.accounts.accountCreated')

      const exchangeSpy = vi.spyOn(state.openaiOAuth, 'exchangeAuthCode')
      spies.push(exchangeSpy)
      await act(async () => {
        state.openaiOAuth.setSessionId('sess')
        state.openaiOAuth.setOauthState('')
        state.oauthFlowRef.current = null
        await state.handleOpenAIExchange('   ')
        await state.handleOpenAIExchange('code')
      })
      expect(exchangeSpy).not.toHaveBeenCalled()
      expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.oauth.authFailed')

      await act(async () => { state.openaiOAuth.setOauthState('state')})
      const createCountBefore = mocks.create.mock.calls.length
      exchangeSpy.mockResolvedValueOnce(null)
      await act(async () => { await state.handleOpenAIExchange('code') })
      expect(mocks.create.mock.calls.length).toBe(createCountBefore)
      exchangeSpy.mockResolvedValueOnce({ access_token: 'token', email: 'ex@example.test' })
      await act(async () => { await state.handleOpenAIExchange('code') })
      expect(mocks.create).toHaveBeenCalled()
      expect(mocks.success).toHaveBeenLastCalledWith('admin.accounts.accountCreated')

      const createCountAfter = mocks.create.mock.calls.length
      for (const platform of ['openai', 'antigravity', 'grok', 'anthropic']) {
        await act(async () => { state.updateForm({ platform: platform }); await Promise.resolve() })
        await settle()
        await act(async () => { await state.handleValidateRefreshToken('   ') })
      }
      expect(mocks.create.mock.calls.length).toBe(createCountAfter)
    } finally {
      for (const spy of spies) spy.mockRestore()
      view.unmount()
    }
  }, 60000)

  it('validates and submits provider-specific account forms and credential extras', async () => {
    const submitProvider = async (mutate: (state: any) => void) => {
      const view = mountModal()
      const state = setup()
      try {
        for (let pass = 0; pass < 3; pass += 1) {
          await act(async () => { mutate(state); await Promise.resolve() })
          await settle()
        }
        await act(async () => { await currentController().handleSubmit() })
        await settle()
      } finally {
        view.unmount()
      }
      return state
    }

    await submitProvider((state) => {
      state.updateForm({ platform: 'anthropic' })
      state.update({ accountCategory: 'bedrock' })
      state.updateForm({ name: '' })
    })
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.pleaseEnterAccountName')
    await submitProvider((state) => {
      state.updateForm({ platform: 'anthropic' })
      state.update({ accountCategory: 'bedrock' })
      state.updateForm({ name: 'Bedrock' })
      state.update({ bedrockAuthMode: 'sigv4' })
    })
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.bedrockAccessKeyIdRequired')
    await submitProvider((state) => {
      state.updateForm({ platform: 'anthropic' })
      state.update({ accountCategory: 'bedrock' })
      state.updateForm({ name: 'Bedrock' })
      state.update({ bedrockAuthMode: 'sigv4' })
      state.update({ bedrockAccessKeyId: 'AK' })
    })
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.bedrockSecretAccessKeyRequired')
    await submitProvider((state) => {
      state.updateForm({ platform: 'anthropic' })
      state.update({ accountCategory: 'bedrock' })
      state.updateForm({ name: 'Bedrock' })
      state.update({ bedrockAuthMode: 'sigv4' })
      state.update({ bedrockAccessKeyId: 'AK' })
      state.update({ bedrockSecretAccessKey: 'SK' })
      state.update({ bedrockRegion: '' })
      state.update({ bedrockForceGlobal: true })
      state.update({ modelRestrictionMode: 'mapping' })
      state.update({ modelMappings: [{ from: 'b1', to: 'b2' }] })
      state.update({ poolModeEnabled: true })
      state.update({ poolModeRetryStatusCodesInput: '' })
    })
    expect(mocks.create.mock.calls.at(-1)![0]).toMatchObject({
      platform: 'anthropic',
      type: 'bedrock',
      credentials: {
        auth_mode: 'sigv4',
        aws_region: 'us-east-1',
        aws_access_key_id: 'AK',
        aws_secret_access_key: 'SK',
        aws_force_global: 'true',
        model_mapping: { b1: 'b2' },
        pool_mode: true,
      },
    })
    await submitProvider((state) => {
      state.updateForm({ platform: 'anthropic' })
      state.update({ accountCategory: 'bedrock' })
      state.updateForm({ name: 'Bedrock' })
      state.update({ bedrockAuthMode: 'apikey' })
    })
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.bedrockApiKeyRequired')
    await submitProvider((state) => {
      state.updateForm({ platform: 'anthropic' })
      state.update({ accountCategory: 'bedrock' })
      state.updateForm({ name: 'Bedrock' })
      state.update({ bedrockAuthMode: 'apikey' })
      state.update({ bedrockApiKeyValue: 'bk' })
    })
    expect(mocks.create.mock.calls.at(-1)![0].credentials).toMatchObject({ api_key: 'bk' })

    await submitProvider((state) => {
      state.updateForm({ platform: 'antigravity' })
      state.update({ antigravityAccountType: 'upstream' })
      state.updateForm({ name: '' })
    })
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.pleaseEnterAccountName')
    await submitProvider((state) => {
      state.updateForm({ platform: 'antigravity' })
      state.update({ antigravityAccountType: 'upstream' })
      state.updateForm({ name: 'AG' })
    })
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.upstream.pleaseEnterBaseUrl')
    await submitProvider((state) => {
      state.updateForm({ platform: 'antigravity' })
      state.update({ antigravityAccountType: 'upstream' })
      state.updateForm({ name: 'AG' })
      state.update({ upstreamBaseUrl: 'https://ag.example.test' })
    })
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.upstream.pleaseEnterApiKey')
    await submitProvider((state) => {
      state.updateForm({ platform: 'antigravity' })
      state.update({ antigravityAccountType: 'upstream' })
      state.updateForm({ name: 'AG' })
      state.update({ upstreamBaseUrl: 'https://ag.example.test' })
      state.update({ upstreamApiKey: 'ag-key' })
      state.update({ antigravityModelMappings: [{ from: 'a1', to: 'a2' }] })
    })
    expect(mocks.create.mock.calls.at(-1)![0]).toMatchObject({
      platform: 'antigravity',
      type: 'apikey',
      credentials: { base_url: 'https://ag.example.test', api_key: 'ag-key', model_mapping: { a1: 'a2' } },
    })

    await submitProvider((state) => {
      state.updateForm({ platform: 'gemini' })
      state.update({ accountCategory: 'service_account' })
      state.update({ vertexAuthMode: 'apikey' })
      state.updateForm({ name: '' })
    })
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.pleaseEnterAccountName')
    await submitProvider((state) => {
      state.updateForm({ platform: 'gemini' })
      state.update({ accountCategory: 'service_account' })
      state.update({ vertexAuthMode: 'apikey' })
      state.updateForm({ name: 'Vertex' })
    })
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.vertexApiKeyRequired')
    await submitProvider((state) => {
      state.updateForm({ platform: 'gemini' })
      state.update({ accountCategory: 'service_account' })
      state.update({ vertexAuthMode: 'apikey' })
      state.updateForm({ name: 'Vertex' })
      state.update({ vertexApiKey: 'vk' })
      state.update({ vertexProjectId: 'proj' })
      state.update({ vertexLocation: '' })
    })
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.vertexLocationRequired')
    await submitProvider((state) => {
      state.updateForm({ platform: 'gemini' })
      state.update({ accountCategory: 'service_account' })
      state.update({ vertexAuthMode: 'apikey' })
      state.updateForm({ name: 'Vertex' })
      state.update({ vertexApiKey: 'vk' })
      state.update({ vertexProjectId: '' })
      state.update({ vertexLocation: '' })
    })
    expect(mocks.create.mock.calls.at(-1)![0].credentials).toMatchObject({ auth_mode: 'apikey', api_key: 'vk', location: 'global' })
    await submitProvider((state) => {
      state.updateForm({ platform: 'gemini' })
      state.update({ accountCategory: 'service_account' })
      state.update({ vertexAuthMode: 'service_account' })
      state.updateForm({ name: 'Vertex' })
    })
    expect(mocks.error).toHaveBeenCalled()
    await submitProvider((state) => {
      state.updateForm({ platform: 'anthropic' })
      state.update({ accountCategory: 'service_account' })
      state.updateForm({ name: 'Vertex' })
      state.update({ vertexLocation: '' })
    })
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.vertexLocationRequired')

    for (const [platform, expectedUrl] of [
      ['openai', 'https://api.openai.com'],
      ['gemini', 'https://generativelanguage.googleapis.com'],
      ['grok', 'https://api.x.ai/v1'],
      ['typesafe', 'https://api.typesafe.ai'],
      ['anthropic', 'https://api.anthropic.com'],
    ] as const) {
      await submitProvider((state) => {
        state.updateForm({ platform: platform })
        state.update({ accountCategory: 'apikey' })
        state.updateForm({ name: 'API' })
        state.update({ apiKeyValue: 'key' })
        state.update({ apiKeyBaseUrl: '' })
      })
      expect(mocks.create.mock.calls.at(-1)![0].credentials.base_url).toBe(expectedUrl)
    }

    await submitProvider((state) => {
      state.updateForm({ platform: 'ollama_cloud' })
      state.update({ accountCategory: 'apikey' })
      state.updateForm({ name: 'Ollama' })
      state.update({ apiKeyValue: 'key' })
      state.update({ ollamaAccountMode: 'ollama_credits' })
      state.update({ ollamaMonthlyCreditUsdInput: '' })
    })
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.ollamaCloud.accountMode.monthlyCreditUsdInvalid')
    await submitProvider((state) => {
      state.updateForm({ platform: 'ollama_cloud' })
      state.update({ accountCategory: 'apikey' })
      state.updateForm({ name: 'Ollama' })
      state.update({ apiKeyValue: 'key' })
      state.update({ ollamaAccountMode: 'ollama_credits' })
      state.update({ ollamaMonthlyCreditUsdInput: '60' })
    })
    expect(mocks.create.mock.calls.at(-1)![0].credentials).toMatchObject({ monthly_credit_usd: 60 })

    await submitProvider((state) => {
      state.updateForm({ platform: 'zhipu' })
      state.update({ accountCategory: 'apikey' })
      state.updateForm({ name: 'Zhipu' })
      state.update({ apiKeyValue: 'key' })
      state.update({ accountMode: 'coding' })
      state.update({ apiProtocol: 'anthropic' })
      state.update({ zhipuOrganization: 'org-1' })
      state.update({ zhipuProject: 'proj-1' })
    })
    expect(mocks.create.mock.calls.at(-1)![0].credentials).toMatchObject({ zhipu_organization: 'org-1', zhipu_project: 'proj-1' })
    await submitProvider((state) => {
      state.updateForm({ platform: 'zhipu' })
      state.update({ accountCategory: 'apikey' })
      state.updateForm({ name: 'Zhipu' })
      state.update({ apiKeyValue: 'key' })
      state.update({ accountMode: 'coding' })
      state.update({ apiProtocol: 'chat_completions' })
      state.update({ zhipuOrganization: 'org-only' })
      state.update({ zhipuProject: '' })
      state.update({ adaptiveBaseUrls: { chat_completions: '', anthropic: '', responses: '' } })
    })
    expect(mocks.create.mock.calls.at(-1)![0].credentials.zhipu_project).toBeUndefined()
    await submitProvider((state) => {
      state.updateForm({ platform: 'zhipu' })
      state.update({ accountCategory: 'apikey' })
      state.updateForm({ name: 'Zhipu' })
      state.update({ apiKeyValue: 'key' })
      state.update({ accountMode: 'coding' })
      state.update({ apiProtocol: 'chat_completions' })
      state.update({ zhipuOrganization: '' })
      state.update({ zhipuProject: '' })
    })
    expect(mocks.create.mock.calls.at(-1)![0].credentials.zhipu_organization).toBeUndefined()

    await submitProvider((state) => {
      state.updateForm({ platform: 'stepfun' })
      state.update({ accountCategory: 'apikey' })
      state.updateForm({ name: 'Step' })
      state.update({ apiKeyValue: 'key' })
      state.update({ apiKeyBaseUrl: 'https://api.stepfun.ai/v1' })
      state.update({ apiProtocol: 'adaptive' })
      state.update({ adaptiveBaseUrls: { chat_completions: '', anthropic: '', responses: '' } })
      state.update({ stepFunUsageQuery: 'manual' })
    })
    expect(mocks.create.mock.calls.at(-1)![0].credentials).toMatchObject({ region: 'global', api_base_urls: expect.any(Object) })
    await submitProvider((state) => {
      state.updateForm({ platform: 'stepfun' })
      state.update({ accountCategory: 'apikey' })
      state.updateForm({ name: 'Step' })
      state.update({ apiKeyValue: 'key' })
      state.update({ apiKeyBaseUrl: 'https://api.stepfun.com/step_plan/v1' })
      state.update({ apiProtocol: 'anthropic' })
      state.update({ stepFunUsageQuery: 'manual' })
    })
    expect(mocks.create.mock.calls.at(-1)![0].credentials).toMatchObject({ region: 'cn', stepfun_usage_query: 'manual' })

    await submitProvider((state) => {
      state.updateForm({ platform: 'openai' })
      state.update({ accountCategory: 'apikey' })
      state.updateForm({ name: 'OpenAI' })
      state.update({ apiKeyValue: 'key' })
      state.update({ apiKeyBaseUrl: 'https://api.openai.com' })
      state.update({ poolModeEnabled: true })
      state.update({ poolModeRetryStatusCodesInput: '429, 500' })
      state.update({ customErrorCodesEnabled: true })
      state.update({ selectedErrorCodes: [429] })
      state.update({ headerOverrideEnabled: true })
      state.update({ headerOverrideRows: [{ name: 'X-Test', value: '1' }] })
      state.update({ modelRestrictionMode: 'mapping' })
      state.update({ modelMappings: [{ from: 'gpt-a', to: 'gpt-b' }] })
      state.update({ openAICompactMode: 'force_on' })
      state.update({ openAICompactModelMappings: [{ from: 'c1', to: 'c2' }] })
      state.update({ upstreamRequestIdHeader: 'X-Request-Id' })
      state.update({ autoPauseOnExpired: true })
    })
    expect(mocks.create.mock.calls.at(-1)![0].credentials).toMatchObject({
      pool_mode: true,
      pool_mode_retry_status_codes: [429, 500],
      custom_error_codes_enabled: true,
      custom_error_codes: [429],
      model_mapping: { 'gpt-a': 'gpt-b' },
      compact_model_mapping: { c1: 'c2' },
    })

    await submitProvider((state) => {
      state.updateForm({ platform: 'openai' })
      state.update({ accountCategory: 'apikey' })
      state.updateForm({ name: 'OpenAI' })
      state.update({ apiKeyValue: 'key' })
      state.update({ apiKeyBaseUrl: 'https://api.openai.com' })
      state.update({ headerOverrideEnabled: true })
      state.update({ headerOverrideRows: [{ name: '', value: '1' }] })
    })
    expect(mocks.error).toHaveBeenLastCalledWith(expect.stringContaining('admin.accounts.headerOverride.'))

    await submitProvider((state) => {
      state.updateForm({ platform: 'anthropic' })
      state.update({ accountCategory: 'apikey' })
      state.updateForm({ name: 'Claude' })
      state.update({ apiKeyValue: 'key' })
      state.update({ apiKeyBaseUrl: 'https://api.anthropic.com' })
      state.update({ tempUnschedEnabled: true })
      state.update({ tempUnschedRules: [] })
    })
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.tempUnschedulable.rulesInvalid')
    await submitProvider((state) => {
      state.updateForm({ platform: 'antigravity' })
      state.update({ antigravityAccountType: 'upstream' })
      state.updateForm({ name: 'AG Quota' })
      state.update({ upstreamBaseUrl: 'https://ag.example.test' })
      state.update({ upstreamApiKey: 'ag-key' })
      state.update({ editQuotaLimit: 100 })
      state.update({ editQuotaDailyLimit: 10 })
      state.update({ editQuotaWeeklyLimit: 50 })
      state.update({ editDailyResetMode: 'fixed' })
      state.update({ editDailyResetHour: null })
      state.update({ editWeeklyResetMode: 'fixed' })
      state.update({ editWeeklyResetDay: null })
      state.update({ editWeeklyResetHour: null })
      state.update({ editResetTimezone: '' })
      state.update({ interceptWarmupRequests: true })
      state.update({ tempUnschedEnabled: false })
    })
    expect(mocks.create.mock.calls.at(-1)![0].extra).toMatchObject({
      quota_limit: 100,
      quota_daily_limit: 10,
      quota_weekly_limit: 50,
      quota_daily_reset_mode: 'fixed',
      quota_daily_reset_hour: 0,
      quota_weekly_reset_mode: 'fixed',
      quota_weekly_reset_day: 1,
      quota_weekly_reset_hour: 0,
      quota_reset_timezone: 'UTC',
    })
  }, 60000)
})

describe('CreateAccountModal exchange and dispatch boundaries', () => {
  const setup = () => mocks.setups.filter(state => typeof state.handleCookieAuth === 'function').at(-1)!
  const openModal = async () => {
    const view = render(<ModalHarness show={false} proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
    await act(async () => {
      view.rerender(<ModalHarness show proxies={[]} groups={[]} onClose={mocks.close} onCreated={mocks.created} />)
      await Promise.resolve()
    })
    return { view, state: setup() }
  }
  const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }

  it('covers Grok/Anthropic exchange, dispatch routing, and OpenAI exchange error branches', async () => {
    const { view, state } = await openModal()
    const spies: any[] = []
    try {
      const exchangeSpy = vi.spyOn(state.grokOAuth, 'exchangeAuthCode')
      spies.push(exchangeSpy)
      spies.push(vi.spyOn(state.grokOAuth, 'buildCredentials').mockReturnValue({ access_token: 'grok-access' }))
      spies.push(vi.spyOn(state.grokOAuth, 'buildExtraInfo').mockReturnValue({ email: 'grok@example.test' }))
      await act(async () => {
        state.updateForm({ platform: 'grok' })
        state.updateForm({ name: 'Grok' })
        state.updateForm({ proxy_id: 5 })
        state.updateForm({ load_factor: null })
        state.grokOAuth.setSessionId('')
        await Promise.resolve()
      })
      await settle()
      await act(async () => { await state.handleGrokExchange('   ') })
      expect(exchangeSpy).not.toHaveBeenCalled()

      await act(async () => {
        state.grokOAuth.setSessionId('grok-session')
        state.update({ grokOAuthCustomBaseUrlEnabled: true })
        state.update({ grokOAuthBaseUrl: 'file:///bad' })
        await state.handleGrokExchange('code')
      })
      expect(exchangeSpy).not.toHaveBeenCalled()
      await act(async () => { state.update({ grokOAuthCustomBaseUrlEnabled: false }); state.update({ grokOAuthBaseUrl: '' })})

      await act(async () => {
        state.grokOAuth.setOauthState('')
        await state.handleGrokExchange('code')
      })
      expect(state.grokOAuth.error).toBe('admin.accounts.oauth.authFailed')
      expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.oauth.authFailed')

      await act(async () => { state.grokOAuth.setOauthState('state')})
      exchangeSpy.mockResolvedValueOnce(null)
      await act(async () => { await state.handleGrokExchange('code') })
      expect(mocks.create).not.toHaveBeenCalled()

      exchangeSpy.mockRejectedValueOnce({ response: { data: { detail: 'grok denied' } } })
      await act(async () => { await state.handleGrokExchange('code') })
      expect(state.grokOAuth.error).toBe('grok denied')
      exchangeSpy.mockRejectedValueOnce({})
      await act(async () => { await state.handleGrokExchange('code') })
      expect(state.grokOAuth.error).toBe('admin.accounts.oauth.authFailed')

      await act(async () => {
        state.update({ modelRestrictionMode: 'mapping' })
        state.update({ modelMappings: [{ from: 'g1', to: 'g2' }] })
      })
      exchangeSpy.mockResolvedValueOnce({ access_token: 'grok-access' })
      await act(async () => { await state.handleGrokExchange(' code ') })
      expect(mocks.create.mock.calls.at(-1)![0]).toMatchObject({
        platform: 'grok',
        type: 'oauth',
        name: 'Grok',
        credentials: { access_token: 'grok-access', model_mapping: { g1: 'g2' } },
      })

      await act(async () => {
        state.update({ tempUnschedEnabled: true })
        state.update({ tempUnschedRules: [] })
        exchangeSpy.mockResolvedValueOnce({ access_token: 'grok-access' })
        await state.handleGrokExchange('code')
      })
      expect(state.grokOAuth.loading).toBe(false)
      await act(async () => { state.update({ tempUnschedEnabled: false })})

      await act(async () => { state.oauthFlowRef.current = { authCode: '', oauthState: '' } as never })
      for (const platform of ['openai', 'gemini', 'antigravity', 'grok', 'anthropic']) {
        await act(async () => {
          state.updateForm({ platform: platform })
          await state.handleExchangeCode()
          await Promise.resolve()
        })
        await settle()
      }

      await act(async () => { state.updateForm({ platform: 'anthropic' }); await Promise.resolve() })
      await settle()
      await act(async () => {
        await state.handleAnthropicExchange('   ')
        state.oauth.setSessionId('')
        await state.handleAnthropicExchange('code')
      })
      expect(mocks.exchangeCode).not.toHaveBeenCalled()

      await act(async () => {
        state.oauth.setSessionId('anthropic-session')
        state.updateForm({ proxy_id: 3 })
        state.update({ addMethod: 'setup-token' })
        await Promise.resolve()
      })
      await settle()
      await act(async () => {
        state.update({ windowCostEnabled: true })
        state.update({ windowCostLimit: 5 })
        state.update({ windowCostStickyReserve: null })
        state.update({ sessionLimitEnabled: true })
        state.update({ maxSessions: 2 })
        state.update({ sessionIdleTimeout: null })
        state.update({ rpmLimitEnabled: true })
        state.update({ baseRpm: null })
        state.update({ rpmStrategy: 'tiered' })
        state.update({ rpmStickyBuffer: null })
        state.update({ userMsgQueueMode: 'throttle' })
        state.update({ tlsFingerprintEnabled: true })
        state.update({ tlsFingerprintProfileId: 'profile-1' as any })
        state.update({ codexCLITaskOnlyEnabled: true })
        state.update({ sessionIdMaskingEnabled: true })
        state.update({ cacheTTLOverrideEnabled: true })
        state.update({ cacheTTLOverrideTarget: '1h' })
        state.update({ customBaseUrlEnabled: true })
        state.update({ customBaseUrl: 'https://relay.example.test' })
        state.update({ interceptWarmupRequests: true })
        mocks.exchangeCode.mockResolvedValueOnce({ access_token: 'anthropic-token' })
        await state.handleAnthropicExchange(' code ')
      })
      expect(mocks.exchangeCode).toHaveBeenCalledWith('/admin/accounts/exchange-setup-token-code', {
        session_id: 'anthropic-session',
        code: 'code',
        proxy_id: 3,
      })
      expect(mocks.create.mock.calls.at(-1)![0].extra).toMatchObject({
        window_cost_limit: 5,
        window_cost_sticky_reserve: 10,
        max_sessions: 2,
        session_idle_timeout_minutes: 5,
        base_rpm: 15,
        rpm_strategy: 'tiered',
        user_msg_queue_mode: 'throttle',
        enable_tls_fingerprint: true,
        tls_fingerprint_profile_id: 'profile-1',
        codex_cli_task_only: true,
        session_id_masking_enabled: true,
        cache_ttl_override_enabled: true,
        cache_ttl_override_target: '1h',
        custom_base_url_enabled: true,
        custom_base_url: 'https://relay.example.test',
      })

      await act(async () => {
        state.update({ addMethod: 'oauth' })
        state.updateForm({ proxy_id: null })
        state.update({ windowCostEnabled: true })
        state.update({ windowCostLimit: null })
        state.update({ sessionLimitEnabled: true })
        state.update({ maxSessions: null })
        state.update({ rpmLimitEnabled: false })
        state.update({ baseRpm: 25 })
        state.update({ rpmStrategy: 'sticky_exempt' })
        state.update({ rpmStickyBuffer: 3 })
        state.update({ cacheTTLOverrideEnabled: false })
        state.update({ customBaseUrlEnabled: true })
        state.update({ customBaseUrl: '' })
        state.update({ tlsFingerprintEnabled: false })
        state.update({ tlsFingerprintProfileId: null })
        mocks.exchangeCode.mockResolvedValueOnce({ access_token: 'anthropic-token-2' })
        await state.handleAnthropicExchange('code-two')
      })
      expect(mocks.exchangeCode).toHaveBeenLastCalledWith('/admin/accounts/exchange-code', {
        session_id: 'anthropic-session',
        code: 'code-two',
      })
      const secondExtra = mocks.create.mock.calls.at(-1)![0].extra
      expect(secondExtra).not.toHaveProperty('window_cost_limit')
      expect(secondExtra).not.toHaveProperty('max_sessions')
      expect(secondExtra).not.toHaveProperty('base_rpm')

      mocks.exchangeCode.mockRejectedValueOnce({ response: { data: { detail: 'anthropic denied' } } })
      await act(async () => { await state.handleAnthropicExchange('bad-code') })
      expect(state.oauth.error).toBe('anthropic denied')
      mocks.exchangeCode.mockRejectedValueOnce({})
      await act(async () => { await state.handleAnthropicExchange('bad-code-2') })
      expect(state.oauth.error).toBe('admin.accounts.oauth.authFailed')

      await act(async () => { state.updateForm({ platform: 'openai' }); await Promise.resolve() })
      await settle()
      await act(async () => {
        state.openaiOAuth.setSessionId('openai-session')
        state.openaiOAuth.setOauthState('openai-state')
      })
      const openaiExchange = vi.spyOn(state.openaiOAuth, 'exchangeAuthCode')
      spies.push(openaiExchange)
      spies.push(vi.spyOn(state.openaiOAuth, 'buildCredentials').mockReturnValue({ access_token: 'oa' }))
      spies.push(vi.spyOn(state.openaiOAuth, 'buildExtraInfo').mockReturnValue({}))
      mocks.create.mockRejectedValueOnce({ response: { data: { detail: 'create failed' } } })
      openaiExchange.mockResolvedValueOnce({ access_token: 'oa', email: 'oa@example.test' })
      await act(async () => { await state.handleOpenAIExchange('code') })
      expect(state.openaiOAuth.error).toBe('create failed')
      expect(mocks.error).toHaveBeenLastCalledWith('create failed')
      mocks.create.mockRejectedValueOnce({})
      openaiExchange.mockResolvedValueOnce({ access_token: 'oa' })
      await act(async () => { await state.handleOpenAIExchange('code') })
      expect(state.openaiOAuth.error).toBe('admin.accounts.oauth.authFailed')

      await act(async () => {
        state.update({ tempUnschedEnabled: true })
        state.update({ tempUnschedRules: [] })
        openaiExchange.mockResolvedValueOnce({ access_token: 'oa' })
        await state.handleOpenAIExchange('code')
      })
      await act(async () => { state.update({ tempUnschedEnabled: false })})

      await act(async () => {
        state.updateForm({ platform: 'anthropic' })
        state.update({ modelRestrictionMode: 'mapping' })
        state.update({ modelMappings: [{ from: 'm1', to: 'm2' }] })
        await Promise.resolve()
      })
      await settle()
      const createCountBefore = mocks.create.mock.calls.length
      openaiExchange.mockResolvedValueOnce({ access_token: 'oa' })
      await act(async () => { await state.handleOpenAIExchange('code') })
      expect(mocks.create.mock.calls.length).toBe(createCountBefore)
      expect(mocks.created).toHaveBeenCalled()
    } finally {
      for (const spy of spies) spy.mockRestore()
      view.unmount()
    }
  }, 60000)
})

describe('CreateAccountModal remaining template control interactions', () => {
  const setup = () => mocks.setups.filter(state => typeof state.handleCookieAuth === 'function').at(-1)!
  const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }

  it('clicks remaining Gemini, Antigravity, mapping, error-code, and temp-rule controls', async () => {
    const view = mountModal()
    const state = setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    try {
      await settle()

      await act(async () => { state.updateForm({ platform: 'gemini' }); await Promise.resolve() })
      await settle()
      await act(async () => { state.update({ accountCategory: 'oauth-based' }); await Promise.resolve() })
      await settle()
      await clickText('Google One')
      await clickText('GCP Code Assist')
      await clickText('admin.accounts.gemini.oauthType.showAdvanced')
      await clickText('admin.accounts.gemini.oauthType.hideAdvanced')
      for (const select of Array.from(document.querySelectorAll<HTMLSelectElement>('form#create-account-form select'))) {
        const options = Array.from(select.options).filter((option) => !option.disabled)
        if (options.length > 1) await changeElement(select, options[options.length - 1].value)
      }
      await clickText('admin.accounts.gemini.helpButton')
      await clickText('common.close')

      await act(async () => { state.update({ accountCategory: 'service_account' }); await Promise.resolve() })
      await settle()
      const apikeyRadio = document.querySelector<HTMLElement>('[data-testid="vertex-auth-mode-apikey"]')
      if (apikeyRadio) await clickElement(apikeyRadio)
      await settle()
      const vertexProject = document.querySelector<HTMLInputElement>('[data-testid="vertex-api-key-project-id-input"]')
      if (vertexProject) await changeElement(vertexProject, 'vertex-project')
      await settle()
      const vertexSelect = Array.from(document.querySelectorAll<HTMLSelectElement>('form#create-account-form select')).find((select) => Array.from(select.options).some((option) => String(option.value).includes('us-central1')))
      if (vertexSelect) {
        const choice = Array.from(vertexSelect.options).find((option) => option.value === 'us-central1') ?? vertexSelect.options[1]
        if (choice) await changeElement(vertexSelect, choice.value)
      }
      const uploadButton = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.includes('admin.accounts.vertexSaJsonSelectBtn'))
      if (uploadButton) await clickElement(uploadButton)
      const dropZone = Array.from(document.querySelectorAll('form#create-account-form div')).find((div) => div.classList.contains('rounded-lg') && div.classList.contains('border-dashed'))
      if (dropZone) {
        fireEvent.dragEnter(dropZone)
        fireEvent.dragOver(dropZone)
        fireEvent.dragLeave(dropZone)
        fireEvent.drop(dropZone)
      }
      const serviceAccountRadio = document.querySelector<HTMLInputElement>('form#create-account-form input[type="radio"][value="service_account"]')
      if (serviceAccountRadio) await clickElement(serviceAccountRadio)
      await settle()

      await act(async () => { state.updateForm({ platform: 'antigravity' }); await Promise.resolve() })
      await settle()
      await clickText('admin.accounts.types.antigravityOauth')
      await clickText('admin.accounts.types.antigravityApikey')
      await act(async () => { state.update({ antigravityModelMappings: [{ from: 'a*', to: 'b' }, { from: 'c*', to: 'd*' }] }); await Promise.resolve() })
      await settle()
      const antigravityMappingButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).filter((button) => button.classList.contains('rounded-lg') && button.classList.contains('text-red-500'))
      if (antigravityMappingButtons[0]) await clickElement(antigravityMappingButtons[0])
      const antigravityPresetButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).filter((button) => (button.textContent || '').trim().startsWith('+'))
      for (const button of antigravityPresetButtons.slice(0, 2)) await clickElement(button)

      await act(async () => { state.updateForm({ platform: 'openai' }); await Promise.resolve() })
      await settle()
      await act(async () => { state.update({ accountCategory: 'apikey' }); await Promise.resolve() })
      await settle()
      await clickText('admin.accounts.modelMapping')
      await clickText('admin.accounts.addMapping')
      await act(async () => { state.update({ modelMappings: [{ from: 'm1', to: 'm2' }] }); await Promise.resolve() })
      await settle()
      await clickText('admin.accounts.modelWhitelist')
      await clickText('admin.accounts.modelMapping')
      const removeMapping = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.classList.contains('rounded-lg') && button.classList.contains('text-red-500'))
      if (removeMapping) await clickElement(removeMapping)
      const presetAdds = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).filter((button) => (button.textContent || '').trim().startsWith('+'))
      for (const button of presetAdds.slice(0, 2)) await clickElement(button)

      await act(async () => { state.update({ customErrorCodesEnabled: true })})
      await settle()
      const errorCodeButton = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent?.includes('429'))
      if (errorCodeButton) await clickElement(errorCodeButton)
      await settle()
      const selectedCodeRemove = Array.from(document.querySelectorAll('span')).find((span) => (span.textContent || '').trim().startsWith('429') && span.querySelector('button'))
      if (selectedCodeRemove) await clickElement(selectedCodeRemove.querySelector('button')!)
      const customCodeInput = Array.from(document.querySelectorAll<HTMLInputElement>('input')).find((input) => input.getAttribute('placeholder') === 'admin.accounts.enterErrorCode')
      if (customCodeInput) {
        await changeElement(customCodeInput, '418')
        const addCode = customCodeInput.parentElement?.querySelector('button')
        if (addCode) await clickElement(addCode)
      }
      await settle()

      await act(async () => { state.update({ tempUnschedEnabled: true })})
      await settle()
      await clickText('admin.accounts.tempUnschedulable.addRule')
      await settle()
      for (const id of ['temp-unsched-scope-account', 'temp-unsched-scope-model']) {
        const scopeButton = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
        if (scopeButton) await clickElement(scopeButton)
      }
      const tempPresets = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).filter((button) => (button.textContent || '').trim().startsWith('+'))
      for (const button of tempPresets.slice(0, 2)) await clickElement(button)
      await settle()
      const tempRuleActions = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).filter((button) => button.classList.contains('p-1') && !button.disabled)
      for (const button of tempRuleActions.slice(0, 3)) await clickElement(button)
      await settle()

      await act(async () => { state.updateForm({ platform: 'anthropic' }); await Promise.resolve() })
      await settle()
      await act(async () => { state.update({ accountCategory: 'bedrock' }); await Promise.resolve() })
      await settle()
      const bedrockPresets = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).filter((button) => (button.textContent || '').trim().startsWith('+'))
      for (const button of bedrockPresets.slice(0, 2)) await clickElement(button)
      const bedrockMappingRemove = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.classList.contains('rounded-lg') && button.classList.contains('text-red-500'))
      if (bedrockMappingRemove) await clickElement(bedrockMappingRemove)
      expect(mocks.create).not.toHaveBeenCalled()
    } finally {
      confirm.mockRestore()
      view.unmount()
    }
  }, 60000)
})
