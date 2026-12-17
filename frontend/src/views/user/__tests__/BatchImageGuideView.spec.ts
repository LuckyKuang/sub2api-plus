import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import BatchImageGuideView from '../BatchImageGuideView.vue'
import type { ApiKey } from '@/types'
import type { BatchImageJob } from '@/api/batchImage'
import { setAdminSupportContext } from '@/utils/adminSupportContext'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  listKeys: vi.fn(),
  listJobs: vi.fn(),
  listModels: vi.fn(),
  listItems: vi.fn(),
  getJob: vi.fn(),
  submitJob: vi.fn(),
  cancelJob: vi.fn(),
  deleteJob: vi.fn(),
  downloadJob: vi.fn(),
  getItemContent: vi.fn(),
  saveBlob: vi.fn(),
  fetchPublicSettings: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
  copyToClipboard: vi.fn(),
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return { ...actual, useI18n: () => ({ t: (key: string) => key, locale: { value: 'en' } }) }
})
vi.mock('@/stores/app', () => ({ useAppStore: () => ({
  apiBaseUrl: 'https://api.example.com', fetchPublicSettings: mocks.fetchPublicSettings,
  showError: mocks.showError, showSuccess: mocks.showSuccess,
}) }))
vi.mock('@/composables/useClipboard', () => ({ useClipboard: () => ({ copyToClipboard: mocks.copyToClipboard }) }))
vi.mock('@/api', () => ({ keysAPI: { list: mocks.listKeys } }))
vi.mock('@/api/batchImage', () => ({
  listBatchImageJobs: mocks.listJobs,
  listBatchImageModels: mocks.listModels,
  listBatchImageItems: mocks.listItems,
  getBatchImageJob: mocks.getJob,
  submitBatchImageJob: mocks.submitJob,
  cancelBatchImageJob: mocks.cancelJob,
  deleteBatchImageJobRecord: mocks.deleteJob,
  downloadBatchImageZip: mocks.downloadJob,
  getBatchImageItemContent: mocks.getItemContent,
  saveBlob: mocks.saveBlob,
}))

const DataTableStub = defineComponent({
  name: 'DataTable',
  props: { columns: { type: Array, default: () => [] }, data: { type: Array, default: () => [] }, loading: Boolean },
  setup(props, { slots }) {
    return () => h('div', { class: 'batch-records' }, [
      slots['header-select']?.(),
      ...(props.data as Record<string, unknown>[]).map((row, index) => h('div', { class: 'batch-record', key: index },
        (props.columns as Array<{ key: string }>).map(column => h('div', { class: `batch-cell-${column.key}`, key: column.key }, [
          slots[`cell-${column.key}`]?.({ row, value: row[column.key] }) ?? String(row[column.key] ?? ''),
        ])
      ))),
    ])
  },
})
const SelectStub = defineComponent({
  name: 'BatchSelectStub',
  props: ['modelValue', 'options', 'disabled'],
  emits: ['update:modelValue', 'change'],
  setup(props, { emit }) {
    return () => h('select', {
      value: props.modelValue,
      disabled: props.disabled,
      onChange: (event: Event) => {
        emit('update:modelValue', (event.target as HTMLSelectElement).value)
        emit('change')
      },
    }, (props.options as Array<{ value: unknown; label: string }>).map(option =>
      h('option', { value: String(option.value) }, option.label)
    ))
  },
})
const BaseDialogStub = defineComponent({
  name: 'BaseDialog',
  props: ['show', 'title'],
  emits: ['close'],
  setup(props, { slots, emit }) {
    return () => props.show ? h('section', { class: 'batch-dialog', 'data-dialog': props.title }, [
      h('button', { class: 'close-dialog', onClick: () => emit('close') }, 'close'),
      slots.default?.(),
      slots.footer?.(),
    ]) : null
  },
})
const PaginationStub = defineComponent({
  name: 'Pagination', props: ['page', 'pageSize', 'hasMore'], emits: ['update:page', 'update:page-size'],
  template: '<div class="batch-pagination" />',
})
const SearchInputStub = defineComponent({
  name: 'SearchInput', props: ['modelValue'], emits: ['update:modelValue', 'search'],
  template: '<input class="batch-search" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
})

function mountView(canSubmit = true) {
  return mount(BatchImageGuideView, {
    props: { embedded: true, canSubmit },
    attachTo: document.body,
    global: { stubs: {
      AppLayout: { template: '<main><slot /></main>' },
      TablePageLayout: { template: '<div><slot name="filters" /><slot name="table" /><slot name="pagination" /></div>' },
      DataTable: DataTableStub,
      BaseDialog: BaseDialogStub,
      Select: SelectStub,
      Pagination: PaginationStub,
      SearchInput: SearchInputStub,
      Icon: true,
      I18nT: { template: '<span><slot name="count" /></span>' },
    } },
  })
}

