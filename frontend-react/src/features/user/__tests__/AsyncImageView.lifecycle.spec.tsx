import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import AsyncImageView from '../AsyncImageView'
import { AsyncImageDownloadValidationError } from '@/api/asyncImage'
import { deferred, renderUser, testKey } from './helpers'
import { useAppStore } from '@/stores/app'
import { adminSupportContext } from '@/utils/adminSupportContext'
import type { ConsoleImageTask } from '@/api/imageTasks'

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

const imageKey = { ...testKey, group: { ...testKey.group, platform: 'openai', allow_image_generation: true } }
const task = {
  id: '1', task_id: 'image-1', object: 'task', status: 'failed', prompt_preview: 'broken image', created_at: 1,
  expires_at: 2, thumbnail_urls: [], download_available: false, read_status: 'unarchived',
} as ConsoleImageTask

beforeEach(() => {
  vi.clearAllMocks()
  adminSupportContext.value = null
  mocks.keys.mockResolvedValue({ items: [imageKey], total: 1, pages: 1 })
  mocks.models.mockResolvedValue(['gpt-image-2'])
  mocks.tasks.mockResolvedValue({ object: 'list', data: [task], has_more: false })
  mocks.filters.mockResolvedValue({ platforms: ['openai'], models: ['gpt-image-2'] })
  mocks.detail.mockResolvedValue(task)
  mocks.submit.mockResolvedValue({ ...task, task_id: 'new-image', status: 'processing', prompt_preview: 'new image' })
  mocks.delete.mockResolvedValue(undefined)
  mocks.download.mockResolvedValue(new Blob(['zip']))
})

afterEach(() => vi.restoreAllMocks())

