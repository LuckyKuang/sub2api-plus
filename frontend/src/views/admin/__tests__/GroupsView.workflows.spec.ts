import { defineComponent, nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'

import type { AdminGroup } from '@/types'
import GroupsView from '@/views/admin/GroupsView.vue'
import { adminAPI } from '@/api/admin'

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
        LongContextPolicyFields: true,
        VueDraggable: true
      }
    }
  })
}

describe('GroupsView workflow coverage: composite routes and helpers', () => {
  beforeEach(() => {
    authState.isSimpleMode = false
    localStorage.clear()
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
    expectConsoleDiagnostic('error', 'Error saving composite route:', { count: 3 })
    expectConsoleDiagnostic('error', 'Error loading composite routes:', { count: 3 })
    expectConsoleDiagnostic('error', 'Error previewing composite route:', { count: 3 })
    expectConsoleDiagnostic('error', 'Error deleting composite route:', { count: 3 })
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
    expectConsoleDiagnostic('error', 'Error loading groups:')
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

const InteractiveSelectStub = defineComponent({
  name: 'InteractiveSelectStub',
  inheritAttrs: false,
  props: {
    modelValue: { type: [String, Number, Boolean, null], default: '' },
    options: { type: Array, default: () => [] },
    disabled: { type: Boolean, default: false }
  },
  emits: ['update:modelValue', 'change'],
  template: `
    <select
      v-bind="$attrs"
      :disabled="disabled"
      :value="modelValue ?? ''"
      @change="$emit('update:modelValue', $event.target.value); $emit('change', $event.target.value, null)"
    >
      <option v-for="option in options" :key="String(option.value ?? '')" :value="option.value">
        {{ option.label }}
      </option>
    </select>
  `
})
const AllCellsDataTableStub = defineComponent({
  name: 'DataTable',
  props: {
    data: { type: Array, default: () => [] },
    columns: { type: Array, default: () => [] },
    loading: { type: Boolean, default: false }
  },
  template: `
    <div>
      <div v-for="row in data" :key="row.id" class="group-row">
        <slot name="cell-name" :row="row" :value="row.name" />
        <slot name="cell-id" :row="row" :value="row.id" />
        <slot name="cell-platform" :row="row" :value="row.platform" />
        <slot name="cell-billing_type" :row="row" :value="row.subscription_type" />
        <slot name="cell-rate_multiplier" :row="row" :value="row.rate_multiplier" />
        <slot name="cell-is_exclusive" :row="row" :value="row.is_exclusive" />
        <slot name="cell-account_count" :row="row" :value="row.account_count" />
        <slot name="cell-capacity" :row="row" :value="row.account_count" />
        <slot name="cell-usage" :row="row" :value="row.account_count" />
        <slot name="cell-status" :row="row" :value="row.status" />
        <slot name="cell-actions" :row="row" />
      </div>
      <slot name="empty" />
    </div>
  `
})

const InteractiveDatePickerStub = defineComponent({
  name: 'DateTimePicker',
  props: { modelValue: { type: String, default: '' } },
  emits: ['update:modelValue'],
  template: `<input type="text" :value="modelValue" @input="$emit('update:modelValue', $event.target.value)" />`
})

const PassthroughStub = defineComponent({
  template: '<div><slot /></div>'
})

function mountInteractiveView() {
  return mount(GroupsView, {
    global: {
      stubs: {
        AppLayout: AppLayoutStub,
        TablePageLayout: TablePageLayoutStub,
        DataTable: AllCellsDataTableStub,
        Pagination: true,
        BaseDialog: BaseDialogStub,
        ConfirmDialog: true,
        EmptyState: true,
        Select: InteractiveSelectStub,
        PlatformIcon: true,
        Icon: true,
        DateTimePicker: InteractiveDatePickerStub,
        GroupCapacityBadge: true,
        GroupRateMultipliersModal: true,
        GroupRPMOverridesModal: true,
        LongContextPolicyFields: true,
        VueDraggable: PassthroughStub
      }
    }
  })
}

function resetGroupMocks() {
  authState.isSimpleMode = false
  localStorage.clear()
  for (const fn of [
    listGroups, duplicateGroup, deleteGroup, updateSortOrder, createGroup, updateGroup,
    getModelAllowlistCandidates, getUsageSummary, getCapacitySummary, getLiveCapability,
    listAccounts, getGroupById, getAccountById, listCompositeRoutes, createCompositeRoute,
    updateCompositeRoute, deleteCompositeRoute, previewCompositeRoute, showSuccess, showError
  ]) fn.mockReset()
  getModelAllowlistCandidates.mockResolvedValue([])
  getUsageSummary.mockResolvedValue([])
  getCapacitySummary.mockResolvedValue([])
  getLiveCapability.mockResolvedValue({ supported: false })
  listAccounts.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 100, pages: 0 })
  getAccountById.mockResolvedValue({ id: 1, name: 'Account 1' })
  listCompositeRoutes.mockResolvedValue([])
  previewCompositeRoute.mockResolvedValue({ matched: false, source: 'detector', candidate_platforms: [], target_platform: '', upstream_model: '', public_model: '' })
  createGroup.mockResolvedValue(sourceGroup)
  updateGroup.mockResolvedValue(sourceGroup)
  duplicateGroup.mockResolvedValue(sourceGroup)
  deleteGroup.mockResolvedValue(undefined)
  updateSortOrder.mockResolvedValue(undefined)
  createCompositeRoute.mockResolvedValue({})
  updateCompositeRoute.mockResolvedValue({})
  deleteCompositeRoute.mockResolvedValue(undefined)
}

async function fillGroupFormControls(scope: ReturnType<typeof mount>, platform: string, preserveSubscription = false) {
  const platformSelect = scope.findAll('select').find(select =>
    Array.from((select.element as HTMLSelectElement).options).some(option => option.value === platform)
  )
  if (platformSelect) {
    await platformSelect.setValue(platform)
    await nextTick()
  }
  const toggled = new WeakSet<Element>()
  const edited = new WeakSet<Element>()
  for (let pass = 0; pass < 4; pass += 1) {
    let changed = false
    for (const box of scope.findAll('input[type="checkbox"]')) {
      if (toggled.has(box.element) || box.attributes('disabled') !== undefined) continue
      toggled.add(box.element)
      const input = box.element as HTMLInputElement
      if (!input.checked) {
        await box.setValue(true)
        changed = true
      }
    }
    for (const button of scope.findAll('button[role="switch"]')) {
      if (toggled.has(button.element) || button.attributes('disabled') !== undefined) continue
      toggled.add(button.element)
      await button.trigger('click')
      changed = true
    }
    for (const control of scope.findAll('input, textarea, select')) {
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
          let nextValue = Number.isFinite(current) ? current + (Number.isFinite(step) ? step : 1) : 1
          if (Number.isFinite(min) && nextValue < min) nextValue = min
          if (Number.isFinite(max) && nextValue > max) nextValue = Number.isFinite(min) ? min : max
          if (nextValue === current) nextValue = current === 0 ? 1 : 0
          await control.setValue(String(Number(nextValue.toFixed(6))))
        } else if (input.type === 'time') {
          edited.add(control.element)
          await control.setValue('12:30')
        } else if (input.type === 'date') {
          edited.add(control.element)
          await control.setValue('2026-02-03')
        } else {
          edited.add(control.element)
          await control.setValue(input.type === 'url' ? 'https://example.test/page' : `updated-${platform}`)
        }
      } else if (tag === 'textarea') {
        edited.add(control.element)
        await control.setValue(`updated-${platform}`)
      } else {
        const select = el as HTMLSelectElement
        if (select === platformSelect?.element || (preserveSubscription && select.value === 'subscription')) continue
        const options = Array.from(select.options).filter(option => !option.disabled)
        if (options.length === 0) continue
        edited.add(control.element)
        const choice = options.find(option => option.value !== select.value) ?? options[0]
        await control.setValue(choice.value)
      }
      changed = true
      await nextTick()
    }
    if (!changed) break
    await flushPromises()
  }
}

