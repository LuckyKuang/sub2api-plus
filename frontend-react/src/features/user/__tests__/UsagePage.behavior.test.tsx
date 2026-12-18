import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { useAppStore } from '@/stores/app'
import UsagePage from '../UsagePage'
import { deferred, renderUser, testKey, testSettings } from './helpers'

const mocks = vi.hoisted(() => ({ query: vi.fn(), errors: vi.fn(), detail: vi.fn(), errorDetail: vi.fn(), keys: vi.fn(), groups: vi.fn(), geoEntry: vi.fn(), geoFetch: vi.fn(), geoBatch: vi.fn() }))
vi.mock('@/api/usage', () => ({ getMyErrorDetail: mocks.errorDetail, usageAPI: { query: mocks.query, listMyErrorRequests: mocks.errors, getById: mocks.detail, getMyErrorDetail: mocks.errorDetail } }))
vi.mock('@/api/keys', () => ({ keysAPI: { list: mocks.keys } }))
vi.mock('@/api/groups', () => ({ default: { getAvailable: mocks.groups }, userGroupsAPI: { getAvailable: mocks.groups } }))
vi.mock('@/utils/ipGeoLookup', () => ({ getEntry: mocks.geoEntry, fetchOne: mocks.geoFetch, fetchBatch: mocks.geoBatch }))

// Requirement: usage filters map to exact server query parameters, exports
// stream every page with CSV formula-injection escaping and retry 429s, column
// preferences are per-tab with recommended defaults, and error requests keep
// independent filters, sorting, pagination and failure/empty states.
const log = { id: 1, api_key_id: 1, model: 'gpt-5', input_tokens: 10, output_tokens: 20, cache_read_tokens: 0, cache_creation_tokens: 0, total_cost: 0.01, actual_cost: 0.02, created_at: '2026-01-01T00:00:00Z', stream: false, api_key: testKey, ip_address: '8.8.8.8', reasoning_effort: 'high', rate_multiplier: 1 }
const errorRow = {
  id: 9, created_at: '2026-01-01T00:00:00Z', model: 'gpt-5', key_name: 'Primary', key_deleted: false,
  group_name: 'Standard', inbound_endpoint: '/v1/chat/completions', client_ip: '8.8.8.8',
  category: 'rate_limit', status_code: 429, message: 'too many requests', platform: 'openai', request_type: 2, stream: true,
}

async function mount() {
  return renderUser(<UsagePage />)
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  mocks.query.mockResolvedValue({ items: [log], total: 1, page: 1, page_size: 20, pages: 1 })
  mocks.errors.mockResolvedValue({ items: [errorRow], total: 1, page: 1, page_size: 20, pages: 1 })
  mocks.detail.mockResolvedValue(log)
  mocks.errorDetail.mockResolvedValue({ ...errorRow, error_body: '{"error":"rate limited"}', upstream_status_code: 429 })
  mocks.keys.mockResolvedValue({ items: [testKey], total: 1, page: 1, pages: 1 })
  mocks.groups.mockResolvedValue([{ id: 2, name: 'Standard', platform: 'openai' }])
  mocks.geoEntry.mockReturnValue({ status: 'idle' })
  mocks.geoFetch.mockResolvedValue(undefined)
  mocks.geoBatch.mockResolvedValue(true)
  useAppStore.setState({ cachedPublicSettings: { ...testSettings, allow_user_view_error_requests: true, subscription_enabled: true } })
})
afterEach(() => { vi.restoreAllMocks() })

