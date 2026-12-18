import { defineComponent, nextTick, ref } from 'vue'
import DateTimePicker from '@/components/common/DateTimePicker.vue'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BUILTIN_PLATFORM_CATALOG,
  resetPlatformCatalog,
  setPlatformCatalog,
} from '@/constants/platformCatalog'

const {
  createAccountMock,
  syncUpstreamModelsMock,
  showWarningMock,
  importCodexSessionMock,
  createOpenAICodexPATMock,
  authIsSimpleMode,
  cnOAuthRequestMock,
  cnOAuthModelsMock,
  previewModelsMock,
  codexRuntimeMock,
  refreshOpenAITokenMock,
  startOpenAIDeviceCodeMock,
  pollOpenAIDeviceCodeMock,
  checkMixedChannelRiskMock,
  exchangeCodeMock,
  generateAuthUrlMock,
  showErrorMock,
  showSuccessMock,
  webSearchConfigMock,
  tlsProfilesMock,
  antigravityMappingMock,
  grokCreateFromSSOMock,
  grokExchangeCodeMock,
  geminiGetCapabilitiesMock,
  geminiExchangeCodeMock,
  antigravityExchangeCodeMock,
  antigravityRefreshTokenMock,
} = vi.hoisted(() => ({
  createAccountMock: vi.fn(),
  syncUpstreamModelsMock: vi.fn(),
  showWarningMock: vi.fn(),
  importCodexSessionMock: vi.fn(),
  createOpenAICodexPATMock: vi.fn(),
  authIsSimpleMode: { value: true },
  cnOAuthRequestMock: vi.fn(),
  cnOAuthModelsMock: vi.fn(),
  previewModelsMock: vi.fn(),
  codexRuntimeMock: vi.fn(),
  refreshOpenAITokenMock: vi.fn(),
  startOpenAIDeviceCodeMock: vi.fn(),
  pollOpenAIDeviceCodeMock: vi.fn(),
  checkMixedChannelRiskMock: vi.fn().mockResolvedValue({ has_risk: false }),
  exchangeCodeMock: vi.fn(),
  generateAuthUrlMock: vi.fn(),
  showErrorMock: vi.fn(),
  showSuccessMock: vi.fn(),
  webSearchConfigMock: vi.fn().mockResolvedValue({ enabled: false, providers: [] }),
  tlsProfilesMock: vi.fn().mockResolvedValue([]),
  antigravityMappingMock: vi.fn().mockResolvedValue({}),
  grokCreateFromSSOMock: vi.fn(),
  grokExchangeCodeMock: vi.fn(),
  geminiGetCapabilitiesMock: vi.fn().mockResolvedValue(null),
  geminiExchangeCodeMock: vi.fn(),
  antigravityExchangeCodeMock: vi.fn(),
  antigravityRefreshTokenMock: vi.fn(),
}))

vi.mock('@/components/account/OutboundIdentityEditor.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/api/admin/codexCliRuntime', () => ({ getCodexCLIRuntime: codexRuntimeMock }))

vi.mock('@/stores/app', () => ({
  useAppStore: () => ({
    showError: showErrorMock,
    showSuccess: showSuccessMock,
    showWarning: showWarningMock,
    showInfo: vi.fn(),
  }),
}))

vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({
    get isSimpleMode() {
      return authIsSimpleMode.value
    },
  }),
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    accounts: {
      create: createAccountMock,
      syncUpstreamModels: syncUpstreamModelsMock,
      checkMixedChannelRisk: checkMixedChannelRiskMock,
      exchangeCode: exchangeCodeMock,
      generateAuthUrl: generateAuthUrlMock,
      importCodexSession: importCodexSessionMock,
      createOpenAICodexPAT: createOpenAICodexPATMock,
      refreshOpenAIToken: refreshOpenAITokenMock,
      startOpenAIDeviceCode: startOpenAIDeviceCodeMock,
      pollOpenAIDeviceCode: pollOpenAIDeviceCodeMock,
    },
    settings: {
      getWebSearchEmulationConfig: webSearchConfigMock,
      getSettings: vi.fn().mockResolvedValue({}),
    },
    tlsFingerprintProfiles: {
      list: tlsProfilesMock,
    },
    grok: {
      createFromSSO: grokCreateFromSSOMock,
      exchangeCode: grokExchangeCodeMock,
    },
    gemini: {
      getCapabilities: geminiGetCapabilitiesMock,
      exchangeCode: geminiExchangeCodeMock,
    },
    antigravity: {
      exchangeCode: antigravityExchangeCodeMock,
      refreshAntigravityToken: antigravityRefreshTokenMock,
    },
  },
}))

vi.mock('@/api/admin/accounts', () => ({
  getAntigravityDefaultModelMapping: antigravityMappingMock,
  accountsAPI: { syncUpstreamModelsPreview: previewModelsMock },
}))
vi.mock('@/api/admin/cnOAuth', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/api/admin/cnOAuth')>(),
  cnOAuthRequest: cnOAuthRequestMock,
  cnOAuthModels: cnOAuthModelsMock,
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key }),
  }
})

import CreateAccountModal from '../CreateAccountModal.vue'

const systemDate = Date

const BaseDialogStub = defineComponent({
  name: 'BaseDialog',
  props: { show: { type: Boolean, default: false } },
  template: '<div v-if="show"><slot /><slot name="footer" /></div>',
})

const OAuthAuthorizationFlowStub = defineComponent({
  name: 'OAuthAuthorizationFlow',
  props: {
    showManualOption: Boolean,
    showCodexSessionImportOption: Boolean,
    showAgentIdentityOption: Boolean,
    showCodexPatOption: Boolean,
    initialInputMethod: String,
  },
  setup: (_props: unknown, { expose }: { expose: (methods: Record<string, unknown>) => void }) => {
    const inputMethod = ref('manual')
    expose({
      reset: () => undefined,
      get inputMethod() { return inputMethod.value },
      set inputMethod(value: string) { inputMethod.value = value },
    })
    return { inputMethod }
  },
  emits: ['import-codex-session', 'import-codex-pat', 'start-device-code', 'validate-refresh-token', 'validate-mobile-refresh-token'],
  template: `
    <div>
      <button data-testid="import-codex-session" @click="$emit('import-codex-session', 'session-json')">session</button>
      <button data-testid="import-codex-pat" @click="$emit('import-codex-pat', 'pat-token')">pat</button>
    </div>
  `,
})

const SelectStub = defineComponent({
  name: 'SelectStub',
  inheritAttrs: false,
  props: {
    modelValue: { type: [String, Number, Boolean, null], default: '' },
    options: { type: Array, default: () => [] },
  },
  emits: ['update:modelValue'],
  template: `
    <select
      v-bind="$attrs"
      :value="modelValue"
      @change="$emit('update:modelValue', $event.target.value)"
    >
      <option v-for="option in options" :key="option.value" :value="option.value">
        {{ option.label }}
      </option>
    </select>
  `,
})

const GroupSelectorStub = defineComponent({
  name: 'GroupSelector',
  props: {
    modelValue: {
      type: Array,
      default: () => [],
    },
  },
  emits: ['update:modelValue'],
  template: `
    <button
      type="button"
      data-testid="select-pricing-groups"
      @click="$emit('update:modelValue', [1, 2])"
    >
      groups
    </button>
  `,
})

const ModelWhitelistSelectorStub = defineComponent({
  name: 'ModelWhitelistSelector',
  props: {
    modelValue: {
      type: Array,
      default: () => [],
    },
    platform: String,
    syncCredentials: Object,
  },
  emits: ['update:modelValue', 'upstream-synced'],
  template: `<button
    type="button"
    data-testid="model-whitelist-selector"
    @click="$emit('update:modelValue', ['public-glm']); $emit('upstream-synced')"
  >models</button>`,
})

function mountModal(groups: any[] = [], realModelSelector = false) {
  return mount(CreateAccountModal, {
    props: { show: true, proxies: [], groups },
    global: {
      stubs: {
        BaseDialog: BaseDialogStub,
        OAuthAuthorizationFlow: OAuthAuthorizationFlowStub,
        ConfirmDialog: true,
        Select: SelectStub,
        Icon: true,
        PlatformIcon: true,
        ProxySelector: true,
        ProxyAdBanner: true,
        GroupSelector: GroupSelectorStub,
        ModelWhitelistSelector: realModelSelector ? false : ModelWhitelistSelectorStub,
        QuotaLimitCard: true,
      },
    },
  })
}

async function selectButtonByText(wrapper: ReturnType<typeof mountModal>, text: string) {
  const button = wrapper.findAll('button').find((candidate) => candidate.text().includes(text))
  expect(button).toBeDefined()
  await button?.trigger('click')
}

async function submitApiKeyAccount(
  platform: 'openai' | 'anthropic',
  enableLongContextBilling = false,
) {
  const wrapper = mountModal()
  await selectButtonByText(wrapper, platform === 'openai' ? 'OpenAI' : 'admin.accounts.claudeConsole')
  if (platform === 'openai') {
    await selectButtonByText(wrapper, 'API Key')
  }
  await wrapper.get('form#create-account-form input[type="text"]').setValue(`${platform} account`)
  await wrapper.get('form#create-account-form input[type="password"]').setValue('test-api-key')
  if (enableLongContextBilling) {
    await wrapper.get('[data-testid="openai-long-context-billing-toggle"]').trigger('click')
  }
  await wrapper.get('form#create-account-form').trigger('submit.prevent')
  await flushPromises()
  return wrapper
}

async function openCodexImportStep(toggleClicks = 0) {
  const wrapper = mountModal()
  await selectButtonByText(wrapper, 'OpenAI')
  for (let click = 0; click < toggleClicks; click += 1) {
    await wrapper.get('[data-testid="openai-long-context-billing-toggle"]').trigger('click')
  }
  await wrapper.get('form#create-account-form input[type="text"]').setValue('Codex import')
  await wrapper.get('form#create-account-form').trigger('submit.prevent')
  return wrapper
}

