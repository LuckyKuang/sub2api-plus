import { readdirSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'

vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ user: { id: 1 } }) }))

import UsageView from '../UsageView.vue'

const {
  list,
  getStats,
  getSnapshotV2,
  getById,
  getModelStats,
  listErrorLogs,
  adminUsageList,
  aoaToSheet,
  sheetAddAoa,
  bookNew,
  bookAppendSheet,
  writeWorkbook,
  saveAs,
  routeQuery,
} = vi.hoisted(() => {
  vi.stubGlobal('localStorage', {
    getItem: vi.fn(() => null),
    setItem: vi.fn(),
    removeItem: vi.fn(),
  })

  return {
    list: vi.fn(),
    getStats: vi.fn(),
    getSnapshotV2: vi.fn(),
    getById: vi.fn(),
    getModelStats: vi.fn(),
    listErrorLogs: vi.fn(),
    adminUsageList: vi.fn(),
    aoaToSheet: vi.fn(() => ({})),
    sheetAddAoa: vi.fn(),
    bookNew: vi.fn(() => ({})),
    bookAppendSheet: vi.fn(),
    writeWorkbook: vi.fn(() => new Uint8Array()),
    saveAs: vi.fn(),
    routeQuery: {} as Record<string, string>,
  }
})

const messages: Record<string, string> = {
  'admin.dashboard.timeRange': 'Time Range',
  'admin.dashboard.day': 'Day',
  'admin.dashboard.hour': 'Hour',
  'admin.usage.failedToLoadUser': 'Failed to load user',
  'admin.usage.requestId': 'Request ID',
  'admin.usage.serviceTier': 'Service tier',
  'usage.requestedModel': 'Requested model',
  'usage.sentUpstreamModel': 'Sent upstream model',
  'usage.upstreamResponseModel': 'Upstream response model',
  'usage.upstreamModelMismatch': 'Upstream model mismatch',
  'usage.sessionId': 'Session ID',
  'common.yes': 'Yes',
  'common.no': 'No',
}

vi.mock('@/api/admin', () => ({
  adminAPI: {
    usage: {
      list,
      getStats,
    },
    dashboard: {
      getSnapshotV2,
      getModelStats,
    },
    users: {
      getById,
    },
  },
}))

vi.mock('@/api/admin/usage', () => ({
  adminUsageAPI: {
    list: adminUsageList,
  },
}))

vi.mock('xlsx', () => ({
  utils: {
    aoa_to_sheet: aoaToSheet,
    sheet_add_aoa: sheetAddAoa,
    book_new: bookNew,
    book_append_sheet: bookAppendSheet,
  },
  write: writeWorkbook,
}))

vi.mock('file-saver', () => ({ saveAs }))

vi.mock('@/api/admin/ops', () => ({
  listErrorLogs,
}))

vi.mock('@/stores/app', () => ({
  useAppStore: () => ({
    showError: vi.fn(),
    showWarning: vi.fn(),
    showSuccess: vi.fn(),
    showInfo: vi.fn(),
  }),
}))

vi.mock('@/utils/format', () => ({
  formatReasoningEffort: (value: string | null | undefined) => value ?? '-',
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string) => messages[key] ?? key,
    }),
  }
})

vi.mock('vue-router', () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useRoute: () => ({
    query: routeQuery
  })
}))

const AppLayoutStub = { template: '<div><slot /></div>' }
const UsageFiltersStub = defineComponent({
  setup(_, { expose }) {
    const userKeyword = ref('')
    let userSearchRevision = 0
    const setUserKeyword = (email: string) => {
      userSearchRevision += 1
      userKeyword.value = email
    }
    expose({
      getUserSearchRevision: () => userSearchRevision,
      setUserKeyword,
      simulateUserInput: setUserKeyword,
    })
    return { userKeyword }
  },
  template: '<div><span data-test="user-filter-label">{{ userKeyword }}</span><slot name="after-reset" /></div>',
})
const UsageTableStub = {
  props: ['columns', 'showServiceTier'],
  emits: ['userClick'],
  template: '<div data-test="usage-table"><button class="user-click" @click="$emit(\'userClick\', 2)">user</button></div>',
}
const UserTokenRankingStub = {
  emits: ['select-user'],
  template: '<div data-test="ranking"><button class="pick-user" @click="$emit(\'select-user\', 5, \'rank@test.com\')">pick</button></div>',
}
const ModelDistributionChartStub = {
  props: ['metric'],
  emits: ['update:metric'],
  template: `
    <div data-test="model-chart">
      <span class="metric">{{ metric }}</span>
      <button class="switch-metric" @click="$emit('update:metric', 'actual_cost')">switch</button>
    </div>
  `,
}
const GroupDistributionChartStub = {
  props: ['metric'],
  emits: ['update:metric'],
  template: `
    <div data-test="group-chart">
      <span class="metric">{{ metric }}</span>
      <button class="switch-metric" @click="$emit('update:metric', 'actual_cost')">switch</button>
    </div>
  `,
}

enableAutoUnmount(afterEach)

const mountRouteFilteredUsageView = (stubs: Record<string, { template: string }> = {}) => mount(UsageView, {
  attachTo: document.body,
  global: { stubs: {
    AppLayout: AppLayoutStub, UsageStatsCards: true, UsageFilters: UsageFiltersStub,
    UsageTable: true, UsageExportProgress: true, UsageCleanupDialog: true,
    UserBalanceHistoryModal: true, Pagination: true, Select: true,
    DateRangePicker: true, Icon: true, TokenUsageTrend: true,
    ModelDistributionChart: true, GroupDistributionChart: true,
    EndpointDistributionChart: true, UserTokenRanking: true,
    OpsErrorLogTable: true, OpsErrorDetailModal: true,
    ClientDisconnectEventsPanel: true,
    ...stubs,
  } },
})

