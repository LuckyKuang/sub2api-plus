import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { defineComponent } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import OpsSystemLogTable from '../OpsSystemLogTable.vue'
import enLocale from '@/i18n/locales/en'
import zhLocale from '@/i18n/locales/zh'

const mockListSystemLogs = vi.fn()
const mockCleanupSystemLogs = vi.fn()
const mockGetSystemLogSinkHealth = vi.fn()
const mockGetRuntimeLogConfig = vi.fn()
const mockUpdateRuntimeLogConfig = vi.fn()
const mockResetRuntimeLogConfig = vi.fn()
const mockShowError = vi.fn()
const mockShowSuccess = vi.fn()

vi.mock('@/api/admin/ops', () => ({
  opsAPI: {
    listSystemLogs: (...args: any[]) => mockListSystemLogs(...args),
    cleanupSystemLogs: (...args: any[]) => mockCleanupSystemLogs(...args),
    getSystemLogSinkHealth: (...args: any[]) => mockGetSystemLogSinkHealth(...args),
    getRuntimeLogConfig: (...args: any[]) => mockGetRuntimeLogConfig(...args),
    updateRuntimeLogConfig: (...args: any[]) => mockUpdateRuntimeLogConfig(...args),
    resetRuntimeLogConfig: (...args: any[]) => mockResetRuntimeLogConfig(...args),
  },
}))

vi.mock('@/stores', () => ({
  useAppStore: () => ({
    showError: mockShowError,
    showSuccess: mockShowSuccess,
  }),
}))

vi.mock('vue-i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-i18n')>()
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key }),
  }
})

const SelectStub = defineComponent({
  name: 'SelectControlStub',
  props: {
    modelValue: {
      type: [String, Number],
      default: '',
    },
  },
  emits: ['update:modelValue'],
  template: '<div class="select-stub" />',
})

const PaginationStub = defineComponent({
  name: 'PaginationStub',
  template: '<div class="pagination-stub" />',
})

const BaseDialogStub = defineComponent({
  name: 'BaseDialogStub',
  props: {
    show: Boolean,
    title: String,
  },
  emits: ['close'],
  template: '<div v-if="show" data-testid="runtime-config-dialog"><slot /><slot name="footer" /></div>',
})

const runtimeConfig = {
  level: 'info',
  persist_access_logs: false,
  enable_sampling: false,
  sampling_initial: 100,
  sampling_thereafter: 100,
  caller: true,
  stacktrace_level: 'error',
  retention_days: 30,
}

const sinkHealth = {
  queue_depth: 0,
  queue_capacity: 5000,
  dropped_count: 0,
  write_failed_count: 0,
  written_count: 1,
  avg_write_delay_ms: 0,
}

