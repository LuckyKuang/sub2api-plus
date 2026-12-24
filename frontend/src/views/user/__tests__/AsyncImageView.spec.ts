import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'

import AsyncImageView from '../AsyncImageView.vue'
import DateTimePicker from '@/components/common/DateTimePicker.vue'
import Select from '@/components/common/Select.vue'
import { installAppStyles } from '@/__tests__/appStyles'
import { setAdminSupportContext } from '@/utils/adminSupportContext'
import {
  AsyncImageDownloadValidationError,
  listAsyncImageModels,
  preferredAsyncImageModel,
  saveAsyncImageBlob,
  submitAsyncImageEdit,
  submitAsyncImageGeneration,
} from '@/api/asyncImage'

enableAutoUnmount(afterEach)

const {
  keysList,
  deleteUserImageTask,
  listUserImageTasks,
  getUserImageTaskFilters,
  getUserImageTask,
  downloadUserImageTaskZip,
  showError,
  showSuccess,
} = vi.hoisted(() => ({
  keysList: vi.fn(),
  deleteUserImageTask: vi.fn(),
  listUserImageTasks: vi.fn(),
  getUserImageTaskFilters: vi.fn(),
  getUserImageTask: vi.fn(),
  downloadUserImageTaskZip: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
}))

vi.mock('@/api', () => ({
  keysAPI: { list: keysList },
}))

vi.mock('@/api/asyncImage', () => ({
  AsyncImageDownloadValidationError: class AsyncImageDownloadValidationError extends Error {},
  listAsyncImageModels: vi.fn().mockResolvedValue([]),
  preferredAsyncImageModel: vi.fn().mockReturnValue(''),
  saveAsyncImageBlob: vi.fn(),
  submitAsyncImageEdit: vi.fn(),
  submitAsyncImageGeneration: vi.fn(),
}))

// History is user-scoped: the console never passes an API key to read or delete.
vi.mock('@/api/imageTasks', () => ({
  deleteUserImageTask,
  downloadUserImageTaskZip,
  getUserImageTask,
  listUserImageTasks,
  getUserImageTaskFilters,
}))

vi.mock('@/stores/app', () => ({
  useAppStore: () => ({ showError, showSuccess }),
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  const { default: messages } = await import('@/i18n/locales/en/asyncImage')
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string, params?: Record<string, unknown>) => {
        if (key.startsWith('asyncImage.status.')) {
          const status = key.slice('asyncImage.status.'.length) as keyof typeof messages.asyncImage.status
          return messages.asyncImage.status[status] || key
        }
        if (params?.taskId) return key + ':' + String(params.taskId)
        if (params?.page) return key + ':' + String(params.page)
        return key
      },
    }),
  }
})

const pageLayoutStub = {
  template: '<div><slot name="filters" /><slot name="table" /><slot name="pagination" /></div>',
}
const appLayoutStub = { template: '<main><slot /></main>' }
const baseDialogStub = {
  props: ['show'],
  template: '<section v-if="show" class="base-dialog"><slot /><slot name="footer" /></section>',
}
const dataTableStub = {
  props: ['data'],
  template: '<div class="data-table"><div v-for="row in data" :key="row.task_id" class="data-row" :data-task-id="row.task_id"><slot name="cell-status" :row="row" /><slot name="cell-actions" :row="row" /></div><slot v-if="data.length === 0" name="empty" /></div>',
}
const iconStub = {
  props: ['name'],
  template: '<span class="icon" :data-icon="name" />',
}

const failedTask = {
  id: 'imgtask_failed',
  task_id: 'imgtask_failed',
  object: 'image.generation.task',
  status: 'failed',
  created_at: 1,
  expires_at: 2,
  error: { message: 'upstream failed' },
  thumbnail_urls: [],
  download_available: false,
}

const completedTask = {
  ...failedTask,
  id: 'imgtask_completed',
  task_id: 'imgtask_completed',
  status: 'completed',
  completed_at: 66,
  error: undefined,
}

const unarchivedTask = {
  ...completedTask,
  id: 'imgtask_unarchived',
  task_id: 'imgtask_unarchived',
  read_status: 'unarchived' as const,
  download_available: false,
}

function mountView(realTable = false) {
  return mount(AsyncImageView, {
    props: { canSubmit: true },
    attachTo: document.body,
    global: {
      stubs: {
        AppLayout: appLayoutStub,
        TablePageLayout: pageLayoutStub,
        DataTable: realTable ? false : dataTableStub,
        BaseDialog: baseDialogStub,
        Icon: iconStub,
      },
    },
  })
}

async function clickButtonByText(wrapper: VueWrapper, text: string) {
  const button = wrapper.findAll('button').find(button => button.text() === text)
  expect(button, 'Expected button: ' + text).toBeDefined()
  await button!.trigger('click')
}