describe('admin UsageView route filters', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    Object.keys(routeQuery).forEach((key) => delete routeQuery[key])
    list.mockReset().mockResolvedValue({ items: [], total: 0, pages: 0 })
    getStats.mockReset().mockResolvedValue({
      total_requests: 0,
      total_input_tokens: 0,
      total_output_tokens: 0,
      total_cache_tokens: 0,
      total_tokens: 0,
      total_cost: 0,
      total_actual_cost: 0,
      average_duration_ms: 0,
    })
    getSnapshotV2.mockReset().mockResolvedValue({ trend: [], models: [], groups: [] })
    getModelStats.mockReset().mockResolvedValue({ models: [] })
    getById.mockReset()
  })

  afterEach(() => {
    Object.keys(routeQuery).forEach((key) => delete routeQuery[key])
    vi.useRealTimers()
  })

  it('marks the fast list total as a lower bound and clears it on the last page', async () => {
    list.mockResolvedValueOnce({ items: [], total: 21, pages: 2, total_is_lower_bound: true })
      .mockResolvedValueOnce({ items: [], total: 37, pages: 2 })
    const wrapper = mountRouteFilteredUsageView()
    await flushPromises()
    const pagination = wrapper.getComponent({ name: 'Pagination' })
    expect(pagination.props('totalIsLowerBound')).toBe(true)
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ exact_total: false }), expect.anything())

    pagination.vm.$emit('update:page', 2)
    await flushPromises()
    expect(pagination.props('total')).toBe(37)
    expect(pagination.props('totalIsLowerBound')).toBe(false)
  })

  it('shows the routed user while applying user_id to usage requests', async () => {
    routeQuery.user_id = '42'
    getById.mockResolvedValue({ id: 42, email: 'route-user@test.com' })

    const wrapper = mountRouteFilteredUsageView()
    await flushPromises()

    expect(getById).toHaveBeenCalledWith(42, true)
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ user_id: 42 }), expect.anything())
    expect(wrapper.find('[data-test="user-filter-label"]').text()).toBe('route-user@test.com')
    expect(wrapper.get('[data-testid="usage-records-panel"]').isVisible()).toBe(true)
    expect(wrapper.get('[data-testid="usage-range-conditions"]').isVisible()).toBe(true)
  })

  it('retains filters, dates and pagination when changing the detail tab', async () => {
    const wrapper = mountRouteFilteredUsageView()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.filters.model = 'selected-model'
    vm.pagination.page = 3
    vm.startDate = '2026-10-01'
    vm.endDate = '2026-10-10'
    const dates = wrapper.findComponent({ name: 'DateRangePicker' }).vm
    list.mockClear()

    await wrapper.get('[data-tab="ranking"]').trigger('click')
    expect(vm.filters.model).toBe('selected-model')
    expect(vm.pagination.page).toBe(3)
    expect(vm.startDate).toBe('2026-10-01')
    expect(vm.endDate).toBe('2026-10-10')
    expect(wrapper.findComponent({ name: 'DateRangePicker' }).vm).toBe(dates)
    await wrapper.get('[data-tab="usage"]').trigger('click')
    expect(vm.filters.model).toBe('selected-model')
    expect(list).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('starts on the usage detail tab and no longer offers a live-requests tab', async () => {
    const wrapper = mountRouteFilteredUsageView()
    await flushPromises()

    expect((wrapper.vm as any).activeTab).toBe('usage')
    expect(wrapper.find('[data-tab="live"]').exists()).toBe(false)
    const tabs = wrapper.findAll('[data-testid="usage-detail-tab"]').map(tab => tab.attributes('data-tab'))
    expect(tabs).toEqual(['usage', 'errors', 'ranking', 'disconnects'])
    await wrapper.get('[data-tab="disconnects"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="usage-range-conditions"]').isVisible()).toBe(false)
    expect(wrapper.get('[data-testid="usage-disconnect-hint"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('keeps column settings above the clipped workspace and open for multiple choices', async () => {
    routeQuery.record = '10'
    const wrapper = mountRouteFilteredUsageView({ UsageTable: UsageTableStub })
    await flushPromises()
    await wrapper.get('[data-testid="usage-column-settings"]').trigger('click')
    await flushPromises()
    const menu = document.body.querySelector<HTMLElement>('[data-testid="usage-column-menu"]')!
    expect(menu).not.toBeNull()
    expect(wrapper.element.contains(menu)).toBe(false)
    expect(menu.style.position).toBe('fixed')
    await new DOMWrapper(menu.querySelector<HTMLElement>('[data-testid="usage-column-toggle-api_key"]')!).trigger('click')
    await new DOMWrapper(menu.querySelector<HTMLElement>('[data-testid="usage-column-toggle-billing_mode"]')!).trigger('click')
    await flushPromises()
    expect(document.body.querySelector('[data-testid="usage-column-menu"]')).toBe(menu)
    expect(wrapper.findComponent(UsageTableStub).props('columns').map((column: { key: string }) => column.key)).toEqual(expect.arrayContaining(['api_key', 'billing_mode']))
    await new DOMWrapper(menu).trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(document.body.querySelector('[data-testid="usage-column-menu"]')).toBeNull()
    await wrapper.get('[data-testid="usage-column-settings"]').trigger('click')
    document.body.click()
    await flushPromises()
    expect(document.body.querySelector('[data-testid="usage-column-menu"]')).toBeNull()
    wrapper.unmount()
  })

  it('does not apply a stale routed user label after user_id changes', async () => {
    routeQuery.user_id = '42'
    let resolveLookup!: (user: { id: number; email: string }) => void
    getById.mockReturnValue(new Promise((resolve) => { resolveLookup = resolve }))

    const wrapper = mountRouteFilteredUsageView()
    await wrapper.vm.$nextTick()
    ;(wrapper.vm as any).filters.user_id = 84
    ;(wrapper.findComponent(UsageFiltersStub).vm as any).setUserKeyword('current-user@test.com')

    resolveLookup({ id: 42, email: 'stale-user@test.com' })
    await flushPromises()

    expect(wrapper.find('[data-test="user-filter-label"]').text()).toBe('current-user@test.com')
  })

  it('does not overwrite newer user input when the routed user lookup succeeds', async () => {
    routeQuery.user_id = '42'
    let resolveLookup!: (user: { id: number; email: string }) => void
    getById.mockReturnValue(new Promise((resolve) => { resolveLookup = resolve }))

    const wrapper = mountRouteFilteredUsageView()
    await wrapper.vm.$nextTick()
    ;(wrapper.findComponent(UsageFiltersStub).vm as any).simulateUserInput('new-search@test.com')

    resolveLookup({ id: 42, email: 'route-user@test.com' })
    await flushPromises()

    expect((wrapper.vm as any).filters.user_id).toBe(42)
    expect(wrapper.find('[data-test="user-filter-label"]').text()).toBe('new-search@test.com')
  })

  it('does not overwrite newer user input when the routed user lookup fails', async () => {
    routeQuery.user_id = '42'
    let rejectLookup!: (error: Error) => void
    getById.mockReturnValue(new Promise((_, reject) => { rejectLookup = reject }))

    const wrapper = mountRouteFilteredUsageView()
    await wrapper.vm.$nextTick()
    ;(wrapper.findComponent(UsageFiltersStub).vm as any).simulateUserInput('new-search@test.com')

    rejectLookup(new Error('lookup failed'))
    await flushPromises()

    expect((wrapper.vm as any).filters.user_id).toBe(42)
    expect(wrapper.find('[data-test="user-filter-label"]').text()).toBe('new-search@test.com')
  })

  it('shows the routed user ID when its label lookup fails', async () => {
    routeQuery.user_id = '42'
    getById.mockRejectedValue(new Error('lookup failed'))

    const wrapper = mountRouteFilteredUsageView()
    await flushPromises()

    expect(list).toHaveBeenCalledWith(expect.objectContaining({ user_id: 42 }), expect.anything())
    expect(wrapper.find('[data-test="user-filter-label"]').text()).toBe('42')
  })
})

describe('admin UsageView native compaction filter', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    list.mockReset().mockResolvedValue({ items: [], total: 0, pages: 0 })
    getStats.mockReset().mockResolvedValue({
      total_requests: 0,
      total_input_tokens: 0,
      total_output_tokens: 0,
      total_cache_tokens: 0,
      total_tokens: 0,
      total_cost: 0,
      total_actual_cost: 0,
      average_duration_ms: 0,
    })
    getSnapshotV2.mockReset().mockResolvedValue({ trend: [], models: [], groups: [] })
    getModelStats.mockReset().mockResolvedValue({ models: [] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('propagates the filter to list/stats/model requests and clears it on reset', async () => {
    const wrapper = mountRouteFilteredUsageView()
    vi.advanceTimersByTime(120)
    await flushPromises()

    list.mockClear()
    getStats.mockClear()
    getModelStats.mockClear()

    ;(wrapper.vm as any).filters.native_compaction_v2 = true
    ;(wrapper.vm as any).applyFilters()
    await flushPromises()

    expect((wrapper.vm as any).breakdownFilters.native_compaction_v2).toBe(true)
    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({ native_compaction_v2: true }),
      expect.anything()
    )
    expect(getStats).toHaveBeenCalledWith(expect.objectContaining({ native_compaction_v2: true }))
    expect(getModelStats).toHaveBeenCalledWith(expect.objectContaining({ native_compaction_v2: true }))

    list.mockClear()
    getStats.mockClear()
    getModelStats.mockClear()

    ;(wrapper.vm as any).resetFilters()
    await flushPromises()

    expect((wrapper.vm as any).filters.native_compaction_v2).toBeNull()
    expect((wrapper.vm as any).breakdownFilters).not.toHaveProperty('native_compaction_v2')
    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({ native_compaction_v2: null }),
      expect.anything()
    )
    expect(getStats).toHaveBeenCalledWith(expect.objectContaining({ native_compaction_v2: null }))
    expect(getModelStats).toHaveBeenCalledWith(expect.objectContaining({ native_compaction_v2: null }))
  })
})

