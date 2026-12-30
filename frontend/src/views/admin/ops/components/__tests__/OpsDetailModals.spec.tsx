import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OpsErrorDetailModal from '../OpsErrorDetailModal'
import OpsErrorDetailsModal from '../OpsErrorDetailsModal'
import OpsRequestDetailsModal from '../OpsRequestDetailsModal'
import { deferred } from '@/features/user/__tests__/helpers'

const api = vi.hoisted(() => ({
  getRequestErrorDetail: vi.fn(), getUpstreamErrorDetail: vi.fn(), listRequestErrorUpstreamErrors: vi.fn(),
  listRequestErrors: vi.fn(), listUpstreamErrors: vi.fn(), listRequestDetails: vi.fn(),
}))
const notices = vi.hoisted(() => ({ showError: vi.fn(), showWarning: vi.fn() }))
const clipboard = vi.hoisted(() => ({ copy: vi.fn(), names: vi.fn() }))
vi.mock('@/api/admin/ops', () => ({ default: api, opsAPI: api }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: typeof notices) => unknown) => selector(notices), { getState: () => notices }) }))
vi.mock('@/lib/compatServices', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/compatServices')>()),
  useClipboard: () => ({ copyToClipboard: clipboard.copy }),
  useMediaQuery: () => false,
}))
vi.mock('@/hooks/useClipboard', () => ({ useClipboard: () => ({ copied: false, copyToClipboard: clipboard.copy }) }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }))
vi.mock('@/views/admin/ops/utils/accountNameMap', () => ({ getAccountNameMap: clipboard.names }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const detail = {
  id: 12, created_at: '2026-12-17T10:00:00Z', phase: 'request', error_owner: 'platform', severity: 'error',
  status_code: 502, platform: 'openai', model: 'fallback', requested_model: 'public-model', upstream_model: 'gpt-5',
  request_id: 'req-12', client_request_id: 'client-12', user_email: 'user@example.test', group_name: 'Standard',
  inbound_endpoint: '/v1/responses', upstream_endpoint: 'https://upstream.example/v1/responses', request_type: 2,
  error_body: '{"error":{"message":"client rejected request"}}', upstream_error_message: 'client rejected request',
  upstream_error_detail: '{"error":{"message":"upstream rejected request"}}',
  upstream_errors: JSON.stringify([{ id: 21, status_code: 529, account_id: 9, account_name: 'Account A', request_id: 'up-21', error_body: '{"retry":false}', reported_headers: { 'User-Agent': 'trusted-agent', Originator: 'test-originator' } }]),
  routing_diagnostics: { selection_decision: true, candidate_pool: 'openai', selection_reason: 'highest score' },
  is_business_limited: false,
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  api.getRequestErrorDetail.mockResolvedValue(detail)
  api.getUpstreamErrorDetail.mockResolvedValue(detail)
  api.listRequestErrorUpstreamErrors.mockResolvedValue({ items: JSON.parse(detail.upstream_errors), total: 1 })
  api.listRequestDetails.mockResolvedValue({ items: [], total: 0 })
  api.listRequestErrors.mockResolvedValue({ items: [], total: 0 })
  api.listUpstreamErrors.mockResolvedValue({ items: [], total: 0 })
  clipboard.copy.mockResolvedValue(true)
  clipboard.names.mockResolvedValue(new Map([[9, 'Account A']]))
})

// Requirements: diagnostics expose the selected error only; correlated reads are request-only;
// stale responses cannot replace a newer selection; invalid custom time falls back to a supported range.
function requestModal(overrides: Partial<ComponentProps<typeof OpsRequestDetailsModal>> = {}) {
  const props = { modelValue: false, timeRange: '1h', preset: { title: 'Requests' }, onUpdateModelValue: vi.fn(), onOpenErrorDetail: vi.fn(), ...overrides }
  const view = render(<OpsRequestDetailsModal {...props} />)
  return { view, open: () => view.rerender(<OpsRequestDetailsModal {...props} modelValue />) }
}

function errorListModal(overrides: Partial<ComponentProps<typeof OpsErrorDetailsModal>> = {}) {
  const props = { show: false, timeRange: '1h', errorType: 'request' as const, onUpdateShow: vi.fn(), ...overrides }
  const view = render(<OpsErrorDetailsModal {...props} />)
  return { view, open: () => view.rerender(<OpsErrorDetailsModal {...props} show />) }
}

describe('OpsErrorDetailModal diagnostics', () => {
  it('shows the root cause, unique payloads, reported headers and correlated upstream preview', async () => {
    render(<OpsErrorDetailModal show errorId={12} errorType="request" backToList onUpdateShow={vi.fn()} onBack={vi.fn()} />)
    expect((await screen.findAllByText('client rejected request')).length).toBeGreaterThan(0)
    expect(screen.getByText('public-model')).toBeInTheDocument()
    expect(screen.getByText('gpt-5')).toBeInTheDocument()
    expect(screen.getByTestId('candidate-pool')).toHaveTextContent('openai')
    expect(screen.getByTestId('selection-reason')).toHaveTextContent('highest score')
    expect(screen.getAllByText('client rejected request').length).toBeGreaterThan(0)
    expect(screen.getByTestId('error-detail-reported-headers')).toHaveTextContent('trusted-agent')
    fireEvent.click(screen.getAllByRole('button', { name: 'admin.ops.errorDetail.reportedHeaders.copy' })[0]!)
    expect(clipboard.copy).toHaveBeenCalledWith('Originator: test-originator', 'admin.ops.errorDetail.reportedHeaders.copied')
    fireEvent.click(screen.getByRole('button', { name: 'admin.ops.errorDetail.responsePreview.expand' }))
    expect(screen.getByText(/"retry": false/)).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('error-detail-back-to-list'))
    expect(api.listRequestErrorUpstreamErrors).toHaveBeenCalledWith(12, { page: 1, page_size: 100, view: 'all' }, { include_detail: true })
  })

  it('loads upstream errors without the request-only correlation read', async () => {
    render(<OpsErrorDetailModal show errorId={12} errorType="upstream" onUpdateShow={vi.fn()} onBack={vi.fn()} />)
    expect(await screen.findByText('req-12')).toBeInTheDocument()
    expect(api.getUpstreamErrorDetail).toHaveBeenCalledWith(12)
    expect(api.getRequestErrorDetail).not.toHaveBeenCalled()
    expect(api.listRequestErrorUpstreamErrors).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'admin.ops.errorDetail.responsePreview.expand' })).not.toBeInTheDocument()
  })

  it('ignores an old detail response after the selected error changes', async () => {
    const pending = deferred<typeof detail>()
    api.getRequestErrorDetail.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ ...detail, id: 13, request_id: 'new-request' })
    const view = render(<OpsErrorDetailModal show errorId={12} errorType="request" onUpdateShow={vi.fn()} onBack={vi.fn()} />)
    await waitFor(() => expect(api.getRequestErrorDetail).toHaveBeenCalledWith(12))
    view.rerender(<OpsErrorDetailModal show errorId={13} errorType="request" onUpdateShow={vi.fn()} onBack={vi.fn()} />)
    expect(await screen.findByText('new-request')).toBeInTheDocument()
    await act(async () => pending.resolve(detail))
    expect(screen.queryByText('req-12')).not.toBeInTheDocument()
    expect(screen.getByText('new-request')).toBeInTheDocument()
  })

  it('keeps a closed dialog empty and does not fetch without a valid selection', () => {
    render(<OpsErrorDetailModal show={false} errorId={12} errorType="request" onUpdateShow={vi.fn()} onBack={vi.fn()} />)
    expect(screen.queryByText('req-12')).not.toBeInTheDocument()
    expect(api.getRequestErrorDetail).not.toHaveBeenCalled()
  })
})

