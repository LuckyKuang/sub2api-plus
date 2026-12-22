import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { flushPromises, mount, shallowMount } from '@vue/test-utils'
import OpsErrorDetailModal from '../OpsErrorDetailModal.vue'
import type { OpsErrorDetail } from '@/api/admin/ops'

const {
  getRequestErrorDetail,
  getUpstreamErrorDetail,
  listRequestErrorUpstreamErrors,
  copyToClipboard,
  showError,
} = vi.hoisted(() => ({
  copyToClipboard: vi.fn(),
  showError: vi.fn(),
  getRequestErrorDetail: vi.fn(),
  getUpstreamErrorDetail: vi.fn(),
  listRequestErrorUpstreamErrors: vi.fn(),
}))

vi.mock('@/api/admin/ops', () => ({
  opsAPI: {
    getRequestErrorDetail,
    getUpstreamErrorDetail,
    listRequestErrorUpstreamErrors,
  },
}))

vi.mock('@/stores', () => ({
  useAppStore: () => ({ showError }),
}))

vi.mock('@/utils/format', () => ({
  formatDateTime: (value: string) => value,
}))

vi.mock('@/composables/useClipboard', () => ({
  useClipboard: () => ({ copyToClipboard: copyToClipboard })
}))

vi.mock('vue-i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-i18n')>()
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key }),
  }
})

function errorDetail(overrides: Partial<OpsErrorDetail> = {}): OpsErrorDetail {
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

describe('OpsErrorDetailModal routing diagnostics', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    listRequestErrorUpstreamErrors.mockResolvedValue({ items: [] })
  })

  it('renders the persisted sanitized routing diagnostic object', async () => {
    getRequestErrorDetail.mockResolvedValue(errorDetail({
      routing_diagnostics: {
        selection_decision: 'no_available_account',
        selection_layer: 'load_balance',
        candidate_pool: 3,
        filtered_candidates: { runtime_blocked: 3 },
        outbound_identity_source: 'global',
      },
    }))
    const wrapper = mount(OpsErrorDetailModal, {
      props: { show: true, errorId: 41, errorType: 'request' },
      global: {
        stubs: {
          BaseDialog: { template: '<div><slot /></div>' },
          Icon: true,
        },
      },
    })

    await flushPromises()

    expect(wrapper.text()).toContain('admin.ops.errorDetail.routingDiagnostics')
    expect(wrapper.text()).toContain('no_available_account')
    expect(wrapper.text()).toContain('runtime_blocked')
    expect(wrapper.text()).toContain('global')
  })
})

// Approved audit: a measured empty pool is different from missing telemetry.
describe('OpsErrorDetailModal known versus unknown selection', () => {
  it.each([0, undefined, null])('renders candidate pool %s without inventing zero', async (pool) => {
    getRequestErrorDetail.mockResolvedValue(errorDetail({ routing_diagnostics: {
      selection_decision: 'no_available_account', candidate_pool: pool,
      selection_reason: 'channel_pricing_restricted'
    } }))
    listRequestErrorUpstreamErrors.mockResolvedValue({ items: [] })
    const wrapper = mount(OpsErrorDetailModal, {
      props: { show: true, errorId: 41, errorType: 'request' },
      global: { stubs: { BaseDialog: { template: '<div><slot /></div>' }, Icon: true } }
    })
    await flushPromises()
    expect(wrapper.get('[data-testid="candidate-pool"]').text()).toBe(pool === 0 ? '0' : 'admin.ops.errorDetail.unknownDiagnostic')
    expect(wrapper.get('[data-testid="selection-reason"]').text()).toBe('channel_pricing_restricted')
  })
})

