import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, shallowMount } from '@vue/test-utils'

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key }),
}))
enableAutoUnmount(afterEach)

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

import ScheduledTestsPanel from '../ScheduledTestsPanel.vue'
const { listByAccount, listResults, create, update, remove, showError, showSuccess } = vi.hoisted(() => ({
  listByAccount: vi.fn(), listResults: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(),
  showError: vi.fn(), showSuccess: vi.fn(),
}))
vi.mock('@/api/admin', () => ({
  adminAPI: { scheduledTests: { listByAccount, listResults, create, update, delete: remove } },
}))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError, showSuccess }) }))

const ConfirmDialogStub = {
  name: 'ConfirmDialog',
  props: ['show', 'title', 'message', 'confirmText', 'cancelText', 'danger'],
  emits: ['confirm', 'cancel'],
  template: `<div v-if="show" data-testid="confirm-dialog">
    <button data-act="confirm" @click="$emit('confirm')">confirm</button>
    <button data-act="cancel" @click="$emit('cancel')">cancel</button>
  </div>`,
}

async function openPanel() {
  const wrapper = shallowMount(ScheduledTestsPanel, {
    props: { show: false, accountId: 1, modelOptions: [] },
    global: {
      stubs: {
        BaseDialog: { name: 'BaseDialog', emits: ['close'], template: '<div><slot /></div>' },
        ConfirmDialog: ConfirmDialogStub,
      },
    },
  })
  await wrapper.setProps({ show: true })
  await flushPromises()
  return wrapper
}
const result = (id: number) => ({ id, latency_ms: id, status: 'success', started_at: '2026-10-03T00:00:00Z' })