function apiKey(id: number, overrides: Partial<ApiKey> = {}): ApiKey {
  return {
    id, key: `key-${id}`, name: `Key ${id}`, status: 'active',
    group: { id, name: `Group ${id}`, platform: 'gemini', allow_batch_image_generation: true },
    ...overrides,
  } as ApiKey
}

function job(overrides: Partial<BatchImageJob> = {}): BatchImageJob {
  return {
    id: 'batch-1', object: 'batch', task_name: 'Batch one', parent_batch_id: null, status: 'running',
    model: 'gemini-2.5-flash-image', provider: 'gemini_api', item_count: 2, success_count: 0, fail_count: 0,
    estimated_cost: 0.2, hold_amount: 0.2, actual_cost: null, created_at: 1767225600,
    submitted_at: null, settled_at: null, downloaded_at: null, ...overrides,
  }
}

function jobsResponse(data: BatchImageJob[], hasMore = false) {
  return { object: 'list', data, has_more: hasMore }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function dialog(wrapper: ReturnType<typeof mountView>, title: string) {
  return wrapper.get(`[data-dialog="${title}"]`)
}

async function openCreate(wrapper: ReturnType<typeof mountView>) {
  const button = wrapper.findAll('button').find(item => item.text() === 'batchImage.actions.createJob')
  expect(button).toBeDefined()
  await button!.trigger('click')
  return dialog(wrapper, 'batchImage.create.title')
}

async function openRunningDetail(wrapper: ReturnType<typeof mountView>) {
  const view = wrapper.findAll('button').find(item => item.text() === 'common.view')
  expect(view).toBeDefined()
  await view!.trigger('click')
  await flushPromises()
  return dialog(wrapper, 'batchImage.detail.title')
}

describe('BatchImageGuideView', () => {
  beforeEach(() => {
    setAdminSupportContext(null)
    window.localStorage.clear()
    for (const mock of Object.values(mocks)) mock.mockReset()
    mocks.fetchPublicSettings.mockResolvedValue(undefined)
    mocks.listKeys.mockResolvedValue({ items: [apiKey(1)], total: 1 })
    mocks.listJobs.mockResolvedValue(jobsResponse([]))
    mocks.listModels.mockResolvedValue({ object: 'list', data: [{ id: 'gemini-2.5-flash-image', object: 'model', provider: 'gemini_api' }] })
    mocks.listItems.mockResolvedValue({ object: 'list', data: [], has_more: false })
    mocks.getJob.mockResolvedValue(job())
    mocks.submitJob.mockResolvedValue(job({ id: 'batch-new', task_name: 'New batch' }))
    mocks.cancelJob.mockResolvedValue(job({ status: 'cancelled' }))
    mocks.deleteJob.mockResolvedValue(undefined)
    mocks.downloadJob.mockResolvedValue(new Blob(['zip']))
    mocks.saveBlob.mockImplementation(() => undefined)
    mocks.copyToClipboard.mockResolvedValue(true)
  })

  afterEach(() => {
    setAdminSupportContext(null)
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('loads jobs only for active Gemini keys that explicitly allow batch image generation', async () => {
    mocks.listKeys.mockResolvedValue({ items: [
      apiKey(1),
      apiKey(2, { status: 'disabled' }),
      apiKey(3, { group: { id: 3, name: 'Other', platform: 'openai', allow_batch_image_generation: true } as ApiKey['group'] }),
      apiKey(4, { group: { id: 4, name: 'No batch', platform: 'gemini', allow_batch_image_generation: false } as ApiKey['group'] }),
    ], total: 4 })
    const wrapper = mountView()
    await flushPromises()
    await flushPromises()

    expect(mocks.listKeys).toHaveBeenCalledWith(1, 100, { status: 'active', sort_by: 'created_at', sort_order: 'desc' })
    expect(mocks.listJobs).toHaveBeenCalledOnce()
    expect(mocks.listJobs).toHaveBeenCalledWith('key-1', { limit: 20, cursor: '0' })
    expect(mocks.listModels).toHaveBeenCalledWith('key-1')
    expect(wrapper.getComponent(DataTableStub).props('data')).toEqual([])
  })

  it('reports key-load failure without issuing job or model requests', async () => {
    mocks.listKeys.mockRejectedValue(new Error('keys unavailable'))
    const wrapper = mountView()
    await flushPromises()

    expect(mocks.showError).toHaveBeenCalledWith('keys unavailable')
    expect(mocks.listJobs).not.toHaveBeenCalled()
    expect(mocks.listModels).not.toHaveBeenCalled()
    expect(wrapper.getComponent(DataTableStub).props('loading')).toBe(false)
  })

  it('aggregates parent and child results and reveals children only after expansion', async () => {
    mocks.listJobs.mockResolvedValue(jobsResponse([
      job({ id: 'parent', status: 'completed', item_count: 4, success_count: 1, fail_count: 3, actual_cost: 0.1 }),
      job({ id: 'child', parent_batch_id: 'parent', task_name: 'Child', status: 'completed', item_count: 2, success_count: 2, fail_count: 0, actual_cost: 0.2, created_at: 1767225700 }),
    ]))
    const wrapper = mountView()
    await flushPromises()

    expect(wrapper.findAll('.batch-record')).toHaveLength(1)
    expect(wrapper.get('.batch-cell-status').text()).toBe('batchImage.status.partialSuccess')
    expect(wrapper.get('.batch-cell-counts').text()).toContain('3')
    expect(wrapper.get('.batch-cell-cost').text()).toBe('$0.30')

    await wrapper.get('button[title="batchImage.list.expandChildren"]').trigger('click')
    expect(wrapper.findAll('.batch-record')).toHaveLength(2)
    expect(wrapper.text()).toContain('batchImage.list.childBadge')
  })

  it('cancels creation without submitting and clears the draft before reopening', async () => {
    const wrapper = mountView()
    await flushPromises()
    const create = await openCreate(wrapper)
    await create.get('input[placeholder="batchImage.create.taskNamePlaceholder"]').setValue('discard me')
    await create.get('textarea').setValue('discard prompt')
    const cancel = create.findAll('button').find(item => item.text() === 'common.cancel')!
    await cancel.trigger('click')

    expect(mocks.submitJob).not.toHaveBeenCalled()
    const reopened = await openCreate(wrapper)
    expect((reopened.get('input[placeholder="batchImage.create.taskNamePlaceholder"]').element as HTMLInputElement).value).toBe('')
    expect((reopened.get('textarea').element as HTMLTextAreaElement).value).toBe('')
  })

  it('submits a normalized prompt once, opens the created job and clears polling on unmount', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const wrapper = mountView()
    await flushPromises()
    const create = await openCreate(wrapper)
    await create.get('input[placeholder="batchImage.create.taskNamePlaceholder"]').setValue('  New task  ')
    await create.get('textarea').setValue('  draw a cat  ')
    await create.get('input[placeholder="batchImage.create.customIdPlaceholder"]').setValue('my image!')
    const selects = create.findAll('select')
    await selects[selects.length - 1].setValue('2')
    const submit = create.findAll('button').find(item => item.text() === 'batchImage.actions.submitJob')!
    await submit.trigger('click')
    await flushPromises()

    expect(mocks.submitJob).toHaveBeenCalledOnce()
    expect(mocks.submitJob).toHaveBeenCalledWith('key-1', {
      model: 'gemini-2.5-flash-image', task_name: 'New task', image_size: '1K', response_mime_type: 'image/png',
      items: [{ custom_id: 'my_image', prompt: 'draw a cat', output_count: 2 }],
    }, expect.stringMatching(/^sub2api-ui-/))
    expect(mocks.showSuccess).toHaveBeenCalledWith('batchImage.messages.submitted')
    expect(wrapper.find('[data-dialog="batchImage.create.title"]').exists()).toBe(false)
    expect(wrapper.get('.batch-cell-id').text()).toContain('New batch')
    expect(vi.getTimerCount()).toBeGreaterThan(0)
    wrapper.unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps the draft and reports a failed submission without opening a detail dialog', async () => {
    mocks.submitJob.mockRejectedValue(new Error('submit forbidden'))
    const wrapper = mountView()
    await flushPromises()
    const create = await openCreate(wrapper)
    await create.get('textarea').setValue('keep this prompt')
    const submit = create.findAll('button').find(item => item.text() === 'batchImage.actions.submitJob')!
    await submit.trigger('click')
    await flushPromises()

    expect(mocks.showError).toHaveBeenCalledWith('submit forbidden')
    expect(wrapper.find('[data-dialog="batchImage.create.title"]').exists()).toBe(true)
    expect(wrapper.find('[data-dialog="batchImage.detail.title"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('keep this prompt')
    expect(mocks.showSuccess).not.toHaveBeenCalled()
  })

  it('does not cancel on a declined confirmation and cancels only after confirmation', async () => {
    mocks.listJobs.mockResolvedValue(jobsResponse([job()]))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const wrapper = mountView()
    await flushPromises()
    const detail = await openRunningDetail(wrapper)
    const cancel = detail.findAll('button').find(item => item.text() === 'batchImage.actions.cancelJob')!
    await cancel.trigger('click')
    expect(mocks.cancelJob).not.toHaveBeenCalled()

    confirm.mockReturnValue(true)
    await cancel.trigger('click')
    await flushPromises()
    expect(mocks.cancelJob).toHaveBeenCalledWith('key-1', 'batch-1')
    expect(mocks.showSuccess).toHaveBeenCalledWith('batchImage.messages.cancelled')
    expect(wrapper.get('.batch-cell-status').text()).toBe('batchImage.status.cancelled')
  })

  it('does not delete on a declined confirmation and removes the record only after confirmation', async () => {
    mocks.listJobs.mockResolvedValue(jobsResponse([job({ status: 'completed', success_count: 2, actual_cost: 0.2 })]))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const wrapper = mountView()
    await flushPromises()
    await wrapper.get('.batch-cell-select input').setValue(true)
    const remove = wrapper.findAll('button').find(item => item.text() === 'batchImage.actions.deleteRecords')!
    await remove.trigger('click')
    expect(mocks.deleteJob).not.toHaveBeenCalled()

    confirm.mockReturnValue(true)
    await remove.trigger('click')
    await flushPromises()
    expect(mocks.deleteJob).toHaveBeenCalledWith('key-1', 'batch-1')
    expect(wrapper.findAll('.batch-record')).toHaveLength(0)
    expect(mocks.showSuccess).toHaveBeenCalledWith('batchImage.messages.deleted')
  })

  it('forbids mutations in admin support read-only mode while keeping download available', async () => {
    setAdminSupportContext({ userId: 2, actorId: 1 })
    mocks.listJobs.mockResolvedValue(jobsResponse([job({ status: 'completed', success_count: 2, actual_cost: 0.2 })]))
    const wrapper = mountView()
    await flushPromises()

    const create = wrapper.findAll('button').find(item => item.text() === 'batchImage.actions.createJob')!
    expect(create.attributes('disabled')).toBeDefined()
    await create.trigger('click')
    expect(wrapper.find('[data-dialog="batchImage.create.title"]').exists()).toBe(false)

    await wrapper.get('.batch-cell-select input').setValue(true)
    const remove = wrapper.findAll('button').find(item => item.text() === 'batchImage.actions.deleteRecords')!
    expect(remove.attributes('disabled')).toBeDefined()
    await remove.trigger('click')
    expect(mocks.deleteJob).not.toHaveBeenCalled()

    const detail = await openRunningDetail(wrapper)
    const cancel = detail.findAll('button').find(item => item.text() === 'batchImage.actions.cancelJob')!
    expect(cancel.attributes('disabled')).toBeDefined()
    await cancel.trigger('click')
    expect(mocks.cancelJob).not.toHaveBeenCalled()

    await detail.get('.close-dialog').trigger('click')
    await wrapper.get('button[title="common.refresh"]').trigger('click')
    await flushPromises()
    const download = wrapper.findAll('button').find(item => item.text() === 'batchImage.actions.download')!
    expect(download.attributes('disabled')).toBeUndefined()
    await download.trigger('click')
    await flushPromises()
    expect(mocks.downloadJob).toHaveBeenCalledWith('key-1', 'batch-1')
    expect(mocks.saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'batch-1.zip')
  })

  it('ignores a stale model response after the user selects another API key', async () => {
    mocks.listKeys.mockResolvedValue({ items: [apiKey(1), apiKey(2)], total: 2 })
    const first = deferred<{ object: string; data: Array<{ id: string; object: string; provider: string }> }>()
    const second = deferred<{ object: string; data: Array<{ id: string; object: string; provider: string }> }>()
    mocks.listModels.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const wrapper = mountView()
    await flushPromises()
    const create = await openCreate(wrapper)
    await create.findAll('select')[0].setValue('2')
    second.resolve({ object: 'list', data: [{ id: 'new-model', object: 'model', provider: 'gemini_api' }] })
    await flushPromises()
    first.resolve({ object: 'list', data: [{ id: 'old-model', object: 'model', provider: 'gemini_api' }] })
    await flushPromises()

    const modelSelect = create.findAll('select')[1]
    expect((modelSelect.element as HTMLSelectElement).value).toBe('new-model')
    expect(modelSelect.text()).not.toContain('old-model')
    expect(mocks.showError).not.toHaveBeenCalled()
  })
})
