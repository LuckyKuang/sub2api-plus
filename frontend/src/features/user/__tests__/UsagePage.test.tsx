import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useAppStore } from '@/stores/app'
import UsagePage from '../UsagePage'
import { deferred, renderUser, testKey, testSettings } from './helpers'

const mocks = vi.hoisted(() => ({ query: vi.fn(), errors: vi.fn(), detail: vi.fn(), errorDetail: vi.fn(), keys: vi.fn(), groups: vi.fn(), geoEntry: vi.fn(), geoFetch: vi.fn(), geoBatch: vi.fn() }))
vi.mock('@/api/usage', () => ({ getMyErrorDetail: mocks.errorDetail, usageAPI: { query: mocks.query, listMyErrorRequests: mocks.errors, getById: mocks.detail, getMyErrorDetail: mocks.errorDetail } }))
vi.mock('@/api/keys', () => ({ keysAPI: { list: mocks.keys } }))
vi.mock('@/api/groups', () => ({ default: { getAvailable: mocks.groups }, userGroupsAPI: { getAvailable: mocks.groups } }))
vi.mock('@/utils/ipGeoLookup', () => ({ getEntry: mocks.geoEntry, fetchOne: mocks.geoFetch, fetchBatch: mocks.geoBatch }))

const log = { id: 1, api_key_id: 1, model: 'gpt-5', input_tokens: 10, output_tokens: 20, total_cost: 0.01, actual_cost: 0.02, created_at: '2026-01-01T00:00:00Z', stream: false, api_key: testKey, ip_address: '8.8.8.8', reasoning_effort: 'high' }
const errorRow = {
  id: 9, created_at: '2026-01-01T00:00:00Z', model: 'gpt-5', key_name: 'Primary', key_deleted: false,
  group_name: 'Standard', inbound_endpoint: '/v1/chat/completions', client_ip: '8.8.8.8',
  category: 'rate_limit', status_code: 429, message: 'too many requests', platform: 'openai', request_type: 'sync', stream: false,
}
beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear()
  mocks.query.mockResolvedValue({ items: [log], total: 1, page: 1, page_size: 20, pages: 1 })
  mocks.errors.mockResolvedValue({ items: [errorRow], total: 1, page: 1, page_size: 20, pages: 1 })
  mocks.detail.mockResolvedValue(log)
  mocks.errorDetail.mockResolvedValue({ ...errorRow, error_body: '{"error":"rate limited"}', upstream_status_code: 429 })
  mocks.keys.mockResolvedValue({ items: [testKey], total: 1, page: 1, pages: 1 }); mocks.groups.mockResolvedValue([])
  mocks.geoEntry.mockReturnValue({ status: 'idle' }); mocks.geoFetch.mockResolvedValue(undefined); mocks.geoBatch.mockResolvedValue(true)
  useAppStore.setState({ cachedPublicSettings: { ...testSettings, allow_user_view_error_requests: true } })
})

describe('UsagePage port parity', () => {
  it('renders request metadata beneath the model and hides the user agent column by default', async () => {
    await renderUser(<UsagePage />)
    expect(await screen.findByText('gpt-5')).toBeInTheDocument()
    expect(screen.getByTestId('usage-model-metadata')).toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'User Agent' })).not.toBeInTheDocument()
    expect(screen.getByText('Primary')).toBeInTheDocument()
  })

  it('pins subsequent pages to the first response snapshot until refresh', async () => {
    const u = userEvent.setup()
    mocks.query.mockResolvedValue({ items: [log], total: 75, page: 1, pages: 4, page_size: 20, snapshot_max_id: 40 })
    await renderUser(<UsagePage />)
    await screen.findByText('gpt-5')
    expect(mocks.query.mock.calls[0][0].snapshot_max_id).toBe('new')
    await u.click(screen.getAllByRole('button', { name: 'Go to page 2' })[0])
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ page: 2, snapshot_max_id: 40 }))
    await u.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ page: 2, snapshot_max_id: 'new' }))
  })

  it('keeps the column menu choices, ignores created_at, and restores recommended columns', async () => {
    const u = userEvent.setup(); await renderUser(<UsagePage />)
    await screen.findByText('gpt-5')
    await u.click(screen.getByTestId('usage-column-settings'))
    expect(screen.getByTestId('usage-column-menu')).toBeInTheDocument()
    expect(screen.queryByTestId('usage-column-toggle-created_at')).not.toBeInTheDocument()
    await u.click(screen.getByTestId('usage-column-toggle-api_key'))
    expect(screen.queryByRole('columnheader', { name: /API Key/ })).not.toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Restore recommended columns' }))
    expect(screen.getByRole('columnheader', { name: /API Key/ })).toBeInTheDocument()
  })

  it('switches to error requests, renders compact badges and opens the detail sheet', async () => {
    const u = userEvent.setup(); await renderUser(<UsagePage />)
    await screen.findByText('gpt-5')
    await u.click(screen.getByRole('tab', { name: 'Error Requests' }))
    expect(await screen.findByText('too many requests')).toBeInTheDocument()
    expect(screen.getAllByText('429').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByText('429'))
    expect(await screen.findByText('{"error":"rate limited"}')).toBeInTheDocument()
  })

  it('ignores a stale error-records response after a newer request completes', async () => {
    const first = deferred<{ items: never[]; total: number }>()
    mocks.errors.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ items: [errorRow], total: 1, page: 1, page_size: 20, pages: 1 })
    const u = userEvent.setup(); await renderUser(<UsagePage />)
    await screen.findByText('gpt-5')
    await u.click(screen.getByRole('tab', { name: 'Error Requests' }))
    await u.click(screen.getByRole('button', { name: 'Reset' }))
    expect(await screen.findByText('too many requests')).toBeInTheDocument()
    first.resolve({ items: [], total: 0 })
    await waitFor(() => expect(screen.getByText('too many requests')).toBeInTheDocument())
  })

  it('hides the error tab when the setting is disabled and shows the advanced filters', async () => {
    useAppStore.setState({ cachedPublicSettings: { ...testSettings, allow_user_view_error_requests: false } })
    const u = userEvent.setup(); await renderUser(<UsagePage />)
    await screen.findByText('gpt-5')
    expect(screen.queryByRole('tab', { name: 'Error Requests' })).not.toBeInTheDocument()
    await u.click(screen.getByTestId('usage-advanced-toggle'))
    expect(screen.getByTestId('usage-advanced-filters')).toBeInTheDocument()
    expect(screen.getByText('Billing Type')).toBeInTheDocument()
  })

  it('offers the batch geo action in the date toolbar', async () => {
    mocks.geoEntry.mockReturnValue({ status: 'idle' })
    const u = userEvent.setup(); await renderUser(<UsagePage />)
    await screen.findByText('gpt-5')
    const toolbar = screen.getByTestId('ip-geo-batch-toolbar')
    await u.click(within(toolbar).getByRole('button'))
    expect(mocks.geoBatch).toHaveBeenCalledWith(['8.8.8.8'])
  })
})
