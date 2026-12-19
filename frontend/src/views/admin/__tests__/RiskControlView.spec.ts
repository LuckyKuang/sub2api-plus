import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import type { DOMWrapper, VueWrapper } from '@vue/test-utils'

import RiskControlView from '../RiskControlView.vue'
import type { ContentModerationConfig, UpdateContentModerationConfig } from '@/api/admin/riskControl'

const {
  getConfig,
  updateConfig,
  getStatus,
  listLogs,
  getGroups,
  getProxies,
  showError,
  showSuccess,
} = vi.hoisted(() => ({
  getConfig: vi.fn(),
  updateConfig: vi.fn(),
  getStatus: vi.fn(),
  listLogs: vi.fn(),
  getGroups: vi.fn(),
  getProxies: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    riskControl: {
      getConfig,
      updateConfig,
      getStatus,
      listLogs,
      testAPIKeys: vi.fn(),
      deleteFlaggedHash: vi.fn(),
      clearFlaggedHashes: vi.fn(),
      listSessionBlocks: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20, pages: 1 }),
      deleteSessionBlock: vi.fn(),
      clearSessionBlocks: vi.fn(),
      unbanUser: vi.fn(),
    },
    groups: {
      getAll: getGroups,
    },
    proxies: {
      getAll: getProxies,
    },
  },
}))

vi.mock('@/stores/app', () => ({
  useAppStore: () => ({
    showError,
    showSuccess,
  }),
}))

vi.mock('@/utils/apiError', () => ({
  extractApiErrorMessage: (_err: unknown, fallback: string) => fallback,
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string, params?: Record<string, string | number>) => {
        if (key === 'admin.riskControl.preBlockAPIKeyLoadSummary') {
          return `同步并发 ${params?.active} / 可用 Key ${params?.available}，累计 ${params?.total} 次，worker：${params?.workerActive} / ${params?.workerTotal}`
        }
        return key.replace(/\{(\w+)\}/g, (_, token) => String(params?.[token] ?? `{${token}}`))
      },
    }),
  }
})

const baseConfig = (): ContentModerationConfig => ({
  enabled: true,
  mode: 'pre_block',
  base_url: 'https://api.openai.com',
  model: 'omni-moderation-latest',
  proxy_id: null,
  api_key_configured: false,
  api_key_masked: '',
  api_key_count: 0,
  api_key_masks: [],
  api_key_statuses: [],
  endpoints: [{
    id: 'default', name: 'OpenAI', enabled: true, priority: 1,
    base_url: 'https://api.openai.com', model: 'omni-moderation-latest', proxy_id: null,
    api_key_configured: false, api_key_count: 0, api_key_masks: [], api_key_statuses: [],
    timeout_ms: 3000, cooldown_seconds: 60, failure_threshold: 1, manual_paused: false,
    runtime: { status: 'healthy', failure_count: 0, last_error: '', half_open: false },
  }],
  timeout_ms: 3000,
  sample_rate: 100,
  all_groups: true,
  group_ids: [],
  record_non_hits: false,
  worker_count: 4,
  queue_size: 32768,
  block_status: 403,
  block_message: '内容审计命中风险规则，请调整输入后重试',
  email_on_hit: true,
  auto_ban_enabled: true,
  cyber_policy_auto_ban_enabled: false,
  ban_threshold: 10,
  violation_window_hours: 720,
  retry_count: 2,
  hit_retention_days: 180,
  non_hit_retention_days: 3,
  pre_hash_check_enabled: false,
  session_block_enabled: false,
  session_block_ttl_seconds: 2592000,
  blocked_keywords: [],
  keyword_blocking_mode: 'keyword_and_api',
  text_api_mode: 'blocking',
  thresholds: {
    harassment: 0.98,
    sexual: 0.65,
  },
  model_filter: {
    type: 'all',
    models: [],
  },
})