describe('CreateAccountModal OpenAI long-context billing', () => {
  beforeEach(() => {
    // VM clock corrections can make Vue discard events older than their listeners.
    // Keep Date stable while leaving promise and polling timers real.
    vi.useFakeTimers({ toFake: ['Date'] })
    authIsSimpleMode.value = true
    createAccountMock.mockReset().mockResolvedValue({ id: 42, platform: 'openai', type: 'apikey' })
    syncUpstreamModelsMock.mockReset().mockResolvedValue({ models: [], metadata: {} })
    showWarningMock.mockReset()
    importCodexSessionMock.mockReset().mockResolvedValue({
      created: 1,
      updated: 0,
      skipped: 0,
      failed: 0,
      errors: [],
      warnings: [],
    })
    createOpenAICodexPATMock.mockReset().mockResolvedValue({})
    cnOAuthRequestMock.mockReset()
    cnOAuthModelsMock.mockReset()
    previewModelsMock.mockReset()
    codexRuntimeMock.mockReset().mockResolvedValue({ execution_available: true, bridge_enabled: true, default_config_toml: 'sandbox_mode = "danger-full-access"\napproval_policy = "never"\ncli_auth_credentials_store = "file"\n' })
    refreshOpenAITokenMock.mockReset()
    startOpenAIDeviceCodeMock.mockReset()
    pollOpenAIDeviceCodeMock.mockReset()
  })

  afterEach(() => vi.useRealTimers())

  it('selects an API-key account when the VM wall clock moves backwards', async () => {
    const wrapper = mountModal()
    const systemNow = systemDate.now()
    const wallClock = vi.spyOn(systemDate, 'now').mockReturnValue(systemNow - 1000)
    try {
      await selectButtonByText(wrapper, 'OpenAI')
      await selectButtonByText(wrapper, 'API Key')
      await wrapper.get('form#create-account-form input[type="text"]').setValue('clock correction')
      await wrapper.get('form#create-account-form input[type="password"]').setValue('synthetic-key')
      await wrapper.get('form#create-account-form').trigger('submit.prevent')
      await flushPromises()

      expect(createAccountMock).toHaveBeenCalledOnce()
      expect(createAccountMock.mock.calls[0]?.[0]?.platform).toBe('openai')
      expect(createAccountMock.mock.calls[0]?.[0]?.type).toBe('apikey')
    } finally {
      wallClock.mockRestore()
      wrapper.unmount()
    }
  })

  it('can create a passthrough account with model filtering enabled', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await selectButtonByText(wrapper, 'API Key')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('filtered passthrough')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('synthetic-key')
    await wrapper.get('[data-testid="create-openai-passthrough-toggle"]').trigger('click')
    await wrapper.get('[data-testid="create-openai-passthrough-model-filter"]').setValue(true)
    wrapper.getComponent(ModelWhitelistSelectorStub).vm.$emit('update:modelValue', ['qwen3.8-max'])
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    const payload = createAccountMock.mock.calls[0]?.[0]
    expect(payload.extra.openai_passthrough).toBe(true)
    expect(payload.extra.openai_passthrough_model_filter).toBe(true)
    expect(payload.credentials.model_mapping).toEqual({ 'qwen3.8-max': 'qwen3.8-max' })
    wrapper.unmount()
  })

  it('sets month and year expiry presets without submitting the account form', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-01-31T12:34:00'))
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await selectButtonByText(wrapper, 'API Key')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('expiry account')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('test-api-key')
    const input = wrapper.get<HTMLInputElement>('input[type="datetime-local"]')

    for (const [label, expected] of [
      ['payment.oneMonth', '2026-02-28T12:34'],
      ['payment.oneYear', '2027-01-31T12:34'],
    ]) {
      const button = wrapper.findAll('button').find((candidate) => candidate.text() === label)!
      expect(button.attributes('type')).toBe('button')
      await button.trigger('click')
      expect(input.element.value).toBe(expected)
      expect(createAccountMock).not.toHaveBeenCalled()
    }

    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(createAccountMock.mock.calls[0]?.[0]?.expires_at).toBe(new Date('2027-01-31T12:34:00').getTime() / 1000)
    wrapper.unmount()
  })

  it('allows a manually entered expiry to override a preset before account creation', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await selectButtonByText(wrapper, 'API Key')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('custom expiry account')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('test-api-key')
    await selectButtonByText(wrapper, 'payment.oneMonth')
    await wrapper.getComponent(DateTimePicker).setValue('2030-04-15T09:20')

    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(createAccountMock.mock.calls[0]?.[0]?.expires_at).toBe(new Date('2030-04-15T09:20:00').getTime() / 1000)
    wrapper.unmount()
  })

  it('hides only the redundant account toggle when every selected group enables tier pricing', async () => {
    authIsSimpleMode.value = false
    const wrapper = mountModal([
      { id: 1, long_context_pricing_enabled: true },
      { id: 2, long_context_pricing_enabled: true },
    ])

    await selectButtonByText(wrapper, 'OpenAI')
    await wrapper.get('[data-testid="select-pricing-groups"]').trigger('click')

    expect(wrapper.find('[data-testid="openai-long-context-billing-toggle"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="create-openai-ws-mode"]').exists()).toBe(true)
  })

  it('keeps the account toggle when any selected group disables tier pricing', async () => {
    authIsSimpleMode.value = false
    const wrapper = mountModal([
      { id: 1, long_context_pricing_enabled: true },
      { id: 2, long_context_pricing_enabled: false },
    ])

    await selectButtonByText(wrapper, 'OpenAI')
    await wrapper.get('[data-testid="select-pricing-groups"]').trigger('click')

    expect(wrapper.find('[data-testid="openai-long-context-billing-toggle"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="create-openai-ws-mode"]').exists()).toBe(true)
  })

  it('sends false explicitly for normal OpenAI account creation by default', async () => {
    await submitApiKeyAccount('openai')

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    expect(createAccountMock.mock.calls[0]?.[0]?.extra?.openai_long_context_billing_enabled).toBe(false)
    expect(createAccountMock.mock.calls[0]?.[0]?.extra?.codex_fingerprint_mode).toBeUndefined()
  })

  it('omits the upstream request id header from extra when left empty', async () => {
    await submitApiKeyAccount('openai')

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    expect(createAccountMock.mock.calls[0]?.[0]?.extra).not.toHaveProperty('upstream_request_id_header')
  })

  it('sends the trimmed upstream request id header in extra when filled', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await selectButtonByText(wrapper, 'API Key')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('openai account')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('test-api-key')
    await wrapper.get('[data-testid="upstream-request-id-header"]').setValue('  X-Oneapi-Request-Id  ')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    expect(createAccountMock.mock.calls[0]?.[0]?.extra?.upstream_request_id_header).toBe('X-Oneapi-Request-Id')
  })

  it('omits images_url_to_b64_json from extra by default', async () => {
    await submitApiKeyAccount('openai')

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    expect(createAccountMock.mock.calls[0]?.[0]?.extra).not.toHaveProperty('images_url_to_b64_json')
  })

  it('sends images_url_to_b64_json in extra when the toggle is enabled', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await selectButtonByText(wrapper, 'API Key')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('openai account')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('test-api-key')
    await wrapper.get('[data-testid="openai-images-url-to-b64-json-toggle"]').trigger('click')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    expect(createAccountMock.mock.calls[0]?.[0]?.extra?.images_url_to_b64_json).toBe(true)
  })

  it('omits image size tiers by default and sends restricted tiers when set', async () => {
    await submitApiKeyAccount('openai')
    expect(createAccountMock.mock.calls[0]?.[0]?.extra).not.toHaveProperty('openai_image_size_tiers')

    createAccountMock.mockClear()
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await selectButtonByText(wrapper, 'API Key')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('openai account')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('test-api-key')
    await wrapper.get('[data-testid="openai-image-size-tier-1K"]').setValue(false)
    await wrapper.get('[data-testid="openai-image-size-tier-2K"]').setValue(false)
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    expect(createAccountMock.mock.calls[0]?.[0]?.extra?.openai_image_size_tiers).toEqual(['4K'])
  })

  // An OpenAI account permits image routing by default. Turning it off must
  // persist an explicit false while hiding the inapplicable size controls.
  it('creates an OpenAI account with an explicit image routing opt-out', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await selectButtonByText(wrapper, 'API Key')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('text account')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('test-api-key')
    const toggle = wrapper.get('[data-testid="openai-image-generation-toggle"]')
    expect(toggle.attributes('aria-checked')).toBe('true')
    await toggle.trigger('click')
    expect(wrapper.find('[data-testid="openai-image-size-tier-1K"]').exists()).toBe(false)
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledOnce()
    expect(createAccountMock.mock.calls[0]?.[0]?.extra?.openai_image_generation_enabled).toBe(false)
  })

  it('persists upstream model metadata after creating an account from preview', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await selectButtonByText(wrapper, 'API Key')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('OpenCode account')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('test-api-key')
    await wrapper.get('[data-testid="model-whitelist-selector"]').trigger('click')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledOnce()
    expect(syncUpstreamModelsMock).toHaveBeenCalledWith(42)
  })

  it('includes the current concrete model mapping in preview credentials', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await selectButtonByText(wrapper, 'API Key')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('test-api-key')
    await wrapper.get('[data-testid="model-whitelist-selector"]').trigger('click')
    await flushPromises()

    expect(wrapper.getComponent(ModelWhitelistSelectorStub).props('syncCredentials')).toMatchObject({
      model_mapping: { 'public-glm': 'public-glm' }
    })
  })

  it('runs formal capability sync after creating an account with explicit mappings', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await selectButtonByText(wrapper, 'API Key')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('Mapped account')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('test-api-key')
    await selectButtonByText(wrapper, 'admin.accounts.modelMapping')
    await selectButtonByText(wrapper, 'admin.accounts.addMapping')
    await wrapper.get('input[placeholder="admin.accounts.requestModel"]').setValue('public-glm')
    await wrapper.get('input[placeholder="admin.accounts.actualModel"]').setValue('glm-5.3')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock.mock.calls[0]?.[0]?.credentials?.model_mapping).toEqual({
      'public-glm': 'glm-5.3'
    })
    expect(syncUpstreamModelsMock).toHaveBeenCalledWith(42)
  })

  it('warns when post-create capability metadata remains incomplete', async () => {
    syncUpstreamModelsMock.mockResolvedValue({
      models: ['x-preview-f-free'],
      warnings: [{ code: 'upstream_model_metadata_incomplete', message: 'metadata incomplete' }],
    })
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await selectButtonByText(wrapper, 'API Key')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('OpenCode account')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('test-api-key')
    await wrapper.get('[data-testid="model-whitelist-selector"]').trigger('click')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(showWarningMock).toHaveBeenCalledWith(
      'admin.accounts.syncUpstreamModelsMetadataIncomplete'
    )
  })

  // namespace 摊平是仅 OAuth 的兼容开关：API Key 走 chat completions 回退桥时由桥自行摊平
  it('shows the Codex namespace flatten toggle only for OpenAI OAuth accounts', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')

    expect(wrapper.find('[data-testid="create-openai-flatten-namespaces-toggle"]').exists()).toBe(
      true
    )

    await selectButtonByText(wrapper, 'API Key')
    expect(wrapper.find('[data-testid="create-openai-flatten-namespaces-toggle"]').exists()).toBe(
      false
    )
  })




  it('submits OpenCode Zen default protocol rules with adaptive endpoints', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenCode')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('oc')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-opencode-zen')

    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    expect(createAccountMock.mock.calls[0]?.[0]?.credentials).toMatchObject({
      account_mode: 'zen',
      api_protocol: 'adaptive',
      base_url: 'https://opencode.ai/zen/v1',
      api_base_urls: {
        chat_completions: 'https://opencode.ai/zen/v1',
        anthropic: 'https://opencode.ai/zen',
        responses: 'https://opencode.ai/zen/v1'
      },
      protocol_rules: [
        { pattern: 'grok-*', protocol: 'responses' },
        { pattern: 'gpt-*', protocol: 'responses' },
        { pattern: 'muse-spark-*', protocol: 'responses' },
        { pattern: 'claude-*', protocol: 'anthropic' },
        { pattern: 'qwen3.8-max', protocol: 'chat_completions' },
        { pattern: 'qwen*', protocol: 'anthropic' }
      ]
    })
  })

  it('submits OpenCode GO endpoints after switching account type', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenCode')
    await selectButtonByText(wrapper, 'admin.accounts.opencodeGo.accountMode.go')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('oc-go')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-opencode-go')

    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    expect(createAccountMock.mock.calls[0]?.[0]?.credentials).toMatchObject({
      account_mode: 'go',
      api_protocol: 'adaptive',
      base_url: 'https://opencode.ai/zen/go/v1',
      api_base_urls: {
        chat_completions: 'https://opencode.ai/zen/go/v1',
        anthropic: 'https://opencode.ai/zen/go',
        responses: 'https://opencode.ai/zen/go/v1'
      },
      protocol_rules: [
        { pattern: 'grok-*', protocol: 'responses' },
        { pattern: 'gpt-*', protocol: 'responses' },
        { pattern: 'muse-spark-*', protocol: 'responses' },
        { pattern: 'minimax-*', protocol: 'anthropic' },
        { pattern: 'qwen*', protocol: 'anthropic' }
      ]
    })
    const vm = wrapper.vm as any
    vm.openCodeAccountMode = 'zen'
    vm.apiProtocol = 'adaptive'
    vm.adaptiveBaseUrls.chat_completions = 'https://relay.example/zen/v1'
    vm.openCodeGoProtocolRules = [{ pattern: 'custom-*', protocol: 'chat_completions' }]
    await nextTick()
    vm.openCodeAccountMode = 'go'
    await nextTick()
    expect(vm.apiKeyBaseUrl).toBe('https://relay.example/zen/v1')
    expect(vm.openCodeGoProtocolRules).toEqual([{ pattern: 'custom-*', protocol: 'chat_completions' }])
    wrapper.unmount()
  })

  describe('providers using the generic form', () => {
    const serverOnlyProviders = {
      platforms: [
        ...BUILTIN_PLATFORM_CATALOG.platforms,
        {
          id: 'acme_router',
          display_name: 'Acme Router',
          gateway: 'openai',
          cn_provider: false,
          multi_protocol: {
            default_mode: 'standard',
            routing: 'by_model',
            modes: [
              {
                mode: 'standard',
                base_urls: {
                  chat_completions: 'https://api.acme-router.example/provider/v1',
                  anthropic: 'https://api.acme-router.example/provider',
                },
                protocol_rules: [{ pattern: 'claude-*', protocol: 'anthropic' }],
              },
              {
                mode: 'team',
                base_urls: {
                  chat_completions: 'https://team.acme-router.example/provider/v1',
                  anthropic: 'https://team.acme-router.example/provider',
                },
                protocol_rules: [{ pattern: 'sonnet-*', protocol: 'anthropic' }],
              },
            ],
          },
        },
        {
          id: 'acme_chat',
          display_name: 'Acme Chat',
          gateway: 'openai',
          cn_provider: false,
          multi_protocol: {
            default_mode: 'pass',
            routing: 'by_inbound',
            modes: [{ mode: 'pass', base_urls: { chat_completions: 'https://api.acme-chat.example/v1' } }],
          },
        },
      ],
      composite_precedence: [...BUILTIN_PLATFORM_CATALOG.composite_precedence, 'acme_router', 'acme_chat'],
    }

    beforeEach(() => {
      setPlatformCatalog(serverOnlyProviders)
    })

    afterEach(() => {
      resetPlatformCatalog()
    })

    it('creates a by-model provider account from its profile defaults', async () => {
      const wrapper = mountModal()
      await wrapper.get('[data-testid="platform-button-acme_router"]').trigger('click')
      await wrapper.get('form#create-account-form input[type="text"]').setValue('cc')
      await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-cc')

      await wrapper.get('form#create-account-form').trigger('submit.prevent')
      await flushPromises()

      expect(createAccountMock).toHaveBeenCalledTimes(1)
      const payload = createAccountMock.mock.calls[0]?.[0]
      expect(payload?.platform).toBe('acme_router')
      expect(payload?.type).toBe('apikey')
      expect(payload?.credentials).toMatchObject({
        api_key: 'sk-cc',
        account_mode: 'standard',
        api_protocol: 'adaptive',
        base_url: 'https://api.acme-router.example/provider/v1',
        api_base_urls: {
          chat_completions: 'https://api.acme-router.example/provider/v1',
          anthropic: 'https://api.acme-router.example/provider',
        },
        protocol_rules: [{ pattern: 'claude-*', protocol: 'anthropic' }],
      })
      // 该供应商没有原生 Responses 端点，不下发 responses 基址。
      expect(payload?.credentials?.api_base_urls).not.toHaveProperty('responses')
      // 没有内置模型列表时不预填白名单，新账号不限制模型。
      expect(payload?.credentials).not.toHaveProperty('model_mapping')
      const vm = wrapper.vm as any
      vm.selectTypeSafePlatform()
      expect(vm.form).toMatchObject({ platform: 'typesafe', type: 'apikey' })
      expect(vm.apiKeyBaseUrl).toBe('https://api.typesafe.ai')
      expect(vm.allowedModels).toEqual(['jev-latest'])
      vm.selectCNPlatform('deepseek')
      expect(vm.form).toMatchObject({ platform: 'deepseek', type: 'apikey' })
      expect(vm.accountMode).toBe('payg')
      expect(vm.apiProtocol).toBe('adaptive')
      expect(createAccountMock).toHaveBeenCalledTimes(1)
      wrapper.unmount()
    })

    it('switches endpoints and default rules with the provider mode', async () => {
      const wrapper = mountModal()
      await wrapper.get('[data-testid="platform-button-acme_router"]').trigger('click')
      await wrapper.get('[data-testid="generic-account-mode"]').findAll('button')[1].trigger('click')
      await wrapper.get('form#create-account-form input[type="text"]').setValue('cc-team')
      await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-cc')

      await wrapper.get('form#create-account-form').trigger('submit.prevent')
      await flushPromises()

      expect(createAccountMock.mock.calls[0]?.[0]?.credentials).toMatchObject({
        account_mode: 'team',
        base_url: 'https://team.acme-router.example/provider/v1',
        api_base_urls: {
          chat_completions: 'https://team.acme-router.example/provider/v1',
          anthropic: 'https://team.acme-router.example/provider',
        },
        protocol_rules: [{ pattern: 'sonnet-*', protocol: 'anthropic' }],
      })
    })

    it('creates a by-inbound provider account without protocol rules', async () => {
      const wrapper = mountModal()
      await wrapper.get('[data-testid="platform-button-acme_chat"]').trigger('click')
      // 单一接入模式时不显示模式选择。
      expect(wrapper.find('[data-testid="generic-account-mode"]').exists()).toBe(false)
      await wrapper.get('form#create-account-form input[type="text"]').setValue('acme-chat')
      await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-acme-chat')

      await wrapper.get('form#create-account-form').trigger('submit.prevent')
      await flushPromises()

      const credentials = createAccountMock.mock.calls[0]?.[0]?.credentials
      expect(credentials).toMatchObject({
        account_mode: 'pass',
        api_protocol: 'adaptive',
        base_url: 'https://api.acme-chat.example/v1',
        api_base_urls: { chat_completions: 'https://api.acme-chat.example/v1' },
      })
      expect(credentials).not.toHaveProperty('protocol_rules')
    })

    it('falls back to the Kimi default mode after a server-only provider', async () => {
      const wrapper = mountModal()
      await wrapper.get('[data-testid="platform-button-acme_router"]').trigger('click')
      await selectButtonByText(wrapper, 'Kimi')
      await wrapper.get('form#create-account-form input[type="text"]').setValue('kimi')
      await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-kimi')

      await wrapper.get('form#create-account-form').trigger('submit.prevent')
      await flushPromises()

      expect(createAccountMock.mock.calls[0]?.[0]?.credentials).toMatchObject({
        account_mode: 'payg',
        base_url: 'https://api.moonshot.cn/v1',
      })
      expect(createAccountMock.mock.calls[0]?.[0]?.credentials).not.toHaveProperty('protocol_rules')
    })
  })

  it('groups the aggregators on their own row below the CN providers', () => {
    const wrapper = mountModal()
    const labels = (testid: string) =>
      wrapper.get(`[data-testid="${testid}"]`).findAll('button').map(button => button.text().trim())
    expect(labels('platform-row-cn')).toEqual(['Kimi', 'Zhipu GLM', 'DeepSeek', 'MiniMax', 'StepFun'])
    expect(labels('platform-row-aggregators')).toEqual(['OpenCode', 'Command Code', 'Cline', 'Ollama'])
  })

  it('creates a Cline account without an account type and with only the Chat Completions endpoint', async () => {
    const wrapper = mountModal()
    await wrapper.get('[data-testid="platform-button-cline"]').trigger('click')
    // 积分与 ClinePass 共用同一个 Key，按模型计费，不需要选择账号类型。
    expect(wrapper.find('[data-testid="generic-account-mode"]').exists()).toBe(false)
    await wrapper.get('form#create-account-form input[type="text"]').setValue('cline')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-cline')

    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    const payload = createAccountMock.mock.calls[0]?.[0]
    expect(payload?.platform).toBe('cline')
    expect(payload?.credentials).toMatchObject({
      account_mode: 'payg',
      api_protocol: 'adaptive',
      base_url: 'https://api.cline.bot/api/v1',
      api_base_urls: { chat_completions: 'https://api.cline.bot/api/v1' },
    })
    expect(payload?.credentials).not.toHaveProperty('protocol_rules')
    expect(payload?.credentials?.api_base_urls).not.toHaveProperty('responses')
    expect(payload?.credentials?.api_base_urls).not.toHaveProperty('anthropic')
  })

  it('submits adaptive Kimi protocol endpoints', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'Kimi')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('Kimi adaptive')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-kimi')

    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    expect(createAccountMock.mock.calls[0]?.[0]?.credentials).toMatchObject({
      account_mode: 'payg',
      api_protocol: 'adaptive',
      base_url: 'https://api.moonshot.cn/v1',
      api_base_urls: {
        chat_completions: 'https://api.moonshot.cn/v1',
        anthropic: 'https://api.moonshot.cn/anthropic',
        responses: 'https://api.moonshot.cn/v1'
      }
    })
  })

  it('saves StepFun international Step Plan as Chat Completions after changing mode', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'StepFun')
    const presets = wrapper.findComponent({ name: 'CnBaseUrlPresets' })
    expect(presets.exists()).toBe(true)
    presets.vm.$emit('select', { mode: 'payg', protocol: 'chat_completions', url: 'https://api.stepfun.ai/v1' })
    await flushPromises()
    await selectButtonByText(wrapper, 'admin.accounts.cnProviders.accountMode.coding')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('Step Plan Intl')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('step-key')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(createAccountMock).toHaveBeenCalledTimes(1)
    expect(createAccountMock.mock.calls[0][0]).toMatchObject({
      platform: 'stepfun', type: 'apikey', credentials: {
        region: 'global', api_key: 'step-key', account_mode: 'coding',
        api_protocol: 'chat_completions', base_url: 'https://api.stepfun.ai/step_plan/v1'
      }
    })
    expect(createAccountMock.mock.calls[0][0].credentials.api_base_urls).toBeUndefined()
    wrapper.unmount()
  })

  it('submits adaptive Kimi Coding Plan Responses endpoint', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'Kimi')
    await selectButtonByText(wrapper, 'admin.accounts.cnProviders.accountMode.coding')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('Kimi coding')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-kimi-coding')

    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    expect(createAccountMock.mock.calls[0]?.[0]?.credentials).toMatchObject({
      account_mode: 'coding',
      api_protocol: 'adaptive',
      base_url: 'https://api.kimi.com/coding/v1',
      api_base_urls: {
        chat_completions: 'https://api.kimi.com/coding/v1',
        anthropic: 'https://api.kimi.com/coding',
        responses: 'https://api.kimi.com/coding/v1'
      }
    })
  })

  it('submits adaptive MiniMax protocol endpoints', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'MiniMax')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('MiniMax adaptive')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-minimax')

    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    expect(createAccountMock.mock.calls[0]?.[0]?.credentials).toMatchObject({
      account_mode: 'payg',
      api_protocol: 'adaptive',
      base_url: 'https://api.minimaxi.com/v1',
      api_base_urls: {
        chat_completions: 'https://api.minimaxi.com/v1',
        anthropic: 'https://api.minimaxi.com/anthropic',
        responses: 'https://api.minimaxi.com/v1'
      }
    })
  })

  it('uses the edited adaptive Chat endpoint when previewing upstream models', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'Kimi')
    await wrapper
      .get('[data-testid="cn-adaptive-base-url-chat_completions"]')
      .setValue('https://relay.example.com/v1')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-relay')

    expect(wrapper.getComponent(ModelWhitelistSelectorStub).props('syncCredentials')).toMatchObject({
      platform: 'kimi',
      type: 'apikey',
      base_url: 'https://relay.example.com/v1',
      api_key: 'sk-relay'
    })
  })

  it('exposes Agent Identity in the OpenAI authorization methods', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('OpenAI account')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')

    const flow = wrapper.getComponent(OAuthAuthorizationFlowStub)
    expect(flow.props('showManualOption')).toBe(true)
    expect(flow.props('showCodexSessionImportOption')).toBe(true)
    expect(flow.props('showAgentIdentityOption')).toBe(true)
    expect(flow.props('showCodexPatOption')).toBe(true)
    expect(flow.props('initialInputMethod')).toBe('manual')
  })

  it.each([
    ['camelCase', { authMode: 'agentIdentity', agentIdentity: { agentRuntimeId: 'runtime' } }],
    ['nested identity without auth_mode', { agent_identity: { agent_runtime_id: 'runtime' } }],
  ])('accepts backend-compatible %s Agent Identity imports', async (_name, content) => {
    const wrapper = await openCodexImportStep()
    const flow = wrapper.getComponent(OAuthAuthorizationFlowStub)
    flow.vm.inputMethod = 'agent_identity'

    flow.vm.$emit('import-codex-session', JSON.stringify(content))
    await flushPromises()

    expect(importCodexSessionMock).toHaveBeenCalledTimes(1)
  })

  it('sends true explicitly when OpenAI long-context billing is enabled', async () => {
    await submitApiKeyAccount('openai', true)

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    expect(createAccountMock.mock.calls[0]?.[0]?.extra?.openai_long_context_billing_enabled).toBe(true)
  })




  it('leaves Codex session import billing ownership to the backend', async () => {
    const wrapper = await openCodexImportStep()
    await wrapper.get('[data-testid="import-codex-session"]').trigger('click')
    await flushPromises()

    expect(importCodexSessionMock).toHaveBeenCalledTimes(1)
    expect(importCodexSessionMock.mock.calls[0]?.[0]?.extra?.openai_long_context_billing_enabled).toBeUndefined()
  })

  // Requirements: the new-account form exposes the same account-level CLI setting,
  // saves it in the account's first write, and never applies it to PAT/AgentIdentity.
  it.each(['off', 'unknown', 'failed'])('hides official CLI creation settings when global bridge is %s', async state => {
    if (state === 'off') codexRuntimeMock.mockResolvedValue({ execution_available: true, bridge_enabled: false })
    else if (state === 'unknown') codexRuntimeMock.mockResolvedValue({ execution_available: true })
    else codexRuntimeMock.mockRejectedValue(new Error('private-runtime-diagnostic'))
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await flushPromises()
    expect(wrapper.find('[data-testid="codex-cli-create-settings"]').exists()).toBe(false)
    expect(wrapper.html()).not.toContain('private-runtime-diagnostic')
    wrapper.unmount()
  })

  it('initializes and saves the official default config for a new OAuth account', async () => {
    const wrapper = await openCodexImportStep()
    await flushPromises()
    const expected = 'sandbox_mode = "danger-full-access"\napproval_policy = "never"\ncli_auth_credentials_store = "file"\n'
    expect(wrapper.get<HTMLTextAreaElement>('[data-testid="codex-cli-create-config"]').element.value).toBe(expected)
    await wrapper.get('[data-testid="codex-cli-create-mode"]').trigger('click')
    await wrapper.get('[data-testid="import-codex-session"]').trigger('click')
    await flushPromises()
    expect(importCodexSessionMock.mock.calls[0][0].credential_extras.codex_cli).toEqual({ enabled: true, config_toml: expected })
    wrapper.unmount()
  })

  it('preserves CLI settings across both OAuth steps and includes them in the import write', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await flushPromises()
    expect(wrapper.find('[data-testid="codex-cli-create-settings"]').exists()).toBe(true)
    const userAgentGroup = wrapper.get('[data-testid="create-openai-account-user-agent"]').element.parentElement!
    expect(userAgentGroup.nextElementSibling).toBe(wrapper.get('[data-testid="codex-cli-create-settings"]').element)
    expect(userAgentGroup.nextElementSibling?.nextElementSibling?.textContent).toContain('admin.accounts.openai.oauthSessionSharing')
    await wrapper.get('[data-testid="codex-cli-create-mode"]').trigger('click')
    await wrapper.get('[data-testid="codex-cli-create-config"]').setValue('sandbox_mode = "read-only"')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('CLI OAuth')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    expect(wrapper.get<HTMLTextAreaElement>('[data-testid="codex-cli-create-config"]').element.value).toBe('sandbox_mode = "read-only"')
    await wrapper.get('[data-testid="import-codex-session"]').trigger('click')
    await flushPromises()
    expect(importCodexSessionMock).toHaveBeenCalledOnce()
    expect(importCodexSessionMock.mock.calls[0][0].credential_extras.codex_cli).toEqual({ enabled: true, config_toml: 'sandbox_mode = "read-only"' })
    expect(createAccountMock).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it.each(['device', 'refresh', 'mobile-refresh'])('saves CLI settings in the first %s OAuth account write', async method => {
    startOpenAIDeviceCodeMock.mockResolvedValue({ session_id: 'device-session', user_code: 'code', verification_url: 'https://example.test/device', interval_seconds: 1 })
    pollOpenAIDeviceCodeMock.mockResolvedValue({ access_token: 'device-access', refresh_token: 'device-refresh', chatgpt_account_id: 'device-workspace' })
    refreshOpenAITokenMock
      .mockResolvedValueOnce({ access_token: 'access-one', refresh_token: 'refresh-one', chatgpt_account_id: 'workspace-one' })
      .mockResolvedValueOnce({ access_token: 'access-two', refresh_token: 'refresh-two', chatgpt_account_id: 'workspace-two' })
    const wrapper = await openCodexImportStep()
    await flushPromises()
    await wrapper.get('[data-testid="codex-cli-create-mode"]').trigger('click')
    await wrapper.get('[data-testid="codex-cli-create-config"]').setValue('sandbox_mode = "read-only"')
    const flow = wrapper.findComponent(OAuthAuthorizationFlowStub)
    if (method === 'device') flow.vm.$emit('start-device-code')
    else flow.vm.$emit(method === 'refresh' ? 'validate-refresh-token' : 'validate-mobile-refresh-token', 'refresh-one\nrefresh-two')
    await flushPromises()
    expect(createAccountMock).toHaveBeenCalledTimes(method === 'device' ? 1 : 2)
    for (const [payload] of createAccountMock.mock.calls) {
      expect(payload).toMatchObject({ platform: 'openai', type: 'oauth', credentials: { codex_cli: { enabled: true, config_toml: 'sandbox_mode = "read-only"' } } })
    }
    if (method !== 'device') {
      expect(createAccountMock.mock.calls[0][0].credentials.access_token).toBe('access-one')
      expect(createAccountMock.mock.calls[1][0].credentials.access_token).toBe('access-two')
      expect(createAccountMock.mock.calls[0][0].credentials.chatgpt_account_id).toBe('workspace-one')
      expect(createAccountMock.mock.calls[1][0].credentials.chatgpt_account_id).toBe('workspace-two')
    }
    expect(importCodexSessionMock).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('preserves existing CLI preferences when importing without editing its creation settings', async () => {
    const wrapper = await openCodexImportStep()
    await flushPromises()
    await wrapper.get('[data-testid="import-codex-session"]').trigger('click')
    await flushPromises()
    expect(importCodexSessionMock.mock.calls[0][0].credential_extras?.codex_cli).toBeUndefined()
    wrapper.unmount()
  })

  it('does not copy an enabled CLI draft into a PAT import', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await flushPromises()
    await wrapper.get('[data-testid="codex-cli-create-mode"]').trigger('click')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('PAT')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    const flow = wrapper.findComponent(OAuthAuthorizationFlowStub)
    flow.vm.inputMethod = 'codex_pat'
    await flushPromises()
    expect(wrapper.find('[data-testid="codex-cli-create-settings"]').exists()).toBe(false)
    await wrapper.get('[data-testid="import-codex-pat"]').trigger('click')
    await flushPromises()
    expect(createOpenAICodexPATMock.mock.calls[0][0].credential_extras?.codex_cli).toBeUndefined()
    wrapper.unmount()
  })

  it('does not copy an enabled CLI draft into an AgentIdentity import', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await flushPromises()
    await wrapper.get('[data-testid="codex-cli-create-mode"]').trigger('click')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('AgentIdentity')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    const flow = wrapper.findComponent(OAuthAuthorizationFlowStub)
    flow.vm.inputMethod = 'agent_identity'
    await flushPromises()
    expect(wrapper.find('[data-testid="codex-cli-create-settings"]').exists()).toBe(false)
    flow.vm.$emit('import-codex-session', JSON.stringify({ auth_mode: 'agentIdentity', agent_identity: { agent_runtime_id: 'runtime' } }))
    await flushPromises()
    expect(importCodexSessionMock.mock.calls[0][0].credential_extras?.codex_cli).toBeUndefined()
    wrapper.unmount()
  })

  it('creates an API-key account with its explicit CLI switch and server default in the first write', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await selectButtonByText(wrapper, 'API Key')
    await flushPromises()
    const expected = 'sandbox_mode = "danger-full-access"\napproval_policy = "never"\ncli_auth_credentials_store = "file"\n'
    expect(wrapper.get<HTMLTextAreaElement>('[data-testid="codex-cli-create-config"]').element.value).toBe(expected)
    const userAgentGroup = wrapper.get('[data-testid="create-openai-account-user-agent"]').element.parentElement!
    expect(userAgentGroup.nextElementSibling).toBe(wrapper.get('[data-testid="codex-cli-create-settings"]').element)
    await wrapper.get('[data-testid="codex-cli-create-mode"]').trigger('click')
    await wrapper.get('[data-tour="account-form-name"]').setValue('API key CLI')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('test-api-key')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(createAccountMock).toHaveBeenCalledTimes(1)
    expect(createAccountMock.mock.calls[0][0]).toMatchObject({ platform: 'openai', type: 'apikey', credentials: { api_key: 'test-api-key', codex_cli: { enabled: true, config_toml: expected } } })
    wrapper.unmount()
  })

  it.each(['off', 'pending', 'failed'])('omits hidden API-key CLI configuration while global status is %s', async state => {
    if (state === 'off') codexRuntimeMock.mockResolvedValue({ execution_available: true, bridge_enabled: false })
    else if (state === 'pending') codexRuntimeMock.mockReturnValue(new Promise(() => {}))
    else codexRuntimeMock.mockRejectedValue(new Error('private-runtime-error'))
    const wrapper = await submitApiKeyAccount('openai')
    expect(wrapper.find('[data-testid="codex-cli-create-settings"]').exists()).toBe(false)
    expect(createAccountMock.mock.calls[0][0].credentials.codex_cli).toBeUndefined()
    wrapper.unmount()
  })

  it('persists the explicit device fingerprint default for new Codex imports', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')

    const mode = wrapper.get<HTMLSelectElement>(
      '[data-testid="create-codex-fingerprint-mode-select"]'
    )
    expect(mode.element.value).toBe('device')

    await wrapper.get('form#create-account-form input[type="text"]').setValue('Codex import')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await wrapper.get('[data-testid="import-codex-session"]').trigger('click')
    await flushPromises()

    expect(importCodexSessionMock.mock.calls[0]?.[0]?.extra?.codex_fingerprint_mode).toBe(
      'device'
    )
  })

  it('persists explicit off for new Codex imports', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await wrapper
      .get('[data-testid="create-codex-fingerprint-mode-select"]')
      .setValue('off')

    await wrapper.get('form#create-account-form input[type="text"]').setValue('Codex import')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await wrapper.get('[data-testid="import-codex-session"]').trigger('click')
    await flushPromises()

    expect(importCodexSessionMock.mock.calls[0]?.[0]?.extra?.codex_fingerprint_mode).toBe('off')
  })

  it('leaves Codex PAT import billing ownership to the backend', async () => {
    const wrapper = await openCodexImportStep()
    await wrapper.get('[data-testid="import-codex-pat"]').trigger('click')
    await flushPromises()

    expect(createOpenAICodexPATMock).toHaveBeenCalledTimes(1)
    expect(createOpenAICodexPATMock.mock.calls[0]?.[0]?.extra?.openai_long_context_billing_enabled).toBeUndefined()
  })

  it('sends explicit true for Codex session import after the toggle is enabled', async () => {
    const wrapper = await openCodexImportStep(1)
    await wrapper.get('[data-testid="import-codex-session"]').trigger('click')
    await flushPromises()

    expect(importCodexSessionMock.mock.calls[0]?.[0]?.extra?.openai_long_context_billing_enabled).toBe(true)
  })

  it('sends explicit false for Codex session import after the toggle is changed back', async () => {
    const wrapper = await openCodexImportStep(2)
    await wrapper.get('[data-testid="import-codex-session"]').trigger('click')
    await flushPromises()

    expect(importCodexSessionMock.mock.calls[0]?.[0]?.extra?.openai_long_context_billing_enabled).toBe(false)
  })

  it('sends explicit true for Codex PAT import after the toggle is enabled', async () => {
    const wrapper = await openCodexImportStep(1)
    await wrapper.get('[data-testid="import-codex-pat"]').trigger('click')
    await flushPromises()

    expect(createOpenAICodexPATMock.mock.calls[0]?.[0]?.extra?.openai_long_context_billing_enabled).toBe(true)
  })

  it('sends explicit false for Codex PAT import after the toggle is changed back', async () => {
    const wrapper = await openCodexImportStep(2)
    await wrapper.get('[data-testid="import-codex-pat"]').trigger('click')
    await flushPromises()

    expect(createOpenAICodexPATMock.mock.calls[0]?.[0]?.extra?.openai_long_context_billing_enabled).toBe(false)
  })
})

