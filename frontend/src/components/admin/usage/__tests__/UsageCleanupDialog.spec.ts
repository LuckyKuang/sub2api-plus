import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import UsageCleanupDialog from '../UsageCleanupDialog.vue'
import Pagination from '@/components/common/Pagination.vue'

const { listCleanupTasks, createCleanupTask, cancelCleanupTask, showError, showSuccess } = vi.hoisted(() => ({
  listCleanupTasks: vi.fn(),
  createCleanupTask: vi.fn(),
  cancelCleanupTask: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
}))
vi.mock('@/components/admin/usage/UsageFilters.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/api/admin/usage', () => ({ adminUsageAPI: { listCleanupTasks, createCleanupTask, cancelCleanupTask } }))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError, showSuccess }) }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
enableAutoUnmount(afterEach)
beforeEach(() => {
  vi.clearAllMocks()
  listCleanupTasks.mockReset().mockResolvedValue(page(1))
  createCleanupTask.mockReset().mockResolvedValue({})
  cancelCleanupTask.mockReset().mockResolvedValue({})
})
afterEach(() => { vi.restoreAllMocks() })
const page = (number: number, items?: unknown[]) => ({
  items: items ?? [{ id: number, status: 'succeeded', deleted_rows: number, filters: {} }],
  total: 15,
  page: number,
  page_size: 5,
})
async function openDialog() {
  listCleanupTasks.mockResolvedValueOnce(page(1))
  const wrapper = mount(UsageCleanupDialog, {
    props: { show: false, filters: {}, startDate: '2026-09-01', endDate: '2026-09-02' },
    global: {
      stubs: {
        BaseDialog: { template: '<div><slot/><slot name="footer"/></div>' },
        UsageFilters: true,
        ConfirmDialog: {
          props: ['show', 'message'],
          emits: ['confirm', 'cancel'],
          template: '<div v-if="show" data-test="confirm-dialog"><span>{{ message }}</span><button data-test="confirm" @click="$emit(\'confirm\')">yes</button><button data-test="cancel" @click="$emit(\'cancel\')">no</button></div>',
        },
        Pagination: true,
      },
    },
  })
  await wrapper.setProps({ show: true })
  await flushPromises()
  return wrapper
}

describe('cleanup task pagination', () => {
  it.each(['success', 'failure'])('ignores an older page request that completes with %s', async (outcome) => {
    const wrapper = await openDialog()
    let resolve!: (value: object) => void
    let reject!: (error: Error) => void
    listCleanupTasks.mockImplementationOnce(() => new Promise((res, rej) => { resolve = res; reject = rej }))
    wrapper.findComponent(Pagination).vm.$emit('update:page', 2)
    await flushPromises()
    listCleanupTasks.mockResolvedValueOnce(page(3))
    wrapper.findComponent(Pagination).vm.$emit('update:page', 3)
    await flushPromises()
    if (outcome === 'success') resolve(page(2))
    else reject(new Error('old failure'))
    await flushPromises()
    expect(wrapper.findComponent(Pagination).props('page')).toBe(3)
    expect(wrapper.text()).toContain('#3')
    expect(showError).not.toHaveBeenCalled()
  })

  it('ignores a pending result after the dialog is closed and reopened', async () => {
    const wrapper = await openDialog()
    let resolve!: (value: object) => void
    listCleanupTasks.mockImplementationOnce(() => new Promise(res => { resolve = res }))
    wrapper.findComponent(Pagination).vm.$emit('update:page', 2)
    await flushPromises()
    await wrapper.setProps({ show: false })
    listCleanupTasks.mockResolvedValueOnce(page(1))
    await wrapper.setProps({ show: true })
    await flushPromises()
    resolve(page(2))
    await flushPromises()
    expect(wrapper.findComponent(Pagination).props('page')).toBe(1)
    expect(wrapper.text()).toContain('#1')
  })
})

