import { defineComponent, nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AdminGroup } from '@/types'
import GroupsView from '@/views/admin/GroupsView.vue'

const {
  listGroups,
  duplicateGroup,
  deleteGroup,
  updateSortOrder,
  createGroup,
  updateGroup,
  getModelAllowlistCandidates,
  getUsageSummary,
  getCapacitySummary,
  getLiveCapability,
  listAccounts,
  getGroupById,
  getAccountById,
  listCompositeRoutes,
  createCompositeRoute,
  updateCompositeRoute,
  deleteCompositeRoute,
  previewCompositeRoute,
  showSuccess,
  showError
} = vi.hoisted(() => ({
  listGroups: vi.fn(),
  duplicateGroup: vi.fn(),
  deleteGroup: vi.fn(),
  updateSortOrder: vi.fn(),
  createGroup: vi.fn(),
  updateGroup: vi.fn(),
  getModelAllowlistCandidates: vi.fn(),
  getUsageSummary: vi.fn(),
  getCapacitySummary: vi.fn(),
  getLiveCapability: vi.fn(),
  listAccounts: vi.fn(),
  getGroupById: vi.fn(),
  getAccountById: vi.fn(),
  listCompositeRoutes: vi.fn(),
  createCompositeRoute: vi.fn(),
  updateCompositeRoute: vi.fn(),
  deleteCompositeRoute: vi.fn(),
  previewCompositeRoute: vi.fn(),
  showSuccess: vi.fn(),
  showError: vi.fn()
}))

const authState = vi.hoisted(() => ({ isSimpleMode: false }))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    groups: {
      list: listGroups,
      getById: getGroupById,
      duplicate: duplicateGroup,
      delete: deleteGroup,
      updateSortOrder,
      getModelAllowlistCandidates,
      getUsageSummary,
      getCapacitySummary,
      getLiveCapability,
      getAll: vi.fn(),
      create: createGroup,
      update: updateGroup,
      listCompositeRoutes,
      createCompositeRoute,
      updateCompositeRoute,
      deleteCompositeRoute,
      previewCompositeRoute
    },
    accounts: {
      list: listAccounts,
      getById: getAccountById
    }
  }
}))

vi.mock('@/stores/app', () => ({
  useAppStore: () => ({ showSuccess, showError })
}))

vi.mock('@/stores/auth', () => ({
  useAuthStore: () => authState
}))

vi.mock('@/stores/onboarding', () => ({
  useOnboardingStore: () => ({
    isCurrentStep: vi.fn(() => false),
    nextStep: vi.fn()
  })
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key })
  }
})

const sourceGroup: AdminGroup = {
  id: 42,
  name: 'Primary',
  description: null,
  platform: 'openai',
  rate_multiplier: 1,
  rpm_limit: 0,
  is_exclusive: false,
  status: 'active',
  subscription_type: 'standard',
  daily_limit_usd: null,
  weekly_limit_usd: null,
  monthly_limit_usd: null,
  allow_image_generation: false,
  allow_batch_image_generation: false,
  image_rate_independent: false,
  image_rate_multiplier: 1,
  batch_image_discount_multiplier: 0.5,
  batch_image_hold_multiplier: 0.6,
  image_price_1k: null,
  image_price_2k: null,
  image_price_4k: null,
  video_rate_independent: false,
  video_rate_multiplier: 1,
  video_price_480p: null,
  video_price_720p: null,
  video_price_1080p: null,
  web_search_price_per_call: null,
  peak_rate_enabled: false,
  peak_start: '',
  peak_end: '',
  peak_rate_multiplier: 1,
  claude_code_only: false,
  fallback_group_id: null,
  fallback_group_id_on_invalid_request: null,
  allow_messages_dispatch: false,
  default_mapped_model: '',
  messages_dispatch_model_config: undefined,
  require_oauth_only: false,
  require_privacy_set: false,
  created_at: '2026-07-16T00:00:00Z',
  updated_at: '2026-07-16T00:00:00Z',
  model_routing: null,
  model_routing_enabled: false,
  mcp_xml_inject: true,
  supported_model_scopes: [],
  account_count: 1,
  active_account_count: 1,
  rate_limited_account_count: 0,
  model_allowlist: undefined,
  sort_order: 10
}

const AppLayoutStub = defineComponent({
  template: '<main><slot /></main>'
})

const TablePageLayoutStub = defineComponent({
  template: '<section><slot name="filters" /><slot name="table" /><slot name="pagination" /></section>'
})

const DataTableStub = defineComponent({
  props: {
    data: { type: Array, default: () => [] },
    columns: { type: Array, default: () => [] },
    loading: { type: Boolean, default: false }
  },
  template: '<div><div v-for="row in data" :key="row.id"><slot name="cell-actions" :row="row" /></div></div>'
})

const BaseDialogStub = defineComponent({
  props: {
    show: { type: Boolean, default: false }
  },
  template: '<div v-if="show"><slot /><slot name="footer" /></div>'
})

function mountView() {
  return mount(GroupsView, {
    global: {
      stubs: {
        AppLayout: AppLayoutStub,
        TablePageLayout: TablePageLayoutStub,
        DataTable: DataTableStub,
        Pagination: true,
        BaseDialog: BaseDialogStub,
        ConfirmDialog: true,
        EmptyState: true,
        Select: true,
        PlatformIcon: true,
        Icon: true,
        GroupCapacityBadge: true,
        GroupRateMultipliersModal: true,
        GroupRPMOverridesModal: true,
        VueDraggable: true
      }
    }
  })
}