describe('AsyncImageView validation and request lifecycle', () => {
  it('loads all key pages and only requests models for eligible image keys', async () => {
    mocks.keys.mockResolvedValueOnce({ items: [{ ...imageKey, id: 1, name: 'First' }], total: 2, pages: 2 }).mockResolvedValueOnce({ items: [
      { ...imageKey, id: 2, name: 'Second' },
      { ...imageKey, id: 3, name: 'Disabled', status: 'disabled' },
      { ...imageKey, id: 4, name: 'No permission', group: { ...imageKey.group, allow_image_generation: false } },
    ], total: 2, pages: 2 })
    const u = userEvent.setup()
    await renderUser(<AsyncImageView canSubmit />)
    await screen.findByText('broken image')
    expect(mocks.keys).toHaveBeenCalledTimes(2)
    expect(mocks.keys).toHaveBeenLastCalledWith(2, 100, expect.objectContaining({ sort_by: 'created_at', sort_order: 'desc' }))
    expect(mocks.models).not.toHaveBeenCalled()
    await u.click(screen.getByRole('button', { name: 'New Task' }))
    await waitFor(() => expect(mocks.models).toHaveBeenCalledWith('sk-test-secret'))
    expect(screen.queryByText('Disabled')).not.toBeInTheDocument()
    expect(screen.queryByText('No permission')).not.toBeInTheDocument()
  })

  it('applies valid time bounds and ignores stale task responses after a newer filter request', async () => {
    const u = userEvent.setup()
    await renderUser(<AsyncImageView />)
    await screen.findByText('broken image')
    const now = new Date()
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    const first = deferred<{ object: string; data: ConsoleImageTask[]; has_more: boolean }>()
    const second = deferred<{ object: string; data: ConsoleImageTask[]; has_more: boolean }>()
    mocks.tasks.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    await u.click(screen.getByRole('button', { name: 'Created from (inclusive)' }))
    let picker = screen.getByRole('dialog', { name: 'Created from (inclusive)' })
    fireEvent.click(picker.querySelector(`[data-date="${today}"]`) as HTMLElement)
    fireEvent.change(within(picker).getByRole('spinbutton', { name: 'Hours' }), { target: { value: '08' } })
    await u.click(within(picker).getByRole('button', { name: 'Apply' }))
    await u.click(screen.getByRole('button', { name: 'Created before (exclusive)' }))
    picker = screen.getByRole('dialog', { name: 'Created before (exclusive)' })
    fireEvent.change(within(picker).getByRole('spinbutton', { name: 'Hours' }), { target: { value: '09' } })
    await u.click(within(picker).getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(mocks.tasks).toHaveBeenCalledTimes(3))
    expect(mocks.tasks.mock.calls[2][0]).toMatchObject({ offset: 0, since: Math.floor(new Date(`${today}T08:00`).getTime() / 1000), until: Math.floor(new Date(`${today}T09:00`).getTime() / 1000) })
    await act(async () => second.resolve({ object: 'list', data: [{ ...task, task_id: 'new', prompt_preview: 'current response' }], has_more: false }))
    expect(await screen.findByText('current response')).toBeInTheDocument()
    await act(async () => first.resolve({ object: 'list', data: [{ ...task, prompt_preview: 'stale response' }], has_more: false }))
    expect(screen.queryByText('stale response')).not.toBeInTheDocument()
    expect(screen.getByText('current response')).toBeInTheDocument()
  })

  it('blocks custom-size submission before the API and retains the draft on a failed generation', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    mocks.submit.mockRejectedValueOnce(new Error('upstream unavailable'))
    const u = userEvent.setup()
    await renderUser(<AsyncImageView canSubmit />)
    await screen.findByText('broken image')
    await u.click(screen.getByRole('button', { name: 'New Task' }))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('gpt-image-2')
    await u.type(within(dialog).getByPlaceholderText('Describe the image you want to generate'), 'A landscape')
    const selects = within(dialog).getAllByRole('combobox')
    fireEvent.click(selects[2])
    fireEvent.click(await screen.findByRole('option', { name: 'Custom resolution' }))
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: 'Width' }), { target: { value: '1025' } })
    expect(within(dialog).getByText('Width and height must both be multiples of 16.')).toBeInTheDocument()
    await u.click(within(dialog).getByRole('button', { name: 'Submit Task' }))
    expect(mocks.submit).not.toHaveBeenCalled()
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: 'Width' }), { target: { value: '1024' } })
    await u.click(within(dialog).getByRole('button', { name: 'Submit Task' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith('upstream unavailable'))
    expect(dialog).toBeInTheDocument()
    expect(within(dialog).getByPlaceholderText('Describe the image you want to generate')).toHaveValue('A landscape')
    expect(mocks.submit).toHaveBeenCalledTimes(1)
    expect(mocks.submit).toHaveBeenCalledWith('sk-test-secret', expect.objectContaining({ size: '1024x1024', prompt: 'A landscape' }))
  })

  it('submits a trimmed generation once under duplicate clicks and clears stale history filters', async () => {
    const pending = deferred<ConsoleImageTask>()
    mocks.submit.mockReturnValue(pending.promise)
    const u = userEvent.setup()
    await renderUser(<AsyncImageView canSubmit />)
    await screen.findByText('broken image')
    await u.click(screen.getByRole('button', { name: 'New Task' }))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('gpt-image-2')
    await u.type(within(dialog).getByPlaceholderText('Describe the image you want to generate'), '  one image  ')
    const submit = within(dialog).getByRole('button', { name: 'Submit Task' })
    await u.dblClick(submit)
    expect(mocks.submit).toHaveBeenCalledTimes(1)
    expect(mocks.submit).toHaveBeenCalledWith('sk-test-secret', expect.objectContaining({ prompt: 'one image', quality: 'auto' }))
    await u.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(dialog).toBeInTheDocument()
    await act(async () => pending.resolve({ ...task, task_id: 'new-image', status: 'processing', prompt_preview: 'one image' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByText('one image')).toBeInTheDocument()
    expect(screen.getByText('broken image')).toBeInTheDocument()
    expect(screen.getAllByText(/one image|broken image/)[0]).toHaveTextContent('one image')
  })

  it('enforces edit upload count/type limits and keeps support sessions read-only', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const u = userEvent.setup()
    await renderUser(<AsyncImageView canSubmit />)
    await screen.findByText('broken image')
    await u.click(screen.getByRole('button', { name: 'New Task' }))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('gpt-image-2')
    await u.click(within(dialog).getByRole('button', { name: 'Edit image' }))
    expect(within(dialog).getByRole('button', { name: 'Submit Task' })).toBeDisabled()
    const files = dialog.querySelectorAll<HTMLInputElement>('input[type="file"]')
    fireEvent.change(files[0], { target: { files: [new File(['x'], 'bad.txt', { type: 'text/plain' })] } })
    await waitFor(() => expect(error).toHaveBeenCalledWith('Choose a PNG, JPEG, or WebP image. Masks support PNG or WebP only.'))
    expect(files[0].value).toBe('')
    expect(mocks.edit).not.toHaveBeenCalled()
    fireEvent.change(files[0], { target: { files: [1, 2, 3, 4, 5].map(i => new File(['x'], `${i}.png`, { type: 'image/png' })) } })
    await waitFor(() => expect(error).toHaveBeenCalledWith('An edit task can include up to 4 reference images'))
    expect(dialog.querySelectorAll('img')).toHaveLength(0)
    expect(mocks.submit).not.toHaveBeenCalled()
    await u.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    adminSupportContext.value = { mode: 'read_only' } as never
    await u.click(screen.getByRole('button', { name: 'New Task' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(mocks.submit).not.toHaveBeenCalled()
    expect(mocks.edit).not.toHaveBeenCalled()
  })

  // Success: deletion removes the selected task and reloads history once.
  it('closes the deleted task detail and reloads history after deletion', async () => {
    mocks.tasks.mockResolvedValueOnce({ object: 'list', data: [task], has_more: false }).mockResolvedValueOnce({ object: 'list', data: [], has_more: false })
    const u = userEvent.setup()
    await renderUser(<AsyncImageView />)
    await u.click(await screen.findByTestId('view-task-image-1'))
    const dialog = await screen.findByRole('dialog')
    await u.click(within(dialog).getByRole('button', { name: 'Close modal' }))
    await u.click(screen.getByTestId('delete-task-image-1'))
    expect(mocks.delete).not.toHaveBeenCalled()
    await u.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(mocks.delete).toHaveBeenCalledExactlyOnceWith('image-1'))
    await waitFor(() => expect(mocks.tasks).toHaveBeenCalledTimes(2))
    expect(screen.queryByText('broken image')).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  // Failure/forbidden side effects: a policy rejection keeps the row and confirmation, without reload.
  it('retains the row after a forbidden task deletion', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const success = vi.spyOn(useAppStore.getState(), 'showSuccess')
    mocks.delete.mockRejectedValueOnce({ code: 'IMAGE_TASK_DELETE_NOT_ALLOWED' })
    const u = userEvent.setup()
    await renderUser(<AsyncImageView />)
    await u.click(await screen.findByTestId('delete-task-image-1'))
    const dialog = screen.getByRole('dialog')
    await u.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith('Only failed tasks or completed tasks without archived images can be deleted'))
    expect(dialog).toBeInTheDocument()
    expect(screen.getByText('broken image')).toBeInTheDocument()
    expect(mocks.tasks).toHaveBeenCalledTimes(1)
    expect(success).not.toHaveBeenCalled()
  })

  // Failure: an invalid archive is reported and must never be saved as a ZIP.
  it('does not save an invalid downloaded archive', async () => {
    mocks.download.mockRejectedValueOnce(new AsyncImageDownloadValidationError())
    mocks.detail.mockResolvedValue({ ...task, status: 'completed', download_available: true, thumbnail_urls: [] })
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const u = userEvent.setup()
    await renderUser(<AsyncImageView />)
    await u.click(await screen.findByTestId('view-task-image-1'))
    await u.click(await screen.findByRole('button', { name: 'Download originals' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith('The downloaded archive is invalid. Please try again.'))
    expect(mocks.save).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  // Stale: selecting B invalidates A's pending detail read; late A cannot overwrite B.
  it('ignores a stale detail response after selecting another task', async () => {
    const first = deferred<ConsoleImageTask>()
    const second = { ...task, task_id: 'image-2', prompt_preview: 'second task' }
    mocks.tasks.mockResolvedValue({ object: 'list', data: [task, second], has_more: false })
    mocks.detail.mockReturnValueOnce(first.promise).mockResolvedValueOnce(second)
    const u = userEvent.setup()
    await renderUser(<AsyncImageView />)
    await u.click(await screen.findByTestId('view-task-image-1'))
    await u.click(screen.getByTestId('view-task-image-2'))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(dialog).toHaveTextContent('image-2'))
    await act(async () => first.resolve(task))
    expect(dialog).toHaveTextContent('image-2')
    expect(dialog).not.toHaveTextContent('image-1')
  })

  // Partial failure: one failed poll cannot discard another task's completed update; unmount clears polling.
  it('applies fulfilled poll updates independently and clears polling on unmount', async () => {
    const processingA = { ...task, task_id: 'image-a', status: 'processing', prompt_preview: 'poll A' } as ConsoleImageTask
    const processingB = { ...task, task_id: 'image-b', status: 'processing', prompt_preview: 'poll B' } as ConsoleImageTask
    mocks.tasks.mockResolvedValue({ object: 'list', data: [processingA, processingB], has_more: false })
    mocks.detail.mockRejectedValueOnce(new Error('A unavailable')).mockResolvedValueOnce({ ...processingB, status: 'completed' })
    const interval = vi.spyOn(window, 'setTimeout')
    const clear = vi.spyOn(window, 'clearTimeout')
    const view = await renderUser(<AsyncImageView />)
    await screen.findByText('poll B')
    const index = interval.mock.calls.findIndex(([, delay]) => delay === 3000)
    expect(index).toBeGreaterThanOrEqual(0)
    await act(async () => { (interval.mock.calls[index][0] as () => void)() })
    expect(screen.getByText('Completed')).toBeInTheDocument()
    expect(screen.getByText('Processing')).toBeInTheDocument()
    const nextIndex = interval.mock.calls.map(([, delay]) => delay).lastIndexOf(3000)
    expect(nextIndex).toBeGreaterThan(index)
    const nextTimer = interval.mock.results[nextIndex].value
    view.unmount()
    await waitFor(() => expect(clear.mock.calls.some(([value]) => value === nextTimer)).toBe(true))
  })
})