const runtimeStatus = () => ({
  enabled: true,
  risk_control_enabled: true,
  mode: 'pre_block',
  text_api_mode: 'blocking',
  worker_count: 4,
  max_workers: 32,
  active_workers: 0,
  idle_workers: 4,
  queue_size: 32768,
  queue_length: 0,
  queue_usage_percent: 0,
  enqueued: 0,
  dropped: 0,
  processed: 0,
  errors: 0,
  extraction_attempted: 0,
  extraction_succeeded: 0,
  extraction_empty: 0,
  extraction_failed: 0,
  pre_block_active: 0,
  pre_block_checked: 0,
  pre_block_allowed: 0,
  pre_block_blocked: 0,
  pre_block_errors: 0,
  pre_block_avg_latency_ms: 0,
  pre_block_api_key_active: 0,
  pre_block_api_key_available_count: 0,
  pre_block_api_key_total_calls: 0,
  pre_block_api_key_loads: [],
  api_key_statuses: [],
  endpoints: baseConfig().endpoints,
  flagged_hash_count: 0,
  blocked_session_count: 0,
  last_cleanup_deleted_hit: 0,
  last_cleanup_deleted_non_hit: 0,
})

const AppLayoutStub = { template: '<div><slot /></div>' }
const BaseDialogStub = defineComponent({
  props: {
    show: {
      type: Boolean,
      default: false,
    },
  },
  template: '<div v-if="show"><slot /><slot name="footer" /></div>',
})
const ModelWhitelistSelectorStub = defineComponent({
  props: {
    modelValue: {
      type: Array,
      default: () => [],
    },
  },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    const onInput = (event: Event) => {
      const value = (event.target as HTMLInputElement).value
      emit(
        'update:modelValue',
        value
          .split(/[,\n]/)
          .map((item) => item.trim())
          .filter(Boolean)
      )
    }
    return () =>
      h('input', {
        'data-test': 'model-filter-input',
        value: (props.modelValue as string[]).join('\n'),
        onInput,
      })
  },
})

function findButtonByText(wrapper: VueWrapper, text: string): DOMWrapper<HTMLButtonElement> {
  const button = wrapper.findAll<HTMLButtonElement>('button').find((item) => item.text().includes(text))
  if (!button) {
    throw new Error(`button not found: ${text}`)
  }
  return button
}