describe('OpsErrorDetailModal upstream diagnostics', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    listRequestErrorUpstreamErrors.mockResolvedValue({ items: [] })
  })

  it('prioritizes upstream root cause and deduplicates diagnostic payloads', async () => {
    getRequestErrorDetail.mockResolvedValue({
      id: 1,
      created_at: '2026-08-19T00:00:00Z',
      phase: 'request',
      type: 'upstream_error',
      error_owner: 'provider',
      error_source: 'gateway',
      severity: 'P1',
      status_code: 502,
      upstream_status_code: 429,
      platform: 'openai',
      model: 'gpt-5.6',
      resolved: false,
      request_id: 'rid-1',
      message: 'All available accounts exhausted',
      error_body: '{"error":"same"}',
      upstream_error_message: 'provider rate limit exhausted',
      upstream_error_detail: '{"error":"same"}',
      upstream_errors: '[]',
      account_name: 'account',
      group_name: 'group',
      is_business_limited: false,
    })

    const wrapper = shallowMount(OpsErrorDetailModal, {
      props: { show: true, errorId: 1, errorType: 'request' },
      global: {
        stubs: {
          DetailContentHost: { template: '<div><slot /></div>' },
          BaseDialog: { template: '<div><slot /></div>' },
          Icon: true,
        },
      },
    })
    await flushPromises()

    expect(wrapper.text()).toContain('provider rate limit exhausted')
    expect(wrapper.text()).toContain('admin.ops.errorDetail.upstreamStatus')
    expect(wrapper.text()).toContain('429')
    expect(wrapper.findAll('pre')).toHaveLength(2)
    expect(wrapper.text()).not.toContain('admin.ops.errorDetail.payloads.upstream_detail')
    expect(wrapper.find('[data-testid="error-detail-reported-headers"]').exists()).toBe(false)
  })

  it('shows the identity headers that were reported upstream and copies them', async () => {
    getRequestErrorDetail.mockResolvedValue({
      id: 2,
      created_at: '2026-11-24T00:00:00Z',
      phase: 'upstream',
      error_owner: 'provider',
      status_code: 502,
      platform: 'openai',
      request_id: 'rid-2',
      upstream_errors: JSON.stringify([
        {
          account_id: 5,
          account_name: 'relay-a',
          upstream_status_code: 400,
          reported_headers: { 'x-gateway-user-id': '7' }
        }
      ])
    })

    const wrapper = shallowMount(OpsErrorDetailModal, {
      props: { show: true, errorId: 2, errorType: 'request' },
      global: {
        stubs: {
          DetailContentHost: { template: '<div><slot /></div>' },
          Icon: true
        }
      }
    })
    await flushPromises()

    const section = wrapper.get('[data-testid="error-detail-reported-headers"]')
    expect(section.text()).toContain('relay-a')
    expect(section.text()).toContain('x-gateway-user-id')
    await section.get('button').trigger('click')
    expect(copyToClipboard).toHaveBeenCalledWith(
      'x-gateway-user-id: 7',
      'admin.ops.errorDetail.reportedHeaders.copied'
    )
  })
})

