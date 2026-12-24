import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UsageCleanupDialog from '../UsageCleanupDialog'
import type { AdminUsageQueryParams } from '@/api/admin/usage'

const mocks = vi.hoisted(() => ({
  listCleanupTasks: vi.fn(), createCleanupTask: vi.fn(), cancelCleanupTask: vi.fn(),
  showError: vi.fn(), showSuccess: vi.fn(), usageFilters: vi.fn(),
}))
vi.mock('@/api/admin/usage', () => ({ adminUsageAPI: { listCleanupTasks: mocks.listCleanupTasks, createCleanupTask: mocks.createCleanupTask, cancelCleanupTask: mocks.cancelCleanupTask } }))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError: mocks.showError, showSuccess: mocks.showSuccess }) }))
vi.mock('@/components/admin/usage/UsageFilters', () => ({ UsageFilters: (props: { modelOptions?: string[] }) => {
  mocks.usageFilters(props)
  return <div data-testid="cleanup-filter-options">{props.modelOptions?.join(',')}</div>
} }))
vi.mock('@/components/common/DateRangePicker', () => ({ DateRangePicker: () => null }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string; page?: number }) => options?.defaultValue ?? key }),
}))

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const page = (number: number, items?: unknown[]) => ({
  items: items ?? [{ id: number, status: 'succeeded', deleted_rows: number, filters: {} }],
  total: 15, page: number, page_size: 5,
})
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
async function openDialog(filters: AdminUsageQueryParams = {}, modelOptions: string[] = []) {
  mocks.listCleanupTasks.mockResolvedValueOnce(page(1))
  const view = render(<UsageCleanupDialog show={false} filters={filters} modelOptions={modelOptions} startDate="2026-09-01" endDate="2026-09-02" onClose={vi.fn()} />)
  view.rerender(<UsageCleanupDialog show filters={filters} modelOptions={modelOptions} startDate="2026-09-01" endDate="2026-09-02" onClose={vi.fn()} />)
  await waitFor(() => expect(mocks.listCleanupTasks).toHaveBeenCalledWith({ page: 1, page_size: 5 }))
  return view
}
const pageButton = (number: number) => screen.getAllByRole('button', { name: `Go to page ${number}` })[0]!

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.restoreAllMocks() })

