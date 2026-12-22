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

  it('applies, resets and paginates filters, and reports job load failure and empty key lists', async () => {
    mocks.listKeys.mockResolvedValue({ items: [apiKey(1), apiKey(2)], total: 2 })
    mocks.listJobs.mockImplementation((key: string) => Promise.resolve(jobsResponse([
      job({ id: key === 'key-1' ? 'a' : 'b', task_name: key === 'key-1' ? 'Cat task' : 'Dog task', status: 'completed', success_count: 1, actual_cost: 0.1 }),
    ], key === 'key-1')))
    const wrapper = mountView()
    await flushPromises()
    await flushPromises()
    expect(mocks.listJobs).toHaveBeenCalledTimes(2)
    expect(wrapper.findAll('.batch-record')).toHaveLength(2)

    await wrapper.get('.batch-search').setValue('cat')
    wrapper.findComponent({ name: 'SearchInput' }).vm.$emit('search')
    await flushPromises()
    expect(mocks.listJobs.mock.calls.some(call => call[0] === 'key-2' && call[1].taskName === 'cat')).toBe(true)

    const selects = wrapper.findAll('.filter-bar select')
    await selects[0]!.setValue('1')
    await flushPromises()
    expect(mocks.listJobs).toHaveBeenLastCalledWith('key-1', expect.objectContaining({ taskName: 'cat' }))

    await selects[1]!.setValue('completed')
    await flushPromises()
    await selects[2]!.setValue('true')
    await flushPromises()
    expect(mocks.listJobs).toHaveBeenLastCalledWith('key-1', expect.objectContaining({
      taskName: 'cat', status: 'completed', downloaded: 'true', cursor: '0',
    }))

    const pagination = wrapper.findComponent({ name: 'Pagination' })
    pagination.vm.$emit('update:page', 2)
    await flushPromises()
    expect(mocks.listJobs).toHaveBeenLastCalledWith('key-1', expect.objectContaining({ cursor: '20' }))
    const pageCalls = mocks.listJobs.mock.calls.length
    pagination.vm.$emit('update:page', 2)
    pagination.vm.$emit('update:page', 0)
    pagination.vm.$emit('update:page-size', null)
    pagination.vm.$emit('update:page-size', true)
    await flushPromises()
    expect(mocks.listJobs).toHaveBeenCalledTimes(pageCalls)

    pagination.vm.$emit('update:page-size', '50')
    await flushPromises()
    expect(mocks.listJobs).toHaveBeenLastCalledWith('key-1', expect.objectContaining({ limit: 50, cursor: '0' }))

    await wrapper.findAll('button').find(button => button.text() === 'common.reset')!.trigger('click')
    await flushPromises()
    expect(mocks.listJobs.mock.calls.at(-1)![1]).toEqual({ limit: 50, cursor: '0' })

    mocks.listJobs.mockRejectedValueOnce(new Error('jobs failed'))
    await wrapper.get('button[title="common.refresh"]').trigger('click')
    await flushPromises()
    await flushPromises()
    expect(mocks.showError).toHaveBeenCalledWith('jobs failed')
    expect(wrapper.getComponent(DataTableStub).props('loading')).toBe(false)
    wrapper.unmount()

    mocks.listKeys.mockResolvedValueOnce({ items: [], total: 0 })
    mocks.listJobs.mockClear()
    const empty = mountView()
    await flushPromises()
    await flushPromises()
    expect(mocks.listJobs).not.toHaveBeenCalled()
    expect(empty.getComponent(DataTableStub).props('data')).toEqual([])
  })

  it('validates prompts and reference image uploads, including model limits and base64 payloads', async () => {
    class MockFileReader {
      result: string | null = null
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      readAsDataURL(file: File) {
        this.result = `data:${file.type};base64,QUJD`
        this.onload?.()
      }
    }
    vi.stubGlobal('FileReader', MockFileReader)
    try {
      mocks.listModels.mockResolvedValue({ object: 'list', data: [
        { id: 'gemini-2.5-flash-image', object: 'model', provider: 'gemini_api' },
        { id: 'gemini-2.5-flash', object: 'model', provider: 'gemini_api' },
      ] })
      const wrapper = mountView()
      await flushPromises()
      const create = await openCreate(wrapper)
      await flushPromises()

      await create.get('form').trigger('submit.prevent')
      await flushPromises()
      expect(mocks.showError).toHaveBeenLastCalledWith('batchImage.messages.promptRequired')

      const selects = create.findAll('select')
      expect((selects[1]!.element as HTMLSelectElement).value).toBe('gemini-2.5-flash-image')
      await create.get('textarea').setValue('  first prompt  ')
      await create.get('input[placeholder="batchImage.create.customIdPlaceholder"]').setValue('img_001')
      await create.findAll('button').find(button => button.text() === 'common.add')!.trigger('click')
      await flushPromises()
      expect(create.text()).toContain('img_001')
      expect(create.text()).toContain('first prompt')

      await create.get('textarea').setValue('second prompt')
      await create.get('input[placeholder="batchImage.create.customIdPlaceholder"]').setValue('img_001')
      await create.findAll('select')[3]!.setValue('2')
      await create.findAll('button').find(button => button.text() === 'common.add')!.trigger('click')
      await flushPromises()
      expect(create.text()).toContain('img_001_2')
      expect(create.text()).toContain('x2')

      const fileInput = create.get('input[type="file"]')
      const setFiles = async (files: unknown[]) => {
        Object.defineProperty(fileInput.element, 'files', { configurable: true, value: files })
        await fileInput.trigger('change')
        await flushPromises()
      }
      const file = (name: string, type: string, size: number) => ({ name, type, size } as unknown as File)

      await setFiles([file('bad.txt', 'text/plain', 10)])
      expect(mocks.showError).toHaveBeenLastCalledWith('batchImage.create.refFormatUnsupported')
      await setFiles([file('big.png', 'image/png', 11 * 1024 * 1024)])
      expect(mocks.showError).toHaveBeenLastCalledWith('batchImage.create.refFileTooLarge')
      await setFiles([
        file('a.png', 'image/png', 100), file('b.png', 'image/png', 100),
        file('c.png', 'image/png', 100), file('d.png', 'image/png', 100),
      ])
      expect(mocks.showError).toHaveBeenLastCalledWith('batchImage.create.refLimitExceededIgnored')
      expect(create.text()).toContain('a.png')
      expect(create.findAll('button[title="batchImage.create.removeReferenceImage"]')).toHaveLength(3)
      expect(fileInput.attributes('disabled')).toBeDefined()
      Object.defineProperty(fileInput.element, 'files', { configurable: true, value: [file('extra.png', 'image/png', 100)] })
      await (wrapper.vm as any).handleReferenceImageFiles({ target: fileInput.element })
      await flushPromises()
      expect(mocks.showError).toHaveBeenLastCalledWith('batchImage.create.refLimitReached')

      await create.findAll('button[title="batchImage.create.removeReferenceImage"]')[0]!.trigger('click')
      await flushPromises()
      expect(create.findAll('button[title="batchImage.create.removeReferenceImage"]')).toHaveLength(2)

      // A model without reference support clears drafts and rejects new uploads.
      await create.findAll('select')[1]!.setValue('gemini-2.5-flash')
      await flushPromises()
      expect(create.findAll('button[title="batchImage.create.removeReferenceImage"]')).toHaveLength(0)
      Object.defineProperty(fileInput.element, 'files', { configurable: true, value: [file('nope.png', 'image/png', 100)] })
      await (wrapper.vm as any).handleReferenceImageFiles({ target: fileInput.element })
      await flushPromises()
      expect(mocks.showError).toHaveBeenLastCalledWith('batchImage.create.modelNoReferenceImages')

      await create.findAll('select')[1]!.setValue('gemini-2.5-flash-image')
      await flushPromises()
      await setFiles([file('ref.png', 'image/png', 100)])
      await create.get('textarea').setValue('third prompt')
      await create.findAll('button').find(button => button.text() === 'common.add')!.trigger('click')
      await flushPromises()
      await create.findAll('button').find(button => button.text() === 'batchImage.actions.submitJob')!.trigger('click')
      await flushPromises()
      const submittedItems = mocks.submitJob.mock.calls[0]![1].items
      expect(submittedItems[0]).toEqual({ custom_id: 'img_001', prompt: 'first prompt' })
      expect(submittedItems[1]).toEqual({ custom_id: 'img_001_2', prompt: 'second prompt', output_count: 2 })
      expect(submittedItems[2]).toEqual({
        custom_id: expect.stringMatching(/^img_/),
        prompt: 'third prompt',
        reference_images: [expect.objectContaining({ id: 'ref.png', mime_type: 'image/png', data: 'QUJD' })],
      })
      wrapper.unmount()

      mocks.listModels.mockRejectedValueOnce(new Error('models failed'))
      const failedModels = mountView()
      await flushPromises()
      const failedCreate = await openCreate(failedModels)
      await flushPromises()
      expect(failedCreate.text()).toContain('models failed')
      failedModels.unmount()

      mocks.listModels.mockResolvedValue({ object: 'list', data: [] })
      const noModels = mountView()
      await flushPromises()
      const noModelCreate = await openCreate(noModels)
      await flushPromises()
      expect(noModelCreate.text()).toContain('batchImage.messages.noModelsHint')
      await noModelCreate.get('textarea').setValue('prompt without model')
      await noModelCreate.get('form').trigger('submit.prevent')
      await flushPromises()
      expect(mocks.showError).toHaveBeenLastCalledWith('batchImage.messages.noModelsForKey')
      noModels.unmount()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('loads detail items, previews, popovers, retries failed items, and handles detail errors', async () => {
    const partial = job({ id: 'partial', status: 'completed', item_count: 2, success_count: 1, fail_count: 1, actual_cost: 0.2 })
    mocks.listJobs.mockResolvedValue(jobsResponse([partial]))
    mocks.listItems.mockResolvedValue({ object: 'list', data: [
      { custom_id: 'img_001', prompt_preview: 'first prompt', status: 'succeeded', image_count: 1 },
      { custom_id: 'img_002', prompt_preview: 'second prompt', status: 'failed', image_count: 0, error: { code: 'EMPTY_IMAGE_OUTPUT', message: 'empty' } },
      { custom_id: 'img_003', prompt_preview: 'third prompt', status: 'failed', image_count: 0 },
    ], has_more: false })
    mocks.getJob.mockResolvedValue(partial)
    const createObjectURL = vi.fn(() => 'blob:preview-1')
    const revokeObjectURL = vi.fn()
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL })
    const originalBitmap = (window as any).createImageBitmap
    ;(window as any).createImageBitmap = vi.fn().mockResolvedValue({ width: 10, height: 10, close: vi.fn() })
    try {
      const wrapper = mountView()
      await flushPromises()
      const detail = await openRunningDetail(wrapper)
      await flushPromises()
      expect(detail.text()).toContain('img_001')
      expect(detail.text()).toContain('batchImage.itemStatus.succeeded')
      expect(detail.text()).toContain('batchImage.itemResult.emptyImageOutput')
      expect(detail.text()).toContain('batchImage.itemResult.noUsableImage')

      // Prompt popover opens on click and copies the full prompt.
      await detail.get('.batch-prompt-trigger').trigger('click')
      await flushPromises()
      const popover = document.body.querySelector('.batch-prompt-popover')
      expect(popover).toBeTruthy()
      expect(popover?.textContent).toContain('first prompt')
      ;(popover?.querySelector('button') as HTMLButtonElement).click()
      expect(mocks.copyToClipboard).toHaveBeenCalledWith('first prompt', 'batchImage.promptPopover.copied')
      window.dispatchEvent(new Event('resize'))
      await flushPromises()
      expect(document.body.querySelector('.batch-prompt-popover')).toBeNull()

      // Preview loads on demand, zooms, and recovers from a broken image.
      mocks.getItemContent.mockResolvedValue(new Blob(['image']))
      await detail.get('button[title="batchImage.detail.previewLoad"]').trigger('click')
      await flushPromises()
      await flushPromises()
      expect(mocks.getItemContent).toHaveBeenCalledWith('key-1', 'partial', 'img_001', 0)
      expect(detail.find('img').attributes('src')).toBe('blob:preview-1')
      await detail.get('button[title^="batchImage.detail.previewZoom"]').trigger('click')
      await flushPromises()
      expect(wrapper.find('[data-dialog="img_001"]').exists()).toBe(true)
      await wrapper.get('[data-dialog="img_001"] .close-dialog').trigger('click')
      await detail.get('img').trigger('error')
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:preview-1')
      expect(detail.find('button[title="batchImage.detail.previewReload"]').exists()).toBe(true)

      // Refresh errors surface separately for job refresh and item loading.
      mocks.getJob.mockRejectedValueOnce(new Error('refresh failed'))
      mocks.listItems.mockRejectedValueOnce(new Error('items failed'))
      await detail.findAll('button').find(button => button.text() === 'common.refresh')!.trigger('click')
      await flushPromises()
      expect(mocks.showError).toHaveBeenCalledWith('refresh failed')
      expect(mocks.showError).toHaveBeenCalledWith('items failed')

      // Retrying reuses loaded failed items and submits a child retry batch.
      mocks.listItems.mockResolvedValue({ object: 'list', data: [
        { custom_id: 'img_002', prompt_preview: 'retry me', status: 'failed', image_count: 0 },
      ], has_more: false })
      await detail.findAll('button').find(button => button.text() === 'common.refresh')!.trigger('click')
      await flushPromises()
      const retryJob = job({ id: 'retry-1', parent_batch_id: 'partial', task_name: 'Retry child' })
      mocks.submitJob.mockResolvedValueOnce(retryJob)
      await detail.findAll('button').find(button => button.text() === 'batchImage.actions.retryFailedItems')!.trigger('click')
      await flushPromises()
      expect(mocks.submitJob).toHaveBeenCalledWith('key-1', expect.objectContaining({
        model: 'gemini-2.5-flash-image',
        parent_batch_id: 'partial',
        provider: 'gemini_api',
        items: [{ custom_id: expect.stringMatching(/^img_002_retry_/), prompt: 'retry me' }],
      }), expect.stringMatching(/^sub2api-ui-retry-partial-/))
      expect(mocks.showSuccess).toHaveBeenCalledWith('batchImage.messages.retrySubmitted')
      wrapper.unmount()

      // Missing prompts and failed retry/cancel/delete errors are reported.
      mocks.listItems.mockResolvedValue({ object: 'list', data: [
        { custom_id: 'img_003', prompt_preview: '', status: 'failed', image_count: 0 },
      ], has_more: false })
      mocks.getJob.mockResolvedValue(partial)
      const second = mountView()
      await flushPromises()
      const secondDetail = await openRunningDetail(second)
      await flushPromises()
      await secondDetail.findAll('button').find(button => button.text() === 'batchImage.actions.retryFailedItems')!.trigger('click')
      await flushPromises()
      expect(mocks.showError).toHaveBeenCalledWith('batchImage.messages.retryMissingPrompts')

      mocks.submitJob.mockRejectedValueOnce(new Error('retry rejected'))
      mocks.listItems.mockResolvedValue({ object: 'list', data: [
        { custom_id: 'img_004', prompt_preview: 'retry prompt', status: 'failed', image_count: 0 },
      ], has_more: false })
      await secondDetail.findAll('button').find(button => button.text() === 'common.refresh')!.trigger('click')
      await flushPromises()
      await secondDetail.findAll('button').find(button => button.text() === 'batchImage.actions.retryFailedItems')!.trigger('click')
      await flushPromises()
      expect(mocks.showError).toHaveBeenLastCalledWith('retry rejected')

      mocks.cancelJob.mockRejectedValueOnce(new Error('cancel rejected'))
      vi.spyOn(window, 'confirm').mockReturnValue(true)
      mocks.getJob.mockResolvedValueOnce({ ...partial, status: 'running' })
      await secondDetail.findAll('button').find(button => button.text() === 'common.refresh')!.trigger('click')
      await flushPromises()
      await secondDetail.findAll('button').find(button => button.text() === 'batchImage.actions.cancelJob')!.trigger('click')
      await flushPromises()
      expect(mocks.showError).toHaveBeenLastCalledWith('cancel rejected')
      second.unmount()
    } finally {
      if (originalCreate === undefined) delete (URL as any).createObjectURL
      else Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: originalCreate })
      if (originalRevoke === undefined) delete (URL as any).revokeObjectURL
      else Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: originalRevoke })
      if (originalBitmap === undefined) delete (window as any).createImageBitmap
      else (window as any).createImageBitmap = originalBitmap
    }
  })

  it('bulk downloads and deletes selected records, reports failures, and copies guide instructions', async () => {
    const completed = job({ id: 'done-1', status: 'completed', success_count: 2, actual_cost: 0.2 })
    const failed = job({ id: 'failed-1', status: 'failed', success_count: 0, fail_count: 1, actual_cost: 0 })
    mocks.listJobs.mockResolvedValue(jobsResponse([completed, failed]))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const wrapper = mountView()
    await flushPromises()

    const selects = wrapper.findAll('.batch-cell-select input')
    await selects[0]!.setValue(true)
    await selects[1]!.setValue(true)
    expect(wrapper.findAll('button').some(button => button.text() === 'batchImage.actions.downloadSelected')).toBe(true)
    expect(wrapper.findAll('button').some(button => button.text() === 'batchImage.actions.deleteRecords')).toBe(true)

    await wrapper.findAll('button').find(button => button.text() === 'batchImage.actions.downloadSelected')!.trigger('click')
    await flushPromises()
    expect(mocks.downloadJob).toHaveBeenCalledTimes(1)
    expect(mocks.downloadJob).toHaveBeenCalledWith('key-1', 'done-1')
    expect(mocks.saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'done-1.zip')
    expect(mocks.showSuccess).toHaveBeenCalledWith('batchImage.messages.batchDownloadStarted')
    expect(wrapper.findAll('.batch-cell-downloaded')[0]!.text()).not.toBe('batchImage.list.notDownloaded')

    mocks.downloadJob.mockRejectedValueOnce(new Error('bulk download failed'))
    await wrapper.findAll('button').find(button => button.text() === 'batchImage.actions.downloadSelected')!.trigger('click')
    await flushPromises()
    expect(mocks.showError).toHaveBeenLastCalledWith('bulk download failed')

    const deleteSelected = wrapper.findAll('button').find(button => button.text() === 'batchImage.actions.deleteRecords')!
    await deleteSelected.trigger('click')
    expect(mocks.deleteJob).not.toHaveBeenCalled()
    confirm.mockReturnValue(true)
    mocks.deleteJob.mockRejectedValueOnce(new Error('bulk delete failed'))
    await deleteSelected.trigger('click')
    await flushPromises()
    expect(mocks.showError).toHaveBeenLastCalledWith('bulk delete failed')

    mocks.deleteJob.mockResolvedValue(undefined)
    mocks.deleteJob.mockClear()
    await deleteSelected.trigger('click')
    await flushPromises()
    expect(mocks.deleteJob).toHaveBeenCalledTimes(2)
    expect(mocks.deleteJob).toHaveBeenCalledWith('key-1', 'done-1')
    expect(mocks.deleteJob).toHaveBeenCalledWith('key-1', 'failed-1')
    expect(mocks.showSuccess).toHaveBeenCalledWith('batchImage.messages.deleted')
    expect(wrapper.findAll('.batch-record')).toHaveLength(0)

    await wrapper.findAll('button').find(button => button.text() === 'batchImage.actions.usageGuide')!.trigger('click')
    const guide = dialog(wrapper, 'batchImage.guide.title')
    expect(guide.text()).toContain('batchImage.guide.skillTitle')
    await guide.findAll('button').find(button => button.text() === 'batchImage.actions.copyInstruction')!.trigger('click')
    expect(mocks.copyToClipboard).toHaveBeenCalledWith(expect.stringContaining('sub2api-batch-image'), 'batchImage.messages.copiedInstruction')
    await guide.findAll('button').find(button => button.text() === 'common.close')!.trigger('click')
    expect(wrapper.find('[data-dialog="batchImage.guide.title"]').exists()).toBe(false)
    wrapper.unmount()

    // Row-level delete/retry menu errors and success.
    mocks.listJobs.mockResolvedValue(jobsResponse([failed]))
    const failedWrapper = mountView()
    await flushPromises()
    await failedWrapper.get('button[title="batchImage.actions.moreActions"]').trigger('click')
    const deleteButton = Array.from(document.body.querySelectorAll('button'))
      .find(button => button.textContent?.includes('batchImage.actions.deleteRecords')) as HTMLButtonElement
    expect(deleteButton).toBeTruthy()
    confirm.mockReturnValue(true)
    mocks.deleteJob.mockRejectedValueOnce(new Error('delete rejected'))
    deleteButton.click()
    await flushPromises()
    expect(mocks.showError).toHaveBeenLastCalledWith('delete rejected')
    failedWrapper.unmount()
  })

  it('covers prompt popovers, selection toggles, downloads, filter cleanup and error mappers', async () => {
    vi.useFakeTimers()
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any

    expect(vm.isSuccessfulImageItem({ status: 'succeeded', image_count: 1 })).toBe(true)
    expect(vm.isSuccessfulImageItem({ status: 'success', image_count: 2 })).toBe(true)
    expect(vm.isSuccessfulImageItem({ status: 'failed', image_count: 1 })).toBe(false)
    expect(vm.isSuccessfulImageItem({ status: 'succeeded', image_count: 0 })).toBe(false)
    expect(vm.retrySourceCustomID('item_retry_abc_retry_def')).toBe('item')
    expect(vm.retrySourceCustomID('')).toBe('')
    expect(vm.batchImageErrorReference({ code: 'E1', requestId: 'r1' })).toBe('（batchImage.messages.errorCodeRef, batchImage.messages.requestIdRef）')
    expect(vm.batchImageErrorReference({ status: 500 })).toBe('（batchImage.messages.httpStatusRef）')
    expect(vm.batchImageErrorReference({})).toBe('')
    expect(vm.batchImagePlainError('plain')).toBe('plain')
    expect(vm.batchImageAdminError('base', {})).toBe('base batchImage.messages.adminReference')
    expect(vm.batchImageErrorMessage({ code: 'API_KEY_REQUIRED' }, 'fallback')).toBe('batchImage.messages.authRequired')
    expect(vm.batchImageErrorMessage({ code: '401' }, 'fallback')).toBe('batchImage.messages.authRequired')
    expect(vm.batchImageErrorMessage({ code: 'BATCH_IMAGE_NO_ACCOUNT_AVAILABLE' }, 'fallback')).toContain('batchImage.messages.adminReference')
    expect(vm.batchImageErrorMessage({ message: 'unsupported batch image provider' }, 'fallback')).toContain('batchImage.messages.adminReference')
    expect(vm.batchImageErrorMessage({ code: 'BATCH_IMAGE_VERTEX_GCS_BUCKET_MISSING' }, 'fallback')).toContain('batchImage.messages.adminReference')
    expect(vm.batchImageErrorMessage({ code: 'BATCH_IMAGE_PROVIDER_SUBMIT_FAILED' }, 'fallback')).toContain('batchImage.messages.adminReference')
    expect(vm.batchImageErrorMessage({ code: 'BATCH_IMAGE_QUEUE_FAILED' }, 'fallback')).toContain('batchImage.messages.adminReference')
    expect(vm.batchImageErrorMessage({ code: 'BATCH_IMAGE_BILLING_HOLD_FAILED' }, 'fallback')).toContain('batchImage.messages.adminReference')
    expect(vm.batchImageErrorMessage({ code: 'BATCH_IMAGE_GROUP_DISABLED' }, 'fallback')).toBe('batchImage.messages.groupDisabled')
    expect(vm.batchImageErrorMessage({ code: 'BATCH_IMAGE_SETTLEMENT_PRICING_MISSING' }, 'fallback')).toContain('batchImage.messages.adminReference')
    expect(vm.batchImageErrorMessage({ code: 'BATCH_IMAGE_INSUFFICIENT_BALANCE' }, 'fallback')).toBe('batchImage.messages.insufficientBalance')
    expect(vm.batchImageErrorMessage({ code: 'BATCH_IMAGE_INVALID_MODEL' }, 'fallback')).toBe('batchImage.messages.invalidModel')
    expect(vm.batchImageErrorMessage({ code: 'BATCH_IMAGE_IDEMPOTENCY_CONFLICT' }, 'fallback')).toBe('batchImage.messages.idempotencyConflict')
    expect(vm.batchImageErrorMessage({ code: 'BATCH_IMAGE_RESULT_MISSING' }, 'fallback')).toContain('batchImage.messages.adminReference')
    expect(vm.batchImageErrorMessage({ code: 'BATCH_IMAGE_ITEM_FAILED' }, 'fallback')).toBe('batchImage.messages.itemFailed')
    expect(vm.batchImageErrorMessage({ code: 'BATCH_IMAGE_DOWNLOAD_LIMITED' }, 'fallback')).toBe('batchImage.messages.downloadLimited')
    expect(vm.batchImageErrorMessage({ message: 'other failure' }, 'fallback')).toContain('other failure')
    expect(vm.batchImageErrorMessage({}, 'fallback')).toBe('fallback')

    vm.promptRows = [
      { localId: 'a', custom_id: 'c1', prompt: 'one', output_count: 1, reference_images: [] },
      { localId: 'b', custom_id: 'c2', prompt: 'two', output_count: 1, reference_images: [] },
    ]
    vm.removePromptRow(0)
    expect(vm.promptRows.map((row: any) => row.custom_id)).toEqual(['c2'])
    vm.referenceImageDrafts = [{ id: 'r1' }, { id: 'r2' }]
    vm.removeReferenceImageDraft(0)
    expect(vm.referenceImageDrafts).toEqual([{ id: 'r2' }])

    vm.batchJobs = [
      { ...job({ id: 'p1' }), api_key_id: 1, is_child: false },
      { ...job({ id: 'c1', parent_batch_id: 'p1' }), api_key_id: 1, is_child: true },
      { ...job({ id: 'p2' }), api_key_id: 1, is_child: false },
    ]
    vm.expandedParentIds = new Set(['p1'])
    vm.toggleAllVisible(true)
    expect(vm.selectedJobIds).toEqual(new Set(['p1', 'c1', 'p2']))
    vm.toggleAllVisible(false)
    expect(vm.selectedJobIds).toEqual(new Set())

    const target = document.createElement('button')
    document.body.appendChild(target)
    vm.schedulePromptPopoverOpen({ currentTarget: target }, 'prompt text')
    vi.advanceTimersByTime(520)
    expect(vm.promptPopover.visible).toBe(true)
    expect(vm.promptPopover.text).toBe('prompt text')
    vm.schedulePromptPopoverClose()
    vi.advanceTimersByTime(180)
    expect(vm.promptPopover.visible).toBe(false)
    vm.schedulePromptPopoverOpen({ currentTarget: null }, 'text')
    vm.schedulePromptPopoverOpen({ currentTarget: target }, '')
    vm.closePromptPopover()
    target.remove()

    vm.currentJob = job({ id: 'p1', status: 'completed', success_count: 1 })
    mocks.downloadJob.mockResolvedValueOnce(new Blob(['zip']))
    await vm.downloadSelected()
    expect(mocks.downloadJob).toHaveBeenCalledWith('key-1', 'p1')
    expect(mocks.saveBlob).toHaveBeenCalled()

    mocks.listKeys.mockResolvedValueOnce({ items: [apiKey(1)], total: 1 })
    vm.filters.apiKeyId = '999'
    await vm.loadApiKeys()
    expect(vm.filters.apiKeyId).toBe('')

    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    mocks.listKeys.mockRejectedValueOnce(new Error('keys failed'))
    await vm.loadApiKeys()
    expect(mocks.showError).toHaveBeenCalledWith('keys failed')
    consoleWarn.mockRestore()
    vi.useRealTimers()
    wrapper.unmount()
  })

  it('covers preview cache storage, thumbnail fallbacks, polling timers, child sorting, and file reader failures', async () => {
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createObjectURL = vi.fn((blob: Blob) => `blob:cache-${(blob as Blob & { tag?: string }).tag || 'x'}`)
    const revokeObjectURL = vi.fn()
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL })
    const records = new Map<string, any>()
    const store = {
      createIndex: vi.fn(),
      get: (key: string) => {
        const req: any = {}
        Promise.resolve().then(() => { req.result = records.get(key); req.onsuccess?.() })
        return req
      },
      put: (record: any) => {
        const req: any = {}
        Promise.resolve().then(() => { records.set(record.key, record); req.result = record.key; req.onsuccess?.() })
        return req
      },
      delete: (key: string) => {
        const req: any = {}
        Promise.resolve().then(() => { records.delete(key); req.result = undefined; req.onsuccess?.() })
        return req
      },
      getAll: () => {
        const req: any = {}
        Promise.resolve().then(() => { req.result = Array.from(records.values()); req.onsuccess?.() })
        return req
      },
    }
    const db = {
      objectStoreNames: { contains: () => false },
      createObjectStore: () => store,
      transaction: () => ({ objectStore: () => store }),
    }
    const indexedDBMock = {
      open: vi.fn(() => {
        const req: any = {}
        Promise.resolve().then(() => {
          req.result = db
          req.onupgradeneeded?.()
          req.onsuccess?.()
        })
        return req
      }),
    }
    const originalIndexedDB = Object.getOwnPropertyDescriptor(window, 'indexedDB')
    Object.defineProperty(window, 'indexedDB', { configurable: true, value: indexedDBMock })
    const originalBitmap = Object.getOwnPropertyDescriptor(window, 'createImageBitmap')
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.useFakeTimers()
    try {
      const wrapper = mountView()
      await flushPromises()
      const vm = wrapper.vm as any

      expect(vm.previewCacheKey('b/1', 'c 2', 1)).toBe('b%2F1:c%202:1')
      expect(vm.previewCacheSupported()).toBe(true)
      const blob = new Blob(['preview'])
      const req: any = { result: 'ok' }
      const success = vm.idbRequest(req)
      req.onsuccess()
      await expect(success).resolves.toBe('ok')
      const failReq: any = { error: new Error('idb failed') }
      const failed = vm.idbRequest(failReq)
      failReq.onerror()
      await expect(failed).rejects.toThrow('idb failed')

      const dbFirst = vm.openPreviewCacheDB()
      const dbSecond = vm.openPreviewCacheDB()
      expect(dbSecond).toBe(dbFirst)
      await expect(dbFirst).resolves.toBe(db)
      expect(store.createIndex).toHaveBeenCalledWith('lastAccessedAt', 'lastAccessedAt', { unique: false })

      await vm.touchCachedPreview('missing', Date.now())
      await vm.putCachedPreviewBlob('fresh', blob)
      await flushPromises()
      expect(records.get('fresh').size).toBe(blob.size)
      const cached = await vm.getCachedPreviewBlob('fresh')
      expect(cached).toBe(blob)
      await flushPromises()
      expect(records.get('fresh').lastAccessedAt).toBeGreaterThan(0)
      await expect(vm.getCachedPreviewBlob('unknown')).resolves.toBeNull()

      records.set('stale', {
        key: 'stale', blob, size: blob.size,
        createdAt: Date.now() - 4 * 24 * 60 * 60 * 1000,
        lastAccessedAt: Date.now() - 4 * 24 * 60 * 60 * 1000,
      })
      await expect(vm.getCachedPreviewBlob('stale')).resolves.toBeNull()
      await flushPromises()
      expect(records.has('stale')).toBe(false)

      await vm.touchCachedPreview('fresh', 123456)
      await flushPromises()
      expect(records.get('fresh').lastAccessedAt).toBe(123456)
      await vm.deleteCachedPreview('fresh')
      await flushPromises()
      expect(records.has('fresh')).toBe(false)

      records.set('old-small', {
        key: 'old-small', blob, size: 10,
        createdAt: Date.now() - 10 * 24 * 60 * 60 * 1000,
        lastAccessedAt: 1,
      })
      records.set('old-large', {
        key: 'old-large', blob, size: 50 * 1024 * 1024,
        createdAt: Date.now(), lastAccessedAt: 2,
      })
      records.set('new-small', {
        key: 'new-small', blob, size: 10,
        createdAt: Date.now(), lastAccessedAt: 3,
      })
      await vm.cleanupPreviewCache()
      await flushPromises()
      expect(records.has('old-small')).toBe(false)
      expect(records.has('old-large')).toBe(false)
      expect(records.has('new-small')).toBe(true)

      records.clear()
      const freshBlob = Object.assign(new Blob(['cached']), { tag: 'cached' })
      records.set('batch-1:img_cached:0', {
        key: 'batch-1:img_cached:0', blob: freshBlob, size: freshBlob.size,
        createdAt: Date.now(), lastAccessedAt: Date.now(),
      })
      vm.selectedBatchId = 'batch-1'
      await vm.hydrateCachedItemPreviews([
        { batch_id: 'batch-1', custom_id: 'img_cached', status: 'succeeded', image_count: 1 },
      ])
      await flushPromises()
      expect(createObjectURL).toHaveBeenCalledWith(freshBlob)
      expect(vm.itemPreviewUrls[vm.previewCacheKey('batch-1', 'img_cached', 0)]).toBeTruthy()

      mocks.getItemContent.mockRejectedValueOnce(new Error('preview failed'))
      const item = { batch_id: 'batch-1', custom_id: 'img_retry', status: 'succeeded', image_count: 1 }
      await vm.loadItemPreview(item)
      expect(vm.previewErrorIds.has(vm.itemPreviewKey(item))).toBe(true)
      expect(mocks.showError).toHaveBeenCalledWith('preview failed')

      mocks.getItemContent.mockResolvedValueOnce(new Blob(['image']))
      const fakeCtx = { drawImage: vi.fn() }
      const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx as any)
      const toBlob = vi.fn((callback: (blob: Blob | null) => void) => callback(new Blob(['thumb'])))
      Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', { configurable: true, value: toBlob })
      Object.defineProperty(window, 'createImageBitmap', {
        configurable: true,
        writable: true,
        value: vi.fn().mockResolvedValue({ width: 100, height: 50, close: vi.fn() }),
      })
      await vm.loadItemPreview(item)
      await flushPromises()
      expect(vm.previewErrorIds.has(vm.itemPreviewKey(item))).toBe(false)
      expect(fakeCtx.drawImage).toHaveBeenCalled()
      expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/webp', expect.any(Number))
      expect(vm.itemPreviewUrls[vm.itemPreviewKey(item)]).toBeTruthy()

      toBlob.mockImplementationOnce((callback: (blob: Blob | null) => void) => callback(null))
      await expect(vm.createThumbnailBlob(new Blob(['x']))).rejects.toThrow('thumbnail unavailable')
      getContext.mockReturnValueOnce(null)
      await expect(vm.createThumbnailBlob(new Blob(['x']))).rejects.toThrow('canvas unavailable')

      delete (window as any).createImageBitmap
      const images: any[] = []
      class FakeImage {
        naturalWidth = 8
        naturalHeight = 6
        onload: (() => void) | null = null
        onerror: (() => void) | null = null
        set src(_value: string) {
          images.push(this)
          if (images.length === 1) queueMicrotask(() => this.onload?.())
          else queueMicrotask(() => this.onerror?.())
        }
      }
      vi.stubGlobal('Image', FakeImage)
      getContext.mockReturnValue(fakeCtx as any)
      toBlob.mockImplementation((callback: (blob: Blob | null) => void) => callback(new Blob(['thumb'])))
      await expect(vm.createThumbnailBlob(new Blob(['x']))).resolves.toBeInstanceOf(Blob)
      await expect(vm.createThumbnailBlob(new Blob(['y']))).rejects.toThrow('image unavailable')
      expect(revokeObjectURL).toHaveBeenCalled()

      class FailingFileReader {
        error: Error | null = null
        result: string | ArrayBuffer | null = null
        onerror: (() => void) | null = null
        onload: (() => void) | null = null
        readAsDataURL(file: File) {
          if (file.name === 'fail') {
            this.error = new Error('read failed')
            this.onerror?.()
            return
          }
          this.result = 'data:image/png;base64,AA=='
          this.onload?.()
        }
      }
      vi.stubGlobal('FileReader', FailingFileReader)
      await expect(vm.readFileAsBase64(new File(['x'], 'ok', { type: 'image/png' }))).resolves.toBe('AA==')
      await expect(vm.readFileAsBase64(new File(['x'], 'fail', { type: 'image/png' }))).rejects.toThrow('read failed')
      class NoCommaFileReader extends FailingFileReader {
        readAsDataURL() {
          this.result = 'raw-base64'
          this.onload?.()
        }
      }
      vi.stubGlobal('FileReader', NoCommaFileReader)
      await expect(vm.readFileAsBase64(new File(['x'], 'raw', { type: 'image/png' }))).resolves.toBe('raw-base64')

      vm.batchJobs = [
        { ...job({ id: 'parent' }), api_key_id: 1, is_child: false },
        { ...job({ id: 'child-b', parent_batch_id: 'parent', created_at: 20 }), api_key_id: 1, is_child: true },
        { ...job({ id: 'child-a', parent_batch_id: 'parent', created_at: 10 }), api_key_id: 1, is_child: true },
      ]
      expect(vm.childrenByParent.get('parent').map((row: any) => row.id)).toEqual(['child-a', 'child-b'])

      vm.currentJob = job({ id: 'done', status: 'completed' })
      vm.startPolling()
      expect(vm.pollTimer).not.toBeNull()
      vi.advanceTimersByTime(8000)
      expect(vm.pollTimer).toBeNull()
      records.set('timer-stale', {
        key: 'timer-stale', blob, size: blob.size,
        createdAt: Date.now() - 10 * 24 * 60 * 60 * 1000,
        lastAccessedAt: 1,
      })
      vi.advanceTimersByTime(3600000)
      await flushPromises()
      expect(indexedDBMock.open).toHaveBeenCalled()
      expect(records.has('timer-stale')).toBe(false)
      expect(consoleError).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
      consoleError.mockRestore()
      if (originalCreate === undefined) delete (URL as any).createObjectURL
      else Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: originalCreate })
      if (originalRevoke === undefined) delete (URL as any).revokeObjectURL
      else Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: originalRevoke })
      if (originalIndexedDB) Object.defineProperty(window, 'indexedDB', originalIndexedDB)
      else delete (window as any).indexedDB
      if (originalBitmap) Object.defineProperty(window, 'createImageBitmap', originalBitmap)
      else delete (window as any).createImageBitmap
      vi.unstubAllGlobals()
    }
  })
})