describe('admin UsageView distribution metric toggles', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    list.mockReset()
    getStats.mockReset()
    getSnapshotV2.mockReset()
    getById.mockReset()
    getModelStats.mockReset()

    list.mockResolvedValue({
      items: [],
      total: 0,
      pages: 0,
    })
    getStats.mockResolvedValue({
      total_requests: 0,
      total_input_tokens: 0,
      total_output_tokens: 0,
      total_cache_tokens: 0,
      total_tokens: 0,
      total_cost: 0,
      total_actual_cost: 0,
      average_duration_ms: 0,
    })
    getSnapshotV2.mockResolvedValue({
      trend: [],
      models: [],
      groups: [],
    })
    getModelStats.mockResolvedValue({ models: [] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('keeps previous model stats visible during refresh until new data arrives', async () => {
    // 首次加载返回 A
    getModelStats.mockResolvedValueOnce({ models: [{ model: 'A', total_tokens: 10 }] })

    const wrapper = mount(UsageView, {
      global: { stubs: {
        AppLayout: AppLayoutStub, UsageStatsCards: true, UsageFilters: UsageFiltersStub,
        UsageTable: true, UsageExportProgress: true, UsageCleanupDialog: true,
        UserBalanceHistoryModal: true, AuditLogModal: true, Pagination: true, Select: true,
        DateRangePicker: true, Icon: true, TokenUsageTrend: true,
        ModelDistributionChart: ModelDistributionChartStub, GroupDistributionChart: GroupDistributionChartStub,
        EndpointDistributionChart: true, UserTokenRanking: true,
      } },
    })
    vi.advanceTimersByTime(120)
    await flushPromises()
    expect((wrapper.vm as any).requestedModelStats).toEqual([{ model: 'A', total_tokens: 10 }])

    // 刷新:让第二次 getModelStats 处于 pending,断言旧数据 A 仍在(不被清空成 [])
    let resolveSecond: (v: any) => void = () => {}
    getModelStats.mockReturnValueOnce(new Promise((res) => { resolveSecond = res }))
    ;(wrapper.vm as any).refreshData()
    await flushPromises()
    expect((wrapper.vm as any).requestedModelStats).toEqual([{ model: 'A', total_tokens: 10 }])

    // 新数据到达后替换为 B
    resolveSecond({ models: [{ model: 'B', total_tokens: 20 }] })
    await flushPromises()
    expect((wrapper.vm as any).requestedModelStats).toEqual([{ model: 'B', total_tokens: 20 }])
  })
})

describe('admin UsageView column preferences', () => {
  // Approved requirement: service tier starts hidden; reasoning is model metadata,
  // ingress and egress evidence share the rightmost column. Personal choices persist.
  const defaultColumns = [
    'user', 'account', 'model', 'endpoint', 'group',
    'stream', 'tokens', 'cost', 'latency', 'created_at', 'outbound',
  ]
  const preferenceKey = 'admin-usage-native-v3-hidden-columns:1:self'

  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(localStorage.getItem).mockReset().mockReturnValue(null)
    vi.mocked(localStorage.setItem).mockReset()
    list.mockReset().mockResolvedValue({ items: [], total: 0, pages: 0 })
    getStats.mockReset().mockResolvedValue({
      total_requests: 0, total_input_tokens: 0, total_output_tokens: 0,
      total_cache_tokens: 0, total_tokens: 0, total_cost: 0, total_actual_cost: 0, average_duration_ms: 0,
    })
    getSnapshotV2.mockReset().mockResolvedValue({ trend: [], models: [], groups: [] })
    getModelStats.mockReset().mockResolvedValue({ models: [] })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.mocked(localStorage.getItem).mockReset().mockReturnValue(null)
    vi.mocked(localStorage.setItem).mockReset()
  })

  const mountView = () => mount(UsageView, {
    global: {
      stubs: {
        Teleport: true,
        AppLayout: AppLayoutStub,
        UsageStatsCards: true,
        UsageFilters: UsageFiltersStub,
        UsageTable: UsageTableStub,
        UsageExportProgress: true,
        UsageCleanupDialog: true,
        UserBalanceHistoryModal: true,
        AuditLogModal: true,
        Pagination: true,
        Select: true,
        DateRangePicker: true,
        Icon: true,
        TokenUsageTrend: true,
        ModelDistributionChart: true,
        GroupDistributionChart: true,
        EndpointDistributionChart: true,
        UserTokenRanking: true,
      },
    },
  })

  it('shows only the requested default columns in order', async () => {
    const wrapper = mountView()
    await wrapper.vm.$nextTick()

    const usageTable = wrapper.findComponent(UsageTableStub)
    expect(usageTable.props('columns').map((column: { key: string }) => column.key)).toEqual(defaultColumns)
    expect(usageTable.props('showServiceTier')).toBe(true)
    expect(localStorage.setItem).not.toHaveBeenCalledWith(preferenceKey, expect.anything())
    wrapper.unmount()
  })

  it('keeps user through account pinned when the optional API Key column is shown or hidden', async () => {
    const wrapper = mountView()
    await wrapper.vm.$nextTick()
    const pinnedKeys = () => wrapper.findComponent(UsageTableStub).props('columns')
      .filter((column: { sticky?: string }) => column.sticky === 'left')
      .map((column: { key: string }) => column.key)
    expect(pinnedKeys()).toEqual(['user', 'account'])
    await wrapper.get('[data-testid="usage-column-settings"]').trigger('click')
    await wrapper.get('[data-testid="usage-column-toggle-api_key"]').trigger('click')
    expect(pinnedKeys()).toEqual(['user', 'api_key', 'account'])
    await wrapper.get('[data-testid="usage-column-toggle-api_key"]').trigger('click')
    expect(pinnedKeys()).toEqual(['user', 'account'])
    wrapper.unmount()
  })

  it('allows every hidden column to be enabled and persists personal choices across mounts', async () => {
    let saved: string | null = null
    vi.mocked(localStorage.getItem).mockImplementation(key => key === preferenceKey ? saved : null)
    vi.mocked(localStorage.setItem).mockImplementation((key, value) => {
      if (key === preferenceKey) saved = value
    })
    const wrapper = mountView()
    await wrapper.vm.$nextTick()
    await wrapper.get('[data-testid="usage-column-settings"]').trigger('click')
    for (const key of ['api_key', 'billing_mode', 'request_id', 'session_id', 'ip_address', 'service_tier']) {
      await wrapper.get(`[data-testid="usage-column-toggle-${key}"]`).trigger('click')
      expect(wrapper.findComponent(UsageTableStub).props('columns').map((column: { key: string }) => column.key)).toContain(key)
    }
    await wrapper.get('[data-testid="usage-column-toggle-outbound"]').trigger('click')
    expect(saved).toBe('["outbound"]')
    wrapper.unmount()

    const restored = mountView()
    await restored.vm.$nextTick()
    expect(restored.findComponent(UsageTableStub).props('columns').map((column: { key: string }) => column.key)).toEqual([
      'user', 'api_key', 'account', 'model', 'service_tier', 'endpoint',
      'group', 'stream', 'billing_mode', 'tokens', 'cost', 'latency', 'created_at', 'request_id', 'session_id', 'ip_address',
    ])
    restored.unmount()
  })

  it('preserves an existing show-all preference and restores the new defaults on reset', async () => {
    vi.mocked(localStorage.getItem).mockImplementation(key => key === preferenceKey ? '[]' : null)
    const wrapper = mountView()
    await wrapper.vm.$nextTick()
    expect(wrapper.findComponent(UsageTableStub).props('columns')).toHaveLength(17)
    await wrapper.get('[data-testid="usage-column-settings"]').trigger('click')
    await wrapper.findAll('button').find(button => button.text() === 'inspection.resetColumns')!.trigger('click')
    expect(wrapper.findComponent(UsageTableStub).props('columns').map((column: { key: string }) => column.key)).toEqual(defaultColumns)
    expect(localStorage.setItem).toHaveBeenCalledWith(preferenceKey, '["api_key","billing_mode","request_id","session_id","ip_address","service_tier"]')
    wrapper.unmount()
  })

  it.each(['invalid JSON', 'unavailable storage'])('uses the requested defaults with %s', async failure => {
    vi.mocked(localStorage.getItem).mockImplementation(key => {
      if (key !== preferenceKey) return null
      if (failure === 'unavailable storage') throw new Error('Storage unavailable')
      return '{invalid'
    })
    const wrapper = mountView()
    await wrapper.vm.$nextTick()
    expect(wrapper.findComponent(UsageTableStub).props('columns').map((column: { key: string }) => column.key)).toEqual(defaultColumns)
    wrapper.unmount()
  })
})

