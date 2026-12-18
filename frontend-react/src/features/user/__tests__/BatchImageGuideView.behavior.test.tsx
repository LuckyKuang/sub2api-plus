import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import BatchImageGuideView from '../BatchImageGuideView'
import { useAppStore } from '@/stores/app'
import { adminSupportContext } from '@/utils/adminSupportContext'
import { deferred, renderUser } from './helpers'

const mocks = vi.hoisted(() => ({
  keys: vi.fn(), jobs: vi.fn(), models: vi.fn(), submit: vi.fn(), items: vi.fn(),
  getJob: vi.fn(), cancel: vi.fn(), download: vi.fn(), remove: vi.fn(), saveBlob: vi.fn(),
  itemContent: vi.fn(), copy: vi.fn(),
}))
vi.mock('@/api', async importOriginal => ({
  ...await importOriginal<typeof import('@/api')>(),
  keysAPI: { list: mocks.keys },
}))
vi.mock('@/api/batchImage', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/batchImage')>(),
  listBatchImageJobs: mocks.jobs, listBatchImageModels: mocks.models, submitBatchImageJob: mocks.submit,
  listBatchImageItems: mocks.items, getBatchImageJob: mocks.getJob, cancelBatchImageJob: mocks.cancel,
  downloadBatchImageZip: mocks.download, deleteBatchImageJobRecord: mocks.remove,
  getBatchImageItemContent: mocks.itemContent, saveBlob: mocks.saveBlob,
}))
vi.mock('@/lib/vueCompatServices', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/vueCompatServices')>(),
  useClipboard: () => ({ copyToClipboard: mocks.copy }),
}))

const eligibleKey = {
  id: 3, name: 'Gemini Key', key: 'sk-gemini', status: 'active',
  group: { id: 2, name: 'Gemini', platform: 'gemini', allow_batch_image_generation: true },
}
const eligibleKey2 = { ...eligibleKey, id: 4, name: 'Second Key', key: 'sk-gemini-2' }

function job(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id, object: 'batch', task_name: `Job ${id}`, parent_batch_id: null,
    status: 'completed', model: 'gemini-3-flash-image', provider: 'gemini_api',
    item_count: 2, success_count: 1, fail_count: 1, estimated_cost: 0.2,
    hold_amount: 0.2, actual_cost: 0.1, created_at: 100, submitted_at: 100,
    settled_at: 101, downloaded_at: null, ...overrides,
  }
}

let showError: ReturnType<typeof vi.spyOn>
let showSuccess: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.clearAllMocks()
  Object.values(mocks).forEach(mock => mock.mockReset())
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  mocks.keys.mockResolvedValue({ items: [eligibleKey], total: 1 })
  mocks.jobs.mockResolvedValue({ object: 'list', data: [], has_more: false })
  mocks.models.mockResolvedValue({ object: 'list', data: [{ id: 'gemini-3-flash-image' }, { id: 'gemini-3-flash-image' }] })
  mocks.items.mockResolvedValue({ object: 'list', data: [], has_more: false })
  mocks.getJob.mockResolvedValue(job('job-a'))
  mocks.submit.mockResolvedValue(job('new-job', { status: 'queued', success_count: 0, fail_count: 0, actual_cost: null }))
  mocks.cancel.mockResolvedValue(job('job-a', { status: 'cancelled' }))
  mocks.download.mockResolvedValue(new Blob(['zip']))
  mocks.remove.mockResolvedValue(undefined)
  mocks.saveBlob.mockImplementation(() => undefined)
  mocks.itemContent.mockResolvedValue(new Blob(['image'], { type: 'image/png' }))
  mocks.copy.mockResolvedValue(true)
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  showError = vi.spyOn(useAppStore.getState(), 'showError')
  showSuccess = vi.spyOn(useAppStore.getState(), 'showSuccess')
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  adminSupportContext.value = null
  Reflect.deleteProperty(window, 'createImageBitmap')
})

function sizedFile(name: string, type: string, size: number) {
  const file = new File(['x'], name, { type })
  Object.defineProperty(file, 'size', { value: size })
  return file
}

async function openCreate(models = [{ id: 'gemini-3-flash-image' }]) {
  mocks.models.mockResolvedValue({ object: 'list', data: models })
  const view = await renderUser(<BatchImageGuideView canSubmit />)
  await waitFor(() => expect(mocks.models).toHaveBeenCalled())
  fireEvent.click(screen.getByRole('button', { name: 'Create batch job' }))
  const dialog = await screen.findByRole('dialog')
  await within(dialog).findByText(models[0].id)
  return { view, dialog }
}

const fileInput = (dialog: HTMLElement) => dialog.querySelector('input[type="file"]') as HTMLInputElement
const modelSelect = (dialog: HTMLElement) => within(dialog).getAllByRole('combobox')[1]