describe('UsagePage primary and advanced filters', () => {
  it('sends exact API key, model, group and request-type filter values and maps stream flags', async () => {
    mocks.keys.mockResolvedValue({ items: [testKey, { ...testKey, id: 2, name: 'Second' }], total: 2, page: 1, pages: 1 })
    const u = userEvent.setup()
    await mount()
    await screen.findByText('gpt-5')
    const filters = within(screen.getByTestId('usage-primary-filters'))
    const combos = filters.getAllByRole('combobox')
    await u.click(combos[0])
    await u.click(await screen.findByRole('option', { name: 'Primary' }))
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ api_key_id: 1, page: 1 }))
    await u.click(combos[1])
    await u.click(await screen.findByRole('option', { name: 'gpt-5' }))
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ model: 'gpt-5', page: 1 }))
    await u.click(combos[2])
    await u.click(await screen.findByRole('option', { name: 'Standard' }))
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ group_id: 2, page: 1 }))
    await u.click(combos[3])
    await u.click(await screen.findByRole('option', { name: 'Stream' }))
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ request_type: 'stream', stream: true, page: 1 }))
    await u.click(combos[3])
    await u.click(await screen.findByRole('option', { name: 'Live' }))
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ request_type: 'live', stream: undefined }))
  })

  it('tracks advanced filter count, applies compaction/billing filters and resets them', async () => {
    const u = userEvent.setup()
    await mount()
    await screen.findByText('gpt-5')
    await u.click(screen.getByTestId('usage-advanced-toggle'))
    const panel = screen.getByTestId('usage-advanced-filters')
    expect(panel).toBeVisible()
    const combos = within(panel).getAllByRole('combobox')
    expect(combos).toHaveLength(3)
    await u.click(combos[0])
    await u.click(await screen.findByRole('option', { name: 'Compaction Only' }))
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ native_compaction_v2: true, page: 1 }))
    await u.click(combos[1])
    await u.click(await screen.findByRole('option', { name: 'Subscription' }))
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ billing_type: 1 }))
    await u.click(combos[2])
    await u.click(await screen.findByRole('option', { name: /Image/ }))
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ billing_mode: 'image' }))
    expect(screen.getByText('Fewer filters')).toBeInTheDocument()
    await u.click(screen.getByTestId('usage-advanced-toggle'))
    expect(screen.getByTestId('usage-advanced-count')).toHaveTextContent('3')
    expect(screen.getByText('More filters')).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Reset' }))
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ native_compaction_v2: null, billing_type: null, billing_mode: null, page: 1 }))
    expect(screen.queryByTestId('usage-advanced-count')).not.toBeInTheDocument()
  })

  it('hides billing type when the subscription feature is disabled', async () => {
    useAppStore.setState({ cachedPublicSettings: { ...testSettings, allow_user_view_error_requests: true, subscription_enabled: false } })
    renderUser(<UsagePage />)
    await screen.findByText('gpt-5')
    fireEvent.click(screen.getByTestId('usage-advanced-toggle'))
    expect(within(screen.getByTestId('usage-advanced-filters')).getAllByRole('combobox')).toHaveLength(2)
  })

  it('reloads from page one on sort, page change and page-size change', async () => {
    mocks.query.mockResolvedValue({ items: [log], total: 95, page: 1, page_size: 20, pages: 5 })
    const u = userEvent.setup()
    await mount()
    await screen.findByText('gpt-5')
    await u.click(screen.getByRole('columnheader', { name: /Model/ }))
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ sort_by: 'model', sort_order: 'asc', page: 1 }))
    await u.click(screen.getByRole('columnheader', { name: /Model/ }))
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ sort_by: 'model', sort_order: 'desc', page: 1 }))
    await u.click(screen.getAllByRole('button', { name: 'Go to page 2' })[0])
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ page: 2 }))
    const perPage = screen.getByRole('combobox', { name: 'Per page' })
    await u.click(perPage)
    await u.click(await screen.findByRole('option', { name: '50' }))
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ page: 1, page_size: 50 }))
  })

  it('reports a failed log load, ignores abort errors and cancels a superseded request', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const first = deferred<{ items: typeof log[]; total: number; page: number; page_size: number; pages: number }>()
    mocks.query.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ items: [{ ...log, model: 'fresh-model' }], total: 1, page: 1, page_size: 20, pages: 1 })
    await mount()
    const filters = within(screen.getByTestId('usage-primary-filters')).getAllByRole('combobox')
    fireEvent.click(filters[3])
    fireEvent.click(await screen.findByRole('option', { name: 'Sync' }))
    await screen.findByText('fresh-model')
    expect((mocks.query.mock.calls[0][1] as { signal: AbortSignal }).signal.aborted).toBe(true)
    await act(async () => first.resolve({ items: [{ ...log, model: 'stale-model' }], total: 1, page: 1, page_size: 20, pages: 1 }))
    expect(screen.queryByText('stale-model')).not.toBeInTheDocument()
    expect(error).not.toHaveBeenCalled()
  })

  it('ignores cancellation errors and reports other log load failures', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    mocks.query.mockRejectedValueOnce(Object.assign(new Error('aborted'), { name: 'AbortError' })).mockRejectedValueOnce(new Error('offline'))
    const u = userEvent.setup()
    await mount()
    await waitFor(() => expect(mocks.query).toHaveBeenCalledTimes(1))
    await u.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(error).toHaveBeenCalledExactlyOnceWith('Failed to load usage logs'))
  })

  it('loads key pages for filter options, tolerates filter failures and batches geo refresh errors', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const showError = vi.spyOn(useAppStore.getState(), 'showError')
    mocks.keys.mockResolvedValueOnce({ items: [testKey], total: 2, page: 1, pages: 2 }).mockResolvedValueOnce({ items: [], page: 2, pages: 2 })
    mocks.geoBatch.mockResolvedValue(false)
    const u = userEvent.setup()
    const first = await mount()
    await screen.findByText('gpt-5')
    await waitFor(() => expect(mocks.keys).toHaveBeenCalledWith(2, 100))
    await u.click(within(screen.getByTestId('ip-geo-batch-toolbar')).getByRole('button'))
    await waitFor(() => expect(showError).toHaveBeenCalledWith('Failed to batch fetch IP regions'))
    first.unmount()

    mocks.keys.mockRejectedValueOnce(new Error('keys offline'))
    await mount()
    await waitFor(() => expect(consoleError).toHaveBeenCalled())
  })
})

