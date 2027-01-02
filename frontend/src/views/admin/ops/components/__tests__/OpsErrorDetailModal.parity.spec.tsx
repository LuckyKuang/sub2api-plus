import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import OpsErrorDetailModal from '../OpsErrorDetailModal'

const api = vi.hoisted(() => ({
  getRequestErrorDetail: vi.fn(),
  getUpstreamErrorDetail: vi.fn(),
  listRequestErrorUpstreamErrors: vi.fn(),
}))
const notices = vi.hoisted(() => ({ showError: vi.fn() }))
const clipboard = vi.hoisted(() => ({ copy: vi.fn() }))
vi.mock('@/api/admin/ops', () => ({ default: api, opsAPI: api }))
vi.mock('@/stores/app', () => {
  const state = { showError: notices.showError }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('@/hooks/useClipboard', () => ({ useClipboard: () => ({ copied: false, copyToClipboard: clipboard.copy }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))

function errorDetail(overrides: Record<string, unknown> = {}) {
  return {
    id: 41,
    created_at: '2026-08-10T12:00:00Z',
    phase: 'routing',
    type: 'api_error',
    error_owner: 'platform',
    error_source: 'gateway',
    severity: 'error',
    status_code: 503,
    platform: 'openai',
    model: 'gpt-5.2',
    resolved: false,
    client_request_id: 'client-41',
    request_id: 'request-41',
    message: 'Service temporarily unavailable',
    user_email: '',
    account_name: '',
    group_name: '',
    error_body: '',
    is_business_limited: true,
    ...overrides,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(res => { resolve = res })
  return { promise, resolve }
}

function renderModal(props: Record<string, unknown> = {}) {
  return render(<OpsErrorDetailModal show errorId={41} errorType="request" onUpdateShow={vi.fn()} onBack={vi.fn()} {...props} />)
}

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  api.getRequestErrorDetail.mockResolvedValue(errorDetail())
  api.getUpstreamErrorDetail.mockResolvedValue(errorDetail({ phase: 'upstream', error_owner: 'provider', account_id: 9, account_name: '' }))
  api.listRequestErrorUpstreamErrors.mockResolvedValue({ items: [], total: 0 })
  clipboard.copy.mockResolvedValue(true)
})

  it('OpsErrorDetailModal branches > renders loading and empty states and closes/back actions', async () => {
    const empty = renderModal({ errorId: null })
    expect(screen.getByText('admin.ops.errorDetail.noErrorSelected')).toBeInTheDocument()
    expect(screen.queryByText('admin.ops.errorDetail.loading')).not.toBeInTheDocument()
    expect(api.getRequestErrorDetail).not.toHaveBeenCalled()
    empty.unmount()

    const pending = deferred<Record<string, unknown>>()
    api.getRequestErrorDetail.mockReturnValueOnce(pending.promise)
    const onUpdateShow = vi.fn()
    renderModal({ onUpdateShow })
    expect(screen.getByText('admin.ops.errorDetail.loading')).toBeInTheDocument()
    await act(async () => { pending.resolve(errorDetail({ async_task_id: 'task-1', api_key_prefix: 'sk-1' })) })
    expect(await screen.findByText('task-1')).toBeInTheDocument()
    expect(screen.getByText('sk-1')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'admin.ops.errorDetail.titleWithId' })).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'Close modal' }))
    expect(onUpdateShow).toHaveBeenCalledWith(false)
  })

  it('OpsErrorDetailModal branches > emits close and back actions from the footer', async () => {
    const onUpdateShow = vi.fn()
    const onBack = vi.fn()
    renderModal({ backToList: true, onUpdateShow, onBack })
    expect(await screen.findByText('request-41')).toBeInTheDocument()
    await click(screen.getByTestId('error-detail-back-to-list'))
    expect(onUpdateShow).toHaveBeenCalledWith(false)
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('OpsErrorDetailModal branches > uses a full-width dismissible dialog and hides the back footer unless requested', async () => {
    const onUpdateShow = vi.fn()
    renderModal({ onUpdateShow })
    expect(await screen.findByText('request-41')).toBeInTheDocument()
    expect(document.querySelector('.modal-content')).toHaveClass('sm:max-w-4xl')
    expect(screen.queryByTestId('error-detail-back-to-list')).not.toBeInTheDocument()
    await click(screen.getByRole('dialog'))
    expect(onUpdateShow).toHaveBeenCalledWith(false)
  })

  it('OpsErrorDetailModal branches > fetches upstream errors and renders both entity detail modes', async () => {
    api.getUpstreamErrorDetail.mockResolvedValue(errorDetail({
      phase: 'upstream',
      error_owner: 'provider',
      account_id: 9,
      account_name: '',
      group_id: 4,
      group_name: '',
      requested_model: 'req-model',
      upstream_model: 'up-model',
      request_type: 2,
      upstream_status_code: 429,
      status_code: 500,
      api_key_prefix: '',
      async_task_id: '',
      inbound_endpoint: '',
      upstream_endpoint: '',
    }))
    renderModal({ errorType: 'upstream', errorId: 9 })
    expect(await screen.findByText('req-model')).toBeInTheDocument()
    expect(api.getUpstreamErrorDetail).toHaveBeenCalledWith(9)
    expect(api.getRequestErrorDetail).not.toHaveBeenCalled()
    expect(screen.getByText('9')).toBeInTheDocument()
    expect(screen.getByText('4')).toBeInTheDocument()
    expect(screen.getByText('up-model')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.errorDetail.requestTypeStream')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.errorDetail.upstreamStatus')).toBeInTheDocument()
    expect(screen.getByText('429')).toBeInTheDocument()
    expect(screen.queryByText('admin.ops.errorDetail.asyncTaskId')).not.toBeInTheDocument()
  })

  it('OpsErrorDetailModal branches > renders non-upstream user and fallback model fields', async () => {
    api.getRequestErrorDetail.mockResolvedValue(errorDetail({
      phase: 'request',
      error_owner: 'client',
      user_id: 12,
      user_email: '',
      account_id: 3,
      account_name: '',
      group_id: null,
      group_name: '',
      platform: '',
      requested_model: '',
      upstream_model: 'only-upstream',
      request_type: null,
      status_code: 400,
      upstream_status_code: undefined,
      inbound_endpoint: '',
      upstream_endpoint: '',
      message: '',
      error_body: '',
      upstream_error_message: '',
      upstream_error_detail: '',
    }))
    renderModal()
    expect(await screen.findByText('only-upstream')).toBeInTheDocument()
    expect(screen.getByText('12')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.errorDetail.requestTypeUnknown')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.errorDetail.message')).toBeInTheDocument()
  })

  const requestTypeCases: Array<[number, string]> = [
    [1, 'admin.ops.errorDetail.requestTypeSync'],
    [3, 'admin.ops.errorDetail.requestTypeWs'],
    [99, 'admin.ops.errorDetail.requestTypeUnknown'],
  ]
  for (const [requestType, label] of requestTypeCases) {
    it(`OpsErrorDetailModal branches > maps request type ${requestType}`, async () => {
      api.getRequestErrorDetail.mockResolvedValue(errorDetail({ request_type: requestType }))
      renderModal()
      expect(await screen.findByText(label)).toBeInTheDocument()
    })
  }

  const statusCases: Array<[number, string]> = [
    [501, 'bg-red-50/[0.15]'],
    [429, 'bg-purple-50/[0.15]'],
    [404, 'bg-amber-50/[0.15]'],
    [200, 'border border-[var(--surface-edge)]'],
  ]
  for (const [statusCode, expected] of statusCases) {
    it(`OpsErrorDetailModal branches > applies status badge class for ${statusCode}`, async () => {
      api.getRequestErrorDetail.mockResolvedValue(errorDetail({
        status_code: statusCode,
        upstream_status_code: statusCode,
      }))
      renderModal()
      const badges = await screen.findAllByText(String(statusCode))
      expect(badges.some(badge => badge.className.includes(expected))).toBe(true)
    })
  }

  it('OpsErrorDetailModal branches > renders root cause fallbacks and skips empty diagnostic payloads', async () => {
    api.getRequestErrorDetail.mockResolvedValue(errorDetail({
      upstream_error_message: '',
      upstream_error_detail: '   ',
      message: '',
      error_body: '{"raw":true}',
      upstream_errors: '[]',
    }))
    const first = renderModal()
    await waitFor(() => expect(screen.getAllByText('{"raw":true}').length).toBeGreaterThan(0))
    expect(screen.getByText('admin.ops.errorDetail.payloads.client')).toBeInTheDocument()
    expect(screen.queryByText('admin.ops.errorDetail.payloads.upstream_events')).not.toBeInTheDocument()
    first.unmount()

    api.getRequestErrorDetail.mockResolvedValue(errorDetail({
      upstream_error_message: '',
      upstream_error_detail: '',
      message: '',
      error_body: '',
    }))
    renderModal()
    expect(await screen.findByText('request-41')).toBeInTheDocument()
    expect(screen.getAllByText('common.noData').length).toBeGreaterThan(0)
  })

  it('OpsErrorDetailModal branches > renders reported header groups with account and header fallbacks', async () => {
    api.getRequestErrorDetail.mockResolvedValue(errorDetail({
      upstream_errors: JSON.stringify([
        { account_id: 1, account_name: '', reported_headers: { 'x-a': '1' } },
        { account_name: 'named', reported_headers: { 'x-b': '2' } },
        { reported_headers: { 'x-c': '3' } },
      ]),
    }))
    renderModal()
    const section = await screen.findByTestId('error-detail-reported-headers')
    expect(section).toHaveTextContent('—')
    expect(section).toHaveTextContent('#1')
    expect(section).toHaveTextContent('named')
    expect(section).toHaveTextContent('x-c')
  })

  it('OpsErrorDetailModal branches > renders routing diagnostics fallback and omits selection details without decision', async () => {
    api.getRequestErrorDetail.mockResolvedValue(errorDetail({
      routing_diagnostics: {
        selection_decision: '',
        selection_reason: null,
        candidate_pool: null,
      },
    }))
    renderModal()
    expect(await screen.findByText('admin.ops.errorDetail.routingDiagnostics')).toBeInTheDocument()
    expect(screen.queryByTestId('candidate-pool')).not.toBeInTheDocument()
  })

  it('OpsErrorDetailModal branches > renders correlated upstream events, toggles preview and handles missing previews', async () => {
    api.listRequestErrorUpstreamErrors.mockResolvedValue({
      items: [
        {
          id: 1,
          type: 'http_error',
          status_code: 502,
          request_id: 'rid-1',
          message: 'upstream failed',
          error_body: '{"error":"body"}',
        },
        {
          id: 2,
          status_code: undefined,
          client_request_id: 'cid-2',
          error_body: '',
        },
      ],
    })
    renderModal()
    expect(await screen.findByText('http_error')).toBeInTheDocument()
    const text = document.body.textContent || ''
    expect(text).toContain('upstream failed')
    expect(screen.getAllByText('502').length).toBeGreaterThan(0)
    expect(text).toContain('rid-1')
    expect(text).toContain('cid-2')
    expect(screen.getAllByRole('button', { name: /admin\.ops\.errorDetail\.responsePreview\.expand/ })).toHaveLength(2)
    expect(screen.getAllByText(/admin\.ops\.errorDetail\.responsePreview\.expand/)).toHaveLength(2)

    const enabled = screen.getAllByRole('button', { name: /admin\.ops\.errorDetail\.responsePreview\.expand/ })
      .find(button => !(button as HTMLButtonElement).disabled)!
    expect(enabled).toBeDefined()
    await click(enabled)
    expect(document.querySelectorAll('pre').length).toBeGreaterThan(0)
    expect(screen.getByText(/admin\.ops\.errorDetail\.responsePreview\.collapse/)).toBeInTheDocument()
    await click(screen.getAllByRole('button', { name: /admin\.ops\.errorDetail\.responsePreview\.collapse/ })[0]!)
    expect(document.querySelectorAll('pre')).toHaveLength(0)
    expect(screen.getAllByText(/admin\.ops\.errorDetail\.responsePreview\.expand/)).toHaveLength(2)

    const disabled = screen.getAllByRole('button', { name: /admin\.ops\.errorDetail\.responsePreview\.expand/ })
      .find(button => (button as HTMLButtonElement).disabled)
    expect(disabled).toBeDefined()
    expect(disabled).toHaveAttribute('title', 'common.noData')
  })

  it('OpsErrorDetailModal branches > shows loading and no-data states for correlated events', async () => {
    api.listRequestErrorUpstreamErrors.mockReturnValue(new Promise(() => {}))
    const loading = renderModal()
    expect(await screen.findByText('common.loading')).toBeInTheDocument()
    loading.unmount()

    api.listRequestErrorUpstreamErrors.mockResolvedValue({ items: [] })
    renderModal()
    expect(await screen.findByText('request-41')).toBeInTheDocument()
    expect(screen.getAllByText('common.noData').length).toBeGreaterThan(0)
  })

  it('OpsErrorDetailModal branches > surfaces detail fetch failures and ignores correlated fetch failures', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    api.getRequestErrorDetail.mockRejectedValueOnce(new Error('boom'))
    const first = renderModal()
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('boom'))
    expect(screen.getByText('admin.ops.errorDetail.noErrorSelected')).toBeInTheDocument()
    first.unmount()

    api.getRequestErrorDetail.mockResolvedValue(errorDetail())
    api.listRequestErrorUpstreamErrors.mockRejectedValueOnce(new Error('list failed'))
    renderModal()
    expect(await screen.findByText('request-41')).toBeInTheDocument()
    await waitFor(() => expect(consoleError).toHaveBeenCalled())
    expect(screen.queryByText('common.loading')).not.toBeInTheDocument()
    expect(notices.showError).toHaveBeenCalledTimes(1)
  })