describe('BatchImageGuideView guide and job hierarchy', () => {
  it('opens the usage guide and copies the agent instruction without submitting', async () => {
    await renderUser(<BatchImageGuideView canSubmit />)
    fireEvent.click(screen.getByRole('button', { name: 'Usage guide' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Batch Image Generation Guide')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy instructions' }))
    expect(mocks.copy).toHaveBeenCalledWith(expect.stringContaining('/v1/images/batches/models'), 'Batch image instructions copied.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(mocks.submit).not.toHaveBeenCalled()
  })

  it('aggregates child results, expands and collapses subtasks and labels partial/all-failed status', async () => {
    mocks.jobs.mockResolvedValue({ data: [
      job('parent', { status: 'completed', item_count: 4, success_count: 1, fail_count: 3, actual_cost: null, hold_amount: 0.5, estimated_cost: 0.5 }),
      job('child-1', { parent_batch_id: 'parent', status: 'completed', item_count: 1, success_count: 1, fail_count: 0, actual_cost: 0.1, created_at: 50 }),
      job('child-2', { parent_batch_id: 'parent', status: 'failed', item_count: 1, success_count: 0, fail_count: 1, actual_cost: 0, created_at: 60 }),
      job('allfail', { status: 'completed', item_count: 2, success_count: 0, fail_count: 2, actual_cost: null, hold_amount: 1 }),
      job('good', { status: 'completed', item_count: 2, success_count: 2, fail_count: 0, actual_cost: 0.5, hold_amount: 0 }),
    ], has_more: false })
    await renderUser(<BatchImageGuideView canSubmit />)
    await screen.findByText('Job parent')
    const parentRow = screen.getByText('Job parent').closest('tr')!
    expect(parentRow).toHaveTextContent('Partially succeeded')
    expect(parentRow).toHaveTextContent('$0.10')
    expect(parentRow).toHaveTextContent(/2 subtasks?/)
    expect(parentRow).toHaveTextContent(/2\s*\/\s*2/)
    expect(screen.getByText('Job allfail').closest('tr')).toHaveTextContent('All failed')
    expect(screen.getByText('Job good').closest('tr')).toHaveTextContent('Completed')
    expect(screen.getByText('Job good').closest('tr')).toHaveTextContent('$0.50')
    expect(screen.queryByText('Job child-1')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTitle(/^Expand 2 subtask/))
    expect(screen.getByText('Job child-1')).toBeInTheDocument()
    expect(screen.getByText('Job child-2')).toBeInTheDocument()
    expect(screen.getAllByText('Subtask').length).toBe(2)
    fireEvent.click(screen.getByTitle('Collapse subtasks'))
    expect(screen.queryByText('Job child-1')).not.toBeInTheDocument()
  })
})

describe('BatchImageGuideView filters, paging and refresh', () => {
  it('filters by API key/status/download, resets, refreshes and changes page/page size', async () => {
    mocks.keys.mockResolvedValue({ items: [eligibleKey, eligibleKey2], total: 2 })
    mocks.jobs.mockImplementation(async (key: string, options: { cursor?: string; status?: string; downloaded?: string }) => ({
      data: [job(`job-${key}-${options.status || 'all'}-${options.downloaded || 'any'}`, { task_name: `Row ${key}`, created_at: key === eligibleKey.key ? 200 : 100 })],
      has_more: true,
    }))
    await renderUser(<BatchImageGuideView canSubmit />)
    await screen.findByText('Row sk-gemini')
    expect(screen.getByText('Row sk-gemini-2')).toBeInTheDocument()
    const filterBar = document.querySelector('.filter-bar') as HTMLElement
    const combos = within(filterBar).getAllByRole('combobox')
    fireEvent.click(combos[0])
    fireEvent.click(await screen.findByRole('option', { name: 'Second Key' }))
    await waitFor(() => expect(mocks.jobs.mock.calls.at(-1)?.[0]).toBe('sk-gemini-2'))
    expect(screen.queryByText('Row sk-gemini')).not.toBeInTheDocument()
    fireEvent.click(combos[1])
    fireEvent.click(await screen.findByRole('option', { name: 'Failed' }))
    await waitFor(() => expect(mocks.jobs.mock.calls.at(-1)?.[1]).toMatchObject({ status: 'failed', cursor: '0' }))
    fireEvent.click(combos[2])
    fireEvent.click(await screen.findByRole('option', { name: 'Not downloaded' }))
    await waitFor(() => expect(mocks.jobs.mock.calls.at(-1)?.[1]).toMatchObject({ status: 'failed', downloaded: 'false' }))

    const pagination = document.querySelector('.batch-pagination') as HTMLElement
    fireEvent.click(within(pagination).getAllByRole('button', { name: 'Next page' })[0])
    await waitFor(() => expect(mocks.jobs.mock.calls.at(-1)?.[1]).toMatchObject({ cursor: '20' }))
    const perPage = within(pagination).getByRole('combobox')
    fireEvent.click(perPage)
    fireEvent.click(await screen.findByRole('option', { name: '10' }))
    await waitFor(() => expect(mocks.jobs.mock.calls.at(-1)?.[1]).toMatchObject({ cursor: '0', limit: 10 }))
    expect(localStorage.getItem('table-page-size')).toBe('10')

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
    await waitFor(() => expect(mocks.jobs.mock.calls.filter(call => call[0] === 'sk-gemini').at(-1)?.[1]).toMatchObject({ cursor: '0', limit: 10 }))
    expect(mocks.jobs.mock.calls.filter(call => call[0] === 'sk-gemini').at(-1)?.[1]).not.toHaveProperty('status')
    expect(mocks.jobs).toHaveBeenCalledWith('sk-gemini-2', expect.objectContaining({ limit: 10 }))
    const keysBefore = mocks.keys.mock.calls.length
    fireEvent.click(screen.getByTitle('Refresh'))
    await waitFor(() => expect(mocks.keys.mock.calls.length).toBe(keysBefore + 1))
  }, 15_000)
})

describe('BatchImageGuideView create form and reference images', () => {
  it('validates API key, model, prompt and reference file rules and submits references per item', async () => {
    mocks.keys.mockResolvedValue({ items: [], total: 0 })
    const empty = await renderUser(<BatchImageGuideView canSubmit />)
    await waitFor(() => expect(mocks.keys).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: 'Create batch job' }))
    let dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(dialog).toHaveTextContent('No Gemini API key is available for batch image generation.'))
    fireEvent.submit(dialog.querySelector('form') as HTMLFormElement)
    await waitFor(() => expect(showError).toHaveBeenCalledWith('Select an available Gemini API key.'))
    empty.unmount()

    vi.clearAllMocks()
    showError.mockClear()
    mocks.keys.mockResolvedValue({ items: [eligibleKey], total: 1 })
    const opened = await openCreate([{ id: 'gemini-3-flash-image' }, { id: 'gemini-3-pro-image' }, { id: 'gemini-3-flash' }])
    dialog = opened.dialog
    fireEvent.change(within(dialog).getByPlaceholderText('Paste a prompt, then add it to the list below'), { target: { value: '  First  ' } })
    fireEvent.click(modelSelect(dialog))
    fireEvent.click(await screen.findByRole('option', { name: 'gemini-3-flash' }))
    const input = fileInput(dialog)
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } })
    await waitFor(() => expect(showError).toHaveBeenCalledWith('The current model does not support reference images.'))

    fireEvent.click(modelSelect(dialog))
    fireEvent.click(await screen.findByRole('option', { name: 'gemini-3-flash-image' }))
    const files = [1, 2, 3, 4].map(index => new File(['x'], `${index}.png`, { type: 'image/png' }))
    fireEvent.change(input, { target: { files } })
    await waitFor(() => expect(within(dialog).getAllByTitle('Remove reference image')).toHaveLength(3))
    expect(showError).toHaveBeenCalledWith('The current model allows up to 3 reference images per prompt. Extra files were ignored.')
    fireEvent.change(input, { target: { files: [new File(['x'], 'extra.png', { type: 'image/png' })] } })
    await waitFor(() => expect(showError).toHaveBeenCalledWith('The current model allows up to 3 reference images per prompt.'))
    fireEvent.click(within(dialog).getAllByTitle('Remove reference image')[0])
    expect(within(dialog).getAllByTitle('Remove reference image')).toHaveLength(2)
    fireEvent.change(input, { target: { files: [new File(['x'], 'bad.txt', { type: 'text/plain' })] } })
    await waitFor(() => expect(showError).toHaveBeenCalledWith('Reference images must be PNG, JPEG, or WebP.'))
    fireEvent.change(input, { target: { files: [sizedFile('huge.png', 'image/png', 11 * 1024 * 1024)] } })
    await waitFor(() => expect(showError).toHaveBeenCalledWith('huge.png exceeds 10MB and was ignored.'))

    fireEvent.click(modelSelect(dialog))
    fireEvent.click(await screen.findByRole('option', { name: 'gemini-3-pro-image' }))
    const extra = [1, 2, 3, 4].map(index => new File(['x'], `p${index}.png`, { type: 'image/png' }))
    fireEvent.change(input, { target: { files: extra } })
    await waitFor(() => expect(within(dialog).getAllByTitle('Remove reference image')).toHaveLength(6))
    fireEvent.click(modelSelect(dialog))
    fireEvent.click(await screen.findByRole('option', { name: 'gemini-3-flash-image' }))
    await waitFor(() => expect(within(dialog).getAllByTitle('Remove reference image')).toHaveLength(3))

    const combos = within(dialog).getAllByRole('combobox')
    fireEvent.click(combos[2])
    fireEvent.click(await screen.findByRole('option', { name: 'WebP' }))
    fireEvent.click(combos[3])
    fireEvent.click(await screen.findByRole('option', { name: /^2 image/ }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }))
    expect(within(dialog).getByText('First')).toBeInTheDocument()
    expect(dialog).toHaveTextContent('x2')
    expect(dialog).toHaveTextContent('3 reference images')
    fireEvent.click(within(dialog).getAllByTitle('Delete')[0])
    expect(within(dialog).queryByText('First')).not.toBeInTheDocument()
    fireEvent.change(within(dialog).getByPlaceholderText('Paste a prompt, then add it to the list below'), { target: { value: 'Second prompt' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit job' }))
    await waitFor(() => expect(mocks.submit).toHaveBeenCalledTimes(1))
    const payload = mocks.submit.mock.calls[0][1]
    expect(payload.response_mime_type).toBe('image/webp')
    expect(payload.items).toHaveLength(1)
    expect(payload.items[0]).toMatchObject({ prompt: 'Second prompt' })
    expect(payload.items[0]).not.toHaveProperty('output_count')
    expect(payload.items[0].reference_images).toBeUndefined()
    opened.view.unmount()
  }, 20_000)

  it('attaches uploaded reference data to the next prompt and reports submit-time validation errors', async () => {
    const { dialog } = await openCreate([{ id: 'gemini-3-flash-image' }])
    fireEvent.change(fileInput(dialog), { target: { files: [new File(['image-bytes'], 'ref.png', { type: 'image/png' })] } })
    await waitFor(() => expect(within(dialog).getByText('ref.png')).toBeInTheDocument())
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }))
    fireEvent.submit(dialog.querySelector('form') as HTMLFormElement)
    await waitFor(() => expect(showError).toHaveBeenCalledWith('Enter at least one prompt.'))
    fireEvent.change(within(dialog).getByPlaceholderText('Paste a prompt, then add it to the list below'), { target: { value: 'Use ref' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit job' }))
    await waitFor(() => expect(mocks.submit).toHaveBeenCalledTimes(1))
    const item = mocks.submit.mock.calls[0][1].items[0]
    expect(item.reference_images).toHaveLength(1)
    expect(item.reference_images[0]).toMatchObject({ id: 'ref.png', type: 'reference', mime_type: 'image/png' })
    expect(item.reference_images[0].data).toMatch(/^[A-Za-z0-9+/=]+$/)
    expect(item.reference_images[0].data).not.toContain('data:')
  }, 15_000)
})