describe('admin RiskControlView', () => {
  beforeEach(() => {
    getConfig.mockReset()
    updateConfig.mockReset()
    getStatus.mockReset()
    listLogs.mockReset()
    getGroups.mockReset()
    showError.mockReset()
    showSuccess.mockReset()

    getConfig.mockResolvedValue(baseConfig())
    getStatus.mockResolvedValue(runtimeStatus())
    listLogs.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20, pages: 1 })
    getGroups.mockResolvedValue([])
    getProxies.mockResolvedValue([])
    updateConfig.mockImplementation(async (payload: UpdateContentModerationConfig) => ({
      ...baseConfig(),
      ...payload,
      model_filter: payload.model_filter ?? baseConfig().model_filter,
      api_key_configured: false,
      api_key_masked: '',
      api_key_count: 0,
      api_key_masks: [],
      api_key_statuses: [],
    }))
  })

  it('keeps runtime and audit records in separate tabs without resetting record filters', async () => {
    listLogs.mockResolvedValue({ items: [], total: 12, page: 1, page_size: 20, pages: 1 })
    const wrapper = mount(RiskControlView, {
      attachTo: document.body,
      global: { stubs: { AppLayout: AppLayoutStub, BaseDialog: BaseDialogStub, Icon: true, Select: true, Toggle: true, Pagination: true, ProxySelector: true, ModelWhitelistSelector: ModelWhitelistSelectorStub } },
    })
    try {
      await flushPromises()
      const heading = wrapper.get('[data-testid="risk-page-heading"]')
      const toolbar = heading.get('[data-testid="risk-page-toolbar"]')
      const actions = toolbar.get('[data-testid="risk-page-actions"]')
      const tabs = toolbar.get('[role="tablist"]')
      expect(heading.element.children).toHaveLength(2)
      expect(heading.element.children[0].querySelector('h1')).not.toBeNull()
      expect(heading.element.children[1]).toBe(toolbar.element)
      expect(toolbar.element.contains(tabs.element)).toBe(true)
      expect(toolbar.element.lastElementChild).toBe(actions.element)
      expect(wrapper.get('[data-test="risk-overview"]').isVisible()).toBe(true)
      expect(wrapper.get('[data-test="risk-records"]').isVisible()).toBe(false)
      await findButtonByText(wrapper, 'workspace.auditRecords').trigger('click')
      const records = wrapper.get('[data-test="risk-records"]')
      expect(findButtonByText(wrapper, 'workspace.auditRecords').attributes('aria-selected')).toBe('true')
      expect(records.isVisible()).toBe(true)
      expect(wrapper.get('[data-test="risk-overview"]').isVisible()).toBe(false)
      const filters = records.get('[data-test="risk-records-filters"]')
      expect(filters.element.children).toHaveLength(6)
      expect(filters.findAll('select-stub')).toHaveLength(3)
      expect(filters.findAll('input[type="datetime-local"]')).toHaveLength(2)
      await records.get('input[type="search"]').setValue('request-42')
      expect(records.get('pagination-stub').element.parentElement).toBe(records.element)
      expect(records.get('[data-test="risk-records-scroll"]').find('pagination-stub').exists()).toBe(false)
      await findButtonByText(wrapper, 'workspace.riskControl').trigger('click')
      await findButtonByText(wrapper, 'workspace.auditRecords').trigger('click')
      expect(records.get<HTMLInputElement>('input[type="search"]').element.value).toBe('request-42')
      expect(updateConfig).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it('saves the selected model filter mode and models', async () => {
    const wrapper = mount(RiskControlView, {
      global: {
        stubs: {
          AppLayout: AppLayoutStub,
          BaseDialog: BaseDialogStub,
          Icon: true,
          Select: true,
          Toggle: true,
          Pagination: true,
          ModelWhitelistSelector: ModelWhitelistSelectorStub,
          ProxySelector: true,
        },
      },
    })

    await flushPromises()

    await findButtonByText(wrapper, 'admin.riskControl.openSettings').trigger('click')
    await findButtonByText(wrapper, 'admin.riskControl.tabs.scope').trigger('click')
    await findButtonByText(wrapper, 'admin.riskControl.modelFilterInclude').trigger('click')
    await wrapper.get('[data-test="model-filter-input"]').setValue('gpt-5.5, gpt-5.4')
    await findButtonByText(wrapper, 'admin.riskControl.saveConfig').trigger('click')
    await flushPromises()

    expect(updateConfig).toHaveBeenCalledWith(expect.objectContaining({
      text_api_mode: 'blocking',
      model_filter: {
        type: 'include',
        models: ['gpt-5.5', 'gpt-5.4'],
      },
    }))
    expect(showError).not.toHaveBeenCalled()
  })

  it('submits edited risk control thresholds when saving moderation config', async () => {
    const wrapper = mount(RiskControlView, {
      global: {
        stubs: {
          AppLayout: AppLayoutStub,
          BaseDialog: BaseDialogStub,
          Icon: true,
          Select: true,
          Toggle: true,
          Pagination: true,
          ModelWhitelistSelector: ModelWhitelistSelectorStub,
          ProxySelector: true,
        },
      },
    })

    await flushPromises()

    await findButtonByText(wrapper, 'admin.riskControl.openSettings').trigger('click')
    await findButtonByText(wrapper, 'admin.riskControl.tabs.riskThresholds').trigger('click')
    await wrapper.get('[data-test="risk-threshold-sexual"]').setValue('72')
    await wrapper.get('[data-test="risk-threshold-harassment"]').setValue('99')
    await findButtonByText(wrapper, 'admin.riskControl.saveConfig').trigger('click')
    await flushPromises()

    expect(updateConfig).toHaveBeenCalledWith(expect.objectContaining({
      thresholds: expect.objectContaining({
        sexual: 0.72,
        harassment: 0.99,
      }),
    }))
    expect(showError).not.toHaveBeenCalled()
  })

  it('describes worker runtime as async audit and pre-block record processing', async () => {
    getStatus.mockResolvedValue({
      ...runtimeStatus(),
      mode: 'observe',
      processed: 12,
      queue_length: 2,
    })

    const wrapper = mount(RiskControlView, {
      global: {
        stubs: {
          AppLayout: AppLayoutStub,
          BaseDialog: BaseDialogStub,
          Icon: true,
          Select: true,
          Toggle: true,
          Pagination: true,
          ModelWhitelistSelector: ModelWhitelistSelectorStub,
          ProxySelector: true,
        },
      },
    })

    await flushPromises()

    expect(wrapper.text()).toContain('admin.riskControl.workerStatusHint')
    expect(wrapper.text()).not.toContain('admin.riskControl.preBlockSyncStatus')
    expect(wrapper.text()).toContain('admin.riskControl.records')
    expect(wrapper.text()).toContain('12')
    expect(wrapper.text()).toContain('2 / 32,768')
  })

  it('shows pre-block synchronous moderation metrics separately from worker queue', async () => {
    getStatus.mockResolvedValue({
      ...runtimeStatus(),
      pre_block_active: 2,
      pre_block_checked: 128,
      pre_block_allowed: 120,
      pre_block_blocked: 8,
      pre_block_errors: 1,
      pre_block_avg_latency_ms: 86,
      extraction_attempted: 129,
      extraction_succeeded: 128,
      extraction_empty: 0,
      extraction_failed: 1,
      pre_block_api_key_active: 2,
      pre_block_api_key_available_count: 2,
      pre_block_api_key_total_calls: 128,
      active_workers: 3,
      worker_count: 7,
      pre_block_api_key_loads: [
        {
          index: 0,
          key_hash: 'hash-one',
          masked: 'sk-...one',
          status: 'ok',
          active: 1,
          total: 72,
          success: 70,
          errors: 2,
          avg_latency_ms: 84,
          last_latency_ms: 80,
          last_http_status: 200,
        },
        {
          index: 1,
          key_hash: 'hash-two',
          masked: 'sk-...two',
          status: 'ok',
          active: 1,
          total: 56,
          success: 56,
          errors: 0,
          avg_latency_ms: 90,
          last_latency_ms: 92,
          last_http_status: 200,
        },
      ],
    })

    const wrapper = mount(RiskControlView, {
      global: {
        stubs: {
          AppLayout: AppLayoutStub,
          BaseDialog: BaseDialogStub,
          Icon: true,
          Select: true,
          Toggle: true,
          Pagination: true,
          ModelWhitelistSelector: ModelWhitelistSelectorStub,
          ProxySelector: true,
        },
      },
    })

    await flushPromises()

    expect(wrapper.text()).toContain('admin.riskControl.preBlockSyncStatus')
    expect(wrapper.text()).toContain('admin.riskControl.preBlockSyncHint')
    expect(wrapper.text()).not.toContain('admin.riskControl.workerStatus')
    expect(wrapper.text()).toContain('admin.riskControl.records')
    expect(wrapper.text()).toContain('128')
    expect(wrapper.text()).toContain('120')
    expect(wrapper.text()).toContain('8')
    expect(wrapper.text()).toContain('86 ms')
    expect(wrapper.text()).toContain('admin.riskControl.preBlockAPIKeyLoad')
    expect(wrapper.text()).toContain('sk-...one')
    expect(wrapper.text()).toContain('sk-...two')
    expect(wrapper.text()).toContain('72')
    expect(wrapper.text()).toContain('56')
    expect(wrapper.text()).toContain('同步并发 2 / 可用 Key 2，累计 128 次，worker：3 / 7')
    expect(wrapper.get('[data-test="content-extraction-runtime"]').text()).toContain('admin.riskControl.extractionStatus')
    expect(wrapper.get('[data-test="content-extraction-metric-attempted"]').text()).toContain('129')
    expect(wrapper.get('[data-test="content-extraction-metric-succeeded"]').text()).toContain('128')
    expect(wrapper.get('[data-test="content-extraction-metric-empty"]').text()).toContain('0')
    expect(wrapper.get('[data-test="content-extraction-metric-failed"]').text()).toContain('1')
    expect(wrapper.get('[data-test="content-extraction-metric-failed"] dd').classes()).toContain('text-red-700')

    const runtimeCards = wrapper.get('[data-test="pre-block-runtime-cards"]')
    const syncCard = wrapper.get('[data-test="pre-block-sync-card"]')
    const apiKeyLoadCard = wrapper.get('[data-test="pre-block-api-key-load-card"]')

    expect(runtimeCards.classes()).toEqual(expect.arrayContaining([
      'grid',
      'grid-cols-1',
      'xl:grid-cols-[minmax(0,520px)_minmax(0,1fr)]',
    ]))
    expect(syncCard.element.parentElement).toBe(runtimeCards.element)
    expect(apiKeyLoadCard.element.parentElement).toBe(runtimeCards.element)
    expect(syncCard.classes()).toContain('card')
    expect(apiKeyLoadCard.classes()).toContain('card')
    expect(syncCard.get('h2').text()).toBe('admin.riskControl.preBlockSyncStatus')
    expect(syncCard.text()).toContain('admin.riskControl.preBlockSyncHint')
    expect(apiKeyLoadCard.get('h2').text()).toBe('admin.riskControl.preBlockAPIKeyLoad')
    expect(apiKeyLoadCard.text()).toContain('admin.riskControl.preBlockAPIKeyLoadHint')
    expect(wrapper.get('[data-test="pre-block-api-key-load-list"]').classes()).toEqual(expect.arrayContaining([
      'max-h-[280px]',
      'overflow-y-auto',
    ]))
  })

  it('shows the effective policy matrix and the migrated endpoint pool', async () => {
    const wrapper = mount(RiskControlView, {
      global: {
        stubs: {
          AppLayout: AppLayoutStub,
          BaseDialog: BaseDialogStub,
          Icon: true,
          Select: true,
          Toggle: true,
          Pagination: true,
          ModelWhitelistSelector: ModelWhitelistSelectorStub,
          ProxySelector: true,
        },
      },
    })

    await flushPromises()
    await findButtonByText(wrapper, 'admin.riskControl.openSettings').trigger('click')

    expect(wrapper.get('[data-test="moderation-endpoint-pool"]').text()).toContain('admin.riskControl.endpointPool.title')
    expect(wrapper.get('[data-test="moderation-effective-behavior"]').text()).toContain('admin.riskControl.policyHelp.combinations.pre_block.blocking')

    await wrapper.get('button[aria-label="admin.riskControl.policyHelp.open"]').trigger('click')
    expect(wrapper.text()).toContain('admin.riskControl.policyHelp.combinations.observe.blocking')
    expect(wrapper.text()).toContain('admin.riskControl.policyHelp.combinations.off.any')
  })

  it('shows moderation platform attribution and warning endpoint health', async () => {
    const config = baseConfig()
    config.endpoints[0]!.runtime = { status: 'degraded', failure_count: 1, last_error: 'http_500', half_open: false }
    getConfig.mockResolvedValue(config)
    getStatus.mockResolvedValue({ ...runtimeStatus(), endpoints: config.endpoints })
    listLogs.mockResolvedValue({
      items: [{
        id: 1, request_id: 'req-1', user_id: 7, user_email: 'user@example.test', api_key_id: 9, api_key_name: 'Key',
        group_id: 3, group_name: 'Default', moderation_endpoint_id: 'default', moderation_endpoint_name: 'OpenAI Moderation',
        endpoint: '/v1/responses', provider: 'openai', model: 'gpt-5', mode: 'pre_block', action: 'allow', flagged: false,
        highest_category: 'harassment', highest_score: 0.1, matched_keyword: '', category_scores: {}, threshold_snapshot: {},
        input_excerpt: 'hello', input_content: 'hello full scan window', input_content_truncated: false, upstream_latency_ms: 12, error: '', violation_count: 0, auto_banned: false, email_sent: false,
        user_status: 'active', queue_delay_ms: null, created_at: '2026-08-30T00:00:00Z',
      }],
      total: 1, page: 1, page_size: 20, pages: 1,
    })
    const wrapper = mount(RiskControlView, {
      global: { stubs: { AppLayout: AppLayoutStub, BaseDialog: BaseDialogStub, Icon: true, Select: true, Toggle: true, Pagination: true, ModelWhitelistSelector: ModelWhitelistSelectorStub, ProxySelector: true } },
    })

    await flushPromises()
    expect(wrapper.text()).toContain('OpenAI Moderation')
    await findButtonByText(wrapper, 'admin.riskControl.openSettings').trigger('click')
    const pool = wrapper.get('[data-test="moderation-endpoint-pool"]')
    expect(pool.text()).toContain('admin.riskControl.endpointPool.status.degraded')
    // docs/UI_INTERACTION.md: warnings retain amber with translucent paint.
    expect(pool.find('[class~="bg-amber-50/[0.15]"]').exists()).toBe(true)
  })

  it('renders claude_safeguard and openai_safety badges and shows both prompt and upstream detail in modal', async () => {
    const safeguardRow: ContentModerationLog = {
      engine_meta: null, id: 11, request_id: 'req-sg', user_id: 100, user_email: 'u@example.com',
      api_key_id: 9, api_key_name: 'key', group_id: 7, group_name: 'claude', endpoint: '/v1/messages',
      provider: 'anthropic', model: 'claude-opus-4-6', mode: 'post_upstream', action: 'claude_safeguard', flagged: true,
      highest_category: 'claude_safeguard:cyber', highest_score: 1, matched_keyword: '', category_scores: {}, threshold_snapshot: {},
      input_excerpt: 'audit https://target.example.com/api/login', upstream_latency_ms: null,
      error: 'This request triggered cyber-related safeguards.',
      violation_count: 1, auto_banned: false, email_sent: true, user_status: 'active', queue_delay_ms: null,
      created_at: '2026-12-19T00:00:00Z',
    }
    const oaiSafetyRow: ContentModerationLog = {
      ...safeguardRow,
      id: 12,
      request_id: 'req-oai',
      endpoint: '/v1/responses',
      provider: 'openai',
      model: 'gpt-5.4',
      mode: 'risk_control_log_only',
      action: 'openai_safety',
      highest_category: 'openai_safety:invalid_prompt',
      input_excerpt: 'flagged reasoning prompt',
      error: 'upstream_status=400 code=invalid_prompt\nYour prompt was flagged as potentially violating our usage policy.',
      violation_count: 0,
      email_sent: false,
    }
    listLogs.mockResolvedValue({ items: [safeguardRow, oaiSafetyRow], total: 2, page: 1, page_size: 20, pages: 1 })
    const wrapper = mount(RiskControlView, { global: { stubs: { AppLayout: AppLayoutStub, BaseDialog: BaseDialogStub, Icon: true, Select: true, Toggle: true, Pagination: true, ModelWhitelistSelector: ModelWhitelistSelectorStub, ProxySelector: true } } })
    await flushPromises()

    const sgBadge = wrapper.findAll('span.rounded-md').find((el) => el.text() === 'admin.riskControl.action.claudeSafeguard')
    expect(sgBadge).toBeDefined()
    expect(sgBadge!.classes()).toContain('bg-red-100/[0.15]')

    const oaiBadge = wrapper.findAll('span.rounded-md').find((el) => el.text() === 'admin.riskControl.action.openaiSafety')
    expect(oaiBadge).toBeDefined()
    expect(oaiBadge!.classes()).toContain('bg-pink-100/[0.15]')

    await findButtonByText(wrapper, 'audit https://target.example.com/api/login').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('audit https://target.example.com/api/login')
    expect(wrapper.get('[data-test="input-detail-upstream-error"]').text()).toContain('This request triggered cyber-related safeguards.')
    wrapper.unmount()
  })
})