describe('CreateAccountModal gemini explicit cache upstream switch', () => {
  beforeEach(() => {
    authIsSimpleMode.value = true
    createAccountMock.mockReset().mockResolvedValue({ id: 43, platform: 'gemini', type: 'apikey' })
    syncUpstreamModelsMock.mockReset().mockResolvedValue({ models: [], metadata: {} })
  })

  it('only offers the switch for a custom base url and sends it on create', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'Gemini')
    await selectButtonByText(wrapper, 'admin.accounts.gemini.accountType.apiKeyTitle')
    expect(wrapper.find('[data-testid="explicit-cache-upstream-section"]').exists()).toBe(false)

    const baseUrlInput = wrapper
      .findAll('form#create-account-form input[type="text"]')
      .find((input) => (input.element as HTMLInputElement).value === 'https://generativelanguage.googleapis.com')
    expect(baseUrlInput).toBeDefined()
    await baseUrlInput!.setValue('https://upstream.example.com')
    expect(wrapper.find('[data-testid="explicit-cache-upstream-section"]').exists()).toBe(true)

    await wrapper.get('[data-testid="explicit-cache-upstream-toggle"]').trigger('click')
    await wrapper.get('[data-testid="explicit-cache-upstream-max-ttl"]').setValue('1800')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('gemini upstream gateway')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-upstream')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    expect(createAccountMock.mock.calls[0]?.[0]?.credentials).toMatchObject({
      base_url: 'https://upstream.example.com',
      explicit_cache_upstream: true,
      explicit_cache_upstream_max_ttl_seconds: 1800
    })
  })

  it('only offers the AI Studio tier for the official base url', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'Gemini')
    await selectButtonByText(wrapper, 'admin.accounts.gemini.accountType.apiKeyTitle')
    expect(wrapper.find('[data-testid="gemini-oauth-tier"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="gemini-apikey-note"]').exists()).toBe(true)
    await wrapper.get('[data-testid="gemini-apikey-tier"]').setValue('aistudio_paid')

    const baseUrlInput = wrapper
      .findAll('form#create-account-form input[type="text"]')
      .find((input) => (input.element as HTMLInputElement).value === 'https://generativelanguage.googleapis.com')
    expect(baseUrlInput).toBeDefined()
    await baseUrlInput!.setValue('https://upstream.example.com')
    expect(wrapper.find('[data-testid="gemini-apikey-tier"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="gemini-apikey-note"]').exists()).toBe(false)

    await wrapper.get('form#create-account-form input[type="text"]').setValue('gemini relay')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-upstream')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    const credentials = createAccountMock.mock.calls[0]?.[0]?.credentials
    expect(credentials).toMatchObject({ base_url: 'https://upstream.example.com' })
    expect(credentials).not.toHaveProperty('tier_id')
  })

  it('shows the OAuth tier fallback only on the OAuth form', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'Gemini')
    await selectButtonByText(wrapper, 'admin.accounts.gemini.accountType.oauthTitle')
    expect(wrapper.find('[data-testid="gemini-oauth-tier"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="gemini-apikey-note"]').exists()).toBe(false)
  })

  it('keeps the selected AI Studio tier for the official base url', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'Gemini')
    await selectButtonByText(wrapper, 'admin.accounts.gemini.accountType.apiKeyTitle')
    await wrapper.get('[data-testid="gemini-apikey-tier"]').setValue('aistudio_paid')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('gemini official')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('AIza-official')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    expect(createAccountMock.mock.calls[0]?.[0]?.credentials).toMatchObject({
      base_url: 'https://generativelanguage.googleapis.com',
      tier_id: 'aistudio_paid'
    })
  })
})

