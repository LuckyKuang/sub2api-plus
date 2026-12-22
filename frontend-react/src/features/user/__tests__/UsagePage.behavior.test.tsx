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

async function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(blob)
  })
}

describe('UsagePage record modes, filters and keys', () => {
  it('preserves historical filters, dates, pagination and column drafts between record modes', async () => {
    mocks.query.mockResolvedValue({ items: [log], total: 100, page: 1, page_size: 20, pages: 5 })
    const u = userEvent.setup()
    await mount()
    await screen.findByText('gpt-5')
    const primary = within(screen.getByTestId('usage-primary-filters')).getAllByRole('combobox')
    await u.click(primary[1])
    await u.click(await screen.findByRole('option', { name: 'gpt-5' }))
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ model: 'gpt-5', page: 1 }))

    fireEvent.click(document.querySelector('.date-picker-trigger') as HTMLElement)
    fireEvent.click(screen.getByRole('button', { name: 'Today' }))
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ model: 'gpt-5', page: 1 }))
    const dates = { start_date: mocks.query.mock.calls.at(-1)?.[0].start_date, end_date: mocks.query.mock.calls.at(-1)?.[0].end_date }
    expect(dates.start_date).toBe(dates.end_date)
    const dateLabel = document.querySelector('.date-picker-value')?.textContent

    await u.click(screen.getAllByRole('button', { name: 'Go to page 4' })[0])
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ page: 4, model: 'gpt-5', ...dates }))
    await u.click(screen.getByTestId('usage-column-settings'))
    await u.click(screen.getByTestId('usage-column-toggle-model'))
    fireEvent.click(document.body)
    expect(screen.queryByRole('columnheader', { name: /Model/ })).not.toBeInTheDocument()
    const calls = mocks.query.mock.calls.length

    for (const tab of ['Error Requests', 'Usage']) {
      await u.click(screen.getByRole('tab', { name: tab }))
      await waitFor(() => expect(screen.getByTestId('usage-records-panel')).toBeVisible())
    }
    expect(mocks.query).toHaveBeenCalledTimes(calls)
    expect(within(screen.getByTestId('usage-primary-filters')).getAllByRole('combobox')[1].querySelector('.select-value')?.textContent).toBe('gpt-5')
    expect(document.querySelector('.date-picker-value')?.textContent).toBe(dateLabel)
    expect(document.querySelector('.pagination-desktop [aria-current="page"]')?.textContent).toBe('4')
    expect(screen.queryByRole('columnheader', { name: /Model/ })).not.toBeInTheDocument()
  }, 15_000)

  it('shows only the selected historical or error list with appropriate date controls', async () => {
    const u = userEvent.setup()
    await mount()
    await screen.findByText('gpt-5')
    expect(screen.getAllByRole('tablist')).toHaveLength(1)
    expect(screen.queryByTestId('live-panel')).not.toBeInTheDocument()
    for (let cycle = 0; cycle < 2; cycle++) {
      for (const tab of ['Error Requests', 'Usage']) {
        await u.click(screen.getByRole('tab', { name: tab }))
        await waitFor(() => expect(screen.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true'))
        if (tab === 'Error Requests') expect(await screen.findByText('too many requests')).toBeInTheDocument()
        else expect(screen.queryByText('too many requests')).not.toBeInTheDocument()
        expect(screen.getByTestId('usage-date-range')).toBeVisible()
        expect(screen.getAllByTestId('usage-column-settings')).toHaveLength(1)
      }
    }
    expect(screen.queryByTestId('usage-charts-panel')).not.toBeInTheDocument()
  }, 15_000)

  it('refreshes history only on demand', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    try {
      await mount()
      await screen.findByText('gpt-5')
      expect(document.querySelector('.usage-history-refresh')).toBeNull()
      expect(screen.getAllByRole('button', { name: 'Refresh' })).toHaveLength(1)
      expect(screen.getAllByRole('button', { name: 'Reset' })).toHaveLength(1)
      expect(mocks.query).toHaveBeenCalledTimes(1)
      mocks.query.mockClear()
      mocks.query.mockResolvedValue({ items: [{ ...log, id: 2, model: 'new-model' }, log], total: 2, page: 1, page_size: 20, pages: 1 })
      await act(async () => { await vi.advanceTimersByTimeAsync(180_000) })
      expect(mocks.query).not.toHaveBeenCalled()
      expect(screen.queryByText('new-model')).not.toBeInTheDocument()
      await u.click(screen.getByRole('button', { name: 'Refresh' }))
      await waitFor(() => expect(mocks.query).toHaveBeenCalledTimes(1))
      expect(mocks.query).toHaveBeenCalledWith(expect.objectContaining({ snapshot_max_id: 'new' }), expect.anything())
      expect(await screen.findByText('new-model')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  }, 15_000)

  it('opens the historical list immediately and loads no redundant statistics', async () => {
    await mount()
    await screen.findByText('gpt-5')
    expect(screen.getByRole('columnheader', { name: /Latency/ })).toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: /Service Tier/ })).not.toBeInTheDocument()
    expect(mocks.query).toHaveBeenCalled()
    expect(screen.getByTestId('usage-records-panel')).toBeVisible()
    expect(screen.queryByTestId('usage-charts-panel')).not.toBeInTheDocument()
    expect(document.querySelector('.workspace-tabs')).toBeNull()
    expect(document.body.textContent).not.toContain('Granularity')
    expect(mocks.keys).toHaveBeenCalledTimes(1)
    expect(mocks.keys).toHaveBeenCalledWith(1, 100)
    expect(mocks.groups).toHaveBeenCalled()
    expect(mocks.errors).not.toHaveBeenCalled()
  })

  it('keeps the historical pagination card outside the table when no records match', async () => {
    mocks.query.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20, pages: 0 })
    await mount()
    expect(await screen.findByText('No usage records found. Try adjusting your filters.')).toBeInTheDocument()
    const pager = document.querySelector('.pagination-container')!
    expect(pager).toBeTruthy()
    expect(pager.classList.contains('workspace-fixed')).toBe(true)
    expect(document.querySelector('.pagination-desktop')?.textContent).toContain('0')
    expect(pager.closest('.workspace-table-card')).toBeNull()
  })

  it('suggests loaded models and filters an off-page model without a statistics request', async () => {
    const u = userEvent.setup()
    await mount()
    await screen.findByText('gpt-5')
    const primary = within(screen.getByTestId('usage-primary-filters')).getAllByRole('combobox')
    await u.click(primary[1])
    expect(screen.getByRole('option', { name: 'gpt-5' })).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('Search...'), { target: { value: 'off-page-model' } })
    fireEvent.click(await screen.findByRole('option', { name: 'Search "off-page-model"' }))
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ model: 'off-page-model', page: 1 }))
    await u.click(within(screen.getByTestId('usage-primary-filters')).getAllByRole('combobox')[1])
    expect(screen.getByRole('option', { name: 'off-page-model' })).toBeInTheDocument()
    fireEvent.click(document.body)
    mocks.query.mockClear()
    await u.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(mocks.query).toHaveBeenLastCalledWith(expect.objectContaining({ model: 'off-page-model' }), expect.anything()))
    const clear = document.querySelector('.select-clear') as HTMLElement
    expect(clear).toBeTruthy()
    fireEvent.click(clear)
    await waitFor(() => expect(mocks.query).toHaveBeenLastCalledWith(expect.objectContaining({ model: null, page: 1 }), expect.anything()))
  }, 15_000)

  it('includes API keys after the first page in both record filters and queries by the selected key', async () => {
    const firstPageKeys = Array.from({ length: 100 }, (_, index) => ({ id: index + 1, name: `key-${index + 1}` }))
    const laterKey = { id: 101, name: 'key-from-second-page' }
    mocks.keys.mockResolvedValueOnce({ items: firstPageKeys, total: 101, page: 1, page_size: 100, pages: 2 })
      .mockResolvedValueOnce({ items: [laterKey], total: 101, page: 2, page_size: 100, pages: 2 })
    const u = userEvent.setup()
    await mount()
    await screen.findByText('gpt-5')
    await waitFor(() => expect(mocks.keys.mock.calls).toEqual([[1, 100], [2, 100]]))
    const usageKey = within(screen.getByTestId('usage-primary-filters')).getAllByRole('combobox')[0]
    await u.click(usageKey)
    expect(screen.getAllByRole('option')).toHaveLength(102)
    expect(screen.getByRole('option', { name: laterKey.name })).toBeInTheDocument()
    await u.click(screen.getByRole('option', { name: laterKey.name }))
    await waitFor(() => expect(mocks.query).toHaveBeenLastCalledWith(expect.objectContaining({ api_key_id: laterKey.id, page: 1 }), expect.anything()))

    await u.click(screen.getByRole('tab', { name: 'Error Requests' }))
    await screen.findByText('too many requests')
    const errorFilters = within(document.querySelector('.usage-filter-fields.filter-bar') as HTMLElement).getAllByRole('combobox')
    await u.click(errorFilters[0])
    expect(screen.getAllByRole('option')).toHaveLength(102)
    expect(screen.getByRole('option', { name: laterKey.name })).toBeInTheDocument()
    await u.click(screen.getByRole('option', { name: laterKey.name }))
    await waitFor(() => expect(mocks.errors).toHaveBeenLastCalledWith(expect.objectContaining({ api_key_id: laterKey.id, page: 1 })))
    expect(mocks.keys).toHaveBeenCalledTimes(2)
  }, 15_000)

  it('filters local security audit refusals through the user usage API', async () => {
    const u = userEvent.setup()
    await mount()
    await screen.findByText('gpt-5')
    await u.click(screen.getByRole('tab', { name: 'Error Requests' }))
    await screen.findByText('too many requests')
    const filters = within(document.querySelector('.usage-filter-fields.filter-bar') as HTMLElement).getAllByRole('combobox')
    await u.click(filters[2])
    await u.click(await screen.findByRole('option', { name: 'Security audit refusal' }))
    await waitFor(() => expect(mocks.errors).toHaveBeenLastCalledWith(expect.objectContaining({ category: 'security_audit', page: 1 })))
  })

  it('does not request another API key page when the user has no keys', async () => {
    mocks.keys.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 100, pages: 0 })
    const u = userEvent.setup()
    await mount()
    await screen.findByText('gpt-5')
    await waitFor(() => expect(mocks.keys.mock.calls).toEqual([[1, 100]]))
    await u.click(within(screen.getByTestId('usage-primary-filters')).getAllByRole('combobox')[0])
    const options = screen.getAllByRole('option')
    expect(options).toHaveLength(1)
    expect(options[0]).toHaveTextContent('All API Keys')
    expect(mocks.groups).toHaveBeenCalled()
  })
})