describe('UsagePage CSV export', () => {
  const exportLogs = [
    {
      ...log, id: 1, model: '=SUM(A1)', api_key: { ...testKey, name: 'Key, "quoted"\nLine' }, request_type: 'live', stream: true,
      first_byte_ms: 0, timing_version: 1, first_token_ms: 5, duration_ms: 1000, output_tokens: 0, is_complete: false,
      first_output_kind: 'text', first_output_ms: 20, inbound_endpoint: '/v1/responses', ip_address: '8.8.8.8',
      actual_cost: 0.0123456789, total_cost: 0.0234567891, cache_read_tokens: 1, cache_creation_tokens: 2, rate_multiplier: 1.5,
      input_tokens: 10, billing_mode: 'video', image_count: 0,
    },
    { ...log, id: 2, model: 'ws-model', request_type: 'ws_v2', stream: false, timing_version: 1, first_token_ms: 5, duration_ms: 2000, output_tokens: 100, is_complete: true, first_output_kind: 'text', input_tokens: 10, first_byte_ms: 0 },
    { ...log, id: 3, model: 'cyber-model', request_type: 'cyber', stream: false },
    { ...log, id: 4, model: 'stream-model', stream: true },
    { ...log, id: 5, model: 'sync-model', stream: false, request_type: 'unknown' },
  ]

  beforeEach(() => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  })

  it('refuses to export with no rows and warns when a page returns empty data', async () => {
    const warning = vi.spyOn(useAppStore.getState(), 'showWarning')
    mocks.query.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20, pages: 0 })
    const first = await mount()
    await screen.findByText('No usage records found. Try adjusting your filters.')
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }))
    expect(warning).toHaveBeenCalledWith('No data to export')
    first.unmount()

    mocks.query.mockResolvedValueOnce({ items: [log], total: 1, page: 1, page_size: 20, pages: 1 }).mockResolvedValue({ items: [], total: 1, page: 1, page_size: 1000, pages: 1, snapshot_max_id: 9 })
    await mount()
    await screen.findByText('gpt-5')
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }))
    await waitFor(() => expect(warning).toHaveBeenCalledTimes(2))
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })

  it('exports every page with escaped CSV fields and request-type labels', async () => {
    const success = vi.spyOn(useAppStore.getState(), 'showSuccess')
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:csv')
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    mocks.query.mockImplementation(async (params: { page_size?: number; page?: number }) => {
      if (params.page_size !== 1000) return { items: [log], total: 1001, page: 1, page_size: 20, pages: 51 }
      return params.page === 1
        ? { items: exportLogs.slice(0, 3), total: 1001, page: 1, page_size: 1000, snapshot_max_id: 77 }
        : { items: exportLogs.slice(3), total: 1001, page: 2, page_size: 1000 }
    })
    await mount()
    await screen.findByText('gpt-5')
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }))
    await waitFor(() => expect(success).toHaveBeenCalledWith('Usage data exported successfully'))
    expect(mocks.query).toHaveBeenCalledWith(expect.objectContaining({ page: 1, page_size: 1000, snapshot_max_id: expect.anything() }))
    expect(mocks.query).toHaveBeenCalledWith(expect.objectContaining({ page: 2, page_size: 1000, snapshot_max_id: 77 }))
    expect(create).toHaveBeenCalledTimes(1)
    const blob = create.mock.calls[0][0] as Blob
    expect(blob.type).toBe('text/csv;charset=utf-8;')
    const csv = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsText(blob)
    })
    expect(csv.startsWith('Time,API Key Name,Model,')).toBe(true)
    expect(csv).toContain('"\'=SUM(A1)"')
    expect(csv).toContain('"Key, ""quoted""\nLine"')
    for (const label of ['Live', 'WS', 'Cyber', 'Stream', 'Unknown']) expect(csv).toContain(label)
    expect(csv).toContain('0.01234568')
    expect(csv).toContain('Video')
    expect(revoke).toHaveBeenCalledWith('blob:csv')
  })

  it('retries rate-limited export pages after Retry-After and reports terminal export failures', async () => {
    const info = vi.spyOn(useAppStore.getState(), 'showInfo')
    const success = vi.spyOn(useAppStore.getState(), 'showSuccess')
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:csv')
    let exportAttempts = 0
    mocks.query.mockImplementation(async (params: { page_size?: number }) => {
      if (params.page_size !== 1000) return { items: [log], total: 1, page: 1, page_size: 20, pages: 1 }
      exportAttempts += 1
      if (exportAttempts === 1) throw { status: 429, retry_after_seconds: 7 }
      if (exportAttempts === 2) throw { status: 429, retry_after_seconds: 200 }
      return { items: [exportLogs[0]], total: 1, page: 1, page_size: 1000 }
    })
    const first = await mount()
    await screen.findByText('gpt-5')
    vi.useFakeTimers()
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }))
    await act(async () => { await Promise.resolve() })
    expect(info).toHaveBeenCalledWith('Too many requests, export will resume in 7 seconds')
    await act(async () => { await vi.advanceTimersByTimeAsync(7000) })
    expect(info).toHaveBeenCalledWith('Too many requests, export will resume in 60 seconds')
    await act(async () => { await vi.advanceTimersByTimeAsync(60000) })
    expect(success).toHaveBeenCalledWith('Usage data exported successfully')
    vi.useRealTimers()
    first.unmount()

    vi.mocked(mocks.query).mockImplementation(async (params: { page_size?: number }) => {
      if (params.page_size !== 1000) return { items: [log], total: 1, page: 1, page_size: 20, pages: 1 }
      throw { status: 429, retry_after_seconds: 1 }
    })
    const second = await mount()
    await screen.findByText('gpt-5')
    vi.useFakeTimers()
    fireEvent.click(second.getByRole('button', { name: 'Export CSV' }))
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await act(async () => { await Promise.resolve() })
      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    }
    await act(async () => { await Promise.resolve() })
    expect(error).toHaveBeenCalledWith('Failed to export usage data')
    vi.useRealTimers()
  })

  it('reports a non-rate-limit export failure', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.query.mockResolvedValueOnce({ items: [log], total: 1, page: 1, page_size: 20, pages: 1 }).mockRejectedValueOnce(new Error('disk full'))
    await mount()
    await screen.findByText('gpt-5')
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith('Failed to export usage data'))
  })
})

