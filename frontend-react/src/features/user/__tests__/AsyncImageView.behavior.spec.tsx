import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AsyncImageView from '../AsyncImageView'
import type { ConsoleImageTask } from '@/api/imageTasks'
import { useAppStore } from '@/stores/app'
import { deferred, renderUser, testKey } from './helpers'

const mocks = vi.hoisted(() => ({
  keys: vi.fn(), models: vi.fn(), tasks: vi.fn(), filters: vi.fn(), detail: vi.fn(), submit: vi.fn(), edit: vi.fn(),
  delete: vi.fn(), download: vi.fn(), save: vi.fn(),
}))
vi.mock('@/api/keys', () => ({ keysAPI: { list: mocks.keys } }))
vi.mock('@/api/asyncImage', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/asyncImage')>(),
  listAsyncImageModels: mocks.models, submitAsyncImageGeneration: mocks.submit, submitAsyncImageEdit: mocks.edit,
  saveAsyncImageBlob: mocks.save,
}))
vi.mock('@/api/imageTasks', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/imageTasks')>(),
  listUserImageTasks: mocks.tasks, getUserImageTaskFilters: mocks.filters, getUserImageTask: mocks.detail,
  deleteUserImageTask: mocks.delete, downloadUserImageTaskZip: mocks.download,
}))

// Requirement: list rows show accurate status/type/duration/thumbnail states,
// filters and paging map to exact cursor requests, detail/download writes are
// deduplicated and report failures, and the create form validates mode, model,
// prompt, custom size and uploaded reference/mask limits before submitting.
const imageKey = { ...testKey, id: 1, name: 'Image Key', key: 'sk-img', group: { ...testKey.group, platform: 'openai', allow_image_generation: true } }
const createdAt = 1_700_000_000
const failedTask = {
  id: '1', task_id: 'image-1', object: 'task', status: 'failed', prompt_preview: 'broken image', created_at: createdAt, completed_at: createdAt + 125,
  expires_at: createdAt + 1000, thumbnail_urls: [], download_available: false, read_status: 'incomplete', api_key_deleted: true,
  execution_status: 'unconfirmed', error: { message: 'upstream failed' }, request_type: 'edit', requested_images: 2, actual_images: 1,
} as unknown as ConsoleImageTask
const completedTask = {
  id: '2', task_id: 'image-2', object: 'task', status: 'completed', prompt_preview: 'done image', model: 'gpt-image-2',
  created_at: createdAt, completed_at: createdAt + 120, expires_at: createdAt + 1000, thumbnail_urls: ['https://img/a', 'https://img/b'],
  thumbnail_pending: true, download_available: true, read_status: 'incomplete', archive_status: 'incomplete', api_key_deleted: true,
  requested_images: 2, actual_images: 1, request_type: 'generation',
} as unknown as ConsoleImageTask
const processingTask = {
  id: '3', task_id: 'image-3', object: 'task', status: 'processing', prompt_preview: 'working', created_at: createdAt,
  expires_at: createdAt + 1000, thumbnail_urls: [], download_available: false, read_status: 'unarchived',
} as unknown as ConsoleImageTask
const pendingThumbTask = {
  id: '5', task_id: 'image-5', object: 'task', status: 'completed', prompt_preview: 'pending thumb', created_at: createdAt,
  completed_at: createdAt + 60, expires_at: createdAt + 1000, thumbnail_urls: [], thumbnail_pending: true, download_available: false,
  read_status: 'readable', requested_images: 1, actual_images: 1,
} as unknown as ConsoleImageTask
const noPreviewTask = {
  id: '6', task_id: 'image-6', object: 'task', status: 'completed', prompt_preview: 'no preview', created_at: createdAt,
  completed_at: createdAt, expires_at: createdAt + 1000, thumbnail_urls: [], thumbnail_pending: false, download_available: false,
  read_status: 'unarchived', requested_images: 1, actual_images: 1,
} as unknown as ConsoleImageTask
const weirdTask = {
  id: '4', task_id: 'image-4', object: 'task', status: 'mystery', prompt_preview: 'odd', created_at: 0,
  expires_at: 0, thumbnail_urls: [], download_available: false, read_status: 'unarchived', thumbnail_pending: false,
} as unknown as ConsoleImageTask