describe('admin UsageView handleUserClick', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    list.mockReset()
    getStats.mockReset()
    getSnapshotV2.mockReset()
    getById.mockReset()

    list.mockResolvedValue({ items: [], total: 0, pages: 0 })
    getStats.mockResolvedValue({
      total_requests: 0, total_input_tokens: 0, total_output_tokens: 0,
      total_cache_tokens: 0, total_tokens: 0, total_cost: 0, total_actual_cost: 0, average_duration_ms: 0,
    })
    getSnapshotV2.mockResolvedValue({ trend: [], models: [], groups: [] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('opens user via include_deleted when clicking a usage row user', async () => {
    getById.mockResolvedValue({ id: 2, email: 'd@test.com', deleted_at: '2026-05-28T00:00:00Z' })

    const wrapper = mount(UsageView, {
      global: {
        stubs: {
          AppLayout: AppLayoutStub,
          UsageStatsCards: true,
          UsageFilters: UsageFiltersStub,
          UsageTable: UsageTableStub,
          UsageExportProgress: true,
          UsageCleanupDialog: true,
          UserBalanceHistoryModal: true,
          AuditLogModal: true,
          Pagination: true,
          Select: true,
          DateRangePicker: true,
          Icon: true,
          TokenUsageTrend: true,
          ModelDistributionChart: true,
          GroupDistributionChart: true,
          EndpointDistributionChart: true,
          UserTokenRanking: true,
        },
      },
    })

    vi.advanceTimersByTime(120)
    await flushPromises()

    await wrapper.find('[data-test="usage-table"] .user-click').trigger('click')
    await flushPromises()

    expect(getById).toHaveBeenCalledWith(2, true)
  })
})

describe('admin UsageView errors tab filter forwarding', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    list.mockReset()
    getStats.mockReset()
    getSnapshotV2.mockReset()
    getModelStats.mockReset()
    listErrorLogs.mockReset()

    list.mockResolvedValue({ items: [], total: 0, pages: 0 })
    getStats.mockResolvedValue({
      total_requests: 0, total_input_tokens: 0, total_output_tokens: 0,
      total_cache_tokens: 0, total_tokens: 0, total_cost: 0, total_actual_cost: 0, average_duration_ms: 0,
    })
    getSnapshotV2.mockResolvedValue({ trend: [], models: [], groups: [] })
    getModelStats.mockResolvedValue({ models: [] })
    listErrorLogs.mockResolvedValue({ items: [], total: 0, pages: 0 })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const mountErrorsView = async () => {
    const wrapper = mount(UsageView, {
      global: { stubs: {
        AppLayout: AppLayoutStub, UsageStatsCards: true, UsageFilters: UsageFiltersStub,
        UsageTable: true, UsageExportProgress: true, UsageCleanupDialog: true,
        UserBalanceHistoryModal: true, AuditLogModal: true, Pagination: true, Select: true,
        DateRangePicker: true, Icon: true, TokenUsageTrend: true,
        ModelDistributionChart: true, GroupDistributionChart: true, EndpointDistributionChart: true,
        UserTokenRanking: true, OpsErrorLogTable: true, OpsErrorDetailModal: true,
      } },
    })
    vi.advanceTimersByTime(120)
    await flushPromises()
    return wrapper
  }

  const deferErrorList = () => {
    type Page = { items: { id: number }[]; total: number }
    let resolve!: (page: Page) => void
    let reject!: (error: Error) => void
    listErrorLogs.mockReturnValueOnce(new Promise<Page>((res, rej) => {
      resolve = res
      reject = rej
    }))
    return { resolve, reject }
  }

  it('forwards model/account_id/group_id to listErrorLogs on the errors tab', async () => {
    const wrapper = await mountErrorsView()
    // 模拟用户在过滤器里选择了模型/账户/分组
    const vm = wrapper.vm as any
    vm.filters.model = 'gpt-5.3-codex'
    vm.filters.account_id = 7
    vm.filters.group_id = 3
    await flushPromises()

    // 切换到「错误请求」标签（第二个 tab 按钮）触发 loadAdminErrors
    await wrapper.get('[data-tab="errors"]').trigger('click')
    await flushPromises()

    expect(listErrorLogs).toHaveBeenCalledWith(expect.objectContaining({
      view: 'errors',
      time_range: '24h',
      start_time: undefined,
      end_time: undefined,
      model: 'gpt-5.3-codex',
      account_id: 7,
      group_id: 3,
    }))
    wrapper.unmount()
  })

  it('keeps the latest error rows and total when requests finish in reverse order', async () => {
    const wrapper = await mountErrorsView()
    const first = deferErrorList()
    listErrorLogs.mockResolvedValueOnce({ items: [{ id: 22 }], total: 22 })
    await wrapper.findAll('[data-testid="usage-detail-tab"]')[1].trigger('click')
    const vm = wrapper.vm as any
    vm.filters.user_id = 2
    vm.applyFilters()
    await flushPromises()
    expect(listErrorLogs).toHaveBeenLastCalledWith(expect.objectContaining({ user_id: 2 }))

    first.resolve({ items: [{ id: 11 }], total: 11 })
    await flushPromises()
    expect(vm.errRows).toEqual([{ id: 22 }])
    expect(vm.errTotal).toBe(22)
    wrapper.unmount()
  })

  it('ignores a stale failure while the next error page is loading', async () => {
    const wrapper = await mountErrorsView()
    const first = deferErrorList()
    const second = deferErrorList()
    await wrapper.findAll('[data-testid="usage-detail-tab"]')[1].trigger('click')
    const vm = wrapper.vm as any
    vm.onErrPage(2)
    first.reject(new Error('stale'))
    await flushPromises()
    expect(vm.appStore.showError).not.toHaveBeenCalled()
    expect(vm.errLoading).toBe(true)

    second.resolve({ items: [{ id: 21 }], total: 21 })
    await flushPromises()
    expect(vm.errLoading).toBe(false)
    expect(vm.errRows).toEqual([{ id: 21 }])
    wrapper.unmount()
  })

  it('discards pending results when filters change on another tab', async () => {
    const wrapper = await mountErrorsView()
    const first = deferErrorList()
    const tabs = wrapper.findAll('[data-testid="usage-detail-tab"]')
    await tabs[1].trigger('click')
    await tabs[0].trigger('click')
    const vm = wrapper.vm as any
    vm.filters.user_id = 2
    vm.applyFilters()
    first.resolve({ items: [{ id: 11 }], total: 11 })
    await flushPromises()
    expect(listErrorLogs).toHaveBeenCalledTimes(1)
    expect(vm.errRows).toEqual([])
    expect(vm.errTotal).toBe(0)

    await tabs[1].trigger('click')
    await flushPromises()
    expect(listErrorLogs).toHaveBeenCalledTimes(2)
    expect(listErrorLogs).toHaveBeenLastCalledWith(expect.objectContaining({ user_id: 2 }))
    wrapper.unmount()
  })

  it('does not notify after the view is unmounted', async () => {
    const wrapper = await mountErrorsView()
    const first = deferErrorList()
    await wrapper.findAll('[data-testid="usage-detail-tab"]')[1].trigger('click')
    const { showError } = (wrapper.vm as any).appStore
    wrapper.unmount()
    first.reject(new Error('unmounted'))
    await flushPromises()
    expect(showError).not.toHaveBeenCalled()
  })

  it('uses explicit boundaries after a custom date selection and supports the All view', async () => {
    const wrapper = mount(UsageView, {
      global: { stubs: {
        AppLayout: AppLayoutStub, UsageStatsCards: true, UsageFilters: UsageFiltersStub,
        UsageTable: true, UsageExportProgress: true, UsageCleanupDialog: true,
        UserBalanceHistoryModal: true, AuditLogModal: true, Pagination: true, Select: true,
        DateRangePicker: true, Icon: true, TokenUsageTrend: true,
        ModelDistributionChart: true, GroupDistributionChart: true, EndpointDistributionChart: true,
        UserTokenRanking: true, OpsErrorLogTable: true, OpsErrorDetailModal: true,
      } },
    })
    vi.advanceTimersByTime(120)
    await flushPromises()

    const vm = wrapper.vm as any
    vm.onDateRangeChange({ startDate: '2026-08-01', endDate: '2026-08-02', preset: 'custom' })
    await flushPromises()
    await wrapper.get('[data-tab="errors"]').trigger('click')
    await flushPromises()
    vm.onErrorViewChange('all')
    await flushPromises()

    expect(listErrorLogs).toHaveBeenLastCalledWith(expect.objectContaining({
      view: 'all',
      time_range: undefined,
      start_time: new Date('2026-08-01T00:00:00').toISOString(),
      end_time: new Date('2026-08-02T23:59:59.999').toISOString(),
    }))
  })
})