describe('cleanup task actions and polling', () => {
  async function openWithTasks(items: unknown[]) {
    listCleanupTasks.mockResolvedValueOnce(page(1, items))
    const wrapper = mount(UsageCleanupDialog, {
      props: { show: false, filters: { model: 'old' }, startDate: '2026-09-01', endDate: '2026-09-02' },
      global: {
        stubs: {
          BaseDialog: { template: '<div><slot/><slot name="footer"/></div>' },
          UsageFilters: true,
          ConfirmDialog: {
            props: ['show', 'message'],
            emits: ['confirm', 'cancel'],
            template: '<div v-if="show" data-test="confirm-dialog"><span>{{ message }}</span><button data-test="confirm" @click="$emit(\'confirm\')">yes</button><button data-test="cancel" @click="$emit(\'cancel\')">no</button></div>',
          },
          Pagination: true,
        },
      },
    })
    await wrapper.setProps({ show: true })
    await flushPromises()
    return wrapper
  }

  it('builds cleanup payload filters, requires a range and reports submit failures', async () => {
    expectConsoleDiagnostic('error', 'Failed to create cleanup task:')
    const wrapper = await openWithTasks([])
    const vm = wrapper.vm as any
    vm.localStartDate = ''
    vm.localEndDate = ''
    await vm.openConfirm()
    await wrapper.get('[data-test="confirm"]').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('admin.usage.cleanup.missingRange')
    expect(createCleanupTask).not.toHaveBeenCalled()
    expect(vm.confirmVisible).toBe(false)

    vm.localStartDate = '2026-09-01'
    vm.localEndDate = '2026-09-02'
    vm.localFilters = {
      user_id: 4,
      api_key_id: 5,
      account_id: 6,
      group_id: 7,
      model: 'gpt-5',
      request_type: 'stream',
      billing_type: 'actual',
    }
    createCleanupTask.mockResolvedValueOnce({})
    const callsBefore = listCleanupTasks.mock.calls.length
    vm.openConfirm()
    await wrapper.vm.$nextTick()
    await wrapper.get('[data-test="confirm"]').trigger('click')
    await flushPromises()
    expect(createCleanupTask).toHaveBeenCalledWith({
      start_date: '2026-09-01',
      end_date: '2026-09-02',
      timezone: expect.any(String),
      user_id: 4,
      api_key_id: 5,
      account_id: 6,
      group_id: 7,
      model: 'gpt-5',
      request_type: 'stream',
      stream: true,
      billing_type: 'actual',
    })
    expect(showSuccess).toHaveBeenLastCalledWith('admin.usage.cleanup.submitSuccess')
    expect(listCleanupTasks.mock.calls.length).toBeGreaterThan(callsBefore)
    expect(vm.submitting).toBe(false)

    vm.localFilters = { request_type: 'sync' }
    vm.localStartDate = '2026-09-01'
    vm.localEndDate = '2026-09-02'
    createCleanupTask.mockRejectedValueOnce(new Error('submit denied'))
    vm.openConfirm()
    await wrapper.vm.$nextTick()
    await wrapper.get('[data-test="confirm"]').trigger('click')
    await flushPromises()
    expect(createCleanupTask).toHaveBeenLastCalledWith(expect.objectContaining({ stream: false }))
    expect(showError).toHaveBeenLastCalledWith('admin.usage.cleanup.submitFailed')
    expect(vm.submitting).toBe(false)
  })

  it('renders task states and cancels only pending or running tasks', async () => {
    expectConsoleDiagnostic('error', 'Failed to cancel cleanup task:')
    const wrapper = await openWithTasks([
      { id: 10, status: 'running', deleted_rows: 3, filters: { start_time: '2026-09-01T00:00:00Z', end_time: '2026-09-02T00:00:00Z' }, created_at: '2026-09-02T01:00:00Z', error_message: 'warn' },
      { id: 11, status: 'pending', deleted_rows: 0, filters: {}, created_at: 'invalid' },
      { id: 12, status: 'unknown', deleted_rows: 1, filters: {} },
    ])
    expect(wrapper.text()).toContain('admin.usage.cleanup.status.running')
    expect(wrapper.text()).toContain('admin.usage.cleanup.status.pending')
    expect(wrapper.text()).toContain('unknown')
    expect(wrapper.text()).toContain('warn')
    const cancelButtons = wrapper.findAll('button').filter(button => button.text() === 'admin.usage.cleanup.cancel')
    expect(cancelButtons).toHaveLength(2)

    await cancelButtons[0].trigger('click')
    expect(wrapper.get('[data-test="confirm-dialog"]').text()).toContain('admin.usage.cleanup.cancelConfirmMessage')
    await wrapper.get('[data-test="cancel"]').trigger('click')
    expect(wrapper.find('[data-test="confirm-dialog"]').exists()).toBe(false)
    expect(cancelCleanupTask).not.toHaveBeenCalled()

    await cancelButtons[0].trigger('click')
    cancelCleanupTask.mockRejectedValueOnce(new Error('cancel denied'))
    await wrapper.get('[data-test="confirm"]').trigger('click')
    await flushPromises()
    expect(cancelCleanupTask).toHaveBeenCalledWith(10)
    expect(showError).toHaveBeenLastCalledWith('admin.usage.cleanup.cancelFailed')
    expect((wrapper.vm as any).canceling).toBe(false)

    await cancelButtons[1].trigger('click')
    cancelCleanupTask.mockResolvedValueOnce({})
    const callsBefore = listCleanupTasks.mock.calls.length
    await wrapper.get('[data-test="confirm"]').trigger('click')
    await flushPromises()
    expect(cancelCleanupTask).toHaveBeenLastCalledWith(11)
    expect(showSuccess).toHaveBeenLastCalledWith('admin.usage.cleanup.cancelSuccess')
    expect(listCleanupTasks.mock.calls.length).toBeGreaterThan(callsBefore)
  })

  it('polls while open, reloads on refresh, updates page size and stops on close', async () => {
    vi.useFakeTimers()
    try {
      listCleanupTasks.mockResolvedValue(page(1))
      const wrapper = mount(UsageCleanupDialog, {
        props: { show: false, filters: {}, startDate: '2026-09-01', endDate: '2026-09-02' },
        global: { stubs: { BaseDialog: { template: '<div><slot/><slot name="footer"/></div>' }, UsageFilters: true, ConfirmDialog: true, Pagination: true } },
      })
      await wrapper.setProps({ show: true })
      await flushPromises()
      const initialCalls = listCleanupTasks.mock.calls.length
      await wrapper.findAll('button').find(button => button.text() === 'common.refresh')!.trigger('click')
      await flushPromises()
      expect(listCleanupTasks.mock.calls.length).toBe(initialCalls + 1)

      await vi.advanceTimersByTimeAsync(10000)
      await flushPromises()
      expect(listCleanupTasks.mock.calls.length).toBe(initialCalls + 2)

      await wrapper.setProps({ show: false })
      await vi.advanceTimersByTimeAsync(20000)
      expect(listCleanupTasks.mock.calls.length).toBe(initialCalls + 2)

      await wrapper.setProps({ show: true })
      await flushPromises()
      const vm = wrapper.vm as any
      vm.handleTaskPageSizeChange(0)
      expect(vm.tasksPageSize).toBe(5)
      vm.handleTaskPageSizeChange(20)
      await flushPromises()
      expect(listCleanupTasks).toHaveBeenLastCalledWith({ page: 1, page_size: 20 })
      expect(vm.tasksPage).toBe(1)

      const callsBeforeClose = listCleanupTasks.mock.calls.length
      vm.confirmVisible = true
      vm.cancelConfirmVisible = true
      await wrapper.findAll('button').find(button => button.text() === 'common.cancel')!.trigger('click')
      expect(wrapper.emitted('close')).toBeTruthy()
      expect(vm.confirmVisible).toBe(false)
      expect(vm.cancelConfirmVisible).toBe(false)
      await vi.advanceTimersByTimeAsync(10000)
      expect(listCleanupTasks.mock.calls.length).toBe(callsBeforeClose)
    } finally {
      vi.useRealTimers()
    }
  })

  it('reports task load failures and handles an empty task list', async () => {
    expectConsoleDiagnostic('error', 'Failed to load cleanup tasks:')
    listCleanupTasks.mockRejectedValueOnce(new Error('load failed'))
    const wrapper = mount(UsageCleanupDialog, {
      props: { show: false, filters: {}, startDate: '2026-09-01', endDate: '2026-09-02' },
      global: { stubs: { BaseDialog: { template: '<div><slot/><slot name="footer"/></div>' }, UsageFilters: true, ConfirmDialog: true, Pagination: true } },
    })
    await wrapper.setProps({ show: true })
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('admin.usage.cleanup.loadFailed')
    expect((wrapper.vm as any).tasksLoading).toBe(false)

    listCleanupTasks.mockResolvedValueOnce(page(1, []))
    await wrapper.findAll('button').find(button => button.text() === 'common.refresh')!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('admin.usage.cleanup.noTasks')
  })
})