let showError: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear()
  mocks.keys.mockResolvedValue({ items: [imageKey], total: 1, pages: 1 })
  mocks.models.mockResolvedValue(['gpt-image-2', 'gemini-2.5-flash-image', 'grok-imagine', 'other-model'])
  mocks.tasks.mockResolvedValue({ object: 'list', data: [failedTask], has_more: false })
  mocks.filters.mockResolvedValue({ platforms: ['unknown', 'openai', 'grok', 'custom'], models: ['gpt-image-2', 'gemini-2.5-flash-image'] })
  mocks.detail.mockImplementation(async (id: string) => [failedTask, completedTask, processingTask, pendingThumbTask, noPreviewTask, weirdTask].find(task => task.task_id === id) || failedTask)
  mocks.submit.mockResolvedValue({ ...failedTask, task_id: 'new-image', status: 'processing', prompt_preview: 'new image' })
  mocks.edit.mockResolvedValue({ ...failedTask, task_id: 'edited-image', status: 'processing', prompt_preview: 'edit image' })
  mocks.delete.mockResolvedValue(undefined)
  mocks.download.mockResolvedValue(new Blob(['zip'], { type: 'application/zip' }))
  showError = vi.spyOn(useAppStore.getState(), 'showError')
})
afterEach(() => { vi.restoreAllMocks() })

function sizedFile(name: string, type: string, size: number) {
  const file = new File(['x'], name, { type })
  Object.defineProperty(file, 'size', { value: size })
  return file
}

const today = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

async function openCreate() {
  fireEvent.click(screen.getByRole('button', { name: 'New Task' }))
  const dialog = await screen.findByRole('dialog')
  await waitFor(() => expect(mocks.models).toHaveBeenCalled())
  await waitFor(() => expect(within(dialog).getByText('gpt-image-2')).toBeInTheDocument())
  return dialog
}

async function pickDate(label: string, hours: string) {
  fireEvent.click(screen.getByRole('button', { name: label }))
  const picker = screen.getByRole('dialog', { name: label })
  fireEvent.click(picker.querySelector(`[data-date="${today()}"]`) as HTMLElement)
  fireEvent.change(within(picker).getByRole('spinbutton', { name: 'Hours' }), { target: { value: hours } })
  fireEvent.click(within(picker).getByRole('button', { name: 'Apply' }))
}

