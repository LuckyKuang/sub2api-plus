import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, nextTick } from 'vue'
import DateTimePicker from '@/components/common/DateTimePicker.vue'
import OllamaCloudUsageSettings from '../OllamaCloudUsageSettings.vue'
import { flushPromises, mount } from '@vue/test-utils'
import {
  BUILTIN_PLATFORM_CATALOG,
  resetPlatformCatalog,
  setPlatformCatalog
} from '@/constants/platformCatalog'

const { updateAccountMock, checkMixedChannelRiskMock, authIsSimpleMode, getAccountMock, syncModelsMock, showErrorMock, showSuccessMock, showWarningMock, tlsProfilesListMock, webSearchConfigMock } = vi.hoisted(() => ({
  updateAccountMock: vi.fn(),
  checkMixedChannelRiskMock: vi.fn(),
  getAccountMock: vi.fn(),
  syncModelsMock: vi.fn(),
  showErrorMock: vi.fn(),
  showSuccessMock: vi.fn(),
  showWarningMock: vi.fn(),
  tlsProfilesListMock: vi.fn().mockResolvedValue([]),
  webSearchConfigMock: vi.fn().mockResolvedValue({ enabled: false, providers: [] }),
  authIsSimpleMode: { value: true }
}))

vi.mock('@/components/account/OutboundIdentityEditor.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/account/CodexCLIEditor.vue', () => ({ default: {
  setup: (_props: unknown, { expose }: { expose: (methods: Record<string, unknown>) => void }) => {
    expose({ prepareSave: () => null })
    return () => null
  },
} }))

vi.mock('@/stores/app', () => ({
  useAppStore: () => ({
    showError: showErrorMock,
    showSuccess: showSuccessMock,
    showWarning: showWarningMock,
    showInfo: vi.fn()
  })
}))

vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({
    get isSimpleMode() {
      return authIsSimpleMode.value
    }
  })
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    accounts: {
      update: updateAccountMock,
      checkMixedChannelRisk: checkMixedChannelRiskMock,
      getById: getAccountMock,
      syncUpstreamModels: syncModelsMock
    },
    settings: {
      getWebSearchEmulationConfig: webSearchConfigMock,
      getSettings: vi.fn().mockResolvedValue({})
    },
    tlsFingerprintProfiles: {
      list: tlsProfilesListMock
    }
  }
}))

vi.mock('@/api/admin/accounts', () => ({
  getAntigravityDefaultModelMapping: vi.fn()
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string) => key
    })
  }
})

import EditAccountModal from '../EditAccountModal.vue'

const BaseDialogStub = defineComponent({
  name: 'BaseDialog',
  props: {
    show: {
      type: Boolean,
      default: false
    }
  },
  template: '<div v-if="show"><slot /><slot name="footer" /></div>'
})

const ModelWhitelistSelectorStub = defineComponent({
  name: 'ModelWhitelistSelector',
  props: {
    modelMappings: { type: Array, default: () => [] },
    modelValue: {
      type: Array,
      default: () => []
    }
  },
  emits: ['update:modelValue'],
  template: `
    <div>
      <button
        type="button"
        data-testid="rewrite-to-snapshot"
        @click="$emit('update:modelValue', ['gpt-5.2-2025-12-11'])"
      >
        rewrite
      </button>
      <span data-testid="model-whitelist-value">
        {{ Array.isArray(modelValue) ? modelValue.join(',') : '' }}
      </span>
    </div>
  `
})

