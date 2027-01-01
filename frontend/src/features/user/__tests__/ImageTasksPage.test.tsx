import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, renderHook } from '@testing-library/react'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ImageTasksPage from '../ImageTasksPage'
import { usePolling } from '../hooks/useUserData'
import { deferred, renderUser } from './helpers'

const modesStyles = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../imageTasks/modes.css'), 'utf8')

const mocks = vi.hoisted(() => ({
  modes: vi.fn(), tasks: vi.fn(), filters: vi.fn(), detail: vi.fn(), deleteTask: vi.fn(), downloadTask: vi.fn(),
  keys: vi.fn(), models: vi.fn(), submitImage: vi.fn(), submitEdit: vi.fn(), saveImageBlob: vi.fn(),
  jobs: vi.fn(), batchModels: vi.fn(), submitJob: vi.fn(), items: vi.fn(), getJob: vi.fn(), remove: vi.fn(), cancel: vi.fn(), downloadZip: vi.fn(), itemContent: vi.fn(), saveBlob: vi.fn(),
}))
vi.mock('@/api/imageTasks', () => ({
  getImageTaskModes: mocks.modes, listUserImageTasks: mocks.tasks, getUserImageTaskFilters: mocks.filters,
  getUserImageTask: mocks.detail, deleteUserImageTask: mocks.deleteTask, downloadUserImageTaskZip: mocks.downloadTask,
}))
vi.mock('@/api/keys', () => ({ keysAPI: { list: mocks.keys } }))
vi.mock('@/api/asyncImage', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/asyncImage')>(),
  listAsyncImageModels: mocks.models, submitAsyncImageGeneration: mocks.submitImage, submitAsyncImageEdit: mocks.submitEdit, saveAsyncImageBlob: mocks.saveImageBlob,
}))
vi.mock('@/api/batchImage', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/batchImage')>(),
  listBatchImageJobs: mocks.jobs, listBatchImageModels: mocks.batchModels, submitBatchImageJob: mocks.submitJob,
  listBatchImageItems: mocks.items, getBatchImageJob: mocks.getJob, cancelBatchImageJob: mocks.cancel,
  deleteBatchImageJobRecord: mocks.remove, downloadBatchImageZip: mocks.downloadZip, getBatchImageItemContent: mocks.itemContent, saveBlob: mocks.saveBlob,
}))

const ordinaryState = { enabled: true, can_view: true, can_submit: true }
const batchOff = { enabled: false, can_view: false, can_submit: false, reason: 'disabled' }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.modes.mockResolvedValue({ ordinary: ordinaryState, batch: batchOff })
  mocks.tasks.mockResolvedValue({ object: 'list', data: [], has_more: false })
  mocks.filters.mockResolvedValue({ platforms: [], models: [] })
  mocks.detail.mockResolvedValue({ id: '1', task_id: 'task-1', object: 'task', status: 'failed', prompt_preview: 'task-1', created_at: 1, expires_at: 2, thumbnail_urls: [], download_available: false })
  mocks.keys.mockResolvedValue({ items: [], total: 0 })
  mocks.models.mockResolvedValue([])
  mocks.jobs.mockResolvedValue({ data: [], has_more: false })
  mocks.batchModels.mockResolvedValue({ data: [{ id: 'gemini-3-pro-image' }] })
  mocks.items.mockResolvedValue({ data: [], has_more: false })
  mocks.getJob.mockResolvedValue(batchJob('new-job', 'New'))
  mocks.submitJob.mockResolvedValue({ id: 'new-job' })
  mocks.downloadZip.mockResolvedValue(new Blob(['zip']))
  mocks.remove.mockResolvedValue(undefined)
  mocks.cancel.mockResolvedValue({ status: 'cancelled' })
})