describe('CreateAccountModal Vertex API key auth', () => {
  beforeEach(() => {
    authIsSimpleMode.value = true
    createAccountMock.mockReset().mockResolvedValue({ id: 44, platform: 'gemini', type: 'service_account' })
    syncUpstreamModelsMock.mockReset().mockResolvedValue({ models: [], metadata: {} })
  })

  async function openGeminiVertexApiKeyForm() {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'Gemini')
    await selectButtonByText(wrapper, 'admin.accounts.vertexLabel')
    await wrapper.get('[data-testid="vertex-auth-mode-apikey"]').setValue(true)
    await wrapper.get('form#create-account-form input[type="text"]').setValue('vertex api key account')
    await wrapper.get('[data-testid="vertex-api-key-input"]').setValue(' vertex-key ')
    return wrapper
  }

  it('creates a Gemini Vertex account with API key auth and no project for the express endpoint', async () => {
    const wrapper = await openGeminiVertexApiKeyForm()
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    const payload = createAccountMock.mock.calls[0]?.[0]
    expect(payload?.platform).toBe('gemini')
    expect(payload?.type).toBe('service_account')
    expect(payload?.credentials).toEqual({
      auth_mode: 'apikey',
      api_key: 'vertex-key',
      location: 'global',
      tier_id: 'vertex'
    })
  })

  it('sends the project id when an API key account targets a project endpoint', async () => {
    const wrapper = await openGeminiVertexApiKeyForm()
    await wrapper.get('[data-testid="vertex-api-key-project-id-input"]').setValue(' my-project ')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock.mock.calls[0]?.[0]?.credentials).toMatchObject({
      auth_mode: 'apikey',
      api_key: 'vertex-key',
      project_id: 'my-project',
      location: 'global'
    })
  })

  it('keeps Anthropic Vertex accounts on Service Account JSON only', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'admin.accounts.vertexLabel')
    expect(wrapper.find('[data-testid="vertex-auth-mode-apikey"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="vertex-api-key-input"]').exists()).toBe(false)
  })
})

describe('CreateAccountModal Codex CLI task-only gating', () => {
  // The task endpoint accepts only a credential-owning ChatGPT OAuth account, and
  // the reservation is unusable while the account's own bridge is off: ordinary
  // traffic skips the account and task execution refuses it. The control appears
  // only where the combination can actually be satisfied.
  beforeEach(() => {
    createAccountMock.mockReset().mockResolvedValue({ id: 42, platform: 'openai', type: 'oauth' })
    showWarningMock.mockReset()
    codexRuntimeMock.mockReset().mockResolvedValue({
      execution_available: true,
      bridge_enabled: true,
      default_config_toml: 'sandbox_mode = "danger-full-access"\napproval_policy = "never"\ncli_auth_credentials_store = "file"\n',
    })
  })

  it('hides the reservation for an API-key account', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await selectButtonByText(wrapper, 'API Key')
    await flushPromises()

    expect(wrapper.findAll('[data-testid="codex-cli-task-only"]')).toHaveLength(0)
  })

  it('shows the reservation for an OAuth account but keeps it disabled until the bridge is on', async () => {
    const wrapper = await openCodexImportStep()
    await flushPromises()

    const toggles = wrapper.findAll('[data-testid="codex-cli-task-only"]')
    expect(toggles).toHaveLength(1)
    expect(toggles[0]?.attributes('disabled')).toBeDefined()
  })

  it('enables the reservation once the account bridge is switched on', async () => {
    const wrapper = await openCodexImportStep()
    await flushPromises()

    const bridge = wrapper.find('[data-testid="codex-cli-create-mode"]')
    expect(bridge.exists()).toBe(true)
    await bridge.trigger('click')
    await flushPromises()

    const toggles = wrapper.findAll('[data-testid="codex-cli-task-only"]')
    expect(toggles).toHaveLength(1)
    expect(toggles[0]?.attributes('disabled')).toBeUndefined()
  })

  it.each(['agent_identity', 'codex_pat'])('hides the reservation for the %s input method', async (inputMethod) => {
    const wrapper = await openCodexImportStep()
    await flushPromises()
    const flow = wrapper.getComponent(OAuthAuthorizationFlowStub)
    flow.vm.inputMethod = inputMethod
    await flushPromises()

    expect(wrapper.findAll('[data-testid="codex-cli-task-only"]')).toHaveLength(0)
  })
})

describe('CreateAccountModal Ollama Cloud protocol and quota mode', () => {
  beforeEach(() => {
    createAccountMock.mockReset().mockResolvedValue({ id: 42, platform: 'ollama_cloud', type: 'apikey' })
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  async function selectOllamaCloudPlatform(wrapper: ReturnType<typeof mountModal>) {
    await selectButtonByText(wrapper, 'Ollama')
  }

  it('shows the protocol selector with adaptive defaults when Ollama Cloud is selected', async () => {
    const wrapper = mountModal()
    await selectOllamaCloudPlatform(wrapper)

    // 协议选择器出现且默认 adaptive（adaptive 区渲染三个原生端点输入框）
    expect(wrapper.findAll('button').some((b) => b.text().includes('admin.accounts.cnProviders.apiProtocol.adaptive'))).toBe(true)
    expect(wrapper.find('[data-testid="cn-adaptive-base-url-chat_completions"]').exists()).toBe(true)
    expect((wrapper.get('[data-testid="cn-adaptive-base-url-chat_completions"]').element as HTMLInputElement).value).toBe('https://ollama.com/v1')
    // anthropic 端点预设不带 /v1（/v1/v1 静默 404 坑）
    const anthropicUrl = (wrapper.get('[data-testid="cn-adaptive-base-url-anthropic"]').element as HTMLInputElement).value
    expect(anthropicUrl).toBe('https://ollama.com')
    expect(anthropicUrl.includes('/v1')).toBe(false)
    expect((wrapper.get('[data-testid="cn-adaptive-base-url-responses"]').element as HTMLInputElement).value).toBe('https://ollama.com/v1')
  })

  it('submits adaptive ollama_cloud credentials with api_protocol and api_base_urls', async () => {
    const wrapper = mountModal()
    await selectOllamaCloudPlatform(wrapper)
    await wrapper.get('form#create-account-form input[type="text"]').setValue('ollama cloud')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-ollama')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    const credentials = createAccountMock.mock.calls[0]?.[0]?.credentials
    expect(credentials).toMatchObject({
      account_mode: 'ollama_legacy',
      api_protocol: 'adaptive',
      base_url: 'https://ollama.com/v1',
      api_base_urls: {
        chat_completions: 'https://ollama.com/v1',
        anthropic: 'https://ollama.com',
        responses: 'https://ollama.com/v1'
      }
    })
    expect('monthly_credit_usd' in credentials).toBe(false)
    // 默认预填平台已定价模型白名单，对齐后端 validateOllamaCloudAccountModelPricingGate 门禁
    expect(credentials?.model_mapping).toBeDefined()
    expect(Object.keys(credentials?.model_mapping as Record<string, string>).length).toBeGreaterThan(0)
  })

  it('prefills the locked anthropic protocol endpoint without the /v1 suffix', async () => {
    const wrapper = mountModal()
    await selectOllamaCloudPlatform(wrapper)
    await selectButtonByText(wrapper, 'admin.accounts.cnProviders.apiProtocol.anthropic')

    const baseUrlInput = wrapper
      .findAll('form#create-account-form input[type="text"]')
      .map((input) => input.element as HTMLInputElement)
      .find((input) => input.value.startsWith('https://ollama.com'))
    expect(baseUrlInput).toBeDefined()
    expect(baseUrlInput?.value).toBe('https://ollama.com')
    expect(baseUrlInput?.value.includes('/v1')).toBe(false)
  })

  it('submits ollama_credits mode with the monthly credit amount', async () => {
    const wrapper = mountModal()
    await selectOllamaCloudPlatform(wrapper)
    await selectButtonByText(wrapper, 'admin.accounts.ollamaCloud.accountMode.credits')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('ollama credits')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-ollama')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    const credentials = createAccountMock.mock.calls[0]?.[0]?.credentials
    expect(credentials).toMatchObject({
      account_mode: 'ollama_credits',
      api_protocol: 'adaptive',
      monthly_credit_usd: 60
    })
  })

  it('rejects ollama_credits mode without a positive monthly credit', async () => {
    const wrapper = mountModal()
    await selectOllamaCloudPlatform(wrapper)
    await selectButtonByText(wrapper, 'admin.accounts.ollamaCloud.accountMode.credits')
    await wrapper.get('[data-testid="ollama-monthly-credit-usd"]').setValue('0')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('ollama credits')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-ollama')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).not.toHaveBeenCalled()
  })

  it('applies the 300 USD quick preset to the monthly credit input', async () => {
    const wrapper = mountModal()
    await selectOllamaCloudPlatform(wrapper)
    await selectButtonByText(wrapper, 'admin.accounts.ollamaCloud.accountMode.credits')
    await wrapper.get('[data-testid="ollama-credit-preset-300"]').trigger('click')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('ollama credits 300')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-ollama')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    const credentials = createAccountMock.mock.calls[0]?.[0]?.credentials
    expect(credentials).toMatchObject({
      account_mode: 'ollama_credits',
      monthly_credit_usd: 300
    })
  })

  it('submits a locked protocol with the legacy mode and no credit field', async () => {
    const wrapper = mountModal()
    await selectOllamaCloudPlatform(wrapper)
    await selectButtonByText(wrapper, 'admin.accounts.cnProviders.apiProtocol.chatCompletions')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('ollama cc')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-ollama')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    const credentials = createAccountMock.mock.calls[0]?.[0]?.credentials
    expect(credentials).toMatchObject({
      account_mode: 'ollama_legacy',
      api_protocol: 'chat_completions',
      base_url: 'https://ollama.com/v1'
    })
    expect('monthly_credit_usd' in credentials).toBe(false)
    expect('api_base_urls' in credentials).toBe(false)
  })
})

describe('CreateAccountModal OpenAI ignore default service_tier downgrade', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    createAccountMock.mockResolvedValue({ id: 1 })
  })

  it('defaults OpenAI API key default-tier downgrade override to off and omits it from extra', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await selectButtonByText(wrapper, 'API Key')

    const toggle = wrapper.get('[data-testid="openai-ignore-default-service-tier-downgrade-toggle"]')
    expect(toggle.attributes('disabled')).toBeDefined()
    expect(toggle.attributes('aria-checked')).toBe('false')
    expect(
      wrapper.find('[data-testid="openai-ignore-default-service-tier-downgrade-custom-base-url-hint"]').exists()
    ).toBe(false)

    await wrapper.get('form#create-account-form input[type="text"]').setValue('Official OpenAI')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-official')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    expect(createAccountMock.mock.calls[0]?.[0]?.extra).not.toHaveProperty(
      'openai_ignore_default_service_tier_downgrade'
    )
  })

  it('shows custom Base URL hint and submits openai_ignore_default_service_tier_downgrade when enabled', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await selectButtonByText(wrapper, 'API Key')

    await wrapper.get('input[placeholder="https://api.openai.com"]').setValue('http://127.0.0.1:8080/v1')
    expect(
      wrapper.find('[data-testid="openai-ignore-default-service-tier-downgrade-custom-base-url-hint"]').exists()
    ).toBe(true)

    const toggle = wrapper.get('[data-testid="openai-ignore-default-service-tier-downgrade-toggle"]')
    await toggle.trigger('click')
    expect(toggle.attributes('aria-checked')).toBe('true')
    expect(
      wrapper.find('[data-testid="openai-ignore-default-service-tier-downgrade-custom-base-url-hint"]').exists()
    ).toBe(false)

    await wrapper.get('form#create-account-form input[type="text"]').setValue('Codex Relay')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-relay')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    expect(
      createAccountMock.mock.calls[0]?.[0]?.extra?.openai_ignore_default_service_tier_downgrade
    ).toBe(true)
  })

  it('hides default-tier downgrade override for OpenAI OAuth and non-OpenAI platforms and resets on platform switch', async () => {
    const anthropicWrapper = mountModal()
    expect(
      anthropicWrapper.find('[data-testid="openai-ignore-default-service-tier-downgrade-toggle"]').exists()
    ).toBe(false)
    anthropicWrapper.unmount()

    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    expect(
      wrapper.find('[data-testid="openai-ignore-default-service-tier-downgrade-toggle"]').exists()
    ).toBe(false)

    await selectButtonByText(wrapper, 'API Key')
    await wrapper.get('input[placeholder="https://api.openai.com"]').setValue('https://relay.example/v1')
    await wrapper.get('[data-testid="openai-ignore-default-service-tier-downgrade-toggle"]').trigger('click')
    expect(
      wrapper.get('[data-testid="openai-ignore-default-service-tier-downgrade-toggle"]').attributes('aria-checked')
    ).toBe('true')

    await selectButtonByText(wrapper, 'Kimi')
    expect(
      wrapper.find('[data-testid="openai-ignore-default-service-tier-downgrade-toggle"]').exists()
    ).toBe(false)

    await selectButtonByText(wrapper, 'OpenAI')
    await selectButtonByText(wrapper, 'API Key')
    expect(
      wrapper.get('[data-testid="openai-ignore-default-service-tier-downgrade-toggle"]').attributes('aria-checked')
    ).toBe('false')
  })

  it('resets and omits default-tier downgrade override when switching from OpenAI API Key to OAuth', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await selectButtonByText(wrapper, 'API Key')
    await wrapper.get('input[placeholder="https://api.openai.com"]').setValue('https://relay.example/v1')
    await wrapper.get('[data-testid="openai-ignore-default-service-tier-downgrade-toggle"]').trigger('click')
    expect(
      wrapper.get('[data-testid="openai-ignore-default-service-tier-downgrade-toggle"]').attributes('aria-checked')
    ).toBe('true')

    await selectButtonByText(wrapper, 'OAuth')
    expect(
      wrapper.find('[data-testid="openai-ignore-default-service-tier-downgrade-toggle"]').exists()
    ).toBe(false)

    await selectButtonByText(wrapper, 'API Key')
    expect(
      wrapper.get('[data-testid="openai-ignore-default-service-tier-downgrade-toggle"]').attributes('aria-checked')
    ).toBe('false')

    await wrapper.get('form#create-account-form input[type="text"]').setValue('Reset Check')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-reset')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledTimes(1)
    expect(createAccountMock.mock.calls[0]?.[0]?.extra).not.toHaveProperty(
      'openai_ignore_default_service_tier_downgrade'
    )
  })
})