describe('OpsSystemLogTable host support', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    mockListSystemLogs.mockResolvedValue({
      items: [
        {
          id: 1,
          created_at: '2026-07-14T00:10:01Z',
          host: 'api-node-1',
          level: 'warn',
          component: 'app',
          message: 'request failed',
        },
      ],
      total: 1,
      page: 1,
      page_size: 20,
    })
    mockCleanupSystemLogs.mockResolvedValue({ deleted: 1 })
    mockGetSystemLogSinkHealth.mockResolvedValue(sinkHealth)
    mockGetRuntimeLogConfig.mockResolvedValue(runtimeConfig)
    mockUpdateRuntimeLogConfig.mockResolvedValue(runtimeConfig)
    mockResetRuntimeLogConfig.mockResolvedValue(runtimeConfig)
  })

  it('renders the host inside collapsible advanced filters, tracks active count, and sends it with list and cleanup filters', async () => {
    const wrapper = mount(OpsSystemLogTable, {
      attachTo: document.body,
      global: {
        stubs: {
          Select: SelectStub,
          Pagination: PaginationStub,
          BaseDialog: BaseDialogStub,
        },
      },
    })
    await flushPromises()

    expect(wrapper.text()).toContain('api-node-1')
    expect(wrapper.get('[data-testid="ops-system-logs-advanced-panel"]').isVisible()).toBe(false)
    expect(wrapper.find('[data-testid="ops-system-logs-advanced-count"]').exists()).toBe(false)

    await wrapper.get('[data-testid="ops-system-logs-advanced-toggle"]').trigger('click')
    expect(wrapper.get('[data-testid="ops-system-logs-advanced-panel"]').isVisible()).toBe(true)

    const hostLabel = wrapper.findAll('label').find((label) => label.text().includes('admin.ops.systemLogs.host'))
    expect(hostLabel).toBeDefined()
    await hostLabel!.find('input').setValue(' api-node-2 ')
    expect(wrapper.get('[data-testid="ops-system-logs-advanced-count"]').text()).toBe('1')

    const searchButton = wrapper.findAll('button').find((button) => button.text() === 'admin.ops.systemLogs.search')
    expect(searchButton).toBeDefined()
    await searchButton!.trigger('click')
    await flushPromises()

    expect(mockListSystemLogs).toHaveBeenLastCalledWith(expect.objectContaining({ host: 'api-node-2' }))

    const cleanupButton = wrapper.findAll('button').find((button) => button.text() === 'admin.ops.systemLogs.cleanCurrentFilters')
    expect(cleanupButton).toBeDefined()
    await cleanupButton!.trigger('click')
    await flushPromises()

    expect(mockCleanupSystemLogs).toHaveBeenCalledWith(expect.objectContaining({ host: 'api-node-2' }))
    wrapper.unmount()
  })

  it('opens runtime log configuration in a dialog and keeps database access-log persistence opt-in', async () => {
    const wrapper = mount(OpsSystemLogTable, {
      global: {
        stubs: {
          Select: SelectStub,
          Pagination: PaginationStub,
          BaseDialog: BaseDialogStub,
        },
      },
    })
    await flushPromises()

    expect(wrapper.find('[data-testid="runtime-config-dialog"]').exists()).toBe(false)
    await wrapper.get('[data-testid="ops-system-logs-runtime-config-btn"]').trigger('click')
    const dialog = wrapper.get('[data-testid="runtime-config-dialog"]')
    const label = dialog.findAll('label').find((item) => item.text().includes('admin.ops.systemLogs.persistAccessLogs'))
    expect(label).toBeDefined()
    expect((label!.find('input').element as HTMLInputElement).checked).toBe(false)
  })

  it.each([
    ['zh', zhLocale],
    ['en', enLocale],
  ])('defines the Host translation for %s', (_name, locale) => {
    expect(locale.admin.ops.systemLogs.host).toBe('Host')
  })

  it('does not clean logs after cancellation and keeps runtime changes after a failed save', async () => {
    expectConsoleDiagnostic('error', '[OpsSystemLogTable] Failed to save runtime log config')
    const wrapper = mount(OpsSystemLogTable, {
      global: { stubs: { Select: SelectStub, Pagination: PaginationStub, BaseDialog: BaseDialogStub } },
    })
    await flushPromises()
    vi.mocked(window.confirm).mockReturnValueOnce(false)
    const cleanup = wrapper.findAll('button').find(button => button.text() === 'admin.ops.systemLogs.cleanCurrentFilters')!
    await cleanup.trigger('click')
    expect(mockCleanupSystemLogs).not.toHaveBeenCalled()

    await wrapper.get('[data-testid="ops-system-logs-runtime-config-btn"]').trigger('click')
    const dialog = wrapper.get('[data-testid="runtime-config-dialog"]')
    const retention = dialog.findAll('label').find(label => label.text().includes('admin.ops.systemLogs.retentionDays'))!
    await retention.get('input').setValue('90')
    mockUpdateRuntimeLogConfig.mockRejectedValueOnce({ response: { data: { detail: 'read-only runtime' } } })
    const save = dialog.findAll('button').find(button => button.text().includes('admin.ops.systemLogs.saveAndApply'))!
    await save.trigger('click')
    await flushPromises()
    expect(mockUpdateRuntimeLogConfig).toHaveBeenCalledWith(expect.objectContaining({ retention_days: 90 }))
    expect(mockShowError).toHaveBeenCalledWith('read-only runtime')
    expect(mockShowSuccess).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="runtime-config-dialog"]').exists()).toBe(true)
    expect((retention.get('input').element as HTMLInputElement).value).toBe('90')
    wrapper.unmount()
  })

  it('reports list failures without discarding the previous page or hiding the retry controls', async () => {
    expectConsoleDiagnostic('error', '[OpsSystemLogTable] Failed to fetch logs')
    const wrapper = mount(OpsSystemLogTable, {
      global: { stubs: { Select: SelectStub, Pagination: PaginationStub, BaseDialog: BaseDialogStub } },
    })
    await flushPromises()
    mockListSystemLogs.mockRejectedValueOnce({ response: { data: { detail: 'logs unavailable' } } })
    await wrapper.setProps({ refreshToken: 1 })
    await flushPromises()
    expect(mockShowError).toHaveBeenCalledWith('logs unavailable')
    expect(wrapper.text()).toContain('api-node-1')
    expect(wrapper.findAll('button').find(button => button.text() === 'admin.ops.systemLogs.search')).toBeDefined()
    expect(wrapper.find('[data-testid="ops-system-logs-runtime-config-btn"]').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  function mountTable(props: Record<string, unknown> = {}) {
    return mount(OpsSystemLogTable, {
      props,
      global: { stubs: { Select: SelectStub, Pagination: PaginationStub, BaseDialog: BaseDialogStub } },
    })
  }

  it('formats every log detail field, extra value type, timestamp, and level badge in desktop and mobile layouts', async () => {
    mockListSystemLogs.mockResolvedValue({
      items: [
        {
          id: 1,
          created_at: 'not-a-date',
          host: '',
          level: 'error',
          message: ' request failed ',
          request_id: 'req-1',
          client_request_id: 'creq-1',
          user_id: 5,
          api_key_id: 6,
          account_id: 7,
          platform: 'openai',
          model: 'gpt-5',
          extra: {
            status_code: 502,
            latency_ms: 12.5,
            method: 'POST',
            path: '/v1/chat',
            client_ip: '203.0.113.2',
            protocol: 'HTTP/2',
            errors: 'timeout',
            error: 'upstream failed',
            ignored: { nested: true },
          },
        },
        { id: 2, created_at: '', level: 'fatal', message: '', extra: { err: false, status_code: null } },
        { id: 3, created_at: '2026-07-14T00:10:01Z', level: 'warning' },
        { id: 4, created_at: '2026-07-14T00:10:01Z', level: 'debug' },
        { id: 5, created_at: '2026-07-14T00:10:01Z', level: 'info', host: 'api-node-2' },
      ],
      total: 5,
      page: 1,
      page_size: 20,
    })

    const desktop = mountTable()
    await flushPromises()
    const text = desktop.text()
    expect(text).toContain('not-a-date')
    expect(text).toContain('request failed')
    expect(text).toContain('status=502 latency_ms=12.5 method=POST path=/v1/chat ip=203.0.113.2 proto=HTTP/2')
    expect(text).toContain('req=req-1 client_req=creq-1 user=5 key=6 acc=7 platform=openai model=gpt-5')
    expect(text).toContain('errors=timeout')
    expect(text).toContain('error=upstream failed')
    expect(text).toContain('error=false')
    expect(desktop.html()).toContain('bg-red-100/[0.15]')
    expect(desktop.html()).toContain('bg-amber-100/[0.15]')
    expect(desktop.html()).toContain('text-slate-700')
    expect(desktop.html()).toContain('bg-blue-100/[0.15]')
    desktop.unmount()

    vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }) as MediaQueryList)
    const mobile = mountTable()
    await flushPromises()
    expect(mobile.find('table').exists()).toBe(false)
    expect(mobile.text()).toContain('api-node-2')
    expect(mobile.text()).toContain('request failed')
    mobile.unmount()
  })

  it('builds every advanced filter, pages through logs, and resets filters to the platform default', async () => {
    const wrapper = mountTable({ platformFilter: 'anthropic' })
    await flushPromises()
    expect(mockListSystemLogs).toHaveBeenLastCalledWith(expect.objectContaining({ platform: 'anthropic' }))

    const vm = wrapper.vm as any
    Object.assign(vm.filters, {
      time_range: '30d',
      start_time: '2026-07-14T00:00:00Z',
      end_time: '2026-07-15T00:00:00Z',
      host: ' api-node ',
      level: 'warn',
      component: ' gateway ',
      request_id: ' req ',
      client_request_id: ' creq ',
      user_id: ' 42 ',
      api_key_id: '7',
      account_id: '8',
      platform: ' openai ',
      model: ' gpt-5 ',
      q: ' timeout ',
    })
    await flushPromises()
    expect(wrapper.get('[data-testid="ops-system-logs-advanced-count"]').text()).toBe('10')
    const search = wrapper.findAll('button').find(button => button.text() === 'admin.ops.systemLogs.search')!
    await search.trigger('click')
    await flushPromises()
    expect(mockListSystemLogs).toHaveBeenLastCalledWith({
      page: 1,
      page_size: 20,
      time_range: '30d',
      start_time: '2026-07-14T00:00:00.000Z',
      end_time: '2026-07-15T00:00:00.000Z',
      host: 'api-node',
      level: 'warn',
      component: 'gateway',
      request_id: 'req',
      client_request_id: 'creq',
      user_id: 42,
      api_key_id: 7,
      account_id: 8,
      platform: 'openai',
      model: 'gpt-5',
      q: 'timeout',
    })

    vm.filters.user_id = 'abc'
    vm.filters.api_key_id = '0'
    vm.filters.account_id = '-2'
    vm.filters.start_time = 'bad-date'
    await search.trigger('click')
    await flushPromises()
    const invalidQuery = mockListSystemLogs.mock.calls.at(-1)![0]
    expect(invalidQuery.user_id).toBeUndefined()
    expect(invalidQuery.api_key_id).toBeUndefined()
    expect(invalidQuery.account_id).toBeUndefined()
    expect(invalidQuery.start_time).toBeUndefined()

    wrapper.findComponent(PaginationStub).vm.$emit('update:page', 3)
    await flushPromises()
    expect(mockListSystemLogs).toHaveBeenLastCalledWith(expect.objectContaining({ page: 3 }))
    wrapper.findComponent(PaginationStub).vm.$emit('update:page-size', 50)
    await flushPromises()
    expect(mockListSystemLogs).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, page_size: 50 }))

    mockListSystemLogs.mockClear()
    const reset = wrapper.findAll('button').find(button => button.text() === 'common.reset')!
    await reset.trigger('click')
    await flushPromises()
    expect(mockListSystemLogs).toHaveBeenLastCalledWith(expect.objectContaining({
      page: 1,
      page_size: 50,
      time_range: '1h',
      platform: 'anthropic',
    }))
    expect(vm.filters.q).toBe('')
    expect(vm.filters.host).toBe('')
    wrapper.unmount()
  })

  it('cleans up current filters, reports success and mapped errors, refreshes health, and ignores health failures', async () => {
    expectConsoleDiagnostic('error', '[OpsSystemLogTable] Failed to cleanup logs', { count: 2 })
    expectConsoleDiagnostic('error', '[OpsSystemLogTable] Failed to fetch logs')
    const wrapper = mountTable()
    await flushPromises()
    const vm = wrapper.vm as any
    Object.assign(vm.filters, {
      start_time: '2026-07-14T00:00:00Z',
      end_time: '2026-07-15T00:00:00Z',
      host: ' host ',
      level: 'error',
      component: ' comp ',
      request_id: ' req ',
      client_request_id: ' creq ',
      user_id: '9',
      api_key_id: '10',
      account_id: '11',
      platform: 'openai',
      model: 'gpt',
      q: 'query',
    })
    mockCleanupSystemLogs.mockResolvedValueOnce({ deleted: 4 })
    mockGetSystemLogSinkHealth.mockRejectedValueOnce(new Error('health down'))
    const cleanup = wrapper.findAll('button').find(button => button.text() === 'admin.ops.systemLogs.cleanCurrentFilters')!
    await cleanup.trigger('click')
    await flushPromises()
    expect(mockCleanupSystemLogs).toHaveBeenCalledWith({
      start_time: '2026-07-14T00:00:00.000Z',
      end_time: '2026-07-15T00:00:00.000Z',
      host: 'host',
      level: 'error',
      component: 'comp',
      request_id: 'req',
      client_request_id: 'creq',
      user_id: 9,
      api_key_id: 10,
      account_id: 11,
      platform: 'openai',
      model: 'gpt',
      q: 'query',
    })
    expect(mockShowSuccess).toHaveBeenCalledWith('admin.ops.systemLogs.cleanupSuccess')
    expect(vm.page).toBe(1)
    expect(mockListSystemLogs).toHaveBeenCalled()
    expect(mockGetSystemLogSinkHealth).toHaveBeenCalled()

    mockCleanupSystemLogs.mockRejectedValueOnce({ reason: 'OPS_SYSTEM_LOG_CLEANUP_FILTER_REQUIRED' })
    await cleanup.trigger('click')
    await flushPromises()
    expect(mockShowError).toHaveBeenLastCalledWith('admin.ops.systemLogs.cleanupFilterRequired')

    mockCleanupSystemLogs.mockRejectedValueOnce(new Error('cleanup failed'))
    await cleanup.trigger('click')
    await flushPromises()
    expect(mockShowError).toHaveBeenLastCalledWith('cleanup failed')

    mockListSystemLogs.mockRejectedValueOnce(new Error('list failed'))
    const search = wrapper.findAll('button').find(button => button.text() === 'admin.ops.systemLogs.search')!
    await search.trigger('click')
    await flushPromises()
    expect(mockShowError).toHaveBeenLastCalledWith('admin.ops.systemLogs.loadFailed')
    wrapper.unmount()
  })

  it('loads, saves, and resets runtime log configuration with success and failure feedback', async () => {
    expectConsoleDiagnostic('error', '[OpsSystemLogTable] Failed to load runtime log config')
    expectConsoleDiagnostic('error', '[OpsSystemLogTable] Failed to reset runtime log config', { count: 2 })
    mockGetRuntimeLogConfig.mockRejectedValueOnce(new Error('config down'))
    const failingLoad = mountTable()
    await flushPromises()
    failingLoad.unmount()

    const wrapper = mountTable()
    await flushPromises()
    await wrapper.get('[data-testid="ops-system-logs-runtime-config-btn"]').trigger('click')
    const dialog = wrapper.get('[data-testid="runtime-config-dialog"]')

    mockUpdateRuntimeLogConfig.mockResolvedValueOnce({
      ...runtimeConfig,
      level: 'debug',
      enable_sampling: true,
      sampling_initial: 10,
      sampling_thereafter: 20,
      caller: false,
      stacktrace_level: 'fatal',
      retention_days: 90,
      persist_access_logs: true,
    })
    const save = dialog.findAll('button').find(button => button.text().includes('admin.ops.systemLogs.saveAndApply'))!
    await save.trigger('click')
    await flushPromises()
    expect(mockShowSuccess).toHaveBeenCalledWith('admin.ops.systemLogs.runtimeConfigActive')
    expect((wrapper.vm as any).runtimeConfig.level).toBe('debug')
    expect((wrapper.vm as any).runtimeConfig.enable_sampling).toBe(true)

    vi.mocked(window.confirm).mockReturnValueOnce(false)
    const reset = dialog.findAll('button').find(button => button.text() === 'admin.ops.systemLogs.resetDefaults')!
    await reset.trigger('click')
    expect(mockResetRuntimeLogConfig).not.toHaveBeenCalled()

    mockResetRuntimeLogConfig.mockResolvedValueOnce({ ...runtimeConfig, level: 'warn', retention_days: 7 })
    await reset.trigger('click')
    await flushPromises()
    expect(mockShowSuccess).toHaveBeenLastCalledWith('admin.ops.systemLogs.runtimeConfigReset')
    expect((wrapper.vm as any).runtimeConfig.level).toBe('warn')
    expect((wrapper.vm as any).runtimeConfig.retention_days).toBe(7)

    mockResetRuntimeLogConfig.mockRejectedValueOnce({ response: { data: { detail: 'reset denied' } } })
    await reset.trigger('click')
    await flushPromises()
    expect(mockShowError).toHaveBeenLastCalledWith('reset denied')

    mockResetRuntimeLogConfig.mockRejectedValueOnce(new Error('reset exploded'))
    await reset.trigger('click')
    await flushPromises()
    expect(mockShowError).toHaveBeenLastCalledWith('admin.ops.systemLogs.runtimeConfigResetFailed')
    wrapper.unmount()
  })

  it('reacts to platform filter and refresh token changes', async () => {
    mockGetSystemLogSinkHealth.mockResolvedValueOnce({ ...sinkHealth, last_error: 'boom', written_count: 3 })
    const wrapper = mountTable({ platformFilter: '' })
    await flushPromises()
    expect(wrapper.text()).toContain('admin.ops.systemLogs.latestWriteError')
    expect(wrapper.text()).toContain('boom')

    await wrapper.setProps({ platformFilter: 'openai' })
    await flushPromises()
    expect(mockListSystemLogs).toHaveBeenLastCalledWith(expect.objectContaining({ platform: 'openai' }))

    mockListSystemLogs.mockClear()
    mockGetSystemLogSinkHealth.mockClear()
    await wrapper.setProps({ refreshToken: 2 })
    await flushPromises()
    expect(mockListSystemLogs).toHaveBeenCalledOnce()
    expect(mockGetSystemLogSinkHealth).toHaveBeenCalledOnce()
    wrapper.unmount()
  })
})
