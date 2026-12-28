import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OpsErrorDetailModal from '../OpsErrorDetailModal'

const api = vi.hoisted(() => ({
  getRequestErrorDetail: vi.fn(), getUpstreamErrorDetail: vi.fn(), listRequestErrorUpstreamErrors: vi.fn(),
}))
const notices = vi.hoisted(() => ({ showError: vi.fn(), showWarning: vi.fn() }))
const clipboard = vi.hoisted(() => ({ copy: vi.fn() }))
vi.mock('@/api/admin/ops', () => ({ default: api, opsAPI: api }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: typeof notices) => unknown) => selector(notices), { getState: () => notices }) }))
vi.mock('@/lib/vueCompatServices', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/vueCompatServices')>()),
  useClipboard: () => ({ copyToClipboard: clipboard.copy }),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const base = {
  id: 20, created_at: '2026-12-17T10:00:00Z', phase: 'request', error_owner: 'platform', severity: 'error',
  status_code: 429, platform: 'openai', model: 'fallback-model', requested_model: '', upstream_model: '',
  request_id: '', client_request_id: 'client-20', user_email: '', user_id: 77, group_name: '',
  group_id: 3, inbound_endpoint: '/v1/responses', upstream_endpoint: 'https://upstream.example/v1/responses',
  request_type: 3, error_body: 'not json', upstream_error_message: '', upstream_error_detail: '{}',
  upstream_errors: 'null', routing_diagnostics: { selection_decision: false, candidate_pool: null, selection_reason: '' },
  is_business_limited: false, api_key_prefix: 'sk-abc', async_task_id: 'task-9',
}
const requestDetail = (overrides: Record<string, unknown> = {}) => ({ ...base, ...overrides })

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  api.getRequestErrorDetail.mockResolvedValue(requestDetail())
  api.getUpstreamErrorDetail.mockResolvedValue(requestDetail({ phase: 'upstream', error_owner: 'provider', account_name: '', account_id: 9 }))
  api.listRequestErrorUpstreamErrors.mockResolvedValue({ items: [], total: 0 })
  clipboard.copy.mockResolvedValue(true)
})

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }

