import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'

vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ user: { id: 7 } }) }))
const { routeState, routeReplace } = vi.hoisted(() => ({ routeState: { query: {} as Record<string, string>, path: '/usage', hash: '#records' }, routeReplace: vi.fn() }))
vi.mock('vue-router', () => ({ useRoute: () => routeState, useRouter: () => ({ replace: routeReplace }) }))

import UsageView from '../UsageView.vue'
import Select, { type SelectOption } from '@/components/common/Select.vue'
import DateRangePicker from '@/components/common/DateRangePicker.vue'
import IpGeoBatchToolbar from '@/components/common/IpGeoBatchToolbar.vue'
import Pagination from '@/components/common/Pagination.vue'
import RefreshControl from '@/components/common/RefreshControl.vue'
import UsageTable from '@/components/admin/usage/UsageTable.vue'
import UserErrorRequestsTable from '@/components/user/UserErrorRequestsTable.vue'

const {
  query,
  getStats,
  getDashboardModels,
  getDashboardSnapshotV2,
  listMyErrorRequests,
  list,
  getAvailable,
  showError,
  showWarning,
  showSuccess,
  showInfo,
} = vi.hoisted(() => ({
  query: vi.fn(),
  getStats: vi.fn(),
  getDashboardModels: vi.fn(),
  getDashboardSnapshotV2: vi.fn(),
  listMyErrorRequests: vi.fn(),
  list: vi.fn(),
  getAvailable: vi.fn(),
  showError: vi.fn(),
  showWarning: vi.fn(),
  showSuccess: vi.fn(),
  showInfo: vi.fn(),
}))

const messages: Record<string, string> = {
  'admin.dashboard.timeRange': 'Time range',
  'admin.dashboard.granularity': 'Granularity',
  'admin.dashboard.day': 'Day',
  'admin.dashboard.hour': 'Hour',
  'admin.users.columnSettings': 'Columns',
  'admin.usage.group': 'Group',
  'admin.usage.billingType': 'Billing type',
  'admin.usage.billingMode': 'Billing mode',
  'admin.usage.allTypes': 'All types',
  'admin.usage.allBillingTypes': 'All billing types',
  'admin.usage.billingTypeBalance': 'Balance',
  'admin.usage.billingTypeSubscription': 'Subscription',
  'admin.usage.allBillingModes': 'All billing modes',
  'admin.usage.billingModeToken': 'Token',
  'admin.usage.billingModePerRequest': 'Per request',
  'admin.usage.billingModeImage': 'Image',
  'admin.usage.allGroups': 'All groups',
  'admin.usage.allModels': 'All models',
  'usage.allApiKeys': 'All API Keys',
  'usage.errors.allKeys': 'All API Keys',
  'usage.tabs.usage': 'Usage records',
  'usage.tabs.errors': 'Error records',
  'usage.apiKeyFilter': 'API Key',
  'usage.model': 'Model',
  'usage.type': 'Type',
  'usage.ws': 'WS',
  'usage.stream': 'Stream',
  'usage.sync': 'Sync',
  'usage.compactionFilter': 'Request Kind',
  'usage.allCompactionTypes': 'All Requests',
  'usage.compactionOnly': 'Compaction Only',
  'usage.exporting': 'Exporting',
  'usage.exportCsv': 'Export CSV',
  'usage.failedToLoad': 'Failed to load',
  'usage.noDataToExport': 'No data',
  'usage.preparingExport': 'Preparing export',
  'usage.exportSuccess': 'Export success',
  'usage.exportFailed': 'Export failed',
  'usage.exportRateLimited': 'Rate limited',
  'common.refresh': 'Refresh',
  'common.reset': 'Reset',
}

vi.mock('@/api', () => ({
  usageAPI: {
    query,
    getStats,
    getDashboardModels,
    getDashboardSnapshotV2,
    listMyErrorRequests,
  },
  keysAPI: {
    list,
  },
  userGroupsAPI: {
    getAvailable,
  },
}))

const appStoreState = vi.hoisted(() => ({
  cachedPublicSettings: { allow_user_view_error_requests: true } as Record<string, unknown>,
}))