describe('admin UsageView ranking tab', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    list.mockReset()
    getStats.mockReset()
    getSnapshotV2.mockReset()
    getModelStats.mockReset()

    list.mockResolvedValue({ items: [], total: 0, pages: 0 })
    getStats.mockResolvedValue({
      total_requests: 0, total_input_tokens: 0, total_output_tokens: 0,
      total_cache_tokens: 0, total_tokens: 0, total_cost: 0, total_actual_cost: 0, average_duration_ms: 0,
    })
    getSnapshotV2.mockResolvedValue({ trend: [], models: [], groups: [] })
    getModelStats.mockResolvedValue({ models: [] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('mounts ranking lazily and drill-down sets user filter then jumps back to usage tab', async () => {
    const wrapper = mount(UsageView, {
      global: { stubs: {
        AppLayout: AppLayoutStub, UsageStatsCards: true, UsageFilters: UsageFiltersStub,
        UsageTable: true, UsageExportProgress: true, UsageCleanupDialog: true,
        UserBalanceHistoryModal: true, Pagination: true, Select: true,
        DateRangePicker: true, Icon: true, TokenUsageTrend: true,
        ModelDistributionChart: true, GroupDistributionChart: true, EndpointDistributionChart: true,
        UserTokenRanking: UserTokenRankingStub, OpsErrorLogTable: true, OpsErrorDetailModal: true,
      } },
    })
    vi.advanceTimersByTime(120)
    await flushPromises()

    // 懒挂载:切到排行 tab 前不渲染
    expect(wrapper.find('[data-test="ranking"]').exists()).toBe(false)

    const tabs = wrapper.findAll('[data-testid="usage-detail-tab"]')
    expect(tabs).toHaveLength(4)
    // Audited navigation contract: one selected card, no underline or baseline.
    expect(wrapper.get('.usage-detail-tabs').classes()).not.toContain('border-b')
    for (const tab of tabs) {
      expect(tab.classes()).not.toContain('border-b-2')
      expect(tab.classes()).not.toContain('-mb-px')
      expect(tab.attributes('role')).toBe('tab')
    }
    await wrapper.get('[data-tab="ranking"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="ranking"]').exists()).toBe(true)
    expect(wrapper.findAll('.usage-detail-tabs [aria-selected="true"]').map(tab => tab.attributes('data-tab'))).toEqual(['ranking'])

    // 下钻:设置 user_id、切回用量明细 tab 并按新筛选重新拉取列表
    list.mockClear()
    await wrapper.find('[data-test="ranking"] .pick-user').trigger('click')
    await flushPromises()

    expect((wrapper.vm as any).activeTab).toBe('usage')
    expect(wrapper.findAll('.usage-detail-tabs [aria-selected="true"]').map(tab => tab.attributes('data-tab'))).toEqual(['usage'])
    expect((wrapper.vm as any).filters.user_id).toBe(5)
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ user_id: 5 }), expect.anything())
  })
})

