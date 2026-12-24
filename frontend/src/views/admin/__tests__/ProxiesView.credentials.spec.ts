import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { flushPromises, shallowMount } from '@vue/test-utils'
import ProxiesView from '../ProxiesView.vue'

const { list, update, batchDelete, getAllWithCount, showSuccess, showInfo, showError } = vi.hoisted(() => ({
  list: vi.fn(), update: vi.fn(), batchDelete: vi.fn(), getAllWithCount: vi.fn(),
  showSuccess: vi.fn(), showInfo: vi.fn(), showError: vi.fn()
}))
vi.mock('@/api/admin', () => ({ adminAPI: { proxies: { list, update, batchDelete, getAllWithCount } } }))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError, showSuccess, showInfo }) }))
vi.mock('vue-i18n', async () => ({
  ...await vi.importActual<typeof import('vue-i18n')>('vue-i18n'),
  useI18n: () => ({ t: (key: string) => key }),
}))
const mountView = () => shallowMount(ProxiesView, {
  global: { stubs: {
    AppLayout: { template: '<div><slot /></div>' },
    TablePageLayout: { template: '<div><slot name="table" /></div>' },
    DataTable: { props: ['data', 'columns', 'loading', 'serverSideSort', 'defaultSortKey', 'defaultSortOrder'], emits: ['sort'], template: '<div v-for="row in data" :key="row.id"><slot name="cell-actions" :row="row" /></div>' },
    BaseDialog: { props: ['show'], template: '<div v-if="show"><slot /><slot name="footer" /></div>' },
  } },
})
let wrapper: ReturnType<typeof mountView>
beforeEach(() => {
  vi.clearAllMocks()
  list.mockResolvedValue({ items: [{ id: 9, name: 'proxy', protocol: 'http', host: 'proxy.example', port: 8080, username: 'old-user', status: 'active' }], total: 1, pages: 1 })
  getAllWithCount.mockResolvedValue([])
  update.mockResolvedValue({})
  batchDelete.mockResolvedValue({ deleted_ids: [], skipped: [] })
})
afterEach(() => wrapper?.unmount())
async function edit() {
  wrapper = mountView(); await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === 'common.edit')!.trigger('click')
}
async function submit() {
  await wrapper.get('#edit-proxy-form').trigger('submit'); await flushPromises()
  expect(update).toHaveBeenCalledTimes(1)
  return update.mock.calls[0][1]
}

describe('proxy credential updates', () => {
  it('sends an explicit empty username when cleared', async () => {
    await edit()
    const username = wrapper.findAll<HTMLInputElement>('#edit-proxy-form input').find(input => input.element.value === 'old-user')!
    await username.setValue('')
    const payload = await submit()
    expect(payload.username).toBe('')
    expect(payload).not.toHaveProperty('password')
  })

  it('sends an explicit empty password when the user clears the field', async () => {
    await edit()
    await wrapper.get('#edit-proxy-form input[type="password"]').setValue('')
    expect((await submit()).password).toBe('')
  })

  it('omits an untouched password when saving other settings', async () => {
    await edit()
    const payload = await submit()
    expect(payload.username).toBe('old-user')
    expect(payload).not.toHaveProperty('password')
  })

  it('keeps trimming a replacement password', async () => {
    await edit()
    await wrapper.get('#edit-proxy-form input[type="password"]').setValue(' new-password ')
    expect((await submit()).password).toBe('new-password')
  })

  it('keeps skipped proxies selected and removes only acknowledged deletions', async () => {
    list.mockResolvedValue({ items: [
      { id: 9, name: 'deleted proxy', protocol: 'http', host: 'one.example', port: 8080 },
      { id: 10, name: 'in-use proxy', protocol: 'http', host: 'two.example', port: 8080, account_count: 1 }
    ], total: 2, pages: 1 })
    batchDelete.mockResolvedValueOnce({ deleted_ids: [9], skipped: [{ id: 10, reason: 'in_use' }] })
    list.mockResolvedValue({ items: [
      { id: 10, name: 'in-use proxy', protocol: 'http', host: 'two.example', port: 8080, account_count: 1 }
    ], total: 1, pages: 1 })
    wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.toggleSelectRow(9, { target: { checked: true } } as unknown as Event)
    vm.toggleSelectRow(10, { target: { checked: true } } as unknown as Event)
    vm.showBatchDeleteDialog = true

    await vm.confirmBatchDelete()
    await flushPromises()

    expect(batchDelete).toHaveBeenCalledWith([9, 10])
    expect([...vm.selectedProxyIds]).toEqual([10])
    expect(showSuccess).toHaveBeenCalledWith('admin.proxies.batchDeleteDone')
    expect(vm.showBatchDeleteDialog).toBe(false)
    expect(vm.proxies.map((proxy: { id: number }) => proxy.id)).toEqual([10])
    wrapper.unmount()
  })

  it('blocks duplicate batch deletion and preserves selection when the request fails', async () => {
    expectConsoleDiagnostic('error', 'Error batch deleting proxies:')
    wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.toggleSelectRow(9, { target: { checked: true } } as unknown as Event)
    vm.showBatchDeleteDialog = true
    let rejectBatch!: (error: unknown) => void
    batchDelete.mockReturnValueOnce(new Promise((_, reject) => { rejectBatch = reject }))
    const first = vm.confirmBatchDelete()
    await vm.confirmBatchDelete()
    expect(batchDelete).toHaveBeenCalledOnce()
    rejectBatch({ response: { data: { detail: 'delete denied' } } })
    await first

    expect([...vm.selectedProxyIds]).toEqual([9])
    expect(vm.showBatchDeleteDialog).toBe(true)
    expect(vm.batchDeleting).toBe(false)
    expect(showError).toHaveBeenCalledWith('delete denied')
    expect(showSuccess).not.toHaveBeenCalled()
    expect(list).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })
})