vi.mock('@/stores/app', () => ({
  useAppStore: () => ({
    showError, showWarning, showSuccess, showInfo,
    get cachedPublicSettings() {
      return appStoreState.cachedPublicSettings
    },
  }),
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

const simpleStub = { template: '<div><slot /></div>' }
const chartStub = { template: '<div />' }

const usageLog = {
  id: 1,
  request_id: 'req-user-export',
  actual_cost: 0.092883,
  total_cost: 0.092883,
  rate_multiplier: 1,
  service_tier: 'priority',
  requested_service_tier: 'priority',
  response_service_tier: 'provider-tier',
  input_cost: 0.020285,
  output_cost: 0.00303,
  cache_creation_cost: 0.000001,
  cache_read_cost: 0.069568,
  input_tokens: 4057,
  output_tokens: 101,
  cache_creation_tokens: 4,
  cache_read_tokens: 278272,
  cache_creation_5m_tokens: 0,
  cache_creation_1h_tokens: 0,
  image_count: 0,
  image_size: null,
  timing_version: 1,
  is_complete: true,
  first_token_ms: 12,
  last_token_ms: 300,
  first_output_ms: 12,
  first_output_kind: 'text',
  duration_ms: 345,
  created_at: '2026-03-08T00:00:00Z',
  model: 'gpt-5.4',
  reasoning_effort: null,
  ip_address: '203.0.113.10',
  api_key: { name: 'demo-key' },
  billing_mode: 'token',
  request_type: 'sync',
  stream: false,
  native_compaction_v2: false,
}

enableAutoUnmount(afterEach)

function mountUsageView() {
  return mount(UsageView, {
    attachTo: document.body,
    global: {
      stubs: {
        AppLayout: simpleStub,
        Pagination: true,
        Select: true,
        DateRangePicker: true,
        Icon: true,
        UsageTable: { ...chartStub, props: { columns: Array, showServiceTier: Boolean, modelMetadata: Boolean } },
        UserErrorRequestsTable: { ...chartStub, props: { workspace: Boolean } },
      },
    },
  })
}

function expectNoStatisticsRequests() {
  expect(getStats).not.toHaveBeenCalled()
  expect(getDashboardModels).not.toHaveBeenCalled()
  expect(getDashboardSnapshotV2).not.toHaveBeenCalled()
}

describe('user UsageView', () => {
  afterEach(expectNoStatisticsRequests)

  it('keeps historical columns with request metadata under the model and strips obsolete record links', async () => {
    routeState.query = { record: '123', api_key_id: '9' }
    const wrapper = mountUsageView()
    await flushPromises()
    expect(wrapper.findComponent(UsageTable).props('columns').map((column: { key: string }) => column.key)).toEqual([
      'api_key', 'model', 'endpoint', 'ip_address', 'group', 'stream', 'billing_mode', 'tokens', 'cost', 'latency', 'created_at',
    ])
    expect(wrapper.findComponent(UsageTable).props('modelMetadata')).toBe(true)
    expect(routeReplace).toHaveBeenCalledWith({ path: '/usage', query: { api_key_id: '9' }, hash: '#records' })
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="usage-records-panel"]').isVisible()).toBe(true)
    expect(wrapper.find('[data-testid="usage-charts-panel"]').exists()).toBe(false)
    wrapper.unmount()
  })

  beforeEach(() => {
    localStorage.removeItem('user-usage-restored-v2-hidden-columns:7:self')
    routeState.query = {}; routeReplace.mockReset()
    query.mockReset()
    getStats.mockReset()
    getDashboardModels.mockReset()
    getDashboardSnapshotV2.mockReset()
    listMyErrorRequests.mockReset()
    list.mockReset()
    getAvailable.mockReset()
    showError.mockReset()
    showWarning.mockReset()
    showSuccess.mockReset()
    showInfo.mockReset()

    query.mockResolvedValue({ items: [usageLog], total: 1, pages: 1 })
    listMyErrorRequests.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20, pages: 0 })
    list.mockResolvedValue({ items: [{ id: 1, name: 'demo-key' }], total: 1, page: 1, page_size: 100, pages: 1 })
    getAvailable.mockResolvedValue([{ id: 1, name: 'default' }])
  })

  it('feeds the header batch action with IPs from the active records tab', async () => {
    listMyErrorRequests.mockResolvedValue({ items: [{ id: 8, client_ip: '198.51.100.2' }], total: 1, pages: 1 })
    const wrapper = mountUsageView()
    await flushPromises()
    const header = wrapper.get('[data-testid="usage-date-range"]')
    expect(header.getComponent(IpGeoBatchToolbar).props('ips')).toEqual(['203.0.113.10'])

    await wrapper.findAll('[role="tab"]').find(tab => tab.text() === 'Error records')!.trigger('click')
    await flushPromises()
    expect(header.getComponent(IpGeoBatchToolbar).props('ips')).toEqual(['198.51.100.2'])
  })

  it('ignores a stale error-records response after a newer request completes', async () => {
    let resolveFirst!: (value: any) => void
    let resolveSecond!: (value: any) => void
    listMyErrorRequests
      .mockReturnValueOnce(new Promise((resolve) => { resolveFirst = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveSecond = resolve }))
    const wrapper = mountUsageView()
    await flushPromises()
    await wrapper.findAll('[role="tab"]').find(tab => tab.text() === 'Error records')!.trigger('click')
    await flushPromises()
    ;(wrapper.vm as any).loadErrors()
    resolveSecond({ items: [{ id: 2, client_ip: '198.51.100.2' }], total: 1, pages: 1 })
    await flushPromises()
    resolveFirst({ items: [{ id: 1, client_ip: '198.51.100.1' }], total: 1, pages: 1 })
    await flushPromises()

    expect((wrapper.vm as any).errorRows.map((row: any) => row.id)).toEqual([2])
    expect((wrapper.vm as any).errorLoading).toBe(false)
    wrapper.unmount()
  })

  it('preserves historical filters, dates, pagination and column drafts between record modes', async () => {
    const wrapper = mountUsageView()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.filters.model = 'selected-model'
    vm.pagination.page = 4
    vm.startDate = '2026-10-01'
    vm.endDate = '2026-10-10'
    vm.toggleColumn('model')
    const dates = wrapper.findComponent(DateRangePicker).vm

    for (const tab of ['Error records', 'Usage records']) {
      await wrapper.findAll('.usage-detail-tabs button').find(button => button.text() === tab)!.trigger('click')
      await flushPromises()
      expect(wrapper.get('[data-testid="usage-records-panel"]').isVisible()).toBe(true)
      expect(vm.filters.model).toBe('selected-model')
      expect(vm.pagination.page).toBe(4)
      expect(vm.startDate).toBe('2026-10-01')
      expect(vm.endDate).toBe('2026-10-10')
      expect(vm.hiddenColumns.has('model')).toBe(true)
      expect(wrapper.findComponent(DateRangePicker).vm).toBe(dates)
    }
    expectNoStatisticsRequests()
  })

  it('shows only the selected historical or error list with appropriate date controls', async () => {
    const wrapper = mountUsageView()
    await flushPromises()
    expect(wrapper.get('.usage-detail-tabs').classes()).not.toContain('border-b')
    expect(wrapper.findAll('[role="tablist"]')).toHaveLength(1)
    expect(wrapper.findAll('.usage-detail-tabs [role="tab"]')).toHaveLength(2)
    expect(wrapper.find('[data-tab="live"], [data-testid="live-panel"]').exists()).toBe(false)
    for (let cycle = 0; cycle < 2; cycle++) {
      for (const tab of ['Error records', 'Usage records']) {
        await wrapper.findAll('.usage-detail-tabs button').find(button => button.text() === tab)!.trigger('click')
        await flushPromises()
        expect(wrapper.findAll('.usage-detail-tabs [aria-selected="true"]').map(button => button.text())).toEqual([tab])
        expect(wrapper.findComponent(UsageTable).exists()).toBe(tab === 'Usage records')
        expect(wrapper.findComponent(UserErrorRequestsTable).exists()).toBe(tab === 'Error records')
        expect(wrapper.get('.usage-date').isVisible()).toBe(true)
        expect(wrapper.findAll('[data-testid="usage-column-settings"]')).toHaveLength(1)
      }
    }
    expect(wrapper.find('[data-testid="usage-charts-panel"]').exists()).toBe(false)
    expectNoStatisticsRequests()
  })

  // UI audit requirement: history uses its existing Refresh/Reset actions and
  // never adds an extra auto-refresh row or polling timer.
  it('refreshes history only on demand', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    const wrapper = mountUsageView()
    try {
      await flushPromises()
      expect(wrapper.find('.usage-history-refresh').exists()).toBe(false)
      expect(wrapper.findComponent(RefreshControl).exists()).toBe(false)
      expect(wrapper.findAll('button').filter(button => button.text() === 'Refresh')).toHaveLength(1)
      expect(wrapper.findAll('button').filter(button => button.text() === 'Reset')).toHaveLength(1)
      expect(query).toHaveBeenCalledTimes(1)

      query.mockClear()
      query.mockResolvedValue({ items: [{ ...usageLog, id: 2 }, usageLog], total: 2, pages: 1 })
      await vi.advanceTimersByTimeAsync(180_000)
      await flushPromises()
      expect(query).not.toHaveBeenCalled()
      expect((wrapper.vm as any).usageLogs.map((row: { id: number }) => row.id)).toEqual([1])

      await wrapper.findAll('button').find(button => button.text() === 'Refresh')!.trigger('click')
      await flushPromises()
      expect(query).toHaveBeenCalledTimes(1)
      expect(query).toHaveBeenCalledWith(expect.objectContaining({ snapshot_max_id: 'new' }), expect.anything())
      expect((wrapper.vm as any).usageLogs.map((row: { id: number }) => row.id)).toEqual([2, 1])
    } finally {
      wrapper.unmount()
      vi.useRealTimers()
    }
  })

  it('keeps the paging snapshot until the existing manual Refresh action requests current records', async () => {
    query.mockResolvedValue({ items: [usageLog], total: 41, pages: 3, snapshot_max_id: 100 })
    const wrapper = mountUsageView()
    await flushPromises()
    query.mockClear()

    ;(wrapper.vm as any).handlePageChange(2)
    await flushPromises()
    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({ page: 2, snapshot_max_id: 100 }), expect.anything()
    )

    query.mockClear()
    await wrapper.findAll('button').find(button => button.text() === 'Refresh')!.trigger('click')
    await flushPromises()
    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({ page: 2, snapshot_max_id: 'new' }), expect.anything()
    )
    wrapper.unmount()
  })

  it('keeps the column menu outside the table card and supports multiple choices, Escape and outside clicks', async () => {
    routeState.query = { record: '1' }
    const wrapper = mountUsageView()
    await flushPromises()
    await wrapper.get('[data-testid="usage-column-settings"]').trigger('click')
    await flushPromises()
    const menu = document.body.querySelector<HTMLElement>('[data-testid="usage-column-menu"]')!
    expect(menu).not.toBeNull()
    expect(wrapper.element.contains(menu)).toBe(false)
    expect(menu.querySelector('[data-testid="usage-column-toggle-reasoning_effort"]')).toBeNull()
    expect(menu.style.position).toBe('fixed')
    menu.querySelector<HTMLElement>('[data-testid="usage-column-toggle-api_key"]')!.click()
    menu.querySelector<HTMLElement>('[data-testid="usage-column-toggle-model"]')!.click()
    await flushPromises()
    expect(document.body.querySelector('[data-testid="usage-column-menu"]')).toBe(menu)
    expect(wrapper.findComponent(UsageTable).props('columns').map((column: { key: string }) => column.key)).not.toContain('api_key')
    expect(wrapper.findComponent(UsageTable).props('columns').map((column: { key: string }) => column.key)).not.toContain('model')
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    // The real dropdown stays mounted until its leave transition completes.
    await vi.waitFor(() => {
      expect(document.body.querySelector('[data-testid="usage-column-menu"]')).toBeNull()
    })
    await wrapper.get('[data-testid="usage-column-settings"]').trigger('click')
    expect(document.body.querySelector('[data-testid="usage-column-menu"]')).not.toBeNull()
    document.body.click()
    await vi.waitFor(() => {
      expect(document.body.querySelector('[data-testid="usage-column-menu"]')).toBeNull()
    })
    wrapper.unmount()
  })

  it('opens the historical list immediately and loads no redundant statistics', async () => {
    const wrapper = mountUsageView()
    await flushPromises()

    expect(wrapper.findComponent(UsageTable).props('columns').map((column: { key: string }) => column.key)).toContain('latency')
    expect(wrapper.findComponent(UsageTable).props('columns').map((column: { key: string }) => column.key)).not.toContain('service_tier')
    expect(wrapper.findComponent(UsageTable).props('showServiceTier')).toBeFalsy()
    expect(query).toHaveBeenCalled()
    expect(wrapper.findComponent(UsageTable).isVisible()).toBe(true)
    expect(wrapper.find('[data-testid="usage-charts-panel"]').exists()).toBe(false)
    expect(wrapper.find('.workspace-tabs').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Granularity')
    expectNoStatisticsRequests()
    expect(list).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledWith(1, 100)
    expect(getAvailable).toHaveBeenCalled()
  })

  it('keeps the historical pagination card outside the table when no records match', async () => {
    query.mockResolvedValue({ items: [], total: 0, pages: 0 })
    const wrapper = mountUsageView()
    await flushPromises()
    const pager = wrapper.findComponent(Pagination)
    expect(pager.exists()).toBe(true)
    expect(pager.props('total')).toBe(0)
    expect(pager.classes()).toContain('workspace-fixed')
    expect(wrapper.findComponent(UsageTable).element.contains(pager.element)).toBe(false)
    wrapper.unmount()
  })

  it('suggests loaded models and filters an off-page model without a statistics request', async () => {
    const wrapper = mountUsageView()
    await flushPromises()
    const modelSelect = wrapper.findAllComponents(Select).find(select =>
      select.props('options').some((option: SelectOption) => option.label === 'All models'))!
    expect(modelSelect.props()).toMatchObject({ searchable: true, creatable: true, clearable: true })
    expect(modelSelect.props('options')).toContainEqual({ value: 'gpt-5.4', label: 'gpt-5.4' })
    query.mockResolvedValue({ items: [], total: 0, pages: 0 })
    query.mockClear()
    modelSelect.vm.$emit('update:modelValue', 'off-page-model')
    modelSelect.vm.$emit('change', 'off-page-model')
    await flushPromises()
    expect(query).toHaveBeenCalledWith(expect.objectContaining({ model: 'off-page-model', page: 1 }), expect.anything())
    expect(modelSelect.props('options')).toContainEqual({ value: 'off-page-model', label: 'off-page-model' })
    await (wrapper.vm as any).refreshData()
    expect(query).toHaveBeenLastCalledWith(expect.objectContaining({ model: 'off-page-model' }), expect.anything())
    modelSelect.vm.$emit('update:modelValue', null)
    modelSelect.vm.$emit('change', null)
    await flushPromises()
    expect(query).toHaveBeenLastCalledWith(expect.objectContaining({ model: null, page: 1 }), expect.anything())
    expectNoStatisticsRequests()
  })

  it('includes API keys after the first page in both record filters and queries by the selected key', async () => {
    const firstPageKeys = Array.from({ length: 100 }, (_, index) => ({
      id: index + 1,
      name: `key-${index + 1}`,
    }))
    const laterKey = { id: 101, name: 'key-from-second-page' }
    list
      .mockResolvedValueOnce({ items: firstPageKeys, total: 101, page: 1, page_size: 100, pages: 2 })
      .mockResolvedValueOnce({ items: [laterKey], total: 101, page: 2, page_size: 100, pages: 2 })

    const wrapper = mountUsageView()
    await flushPromises()

    expect(list.mock.calls).toEqual([[1, 100], [2, 100]])
    const usageKeySelect = wrapper.findAllComponents(Select).find((select) =>
      select.props('options').some((option: SelectOption) => option.label === 'All API Keys')
    )!
    expect(usageKeySelect.props('options')).toHaveLength(102)
    expect(usageKeySelect.props('options')).toContainEqual({ value: laterKey.id, label: laterKey.name })

    query.mockClear()
    usageKeySelect.vm.$emit('update:modelValue', laterKey.id)
    usageKeySelect.vm.$emit('change', laterKey.id)
    await flushPromises()

    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({ api_key_id: laterKey.id, page: 1 }),
      expect.anything()
    )

    await wrapper.findAll('button').find((button) => button.text() === 'Error records')!.trigger('click')
    await flushPromises()

    const errorKeySelect = wrapper.findAllComponents(Select).find((select) =>
      select.props('options').some((option: SelectOption) => option.label === 'All API Keys')
    )!
    expect(errorKeySelect.props('options')).toHaveLength(102)
    expect(errorKeySelect.props('options')).toContainEqual({ value: laterKey.id, label: laterKey.name })

    listMyErrorRequests.mockClear()
    errorKeySelect.vm.$emit('update:modelValue', laterKey.id)
    errorKeySelect.vm.$emit('change', laterKey.id)
    await flushPromises()

    expect(listMyErrorRequests).toHaveBeenCalledWith(
      expect.objectContaining({ api_key_id: laterKey.id, page: 1 })
    )
    expect(list).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })

  it('filters local security audit refusals through the user usage API', async () => {
    const wrapper = mountUsageView()
    await flushPromises()
    await wrapper.findAll('button').find((button) => button.text() === 'Error records')!.trigger('click')
    await flushPromises()
    const category = wrapper.findAllComponents(Select).find((select) =>
      select.props('options').some((option: SelectOption) => option.value === 'security_audit'))!
    expect(category).toBeDefined()
    listMyErrorRequests.mockClear()
    category.vm.$emit('update:modelValue', 'security_audit')
    category.vm.$emit('change', 'security_audit')
    await flushPromises()
    expect(listMyErrorRequests).toHaveBeenCalledWith(expect.objectContaining({ category: 'security_audit', page: 1 }))
    wrapper.unmount()
  })

  it('does not request another API key page when the user has no keys', async () => {
    list.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 100, pages: 0 })

    const wrapper = mountUsageView()
    await flushPromises()

    expect(list.mock.calls).toEqual([[1, 100]])
    const keySelect = wrapper.findAllComponents(Select).find((select) =>
      select.props('options').some((option: SelectOption) => option.label === 'All API Keys')
    )!
    expect(keySelect.props('options')).toEqual([{ value: null, label: 'All API Keys' }])
    expect(getAvailable).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('stops loading API keys when a later page is empty despite an outdated page count', async () => {
    const firstPageKeys = Array.from({ length: 100 }, (_, index) => ({
      id: index + 1,
      name: `key-${index + 1}`,
    }))
    list
      .mockResolvedValueOnce({ items: firstPageKeys, total: 201, page: 1, page_size: 100, pages: 3 })
      .mockResolvedValueOnce({ items: [], total: 201, page: 2, page_size: 100, pages: 3 })

    const wrapper = mountUsageView()
    await flushPromises()

    expect(list.mock.calls).toEqual([[1, 100], [2, 100]])
    const keySelect = wrapper.findAllComponents(Select).find((select) =>
      select.props('options').some((option: SelectOption) => option.label === 'All API Keys')
    )!
    expect(keySelect.props('options')).toHaveLength(101)
    expect(keySelect.props('options')).toContainEqual({ value: 100, label: 'key-100' })
    wrapper.unmount()
  })

  it('propagates and resets the native compaction filter across page requests', async () => {
    const wrapper = mountUsageView()
    await flushPromises()

    expect((wrapper.vm as any).compactionOptions).toEqual([
      { value: null, label: 'All Requests' },
      { value: true, label: 'Compaction Only' },
    ])

    query.mockClear()
    getStats.mockClear()
    getDashboardModels.mockClear()
    getDashboardSnapshotV2.mockClear()

    ;(wrapper.vm as any).filters.native_compaction_v2 = true
    ;(wrapper.vm as any).applyFilters()
    await flushPromises()

    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({ native_compaction_v2: true }),
      expect.anything()
    )

    query.mockClear()
    getStats.mockClear()
    getDashboardModels.mockClear()
    getDashboardSnapshotV2.mockClear()

    ;(wrapper.vm as any).resetFilters()
    await flushPromises()

    expect((wrapper.vm as any).filters.native_compaction_v2).toBeNull()
    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({ native_compaction_v2: null }),
      expect.anything()
    )
  })

  it('exports csv with current filters and without admin-only fields', async () => {
    const wrapper = mountUsageView()
    await flushPromises()
    ;(wrapper.vm as any).filters.native_compaction_v2 = true

    let exportedBlob: Blob | null = null
    let csvContent = ''
    const OriginalBlob = globalThis.Blob
    vi.stubGlobal('Blob', vi.fn(function (parts: BlobPart[], options?: BlobPropertyBag) {
      csvContent = parts.map((part) => String(part)).join('')
      return new OriginalBlob(parts, options)
    }))
    const originalCreateObjectURL = window.URL.createObjectURL
    const originalRevokeObjectURL = window.URL.revokeObjectURL
    window.URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      exportedBlob = blob as Blob
      return 'blob:usage-export'
    }) as typeof window.URL.createObjectURL
    window.URL.revokeObjectURL = vi.fn(() => {}) as typeof window.URL.revokeObjectURL
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    query.mockResolvedValueOnce({ items: [
      { ...usageLog, first_byte_ms: 3 },
      { ...usageLog, request_type: 'stream', stream: true, output_tokens: 550, image_output_tokens: 30, audio_output_tokens: 20, first_token_ms: 9990, last_token_ms: 9991, duration_ms: 10000, is_complete: false },
      { ...usageLog, output_tokens: 0 },
    ], total: 3, pages: 1 })
    await (wrapper.vm as any).exportToCSV()

    expect(exportedBlob).not.toBeNull()
    expect(query).toHaveBeenCalledWith(expect.objectContaining({
      page_size: 1000,
      sort_by: 'created_at',
      sort_order: 'desc',
      native_compaction_v2: true,
    }))
    expect(clickSpy).toHaveBeenCalled()
    expect(showSuccess).toHaveBeenCalled()
    expect(csvContent.startsWith('\uFEFF')).toBe(true)
    expect(csvContent.slice(1).split('\n').slice(0, 2).join('\n')).toBe([
      'Time,API Key Name,Model,Reasoning Effort,Inbound Endpoint,IP Address,Type,Billing Mode,Input Tokens,Output Tokens,Cache Read Tokens,Cache Creation Tokens,Rate Multiplier,Billed Cost,Original Cost,First Byte (ms),First Token (ms),First Output (ms),First Output Kind,Duration (ms),Average TPS,Average TPS note',
      '2026-03-08T00:00:00Z,demo-key,gpt-5.4,"\'-",,203.0.113.10,Sync,Token,4057,101,278272,4,1,0.09288300,0.09288300,3,12,12,text,345,292.7536231884058,',
    ].join('\n'))
    expect(csvContent.split('\n')[2].split(',').slice(-2)).toEqual(['50', 'usage.averageTpsIncomplete'])
    expect(csvContent.split('\n')[3].split(',').slice(-2)).toEqual(['', 'usage.timingUnavailableNoTextTokens'])
    expect(csvContent).toContain('IP Address')
    expect(csvContent).toContain('203.0.113.10')
    expect(csvContent).toContain('Billed Cost')
    expect(csvContent).toContain('Original Cost')
    expect(csvContent).not.toContain('Upstream Endpoint')
    expect(csvContent).not.toContain('account_cost')
    expect(csvContent).not.toContain('account_rate_multiplier')

    window.URL.createObjectURL = originalCreateObjectURL
    window.URL.revokeObjectURL = originalRevokeObjectURL
    vi.unstubAllGlobals()
    clickSpy.mockRestore()
  })

  it('keeps the initial filters, sort, and filename while exporting multiple pages', async () => {
    const pageResponse = { items: [usageLog], total: 1001, pages: 2 }
    query.mockResolvedValue(pageResponse)
    const wrapper = mountUsageView()
    await flushPromises()

    const datePicker = wrapper.findComponent(DateRangePicker)
    datePicker.vm.$emit('change', { startDate: '2026-03-01', endDate: '2026-03-08', preset: null })
    await flushPromises()

    let resolveFirstPage!: (value: typeof pageResponse) => void
    const firstPage = new Promise<typeof pageResponse>((resolve) => { resolveFirstPage = resolve })
    query.mockClear()
    query.mockImplementation((params, options) =>
      !options && params.page === 1 ? firstPage : Promise.resolve(pageResponse)
    )
    const originalCreateObjectURL = window.URL.createObjectURL
    const originalRevokeObjectURL = window.URL.revokeObjectURL
    window.URL.createObjectURL = vi.fn(() => 'blob:usage-export')
    window.URL.revokeObjectURL = vi.fn()
    let filename = ''
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
      filename = this.download
    })

    try {
      await wrapper.findAll('button').find((button) => button.text() === 'Export CSV')!.trigger('click')
      const initialParams = { ...query.mock.calls[0][0] }
      expect(initialParams).toMatchObject({
        page: 1, page_size: 1000, start_date: '2026-03-01', end_date: '2026-03-08',
        sort_by: 'created_at', sort_order: 'desc',
      })

      const keySelect = wrapper.findAllComponents(Select).find((select) =>
        select.props('options').some((option: SelectOption) => option.label === 'All API Keys')
      )!
      keySelect.vm.$emit('update:modelValue', 1)
      keySelect.vm.$emit('change', 1)
      datePicker.vm.$emit('change', { startDate: '2026-04-01', endDate: '2026-04-08', preset: null })
      wrapper.findComponent(UsageTable).vm.$emit('sort', 'actual_cost', 'asc')
      await flushPromises()
      expect(query).toHaveBeenCalledWith(expect.objectContaining({
        api_key_id: 1, start_date: '2026-04-01', end_date: '2026-04-08',
        sort_by: 'actual_cost', sort_order: 'asc',
      }), expect.anything())

      resolveFirstPage(pageResponse)
      await flushPromises()

      const exportCalls = query.mock.calls.filter((call) => call.length === 1)
      expect.soft(exportCalls).toEqual([[initialParams], [{ ...initialParams, page: 2 }]])
      expect.soft(filename).toBe('usage_2026-03-01_to_2026-03-08.csv')
      expect(showSuccess).toHaveBeenCalledWith('Export success')
      expect(showError).not.toHaveBeenCalled()
    } finally {
      window.URL.createObjectURL = originalCreateObjectURL
      window.URL.revokeObjectURL = originalRevokeObjectURL
      clickSpy.mockRestore()
      wrapper.unmount()
    }
  })

  it('waits for Retry-After and retries the same page when export is rate limited', async () => {
    const wrapper = mountUsageView()
    await flushPromises()
    query.mockClear()
    query.mockRejectedValueOnce({ status: 429, code: 'RATE_LIMITED', retry_after_seconds: 2 })
    const originalCreateObjectURL = window.URL.createObjectURL
    const originalRevokeObjectURL = window.URL.revokeObjectURL
    window.URL.createObjectURL = vi.fn(() => 'blob:usage-export') as typeof window.URL.createObjectURL
    window.URL.revokeObjectURL = vi.fn(() => {}) as typeof window.URL.revokeObjectURL
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    vi.useFakeTimers()

    try {
      const exporting = (wrapper.vm as any).exportToCSV()
      await vi.advanceTimersByTimeAsync(1999)
      expect(query).toHaveBeenCalledTimes(1)
      expect(showInfo).toHaveBeenCalledWith('Rate limited')

      await vi.advanceTimersByTimeAsync(1)
      await exporting
      expect(query).toHaveBeenCalledTimes(2)
      expect(query.mock.calls[1]).toEqual(query.mock.calls[0])
      expect(clickSpy).toHaveBeenCalled()
      expect(showSuccess).toHaveBeenCalledWith('Export success')
      expect(showError).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
      window.URL.createObjectURL = originalCreateObjectURL
      window.URL.revokeObjectURL = originalRevokeObjectURL
      clickSpy.mockRestore()
      wrapper.unmount()
    }
  })

  it('fails the export after repeated rate limiting', async () => {
    const wrapper = mountUsageView()
    await flushPromises()
    query.mockClear()
    query.mockRejectedValue({ status: 429, code: 'RATE_LIMITED', retry_after_seconds: 1 })
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    expectConsoleDiagnostic('error', 'CSV Export failed:')
    vi.useFakeTimers()

    try {
      const exporting = (wrapper.vm as any).exportToCSV()
      await vi.advanceTimersByTimeAsync(3000)
      await exporting
      expect(query).toHaveBeenCalledTimes(4)
      expect(clickSpy).not.toHaveBeenCalled()
      expect(showError).toHaveBeenCalledWith('Export failed')
      expect((wrapper.vm as any).exporting).toBe(false)
    } finally {
      vi.useRealTimers()
      clickSpy.mockRestore()
      wrapper.unmount()
    }
  })

  it('exports historical image rows with image billing mode derived from image_count', async () => {
    query.mockResolvedValue({
      items: [
        {
          ...usageLog,
          request_id: 'req-user-export-legacy-image',
          actual_cost: 0.2,
          total_cost: 0.2,
          input_cost: 0,
          output_cost: 0,
          cache_creation_cost: 0,
          cache_read_cost: 0,
          input_tokens: 0,
          output_tokens: 0,
          cache_creation_tokens: 0,
          cache_read_tokens: 0,
          image_count: 1,
          model: 'gpt-image-2',
          billing_mode: null,
          ip_address: null,
        },
      ],
      total: 1,
      pages: 1,
    })

    const wrapper = mountUsageView()
    await flushPromises()

    let csvContent = ''
    const OriginalBlob = globalThis.Blob
    vi.stubGlobal('Blob', vi.fn(function (parts: BlobPart[], options?: BlobPropertyBag) {
      csvContent = parts.map((part) => String(part)).join('')
      return new OriginalBlob(parts, options)
    }))
    const originalCreateObjectURL = window.URL.createObjectURL
    const originalRevokeObjectURL = window.URL.revokeObjectURL
    window.URL.createObjectURL = vi.fn(() => 'blob:usage-export') as typeof window.URL.createObjectURL
    window.URL.revokeObjectURL = vi.fn(() => {}) as typeof window.URL.revokeObjectURL
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    await (wrapper.vm as any).exportToCSV()

    expect(csvContent).toContain('Billing Mode')
    expect(csvContent).toContain('Image')
    expect(csvContent).not.toContain(',Token,0,0,0,0,')

    window.URL.createObjectURL = originalCreateObjectURL
    window.URL.revokeObjectURL = originalRevokeObjectURL
    vi.unstubAllGlobals()
    clickSpy.mockRestore()
  })

  it('collapses secondary usage filters behind moreFilters, tracks collapsed count, and avoids fixed 184px date wrapper', async () => {
    const wrapper = mountUsageView()
    await flushPromises()

    expect(wrapper.get('[data-testid="usage-date-range"]').find('.filter-field--date').exists()).toBe(false)
    expect(wrapper.get('[data-testid="usage-primary-filters"]').findAll('.filter-field')).toHaveLength(4)
    const advanced = wrapper.get('[data-testid="usage-advanced-filters"]')
    expect(advanced.isVisible()).toBe(false)
    expect(wrapper.find('[data-testid="usage-advanced-count"]').exists()).toBe(false)

    await wrapper.get('[data-testid="usage-advanced-toggle"]').trigger('click')
    expect(advanced.isVisible()).toBe(true)

    ;(wrapper.vm as any).filters.native_compaction_v2 = true
    ;(wrapper.vm as any).filters.billing_mode = 'token'
    await flushPromises()

    await wrapper.get('[data-testid="usage-advanced-toggle"]').trigger('click')
    expect(advanced.isVisible()).toBe(false)
    expect(wrapper.get('[data-testid="usage-advanced-count"]').text()).toBe('2')

    ;(wrapper.vm as any).resetFilters()
    await flushPromises()
    expect(wrapper.find('[data-testid="usage-advanced-count"]').exists()).toBe(false)
  })
})

describe('UsageView subscription feature flag', () => {
  afterEach(() => {
    appStoreState.cachedPublicSettings = { allow_user_view_error_requests: true }
  })

  function billingTypeSelect(wrapper: ReturnType<typeof mountUsageView>) {
    return wrapper.findAllComponents(Select).find((select) =>
      select.props('options').some((option: SelectOption) => option.label === 'Subscription')
    )
  }

  it('offers the balance / subscription billing-type filter by default', async () => {
    const wrapper = mountUsageView()
    await flushPromises()

    expect(billingTypeSelect(wrapper)).toBeDefined()
    expect(wrapper.text()).toContain('Billing type')
    wrapper.unmount()
  })

  it('hides the billing-type filter entirely when subscriptions are disabled', async () => {
    appStoreState.cachedPublicSettings = { allow_user_view_error_requests: true, subscription_enabled: false }

    const wrapper = mountUsageView()
    await flushPromises()

    expect(billingTypeSelect(wrapper)).toBeUndefined()
    expect(wrapper.text()).not.toContain('Billing type')
    wrapper.unmount()
  })
})