describe('UsagePage column preferences and geo toolbar', () => {
  it('falls back to recommended columns on corrupt storage, toggles columns, and hides the geo toolbar with IP column', async () => {
    localStorage.setItem('user-usage-restored-v2-hidden-columns:7:self', '{bad-json')
    const u = userEvent.setup()
    await mount()
    await screen.findByText('gpt-5')
    expect(screen.queryByRole('columnheader', { name: /User-Agent/ })).not.toBeInTheDocument()
    expect(screen.getByTestId('ip-geo-batch-toolbar')).toBeInTheDocument()
    await u.click(screen.getByTestId('usage-column-settings'))
    expect(screen.getByTestId('usage-column-menu')).toBeInTheDocument()
    expect(screen.queryByTestId('usage-column-toggle-created_at')).not.toBeInTheDocument()
    await u.click(screen.getByTestId('usage-column-toggle-ip_address'))
    expect(screen.queryByTestId('ip-geo-batch-toolbar')).not.toBeInTheDocument()
    await u.click(screen.getByTestId('usage-column-toggle-api_key'))
    expect(screen.queryByRole('columnheader', { name: /API Key/ })).not.toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Restore recommended columns' }))
    expect(screen.getByRole('columnheader', { name: /API Key/ })).toBeInTheDocument()
    expect(screen.getByTestId('ip-geo-batch-toolbar')).toBeInTheDocument()
    await u.click(screen.getByTestId('usage-column-settings'))
    await u.keyboard('{Escape}')
    expect(screen.queryByTestId('usage-column-menu')).not.toBeInTheDocument()
    await u.click(screen.getByTestId('usage-column-settings'))
    fireEvent.click(document.body)
    expect(screen.queryByTestId('usage-column-menu')).not.toBeInTheDocument()
  })

  it('keeps error-tab columns independent and restores their own recommended set', async () => {
    const u = userEvent.setup()
    await mount()
    await screen.findByText('gpt-5')
    await u.click(screen.getByRole('tab', { name: 'Error Requests' }))
    await screen.findByText('too many requests')
    await u.click(screen.getByTestId('usage-column-settings'))
    expect(screen.queryByTestId('usage-column-toggle-status')).not.toBeInTheDocument()
    await u.click(screen.getByTestId('usage-column-toggle-endpoint'))
    expect(await screen.findByRole('columnheader', { name: 'Endpoint' })).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Restore recommended columns' }))
    expect(screen.queryByRole('columnheader', { name: 'Endpoint' })).not.toBeInTheDocument()
    await u.click(screen.getByTestId('usage-column-toggle-endpoint'))
    expect(await screen.findByRole('columnheader', { name: 'Endpoint' })).toBeInTheDocument()
  })

  it('does not show the geo toolbar when no IP values exist without the empty-show flag', async () => {
    mocks.errors.mockResolvedValue({ items: [{ ...errorRow, client_ip: null }], total: 1, page: 1, page_size: 20, pages: 1 })
    const u = userEvent.setup()
    await mount()
    await screen.findByText('gpt-5')
    await u.click(screen.getByRole('tab', { name: 'Error Requests' }))
    await screen.findByText('too many requests')
    expect(screen.queryByTestId('ip-geo-batch-toolbar')).not.toBeInTheDocument()
  })
})