describe('scheduled test result selection', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    listByAccount.mockResolvedValue([1, 2].map(id => ({ id, model_id: `model-${id}`, enabled: true })))
  })

  it.each(['resolve', 'reject'] as const)('ignores an old plan request that later %ss', async outcome => {
    const old = deferred<ReturnType<typeof result>[]>()
    listResults.mockReturnValueOnce(old.promise).mockResolvedValueOnce([result(22)])
    const wrapper = await openPanel()
    const headers = wrapper.findAll('.cursor-pointer')
    await headers[0].trigger('click')
    await headers[1].trigger('click')
    await flushPromises()
    const current = wrapper.html()
    if (outcome === 'resolve') old.resolve([result(11)])
    else old.reject(new Error('obsolete error'))
    await flushPromises()
    expect(wrapper.html()).toBe(current)
    expect(showError).not.toHaveBeenCalled()
  })

  it('keeps loading the current plan when the previous request completes', async () => {
    const old = deferred<ReturnType<typeof result>[]>()
    const current = deferred<ReturnType<typeof result>[]>()
    listResults.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
    const wrapper = await openPanel()
    await wrapper.findAll('.cursor-pointer')[0].trigger('click')
    await wrapper.findAll('.cursor-pointer')[1].trigger('click')
    old.resolve([result(11)])
    await flushPromises()
    expect(wrapper.text()).toContain('common.loading')
    current.resolve([result(22)])
    await flushPromises()
    expect(wrapper.text()).not.toContain('common.loading')
  })

  it('invalidates a request when the same plan is collapsed and reopened', async () => {
    const old = deferred<ReturnType<typeof result>[]>()
    listResults.mockReturnValueOnce(old.promise).mockResolvedValueOnce([result(22)])
    const wrapper = await openPanel()
    const header = wrapper.findAll('.cursor-pointer')[0]
    await header.trigger('click')
    await header.trigger('click')
    await header.trigger('click')
    await flushPromises()
    const current = wrapper.html()
    old.resolve([result(11)])
    await flushPromises()
    expect(wrapper.html()).toBe(current)
  })

  it('loads plan failures and reports create validation, success, and failure outcomes', async () => {
    listByAccount.mockRejectedValueOnce(new Error('plans failed'))
    const failed = await openPanel()
    expect(showError).toHaveBeenCalledWith('plans failed')
    listByAccount.mockResolvedValue([{ id: 1, model_id: 'model-1', enabled: true }])
    await failed.setProps({ show: false })
    await failed.setProps({ show: true })
    await flushPromises()
    listByAccount.mockClear()

    const wrapper = failed
    const vm = wrapper.vm as any
    const addButton = wrapper.findAll('button').find(button => button.text().includes('admin.scheduledTests.addPlan'))!
    await addButton.trigger('click')
    expect(vm.showAddForm).toBe(true)

    await vm.handleCreate()
    expect(create).not.toHaveBeenCalled()

    vm.newPlan.model_id = 'model-2'
    vm.newPlan.cron_expression = '*/5 * * * *'
    vm.newPlan.max_results = '0'
    vm.newPlan.enabled = false
    vm.newPlan.auto_recover = true
    create.mockResolvedValueOnce({ id: 3 })
    listByAccount.mockResolvedValueOnce([{ id: 1, model_id: 'model-1', enabled: true }])
    await vm.handleCreate()
    await flushPromises()
    expect(create).toHaveBeenCalledWith({
      account_id: 1,
      model_id: 'model-2',
      cron_expression: '*/5 * * * *',
      enabled: false,
      max_results: 100,
      auto_recover: true,
    })
    expect(showSuccess).toHaveBeenCalledWith('admin.scheduledTests.createSuccess')
    expect(vm.showAddForm).toBe(false)
    expect(vm.newPlan.model_id).toBe('')

    vm.newPlan.model_id = 'model-3'
    vm.newPlan.cron_expression = '0 * * * *'
    create.mockRejectedValueOnce(new Error('create failed'))
    await vm.handleCreate()
    expect(showError).toHaveBeenLastCalledWith('create failed')
    expect(vm.creating).toBe(false)
  })

  it('edits plans, toggles enabled state, and surfaces update failures', async () => {
    const wrapper = await openPanel()
    const vm = wrapper.vm as any
    const plan = { id: 1, model_id: 'model-1', cron_expression: '*/30 * * * *', max_results: 50, enabled: true, auto_recover: false }

    vm.startEdit(plan)
    expect(vm.editingPlanId).toBe(1)
    expect(vm.editForm.model_id).toBe('model-1')
    vm.editForm.model_id = 'model-edited'
    vm.editForm.max_results = ''
    vm.editForm.enabled = false
    vm.editForm.auto_recover = true
    update.mockResolvedValueOnce({ ...plan, model_id: 'model-edited', enabled: false, auto_recover: true })
    await vm.handleEdit()
    expect(update).toHaveBeenCalledWith(1, {
      model_id: 'model-edited',
      cron_expression: '*/30 * * * *',
      max_results: 100,
      enabled: false,
      auto_recover: true,
    })
    expect(showSuccess).toHaveBeenCalledWith('admin.scheduledTests.updateSuccess')
    expect(vm.editingPlanId).toBeNull()
    expect(vm.plans[0].model_id).toBe('model-edited')

    vm.startEdit(plan)
    vm.cancelEdit()
    expect(vm.editingPlanId).toBeNull()

    update.mockRejectedValueOnce(new Error('update failed'))
    await vm.handleEdit()
    expect(update).not.toHaveBeenCalledWith(2, expect.anything())
    vm.startEdit({ ...plan, id: 2 })
    vm.editForm.cron_expression = ''
    await vm.handleEdit()
    expect(update).toHaveBeenCalledTimes(1)
    vm.editForm.cron_expression = '0 0 * * *'
    await vm.handleEdit()
    expect(showError).toHaveBeenLastCalledWith('update failed')
    expect(vm.updating).toBe(false)

    vm.startEdit(plan)
    update.mockResolvedValueOnce({ ...plan, enabled: false })
    await vm.handleToggleEnabled(plan, false)
    expect(update).toHaveBeenLastCalledWith(1, { enabled: false })
    expect(vm.plans[0].enabled).toBe(false)
    update.mockRejectedValueOnce(new Error('toggle failed'))
    await vm.handleToggleEnabled(vm.plans[0], true)
    expect(showError).toHaveBeenLastCalledWith('toggle failed')
  })

  it('confirms and cancels plan deletion, clears expanded results, and reports delete failures', async () => {
    const wrapper = await openPanel()
    listResults.mockResolvedValueOnce([result(1)])
    await wrapper.findAll('.cursor-pointer')[0].trigger('click')
    await flushPromises()
    const vm = wrapper.vm as any

    const deleteButton = wrapper.findAll('button').find(button => button.attributes('title') === 'admin.scheduledTests.deletePlan')!
    await deleteButton.trigger('click')
    expect(vm.showDeleteConfirm).toBe(true)
    expect(await wrapper.get('[data-testid="confirm-dialog"]').exists()).toBe(true)

    await wrapper.get('[data-act="cancel"]').trigger('click')
    expect(vm.showDeleteConfirm).toBe(false)
    expect(remove).not.toHaveBeenCalled()

    await deleteButton.trigger('click')
    remove.mockResolvedValueOnce(undefined)
    await wrapper.get('[data-act="confirm"]').trigger('click')
    await flushPromises()
    expect(remove).toHaveBeenCalledWith(1)
    expect(showSuccess).toHaveBeenCalledWith('admin.scheduledTests.deleteSuccess')
    expect(vm.plans).toHaveLength(1)
    expect(vm.plans[0].id).toBe(2)
    expect(vm.expandedPlanId).toBeNull()
    expect(vm.showDeleteConfirm).toBe(false)

    remove.mockRejectedValueOnce(new Error('delete failed'))
    const secondDelete = wrapper.findAll('button').find(button => button.attributes('title') === 'admin.scheduledTests.deletePlan')!
    await secondDelete.trigger('click')
    await wrapper.get('[data-act="confirm"]').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('delete failed')
    expect(vm.plans).toHaveLength(1)
    expect(vm.showDeleteConfirm).toBe(false)

    await vm.handleDelete()
    expect(remove).toHaveBeenCalledTimes(2)
  })

  it('renders result statuses, errors, and responses with collapsible details and reports result load failures', async () => {
    listResults.mockResolvedValueOnce([
      { id: 1, latency_ms: 0, status: 'success', started_at: '2026-10-03T00:00:00Z', response_text: 'ok response' },
      { id: 2, latency_ms: 12, status: 'running', started_at: '2026-10-03T00:00:01Z', error_message: 'boom error' },
      { id: 3, latency_ms: 5, status: 'failed', started_at: '2026-10-03T00:00:02Z' },
    ])
    const wrapper = await openPanel()
    await wrapper.findAll('.cursor-pointer')[0].trigger('click')
    await flushPromises()
    const text = wrapper.text()
    expect(text).toContain('admin.scheduledTests.success')
    expect(text).toContain('admin.scheduledTests.running')
    expect(text).toContain('admin.scheduledTests.failed')
    expect(text).toContain('12ms')
    expect(text).not.toContain('0ms')
    expect(text).toContain('admin.scheduledTests.errorMessage')
    expect(text).toContain('admin.scheduledTests.responseText')

    const detailToggles = wrapper.findAll('.cursor-pointer').filter(item => item.text().includes('admin.scheduledTests.errorMessage') || item.text().includes('admin.scheduledTests.responseText'))
    expect(detailToggles).toHaveLength(2)
    await detailToggles[0].trigger('click')
    await detailToggles[1].trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('boom error')
    expect(wrapper.text()).toContain('ok response')
    await detailToggles[0].trigger('click')
    await detailToggles[1].trigger('click')
    await flushPromises()
    expect(wrapper.text()).not.toContain('boom error')
    expect(wrapper.text()).not.toContain('ok response')

    const vm = wrapper.vm as any
    await vm.toggleExpand(1)
    listResults.mockRejectedValueOnce(new Error('results failed'))
    await vm.toggleExpand(2)
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('results failed')
    expect(vm.results).toEqual([])

    await wrapper.setProps({ show: false })
    await flushPromises()
    expect(vm.plans).toEqual([])
    expect(vm.showAddForm).toBe(false)
    expect(vm.expandedPlanId).toBeNull()

    await wrapper.findComponent({ name: 'BaseDialog' }).vm.$emit('close')
    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})