describe('GroupsView interactive forms and table cells', () => {
  beforeEach(() => {
    resetGroupMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders subscription limits, reset sources, capacity, and platform badges for every row variant', async () => {
    const platforms = ['anthropic', 'openai', 'antigravity', 'grok', 'kimi', 'zhipu', 'deepseek', 'minimax', 'opencode_go', 'ollama_cloud', 'composite']
    const platformRows = platforms.map((platform, index) => ({
      ...sourceGroup,
      id: 100 + index,
      name: `Platform ${platform}`,
      platform,
      account_count: index % 2,
      active_account_count: index % 2,
      rate_limited_account_count: index === 0 ? 2 : 0,
      is_exclusive: index % 2 === 0,
      status: index === 1 ? 'inactive' : 'active'
    }))
    const subscriptionBase = {
      ...sourceGroup,
      platform: 'openai',
      subscription_type: 'subscription',
      quota_reset_source_account_id: 77
    }
    const subscriptionRows = [
      { ...subscriptionBase, id: 201, name: 'Daily only', daily_limit_usd: 5, quota_reset_source_status: 'invalid' },
      { ...subscriptionBase, id: 202, name: 'Weekly only', weekly_limit_usd: 15 },
      { ...subscriptionBase, id: 203, name: 'Monthly only', monthly_limit_usd: 30 },
      { ...subscriptionBase, id: 204, name: 'Five hour only', five_hour_limit_usd: 2 },
      { ...subscriptionBase, id: 205, name: 'Monthly and five hour', monthly_limit_usd: 30, five_hour_limit_usd: 2 },
      {
        ...subscriptionBase,
        id: 206,
        name: 'All limits',
        daily_limit_usd: 5,
        weekly_limit_usd: 15,
        monthly_limit_usd: 30,
        five_hour_limit_usd: 2,
        quota_reset_source_status: 'active'
      },
      { ...subscriptionBase, id: 207, name: 'No limits', quota_reset_source_account_id: null }
    ]
    const rows = [...platformRows, ...subscriptionRows]
    listGroups.mockResolvedValue({ items: rows, total: rows.length, page: 1, page_size: 20, pages: 1 })
    getGroupById.mockImplementation(async (id: number) => rows.find(row => row.id === id) ?? sourceGroup)
    getUsageSummary.mockResolvedValue([
      { group_id: 206, today_cost: 1.5, yesterday_cost: 2.5, total_cost: 9 },
      { group_id: 207, today_cost: 0, yesterday_cost: 0, total_cost: 0 }
    ])
    getCapacitySummary.mockResolvedValue([
      { group_id: 206, concurrency_used: 1, concurrency_max: 4, sessions_used: 2, sessions_max: 5, rpm_used: 3, rpm_max: 60 }
    ])

    const wrapper = mountInteractiveView()
    try {
      await flushPromises()
      const text = wrapper.text()
      expect(wrapper.findAll('.group-row')).toHaveLength(rows.length)
      expect(text).toContain('Platform grok')
      expect(text).toContain('All limits')
      expect(text).toContain('admin.groups.limitFiveHours')
      expect(text).toContain('admin.groups.subscription.noLimit')
      expect(text).toContain('admin.groups.accountsRateLimited')
      expect(text).toContain('—')
      expect(text).toContain('admin.groups.exclusive')
      expect(text).toContain('admin.groups.public')
    } finally {
      wrapper.unmount()
    }
  }, 30000)

  it('edits create and edit group forms across platform-specific sections without persisting cancelled drafts', async () => {
    listGroups.mockResolvedValue({ items: [sourceGroup], total: 1, page: 1, page_size: 20, pages: 1 })
    getGroupById.mockResolvedValue(sourceGroup)
    createGroup.mockResolvedValue(sourceGroup)
    updateGroup.mockResolvedValue(sourceGroup)
    const wrapper = mountInteractiveView()
    try {
      await flushPromises()
      const createButton = wrapper.findAll('button').find(button => button.text().includes('admin.groups.createGroup'))
      expect(createButton).toBeDefined()
      await createButton!.trigger('click')
      await flushPromises()
      const createForm = wrapper.get('#create-group-form')

      for (const platform of ['anthropic', 'openai', 'gemini', 'grok', 'antigravity', 'composite']) {
        await fillGroupFormControls(wrapper, platform)
        await nextTick()
        await flushPromises()
      }
      const subscriptionSelect = wrapper.findAll('select').find(select =>
        Array.from((select.element as HTMLSelectElement).options).some(option => option.value === 'subscription')
      )
      expect(subscriptionSelect).toBeDefined()
      await subscriptionSelect!.setValue('subscription')
      await nextTick()
      await fillGroupFormControls(wrapper, 'openai', true)
      expect(createForm.text()).toContain('admin.groups.peakRate.enable')
      expect(createForm.text()).toContain('admin.groups.profitControl.enable')

      await wrapper.findAll('button').find(button => button.text().includes('common.cancel'))?.trigger('click')
      expect(showError).not.toHaveBeenCalled()
      expect(createGroup).not.toHaveBeenCalled()

      const editButton = wrapper.findAll('button').find(button => button.text().includes('common.edit'))
      expect(editButton).toBeDefined()
      await editButton!.trigger('click')
      await flushPromises()
      expect(wrapper.find('#edit-group-form').exists()).toBe(true)
      for (const platform of ['openai', 'gemini', 'grok', 'antigravity']) {
        await fillGroupFormControls(wrapper, platform)
        await nextTick()
        await flushPromises()
      }
      await wrapper.findAll('button').find(button => button.text().includes('common.cancel'))?.trigger('click')
      expect(updateGroup).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  }, 30000)
})

describe('GroupsView advanced form and modal interactions', () => {
  beforeEach(() => {
    resetGroupMocks()
    vi.useRealTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('edits allowlists, routing rules, platform scopes, subscriptions, sort order, and composite routes through controls', async () => {
    const anthropicGroup = { ...sourceGroup, id: 40, name: 'Anthropic', platform: 'anthropic' as const }
    const openaiGroup = { ...sourceGroup, id: 41, name: 'OpenAI', platform: 'openai' as const }
    const compositeGroup = { ...sourceGroup, id: 50, name: 'Composite', platform: 'composite' as const }
    const groups = [anthropicGroup, openaiGroup, compositeGroup]
    listGroups.mockResolvedValue({ items: groups, total: groups.length, page: 1, page_size: 20, pages: 1 })
    getGroupById.mockImplementation(async (id: number) => groups.find(group => group.id === id) ?? sourceGroup)
    getModelAllowlistCandidates.mockResolvedValue(['gpt-*', 'gpt-4o', 'claude-*'])
    listAccounts.mockResolvedValue({ items: [{ id: 4, name: 'Account 4' }], total: 1, page: 1, page_size: 20, pages: 1 })
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const route = {
      id: 1,
      group_id: 50,
      public_model: 'gpt-5',
      match_type: 'prefix',
      target_platform: 'kimi',
      upstream_model: 'kimi-upstream',
      endpoint: 'responses',
      priority: 100,
      enabled: true,
      notes: 'route note'
    }
    listCompositeRoutes.mockResolvedValue([route])
    previewCompositeRoute.mockResolvedValue({
      matched: true,
      source: 'route',
      candidate_platforms: [],
      target_platform: 'kimi',
      upstream_model: 'kimi-upstream',
      public_model: 'gpt-5'
    })

    const wrapper = mountInteractiveView()
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      const createButton = wrapper.findAll('button').find(button => button.text().includes('admin.groups.createGroup'))
      await createButton!.trigger('click')
      await flushPromises()
      const createForm = wrapper.get('#create-group-form')

      // Copy accounts select and tag removal.
      const copySelect = createForm.findAll('select').find(select =>
        Array.from((select.element as HTMLSelectElement).options).some(option => option.value === String(anthropicGroup.id))
      )
      if (copySelect) {
        await copySelect.setValue(String(anthropicGroup.id))
        await nextTick()
        const tag = createForm.findAll('span').find(span => span.text().includes('Anthropic') && span.findAll('button').length > 0)
        if (tag) await tag.find('button').trigger('click')
      }

      // Enable model allowlist and exercise select all/invert/move/custom entries.
      const allowlistLabel = createForm.findAll('label').find(label => label.text().includes('admin.groups.modelAllowlist.title'))
      if (allowlistLabel) {
        const toggle = allowlistLabel.element.closest('div')?.parentElement?.querySelector<HTMLButtonElement>('button[role="switch"]')
        toggle?.click()
        await nextTick()
        await flushPromises()
      }
      const selectAll = createForm.findAll('button').find(button => button.text().includes('admin.groups.modelAllowlist.selectAll'))
      if (selectAll) await selectAll.trigger('click')
      const invert = createForm.findAll('button').find(button => button.text().includes('admin.groups.modelAllowlist.invertSelection'))
      if (invert) await invert.trigger('click')
      await nextTick()
      const allowlistItems = createForm.findAll('span').filter(span => span.text().includes('gpt-*'))
      for (const item of allowlistItems) {
        const container = item.element.closest('div')
        const checkbox = container?.querySelector<HTMLInputElement>('input[type="checkbox"]')
        if (checkbox) {
          checkbox.checked = !checkbox.checked
          checkbox.dispatchEvent(new Event('change', { bubbles: true }))
        }
        for (const button of Array.from(container?.querySelectorAll<HTMLButtonElement>('button') ?? [])) {
          if (!button.disabled) button.click()
        }
      }
      await nextTick()
      const customInput = createForm.find('input[placeholder="admin.groups.modelAllowlist.customPlaceholder"]')
      if (customInput.exists()) {
        const addCustom = createForm.findAll('button').find(button => button.text().includes('admin.groups.modelAllowlist.addCustom'))
        await customInput.setValue('gpt-4o')
        await addCustom!.trigger('click')
        await customInput.setValue('duplicate gpt-4o')
        await addCustom!.trigger('click')
        await customInput.setValue('custom/model')
        await addCustom!.trigger('click')
        await nextTick()
      }

      // Model routing rules and account search dropdown.
      const routingLabel = createForm.findAll('label').find(label => label.text().includes('admin.groups.modelRouting.title'))
      const routingSwitch = routingLabel?.element.closest('div')?.parentElement?.querySelector<HTMLButtonElement>('button[role="switch"]')
      routingSwitch?.click()
      await nextTick()
      const addRule = createForm.findAll('button').find(button => button.text().includes('admin.groups.modelRouting.addRule'))
      if (addRule) {
        await addRule.trigger('click')
        await nextTick()
        const patternInput = createForm.find('input[placeholder="admin.groups.modelRouting.modelPatternPlaceholder"]')
        await patternInput.setValue('claude-*')
        const searchInput = createForm.find('input[placeholder="admin.groups.modelRouting.searchAccountPlaceholder"]')
        await searchInput.trigger('focus')
        await searchInput.setValue('Account')
        await new Promise(resolve => setTimeout(resolve, 350))
        await flushPromises()
        await nextTick()
        const resultButton = createForm.findAll('button').find(button => button.text().includes('Account 4'))
        if (resultButton) await resultButton.trigger('click')
        await nextTick()
        const selectedTag = createForm.findAll('span').find(span => span.text().includes('Account 4') && span.findAll('button').length > 0)
        if (selectedTag) await selectedTag.find('button').trigger('click')
        const removeRule = createForm.findAll('button').find(button => button.attributes('title') === 'admin.groups.modelRouting.removeRule')
        if (removeRule) await removeRule.trigger('click')
      }

      // Antigravity scope toggles and MCP switch, then subscription/peak fields.
      const platformSelect = createForm.findAll('select').find(select =>
        Array.from((select.element as HTMLSelectElement).options).some(option => option.value === 'antigravity')
      )
      await platformSelect!.setValue('antigravity')
      await nextTick()
      const scopeBoxes = createForm.findAll('input[type="checkbox"]').filter(box => {
        const parent = (box.element as HTMLInputElement).closest('label')
        return parent?.textContent?.includes('admin.groups.supportedScopes.')
      })
      for (const box of scopeBoxes) await box.setValue(!(box.element as HTMLInputElement).checked)
      await nextTick()
      const mcpSwitch = createForm.findAll('button[role="switch"]').find(button => button.attributes('aria-checked') === 'true')
      if (mcpSwitch) await mcpSwitch.trigger('click')
      const subscriptionSelect = createForm.findAll('select').find(select =>
        Array.from((select.element as HTMLSelectElement).options).some(option => option.value === 'subscription')
      )
      await subscriptionSelect!.setValue('subscription')
      await nextTick()
      const peakBox = createForm.findAll('label').find(label => label.text().includes('admin.groups.peakRate.enable'))?.find('input[type="checkbox"]')
      if (peakBox) await peakBox.setValue(true)
      await nextTick()
      const peakInputs = createForm.findAll('input[type="text"]')
      for (const input of peakInputs.slice(-3)) await input.setValue('12:30')
      await nextTick()

      await wrapper.findAll('button').find(button => button.text().includes('common.cancel'))?.trigger('click')
      await nextTick()

      // Edit modal advanced interactions.
      const editButton = wrapper.findAll('button').find(button => button.text().includes('common.edit'))
      await editButton!.trigger('click')
      await flushPromises()
      const editForm = wrapper.get('#edit-group-form')
      const editPlatformSelect = editForm.findAll('select').find(select =>
        Array.from((select.element as HTMLSelectElement).options).some(option => option.value === 'antigravity')
      )
      if (editPlatformSelect) {
        await editPlatformSelect.setValue('antigravity')
        await nextTick()
        const editScopeBoxes = editForm.findAll('input[type="checkbox"]').filter(box => {
          const parent = (box.element as HTMLInputElement).closest('label')
          return parent?.textContent?.includes('admin.groups.supportedScopes.')
        })
        for (const box of editScopeBoxes) await box.setValue(!(box.element as HTMLInputElement).checked)
      }
      const editSubscription = editForm.findAll('select').find(select =>
        Array.from((select.element as HTMLSelectElement).options).some(option => option.value === 'subscription')
      )
      if (editSubscription) {
        await editSubscription.setValue('subscription')
        await nextTick()
        const editPeakBox = editForm.findAll('label').find(label => label.text().includes('admin.groups.peakRate.enable'))?.find('input[type="checkbox"]')
        if (editPeakBox) await editPeakBox.setValue(true)
        await nextTick()
        const editPeakInputs = editForm.findAll('input[type="text"]')
        for (const input of editPeakInputs.slice(-3)) await input.setValue('13:45')
      }
      vm.editForm.copy_accounts_from_group_ids = [anthropicGroup.id]
      await nextTick()
      const editTag = editForm.findAll('span').find(span => span.text().includes('Anthropic') && span.findAll('button').length > 0)
      if (editTag) await editTag.find('button').trigger('click')
      await nextTick()
      await wrapper.findAll('button').find(button => button.text().includes('common.cancel'))?.trigger('click')
      await flushPromises()

      // Sort modal renders sortable rows and saves.
      vm.handleGroupRowAction(compositeGroup, 'composite-routes')
      await flushPromises()
      const compositeModalText = wrapper.text()
      expect(compositeModalText).toContain('gpt-5')
      const routeEdit = wrapper.findAll('button').find(button => button.attributes('title') === 'common.edit')
      if (routeEdit) {
        await routeEdit.trigger('click')
        await nextTick()
      }
      const composeInputs = wrapper.findAll('input[type="text"]')
      for (const input of composeInputs) {
        if (input.attributes('placeholder') === 'openrouter/gpt-5') await input.setValue('preview-model')
      }
      const composeSelects = wrapper.findAll('select')
      for (const select of composeSelects) {
        const options = Array.from((select.element as HTMLSelectElement).options).filter(option => !option.disabled)
        if (options.length > 1) await select.setValue(options[1].value)
      }
      const previewInput = wrapper.findAll('input[placeholder="openrouter/gpt-5"]').at(-1)
      if (previewInput) await previewInput.setValue('preview-model')
      vm.previewCompositeRoute()
      await flushPromises()
      expect(previewCompositeRoute).toHaveBeenCalled()
      const routeDelete = wrapper.findAll('button').find(button => button.attributes('title') === 'common.delete')
      if (routeDelete) {
        await routeDelete.trigger('click')
        await flushPromises()
      }
      expect(confirmSpy).toHaveBeenCalled()
      vm.closeCompositeRoutesModal()
      await nextTick()

      vi.mocked(adminAPI.groups.getAll).mockResolvedValue(groups as any)
      await vm.openSortModal()
      await flushPromises()
      expect(wrapper.text()).toContain('admin.groups.sortOrderHint')
      const sortCancel = wrapper.findAll('button').find(button => button.text().includes('common.cancel'))
      if (sortCancel) await sortCancel.trigger('click')
      await nextTick()
      expect(vm.showSortModal).toBe(false)
    } finally {
      wrapper.unmount()
    }
  }, 30000)
})