describe('ImageTasksPage (1:1 legacy view)', () => {
  it('stacks the mode switcher vertically at 359px and below', () => {
    expect(modesStyles).toMatch(/@media \(max-width: 359px\)\s*\{\s*\.image-tasks-shell \.mode-switcher-track\s*\{\s*flex-direction: column;\s*\}\s*\}/)
  })

  it('falls back from an unavailable requested mode and reports the reason', async () => {
    await renderUser(<ImageTasksPage />, '/image-tasks?mode=batch')
    expect(await screen.findByTestId('image-tasks-requested-unavailable')).toHaveTextContent('switched off')
    expect(screen.queryByTestId('image-tasks-header')).not.toBeInTheDocument()
    expect(screen.queryByTestId('image-task-mode-batch')).not.toBeInTheDocument()
  })

  it('shows the unavailable card with both dependency reasons', async () => {
    mocks.modes.mockResolvedValue({ ordinary: { enabled: false, can_view: false, can_submit: false, reason: 'disabled' }, batch: { enabled: false, can_view: false, can_submit: false, reason: 'not_configured' } })
    await renderUser(<ImageTasksPage />)
    expect(await screen.findByTestId('image-tasks-unavailable')).toHaveTextContent('object storage is not configured')
  })

  it('renders ordinary task rows and opens the detail dialog', async () => {
    const task = { id: '1', task_id: 'task-1', object: 'task', status: 'failed', prompt_preview: 'broken task', created_at: 1, expires_at: 2, thumbnail_urls: [], download_available: false }
    mocks.tasks.mockResolvedValue({ object: 'list', data: [task], has_more: false })
    mocks.detail.mockResolvedValue(task)
    const u = userEvent.setup()
    await renderUser(<ImageTasksPage />)
    expect(await screen.findByText('broken task')).toBeInTheDocument()
    expect(mocks.tasks).toHaveBeenCalledWith(expect.objectContaining({ status: '', platform: '', model: '', limit: 20, offset: 0 }))
    await u.click(screen.getByTestId('view-task-task-1'))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Async Image Task Details')
    expect(dialog).toHaveTextContent('broken task')
  })

  it('polls only at the configured budget and never while the document is hidden', () => {
    vi.useFakeTimers()
    const callback = vi.fn()
    const view = renderHook(() => usePolling(true, callback, 5000))
    act(() => { vi.advanceTimersByTime(4999) }); expect(callback).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(1) }); expect(callback).toHaveBeenCalledTimes(1)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    act(() => { vi.advanceTimersByTime(5000) }); expect(callback).toHaveBeenCalledTimes(1)
    view.unmount()
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    vi.useRealTimers()
  })

  it('merges the mode switch header into the query card above the filters when both modes are available', async () => {
    mocks.modes.mockResolvedValue({ ordinary: ordinaryState, batch: { enabled: true, can_view: true, can_submit: false, reason: 'worker_disabled' } })
    await renderUser(<ImageTasksPage />)
    const header = await screen.findByTestId('image-tasks-header')
    const query = header.closest('.table-page-query')
    expect(query).not.toBeNull()
    expect(query).toHaveClass('table-page-query--headed')
    expect(query?.querySelector('.table-page-query-head')).toContainElement(header)
    expect(query?.querySelector('[data-testid="async-image-platform-filter"]')).not.toBeNull()
    expect(screen.getByTestId('image-task-mode-switcher')).toBeVisible()
    expect(screen.getAllByTestId('image-tasks-header')).toHaveLength(1)
  })

  it('hides the whole mode header row when only one mode is available', async () => {
    await renderUser(<ImageTasksPage />)
    expect(await screen.findByTestId('async-image-platform-filter')).toBeInTheDocument()
    expect(screen.queryByTestId('image-tasks-header')).not.toBeInTheDocument()
    expect(screen.queryByTestId('image-task-mode-switcher')).not.toBeInTheDocument()
    expect(document.querySelector('.table-page-query-head')).toBeNull()
    expect(document.querySelector('.table-page-query--headed')).toBeNull()
  })

  it('switches between granted modes and loads batch jobs for an eligible key', async () => {
    mocks.modes.mockResolvedValue({ ordinary: ordinaryState, batch: { enabled: true, can_view: true, can_submit: false, reason: 'worker_disabled' } })
    mocks.keys.mockResolvedValue({ items: [{ id: 3, name: 'Gemini Key', key: 'sk-gemini', status: 'active', group: { platform: 'gemini', allow_batch_image_generation: true, status: 'active' } }], total: 1 })
    mocks.jobs.mockResolvedValue({ data: [batchJob('job-a', 'Job Alpha')], has_more: false })
    const u = userEvent.setup()
    await renderUser(<ImageTasksPage />)
    await screen.findByTestId('image-tasks-header')
    expect(screen.getByTestId('image-task-mode-switcher')).toBeVisible()
    expect(screen.getByTestId('image-task-mode-batch')).toHaveAttribute('aria-pressed', 'false')
    await u.click(screen.getByTestId('image-task-mode-batch'))
    await waitFor(() => expect(screen.getByTestId('image-task-mode-batch')).toHaveAttribute('aria-pressed', 'true'))
    expect(await screen.findByText('Job Alpha')).toBeInTheDocument()
    await waitFor(() => expect(mocks.jobs).toHaveBeenCalledWith('sk-gemini', expect.objectContaining({ limit: 20 })))
    expect(mocks.submitJob).not.toHaveBeenCalled()
  })

  it('isolates broken previews without hiding the remaining completed images', async () => {
    mocks.tasks.mockResolvedValue({ data: [{ id: '1', task_id: 'img', status: 'completed', prompt_preview: 'images', created_at: 1, thumbnail_urls: ['/one', '/two', '/three', '/four'], download_available: false }], has_more: false })
    const { container } = await renderUser(<ImageTasksPage />, '/image-tasks')
    await waitFor(() => expect(container.querySelectorAll('tbody img')).toHaveLength(4))
    const image = container.querySelector('tbody img')!
    expect(image).toHaveAttribute('referrerpolicy', 'no-referrer')
    fireEvent.error(image)
    await waitFor(() => expect(container.querySelectorAll('tbody img')).toHaveLength(3))
    expect(mocks.submitImage).not.toHaveBeenCalled()
    expect(mocks.submitEdit).not.toHaveBeenCalled()
  })

  // Accepted proposal R1/R2/R5: each mode stays mounted while the other is
  // shown, so switching modes and back preserves the ordinary filter state.
  it('preserves the ordinary filter when switching modes and back', async () => {
    mocks.modes.mockResolvedValue({ ordinary: ordinaryState, batch: { enabled: true, can_view: true, can_submit: false, reason: 'worker_disabled' } })
    mocks.filters.mockResolvedValue({ platforms: ['openai'], models: [] })
    const u = userEvent.setup()
    await renderUser(<ImageTasksPage />)
    await screen.findByTestId('image-tasks-header')
    const ordinaryPanel = () => document.querySelector<HTMLElement>('[data-testid="image-task-panel"][data-mode="ordinary"]')!
    const batchPanel = () => document.querySelector<HTMLElement>('[data-testid="image-task-panel"][data-mode="batch"]')!
    expect(ordinaryPanel().hidden).toBe(false)
    expect(batchPanel().hidden).toBe(true)
    fireEvent.click(document.querySelector('[data-testid="async-image-platform-filter"] .select-trigger')!)
    fireEvent.click(await screen.findByRole('option', { name: 'OpenAI' }))
    expect(ordinaryPanel().querySelector('.select-value')?.textContent).toBe('OpenAI')
    await u.click(screen.getByTestId('image-task-mode-batch'))
    await waitFor(() => expect(screen.getByTestId('image-task-mode-batch')).toHaveAttribute('aria-pressed', 'true'))
    expect(ordinaryPanel().hidden).toBe(true)
    expect(batchPanel().hidden).toBe(false)
    await u.click(screen.getByTestId('image-task-mode-ordinary'))
    await waitFor(() => expect(screen.getByTestId('image-task-mode-ordinary')).toHaveAttribute('aria-pressed', 'true'))
    expect(ordinaryPanel().hidden).toBe(false)
    expect(ordinaryPanel().querySelector('.select-value')?.textContent).toBe('OpenAI')
  })

  it('renders no panel while capability is pending, even with stale cached permissions', async () => {
    const pending = deferred<{ ordinary: typeof ordinaryState; batch: typeof ordinaryState }>()
    mocks.modes.mockReturnValueOnce(pending.promise)
    const view = await renderUser(<ImageTasksPage />)
    expect(screen.getByTestId('image-tasks-loading')).toBeInTheDocument()
    expect(document.querySelector('[data-testid="image-task-panel"]')).toBeNull()
    await act(async () => pending.resolve({ ordinary: { enabled: false, can_view: false, can_submit: false, reason: 'disabled' }, batch: { enabled: false, can_view: false, can_submit: false, reason: 'not_configured' } }))
    expect(await screen.findByTestId('image-tasks-unavailable')).toBeInTheDocument()
    expect(document.querySelector('[data-testid="image-task-panel"]')).toBeNull()
    view.unmount()
  })

  it.each([
    ['ordinary', 'New Task', 'kept ordinary history'],
    ['batch', 'Create batch job', 'Job Alpha'],
  ] as const)('keeps %s history visible but forbids creation when disabled', async (mode, createLabel, historyLabel) => {
    const unavailable = { enabled: false, can_view: false, can_submit: false, reason: 'disabled' }
    const viewing = { enabled: false, can_view: true, can_submit: false, reason: 'disabled' }
    mocks.modes.mockResolvedValue(mode === 'ordinary' ? { ordinary: viewing, batch: unavailable } : { ordinary: unavailable, batch: viewing })
    if (mode === 'ordinary') {
      mocks.tasks.mockResolvedValue({ data: [{ id: '1', task_id: 'task-1', object: 'task', status: 'completed', prompt_preview: historyLabel, created_at: 1, expires_at: 2, thumbnail_urls: [], download_available: false }], has_more: false })
    } else {
      mocks.keys.mockResolvedValue({ items: [{ id: 3, name: 'Gemini Key', key: 'sk-gemini', status: 'active', group: { platform: 'gemini', allow_batch_image_generation: true, status: 'active' } }], total: 1 })
      mocks.jobs.mockResolvedValue({ data: [batchJob('job-a', historyLabel)], has_more: false })
    }
    await renderUser(<ImageTasksPage />)
    expect(await screen.findByText(historyLabel)).toBeVisible()
    const panel = document.querySelector<HTMLElement>(`[data-testid="image-task-panel"][data-mode="${mode}"]`)!
    expect(panel.hidden).toBe(false)
    expect(screen.queryByTestId('image-tasks-header')).not.toBeInTheDocument()
    expect(screen.queryByTestId('image-task-mode-switcher')).not.toBeInTheDocument()
    expect(screen.queryByTestId('image-tasks-readonly')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: new RegExp(createLabel) })).toBeDisabled()
  })
})

function batchJob(id: string, task_name: string, parent_batch_id: string | null = null, item_count = 1, success_count = 1) {
  return { id, task_name, parent_batch_id, model: 'gemini-3-pro-image', provider: 'gemini_api', status: 'completed', item_count, success_count, fail_count: item_count - success_count, estimated_cost: .1, hold_amount: .1, actual_cost: .1, created_at: 1, api_key_id: 3, api_key_name: 'Gemini Key', child_count: 0 }
}
