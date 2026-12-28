import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import OpsErrorDetailsModal from '../OpsErrorDetailsModal'

const api = vi.hoisted(() => ({ request: vi.fn(), upstream: vi.fn() }))
vi.mock('@/api/admin/ops', () => ({ default: { listRequestErrors: api.request, listUpstreamErrors: api.upstream }, opsAPI: { listRequestErrors: api.request, listUpstreamErrors: api.upstream } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/views/admin/ops/components/OpsErrorLogTable', () => ({
  default: (props: { rows: unknown[]; total: number; onSort: (key: string, order: 'asc' | 'desc') => void; onUpdatePage: (page: number) => void; onUpdatePageSize: (size: number) => void; onOpenErrorDetail: (id: number) => void }) => (
    <div data-testid="error-table">
      <span data-testid="rows">{props.rows.length}</span>
      <span data-testid="total">{props.total}</span>
      <button data-testid="sort" onClick={() => props.onSort('duration_ms', 'asc')}>sort</button>
      <button data-testid="page" onClick={() => props.onUpdatePage(2)}>page</button>
      <button data-testid="page-size" onClick={() => props.onUpdatePageSize(20)}>size</button>
      <button data-testid="open" onClick={() => props.onOpenErrorDetail(99)}>open</button>
    </div>
  ),
}))

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }

async function mountModal(props: Record<string, unknown> = {}) {
  const base = { show: false, timeRange: '24h', errorType: 'request' as const, onUpdateShow: vi.fn(), ...props }
  const view = render(<OpsErrorDetailsModal {...(base as never)} />)
  view.rerender(<OpsErrorDetailsModal {...(base as never)} show />)
  await waitFor(() => expect(api.request.mock.calls.length + api.upstream.mock.calls.length).toBeGreaterThan(0))
  return { view, base }
}

async function choose(comboIndex: number, optionName: string) {
  await click(screen.getAllByRole('combobox')[comboIndex]!)
  await click(await screen.findByRole('option', { name: optionName }))
}

beforeEach(() => {
  vi.clearAllMocks()
  api.request.mockResolvedValue({ items: [{ id: 1 }], total: 1 })
  api.upstream.mockResolvedValue({ items: [{ id: 2 }], total: 1 })
})
afterEach(() => vi.useRealTimers())