describe('OpsErrorDetailModal coverage', () => {
  it('renders fallback fields, non-JSON payloads, upstream badges and closes with update:show', async () => {
    const onUpdateShow = vi.fn()
    render(<OpsErrorDetailModal show errorId={20} errorType="request" onUpdateShow={onUpdateShow} onBack={vi.fn()} />)
    expect(await screen.findByText('client-20')).toBeInTheDocument()
    expect(screen.getByText('task-9')).toBeInTheDocument()
    expect(screen.getAllByText('77').length).toBeGreaterThan(0)
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.getByText('sk-abc')).toBeInTheDocument()
    expect(screen.getByText('fallback-model')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.errorDetail.requestTypeWs')).toBeInTheDocument()
    expect(screen.getAllByText('not json').length).toBeGreaterThan(0)
    expect(screen.getByText('admin.ops.errorDetail.payloads.client')).toBeInTheDocument()
    expect(screen.getByText('common.noData')).toBeInTheDocument()
    expect(screen.getByText(/"selection_decision": false/)).toBeInTheDocument()
    const purpleBadge = screen.getByText('429')
    expect(purpleBadge.className).toContain('purple')
    expect(screen.getAllByText('—').length).toBeGreaterThan(0)
    await click(screen.getByRole('button', { name: 'Close modal' }))
    expect(onUpdateShow).toHaveBeenCalledWith(false)
  })

  it('maps request types and status severities for success, stream, server errors and 4xx', async () => {
    const cases: Array<[number, number, string, string]> = [
      [1, 500, 'admin.ops.errorDetail.requestTypeSync', 'red'],
      [2, 400, 'admin.ops.errorDetail.requestTypeStream', 'amber'],
      [99, 200, 'admin.ops.errorDetail.requestTypeUnknown', 'border'],
    ]
    for (const [requestType, statusCode, label, className] of cases) {
      api.getRequestErrorDetail.mockResolvedValueOnce(requestDetail({ request_type: requestType, status_code: statusCode, upstream_status_code: 503 }))
      const view = render(<OpsErrorDetailModal show errorId={20} errorType="request" onUpdateShow={vi.fn()} onBack={vi.fn()} />)
      expect(await screen.findByText(label)).toBeInTheDocument()
      expect(screen.getByText(String(statusCode)).className).toContain(className)
      expect(screen.getByText('503').className).toContain('red')
      view.unmount()
    }
  })

  it('shows upstream account fallback, deduplicates payloads and unknown routing diagnostics', async () => {
    const shared = 'shared failure body'
    api.getUpstreamErrorDetail.mockResolvedValueOnce(requestDetail({
      phase: 'upstream', error_owner: 'provider', account_name: '', account_id: 9,
      error_body: shared, upstream_error_message: shared, upstream_error_detail: '',
      upstream_errors: JSON.stringify([{ account_id: 0, reported_headers: { 'X-A': 'value' } }]),
      routing_diagnostics: { selection_decision: true, candidate_pool: null, selection_reason: '' },
    }))
    render(<OpsErrorDetailModal show errorId={20} errorType="upstream" onUpdateShow={vi.fn()} onBack={vi.fn()} />)
    expect(await screen.findByText('9')).toBeInTheDocument()
    expect(screen.getAllByText(shared).length).toBeGreaterThan(0)
    expect(screen.queryByText('admin.ops.errorDetail.payloads.upstream_message')).not.toBeInTheDocument()
    expect(screen.getByTestId('candidate-pool')).toHaveTextContent('admin.ops.errorDetail.unknownDiagnostic')
    expect(screen.getByTestId('selection-reason')).toHaveTextContent('admin.ops.errorDetail.unknownDiagnostic')
    expect(screen.getByTestId('error-detail-reported-headers')).toHaveTextContent('X-A')
    expect(within(screen.getByTestId('error-detail-reported-headers')).queryByText('admin.ops.errorDetail.account')).not.toBeInTheDocument()
  })

  it('toggles correlated upstream previews, disables previews without a payload and shows the empty list', async () => {
    api.listRequestErrorUpstreamErrors.mockResolvedValueOnce({ items: [
      { id: 31, type: 'retry', status_code: 529, request_id: 'up-31', error_body: '{"retry":false}' },
      { id: 32, status_code: 500, client_request_id: 'client-32', message: 'upstream failed', error_body: '  ' },
    ], total: 2 })
    const first = render(<OpsErrorDetailModal show errorId={20} errorType="request" onUpdateShow={vi.fn()} onBack={vi.fn()} />)
    expect(await screen.findByText('up-31')).toBeInTheDocument()
    expect(screen.getAllByText(/upstreamEvent\.status/).length).toBeGreaterThan(0)
    expect(screen.getByText('upstream failed')).toBeInTheDocument()
    const expandButtons = screen.getAllByRole('button', { name: /responsePreview\.expand/ })
    expect(expandButtons).toHaveLength(2)
    expect(expandButtons[1]).toBeDisabled()
    expect(expandButtons[1]).toHaveAttribute('title', 'common.noData')
    await click(expandButtons[0]!)
    expect(await screen.findByText(/"retry": false/)).toBeInTheDocument()
    await click(screen.getByRole('button', { name: /responsePreview\.collapse/ }))
    expect(screen.queryByText(/"retry": false/)).not.toBeInTheDocument()
    expect(screen.getByTitle('common.noData')).toBeInTheDocument()
    first.unmount()

    api.listRequestErrorUpstreamErrors.mockResolvedValueOnce({ items: [], total: 0 })
    render(<OpsErrorDetailModal show errorId={20} errorType="request" onUpdateShow={vi.fn()} onBack={vi.fn()} />)
    await waitFor(() => expect(api.listRequestErrorUpstreamErrors).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('admin.ops.errorDetails.upstreamErrors')).toBeInTheDocument()
    expect(await screen.findByText('common.noData')).toBeInTheDocument()
  })

  it('shows generic/empty states for missing selections and reports detail load failures', async () => {
    api.getRequestErrorDetail.mockRejectedValueOnce({ response: { data: { detail: '' } } })
    const view = render(<OpsErrorDetailModal show errorId={20} errorType="request" onUpdateShow={vi.fn()} onBack={vi.fn()} />)
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('admin.ops.failedToLoadErrorDetail'))
    expect(await screen.findByText('admin.ops.errorDetail.noErrorSelected')).toBeInTheDocument()
    view.unmount()

    api.listRequestErrorUpstreamErrors.mockRejectedValueOnce(new Error('correlation offline'))
    api.getRequestErrorDetail.mockResolvedValueOnce(requestDetail())
    const second = render(<OpsErrorDetailModal show errorId={20} errorType="request" onUpdateShow={vi.fn()} onBack={vi.fn()} />)
    expect(await screen.findByText('client-20')).toBeInTheDocument()
    await waitFor(() => expect(console.error).toHaveBeenCalled())
    second.unmount()

    render(<OpsErrorDetailModal show errorId={null} errorType="request" onUpdateShow={vi.fn()} onBack={vi.fn()} />)
    expect(screen.getByText('admin.ops.errorDetail.noErrorSelected')).toBeInTheDocument()
    expect(api.getRequestErrorDetail).toHaveBeenCalledTimes(2)
  })

  // Known empty pools render zero; unknown pools stay unknown instead of inventing zero.
  it.each([0, undefined, null])('renders candidate pool %s without inventing zero', async pool => {
    api.getRequestErrorDetail.mockResolvedValueOnce(requestDetail({
      routing_diagnostics: { selection_decision: 'no_available_account', candidate_pool: pool, selection_reason: 'channel_pricing_restricted' },
    }))
    render(<OpsErrorDetailModal show errorId={20} errorType="request" onUpdateShow={vi.fn()} onBack={vi.fn()} />)
    expect(await screen.findByTestId('candidate-pool')).toHaveTextContent(pool === 0 ? '0' : 'admin.ops.errorDetail.unknownDiagnostic')
    expect(screen.getByTestId('selection-reason')).toHaveTextContent('channel_pricing_restricted')
  })
})