describe('UsagePage CSV export snapshots', () => {
  beforeEach(() => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  })

  it('exports csv with current filters and without admin-only fields', async () => {
    const success = vi.spyOn(useAppStore.getState(), 'showSuccess')
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:usage-export')
    const u = userEvent.setup()
    const exportLog = {
      ...log, model: 'gpt-5.4', request_id: 'req-user-export', actual_cost: 0.092883, total_cost: 0.092883,
      rate_multiplier: 1, first_byte_ms: 3, timing_version: 1, first_token_ms: 12, last_token_ms: 300,
      first_output_ms: 12, first_output_kind: 'text', duration_ms: 345, input_tokens: 4057, output_tokens: 101,
      cache_read_tokens: 278272, cache_creation_tokens: 4, image_count: 0, billing_mode: 'token', request_type: 'sync', stream: false,
      api_key: { ...testKey, name: 'demo-key' }, ip_address: '203.0.113.10',
    }
    const second = { ...exportLog, id: 2, request_type: 'stream', stream: true, output_tokens: 550, is_complete: false, duration_ms: 10000 }
    mocks.query.mockImplementation(async (params: { page_size?: number }) => params.page_size === 1000
      ? { items: [exportLog, second], total: 2, page: 1, page_size: 1000 }
      : { items: [exportLog], total: 1, page: 1, page_size: 20, pages: 1 })
    await mount()
    await screen.findByText('gpt-5.4')
    await u.click(screen.getByTestId('usage-advanced-toggle'))
    const advanced = within(screen.getByTestId('usage-advanced-filters')).getAllByRole('combobox')
    await u.click(advanced[0])
    await u.click(await screen.findByRole('option', { name: 'Compaction Only' }))
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ native_compaction_v2: true }))
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }))
    await waitFor(() => expect(success).toHaveBeenCalledWith('Usage data exported successfully'))
    expect(mocks.query).toHaveBeenCalledWith(expect.objectContaining({
      page_size: 1000, sort_by: 'created_at', sort_order: 'desc', native_compaction_v2: true,
    }))
    expect(create).toHaveBeenCalledTimes(1)
    const blob = create.mock.calls[0][0] as Blob
    const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as ArrayBuffer)
      reader.onerror = () => reject(reader.error)
      reader.readAsArrayBuffer(blob)
    })
    const bytes = new Uint8Array(buffer)
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xEF, 0xBB, 0xBF])
    const csv = await readBlob(blob)
    expect(csv.startsWith('Time,API Key Name,Model,')).toBe(true)
    const header = csv.replace(/^\uFEFF/, '').split('\n')[0]
    expect(header).toBe('Time,API Key Name,Model,Reasoning Effort,Inbound Endpoint,IP Address,Type,Billing Mode,Input Tokens,Output Tokens,Cache Read Tokens,Cache Creation Tokens,Rate Multiplier,Billed Cost,Original Cost,First Byte (ms),First Token (ms),First Output (ms),First Output Kind,Duration (ms),Average TPS,Average TPS note')
    expect(csv).toContain('203.0.113.10')
    expect(csv).toContain('Billed Cost')
    expect(csv).toContain('Original Cost')
    expect(csv).not.toContain('Upstream Endpoint')
    expect(csv).not.toContain('account_cost')
    expect(csv).not.toContain('account_rate_multiplier')
    expect(csv).toContain('gpt-5.4')
  }, 15_000)

  it('keeps the initial filters, sort, and filename while exporting multiple pages', async () => {
    const success = vi.spyOn(useAppStore.getState(), 'showSuccess')
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:usage-export')
    let filename = ''
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { filename = (this as HTMLAnchorElement).download })
    const pageResponse = { items: [log], total: 1001, pages: 2 }
    mocks.query.mockResolvedValue({ ...pageResponse, page: 1, page_size: 20 })
    const u = userEvent.setup()
    await mount()
    await screen.findByText('gpt-5')
    fireEvent.click(document.querySelector('.date-picker-trigger') as HTMLElement)
    fireEvent.click(screen.getByRole('button', { name: 'Today' }))
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(mocks.query.mock.calls.length).toBeGreaterThanOrEqual(2))

    let resolveFirstPage!: (value: typeof pageResponse) => void
    const firstPage = new Promise<typeof pageResponse>(resolve => { resolveFirstPage = resolve })
    mocks.query.mockReset()
    mocks.query.mockImplementation((params: { page_size?: number; page?: number }, options?: unknown) => {
      if (params.page_size === 1000 && options === undefined) {
        return params.page === 1 ? firstPage : Promise.resolve(pageResponse)
      }
      return Promise.resolve({ ...pageResponse, page: params.page ?? 1, page_size: params.page_size ?? 20 })
    })
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }))
    await waitFor(() => expect(mocks.query.mock.calls.some(call => call.length === 1)).toBe(true))
    const initialParams = { ...mocks.query.mock.calls.find(call => call.length === 1)![0] }
    expect(initialParams).toMatchObject({ page: 1, page_size: 1000, sort_by: 'created_at', sort_order: 'desc' })

    const primary = within(screen.getByTestId('usage-primary-filters')).getAllByRole('combobox')
    await u.click(primary[0])
    await u.click(await screen.findByRole('option', { name: 'Primary' }))
    fireEvent.click(document.querySelector('.date-picker-trigger') as HTMLElement)
    fireEvent.click(screen.getByRole('button', { name: 'Yesterday' }))
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    await u.click(screen.getByRole('columnheader', { name: /Model/ }))
    await waitFor(() => expect(mocks.query.mock.calls.some(call => call.length === 2 && call[0]?.api_key_id === 1 && call[0]?.sort_by === 'model')).toBe(true))

    await act(async () => resolveFirstPage(pageResponse))
    await waitFor(() => expect(success).toHaveBeenCalledWith('Usage data exported successfully'))
    const exportCalls = mocks.query.mock.calls.filter(call => call.length === 1)
    expect(exportCalls).toEqual([[initialParams], [{ ...initialParams, page: 2 }]])
    expect(filename).toBe(`usage_${initialParams.start_date}_to_${initialParams.end_date}.csv`)
    expect(error).not.toHaveBeenCalled()
  }, 15_000)

  it('exports historical image rows with image billing mode derived from image_count', async () => {
    const success = vi.spyOn(useAppStore.getState(), 'showSuccess')
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:usage-export')
    const imageLog = {
      ...log, request_id: 'req-user-export-legacy-image', model: 'gpt-image-2', billing_mode: null, image_count: 1,
      input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_creation_tokens: 0,
      input_cost: 0, output_cost: 0, cache_creation_cost: 0, cache_read_cost: 0, actual_cost: 0.2, total_cost: 0.2,
      ip_address: null,
    }
    mocks.query.mockImplementation(async (params: { page_size?: number }) => params.page_size === 1000
      ? { items: [imageLog], total: 1, page: 1, page_size: 1000 }
      : { items: [imageLog], total: 1, page: 1, page_size: 20, pages: 1 })
    await mount()
    await screen.findByText('gpt-image-2')
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }))
    await waitFor(() => expect(success).toHaveBeenCalledWith('Usage data exported successfully'))
    const csv = await readBlob(create.mock.calls[0][0] as Blob)
    const [header, row] = csv.slice(1).split('\n')
    expect(header).toContain('Billing Mode')
    expect(row.split(',')[7]).toBe('Image')
    expect(csv).not.toContain(',Token,0,0,0,0,')
  }, 15_000)
})