describe('OpsErrorDetailsModal', () => {
  // Success: default filters load request errors and the returned rows/total reach the table.
  it('loads request errors with default filters and passes the results to the table', async () => {
    await mountModal({ platform: ' openai ', groupId: 7 })
    expect(api.request).toHaveBeenCalledWith({
      page: 1, page_size: 10, view: 'errors', sort_by: 'created_at', sort_order: 'desc',
      time_range: '24h', platform: 'openai', group_id: 7,
    })
    expect(api.upstream).not.toHaveBeenCalled()
    expect(screen.getByTestId('rows')).toHaveTextContent('1')
    expect(screen.getByTestId('total')).toHaveTextContent('1')
  })

  // Boundary: explicit custom bounds are used verbatim and time_range=custom is never sent.
  it('uses explicit custom bounds and never sends time_range=custom', async () => {
    api.request.mockResolvedValue({ items: [], total: 0 })
    const first = await mountModal({ timeRange: 'custom', customStartTime: '2026-01-01T00:00:00Z', customEndTime: '2026-01-02T00:00:00Z' })
    expect(api.request).toHaveBeenLastCalledWith(expect.objectContaining({ start_time: '2026-01-01T00:00:00Z', end_time: '2026-01-02T00:00:00Z' }))
    expect(api.request.mock.lastCall![0]).not.toHaveProperty('time_range')
    first.view.unmount()
    api.request.mockClear()
    await mountModal({ timeRange: 'custom', customStartTime: '2026-01-01T00:00:00Z' })
    expect(api.request).toHaveBeenLastCalledWith(expect.objectContaining({ time_range: '1h' }))
  })

  // Filter mapping: status, phase, owner and view map to request params and trim string values.
  it('maps status, phase, owner and view filters and trims numeric/search values', async () => {
    await mountModal()
    api.request.mockClear()
    await choose(0, '429')
    await waitFor(() => expect(api.request).toHaveBeenLastCalledWith(expect.objectContaining({ status_codes: '429' })))
    await choose(1, 'admin.ops.errorDetails.phase.auth')
    await waitFor(() => expect(api.request).toHaveBeenLastCalledWith(expect.objectContaining({ phase: 'auth' })))
    await choose(2, 'admin.ops.errorDetails.owner.client')
    await waitFor(() => expect(api.request).toHaveBeenLastCalledWith(expect.objectContaining({ error_owner: 'client' })))
    await choose(3, 'admin.ops.errorDetails.viewExcluded')
    await waitFor(() => expect(api.request).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'excluded', page: 1 })))
    fireEvent.change(screen.getByPlaceholderText('admin.ops.errorDetails.searchPlaceholder'), { target: { value: '  upstream timeout  ' } })
    await waitFor(() => expect(api.request).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'upstream timeout', page: 1 })), { timeout: 1500 })
  })

  // Other status plus owner/view options map to their dedicated request flags/values.
  it('maps other status and owner/view filters to the request', async () => {
    await mountModal()
    api.request.mockClear()
    await choose(0, 'admin.ops.errorDetails.statusCodeOther')
    await choose(1, 'admin.ops.errorDetails.phase.auth')
    await choose(2, 'admin.ops.errorDetails.owner.client')
    await choose(3, 'admin.ops.errorDetails.viewExcluded')
    await waitFor(() => expect(api.request).toHaveBeenLastCalledWith(expect.objectContaining({
      status_codes_other: '1', phase: 'auth', error_owner: 'client', view: 'excluded', page: 1,
    })))
  })

  // Debounce: rapid search edits issue a single first-page request with the latest trimmed text.
  it('debounces search input before refetching the first page', async () => {
    await mountModal()
    api.request.mockClear()
    vi.useFakeTimers()
    const input = screen.getByPlaceholderText('admin.ops.errorDetails.searchPlaceholder')
    await act(async () => { fireEvent.change(input, { target: { value: '  first  ' } }); await vi.advanceTimersByTimeAsync(200) })
    await act(async () => { fireEvent.change(input, { target: { value: '  second  ' } }); await vi.advanceTimersByTimeAsync(349) })
    expect(api.request).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(1); await Promise.resolve(); await Promise.resolve() })
    expect(api.request).toHaveBeenCalledTimes(1)
    expect(api.request).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'second', page: 1 }))
  })

  // Table events refetch with new sort/page controls while retaining active filters.
  it('refetches on sort and page changes without dropping filters', async () => {
    await mountModal({ platform: 'openai' })
    api.request.mockClear()
    await click(screen.getByTestId('sort'))
    await waitFor(() => expect(api.request).toHaveBeenLastCalledWith(expect.objectContaining({ sort_by: 'duration_ms', sort_order: 'asc', page: 1, platform: 'openai' })))
    await click(screen.getByTestId('page'))
    await waitFor(() => expect(api.request).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, platform: 'openai' })))
    await click(screen.getByTestId('page-size'))
    await waitFor(() => expect(api.request).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, page_size: 20, platform: 'openai' })))
  })

  // Reset restores default filters for the upstream endpoint and dialog close emits the closed state.
  it('resets filters when reset is clicked and emits close from the dialog', async () => {
    const { base } = await mountModal({ errorType: 'upstream' })
    api.upstream.mockClear()
    await click(screen.getByRole('button', { name: 'common.reset' }))
    await waitFor(() => expect(api.upstream).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, phase: 'upstream', view: 'errors' })))
    expect(api.upstream.mock.lastCall![0]).not.toHaveProperty('q')
    expect(api.upstream.mock.lastCall![0]).not.toHaveProperty('status_codes')
    await click(screen.getByRole('button', { name: 'Close modal' }))
    expect(base.onUpdateShow).toHaveBeenCalledWith(false)
  })

  // Resume state opens without resetting or refetching, then reacts to prop changes while open.
  it('does not reset or refetch on open when resuming existing state', async () => {
    const view = render(<OpsErrorDetailsModal show={false} timeRange="24h" errorType="request" resumeState onUpdateShow={vi.fn()} />)
    view.rerender(<OpsErrorDetailsModal show timeRange="24h" errorType="request" resumeState onUpdateShow={vi.fn()} />)
    await act(async () => { await Promise.resolve() })
    expect(api.request).not.toHaveBeenCalled()
    view.rerender(<OpsErrorDetailsModal show timeRange="24h" errorType="request" platform="anthropic" resumeState onUpdateShow={vi.fn()} />)
    await waitFor(() => expect(api.request).toHaveBeenCalledWith(expect.objectContaining({ platform: 'anthropic' })))
  })

  // Row selection forwards the selected error ID to the parent.
  it('forwards row detail selection to the parent', async () => {
    const onOpenErrorDetail = vi.fn()
    await mountModal({ onOpenErrorDetail })
    await click(screen.getByTestId('open'))
    expect(onOpenErrorDetail).toHaveBeenCalledWith(99)
  })
})
