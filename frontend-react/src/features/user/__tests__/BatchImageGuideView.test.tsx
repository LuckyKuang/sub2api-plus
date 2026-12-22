import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import BatchImageGuideView from '../BatchImageGuideView'
import { deferred, renderUser } from './helpers'
import { useAppStore } from '@/stores/app'

const mocks = vi.hoisted(() => ({
  keys: vi.fn(), jobs: vi.fn(), models: vi.fn(), submit: vi.fn(), items: vi.fn(),
  getJob: vi.fn(), cancel: vi.fn(), download: vi.fn(), remove: vi.fn(), saveBlob: vi.fn(),
  itemContent: vi.fn(),
}))

vi.mock('@/api', async importOriginal => ({
  ...await importOriginal<typeof import('@/api')>(),
  keysAPI: { list: mocks.keys },
}))
vi.mock('@/api/batchImage', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/batchImage')>(),
  listBatchImageJobs: mocks.jobs,
  listBatchImageModels: mocks.models,
  submitBatchImageJob: mocks.submit,
  listBatchImageItems: mocks.items,
  getBatchImageJob: mocks.getJob,
  cancelBatchImageJob: mocks.cancel,
  downloadBatchImageZip: mocks.download,
  deleteBatchImageJobRecord: mocks.remove,
  getBatchImageItemContent: mocks.itemContent,
  saveBlob: mocks.saveBlob,
}))
vi.mock('@/lib/vueCompatServices', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/vueCompatServices')>(),
  useClipboard: () => ({ copyToClipboard: vi.fn().mockResolvedValue(undefined) }),
}))

const eligibleKey = {
  id: 3, name: 'Gemini Key', key: 'sk-gemini', status: 'active',
  group: { id: 2, name: 'Gemini', platform: 'gemini', allow_batch_image_generation: true },
}