describe('OpsRequestDetailsModal reads and actions', () => {
  it('renders TTFT latency, resolves account names, copies the id and opens an error', async () => {
    api.listRequestDetails.mockResolvedValue({ items: [{ kind: 'error', created_at: '2026-12-17T10:00:00Z', request_id: 'req-detail', platform: 'openai', model: 'gpt-5', account_id: 9, first_token_ms: 321, duration_ms: 999, status_code: 502, error_id: 44 }], total: 1 })
    const open = vi.fn()
    const modal = requestModal({ timeRange: '1h', platform: ' openai ', groupId: 3, preset: { title: 'Slow requests', sort: 'ttft_desc', kind: 'error', min_duration_ms: 0, max_duration_ms: 5000 }, onOpenErrorDetail: open })
    modal.open()
    expect(await screen.findByText(/321 ms/)).toBeInTheDocument()
    expect(screen.getByTitle('Account A')).toHaveTextContent('Account A')
    expect(api.listRequestDetails).toHaveBeenCalledWith(expect.objectContaining({ platform: 'openai', group_id: 3, kind: 'error', sort: 'ttft_desc', min_duration_ms: 0, max_duration_ms: 5000, page: 1, page_size: 10 }))
    fireEvent.click(screen.getByRole('button', { name: 'admin.ops.requestDetails.copy' }))
    expect(clipboard.copy).toHaveBeenCalledWith('req-detail', 'admin.ops.requestDetails.requestIdCopied')
    fireEvent.click(screen.getByRole('button', { name: 'admin.ops.requestDetails.viewError' }))
    expect(open).toHaveBeenCalledWith(44)
  })

  it('reports clipboard and load failures without exposing another row or opening an error', async () => {
    clipboard.copy.mockResolvedValue(false)
    api.listRequestDetails.mockResolvedValue({ items: [{ kind: 'success', created_at: '2026-12-17T10:00:00Z', request_id: 'req-ok', account_id: 7, first_token_ms: null, duration_ms: null }], total: 1 })
    const modal = requestModal({ timeRange: '5m', preset: { title: 'Requests', sort: 'duration_desc' } })
    modal.open()
    fireEvent.click(await screen.findByRole('button', { name: 'admin.ops.requestDetails.copy' }))
    await waitFor(() => expect(notices.showWarning).toHaveBeenCalledWith('admin.ops.requestDetails.copyFailed'))
    expect(screen.getByTitle('#7')).toHaveTextContent('#7')
    expect(screen.queryByRole('button', { name: 'admin.ops.requestDetails.viewError' })).not.toBeInTheDocument()
    api.listRequestDetails.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByRole('button', { name: 'common.refresh' }))
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('offline'))
    expect(screen.getByText('admin.ops.requestDetails.empty')).toBeInTheDocument()
  })

  it('does not apply a late response or account-name response after closing', async () => {
    const pending = deferred<{ items: [] ; total: number }>()
    const names = deferred<Map<number, string>>()
    api.listRequestDetails.mockReturnValueOnce(pending.promise)
    clipboard.names.mockReturnValueOnce(names.promise)
    const { view, open } = requestModal()
    open()
    await waitFor(() => expect(api.listRequestDetails).toHaveBeenCalled())
    view.rerender(<OpsRequestDetailsModal modelValue={false} timeRange="1h" preset={{ title: 'Requests' }} onUpdateModelValue={vi.fn()} onOpenErrorDetail={vi.fn()} />)
    await act(async () => pending.resolve({ items: [], total: 0 }))
    expect(screen.queryByText('admin.ops.requestDetails.empty')).not.toBeInTheDocument()
    expect(clipboard.names).not.toHaveBeenCalled()
  })

  it('keeps total duration for duration details', async () => {
    api.listRequestDetails.mockResolvedValue({
      items: [
        { kind: 'success', created_at: '2026-12-17T10:00:00Z', account_id: 101, duration_ms: 12000, first_token_ms: 800 },
        { kind: 'success', created_at: '2026-12-17T10:00:01Z', account_id: 102, duration_ms: 9000, first_token_ms: 0 },
      ],
      total: 2,
    })
    const modal = requestModal({ preset: { title: 'Duration details', sort: 'duration_desc' } })
    modal.open()
    expect(await screen.findByText('admin.ops.requestDetails.table.duration: 12000 ms')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.requestDetails.table.duration: 9000 ms')).toBeInTheDocument()
    expect(screen.queryByText(/800 ms/)).not.toBeInTheDocument()
    expect(api.listRequestDetails).toHaveBeenCalledWith(expect.objectContaining({ sort: 'duration_desc' }))
  })

  it('refreshes renamed and deleted account labels when reopening', async () => {
    api.listRequestDetails.mockResolvedValue({
      items: [
        { kind: 'success', created_at: '2026-12-17T10:00:00Z', account_id: 101, duration_ms: 100, first_token_ms: 10 },
        { kind: 'success', created_at: '2026-12-17T10:00:01Z', account_id: 102, duration_ms: 100, first_token_ms: 10 },
      ],
      total: 2,
    })
    clipboard.names.mockResolvedValueOnce(new Map([[101, 'acc-alpha'], [102, 'acc-beta']])).mockResolvedValueOnce(new Map([[101, 'renamed']]))
    const props = { timeRange: '1h', preset: { title: 'Requests', sort: 'ttft_desc' as const }, onUpdateModelValue: vi.fn(), onOpenErrorDetail: vi.fn() }
    const view = render(<OpsRequestDetailsModal {...props} modelValue={false} />)
    view.rerender(<OpsRequestDetailsModal {...props} modelValue />)
    expect(await screen.findByTitle('acc-alpha')).toBeInTheDocument()
    expect(screen.getByTitle('acc-beta')).toBeInTheDocument()
    view.rerender(<OpsRequestDetailsModal {...props} modelValue={false} />)
    await act(async () => { await Promise.resolve() })
    view.rerender(<OpsRequestDetailsModal {...props} modelValue />)
    expect(await screen.findByTitle('renamed')).toBeInTheDocument()
    expect(screen.getByTitle('#102')).toBeInTheDocument()
    expect(screen.queryByTitle('acc-alpha')).not.toBeInTheDocument()
    expect(screen.queryByTitle('acc-beta')).not.toBeInTheDocument()
  })
})