describe('CreateAccountModal provider form branches', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    authIsSimpleMode.value = true
    createAccountMock.mockReset().mockResolvedValue({ id: 42 })
    codexRuntimeMock.mockReset().mockResolvedValue({ execution_available: true, bridge_enabled: false })
  })

  afterEach(() => vi.useRealTimers())

  it.each([
    ['anthropic', 'https://api.anthropic.com', 'sk-ant-...'],
    ['openai', 'https://api.openai.com', 'sk-proj-...'],
    ['gemini', 'https://generativelanguage.googleapis.com', 'AQ.Ab...'],
    ['grok', 'https://api.x.ai/v1', 'xai-...'],
    ['kimi', 'https://api.moonshot.cn/v1', 'sk-...'],
    ['zhipu', 'https://open.bigmodel.cn/api/paas/v4', '<api-key>.<secret>'],
    ['deepseek', 'https://api.deepseek.com', 'sk-...'],
    ['stepfun', 'https://api.stepfun.com/v1', 'sk-...'],
    ['minimax', 'https://api.minimaxi.com/v1', 'sk-...'],
    ['opencode_go', 'https://opencode.ai/zen/v1', 'sk-...'],
    ['typesafe', 'https://api.typesafe.ai', 'ts-...'],
  ])('renders API-key requirements for %s without sending credentials', async (platform, baseUrl, placeholder) => {
    const wrapper = mountModal()
    const vm = wrapper.vm as any
    try {
      vm.form.platform = platform
      vm.form.type = 'apikey'
      vm.accountCategory = 'apikey'
      vm.form.name = `${platform} key`
      vm.apiKeyValue = 'secret'
      await nextTick()
      expect(wrapper.find('form#create-account-form').exists()).toBe(true)
      expect(vm.apiKeyBaseUrlPlaceholder).toBe(baseUrl)
      expect(vm.apiKeyValuePlaceholder).toBe(placeholder)
      expect(vm.form.credentials.api_key).toBeUndefined()
      expect(createAccountMock).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it('renders OAuth step titles and advanced credential alternatives without creating accounts', async () => {
    const wrapper = mountModal()
    const vm = wrapper.vm as any
    try {
      for (const [platform, title] of [
        ['openai', 'admin.accounts.oauth.openai.title'],
        ['gemini', 'admin.accounts.oauth.gemini.title'],
        ['antigravity', 'admin.accounts.oauth.antigravity.title'],
        ['grok', 'admin.accounts.oauth.grok.title'],
        ['anthropic', 'admin.accounts.oauth.title'],
      ]) {
        vm.form.platform = platform
        vm.step = 2
        await nextTick()
        expect(vm.oauthStepTitle).toBe(title)
        expect(wrapper.text()).toContain(title)
      }
      vm.form.platform = 'gemini'
      vm.accountCategory = 'service_account'
      await nextTick()
      vm.vertexAuthMode = 'apikey'
      await nextTick()
      expect(vm.vertexUsesApiKey).toBe(true)
      vm.vertexAuthMode = 'service_account'
      await nextTick()
      expect(vm.vertexUsesApiKey).toBe(false)
      vm.form.platform = 'antigravity'
      vm.antigravityAccountType = 'upstream'
      await nextTick()
      expect(vm.buildAntigravityExtra()).toBeUndefined()
      expect(createAccountMock).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })
})

describe('CreateAccountModal credential parsing and cancellation boundaries', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    authIsSimpleMode.value = true
    createAccountMock.mockReset().mockResolvedValue({ id: 42 })
    codexRuntimeMock.mockReset().mockResolvedValue({ execution_available: true, bridge_enabled: false })
    showWarningMock.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('builds provider extras without retaining retired compatibility keys', () => {
    const wrapper = mountModal()
    const vm = wrapper.vm as any
    try {
      vm.form.platform = 'openai'
      vm.accountCategory = 'oauth-based'
      vm.form.type = 'oauth'
      vm.form.group_ids = [1, 2]
      vm.openaiOAuthResponsesWebSocketV2Mode = 'passthrough'
      vm.openaiOAuthSessionSharingEnabled = true
      vm.openaiFlattenNamespacesEnabled = true
      vm.codexCLIOnlyEnabled = true
      vm.codexFingerprintMode = 'full'
      vm.codexEnvironmentTimezone = ' UTC '
      vm.codexEgressCountry = ' us '
      const oauth = vm.buildOpenAIExtra({ responses_websockets_v2_enabled: true, openai_ws_enabled: true, codex_cli_only_allowed_clients: ['old'], codex_cli_only_allow_app_server: true })
      expect(oauth).toMatchObject({
        openai_oauth_responses_websockets_v2_mode: 'passthrough',
        openai_oauth_responses_websockets_v2_enabled: true,
        openai_oauth_session_policy: { enabled: true, allowed_group_ids: [1, 2] },
        openai_responses_flatten_namespaces: true,
        codex_cli_only: true,
        codex_fingerprint_mode: 'full',
        codex_environment_timezone: 'UTC',
        egress_country: 'US',
      })
      expect(oauth).not.toHaveProperty('responses_websockets_v2_enabled')
      expect(oauth).not.toHaveProperty('openai_ws_enabled')
      expect(oauth).not.toHaveProperty('codex_cli_only_allowed_clients')
      expect(oauth).not.toHaveProperty('codex_cli_only_allow_app_server')
      vm.accountCategory = 'apikey'
      vm.form.type = 'apikey'
      vm.openaiPassthroughEnabled = true
      vm.openaiPassthroughModelFilterEnabled = true
      vm.openaiAPIKeyResponsesWebSocketV2Mode = 'http_bridge'
      vm.openAIImagesUrlToB64JsonEnabled = true
      vm.openAIImageGenerationEnabled = false
      const apiKey = vm.buildOpenAIExtra({ openai_passthrough: true, codex_fingerprint_mode: 'full' })
      expect(apiKey).toMatchObject({ openai_passthrough: true, openai_passthrough_model_filter: true, openai_apikey_responses_websockets_v2_mode: 'http_bridge', images_url_to_b64_json: true, openai_image_generation_enabled: false })
      expect(apiKey).not.toHaveProperty('codex_fingerprint_mode')
      expect(vm.buildOpenAIExtra()).not.toHaveProperty('openai_oauth_session_policy')
      vm.form.platform = 'anthropic'
      vm.anthropicPassthroughEnabled = true
      vm.anthropicAPIKeyAuthScheme = 'authorization_bearer'
      vm.webSearchEmulationMode = 'always'
      expect(vm.buildAnthropicExtra({ anthropic_passthrough: true })).toEqual({ anthropic_passthrough: true, anthropic_apikey_auth_scheme: 'authorization_bearer', web_search_emulation: 'always' })
      vm.upstreamRequestIdHeader = ' x-request-id '
      expect(vm.withUpstreamRequestIdHeader({ a: 1 })).toEqual({ a: 1, upstream_request_id_header: 'x-request-id' })
    } finally {
      wrapper.unmount()
    }
  })

  it('normalizes pool retry counts and filters malformed or duplicate status codes', () => {
    const wrapper = mountModal()
    const vm = wrapper.vm as any
    try {
      expect(vm.parsePoolModeRetryStatusCodes('')).toEqual([])
      expect(vm.parsePoolModeRetryStatusCodes('429, 401,429,99,600,403.5,foo, 503')).toEqual([401, 429, 503])
      expect(vm.normalizePoolModeRetryCount(Number.NaN)).toBe(3)
      expect(vm.normalizePoolModeRetryCount(-1)).toBe(0)
      expect(vm.normalizePoolModeRetryCount(4.9)).toBe(4)
      expect(vm.normalizePoolModeRetryCount(99)).toBe(10)
    } finally {
      wrapper.unmount()
    }
  })

  it('requires confirmed destructive-looking error codes and rejects duplicates', () => {
    const wrapper = mountModal()
    const vm = wrapper.vm as any
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    try {
      vm.selectedErrorCodes = []
      vm.toggleErrorCode(429)
      vm.addCustomErrorCode()
      vm.customErrorCodeInput = 529
      vm.addCustomErrorCode()
      expect(vm.selectedErrorCodes).toEqual([])
      confirm.mockReturnValue(true)
      vm.toggleErrorCode(429)
      vm.customErrorCodeInput = 429
      vm.addCustomErrorCode()
      vm.customErrorCodeInput = 99
      vm.addCustomErrorCode()
      expect(vm.selectedErrorCodes).toEqual([429])
      vm.removeErrorCode(429)
      vm.removeErrorCode(429)
      expect(vm.selectedErrorCodes).toEqual([])
    } finally {
      wrapper.unmount()
    }
  })

  it('builds only valid temporary unschedulable rules and cancels stale prompts', async () => {
    const wrapper = mountModal()
    const vm = wrapper.vm as any
    try {
      const valid = { error_code: 529, keywords: 'overload, busy; quota', duration_minutes: 30.9, description: ' test ', scope: 'model' }
      expect(vm.buildTempUnschedRules([
        valid,
        { ...valid, error_code: 99 },
        { ...valid, duration_minutes: 0 },
        { ...valid, keywords: ' , ; ' },
      ])).toEqual([{ error_code: 529, keywords: ['overload', 'busy', 'quota'], duration_minutes: 30, description: 'test', scope: 'model' }])
      vm.tempUnschedEnabled = false
      const credentials: Record<string, unknown> = { temp_unschedulable_enabled: true, temp_unschedulable_rules: [1] }
      expect(vm.applyTempUnschedConfig(credentials)).toBe(true)
      expect(credentials).toEqual({})
      vm.tempUnschedEnabled = true
      expect(vm.applyTempUnschedConfig(credentials)).toBe(false)
      expect(credentials).toEqual({})
      vm.tempUnschedRules = [valid]
      expect(vm.applyTempUnschedConfig(credentials)).toBe(true)
      expect(credentials.temp_unschedulable_enabled).toBe(true)
      vm.tempUnschedRules = [{ ...valid }, { ...valid }]
      vm.moveTempUnschedRule(0, 1)
      vm.moveTempUnschedRule(0, -1)
      expect(vm.tempUnschedRules).toHaveLength(2)
      vm.removeTempUnschedRule(1)
      expect(vm.tempUnschedRules).toHaveLength(1)
    } finally {
      wrapper.unmount()
    }
  })

  it('validates Vertex service-account JSON before exposing project identity', async () => {
    const wrapper = mountModal()
    const vm = wrapper.vm as any
    try {
      expect(vm.applyVertexServiceAccountJson('')).toBe(false)
      expect(vm.vertexProjectId).toBe('')
      expect(vm.applyVertexServiceAccountJson('{')).toBe(false)
      expect(vm.applyVertexServiceAccountJson('{}')).toBe(false)
      expect(vm.applyVertexServiceAccountJson(JSON.stringify({ project_id: ' p ', client_email: ' e ', private_key: ' k ' }))).toBe(true)
      expect(vm.vertexProjectId).toBe('p')
      expect(vm.vertexClientEmail).toBe('e')
      expect(JSON.parse(vm.vertexServiceAccountJson).private_key).toBe(' k ')
      const input = { files: [{ text: async () => '{}' }], value: 'selected' }
      await vm.handleVertexServiceAccountFile({ target: input })
      expect(input.value).toBe('')
      vm.vertexServiceAccountDragActive = true
      await vm.handleVertexServiceAccountDrop({ dataTransfer: { files: [] } })
      expect(vm.vertexServiceAccountDragActive).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('validates Grok upstream configuration before OAuth and clears cancelled mixed-channel actions', async () => {
    const wrapper = mountModal()
    const vm = wrapper.vm as any
    try {
      vm.grokOAuthCustomBaseUrlEnabled = true
      expect(vm.validateGrokOAuthUpstreamConfig()).toBe(false)
      vm.grokOAuthBaseUrl = 'file:///tmp'
      expect(vm.validateGrokOAuthUpstreamConfig()).toBe(false)
      vm.grokOAuthBaseUrl = ' https://upstream.test/v1 '
      expect(vm.validateGrokOAuthUpstreamConfig()).toBe(true)
      const credentials: Record<string, unknown> = {}
      vm.applyGrokOAuthUpstreamConfig(credentials)
      expect(credentials.base_url).toBe('https://upstream.test/v1')
      const action = vi.fn()
      vm.openMixedChannelDialog({ onConfirm: action })
      expect(vm.mixedChannelWarningDetails).toBeNull()
      expect(vm.showMixedChannelWarning).toBe(true)
      await vm.handleMixedChannelConfirm()
      expect(action).toHaveBeenCalledTimes(1)
      expect(vm.mixedChannelWarningAction).toBeNull()
      vm.openMixedChannelDialog({ response: { details: {} }, onConfirm: action })
      expect(vm.mixedChannelWarningDetails).toEqual({ groupName: 'Unknown', currentPlatform: 'Unknown', otherPlatform: 'Unknown' })
      vm.handleMixedChannelCancel()
      expect(vm.showMixedChannelWarning).toBe(false)
      expect(vm.mixedChannelWarningAction).toBeNull()
      expect(vm.buildMixedChannelDetails()).toBeNull()
      expect(vm.needsMixedChannelCheck('openai')).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })
})

describe('CreateAccountModal second wave: provider and credential partitions', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    authIsSimpleMode.value = true
    createAccountMock.mockReset().mockResolvedValue({ id: 42 })
    syncUpstreamModelsMock.mockReset().mockResolvedValue({ models: [], warnings: [] })
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    exchangeCodeMock.mockReset()
    generateAuthUrlMock.mockReset().mockResolvedValue({ auth_url: 'https://example.test/auth', session_id: 'session' })
    showErrorMock.mockReset()
    showSuccessMock.mockReset()
    showWarningMock.mockReset()
    webSearchConfigMock.mockReset().mockResolvedValue({ enabled: false, providers: [] })
    tlsProfilesMock.mockReset().mockResolvedValue([])
    importCodexSessionMock.mockReset()
    createOpenAICodexPATMock.mockReset().mockResolvedValue({})
    refreshOpenAITokenMock.mockReset()
    startOpenAIDeviceCodeMock.mockReset()
    pollOpenAIDeviceCodeMock.mockReset()
    codexRuntimeMock.mockReset().mockResolvedValue({ execution_available: true, bridge_enabled: false })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  async function openOpenAIKey() {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await selectButtonByText(wrapper, 'API Key')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('account')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('test-api-key')
    return wrapper
  }

  async function openAnthropicKey() {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'admin.accounts.claudeConsole')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('account')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-ant-synthetic')
    return wrapper
  }

  async function openBedrock() {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'admin.accounts.bedrockLabel')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('bedrock account')
    return wrapper
  }

  async function openVertexSA() {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'Gemini')
    await selectButtonByText(wrapper, 'admin.accounts.vertexLabel')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('vertex account')
    return wrapper
  }

  it('persists Anthropic bearer auth, passthrough and web-search override without retired defaults', async () => {
    webSearchConfigMock.mockResolvedValue({ enabled: true, providers: ['anthropic'] })
    const wrapper = await openAnthropicKey()
    const vm = wrapper.vm as any
    vm.anthropicPassthroughEnabled = true
    vm.anthropicAPIKeyAuthScheme = 'authorization_bearer'
    vm.webSearchEmulationMode = 'disabled'
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledOnce()
    expect(createAccountMock.mock.calls[0]?.[0]?.credentials).toEqual({ base_url: 'https://api.anthropic.com', api_key: 'sk-ant-synthetic' })
    expect(createAccountMock.mock.calls[0]?.[0]?.extra).toEqual({
      anthropic_passthrough: true,
      anthropic_apikey_auth_scheme: 'authorization_bearer',
      web_search_emulation: 'disabled'
    })
    wrapper.unmount()
  })

  it.each([
    ['', '', 'admin.accounts.bedrockAccessKeyIdRequired'],
    ['AKIA-SYNTHETIC', '', 'admin.accounts.bedrockSecretAccessKeyRequired'],
  ])('rejects incomplete Bedrock SigV4 credentials (%s)', async (accessKeyId, secretAccessKey, errorKey) => {
    const wrapper = await openBedrock()
    await wrapper.get('input[placeholder="AKIA..."]').setValue(accessKeyId)
    await wrapper.get('form#create-account-form input[type="password"]').setValue(secretAccessKey)
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(showErrorMock).toHaveBeenCalledWith(errorKey)
    expect(createAccountMock).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('creates trimmed Bedrock SigV4 credentials and omits an empty session token', async () => {
    const wrapper = await openBedrock()
    await wrapper.get('input[placeholder="AKIA..."]').setValue(' AKIA-SYNTHETIC ')
    await wrapper.get('form#create-account-form input[type="password"]').setValue(' synthetic-secret ')
    const vm = wrapper.vm as any
    vm.bedrockRegion = 'us-west-2'
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock.mock.calls[0]?.[0]?.credentials).toEqual({
      auth_mode: 'sigv4',
      aws_region: 'us-west-2',
      aws_access_key_id: 'AKIA-SYNTHETIC',
      aws_secret_access_key: 'synthetic-secret'
    })
    wrapper.unmount()
  })

  it('requires a Bedrock API key and creates it without SigV4 fields', async () => {
    const wrapper = await openBedrock()
    await wrapper.get('input[value="apikey"]').setValue(true)
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(showErrorMock).toHaveBeenCalledWith('admin.accounts.bedrockApiKeyRequired')
    expect(createAccountMock).not.toHaveBeenCalled()

    await wrapper.get('form#create-account-form input[type="password"]').setValue(' bedrock-key ')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(createAccountMock.mock.calls[0]?.[0]?.credentials).toEqual({
      auth_mode: 'apikey',
      aws_region: 'us-east-1',
      api_key: 'bedrock-key'
    })
    wrapper.unmount()
  })

  it.each(['{', '{}', JSON.stringify({ project_id: 'p', client_email: 'e', private_key: '' })])(
    'rejects invalid Vertex JSON %j before creation',
    async json => {
      const wrapper = await openVertexSA()
      const input = wrapper.get<HTMLInputElement>('input[type="file"]')
      Object.defineProperty(input.element, 'files', { configurable: true, value: [{ text: async () => json }] })
      await input.trigger('change')
      await wrapper.get('form#create-account-form').trigger('submit.prevent')
      await flushPromises()

      expect(showErrorMock).toHaveBeenCalledWith(json === '{'
        ? 'admin.accounts.vertexSaJsonInvalid'
        : 'admin.accounts.vertexSaJsonMissingFields')
      expect(createAccountMock).not.toHaveBeenCalled()
      expect(wrapper.get<HTMLInputElement>('input[placeholder="admin.accounts.vertexProjectIdPlaceholder"]').element.value).toBe('')
      wrapper.unmount()
    }
  )

  it('creates Vertex SA credentials from an uploaded JSON and resets the file input', async () => {
    const wrapper = await openVertexSA()
    const json = JSON.stringify({ project_id: ' project-a ', client_email: ' sa@example.test ', private_key: ' private-key ' })
    const input = wrapper.get<HTMLInputElement>('input[type="file"]')
    Object.defineProperty(input.element, 'files', { configurable: true, value: [{ text: async () => json }] })
    await input.trigger('change')
    await flushPromises()
    expect(wrapper.get<HTMLInputElement>('input[placeholder="admin.accounts.vertexProjectIdPlaceholder"]').element.value).toBe('project-a')

    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(createAccountMock.mock.calls[0]?.[0]?.credentials).toEqual({
      service_account_json: JSON.stringify(JSON.parse(json)),
      project_id: 'project-a',
      client_email: 'sa@example.test',
      location: 'global',
      tier_id: 'vertex'
    })
    expect(input.element.value).toBe('')
    wrapper.unmount()
  })

  it.each([
    ['', '', 'admin.accounts.upstream.pleaseEnterBaseUrl'],
    ['https://relay.example/v1', '', 'admin.accounts.upstream.pleaseEnterApiKey'],
  ])('validates Antigravity upstream credentials before any write', async (baseUrl, apiKey, errorKey) => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'Antigravity')
    await selectButtonByText(wrapper, 'API Key')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('antigravity upstream')
    await wrapper.get('input[placeholder="https://cloudcode-pa.googleapis.com"]').setValue(baseUrl)
    await wrapper.get('input[placeholder="sk-..."]').setValue(apiKey)
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(showErrorMock).toHaveBeenCalledWith(errorKey)
    expect(createAccountMock).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('creates an Antigravity upstream account with trimmed URL and key', async () => {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'Antigravity')
    await selectButtonByText(wrapper, 'API Key')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('antigravity upstream')
    await wrapper.get('input[placeholder="https://cloudcode-pa.googleapis.com"]').setValue(' https://relay.example/v1 ')
    await wrapper.get('input[placeholder="sk-..."]').setValue(' upstream-key ')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock.mock.calls[0]?.[0]).toMatchObject({
      platform: 'antigravity',
      type: 'apikey',
      credentials: { base_url: 'https://relay.example/v1', api_key: 'upstream-key' }
    })
    wrapper.unmount()
  })

  it('persists scheduling, groups and auto-pause without implicit expiry', async () => {
    const wrapper = await openOpenAIKey()
    await wrapper.get('[data-testid="select-pricing-groups"]').trigger('click')
    const vm = wrapper.vm as any
    vm.form.concurrency = 12
    vm.form.priority = 7
    vm.form.rate_multiplier = 1.25
    vm.autoPauseOnExpired = false
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(createAccountMock.mock.calls[0]?.[0]).toMatchObject({
      group_ids: [1, 2],
      concurrency: 12,
      priority: 7,
      rate_multiplier: 1.25,
      auto_pause_on_expired: false,
      expires_at: null
    })
    wrapper.unmount()
  })
})