describe('BatchImageGuideView detail items, previews and prompts', () => {
  it('renders item states, recovered failures, prompt popover copy/close and detail downloads', async () => {
    mocks.jobs.mockResolvedValue({ data: [
      job('parent', { status: 'completed', item_count: 4, success_count: 1, fail_count: 3, actual_cost: 0.5, hold_amount: 0 }),
      job('child-1', { parent_batch_id: 'parent', status: 'completed', item_count: 1, success_count: 1, fail_count: 0, actual_cost: 0.1, created_at: 50 }),
    ], has_more: false })
    mocks.getJob.mockResolvedValue(job('parent', { status: 'completed', item_count: 4, success_count: 2, fail_count: 2, actual_cost: 0.5, hold_amount: 0 }))
    mocks.items.mockImplementation(async (_key: string, batchId: string) => ({ data: batchId === 'parent' ? [
      { batch_id: 'parent', custom_id: 'bad', status: 'failed', prompt_preview: 'original prompt', image_count: 0 },
      { batch_id: 'parent', custom_id: 'ok', status: 'succeeded', prompt_preview: 'good prompt', image_count: 1 },
      { batch_id: 'parent', custom_id: 'pending', status: 'pending', prompt_preview: '-', image_count: 0 },
      { batch_id: 'parent', custom_id: 'cancel', status: 'cancelled', prompt_preview: 'cancelled prompt', image_count: 0 },
      { batch_id: 'parent', custom_id: 'emptyerr', status: 'failed', prompt_preview: 'err prompt', image_count: 0, error: { code: 'EMPTY_IMAGE_OUTPUT' } },
      { batch_id: 'parent', custom_id: 'proverr', status: 'failed', prompt_preview: 'provider err', image_count: 0, error: { code: 'PROVIDER_ITEM_FAILED' } },
      { batch_id: 'parent', custom_id: 'othererr', status: 'failed', prompt_preview: 'other err', image_count: 0, error: { message: 'custom failure', code: 'X' } },
      { batch_id: 'parent', custom_id: 'weird', status: 'unknown-status', prompt_preview: 'weird', image_count: 1 },
    ] : [
      { batch_id: 'child-1', custom_id: 'bad_retry_abc', status: 'success', prompt_preview: 'retry prompt', image_count: 1 },
    ] }))
    const { dialog } = await (async () => {
      await renderUser(<BatchImageGuideView canSubmit />)
      await screen.findByText('Job parent')
      fireEvent.click(screen.getByTitle('View details'))
      const dialog = await screen.findByRole('dialog')
      await within(dialog).findByText('bad')
      return { dialog }
    })()
    expect(within(dialog).getByText('Recovered by retry')).toBeInTheDocument()
    expect(within(dialog).getByText('Previous failure recovered by a retry subtask')).toBeInTheDocument()
    expect(within(dialog).getByText('Queued')).toBeInTheDocument()
    expect(within(dialog).getByText('Cancelled')).toBeInTheDocument()
    expect(within(dialog).getByText(/The upstream returned a result, but this item has no image content\./)).toBeInTheDocument()
    expect(within(dialog).getByText(/The upstream result for this item has no usable image\./)).toBeInTheDocument()
    expect(within(dialog).getByText('custom failure')).toBeInTheDocument()
    expect(within(dialog).getByText('unknown-status')).toBeInTheDocument()
    expect(within(dialog).getByTitle('Preview unavailable')).toBeInTheDocument()
    expect(within(dialog).getAllByTitle('No image').length).toBeGreaterThan(0)
    expect(mocks.items).toHaveBeenCalledWith('sk-gemini', 'parent')
    expect(mocks.items).toHaveBeenCalledWith('sk-gemini', 'child-1')

    vi.useFakeTimers()
    fireEvent.click(within(dialog).getByText('good prompt'))
    expect(screen.getByText('Full prompt')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    expect(mocks.copy).toHaveBeenCalledWith('good prompt', 'Prompt copied')
    fireEvent.mouseLeave(document.querySelector('.batch-prompt-popover') as HTMLElement)
    act(() => { vi.advanceTimersByTime(200) })
    expect(screen.queryByText('Full prompt')).not.toBeInTheDocument()
    vi.useRealTimers()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Download ZIP' }))
    await waitFor(() => expect(mocks.download).toHaveBeenCalledWith('sk-gemini', 'parent'))
    expect(mocks.saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'parent.zip')
    await waitFor(() => expect(dialog).not.toHaveTextContent('Not downloaded'))
  }, 15_000)

  it('loads, zooms, retries and reports failed compressed previews', async () => {
    Object.defineProperty(window, 'createImageBitmap', { configurable: true, value: vi.fn().mockResolvedValue({ width: 120, height: 80, close: vi.fn() }) })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as never)
    Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', { configurable: true, value: vi.fn((callback: (blob: Blob) => void) => callback(new Blob(['thumb'], { type: 'image/webp' }))) })
    mocks.jobs.mockResolvedValue({ data: [job('job-a', { success_count: 1, fail_count: 0 })], has_more: false })
    mocks.items.mockResolvedValue({ data: [{ batch_id: 'job-a', custom_id: 'ok', status: 'succeeded', prompt_preview: 'good', image_count: 1 }] })
    await renderUser(<BatchImageGuideView canSubmit />)
    await screen.findByText('Job job-a')
    fireEvent.click(screen.getByTitle('View details'))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('ok')
    fireEvent.click(within(dialog).getByTitle('Load compressed preview'))
    await waitFor(() => expect(mocks.itemContent).toHaveBeenCalledWith('sk-gemini', 'job-a', 'ok', 0))
    const zoom = await within(dialog).findByTitle('Zoom compressed preview ok')
    fireEvent.click(zoom)
    const previewDialog = await screen.findByRole('dialog', { name: 'ok' })
    expect(within(previewDialog).getByRole('img')).toHaveAttribute('src', 'blob:test')
    fireEvent.click(within(previewDialog).getByRole('button', { name: 'Close modal' }))
    const img = dialog.querySelector('img') as HTMLImageElement
    fireEvent.error(img)
    await waitFor(() => expect(within(dialog).getByTitle('Reload compressed preview')).toBeInTheDocument())

    mocks.itemContent.mockRejectedValueOnce(new Error('preview unavailable'))
    fireEvent.click(within(dialog).getByTitle('Reload compressed preview'))
    await waitFor(() => expect(showError).toHaveBeenCalledWith('preview unavailable'))
    expect(within(dialog).getByTitle('Reload compressed preview')).toBeInTheDocument()
  }, 15_000)

  it('reports item load failures and skips preview for unavailable items', async () => {
    mocks.jobs.mockResolvedValue({ data: [job('job-a')], has_more: false })
    mocks.items.mockRejectedValueOnce(new Error('items offline'))
    await renderUser(<BatchImageGuideView canSubmit />)
    await screen.findByText('Job job-a')
    fireEvent.click(screen.getByTitle('View details'))
    await waitFor(() => expect(showError).toHaveBeenCalledWith('items offline'))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('No items yet')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close modal' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('BatchImageGuideView bulk actions and error mapping', () => {
  it('bulk-downloads only downloadable rows and reports bulk deletion failures', async () => {
    mocks.jobs.mockResolvedValue({ data: [
      job('done-a', { success_count: 2, fail_count: 0 }),
      job('done-b', { success_count: 1, fail_count: 0 }),
      job('running-job', { status: 'running', success_count: 0, fail_count: 0, actual_cost: null }),
    ], has_more: false })
    await renderUser(<BatchImageGuideView canSubmit />)
    await screen.findByText('Job done-a')
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    const downloadSelected = await screen.findByRole('button', { name: 'Download selected' })
    await waitFor(() => expect(downloadSelected).toBeEnabled())
    fireEvent.click(downloadSelected)
    await waitFor(() => expect(mocks.download).toHaveBeenCalledTimes(2))
    expect(mocks.saveBlob.mock.calls.map(call => call[1]).sort()).toEqual(['done-a.zip', 'done-b.zip'])
    expect(showSuccess).toHaveBeenCalledWith('Downloads for the selected jobs have started.')

    mocks.remove.mockRejectedValueOnce(new Error('bulk delete blocked'))
    fireEvent.click(screen.getByRole('button', { name: 'Delete records' }))
    await waitFor(() => expect(showError).toHaveBeenCalledWith('bulk delete blocked'))
    expect(mocks.remove).toHaveBeenCalledWith('sk-gemini', 'done-a')
  })

  it('renders non-downloadable selection state and skips bulk delete when no selected row is terminal', async () => {
    mocks.jobs.mockResolvedValue({ data: [job('running-job', { status: 'running', success_count: 0, fail_count: 0, actual_cost: null })], has_more: false })
    await renderUser(<BatchImageGuideView canSubmit />)
    await screen.findByText('Job running-job')
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    const downloadSelected = await screen.findByRole('button', { name: 'Download selected' })
    expect(downloadSelected).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Delete records' }))
    expect(window.confirm).not.toHaveBeenCalled()
    expect(mocks.remove).not.toHaveBeenCalled()
  })

  it('maps batch error codes to user/admin messages with references', async () => {
    const { dialog } = await openCreate()
    fireEvent.change(within(dialog).getByPlaceholderText('Paste a prompt, then add it to the list below'), { target: { value: 'Error loop' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }))
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ code: 'API_KEY_REQUIRED' }, 'The current API key is unavailable or expired. Select the key again.'],
      [{ code: 'BATCH_IMAGE_NO_ACCOUNT_AVAILABLE', requestId: 'req-1' }, 'No usable upstream batch image account is available for this key’s group.'],
      [{ message: 'unsupported batch image provider', status: 503 }, 'HTTP status: 503'],
      [{ code: 'BATCH_IMAGE_VERTEX_GCS_BUCKET_MISSING' }, 'managed GCS bucket configuration'],
      [{ code: 'BATCH_IMAGE_PROVIDER_SUBMIT_FAILED' }, 'upstream batch image job failed to submit'],
      [{ code: 'BATCH_IMAGE_QUEUE_FAILED' }, 'task queue is temporarily unavailable'],
      [{ code: 'BATCH_IMAGE_BILLING_HOLD_FAILED' }, 'cost hold failed'],
      [{ code: 'BATCH_IMAGE_GROUP_DISABLED' }, 'Batch image generation is not enabled for this key’s group.'],
      [{ code: 'BATCH_IMAGE_SETTLEMENT_PRICING_MISSING' }, 'does not have batch image pricing configured'],
      [{ code: 'BATCH_IMAGE_INSUFFICIENT_BALANCE' }, 'Insufficient balance'],
      [{ code: 'BATCH_IMAGE_INVALID_MODEL' }, 'Select a batch image model available'],
      [{ code: 'BATCH_IMAGE_INVALID_ITEMS' }, 'prompt list is invalid'],
      [{ code: 'BATCH_IMAGE_DUPLICATE_CUSTOM_ID' }, 'Custom IDs in the prompt list must be unique.'],
      [{ code: 'BATCH_IMAGE_PROMPT_TOO_LONG' }, 'One prompt is too long.'],
      [{ code: 'BATCH_IMAGE_INVALID_REFERENCE_IMAGE' }, 'A reference image is invalid.'],
      [{ code: 'BATCH_IMAGE_TOO_MANY_REFERENCE_IMAGES' }, 'Too many reference images.'],
      [{ code: 'BATCH_IMAGE_REFERENCE_IMAGES_TOO_LARGE' }, 'Reference images are too large.'],
      [{ code: 'BATCH_IMAGE_TOO_MANY_OUTPUT_IMAGES' }, 'Too many expected output images.'],
      [{ code: 'BATCH_IMAGE_IDEMPOTENCY_CONFLICT' }, 'conflicts with a previous request ID'],
      [{ code: 'BATCH_IMAGE_NOT_READY' }, 'job is not complete yet'],
      [{ code: 'BATCH_IMAGE_OUTPUT_DELETED' }, 'result files for this job have already been cleaned up'],
      [{ code: 'BATCH_IMAGE_RESULT_MISSING' }, 'result file is unavailable'],
      [{ code: 'BATCH_IMAGE_ITEM_FAILED' }, 'no successful image to preview'],
      [{ code: 'BATCH_IMAGE_ITEM_IMAGE_INDEX_OUT_OF_RANGE' }, 'no previewable image'],
      [{ code: 'BATCH_IMAGE_DOWNLOAD_LIMITED' }, 'Too many download requests are active'],
      [{ code: 'BATCH_IMAGE_DOWNLOAD_TOO_LARGE' }, 'ZIP is too large'],
      [{ code: 'BATCH_IMAGE_RECORD_DELETE_NOT_READY' }, 'only be deleted after the job finishes'],
      [{ code: 'BATCH_IMAGE_DISABLED' }, 'Batch image generation is currently disabled.'],
      [{ code: 'INTERNAL_ERROR', requestId: 'req-2' }, 'request ID: req-2'],
      [{ code: 'SOME_NEW_ERROR', message: 'unexpected detail' }, 'unexpected detail'],
      [{ code: 'SOME_NEW_ERROR' }, 'Failed to submit the batch job.'],
    ]
    for (const [error, expected] of cases) {
      showError.mockClear()
      mocks.submit.mockRejectedValueOnce(error)
      fireEvent.click(within(dialog).getByRole('button', { name: 'Submit job' }))
      await waitFor(() => expect(showError).toHaveBeenCalledWith(expect.stringContaining(expected)))
    }
    expect(mocks.submit).toHaveBeenCalledTimes(cases.length)
  }, 30_000)
})