describe('admin UsageView Excel export latency fields', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    list.mockReset().mockResolvedValue({ items: [], total: 0, pages: 0 })
    getStats.mockReset().mockResolvedValue({
      total_requests: 0,
      total_input_tokens: 0,
      total_output_tokens: 0,
      total_cache_tokens: 0,
      total_tokens: 0,
      total_cost: 0,
      total_actual_cost: 0,
      average_duration_ms: 0,
    })
    getSnapshotV2.mockReset().mockResolvedValue({ trend: [], models: [], groups: [] })
    getModelStats.mockReset().mockResolvedValue({ models: [] })
    getById.mockReset()
    adminUsageList.mockReset()
    aoaToSheet.mockReset().mockReturnValue({})
    sheetAddAoa.mockReset()
    bookNew.mockReset().mockReturnValue({})
    bookAppendSheet.mockReset()
    writeWorkbook.mockReset().mockReturnValue(new Uint8Array())
    saveAs.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('exports first token, first output, output kind, and duration for text and image records', async () => {
    adminUsageList.mockResolvedValueOnce({
      total: 2,
      items: [
        {
          created_at: '2026-08-01T00:00:00Z',
          model: 'gpt-text',
          input_tokens: 1,
          output_tokens: 20,
          cache_read_tokens: 0,
          cache_creation_tokens: 0,
          input_cost: 0,
          output_cost: 0,
          cache_read_cost: 0,
          cache_creation_cost: 0,
          rate_multiplier: 1,
          account_rate_multiplier: 1,
          total_cost: 0.1,
          actual_cost: 0.1,
          upstream_model: 'gpt-text-upstream',
          upstream_response_model: 'gpt-text-response',
          upstream_model_mismatch: true,
          timing_version: 1,
          request_type: 'stream',
          stream: true,
          is_complete: false,
          first_byte_ms: 30,
          first_token_ms: 120,
          last_token_ms: 1120,
          first_output_ms: 100,
          first_output_kind: 'text',
          duration_ms: 345,
          request_id: 'text-request',
          session_id: '=audit-session-001',
          user_agent: '',
          ip_address: '',
        },
        {
          created_at: '2026-08-01T00:01:00Z',
          model: 'gpt-image',
          input_tokens: 1,
          output_tokens: 0,
          cache_read_tokens: 0,
          cache_creation_tokens: 0,
          input_cost: 0,
          output_cost: 0,
          cache_read_cost: 0,
          cache_creation_cost: 0,
          rate_multiplier: 1,
          account_rate_multiplier: 1,
          total_cost: 0.2,
          actual_cost: 0.2,
          first_token_ms: null,
          last_token_ms: null,
          first_output_ms: 220,
          first_output_kind: 'image',
          duration_ms: 500,
          request_id: 'image-request',
          session_id: null,
          user_agent: '',
          ip_address: '',
        },
      ],
    })

    const wrapper = mount(UsageView, {
      global: {
        stubs: {
          AppLayout: AppLayoutStub,
          UsageStatsCards: true,
          UsageFilters: UsageFiltersStub,
          UsageTable: true,
          UsageExportProgress: true,
          UsageCleanupDialog: true,
          UserBalanceHistoryModal: true,
          AuditLogModal: true,
          Pagination: true,
          Select: true,
          DateRangePicker: true,
          Icon: true,
          TokenUsageTrend: true,
          ModelDistributionChart: true,
          GroupDistributionChart: true,
          EndpointDistributionChart: true,
          UserTokenRanking: true,
          OpsErrorLogTable: true,
          OpsErrorDetailModal: true,
        },
      },
    })

    await (wrapper.vm as any).exportToExcel()

    const headers = aoaToSheet.mock.calls[0][0][0] as string[]
    const rows = sheetAddAoa.mock.calls[0][1] as unknown[][]
    const requestedModelIndex = headers.indexOf('Requested model')
    const firstByteIndex = headers.indexOf('usage.latencyFirstByte')
    const firstTokenIndex = headers.indexOf('usage.latencyFirstToken')
    const firstOutputIndex = headers.indexOf('usage.latencyFirstOutput')
    const firstOutputKindIndex = headers.indexOf('usage.latencyFirstOutputKind')
    const durationIndex = headers.indexOf('usage.duration')
    const tpsIndex = headers.indexOf('usage.averageTps')
    const unavailableReasonIndex = headers.indexOf('usage.averageTpsNote')
    const sessionIDIndex = headers.indexOf('Session ID')

    expect(headers.slice(requestedModelIndex, requestedModelIndex + 4)).toEqual([
      'Requested model',
      'Sent upstream model',
      'Upstream response model',
      'Upstream model mismatch',
    ])
    expect(rows[0].slice(requestedModelIndex, requestedModelIndex + 4)).toEqual([
      'gpt-text',
      'gpt-text-upstream',
      'gpt-text-response',
      'Yes',
    ])
    expect(firstByteIndex).toBeGreaterThan(-1)
    expect(firstTokenIndex).toBe(firstByteIndex + 1)
    expect(rows[0][firstByteIndex]).toBe(30)
    expect(rows[1][firstByteIndex]).toBe('')
    expect(firstOutputIndex).toBe(firstTokenIndex + 1)
    expect(firstOutputKindIndex).toBe(firstOutputIndex + 1)
    expect(durationIndex).toBe(firstOutputKindIndex + 1)
    expect(tpsIndex).toBe(durationIndex + 1)
    expect(unavailableReasonIndex).toBe(tpsIndex + 1)
    expect(rows).toHaveLength(2)
    expect(rows[0].slice(firstTokenIndex, unavailableReasonIndex + 1)).toEqual([120, 100, 'text', 345, 57.971014492753625, 'usage.averageTpsIncomplete'])
    expect(rows[1].slice(firstTokenIndex, unavailableReasonIndex + 1)).toEqual(['', 220, 'image', 500, '', 'usage.timingUnavailableNoTextTokens'])
    expect(sessionIDIndex).toBeGreaterThan(-1)
    expect(rows[0][sessionIDIndex]).toBe('=audit-session-001')
    expect(rows[1][sessionIDIndex]).toBe('')
    expect(saveAs).toHaveBeenCalledOnce()

    wrapper.unmount()
  })

  it('exports numeric image and text cost components', async () => {
    adminUsageList.mockResolvedValueOnce({
      total: 2,
      items: [
        { input_cost: 0.001, image_input_cost: 0.020, image_output_cost: 0.120, total_cost: 0.141 },
        { output_cost: 0.003, cache_read_cost: 0.002, cache_creation_cost: 0.004, total_cost: 0.009 },
      ],
    })
    const wrapper = mountRouteFilteredUsageView()
    await (wrapper.vm as any).exportToExcel()

    const headers = aoaToSheet.mock.calls[0][0][0] as string[]
    const rows = sheetAddAoa.mock.calls[0][1] as unknown[][]
    const costColumns = [
      'admin.usage.inputCost', 'admin.usage.outputCost', 'usage.imageInputCost',
      'usage.imageOutputCost', 'admin.usage.cacheReadCost', 'admin.usage.cacheCreationCost',
    ].map(header => headers.indexOf(header))
    expect(rows.map(row => costColumns.map(column => row[column]))).toEqual([
      [0.001, 0, 0.020, 0.120, 0, 0],
      [0, 0.003, 0, 0, 0.002, 0.004],
    ])
  })
})