describe('OpsErrorDetailsModal filtering and request boundaries', () => {
  it('normalizes filters, falls back from incomplete custom time and resets pagination', async () => {
    api.listRequestErrors.mockResolvedValue({ items: [], total: 0 })
    errorListModal({ timeRange: 'custom', customStartTime: '2026-12-17T00:00:00Z', platform: ' openai ', groupId: 4 }).open()
    await waitFor(() => expect(api.listRequestErrors).toHaveBeenCalled())
    expect(api.listRequestErrors).toHaveBeenLastCalledWith(expect.objectContaining({ time_range: '1h', platform: 'openai', group_id: 4, view: 'errors', sort_by: 'created_at', sort_order: 'desc' }))
    const params = api.listRequestErrors.mock.lastCall![0]
    expect(params).not.toHaveProperty('start_time')
    fireEvent.change(screen.getByPlaceholderText('admin.ops.errorDetails.searchPlaceholder'), { target: { value: '  timeout  ' } })
    await waitFor(() => expect(api.listRequestErrors).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'timeout', page: 1 })))
  })

  it('uses the upstream endpoint and renders its title without calling request errors', async () => {
    errorListModal({ errorType: 'upstream' }).open()
    await waitFor(() => expect(api.listUpstreamErrors).toHaveBeenCalledWith(expect.objectContaining({ phase: 'upstream', view: 'errors' })))
    expect(screen.getByRole('dialog', { name: 'admin.ops.errorDetails.upstreamErrors' })).toBeInTheDocument()
    expect(api.listRequestErrors).not.toHaveBeenCalled()
  })

  it('clears stale rows and total after a failed refresh without emitting detail navigation', async () => {
    api.listRequestErrors.mockResolvedValueOnce({ items: [{ id: 1 }], total: 1 }).mockRejectedValueOnce(new Error('offline'))
    errorListModal().open()
    await waitFor(() => expect(api.listRequestErrors).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: 'common.reset' }))
    await waitFor(() => expect(api.listRequestErrors).toHaveBeenCalledTimes(2))
    expect(screen.getByText(/admin.ops.errorDetails.total/)).toHaveTextContent('0')
    expect(screen.queryByText('admin.ops.errorLog.view')).not.toBeInTheDocument()
  })
})