describe('UsagePage error-request tab', () => {
  it('applies key, model, category and status filters with exact request parameters', async () => {
    mocks.errors.mockResolvedValue({ items: [errorRow, { ...errorRow, id: 10, model: 'claude-4', message: 'model quota error' }], total: 40, page: 1, page_size: 20, pages: 2 })
    const u = userEvent.setup()
    await mount()
    await screen.findByText('gpt-5')
    await u.click(screen.getByRole('tab', { name: 'Error Requests' }))
    await screen.findByText('too many requests')
    const filters = within(document.querySelector('.usage-filter-fields.filter-bar') as HTMLElement).getAllByRole('combobox')
    await u.click(filters[0])
    await u.click(await screen.findByRole('option', { name: 'Primary' }))
    await waitFor(() => expect(mocks.errors.mock.calls.at(-1)?.[0]).toMatchObject({ page: 1, api_key_id: 1 }))
    await u.click(filters[1])
    await u.click(await screen.findByRole('option', { name: 'claude-4' }))
    await waitFor(() => expect(mocks.errors.mock.calls.at(-1)?.[0]).toMatchObject({ page: 1, model: 'claude-4' }))
    await u.click(filters[2])
    await u.click(await screen.findByRole('option', { name: 'Rate limited' }))
    await waitFor(() => expect(mocks.errors.mock.calls.at(-1)?.[0]).toMatchObject({ page: 1, category: 'rate_limit' }))
    await u.click(filters[3])
    await u.click(await screen.findByRole('option', { name: '429' }))
    await waitFor(() => expect(mocks.errors.mock.calls.at(-1)?.[0]).toMatchObject({ page: 1, status_code: 429, model: 'claude-4', category: 'rate_limit', api_key_id: 1 }))
    const modelOptions = within(document.querySelector('.usage-filter-fields.filter-bar') as HTMLElement).getAllByRole('combobox')[1]
    fireEvent.click(modelOptions)
    expect(screen.getAllByRole('option', { name: 'claude-4' }).length).toBeGreaterThan(0)
  })

  it('sorts status through status_code, paginates, resizes and resets error filters', async () => {
    mocks.errors.mockResolvedValue({ items: [errorRow], total: 40, page: 1, page_size: 20, pages: 2 })
    const u = userEvent.setup()
    await mount()
    await screen.findByText('gpt-5')
    await u.click(screen.getByRole('tab', { name: 'Error Requests' }))
    await screen.findByText('too many requests')
    await u.click(screen.getByRole('columnheader', { name: /Status/ }))
    await waitFor(() => expect(mocks.errors.mock.calls.at(-1)?.[0]).toMatchObject({ sort_by: 'status_code', sort_order: 'asc', page: 1 }))
    await u.click(screen.getAllByRole('button', { name: 'Go to page 2' })[0])
    await waitFor(() => expect(mocks.errors.mock.calls.at(-1)?.[0]).toMatchObject({ page: 2 }))
    const perPage = screen.getByRole('combobox', { name: 'Per page' })
    await u.click(perPage)
    await u.click(await screen.findByRole('option', { name: '10' }))
    await waitFor(() => expect(mocks.errors.mock.calls.at(-1)?.[0]).toMatchObject({ page: 1, page_size: 10 }))
    await u.click(screen.getByRole('button', { name: 'Reset' }))
    await waitFor(() => expect(mocks.errors.mock.calls.at(-1)?.[0]).toMatchObject({ page: 1, page_size: 10, model: undefined, category: undefined, api_key_id: undefined, status_code: undefined }))
  })

  it('retains loaded rows when switching tabs and reports a failed error-request load', async () => {
    const showError = vi.spyOn(useAppStore.getState(), 'showError')
    const u = userEvent.setup()
    const first = await mount()
    await screen.findByText('gpt-5')
    await u.click(screen.getByRole('tab', { name: 'Error Requests' }))
    await screen.findByText('too many requests')
    expect(mocks.errors).toHaveBeenCalledTimes(1)
    await u.click(screen.getByRole('tab', { name: 'Usage' }))
    await u.click(screen.getByRole('tab', { name: 'Error Requests' }))
    expect(mocks.errors).toHaveBeenCalledTimes(1)
    await u.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(mocks.errors).toHaveBeenCalledTimes(2))
    expect(mocks.query).toHaveBeenCalledTimes(2)
    first.unmount()

    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.errors.mockRejectedValueOnce(new Error('offline'))
    const view = await mount()
    await screen.findByText('gpt-5')
    await u.click(within(view.container).getByRole('tab', { name: 'Error Requests' }))
    await waitFor(() => expect(showError).toHaveBeenCalledWith('Failed to load error requests'))
    expect(screen.getByText('No error requests')).toBeInTheDocument()
  })

  it('refreshes the error list from the usage-tab reset when the error tab is active', async () => {
    const u = userEvent.setup()
    await mount()
    await screen.findByText('gpt-5')
    await u.click(screen.getByRole('tab', { name: 'Error Requests' }))
    await screen.findByText('too many requests')
    await u.click(screen.getByRole('button', { name: 'Reset' }))
    await waitFor(() => expect(mocks.errors.mock.calls.length).toBeGreaterThanOrEqual(2))
  })
})