// xlsx@0.20.3 由 frontend/third-party/xlsx-0.20.3.tgz 提供(Apache-2.0,
// dependencies: {},见 SECURITY.md《Dependency Audit Exceptions》)。
// 该版本已修复 CVE-2023-30533 / CVE-2024-22363,因此不再需要任何审计例外;
// 例外现在只能通过 .github/audit-exceptions.yml 登记,并由
// tools/check_pnpm_audit_exceptions.py 强制执行。
// 本测试守护三条不变量:仓库源码只用 writer API、package.json 不再 pin 例外、
// 例外清单里没有 xlsx。改动任一侧都需重新评估该依赖。
describe('UsageView xlsx audit exception', () => {
  const here = dirname(fileURLToPath(import.meta.url))
  // spec lives at <frontend>/src/views/admin/__tests__/
  const frontendRoot = resolve(here, '../../../..')
  const srcRoot = resolve(frontendRoot, 'src')
  const packageJsonPath = resolve(frontendRoot, 'package.json')
  const auditExceptionsPath = resolve(frontendRoot, '../.github/audit-exceptions.yml')
  // 守卫文件自身不参与扫描:否则它会命中自己的正则字面量。
  const guardFile = resolve(here, 'UsageView.spec.ts')

  // 6.1(a) 只允许 writer API。解析入口:模块导出的 read/readFile* 以及
  // utils.sheet_to_*;动态 import('xlsx') 是导出路径,必须保留,故不在其中。
  const XLSX_SPECIFIER = /['"]xlsx['"]/
  const XLSX_PARSE_PATTERNS = [
    /XLSX\s*\.\s*read[A-Za-z]*\s*\(/,
    /\breadFile[A-Za-z]*\s*\(/,
    /\bsheet_to_[A-Za-z0-9_]+\s*\(/,
  ]

  const collectSourceFiles = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const fullPath = resolve(dir, entry.name)
      if (entry.isDirectory()) {
        return entry.name === '__tests__' ? [] : collectSourceFiles(fullPath)
      }
      if (!entry.isFile() || !/\.(ts|vue)$/.test(entry.name)) return []
      return fullPath === guardFile ? [] : [fullPath]
    })

  it('parses no spreadsheet input anywhere under frontend/src', async () => {
    const offenders: string[] = []
    const files = collectSourceFiles(srcRoot)
    // Bound parallel reads so WSL-mounted sources do not serialize every file
    // behind filesystem latency or exhaust descriptors on larger source trees.
    for (let offset = 0; offset < files.length; offset += 32) {
      const sources = await Promise.all(files.slice(offset, offset + 32).map(async (file) => ({
        file,
        source: await readFile(file, 'utf8'),
      })))
      for (const { file, source } of sources) {
        if (!XLSX_SPECIFIER.test(source)) continue
        for (const pattern of XLSX_PARSE_PATTERNS) {
          if (pattern.test(source)) {
            offenders.push(`${relative(frontendRoot, file)}: ${pattern.source}`)
          }
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('pins no audit exceptions in frontend/package.json', () => {
    const pkg = JSON.parse(readFileSync(packageJsonPath, 'utf8'))
    expect(pkg.pnpm?.auditConfig?.ignoreCves ?? []).toEqual([])
    expect(pkg.dependencies.xlsx).toBe('file:third-party/xlsx-0.20.3.tgz')
  })

  it('keeps xlsx out of the audit exception ledger', () => {
    const ledger = readFileSync(auditExceptionsPath, 'utf8')
    expect(ledger).toMatch(/^version:\s*1$/m)
    expect(ledger).not.toMatch(/\bxlsx\b/i)
  })

describe('admin UsageView Excel export buffer output', () => {
	beforeEach(() => {
		vi.useFakeTimers()
		list.mockReset().mockResolvedValue({ items: [], total: 0, pages: 0 })
		adminUsageList.mockReset().mockResolvedValue({
			items: [{
				id: 1,
				created_at: '2026-08-04T00:00:00Z',
				user: { id: 7, email: 'alice@test.com', username: 'Alice' },
				model: 'gpt-5.6-sol',
				upstream_model: 'gpt-5.5',
				upstream_response_model: 'gpt-5.4',
				upstream_model_mismatch: true,
				request_type: 'sync',
				input_tokens: 1,
				output_tokens: 1,
				cache_read_tokens: 0,
				cache_creation_tokens: 0,
				duration_ms: 10,
			}],
			total: 1,
			pages: 1,
		})
		getStats.mockReset().mockResolvedValue({
			total_requests: 0, total_input_tokens: 0, total_output_tokens: 0,
			total_cache_tokens: 0, total_tokens: 0, total_cost: 0, total_actual_cost: 0, average_duration_ms: 0,
		})
		getSnapshotV2.mockReset().mockResolvedValue({ trend: [], models: [], groups: [] })
		getModelStats.mockReset().mockResolvedValue({ models: [] })
		aoaToSheet.mockClear()
		sheetAddAoa.mockClear()
		saveAs.mockClear()
		writeWorkbook.mockClear().mockReturnValue(new Uint8Array())
	})

	afterEach(() => {
		vi.useRealTimers()
	})

	it('writes compressed xlsx output with buffer mode to avoid binary-string array conversion', async () => {
		const wrapper = mountRouteFilteredUsageView()
		await (wrapper.vm as any).exportToExcel()
		await flushPromises()

		expect(writeWorkbook).toHaveBeenCalledWith(expect.anything(), {
			bookType: 'xlsx',
			type: 'buffer',
			compression: true,
		})
		expect(saveAs).toHaveBeenCalledTimes(1)
		const [blob, filename] = saveAs.mock.calls[0]
		expect(blob).toBeInstanceOf(Blob)
		expect((blob as Blob).type).toBe(
			'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
		)
		expect(filename).toMatch(/^usage_.*_to_.*\.xlsx$/)
	})

	it('produces a readable ZIP-compressed xlsx payload with SheetJS buffer output', async () => {
		const actualXLSX = await vi.importActual<typeof import('xlsx')>('xlsx')
		const ws = actualXLSX.utils.aoa_to_sheet([
			['Time', 'Model'],
			['2026-12-24T00:00:00Z', 'gpt-5.6-sol'],
		])
		const wb = actualXLSX.utils.book_new()
		actualXLSX.utils.book_append_sheet(wb, ws, 'Usage')

		const output = actualXLSX.write(wb, {
			bookType: 'xlsx',
			type: 'buffer',
			compression: true,
		})

		expect(ArrayBuffer.isView(output)).toBe(true)
		expect(Array.from((output as Uint8Array).slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04])
		expect(Array.from((output as Uint8Array).slice(8, 10))).toEqual([0x08, 0x00])
		const parsed = actualXLSX.read(output, { type: 'array' })
		expect(actualXLSX.utils.sheet_to_json(parsed.Sheets.Usage, { header: 1 })).toEqual([
			['Time', 'Model'],
			['2026-12-24T00:00:00Z', 'gpt-5.6-sol'],
		])
	})
})
})
