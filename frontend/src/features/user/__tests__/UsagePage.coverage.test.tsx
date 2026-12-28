import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useAppStore } from '@/stores/app'
import UsagePage from '../UsagePage'
import { renderUser, testKey, testSettings } from './helpers'

const mocks = vi.hoisted(() => ({ query: vi.fn(), errors: vi.fn(), detail: vi.fn(), errorDetail: vi.fn(), keys: vi.fn(), groups: vi.fn(), geoEntry: vi.fn(), geoFetch: vi.fn(), geoBatch: vi.fn() }))
vi.mock('@/api/usage', () => ({ getMyErrorDetail: mocks.errorDetail, usageAPI: { query: mocks.query, listMyErrorRequests: mocks.errors, getById: mocks.detail, getMyErrorDetail: mocks.errorDetail } }))
vi.mock('@/api/keys', () => ({ keysAPI: { list: mocks.keys } }))
vi.mock('@/api/groups', () => ({ default: { getAvailable: mocks.groups }, userGroupsAPI: { getAvailable: mocks.groups } }))
vi.mock('@/utils/ipGeoLookup', () => ({ getEntry: mocks.geoEntry, fetchOne: mocks.geoFetch, fetchBatch: mocks.geoBatch }))

const log = { id: 1, api_key_id: 1, model: 'gpt-5', input_tokens: 10, output_tokens: 20, cache_read_tokens: 0, cache_creation_tokens: 0, total_cost: 0.01, actual_cost: 0.02, created_at: '2026-01-01T00:00:00Z', stream: false, api_key: testKey, ip_address: '8.8.8.8', reasoning_effort: 'high', rate_multiplier: 1 }
const errorRow = { id: 9, created_at: '2026-01-01T00:00:00Z', model: 'gpt-5', key_name: 'Primary', key_deleted: false, group_name: 'Standard', inbound_endpoint: '/v1/chat/completions', client_ip: '8.8.8.8', category: 'rate_limit', status_code: 429, message: 'too many requests', platform: 'openai', request_type: 2, stream: true }
const today = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  localStorage.clear()
  mocks.query.mockResolvedValue({ items: [log], total: 1, page: 1, page_size: 20, pages: 1 })
  mocks.errors.mockResolvedValue({ items: [errorRow], total: 1, page: 1, page_size: 20, pages: 1 })
  mocks.keys.mockResolvedValue({ items: [testKey], total: 1, page: 1, pages: 1 })
  mocks.groups.mockResolvedValue([{ id: 2, name: 'Standard', platform: 'openai' }])
  mocks.geoEntry.mockReturnValue({ status: 'idle' })
  mocks.geoFetch.mockResolvedValue(undefined)
  mocks.geoBatch.mockResolvedValue(true)
  useAppStore.setState({ cachedPublicSettings: { ...testSettings, allow_user_view_error_requests: true, subscription_enabled: true } })
})

describe('UsagePage coverage', () => {
  it('applies a date range preset and sends websocket and every advanced billing filter', async () => {
    const u = userEvent.setup()
    await renderUser(<UsagePage />)
    await screen.findByText('gpt-5')
    const picker = document.querySelector('.usage-date .date-picker-trigger') as HTMLElement
    await u.click(picker)
    const presets = Array.from(document.querySelectorAll<HTMLElement>('.date-picker-preset'))
    await u.click(presets[0]!)
    await u.click(document.querySelector<HTMLElement>('.date-picker-apply')!)
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ start_date: today(), end_date: today(), page: 1 }))

    const filters = within(screen.getByTestId('usage-primary-filters')).getAllByRole('combobox')
    await u.click(filters[3]!)
    await u.click(await screen.findByRole('option', { name: 'WS' }))
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ request_type: 'ws_v2', page: 1 }))

    await u.click(screen.getByTestId('usage-advanced-toggle'))
    const panel = screen.getByTestId('usage-advanced-filters')
    const advanced = () => within(panel).getAllByRole('combobox')
    await u.click(advanced()[1]!)
    await u.click(await screen.findByRole('option', { name: 'Balance' }))
    await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ billing_type: 0, page: 1 }))
    for (const [label, value] of [['Token', 'token'], ['Per Request', 'per_request'], ['Video', 'video']] as const) {
      await u.click(advanced()[2]!)
      await u.click(await screen.findByRole('option', { name: label }))
      await waitFor(() => expect(mocks.query.mock.calls.at(-1)?.[0]).toMatchObject({ billing_mode: value }))
    }
  })

  it('falls back to recommended error columns for corrupt storage and resets error rows from the usage tab', async () => {
    localStorage.setItem('user-usage-error-hidden-columns:7:self', '{bad-json')
    const u = userEvent.setup()
    await renderUser(<UsagePage />)
    await screen.findByText('gpt-5')
    await u.click(screen.getByRole('tab', { name: 'Error Requests' }))
    await waitFor(() => expect(mocks.errors).toHaveBeenCalledTimes(1))
    await u.click(screen.getByTestId('usage-column-settings'))
    expect(screen.queryByTestId('usage-column-toggle-status')).not.toBeInTheDocument()
    await u.click(screen.getByTestId('usage-column-toggle-endpoint'))
    expect(await screen.findByRole('columnheader', { name: 'Endpoint' })).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Restore recommended columns' }))
    await u.click(screen.getByRole('tab', { name: 'Usage' }))
    const callsBefore = mocks.errors.mock.calls.length
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reset' })) })
    expect(mocks.errors.mock.calls.length).toBe(callsBefore)
    await u.click(screen.getByRole('tab', { name: 'Error Requests' }))
    await waitFor(() => expect(mocks.errors.mock.calls.length).toBeGreaterThan(callsBefore))
  })
})
