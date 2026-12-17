import { beforeEach, describe, expect, it, vi } from 'vitest'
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
})