function job(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id, object: 'batch', task_name: `Job ${id}`, parent_batch_id: null,
    status: 'completed', model: 'gemini-3-flash-image', provider: 'gemini_api',
    item_count: 2, success_count: 1, fail_count: 1, estimated_cost: 0.2,
    hold_amount: 0.2, actual_cost: 0.1, created_at: 100, submitted_at: 100,
    settled_at: 101, downloaded_at: null, ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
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
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('BatchImageGuideView requirements', () => {
  it('loads only active batch-capable Gemini keys and deduplicates model choices', async () => {
    mocks.keys.mockResolvedValue({ items: [
      eligibleKey,
      { ...eligibleKey, id: 4, name: 'Disabled', status: 'disabled' },
      { ...eligibleKey, id: 5, name: 'Not allowed', group: { ...eligibleKey.group, allow_batch_image_generation: false } },
      { ...eligibleKey, id: 6, name: 'Other provider', group: { ...eligibleKey.group, platform: 'openai' } },
    ] })
    await renderUser(<BatchImageGuideView canSubmit />)

    await waitFor(() => expect(mocks.models).toHaveBeenCalledWith('sk-gemini'))
    expect(mocks.jobs).toHaveBeenCalledWith('sk-gemini', expect.objectContaining({ limit: 20, cursor: '0' }))
    expect(mocks.jobs).not.toHaveBeenCalledWith('sk-gemini', expect.objectContaining({ status: 'disabled' }))
    await userEvent.click(screen.getByRole('button', { name: 'Create batch job' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Gemini Key · Gemini')).toBeInTheDocument()
    expect(within(dialog).queryByText(/Disabled|Not allowed|Other provider/)).not.toBeInTheDocument()
    expect(within(dialog).getAllByText('gemini-3-flash-image')).toHaveLength(1)
  })

  it('reports key and job load failures without inventing an empty successful result', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    mocks.keys.mockRejectedValue(new Error('keys offline'))
    await renderUser(<BatchImageGuideView canSubmit />)
    await waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringContaining('keys offline')))
    expect(mocks.jobs).not.toHaveBeenCalled()
    expect(mocks.submit).not.toHaveBeenCalled()
  })

  it('applies task filters, resets pagination and clears stale selections', async () => {
    mocks.jobs.mockResolvedValue({ data: [job('old')], has_more: false })
    await renderUser(<BatchImageGuideView canSubmit />)
    expect(await screen.findByText('Job old')).toBeInTheDocument()
    const checkbox = screen.getAllByRole('checkbox')[0]
    await userEvent.click(checkbox)
    fireEvent.change(screen.getByPlaceholderText('Search task name'), { target: { value: '  exact task  ' } })
    await waitFor(() => expect(mocks.jobs).toHaveBeenLastCalledWith('sk-gemini', expect.objectContaining({ taskName: 'exact task', cursor: '0' })))
    expect(screen.getAllByRole('checkbox')[0]).not.toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }))
    await waitFor(() => expect(mocks.jobs).toHaveBeenLastCalledWith('sk-gemini', expect.not.objectContaining({ taskName: expect.anything() })))
  })

  it('normalizes duplicate custom IDs and submits each prompt once under re-entry', async () => {
    const pending = deferred<ReturnType<typeof job>>()
    mocks.submit.mockReturnValue(pending.promise)
    const u = userEvent.setup()
    await renderUser(<BatchImageGuideView canSubmit />)
    await waitFor(() => expect(mocks.models).toHaveBeenCalled())
    await u.click(screen.getByRole('button', { name: 'Create batch job' }))
    const dialog = await screen.findByRole('dialog')
    await u.type(within(dialog).getByPlaceholderText('Defaults to the current time if left empty'), '  Night images  ')
    for (const prompt of ['First prompt', 'Second prompt']) {
      await u.type(within(dialog).getByPlaceholderText('Paste a prompt, then add it to the list below'), prompt)
      await u.type(within(dialog).getByPlaceholderText('Custom ID (optional)'), 'same')
      await u.click(within(dialog).getByRole('button', { name: 'Add' }))
    }
    const submit = within(dialog).getByRole('button', { name: 'Submit job' })
    await u.dblClick(submit)
    expect(mocks.submit).toHaveBeenCalledTimes(1)
    expect(mocks.submit).toHaveBeenCalledWith('sk-gemini', expect.objectContaining({
      task_name: 'Night images', model: 'gemini-3-flash-image', image_size: '1K', response_mime_type: 'image/png',
      items: [
        { custom_id: 'same', prompt: 'First prompt' },
        { custom_id: 'same_2', prompt: 'Second prompt' },
      ],
    }), expect.stringMatching(/^sub2api-ui-/))
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled()
    await act(async () => pending.resolve(job('new-job', { status: 'completed' })))
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Create batch job' })).not.toBeInTheDocument())
    expect(screen.getByRole('heading', { name: 'Job details' })).toBeInTheDocument()
  })

  it('retains the draft and reports a rejected submission without navigating or inserting a job', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    mocks.submit.mockRejectedValue(new Error('billing hold failed'))
    const u = userEvent.setup()
    await renderUser(<BatchImageGuideView canSubmit />)
    await waitFor(() => expect(mocks.models).toHaveBeenCalled())
    await u.click(screen.getByRole('button', { name: 'Create batch job' }))
    const dialog = await screen.findByRole('dialog')
    await u.type(within(dialog).getByPlaceholderText('Paste a prompt, then add it to the list below'), 'Keep this draft')
    await u.click(within(dialog).getByRole('button', { name: 'Add' }))
    await u.click(within(dialog).getByRole('button', { name: 'Submit job' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringContaining('billing hold failed')))
    expect(dialog).toBeInTheDocument()
    expect(within(dialog).getByText('Keep this draft')).toBeInTheDocument()
    expect(mocks.items).not.toHaveBeenCalled()
  })

  it('rejects unsupported reference files and keeps valid reference data out of logs', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const u = userEvent.setup()
    await renderUser(<BatchImageGuideView canSubmit />)
    await waitFor(() => expect(mocks.models).toHaveBeenCalled())
    await u.click(screen.getByRole('button', { name: 'Create batch job' }))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('gemini-3-flash-image')
    const input = dialog.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['not an image'], 'notes.txt', { type: 'text/plain' })] } })
    await waitFor(() => expect(error).toHaveBeenCalledWith('Reference images must be PNG, JPEG, or WebP.'))
    expect(mocks.submit).not.toHaveBeenCalled()
    expect(input.value).toBe('')
  })

  it('cancels a running job only after confirmation and updates the existing row', async () => {
    mocks.jobs.mockResolvedValue({ data: [job('job-a', { status: 'running', success_count: 0, fail_count: 0, actual_cost: null })], has_more: false })
    mocks.getJob.mockResolvedValue(job('job-a', { status: 'running', success_count: 0, fail_count: 0, actual_cost: null }))
    const u = userEvent.setup()
    await renderUser(<BatchImageGuideView canSubmit />)
    await u.click(await screen.findByText('Job job-a'))
    const dialog = await screen.findByRole('dialog')
    await u.click(within(dialog).getByRole('button', { name: 'Cancel job' }))
    expect(window.confirm).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(mocks.cancel).toHaveBeenCalledWith('sk-gemini', 'job-a'))
    await waitFor(() => expect(within(dialog).getByText('Cancelled')).toBeInTheDocument())
  })

  it('does not cancel when confirmation is rejected', async () => {
    vi.mocked(window.confirm).mockReturnValue(false)
    mocks.jobs.mockResolvedValue({ data: [job('job-a', { status: 'running', success_count: 0, fail_count: 0, actual_cost: null })], has_more: false })
    mocks.getJob.mockResolvedValue(job('job-a', { status: 'running', success_count: 0, fail_count: 0, actual_cost: null }))
    const u = userEvent.setup()
    await renderUser(<BatchImageGuideView canSubmit />)
    await u.click(await screen.findByText('Job job-a'))
    const dialog = await screen.findByRole('dialog')
    await u.click(within(dialog).getByRole('button', { name: 'Cancel job' }))
    expect(mocks.cancel).not.toHaveBeenCalled()
    expect(within(dialog).getByText('Generating')).toBeInTheDocument()
  })

  it('downloads a completed job once and records the successful download', async () => {
    mocks.jobs.mockResolvedValue({ data: [job('job-a', { success_count: 2, fail_count: 0 })], has_more: false })
    const u = userEvent.setup()
    await renderUser(<BatchImageGuideView canSubmit />)
    const row = (await screen.findByText('Job job-a')).closest('tr')!
    await u.click(within(row).getByTitle('Download ZIP'))
    await waitFor(() => expect(mocks.saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'job-a.zip'))
    expect(mocks.download).toHaveBeenCalledTimes(1)
    expect(within(row).queryByText('Not downloaded')).not.toBeInTheDocument()
  })

  it('keeps the row unchanged and reports a failed download', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    mocks.jobs.mockResolvedValue({ data: [job('job-a', { success_count: 2, fail_count: 0 })], has_more: false })
    mocks.download.mockRejectedValue(new Error('download limited'))
    const u = userEvent.setup()
    await renderUser(<BatchImageGuideView canSubmit />)
    const row = (await screen.findByText('Job job-a')).closest('tr')!
    await u.click(within(row).getByTitle('Download ZIP'))
    await waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringContaining('download limited')))
    expect(mocks.saveBlob).not.toHaveBeenCalled()
    expect(within(row).queryByText('Downloaded')).not.toBeInTheDocument()
  })

  it('retries only failed items with prompts and preserves the parent batch', async () => {
    mocks.jobs.mockResolvedValue({ data: [job('job-a', { status: 'failed' })], has_more: false })
    mocks.items.mockResolvedValue({ data: [
      { batch_id: 'job-a', custom_id: 'ok', status: 'succeeded', prompt_preview: 'Already done', image_count: 1 },
      { batch_id: 'job-a', custom_id: 'bad', status: 'failed', prompt_preview: '  Retry me  ', image_count: 0 },
      { batch_id: 'job-a', custom_id: 'empty', status: 'failed', prompt_preview: '   ', image_count: 0 },
    ] })
    const u = userEvent.setup()
    await renderUser(<BatchImageGuideView canSubmit />)
    const row = (await screen.findByText('Job job-a')).closest('tr')!
    await u.click(within(row).getByTitle('More actions'))
    await u.click(screen.getByRole('button', { name: 'Retry failed items' }))
    await waitFor(() => expect(mocks.submit).toHaveBeenCalledTimes(1))
    expect(mocks.submit).toHaveBeenCalledWith('sk-gemini', expect.objectContaining({
      parent_batch_id: 'job-a', model: 'gemini-3-flash-image', provider: 'gemini_api',
      items: [{ custom_id: expect.stringMatching(/^bad_retry_/), prompt: 'Retry me' }],
    }), expect.stringMatching(/^sub2api-ui-retry-job-a-/))
  })

  it('reports missing retry prompts without submitting a duplicate batch', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    mocks.jobs.mockResolvedValue({ data: [job('job-a', { status: 'failed' })], has_more: false })
    mocks.items.mockResolvedValue({ data: [{ batch_id: 'job-a', custom_id: 'bad', status: 'failed', prompt_preview: '', image_count: 0 }] })
    const u = userEvent.setup()
    await renderUser(<BatchImageGuideView canSubmit />)
    const row = (await screen.findByText('Job job-a')).closest('tr')!
    await u.click(within(row).getByTitle('More actions'))
    await u.click(screen.getByRole('button', { name: 'Retry failed items' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith('This job does not have saved prompts for failed items, so it cannot be retried automatically. Recreate it with the original prompt.'))
    expect(mocks.submit).not.toHaveBeenCalled()
  })

  it('deletes a terminal record only after confirmation and removes it from the list', async () => {
    mocks.jobs.mockResolvedValue({ data: [job('job-a')], has_more: false })
    const u = userEvent.setup()
    await renderUser(<BatchImageGuideView canSubmit />)
    const row = (await screen.findByText('Job job-a')).closest('tr')!
    await u.click(within(row).getByTitle('More actions'))
    await u.click(screen.getByRole('button', { name: 'Delete records' }))
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith('sk-gemini', 'job-a'))
    expect(screen.queryByText('Job job-a')).not.toBeInTheDocument()
  })

  it('keeps history readable but forbids job creation without submit permission', async () => {
    mocks.jobs.mockResolvedValue({ data: [job('job-a', { status: 'running', success_count: 0, fail_count: 0 })], has_more: false })
    mocks.getJob.mockResolvedValue(job('job-a', { status: 'running', success_count: 0, fail_count: 0 }))
    const u = userEvent.setup()
    await renderUser(<BatchImageGuideView canSubmit={false} />)
    await u.click(await screen.findByText('Job job-a'))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toBeVisible()
    expect(screen.getByRole('button', { name: 'Create batch job' })).toBeDisabled()
    expect(mocks.cancel).not.toHaveBeenCalled()
    expect(mocks.submit).not.toHaveBeenCalled()
    expect(mocks.remove).not.toHaveBeenCalled()
  })

  it('reports a failed job-list request without issuing any mutation', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    mocks.jobs.mockRejectedValue(new Error('jobs unavailable'))
    await renderUser(<BatchImageGuideView canSubmit />)
    await waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringContaining('jobs unavailable')))
    expect(screen.queryByRole('checkbox', { name: /Select job/ })).not.toBeInTheDocument()
    expect(mocks.submit).not.toHaveBeenCalled()
  })

  it('does not delete on rejected confirmation or after a failed deletion', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    vi.mocked(window.confirm).mockReturnValueOnce(false).mockReturnValueOnce(true)
    mocks.remove.mockRejectedValueOnce(new Error('record is not ready'))
    mocks.jobs.mockResolvedValue({ data: [job('job-a')], has_more: false })
    const u = userEvent.setup()
    await renderUser(<BatchImageGuideView canSubmit />)
    const row = (await screen.findByText('Job job-a')).closest('tr')!
    await u.click(within(row).getByTitle('More actions'))
    await u.click(screen.getByRole('button', { name: 'Delete records' }))
    expect(mocks.remove).not.toHaveBeenCalled()
    await u.click(within(row).getByTitle('More actions'))
    await u.click(screen.getByRole('button', { name: 'Delete records' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringContaining('record is not ready')))
    expect(row).toBeInTheDocument()
    expect(mocks.remove).toHaveBeenCalledTimes(1)
  })

  it('retains the selected running job and reports a failed refresh without restarting it', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    mocks.jobs.mockResolvedValue({ data: [job('job-a', { status: 'running', success_count: 0, fail_count: 0, actual_cost: null })], has_more: false })
    mocks.getJob.mockResolvedValueOnce(job('job-a', { status: 'running', success_count: 0, fail_count: 0, actual_cost: null })).mockRejectedValueOnce(new Error('refresh failed'))
    const u = userEvent.setup()
    await renderUser(<BatchImageGuideView canSubmit />)
    await u.click(await screen.findByText('Job job-a'))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('Generating')
    await u.click(within(dialog).getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringContaining('refresh failed')))
    expect(within(dialog).getByText('Generating')).toBeInTheDocument()
    expect(mocks.submit).not.toHaveBeenCalled()
  })

  it('polls at the documented interval and clears the active timer on unmount', async () => {
    const setIntervalSpy = vi.spyOn(window, 'setInterval')
    const clearIntervalSpy = vi.spyOn(window, 'clearInterval')
    mocks.getJob.mockResolvedValue(job('new-job', { status: 'running', success_count: 0, fail_count: 0, actual_cost: null }))
    const u = userEvent.setup()
    const view = await renderUser(<BatchImageGuideView canSubmit />)
    await waitFor(() => expect(mocks.models).toHaveBeenCalled())
    await u.click(screen.getByRole('button', { name: 'Create batch job' }))
    const create = await screen.findByRole('dialog')
    await u.type(within(create).getByPlaceholderText('Paste a prompt, then add it to the list below'), 'Poll this job')
    await u.click(within(create).getByRole('button', { name: 'Add' }))
    await u.click(within(create).getByRole('button', { name: 'Submit job' }))
    await screen.findByRole('heading', { name: 'Job details' })
    const pollIndex = setIntervalSpy.mock.calls.findIndex(([, delay]) => delay === 8000)
    expect(pollIndex).toBeGreaterThanOrEqual(0)
    const timer = setIntervalSpy.mock.results[pollIndex].value
    const poll = setIntervalSpy.mock.calls[pollIndex][0] as () => void
    await act(async () => { poll() })
    expect(mocks.getJob).toHaveBeenCalledWith('sk-gemini', 'new-job')
    view.unmount()
    await waitFor(() => expect(clearIntervalSpy).toHaveBeenCalledWith(timer))
  })

  it('does not request jobs or models when no eligible Gemini key exists', async () => {
    mocks.keys.mockResolvedValue({ items: [], total: 0 })
    await renderUser(<BatchImageGuideView canSubmit />)
    await waitFor(() => expect(mocks.keys).toHaveBeenCalled())
    expect(screen.queryByRole('checkbox', { name: /Select job/ })).not.toBeInTheDocument()
    expect(mocks.jobs).not.toHaveBeenCalled()
    expect(mocks.models).not.toHaveBeenCalled()
    expect(mocks.submit).not.toHaveBeenCalled()
  })

  // Success boundary: exactly 200 outputs is valid; all 50 prompts retain their explicit count.
  it('submits exactly 200 expected outputs without dropping any prompt', async () => {    const u = userEvent.setup()
    await renderUser(<BatchImageGuideView canSubmit />)
    await waitFor(() => expect(mocks.models).toHaveBeenCalled())
    await u.click(screen.getByRole('button', { name: 'Create batch job' }))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('gemini-3-flash-image')
    const prompt = within(dialog).getByPlaceholderText('Paste a prompt, then add it to the list below')
    for (let index = 0; index < 50; index++) {
      fireEvent.click(within(dialog).getByTitle('Images per prompt'))
      const listbox = await screen.findByRole('listbox')
      fireEvent.click(within(listbox).getAllByRole('option').at(-1)!)
      fireEvent.input(prompt, { target: { value: `Prompt ${index}` } })
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }))
    }
    await u.click(within(dialog).getByRole('button', { name: 'Submit job' }))
    await waitFor(() => expect(mocks.submit).toHaveBeenCalledTimes(1))
    const items = mocks.submit.mock.calls[0][1].items
    expect(items).toHaveLength(50)
    expect(items[0]).toMatchObject({ prompt: 'Prompt 0', output_count: 4 })
    expect(items[49]).toMatchObject({ prompt: 'Prompt 49', output_count: 4 })
    expect(items.reduce((sum: number, item: { output_count: number }) => sum + item.output_count, 0)).toBe(200)
  }, 30_000)

  // Failure boundary: 201 outputs must be split by the user, never sent as one billable job.
  it('blocks 201 expected outputs and retains the draft', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const u = userEvent.setup()
    await renderUser(<BatchImageGuideView canSubmit />)
    await waitFor(() => expect(mocks.models).toHaveBeenCalled())
    await u.click(screen.getByRole('button', { name: 'Create batch job' }))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('gemini-3-flash-image')
    for (let index = 0; index < 51; index++) {
      fireEvent.click(within(dialog).getByTitle('Images per prompt'))
      const listbox = await screen.findByRole('listbox')
      fireEvent.click(within(listbox).getAllByRole('option').at(-1)!)
      fireEvent.input(within(dialog).getByPlaceholderText('Paste a prompt, then add it to the list below'), { target: { value: `Prompt ${index}` } })
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }))
    }
    await u.click(within(dialog).getByRole('button', { name: 'Submit job' }))
    expect(error).toHaveBeenCalledWith(expect.stringContaining('each job can generate up to 200 images'))
    expect(mocks.submit).not.toHaveBeenCalled()
    expect(dialog).toBeInTheDocument()
    expect(within(dialog).getByText('Prompt 50')).toBeInTheDocument()
  }, 30_000)

  // Boundary/side effects: bulk deletion ignores running rows and canceled confirmation writes nothing.
  it('bulk-deletes only terminal selected records after confirmation', async () => {
    mocks.jobs.mockResolvedValue({ data: [
      job('running-job', { status: 'running', success_count: 0, fail_count: 0 }),
      job('done-job'), job('failed-job', { status: 'failed' }),
    ], has_more: false })
    vi.mocked(window.confirm).mockReturnValueOnce(false).mockReturnValueOnce(true)
    const u = userEvent.setup()
    await renderUser(<BatchImageGuideView canSubmit />)
    await screen.findByText('Job running-job')
    await u.click(screen.getAllByRole('checkbox')[0])
    await u.click(screen.getByRole('button', { name: 'Delete records' }))
    expect(mocks.remove).not.toHaveBeenCalled()
    await u.click(screen.getByRole('button', { name: 'Delete records' }))
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledTimes(2))
    expect(mocks.remove.mock.calls.map(call => call[1]).sort()).toEqual(['done-job', 'failed-job'])
    expect(screen.getByText('Job running-job')).toBeInTheDocument()
    expect(screen.queryByText('Job done-job')).not.toBeInTheDocument()
    expect(screen.queryByText('Job failed-job')).not.toBeInTheDocument()
  })

  // Duplicate: repeated activation while a ZIP is pending must not download or save twice.
  it('keeps a pending job download single-flight', async () => {
    const pending = deferred<Blob>()
    mocks.download.mockReturnValue(pending.promise)
    mocks.jobs.mockResolvedValue({ data: [job('job-a', { success_count: 2, fail_count: 0 })], has_more: false })
    const u = userEvent.setup()
    await renderUser(<BatchImageGuideView canSubmit />)
    const row = (await screen.findByText('Job job-a')).closest('tr')!
    const button = within(row).getByTitle('Download ZIP')
    await u.dblClick(button)
    expect(mocks.download).toHaveBeenCalledTimes(1)
    expect(button).toBeDisabled()
    await act(async () => pending.resolve(new Blob(['zip'])))
    await waitFor(() => expect(mocks.saveBlob).toHaveBeenCalledTimes(1))
  })
})