describe('AsyncImageView task management', () => {
  let removeStyles: () => void
  beforeAll(async () => { removeStyles = await installAppStyles() }, 30_000)
  afterAll(() => removeStyles?.())

  beforeEach(() => {
    setAdminSupportContext(null)
    keysList.mockReset()
    deleteUserImageTask.mockReset()
    getUserImageTask.mockReset()
    downloadUserImageTaskZip.mockReset()
    listUserImageTasks.mockReset()
    showError.mockReset()
    showSuccess.mockReset()
    vi.mocked(listAsyncImageModels).mockReset().mockResolvedValue([])
    vi.mocked(preferredAsyncImageModel).mockReset().mockReturnValue('')
    vi.mocked(saveAsyncImageBlob).mockReset()
    vi.mocked(submitAsyncImageEdit).mockReset()
    vi.mocked(submitAsyncImageGeneration).mockReset()
    keysList.mockResolvedValue({
      items: [{
        id: 9,
        user_id: 7,
        key: 'sk-selected-key',
        name: 'A very long selected API key name that must truncate',
        status: 'active',
        group: { platform: 'openai', allow_image_generation: true },
      }],
    })
    deleteUserImageTask.mockResolvedValue(undefined)
    getUserImageTaskFilters.mockResolvedValue({ platforms: ['grok', 'openai', 'unknown'], models: ['retired-image-model', 'gpt-image-1'] })
    getUserImageTask.mockImplementation(async (id: string) => id === failedTask.task_id ? failedTask : completedTask)
    listUserImageTasks.mockResolvedValue({ object: 'list', data: [failedTask, completedTask], has_more: false })
  })

  afterEach(() => {
    setAdminSupportContext(null)
    document.body.innerHTML = ''
    vi.clearAllMocks()
    vi.useRealTimers()
  })

  it('uses matching shared Select triggers for the platform and status filters', async () => {
    const wrapper = mountView()
    await flushPromises()

    const platformFilter = wrapper.get('[data-testid="async-image-platform-filter"]')
    const statusFilter = wrapper.get('[data-testid="async-image-status-filter"]')

    expect(platformFilter.element.tagName).toBe('BUTTON')
    expect(statusFilter.element.tagName).toBe('BUTTON')
    expect(platformFilter.classes()).toEqual(statusFilter.classes())
    expect(platformFilter.find('[role="listbox"]').exists()).toBe(false)
    expect(platformFilter.attributes('aria-label')).toBe('asyncImage.filters.allPlatforms')
    expect(statusFilter.attributes('aria-label')).toBe('asyncImage.filters.allStatuses')
  })

  it('loads every key of the signed-in user without an API key filter', async () => {
    const wrapper = mountView()
    await flushPromises()

    expect(listUserImageTasks).toHaveBeenCalledWith(expect.objectContaining({ offset: 0, platform: '', model: '' }))
    expect(wrapper.find('[data-testid="async-image-api-key-filter"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="view-task-imgtask_failed"]').exists()).toBe(true)
  })

  it('does not restart polling when an in-flight poll completes after unmount', async () => {
    // Leaving the panel ends its requests, even when the old scope's HTTP read
    // finishes after the login/support target has changed.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const processing = { ...completedTask, status: 'processing' }
    let finishPoll!: (task: typeof processing) => void
    const pendingPoll = new Promise<typeof processing>(resolve => { finishPoll = resolve })
    listUserImageTasks.mockResolvedValue({ object: 'list', data: [processing], has_more: false })
    getUserImageTask.mockResolvedValueOnce(processing).mockReturnValueOnce(pendingPoll)
    const wrapper = mountView()
    await flushPromises()
    vi.advanceTimersByTime(3000)
    await flushPromises()
    expect(getUserImageTask).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(3000)
    await flushPromises()
    expect(getUserImageTask).toHaveBeenCalledTimes(2)

    wrapper.unmount()
    setAdminSupportContext({ actorId: 1, userId: 42 })
    finishPoll(processing)
    await flushPromises()
    vi.advanceTimersByTime(9000)
    await flushPromises()
    expect(getUserImageTask).toHaveBeenCalledTimes(2)
    expect(listUserImageTasks).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['keys', 'filters'])('does not continue initial loading after unmount while %s are pending', async dependency => {
    let finish!: (value: unknown) => void
    const pending = new Promise<unknown>(resolve => { finish = resolve })
    if (dependency === 'keys') keysList.mockReturnValueOnce(pending)
    else getUserImageTaskFilters.mockReturnValueOnce(pending)
    const wrapper = mountView()
    await flushPromises()
    expect(listUserImageTasks).not.toHaveBeenCalled()
    wrapper.unmount()
    setAdminSupportContext({ actorId: 1, userId: 42 })
    finish(dependency === 'keys'
      ? { items: [{ id: 9 }], pages: 2 }
      : { platforms: ['openai'], models: [] })
    await flushPromises()
    expect(keysList).toHaveBeenCalledTimes(1)
    expect(listUserImageTasks).not.toHaveBeenCalled()
    expect(getUserImageTask).not.toHaveBeenCalled()
    expect(showError).not.toHaveBeenCalled()
  })

  it('discards a pending poll when a newer task list replaces its generation', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const processing = { ...completedTask, status: 'processing' }
    let finishPoll!: (task: typeof processing) => void
    getUserImageTask.mockReturnValue(new Promise<typeof processing>(resolve => { finishPoll = resolve }))
    listUserImageTasks
      .mockResolvedValueOnce({ object: 'list', data: [processing], has_more: false })
      .mockResolvedValue({ object: 'list', data: [completedTask], has_more: false })
    const wrapper = mountView()
    await flushPromises()
    vi.advanceTimersByTime(3000)
    await flushPromises()
    expect(getUserImageTask).toHaveBeenCalledTimes(1)
    await wrapper.get('button[title="asyncImage.actions.refresh"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-task-id="imgtask_completed"] .badge').text()).toBe('Completed')
    finishPoll(processing)
    await flushPromises()
    expect(wrapper.get('[data-task-id="imgtask_completed"] .badge').text()).toBe('Completed')
    vi.advanceTimersByTime(6000)
    await flushPromises()
    expect(getUserImageTask).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('polls small thumbnails for the list and large thumbnails for an open detail', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const processing = { ...completedTask, status: 'processing' }
    const pending = { ...completedTask, thumbnail_pending: true, completed_at: Math.floor(Date.now() / 1000) }
    const small = 'https://oss.example.test/small.jpg'
    const large = 'https://oss.example.test/large.jpg'
    listUserImageTasks.mockResolvedValue({ object: 'list', data: [processing], has_more: false })
    getUserImageTask.mockResolvedValue(processing)
    const wrapper = mountView(true)
    await flushPromises()
    await wrapper.get('[data-testid="view-task-imgtask_completed"]').trigger('click')
    await flushPromises()
    getUserImageTask.mockResolvedValue(pending)
    vi.advanceTimersByTime(3000)
    await flushPromises()
    expect(wrapper.get('.base-dialog').text()).toContain('asyncImage.detail.thumbnailPending')
    getUserImageTask.mockImplementation(async (_id: string, variant?: string) => ({
      ...completedTask, thumbnail_urls: [variant === 'small' ? small : large],
    }))
    vi.advanceTimersByTime(3000)
    await flushPromises()
    expect(wrapper.get('table img').attributes('src')).toBe(small)
    expect(wrapper.get('.base-dialog img').attributes('src')).toBe(large)
    await wrapper.get('.base-dialog img').trigger('error')
    expect(wrapper.find('.base-dialog img').exists()).toBe(false)
    expect(wrapper.get('.base-dialog').text()).toContain('asyncImage.detail.noImage')
  })

  // Proposal R1/R2: switching new submissions off must leave history readable.
  it('disables creation while retaining history and failed-task management', async () => {
    const wrapper = mountView()
    await wrapper.setProps({ canSubmit: false })
    await flushPromises()

    const create = wrapper.findAll('button').find(button => button.text().includes('asyncImage.actions.create'))!
    expect(create.attributes('disabled')).toBeDefined()
    await create.trigger('click')
    expect(wrapper.find('.base-dialog').exists()).toBe(false)
    expect(wrapper.find('[data-testid="view-task-imgtask_failed"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="delete-task-imgtask_failed"]').exists()).toBe(true)
  })

  it('offers the real Composite image key in the creation form', async () => {
    keysList.mockResolvedValue({ items: [{ id: 1475, user_id: 7, key: 'sk-composite-test', name: 'images', status: 'active', group: { platform: 'composite', status: 'active', allow_image_generation: true } }] })
    const wrapper = mountView()
    await flushPromises()
    await clickButtonByText(wrapper, 'asyncImage.actions.create')
    await flushPromises()
    expect(wrapper.get('.base-dialog').text()).not.toContain('asyncImage.create.noKeys')
    expect(wrapper.get('.base-dialog').text()).toContain('images')
  })

  it('sends the platform filter to the user-scoped list request', async () => {
    const wrapper = mountView()
    await flushPromises()

    await wrapper.get('[data-testid="async-image-platform-filter"]').trigger('click')
    const grokOption = Array.from(document.querySelectorAll('[role="option"]'))
      .find(option => option.textContent?.includes('Grok'))
    expect(grokOption).toBeTruthy()
    ;(grokOption as HTMLElement).click()
    await flushPromises()

    expect(listUserImageTasks).toHaveBeenLastCalledWith(expect.objectContaining({ platform: 'grok', offset: 0 }))
  })

  it('offers unknown platforms and retired models from user history', async () => {
    const wrapper = mountView()
    await flushPromises()
    await wrapper.get('[data-testid="async-image-platform-filter"]').trigger('click')
    const unknown = Array.from(document.querySelectorAll('[role="option"]'))
      .find(option => option.textContent?.includes('asyncImage.filters.unknownPlatform'))
    expect(unknown).toBeTruthy()
    ;(unknown as HTMLElement).click()
    await flushPromises()
    expect(listUserImageTasks).toHaveBeenLastCalledWith(expect.objectContaining({ platform: 'unknown', offset: 0 }))

    await wrapper.get('[data-testid="async-image-model-filter"]').trigger('click')
    const retired = Array.from(document.querySelectorAll('[role="option"]'))
      .find(option => option.textContent?.includes('retired-image-model'))
    expect(retired).toBeTruthy()
    ;(retired as HTMLElement).click()
    await flushPromises()
    expect(listUserImageTasks).toHaveBeenLastCalledWith(expect.objectContaining({ model: 'retired-image-model', offset: 0 }))
  })

  it('sends absolute start-inclusive/end-exclusive timestamps and resets the page', async () => {
    listUserImageTasks.mockResolvedValue({ object: 'list', data: [completedTask], has_more: true })
    const wrapper = mountView()
    await flushPromises()
    await wrapper.get('.pagination-desktop [aria-label="pagination.next"]').trigger('click')
    await flushPromises()
    expect(listUserImageTasks).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 20 }))
    const [start, end] = wrapper.findAllComponents(DateTimePicker)
    start.vm.$emit('update:modelValue', '2026-01-12T01:00')
    end.vm.$emit('update:modelValue', '2026-01-13T02:00')
    await flushPromises()
    end.vm.$emit('change', new Event('change'))
    await flushPromises()
    expect(listUserImageTasks).toHaveBeenLastCalledWith(expect.objectContaining({
      since: new Date(2026, 0, 12, 1).getTime() / 1000,
      until: new Date(2026, 0, 13, 2).getTime() / 1000,
      offset: 0,
    }))
  })

  it('shows uncertain execution separately from the unchanged processing status', async () => {
    listUserImageTasks.mockResolvedValue({ object: 'list', data: [{ ...failedTask, status: 'processing', execution_status: 'unconfirmed' }], has_more: false })
    const wrapper = mountView()
    await flushPromises()
    expect(wrapper.get('[data-task-id="imgtask_failed"] .badge').text()).toBe('Processing')
    expect(wrapper.text()).toContain('asyncImage.detail.unconfirmed')
  })

  it.each(['unarchived', 'incomplete', 'storage_unavailable', 'object_missing'])('shows %s without replaying saved URLs or changing completion', async readStatus => {
    listUserImageTasks.mockResolvedValue({ object: 'list', data: [{ ...completedTask, read_status: readStatus, result: { data: [{ url: 'https://expired.example/image.png' }] } }], has_more: false })
    const wrapper = mountView(true)
    await flushPromises()
    expect(wrapper.findAll('.badge').map(badge => badge.text())).toContain('Completed')
    expect(wrapper.text()).toContain('asyncImage.readStatus.' + readStatus)
    expect(wrapper.find('img').exists()).toBe(false)
  })

  it('shows generation duration for finished tasks and a placeholder when it is unavailable or invalid', async () => {
    const processing = { ...completedTask, task_id: 'imgtask_processing', status: 'processing', completed_at: undefined }
    const minuteBoundary = { ...completedTask, task_id: 'imgtask_minute', completed_at: 61 }
    const invalid = { ...completedTask, task_id: 'imgtask_invalid', completed_at: 0 }
    listUserImageTasks.mockResolvedValue({
      object: 'list',
      data: [completedTask, minuteBoundary, processing, invalid],
      has_more: false,
    })
    const wrapper = mountView(true)
    await flushPromises()

    const table = wrapper.get('table')
    const headings = table.findAll('thead th')
    const index = headings.findIndex(cell => cell.text() === 'asyncImage.columns.duration')
    expect(index).toBeGreaterThanOrEqual(0)
    const rows = table.findAll('tbody tr')
    expect(rows).toHaveLength(4)
    expect(rows[0].findAll('td')[index].text()).toBe('1m 5s')
    expect(rows[1].findAll('td')[index].text()).toBe('1m')
    expect(rows[2].findAll('td')[index].text()).toBe('-')
    expect(rows[3].findAll('td')[index].text()).toBe('-')
  })

  it.each([1, 2, 3])('centers the actual result thumbnails for %i images under their heading', async count => {
    const urls = Array.from({ length: count }, (_, index) => 'https://images.example.test/' + index + '.png')
    listUserImageTasks.mockResolvedValue({ object: 'list', data: [{ ...completedTask, thumbnail_urls: urls }], has_more: false })
    const wrapper = mountView(true)
    await flushPromises()
    const table = wrapper.get('table')
    const headings = table.findAll('thead th')
    const index = headings.findIndex(cell => cell.text() === 'asyncImage.columns.result')
    expect(index).toBeGreaterThanOrEqual(0)
    const cell = table.findAll('tbody tr')[0].findAll('td')[index]
    expect(cell.findAll('img').map(image => image.attributes('src'))).toEqual(urls)
    const gallery = cell.get('img').element.parentElement!.parentElement!
    expect(getComputedStyle(cell.element).textAlign).toBe('center')
    expect(getComputedStyle(gallery).display).toBe('inline-grid')
    const columns = getComputedStyle(gallery).gridTemplateColumns
    expect(columns).toBe(count === 1 ? 'repeat(1, minmax(0, 1fr))' : 'repeat(2, minmax(0, 1fr))')
    expect(getComputedStyle(headings[index].get('div').element).justifyContent).toBe('center')
  })

  it('keeps history visible when the user has no key eligible for new submissions', async () => {
    keysList.mockResolvedValue({
      items: [{
        id: 11,
        user_id: 7,
        key: 'sk-exhausted-key',
        name: 'Exhausted image key',
        status: 'quota_exhausted',
        group: { platform: 'openai', allow_image_generation: true },
      }],
    })
    const wrapper = mountView()
    await flushPromises()

    expect(listUserImageTasks).toHaveBeenCalledWith(expect.objectContaining({ offset: 0 }))
    expect(wrapper.find('[data-testid="view-task-imgtask_failed"]').exists()).toBe(true)

    await clickButtonByText(wrapper, 'asyncImage.actions.create')
    await vi.waitFor(() => expect(wrapper.find('.base-dialog').exists()).toBe(true))
    expect(wrapper.text()).toContain('asyncImage.create.noKeys')
  })

  it('shows delete for failed and unarchived rows but not tasks with images, and supports cancel', async () => {
    listUserImageTasks.mockResolvedValue({ object: 'list', data: [failedTask, completedTask, unarchivedTask], has_more: false })
    const wrapper = mountView()
    await flushPromises()

    expect(wrapper.find('[data-testid="delete-task-imgtask_failed"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="delete-task-imgtask_unarchived"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="delete-task-imgtask_completed"]').exists()).toBe(false)

    await wrapper.get('[data-testid="delete-task-imgtask_failed"]').trigger('click')
    expect(document.body.textContent).toContain('asyncImage.delete.confirm:imgtask_failed')
    await clickButtonByText(wrapper, 'common.cancel')
    await flushPromises()

    expect(deleteUserImageTask).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="delete-task-imgtask_failed"]').exists()).toBe(true)
  })

  it('shows requested and actual image counts when the upstream returns fewer images', async () => {
    const detail = {
      ...completedTask,
      requested_images: 3,
      actual_images: 1,
      thumbnail_urls: ['https://images.example.test/one.png'],
    }
    listUserImageTasks.mockResolvedValue({
      object: 'list',
      data: [detail],
      has_more: false,
    })
    getUserImageTask.mockResolvedValue(detail)
    const wrapper = mountView()
    await flushPromises()

    await wrapper.get('[data-testid="view-task-imgtask_completed"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('asyncImage.detail.requestedImages')
    expect(wrapper.text()).toContain('asyncImage.detail.actualImages')
    expect(wrapper.text()).toContain('asyncImage.detail.countMismatch')
  })

  it('renders the large thumbnail in details without using the list thumbnail or an original', async () => {
    const stale = 'https://expired.example/image.png'
    const fresh = 'https://fresh.example/image.png'
    listUserImageTasks.mockResolvedValue({ object: 'list', data: [{ ...completedTask, thumbnail_urls: [stale] }], has_more: false })
    getUserImageTask.mockResolvedValue({ ...completedTask, archive_status: 'archived', read_status: 'readable', thumbnail_urls: [fresh], image_url: 'https://original.example/image.png' })
    const wrapper = mountView()
    await flushPromises()
    await wrapper.get('[data-testid="view-task-imgtask_completed"]').trigger('click')
    await flushPromises()
    expect(getUserImageTask).toHaveBeenCalledWith(completedTask.task_id)
    expect(wrapper.findAll('.base-dialog img').map(image => image.attributes('src'))).toEqual([fresh])
  })

  // Proposal R4: deleting the creating key preserves user history and labels it.
  it('labels a deleted creating key in history and task details', async () => {
    const task = { ...completedTask, api_key_deleted: true }
    keysList.mockResolvedValue({ items: [], pages: 1 })
    listUserImageTasks.mockResolvedValue({ object: 'list', data: [task], has_more: false })
    getUserImageTask.mockResolvedValue(task)
    const wrapper = mountView()
    await flushPromises()
    expect(wrapper.get('[data-task-id="imgtask_completed"]').text()).toContain('asyncImage.detail.deletedKey')
    await wrapper.get('[data-testid="view-task-imgtask_completed"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('.base-dialog').text()).toContain('asyncImage.detail.deletedKey')
    expect(getUserImageTask).toHaveBeenCalledWith(completedTask.task_id)
  })

  it('allows assistance ZIP downloads without a thumbnail and blocks target mutations', async () => {
    setAdminSupportContext({ actorId: 1, userId: 42 })
    const task = { ...completedTask, api_key_deleted: true, read_status: 'thumbnail_unavailable', thumbnail_urls: [''], download_available: true }
    listUserImageTasks.mockResolvedValue({ object: 'list', data: [task, failedTask], has_more: false })
    getUserImageTask.mockResolvedValue(task)
    downloadUserImageTaskZip.mockResolvedValue(new Blob(['zip']))
    const wrapper = mountView()
    await flushPromises()

    expect(keysList).not.toHaveBeenCalled()
    expect(getUserImageTaskFilters).toHaveBeenCalled()
    expect(listUserImageTasks).toHaveBeenCalledWith(expect.objectContaining({ offset: 0 }))
    expect(wrapper.find('[data-testid="async-image-api-key-filter"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="async-image-platform-filter"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="async-image-model-filter"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="delete-task-imgtask_failed"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="delete-task-imgtask_failed"]').trigger('click')
    expect(deleteUserImageTask).not.toHaveBeenCalled()

    await wrapper.get('[data-testid="view-task-imgtask_completed"]').trigger('click')
    await flushPromises()
    expect(getUserImageTask).toHaveBeenCalledWith(completedTask.task_id)
    expect(wrapper.get('.base-dialog').text()).toContain('asyncImage.detail.noImage')
    expect(wrapper.findAll('.base-dialog img')).toHaveLength(0)
    downloadUserImageTaskZip.mockRejectedValueOnce(new Error('ZIP download failed'))
    await clickButtonByText(wrapper, 'asyncImage.actions.downloadAll')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('ZIP download failed')
    expect(downloadUserImageTaskZip).toHaveBeenCalledWith(completedTask.task_id)
    expect(wrapper.get('.base-dialog button').attributes('disabled')).toBeUndefined()

    await clickButtonByText(wrapper, 'asyncImage.actions.downloadAll')
    await flushPromises()
    expect(downloadUserImageTaskZip).toHaveBeenCalledTimes(2)
    const create = wrapper.findAll('button').find(button => button.text().includes('asyncImage.actions.create'))!
    expect(create.attributes('disabled')).toBeDefined()
  })

  it('deletes a failed task by its own id and shows pending state only on that row', async () => {
    let finishDelete!: () => void
    deleteUserImageTask.mockReturnValue(new Promise<void>((resolve) => { finishDelete = resolve }))
    listUserImageTasks
      .mockResolvedValueOnce({ object: 'list', data: [failedTask, completedTask], has_more: false })
      .mockResolvedValue({ object: 'list', data: [completedTask], has_more: false })
    const wrapper = mountView()
    await flushPromises()

    await wrapper.get('[data-testid="view-task-imgtask_failed"]').trigger('click')
    expect(wrapper.text()).toContain('asyncImage.detail.taskId')
    await wrapper.get('[data-testid="delete-task-imgtask_failed"]').trigger('click')
    await clickButtonByText(wrapper, 'common.delete')
    await flushPromises()

    expect(deleteUserImageTask).toHaveBeenCalledWith('imgtask_failed')
    const deleteButton = wrapper.get('[data-testid="delete-task-imgtask_failed"]')
    expect(deleteButton.attributes('disabled')).toBeDefined()
    expect(deleteButton.get('[data-icon="refresh"]').classes()).toContain('animate-spin')

    finishDelete()
    await flushPromises()
    expect(showSuccess).toHaveBeenCalledWith('asyncImage.delete.success')
    expect(wrapper.find('[data-testid="delete-task-imgtask_failed"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('asyncImage.detail.taskId')
  })

  it('deletes a completed task without archived images by its own id', async () => {
    deleteUserImageTask.mockResolvedValue(undefined)
    listUserImageTasks
      .mockResolvedValueOnce({ object: 'list', data: [unarchivedTask, completedTask], has_more: false })
      .mockResolvedValue({ object: 'list', data: [completedTask], has_more: false })
    const wrapper = mountView()
    await flushPromises()

    await wrapper.get('[data-testid="delete-task-imgtask_unarchived"]').trigger('click')
    await clickButtonByText(wrapper, 'common.delete')
    await flushPromises()

    expect(deleteUserImageTask).toHaveBeenCalledWith('imgtask_unarchived')
    expect(showSuccess).toHaveBeenCalledWith('asyncImage.delete.success')
    expect(wrapper.find('[data-testid="delete-task-imgtask_unarchived"]').exists()).toBe(false)
  })

  it('keeps the failed row and filters when deletion is rejected', async () => {
    deleteUserImageTask.mockRejectedValue(Object.assign(new Error('not allowed'), { code: 'IMAGE_TASK_DELETE_NOT_ALLOWED' }))
    const wrapper = mountView()
    await flushPromises()

    await wrapper.get('[data-testid="delete-task-imgtask_failed"]').trigger('click')
    await clickButtonByText(wrapper, 'common.delete')
    await flushPromises()

    expect(showError).toHaveBeenCalledWith('asyncImage.errors.deleteNotAllowed')
    expect(wrapper.find('[data-testid="delete-task-imgtask_failed"]').exists()).toBe(true)
    expect(listUserImageTasks).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[data-testid="async-image-status-filter"]').text()).toContain('asyncImage.filters.allStatuses')
  })

  it('falls back to the preceding page when deletion empties a later page', async () => {
    listUserImageTasks
      .mockResolvedValueOnce({ object: 'list', data: [completedTask], has_more: true })
      .mockResolvedValueOnce({ object: 'list', data: [failedTask], has_more: false })
      .mockResolvedValueOnce({ object: 'list', data: [], has_more: false })
      .mockResolvedValueOnce({ object: 'list', data: [completedTask], has_more: false })
    const wrapper = mountView()
    await flushPromises()

    await wrapper.get('.pagination-desktop [aria-label="pagination.next"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="delete-task-imgtask_failed"]').exists()).toBe(true)

    await wrapper.get('[data-testid="delete-task-imgtask_failed"]').trigger('click')
    await clickButtonByText(wrapper, 'common.delete')
    await flushPromises()

    expect(listUserImageTasks).toHaveBeenCalledTimes(4)
    expect(listUserImageTasks.mock.calls.map(call => call[0]?.offset)).toEqual([0, 20, 20, 0])
    expect(wrapper.findAll('[aria-current="page"]')[0]!.text()).toBe('1')
  })

  it('reports filter, key, detail and delete failures while paginating keys', async () => {
    keysList
      .mockResolvedValueOnce({ items: [{ id: 1, user_id: 7, key: 'sk-page-1', name: 'page 1', status: 'active', group: { platform: 'openai', allow_image_generation: true } }], pages: 2 })
      .mockResolvedValueOnce({ items: [{ id: 2, user_id: 7, key: 'sk-page-2', name: 'page 2', status: 'active', group: { platform: 'openai', allow_image_generation: true } }], pages: 2 })
    const wrapper = mountView()
    await flushPromises()
    expect(keysList.mock.calls.map(call => call[0])).toEqual([1, 2])

    // Invalid start/end ordering is rejected locally instead of querying history.
    const callsBeforeRange = listUserImageTasks.mock.calls.length
    const [start, end] = wrapper.findAllComponents(DateTimePicker)
    start.vm.$emit('update:modelValue', '2026-02-02T00:00')
    end.vm.$emit('update:modelValue', '2026-02-01T00:00')
    await flushPromises()
    end.vm.$emit('change', new Event('change'))
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('asyncImage.errors.invalidTimeRange')
    expect(listUserImageTasks).toHaveBeenCalledTimes(callsBeforeRange)

    // Reset the invalid range so refresh can proceed to the API error paths.
    start.vm.$emit('update:modelValue', '')
    end.vm.$emit('update:modelValue', '')
    await flushPromises()
    getUserImageTaskFilters.mockRejectedValueOnce(new Error('filters failed'))
    listUserImageTasks.mockRejectedValueOnce(new Error('list failed'))
    await wrapper.get('button[title="asyncImage.actions.refresh"]').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('list failed')
    expect(showError).toHaveBeenCalledWith('filters failed')

    listUserImageTasks.mockRejectedValueOnce({})
    await wrapper.get('button[title="asyncImage.actions.refresh"]').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('asyncImage.errors.loadTasks')
    await wrapper.get('button[title="asyncImage.actions.refresh"]').trigger('click')
    await flushPromises()

    getUserImageTask.mockRejectedValueOnce(new Error('detail failed'))
    await wrapper.get('[data-testid="view-task-imgtask_failed"]').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('detail failed')
    expect(wrapper.find('.base-dialog').exists()).toBe(false)

    getUserImageTask.mockRejectedValueOnce({})
    await wrapper.get('[data-testid="view-task-imgtask_failed"]').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('asyncImage.errors.refresh')

    deleteUserImageTask.mockRejectedValueOnce(new Error('delete refused'))
    await wrapper.get('[data-testid="delete-task-imgtask_failed"]').trigger('click')
    await clickButtonByText(wrapper, 'common.delete')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('asyncImage.errors.delete')
    expect(wrapper.find('[data-testid="delete-task-imgtask_failed"]').exists()).toBe(true)

    deleteUserImageTask.mockRejectedValueOnce({})
    await clickButtonByText(wrapper, 'common.delete')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('asyncImage.errors.delete')

    getUserImageTask.mockResolvedValueOnce({ ...completedTask, download_available: true })
    await wrapper.get('[data-testid="view-task-imgtask_completed"]').trigger('click')
    await flushPromises()
    downloadUserImageTaskZip.mockRejectedValueOnce(new AsyncImageDownloadValidationError('bad archive'))
    await clickButtonByText(wrapper, 'asyncImage.actions.downloadAll')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('asyncImage.errors.invalidArchive')
    wrapper.unmount()

    keysList.mockRejectedValueOnce(new Error('keys failed'))
    const failedKeys = mountView()
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('keys failed')
    failedKeys.unmount()

    keysList.mockRejectedValueOnce({})
    const fallbackKeys = mountView()
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('asyncImage.errors.loadKeys')
    fallbackKeys.unmount()
  })

  it('validates and submits generation requests, blocks closing while submitting, and keeps failures open', async () => {
    vi.mocked(listAsyncImageModels).mockResolvedValue(['gemini-2.5-flash-image'])
    vi.mocked(preferredAsyncImageModel).mockImplementation(models => models[0] || '')
    const wrapper = mountView()
    await flushPromises()

    // Change a filter first to prove creation resets it back to the first page.
    await wrapper.get('[data-testid="async-image-platform-filter"]').trigger('click')
    const grokOption = Array.from(document.querySelectorAll('[role="option"]')).find(option => option.textContent?.includes('Grok'))
    ;(grokOption as HTMLElement).click()
    await flushPromises()

    await clickButtonByText(wrapper, 'asyncImage.actions.create')
    await flushPromises()
    const prompt = wrapper.get('.base-dialog textarea')
    await prompt.setValue('   ')
    await wrapper.get('.base-dialog form').trigger('submit.prevent')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('asyncImage.create.promptRequired')
    expect(submitAsyncImageGeneration).not.toHaveBeenCalled()

    await prompt.setValue('  a cat in space  ')
    let resolveSubmit!: (value: unknown) => void
    vi.mocked(submitAsyncImageGeneration).mockReturnValueOnce(new Promise(resolve => { resolveSubmit = resolve }))
    await wrapper.get('.base-dialog form').trigger('submit.prevent')
    expect(submitAsyncImageGeneration).toHaveBeenCalledWith('sk-selected-key', {
      model: 'gemini-2.5-flash-image',
      prompt: 'a cat in space',
      size: '1K',
      n: 1,
      aspect_ratio: '1:1',
    })
    // Cancel cannot close a dialog while its submission is still in flight.
    await clickButtonByText(wrapper, 'common.cancel')
    expect(wrapper.find('.base-dialog').exists()).toBe(true)
    resolveSubmit({
      task_id: 'created-task',
      status: 'processing',
      created_at: 100,
      expires_at: 200,
      thumbnail_urls: [],
      download_available: false,
      prompt_preview: 'a cat in space',
    })
    await flushPromises()
    expect(showSuccess).toHaveBeenCalledWith('asyncImage.create.submitted')
    expect(wrapper.find('.base-dialog').exists()).toBe(false)
    expect(wrapper.find('[data-task-id="created-task"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="async-image-platform-filter"]').text())
      .toContain('asyncImage.filters.allPlatforms')

    // Reopening loads models again; failure keeps the draft and reports the error.
    await clickButtonByText(wrapper, 'asyncImage.actions.create')
    await flushPromises()
    await wrapper.get('.base-dialog textarea').setValue('will fail')
    vi.mocked(submitAsyncImageGeneration).mockRejectedValueOnce(new Error('submit refused'))
    await wrapper.get('.base-dialog form').trigger('submit.prevent')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('submit refused')
    expect(wrapper.find('.base-dialog').exists()).toBe(true)

    vi.mocked(submitAsyncImageGeneration).mockRejectedValueOnce({})
    await wrapper.get('.base-dialog form').trigger('submit.prevent')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('asyncImage.errors.submit')
    wrapper.unmount()

    vi.mocked(listAsyncImageModels).mockRejectedValueOnce(new Error('models failed'))
    vi.mocked(preferredAsyncImageModel).mockReturnValue('')
    const modelFailure = mountView()
    await flushPromises()
    await clickButtonByText(modelFailure, 'asyncImage.actions.create')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('models failed')
    modelFailure.unmount()
  })

  it('validates custom GPT image sizes and submits quality without a Gemini aspect ratio', async () => {
    vi.mocked(listAsyncImageModels).mockResolvedValue(['gpt-image-2'])
    vi.mocked(preferredAsyncImageModel).mockReturnValue('gpt-image-2')
    vi.mocked(submitAsyncImageGeneration).mockResolvedValue({ task_id: 'gpt-task', status: 'completed', created_at: 100, expires_at: 200, thumbnail_urls: [], download_available: false } as any)
    const wrapper = mountView()
    await flushPromises()
    await clickButtonByText(wrapper, 'asyncImage.actions.create')
    await flushPromises()

    const sizeSelect = wrapper.findAllComponents(Select).find(select =>
      select.props('options').some(option => option.value === 'custom')
    )!
    sizeSelect.vm.$emit('update:modelValue', 'custom')
    await flushPromises()
    const numberInputs = wrapper.findAll('.base-dialog input[type="number"]')
    expect(numberInputs).toHaveLength(2)
    await numberInputs[0].setValue('100')
    await numberInputs[1].setValue('100')
    await wrapper.get('.base-dialog textarea').setValue('custom gpt image')
    await flushPromises()
    expect(wrapper.text()).toContain('asyncImage.create.customSizeErrors.multipleOf16')
    await wrapper.get('.base-dialog form').trigger('submit.prevent')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('asyncImage.create.customSizeErrors.multipleOf16')
    expect(submitAsyncImageGeneration).not.toHaveBeenCalled()

    await numberInputs[0].setValue('1024')
    await numberInputs[1].setValue('1024')
    await flushPromises()
    await wrapper.get('.base-dialog form').trigger('submit.prevent')
    await flushPromises()
    expect(submitAsyncImageGeneration).toHaveBeenCalledWith('sk-selected-key', {
      model: 'gpt-image-2',
      prompt: 'custom gpt image',
      size: '1024x1024',
      n: 1,
      quality: 'auto',
    })
    wrapper.unmount()
  })

  it('validates edit uploads, revokes removed objects, and submits references plus mask', async () => {
    vi.mocked(listAsyncImageModels).mockResolvedValue(['gemini-2.5-flash-image'])
    vi.mocked(preferredAsyncImageModel).mockReturnValue('gemini-2.5-flash-image')
    vi.mocked(submitAsyncImageEdit).mockResolvedValue({ task_id: 'edited-task', status: 'processing', created_at: 100, expires_at: 200, thumbnail_urls: [], download_available: false } as any)
    let objectUrlCount = 0
    const createObjectURL = vi.fn(() => `blob:mock-${++objectUrlCount}`)
    const revokeObjectURL = vi.fn()
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL })
    try {
      const wrapper = mountView()
      await flushPromises()
      await clickButtonByText(wrapper, 'asyncImage.actions.create')
      await flushPromises()
      await clickButtonByText(wrapper, 'asyncImage.create.edit')
      await flushPromises()
      await wrapper.get('.base-dialog textarea').setValue('edit this')

      const referenceInput = wrapper.get('.base-dialog input[type="file"][multiple]')
      const maskInput = wrapper.get('.base-dialog input[type="file"]:not([multiple])')
      const setFiles = async (input: typeof referenceInput, files: unknown[]) => {
        Object.defineProperty(input.element, 'files', { configurable: true, value: files })
        await input.trigger('change')
        await flushPromises()
      }
      const file = (name: string, type: string, size: number) => ({ name, type, size } as unknown as File)

      await wrapper.get('.base-dialog form').trigger('submit.prevent')
      await flushPromises()
      expect(showError).toHaveBeenLastCalledWith('asyncImage.create.referenceImageRequired')

      await setFiles(referenceInput, [file('note.txt', 'text/plain', 10)])
      expect(showError).toHaveBeenLastCalledWith('asyncImage.create.invalidUploadType')
      await setFiles(referenceInput, [file('big.png', 'image/png', 21 * 1024 * 1024)])
      expect(showError).toHaveBeenLastCalledWith('asyncImage.create.uploadFileTooLarge')
      await setFiles(referenceInput, [
        file('a.png', 'image/png', 15 * 1024 * 1024),
        file('b.png', 'image/png', 15 * 1024 * 1024),
        file('c.png', 'image/png', 15 * 1024 * 1024),
      ])
      expect(showError).toHaveBeenLastCalledWith('asyncImage.create.uploadTotalTooLarge')
      await setFiles(referenceInput, Array.from({ length: 5 }, (_, index) => file(`f${index}.png`, 'image/png', 10)))
      expect(showError).toHaveBeenLastCalledWith('asyncImage.create.referenceImageLimit')

      const first = file('one.png', 'image/png', 100)
      const second = file('two.png', 'image/png', 100)
      await setFiles(referenceInput, [first, second])
      expect(createObjectURL).toHaveBeenCalledTimes(2)
      expect(wrapper.text()).toContain('one.png')
      await setFiles(maskInput, [file('mask.jpg', 'image/jpeg', 100)])
      expect(showError).toHaveBeenLastCalledWith('asyncImage.create.invalidUploadType')
      const mask = file('mask.png', 'image/png', 100)
      await setFiles(maskInput, [mask])
      expect(createObjectURL).toHaveBeenCalledTimes(3)
      expect(wrapper.text()).toContain('mask.png')

      // Removing the first reference image also drops its mask.
      await wrapper.get('button[title="asyncImage.create.removeReferenceImage"]').trigger('click')
      await flushPromises()
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-1')
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-3')
      expect(wrapper.text()).not.toContain('mask.png')

      // Re-add a reference and mask, then submit the edit request.
      await setFiles(referenceInput, [file('three.png', 'image/png', 100)])
      await setFiles(maskInput, [mask])
      await wrapper.get('.base-dialog form').trigger('submit.prevent')
      await flushPromises()
      expect(submitAsyncImageEdit).toHaveBeenCalledWith('sk-selected-key', expect.objectContaining({
        model: 'gemini-2.5-flash-image',
        prompt: 'edit this',
        size: '1K',
        aspect_ratio: '1:1',
        images: expect.any(Array),
        mask: expect.anything(),
      }))
      const payload = vi.mocked(submitAsyncImageEdit).mock.calls[0]![1] as { images: File[]; mask: File }
      expect(payload.images.map(image => image.name)).toEqual(['two.png', 'three.png'])
      expect(payload.mask.name).toBe('mask.png')
      expect(showSuccess).toHaveBeenCalledWith('asyncImage.create.submitted')
      wrapper.unmount()
    } finally {
      if (originalCreate === undefined) delete (URL as any).createObjectURL
      else Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: originalCreate })
      if (originalRevoke === undefined) delete (URL as any).revokeObjectURL
      else Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: originalRevoke })
    }
  })

  it('keeps the newest task detail, survives rejected polling, and stops thumbnail polling outside its window', async () => {
    const taskA = { ...completedTask, task_id: 'task-a', id: 'task-a' }
    const taskB = { ...completedTask, task_id: 'task-b', id: 'task-b' }
    listUserImageTasks.mockResolvedValue({ object: 'list', data: [taskA, taskB], has_more: false })
    let resolveA!: (value: unknown) => void
    getUserImageTask
      .mockReturnValueOnce(new Promise(resolve => { resolveA = resolve }))
      .mockResolvedValueOnce(taskB)
    const wrapper = mountView()
    await flushPromises()
    await wrapper.get('[data-testid="view-task-task-a"]').trigger('click')
    await wrapper.get('[data-testid="view-task-task-b"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('.base-dialog').text()).toContain('task-b')
    resolveA(taskA)
    await flushPromises()
    expect(wrapper.get('.base-dialog').text()).toContain('task-b')
    expect(wrapper.get('.base-dialog').text()).not.toContain('task-a')
    wrapper.unmount()

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    getUserImageTask.mockClear()
    const processing = { ...completedTask, task_id: 'poll-task', id: 'poll-task', status: 'processing', completed_at: undefined }
    listUserImageTasks.mockResolvedValue({ object: 'list', data: [processing], has_more: false })
    getUserImageTask.mockRejectedValue(new Error('poll failed'))
    const polling = mountView()
    await flushPromises()
    vi.advanceTimersByTime(3000)
    await flushPromises()
    expect(getUserImageTask).toHaveBeenCalledTimes(1)
    expect(polling.find('[data-task-id="poll-task"]').exists()).toBe(true)
    expect(showError).toHaveBeenCalledTimes(0)
    polling.unmount()

    const staleThumbnail = {
      ...completedTask,
      task_id: 'old-thumb',
      id: 'old-thumb',
      thumbnail_pending: true,
      completed_at: Math.floor(Date.now() / 1000) - 130,
    }
    listUserImageTasks.mockResolvedValue({ object: 'list', data: [staleThumbnail], has_more: false })
    const noPoll = mountView()
    await flushPromises()
    expect(vi.getTimerCount()).toBe(0)
    noPoll.unmount()
  })
})