describe('UsageCleanupDialog parity', () => {
  it.each(['success', 'failure'] as const)('ignores an older page request that completes with %s', async outcome => {
    await openDialog()
    const pending = deferred<ReturnType<typeof page>>()
    mocks.listCleanupTasks.mockReturnValueOnce(pending.promise)
    await click(pageButton(2))
    await waitFor(() => expect(mocks.listCleanupTasks).toHaveBeenLastCalledWith({ page: 2, page_size: 5 }))
    mocks.listCleanupTasks.mockResolvedValueOnce(page(3))
    await click(pageButton(3))
    await waitFor(() => expect(mocks.listCleanupTasks).toHaveBeenLastCalledWith({ page: 3, page_size: 5 }))
    if (outcome === 'success') await act(async () => { pending.resolve(page(2)) })
    else await act(async () => { pending.reject(new Error('old failure')) })
    await act(async () => {})
    expect(screen.getAllByRole('button', { name: 'Go to page 3' })[0]).toHaveAttribute('aria-current', 'page')
    expect(document.body.textContent).toContain('#3')
    expect(mocks.showError).not.toHaveBeenCalled()
  })

  it('passes cleanup mode and retains the selected model alongside discovered options', async () => {
    await openDialog({ model: 'selected-model' }, ['other-model'])
    expect(mocks.usageFilters).toHaveBeenLastCalledWith(expect.objectContaining({
      mode: 'cleanup', modelOptions: ['selected-model', 'other-model'],
    }))
    expect(screen.getByTestId('cleanup-filter-options')).toHaveTextContent('selected-model,other-model')
    expect(screen.getByText(/usage\.model: selected-model/)).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'admin.usage.cleanup.submit' }))
    await click(within(screen.getByRole('dialog', { name: 'admin.usage.cleanup.confirmTitle' })).getByRole('button', { name: 'admin.usage.cleanup.confirmSubmit' }))
    await waitFor(() => expect(mocks.createCleanupTask).toHaveBeenCalledWith(expect.objectContaining({ model: 'selected-model' })))
  })

  it.each<[AdminUsageQueryParams, Partial<AdminUsageQueryParams>]>([
    [{}, {}],
    [{ request_type: 'sync', stream: true, billing_type: 0 }, { request_type: 'sync', stream: false, billing_type: 0 }],
    [{ request_type: 'stream', stream: false, billing_type: 1 }, { request_type: 'stream', stream: true, billing_type: 1 }],
    [{ request_type: 'cyber', stream: true }, { request_type: 'cyber' }],
    [{ stream: false }, { request_type: 'sync', stream: false }],
    [{ stream: true }, { request_type: 'stream', stream: true }],
  ])('previews and submits effective request and billing filters %j', async (filters, expected) => {
    await openDialog(filters)
    await click(screen.getByRole('button', { name: 'admin.usage.cleanup.submit' }))
    const confirm = screen.getByRole('dialog', { name: 'admin.usage.cleanup.confirmTitle' })
    await click(within(confirm).getByRole('button', { name: 'admin.usage.cleanup.confirmSubmit' }))
    await waitFor(() => expect(mocks.createCleanupTask).toHaveBeenCalledWith(expect.objectContaining(expected)))
  })

  it.each([
    { startDate: '', endDate: '2026-09-02' },
    { startDate: '2026-09-01', endDate: '' },
  ])('does not create a task when a date is missing: %j', async dates => {
    mocks.listCleanupTasks.mockResolvedValueOnce(page(1))
    const view = render(<UsageCleanupDialog show={false} filters={{}} startDate={dates.startDate} endDate={dates.endDate} onClose={vi.fn()} />)
    view.rerender(<UsageCleanupDialog show filters={{}} startDate={dates.startDate} endDate={dates.endDate} onClose={vi.fn()} />)
    await waitFor(() => expect(mocks.listCleanupTasks).toHaveBeenCalled())
    expect(screen.getByText('admin.usage.cleanup.missingRange')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'admin.usage.cleanup.submit' }))
    const confirm = screen.getByRole('dialog', { name: 'admin.usage.cleanup.confirmTitle' })
    expect(within(confirm).getByText('admin.usage.cleanup.missingRange')).toBeInTheDocument()
    await click(within(confirm).getByRole('button', { name: 'admin.usage.cleanup.confirmSubmit' }))
    expect(mocks.createCleanupTask).not.toHaveBeenCalled()
    expect(mocks.showError).toHaveBeenCalledWith('admin.usage.cleanup.missingRange')
  })

  it('does not dispatch when the dialog or confirmation is cancelled', async () => {
    const onClose = vi.fn()
    mocks.listCleanupTasks.mockResolvedValueOnce(page(1))
    const view = render(<UsageCleanupDialog show={false} filters={{ user_id: 11 }} startDate="2026-09-01" endDate="2026-09-02" onClose={onClose} />)
    view.rerender(<UsageCleanupDialog show filters={{ user_id: 11 }} startDate="2026-09-01" endDate="2026-09-02" onClose={onClose} />)
    await waitFor(() => expect(mocks.listCleanupTasks).toHaveBeenCalled())
    await click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(mocks.createCleanupTask).not.toHaveBeenCalled()
    await click(screen.getByRole('button', { name: 'admin.usage.cleanup.submit' }))
    const confirm = screen.getByRole('dialog', { name: 'admin.usage.cleanup.confirmTitle' })
    await click(within(confirm).getByRole('button', { name: /Cancel/ }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(mocks.createCleanupTask).not.toHaveBeenCalled()
  })

  it('shows the cleanup scope in both dialogs and gives request_type precedence over legacy stream', async () => {
    await openDialog({ request_type: 'sync', stream: true, user_id: 7, api_key_id: 8, account_id: 9, group_id: 10, billing_type: 0 })
    expect(screen.getByText(/usage\.type: usage\.sync/)).toHaveTextContent('admin.usage.userFilter #7')
    expect(screen.getByText(/usage\.type: usage\.sync/)).toHaveTextContent('admin.usage.billingType: admin.usage.billingTypeBalance')
    await click(screen.getByRole('button', { name: 'admin.usage.cleanup.submit' }))
    const confirm = screen.getByRole('dialog', { name: 'admin.usage.cleanup.confirmTitle' })
    expect(within(confirm).getByText(/usage\.type: usage\.sync/)).toBeInTheDocument()
    await click(within(confirm).getByRole('button', { name: 'admin.usage.cleanup.confirmSubmit' }))
    await waitFor(() => expect(mocks.createCleanupTask).toHaveBeenCalledWith({
      start_date: '2026-09-01', end_date: '2026-09-02', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      user_id: 7, api_key_id: 8, account_id: 9, group_id: 10, request_type: 'sync', stream: false, billing_type: 0,
    }))
  })

  it('normalizes a legacy stream-only snapshot into the cleanup request type', async () => {
    await openDialog({ stream: true })
    await click(screen.getByRole('button', { name: 'admin.usage.cleanup.submit' }))
    await click(within(screen.getByRole('dialog', { name: 'admin.usage.cleanup.confirmTitle' })).getByRole('button', { name: 'admin.usage.cleanup.confirmSubmit' }))
    await waitFor(() => expect(mocks.createCleanupTask).toHaveBeenCalledWith(expect.objectContaining({ request_type: 'stream', stream: true })))
  })

  it('reports task load failures and handles an empty task list', async () => {
    mocks.listCleanupTasks.mockRejectedValueOnce(new Error('load failed'))
    const view = render(<UsageCleanupDialog show={false} filters={{}} startDate="2026-09-01" endDate="2026-09-02" onClose={vi.fn()} />)
    view.rerender(<UsageCleanupDialog show filters={{}} startDate="2026-09-01" endDate="2026-09-02" onClose={vi.fn()} />)
    await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith('admin.usage.cleanup.loadFailed'))
    expect(screen.getByText('admin.usage.cleanup.noTasks')).toBeInTheDocument()

    mocks.listCleanupTasks.mockResolvedValueOnce(page(1, []))
    await click(screen.getByRole('button', { name: 'common.refresh' }))
    await waitFor(() => expect(screen.getByText('admin.usage.cleanup.noTasks')).toBeInTheDocument())
  })
})
