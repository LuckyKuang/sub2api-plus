import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import type { DOMWrapper, VueWrapper } from '@vue/test-utils'

import RiskControlView from '../RiskControlView.vue'
import { adminAPI } from '@/api/admin'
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

  it('renders image safety rejections as log-only hits, not audit errors', async () => {
    const row: ContentModerationLog = {
      engine_meta: null, id: 1, request_id: 'req-1', user_id: 100, user_email: 'u@example.com',
      api_key_id: 9, api_key_name: 'key', group_id: 7, group_name: 'img', endpoint: '/v1/images/generations',
      provider: 'openai', model: 'gpt-image-2', mode: 'risk_control_log_only', action: 'image_safety', flagged: true,
      highest_category: 'image_safety', highest_score: 1, matched_keyword: '', category_scores: {}, threshold_snapshot: {},
      input_excerpt: 'draw something', upstream_latency_ms: null,
      error: 'upstream_status=400\nYour request was rejected by the safety system.',
      violation_count: 0, auto_banned: false, email_sent: false, user_status: 'active', queue_delay_ms: null,
      created_at: '2026-11-27T00:00:00Z',
    }
    listLogs.mockResolvedValue({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 })
    const wrapper = mount(RiskControlView, { global: { stubs: { AppLayout: AppLayoutStub, BaseDialog: BaseDialogStub, Icon: true, Select: true, Toggle: true, Pagination: true, ModelWhitelistSelector: ModelWhitelistSelectorStub, ProxySelector: true } } })
    await flushPromises()

    const badge = wrapper.findAll('span.rounded-md').find((el) => el.text() === 'admin.riskControl.action.imageSafety')
    expect(badge).toBeDefined()
    expect(badge!.classes()).toContain('bg-pink-100/[0.15]')
    expect(badge!.classes()).not.toContain('bg-amber-100/[0.15]')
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

  it('renders every risk settings tab and cancels without persisting', async () => {
    const wrapper = mount(RiskControlView, {
      global: { stubs: { AppLayout: AppLayoutStub, BaseDialog: BaseDialogStub, Icon: true, Select: true, Toggle: true, Pagination: true, ModelWhitelistSelector: ModelWhitelistSelectorStub, ProxySelector: true } },
    })
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      vm.openSettings()
      for (const tab of vm.settingsTabs) {
        vm.activeSettingsTab = tab.id
        await nextTick()
        expect(wrapper.text()).toContain(tab.label)
        expect(vm.settingsOpen).toBe(true)
      }
      vm.settingsOpen = false
      expect(updateConfig).not.toHaveBeenCalled()
      expect(adminAPI.riskControl.deleteFlaggedHash).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it('covers destructive audit actions, guards, failures, and confirmation cancellation', async () => {
    const wrapper = mount(RiskControlView, {
      global: { stubs: { AppLayout: AppLayoutStub, BaseDialog: BaseDialogStub, Icon: true, Select: true, Toggle: true, Pagination: true, ModelWhitelistSelector: ModelWhitelistSelectorStub, ProxySelector: true } },
    })
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      const hash = 'a'.repeat(64)
      vm.flaggedHashInput = 'invalid'
      await vm.deleteFlaggedHash()
      expect(adminAPI.riskControl.deleteFlaggedHash).not.toHaveBeenCalled()
      vm.flaggedHashInput = hash
      vi.mocked(adminAPI.riskControl.deleteFlaggedHash).mockResolvedValueOnce({ deleted: true })
      await vm.deleteFlaggedHash()
      expect(adminAPI.riskControl.deleteFlaggedHash).toHaveBeenCalledWith(hash)
      expect(vm.flaggedHashInput).toBe('')
      expect(showSuccess).toHaveBeenLastCalledWith('admin.riskControl.flaggedHashDeleted')

      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
      await vm.clearFlaggedHashes()
      expect(adminAPI.riskControl.clearFlaggedHashes).not.toHaveBeenCalled()
      confirm.mockReturnValue(true)
      vi.mocked(adminAPI.riskControl.clearFlaggedHashes).mockResolvedValueOnce({ deleted: 3 })
      await vm.clearFlaggedHashes()
      expect(showSuccess).toHaveBeenLastCalledWith('admin.riskControl.flaggedHashesCleared')

      await vm.deleteSessionBlock('')
      expect(adminAPI.riskControl.deleteSessionBlock).not.toHaveBeenCalled()
      vi.mocked(adminAPI.riskControl.deleteSessionBlock).mockResolvedValueOnce({ deleted: true })
      await vm.deleteSessionBlock('session-1')
      expect(adminAPI.riskControl.deleteSessionBlock).toHaveBeenCalledWith('session-1')
      await vm.clearSessionBlocks()
      expect(adminAPI.riskControl.clearSessionBlocks).toHaveBeenCalledTimes(1)
      vi.mocked(adminAPI.riskControl.listSessionBlocks).mockImplementation(async (query) => ({
        items: [], total: 0, page: query.page, page_size: query.page_size, pages: 1,
      }))
      vm.sessionPagination.page = 4
      vm.onSessionPageSizeChange(50)
      await flushPromises()
      expect(adminAPI.riskControl.listSessionBlocks).toHaveBeenLastCalledWith({ page: 1, page_size: 50, search: undefined })
      vm.sessionFilters.search = ''
      vm.sessionPagination.page = 3
      vm.reloadSessionBlocksFromFirstPage()
      await flushPromises()
      expect(vm.sessionPagination.page).toBe(1)
      expect(adminAPI.riskControl.listSessionBlocks).toHaveBeenLastCalledWith({ page: 1, page_size: 50, search: undefined })
      vm.onSessionPageChange(2)
      await flushPromises()
      expect(adminAPI.riskControl.listSessionBlocks).toHaveBeenLastCalledWith({ page: 2, page_size: 50, search: undefined })

      vi.mocked(adminAPI.riskControl.unbanUser).mockRejectedValueOnce(new Error('denied'))
      await vm.unbanUser({ user_id: 7 })
      expect(showError).toHaveBeenLastCalledWith('admin.riskControl.unbanFailed')
      expect(vm.unbanningUserID).toBeNull()
      confirm.mockRestore()
    } finally {
      wrapper.unmount()
    }
  })

  it('keeps endpoint operations local when cancelled, invalid, or unsaved and persists valid operations', async () => {
    const wrapper = mount(RiskControlView, {
      global: { stubs: { AppLayout: AppLayoutStub, BaseDialog: BaseDialogStub, Icon: true, Select: true, Toggle: true, Pagination: true, ModelWhitelistSelector: ModelWhitelistSelectorStub, ProxySelector: true } },
    })
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      vm.removeModerationEndpoint(0)
      expect(vm.configForm.endpoints).toHaveLength(1)
      vm.addModerationEndpoint()
      expect(vm.configForm.endpoints).toHaveLength(2)
      const added = vm.configForm.endpoints[1]
      expect(added.persisted).toBe(false)
      await vm.toggleEndpointPause(added)
      expect(added.manual_paused).toBe(true)
      vm.moveModerationEndpoint(0, 1)
      expect(vm.configForm.endpoints[1].id).toBe('default')
      vm.moveModerationEndpoint(1, 1)
      vm.moveModerationEndpoint(0, -1)
      expect(vm.configForm.endpoints[1].id).toBe('default')
      await vm.testModerationEndpoint(added)
      expect(adminAPI.riskControl.testAPIKeys).not.toHaveBeenCalled()
      added.api_keys_text = 'sk-test'
      vi.mocked(adminAPI.riskControl.testAPIKeys).mockRejectedValueOnce(new Error('offline'))
      await vm.testModerationEndpoint(added)
      expect(adminAPI.riskControl.testAPIKeys).toHaveBeenCalledWith(expect.objectContaining({ api_keys: ['sk-test'], endpoint_id: undefined }))
      expect(vm.endpointTestingID).toBeNull()
      expect(showError).toHaveBeenLastCalledWith('admin.riskControl.endpointPool.testFailed')
      expect(vm.effectiveEndpointStatus(added)).toBe('manual_pause')
      expect(vm.endpointStatusBadgeClass(added)).toContain('amber')
      for (const status of ['healthy', 'error', 'disabled']) {
        const row = { ...added, manual_paused: false, runtime: { status } }
        expect(vm.endpointStatusLabel(row)).toBe(`admin.riskControl.endpointPool.status.${status}`)
        expect(vm.endpointStatusDotClass(row)).toBeTruthy()
      }
      vm.removeModerationEndpoint(1)
      expect(vm.configForm.endpoints).toHaveLength(1)
    } finally {
      wrapper.unmount()
    }
  })

  it('validates model and API-key write modes without issuing forbidden updates', async () => {
    const wrapper = mount(RiskControlView, {
      global: { stubs: { AppLayout: AppLayoutStub, BaseDialog: BaseDialogStub, Icon: true, Select: true, Toggle: true, Pagination: true, ModelWhitelistSelector: ModelWhitelistSelectorStub, ProxySelector: true } },
    })
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      vm.setModelFilterType('include')
      await vm.saveConfig()
      expect(updateConfig).not.toHaveBeenCalled()
      expect(showError).toHaveBeenLastCalledWith('admin.riskControl.modelFilterModelsRequired')
      vm.setModelFilterType('all')
      vm.setAPIKeysMode('replace')
      await vm.saveConfig()
      expect(updateConfig).not.toHaveBeenCalled()
      expect(showError).toHaveBeenLastCalledWith('admin.riskControl.apiKeysReplaceNoInput')
      vm.configForm.api_keys_text = 'key-1\nkey-2'
      vm.pendingDeleteApiKeyHashes = ['old']
      vm.configForm.non_hit_retention_days = 99
      await vm.saveConfig()
      expect(updateConfig).toHaveBeenCalledWith(expect.objectContaining({
        api_keys: ['key-1', 'key-2'], api_keys_mode: 'replace', non_hit_retention_days: 3,
      }))
      vm.setAPIKeysMode('append')
      vm.toggleClearApiKey()
      expect(vm.configForm.clear_api_key).toBe(true)
      expect(vm.configForm.api_keys_text).toBe('')
      expect(vm.pendingDeleteApiKeyHashes).toEqual([])
      vm.toggleClearApiKey()
      expect(vm.configForm.clear_api_key).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('merges stored key test results and rejects unconfigured key deletion', async () => {
    const wrapper = mount(RiskControlView, {
      global: { stubs: { AppLayout: AppLayoutStub, BaseDialog: BaseDialogStub, Icon: true, Select: true, Toggle: true, Pagination: true, ModelWhitelistSelector: ModelWhitelistSelectorStub, ProxySelector: true } },
    })
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      await vm.testApiKeys(true)
      expect(showError).toHaveBeenLastCalledWith('admin.riskControl.apiKeyTestNoInput')
      const rows = [
        { index: 0, key_hash: 'one', masked: 'one', configured: true, status: 'active' },
        { index: 1, key_hash: 'two', masked: 'two', configured: true, status: 'active' },
      ]
      vm.configForm.api_key_statuses = rows
      getStatus.mockResolvedValue({ ...runtimeStatus(), api_key_statuses: [{ ...rows[0], status: 'error' }, rows[1]] })
      vi.mocked(adminAPI.riskControl.testAPIKeys).mockResolvedValueOnce({ items: [{ ...rows[0], status: 'error' }], audit_result: { action: 'block' } } as any)
      await vm.testApiKeys(false)
      expect(vm.configForm.api_key_statuses[0].status).toBe('error')
      expect(vm.configForm.api_key_statuses[1]).toEqual(rows[1])
      expect(vm.moderationTestResult).toEqual({ action: 'block' })
      vm.toggleDeleteStoredApiKey({ configured: false, key_hash: 'one' })
      expect(vm.pendingDeleteApiKeyHashes).toEqual([])
      vm.toggleDeleteStoredApiKey(rows[0])
      vm.toggleDeleteStoredApiKey(rows[0])
      expect(vm.pendingDeleteApiKeyHashes).toEqual([])
      vm.toggleDeleteStoredApiKey(rows[0])
      vm.configForm.api_key_statuses = [rows[1]]
      vm.status.api_key_statuses = [rows[1]]
      vm.prunePendingDeleteAPIKeyHashes()
      expect(vm.pendingDeleteApiKeyHashes).toEqual([])
      expect(vm.queueUsagePercent).toBe('0.0%')
      expect(vm.queueUsageStyle.width).toBe('0.0%')
      expect(vm.isStoredApiKeyPendingDelete({ ...rows[0], configured: false })).toBe(false)
      expect(vm.isStoredApiKeyPendingDelete(rows[0])).toBe(false)
      expect(vm.apiKeyStatusLabel('frozen')).toBe('admin.riskControl.apiKeyStatusFrozen')
      expect(vm.apiKeyStatusBadgeClass('frozen')).toContain('red')
      expect(vm.apiKeyStatusMeta({ ...rows[0], failure_count: 2, last_latency_ms: 12, last_http_status: 429, frozen_until: '2026-08-30T00:00:00Z' }))
        .toContain('admin.riskControl.apiKeyHTTPStatus')
    } finally {
      wrapper.unmount()
    }
  })

  it('loads only image audit inputs and resets transient test state', async () => {
    const wrapper = mount(RiskControlView, {
      global: { stubs: { AppLayout: AppLayoutStub, BaseDialog: BaseDialogStub, Icon: true, Select: true, Toggle: true, Pagination: true, ModelWhitelistSelector: ModelWhitelistSelectorStub, ProxySelector: true } },
    })
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      await vm.addModerationTestFiles(null)
      const file = new File(['image'], 'ok.png', { type: 'image/png' })
      await vm.addModerationTestFiles([new File(['text'], 'bad.txt', { type: 'text/plain' }), file])
      expect(vm.moderationTestImages).toEqual(['data:image/png;base64,aW1hZ2U='])
      vm.moderationTestImages = Array(16).fill('data:image/png;base64,AA==')
      await vm.addModerationTestFiles([file])
      expect(vm.moderationTestImages).toHaveLength(16)
      expect(showError).toHaveBeenLastCalledWith('admin.riskControl.auditTestImageLimit')
      vm.moderationTestImages = []
      await vm.addModerationTestFiles([new File(['x'], 'large.png', { type: 'image/png' })])
      // jsdom File.size is byte-backed, so use a sized blob for the 8 MiB boundary.
      const large = new File([new Uint8Array(8 * 1024 * 1024 + 1)], 'large.png', { type: 'image/png' })
      await vm.addModerationTestFiles([large])
      expect(vm.moderationTestImages).toEqual(['data:image/png;base64,eA=='])
      expect(showError).toHaveBeenLastCalledWith('admin.riskControl.auditTestImageTooLarge')
      vm.removeModerationTestImage(0)
      vm.moderationTestPrompt = 'prompt'
      vm.clearModerationTestInput()
      expect(vm.moderationTestImages).toEqual([])
      expect(vm.moderationTestPrompt).toBe('')
      expect(vm.moderationTestResult).toBeNull()
      vm.logs = [{ user_id: 7, input_excerpt: '', error: 'upstream' }]
      expect(vm.inputSummaryText(vm.logs[0])).toBe('upstream')
      expect(vm.canUnbanRow(vm.logs[0])).toBe(false)
      vm.openInputDetail(vm.logs[0])
      expect(vm.inputDetailRow).toBe(vm.logs[0])
      vm.closeInputDetail()
      expect(vm.inputDetailRow).toBeNull()
      expect(vm.normalizeDateTimeLocal('')).toBeUndefined()
      expect(vm.normalizeDateTimeLocal('not-a-date')).toBeUndefined()
    } finally {
      wrapper.unmount()
    }
  })

  it('normalizes audit filters, keywords, and thresholds at trust boundaries', async () => {
    const wrapper = mount(RiskControlView, {
      global: { stubs: { AppLayout: AppLayoutStub, BaseDialog: BaseDialogStub, Icon: true, Select: true, Toggle: true, Pagination: true, ModelWhitelistSelector: ModelWhitelistSelectorStub, ProxySelector: true } },
    })
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      expect(vm.parseApiKeys(' a\nb\na\n \n')).toEqual(['a', 'b'])
      expect(vm.parseBlockedKeywords(' One\ntwo\none\n\n')).toEqual(['One', 'two'])
      expect(vm.normalizeKeywordBlockingMode('api_only')).toBe('api_only')
      expect(vm.normalizeKeywordBlockingMode('unknown')).toBe('keyword_and_api')
      expect(vm.normalizeModelFilter(null)).toEqual({ type: 'all', models: [] })
      expect(vm.normalizeModelFilter({ type: 'include', models: [' GPT-5', 'gpt-5', ' ', 3] })).toEqual({ type: 'include', models: ['GPT-5', '3'] })
      expect(vm.normalizeModelFilter({ type: 'exclude', models: ['a'] }).type).toBe('exclude')
      expect(vm.normalizeModelFilterType('bad')).toBe('all')
      expect(vm.normalizeModelNames(null)).toEqual([])
      expect(vm.clampPercent('bad')).toBe(0)
      expect(vm.clampPercent(-1)).toBe(0)
      expect(vm.clampPercent(101)).toBe(100)
      expect(vm.formatThresholdPercent(12.34)).toBe('12.3%')
      expect(vm.riskThresholdsFromConfig({ sexual: 1.2, harassment: Number.NaN }).sexual).toBe(100)
      expect(vm.riskThresholdsFromConfig(null).harassment).toBe(vm.riskThresholdDefaults.harassment)
      vm.configForm.thresholds.sexual = 150
      expect(vm.buildRiskThresholdPayload().sexual).toBe(1)
      vm.resetRiskThresholds()
      expect(vm.configForm.thresholds).toEqual(vm.riskThresholdDefaults)
      expect(vm.violationCountText({ flagged: false })).toBe('-')
      expect(vm.violationCountText({ flagged: true, violation_count: 0 })).toBe('admin.riskControl.violationNotCounted')
      expect(vm.violationCountText({ flagged: true, violation_count: 2 })).toBe('admin.riskControl.violationCount')
      expect(vm.normalizeDateTimeLocal('2026-01-02T03:04:05Z')).toBe('2026-01-02T03:04:05.000Z')
      expect(vm.formatDateTime('bad')).toBe('-')
      expect(vm.formatNumber(1234)).toBe(new Intl.NumberFormat().format(1234))
    } finally {
      wrapper.unmount()
    }
  })

  it('ignores an older runtime response and its loading state after a newer refresh settles', async () => {
    const wrapper = mount(RiskControlView, {
      global: { stubs: { AppLayout: AppLayoutStub, BaseDialog: BaseDialogStub, Icon: true, Select: true, Toggle: true, Pagination: true, ModelWhitelistSelector: ModelWhitelistSelectorStub, ProxySelector: true } },
    })
    try {
      await flushPromises()
      let resolveOlder!: (value: unknown) => void
      getStatus.mockReset()
      getStatus
        .mockReturnValueOnce(new Promise(resolve => { resolveOlder = resolve }))
        .mockResolvedValueOnce({ ...runtimeStatus(), processed: 12 })
      const vm = wrapper.vm as any
      const older = vm.loadStatus()
      await vm.loadStatus()
      expect(vm.status.processed).toBe(12)
      expect(vm.statusLoading).toBe(false)

      resolveOlder({ ...runtimeStatus(), processed: 1 })
      await older
      expect(vm.status.processed).toBe(12)
      expect(vm.statusLoading).toBe(false)
      expect(showError).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it('persists one save at a time and retains the edited draft after a failed request', async () => {
    let rejectSave!: (error: Error) => void
    updateConfig.mockReturnValueOnce(new Promise((_, reject) => { rejectSave = reject }))
    const wrapper = mount(RiskControlView, {
      global: { stubs: { AppLayout: AppLayoutStub, BaseDialog: BaseDialogStub, Icon: true, Select: true, Toggle: true, Pagination: true, ModelWhitelistSelector: ModelWhitelistSelectorStub, ProxySelector: true } },
    })
    try {
      await flushPromises()
      const vm = wrapper.vm as any
      vm.settingsOpen = true
      vm.configForm.block_message = 'keep this draft'
      const first = vm.saveConfig()
      await vm.saveConfig()
      expect(updateConfig).toHaveBeenCalledOnce()
      expect(updateConfig.mock.calls[0][0].block_message).toBe('keep this draft')

      rejectSave(new Error('save unavailable'))
      await first
      expect(vm.settingsOpen).toBe(true)
      expect(vm.configForm.block_message).toBe('keep this draft')
      expect(vm.saving).toBe(false)
      expect(showError).toHaveBeenCalledWith('admin.riskControl.saveFailed')
    } finally {
      wrapper.unmount()
    }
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

  it('derives group filters, API key health rows, model filters and moderation score summaries', async () => {
    getGroups.mockResolvedValue([{ id: 1, name: 'Alpha', platform: 'openai' }, { id: 2, name: 'Beta', platform: 'claude' }])
    const config = baseConfig()
    config.group_ids = [1]
    config.api_key_configured = true
    config.api_key_count = 3
    config.api_key_statuses = [
      { key_hash: 'hash-1', configured: true, status: 'ok', masked: 'sk-***1' },
      { key_hash: 'hash-2', configured: true, status: 'error', masked: 'sk-***2' },
      { key_hash: '', configured: false, status: 'unknown', masked: 'sk-***3' },
    ] as never
    getConfig.mockResolvedValue(config)
    getStatus.mockResolvedValue({ ...runtimeStatus(), api_key_statuses: config.api_key_statuses as never })
    const wrapper = mount(RiskControlView, {
      global: { stubs: { AppLayout: AppLayoutStub, BaseDialog: BaseDialogStub, Icon: true, Select: true, Toggle: true, Pagination: true, ProxySelector: true, ModelWhitelistSelector: ModelWhitelistSelectorStub } },
    })
    await flushPromises()
    const vm = wrapper.vm as any
    expect(vm.groupFilterOptions).toEqual([
      { value: 0, label: 'admin.riskControl.filters.allGroups' },
      { value: 1, label: 'Alpha (openai)' },
      { value: 2, label: 'Beta (claude)' },
    ])
    vm.groupSearch = 'alp'
    expect(vm.filteredGroups).toEqual([{ id: 1, name: 'Alpha', platform: 'openai' }])
    vm.groupSearch = 'CLAUDE'
    expect(vm.filteredGroups).toEqual([{ id: 2, name: 'Beta', platform: 'claude' }])
    vm.groupSearch = ''
    expect(vm.filteredGroups).toHaveLength(2)
    expect(vm.selectedGroupCount).toBe('1')
    vm.toggleGroup(1)
    vm.toggleGroup(2)
    expect(vm.selectedGroupCount).toBe('1')
    expect(vm.isGroupSelected(2)).toBe(true)
    expect(vm.isGroupSelected(1)).toBe(false)

    vm.configForm.model_filter_models = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    vm.configForm.model_filter_type = 'include'
    expect(vm.modelFilterSummary).toContain('admin.riskControl.modelFilterIncludeSummary')
    expect(vm.modelFilterPreviewModels).toHaveLength(6)
    expect(vm.hiddenModelFilterModelCount).toBe(1)
    vm.configForm.model_filter_type = 'exclude'
    expect(vm.modelFilterSummary).toContain('admin.riskControl.modelFilterExcludeSummary')
    vm.configForm.model_filter_type = 'all'
    expect(vm.modelFilterSummary).toBe('admin.riskControl.modelFilterAllSummary')
    vm.setModelFilterType('all')
    expect(vm.configForm.model_filter_models).toEqual([])

    expect(vm.apiKeysPlaceholder).toBe('admin.riskControl.apiKeysPlaceholder')
    expect(vm.apiKeysModeHint).toBe('admin.riskControl.apiKeysModeAppendHint')
    vm.setAPIKeysMode('replace')
    expect(vm.apiKeysPlaceholder).toBe('admin.riskControl.apiKeysPlaceholderReplace')
    expect(vm.apiKeysModeHint).toBe('admin.riskControl.apiKeysModeReplaceHint')
    vm.configForm.api_keys_text = 'k1\nk2'
    expect(vm.inputApiKeyCount).toBe(2)
    vm.pendingDeleteApiKeyHashes = []
    expect(vm.activeSavedApiKeyRows).toHaveLength(3)
    expect(vm.apiKeyHealthBadges).toEqual([
      { status: 'ok', count: 1 },
      { status: 'error', count: 1 },
      { status: 'unknown', count: 1 },
    ])
    expect(vm.apiKeyHealthSummary).toContain('admin.riskControl.apiKeyStatusOk 1')
    vm.pendingDeleteApiKeyHashes = ['hash-1']
    expect(vm.pendingDeletedApiKeyCount).toBe(1)
    expect(vm.effectiveStoredApiKeyCount).toBe(2)
    expect(vm.activeSavedApiKeyRows).toHaveLength(2)
    vm.pendingDeleteApiKeyHashes = []
    vm.toggleDeleteStoredApiKey({ configured: false, key_hash: 'x' })
    vm.toggleDeleteStoredApiKey({ configured: true, key_hash: '' })
    vm.toggleDeleteStoredApiKey({ configured: true, key_hash: 'hash-1' })
    vm.toggleDeleteStoredApiKey({ configured: true, key_hash: 'hash-1' })
    expect(vm.pendingDeleteApiKeyHashes).toEqual([])
    vm.toggleClearApiKey()
    expect(vm.configForm.clear_api_key).toBe(true)
    expect(vm.configForm.api_keys_text).toBe('')
    expect(vm.configForm.api_keys_mode).toBe('append')
    vm.toggleClearApiKey()
    expect(vm.configForm.clear_api_key).toBe(false)

    vm.status.api_key_statuses = []
    vm.configForm.api_key_statuses = Array.from({ length: 13 }, (_, index) => ({
      key_hash: `h-${index}`, configured: true, status: 'ok', masked: `***${index}`,
    }))
    expect(vm.apiKeyRows).toHaveLength(13)
    expect(vm.visibleApiKeyRows).toHaveLength(3)
    expect(vm.hiddenApiKeyRowCount).toBe(10)
    expect(vm.canToggleApiKeyRows).toBe(true)
    vm.apiKeyRowsExpanded = true
    expect(vm.visibleApiKeyRows).toHaveLength(13)
    expect(vm.apiKeyRowKey({ configured: true, key_hash: 'abc' }, 0)).toBe('saved-abc')
    expect(vm.apiKeyRowKey({ configured: false, key_hash: '' }, 2)).toBe('test-2')
    expect(vm.apiKeyStatusLabel('frozen')).toBe('admin.riskControl.apiKeyStatusFrozen')
    expect(vm.apiKeyStatusLabel('mystery' as never)).toBe('admin.riskControl.apiKeyStatusUnknown')

    vm.configForm.api_key_configured = false
    expect(vm.apiKeyHealthSummary).toBe('')
    vm.configForm.api_key_configured = true
    vm.configForm.api_key_statuses = []
    vm.status = { ...vm.status, api_key_statuses: [] }
    vm.pendingDeleteApiKeyHashes = []
    vm.configForm.api_key_count = 0
    expect(vm.apiKeyHealthBadges).toEqual([])
    expect(vm.apiKeyHealthSummary).toBe('admin.riskControl.apiKeyStatusUnknown')

    vm.configForm.api_key_statuses = [
      { key_hash: 'h-1', configured: true, status: 'ok', masked: '***1' },
      { key_hash: 'h-2', configured: true, status: 'error', masked: '***2' },
    ]
    vm.moderationTestPrompt = 'hello'
    vm.mergeConfiguredAPIKeyStatuses([
      { key_hash: 'h-1', configured: true, status: 'frozen', masked: '***1' },
      { key_hash: 'new', configured: true, status: 'ok', masked: '***3' },
    ])
    expect(vm.configForm.api_key_statuses).toEqual([
      expect.objectContaining({ key_hash: 'h-1', status: 'frozen' }),
      expect.objectContaining({ key_hash: 'h-2', status: 'error' }),
    ])
    vm.mergeConfiguredAPIKeyStatuses([{ key_hash: 'h-1', configured: true, status: 'ok', masked: '***1' }])
    expect(vm.configForm.api_key_statuses).toHaveLength(2)

    vm.moderationTestResult = {
      category_scores: { harassment: 0.2, sexual: 0.9 }, thresholds: { harassment: 0.5 },
    }
    expect(vm.moderationScoreRows).toEqual([
      { category: 'sexual', score: 0.9, threshold: 1, hit: false },
      { category: 'harassment', score: 0.2, threshold: 0.5, hit: false },
    ])
    expect(vm.riskThresholdRows.length).toBeGreaterThan(0)
    vm.inputDetailRow = { input_content: 'full', input_excerpt: 'short', error: 'err' }
    expect(vm.inputDetailText).toBe('full')
    vm.inputDetailRow = { input_content: '', input_excerpt: 'short', error: 'err' }
    expect(vm.inputDetailText).toBe('short')
    vm.inputDetailRow = { input_content: '', input_excerpt: '', error: 'err' }
    expect(vm.inputDetailText).toBe('err')
    vm.inputDetailRow = null
    expect(vm.inputDetailText).toBe('-')
    expect(vm.modeDescription('pre_block')).toBe('admin.riskControl.modePreBlockDesc')
    expect(vm.modeDescription('observe')).toBe('admin.riskControl.modeObserveDesc')
    expect(vm.modeDescription('off')).toBe('admin.riskControl.modeOffDesc')
    expect(vm.modeDescription('mystery' as never)).toBe('')
    expect(vm.violationCountText({ flagged: false })).toBe('-')
    expect(vm.violationCountText({ flagged: true, violation_count: 0 })).toBe('admin.riskControl.violationNotCounted')
    expect(vm.violationCountText({ flagged: true, violation_count: 3 })).toBe('admin.riskControl.violationCount')
    expect(vm.normalizeDateTimeLocal('')).toBeUndefined()
    expect(vm.normalizeDateTimeLocal('bad')).toBeUndefined()
    expect(vm.normalizeDateTimeLocal('2026-12-18T00:00:00Z')).toBe('2026-12-18T00:00:00.000Z')
    expect(vm.formatDateTime('bad')).toBe('-')
    expect(vm.formatNumber(1234)).toBe('1,234')
    expect(vm.percent(Number.NaN)).toBe('-')
    expect(vm.percentWidth(Number.NaN)).toBe('0%')
    expect(vm.percentWidth(1.5)).toBe('100.0%')
    expect(vm.latencyText(null)).toBe('-')
    expect(vm.latencyText(12)).toBe('12 ms')
    expect(vm.workerDotClass('active')).toContain('sky')
    expect(vm.workerDotClass('idle')).toContain('emerald')
    expect(vm.workerDotClass('busy' as never)).toContain('gray')
    wrapper.unmount()
  })

  it('validates moderation test inputs, API key tests, image uploads and pagination callbacks', async () => {
    const risk = adminAPI.riskControl as any
    risk.testAPIKeys = vi.fn().mockResolvedValue({
      items: [
        { key_hash: 'new-1', configured: true, status: 'ok', masked: '***1' },
      ],
      audit_result: { category_scores: { harassment: 0.1 }, thresholds: {} },
    })
    const wrapper = mount(RiskControlView, {
      global: { stubs: { AppLayout: AppLayoutStub, BaseDialog: BaseDialogStub, Icon: true, Select: true, Toggle: true, Pagination: true, ProxySelector: true, ModelWhitelistSelector: ModelWhitelistSelectorStub } },
    })
    await flushPromises()
    const vm = wrapper.vm as any

    await vm.testApiKeys(true)
    expect(showError).toHaveBeenCalledWith('admin.riskControl.apiKeyTestNoInput')
    vm.configForm.api_keys_text = 'key-a\nkey-b'
    vm.configForm.proxy_id = null
    vm.moderationTestPrompt = 'audit prompt'
    vm.moderationTestImages = ['data:image/png;base64,AAA']
    await vm.testApiKeys(true)
    expect(risk.testAPIKeys).toHaveBeenCalledWith(expect.objectContaining({
      api_keys: ['key-a', 'key-b'],
      proxy_id: 0,
      prompt: 'audit prompt',
      images: ['data:image/png;base64,AAA'],
    }))
    expect(vm.testedApiKeyStatuses).toEqual([expect.objectContaining({ key_hash: 'new-1', configured: false })])
    expect(showSuccess).toHaveBeenCalledWith('admin.riskControl.apiKeyTestDone')
    expect(vm.moderationTestResult).toEqual({ category_scores: { harassment: 0.1 }, thresholds: {} })
    expect(vm.storedApiKeyTestButtonText).toBe('admin.riskControl.testContentWithStoredApiKey')
    vm.apiKeyTesting = true
    expect(vm.storedApiKeyTestButtonText).toBe('admin.riskControl.testingApiKeys')
    vm.apiKeyTesting = false
    vm.clearModerationTestInput()
    expect(vm.moderationTestPrompt).toBe('')
    expect(vm.moderationTestImages).toEqual([])
    expect(vm.storedApiKeyTestButtonText).toBe('admin.riskControl.testStoredApiKeys')

    getStatus.mockClear()
    await vm.testApiKeys(false)
    expect(risk.testAPIKeys).toHaveBeenLastCalledWith(expect.objectContaining({ api_keys: [] }))
    expect(getStatus).toHaveBeenCalled()
    risk.testAPIKeys.mockRejectedValueOnce(new Error('api key test failed'))
    await vm.testApiKeys(false)
    expect(showError).toHaveBeenLastCalledWith('admin.riskControl.apiKeyTestFailed')

    class FakeFileReader {
      result: string | ArrayBuffer | null = null
      error: Error | null = null
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      readAsDataURL(file: File) {
        if (file.name === 'broken.png') {
          this.error = new Error('read failed')
          this.onerror?.()
          return
        }
        this.result = `data:${file.type};base64,AAA`
        this.onload?.()
      }
    }
    vi.stubGlobal('FileReader', FakeFileReader)
    await vm.addModerationTestFiles(null)
    await vm.addModerationTestFiles([
      new File(['x'], 'note.txt', { type: 'text/plain' }),
      new File(['x'], 'ok.png', { type: 'image/png' }),
      new File(['x'], 'wrong.png', { type: 'image/png' }),
    ])
    expect(vm.moderationTestImages).toEqual(['data:image/png;base64,AAA', 'data:image/png;base64,AAA'])
    const broken = new File(['x'], 'broken.png', { type: 'image/png' })
    await vm.addModerationTestFiles([broken])
    expect(showError).toHaveBeenLastCalledWith('admin.riskControl.auditTestImageReadFailed')

    vm.moderationTestImages = []
    const big = new File(['x'], 'big.png', { type: 'image/png' })
    Object.defineProperty(big, 'size', { value: 20 * 1024 * 1024 })
    await vm.addModerationTestFiles([big])
    expect(showError).toHaveBeenLastCalledWith('admin.riskControl.auditTestImageTooLarge')
    vm.moderationTestImages = Array.from({ length: 16 }, () => 'img')
    const small = new File(['x'], 'small.png', { type: 'image/png' })
    await vm.addModerationTestFiles([small])
    expect(showError).toHaveBeenLastCalledWith('admin.riskControl.auditTestImageLimit')

    vm.moderationTestImages = ['a', 'b']
    vm.removeModerationTestImage(0)
    expect(vm.moderationTestImages).toEqual(['b'])
    const uploadInput = { files: [new File(['x'], 'up.png', { type: 'image/png' })], value: 'selected' }
    await vm.handleModerationImageUpload({ target: uploadInput })
    expect(uploadInput.value).toBe('')
    await vm.handleModerationImageDrop({ dataTransfer: null })
    const preventDefault = vi.fn()
    await vm.handleModerationImagePaste({ clipboardData: { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] }, preventDefault })
    expect(preventDefault).not.toHaveBeenCalled()
    await vm.handleModerationImagePaste({ clipboardData: { files: [new File(['x'], 'p.png', { type: 'image/png' })] }, preventDefault })
    expect(preventDefault).toHaveBeenCalled()

    listLogs.mockClear()
    vm.pagination.page = 2
    vm.reloadLogsFromFirstPage()
    expect(vm.pagination.page).toBe(1)
    vm.onPageChange(3)
    expect(vm.pagination.page).toBe(3)
    vm.onPageSizeChange(50)
    expect(vm.pagination.page).toBe(1)
    expect(vm.pagination.page_size).toBe(50)
    await flushPromises()
    expect(listLogs).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('continues loading when proxies fail, updates matching audit log rows after unban, and toggles input details', async () => {
    getProxies.mockRejectedValueOnce(new Error('proxies unavailable'))
    listLogs.mockResolvedValueOnce({
      items: [
        { id: 1, user_id: 7, user_status: 'disabled', auto_banned: true, flagged: true, violation_count: 0, error: 'audit error' },
        { id: 2, user_id: 8, user_status: 'disabled', auto_banned: true, flagged: true, violation_count: 2 },
      ],
      total: 2,
      page: 1,
      page_size: 20,
      pages: 1,
    })
    vi.mocked(adminAPI.riskControl.unbanUser).mockClear()
    vi.mocked(adminAPI.riskControl.unbanUser).mockResolvedValueOnce({ status: 'active' } as any)
    const wrapper = mount(RiskControlView, {
      global: { stubs: { AppLayout: AppLayoutStub, BaseDialog: BaseDialogStub, Icon: true, Select: true, Toggle: true, Pagination: true, ModelWhitelistSelector: ModelWhitelistSelectorStub, ProxySelector: true } },
    })
    try {
      await flushPromises()
      const vm = wrapper.vm as any
      expect(vm.loading).toBe(false)
      expect(vm.proxies).toEqual([])
      expect(showError).not.toHaveBeenCalled()

      await vm.unbanUser({ user_id: 7 })
      expect(vm.logs[0].user_status).toBe('active')
      expect(vm.logs[1].user_status).toBe('disabled')
      expect(showSuccess).toHaveBeenLastCalledWith('admin.riskControl.unbanSuccess')
      expect(vm.unbanningUserID).toBeNull()
      await vm.unbanUser({ user_id: null })
      expect(adminAPI.riskControl.unbanUser).toHaveBeenCalledTimes(1)

      const row = vm.logs[0]
      expect(vm.inputSummaryText(row)).toBe('audit error')
      expect(vm.inputSummaryText({ ...row, error: '' })).toBe('-')
      vm.openInputDetail(row)
      expect(vm.inputDetailRow).toBe(row)
      vm.closeInputDetail()
      expect(vm.inputDetailRow).toBeNull()
      expect(vm.violationCountText(row)).toBe('admin.riskControl.violationNotCounted')
      expect(vm.violationCountText({ ...row, flagged: false })).toBe('-')
      expect(vm.violationCountText({ ...row, violation_count: 3 })).toBe('admin.riskControl.violationCount')
    } finally {
      wrapper.unmount()
    }
  })

  it('polls runtime status every 15 seconds and stops polling after unmount', async () => {
    vi.useFakeTimers()
    try {
      const wrapper = mount(RiskControlView, {
        global: { stubs: { AppLayout: AppLayoutStub, BaseDialog: BaseDialogStub, Icon: true, Select: true, Toggle: true, Pagination: true, ModelWhitelistSelector: ModelWhitelistSelectorStub, ProxySelector: true } },
      })
      await vi.advanceTimersByTimeAsync(0)
      await flushPromises()
      getStatus.mockClear()
      await vi.advanceTimersByTimeAsync(15000)
      await flushPromises()
      expect(getStatus).toHaveBeenCalledTimes(1)
      wrapper.unmount()
      await vi.advanceTimersByTimeAsync(15000)
      await flushPromises()
      expect(getStatus).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
  it('renders claude_safeguard and openai_safety badges and shows both prompt and upstream detail in modal', async () => {
    const safeguardRow: ContentModerationLog = {
      id: 11, request_id: 'req-sg', user_id: 100, user_email: 'u@example.com',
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
      mode: 'post_upstream',
      action: 'openai_safety',
      highest_category: 'openai_safety:invalid_prompt',
      input_excerpt: 'flagged reasoning prompt',
      error: 'upstream_status=400 code=invalid_prompt\nYour prompt was flagged as potentially violating our usage policy.',
      violation_count: 2,
      email_sent: true,
    }
    listLogs.mockResolvedValue({ items: [safeguardRow, oaiSafetyRow], total: 2, page: 1, page_size: 20, pages: 1 })
    const wrapper = mount(RiskControlView, { global: { stubs: { AppLayout: AppLayoutStub, BaseDialog: BaseDialogStub, Icon: true, Select: true, Toggle: true, Pagination: true, ModelWhitelistSelector: ModelWhitelistSelectorStub, ProxySelector: true } } })
    await flushPromises()

    const sgBadge = wrapper.findAll('span.rounded-md').find((el) => el.text() === 'admin.riskControl.action.claudeSafeguard')
    expect(sgBadge).toBeDefined()
    expect(sgBadge!.classes()).toContain('bg-red-100/[0.15]')

    const oaiBadge = wrapper.findAll('span.rounded-md').find((el) => el.text() === 'admin.riskControl.action.openaiSafety')
    expect(oaiBadge).toBeDefined()
    expect(oaiBadge!.classes()).toContain('bg-red-100/[0.15]')

    await findButtonByText(wrapper, 'audit https://target.example.com/api/login').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('audit https://target.example.com/api/login')
    expect(wrapper.get('[data-test="input-detail-upstream-error"]').text()).toContain('This request triggered cyber-related safeguards.')
    wrapper.unmount()
  })
})