describe('GroupsView workflow coverage: composite routes and helpers', () => {
  beforeEach(() => {
    authState.isSimpleMode = false
    localStorage.clear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const fn of [
      listGroups,
      duplicateGroup,
      deleteGroup,
      updateSortOrder,
      createGroup,
      updateGroup,
      getModelAllowlistCandidates,
      getUsageSummary,
      getCapacitySummary,
      getLiveCapability,
      listAccounts,
      getGroupById,
      getAccountById,
      listCompositeRoutes,
      createCompositeRoute,
      updateCompositeRoute,
      deleteCompositeRoute,
      previewCompositeRoute,
      showSuccess,
      showError
    ]) {
      fn.mockReset()
    }

    listGroups.mockResolvedValue({
      items: [sourceGroup],
      total: 1,
      page: 1,
      page_size: 20,
      pages: 1
    })
    getGroupById.mockImplementation(async () => (
      await listGroups.mock.results[listGroups.mock.results.length - 1].value
    ).items[0])
    deleteGroup.mockResolvedValue(undefined)
    updateSortOrder.mockResolvedValue(undefined)
    getModelAllowlistCandidates.mockResolvedValue([])
    getUsageSummary.mockResolvedValue([])
    getCapacitySummary.mockResolvedValue([])
    getLiveCapability.mockResolvedValue({ supported: false })
    listAccounts.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 100, pages: 0 })
    createGroup.mockResolvedValue(sourceGroup)
    updateGroup.mockResolvedValue(sourceGroup)
    previewCompositeRoute.mockResolvedValue({
      matched: false,
      source: 'detector',
      candidate_platforms: [],
      target_platform: '',
      upstream_model: '',
      public_model: '',
      reason: 'none'
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('manages composite routes with validation, editing, previewing, deletion, and error recovery', async () => {
    const compositeGroup = { ...sourceGroup, id: 50, name: 'Composite', platform: 'composite' as const }
    const routeLow = {
      id: 2,
      group_id: 50,
      public_model: 'gpt-5',
      match_type: 'prefix',
      target_platform: 'kimi',
      upstream_model: '',
      endpoint: 'responses',
      priority: 200,
      enabled: false,
      notes: 'note'
    } as any
    const routeHigh = {
      id: 1,
      group_id: 50,
      public_model: 'claude-*',
      match_type: 'exact',
      target_platform: 'anthropic',
      upstream_model: 'claude-upstream',
      endpoint: 'messages',
      priority: 100,
      enabled: true,
      notes: ''
    } as any
    listCompositeRoutes.mockResolvedValueOnce([routeLow, routeHigh])
    const wrapper = mountView()
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      vm.handleGroupRowAction(compositeGroup, 'composite-routes')
      await flushPromises()
      expect(vm.showCompositeRoutesModal).toBe(true)
      expect(vm.compositeRoutesGroup).toMatchObject({ id: 50, name: 'Composite', platform: 'composite' })
      expect(vm.compositeRoutes.map((route: any) => route.id)).toEqual([1, 2])
      expect(wrapper.text()).toContain('gpt-5')
      expect(wrapper.text()).toContain('admin.accounts.status.inactive')

      expect(vm.compositeRouteMatchLabel('exact')).toBe('admin.groups.compositeRoutes.match.exact')
      expect(vm.compositeRouteMatchLabel('unknown')).toBe('unknown')
      expect(vm.formatCompositeEndpoint('responses')).toBe('admin.groups.compositeRoutes.endpoints.responses')
      expect(vm.formatCompositeEndpoint('unknown')).toBe('unknown')
      expect(vm.formatCompositePlatform('')).toBe('—')
      expect(vm.formatCompositePlatform('kimi')).toBe('admin.groups.platforms.kimi')
      expect(vm.compositeRouteSourceLabel('route')).toBe('admin.groups.compositeRoutes.sources.route')
      expect(vm.compositeRouteSourceLabel('account_model')).toBe('admin.groups.compositeRoutes.sources.accountModel')
      expect(vm.compositeRouteSourceLabel('account_pool')).toBe('admin.groups.compositeRoutes.sources.accountPool')
      expect(vm.compositeRouteSourceLabel('detector')).toBe('admin.groups.compositeRoutes.sources.detector')
      expect(vm.compositeRouteSourceLabel('')).toBe('—')
      expect(vm.compositeRouteSourceLabel('custom')).toBe('custom')

      vm.compositeRouteForm.public_model = '   '
      await vm.saveCompositeRoute()
      expect(showError).toHaveBeenLastCalledWith('admin.groups.compositeRoutes.publicModelRequired')
      expect(createCompositeRoute).not.toHaveBeenCalled()

      vm.compositeRouteForm.public_model = ' new-model '
      vm.compositeRouteForm.match_type = 'prefix'
      vm.compositeRouteForm.endpoint = 'any'
      vm.compositeRouteForm.target_platform = 'openai'
      vm.compositeRouteForm.upstream_model = ' upstream '
      vm.compositeRouteForm.priority = 0
      vm.compositeRouteForm.notes = ' notes '
      vm.compositeRouteForm.enabled = true
      listCompositeRoutes.mockResolvedValueOnce([routeHigh])
      createCompositeRoute.mockResolvedValueOnce({ id: 3 })
      await vm.saveCompositeRoute()
      expect(createCompositeRoute).toHaveBeenCalledWith(50, {
        public_model: 'new-model',
        match_type: 'prefix',
        target_platform: 'openai',
        upstream_model: 'upstream',
        endpoint: 'any',
        priority: 100,
        enabled: true,
        notes: 'notes'
      })
      expect(showSuccess).toHaveBeenCalledWith('admin.groups.compositeRoutes.routeCreated')
      expect(vm.compositeRoutes).toHaveLength(1)

      vm.editCompositeRoute(routeLow)
      expect(vm.compositeRouteEditingId).toBe(2)
      expect(vm.compositeRouteForm).toMatchObject({
        public_model: 'gpt-5',
        match_type: 'prefix',
        target_platform: 'kimi',
        upstream_model: '',
        endpoint: 'responses',
        priority: 200,
        enabled: false,
        notes: 'note'
      })
      updateCompositeRoute.mockResolvedValueOnce({ ...routeLow, public_model: 'gpt-5-renamed' })
      listCompositeRoutes.mockResolvedValueOnce([routeLow])
      vm.compositeRouteForm.public_model = 'gpt-5-renamed'
      await vm.saveCompositeRoute()
      expect(updateCompositeRoute).toHaveBeenCalledWith(50, 2, expect.objectContaining({ public_model: 'gpt-5-renamed' }))
      expect(showSuccess).toHaveBeenCalledWith('admin.groups.compositeRoutes.routeUpdated')

      vm.editCompositeRoute(routeLow)
      vm.resetCompositeRouteForm()
      expect(vm.compositeRouteEditingId).toBeNull()
      expect(vm.compositeRouteForm.public_model).toBe('')
      expect(vm.compositeRouteForm.priority).toBe(100)

      vm.compositeRouteForm.public_model = 'bad'
      createCompositeRoute.mockRejectedValueOnce({ response: { data: { detail: 'detail failure' } } })
      await vm.saveCompositeRoute()
      expect(showError).toHaveBeenLastCalledWith('detail failure')
      createCompositeRoute.mockRejectedValueOnce({ response: { data: { message: 'message failure' } } })
      await vm.saveCompositeRoute()
      expect(showError).toHaveBeenLastCalledWith('message failure')
      createCompositeRoute.mockRejectedValueOnce(new Error('plain'))
      await vm.saveCompositeRoute()
      expect(showError).toHaveBeenLastCalledWith('admin.groups.compositeRoutes.failedToSave')

      listCompositeRoutes.mockRejectedValueOnce({ response: { data: { detail: 'load detail' } } })
      await vm.loadCompositeRoutes()
      expect(showError).toHaveBeenLastCalledWith('load detail')
      listCompositeRoutes.mockRejectedValueOnce({ response: { data: { message: 'load message' } } })
      await vm.loadCompositeRoutes()
      expect(showError).toHaveBeenLastCalledWith('load message')
      listCompositeRoutes.mockRejectedValueOnce(new Error('load plain'))
      await vm.loadCompositeRoutes()
      expect(showError).toHaveBeenLastCalledWith('admin.groups.compositeRoutes.failedToLoad')

      vm.compositePreviewModel = ''
      await vm.previewCompositeRoute()
      expect(previewCompositeRoute).not.toHaveBeenCalled()
      vm.compositePreviewModel = ' gpt-5 '
      vm.compositePreviewEndpoint = 'responses'
      previewCompositeRoute.mockResolvedValueOnce({
        matched: true,
        source: 'route',
        candidate_platforms: ['kimi', 'openai'],
        target_platform: 'kimi',
        upstream_model: 'upstream',
        public_model: 'gpt-5',
        reason: ''
      })
      await vm.previewCompositeRoute()
      expect(previewCompositeRoute).toHaveBeenCalledWith(50, { model: 'gpt-5', endpoint: 'responses' })
      await nextTick()
      expect(wrapper.text()).toContain('admin.groups.compositeRoutes.matched')
      expect(wrapper.text()).toContain('admin.groups.platforms.kimi')
      previewCompositeRoute.mockResolvedValueOnce({
        matched: true,
        source: 'account_model',
        candidate_platforms: [],
        target_platform: 'openai',
        upstream_model: '',
        public_model: 'fallback-model',
        reason: ''
      })
      await vm.previewCompositeRoute()
      await nextTick()
      expect(wrapper.text()).toContain('admin.groups.compositeRoutes.targetPlatform')
      previewCompositeRoute.mockResolvedValueOnce({
        matched: false,
        source: 'detector',
        candidate_platforms: [],
        target_platform: '',
        upstream_model: '',
        public_model: '',
        reason: 'no route'
      })
      await vm.previewCompositeRoute()
      await nextTick()
      expect(wrapper.text()).toContain('admin.groups.compositeRoutes.notMatched')
      expect(wrapper.text()).toContain('no route')
      previewCompositeRoute.mockRejectedValueOnce({ response: { data: { detail: 'preview detail' } } })
      await vm.previewCompositeRoute()
      expect(showError).toHaveBeenLastCalledWith('preview detail')
      previewCompositeRoute.mockRejectedValueOnce({ response: { data: { message: 'preview message' } } })
      await vm.previewCompositeRoute()
      expect(showError).toHaveBeenLastCalledWith('preview message')
      previewCompositeRoute.mockRejectedValueOnce(new Error('preview plain'))
      await vm.previewCompositeRoute()
      expect(showError).toHaveBeenLastCalledWith('admin.groups.compositeRoutes.failedToPreview')

      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
      try {
        await vm.deleteCompositeRoute(routeLow)
        expect(deleteCompositeRoute).not.toHaveBeenCalled()
        confirm.mockReturnValue(true)
        vm.editCompositeRoute(routeLow)
        deleteCompositeRoute.mockResolvedValueOnce({ message: 'ok' })
        listCompositeRoutes.mockResolvedValueOnce([])
        await vm.deleteCompositeRoute(routeLow)
        expect(deleteCompositeRoute).toHaveBeenCalledWith(50, 2)
        expect(vm.compositeRouteEditingId).toBeNull()
        expect(showSuccess).toHaveBeenCalledWith('admin.groups.compositeRoutes.routeDeleted')
        deleteCompositeRoute.mockRejectedValueOnce({ response: { data: { detail: 'delete detail' } } })
        await vm.deleteCompositeRoute(routeLow)
        expect(showError).toHaveBeenLastCalledWith('delete detail')
        deleteCompositeRoute.mockRejectedValueOnce({ response: { data: { message: 'delete message' } } })
        await vm.deleteCompositeRoute(routeLow)
        expect(showError).toHaveBeenLastCalledWith('delete message')
        deleteCompositeRoute.mockRejectedValueOnce(new Error('delete plain'))
        await vm.deleteCompositeRoute(routeLow)
        expect(showError).toHaveBeenLastCalledWith('admin.groups.compositeRoutes.failedToDelete')
      } finally {
        confirm.mockRestore()
      }

      vm.closeCompositeRoutesModal()
      expect(vm.showCompositeRoutesModal).toBe(false)
      expect(vm.compositeRoutesGroup).toBeNull()
      expect(vm.compositeRoutes).toEqual([])
      expect(vm.compositePreviewDecision).toBeNull()
      expect(vm.compositeRouteForm.public_model).toBe('')
      await vm.loadCompositeRoutes()
      await vm.deleteCompositeRoute(routeLow)
      await vm.saveCompositeRoute()
      await vm.previewCompositeRoute()
    } finally {
      wrapper.unmount()
    }
  })

  it('covers query helpers, live capability cache, formatters, and validation guards', async () => {
    const wrapper = mountView()
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      expect(vm.formatCost(1200)).toBe('1200')
      expect(vm.formatCost(123.456)).toBe('123.5')
      expect(vm.formatCost(12.3)).toBe('12.30')
      expect(vm.formatUsd(null)).toBe('$0.00')
      expect(vm.formatUsd(1200)).toBe('$1200')
      expect(vm.getQuotaUsageClass(0, 0)).toBe('font-medium surface-muted')
      expect(vm.getQuotaUsageClass(10, 5)).toContain('text-red-600')
      expect(vm.getQuotaUsageClass(8, 10)).toContain('text-amber-600')
      expect(vm.getQuotaUsageClass(2, 10)).toBe('font-medium surface-muted')
      expect(vm.quotaResetStatusLabel({
        ...sourceGroup,
        quota_reset_source_account_id: 7
      })).toBe('admin.groups.subscription.quotaFollowReset.status.waiting')
      expect(vm.quotaResetStatusLabel({
        ...sourceGroup,
        quota_reset_source_account_name: 'Source',
        quota_reset_source_status: 'running'
      })).toBe('admin.groups.subscription.quotaFollowReset.status.running')
      expect(vm.deleteConfirmMessage).toBe('')
      vm.deletingGroup = { ...sourceGroup, subscription_type: 'subscription' }
      expect(vm.deleteConfirmMessage).toBe('admin.groups.deleteConfirmSubscription')
      vm.deletingGroup = sourceGroup
      expect(vm.deleteConfirmMessage).toBe('admin.groups.deleteConfirm')
      vm.deletingGroup = null

      const mediaForm = {
        platform: 'gemini',
        subscription_type: 'subscription',
        allow_image_generation: true,
        allow_batch_image_generation: true,
        image_count_billing: true,
        batch_image_discount_multiplier: 0.9,
        batch_image_hold_multiplier: 0.8
      }
      vm.resetDisabledBatchImagePricing(mediaForm)
      expect(mediaForm.allow_batch_image_generation).toBe(false)
      expect(mediaForm.batch_image_discount_multiplier).toBe(0.5)
      expect(mediaForm.batch_image_hold_multiplier).toBe(0.6)
      expect(mediaForm.image_count_billing).toBe(false)
      const openAIForm = { ...mediaForm, platform: 'openai', subscription_type: 'standard', allow_batch_image_generation: true, image_count_billing: true, batch_image_discount_multiplier: 0.9, batch_image_hold_multiplier: 0.8 }
      vm.resetDisabledBatchImagePricing(openAIForm)
      expect(openAIForm.allow_batch_image_generation).toBe(false)
      expect(openAIForm.image_count_billing).toBe(true)
      const compositeForm = { ...mediaForm, platform: 'composite', subscription_type: 'standard', allow_image_generation: false, allow_batch_image_generation: true, image_count_billing: true }
      vm.resetDisabledBatchImagePricing(compositeForm)
      expect(compositeForm.image_count_billing).toBe(false)

      getLiveCapability.mockReset()
      vm.liveCapability = null
      getLiveCapability.mockResolvedValueOnce({ supported: true })
      expect(await vm.loadLiveCapability()).toEqual({ supported: true })
      expect(await vm.loadLiveCapability()).toEqual({ supported: true })
      vm.liveCapability = null
      getLiveCapability.mockRejectedValueOnce(new Error('offline'))
      expect(await vm.loadLiveCapability()).toEqual({ supported: false })
      vm.liveCapability = { supported: true }
      vm.createForm.allow_live = false
      await vm.toggleLive('create')
      expect(vm.createForm.allow_live).toBe(true)
      await vm.toggleLive('create')
      expect(vm.createForm.allow_live).toBe(false)

      const validator = { validate: () => false, resetValidation: () => undefined }
      vm.createForm.name = 'Valid group'
      vm.createForm.platform = 'openai'
      vm.createLongContextRef = validator
      await vm.handleCreateGroup()
      expect(createGroup).not.toHaveBeenCalled()
      vm.createLongContextRef = null
      vm.createModelBillingRatePolicyRef = validator
      await vm.handleCreateGroup()
      expect(createGroup).not.toHaveBeenCalled()
      vm.createModelBillingRatePolicyRef = null
      vm.createBillingRatePolicyRef = validator
      await vm.handleCreateGroup()
      expect(createGroup).not.toHaveBeenCalled()
      vm.createBillingRatePolicyRef = null
      vm.createReasoningEffortPolicyRef = validator
      await vm.handleCreateGroup()
      expect(createGroup).not.toHaveBeenCalled()
      vm.createReasoningEffortPolicyRef = null
      vm.createForm.profit_control_enabled = true
      vm.createForm.profit_min_margin_percent = 200
      showError.mockClear()
      await vm.handleCreateGroup()
      expect(showError).toHaveBeenCalledWith(expect.stringContaining('admin.groups.profitControl'))
      expect(createGroup).not.toHaveBeenCalled()
      vm.createForm.profit_control_enabled = false

      vm.editingGroup = sourceGroup
      vm.editForm.name = 'Valid edit'
      vm.editForm.platform = 'openai'
      vm.editLongContextRef = validator
      await vm.handleUpdateGroup()
      expect(updateGroup).not.toHaveBeenCalled()
      vm.editLongContextRef = null
      vm.editModelBillingRatePolicyRef = validator
      await vm.handleUpdateGroup()
      expect(updateGroup).not.toHaveBeenCalled()
      vm.editModelBillingRatePolicyRef = null
      vm.editBillingRatePolicyRef = validator
      await vm.handleUpdateGroup()
      expect(updateGroup).not.toHaveBeenCalled()
      vm.editBillingRatePolicyRef = null
      vm.editReasoningEffortPolicyRef = validator
      await vm.handleUpdateGroup()
      expect(updateGroup).not.toHaveBeenCalled()
      vm.editReasoningEffortPolicyRef = null
      vm.editForm.profit_control_enabled = true
      vm.editForm.profit_min_margin_percent = 200
      showError.mockClear()
      await vm.handleUpdateGroup()
      expect(showError).toHaveBeenCalledWith(expect.stringContaining('admin.groups.profitControl'))
      expect(updateGroup).not.toHaveBeenCalled()
      vm.editForm.profit_control_enabled = false
      vm.editForm.name = '   '
      showError.mockClear()
      await vm.handleUpdateGroup()
      expect(showError).toHaveBeenLastCalledWith('admin.groups.nameRequired')
      vm.editForm.name = 'Valid edit'
      vm.editModelAllowlistState.enabled = true
      vm.editModelAllowlistState.items = []
      showError.mockClear()
      await vm.handleUpdateGroup()
      expect(showError).toHaveBeenLastCalledWith('admin.groups.modelAllowlist.emptySelectionError')
      vm.editModelAllowlistState.enabled = false
      vm.editForm.platform = 'openai'
      vm.editCodexManifestConfig.enabled = true
      vm.editCodexManifestConfig.account_ids = []
      showError.mockClear()
      await vm.handleUpdateGroup()
      expect(showError).toHaveBeenLastCalledWith('admin.groups.codexModelsManifest.selectAtLeastOne')
      vm.editCodexManifestConfig.enabled = false
      vm.editingGroup = null
      await vm.handleUpdateGroup()
      expect(updateGroup).not.toHaveBeenCalled()

      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      listGroups.mockResolvedValue({ items: [sourceGroup], total: 1, page: 1, page_size: 20, pages: 1 })
      await vm.handlePageChange(2)
      expect(listGroups.mock.calls.at(-1)?.[0]).toBe(2)
      await vm.handlePageSizeChange(10)
      expect(listGroups.mock.calls.at(-1)?.[0]).toBe(1)
      expect(listGroups.mock.calls.at(-1)?.[1]).toBe(10)
      await vm.handleSort('name', 'desc')
      expect(listGroups.mock.calls.at(-1)?.[2]).toMatchObject({ sort_by: 'name', sort_order: 'desc' })
      vm.handleSearch()
      await vi.advanceTimersByTimeAsync(300)
      await flushPromises()
      expect(listGroups.mock.calls.at(-1)?.[0]).toBe(1)

      showError.mockClear()
      listGroups.mockRejectedValueOnce({ name: 'AbortError' })
      await vm.loadGroups()
      expect(showError).not.toHaveBeenCalled()
      listGroups.mockRejectedValueOnce(new Error('offline'))
      await vm.loadGroups()
      expect(showError).toHaveBeenCalledWith('admin.groups.failedToLoad')
      listGroups.mockResolvedValue({ items: [], total: 0, pages: 0 })
      vm.filters.is_exclusive = 'true'
      authState.isSimpleMode = false
      await vm.loadGroups()
      expect(listGroups.mock.calls.at(-1)?.[2]).toMatchObject({ is_exclusive: true })
      authState.isSimpleMode = true
      await vm.loadGroups()
      expect(listGroups.mock.calls.at(-1)?.[2].is_exclusive).toBeUndefined()
    } finally {
      wrapper.unmount()
    }
  })

  it('covers routing rules, account search, allowlist entries, and scope toggles', async () => {
    const wrapper = mountView()
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      vm.createForm.supported_model_scopes = ['claude']
      vm.toggleCreateScope('claude')
      expect(vm.createForm.supported_model_scopes).toEqual([])
      vm.toggleCreateScope('gemini_text')
      expect(vm.createForm.supported_model_scopes).toEqual(['gemini_text'])
      vm.editForm.supported_model_scopes = []
      vm.toggleEditScope('claude')
      expect(vm.editForm.supported_model_scopes).toEqual(['claude'])
      vm.toggleEditScope('claude')
      expect(vm.editForm.supported_model_scopes).toEqual([])

      vm.createModelRoutingRules = []
      vm.addCreateRoutingRule()
      const rule = vm.createModelRoutingRules[0]
      expect(rule).toEqual({ pattern: '', accounts: [] })
      vm.selectAccount(null, { id: 1, name: 'Ignored' })
      vm.removeSelectedAccount(null, 1)
      vm.removeCreateRoutingRule(rule)
      expect(vm.createModelRoutingRules).toEqual([])
      vm.removeCreateRoutingRule(rule)
      vm.addEditRoutingRule()
      const editRule = vm.editModelRoutingRules[0]
      vm.removeEditRoutingRule(editRule)
      vm.removeEditRoutingRule(editRule)
      expect(vm.editModelRoutingRules).toEqual([])

      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      listAccounts.mockResolvedValue({ items: [{ id: 4, name: 'Available' }], total: 1 })
      const searchRule = { pattern: 'gpt-*', accounts: [] as Array<{ id: number; name: string }> }
      vm.createModelRoutingRules = [searchRule]
      vm.searchAccountsByRule(searchRule, false)
      await vi.advanceTimersByTimeAsync(350)
      await flushPromises()
      expect(listAccounts).toHaveBeenCalledWith(1, 20, { search: '', platform: 'anthropic' }, expect.any(Object))
      const results = Object.values(vm.accountSearchResults)
      expect(results).toContainEqual([{ id: 4, name: 'Available' }])
      vm.onAccountSearchFocus(searchRule, false)
      expect(Object.values(vm.showAccountDropdown)).toContain(true)
      vm.selectAccount(searchRule, { id: 4, name: 'Available' })
      vm.selectAccount(searchRule, { id: 4, name: 'Available' })
      expect(searchRule.accounts).toEqual([{ id: 4, name: 'Available' }])
      vm.removeSelectedAccount(searchRule, 4)
      expect(searchRule.accounts).toEqual([])
      listAccounts.mockRejectedValueOnce(new Error('offline'))
      vm.searchAccounts('failing')
      await vi.advanceTimersByTimeAsync(350)
      await flushPromises()
      expect(vm.accountSearchResults.failing).toEqual([])
      vm.removeCreateRoutingRule(searchRule)
      expect(vm.createModelRoutingRules).toEqual([])

      vm.createAllowlistCustomEntry = ''
      vm.submitCreateAllowlistCustomEntry()
      expect(vm.createAllowlistCustomErrorKey).toContain('admin.groups.modelAllowlist.errors.')
      vm.createAllowlistCustomEntry = 'custom/create-model'
      vm.submitCreateAllowlistCustomEntry()
      expect(vm.createAllowlistCustomEntry).toBe('')
      expect(vm.createAllowlistCustomErrorKey).toBeNull()
      vm.editAllowlistCustomEntry = ''
      vm.submitEditAllowlistCustomEntry()
      expect(vm.editAllowlistCustomErrorKey).toContain('admin.groups.modelAllowlist.errors.')
      vm.editAllowlistCustomEntry = 'custom/edit-model'
      vm.submitEditAllowlistCustomEntry()
      expect(vm.editAllowlistCustomEntry).toBe('')
      expect(vm.editAllowlistCustomErrorKey).toBeNull()
      vm.moveCreateModelAllowlistItem(0, 1)
      vm.moveEditModelAllowlistItem(0, 1)
    } finally {
      wrapper.unmount()
    }
  })

  it('dispatches group row actions and keeps rate and RPM dialogs scoped to the group', async () => {
    const wrapper = mountView()
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      vm.handleGroupRowAction(sourceGroup, 'rate-multipliers')
      expect(vm.showRateMultipliersModal).toBe(true)
      expect(vm.rateMultipliersGroup).toMatchObject({ id: 42, name: 'Primary' })
      vm.handleGroupRowAction(sourceGroup, 'rpm-overrides')
      expect(vm.showRPMOverridesModal).toBe(true)
      expect(vm.rpmOverridesGroup).toMatchObject({ id: 42, name: 'Primary' })
      vm.handleGroupRowAction(sourceGroup, 'delete')
      expect(vm.showDeleteDialog).toBe(true)
      expect(vm.deletingGroup).toMatchObject({ id: 42, name: 'Primary' })
      vm.handleGroupRowAction(sourceGroup, 'unknown')
    } finally {
      wrapper.unmount()
    }
  })

  it('covers group pricing helpers, guards, and composite platform fallback', async () => {
    const wrapper = mountView()
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      expect(vm.groupPricingFromAPI(undefined)).toEqual([])

      const parsed = vm.groupPricingFromAPI([{
        platform: '',
        models: undefined,
        billing_mode: '',
        input_price: 1e-6,
        output_price: null,
        cache_write_price: null,
        cache_read_price: null,
        image_input_price: null,
        image_output_price: null,
        per_request_price: null,
        reasoning_effort_multipliers: { high: 1.5 },
        intervals: undefined
      }])
      expect(parsed[0]).toMatchObject({
        platform: '',
        models: [],
        billing_mode: 'token',
        input_price: 1,
        reasoning_effort_multipliers: { high: 1.5 }
      })
      expect(vm.groupPricingFromAPI([{
        platform: 'openai',
        models: ['m'],
        input_price: null,
        output_price: null,
        cache_write_price: null,
        cache_read_price: null,
        image_input_price: null,
        image_output_price: null,
        per_request_price: null,
        reasoning_effort_multipliers: null,
        intervals: []
      }])[0].reasoning_effort_multipliers).toBeNull()

      const converted = vm.groupPricingToAPI([
        { ...parsed[0], platform: '', models: ['m1'], input_price: 1 },
        { ...parsed[0], platform: 'openai', models: ['m2'], input_price: 2, billing_mode: 'per_request', intervals: [] },
        { ...parsed[0], models: [], input_price: 3 }
      ], 'composite')
      expect(converted).toHaveLength(2)
      expect(converted[0].platform).toBe('composite')
      expect(converted[0].intervals).toEqual([])
      expect(converted[1].platform).toBe('openai')
      expect(vm.groupPricingToAPI([
        { ...parsed[0], platform: 'openai', models: ['m3'], input_price: 1 }
      ], 'anthropic')[0].platform).toBe('anthropic')

      const emptyForm = {
        platform: 'openai',
        model_pricing: [] as any[],
        billing_rate_policy: { platform_multipliers: {}, model_multipliers: [] }
      }
      vm.removeGroupPricing(emptyForm, 5)
      expect(emptyForm.model_pricing).toEqual([])

      const pricingForm = {
        platform: 'openai',
        model_pricing: [{ ...parsed[0], platform: 'openai', models: ['keep', 'drop'] }],
        billing_rate_policy: {
          platform_multipliers: {},
          model_multipliers: [
            { platform: 'openai', model: 'keep', multiplier: 1.5 },
            { platform: 'openai', model: 'drop', multiplier: 2 }
          ]
        }
      }
      const nextEntry = { ...pricingForm.model_pricing[0], models: ['KEEP'] }
      vm.updateGroupPricing(pricingForm, 0, nextEntry)
      expect(pricingForm.model_pricing[0]).toBe(nextEntry)
      expect(pricingForm.billing_rate_policy.model_multipliers).toEqual([
        { platform: 'openai', model: 'keep', multiplier: 1.5 }
      ])

      const missingIndexForm = {
        platform: 'openai',
        model_pricing: [] as any[],
        billing_rate_policy: { platform_multipliers: {}, model_multipliers: [] }
      }
      vm.updateGroupPricing(missingIndexForm, 0, nextEntry)
      expect(missingIndexForm.model_pricing[0]).toBe(nextEntry)
    } finally {
      wrapper.unmount()
    }
  })

  it('renders eligible fallback, copy-account, and routing options for anthropic groups', async () => {
    const anthropicPrimary = {
      ...sourceGroup,
      id: 100,
      name: 'Anthropic Primary',
      platform: 'anthropic' as const,
      account_count: 2,
      claude_code_only: false,
      status: 'active' as const,
      subscription_type: 'standard' as const,
      fallback_group_id_on_invalid_request: null
    }
    const anthropicChild = {
      ...sourceGroup,
      id: 101,
      name: 'Anthropic Child',
      platform: 'anthropic' as const,
      account_count: 1,
      claude_code_only: true,
      status: 'active' as const,
      subscription_type: 'standard' as const,
      fallback_group_id_on_invalid_request: null
    }
    const anthropicInactive = {
      ...sourceGroup,
      id: 102,
      name: 'Anthropic Inactive',
      platform: 'anthropic' as const,
      account_count: 1,
      claude_code_only: false,
      status: 'inactive' as const,
      subscription_type: 'standard' as const,
      fallback_group_id_on_invalid_request: null
    }
    const anthropicSubscription = {
      ...sourceGroup,
      id: 103,
      name: 'Anthropic Subscription',
      platform: 'anthropic' as const,
      account_count: 1,
      claude_code_only: false,
      status: 'active' as const,
      subscription_type: 'subscription' as const,
      fallback_group_id_on_invalid_request: null
    }
    const anthropicFallbackUsed = {
      ...sourceGroup,
      id: 104,
      name: 'Anthropic Fallback Used',
      platform: 'anthropic' as const,
      account_count: 1,
      claude_code_only: false,
      status: 'active' as const,
      subscription_type: 'standard' as const,
      fallback_group_id_on_invalid_request: 9
    }
    const anthropicNoAccounts = {
      ...sourceGroup,
      id: 105,
      name: 'Anthropic Empty',
      platform: 'anthropic' as const,
      account_count: undefined as any,
      claude_code_only: false,
      status: 'active' as const,
      subscription_type: 'standard' as const,
      fallback_group_id_on_invalid_request: null
    }
    const openaiOther = {
      ...sourceGroup,
      id: 106,
      name: 'OpenAI Other',
      platform: 'openai' as const,
      account_count: 1
    }
    listGroups.mockResolvedValue({
      items: [
        anthropicPrimary,
        anthropicChild,
        anthropicInactive,
        anthropicSubscription,
        anthropicFallbackUsed,
        anthropicNoAccounts,
        openaiOther
      ],
      total: 7,
      page: 1,
      page_size: 20,
      pages: 1
    })
    getGroupById.mockResolvedValue(anthropicPrimary)

    const wrapper = mountView()
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      vm.openCreateModal()
      await nextTick()
      vm.createForm.claude_code_only = true
      vm.createForm.model_routing_enabled = true
      vm.createModelRoutingRules = [{
        pattern: 'claude-*',
        accounts: [{ id: 1, name: 'Primary account' }]
      }]
      await nextTick()

      expect(wrapper.find('#create-group-form').exists()).toBe(true)
      expect(vm.fallbackGroupOptions.map((o: any) => o.value)).toEqual([null, 100, 103, 104, 105])
      expect(vm.invalidRequestFallbackOptions.map((o: any) => o.value)).toEqual([null, 100, 101, 105])
      expect(vm.copyAccountsGroupOptions.map((o: any) => o.value)).toEqual([100, 101, 102, 103, 104])
      expect(wrapper.findAll('.account-search-container').length).toBeGreaterThanOrEqual(1)

      vm.closeCreateModal()
      await vm.handleEdit(anthropicPrimary)
      await flushPromises()
      vm.editForm.claude_code_only = true
      vm.editForm.model_routing_enabled = true
      vm.editModelRoutingRules = [{
        pattern: 'claude-opus-*',
        accounts: [{ id: 1, name: 'Primary account' }]
      }]
      await nextTick()

      expect(wrapper.find('#edit-group-form').exists()).toBe(true)
      expect(vm.fallbackGroupOptionsForEdit.map((o: any) => o.value)).toEqual([null, 103, 104, 105])
      expect(vm.invalidRequestFallbackOptionsForEdit.map((o: any) => o.value)).toEqual([null, 101, 105])
      expect(vm.copyAccountsGroupOptionsForEdit.map((o: any) => o.value)).toEqual([101, 102, 103, 104])
      expect(wrapper.findAll('.account-search-container').length).toBeGreaterThanOrEqual(1)
    } finally {
      wrapper.unmount()
    }
  })

  it('adds and removes create and edit exact-model dispatch mappings in the rendered forms', async () => {
    const wrapper = mountView()
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      vm.openCreateModal()
      await nextTick()
      vm.createForm.platform = 'openai'
      vm.createForm.allow_messages_dispatch = true
      await nextTick()
      expect(vm.createForm.exact_model_mappings).toEqual([])
      const addCreate = wrapper.findAll('button').find(button =>
        button.text().includes('admin.groups.openaiMessages.addExactMapping')
      )
      expect(addCreate).toBeDefined()
      await addCreate!.trigger('click')
      expect(vm.createForm.exact_model_mappings).toEqual([{ claude_model: '', target_model: '' }])
      const removeCreate = wrapper.findAll('button').find(button =>
        button.attributes('title') === 'admin.groups.openaiMessages.removeExactMapping'
      )
      expect(removeCreate).toBeDefined()
      await removeCreate!.trigger('click')
      expect(vm.createForm.exact_model_mappings).toEqual([])
      vm.removeCreateMessagesDispatchMapping({ claude_model: '', target_model: '' })

      vm.closeCreateModal()
      await vm.handleEdit(sourceGroup)
      await flushPromises()
      vm.editForm.allow_messages_dispatch = true
      await nextTick()
      expect(vm.editForm.exact_model_mappings).toEqual([])
      const addEdit = wrapper.findAll('button').find(button =>
        button.text().includes('admin.groups.openaiMessages.addExactMapping')
      )
      expect(addEdit).toBeDefined()
      await addEdit!.trigger('click')
      expect(vm.editForm.exact_model_mappings).toEqual([{ claude_model: '', target_model: '' }])
      const removeEdit = wrapper.findAll('button').find(button =>
        button.attributes('title') === 'admin.groups.openaiMessages.removeExactMapping'
      )
      expect(removeEdit).toBeDefined()
      await removeEdit!.trigger('click')
      expect(vm.editForm.exact_model_mappings).toEqual([])
      vm.removeEditMessagesDispatchMapping({ claude_model: '', target_model: '' })
    } finally {
      wrapper.unmount()
    }
  })

  it('closes account-search and column dropdowns on outside clicks while preserving inside clicks', async () => {
    const wrapper = mountView()
    const vm = wrapper.vm as any
    const insideSearch = document.createElement('div')
    insideSearch.className = 'account-search-container'
    document.body.appendChild(insideSearch)
    try {
      await flushPromises()
      const columnButton = wrapper.findAll('button').find(button =>
        button.attributes('title') === 'admin.groups.columnSettings'
      )
      expect(columnButton).toBeDefined()
      await columnButton!.trigger('click')
      expect(vm.showColumnDropdown).toBe(true)

      vm.showAccountDropdown = { rule: true }
      insideSearch.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await nextTick()
      expect(vm.showAccountDropdown).toEqual({ rule: true })
      expect(vm.showColumnDropdown).toBe(false)

      await columnButton!.trigger('click')
      expect(vm.showColumnDropdown).toBe(true)
      vm.showAccountDropdown = { rule: true }
      vm.handleClickOutside({
        target: columnButton!.element.parentElement!
      } as unknown as MouseEvent)
      await nextTick()
      expect(vm.showAccountDropdown).toEqual({ rule: false })
      expect(vm.showColumnDropdown).toBe(true)
    } finally {
      insideSearch.remove()
      wrapper.unmount()
    }
  })

  it('opens edit with safe defaults for legacy groups and resolves manifest account names', async () => {
    const legacy = {
      ...sourceGroup,
      id: 70,
      name: 'Legacy group',
      platform: 'anthropic' as const,
      description: undefined as any,
      i18n: undefined as any,
      subscription_type: undefined as any,
      model_pricing: undefined as any,
      billing_rate_policy: undefined as any,
      allow_image_generation: undefined as any,
      allow_batch_image_generation: undefined as any,
      image_count_billing: undefined as any,
      image_rate_independent: undefined as any,
      image_rate_multiplier: undefined as any,
      batch_image_discount_multiplier: undefined as any,
      batch_image_hold_multiplier: undefined as any,
      video_rate_independent: undefined as any,
      video_rate_multiplier: undefined as any,
      video_model_prices: undefined as any,
      web_search_price_per_call: undefined as any,
      search_price_per_1k: undefined as any,
      audio_realtime_price_per_min: undefined as any,
      audio_tts_price_per_million_chars: undefined as any,
      audio_stt_price_per_hour: undefined as any,
      peak_rate_enabled: undefined as any,
      peak_start: undefined as any,
      peak_end: undefined as any,
      peak_rate_multiplier: undefined as any,
      profit_control_enabled: undefined as any,
      profit_min_margin: undefined as any,
      profit_safety_buffer: undefined as any,
      claude_code_only: undefined as any,
      fallback_group_id: undefined as any,
      fallback_group_id_on_invalid_request: undefined as any,
      allow_live: undefined as any,
      require_oauth_only: undefined as any,
      require_privacy_set: undefined as any,
      model_routing_enabled: undefined as any,
      supported_model_scopes: undefined as any,
      mcp_xml_inject: undefined as any,
      rpm_limit: undefined as any,
      max_reasoning_effort: undefined as any,
      max_reasoning_effort_over_limit: undefined as any,
      reasoning_effort_mappings: undefined as any,
      long_context_pricing_enabled: undefined as any,
      force_openai_fast: undefined as any,
      force_openai_ultrafast: undefined as any,
      free_openai_fast: undefined as any,
      quota_reset_source_account_id: undefined as any,
      quota_reset_include_monthly: undefined as any,
      codex_models_manifest_config: { account_ids: [17, 18] } as any,
      messages_dispatch_model_config: undefined,
      allow_messages_dispatch: undefined as any,
      model_routing: null,
      model_allowlist: undefined,
      status: 'active' as const
    }
    getGroupById.mockResolvedValueOnce(legacy)
    getAccountById.mockImplementation(async (id: number) => {
      if (id === 17) return { id: 17, name: 'Agent 17' } as any
      throw new Error('missing')
    })

    const wrapper = mountView()
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      await vm.handleEdit(legacy)
      await flushPromises()
      expect(vm.editForm.subscription_type).toBe('standard')
      expect(vm.editForm.allow_image_generation).toBe(false)
      expect(vm.editForm.allow_batch_image_generation).toBe(false)
      expect(vm.editForm.image_count_billing).toBe(false)
      expect(vm.editForm.image_rate_independent).toBe(false)
      expect(vm.editForm.image_rate_multiplier).toBe(1)
      expect(vm.editForm.batch_image_discount_multiplier).toBe(0.5)
      expect(vm.editForm.batch_image_hold_multiplier).toBe(0.6)
      expect(vm.editForm.video_rate_independent).toBe(false)
      expect(vm.editForm.video_rate_multiplier).toBe(1)
      expect(vm.editForm.peak_rate_enabled).toBe(false)
      expect(vm.editForm.peak_start).toBe('')
      expect(vm.editForm.peak_end).toBe('')
      expect(vm.editForm.peak_rate_multiplier).toBe(1)
      expect(vm.editForm.profit_control_enabled).toBe(false)
      expect(vm.editForm.profit_min_margin_percent).toBe(0)
      expect(vm.editForm.profit_safety_buffer_percent).toBe(0)
      expect(vm.editForm.supported_model_scopes).toEqual(['claude', 'gemini_text', 'gemini_image'])
      expect(vm.editForm.mcp_xml_inject).toBe(true)
      expect(vm.editForm.rpm_limit).toBe(0)
      expect(vm.editCodexManifestConfig).toEqual({
        enabled: false,
        account_ids: [17, 18],
        fallback_to_scheduler: false
      })
      expect(vm.editCodexManifestAccountNames).toEqual({ 17: 'Agent 17' })
      expect(vm.showEditModal).toBe(true)

      vm.closeEditModal()
      let resolveLate!: (value: any) => void
      const stale = {
        ...legacy,
        id: 71,
        codex_models_manifest_config: { account_ids: [19] }
      }
      getGroupById.mockResolvedValueOnce(stale)
      getAccountById.mockImplementationOnce(() => new Promise(resolve => { resolveLate = resolve }))
      const editPromise = vm.handleEdit(stale)
      await flushPromises()
      vm.closeEditModal()
      resolveLate({ id: 19, name: 'Late account' })
      await editPromise
      await flushPromises()
      expect(vm.editCodexManifestAccountNames).toEqual({})
      expect(vm.showEditModal).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('keeps an invalid saved quota reset source visible while no bound account matches', async () => {
    listAccounts.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 100, pages: 0 })
    const group = {
      ...sourceGroup,
      id: 71,
      name: 'Follow reset',
      platform: 'openai' as const,
      subscription_type: 'subscription' as const,
      quota_reset_source_account_id: 501,
      quota_reset_source_account_name: undefined as any,
      quota_reset_source_status: 'waiting' as const
    }
    getGroupById.mockResolvedValueOnce(group)

    const wrapper = mountView()
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      await vm.handleEdit(group)
      await flushPromises()
      expect(vm.editForm.quota_reset_source_account_id).toBe(501)
      const option = vm.editQuotaResetSourceOptions.find((item: any) => item.value === 501)
      expect(option?.label).toBe('admin.groups.subscription.quotaFollowReset.invalidSourceOption')
    } finally {
      wrapper.unmount()
    }
  })
})