describe('CreateAccountModal second wave: advanced validation and cancellation', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    authIsSimpleMode.value = true
    createAccountMock.mockReset().mockResolvedValue({ id: 42 })
    syncUpstreamModelsMock.mockReset().mockResolvedValue({ models: [], warnings: [] })
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    exchangeCodeMock.mockReset()
    generateAuthUrlMock.mockReset().mockResolvedValue({ auth_url: 'https://example.test/auth', session_id: 'session' })
    showErrorMock.mockReset()
    showSuccessMock.mockReset()
    showWarningMock.mockReset()
    webSearchConfigMock.mockReset().mockResolvedValue({ enabled: false, providers: [] })
    tlsProfilesMock.mockReset().mockResolvedValue([])
    importCodexSessionMock.mockReset()
    createOpenAICodexPATMock.mockReset().mockResolvedValue({})
    refreshOpenAITokenMock.mockReset()
    startOpenAIDeviceCodeMock.mockReset()
    pollOpenAIDeviceCodeMock.mockReset()
    codexRuntimeMock.mockReset().mockResolvedValue({ execution_available: true, bridge_enabled: false })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  async function openOpenAIKey() {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'OpenAI')
    await selectButtonByText(wrapper, 'API Key')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('account')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('test-api-key')
    return wrapper
  }

  async function openAnthropicKey() {
    const wrapper = mountModal()
    await selectButtonByText(wrapper, 'admin.accounts.claudeConsole')
    await wrapper.get('form#create-account-form input[type="text"]').setValue('account')
    await wrapper.get('form#create-account-form input[type="password"]').setValue('sk-ant-synthetic')
    return wrapper
  }

  it('prevents duplicate creation while the first submission is pending', async () => {
    let resolveCreate!: (value: { id: number }) => void
    createAccountMock.mockReturnValueOnce(new Promise(resolve => { resolveCreate = resolve }))
    const wrapper = await openOpenAIKey()
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()
    const submit = wrapper.get('[data-tour="account-form-submit"]')
    expect(submit.attributes('disabled')).toBeDefined()
    await submit.trigger('click')
    expect(createAccountMock).toHaveBeenCalledOnce()

    resolveCreate({ id: 42 })
    await flushPromises()
    expect(wrapper.emitted('created')).toHaveLength(1)
    wrapper.unmount()
  })

  it('normalizes pool retries in the create payload and removes them when disabled', async () => {
    const wrapper = await openOpenAIKey()
    const vm = wrapper.vm as any
    vm.poolModeEnabled = true
    vm.poolModeRetryCount = 99
    vm.poolModeRetryStatusCodesInput = '503,401,401,99,600,1.5,x'
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(createAccountMock.mock.calls[0]?.[0]?.credentials).toMatchObject({
      pool_mode: true,
      pool_mode_retry_count: 10,
      pool_mode_retry_status_codes: [401, 503]
    })

    vm.poolModeEnabled = false
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(createAccountMock.mock.calls[1]?.[0]?.credentials).not.toHaveProperty('pool_mode')
    expect(createAccountMock.mock.calls[1]?.[0]?.credentials).not.toHaveProperty('pool_mode_retry_count')
    expect(createAccountMock.mock.calls[1]?.[0]?.credentials).not.toHaveProperty('pool_mode_retry_status_codes')
    wrapper.unmount()
  })

  it('rejects an enabled temporary-unschedulable section without valid rules', async () => {
    const wrapper = await openOpenAIKey()
    const vm = wrapper.vm as any
    vm.tempUnschedEnabled = true
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(showErrorMock).toHaveBeenCalledWith('admin.accounts.tempUnschedulable.rulesInvalid')
    expect(createAccountMock).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('saves normalized temporary rules and strips them when disabled', async () => {
    const wrapper = await openOpenAIKey()
    const vm = wrapper.vm as any
    vm.tempUnschedEnabled = true
    vm.tempUnschedRules = [{
      error_code: 529,
      keywords: ' overloaded, too many; ',
      duration_minutes: 60,
      description: ' test ',
      scope: 'model'
    }]
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(createAccountMock.mock.calls[0]?.[0]?.credentials?.temp_unschedulable_rules).toEqual([{
      error_code: 529,
      keywords: ['overloaded', 'too many'],
      duration_minutes: 60,
      description: 'test',
      scope: 'model'
    }])

    vm.tempUnschedEnabled = false
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(createAccountMock.mock.calls[1]?.[0]?.credentials).not.toHaveProperty('temp_unschedulable_enabled')
    expect(createAccountMock.mock.calls[1]?.[0]?.credentials).not.toHaveProperty('temp_unschedulable_rules')
    wrapper.unmount()
  })

  it('does not persist draft identity or user agent after cancellation and reopening', async () => {
    const wrapper = await openOpenAIKey()
    const vm = wrapper.vm as any
    vm.openaiAccountUserAgent = 'draft-agent'
    vm.outboundIdentitySelection = { id: 9, name: 'draft identity' }
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(createAccountMock.mock.calls[0]?.[0]?.credentials).toMatchObject({
      user_agent: 'draft-agent',
      outbound_identity: { id: 9, name: 'draft identity' }
    })

    await selectButtonByText(wrapper, 'common.cancel')
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    await selectButtonByText(wrapper, 'OpenAI')
    await selectButtonByText(wrapper, 'API Key')
    expect(wrapper.get<HTMLInputElement>('[data-testid="create-openai-account-user-agent"]').element.value).toBe('')
    expect((wrapper.vm as any).outboundIdentitySelection).toBeNull()
    expect(createAccountMock).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('ignores a create response that finishes after cancellation and reopening', async () => {
    let resolveCreate!: (value: { id: number }) => void
    createAccountMock.mockReturnValueOnce(new Promise(resolve => { resolveCreate = resolve }))
    const wrapper = await openOpenAIKey()
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(createAccountMock).toHaveBeenCalledOnce()

    await selectButtonByText(wrapper, 'common.cancel')
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    resolveCreate({ id: 42 })
    await flushPromises()

    expect(showSuccessMock).not.toHaveBeenCalled()
    expect(wrapper.emitted('created')).toBeUndefined()
    expect(syncUpstreamModelsMock).not.toHaveBeenCalled()
    expect(wrapper.get<HTMLInputElement>('form#create-account-form input[type="text"]').element.value).toBe('')
    wrapper.unmount()
  })

  it('creates an Anthropic OAuth account with quota controls and never treats back-navigation as a write', async () => {
    exchangeCodeMock.mockResolvedValue({ access_token: 'synthetic-token' })
    const wrapper = mountModal()
    await wrapper.get('form#create-account-form input[type="text"]').setValue('Anthropic OAuth')
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    const vm = wrapper.vm as any
    vm.oauth.sessionId.value = 'session'
    vm.windowCostEnabled = true
    vm.windowCostLimit = 25
    vm.windowCostStickyReserve = 5
    vm.goBackToBasicInfo()
    expect(vm.step).toBe(1)
    expect(vm.form.name).toBe('Anthropic OAuth')
    expect(createAccountMock).not.toHaveBeenCalled()

    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    vm.oauth.sessionId.value = 'session'
    await vm.handleAnthropicExchange(' synthetic-code ')
    await flushPromises()
    expect(exchangeCodeMock).toHaveBeenCalledWith('/admin/accounts/exchange-code', { session_id: 'session', code: 'synthetic-code' })
    expect(createAccountMock.mock.calls[0]?.[0]?.extra).toMatchObject({ window_cost_limit: 25, window_cost_sticky_reserve: 5 })
    wrapper.unmount()
  })

  it('stops device authorization on denial without creating an account', async () => {
    startOpenAIDeviceCodeMock.mockResolvedValue({ session_id: 'denied-session', user_code: 'code', verification_url: 'https://example.test/device', interval_seconds: 1 })
    pollOpenAIDeviceCodeMock.mockRejectedValue({ response: { data: { error: 'access_denied' } } })
    const wrapper = await openCodexImportStep()
    wrapper.getComponent(OAuthAuthorizationFlowStub).vm.$emit('start-device-code')
    await flushPromises()

    expect(pollOpenAIDeviceCodeMock).toHaveBeenCalled()
    expect(showErrorMock).toHaveBeenCalled()
    expect(createAccountMock).not.toHaveBeenCalled()
    expect(wrapper.emitted('created')).toBeUndefined()
    wrapper.unmount()
  })

  it('rejects blank Codex session imports without calling the backend', async () => {
    const wrapper = await openCodexImportStep()
    await (wrapper.vm as any).handleOpenAIImportCodexSession('   ')
    expect((wrapper.vm as any).openaiOAuth.error.value).toBe('admin.accounts.oauth.openai.codexSessionEmpty')
    expect(importCodexSessionMock).not.toHaveBeenCalled()
    expect(wrapper.emitted('created')).toBeUndefined()
    wrapper.unmount()
  })

  it('reports partial Codex session import without claiming full success or closing the draft', async () => {
    importCodexSessionMock.mockResolvedValue({
      created: 1,
      updated: 0,
      skipped: 0,
      failed: 1,
      errors: [{ index: 2, message: 'synthetic import failure' }],
      warnings: []
    })
    const wrapper = await openCodexImportStep()
    await (wrapper.vm as any).handleOpenAIImportCodexSession('{"access_token":"synthetic-session"}')
    await flushPromises()

    expect(showWarningMock).toHaveBeenCalledWith('admin.accounts.oauth.openai.codexSessionImportPartial')
    expect(showSuccessMock).not.toHaveBeenCalled()
    expect(wrapper.emitted('created')).toHaveLength(1)
    expect(wrapper.emitted('close')).toBeUndefined()
    expect((wrapper.vm as any).openaiOAuth.error.value).toContain('#2: synthetic import failure')
    wrapper.unmount()
  })

  it('retains a rejected Codex PAT draft and permits retry without duplicate success', async () => {
    createOpenAICodexPATMock.mockRejectedValueOnce({ response: { data: { detail: 'PAT rejected' } } })
    const wrapper = await openCodexImportStep()
    await (wrapper.vm as any).handleOpenAIImportCodexPAT(' pat-token ')
    await flushPromises()
    expect(showErrorMock).toHaveBeenCalledWith('PAT rejected')
    expect(wrapper.emitted('created')).toBeUndefined()

    await (wrapper.vm as any).handleOpenAIImportCodexPAT(' pat-token ')
    await flushPromises()
    expect(createOpenAICodexPATMock).toHaveBeenCalledTimes(2)
    expect(createOpenAICodexPATMock.mock.calls[1]?.[0]?.access_token).toBe('pat-token')
    expect(wrapper.emitted('created')).toHaveLength(1)
    expect(wrapper.emitted('close')).toHaveLength(1)
    wrapper.unmount()
  })

  it('cancels a mixed-channel warning without retrying the rejected write', async () => {
    createAccountMock.mockRejectedValueOnce({ response: { status: 409, data: { error: 'mixed_channel_warning', message: 'Mixed channel warning' } } })
    const wrapper = await openAnthropicKey()
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()
    const vm = wrapper.vm as any
    expect(vm.showMixedChannelWarning).toBe(true)

    vm.handleMixedChannelCancel()
    expect(vm.showMixedChannelWarning).toBe(false)
    expect(createAccountMock).toHaveBeenCalledOnce()
    expect(createAccountMock.mock.calls[0]?.[0]).not.toHaveProperty('confirm_mixed_channel_risk')
    wrapper.unmount()
  })

  it('retries a mixed-channel write exactly once only after explicit confirmation', async () => {
    createAccountMock.mockRejectedValueOnce({ response: { status: 409, data: { error: 'mixed_channel_warning', message: 'Mixed channel warning' } } })
    const wrapper = await openAnthropicKey()
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()
    await (wrapper.vm as any).handleMixedChannelConfirm()
    await flushPromises()

    expect(createAccountMock).toHaveBeenCalledTimes(2)
    expect(createAccountMock.mock.calls[0]?.[0]).not.toHaveProperty('confirm_mixed_channel_risk')
    expect(createAccountMock.mock.calls[1]?.[0]?.confirm_mixed_channel_risk).toBe(true)
    expect(wrapper.emitted('created')).toHaveLength(1)
    wrapper.unmount()
  })

  it('fails closed when the mixed-channel preflight fails and preserves the draft', async () => {
    checkMixedChannelRiskMock.mockRejectedValueOnce({ response: { data: { message: 'risk unavailable' } } })
    const wrapper = await openAnthropicKey()
    await wrapper.get('form#create-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(showErrorMock).toHaveBeenCalledWith('risk unavailable')
    expect(createAccountMock).not.toHaveBeenCalled()
    expect(wrapper.get<HTMLInputElement>('form#create-account-form input[type="text"]').element.value).toBe('account')
    wrapper.unmount()
  })

  it('guards OpenAI endpoint capabilities, resets responses mode, and deduplicates mapping presets', async () => {
    const wrapper = await openOpenAIKey()
    const vm = wrapper.vm as any
    vm.openAIEndpointCapabilities = ['chat_completions']
    await nextTick()
    const chat = wrapper.get('[data-testid="openai-endpoint-capability-chat_completions"]')
    const embeddings = wrapper.get('[data-testid="openai-endpoint-capability-embeddings"]')
    await chat.setValue(false)
    expect(vm.openAIEndpointCapabilities).toEqual(['chat_completions'])
    expect((chat.element as HTMLInputElement).checked).toBe(true)

    await embeddings.setValue(true)
    expect(vm.openAIEndpointCapabilities).toEqual(['chat_completions', 'embeddings'])
    vm.openAIResponsesMode = 'force_responses'
    await nextTick()
    expect(vm.openAITextEndpointCapabilityLabel).toBe('admin.accounts.openai.capabilityResponses')
    vm.openAIResponsesMode = 'force_chat_completions'
    await nextTick()
    expect(vm.openAITextEndpointCapabilityLabel).toBe('admin.accounts.openai.capabilityChatCompletions')
    vm.openAIResponsesMode = 'force_responses'
    await nextTick()
    await chat.setValue(false)
    expect(vm.openAIEndpointCapabilities).toEqual(['embeddings'])
    expect(vm.openAIResponsesMode).toBe('auto')

    vm.addPresetMapping('gpt-5.4', 'gpt-5.4')
    vm.addPresetMapping('gpt-5.4', 'gpt-5.4')
    expect(vm.modelMappings).toEqual([{ from: 'gpt-5.4', to: 'gpt-5.4' }])
    vm.addModelMapping()
    vm.modelMappings[1].from = 'a'
    vm.modelMappings[1].to = 'b'
    vm.removeModelMapping(0)
    expect(vm.modelMappings).toEqual([{ from: 'a', to: 'b' }])
    wrapper.unmount()
  })
})

describe('CreateAccountModal gap coverage: provider capabilities and batch auth', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    authIsSimpleMode.value = true
    createAccountMock.mockReset().mockResolvedValue({ id: 42 })
    syncUpstreamModelsMock.mockReset().mockResolvedValue({ models: [], warnings: [] })
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    exchangeCodeMock.mockReset()
    generateAuthUrlMock.mockReset().mockResolvedValue({ auth_url: 'https://example.test/auth', session_id: 'session' })
    showErrorMock.mockReset()
    showSuccessMock.mockReset()
    showWarningMock.mockReset()
    webSearchConfigMock.mockReset().mockResolvedValue({ enabled: false, providers: [] })
    tlsProfilesMock.mockReset().mockResolvedValue([])
    antigravityMappingMock.mockReset().mockResolvedValue({ 'default-model': 'mapped-model' })
    importCodexSessionMock.mockReset()
    createOpenAICodexPATMock.mockReset().mockResolvedValue({})
    refreshOpenAITokenMock.mockReset()
    startOpenAIDeviceCodeMock.mockReset()
    pollOpenAIDeviceCodeMock.mockReset()
    codexRuntimeMock.mockReset().mockResolvedValue({ execution_available: true, bridge_enabled: false })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('covers capability flags, tier selection, mapping helpers, and no-op handlers', async () => {
    const wrapper = mountModal()
    const vm = wrapper.vm as any
    try {
      expect(vm.headerOverrideAllowVariables).toBe(false)
      vm.form.type = 'apikey'
      expect(vm.headerOverrideAllowVariables).toBe(true)

      vm.form.platform = 'openai'
      vm.accountCategory = 'apikey'
      vm.openaiResponsesWebSocketV2Mode = 'passthrough'
      expect(vm.openaiAPIKeyResponsesWebSocketV2Mode).toBe('passthrough')
      vm.accountCategory = 'oauth-based'
      vm.form.type = 'oauth'
      vm.openaiResponsesWebSocketV2Mode = 'http_bridge'
      expect(vm.openaiOAuthResponsesWebSocketV2Mode).toBe('http_bridge')

      vm.form.platform = 'gemini'
      vm.accountCategory = 'apikey'
      vm.geminiTierAIStudio = 'aistudio_paid'
      expect(vm.geminiSelectedTier).toBe('aistudio_paid')
      vm.accountCategory = 'oauth-based'
      vm.geminiOAuthType = 'google_one'
      vm.geminiTierGoogleOne = 'google_ai_pro'
      expect(vm.geminiSelectedTier).toBe('google_ai_pro')
      vm.geminiOAuthType = 'code_assist'
      vm.geminiTierGcp = 'gcp_enterprise'
      expect(vm.geminiSelectedTier).toBe('gcp_enterprise')
      vm.geminiOAuthType = 'ai_studio'
      expect(vm.geminiSelectedTier).toBe('aistudio_paid')
      vm.form.platform = 'anthropic'
      expect(vm.geminiSelectedTier).toBe('')

      vm.geminiAIStudioOAuthEnabled = false
      vm.geminiOAuthType = 'google_one'
      vm.handleSelectGeminiOAuthType('ai_studio')
      expect(showErrorMock).toHaveBeenCalledWith('admin.accounts.oauth.gemini.aiStudioNotConfigured')
      expect(vm.geminiOAuthType).toBe('google_one')
      vm.geminiAIStudioOAuthEnabled = true
      vm.handleSelectGeminiOAuthType('ai_studio')
      expect(vm.geminiOAuthType).toBe('ai_studio')

      expect(vm.bedrockPresets.length).toBeGreaterThan(0)

      vm.openAICompactModelMappings = []
      vm.addOpenAICompactModelMapping()
      vm.openAICompactModelMappings[0] = { from: 'compact-a', to: 'compact-b' }
      vm.removeOpenAICompactModelMapping(0)
      expect(vm.openAICompactModelMappings).toEqual([])

      vm.antigravityModelMappings = []
      vm.addAntigravityModelMapping()
      vm.antigravityModelMappings[0] = { from: 'x-model', to: 'y-model' }
      vm.addAntigravityPresetMapping('x-model', 'other')
      expect(vm.antigravityModelMappings).toEqual([{ from: 'x-model', to: 'y-model' }])
      vm.addAntigravityPresetMapping('m-model', 'n-model')
      expect(vm.antigravityModelMappings).toHaveLength(2)
      vm.removeAntigravityModelMapping(1)
      expect(vm.antigravityModelMappings).toEqual([{ from: 'x-model', to: 'y-model' }])

      vm.tempUnschedRules = []
      vm.addTempUnschedRule({ error_code: 529, keywords: 'busy', duration_minutes: 10, description: '', scope: 'model' })
      vm.addTempUnschedRule()
      expect(vm.tempUnschedRules).toHaveLength(2)
      expect(vm.tempUnschedRules[1]).toMatchObject({ error_code: null, scope: 'model', duration_minutes: 30 })

      vm.handleValidateSessionToken('ignored-token')
      expect(createAccountMock).not.toHaveBeenCalled()
      vm.handleZhipuLinkCreated()
      expect(showSuccessMock).toHaveBeenCalledWith('admin.accounts.accountCreated')
      expect(wrapper.emitted('created')).toHaveLength(1)
    } finally {
      wrapper.unmount()
    }
  })

  it('loads TLS profiles, falls back on config errors, and applies antigravity default mappings', async () => {
    webSearchConfigMock.mockRejectedValueOnce(new Error('settings offline'))
    tlsProfilesMock.mockResolvedValueOnce([{ id: 7, name: 'Chrome-120' }])
    const wrapper = mountModal()
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      expect(vm.webSearchGlobalEnabled).toBe(false)
      await wrapper.setProps({ show: false })
      vm.form.platform = 'antigravity'
      await wrapper.setProps({ show: true })
      await flushPromises()
      expect(vm.tlsFingerprintProfiles).toEqual([{ id: 7, name: 'Chrome-120' }])
      expect(Array.isArray(vm.antigravityModelMappings)).toBe(true)

      tlsProfilesMock.mockRejectedValueOnce(new Error('profiles offline'))
      await wrapper.setProps({ show: false })
      vm.form.platform = 'antigravity'
      await wrapper.setProps({ show: true })
      await flushPromises()
      expect(vm.tlsFingerprintProfiles).toEqual([])
    } finally {
      wrapper.unmount()
    }
  })

  it('warns for partial metadata and requires explicit antigravity mixed-channel confirmation', async () => {
    syncUpstreamModelsMock.mockResolvedValue({
      models: ['preview-model'],
      warnings: [{ code: 'upstream_model_metadata_partial', message: 'metadata partial' }]
    })
    const wrapper = mountModal()
    try {
      await selectButtonByText(wrapper, 'OpenAI')
      await selectButtonByText(wrapper, 'API Key')
      await wrapper.get('form#create-account-form input[type="text"]').setValue('Partial account')
      await wrapper.get('form#create-account-form input[type="password"]').setValue('test-api-key')
      await wrapper.get('[data-testid="model-whitelist-selector"]').trigger('click')
      await wrapper.get('form#create-account-form').trigger('submit.prevent')
      await flushPromises()
      expect(showWarningMock).toHaveBeenCalledWith('admin.accounts.syncUpstreamModelsMetadataPartial')
    } finally {
      wrapper.unmount()
    }

    createAccountMock.mockClear()
    const mixedWrapper = mountModal()
    const mixedVm = mixedWrapper.vm as any
    try {
      mixedVm.form.platform = 'antigravity'
      mixedVm.accountCategory = 'oauth-based'
      mixedVm.form.name = 'Antigravity OAuth'
      await nextTick()
      checkMixedChannelRiskMock.mockResolvedValueOnce({
        has_risk: true,
        details: { group_name: 'Mixed', current_platform: 'anthropic', other_platform: 'antigravity' }
      })
      await mixedWrapper.get('form#create-account-form').trigger('submit.prevent')
      await flushPromises()
      expect(mixedVm.showMixedChannelWarning).toBe(true)
      expect(mixedVm.step).toBe(1)
      await mixedVm.handleMixedChannelConfirm()
      await flushPromises()
      expect(mixedVm.step).toBe(2)

      mixedVm.form.platform = 'antigravity'
      mixedVm.antigravityMixedChannelConfirmed = false
      checkMixedChannelRiskMock.mockResolvedValueOnce({ has_risk: true })
      const payload = {
        name: 'Direct antigravity',
        platform: 'antigravity',
        type: 'oauth',
        credentials: {},
        extra: {}
      }
      expect(await mixedVm.doCreateAccount(payload)).toBeUndefined()
      expect(createAccountMock).not.toHaveBeenCalled()
      await mixedVm.handleMixedChannelConfirm()
      await flushPromises()
      expect(createAccountMock).toHaveBeenCalledWith(expect.objectContaining({
        name: 'Direct antigravity',
        confirm_mixed_channel_risk: true
      }))
    } finally {
      mixedWrapper.unmount()
    }
  })

  it('handles cookie auth batch success, failure, validation, and advanced extras', async () => {
    const wrapper = mountModal()
    const vm = wrapper.vm as any
    try {
      vm.form.platform = 'anthropic'
      vm.form.name = 'Cookie account'
      vm.form.proxy_id = 3
      vm.addMethod = 'oauth'

      await vm.handleCookieAuth(' \n ')
      expect(exchangeCodeMock).not.toHaveBeenCalled()
      expect(vm.oauth.error.value).toBe('admin.accounts.oauth.pleaseEnterSessionKey')

      vm.tempUnschedEnabled = true
      vm.tempUnschedRules = []
      await vm.handleCookieAuth('session-key')
      expect(showErrorMock).toHaveBeenCalledWith('admin.accounts.tempUnschedulable.rulesInvalid')
      expect(exchangeCodeMock).not.toHaveBeenCalled()

      vm.addMethod = 'setup-token'
      await nextTick()
      vm.tempUnschedRules = [{ error_code: 529, keywords: 'busy', duration_minutes: 30, description: ' load ', scope: 'model' }]
      vm.windowCostEnabled = true
      vm.windowCostLimit = 5
      vm.windowCostStickyReserve = 2
      vm.sessionLimitEnabled = true
      vm.maxSessions = 3
      vm.sessionIdleTimeout = 7
      vm.rpmLimitEnabled = true
      vm.baseRpm = 0
      vm.rpmStickyBuffer = 4
      vm.userMsgQueueMode = 'fifo'
      vm.tlsFingerprintEnabled = true
      vm.tlsFingerprintProfileId = 9
      vm.codexCLITaskOnlyEnabled = true
      vm.sessionIdMaskingEnabled = true
      vm.cacheTTLOverrideEnabled = true
      vm.cacheTTLOverrideTarget = '1h'
      vm.customBaseUrlEnabled = true
      vm.customBaseUrl = ' https://custom.example.test '
      vm.interceptWarmupRequests = true
      exchangeCodeMock
        .mockResolvedValueOnce({ access_token: 'token-1', org_uuid: 'org-1', account_uuid: 'acc-1', email_address: 'one@example.test' })
        .mockRejectedValueOnce({ response: { data: { detail: 'batch boom' } } })

      await vm.handleCookieAuth('key-one\nkey-two')
      expect(exchangeCodeMock).toHaveBeenNthCalledWith(1, '/admin/accounts/setup-token-cookie-auth', {
        session_id: '',
        code: 'key-one',
        proxy_id: 3
      })
      expect(createAccountMock).toHaveBeenCalledOnce()
      const payload = createAccountMock.mock.calls[0]?.[0]
      expect(payload).toMatchObject({
        name: 'Cookie account #1',
        platform: 'anthropic',
        type: 'setup-token',
        extra: {
          org_uuid: 'org-1',
          account_uuid: 'acc-1',
          email_address: 'one@example.test',
          window_cost_limit: 5,
          window_cost_sticky_reserve: 2,
          max_sessions: 3,
          session_idle_timeout_minutes: 7,
          base_rpm: 15,
          rpm_strategy: expect.any(String),
          rpm_sticky_buffer: 4,
          user_msg_queue_mode: 'fifo',
          enable_tls_fingerprint: true,
          tls_fingerprint_profile_id: 9,
          codex_cli_task_only: true,
          session_id_masking_enabled: true,
          cache_ttl_override_enabled: true,
          cache_ttl_override_target: '1h',
          custom_base_url_enabled: true,
          custom_base_url: 'https://custom.example.test'
        }
      })
      expect(payload.credentials).toMatchObject({ access_token: 'token-1', intercept_warmup_requests: true })
      expect(payload.credentials.temp_unschedulable_enabled).toBe(true)
      expect(showSuccessMock).toHaveBeenCalledWith('admin.accounts.oauth.successCreated')
      expect(vm.oauth.error.value).toContain('admin.accounts.oauth.keyAuthFailed')
      expect(wrapper.emitted('created')).toHaveLength(1)

      exchangeCodeMock.mockResolvedValueOnce({ access_token: 'token-only' })
      await vm.handleCookieAuth('single-key')
      expect(createAccountMock).toHaveBeenCalledTimes(2)
      expect(createAccountMock.mock.calls[1]?.[0]?.name).toBe('Cookie account')
      expect(wrapper.emitted('created')).toHaveLength(2)

      exchangeCodeMock.mockRejectedValueOnce({ response: { data: {} } })
      const createdBeforeFailure = wrapper.emitted('created')?.length ?? 0
      await vm.handleCookieAuth('failing-key')
      expect(createAccountMock).toHaveBeenCalledTimes(2)
      expect(wrapper.emitted('created')?.length ?? 0).toBe(createdBeforeFailure)
      expect(vm.oauth.error.value).toBe('admin.accounts.oauth.keyAuthFailed')
    } finally {
      wrapper.unmount()
    }
  })
})

describe('CreateAccountModal remaining OAuth batch and exchange paths', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    authIsSimpleMode.value = true
    createAccountMock.mockReset().mockResolvedValue({ id: 42 })
    syncUpstreamModelsMock.mockReset().mockResolvedValue({ models: [], warnings: [] })
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    showErrorMock.mockReset()
    showSuccessMock.mockReset()
    showWarningMock.mockReset()
    grokCreateFromSSOMock.mockReset()
    grokExchangeCodeMock.mockReset()
    geminiGetCapabilitiesMock.mockReset().mockResolvedValue(null)
    geminiExchangeCodeMock.mockReset()
    antigravityExchangeCodeMock.mockReset()
    antigravityRefreshTokenMock.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('imports Grok SSO batches with partial-failure diagnostics and closes only on full success', async () => {
    const wrapper = mountModal()
    const vm = wrapper.vm as any
    try {
      vm.form.platform = 'grok'
      await vm.handleGrokImportSSO(' \n ')
      expect(grokCreateFromSSOMock).not.toHaveBeenCalled()

      vm.grokOAuthCustomBaseUrlEnabled = true
      vm.grokOAuthBaseUrl = 'file:///tmp'
      await vm.handleGrokImportSSO('sso-one')
      expect(grokCreateFromSSOMock).not.toHaveBeenCalled()
      vm.grokOAuthCustomBaseUrlEnabled = false

      vm.tempUnschedEnabled = true
      vm.tempUnschedRules = []
      await vm.handleGrokImportSSO('sso-one')
      expect(grokCreateFromSSOMock).not.toHaveBeenCalled()
      expect(vm.grokOAuth.loading.value).toBe(false)
      vm.tempUnschedEnabled = false

      grokCreateFromSSOMock.mockResolvedValueOnce({
        created: [{ index: 1, name: 'one' }],
        failed: [{ index: 2, error: 'token rejected' }]
      })
      await vm.handleGrokImportSSO(' sso-one \n\n sso-two ')
      expect(grokCreateFromSSOMock).toHaveBeenCalledOnce()
      expect(grokCreateFromSSOMock.mock.calls[0][0].sso_tokens).toEqual(['sso-one', 'sso-two'])
      expect(grokCreateFromSSOMock.mock.calls[0][0].name).toBeUndefined()
      expect(showWarningMock).toHaveBeenCalledWith('admin.accounts.oauth.batchPartialSuccess')
      expect(vm.grokOAuth.error.value).toBe('#2: token rejected')
      expect(wrapper.emitted('created')).toHaveLength(1)
      expect(wrapper.emitted('close')).toBeUndefined()

      grokCreateFromSSOMock.mockResolvedValueOnce({ created: [], failed: [] })
      await vm.handleGrokImportSSO('sso-three')
      expect(vm.grokOAuth.error.value).toBe('admin.accounts.oauth.grok.failedToConvertSSO')
      expect(showErrorMock).toHaveBeenLastCalledWith('admin.accounts.oauth.batchFailed')

      grokCreateFromSSOMock.mockRejectedValueOnce({})
      await vm.handleGrokImportSSO('sso-four')
      expect(vm.grokOAuth.error.value).toBe('admin.accounts.oauth.grok.failedToConvertSSO')
      expect(showErrorMock).toHaveBeenLastCalledWith('admin.accounts.oauth.grok.failedToConvertSSO')

      grokCreateFromSSOMock.mockResolvedValueOnce({ created: [{ index: 1 }], failed: [] })
      await vm.handleGrokImportSSO('single')
      expect(showSuccessMock).toHaveBeenCalledWith('admin.accounts.accountCreated')
      expect(wrapper.emitted('created')).toHaveLength(2)
      expect(wrapper.emitted('close')).toHaveLength(1)
    } finally {
      wrapper.unmount()
    }
  })

  it('validates Antigravity refresh-token batches and preserves single vs multi-token names', async () => {
    const wrapper = mountModal()
    const vm = wrapper.vm as any
    try {
      vm.form.platform = 'antigravity'
      vm.form.name = 'AG import'
      vm.form.proxy_id = 5
      await vm.handleAntigravityValidateRT('  \n ')
      expect(antigravityRefreshTokenMock).not.toHaveBeenCalled()

      antigravityRefreshTokenMock.mockRejectedValueOnce({ response: { data: { detail: 'invalid token' } } })
      antigravityRefreshTokenMock.mockResolvedValueOnce({ access_token: 'ag-access', refresh_token: 'ag-rt', email: 'ag@example.test' })
      await vm.handleAntigravityValidateRT('bad-token\n good-token ')
      expect(antigravityRefreshTokenMock).toHaveBeenNthCalledWith(1, 'bad-token', 5)
      expect(antigravityRefreshTokenMock).toHaveBeenNthCalledWith(2, 'good-token', 5)
      expect(createAccountMock).toHaveBeenCalledOnce()
      expect(createAccountMock.mock.calls[0][0]).toMatchObject({
        name: 'AG import #2',
        platform: 'antigravity',
        type: 'oauth',
        proxy_id: 5,
        credentials: { access_token: 'ag-access', refresh_token: 'ag-rt' }
      })
      expect(showWarningMock).toHaveBeenCalledWith('admin.accounts.oauth.batchPartialSuccess')
      expect(vm.antigravityOAuth.error.value).toBe('#1: invalid token')
      expect(wrapper.emitted('created')).toHaveLength(1)
      expect(vm.antigravityOAuth.loading.value).toBe(false)

      antigravityRefreshTokenMock.mockReset()
      antigravityRefreshTokenMock.mockRejectedValueOnce({})
      await vm.handleAntigravityValidateRT('only-fails')
      expect(vm.antigravityOAuth.error.value).toBe(
        '#1: admin.accounts.oauth.antigravity.failedToValidateRT'
      )
      expect(showErrorMock).toHaveBeenCalledWith('admin.accounts.oauth.batchFailed')

      const throwSpy = vi.spyOn(vm.antigravityOAuth, 'validateRefreshToken')
        .mockRejectedValueOnce({})
      await vm.handleAntigravityValidateRT('throws')
      expect(vm.antigravityOAuth.error.value).toBe('#1: Unknown error')
      throwSpy.mockRestore()

      antigravityRefreshTokenMock.mockReset()
      antigravityRefreshTokenMock.mockResolvedValueOnce({ access_token: 'single-access', refresh_token: 'single-rt' })
      await vm.handleAntigravityValidateRT('single-token')
      expect(createAccountMock).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'AG import' }))
      expect(showSuccessMock).toHaveBeenCalledWith('admin.accounts.accountCreated')
      expect(wrapper.emitted('created')).toHaveLength(2)
      expect(wrapper.emitted('close')).toHaveLength(1)
    } finally {
      wrapper.unmount()
    }
  })

  it('exchanges Gemini authorization codes with the selected OAuth type and tier', async () => {
    const wrapper = mountModal()
    const vm = wrapper.vm as any
    try {
      vm.form.platform = 'gemini'
      vm.accountCategory = 'oauth-based'
      vm.form.name = 'Gemini OAuth'
      vm.form.proxy_id = 3
      vm.geminiOAuthType = 'code_assist'
      vm.geminiTierGcp = 'gcp_enterprise'
      await vm.handleGeminiExchange('')
      await vm.handleGeminiExchange('code')
      expect(geminiExchangeCodeMock).not.toHaveBeenCalled()

      vm.geminiOAuth.sessionId.value = 'gem-session'
      await vm.handleGeminiExchange('code')
      expect(geminiExchangeCodeMock).not.toHaveBeenCalled()
      expect(vm.geminiOAuth.error.value).toBe('admin.accounts.oauth.authFailed')
      expect(showErrorMock).toHaveBeenLastCalledWith('admin.accounts.oauth.authFailed')

      vm.geminiOAuth.state.value = 'gem-state'
      geminiExchangeCodeMock.mockResolvedValueOnce({
        access_token: 'gem-access',
        refresh_token: 'gem-refresh',
        token_type: 'Bearer',
        expires_at: 1700000000,
        scope: 'scope',
        project_id: 'proj',
        oauth_type: 'code_assist',
        tier_id: 'gcp_enterprise',
        extra: { source: 'gemini' }
      })
      await vm.handleGeminiExchange(' auth-code ')
      expect(geminiExchangeCodeMock).toHaveBeenCalledWith({
        code: 'auth-code',
        session_id: 'gem-session',
        state: 'gem-state',
        proxy_id: 3,
        oauth_type: 'code_assist',
        tier_id: 'gcp_enterprise'
      })
      expect(createAccountMock).toHaveBeenCalledWith(expect.objectContaining({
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
          tier_id: 'gcp_enterprise'
        }),
        extra: { source: 'gemini' }
      }))
      expect(showSuccessMock).toHaveBeenCalledWith('admin.accounts.accountCreated')
      expect(wrapper.emitted('created')).toHaveLength(1)

      const exchangeSpy = vi.spyOn(vm.geminiOAuth, 'exchangeAuthCode')
        .mockRejectedValueOnce({ response: { data: { detail: 'gemini rejected' } } })
      await vm.handleGeminiExchange('second-code')
      expect(vm.geminiOAuth.error.value).toBe('gemini rejected')
      expect(showErrorMock).toHaveBeenLastCalledWith('gemini rejected')
      exchangeSpy.mockRestore()

      const fallbackSpy = vi.spyOn(vm.geminiOAuth, 'exchangeAuthCode')
        .mockRejectedValueOnce({})
      await vm.handleGeminiExchange('third-code')
      expect(vm.geminiOAuth.error.value).toBe('admin.accounts.oauth.authFailed')
      fallbackSpy.mockRestore()

      geminiExchangeCodeMock.mockResolvedValueOnce(null)
      await vm.handleGeminiExchange('null-code')
      expect(createAccountMock).toHaveBeenCalledTimes(1)
      expect(vm.geminiOAuth.loading.value).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('exchanges Antigravity authorization codes with project, warmup, and mapping credentials', async () => {
    const wrapper = mountModal()
    const vm = wrapper.vm as any
    try {
      vm.form.platform = 'antigravity'
      await flushPromises()
      vm.accountCategory = 'oauth-based'
      vm.form.name = 'Antigravity OAuth'
      vm.form.proxy_id = 4
      vm.antigravityProjectId = 'configured-project'
      vm.interceptWarmupRequests = true
      vm.antigravityModelMappings = [{ from: 'm1', to: 't1' }, { from: '', to: '' }]
      await vm.handleAntigravityExchange('code')
      expect(antigravityExchangeCodeMock).not.toHaveBeenCalled()

      vm.antigravityOAuth.sessionId.value = 'ag-session'
      await vm.handleAntigravityExchange('code')
      expect(antigravityExchangeCodeMock).not.toHaveBeenCalled()
      expect(vm.antigravityOAuth.error.value).toBe('admin.accounts.oauth.authFailed')
      expect(showErrorMock).toHaveBeenLastCalledWith('admin.accounts.oauth.authFailed')

      vm.antigravityOAuth.state.value = 'ag-state'
      antigravityExchangeCodeMock.mockResolvedValueOnce({
        access_token: 'ag-access',
        refresh_token: 'ag-refresh',
        token_type: 'Bearer',
        expires_at: 1700000001,
        project_id: 'token-project',
        email: 'ag@example.test',
        plan_type: 'pro'
      })
      await vm.handleAntigravityExchange(' auth-code ')
      expect(antigravityExchangeCodeMock).toHaveBeenCalledWith({
        code: 'auth-code',
        session_id: 'ag-session',
        state: 'ag-state',
        proxy_id: 4
      })
      expect(createAccountMock).toHaveBeenCalledWith(expect.objectContaining({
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
          model_mapping: { m1: 't1' }
        })
      }))
      expect(showSuccessMock).toHaveBeenCalledWith('admin.accounts.accountCreated')
      expect(wrapper.emitted('created')).toHaveLength(1)

      const exchangeSpy = vi.spyOn(vm.antigravityOAuth, 'exchangeAuthCode')
        .mockRejectedValueOnce({ response: { data: { detail: 'antigravity rejected' } } })
      await vm.handleAntigravityExchange('second-code')
      expect(vm.antigravityOAuth.error.value).toBe('antigravity rejected')
      expect(showErrorMock).toHaveBeenLastCalledWith('antigravity rejected')
      exchangeSpy.mockRestore()

      const fallbackSpy = vi.spyOn(vm.antigravityOAuth, 'exchangeAuthCode')
        .mockRejectedValueOnce({})
      await vm.handleAntigravityExchange('third-code')
      expect(vm.antigravityOAuth.error.value).toBe('admin.accounts.oauth.authFailed')
      fallbackSpy.mockRestore()
    } finally {
      wrapper.unmount()
    }
  })
})