describe('AsyncImageView filters, rows and detail states', () => {
  it('maps platform/model/status filters to cursor requests and refreshes history', async () => {
    await renderUser(<AsyncImageView />)
    await screen.findByText('broken image')
    const platform = within(screen.getByTestId('async-image-platform-filter')).getByRole('combobox')
    fireEvent.click(platform)
    expect(screen.getByRole('option', { name: 'Unknown platform' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'custom' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('option', { name: 'Grok' }))
    await waitFor(() => expect(mocks.tasks.mock.calls.at(-1)?.[0]).toMatchObject({ platform: 'grok', offset: 0, limit: 20 }))

    const model = within(screen.getByTestId('async-image-model-filter')).getByRole('combobox')
    fireEvent.click(model)
    fireEvent.click(await screen.findByRole('option', { name: 'gemini-2.5-flash-image' }))
    await waitFor(() => expect(mocks.tasks.mock.calls.at(-1)?.[0]).toMatchObject({ model: 'gemini-2.5-flash-image', offset: 0 }))

    const status = within(screen.getByTestId('async-image-status-filter')).getByRole('combobox')
    fireEvent.click(status)
    fireEvent.click(await screen.findByRole('option', { name: 'Completed' }))
    await waitFor(() => expect(mocks.tasks.mock.calls.at(-1)?.[0]).toMatchObject({ status: 'completed', offset: 0 }))

    const filtersBefore = mocks.filters.mock.calls.length
    const tasksBefore = mocks.tasks.mock.calls.length
    fireEvent.click(screen.getByTitle('Refresh'))
    await waitFor(() => expect(mocks.filters.mock.calls.length).toBe(filtersBefore + 1))
    expect(mocks.tasks.mock.calls.length).toBeGreaterThan(tasksBefore)
  }, 15_000)

  it('rejects an inverted or equal time range before issuing another task request', async () => {
    await renderUser(<AsyncImageView />)
    await screen.findByText('broken image')
    await pickDate('Created from (inclusive)', '08')
    await waitFor(() => expect(mocks.tasks).toHaveBeenCalledTimes(2))
    await pickDate('Created before (exclusive)', '08')
    expect(showError).toHaveBeenCalledWith('The start time must be earlier than the end time.')
    expect(mocks.tasks).toHaveBeenCalledTimes(2)
  })

  it('reports filter and task load failures with their messages or fallbacks', async () => {
    mocks.filters.mockRejectedValueOnce(new Error('filters down'))
    const first = await renderUser(<AsyncImageView />)
    await screen.findByText('broken image')
    expect(showError).toHaveBeenCalledWith('filters down')
    first.unmount()

    mocks.filters.mockRejectedValueOnce({})
    mocks.tasks.mockRejectedValueOnce(new Error('tasks down'))
    await renderUser(<AsyncImageView />)
    expect(await screen.findByText('No async image tasks')).toBeInTheDocument()
    expect(showError).toHaveBeenCalledWith('Failed to load historical filter options')
    expect(showError).toHaveBeenCalledWith('tasks down')
  })

  it('renders task status, type, duration, read/archive notes and compact thumbnail placeholders', async () => {
    mocks.tasks.mockResolvedValue({ object: 'list', data: [failedTask, completedTask, processingTask, pendingThumbTask, noPreviewTask, weirdTask], has_more: false })
    const { container } = await renderUser(<AsyncImageView embedded />)
    await screen.findByText('broken image')
    expect(screen.getByTestId('task-duration-image-1')).toHaveTextContent('2m 5s')
    expect(screen.getByTestId('task-duration-image-2')).toHaveTextContent('2m')
    expect(screen.getByTestId('task-duration-image-3')).toHaveTextContent('-')
    expect(screen.getByTestId('task-duration-image-4')).toHaveTextContent('-')
    expect(screen.getByTestId('task-duration-image-5')).toHaveTextContent('1m')
    expect(screen.getAllByText('Failed').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Completed').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Processing').length).toBeGreaterThan(0)
    expect(screen.getByText('mystery')).toBeInTheDocument()
    expect(screen.getByText('Edit')).toBeInTheDocument()
    expect(screen.getAllByText('Generation').length).toBeGreaterThan(0)
    expect(screen.getByText('upstream failed')).toBeInTheDocument()
    expect(screen.getAllByText('Deleted API key').length).toBe(2)
    expect(screen.getByText('The execution record is unavailable. The upstream result is unconfirmed; the task will not be resubmitted.')).toBeInTheDocument()
    expect(screen.getByText('Image archive is incomplete')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Preparing thumbnails' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Preview unavailable' })).toBeInTheDocument()
    expect(screen.getByText('odd')).toHaveAttribute('title', 'odd\nimage-4')
    expect(screen.getByTestId('delete-task-image-1')).toBeInTheDocument()
    expect(screen.getByTestId('delete-task-image-6')).toBeInTheDocument()
    expect(screen.queryByTestId('delete-task-image-2')).not.toBeInTheDocument()
    expect(screen.queryByTestId('delete-task-image-3')).not.toBeInTheDocument()
    expect(screen.queryByTestId('delete-task-image-4')).not.toBeInTheDocument()
    expect(container.textContent).toContain('No archived images')
    expect(container.querySelectorAll('img').length).toBeGreaterThanOrEqual(2)
  })

  it('shows failed and processing/unconfirmed task details and a detail-load failure', async () => {
    mocks.tasks.mockResolvedValue({ object: 'list', data: [failedTask, processingTask], has_more: false })
    const u = await renderUser(<AsyncImageView />)
    await screen.findByText('broken image')
    fireEvent.click(screen.getByTestId('view-task-image-1'))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(dialog).toHaveTextContent('upstream failed'))
    expect(dialog).toHaveTextContent('The execution record is unavailable. The upstream result is unconfirmed; the task will not be resubmitted.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close modal' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('view-task-image-3'))
    const second = await screen.findByRole('dialog')
    expect(await within(second).findByText('This task is still processing')).toBeInTheDocument()
    fireEvent.click(within(second).getByRole('button', { name: 'Close modal' }))
    u.unmount()

    mocks.detail.mockRejectedValueOnce(new Error('detail down'))
    await renderUser(<AsyncImageView />)
    await screen.findByText('broken image')
    fireEvent.click(screen.getByTestId('view-task-image-1'))
    await waitFor(() => expect(showError).toHaveBeenCalledWith('detail down'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('deduplicates downloads, saves the zip and reports download failures', async () => {
    mocks.tasks.mockResolvedValue({ object: 'list', data: [completedTask], has_more: false })
    const pending = deferred<Blob>()
    mocks.download.mockReturnValueOnce(pending.promise)
    await renderUser(<AsyncImageView />)
    await screen.findByText('done image')
    fireEvent.click(screen.getByTestId('view-task-image-2'))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText(/Requested 2 images, but the upstream returned 1\./)).toBeInTheDocument()
    expect(dialog).toHaveTextContent('Deleted API key')
    expect(dialog).toHaveTextContent('Image archive is incomplete')
    const download = within(dialog).getByRole('button', { name: 'Download originals' })
    fireEvent.click(download); fireEvent.click(download)
    expect(mocks.download).toHaveBeenCalledTimes(1)
    expect(within(dialog).getByRole('button', { name: /Submitting/ })).toBeDisabled()
    const blob = new Blob(['zip'], { type: 'application/zip' })
    await act(async () => pending.resolve(blob))
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith(blob, 'image-2.zip')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close modal' }))

    mocks.download.mockRejectedValueOnce(new Error('zip down'))
    fireEvent.click(screen.getByTestId('view-task-image-2'))
    const second = await screen.findByRole('dialog')
    fireEvent.click(within(second).getByRole('button', { name: 'Download originals' }))
    await waitFor(() => expect(showError).toHaveBeenCalledWith('zip down'))
  })

  it('moves the offset forward and back and steps back a page after deleting the last row', async () => {
    let calls = 0
    mocks.tasks.mockImplementation(async () => {
      calls += 1
      if (calls <= 4) return { object: 'list', data: [failedTask], has_more: true }
      if (calls === 5) return { object: 'list', data: [], has_more: false }
      return { object: 'list', data: [completedTask], has_more: false }
    })
    await renderUser(<AsyncImageView />)
    await screen.findByText('broken image')
    fireEvent.click(screen.getAllByRole('button', { name: 'Next page' })[0])
    await waitFor(() => expect(mocks.tasks.mock.calls.at(-1)?.[0]).toMatchObject({ offset: 20 }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Previous page' })[0])
    await waitFor(() => expect(mocks.tasks.mock.calls.at(-1)?.[0]).toMatchObject({ offset: 0 }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Next page' })[0])
    await waitFor(() => expect(mocks.tasks).toHaveBeenCalledTimes(4))
    await screen.findByTestId('delete-task-image-1')
    fireEvent.click(screen.getByTestId('delete-task-image-1'))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(mocks.delete).toHaveBeenCalledExactlyOnceWith('image-1'))
    await waitFor(() => expect(mocks.tasks).toHaveBeenCalledTimes(6))
    expect(mocks.tasks.mock.calls[4]?.[0]).toMatchObject({ offset: 20 })
    expect(mocks.tasks.mock.calls[5]?.[0]).toMatchObject({ offset: 0 })
    expect(await screen.findByText('done image')).toBeInTheDocument()
  })
})

describe('AsyncImageView create and edit form validation', () => {
  it('reports no eligible keys, model errors, prompt errors and edit reference requirements before submit', async () => {
    mocks.keys.mockResolvedValue({ items: [{ ...imageKey, status: 'disabled' }], total: 1, pages: 1 })
    const noKey = await renderUser(<AsyncImageView canSubmit />)
    await screen.findByText('No async image tasks')
    fireEvent.click(screen.getByRole('button', { name: 'New Task' }))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(within(dialog).getByText('No OpenAI or Grok API key with image-generation access is available.')).toBeInTheDocument())
    fireEvent.submit(dialog.querySelector('form') as HTMLFormElement)
    await waitFor(() => expect(showError).toHaveBeenCalledWith('No OpenAI or Grok API key with image-generation access is available.'))
    noKey.unmount()

    vi.clearAllMocks()
    mocks.keys.mockResolvedValue({ items: [imageKey], total: 1, pages: 1 })
    mocks.models.mockResolvedValueOnce([])
    mocks.tasks.mockResolvedValue({ object: 'list', data: [], has_more: false })
    const noModel = await renderUser(<AsyncImageView canSubmit />)
    await screen.findByText('No async image tasks')
    fireEvent.click(screen.getByRole('button', { name: 'New Task' }))
    const second = await screen.findByRole('dialog')
    await waitFor(() => expect(mocks.models).toHaveBeenCalled())
    await waitFor(() => expect(within(second).getByText('This API key has no available models')).toBeInTheDocument())
    fireEvent.submit(second.querySelector('form') as HTMLFormElement)
    await waitFor(() => expect(showError).toHaveBeenCalledWith('A model is required'))
    noModel.unmount()

    vi.clearAllMocks()
    mocks.keys.mockResolvedValue({ items: [imageKey], total: 1, pages: 1 })
    mocks.models.mockResolvedValue(['gpt-image-2'])
    mocks.tasks.mockResolvedValue({ object: 'list', data: [], has_more: false })
    await renderUser(<AsyncImageView canSubmit />)
    await screen.findByText('No async image tasks')
    const dialog2 = await openCreate()
    fireEvent.submit(dialog2.querySelector('form') as HTMLFormElement)
    await waitFor(() => expect(showError).toHaveBeenCalledWith('A prompt is required'))
    fireEvent.change(within(dialog2).getByPlaceholderText('Describe the image you want to generate'), { target: { value: 'edit this' } })
    fireEvent.click(within(dialog2).getByRole('button', { name: 'Edit image' }))
    fireEvent.submit(dialog2.querySelector('form') as HTMLFormElement)
    await waitFor(() => expect(showError).toHaveBeenCalledWith('An edit task requires at least one reference image'))
    expect(mocks.edit).not.toHaveBeenCalled()
  })

  it('reports model loading failures and validates reference/mask type, size and total limits', async () => {
    mocks.models.mockRejectedValueOnce(new Error('models down'))
    const first = await renderUser(<AsyncImageView canSubmit />)
    await screen.findByText('No async image tasks')
    fireEvent.click(screen.getByRole('button', { name: 'New Task' }))
    await waitFor(() => expect(showError).toHaveBeenCalledWith('models down'))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    first.unmount()

    vi.clearAllMocks()
    mocks.keys.mockResolvedValue({ items: [imageKey], total: 1, pages: 1 })
    mocks.models.mockResolvedValue(['gpt-image-2'])
    mocks.tasks.mockResolvedValue({ object: 'list', data: [], has_more: false })
    await renderUser(<AsyncImageView canSubmit />)
    await screen.findByText('No async image tasks')
    const dialog = await openCreate()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Edit image' }))
    const files = dialog.querySelectorAll<HTMLInputElement>('input[type="file"]')
    fireEvent.change(files[0], { target: { files: [new File(['x'], 'bad.txt', { type: 'text/plain' })] } })
    await waitFor(() => expect(showError).toHaveBeenCalledWith('Choose a PNG, JPEG, or WebP image. Masks support PNG or WebP only.'))
    fireEvent.change(files[0], { target: { files: [sizedFile('big.png', 'image/png', 21 * 1024 * 1024)] } })
    await waitFor(() => expect(showError).toHaveBeenCalledWith('Each uploaded image must be 20 MiB or smaller.'))
    fireEvent.change(files[0], { target: { files: [sizedFile('a.png', 'image/png', 15 * 1024 * 1024), sizedFile('b.png', 'image/png', 15 * 1024 * 1024), sizedFile('c.png', 'image/png', 15 * 1024 * 1024)] } })
    await waitFor(() => expect(showError).toHaveBeenCalledWith('Reference images and the mask together must be 40 MiB or smaller.'))
    expect(dialog.querySelectorAll('img')).toHaveLength(0)

    fireEvent.change(files[0], { target: { files: [sizedFile('a.png', 'image/png', 20 * 1024 * 1024), sizedFile('b.png', 'image/png', 20 * 1024 * 1024)] } })
    await waitFor(() => expect(dialog.querySelectorAll('img')).toHaveLength(2))
    const maskInput = dialog.querySelectorAll<HTMLInputElement>('input[type="file"]')[1]
    expect(maskInput).toBeEnabled()
    fireEvent.change(maskInput, { target: { files: [new File(['x'], 'mask.jpg', { type: 'image/jpeg' })] } })
    await waitFor(() => expect(showError).toHaveBeenCalledWith('Choose a PNG, JPEG, or WebP image. Masks support PNG or WebP only.'))
    fireEvent.change(maskInput, { target: { files: [new File(['x'], 'mask.png', { type: 'image/png' })] } })
    await waitFor(() => expect(showError).toHaveBeenCalledWith('Reference images and the mask together must be 40 MiB or smaller.'))
    expect(dialog.textContent).not.toContain('mask.png')
  })

  it('submits an edit with reference and mask uploads, removes uploads on removal, and resets after success', async () => {
    mocks.keys.mockResolvedValue({ items: [imageKey], total: 1, pages: 1 })
    mocks.models.mockResolvedValue(['gpt-image-2'])
    mocks.tasks.mockResolvedValue({ object: 'list', data: [], has_more: false })
    await renderUser(<AsyncImageView canSubmit />)
    await screen.findByText('No async image tasks')
    const dialog = await openCreate()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Edit image' }))
    fireEvent.change(within(dialog).getByPlaceholderText('Describe the image you want to generate'), { target: { value: '  edit prompt  ' } })
    const files = dialog.querySelectorAll<HTMLInputElement>('input[type="file"]')
    const first = new File(['a'], 'a.png', { type: 'image/png' })
    const second = new File(['b'], 'b.png', { type: 'image/png' })
    fireEvent.change(files[0], { target: { files: [first, second] } })
    await waitFor(() => expect(screen.getAllByTitle('Remove reference image')).toHaveLength(2))
    const maskInput = dialog.querySelectorAll<HTMLInputElement>('input[type="file"]')[1]
    fireEvent.change(maskInput, { target: { files: [new File(['m'], 'mask.png', { type: 'image/png' })] } })
    await waitFor(() => expect(dialog.textContent).toContain('mask.png'))
    fireEvent.click(screen.getAllByTitle('Remove reference image')[0])
    await waitFor(() => expect(dialog.textContent).not.toContain('mask.png'))
    expect(screen.getAllByTitle('Remove reference image')).toHaveLength(1)
    const maskAgain = dialog.querySelectorAll<HTMLInputElement>('input[type="file"]')[1]
    fireEvent.change(maskAgain, { target: { files: [new File(['m'], 'mask2.png', { type: 'image/png' })] } })
    await waitFor(() => expect(dialog.textContent).toContain('mask2.png'))
    fireEvent.click(within(dialog).getByTitle('Remove mask'))
    expect(dialog.textContent).not.toContain('mask2.png')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit Task' }))
    await waitFor(() => expect(mocks.edit).toHaveBeenCalledTimes(1))
    const [key, payload] = mocks.edit.mock.calls[0]
    expect(key).toBe('sk-img')
    expect(payload).toMatchObject({ model: 'gpt-image-2', prompt: 'edit prompt', size: '1024x1024', n: 1, quality: 'auto' })
    expect(payload.images).toEqual([second])
    expect(payload).not.toHaveProperty('mask')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByText('edit image')).toBeInTheDocument()
    expect(mocks.filters.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('switches model parameter profiles and warns for valid experimental custom sizes', async () => {
    mocks.keys.mockResolvedValue({ items: [imageKey], total: 1, pages: 1 })
    mocks.models.mockResolvedValue(['gpt-image-2', 'gemini-2.5-flash-image', 'other-model'])
    mocks.tasks.mockResolvedValue({ object: 'list', data: [], has_more: false })
    mocks.tasks.mockResolvedValue({ object: 'list', data: [], has_more: false })
    await renderUser(<AsyncImageView canSubmit />)
    await screen.findByText('No async image tasks')
    const dialog = await openCreate()
    const combos = within(dialog).getAllByRole('combobox')
    expect(combos).toHaveLength(5)
    fireEvent.click(combos[2])
    fireEvent.click(await screen.findByRole('option', { name: 'Custom resolution' }))
    const width = within(dialog).getByRole('spinbutton', { name: 'Width' })
    const height = within(dialog).getByRole('spinbutton', { name: 'Height' })
    fireEvent.change(width, { target: { value: '3840' } })
    fireEvent.change(height, { target: { value: '2160' } })
    expect(within(dialog).getByText('Resolutions above 2560 × 1440 are experimental and may be less stable.')).toBeInTheDocument()
    fireEvent.change(width, { target: { value: '3841' } })
    expect(within(dialog).getByText('Width and height must both be multiples of 16.')).toBeInTheDocument()

    const model = within(dialog).getAllByRole('combobox')[1]
    fireEvent.click(model)
    fireEvent.click(await screen.findByRole('option', { name: 'gemini-2.5-flash-image' }))
    await waitFor(() => expect(within(dialog).getAllByRole('combobox')).toHaveLength(5))
    expect(dialog.textContent).toContain('1K')
    expect(dialog.textContent).toContain('Aspect ratio')
    expect(dialog.textContent).not.toContain('Quality')
    const geminiCombos = within(dialog).getAllByRole('combobox')
    fireEvent.click(geminiCombos[1])
    fireEvent.click(await screen.findByRole('option', { name: 'other-model' }))
    await waitFor(() => expect(within(dialog).getAllByRole('combobox')).toHaveLength(4))
    expect(dialog.textContent).toContain('1024 x 1024')
  })
})