const SelectStub = defineComponent({
  name: 'SelectStub',
  props: {
    modelValue: {
      type: [String, Number, Boolean, null],
      default: ''
    },
    options: {
      type: Array,
      default: () => []
    }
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
  `
})

const GroupSelectorStub = defineComponent({
  name: 'GroupSelector',
  props: {
    modelValue: {
      type: Array,
      default: () => []
    }
  },
  emits: ['update:modelValue'],
  template: `
    <div data-testid="group-selector">
      <button
        type="button"
        data-testid="set-shadow-group"
        @click="$emit('update:modelValue', [7])"
      >
        group
      </button>
    </div>
  `
})

function buildAccount() {
  return {
    id: 1,
    name: 'OpenAI Key',
    notes: '',
    platform: 'openai',
    type: 'apikey',
    credentials: {
      api_key: 'sk-test',
      base_url: 'https://api.openai.com',
      model_mapping: {
        'gpt-5.2': 'gpt-5.2'
      }
    },
    extra: {},
    proxy_id: null,
    concurrency: 1,
    priority: 1,
    rate_multiplier: 1,
    status: 'active',
    group_ids: [],
    expires_at: null,
    auto_pause_on_expired: false
  } as any
}

function buildOpenAISparkShadowAccount() {
  const account = buildAccount()
  return {
    ...account,
    id: 4,
    name: 'OpenAI Spark Shadow',
    type: 'oauth',
    parent_account_id: 1,
    credentials: {
      access_token: 'parent-access-token',
      refresh_token: 'parent-refresh-token',
      api_key: 'sk-parent',
      base_url: 'https://api.openai.com',
      model_mapping: {
        'gpt-5.3-codex-spark': 'gpt-5.3-codex-spark'
      },
      compact_model_mapping: {
        'gpt-5.3-codex-spark': 'gpt-5.3-codex-spark-compact'
      }
    },
    group_ids: []
  } as any
}

function buildVertexAccount() {
  return {
    id: 2,
    name: 'Vertex SA',
    notes: '',
    platform: 'gemini',
    type: 'service_account',
    credentials: {
      service_account_json: '{"type":"service_account","client_email":"sa@example.iam.gserviceaccount.com","private_key":"-----BEGIN PRIVATE KEY-----\\nMIIE\\n-----END PRIVATE KEY-----\\n"}',
      project_id: 'demo-project',
      client_email: 'sa@example.iam.gserviceaccount.com',
      location: 'us-central1',
      tier_id: 'vertex'
    },
    extra: {},
    proxy_id: null,
    concurrency: 1,
    priority: 1,
    rate_multiplier: 1,
    status: 'active',
    group_ids: [],
    expires_at: null,
    auto_pause_on_expired: false
  } as any
}

function buildAntigravityAccount(projectId = 'configured-project') {
  return {
    id: 3,
    name: 'Antigravity OAuth',
    notes: '',
    platform: 'antigravity',
    type: 'oauth',
    credentials: {
      antigravity_project_id: projectId,
      model_mapping: {
        'gemini-2.5-flash': 'gemini-2.5-flash'
      }
    },
    extra: {},
    proxy_id: null,
    concurrency: 1,
    priority: 1,
    rate_multiplier: 1,
    status: 'active',
    group_ids: [],
    expires_at: null,
    auto_pause_on_expired: false
  } as any
}

function buildGrokOAuthAccount() {
  return {
    id: 5,
    name: 'Grok OAuth',
    notes: '',
    platform: 'grok',
    type: 'oauth',
    credentials: {
      refresh_token: 'grok-rt',
      base_url: 'https://api.x.ai/v1',
      model_mapping: {
        'grok-latest': 'grok-4.3'
      }
    },
    extra: {},
    proxy_id: null,
    concurrency: 1,
    priority: 1,
    rate_multiplier: 1,
    status: 'active',
    group_ids: [],
    expires_at: null,
    auto_pause_on_expired: false
  } as any
}

function buildGrokAPIKeyAccount() {
  return {
    ...buildAccount(),
    id: 6,
    name: 'Grok API Key',
    platform: 'grok',
    credentials: {},
    credentials_status: { has_api_key: true },
    concurrency: 2
  } as any
}

function buildOpenAISetupTokenAccount() {
  return {
    ...buildAccount(),
    type: 'setup-token',
    extra: {
      openai_oauth_responses_websockets_v2_mode: 'ctx_pool',
      openai_oauth_responses_websockets_v2_enabled: true
    }
  } as any
}

function buildOpenAIOAuthParentAccount() {
  return {
    ...buildAccount(),
    id: 7,
    name: 'OpenAI OAuth Parent',
    type: 'oauth',
    parent_account_id: null,
    credentials: { access_token: 'oauth-token' },
    extra: {}
  } as any
}

function mountModal(account = buildAccount(), renderGroupSelector = false, extraStubs: Record<string, any> = {}) {
  return mount(EditAccountModal, {
    props: {
      show: true,
      account,
      proxies: [],
      groups: []
    },
    global: {
      stubs: {
        BaseDialog: BaseDialogStub,
        Select: SelectStub,
        Icon: true,
        ProxySelector: true,
        GroupSelector: renderGroupSelector ? false : GroupSelectorStub,
        ModelWhitelistSelector: ModelWhitelistSelectorStub,
        ...extraStubs
      }
    }
  })
}

describe('EditAccountModal', () => {
  it('ignores duplicate submits while the account update is pending', async () => {
    const account = buildAccount()
    let resolveUpdate!: (value: typeof account) => void
    getAccountMock.mockReset().mockResolvedValue(account)
    updateAccountMock.mockReset().mockReturnValueOnce(new Promise(resolve => { resolveUpdate = resolve }))
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    const wrapper = mountModal(account)
    await flushPromises()
    await nextTick()
    const first = (wrapper.vm as any).handleSubmit()
    const duplicate = (wrapper.vm as any).handleSubmit()
    await vi.waitFor(() => expect(updateAccountMock).toHaveBeenCalledTimes(1))
    resolveUpdate(account)
    await Promise.all([first, duplicate])
    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it.each(['oauth', 'apikey'])('edits and clears StepFun %s restrictions while preserving credentials', async type => {
    const account = buildAccount()
    account.platform = 'stepfun'
    account.type = type
    account.credentials = { api_key: 'step-key', oauth_provider: 'stepfun', oauth_region: 'global', region: 'global', account_mode: 'coding', api_protocol: 'chat_completions', base_url: 'https://api.stepfun.ai/step_plan/v1', model_mapping: { 'step-3.7-flash': 'step-3.7-flash' } }
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    const wrapper = mountModal(account)
    const selector = wrapper.getComponent(ModelWhitelistSelectorStub)
    expect(selector.props('modelValue')).toEqual(['step-3.7-flash'])
    selector.vm.$emit('update:modelValue', ['step-other-chat'])
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    expect(updateAccountMock.mock.calls[0][1].credentials).toMatchObject({ oauth_region: 'global', model_mapping: { 'step-other-chat': 'step-other-chat' } })
    selector.vm.$emit('update:modelValue', [])
    await nextTick()
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(updateAccountMock).toHaveBeenCalledTimes(2)
    expect(updateAccountMock.mock.calls[1][1].credentials.model_mapping).toBeUndefined()
    updateAccountMock.mockRejectedValueOnce({ response: { data: { detail: 'save refused' } } })
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(updateAccountMock).toHaveBeenCalledTimes(3)
    expect(wrapper.emitted('updated')).toHaveLength(2)
    expect(wrapper.emitted('close')).toHaveLength(2)
    expect(showErrorMock).toHaveBeenCalledWith('admin.accounts.failedToUpdate')
    expect(showErrorMock).not.toHaveBeenCalledWith('save refused')
    wrapper.unmount()
  })
  it('preserves the StepFun international endpoint on reload and when switching to Step Plan', async () => {
    const account = buildAccount()
    account.platform = 'stepfun'
    account.credentials = { api_key: 'step-key', region: 'global', account_mode: 'payg', api_protocol: 'chat_completions', base_url: 'https://api.stepfun.ai/v1' }
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    const wrapper = mountModal(account)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    expect(updateAccountMock.mock.calls[0][1].credentials).toMatchObject(account.credentials)
    expect(wrapper.findAll('button').some(button => button.text().includes('admin.accounts.cnProviders.apiProtocol.adaptive'))).toBe(false)
    await wrapper.findAll('button').find(button => button.text().includes('admin.accounts.cnProviders.accountMode.coding'))!.trigger('click')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    expect(updateAccountMock.mock.calls[1][1].credentials).toMatchObject({
      region: 'global', account_mode: 'coding', api_protocol: 'chat_completions', base_url: 'https://api.stepfun.ai/step_plan/v1'
    })
    wrapper.unmount()
  })

  it.each(['oauth', 'apikey'])('uses backend passthrough precedence and clears legacy fields for %s', async (type) => {
    for (const [extra, enabled] of [
      [{ openai_passthrough: false, openai_oauth_passthrough: true }, false],
      [{ openai_passthrough: true, openai_oauth_passthrough: false }, true],
      [{ openai_oauth_passthrough: true }, true],
      [{ openai_passthrough: 'invalid', openai_oauth_passthrough: true }, true],
      [{ openai_passthrough: false }, false],
      [{ openai_oauth_passthrough: 'true' }, false],
      [{}, false]
    ] as const) {
      const account = type === 'oauth' ? buildOpenAIOAuthParentAccount() : buildAccount()
      account.extra = { ...extra }
      updateAccountMock.mockReset().mockResolvedValue(account)
      checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
      const wrapper = mountModal(account)
      await wrapper.get('form#edit-account-form').trigger('submit.prevent')
      await vi.waitFor(() => expect(updateAccountMock).toHaveBeenCalledTimes(1))
      const saved = updateAccountMock.mock.calls[0]?.[1]?.extra
      expect(saved.openai_passthrough === true).toBe(enabled)
      expect(saved).not.toHaveProperty('openai_oauth_passthrough')
      wrapper.unmount()
    }
  })

  beforeEach(() => {
    authIsSimpleMode.value = true
  })

  afterEach(() => vi.useRealTimers())

  it.each(['apikey', 'oauth'])('can opt a passthrough %s account into model filtering without changing groups', async (type) => {
    const account = buildAccount()
    account.type = type
    account.extra = { openai_passthrough: true }
    account.group_ids = [17]
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    const wrapper = mountModal(account)

    expect(wrapper.findComponent(ModelWhitelistSelectorStub).exists()).toBe(false)
    await wrapper.get('[data-testid="edit-openai-passthrough-model-filter"]').setValue(true)
    await wrapper.get('[data-testid="rewrite-to-snapshot"]').trigger('click')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    const payload = updateAccountMock.mock.calls[0]?.[1]
    expect(payload.extra.openai_passthrough).toBe(true)
    expect(payload.extra.openai_passthrough_model_filter).toBe(true)
    expect(payload.credentials.model_mapping).toEqual({ 'gpt-5.2-2025-12-11': 'gpt-5.2-2025-12-11' })
    expect(payload.group_ids).toEqual([17])
    wrapper.unmount()
  })

  it('loads the saved model filter and removes it when passthrough is disabled', async () => {
    const account = buildAccount()
    account.extra = { openai_passthrough: true, openai_passthrough_model_filter: true }
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    const wrapper = mountModal(account)

    expect(wrapper.get<HTMLInputElement>('[data-testid="edit-openai-passthrough-model-filter"]').element.checked).toBe(true)
    expect(wrapper.findComponent(ModelWhitelistSelectorStub).exists()).toBe(true)
    await wrapper.get('[data-testid="edit-openai-passthrough-toggle"]').trigger('click')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).not.toHaveProperty('openai_passthrough_model_filter')
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials.model_mapping).toEqual(account.credentials.model_mapping)
    wrapper.unmount()
  })

  it('passes existing non-identity mappings to the whitelist selector and preserves them on save', async () => {
    const account = buildAccount()
    account.credentials.model_mapping = { 'gpt-5.2': 'gpt-5.2', 'gpt-latest': 'deepseek-chat' }
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    const wrapper = mountModal(account)
    expect(wrapper.getComponent(ModelWhitelistSelectorStub).props('modelMappings')).toEqual([
      { from: 'gpt-latest', to: 'deepseek-chat' }
    ])
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials?.model_mapping).toEqual(account.credentials.model_mapping)
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true, account: { ...account } })
    expect(wrapper.getComponent(ModelWhitelistSelectorStub).props('modelMappings')).toEqual([
      { from: 'gpt-latest', to: 'deepseek-chat' }
    ])
  })

  it('sets expiry presets from now instead of extending the saved expiry', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2028-02-29T12:34:00'))
    const account = buildAccount()
    account.expires_at = new Date('2030-06-15T09:00:00').getTime() / 1000
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    const wrapper = mountModal(account)
    const input = wrapper.get<HTMLInputElement>('input[type="datetime-local"]')

    for (const [label, expected] of [
      ['payment.oneMonth', '2028-03-29T12:34'],
      ['payment.oneYear', '2029-02-28T12:34'],
    ]) {
      const button = wrapper.findAll('button').find((candidate) => candidate.text() === label)!
      expect(button.attributes('type')).toBe('button')
      await button.trigger('click')
      expect(input.element.value).toBe(expected)
      expect(updateAccountMock).not.toHaveBeenCalled()
    }

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    expect(updateAccountMock.mock.calls[0]?.[1]?.expires_at).toBe(new Date('2029-02-28T12:34:00').getTime() / 1000)
    wrapper.unmount()
  })

  it('can clear a selected expiry preset before saving the account', async () => {
    const account = buildAccount()
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    const wrapper = mountModal(account)
    const button = wrapper.findAll('button').find((candidate) => candidate.text() === 'payment.oneYear')!
    await button.trigger('click')
    const input = wrapper.get<HTMLInputElement>('input[type="datetime-local"]')
    expect(input.element.value).not.toBe('')
    await wrapper.getComponent(DateTimePicker).setValue('')

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    expect(updateAccountMock.mock.calls[0]?.[1]?.expires_at).toBe(0)
    wrapper.unmount()
  })

  it('allows removing assigned inactive groups and undoing the selection before saving', async () => {
    authIsSimpleMode.value = false
    const account = buildAccount()
    const activeGroup = {
      id: 1,
      name: 'Active group',
      platform: 'openai',
      status: 'active',
      subscription_type: 'standard',
      rate_multiplier: 1
    }
    const inactiveGroup = { ...activeGroup, id: 2, name: 'Paused group', status: 'inactive' }
    account.group_ids = [1, 2]
    account.groups = [
      { ...activeGroup, name: 'Outdated name' },
      inactiveGroup,
      inactiveGroup,
      { ...inactiveGroup, id: 3, name: 'Unassigned paused group' }
    ]
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account, true)
    await wrapper.setProps({ groups: [activeGroup] as any })
    const selector = wrapper.get('[data-tour="account-form-groups"]')
    expect(selector.findAll('input[type="checkbox"]').map(input => input.attributes('value')))
      .toEqual(['1', '2'])
    expect(selector.text()).toContain('Active group')
    expect(selector.text()).not.toContain('Outdated name')
    const pausedCheckbox = selector.get<HTMLInputElement>('input[value="2"]')
    expect(pausedCheckbox.element.checked).toBe(true)

    await pausedCheckbox.setValue(false)
    expect(selector.get<HTMLInputElement>('input[value="2"]').element.checked).toBe(false)
    await pausedCheckbox.setValue(true)
    expect(pausedCheckbox.element.checked).toBe(true)
    await pausedCheckbox.setValue(false)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.group_ids).toEqual([1])
    expect(account.group_ids).toEqual([1, 2])
  })

  it('reopening the same account rehydrates the OpenAI whitelist from props', async () => {
    const account = buildAccount()
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)

    expect(wrapper.get('[data-testid="model-whitelist-value"]').text()).toBe('gpt-5.2')

    await wrapper.get('[data-testid="rewrite-to-snapshot"]').trigger('click')
    expect(wrapper.get('[data-testid="model-whitelist-value"]').text()).toBe('gpt-5.2-2025-12-11')

    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })

    expect(wrapper.get('[data-testid="model-whitelist-value"]').text()).toBe('gpt-5.2')

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials?.model_mapping).toEqual({
      'gpt-5.2': 'gpt-5.2'
    })
  })

  it('preserves OpenCode Zen account type and endpoints on submit', async () => {
    const account = buildAccount()
    account.platform = 'opencode_go'
    account.credentials = {
      api_key: 'sk-opencode',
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
        { pattern: 'qwen*', protocol: 'anthropic' }
      ]
    }
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })

    const wrapper = mountModal(account)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials).toMatchObject({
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
        { pattern: 'qwen*', protocol: 'anthropic' }
      ]
    })
  })

  it('edits the Ollama Cloud monthly credit in credits mode', async () => {
    const account = buildAccount()
    account.platform = 'ollama_cloud'
    account.credentials = {
      api_key: 'sk-ollama',
      account_mode: 'ollama_credits',
      api_protocol: 'chat_completions',
      base_url: 'https://ollama.com/v1',
      monthly_credit_usd: 60
    }
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })

    const wrapper = mountModal(account)
    const input = wrapper.get('[data-testid="edit-ollama-monthly-credit-usd"]')
    expect((input.element as HTMLInputElement).value).toBe('60')
    await input.setValue('300')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials).toMatchObject({
      account_mode: 'ollama_credits',
      monthly_credit_usd: 300
    })
  })

  it('drops the Ollama Cloud monthly credit in legacy mode', async () => {
    const account = buildAccount()
    account.platform = 'ollama_cloud'
    account.credentials = {
      api_key: 'sk-ollama',
      account_mode: 'ollama_legacy',
      api_protocol: 'chat_completions',
      base_url: 'https://ollama.com/v1',
      monthly_credit_usd: 60
    }
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })

    const wrapper = mountModal(account)
    expect(wrapper.find('[data-testid="edit-ollama-monthly-credit-usd"]').exists()).toBe(false)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    const credentials = updateAccountMock.mock.calls[0]?.[1]?.credentials
    expect(credentials).toMatchObject({ account_mode: 'ollama_legacy' })
    expect('monthly_credit_usd' in credentials).toBe(false)
  })

  it('treats a legacy OpenCode account without account_mode as GO', async () => {
    const account = buildAccount()
    account.platform = 'opencode_go'
    account.credentials = {
      api_key: 'sk-opencode',
      api_protocol: 'adaptive',
      base_url: 'https://opencode.ai/zen/go/v1',
      api_base_urls: {
        chat_completions: 'https://opencode.ai/zen/go/v1',
        anthropic: 'https://opencode.ai/zen/go',
        responses: 'https://opencode.ai/zen/go/v1'
      }
    }
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })

    const wrapper = mountModal(account)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials).toMatchObject({
      account_mode: 'go',
      api_protocol: 'adaptive',
      base_url: 'https://opencode.ai/zen/go/v1'
    })
  })

  describe('providers using the generic form', () => {
    beforeEach(() => {
      setPlatformCatalog({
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
                    anthropic: 'https://api.acme-router.example/provider'
                  },
                  protocol_rules: [{ pattern: 'claude-*', protocol: 'anthropic' }]
                },
                {
                  mode: 'team',
                  base_urls: {
                    chat_completions: 'https://team.acme-router.example/provider/v1',
                    anthropic: 'https://team.acme-router.example/provider'
                  },
                  protocol_rules: [{ pattern: 'sonnet-*', protocol: 'anthropic' }]
                }
              ]
            }
          }
        ],
        composite_precedence: [...BUILTIN_PLATFORM_CATALOG.composite_precedence, 'acme_router']
      })
      checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    })

    afterEach(() => {
      resetPlatformCatalog()
    })

    function commandCodeAccount() {
      const account = buildAccount()
      account.platform = 'acme_router'
      account.credentials = {
        api_key: 'sk-cc',
        account_mode: 'standard',
        api_protocol: 'adaptive',
        base_url: 'https://relay.example.com/v1',
        api_base_urls: {
          chat_completions: 'https://relay.example.com/v1',
          anthropic: 'https://relay.example.com'
        },
        protocol_rules: [{ pattern: 'custom-*', protocol: 'anthropic' }]
      }
      updateAccountMock.mockReset().mockResolvedValue(account)
      return account
    }

    it('preserves stored endpoints and rules on submit', async () => {
      const wrapper = mountModal(commandCodeAccount())
      await wrapper.get('form#edit-account-form').trigger('submit.prevent')

      expect(updateAccountMock).toHaveBeenCalledTimes(1)
      expect(updateAccountMock.mock.calls[0]?.[1]?.credentials).toMatchObject({
        account_mode: 'standard',
        api_protocol: 'adaptive',
        base_url: 'https://relay.example.com/v1',
        api_base_urls: {
          chat_completions: 'https://relay.example.com/v1',
          anthropic: 'https://relay.example.com'
        },
        protocol_rules: [{ pattern: 'custom-*', protocol: 'anthropic' }]
      })
      expect(updateAccountMock.mock.calls[0]?.[1]?.credentials?.api_base_urls).not.toHaveProperty('responses')
    })

    it('offers the provider modes and keeps customised endpoints when switching mode', async () => {
      const wrapper = mountModal(commandCodeAccount())
      const modeButtons = wrapper.get('[data-testid="edit-generic-account-mode"]').findAll('button')
      expect(modeButtons.map(button => button.text())).toEqual(['standard', 'team'])
      await modeButtons[1].trigger('click')
      await wrapper.get('form#edit-account-form').trigger('submit.prevent')

      expect(updateAccountMock.mock.calls[0]?.[1]?.credentials).toMatchObject({
        account_mode: 'team',
        // 自定义端点与规则不是上一模式的默认值，切换模式时保留。
        api_base_urls: {
          chat_completions: 'https://relay.example.com/v1',
          anthropic: 'https://relay.example.com'
        },
        protocol_rules: [{ pattern: 'custom-*', protocol: 'anthropic' }]
      })
    })
  })

  it('preserves adaptive Kimi Responses endpoint on submit', async () => {
    const account = buildAccount()
    account.platform = 'kimi'
    account.credentials = {
      api_key: 'sk-kimi',
      account_mode: 'payg',
      api_protocol: 'adaptive',
      base_url: 'https://api.moonshot.cn/v1',
      api_base_urls: {
        chat_completions: 'https://api.moonshot.cn/v1',
        anthropic: 'https://api.moonshot.cn/anthropic',
        responses: 'https://api.moonshot.cn/v1'
      }
    }
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })

    const wrapper = mountModal(account)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials).toMatchObject({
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

  it('preserves adaptive GLM endpoints on submit', async () => {
    const account = buildAccount()
    account.platform = 'zhipu'
    account.credentials = {
      api_key: 'sk-glm',
      account_mode: 'coding',
      api_protocol: 'adaptive',
      base_url: 'https://open.bigmodel.cn/api/coding/paas/v4',
      api_base_urls: {
        chat_completions: 'https://open.bigmodel.cn/api/coding/paas/v4',
        anthropic: 'https://open.bigmodel.cn/api/anthropic'
      }
    }
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })

    const wrapper = mountModal(account)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials).toMatchObject({
      account_mode: 'coding',
      api_protocol: 'adaptive',
      base_url: 'https://open.bigmodel.cn/api/coding/paas/v4',
      api_base_urls: {
        chat_completions: 'https://open.bigmodel.cn/api/coding/paas/v4',
        anthropic: 'https://open.bigmodel.cn/api/anthropic'
      }
    })
  })

  it.each([
    ['explicit Chat Completions', 'chat_completions'],
    ['legacy missing protocol', undefined]
  ])('preserves a custom CN relay for %s accounts', async (_name, storedProtocol) => {
    const account = buildAccount()
    account.platform = 'zhipu'
    account.credentials = {
      api_key: 'sk-glm',
      account_mode: 'payg',
      base_url: 'https://relay.example.com/v1'
    }
    if (storedProtocol) {
      account.credentials.api_protocol = storedProtocol
    }
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })

    const wrapper = mountModal(account)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    const submittedCredentials = updateAccountMock.mock.calls[0]?.[1]?.credentials
    expect(submittedCredentials).toMatchObject({
      account_mode: 'payg',
      api_protocol: 'chat_completions',
      base_url: 'https://relay.example.com/v1'
    })
    expect(submittedCredentials).not.toHaveProperty('api_base_urls')
  })

  it('uses the legacy base_url when adaptive endpoints are missing', async () => {
    const account = buildAccount()
    account.platform = 'zhipu'
    account.credentials = {
      api_key: 'sk-glm',
      account_mode: 'payg',
      api_protocol: 'adaptive',
      base_url: 'https://relay.example.com/v1',
      api_base_urls: {
        chat_completions: '   '
      }
    }
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })

    const wrapper = mountModal(account)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials).toMatchObject({
      api_protocol: 'adaptive',
      base_url: 'https://relay.example.com/v1',
      api_base_urls: {
        chat_completions: 'https://relay.example.com/v1',
        anthropic: 'https://open.bigmodel.cn/api/anthropic'
      }
    })
  })

  it('carries a fixed Chat relay into Adaptive when the user switches protocols', async () => {
    const account = buildAccount()
    account.platform = 'zhipu'
    account.credentials = {
      api_key: 'sk-glm',
      account_mode: 'payg',
      api_protocol: 'chat_completions',
      base_url: 'https://relay.example.com/v1'
    }
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })

    const wrapper = mountModal(account)
    const adaptiveButton = wrapper
      .findAll('button')
      .find(button => button.text().includes('admin.accounts.cnProviders.apiProtocol.adaptive'))
    expect(adaptiveButton).toBeDefined()
    await adaptiveButton!.trigger('click')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials).toMatchObject({
      api_protocol: 'adaptive',
      base_url: 'https://relay.example.com/v1',
      api_base_urls: {
        chat_completions: 'https://relay.example.com/v1'
      }
    })
  })

  it.each([
    {
      name: 'Anthropic',
      platform: 'zhipu',
      protocol: 'anthropic',
      baseUrl: 'https://relay.example.com/anthropic',
      expectedBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      expectedProtocolUrls: {
        chat_completions: 'https://open.bigmodel.cn/api/paas/v4',
        anthropic: 'https://relay.example.com/anthropic'
      }
    },
    {
      name: 'Responses',
      platform: 'deepseek',
      protocol: 'responses',
      baseUrl: 'https://relay.example.com/responses',
      expectedBaseUrl: 'https://api.deepseek.com',
      expectedProtocolUrls: {
        chat_completions: 'https://api.deepseek.com',
        anthropic: 'https://api.deepseek.com/anthropic',
        responses: 'https://relay.example.com/responses'
      }
    }
  ])('keeps a fixed $name relay in its protocol slot when switching to Adaptive', async (testCase) => {
    const account = buildAccount()
    account.platform = testCase.platform
    account.credentials = {
      api_key: 'sk-cn',
      account_mode: 'payg',
      api_protocol: testCase.protocol,
      base_url: testCase.baseUrl
    }
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })

    const wrapper = mountModal(account)
    const adaptiveButton = wrapper
      .findAll('button')
      .find(button => button.text().includes('admin.accounts.cnProviders.apiProtocol.adaptive'))
    expect(adaptiveButton).toBeDefined()
    await adaptiveButton!.trigger('click')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials).toMatchObject({
      api_protocol: 'adaptive',
      base_url: testCase.expectedBaseUrl,
      api_base_urls: testCase.expectedProtocolUrls
    })
  })

  it('preserves model mappings when editing the whitelist', async () => {
    const account = buildAccount()
    account.credentials.model_mapping = {
      'gpt-5.2': 'gpt-5.2',
      'gpt-latest': 'gpt-5.2'
    }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)

    expect(wrapper.get('[data-testid="model-whitelist-value"]').text()).toBe('gpt-5.2')

    await wrapper.get('[data-testid="rewrite-to-snapshot"]').trigger('click')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials?.model_mapping).toEqual({
      'gpt-5.2-2025-12-11': 'gpt-5.2-2025-12-11',
      'gpt-latest': 'gpt-5.2'
    })
  })

  it('submits OpenAI compact mode and compact-only model mapping', async () => {
    const account = buildAccount()
    account.extra = {
      openai_compact_mode: 'force_on'
    }
    account.credentials = {
      ...account.credentials,
      compact_model_mapping: {
        'gpt-5.4': 'gpt-5.4-openai-compact'
      }
    }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.openai_compact_mode).toBe('force_on')
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials?.compact_model_mapping).toEqual({
      'gpt-5.4': 'gpt-5.4-openai-compact'
    })
  })

  it('loads and submits the per-account OpenAI long-context billing toggle', async () => {
    const account = buildAccount()
    account.extra = {
      openai_long_context_billing_enabled: true
    }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)
    const toggle = wrapper.get('[data-testid="openai-long-context-billing-toggle"]')
    expect(toggle.attributes('aria-checked')).toBe('true')

    await toggle.trigger('click')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.openai_long_context_billing_enabled).toBe(false)
  })

  it('loads and clears the OAuth-only Codex namespace flatten toggle', async () => {
    const account = buildAccount()
    account.type = 'oauth'
    account.extra = {
      openai_responses_flatten_namespaces: true
    }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)
    const toggle = wrapper.get('[data-testid="edit-openai-flatten-namespaces-toggle"]')

    // 关闭后应从 extra 中删除该键，而不是写入 false
    await toggle.trigger('click')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).not.toHaveProperty(
      'openai_responses_flatten_namespaces'
    )
  })

  it('submits the Codex namespace flatten toggle when switched on', async () => {
    const account = buildAccount()
    account.type = 'oauth'
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)
    await wrapper.get('[data-testid="edit-openai-flatten-namespaces-toggle"]').trigger('click')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.openai_responses_flatten_namespaces).toBe(
      true
    )
  })

  it.each([
    ['missing', {}],
    ['invalid', { codex_fingerprint_mode: 'invalid' }],
  ])('normalizes %s Codex fingerprint mode to explicit device', async (_name, extra) => {
    const account = buildAccount()
    account.type = 'oauth'
    account.extra = extra
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)
    const mode = wrapper.get<HTMLSelectElement>('[data-testid="edit-codex-fingerprint-mode-select"]')
    expect(mode.element.value).toBe('device')

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.codex_fingerprint_mode).toBe('device')
  })

  it('persists explicit off when editing an OAuth account', async () => {
    const account = buildAccount()
    account.type = 'oauth'
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)
    await wrapper.get('[data-testid="edit-codex-fingerprint-mode-select"]').setValue('off')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.codex_fingerprint_mode).toBe('off')
  })

  it('persists explicit session when editing an OAuth account', async () => {
    const account = buildAccount()
    account.type = 'oauth'
    account.extra = { codex_fingerprint_mode: 'device' }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)
    await wrapper.get('[data-testid="edit-codex-fingerprint-mode-select"]').setValue('session')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.codex_fingerprint_mode).toBe('session')
  })

  it('writes the upstream request id header into extra only when configured', async () => {
    const account = buildAccount()
    account.extra = { openai_compact_mode: 'force_on' }
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })

    const untouched = mountModal(account)
    await untouched.get('form#edit-account-form').trigger('submit.prevent')
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.upstream_request_id_header).toBeUndefined()

    updateAccountMock.mockClear()
    const wrapper = mountModal(account)
    await wrapper.get('[data-testid="upstream-request-id-header"]').setValue(' X-Oneapi-Request-Id ')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).toMatchObject({
      openai_compact_mode: 'force_on',
      upstream_request_id_header: 'X-Oneapi-Request-Id'
    })
  })

  it('removes the upstream request id header from extra when cleared', async () => {
    const account = buildAccount()
    account.extra = { upstream_request_id_header: 'X-Request-ID' }
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })

    const wrapper = mountModal(account)
    const input = wrapper.get('[data-testid="upstream-request-id-header"]')
    expect((input.element as HTMLInputElement).value).toBe('X-Request-ID')
    await input.setValue('')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).not.toHaveProperty('upstream_request_id_header')
  })

  it('writes and removes images_url_to_b64_json when toggled', async () => {
    const account = buildAccount()
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })

    const enabled = mountModal(account)
    const enableToggle = enabled.get('[data-testid="openai-images-url-to-b64-json-toggle"]')
    expect(enableToggle.attributes('aria-checked')).toBe('false')
    await enableToggle.trigger('click')
    await enabled.get('form#edit-account-form').trigger('submit.prevent')
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.images_url_to_b64_json).toBe(true)

    updateAccountMock.mockClear()
    account.extra = { images_url_to_b64_json: true }
    const disabled = mountModal(account)
    const disableToggle = disabled.get('[data-testid="openai-images-url-to-b64-json-toggle"]')
    expect(disableToggle.attributes('aria-checked')).toBe('true')
    await disableToggle.trigger('click')
    await disabled.get('form#edit-account-form').trigger('submit.prevent')
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).not.toHaveProperty('images_url_to_b64_json')
  })

  it('writes restricted image size tiers into extra', async () => {
    const account = buildAccount()
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)
    await wrapper.get('[data-testid="openai-image-size-tier-1K"]').setValue(false)
    await wrapper.get('[data-testid="openai-image-size-tier-2K"]').setValue(false)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.openai_image_size_tiers).toEqual(['4K'])
  })

  // Reading a saved false must keep the account disabled. Re-enabling clears
  // the opt-out and preserves the account's existing size restrictions.
  it('re-enables image routing without resetting the saved size tiers', async () => {
    const account = buildAccount()
    account.extra = { openai_image_generation_enabled: false, openai_image_size_tiers: ['4K'] }
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })

    const wrapper = mountModal(account)
    const toggle = wrapper.get('[data-testid="openai-image-generation-toggle"]')
    expect(toggle.attributes('aria-checked')).toBe('false')
    await toggle.trigger('click')
    expect((wrapper.get('[data-testid="openai-image-size-tier-4K"]').element as HTMLInputElement).checked).toBe(true)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledOnce()
    const extra = updateAccountMock.mock.calls[0]?.[1]?.extra
    expect(extra).not.toHaveProperty('openai_image_generation_enabled')
    expect(extra?.openai_image_size_tiers).toEqual(['4K'])
  })

  it('removes image size tiers from extra when every tier is selected again', async () => {
    const account = buildAccount()
    account.extra = { openai_image_size_tiers: ['1K', '2K'] }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)
    const tier4K = wrapper.get('[data-testid="openai-image-size-tier-4K"]')
    expect((tier4K.element as HTMLInputElement).checked).toBe(false)
    await tier4K.setValue(true)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).toBeDefined()
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).not.toHaveProperty('openai_image_size_tiers')
  })

  it('hides the Codex namespace flatten toggle for non-OAuth OpenAI accounts', async () => {
    const account = buildAccount()
    const wrapper = mountModal(account)

    expect(wrapper.find('[data-testid="edit-openai-flatten-namespaces-toggle"]').exists()).toBe(
      false
    )
  })

  it('defaults legacy OpenAI accounts to long-context billing disabled', async () => {
    const account = buildAccount()
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)
    const toggle = wrapper.get('[data-testid="openai-long-context-billing-toggle"]')
    expect(toggle.attributes('aria-checked')).toBe('false')

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.openai_long_context_billing_enabled).toBe(false)
  })

  it('does not render or submit the long-context billing toggle for Spark shadow accounts', async () => {
    const account = buildOpenAISparkShadowAccount()
    account.extra = {
      openai_long_context_billing_enabled: false
    }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)

    expect(wrapper.find('[data-testid="openai-long-context-billing-toggle"]').exists()).toBe(false)

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).not.toHaveProperty(
      'openai_long_context_billing_enabled'
    )
    expect(wrapper.find('[data-testid="edit-codex-fingerprint-mode-select"]').exists()).toBe(false)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).not.toHaveProperty('codex_fingerprint_mode')
  })

  it('preserves an explicit OpenAI long-context billing opt-out', async () => {
    const account = buildAccount()
    account.extra = {
      openai_long_context_billing_enabled: false
    }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)
    const toggle = wrapper.get('[data-testid="openai-long-context-billing-toggle"]')
    expect(toggle.attributes('aria-checked')).toBe('false')

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.openai_long_context_billing_enabled).toBe(false)
  })

  it('fails closed for malformed OpenAI long-context billing values', async () => {
    const account = buildAccount()
    account.extra = {
      openai_long_context_billing_enabled: 'false'
    }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)

    expect(wrapper.get('[data-testid="openai-long-context-billing-toggle"]').attributes('aria-checked')).toBe('false')

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.openai_long_context_billing_enabled).toBe(false)
  })

  it('loads and submits Grok OAuth model mapping edits', async () => {
    const account = buildGrokOAuthAccount()
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)
    expect(wrapper.text()).toContain('Imagine Image')
    expect(wrapper.text()).toContain('Imagine Video')

    const inputWithValue = (value: string) => {
      const input = wrapper
        .findAll('input')
        .find((input) => (input.element as HTMLInputElement).value === value)
      expect(input).toBeTruthy()
      return input!
    }

    await inputWithValue('grok-latest').setValue('grok')
    await inputWithValue('grok-4.3').setValue('grok-build-0.1')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials?.model_mapping).toEqual({
      grok: 'grok-build-0.1'
    })
  })

  it('uses the official xAI base URL when a Grok API-key account omits base_url', async () => {
    const account = buildGrokAPIKeyAccount()
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)

    expect((wrapper.get('input[placeholder="https://api.x.ai/v1"]').element as HTMLInputElement).value)
      .toBe('https://api.x.ai/v1')

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials?.base_url).toBe('https://api.x.ai/v1')
  })

  it('only submits model mapping credentials when saving an OpenAI spark shadow account', async () => {
    authIsSimpleMode.value = false
    const account = buildOpenAISparkShadowAccount()
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)

    await wrapper.get('[data-testid="set-shadow-group"]').trigger('click')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    const payload = updateAccountMock.mock.calls[0]?.[1]
    expect(payload?.group_ids).toEqual([7])
    expect(payload?.credentials).toEqual({
      model_mapping: {
        'gpt-5.3-codex-spark': 'gpt-5.3-codex-spark'
      },
      compact_model_mapping: {
        'gpt-5.3-codex-spark': 'gpt-5.3-codex-spark-compact'
      }
    })
  })

  it('submits OpenAI APIKey Responses support override mode', async () => {
    const account = buildAccount()
    account.extra = {
      openai_responses_mode: 'force_chat_completions',
      openai_responses_supported: false
    }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)

    await wrapper.get('[data-testid="openai-responses-mode-select"]').setValue('force_responses')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.openai_responses_mode).toBe('force_responses')
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.openai_responses_supported).toBe(false)
  })






  it('clears OpenAI APIKey Responses override when set back to auto', async () => {
    const account = buildAccount()
    account.extra = {
      openai_responses_mode: 'force_chat_completions',
      openai_responses_supported: true
    }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)

    await wrapper.get('[data-testid="openai-responses-mode-select"]').setValue('auto')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).not.toHaveProperty('openai_responses_mode')
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.openai_responses_supported).toBe(true)
  })

  it('submits OpenAI APIKey endpoint capabilities from credentials', async () => {
    const account = buildAccount()
    account.credentials.openai_capabilities = ['chat_completions']
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)

    expect(wrapper.findAll('input[type="checkbox"]').some((input) => (input.element as HTMLInputElement).checked)).toBe(true)

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials?.openai_capabilities).toEqual([
      'chat_completions'
    ])
  })

	it('submits OpenAI quota auto-pause thresholds in extra', async () => {
	  const account = buildAccount()
	  account.extra = {
		auto_pause_5h_threshold: 0.9,
		auto_pause_7d_threshold: 0.8
	  }
	  updateAccountMock.mockReset()
	  checkMixedChannelRiskMock.mockReset()
	  checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
	  updateAccountMock.mockResolvedValue(account)

	  const wrapper = mountModal(account)

	  await wrapper.get('[data-testid="auto-pause-5h-threshold"]').setValue('95')
	  await wrapper.get('[data-testid="auto-pause-7d-threshold"]').setValue('96')
	  await wrapper.get('form#edit-account-form').trigger('submit.prevent')

	  expect(updateAccountMock).toHaveBeenCalledTimes(1)
	  expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.auto_pause_5h_threshold).toBe(0.95)
	  expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.auto_pause_7d_threshold).toBe(0.96)
	})

	it('submits OpenAI quota auto-pause disable flag in extra', async () => {
	  // Toggling the per-account disable flag must persist as auto_pause_5h_disabled
	  // so an admin can exempt one account from auto-pause even when a global default
	  // threshold is configured (otherwise leaving the threshold blank would silently
	  // fall back to the global default).
	  const account = buildAccount()
	  updateAccountMock.mockReset()
	  checkMixedChannelRiskMock.mockReset()
	  checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
	  updateAccountMock.mockResolvedValue(account)

	  const wrapper = mountModal(account)

	  await wrapper.get('[data-testid="auto-pause-5h-disabled"]').trigger('click')
	  await wrapper.get('form#edit-account-form').trigger('submit.prevent')

	  expect(updateAccountMock).toHaveBeenCalledTimes(1)
	  expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.auto_pause_5h_disabled).toBe(true)
	  expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.auto_pause_7d_disabled).toBeUndefined()
	})

  it('preserves Seedance when exactly two endpoint capabilities are selected', async () => {
    const account = buildAccount()
    account.credentials.openai_capabilities = ['chat_completions', 'seedance']
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)
    expect(wrapper.get<HTMLInputElement>('[data-testid="openai-endpoint-capability-seedance"]').element.checked).toBe(true)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials?.openai_capabilities).toEqual(['chat_completions', 'seedance'])
  })

  it('keeps at least one OpenAI APIKey endpoint capability selected', async () => {
    const account = buildAccount()
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)

    const chatCheckbox = wrapper.get<HTMLInputElement>(
      '[data-testid="openai-endpoint-capability-chat_completions"]'
    )
    const embeddingsCheckbox = wrapper.get<HTMLInputElement>(
      '[data-testid="openai-endpoint-capability-embeddings"]'
    )

    expect(chatCheckbox.element.checked).toBe(true)
    expect(embeddingsCheckbox.element.checked).toBe(true)

    await embeddingsCheckbox.setValue(false)

    expect(chatCheckbox.element.checked).toBe(true)
    expect(embeddingsCheckbox.element.checked).toBe(false)

    await chatCheckbox.setValue(false)

    expect(chatCheckbox.element.checked).toBe(true)
    expect(embeddingsCheckbox.element.checked).toBe(false)

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials?.openai_capabilities).toEqual([
      'chat_completions'
    ])
  })

  it('disables text generation protocol when only embeddings requests are accepted', async () => {
    const account = buildAccount()
    account.credentials.openai_capabilities = ['embeddings']
    account.extra = {
      openai_responses_mode: 'force_responses',
      openai_responses_supported: true
    }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)

    const responsesModeSelect = wrapper.get<HTMLSelectElement>(
      '[data-testid="openai-responses-mode-select"]'
    )

    expect(responsesModeSelect.element.disabled).toBe(true)
    expect(wrapper.find('[data-testid="openai-responses-mode-not-applicable"]').exists()).toBe(true)

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials?.openai_capabilities).toEqual([
      'embeddings'
    ])
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).not.toHaveProperty('openai_responses_mode')
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.openai_responses_supported).toBe(true)
  })

  it('submits Codex image tool force-inject mode as bridge override', async () => {
    const account = buildAccount()
    account.extra = {
      codex_image_generation_bridge: false,
      codex_image_generation_bridge_enabled: true
    }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)

    expect(wrapper.text()).toContain('admin.accounts.openai.codexImageTool')
    expect(wrapper.text()).toContain('admin.accounts.openai.codexImageToolDesc')
    expect(wrapper.text()).toContain('admin.accounts.openai.codexImageToolEnabledDesc')

    await wrapper.get('button[data-testid="codex-image-tool-enabled"]').trigger('click')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.codex_image_generation_bridge).toBe(true)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).not.toHaveProperty('codex_image_generation_bridge_enabled')
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).not.toHaveProperty('codex_image_generation_explicit_tool_policy')
  })

  it('submits Codex image tool no-injection mode without strip policy', async () => {
    const account = buildAccount()
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)

    await wrapper.get('button[data-testid="codex-image-tool-disabled"]').trigger('click')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.codex_image_generation_bridge).toBe(false)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).not.toHaveProperty('codex_image_generation_explicit_tool_policy')
  })

  it('submits Codex image tool block mode as strip policy and clears bridge override', async () => {
    const account = buildAccount()
    account.extra = {
      codex_image_generation_bridge: true
    }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)

    expect(wrapper.text()).toContain('admin.accounts.openai.codexImageToolBlock')
    expect(wrapper.text()).toContain('admin.accounts.openai.codexImageToolBlockDesc')

    await wrapper.get('button[data-testid="codex-image-tool-block"]').trigger('click')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.codex_image_generation_explicit_tool_policy).toBe('strip')
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).not.toHaveProperty('codex_image_generation_bridge')
  })

  it('loads strip policy as block mode and clears both keys when reset to inherit', async () => {
    const account = buildAccount()
    account.extra = {
      codex_image_generation_explicit_tool_policy: 'strip'
    }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)

    await wrapper.get('button[data-testid="codex-image-tool-inherit"]').trigger('click')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).not.toHaveProperty('codex_image_generation_explicit_tool_policy')
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).not.toHaveProperty('codex_image_generation_bridge')
  })

  it('setup-token account can select and submit OAuth WS mode', async () => {
    const account = buildOpenAISetupTokenAccount()
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)

    await wrapper.get('[data-testid="edit-openai-ws-mode-select"]').setValue('http_bridge')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.openai_oauth_responses_websockets_v2_mode).toBe('http_bridge')
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra?.openai_oauth_responses_websockets_v2_enabled).toBe(true)
  })

  it('allows saving apikey account when backend redacted api_key but credentials_status reports it exists', async () => {
    // 新前端 + 新后端：响应已脱敏，credentials 里没有 api_key，credentials_status.has_api_key=true
    const account = buildAccount()
    account.credentials = {
      base_url: 'https://api.openai.com',
      model_mapping: { 'gpt-5.2': 'gpt-5.2' }
    }
    account.credentials_status = { has_api_key: true }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    // 用户未输入新 key 时，payload 不应带 api_key，由后端合并保留旧值
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials).not.toHaveProperty('api_key')
  })

  it('allows saving apikey account against legacy backend without credentials_status', async () => {
    // 新前端 + 旧后端：credentials_status 缺失，但 credentials.api_key 仍是明文，应允许保存
    const account = buildAccount()
    // 显式确保没有 credentials_status
    expect(account.credentials_status).toBeUndefined()
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    // 旧后端响应未脱敏，原 api_key 会随 currentCredentials 一起传回去（旧行为，等价于无操作）
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials?.api_key).toBe('sk-test')
  })

  it('blocks apikey save when neither credentials_status nor legacy api_key indicates existence', async () => {
    const account = buildAccount()
    account.credentials = {
      base_url: 'https://api.openai.com'
    }
    // 既没有 credentials_status 也没有旧的 api_key
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })

    const wrapper = mountModal(account)

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).not.toHaveBeenCalled()
  })

  it('allows saving Vertex SA account when backend redacted service_account_json but credentials_status reports it exists', async () => {
    // 新前端 + 新后端：响应已脱敏，credentials 里没有 service_account_json，credentials_status.has_service_account_json=true
    const account = buildVertexAccount()
    account.credentials = {
      project_id: 'demo-project',
      client_email: 'sa@example.iam.gserviceaccount.com',
      location: 'us-central1',
      tier_id: 'vertex'
    }
    account.credentials_status = { has_service_account_json: true }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials?.project_id).toBe('demo-project')
  })

  it('allows saving Vertex SA account against legacy backend without credentials_status', async () => {
    // 新前端 + 旧后端：credentials_status 缺失，但 credentials.service_account_json 仍是明文，应允许保存
    const account = buildVertexAccount()
    expect(account.credentials_status).toBeUndefined()
    expect(account.credentials.service_account_json).toBeTruthy()
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
  })

  it('shows quota limit card for Vertex SA account and keeps quota limits on save', async () => {
    const account = buildVertexAccount()
    account.extra = { quota_limit: 200, quota_daily_limit: 20, quota_used: 35.5 }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)
    expect(wrapper.findComponent({ name: 'QuotaLimitCard' }).exists()).toBe(true)

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    const extra = updateAccountMock.mock.calls[0]?.[1]?.extra
    expect(extra?.quota_limit).toBe(200)
    expect(extra?.quota_daily_limit).toBe(20)
    expect(extra?.quota_weekly_limit).toBeUndefined()
  })

  it('blocks Vertex SA save when neither credentials_status nor legacy json indicates existence', async () => {
    const account = buildVertexAccount()
    account.credentials = {
      project_id: 'demo-project',
      client_email: 'sa@example.iam.gserviceaccount.com',
      location: 'us-central1',
      tier_id: 'vertex'
    }
    // 既没有 credentials_status 也没有旧的 service_account_json
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })

    const wrapper = mountModal(account)

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).not.toHaveBeenCalled()
  })

  it('keeps the redacted Vertex API key when saving without entering a new one', async () => {
    const account = buildVertexAccount()
    account.credentials = {
      auth_mode: 'apikey',
      project_id: 'demo-project',
      location: 'us-central1',
      tier_id: 'vertex'
    }
    account.credentials_status = { has_api_key: true }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)
    expect(wrapper.find('[data-testid="edit-vertex-api-key-input"]').exists()).toBe(true)
    await wrapper.get('[data-testid="edit-vertex-api-key-project-id-input"]').setValue('')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    const credentials = updateAccountMock.mock.calls[0]?.[1]?.credentials
    expect(credentials).toMatchObject({ auth_mode: 'apikey', location: 'us-central1', tier_id: 'vertex' })
    expect(credentials).not.toHaveProperty('api_key')
    expect(credentials).not.toHaveProperty('project_id')
  })

  it('submits a rotated Vertex API key', async () => {
    const account = buildVertexAccount()
    account.credentials = { auth_mode: 'apikey', location: 'global', tier_id: 'vertex' }
    account.credentials_status = { has_api_key: true }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)
    await wrapper.get('[data-testid="edit-vertex-api-key-input"]').setValue(' rotated-key ')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials?.api_key).toBe('rotated-key')
  })

  it('blocks Vertex API key save when no key exists and none is entered', async () => {
    const account = buildVertexAccount()
    account.credentials = { auth_mode: 'apikey', location: 'global', tier_id: 'vertex' }
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })

    const wrapper = mountModal(account)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).not.toHaveBeenCalled()
  })

  it('loads and submits Antigravity configured project fallback', async () => {
    const account = buildAntigravityAccount('configured-project')
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)
    const input = wrapper.get<HTMLInputElement>('[data-testid="antigravity-project-id-input"]')
    expect(input.element.value).toBe('configured-project')

    await input.setValue('  updated-project  ')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials?.antigravity_project_id).toBe(
      'updated-project'
    )
  })

  it('clears Antigravity configured project fallback when input is empty', async () => {
    const account = buildAntigravityAccount('configured-project')
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)
    const input = wrapper.get<HTMLInputElement>('[data-testid="antigravity-project-id-input"]')

    await input.setValue('')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials).not.toHaveProperty(
      'antigravity_project_id'
    )
  })
})

describe('EditAccountModal OpenAI 自动使用重置卡', () => {
  beforeEach(() => {
    authIsSimpleMode.value = true
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
  })

  it('仅对 OpenAI OAuth 母账号显示，默认关闭且阈值为 100/100', () => {
    const parent = mountModal(buildOpenAIOAuthParentAccount())
    expect(parent.find('[data-testid="auto-reset-credit-settings"]').exists()).toBe(true)
    expect((parent.get('[data-testid="auto-reset-credit-5h-threshold"]').element as HTMLInputElement).value).toBe('100')
    expect((parent.get('[data-testid="auto-reset-credit-7d-threshold"]').element as HTMLInputElement).value).toBe('100')
    expect((parent.get('[data-testid="auto-reset-credit-5h-condition"]').element as HTMLInputElement).checked).toBe(true)
    expect((parent.get('[data-testid="auto-reset-credit-7d-condition"]').element as HTMLInputElement).checked).toBe(true)
    expect(parent.get('[data-testid="auto-reset-credit-5h-threshold"]').attributes('disabled')).toBeDefined()
    parent.unmount()

    for (const account of [buildAccount(), buildOpenAISetupTokenAccount(), buildOpenAISparkShadowAccount()]) {
      const wrapper = mountModal(account)
      expect(wrapper.find('[data-testid="auto-reset-credit-settings"]').exists()).toBe(false)
      wrapper.unmount()
    }
  })

  it('独立保存两个阈值，并禁止把运行态回写到管理请求', async () => {
    const account = buildOpenAIOAuthParentAccount()
    account.extra = {
      codex_auto_reset_credit_state: {
        status: 'success',
        trigger_window: '5h',
        available_count: 1
      }
    }
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)

    await wrapper.get('[data-testid="auto-reset-credit-enabled"]').trigger('click')
    await wrapper.get('[data-testid="auto-reset-credit-5h-threshold"]').setValue('75.5')
    await wrapper.get('[data-testid="auto-reset-credit-7d-threshold"]').setValue('92')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    const extra = updateAccountMock.mock.calls[0]?.[1]?.extra
    expect(extra).toMatchObject({
      auto_reset_credit_enabled: true,
      auto_reset_credit_5h_disabled: false,
      auto_reset_credit_7d_disabled: false,
      auto_reset_credit_5h_threshold: 0.755,
      auto_reset_credit_7d_threshold: 0.92
    })
    expect(extra).not.toHaveProperty('codex_auto_reset_credit_state')
    wrapper.unmount()
  })

  it('只选择 7d 时保存触发条件并禁用 5h 阈值', async () => {
    const account = buildOpenAIOAuthParentAccount()
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)
    await wrapper.get('[data-testid="auto-reset-credit-enabled"]').trigger('click')
    await wrapper.get('[data-testid="auto-reset-credit-5h-condition"]').setValue(false)
    expect(wrapper.get('[data-testid="auto-reset-credit-5h-threshold"]').attributes('disabled')).toBeDefined()
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).toMatchObject({
      auto_reset_credit_enabled: true,
      auto_reset_credit_5h_disabled: true,
      auto_reset_credit_7d_disabled: false,
      auto_reset_credit_7d_threshold: 1
    })
    wrapper.unmount()
  })

  it('开启后不能取消所有触发条件', async () => {
    const wrapper = mountModal(buildOpenAIOAuthParentAccount())
    await wrapper.get('[data-testid="auto-reset-credit-enabled"]').trigger('click')
    await wrapper.get('[data-testid="auto-reset-credit-5h-condition"]').setValue(false)
    await wrapper.get('[data-testid="auto-reset-credit-7d-condition"]').setValue(false)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    expect(updateAccountMock).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('开启后拒绝超出 0.1–100 范围的任一阈值', async () => {
    const wrapper = mountModal(buildOpenAIOAuthParentAccount())
    await wrapper.get('[data-testid="auto-reset-credit-enabled"]').trigger('click')
    await wrapper.get('[data-testid="auto-reset-credit-5h-threshold"]').setValue('0')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    expect(updateAccountMock).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('取消勾选 5h 时忽略已禁用的 5h 无效草稿并保留原有阈值', async () => {
    const account = buildOpenAIOAuthParentAccount()
    account.extra = {
      auto_reset_credit_enabled: true,
      auto_reset_credit_5h_threshold: 0.85,
      auto_reset_credit_7d_threshold: 0.95
    }
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)
    await wrapper.get('[data-testid="auto-reset-credit-5h-threshold"]').setValue('0')
    await wrapper.get('[data-testid="auto-reset-credit-5h-condition"]').setValue(false)
    await wrapper.get('[data-testid="auto-reset-credit-7d-threshold"]').setValue('100')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).toMatchObject({
      auto_reset_credit_enabled: true,
      auto_reset_credit_5h_disabled: true,
      auto_reset_credit_7d_disabled: false,
      auto_reset_credit_5h_threshold: 0.85,
      auto_reset_credit_7d_threshold: 1
    })
    wrapper.unmount()
  })

  it('无历史阈值时取消勾选 5h 省略无效草稿，关闭总开关允许保存且切换账号同步勾选态', async () => {
    const account = buildOpenAIOAuthParentAccount()
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)
    await wrapper.get('[data-testid="auto-reset-credit-enabled"]').trigger('click')
    await wrapper.get('[data-testid="auto-reset-credit-5h-threshold"]').setValue('0')
    await wrapper.get('[data-testid="auto-reset-credit-5h-condition"]').setValue(false)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    const firstExtra = updateAccountMock.mock.calls[0]?.[1]?.extra
    expect(firstExtra).toMatchObject({
      auto_reset_credit_enabled: true,
      auto_reset_credit_5h_disabled: true,
      auto_reset_credit_7d_disabled: false,
      auto_reset_credit_7d_threshold: 1
    })
    expect(firstExtra).not.toHaveProperty('auto_reset_credit_5h_threshold')

    // 关闭总开关后即使双条件都取消勾选也允许保存
    await wrapper.get('[data-testid="auto-reset-credit-7d-condition"]').setValue(false)
    await wrapper.get('[data-testid="auto-reset-credit-enabled"]').trigger('click')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    expect(updateAccountMock).toHaveBeenCalledTimes(2)
    expect(updateAccountMock.mock.calls[1]?.[1]?.extra).toMatchObject({
      auto_reset_credit_enabled: false,
      auto_reset_credit_5h_disabled: true,
      auto_reset_credit_7d_disabled: true
    })

    // 切换回无 *_disabled 字段的存量账号时默认双选
    await wrapper.setProps({ account: { ...buildOpenAIOAuthParentAccount(), id: 88, extra: {} } })
    expect((wrapper.get('[data-testid="auto-reset-credit-5h-condition"]').element as HTMLInputElement).checked).toBe(true)
    expect((wrapper.get('[data-testid="auto-reset-credit-7d-condition"]').element as HTMLInputElement).checked).toBe(true)
    wrapper.unmount()
  })

  it('非 OpenAI OAuth 母账号即使残留历史自动用卡脏字段也不阻塞提交且剥离脏键', async () => {
    for (const account of [buildAccount(), buildOpenAISparkShadowAccount()]) {
      updateAccountMock.mockReset().mockResolvedValue(account)
      account.extra = {
        ...account.extra,
        auto_reset_credit_enabled: true,
        auto_reset_credit_5h_disabled: true,
        auto_reset_credit_7d_disabled: true,
        auto_reset_credit_5h_threshold: 0.8,
        auto_reset_credit_7d_threshold: 0.9,
        codex_auto_reset_credit_state: { status: 'available', available_count: 1 }
      }
      const wrapper = mountModal(account)
      await wrapper.get('form#edit-account-form').trigger('submit.prevent')
      expect(updateAccountMock).toHaveBeenCalledTimes(1)
      const submittedExtra = updateAccountMock.mock.calls[0]?.[1]?.extra
      expect(submittedExtra).not.toHaveProperty('auto_reset_credit_enabled')
      expect(submittedExtra).not.toHaveProperty('auto_reset_credit_5h_disabled')
      expect(submittedExtra).not.toHaveProperty('auto_reset_credit_7d_disabled')
      expect(submittedExtra).not.toHaveProperty('auto_reset_credit_5h_threshold')
      expect(submittedExtra).not.toHaveProperty('auto_reset_credit_7d_threshold')
      expect(submittedExtra).not.toHaveProperty('codex_auto_reset_credit_state')
      wrapper.unmount()
    }
  })
})

describe('EditAccountModal gemini explicit cache upstream switch', () => {
  function buildGeminiApiKeyAccount(credentials: Record<string, unknown>) {
    return {
      id: 21,
      name: 'Gemini upstream gateway',
      notes: '',
      platform: 'gemini',
      type: 'apikey',
      credentials: { api_key: 'sk-upstream', ...credentials },
      credentials_status: { has_api_key: true },
      extra: {},
      proxy_id: null,
      concurrency: 1,
      priority: 1,
      rate_multiplier: 1,
      status: 'active',
      group_ids: [],
      expires_at: null,
      auto_pause_on_expired: false
    } as any
  }

  beforeEach(() => {
    authIsSimpleMode.value = true
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
  })

  it('hides the switch for the official AI Studio address', () => {
    const wrapper = mountModal(buildGeminiApiKeyAccount({ base_url: 'https://generativelanguage.googleapis.com' }))
    expect(wrapper.find('[data-testid="explicit-cache-upstream-section"]').exists()).toBe(false)
  })

  it('loads and saves the switch and ttl limit for a custom upstream', async () => {
    const account = buildGeminiApiKeyAccount({
      base_url: 'https://upstream.example.com',
      explicit_cache_upstream: true,
      explicit_cache_upstream_max_ttl_seconds: 1800
    })
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)

    expect(wrapper.find('[data-testid="explicit-cache-upstream-section"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="explicit-cache-upstream-toggle"]').attributes('aria-checked')).toBe('true')
    const ttlInput = wrapper.get('[data-testid="explicit-cache-upstream-max-ttl"]')
    expect((ttlInput.element as HTMLInputElement).value).toBe('1800')

    await ttlInput.setValue('3600')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials).toMatchObject({
      explicit_cache_upstream: true,
      explicit_cache_upstream_max_ttl_seconds: 3600
    })
  })

  it('removes both fields when the switch is turned off', async () => {
    const account = buildGeminiApiKeyAccount({
      base_url: 'https://upstream.example.com',
      explicit_cache_upstream: true,
      explicit_cache_upstream_max_ttl_seconds: 1800
    })
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)

    await wrapper.get('[data-testid="explicit-cache-upstream-toggle"]').trigger('click')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    const credentials = updateAccountMock.mock.calls[0]?.[1]?.credentials
    expect(credentials).not.toHaveProperty('explicit_cache_upstream')
    expect(credentials).not.toHaveProperty('explicit_cache_upstream_max_ttl_seconds')
  })
})

describe('EditAccountModal temp-unschedulable rule scope', () => {
  function buildAccountWithTempUnschedRules(rules: Array<Record<string, unknown>>) {
    const account = buildAccount()
    return {
      ...account,
      credentials: {
        ...account.credentials,
        temp_unschedulable_enabled: true,
        temp_unschedulable_rules: rules
      }
    } as any
  }

  const checkedScopes = (wrapper: ReturnType<typeof mountModal>) =>
    wrapper
      .findAll('[data-testid^="temp-unsched-scope-"][aria-checked="true"]')
      .map((radio) => radio.attributes('data-testid'))

  const savedRules = () =>
    updateAccountMock.mock.calls[0]?.[1]?.credentials?.temp_unschedulable_rules

  beforeEach(() => {
    authIsSimpleMode.value = true
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
  })

  it('shows rules without scope the way the backend treats them and keeps that on save', async () => {
    const account = buildAccountWithTempUnschedRules([
      { error_code: 401, keywords: ['unauthorized'], duration_minutes: 10 },
      { error_code: 503, keywords: ['unavailable'], duration_minutes: 30 }
    ])
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)

    expect(checkedScopes(wrapper)).toEqual(['temp-unsched-scope-account', 'temp-unsched-scope-model'])

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(savedRules().map((rule: { scope: string }) => rule.scope)).toEqual(['account', 'model'])
    wrapper.unmount()
  })

  it('respects an explicit scope and saves the card the operator picks', async () => {
    const account = buildAccountWithTempUnschedRules([
      { error_code: 401, keywords: ['unauthorized'], duration_minutes: 10, scope: 'model' },
      { error_code: 503, keywords: ['unavailable'], duration_minutes: 30, scope: ' Account ' }
    ])
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)

    expect(checkedScopes(wrapper)).toEqual(['temp-unsched-scope-model', 'temp-unsched-scope-account'])

    await wrapper.findAll('[data-testid="temp-unsched-scope-model"]')[1].trigger('click')
    expect(checkedScopes(wrapper)).toEqual(['temp-unsched-scope-model', 'temp-unsched-scope-model'])

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(savedRules().map((rule: { scope: string }) => rule.scope)).toEqual(['model', 'model'])
    wrapper.unmount()
  })

  it('defaults a newly added rule to model scope', async () => {
    const wrapper = mountModal(buildAccountWithTempUnschedRules([]))

    const addRule = wrapper
      .findAll('button')
      .find((button) => button.text().includes('admin.accounts.tempUnschedulable.addRule'))
    await addRule!.trigger('click')

    expect(checkedScopes(wrapper)).toEqual(['temp-unsched-scope-model'])
    wrapper.unmount()
  })
})

describe('EditAccountModal TLS handshake template visibility', () => {
  // The control must appear for every account type that can send a
  // client-specific ClientHello and stay hidden elsewhere, so an administrator
  // can turn the OpenAI default off from the form that created the account.
  it.each([
    [{ platform: 'openai', type: 'oauth' }, true],
    [{ platform: 'openai', type: 'setup-token' }, true],
    [{ platform: 'openai', type: 'apikey' }, true],
    [{ platform: 'anthropic', type: 'oauth' }, true],
    [{ platform: 'anthropic', type: 'setup-token' }, true],
    [{ platform: 'anthropic', type: 'apikey' }, false],
    [{ platform: 'gemini', type: 'oauth' }, false],
    [{ platform: 'gemini', type: 'service_account' }, false],
  ])('renders the control for %j as %s', async (shape, expected) => {
    const account = { ...buildAccount(), ...shape, credentials: { access_token: 'token' }, extra: {} } as any
    const wrapper = mountModal(account)
    await flushPromises()

    expect(wrapper.find('[data-testid="edit-tls-fingerprint"]').exists()).toBe(expected)
  })

  it('reflects an explicit opt-out for an OpenAI account', async () => {
    const account = {
      ...buildAccount(),
      platform: 'openai',
      type: 'oauth',
      credentials: { access_token: 'token' },
      extra: { enable_tls_fingerprint: false },
    } as any
    const wrapper = mountModal(account)
    await flushPromises()

    expect(wrapper.find('[data-testid="edit-tls-fingerprint"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="edit-tls-fingerprint-toggle"]').exists()).toBe(true)
  })
})

describe('EditAccountModal ollama_cloud regressions', () => {
  beforeEach(() => {
    resetPlatformCatalog()
    authIsSimpleMode.value = true
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
  })

  it('defaults missing api_protocol to adaptive and loads extra.allowed_models whitelist', async () => {
    const account = {
      ...buildAccount(),
      platform: 'ollama_cloud',
      type: 'apikey',
      credentials: {
        api_key: 'sk-ollama',
        account_mode: 'ollama_legacy'
      },
      extra: {
        allowed_models: ['qwen3.5:397b', 'gpt-oss:120b']
      }
    } as any
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)

    expect(wrapper.get('[data-testid="model-whitelist-value"]').text()).toBe('qwen3.5:397b,gpt-oss:120b')

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    const payload = updateAccountMock.mock.calls[0]?.[1]
    const submitted = payload?.credentials
    expect(submitted).toMatchObject({
      account_mode: 'ollama_legacy',
      api_protocol: 'adaptive',
      base_url: 'https://ollama.com/v1',
      model_mapping: {
        'qwen3.5:397b': 'qwen3.5:397b',
        'gpt-oss:120b': 'gpt-oss:120b'
      },
      api_base_urls: {
        chat_completions: 'https://ollama.com/v1',
        responses: 'https://ollama.com/v1',
        anthropic: 'https://ollama.com'
      }
    })
    expect(payload?.extra?.allowed_models).toBeUndefined()
    wrapper.unmount()
  })

  it('preserves custom base_url in chat_completions protocol and clears threshold override when switching to credits', async () => {
    const account = {
      ...buildAccount(),
      platform: 'ollama_cloud',
      type: 'apikey',
      credentials: {
        api_key: 'sk-ollama',
        account_mode: 'ollama_legacy',
        api_protocol: 'chat_completions',
        base_url: 'https://ollama-relay.internal/v1',
        account_scheduling_threshold: 85,
        model_mapping: { 'qwen3.5:397b': 'qwen3.5:397b' }
      },
      extra: {}
    } as any
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)

    const creditsBtn = wrapper
      .get('[data-testid="edit-generic-account-mode"]')
      .findAll('button')
      .find((btn) => btn.text().includes('admin.accounts.ollamaCloud.accountMode.credits'))
    expect(creditsBtn).toBeDefined()
    await creditsBtn!.trigger('click')
    await flushPromises()

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    const submitted = updateAccountMock.mock.calls[0]?.[1]?.credentials
    expect(submitted).toMatchObject({
      account_mode: 'ollama_credits',
      api_protocol: 'chat_completions',
      base_url: 'https://ollama-relay.internal/v1',
      monthly_credit_usd: 60,
      account_scheduling_threshold: null
    })
    wrapper.unmount()
  })

  it('loads, toggles, and clears openai_ignore_default_service_tier_downgrade on OpenAI API key accounts', async () => {
    const account = {
      ...buildAccount(),
      platform: 'openai',
      type: 'apikey',
      credentials: {
        api_key: 'sk-relay',
        base_url: 'http://127.0.0.1:8080/v1'
      },
      extra: {
        openai_ignore_default_service_tier_downgrade: true
      }
    } as any
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)
    const toggle = wrapper.get('[data-testid="openai-ignore-default-service-tier-downgrade-toggle"]')
    expect(toggle.attributes('aria-checked')).toBe('true')
    expect(
      wrapper.find('[data-testid="openai-ignore-default-service-tier-downgrade-custom-base-url-hint"]').exists()
    ).toBe(false)

    await toggle.trigger('click')
    expect(toggle.attributes('aria-checked')).toBe('false')
    expect(
      wrapper.find('[data-testid="openai-ignore-default-service-tier-downgrade-custom-base-url-hint"]').exists()
    ).toBe(true)

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).not.toHaveProperty(
      'openai_ignore_default_service_tier_downgrade'
    )
    wrapper.unmount()
  })

  it('enables openai_ignore_default_service_tier_downgrade and hides toggle on OpenAI OAuth', async () => {
    const apiKeyAccount = {
      ...buildAccount(),
      platform: 'openai',
      type: 'apikey',
      credentials: {
        api_key: 'sk-relay',
        base_url: 'https://codex-relay.example.com/v1'
      },
      extra: {}
    } as any
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset()
    checkMixedChannelRiskMock.mockResolvedValue({ has_risk: false })
    updateAccountMock.mockResolvedValue(apiKeyAccount)

    const wrapper = mountModal(apiKeyAccount)
    expect(
      wrapper.find('[data-testid="openai-ignore-default-service-tier-downgrade-custom-base-url-hint"]').exists()
    ).toBe(true)
    await wrapper.get('[data-testid="openai-ignore-default-service-tier-downgrade-toggle"]').trigger('click')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')

    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(
      updateAccountMock.mock.calls[0]?.[1]?.extra?.openai_ignore_default_service_tier_downgrade
    ).toBe(true)
    wrapper.unmount()

    const oauthAccount = {
      ...buildAccount(),
      platform: 'openai',
      type: 'oauth',
      extra: {}
    } as any
    const oauthWrapper = mountModal(oauthAccount)
    expect(
      oauthWrapper.find('[data-testid="openai-ignore-default-service-tier-downgrade-toggle"]').exists()
    ).toBe(false)
    oauthWrapper.unmount()
  })

  it('切回官方地址时停用并清除中转档位设置', async () => {
    const account = {
      ...buildAccount(),
      platform: 'openai' as const,
      type: 'apikey' as const,
      credentials: { api_key: 'sk-test', base_url: 'https://relay.example/v1' },
      extra: { openai_ignore_default_service_tier_downgrade: true }
    }
    updateAccountMock.mockReset().mockResolvedValue(account)
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    const wrapper = mountModal(account)
    const toggle = wrapper.get('[data-testid="openai-ignore-default-service-tier-downgrade-toggle"]')
    expect(toggle.attributes('aria-checked')).toBe('true')
    await wrapper.get('input[placeholder="https://api.openai.com"]').setValue('https://api.openai.com/v1')
    expect(toggle.attributes('disabled')).toBeDefined()
    expect(toggle.attributes('aria-checked')).toBe('false')
    await wrapper.get('input[placeholder="https://api.openai.com"]').setValue('https://another-relay.example/v1')
    expect(toggle.attributes('disabled')).toBeUndefined()
    expect(toggle.attributes('aria-checked')).toBe('false')
    await wrapper.get('input[placeholder="https://api.openai.com"]').setValue('https://api.openai.com/v1')
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).not.toHaveProperty(
      'openai_ignore_default_service_tier_downgrade'
    )
    wrapper.unmount()
  })

  it('resyncs openai_ignore_default_service_tier_downgrade when switching account prop while mounted', async () => {
    const enabledAccount = {
      ...buildAccount(),
      id: 101,
      platform: 'openai',
      type: 'apikey',
      credentials: { api_key: 'sk-1', base_url: 'http://127.0.0.1:8080/v1' },
      extra: { openai_ignore_default_service_tier_downgrade: true }
    } as any
    const disabledAccount = {
      ...buildAccount(),
      id: 102,
      platform: 'openai',
      type: 'apikey',
      credentials: { api_key: 'sk-2', base_url: 'https://api.openai.com' },
      extra: {}
    } as any

    const wrapper = mountModal(enabledAccount)
    expect(
      wrapper.get('[data-testid="openai-ignore-default-service-tier-downgrade-toggle"]').attributes('aria-checked')
    ).toBe('true')

    await wrapper.setProps({ account: disabledAccount })
    expect(
      wrapper.get('[data-testid="openai-ignore-default-service-tier-downgrade-toggle"]').attributes('aria-checked')
    ).toBe('false')
    wrapper.unmount()
  })
})

describe('EditAccountModal account-type rendering boundaries', () => {
  beforeEach(() => {
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    getAccountMock.mockReset()
    syncModelsMock.mockReset()
  })

  it.each([
    ['openai', 'apikey'],
    ['openai', 'oauth'],
    ['openai', 'setup-token'],
    ['anthropic', 'oauth'],
    ['anthropic', 'setup-token'],
    ['gemini', 'oauth'],
    ['gemini', 'service_account'],
    ['gemini', 'apikey'],
    ['antigravity', 'oauth'],
    ['grok', 'oauth'],
    ['grok', 'apikey'],
    ['bedrock', 'bedrock'],
    ['bedrock', 'apikey'],
  ])('renders the %s %s editor without writing on open', async (platform, type) => {
    const account = { ...buildAccount(), platform, type, credentials: { base_url: 'https://api.openai.com' } }
    const wrapper = mountModal(account)
    try {
      await nextTick()
      expect(wrapper.find('form#edit-account-form').exists()).toBe(true)
      expect(wrapper.get<HTMLInputElement>('form#edit-account-form input[type="text"]').element.value).toBe(account.name)
      expect(updateAccountMock).not.toHaveBeenCalled()
      expect(checkMixedChannelRiskMock).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it('switches credential modes locally without submitting or losing the account name', async () => {
    const account = { ...buildVertexAccount(), id: 20 }
    const wrapper = mountModal(account)
    const vm = wrapper.vm as any
    try {
      await nextTick()
      vm.editVertexApiKey = 'local-only'
      await nextTick()
      expect(vm.form.name).toBe(account.name)
      expect(vm.editVertexApiKey).toBe('local-only')
      expect(updateAccountMock).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })
})

describe('EditAccountModal parsing and stale diagnostics guards', () => {
  beforeEach(() => {
    getAccountMock.mockReset()
    syncModelsMock.mockReset()
  })

  it('normalizes stored retry statuses and Grok model mappings', () => {
    const wrapper = mountModal()
    const vm = wrapper.vm as any
    try {
      expect(vm.parsePoolModeRetryStatusCodes('')).toEqual([])
      expect(vm.parsePoolModeRetryStatusCodes('503,401,401,99,600,1.5,x')).toEqual([401, 503])
      expect(vm.formatPoolModeRetryStatusCodes(null)).toBe('')
      expect(vm.formatPoolModeRetryStatusCodes(['503', 401, 401, 99, 600, 1.5])).toBe('401, 503')
      expect(vm.normalizedGrokMapping(null)).toEqual({})
      expect(vm.normalizedGrokMapping({ ' a ': ' b ', blank: '', c: 3 })).toEqual({ a: 'b' })
      expect(vm.sameGrokMapping({ a: 'b' }, { a: 'b' })).toBe(true)
      expect(vm.sameGrokMapping({ a: 'b' }, { a: 'c' })).toBe(false)
      expect(vm.sameGrokMapping({ a: 'b' }, {})).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('discards diagnostics responses after the account changes', async () => {
    let resolveOld!: (value: unknown) => void
    getAccountMock.mockResolvedValue({ ...buildGrokOAuthAccount(), grok_model_diagnostics: null })
    const wrapper = mountModal(buildGrokOAuthAccount())
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      getAccountMock.mockReset().mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve }))
      const pending = vm.refreshGrokDiagnostics()
      expect(vm.diagnosticsLoading).toBe(true)
      await wrapper.setProps({ account: { ...buildAccount(), id: 99 } })
      resolveOld({ id: 5, grok_model_diagnostics: { models: ['stale'] } })
      await pending
      expect(vm.grokDiagnostics).toBeNull()
      expect(vm.diagnosticsLoading).toBe(false)
      await vm.refreshGrokDiagnostics()
      expect(getAccountMock).toHaveBeenCalledTimes(1)
      await wrapper.setProps({ account: { ...buildGrokOAuthAccount(), id: 5 } })
      getAccountMock.mockRejectedValueOnce(new Error('offline'))
      await vm.refreshGrokDiagnostics()
      expect(vm.diagnosticsRefreshFailed).toBe(true)
      expect(vm.diagnosticsLoading).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('does not sync an in-flight catalogue twice and reports metadata warnings', async () => {
    const account = buildGrokOAuthAccount()
    let resolveSync!: (value: unknown) => void
    syncModelsMock.mockReturnValueOnce(new Promise(resolve => { resolveSync = resolve }))
    getAccountMock.mockResolvedValue({ ...account, grok_model_diagnostics: { models: ['grok-new'] } })
    const wrapper = mountModal(account)
    const vm = wrapper.vm as any
    try {
      const first = vm.syncGrokDiagnostics()
      const duplicate = vm.syncGrokDiagnostics()
      expect(syncModelsMock).toHaveBeenCalledTimes(1)
      resolveSync({ discovery_source: 'configured_fallback', warnings: [{ code: 'upstream_model_metadata_partial' }] })
      await Promise.all([first, duplicate])
      expect(vm.grokDiagnostics.models).toEqual(['grok-new'])
      expect(vm.grokDiagnosticsSyncing).toBe(false)
      syncModelsMock.mockRejectedValueOnce(new Error('denied'))
      await vm.syncGrokDiagnostics()
      expect(vm.grokDiagnosticsSyncing).toBe(false)
      vm.modelRestrictionMode = 'whitelist'
      vm.grokApiKeyWhitelistRef = null
      vm.grokOAuthWhitelistRef = null
      await vm.requestGrokCatalogSync()
      expect(syncModelsMock).toHaveBeenCalledTimes(2)
    } finally {
      wrapper.unmount()
    }
  })
})

describe('EditAccountModal second wave: provider and credential partitions', () => {
  beforeEach(() => {
    authIsSimpleMode.value = true
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    getAccountMock.mockReset()
    syncModelsMock.mockReset()
    showErrorMock.mockReset()
    showSuccessMock.mockReset()
  })

  function buildBedrockAccount(credentials: Record<string, unknown>, credentialsStatus?: Record<string, boolean>) {
    return {
      ...buildAccount(),
      platform: 'anthropic',
      type: 'bedrock',
      credentials,
      credentials_status: credentialsStatus
    } as any
  }

  it.each([
    [{ anthropic_passthrough: true, anthropic_apikey_auth_scheme: 'authorization_bearer', web_search_emulation: true }, { anthropic_passthrough: true, anthropic_apikey_auth_scheme: 'authorization_bearer', web_search_emulation: 'enabled' }],
    [{ anthropic_passthrough: false, anthropic_apikey_auth_scheme: 'invalid', web_search_emulation: 'invalid' }, {}],
  ] as const)('normalizes stored Anthropic settings and removes stale extras: %j', async (extra, expected) => {
    const account = { ...buildAccount(), platform: 'anthropic', extra: { ...extra, keep: 'value' } }
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).toEqual({ ...expected, keep: 'value' })
    wrapper.unmount()
  })

  it('persists Anthropic bearer and web-search settings and clears them on opt-out', async () => {
    const account = { ...buildAccount(), platform: 'anthropic', extra: { keep: 'value' } }
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)
    const vm = wrapper.vm as any
    vm.anthropicPassthroughEnabled = true
    vm.anthropicAPIKeyAuthScheme = 'authorization_bearer'
    vm.webSearchEmulationMode = 'disabled'
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).toMatchObject({
      keep: 'value',
      anthropic_passthrough: true,
      anthropic_apikey_auth_scheme: 'authorization_bearer',
      web_search_emulation: 'disabled'
    })

    vm.anthropicPassthroughEnabled = false
    vm.anthropicAPIKeyAuthScheme = 'x_api_key'
    vm.webSearchEmulationMode = 'default'
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(updateAccountMock.mock.calls[1]?.[1]?.extra).toEqual({ keep: 'value' })
    wrapper.unmount()
  })

  it('preserves redacted Bedrock SigV4 secrets while updating region and session token', async () => {
    const credentials = { auth_mode: 'sigv4', aws_region: 'us-east-1', aws_access_key_id: 'AKIA-SAVED', aws_force_global: 'true' }
    const account = buildBedrockAccount(credentials, { has_aws_secret_access_key: true })
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)
    const vm = wrapper.vm as any
    vm.editBedrockRegion = 'eu-west-1'
    vm.editBedrockSessionToken = ' session-token '
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials).toEqual({
      ...credentials,
      aws_region: 'eu-west-1',
      aws_session_token: 'session-token'
    })
    expect(account.credentials).toEqual(credentials)
    wrapper.unmount()
  })

  it('rotates a redacted Bedrock API key with trimmed input', async () => {
    const account = buildBedrockAccount({ auth_mode: 'apikey', aws_region: 'us-east-1' }, { has_api_key: true })
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)
    const vm = wrapper.vm as any
    vm.editBedrockApiKeyValue = ' replacement '
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials.api_key).toBe('replacement')
    wrapper.unmount()
  })

  it('clears Bedrock force-global and pool settings when disabled', async () => {
    const account = buildBedrockAccount({
      auth_mode: 'apikey',
      aws_region: 'us-east-1',
      aws_force_global: 'true',
      pool_mode: true,
      pool_mode_retry_count: 5,
      pool_mode_retry_status_codes: [503]
    }, { has_api_key: true })
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)
    const vm = wrapper.vm as any
    vm.editBedrockForceGlobal = false
    vm.poolModeEnabled = false
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()

    const credentials = updateAccountMock.mock.calls[0]?.[1]?.credentials
    expect(credentials).not.toHaveProperty('aws_force_global')
    expect(credentials).not.toHaveProperty('pool_mode')
    expect(credentials).not.toHaveProperty('pool_mode_retry_count')
    expect(credentials).not.toHaveProperty('pool_mode_retry_status_codes')
    wrapper.unmount()
  })

  it.each([
    [{ project_id: '', client_email: 'sa@example.test', location: 'global' }, 'admin.accounts.vertexSaJsonMissingProjectId'],
    [{ project_id: 'p', client_email: '', location: 'global' }, 'admin.accounts.vertexSaJsonMissingClientEmail'],
  ] as const)('rejects incomplete Vertex SA metadata without writing: %j', async (credentials, errorKey) => {
    const account = {
      ...buildVertexAccount(),
      credentials: { ...credentials, service_account_json: '{}' },
      credentials_status: { has_service_account_json: true }
    }
    const wrapper = mountModal(account)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(showErrorMock).toHaveBeenCalledWith(errorKey)
    expect(updateAccountMock).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('uses the default Vertex location when the stored location is blank', async () => {
    const account = {
      ...buildVertexAccount(),
      credentials: { project_id: 'p', client_email: 'sa@example.test', location: '', service_account_json: '{}' },
      credentials_status: { has_service_account_json: true }
    }
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials.location).toBe('us-central1')
    wrapper.unmount()
  })

  it('normalizes pool retry counts and status codes and removes them when disabled', async () => {
    const account = { ...buildAccount(), credentials: { api_key: 'sk', pool_mode: true, pool_mode_retry_count: 2, pool_mode_retry_status_codes: [503] } }
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)
    const vm = wrapper.vm as any
    vm.poolModeRetryCount = 99
    vm.poolModeRetryStatusCodesInput = '503,401,401,99,600,1.5,x'
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials).toMatchObject({
      pool_mode: true,
      pool_mode_retry_count: 10,
      pool_mode_retry_status_codes: [401, 503]
    })

    vm.poolModeEnabled = false
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(updateAccountMock.mock.calls[1]?.[1]?.credentials).not.toHaveProperty('pool_mode')
    expect(updateAccountMock.mock.calls[1]?.[1]?.credentials).not.toHaveProperty('pool_mode_retry_count')
    expect(updateAccountMock.mock.calls[1]?.[1]?.credentials).not.toHaveProperty('pool_mode_retry_status_codes')
    wrapper.unmount()
  })

  it('removes custom error codes when the feature is disabled', async () => {
    const account = { ...buildAccount(), credentials: { api_key: 'sk', custom_error_codes_enabled: true, custom_error_codes: [401, 503] } }
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)
    const vm = wrapper.vm as any
    vm.customErrorCodesEnabled = false
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials).not.toHaveProperty('custom_error_codes_enabled')
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials).not.toHaveProperty('custom_error_codes')
    wrapper.unmount()
  })

  it('rejects enabled temporary-unschedulable rules with no valid entries', async () => {
    const account = { ...buildAccount(), credentials: { api_key: 'sk', temp_unschedulable_enabled: true, temp_unschedulable_rules: [{ error_code: 99, keywords: ['bad'], duration_minutes: 10 }] } }
    const wrapper = mountModal(account)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(showErrorMock).toHaveBeenCalledWith('admin.accounts.tempUnschedulable.rulesInvalid')
    expect(updateAccountMock).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('saves normalized temporary rules and removes them when disabled', async () => {
    const account = buildAccount()
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)
    const vm = wrapper.vm as any
    vm.tempUnschedEnabled = true
    vm.tempUnschedRules = [{ error_code: 429, keywords: ' rate limit, too many requests; ', duration_minutes: 10, description: ' retry ', scope: 'model' }]
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials.temp_unschedulable_rules).toEqual([{
      error_code: 429,
      keywords: ['rate limit', 'too many requests'],
      duration_minutes: 10,
      description: 'retry',
      scope: 'model'
    }])

    vm.tempUnschedEnabled = false
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(updateAccountMock.mock.calls[1]?.[1]?.credentials).not.toHaveProperty('temp_unschedulable_enabled')
    expect(updateAccountMock.mock.calls[1]?.[1]?.credentials).not.toHaveProperty('temp_unschedulable_rules')
    wrapper.unmount()
  })

  it.each([
    ['0', 100],
    ['101', 100],
    ['84.9', 84],
    ['', 100],
  ] as const)('normalizes scheduling threshold %s', async (input, expected) => {
    const account = { ...buildAccount(), platform: 'kimi', credentials: { api_key: 'sk' } }
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)
    const vm = wrapper.vm as any
    vm.accountSchedulingThresholdOverrideEnabled = true
    vm.accountSchedulingThresholdOverrideValue = input
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials.account_scheduling_threshold).toBe(expected)
    wrapper.unmount()
  })

  it('preserves Antigravity legacy whitelist as mappings and toggles scheduling extras', async () => {
    const account = {
      ...buildAntigravityAccount(),
      credentials: { access_token: 'token', model_whitelist: ['gemini-pro', ' gemini-flash '] },
      extra: { mixed_scheduling: true, allow_overages: true, keep: 1 }
    }
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)
    const vm = wrapper.vm as any
    vm.mixedScheduling = false
    vm.allowOverages = false
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials.model_mapping).toEqual({ 'gemini-pro': 'gemini-pro', 'gemini-flash': 'gemini-flash' })
    expect(updateAccountMock.mock.calls[0]?.[1]?.credentials).not.toHaveProperty('model_whitelist')
    expect(updateAccountMock.mock.calls[0]?.[1]?.extra).toEqual({ keep: 1 })
    wrapper.unmount()
  })

  it('persists general scheduling edits and resets the draft on close and reopen', async () => {
    const account = { ...buildAccount(), concurrency: 4, priority: 3, rate_multiplier: 1.5, proxy_id: null, load_factor: null }
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)
    const vm = wrapper.vm as any
    vm.form.proxy_id = 9
    vm.form.concurrency = 11
    vm.form.priority = 8
    vm.form.rate_multiplier = 2.25
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(updateAccountMock.mock.calls[0]?.[1]).toMatchObject({ proxy_id: 9, concurrency: 11, priority: 8, rate_multiplier: 2.25, load_factor: 0 })

    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    expect((wrapper.vm as any).form).toMatchObject({ proxy_id: null, concurrency: 4, priority: 3, rate_multiplier: 1.5, load_factor: null })
    expect(updateAccountMock).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('drops a late update result after switching accounts without success or draft replacement', async () => {
    let resolveUpdate!: (value: unknown) => void
    updateAccountMock.mockReturnValueOnce(new Promise(resolve => { resolveUpdate = resolve }))
    const wrapper = mountModal(buildAccount())
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()
    expect(updateAccountMock).toHaveBeenCalledOnce()

    await wrapper.setProps({ account: { ...buildAccount(), id: 42, name: 'Other' } })
    resolveUpdate(buildAccount())
    await flushPromises()
    expect(showSuccessMock).not.toHaveBeenCalled()
    expect(wrapper.emitted('updated')).toBeUndefined()
    expect(wrapper.get<HTMLInputElement>('form#edit-account-form input[type="text"]').element.value).toBe('Other')
    wrapper.unmount()
  })

  it.each([
    [[{ name: 'Bad Header', value: 'x' }], 'admin.accounts.headerOverride.invalidName'],
    [[{ name: 'X-Test', value: 'one' }, { name: 'x-test', value: 'two' }], 'admin.accounts.headerOverride.duplicateName'],
  ] as const)('rejects invalid or duplicate header overrides before writing: %j', async (rows, errorKey) => {
    const account = buildAccount()
    const wrapper = mountModal(account)
    const vm = wrapper.vm as any
    vm.headerOverrideEnabled = true
    vm.headerOverrideRows = rows
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()

    expect(showErrorMock).toHaveBeenCalledWith(errorKey)
    expect(updateAccountMock).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('syncs Antigravity upstream models and manages temp-rule presets and custom error codes', async () => {
    const wrapper = mountModal(buildAntigravityAccount())
    const vm = wrapper.vm as any
    syncModelsMock.mockResolvedValueOnce({ models: ['new-model'] })
    const syncButton = wrapper.findAll('button').find(button => button.text().includes('admin.accounts.syncUpstreamModels'))!
    await syncButton.trigger('click')
    await flushPromises()
    expect(syncModelsMock).toHaveBeenCalledWith(3)
    expect(vm.antigravityModelMappings).toContainEqual({ from: 'new-model', to: 'new-model' })
    expect(showSuccessMock).toHaveBeenCalledWith('admin.accounts.syncUpstreamModelsSuccess')

    syncModelsMock.mockResolvedValueOnce({ models: [] })
    await syncButton.trigger('click')
    await flushPromises()

    vm.tempUnschedEnabled = true
    await nextTick()
    const preset = wrapper.findAll('button')
      .find(button => button.text().includes('admin.accounts.tempUnschedulable.presets.overloadLabel'))!
    await preset.trigger('click')
    await preset.trigger('click')
    expect(vm.tempUnschedRules).toHaveLength(2)
    expect(vm.tempUnschedRules[0]).toMatchObject({ error_code: 529, scope: 'model' })
    vm.moveTempUnschedRule(1, 99)
    vm.moveTempUnschedRule(0, -99)
    expect(vm.tempUnschedRules).toHaveLength(2)

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    try {
      const apiWrapper = mountModal(buildAccount())
      const apiVm = apiWrapper.vm as any
      apiVm.customErrorCodesEnabled = true
      await nextTick()
      const input = apiWrapper.get('input[placeholder="admin.accounts.enterErrorCode"]')
      const addButton = input.element.parentElement!.querySelector('button')!
      await input.setValue('99')
      addButton.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await flushPromises()
      expect(showErrorMock).toHaveBeenLastCalledWith('admin.accounts.invalidErrorCode')

      await input.setValue('401')
      addButton.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await flushPromises()
      expect(apiVm.selectedErrorCodes).toContain(401)

      await input.setValue('429')
      confirm.mockReturnValue(false)
      addButton.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await flushPromises()
      expect(apiVm.selectedErrorCodes).not.toContain(429)
      confirm.mockReturnValue(true)
      addButton.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await flushPromises()
      expect(apiVm.selectedErrorCodes).toContain(429)

      await input.setValue('429')
      addButton.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await flushPromises()
      expect(apiVm.selectedErrorCodes.filter((code: number) => code === 429)).toHaveLength(1)
      apiWrapper.unmount()
    } finally {
      confirm.mockRestore()
      wrapper.unmount()
    }
  })
})

describe('EditAccountModal gap coverage: capability labels, guards, and mixed channels', () => {
  beforeEach(() => {
    authIsSimpleMode.value = true
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    getAccountMock.mockReset()
    syncModelsMock.mockReset()
    showErrorMock.mockReset()
    showSuccessMock.mockReset()
    showWarningMock.mockReset()
    tlsProfilesListMock.mockReset().mockResolvedValue([])
    webSearchConfigMock.mockReset().mockResolvedValue({ enabled: false, providers: [] })
  })

  it('covers TLS profile options, OpenAI status labels, mappings, and validation guards', async () => {
    webSearchConfigMock.mockRejectedValueOnce(new Error('settings offline'))
    tlsProfilesListMock.mockResolvedValue([{ id: 11, name: 'Desktop' }])
    const wrapper = mountModal(buildAccount())
    const vm = wrapper.vm as any
    const confirm = vi.spyOn(window, 'confirm')
    try {
      await flushPromises()
      expect(vm.webSearchGlobalEnabled).toBe(false)
      expect(vm.tlsFingerprintProfiles).toEqual([{ id: 11, name: 'Desktop' }])
      expect(vm.tlsFingerprintProfileOptions.map((option: any) => option.value)).toEqual([null, 11])
      expect(vm.tlsFingerprintProfileOptions[0].label).toBe('admin.accounts.quotaControl.tlsFingerprint.codexProfile')

      await wrapper.setProps({ account: { ...buildAccount(), platform: 'anthropic', type: 'oauth', credentials: { access_token: 'token' } } })
      await flushPromises()
      expect(vm.tlsFingerprintProfileOptions.map((option: any) => option.value)).toEqual([null, -1, 11])
      expect(vm.tlsFingerprintProfileOptions[0].label).toBe('admin.accounts.quotaControl.tlsFingerprint.defaultProfile')

      await wrapper.setProps({ account: { ...buildAccount(), extra: { openai_compact_mode: 'force_on' } } })
      expect(vm.openAICompactStatusKey).toBe('admin.accounts.openai.compactSupported')
      await wrapper.setProps({ account: { ...buildAccount(), extra: { openai_compact_mode: 'force_off' } } })
      expect(vm.openAICompactStatusKey).toBe('admin.accounts.openai.compactUnsupported')
      await wrapper.setProps({ account: { ...buildAccount(), platform: 'anthropic', extra: {} } })
      expect(vm.openAICompactStatusKey).toBe('')
      await wrapper.setProps({ account: { ...buildAccount(), extra: { openai_compact_supported: true } } })
      expect(vm.openAICompactStatusKey).toBe('admin.accounts.openai.compactSupported')
      await wrapper.setProps({ account: { ...buildAccount(), extra: { openai_compact_supported: false } } })
      expect(vm.openAICompactStatusKey).toBe('admin.accounts.openai.compactUnsupported')
      await wrapper.setProps({ account: buildAccount() })
      expect(vm.openAICompactStatusKey).toBe('admin.accounts.openai.compactAuto')

      vm.openAIResponsesMode = 'force_responses'
      expect(vm.openAIResponsesStatusKey).toBe('admin.accounts.openai.responsesStatusForcedResponses')
      vm.openAIResponsesMode = 'force_chat_completions'
      expect(vm.openAIResponsesStatusKey).toBe('admin.accounts.openai.responsesStatusForcedChatCompletions')
      vm.openAIResponsesMode = 'auto'
      await wrapper.setProps({ account: { ...buildAccount(), extra: { openai_responses_supported: true } } })
      expect(vm.openAIResponsesStatusKey).toBe('admin.accounts.openai.responsesStatusAutoSupported')
      expect(vm.openAITextEndpointCapabilityLabel).toBe('admin.accounts.openai.capabilityResponsesAuto')
      await wrapper.setProps({ account: { ...buildAccount(), extra: { openai_responses_supported: false } } })
      expect(vm.openAIResponsesStatusKey).toBe('admin.accounts.openai.responsesStatusAutoUnsupported')
      expect(vm.openAITextEndpointCapabilityLabel).toBe('admin.accounts.openai.capabilityChatCompletionsAuto')
      await wrapper.setProps({ account: buildAccount() })
      expect(vm.openAIResponsesStatusKey).toBe('admin.accounts.openai.responsesStatusAutoUnknown')
      expect(vm.openAITextEndpointCapabilityLabel).toBe('admin.accounts.openai.capabilityTextAuto')

      vm.antigravityModelMappings = []
      vm.addAntigravityModelMapping()
      vm.antigravityModelMappings[0] = { from: 'a-model', to: 'b-model' }
      vm.addAntigravityPresetMapping('a-model', 'other')
      expect(vm.antigravityModelMappings).toEqual([{ from: 'a-model', to: 'b-model' }])
      vm.addAntigravityPresetMapping('m-model', 'n-model')
      expect(vm.antigravityModelMappings).toHaveLength(2)
      vm.removeAntigravityModelMapping(1)
      expect(vm.antigravityModelMappings).toEqual([{ from: 'a-model', to: 'b-model' }])

      vm.openAICompactModelMappings = []
      vm.addOpenAICompactModelMapping()
      vm.openAICompactModelMappings[0] = { from: 'c-model', to: 'd-model' }
      vm.removeOpenAICompactModelMapping(0)
      expect(vm.openAICompactModelMappings).toEqual([])

      vm.selectedErrorCodes = []
      confirm.mockReturnValue(false)
      vm.toggleErrorCode(429)
      expect(vm.selectedErrorCodes).toEqual([])
      confirm.mockReturnValue(true)
      vm.toggleErrorCode(429)
      vm.toggleErrorCode(429)
      expect(vm.selectedErrorCodes).toEqual([])
      confirm.mockReturnValue(false)
      vm.toggleErrorCode(529)
      expect(vm.selectedErrorCodes).toEqual([])
      vm.customErrorCodeInput = 529
      vm.addCustomErrorCode()
      expect(vm.selectedErrorCodes).toEqual([])
      confirm.mockReturnValue(true)
      vm.addCustomErrorCode()
      vm.addCustomErrorCode()
      expect(vm.selectedErrorCodes).toEqual([529])
      vm.removeErrorCode(999)
      expect(vm.selectedErrorCodes).toEqual([529])
      vm.removeErrorCode(529)
      expect(vm.selectedErrorCodes).toEqual([])

      expect(vm.buildTempUnschedRules([
        { error_code: 99, keywords: 'busy', duration_minutes: 30, description: '', scope: 'model' },
        { error_code: 529, keywords: ' , ; ', duration_minutes: 30, description: '', scope: 'model' },
        { error_code: 529, keywords: 'busy', duration_minutes: 0, description: '', scope: 'model' },
        { error_code: 529, keywords: 'busy', duration_minutes: 30.9, description: ' trimmed ', scope: 'model' }
      ])).toEqual([{ error_code: 529, keywords: ['busy'], duration_minutes: 30, description: 'trimmed', scope: 'model' }])
      vm.tempUnschedRules = []
      vm.addTempUnschedRule({ error_code: 529, keywords: 'busy', duration_minutes: 10, description: '', scope: 'model' })
      vm.addTempUnschedRule()
      expect(vm.tempUnschedRules).toHaveLength(2)
      expect(vm.tempUnschedRules[1]).toMatchObject({ error_code: null, scope: 'model' })
      vm.moveTempUnschedRule(0, -1)
      vm.moveTempUnschedRule(0, 5)
      vm.removeTempUnschedRule(1)
      expect(vm.tempUnschedRules).toHaveLength(1)
    } finally {
      confirm.mockRestore()
      wrapper.unmount()
    }
  })

  it('handles mixed-channel details, stale sync guards, and upstream sync warnings', async () => {
    const wrapper = mountModal(buildAntigravityAccount())
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      expect(vm.buildMixedChannelDetails()).toBeNull()
      expect(vm.buildMixedChannelDetails({ details: {} } as any)).toEqual({
        groupName: 'Unknown',
        currentPlatform: 'Unknown',
        otherPlatform: 'Unknown'
      })
      expect(vm.buildMixedChannelDetails({
        details: { group_name: 'Mixed', current_platform: 'anthropic', other_platform: 'antigravity' }
      } as any)).toEqual({
        groupName: 'Mixed',
        currentPlatform: 'anthropic',
        otherPlatform: 'antigravity'
      })

      await vm.handleMixedChannelConfirm()
      expect(vm.showMixedChannelWarning).toBe(false)
      vm.handleMixedChannelCancel()

      const action = vi.fn().mockResolvedValue(undefined)
      checkMixedChannelRiskMock.mockResolvedValueOnce({ has_risk: false })
      expect(await vm.ensureAntigravityMixedChannelConfirmed(action)).toBe(true)
      checkMixedChannelRiskMock.mockResolvedValueOnce({
        has_risk: true,
        details: { group_name: 'Mixed' }
      })
      expect(await vm.ensureAntigravityMixedChannelConfirmed(action)).toBe(false)
      expect(vm.showMixedChannelWarning).toBe(true)
      expect(vm.mixedChannelWarningDetails).toMatchObject({ groupName: 'Mixed' })
      await vm.handleMixedChannelConfirm()
      expect(action).toHaveBeenCalledTimes(1)
      expect(vm.antigravityMixedChannelConfirmed).toBe(true)
      expect(vm.showMixedChannelWarning).toBe(false)
      expect(await vm.ensureAntigravityMixedChannelConfirmed(action)).toBe(true)

      vm.antigravityMixedChannelConfirmed = false
      checkMixedChannelRiskMock.mockRejectedValueOnce({ message: 'risk offline' })
      expect(await vm.ensureAntigravityMixedChannelConfirmed(action)).toBe(false)
      expect(showErrorMock).toHaveBeenLastCalledWith('risk offline')
      checkMixedChannelRiskMock.mockRejectedValueOnce({})
      expect(await vm.ensureAntigravityMixedChannelConfirmed(action)).toBe(false)
      expect(showErrorMock).toHaveBeenLastCalledWith('admin.accounts.failedToUpdate')
      vm.handleMixedChannelCancel()

      syncModelsMock.mockResolvedValueOnce({
        models: [' fresh-model '],
        warnings: [{ code: 'upstream_model_metadata_incomplete' }]
      })
      await vm.syncAntigravityUpstreamModels()
      expect(showWarningMock).toHaveBeenCalledWith('admin.accounts.syncUpstreamModelsMetadataIncomplete')
      expect(vm.antigravityModelMappings).toContainEqual({ from: 'fresh-model', to: 'fresh-model' })

      const mappingsBefore = vm.antigravityModelMappings.length
      syncModelsMock.mockResolvedValueOnce({ models: ['gemini-2.5-flash'] })
      await vm.syncAntigravityUpstreamModels()
      expect(vm.antigravityModelMappings).toHaveLength(mappingsBefore)

      syncModelsMock.mockRejectedValueOnce(new Error('sync offline'))
      await vm.syncAntigravityUpstreamModels()
      expect(showErrorMock).toHaveBeenLastCalledWith('admin.accounts.syncUpstreamModelsError')
      expect(vm.isSyncingAntigravityUpstream).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('reads object endpoint capabilities, keeps the last capability checked, and rejects invalid saved status', async () => {
    const account = buildAccount()
    account.credentials.openai_capabilities = {
      chat_completions: true,
      embeddings: false,
      seedance: true
    }
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      expect(vm.openAIEndpointCapabilities).toEqual(['chat_completions', 'seedance'])
      vm.form.status = 'invalid'
      await wrapper.get('form#edit-account-form').trigger('submit.prevent')
      await flushPromises()
      expect(showErrorMock).toHaveBeenCalledWith('admin.accounts.pleaseSelectStatus')
      expect(updateAccountMock).not.toHaveBeenCalled()

      vm.form.status = 'active'
      vm.openAIEndpointCapabilities = ['chat_completions']
      await nextTick()
      const chat = wrapper.get('[data-testid="openai-endpoint-capability-chat_completions"]')
      await chat.setValue(false)
      expect(vm.openAIEndpointCapabilities).toEqual(['chat_completions'])
      expect((chat.element as HTMLInputElement).checked).toBe(true)

      await wrapper.get('form#edit-account-form').trigger('submit.prevent')
      await flushPromises()
      expect(updateAccountMock).toHaveBeenCalledOnce()
      expect(updateAccountMock.mock.calls[0]?.[1]?.credentials?.openai_capabilities).toEqual(['chat_completions'])
    } finally {
      wrapper.unmount()
    }

    const fallbackWrapper = mountModal({
      ...buildAccount(),
      credentials: { api_key: 'sk-test', openai_capabilities: { chat_completions: false } }
    })
    try {
      await flushPromises()
      expect((fallbackWrapper.vm as any).openAIEndpointCapabilities).toEqual(['chat_completions', 'embeddings'])
    } finally {
      fallbackWrapper.unmount()
    }
  })
})

describe('EditAccountModal remaining settings and mixed-channel workflows', () => {
  beforeEach(() => {
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    showErrorMock.mockReset()
    showSuccessMock.mockReset()
    showWarningMock.mockReset()
  })

  it('propagates Ollama Cloud usage updates to the parent account only when an account is loaded', async () => {
    const account = buildAccount()
    account.ollama_cloud_usage = {
      eligible: true,
      configured: false,
      encryption_key_configured: true,
      account_id: 1,
      mode: 'ollama_legacy',
      snapshot: null
    } as any
    const updatedState = { ...account.ollama_cloud_usage, configured: true } as any

    const wrapper = mountModal(account)
    try {
      await flushPromises()
      const child = wrapper.findComponent(OllamaCloudUsageSettings)
      expect(child.exists()).toBe(true)
      child.vm.$emit('updated', updatedState)
      await nextTick()
      expect(wrapper.emitted('updated')?.at(-1)?.[0]).toMatchObject({
        id: account.id,
        ollama_cloud_usage: updatedState
      })
    } finally {
      wrapper.unmount()
    }

    const emptyWrapper = mountModal(null as any)
    try {
      const vm = emptyWrapper.vm as any
      vm.handleOllamaCloudUsageUpdated(updatedState)
      expect(emptyWrapper.emitted('updated')).toBeUndefined()
    } finally {
      emptyWrapper.unmount()
    }
  })

  it('applies a CN base URL preset to account mode, protocol, and base URL before saving', async () => {
    const account = buildAccount()
    account.platform = 'kimi'
    account.credentials = {
      api_key: 'sk-kimi',
      account_mode: 'payg',
      api_protocol: 'chat_completions',
      base_url: 'https://api.moonshot.cn/v1'
    }
    updateAccountMock.mockResolvedValue(account)

    const wrapper = mountModal(account)
    try {
      await flushPromises()
      const presets = wrapper.findComponent({ name: 'CnBaseUrlPresets' })
      expect(presets.exists()).toBe(true)
      presets.vm.$emit('select', {
        mode: 'coding',
        protocol: 'anthropic',
        url: 'https://api.kimi.com/coding'
      })
      await flushPromises()
      await wrapper.get('form#edit-account-form').trigger('submit.prevent')
      await flushPromises()

      expect(updateAccountMock).toHaveBeenCalledOnce()
      expect(updateAccountMock.mock.calls[0]?.[1]?.credentials).toMatchObject({
        account_mode: 'coding',
        api_protocol: 'anthropic',
        base_url: 'https://api.kimi.com/coding'
      })
    } finally {
      wrapper.unmount()
    }
  })

  it('requires confirmation for a risky Antigravity edit and submits the confirmed retry', async () => {
    const account = buildAntigravityAccount()
    updateAccountMock.mockResolvedValue(account)
    checkMixedChannelRiskMock.mockResolvedValueOnce({
      has_risk: true,
      details: {
        group_name: 'Mixed',
        current_platform: 'anthropic',
        other_platform: 'antigravity'
      }
    })

    const wrapper = mountModal(account)
    try {
      await flushPromises()
      await wrapper.get('form#edit-account-form').trigger('submit.prevent')
      await flushPromises()
      const vm = wrapper.vm as any
      expect(updateAccountMock).not.toHaveBeenCalled()
      expect(vm.showMixedChannelWarning).toBe(true)
      expect(vm.mixedChannelWarningDetails).toMatchObject({ groupName: 'Mixed' })

      await vm.handleMixedChannelConfirm()
      await flushPromises()
      expect(updateAccountMock).toHaveBeenCalledOnce()
      expect(updateAccountMock.mock.calls[0]?.[1]).toMatchObject({
        confirm_mixed_channel_risk: true
      })
      expect(showSuccessMock).toHaveBeenCalledWith('admin.accounts.accountUpdated')
      expect(wrapper.emitted('updated')).toHaveLength(1)
    } finally {
      wrapper.unmount()
    }
  })

  it('retries a 409 mixed-channel save only after explicit confirmation', async () => {
    const account = buildAntigravityAccount()
    updateAccountMock
      .mockRejectedValueOnce({
        status: 409,
        error: 'mixed_channel_warning',
        message: 'Mixed channel detected'
      })
      .mockResolvedValueOnce(account)

    const wrapper = mountModal(account)
    try {
      await flushPromises()
      await wrapper.get('form#edit-account-form').trigger('submit.prevent')
      await flushPromises()
      const vm = wrapper.vm as any
      expect(updateAccountMock).toHaveBeenCalledOnce()
      expect(vm.showMixedChannelWarning).toBe(true)
      expect(vm.mixedChannelWarningRawMessage).toBe('Mixed channel detected')
      expect(showErrorMock).not.toHaveBeenCalled()

      await vm.handleMixedChannelConfirm()
      await flushPromises()
      expect(updateAccountMock).toHaveBeenCalledTimes(2)
      expect(updateAccountMock.mock.calls[1]?.[1]).toMatchObject({
        confirm_mixed_channel_risk: true
      })
      expect(showErrorMock).not.toHaveBeenCalled()
      expect(showSuccessMock).toHaveBeenCalledWith('admin.accounts.accountUpdated')
    } finally {
      wrapper.unmount()
    }
  })
})

const editQuotaEvents = [
  'totalLimit', 'dailyLimit', 'weeklyLimit',
  'quotaNotifyDailyEnabled', 'quotaNotifyDailyThreshold', 'quotaNotifyDailyThresholdType',
  'quotaNotifyWeeklyEnabled', 'quotaNotifyWeeklyThreshold', 'quotaNotifyWeeklyThresholdType',
  'quotaNotifyTotalEnabled', 'quotaNotifyTotalThreshold', 'quotaNotifyTotalThresholdType',
  'dailyResetMode', 'dailyResetHour', 'weeklyResetMode', 'weeklyResetDay', 'weeklyResetHour', 'resetTimezone'
]

const EditQuotaLimitCardStub = defineComponent({
  name: 'QuotaLimitCard',
  emits: editQuotaEvents.map(event => `update:${event}`),
  template: `
    <div>
      <button
        v-for="event in quotaEvents"
        :key="event"
        type="button"
        :data-quota-event="event"
        @click="$emit('update:' + event, event.endsWith('Enabled') ? true : 5)"
      >{{ event }}</button>
    </div>
  `,
  data: () => ({ quotaEvents: editQuotaEvents })
})

const EditChildActionStub = defineComponent({
  name: 'EditChildAction',
  emits: ['update:modelValue', 'completed', 'created', 'select', 'update:rows', 'updated'],
  template: `
    <div>
      <button type="button" data-edit-child="outbound" @click="$emit('update:modelValue', { id: 5, name: 'identity' })">outbound</button>
      <button type="button" data-edit-child="completed" @click="$emit('completed')">completed</button>
      <button type="button" data-edit-child="created" @click="$emit('created')">created</button>
      <button type="button" data-edit-child="select-base" @click="$emit('select', 'https://api.example.test/v1')">select</button>
      <button type="button" data-edit-child="rows" @click="$emit('update:rows', [{ key: 'X-Test', value: '1' }])">rows</button>
      <button type="button" data-edit-child="updated" @click="$emit('updated', { id: 1 })">updated</button>
    </div>
  `
})

function editExtraStubs() {
  return {
    OutboundIdentityEditor: EditChildActionStub,
    QuotaLimitCard: EditQuotaLimitCardStub,
    CNOAuthPanel: EditChildActionStub,
    ZhipuLinkPanel: EditChildActionStub,
    GrokBaseUrlPresets: EditChildActionStub,
    HeaderOverrideEditor: EditChildActionStub,
    StepFunUsageSettings: EditChildActionStub,
    OpenCodeGoProtocolRulesEditor: EditChildActionStub,
    OpenAIImageSizeTiersField: EditChildActionStub,
    OllamaCloudUsageSettings: EditChildActionStub
  }
}

async function clickAllEditChildActions(wrapper: ReturnType<typeof mountModal>) {
  for (const button of wrapper.findAll('[data-edit-child], [data-quota-event], [data-testid="rewrite-to-snapshot"]')) {
    if (button.attributes('disabled') === undefined) await button.trigger('click')
  }
  await nextTick()
}

async function exerciseEditForm(wrapper: ReturnType<typeof mountModal>, label: string) {
  const form = wrapper.get('form#edit-account-form')
  const toggled = new WeakSet<Element>()
  const edited = new WeakSet<Element>()
  for (let pass = 0; pass < 3; pass += 1) {
    let changed = false
    for (const box of form.findAll('input[type="checkbox"]')) {
      if (toggled.has(box.element) || box.attributes('disabled') !== undefined) continue
      toggled.add(box.element)
      const input = box.element as HTMLInputElement
      if (!input.checked) {
        await box.setValue(true)
        changed = true
      }
    }
    for (const radio of form.findAll('input[type="radio"]')) {
      if (radio.attributes('disabled') !== undefined) continue
      await radio.setValue(true)
      changed = true
    }
    for (const button of form.findAll('button[role="switch"]')) {
      if (toggled.has(button.element) || button.attributes('disabled') !== undefined) continue
      toggled.add(button.element)
      if (button.attributes('aria-checked') !== 'true') {
        await button.trigger('click')
        changed = true
      }
    }
    for (const control of form.findAll('input, textarea, select')) {
      if (edited.has(control.element) || control.attributes('disabled') !== undefined || control.attributes('readonly') !== undefined) continue
      const el = control.element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      const tag = el.tagName.toLowerCase()
      if (tag === 'input') {
        const input = el as HTMLInputElement
        if (['checkbox', 'radio', 'file', 'color', 'hidden', 'submit', 'button'].includes(input.type)) continue
        edited.add(control.element)
        if (input.type === 'number') {
          const min = input.min !== '' ? Number(input.min) : Number.NEGATIVE_INFINITY
          const max = input.max !== '' ? Number(input.max) : Number.POSITIVE_INFINITY
          const step = input.step && input.step !== 'any' ? Number(input.step) : 1
          const current = input.value === '' ? Number.NaN : Number(input.value)
          let next = Number.isFinite(current) ? current + (Number.isFinite(step) ? step : 1) : 1
          if (Number.isFinite(min) && next < min) next = min
          if (Number.isFinite(max) && next > max) next = Number.isFinite(min) ? min : max
          if (next === current) next = current === 0 ? 1 : 0
          await control.setValue(String(Number(next.toFixed(6))))
        } else if (input.type === 'password') {
          edited.add(control.element)
          await control.setValue('sk-edit-secret')
        } else if (input.type === 'datetime-local') {
          edited.add(control.element)
          await control.setValue('2026-03-04T12:30')
        } else if (input.type === 'time') {
          edited.add(control.element)
          await control.setValue('12:30')
        } else if (input.type === 'date') {
          edited.add(control.element)
          await control.setValue('2026-03-04')
        } else {
          edited.add(control.element)
          await control.setValue(input.type === 'url' ? 'https://api.example.test/v1' : `updated-${label}`)
        }
      } else if (tag === 'textarea') {
        edited.add(control.element)
        await control.setValue(`notes-${label}`)
      } else {
        const select = el as HTMLSelectElement
        const options = Array.from(select.options).filter(option => !option.disabled)
        if (options.length === 0) continue
        edited.add(control.element)
        const choice = options.find(option => option.value !== select.value) ?? options[0]
        await control.setValue(choice.value)
      }
      changed = true
      await nextTick()
    }
    await clickAllEditChildActions(wrapper)
    if (!changed) break
    await flushPromises()
  }
}

describe('EditAccountModal interactive provider forms', () => {
  beforeEach(() => {
    authIsSimpleMode.value = true
    setPlatformCatalog(BUILTIN_PLATFORM_CATALOG)
    getAccountMock.mockReset()
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    syncModelsMock.mockReset().mockResolvedValue({ models: [], metadata: {} })
    tlsProfilesListMock.mockReset().mockResolvedValue([{ id: 1, name: 'profile' }])
    webSearchConfigMock.mockReset().mockResolvedValue({ enabled: true, providers: [] })
    showErrorMock.mockReset()
    showSuccessMock.mockReset()
    showWarningMock.mockReset()
  })

  afterEach(() => {
    resetPlatformCatalog()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('edits provider, credential, and policy sections for every account shape without saving', async () => {
    const cases: Array<{ label: string; account: any }> = [
      { label: 'openai-apikey', account: buildAccount() },
      { label: 'openai-oauth', account: buildOpenAIOAuthParentAccount() },
      { label: 'openai-setup-token', account: buildOpenAISetupTokenAccount() },
      { label: 'vertex-sa', account: buildVertexAccount() },
      { label: 'antigravity-oauth', account: buildAntigravityAccount() },
      { label: 'grok-oauth', account: buildGrokOAuthAccount() },
      { label: 'grok-apikey', account: buildGrokAPIKeyAccount() },
      {
        label: 'anthropic-apikey',
        account: { ...buildAccount(), id: 8, platform: 'anthropic', type: 'apikey', credentials: { api_key: 'sk-ant', base_url: 'https://api.anthropic.com' }, extra: {} }
      },
      {
        label: 'anthropic-oauth',
        account: { ...buildAccount(), id: 9, platform: 'anthropic', type: 'oauth', credentials: { access_token: 'token' }, extra: {} }
      },
      {
        label: 'anthropic-bedrock',
        account: { ...buildAccount(), id: 10, platform: 'anthropic', type: 'bedrock', credentials: { aws_region: 'us-east-1' }, extra: {} }
      },
      {
        label: 'gemini-apikey',
        account: { ...buildAccount(), id: 11, platform: 'gemini', type: 'apikey', credentials: { api_key: 'gemini-key', base_url: 'https://generativelanguage.googleapis.com' }, extra: {} }
      },
      {
        label: 'opencode-zen',
        account: { ...buildAccount(), id: 12, platform: 'opencode_go', type: 'apikey', credentials: { api_key: 'oc-key', account_mode: 'zen' }, extra: {} }
      },
      {
        label: 'zhipu-coding',
        account: { ...buildAccount(), id: 13, platform: 'zhipu', type: 'apikey', credentials: { api_key: 'zhipu-key', account_mode: 'coding', api_protocol: 'anthropic' }, extra: {} }
      },
      {
        label: 'ollama-credits',
        account: { ...buildAccount(), id: 14, platform: 'ollama_cloud', type: 'apikey', credentials: { api_key: 'ollama-key', account_mode: 'ollama_credits', monthly_credit_usd: 60 }, extra: {}, ollama_cloud_usage: { eligible: true } }
      },
      {
        label: 'stepfun-plan',
        account: { ...buildAccount(), id: 15, platform: 'stepfun', type: 'apikey', credentials: { api_key: 'step-key', account_mode: 'coding', api_protocol: 'adaptive' }, extra: {} }
      }
    ]

    for (const { label, account } of cases) {
      getAccountMock.mockReset().mockResolvedValue(account)
      updateAccountMock.mockReset().mockResolvedValue(account)
      checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
      const wrapper = mountModal(account, false, editExtraStubs())
      try {
        await flushPromises()
        if (!wrapper.find('form#edit-account-form').exists()) continue
        await exerciseEditForm(wrapper, label)
        for (const key of [
          'admin.accounts.opencodeGo.accountMode.zen',
          'admin.accounts.opencodeGo.accountMode.go',
          'admin.accounts.cnProviders.accountMode.payg',
          'admin.accounts.cnProviders.accountMode.coding',
          'admin.accounts.cnProviders.apiProtocol.adaptive',
          'admin.accounts.cnProviders.apiProtocol.anthropic',
          'admin.accounts.cnProviders.apiProtocol.responses',
          'admin.accounts.cnProviders.apiProtocol.chat_completions'
        ]) {
          const button = wrapper.findAll('button').find(candidate => candidate.text().includes(key) && candidate.attributes('disabled') === undefined)
          if (button) {
            await button.trigger('click')
            await nextTick()
            await exerciseEditForm(wrapper, label)
          }
        }
        for (const childAction of ['completed', 'created', 'select-base', 'rows', 'updated']) {
          const button = wrapper.find(`[data-edit-child="${childAction}"]`)
          if (button.exists() && button.attributes('disabled') === undefined) await button.trigger('click')
        }
        await flushPromises()
        expect(updateAccountMock).not.toHaveBeenCalled()
      } finally {
        wrapper.unmount()
      }
    }
  }, 30000)
})

describe('EditAccountModal submit, validation, and quota-control boundaries', () => {
  beforeEach(() => {
    authIsSimpleMode.value = true
    getAccountMock.mockReset()
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    syncModelsMock.mockReset().mockResolvedValue({ models: [], metadata: {} })
    tlsProfilesListMock.mockReset().mockResolvedValue([{ id: 1, name: 'profile' }])
    webSearchConfigMock.mockReset().mockResolvedValue({ enabled: true, providers: [] })
    showErrorMock.mockReset()
    showSuccessMock.mockReset()
    showWarningMock.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  async function submitAccount(account: any, mutate?: (vm: any) => void) {
    getAccountMock.mockReset().mockResolvedValue(account)
    updateAccountMock.mockReset().mockResolvedValue(account)
    const wrapper = mountModal(account)
    const vm = wrapper.vm as any
    await flushPromises()
    mutate?.(vm)
    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    await flushPromises()
    wrapper.unmount()
    return vm
  }

  it('loads and persists enabled quota controls and clears disabled ones', async () => {
    const enabled = {
      ...buildAccount(),
      id: 21,
      platform: 'anthropic',
      type: 'oauth',
      credentials: { access_token: 'tok', intercept_warmup_requests: true },
      extra: {},
      window_cost_limit: 10,
      window_cost_sticky_reserve: 2,
      max_sessions: 3,
      session_idle_timeout_minutes: 4,
      base_rpm: 20,
      rpm_strategy: 'sticky_exempt',
      rpm_sticky_buffer: 5,
      user_msg_queue_mode: 'throttle',
      enable_tls_fingerprint: true,
      tls_fingerprint_profile_id: 1,
      session_id_masking_enabled: true,
      cache_ttl_override_enabled: true,
      cache_ttl_override_target: '1h',
      custom_base_url_enabled: true,
      custom_base_url: 'https://relay.example.test',
      intercept_warmup_requests: true
    } as any
    await submitAccount(enabled)
    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    expect(updateAccountMock.mock.calls[0][1].extra).toMatchObject({
      window_cost_limit: 10,
      window_cost_sticky_reserve: 2,
      max_sessions: 3,
      session_idle_timeout_minutes: 4,
      base_rpm: 20,
      rpm_strategy: 'sticky_exempt',
      rpm_sticky_buffer: 5,
      user_msg_queue_mode: 'throttle',
      enable_tls_fingerprint: true,
      tls_fingerprint_profile_id: 1,
      session_id_masking_enabled: true,
      cache_ttl_override_enabled: true,
      cache_ttl_override_target: '1h',
      custom_base_url_enabled: true,
      custom_base_url: 'https://relay.example.test'
    })
    expect(updateAccountMock.mock.calls[0][1].credentials.intercept_warmup_requests).toBe(true)

    const disabled = {
      ...buildAccount(),
      id: 22,
      platform: 'anthropic',
      type: 'oauth',
      credentials: { access_token: 'tok' },
      extra: {
        window_cost_limit: 5,
        max_sessions: 2,
        base_rpm: 10,
        enable_tls_fingerprint: true,
        session_id_masking_enabled: true,
        cache_ttl_override_enabled: true,
        custom_base_url_enabled: true
      }
    } as any
    await submitAccount(disabled, vm => {
      vm.windowCostEnabled = false
      vm.windowCostLimit = null
      vm.windowCostStickyReserve = null
      vm.sessionLimitEnabled = false
      vm.maxSessions = null
      vm.sessionIdleTimeout = null
      vm.rpmLimitEnabled = false
      vm.baseRpm = null
      vm.rpmStickyBuffer = null
      vm.userMsgQueueMode = ''
      vm.tlsFingerprintEnabled = false
      vm.tlsFingerprintProfileId = null
      vm.sessionIdMaskingEnabled = false
      vm.cacheTTLOverrideEnabled = false
      vm.customBaseUrlEnabled = false
      vm.customBaseUrl = ''
      vm.interceptWarmupRequests = false
    })
    const disabledExtra = updateAccountMock.mock.calls[0][1].extra
    for (const key of [
      'window_cost_limit', 'window_cost_sticky_reserve', 'max_sessions', 'session_idle_timeout_minutes',
      'base_rpm', 'rpm_strategy', 'rpm_sticky_buffer', 'user_msg_queue_mode',
      'enable_tls_fingerprint', 'tls_fingerprint_profile_id', 'session_id_masking_enabled',
      'cache_ttl_override_enabled', 'cache_ttl_override_target', 'custom_base_url_enabled', 'custom_base_url'
    ]) {
      expect(disabledExtra).not.toHaveProperty(key)
    }
  }, 30000)

  it('validates and submits provider-specific credentials and extras', async () => {
    // Zhipu coding organization/project combinations.
    const zhipu = {
      ...buildAccount(),
      id: 31,
      platform: 'zhipu',
      type: 'apikey',
      credentials: { api_key: 'zhipu-key', account_mode: 'coding', api_protocol: 'anthropic' },
      extra: {}
    } as any
    await submitAccount(zhipu, vm => {
      vm.editZhipuOrganization = 'org-1'
      vm.editZhipuProject = 'project-1'
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].credentials).toMatchObject({
      zhipu_organization: 'org-1',
      zhipu_project: 'project-1'
    })
    await submitAccount(zhipu, vm => {
      vm.editZhipuOrganization = 'org-only'
      vm.editZhipuProject = ''
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].credentials.zhipu_organization).toBe('org-only')
    expect(updateAccountMock.mock.calls.at(-1)?.[1].credentials).not.toHaveProperty('zhipu_project')
    await submitAccount(zhipu, vm => {
      vm.editZhipuOrganization = ''
      vm.editZhipuProject = ''
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].credentials).not.toHaveProperty('zhipu_organization')

    // StepFun global/CN region and usage query.
    const stepfun = {
      ...buildAccount(),
      id: 32,
      platform: 'stepfun',
      type: 'apikey',
      credentials: { api_key: 'step-key', account_mode: 'coding', api_protocol: 'adaptive' },
      extra: {}
    } as any
    await submitAccount(stepfun, vm => {
      vm.editBaseUrl = 'https://api.stepfun.ai/v1'
      vm.stepFunUsageQuery = 'manual'
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].credentials).toMatchObject({ region: 'global' })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].credentials).not.toHaveProperty('stepfun_usage_query')
    await submitAccount(stepfun, vm => {
      vm.editBaseUrl = 'https://api.stepfun.com/step_plan/v1'
      vm.stepFunUsageQuery = 'manual'
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].credentials).toMatchObject({
      region: 'cn',
      stepfun_usage_query: 'manual'
    })

    // Ollama Cloud credits validation and persistence.
    const ollama = {
      ...buildAccount(),
      id: 33,
      platform: 'ollama_cloud',
      type: 'apikey',
      credentials: { api_key: 'ollama-key', account_mode: 'ollama_credits', monthly_credit_usd: 60 },
      extra: {}
    } as any
    await submitAccount(ollama, vm => {
      vm.editOllamaMonthlyCreditUsd = ''
    })
    expect(showErrorMock).toHaveBeenLastCalledWith('admin.accounts.ollamaCloud.accountMode.monthlyCreditUsdInvalid')
    expect(updateAccountMock).not.toHaveBeenCalled()
    await submitAccount(ollama, vm => {
      vm.editOllamaMonthlyCreditUsd = '120'
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].credentials.monthly_credit_usd).toBe(120)

    // Pool mode, custom error codes, header override, temp rules, and load factor clearing.
    const openaiKey = buildAccount()
    await submitAccount(openaiKey, vm => {
      vm.form.load_factor = 0
      vm.poolModeEnabled = true
      vm.poolModeRetryStatusCodesInput = ''
      vm.poolModeRetryCount = 2
      vm.customErrorCodesEnabled = true
      vm.selectedErrorCodes = [429]
      vm.headerOverrideEnabled = true
      vm.headerOverrideRows = [{ name: 'X-Test', value: '1' }]
      vm.tempUnschedEnabled = true
      vm.tempUnschedRules = [{ error_code: 429, keywords: 'limit', duration_minutes: 5, description: 'rate', scope: 'model' }]
      vm.interceptWarmupRequests = true
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1]).toMatchObject({
      load_factor: 0,
      credentials: {
        pool_mode: true,
        pool_mode_retry_count: 2,
        custom_error_codes_enabled: true,
        custom_error_codes: [429],
        temp_unschedulable_rules: [{ error_code: 429, keywords: ['limit'], duration_minutes: 5, description: 'rate', scope: 'model' }],
        intercept_warmup_requests: true
      }
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].credentials).not.toHaveProperty('pool_mode_retry_status_codes')

    await submitAccount(openaiKey, vm => {
      vm.poolModeEnabled = true
      vm.poolModeRetryStatusCodesInput = '429, 500'
      vm.headerOverrideEnabled = true
      vm.headerOverrideRows = [{ name: '', value: '1' }]
    })
    expect(showErrorMock).toHaveBeenCalledWith(expect.stringContaining('admin.accounts.headerOverride.'))
    await submitAccount(openaiKey, vm => {
      vm.tempUnschedEnabled = true
      vm.tempUnschedRules = []
    })
    expect(showErrorMock).toHaveBeenCalled()

    // Upstream account credentials branch.
    const upstream = {
      ...buildAccount(),
      id: 34,
      platform: 'antigravity',
      type: 'upstream',
      credentials: {},
      extra: {}
    } as any
    await submitAccount(upstream, vm => {
      vm.editBaseUrl = 'https://upstream.example.test'
      vm.editApiKey = 'upstream-key'
      vm.interceptWarmupRequests = true
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].credentials).toMatchObject({
      base_url: 'https://upstream.example.test',
      api_key: 'upstream-key',
      intercept_warmup_requests: true
    })
    await submitAccount(upstream, vm => {
      vm.editBaseUrl = 'https://upstream.example.test'
      vm.editApiKey = ''
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].credentials).not.toHaveProperty('api_key')

    // Vertex API key mode validation and payloads.
    const vertexKey = {
      ...buildVertexAccount(),
      credentials: { api_key: 'masked', auth_mode: 'apikey', project_id: 'proj', location: 'us-central1' },
      credentials_status: { has_api_key: true }
    } as any
    await submitAccount(vertexKey, vm => {
      vm.editVertexApiKey = ''
      vm.editVertexProjectId = 'proj-2'
      vm.editVertexLocation = ''
    })
    expect(showErrorMock).toHaveBeenLastCalledWith('admin.accounts.vertexLocationRequired')
    await submitAccount(vertexKey, vm => {
      vm.editVertexApiKey = ' new-key '
      vm.editVertexProjectId = 'proj-2'
      vm.editVertexLocation = 'global'
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].credentials).toMatchObject({
      api_key: 'new-key',
      project_id: 'proj-2',
      location: 'global',
      tier_id: 'vertex'
    })
    await submitAccount(vertexKey, vm => {
      vm.editVertexApiKey = 'new-key'
      vm.editVertexProjectId = ''
      vm.editVertexLocation = 'global'
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].credentials).not.toHaveProperty('project_id')

    // Vertex service-account JSON validation branches.
    const vertexSa = buildVertexAccount()
    await submitAccount(vertexSa, vm => {
      vm.editVertexProjectId = ''
    })
    expect(showErrorMock).toHaveBeenLastCalledWith('admin.accounts.vertexSaJsonMissingProjectId')
    await submitAccount(vertexSa, vm => {
      vm.editVertexProjectId = 'proj'
      vm.editVertexClientEmail = ''
    })
    expect(showErrorMock).toHaveBeenLastCalledWith('admin.accounts.vertexSaJsonMissingClientEmail')
    await submitAccount(vertexSa, vm => {
      vm.editVertexProjectId = 'proj'
      vm.editVertexClientEmail = 'sa@example.test'
      vm.editVertexLocation = ''
    })
    expect(showErrorMock).toHaveBeenLastCalledWith('admin.accounts.vertexLocationRequired')
    const vertexSaMissing = { ...buildVertexAccount(), credentials: { project_id: 'p', client_email: 'e' }, credentials_status: {} } as any
    await submitAccount(vertexSaMissing, vm => {
      vm.editVertexProjectId = 'proj'
      vm.editVertexClientEmail = 'sa@example.test'
      vm.editVertexLocation = 'us-central1'
    })
    expect(showErrorMock).toHaveBeenLastCalledWith('admin.accounts.vertexSaJsonRequired')
    await submitAccount(vertexSa)
    expect(updateAccountMock.mock.calls.at(-1)?.[1].credentials).toMatchObject({
      project_id: 'demo-project',
      client_email: 'sa@example.iam.gserviceaccount.com',
      location: 'us-central1',
      tier_id: 'vertex'
    })

    // Bedrock SigV4/API key modes and pool branches.
    const bedrock = {
      ...buildAccount(),
      id: 35,
      platform: 'anthropic',
      type: 'bedrock',
      credentials: { aws_region: 'us-east-1', aws_access_key_id: 'old', aws_secret_access_key: 'secret' },
      extra: {}
    } as any
    await submitAccount(bedrock, vm => {
      vm.editBedrockRegion = 'eu-west-1'
      vm.editBedrockForceGlobal = false
      vm.editBedrockSecretAccessKey = ''
      vm.editBedrockSessionToken = 'session-token'
      vm.poolModeEnabled = false
      vm.modelRestrictionMode = 'whitelist'
      vm.allowedModels = []
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].credentials).toMatchObject({
      aws_region: 'eu-west-1',
      aws_session_token: 'session-token'
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].credentials).not.toHaveProperty('aws_force_global')
    await submitAccount({ ...bedrock, credentials: { aws_region: 'us-east-1', auth_mode: 'apikey', api_key: 'masked-key' } } as any, vm => {
      vm.editBedrockApiKeyValue = ' rotated-key '
      vm.editBedrockForceGlobal = true
      vm.editBedrockRegion = 'us-west-2'
      vm.poolModeEnabled = true
      vm.poolModeRetryStatusCodesInput = '503'
      vm.modelRestrictionMode = 'mapping'
      vm.modelMappings = [{ from: 'b1', to: 'b2' }]
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].credentials).toMatchObject({
      api_key: 'rotated-key',
      aws_force_global: 'true',
      aws_region: 'us-west-2',
      pool_mode: true,
      pool_mode_retry_status_codes: [503],
      model_mapping: { b1: 'b2' }
    })

    // Grok OAuth custom upstream and header override.
    const grok = buildGrokOAuthAccount()
    await submitAccount(grok, vm => {
      vm.grokOAuthCustomBaseUrlEnabled = true
      vm.grokOAuthBaseUrl = ''
    })
    expect(showErrorMock).toHaveBeenLastCalledWith('admin.accounts.grokCustomBaseUrl.required')
    await submitAccount(grok, vm => {
      vm.grokOAuthCustomBaseUrlEnabled = true
      vm.grokOAuthBaseUrl = 'file:///bad'
    })
    expect(showErrorMock).toHaveBeenLastCalledWith('admin.accounts.grokCustomBaseUrl.invalid')
    await submitAccount(grok, vm => {
      vm.grokOAuthCustomBaseUrlEnabled = true
      vm.grokOAuthBaseUrl = 'https://grok.example.test'
      vm.headerOverrideEnabled = true
      vm.headerOverrideRows = [{ name: 'X-Grok', value: '1' }]
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].credentials).toMatchObject({
      base_url: 'https://grok.example.test'
    })
    await submitAccount(grok, vm => {
      vm.grokOAuthCustomBaseUrlEnabled = false
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].credentials).not.toHaveProperty('base_url')

    // Antigravity mixed scheduling, allow overages, and model mapping.
    const antigravity = buildAntigravityAccount()
    await submitAccount(antigravity, vm => {
      vm.mixedScheduling = true
      vm.allowOverages = true
      vm.antigravityProjectId = 'proj-ag'
      vm.antigravityModelMappings = [{ from: 'a1', to: 'a2' }]
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1]).toMatchObject({
      extra: { mixed_scheduling: true, allow_overages: true },
      credentials: { antigravity_project_id: 'proj-ag', model_mapping: { a1: 'a2' } }
    })
    await submitAccount(antigravity, vm => {
      vm.mixedScheduling = false
      vm.allowOverages = false
      vm.antigravityModelMappings = []
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].extra).toEqual({})

    // Anthropic API key passthrough and web search mode branches.
    const anthropicKey = {
      ...buildAccount(),
      id: 36,
      platform: 'anthropic',
      type: 'apikey',
      credentials: { api_key: 'sk-ant' },
      extra: {}
    } as any
    await submitAccount(anthropicKey, vm => {
      vm.anthropicPassthroughEnabled = true
      vm.anthropicAPIKeyAuthScheme = 'authorization_bearer'
      vm.webSearchEmulationMode = 'enabled'
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].extra).toMatchObject({
      anthropic_passthrough: true,
      anthropic_apikey_auth_scheme: 'authorization_bearer',
      web_search_emulation: 'enabled'
    })
    await submitAccount(anthropicKey, vm => {
      vm.anthropicPassthroughEnabled = false
      vm.anthropicAPIKeyAuthScheme = 'x_api_key'
      vm.webSearchEmulationMode = 'default'
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].extra).toEqual({})

    // OpenAI OAuth session policy/flatten branches and API key WS branches.
    const oauthAccount = buildOpenAIOAuthParentAccount()
    await submitAccount(oauthAccount, vm => {
      vm.openaiPassthroughEnabled = true
      vm.openaiOAuthSessionSharingEnabled = true
      vm.openaiPassthroughModelFilterEnabled = true
      vm.openaiFlattenNamespacesEnabled = true
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].extra).toMatchObject({
      openai_passthrough: true,
      openai_passthrough_model_filter: true,
      openai_responses_flatten_namespaces: true,
      openai_oauth_session_policy: { enabled: true }
    })
    await submitAccount(oauthAccount, vm => {
      vm.openaiPassthroughEnabled = false
      vm.openaiOAuthSessionSharingEnabled = false
      vm.openaiPassthroughModelFilterEnabled = false
      vm.openaiFlattenNamespacesEnabled = false
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].extra).not.toHaveProperty('openai_passthrough')
    await submitAccount(buildAccount(), vm => {
      vm.openaiOAuthResponsesWebSocketV2Mode = 'ctx_pool'
      vm.openaiAPIKeyResponsesWebSocketV2Mode = 'http_bridge'
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].extra).toMatchObject({
      openai_apikey_responses_websockets_v2_mode: 'http_bridge'
    })

    // OpenAI OAuth plan override branch.
    await submitAccount(oauthAccount, vm => {
      vm.editPlanType = 'pro'
    })
    expect(updateAccountMock.mock.calls.at(-1)?.[1].credentials.plan_type).toBe('pro')
  }, 30000)
})

describe('EditAccountModal template control and CNOAuth boundaries', () => {
  beforeEach(() => {
    authIsSimpleMode.value = true
    getAccountMock.mockReset()
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
    syncModelsMock.mockReset().mockResolvedValue({ models: [], metadata: {} })
    tlsProfilesListMock.mockReset().mockResolvedValue([])
    webSearchConfigMock.mockReset().mockResolvedValue({ enabled: false, providers: [] })
    showErrorMock.mockReset()
    showSuccessMock.mockReset()
    showWarningMock.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('clicks remaining mapping, error-code, temp-rule, RPM, and compact controls and reloads CNOAuth completions', async () => {
    const account = { ...buildAccount(), platform: 'openai', type: 'apikey' }
    getAccountMock.mockReset().mockResolvedValue(account)
    const wrapper = mountModal(account, false, editExtraStubs())
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      const clickText = async (text: string) => {
        const button = wrapper.findAll('button').find(candidate => candidate.text().includes(text))
        if (button && button.attributes('disabled') === undefined) {
          await button.trigger('click')
          await nextTick()
        }
      }
      await clickText('admin.accounts.modelMapping')
      await clickText('admin.accounts.addMapping')
      vm.modelMappings = [{ from: 'm1', to: 'm2' }]
      await nextTick()
      await clickText('admin.accounts.modelWhitelist')
      await clickText('admin.accounts.modelMapping')
      const removeMapping = wrapper.findAll('button').find(button => button.classes().includes('rounded-lg') && button.classes().includes('text-red-500'))
      if (removeMapping) await removeMapping.trigger('click')
      const presetAdds = wrapper.findAll('button').filter(button => button.text().trim().startsWith('+'))
      for (const button of presetAdds.slice(0, 2)) await button.trigger('click')

      vm.customErrorCodesEnabled = true
      await nextTick()
      const errorCode = wrapper.findAll('button').find(button => button.text().includes('429'))
      if (errorCode) await errorCode.trigger('click')
      await nextTick()
      const selectedRemove = wrapper.findAll('span').find(span => span.text().trim().startsWith('429') && span.findAll('button').length > 0)
      if (selectedRemove) await selectedRemove.find('button').trigger('click')
      const customErrorInput = wrapper.findAll('input').find(input => input.attributes('placeholder') === 'admin.accounts.enterErrorCode')
      if (customErrorInput) {
        await customErrorInput.setValue('418')
        customErrorInput.element.parentElement?.querySelector<HTMLButtonElement>('button')?.click()
        await nextTick()
      }

      vm.tempUnschedEnabled = true
      await nextTick()
      const tempAdd = wrapper.findAll('button').find(button => button.text().includes('admin.accounts.tempUnschedulable.addRule'))
      if (tempAdd) await tempAdd.trigger('click')
      await nextTick()
      const scopeModel = wrapper.find('[data-testid="temp-unsched-scope-model"]')
      if (scopeModel.exists()) await scopeModel.trigger('click')
      const scopeAccount = wrapper.find('[data-testid="temp-unsched-scope-account"]')
      if (scopeAccount.exists()) await scopeAccount.trigger('click')
      const tempPresets = wrapper.findAll('button').filter(button => button.text().trim().startsWith('+'))
      for (const button of tempPresets.slice(0, 2)) await button.trigger('click')
      await nextTick()
      const moveButtons = wrapper.findAll('button').filter(button => button.classes().includes('p-1') && button.attributes('disabled') === undefined)
      for (const button of moveButtons.slice(0, 3)) await button.trigger('click')

      vm.openAICompactModelMappings = [{ from: 'c1', to: 'c2' }]
      await nextTick()
      const compactRemove = wrapper.findAll('button').find(button => button.classes().includes('text-red-500') && button.findAll('svg').length > 0)
      if (compactRemove) await compactRemove.trigger('click')
      await clickText('admin.accounts.addMapping')
      await nextTick()

      vm.rpmLimitEnabled = true
      await nextTick()
      const strategyTiered = wrapper.findAll('button').find(button => button.text().includes('admin.accounts.quotaControl.rpmLimit.strategyTiered'))
      if (strategyTiered) await strategyTiered.trigger('click')
      const strategySticky = wrapper.findAll('button').find(button => button.text().includes('admin.accounts.quotaControl.rpmLimit.strategyStickyExempt'))
      if (strategySticky) await strategySticky.trigger('click')
      const umqButtons = wrapper.findAll('button').filter(button => button.text().includes('admin.accounts.quotaControl.rpmLimit.umqMode'))
      for (const button of umqButtons.slice(0, 2)) await button.trigger('click')
      await nextTick()
      expect(updateAccountMock).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }

    const cnAccount = { ...buildAccount(), id: 77, platform: 'kimi', type: 'oauth', credentials: { access_token: 'tk' } } as any
    getAccountMock.mockReset().mockResolvedValue(cnAccount)
    const cnWrapper = mountModal(cnAccount, false, editExtraStubs())
    const cnVm = cnWrapper.vm as any
    try {
      await flushPromises()
      await cnVm.handleCNOAuthCompleted(999)
      expect(showErrorMock).not.toHaveBeenCalled()
      await cnVm.handleCNOAuthCompleted(77)
      await flushPromises()
      expect(showSuccessMock).toHaveBeenLastCalledWith('admin.accounts.accountUpdated')
      expect(cnWrapper.emitted('updated')).toHaveLength(1)

      getAccountMock.mockRejectedValueOnce(new Error('reload failed'))
      await cnVm.handleCNOAuthCompleted(77)
      await flushPromises()
      expect(showErrorMock).toHaveBeenLastCalledWith('admin.accounts.oauth.domestic.reload')
    } finally {
      cnWrapper.unmount()
    }
  }, 30000)
})
describe('EditAccountModal typesafe regressions', () => {
  beforeEach(() => {
    resetPlatformCatalog()
    authIsSimpleMode.value = true
    updateAccountMock.mockReset()
    checkMixedChannelRiskMock.mockReset().mockResolvedValue({ has_risk: false })
  })

  it('loads extra.allowed_models whitelist for typesafe accounts', async () => {
    const account = {
      ...buildAccount(),
      platform: 'typesafe',
      type: 'apikey',
      credentials: {
        api_key: 'ts-secret',
        base_url: 'https://api.typesafe.ai'
      },
      extra: {
        allowed_models: ['jev-1.16.0', 'clef-2']
      }
    } as any
    updateAccountMock.mockResolvedValue(account)
    const wrapper = mountModal(account)

    expect(wrapper.get('[data-testid="model-whitelist-value"]').text()).toBe('jev-1.16.0,clef-2')

    await wrapper.get('form#edit-account-form').trigger('submit.prevent')
    expect(updateAccountMock).toHaveBeenCalledTimes(1)
    const payload = updateAccountMock.mock.calls[0]?.[1]
    const submitted = payload?.credentials
    expect(submitted).toMatchObject({
      base_url: 'https://api.typesafe.ai',
      model_mapping: {
        'jev-1.16.0': 'jev-1.16.0',
        'clef-2': 'clef-2'
      }
    })
    expect(payload?.extra?.allowed_models).toBeUndefined()
    wrapper.unmount()
  })
})