describe('BatchImageGuideView modal cancellation, detail retry, prompt hover and preview cache', () => {
  it('cancels creation without submitting and clears the draft before reopening', async () => {
    const { dialog } = await openCreate()
    const name = dialog.querySelector('input[placeholder="Defaults to the current time if left empty"]') as HTMLInputElement
    const prompt = dialog.querySelector('textarea[placeholder="Paste a prompt, then add it to the list below"]') as HTMLTextAreaElement
    fireEvent.change(name, { target: { value: 'discard me' } })
    fireEvent.change(prompt, { target: { value: 'discard prompt' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(mocks.submit).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Create batch job' }))
    const reopened = await screen.findByRole('dialog')
    expect(reopened.querySelector('input[placeholder="Defaults to the current time if left empty"]')).toHaveValue('')
    expect(reopened.querySelector('textarea[placeholder="Paste a prompt, then add it to the list below"]')).toHaveValue('')
  }, 15_000)

  it('forbids mutations in admin support read-only mode while keeping download available', async () => {
    const seed = await renderUser(<div />)
    seed.unmount()
    adminSupportContext.value = { userId: 2, actorId: 1 } as never
    mocks.jobs.mockResolvedValue({ data: [
      job('job-a', { task_name: 'Job done', status: 'completed', success_count: 2, fail_count: 0, item_count: 2, actual_cost: 0.2 }),
      job('job-b', { task_name: 'Job running', status: 'running', success_count: 0, fail_count: 0, item_count: 2, actual_cost: null }),
    ], has_more: false })
    mocks.getJob.mockImplementation(async (_key: string, id: string) => id === 'job-b'
      ? job('job-b', { task_name: 'Job running', status: 'running', success_count: 0, fail_count: 0, item_count: 2, actual_cost: null })
      : job('job-a', { task_name: 'Job done', status: 'completed', success_count: 2, fail_count: 0, item_count: 2, actual_cost: 0.2 }))
    const view = render(<BatchImageGuideView canSubmit />)
    await screen.findByText('Job done')
    const create = screen.getByRole('button', { name: 'Create batch job' })
    expect(create).toBeDisabled()
    fireEvent.click(create)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    const doneRow = screen.getByText('Job done').closest('tr') as HTMLElement
    fireEvent.click(doneRow.querySelector('input[type="checkbox"]') as HTMLInputElement)
    const remove = await screen.findByRole('button', { name: 'Delete records' })
    expect(remove).toBeDisabled()
    fireEvent.click(remove)
    expect(mocks.remove).not.toHaveBeenCalled()

    const runningRow = screen.getByText('Job running').closest('tr') as HTMLElement
    fireEvent.click(within(runningRow).getByTitle('View details'))
    const detail = await screen.findByRole('dialog')
    await within(detail).findByText('Generating')
    const cancel = within(detail).getByRole('button', { name: 'Cancel job' })
    expect(cancel).toBeDisabled()
    fireEvent.click(cancel)
    expect(mocks.cancel).not.toHaveBeenCalled()
    fireEvent.click(within(detail).getByRole('button', { name: 'Close modal' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    const currentDoneRow = screen.getByText('Job done').closest('tr') as HTMLElement
    fireEvent.click(within(currentDoneRow).getByTitle('Download ZIP'))
    await waitFor(() => expect(mocks.download).toHaveBeenCalledWith('sk-gemini', 'job-a'))
    expect(mocks.saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'job-a.zip')
    view.unmount()
  }, 15_000)

  it('ignores a stale model response after the user selects another API key', async () => {
    mocks.keys.mockResolvedValue({ items: [eligibleKey, eligibleKey2], total: 2 })
    const first = deferred<{ object: string; data: Array<{ id: string }> }>()
    const second = deferred<{ object: string; data: Array<{ id: string }> }>()
    mocks.models.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    await renderUser(<BatchImageGuideView canSubmit />)
    await waitFor(() => expect(mocks.models).toHaveBeenCalledWith('sk-gemini'))
    fireEvent.click(screen.getByRole('button', { name: 'Create batch job' }))
    const dialog = await screen.findByRole('dialog')
    const combos = within(dialog).getAllByRole('combobox')
    fireEvent.click(combos[0]!)
    fireEvent.click(await screen.findByRole('option', { name: 'Second Key · Gemini' }))
    await waitFor(() => expect(mocks.models).toHaveBeenCalledWith('sk-gemini-2'))
    await act(async () => second.resolve({ object: 'list', data: [{ id: 'new-model' }] }))
    await waitFor(() => expect(within(dialog).getAllByRole('combobox')[1].querySelector('.select-value')?.textContent).toBe('new-model'))
    await act(async () => first.resolve({ object: 'list', data: [{ id: 'old-model' }] }))
    await waitFor(() => expect(within(dialog).getAllByRole('combobox')[1].querySelector('.select-value')?.textContent).toBe('new-model'))
    fireEvent.click(within(dialog).getAllByRole('combobox')[1]!)
    expect(screen.queryByRole('option', { name: 'old-model' })).not.toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'new-model' })).toBeInTheDocument()
    expect(showError).not.toHaveBeenCalled()
  }, 15_000)

  it('closes the create modal and retries failed items from the detail dialog', async () => {
    mocks.jobs.mockResolvedValue({ data: [job('job-a', { status: 'completed', success_count: 1, fail_count: 1 })], has_more: false })
    mocks.getJob.mockResolvedValue(job('job-a', { status: 'completed', success_count: 1, fail_count: 1 }))
    mocks.items.mockResolvedValue({ data: [{ batch_id: 'job-a', custom_id: 'bad', status: 'failed', prompt_preview: 'retry prompt', image_count: 0 }], has_more: false })
    mocks.submit.mockResolvedValueOnce(job('retry-job', { status: 'queued', parent_batch_id: 'job-a', success_count: 0, fail_count: 0 }))
    await renderUser(<BatchImageGuideView canSubmit />)
    await screen.findByText('Job job-a')
    fireEvent.click(screen.getByRole('button', { name: 'Create batch job' }))
    const createDialog = await screen.findByRole('dialog')
    fireEvent.click(within(createDialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    fireEvent.click(screen.getByTitle('View details'))
    const detail = await screen.findByRole('dialog')
    await within(detail).findByText('bad')
    fireEvent.click(within(detail).getByRole('button', { name: 'Retry failed items' }))
    await waitFor(() => expect(mocks.submit).toHaveBeenCalledWith('sk-gemini', expect.objectContaining({ parent_batch_id: 'job-a', items: [{ custom_id: expect.stringMatching(/^bad_retry_/), prompt: 'retry prompt' }] }), expect.any(String)))
  })

  it('opens and closes the prompt popover on delayed hover', async () => {
    mocks.jobs.mockResolvedValue({ data: [job('job-a', { status: 'completed', success_count: 1, fail_count: 0 })], has_more: false })
    mocks.items.mockResolvedValue({ data: [{ batch_id: 'job-a', custom_id: 'ok', status: 'succeeded', prompt_preview: 'hover prompt', image_count: 1 }], has_more: false })
    await renderUser(<BatchImageGuideView canSubmit />)
    await screen.findByText('Job job-a')
    fireEvent.click(screen.getByTitle('View details'))
    const dialog = await screen.findByRole('dialog')
    const prompt = await within(dialog).findByText('hover prompt')
    vi.useFakeTimers()
    fireEvent.pointerEnter(prompt)
    expect(screen.queryByText('Full prompt')).not.toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(530) })
    expect(screen.getByText('Full prompt')).toBeInTheDocument()
    fireEvent.mouseLeave(document.querySelector('.batch-prompt-popover') as HTMLElement)
    act(() => { vi.advanceTimersByTime(200) })
    expect(screen.queryByText('Full prompt')).not.toBeInTheDocument()
    vi.useRealTimers()
  })

  it('caches compressed previews through IndexedDB and hydrates cached previews', async () => {
    const records = new Map<string, unknown>()
    const store = {
      put(record: { key: string }) { records.set(record.key, record); const req: any = {}; setTimeout(() => req.onsuccess?.({}), 0); return req },
      get(key: string) { const req: any = {}; setTimeout(() => { req.result = records.get(key); req.onsuccess?.({}) }, 0); return req },
      getAll() { const req: any = {}; setTimeout(() => { req.result = [...records.values()]; req.onsuccess?.({}) }, 0); return req },
      delete(key: string) { records.delete(key); const req: any = {}; setTimeout(() => req.onsuccess?.({}), 0); return req },
    }
    const db = { objectStoreNames: { contains: () => false }, createObjectStore: () => ({ createIndex: () => undefined }), transaction: () => ({ objectStore: () => store }) }
    Object.defineProperty(window, 'indexedDB', { configurable: true, value: { open: () => { const req: any = { result: db }; setTimeout(() => { req.onupgradeneeded?.({}); req.onsuccess?.({}) }, 0); return req } } })
    Object.defineProperty(window, 'createImageBitmap', { configurable: true, value: vi.fn().mockResolvedValue({ width: 120, height: 80, close: vi.fn() }) })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as never)
    Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', { configurable: true, value: vi.fn((callback: (blob: Blob) => void) => callback(new Blob(['thumb'], { type: 'image/webp' }))) })
    mocks.jobs.mockResolvedValue({ data: [job('job-a', { success_count: 1, fail_count: 0 })], has_more: false })
    mocks.items.mockResolvedValue({ data: [{ batch_id: 'job-a', custom_id: 'ok', status: 'succeeded', prompt_preview: 'good', image_count: 1 }], has_more: false })
    await renderUser(<BatchImageGuideView canSubmit />)
    await screen.findByText('Job job-a')
    fireEvent.click(screen.getByTitle('View details'))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('ok')
    fireEvent.click(within(dialog).getByTitle('Load compressed preview'))
    await waitFor(() => expect(mocks.itemContent).toHaveBeenCalled())
    await waitFor(() => expect(records.size).toBe(1))
    expect(within(dialog).getByTitle('Zoom compressed preview ok')).toBeInTheDocument()
  })

  it('hydrates fresh cache entries, deletes expired ones, trims old records and falls back when bitmap decoding fails', async () => {
    const OriginalImage = window.Image
    let imageShouldError = false
    class MockImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      naturalWidth = 120
      naturalHeight = 80
      width = 120
      height = 80
      set src(_value: string) { setTimeout(() => { if (imageShouldError) this.onerror?.(); else this.onload?.() }, 0) }
    }
    Object.defineProperty(window, 'Image', { configurable: true, value: MockImage })
    Reflect.deleteProperty(window, 'createImageBitmap')
    const now = Date.now()
    const records = new Map<string, { key: string; blob: Blob; size: number; createdAt: number; lastAccessedAt: number }>()
    const cachedBlob = new Blob(['cached'], { type: 'image/webp' })
    records.set('job-a:ok:0', { key: 'job-a:ok:0', blob: cachedBlob, size: cachedBlob.size, createdAt: now, lastAccessedAt: now - 1000 })
    records.set('job-a:stale:0', { key: 'job-a:stale:0', blob: cachedBlob, size: cachedBlob.size, createdAt: now - 4 * 86400000, lastAccessedAt: now - 4 * 86400000 })
    for (let i = 0; i < 122; i += 1) records.set(`bulk:${i}:0`, { key: `bulk:${i}:0`, blob: cachedBlob, size: 1, createdAt: now, lastAccessedAt: i })
    const store = {
      put(record: { key: string }) { records.set(record.key, record as never); const req: Record<string, unknown> = {}; setTimeout(() => (req.onsuccess as (() => void) | undefined)?.(), 0); return req },
      get(key: string) { const req: { result?: unknown; onsuccess?: () => void } = {}; setTimeout(() => { req.result = records.get(key); req.onsuccess?.() }, 0); return req },
      getAll() { const req: { result?: unknown[]; onsuccess?: () => void } = {}; setTimeout(() => { req.result = [...records.values()]; req.onsuccess?.() }, 0); return req },
      delete(key: string) { records.delete(key); const req: Record<string, unknown> = {}; setTimeout(() => (req.onsuccess as (() => void) | undefined)?.(), 0); return req },
    }
    const db = { objectStoreNames: { contains: () => false }, createObjectStore: () => ({ createIndex: () => undefined }), transaction: () => ({ objectStore: () => store }) }
    Object.defineProperty(window, 'indexedDB', { configurable: true, value: { open: () => { const req: Record<string, unknown> = { result: db }; setTimeout(() => { (req.onupgradeneeded as (() => void) | undefined)?.(); (req.onsuccess as (() => void) | undefined)?.() }, 0); return req } } })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as never)
    Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', { configurable: true, value: vi.fn((callback: (blob: Blob) => void) => callback(new Blob(['thumb'], { type: 'image/webp' }))) })
    mocks.jobs.mockResolvedValue({ data: [job('job-a', { success_count: 3, fail_count: 0 })], has_more: false })
    mocks.items.mockResolvedValue({ data: [
      { batch_id: 'job-a', custom_id: 'ok', status: 'succeeded', prompt_preview: 'cached prompt', image_count: 1 },
      { batch_id: 'job-a', custom_id: 'stale', status: 'succeeded', prompt_preview: 'stale prompt', image_count: 1 },
      { batch_id: 'job-a', custom_id: 'fallback', status: 'succeeded', prompt_preview: 'fallback prompt', image_count: 1 },
      { batch_id: 'job-a', custom_id: 'errored', status: 'succeeded', prompt_preview: 'errored prompt', image_count: 1 },
    ], has_more: false })
    await renderUser(<BatchImageGuideView canSubmit />)
    await screen.findByText('Job job-a')
    fireEvent.click(screen.getByTitle('View details'))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('ok')
    expect(await within(dialog).findByTitle('Zoom compressed preview ok')).toBeInTheDocument()
    await waitFor(() => expect(records.get('job-a:ok:0')?.lastAccessedAt).toBeGreaterThan(now - 1000))
    await waitFor(() => expect(records.has('job-a:stale:0')).toBe(false))
    await waitFor(() => expect(records.size).toBeLessThanOrEqual(120))
    expect(mocks.itemContent).not.toHaveBeenCalled()

    const loadRow = (customId: string) => {
      const row = within(dialog).getByText(customId).closest('tr')!
      fireEvent.click(within(row).getByTitle('Load compressed preview'))
    }
    loadRow('fallback')
    await waitFor(() => expect(mocks.itemContent).toHaveBeenCalledWith('sk-gemini', 'job-a', 'fallback', 0))
    expect(await within(dialog).findByTitle('Zoom compressed preview fallback')).toBeInTheDocument()
    await waitFor(() => expect(records.has('job-a:fallback:0')).toBe(true))

    imageShouldError = true
    loadRow('errored')
    await waitFor(() => expect(mocks.itemContent).toHaveBeenCalledWith('sk-gemini', 'job-a', 'errored', 0))
    expect(await within(dialog).findByTitle('Zoom compressed preview errored')).toBeInTheDocument()
    Object.defineProperty(window, 'Image', { configurable: true, value: OriginalImage })
  })

  it('reloads models when switching API key, supports keyboard focus popovers and retries missing prompts', async () => {
    mocks.keys.mockResolvedValue({ items: [eligibleKey, eligibleKey2], total: 2 })
    mocks.models.mockImplementation(async (key: string) => ({ object: 'list', data: key === 'sk-gemini-2' ? [{ id: 'model-b' }, { id: 'model-b' }] : [{ id: 'model-a' }] }))
    await renderUser(<BatchImageGuideView canSubmit />)
    await waitFor(() => expect(mocks.models).toHaveBeenCalledWith('sk-gemini'))
    fireEvent.click(screen.getByRole('button', { name: 'Create batch job' }))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('model-a')
    const combos = within(dialog).getAllByRole('combobox')
    fireEvent.click(combos[0]!)
    fireEvent.click(await screen.findByRole('option', { name: 'Second Key · Gemini' }))
    await waitFor(() => expect(mocks.models).toHaveBeenCalledWith('sk-gemini-2'))
    expect(await within(dialog).findByText('model-b')).toBeInTheDocument()
    fireEvent.click(within(dialog).getAllByRole('combobox')[1]!)
    fireEvent.click(await screen.findByRole('option', { name: 'model-b' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    mocks.jobs.mockResolvedValue({ data: [job('job-a', { status: 'failed', success_count: 0, fail_count: 1 })], has_more: false })
    mocks.items.mockResolvedValue({ data: [
      { batch_id: 'job-a', custom_id: 'bad', status: 'failed', prompt_preview: '', image_count: 0 },
      { batch_id: 'job-a', custom_id: 'good', status: 'succeeded', prompt_preview: 'focus prompt', image_count: 0 },
    ], has_more: false })
    renderUser(<BatchImageGuideView canSubmit />)
    await screen.findAllByText('Job job-a')
    const views = screen.getAllByTitle('View details')
    fireEvent.click(views.at(-1)!)
    const detail = (await screen.findAllByRole('dialog')).at(-1)!
    await within(detail).findByText('bad')
    const row = within(detail).getByText('focus prompt').closest('tr')!
    const prompt = within(row).getByText('focus prompt')
    vi.useFakeTimers()
    fireEvent.mouseEnter(prompt)
    act(() => { vi.advanceTimersByTime(530) })
    expect(screen.getByText('Full prompt')).toBeInTheDocument()
    fireEvent.focus(prompt)
    fireEvent.blur(prompt)
    act(() => { vi.advanceTimersByTime(200) })
    expect(screen.queryByText('Full prompt')).not.toBeInTheDocument()
    vi.useRealTimers()
    fireEvent.click(within(detail).getByRole('button', { name: 'Retry failed items' }))
    await waitFor(() => expect(showError).toHaveBeenCalledWith(expect.stringContaining('does not have saved prompts')))
  })
})