describe('OpsErrorDetailModal branches', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    showError.mockReset()
    listRequestErrorUpstreamErrors.mockResolvedValue({ items: [] })
    getRequestErrorDetail.mockResolvedValue(errorDetail())
  })

  function mountModal(props: Record<string, unknown> = {}) {
    return mount(OpsErrorDetailModal, {
      props: { show: true, errorId: 41, errorType: 'request', ...props },
      global: {
        stubs: {
          DetailContentHost: {
            props: ['title'],
            template: '<div :data-title="title"><slot /><slot name="footer" /></div>',
          },
          Icon: true,
        },
      },
    })
  }

  it('renders loading and empty states and closes/back actions', async () => {
    let resolveDetail!: (value: OpsErrorDetail) => void
    getRequestErrorDetail.mockReturnValueOnce(new Promise((resolve) => { resolveDetail = resolve }))
    const wrapper = mountModal({ errorId: null })
    await flushPromises()
    expect(wrapper.text()).toContain('admin.ops.errorDetail.noErrorSelected')
    expect(wrapper.text()).not.toContain('admin.ops.errorDetail.loading')

    const pending = mountModal()
    expect(pending.text()).toContain('admin.ops.errorDetail.loading')
    resolveDetail(errorDetail({ async_task_id: 'task-1', api_key_prefix: 'sk-1' }))
    await flushPromises()
    expect(pending.text()).toContain('task-1')
    expect(pending.text()).toContain('sk-1')
    expect(pending.get('[data-title="admin.ops.errorDetail.titleWithId"]').exists()).toBe(true)
  })

  it('emits close and back actions from the footer', async () => {
    const wrapper = mountModal({ backToList: true })
    await flushPromises()
    await wrapper.get('[data-testid="error-detail-back-to-list"]').trigger('click')
    expect(wrapper.emitted('update:show')).toContainEqual([false])
    expect(wrapper.emitted('back')).toHaveLength(1)
  })

  it('fetches upstream errors and renders both entity detail modes', async () => {
    getUpstreamErrorDetail.mockResolvedValue(errorDetail({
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
    const wrapper = mountModal({ errorType: 'upstream', errorId: 9 })
    await flushPromises()
    expect(getUpstreamErrorDetail).toHaveBeenCalledWith(9)
    expect(getRequestErrorDetail).not.toHaveBeenCalled()
    const text = wrapper.text()
    expect(text).toContain('9')
    expect(text).toContain('4')
    expect(text).toContain('req-model')
    expect(text).toContain('up-model')
    expect(text).toContain('admin.ops.errorDetail.requestTypeStream')
    expect(text).toContain('admin.ops.errorDetail.upstreamStatus')
    expect(text).not.toContain('admin.ops.errorDetail.asyncTaskId')
  })

  it('renders non-upstream user and fallback model fields', async () => {
    getRequestErrorDetail.mockResolvedValue(errorDetail({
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
    const wrapper = mountModal()
    await flushPromises()
    const text = wrapper.text()
    expect(text).toContain('12')
    expect(text).toContain('only-upstream')
    expect(text).toContain('admin.ops.errorDetail.requestTypeUnknown')
    expect(text).toContain('admin.ops.errorDetail.message')
  })

  it.each([
    [1, 'admin.ops.errorDetail.requestTypeSync'],
    [3, 'admin.ops.errorDetail.requestTypeWs'],
    [99, 'admin.ops.errorDetail.requestTypeUnknown'],
  ])('maps request type %s', async (requestType, label) => {
    getRequestErrorDetail.mockResolvedValue(errorDetail({ request_type: requestType }))
    const wrapper = mountModal()
    await flushPromises()
    expect(wrapper.text()).toContain(label)
  })

  it.each([
    [501, 'bg-red-50/[0.15]'],
    [429, 'bg-purple-50/[0.15]'],
    [404, 'bg-amber-50/[0.15]'],
    [200, 'border border-[var(--surface-edge)]'],
  ])('applies status badge class for %s', async (statusCode, expected) => {
    getRequestErrorDetail.mockResolvedValue(errorDetail({
      status_code: statusCode,
      upstream_status_code: statusCode,
    }))
    const wrapper = mountModal()
    await flushPromises()
    expect(wrapper.html()).toContain(expected)
  })

  it('renders root cause fallbacks and skips empty diagnostic payloads', async () => {
    getRequestErrorDetail.mockResolvedValue(errorDetail({
      upstream_error_message: '',
      upstream_error_detail: '   ',
      message: '',
      error_body: '{"raw":true}',
      upstream_errors: '[]',
    }))
    const wrapper = mountModal()
    await flushPromises()
    const text = wrapper.text()
    expect(text).toContain('{"raw":true}')
    expect(text).toContain('admin.ops.errorDetail.payloads.client')
    expect(text).not.toContain('admin.ops.errorDetail.payloads.upstream_events')

    getRequestErrorDetail.mockResolvedValue(errorDetail({
      upstream_error_message: '',
      upstream_error_detail: '',
      message: '',
      error_body: '',
    }))
    const empty = mountModal()
    await flushPromises()
    expect(empty.text()).toContain('common.noData')
  })

  it('renders reported header groups with account and header fallbacks', async () => {
    getRequestErrorDetail.mockResolvedValue(errorDetail({
      upstream_errors: JSON.stringify([
        { account_id: 1, account_name: '', reported_headers: { 'x-a': '1' } },
        { account_name: 'named', reported_headers: { 'x-b': '2' } },
        { reported_headers: { 'x-c': '3' } },
      ]),
    }))
    const wrapper = mountModal()
    await flushPromises()
    const section = wrapper.get('[data-testid="error-detail-reported-headers"]')
    expect(section.text()).toContain('—')
    expect(section.text()).toContain('#1')
    expect(section.text()).toContain('named')
    expect(section.text()).toContain('x-c')
  })

  it('renders routing diagnostics fallback and omits selection details without decision', async () => {
    getRequestErrorDetail.mockResolvedValue(errorDetail({
      routing_diagnostics: {
        selection_decision: '',
        selection_reason: null,
        candidate_pool: null,
      } as never,
    }))
    const wrapper = mountModal()
    await flushPromises()
    expect(wrapper.find('[data-testid="candidate-pool"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('admin.ops.errorDetail.routingDiagnostics')
  })

  it('renders correlated upstream events, toggles preview and handles missing previews', async () => {
    const events = [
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
    ]
    listRequestErrorUpstreamErrors.mockResolvedValue({ items: events })
    const wrapper = mountModal()
    await flushPromises()
    const text = wrapper.text()
    expect(text).toContain('http_error')
    expect(text).toContain('upstream failed')
    expect(text).toContain('502')
    expect(text).toContain('rid-1')
    expect(text).toContain('cid-2')

    const buttons = wrapper.findAll('.surface-subcard button')
    expect(buttons.length).toBeGreaterThan(0)
    expect(wrapper.text()).toContain('admin.ops.errorDetail.responsePreview.expand')
    const firstEventButton = buttons.find((button) => button.attributes('disabled') === undefined)!
    await firstEventButton.trigger('click')
    expect(wrapper.findAll('pre').length).toBeGreaterThan(0)
    expect(wrapper.text()).toContain('admin.ops.errorDetail.responsePreview.collapse')
    await firstEventButton.trigger('click')
    expect(wrapper.findAll('pre').length).toBe(0)
    expect(wrapper.text()).toContain('admin.ops.errorDetail.responsePreview.expand')

    const disabled = buttons.find((button) => button.attributes('disabled') !== undefined)
    expect(disabled?.attributes('title')).toBe('common.noData')
  })

  it('shows loading and no-data states for correlated events', async () => {
    listRequestErrorUpstreamErrors.mockReturnValue(new Promise(() => {}))
    const loading = mountModal()
    await flushPromises()
    expect(loading.text()).toContain('common.loading')

    listRequestErrorUpstreamErrors.mockResolvedValue({ items: [] })
    const empty = mountModal()
    await flushPromises()
    expect(empty.text()).toContain('common.noData')
  })

  it('surfaces detail fetch failures and ignores correlated fetch failures', async () => {
    expectConsoleDiagnostic('error', '[OpsErrorDetailModal] Failed to load correlated upstream errors')
    getRequestErrorDetail.mockRejectedValue(new Error('boom'))
    const wrapper = mountModal()
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('boom')
    expect(wrapper.text()).toContain('admin.ops.errorDetail.noErrorSelected')

    getRequestErrorDetail.mockResolvedValue(errorDetail())
    listRequestErrorUpstreamErrors.mockRejectedValue(new Error('list failed'))
    const second = mountModal()
    await flushPromises()
    expect(second.text()).not.toContain('common.loading')
  })
})
