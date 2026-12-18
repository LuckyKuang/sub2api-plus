import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/stores/app'
import type { Group } from '@/types'
import { authAPI } from '@/api/auth'
import KeysPage from '../KeysPage'
import { deferred, renderUser, testKey, testSettings } from './helpers'

const mocks = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn(), getById: vi.fn(), bulkUpdate: vi.fn(), remove: vi.fn(), usage: vi.fn(), groups: vi.fn(), rates: vi.fn(), native: vi.fn(), quotes: vi.fn(), settings: vi.fn() }))
vi.mock('@/api/keys', () => ({ keysAPI: { list: mocks.list, create: mocks.create, update: mocks.update, getById: mocks.getById, bulkUpdate: mocks.bulkUpdate, delete: mocks.remove, toggleStatus: mocks.update } }))
vi.mock('@/api/usage', () => ({ usageAPI: { getDashboardApiKeysUsage: mocks.usage } }))
vi.mock('@/api/groups', () => ({ default: { getAvailable: mocks.groups, getUserGroupRates: mocks.rates }, userGroupsAPI: { getAvailable: mocks.groups, getUserGroupRates: mocks.rates } }))
vi.mock('@/api/channels', async importOriginal => ({ ...await importOriginal<typeof import('@/api/channels')>(), getKeyQuotes: mocks.quotes }))
vi.mock('@/api/auth', async importOriginal => ({ ...await importOriginal<typeof import('@/api/auth')>(), getPublicSettings: mocks.settings }))
vi.mock('@/api/keyTest', async importOriginal => ({ ...await importOriginal<typeof import('@/api/keyTest')>(), fetchNativeAccess: mocks.native }))

// Requirement: column settings persist and migrate; filters/paging/sort issue
// exact requests and clear stale selection; row cells show quota/rate-limit
// boundaries and reset flows; edit/create forms validate and serialize only the
// requested fields; CC-Switch import never writes when read-only or hidden.
const group = (overrides: Record<string, unknown> = {}) => ({
  id: 2, name: 'Standard', platform: 'openai', rate_multiplier: 1, subscription_type: 'standard',
  description: 'OpenAI group', is_exclusive: false, status: 'active', peak_rate_enabled: false,
  peak_start: '', peak_end: '', peak_rate_multiplier: 1, ...overrides,
}) as unknown as Group

const groups = [
  group(),
  group({ id: 3, name: 'Claude', platform: 'anthropic', rate_multiplier: 2, description: 'Claude group' }),
  group({ id: 9, name: 'Composite', platform: 'composite', rate_multiplier: 1 }),
]

let writeText: ReturnType<typeof vi.fn>
let showError: ReturnType<typeof vi.spyOn>
let showSuccess: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.clearAllMocks()
  Object.values(mocks).forEach(mock => mock.mockReset())
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  mocks.list.mockResolvedValue({ items: [testKey], total: 1, page: 1, page_size: 20, pages: 1 })
  mocks.create.mockResolvedValue({ ...testKey, id: 2, key: 'sk-new' })
  mocks.update.mockResolvedValue(testKey)
  mocks.getById.mockResolvedValue(testKey)
  mocks.bulkUpdate.mockResolvedValue({ succeededIds: [1], failures: [] })
  mocks.remove.mockResolvedValue({ message: 'deleted' })
  mocks.usage.mockResolvedValue({ stats: { 1: { api_key_id: 1, today_actual_cost: 1.25, total_actual_cost: 5 } } })
  mocks.groups.mockResolvedValue(groups)
  mocks.rates.mockResolvedValue({ 2: 0.8 })
  mocks.quotes.mockResolvedValue({ user_rate_status: 'ok', groups: [] })
  mocks.settings.mockResolvedValue({ ...testSettings, site_name: 'Sub2API Test', hide_ccs_import_button: false })
  mocks.native.mockResolvedValue({ endpoints: ['/v1/responses'], conversion_endpoints: ['/v1/responses'], models: [] })
  vi.spyOn(authAPI, 'getPublicSettings').mockImplementation(() => mocks.settings())
  writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  vi.stubGlobal('fetch', vi.fn())
  showError = vi.spyOn(useAppStore.getState(), 'showError')
  showSuccess = vi.spyOn(useAppStore.getState(), 'showSuccess')
})
afterEach(() => { vi.restoreAllMocks() })

async function openRowAction(action: string, name = 'Primary') {
  const row = (await screen.findByText(name)).closest('tr') as HTMLElement
  fireEvent.click(within(row).getByRole('button', { name: 'More' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: action }))
}

function toggleFor(label: string, root: ParentNode = document.body) {
  const element = within(root as HTMLElement).getByText(label)
  return element.closest('div')!.querySelector('[role="switch"]') as HTMLElement
}

describe('KeysPage column preferences', () => {
  it('migrates older hidden-column versions, toggles columns and persists the current version', async () => {
    localStorage.setItem('api-key-hidden-columns', JSON.stringify(['rate_limit', 'bogus', 'name']))
    localStorage.setItem('api-key-column-settings-version', '1')
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    expect(screen.queryByRole('columnheader', { name: 'ID' })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Rate Limit' })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Last Used IP' })).not.toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: /Name/ })).toBeInTheDocument()
    expect(localStorage.getItem('api-key-column-settings-version')).toBe('3')
    fireEvent.click(screen.getByTitle('Column Settings'))
    const menu = screen.getByTitle('Column Settings').parentElement!.querySelector('div.absolute') as HTMLElement
    fireEvent.click(within(menu).getByRole('button', { name: 'Status' }))
    expect(screen.queryByRole('columnheader', { name: 'Status' })).not.toBeInTheDocument()
    fireEvent.click(within(menu).getByRole('button', { name: 'Status' }))
    expect(screen.getByRole('columnheader', { name: 'Status' })).toBeInTheDocument()
    fireEvent.click(document.body)
    expect(screen.queryByText('Column Settings', { selector: 'button span' })).toBeDefined()
  })

  it('falls back to recommended hidden columns on corrupt storage', async () => {
    localStorage.setItem('api-key-hidden-columns', '{corrupt')
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    expect(screen.queryByRole('columnheader', { name: 'ID' })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Rate Limit' })).not.toBeInTheDocument()
    expect(console.error).toHaveBeenCalled()
  })
})

describe('KeysPage filters, paging and list failures', () => {
  it('sends exact group/status filters, clears selection, sorts and changes page size', async () => {
    mocks.list.mockResolvedValue({ items: [testKey], total: 95, page: 1, page_size: 20, pages: 5 })
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select key Primary' }))
    expect(screen.getByRole('button', { name: 'Bulk Edit' })).toBeInTheDocument()
    const filterBar = document.querySelector('.filter-bar') as HTMLElement
    const combos = within(filterBar).getAllByRole('combobox')
    fireEvent.click(combos[0])
    fireEvent.click(await screen.findByRole('option', { name: 'Standard' }))
    await waitFor(() => expect(mocks.list.mock.calls.at(-1)?.[2]).toMatchObject({ group_id: 2, sort_by: 'name', sort_order: 'asc' }))
    expect(screen.queryByRole('button', { name: 'Bulk Edit' })).not.toBeInTheDocument()
    fireEvent.click(combos[1])
    fireEvent.click(await screen.findByRole('option', { name: 'Inactive' }))
    await waitFor(() => expect(mocks.list.mock.calls.at(-1)?.[2]).toMatchObject({ status: 'inactive', group_id: 2 }))
    fireEvent.click(combos[0])
    fireEvent.click(await screen.findByRole('option', { name: 'No group' }))
    await waitFor(() => expect(mocks.list.mock.calls.at(-1)?.[2]).toMatchObject({ group_id: 0, status: 'inactive' }))

    fireEvent.click(screen.getAllByRole('button', { name: 'Go to page 2' })[0])
    await waitFor(() => expect(mocks.list.mock.calls.at(-1)?.[0]).toBe(2))
    fireEvent.click(screen.getByRole('columnheader', { name: /Name/ }))
    await waitFor(() => expect(mocks.list.mock.calls.at(-1)?.[2]).toMatchObject({ sort_by: 'name', sort_order: 'desc' }))
    expect(mocks.list.mock.calls.at(-1)?.[0]).toBe(1)
    fireEvent.click(screen.getByRole('combobox', { name: 'Per page' }))
    fireEvent.click(await screen.findByRole('option', { name: '50' }))
    await waitFor(() => expect(mocks.list.mock.calls.at(-1)?.[1]).toBe(50))
    expect(localStorage.getItem('table-page-size')).toBe('50')
  })

  it('ignores a superseded list response and reports non-abort failures and option-load errors', async () => {
    const first = deferred<{ items: typeof testKey[]; total: number; page: number; page_size: number; pages: number }>()
    mocks.list.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ items: [{ ...testKey, id: 5, name: 'Fresh' }], total: 1, page: 1, page_size: 20, pages: 1 })
    const view = await renderUser(<KeysPage />)
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(1))
    const filterBar = document.querySelector('.filter-bar') as HTMLElement
    fireEvent.click(within(filterBar).getAllByRole('combobox')[0])
    fireEvent.click(await screen.findByRole('option', { name: 'Standard' }))
    await screen.findByText('Fresh')
    expect((mocks.list.mock.calls[0][3] as { signal: AbortSignal }).signal.aborted).toBe(true)
    await act(async () => first.resolve({ items: [{ ...testKey, id: 4, name: 'Stale' }], total: 1, page: 1, page_size: 20, pages: 1 }))
    expect(screen.queryByText('Stale')).not.toBeInTheDocument()
    expect(showError).not.toHaveBeenCalled()
    view.unmount()

    mocks.list.mockRejectedValueOnce(Object.assign(new Error('aborted'), { name: 'AbortError' }))
      .mockRejectedValueOnce(new Error('offline'))
    mocks.groups.mockRejectedValueOnce(new Error('groups offline'))
    mocks.rates.mockRejectedValueOnce(new Error('rates offline'))
    mocks.settings.mockRejectedValueOnce(new Error('settings offline'))
    await renderUser(<KeysPage />)
    await waitFor(() => expect(console.error).toHaveBeenCalled())
    fireEvent.click(screen.getByTitle('Refresh'))
    await waitFor(() => expect(showError).toHaveBeenCalledWith('Failed to load API keys'))
    expect(console.error).toHaveBeenCalledWith('Failed to load groups:', expect.any(Error))
    expect(console.error).toHaveBeenCalledWith('Failed to load user group rates:', expect.any(Error))
    expect(console.error).toHaveBeenCalledWith('Failed to load public settings:', expect.any(Error))
  })
})

describe('KeysPage row cells, copy and quota/rate-limit display', () => {
  it('renders quota/rate-limit boundaries, reset windows and expiration/status badges', async () => {
    localStorage.setItem('api-key-hidden-columns', '[]')
    localStorage.setItem('api-key-column-settings-version', '3')
    const now = Date.now()
    const rich = {
      ...testKey, quota: 100, quota_used: 85, current_concurrency: 2,
      rate_limit_5h: 10, usage_5h: 9, reset_5h_at: new Date(now - 1000).toISOString(),
      rate_limit_1d: 10, usage_1d: 5, reset_1d_at: new Date(now + 2 * 86400000 + 2 * 3600000).toISOString(),
      rate_limit_7d: 20, usage_7d: 16, reset_7d_at: new Date(now + 3 * 3600000).toISOString(),
      expires_at: '2000-01-01T00:00:00Z', status: 'quota_exhausted', ip_whitelist: ['1.2.3.4'], last_used_at: '2026-01-01T00:00:00Z', last_used_ip: '8.8.8.8',
    }
    mocks.list.mockResolvedValue({ items: [rich], total: 1, page: 1, page_size: 20, pages: 1 })
    mocks.usage.mockResolvedValue({ stats: { 1: { api_key_id: 1, today_actual_cost: 1.25, total_actual_cost: 5 } } })
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    await waitFor(() => expect(screen.getByText(/\$1\.2500/)).toBeInTheDocument())
    expect(screen.getByText(/\$5\.0000/)).toBeInTheDocument()
    expect(screen.getByText(/\$85\.00 \/ \$100\.00/)).toBeInTheDocument()
    expect(screen.getByText(/\$9\.00\/\$10\.00/)).toBeInTheDocument()
    expect(screen.getByText(/\$5\.00\/\$10\.00/)).toBeInTheDocument()
    expect(screen.getByText(/\$16\.00\/\$20\.00/)).toBeInTheDocument()
    expect(screen.getByText(/Resetting soon/)).toBeInTheDocument()
    expect(screen.getByText(/⟳ 2d [1-2]h/)).toBeInTheDocument()
    expect(screen.getByText(/⟳ [2-3]h [0-9]+m/)).toBeInTheDocument()
    expect(screen.getByText('Quota Exhausted')).toBeInTheDocument()
    expect(screen.getByTitle('IP restriction enabled')).toBeInTheDocument()
    expect(screen.getByText('8.8.8.8')).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
  })

  it('copies the key and clears the copied indicator after the feedback window', async () => {
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    vi.useFakeTimers()
    const copy = screen.getByTitle('Copy to clipboard')
    await act(async () => { fireEvent.click(copy); await Promise.resolve() })
    expect(writeText).toHaveBeenCalledExactlyOnceWith(testKey.key)
    expect(screen.getByTitle('Copied!')).toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(800) })
    expect(screen.getByTitle('Copy to clipboard')).toBeInTheDocument()
    vi.useRealTimers()
  })

  it('resets rate limit usage from the table and reports a rejected reset', async () => {
    localStorage.setItem('api-key-hidden-columns', '[]')
    localStorage.setItem('api-key-column-settings-version', '3')
    const rich = { ...testKey, rate_limit_5h: 10, usage_5h: 5, reset_5h_at: null }
    mocks.list.mockResolvedValue({ items: [rich], total: 1, page: 1, page_size: 20, pages: 1 })
    mocks.list.mockResolvedValue({ items: [rich], total: 1, page: 1, page_size: 20, pages: 1 })
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    fireEvent.click(await screen.findByTitle('Reset Rate Limit Usage'))
    const dialog = screen.getByRole('dialog', { name: 'Confirm Reset Rate Limit' })
    expect(dialog).toHaveTextContent('Primary')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset' }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledExactlyOnceWith(1, { reset_rate_limit_usage: true }))
    await waitFor(() => expect(showSuccess).toHaveBeenCalledWith('Rate limit usage reset successfully'))
    expect(mocks.list).toHaveBeenCalledTimes(2)

    mocks.update.mockRejectedValueOnce({ response: { data: { detail: 'reset blocked' } } })
    fireEvent.click(await screen.findByTitle('Reset Rate Limit Usage'))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Confirm Reset Rate Limit' })).getByRole('button', { name: 'Reset' }))
    await waitFor(() => expect(showError).toHaveBeenCalledWith('reset blocked'))
  })

  it('toggles key status successfully and reports deletion fallback errors', async () => {
    await renderUser(<KeysPage />)
    const row = (await screen.findByText('Primary')).closest('tr') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: 'More' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Disable' }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(1, 'inactive'))
    expect(showSuccess).toHaveBeenCalledWith('API key disabled successfully')
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2))

    mocks.remove.mockRejectedValueOnce({})
    await openRowAction('Delete')
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(showError).toHaveBeenCalledWith('Failed to delete API key'))
  })
})

describe('KeysPage edit form', () => {
  it('omits status for non-active original keys, serializes active status and clears expiration', async () => {
    const key = { ...testKey, status: 'quota_exhausted', quota: 100, quota_used: 85, expires_at: '2030-01-01T00:00:00Z', rate_limit_5h: 10, usage_5h: 5, rate_limit_1d: 20, usage_1d: 1, rate_limit_7d: 30, usage_7d: 1 }
    mocks.list.mockResolvedValue({ items: [key], total: 1, page: 1, page_size: 20, pages: 1 })
    const u = await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    await openRowAction('Edit')
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Current expiration')
    expect(dialog).toHaveTextContent('$85.0000')
    const name = dialog.querySelector('input[data-tour="key-form-name"]') as HTMLInputElement
    fireEvent.change(name, { target: { value: 'Renamed stale' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Update' }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1))
    const first = mocks.update.mock.calls[0][1]
    expect(first).toMatchObject({ name: 'Renamed stale', quota: 100, rate_limit_5h: 10, rate_limit_1d: 20, rate_limit_7d: 30 })
    expect(first).not.toHaveProperty('status')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    mocks.list.mockResolvedValue({ items: [key], total: 1, page: 1, page_size: 20, pages: 1 })
    await openRowAction('Edit')
    const again = await screen.findByRole('dialog')
    const combos = within(again).getAllByRole('combobox')
    fireEvent.click(combos[1])
    fireEvent.click(await screen.findByRole('option', { name: 'Active' }))
    fireEvent.click(within(again).getByText('Expiration').parentElement!.querySelector('[role="switch"]') as HTMLElement)
    fireEvent.click(within(again).getByRole('button', { name: 'Update' }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(2))
    expect(mocks.update.mock.calls[1][1]).toMatchObject({ status: 'active', expires_at: '' })
    u.unmount()
  }, 15_000)

  it('resets rate limit usage from the edit modal and refreshes the selected key', async () => {
    const key = { ...testKey, rate_limit_5h: 10, usage_5h: 5 }
    mocks.list.mockResolvedValue({ items: [key], total: 1, page: 1, page_size: 20, pages: 1 })
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    await openRowAction('Edit')
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('5-Hour Limit (USD)')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset Rate Limit Usage' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Confirm Reset Rate Limit' })).getByRole('button', { name: 'Reset' }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(1, { reset_rate_limit_usage: true }))
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2))
    const refreshed = { ...key, usage_5h: 0 }
    mocks.list.mockResolvedValue({ items: [refreshed], total: 1, page: 1, page_size: 20, pages: 1 })
    // A failed reset keeps the confirmation path visible through its detail message.
    mocks.update.mockRejectedValueOnce({ response: { data: { detail: 'cannot reset now' } } })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset Rate Limit Usage' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Confirm Reset Rate Limit' })).getByRole('button', { name: 'Reset' }))
    await waitFor(() => expect(showError).toHaveBeenCalledWith('cannot reset now'))
  })

  it('updates the edit status after resetting quota when the key status changes', async () => {
    const key = { ...testKey, status: 'quota_exhausted', quota: 100, quota_used: 100 }
    mocks.list.mockResolvedValue({ items: [key], total: 1, page: 1, page_size: 20, pages: 1 })
    mocks.update.mockResolvedValueOnce({ ...key, quota_used: 0, status: 'active' })
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    await openRowAction('Edit')
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByTitle('Reset used quota to 0'))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Confirm Reset Quota' })).getByRole('button', { name: 'Reset' }))
    await waitFor(() => expect(showSuccess).toHaveBeenCalledWith('Quota reset successfully'))
    expect(screen.getByRole('dialog')).toHaveTextContent('Active')
  })

  it('reports a failed custom-key detail load without opening the editor', async () => {
    const custom = { ...testKey, group_binding_mode: 'custom', group_id: null, group: undefined, aggregate_group_ids: [2] }
    mocks.list.mockResolvedValue({ items: [custom], total: 1, page: 1, page_size: 20, pages: 1 })
    mocks.getById.mockRejectedValueOnce(new Error('detail offline'))
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    await openRowAction('Edit')
    await waitFor(() => expect(showError).toHaveBeenCalledWith('Failed to load API keys'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('KeysPage create, aggregate and custom key validation', () => {
  it('validates custom keys, rate limits, quota, IP lists and expiration before create', async () => {
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    fireEvent.click(screen.getByRole('button', { name: 'Create API Key' }))
    const dialog = await screen.findByRole('dialog')
    const form = dialog.querySelector('#key-form') as HTMLFormElement
    fireEvent.change(dialog.querySelector('[data-tour="key-form-name"]') as HTMLInputElement, { target: { value: 'Rich key' } })
    fireEvent.click(dialog.querySelector('[data-tour="key-form-provider"] input[value="openai"]') as HTMLElement)
    fireEvent.click(dialog.querySelector('#key-form-group') as HTMLElement)
    fireEvent.click(await screen.findByRole('option', { name: /Standard/ }))

    fireEvent.click(toggleFor('Custom Key', dialog))
    const customInput = within(dialog).getByPlaceholderText('Enter your custom key (min 16 chars)')
    fireEvent.submit(form)
    await waitFor(() => expect(showError).toHaveBeenCalledWith('Please enter a custom key'))
    fireEvent.change(customInput, { target: { value: 'short' } })
    expect(dialog).toHaveTextContent('Custom key must be at least 16 characters')
    fireEvent.submit(form)
    await waitFor(() => expect(showError).toHaveBeenCalledWith('Custom key must be at least 16 characters'))
    fireEvent.change(customInput, { target: { value: 'bad key!@# bad key' } })
    expect(dialog).toHaveTextContent('Custom key can only contain letters, numbers, underscores, and hyphens')
    fireEvent.submit(form)
    await waitFor(() => expect(showError).toHaveBeenCalledWith('Custom key can only contain letters, numbers, underscores, and hyphens'))
    fireEvent.change(customInput, { target: { value: 'sk-custom_1234567890' } })
    expect(dialog).not.toHaveTextContent('Custom key must be at least 16 characters')

    fireEvent.click(toggleFor('IP Restriction', dialog))
    const textareas = dialog.querySelectorAll('textarea')
    fireEvent.change(textareas[0], { target: { value: ' 1.2.3.4 \n\n  5.6.7.8  \n' } })
    fireEvent.change(textareas[1], { target: { value: ' 9.9.9.9 ' } })
    fireEvent.change(within(dialog).getByPlaceholderText('Enter quota limit in USD'), { target: { value: '50' } })

    fireEvent.click(toggleFor('Rate Limit', dialog))
    const numberInputs = Array.from(dialog.querySelectorAll<HTMLInputElement>('input[type="number"]'))
    fireEvent.change(within(dialog).getByText('5-Hour Limit (USD)').parentElement!.querySelector('input') as HTMLInputElement, { target: { value: '10' } })
    fireEvent.change(within(dialog).getByText('Daily Limit (USD)').parentElement!.querySelector('input') as HTMLInputElement, { target: { value: '0' } })
    fireEvent.change(within(dialog).getByText('7-Day Limit (USD)').parentElement!.querySelector('input') as HTMLInputElement, { target: { value: '20' } })

    fireEvent.click(toggleFor('Expiration', dialog))
    fireEvent.click(within(dialog).getByRole('button', { name: '30 days' }))
    expect(within(dialog).getByRole('button', { name: 'Expiration Date' })).toBeInTheDocument()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    const args = mocks.create.mock.calls[0]
    expect(args[0]).toBe('Rich key')
    expect(args[1]).toBe(2)
    expect(args[2]).toBe('sk-custom_1234567890')
    expect(args[3]).toEqual(['1.2.3.4', '5.6.7.8'])
    expect(args[4]).toEqual(['9.9.9.9'])
    expect(args[5]).toBe(50)
    expect(args[6]).toBeGreaterThanOrEqual(29)
    expect(args[7]).toEqual({ rate_limit_5h: 10, rate_limit_1d: 0, rate_limit_7d: 20 })
    expect(args[8]).toMatchObject({ conversion_enabled: false, default_client: '', default_endpoint: '' })
    expect(args[9]).toBeUndefined()
    expect(numberInputs.length).toBeGreaterThanOrEqual(4)
  }, 15_000)

  it('creates aggregate custom and all keys with exact scope metadata', async () => {
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    fireEvent.click(screen.getByTestId('create-aggregate-key'))
    let dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Create API Key')
    expect(within(dialog).getByTestId('aggregate-key-fields')).toBeInTheDocument()
    fireEvent.change(dialog.querySelector('[data-tour="key-form-name"]') as HTMLInputElement, { target: { value: 'All aggregate' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    expect(mocks.create.mock.calls[0][1]).toBeNull()
    expect(mocks.create.mock.calls[0][9]).toEqual({ group_binding_mode: 'all', aggregate_group_ids: [] })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close modal' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    mocks.list.mockResolvedValue({ items: [testKey], total: 1, page: 1, page_size: 20, pages: 1 })
    fireEvent.click(screen.getByTestId('create-aggregate-key'))
    dialog = await screen.findByRole('dialog')
    fireEvent.change(dialog.querySelector('[data-tour="key-form-name"]') as HTMLInputElement, { target: { value: 'Custom aggregate' } })
    fireEvent.click(dialog.querySelector('#key-aggregate-mode') as HTMLElement)
    fireEvent.click(await screen.findByRole('option', { name: 'Custom groups' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(showError).toHaveBeenCalledWith('Select at least one pay-as-you-go group'))
    const dropdown = within(dialog).getByRole('button', { name: 'Select pay-as-you-go groups' })
    fireEvent.click(dropdown)
    const panel = screen.getByRole('dialog', { name: 'Select pay-as-you-go groups' })
    fireEvent.click(within(panel).getByRole('checkbox', { name: /Standard/ }))
    fireEvent.keyDown(panel, { key: 'Escape' })
    expect(dialog).toHaveTextContent('Standard')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2))
    expect(mocks.create.mock.calls[1][9]).toEqual({ group_binding_mode: 'custom', aggregate_group_ids: [2] })
  }, 15_000)

  it('switches create providers, filters group options and disables providers without groups', async () => {
    mocks.groups.mockResolvedValue([group({ id: 2, name: 'Standard', platform: 'openai' }), group({ id: 3, name: 'Claude', platform: 'anthropic' })])
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    fireEvent.click(screen.getByRole('button', { name: 'Create API Key' }))
    const dialog = await screen.findByRole('dialog')
    const anthropic = dialog.querySelector('[data-tour="key-form-provider"] input[value="anthropic"]') as HTMLInputElement
    const openai = dialog.querySelector('[data-tour="key-form-provider"] input[value="openai"]') as HTMLInputElement
    const domestic = dialog.querySelector('[data-tour="key-form-provider"] input[value="domestic"]') as HTMLInputElement
    expect(anthropic).toBeChecked()
    expect(domestic).toBeDisabled()
    fireEvent.click(openai)
    expect(openai).toBeChecked()
    fireEvent.click(dialog.querySelector('#key-form-group') as HTMLElement)
    expect(screen.getByRole('option', { name: /Standard/ })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /Claude/ })).not.toBeInTheDocument()
  })
})

describe('KeysPage group selector and CC-Switch import', () => {
  it('opens the inline group selector, filters, changes groups and closes on outside click', async () => {
    const other = group({ id: 3, name: 'Claude', platform: 'anthropic' })
    mocks.groups.mockResolvedValue([group(), other])
    const update = deferred<unknown>()
    mocks.update.mockReturnValueOnce(update.promise)
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    const trigger = screen.getByTitle('Click to change group')
    trigger.getBoundingClientRect = () => ({ top: 700, bottom: 740, left: 100, right: 200, width: 100, height: 40, x: 100, y: 700, toJSON: () => ({}) })
    fireEvent.click(trigger)
    const selector = document.querySelector('[data-test="key-inline-group-selector"]') as HTMLElement
    expect(selector).toBeTruthy()
    expect(selector.getAttribute('style')).toContain('bottom')
    const search = within(selector).getByPlaceholderText('Search groups...')
    fireEvent.change(search, { target: { value: 'zzz' } })
    expect(within(selector).getByText('No groups found')).toBeInTheDocument()
    fireEvent.change(search, { target: { value: 'claude' } })
    expect(within(selector).getByText('Claude')).toBeInTheDocument()
    fireEvent.click(within(selector).getByText('Claude'))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(1, { group_id: 3 }))
    await act(async () => update.resolve(testKey))
    expect(showSuccess).toHaveBeenCalledWith('Group changed successfully')

    fireEvent.click(screen.getByTitle('Click to change group'))
    fireEvent.click(document.body)
    expect(document.querySelector('[data-test="key-inline-group-selector"]')).toBeNull()

    mocks.update.mockRejectedValueOnce(new Error('forbidden'))
    fireEvent.click(screen.getByTitle('Click to change group'))
    fireEvent.click(within(document.querySelector('[data-test="key-inline-group-selector"]') as HTMLElement).getByText('Claude'))
    await waitFor(() => expect(mocks.update).toHaveBeenLastCalledWith(1, { group_id: 3 }))
    await waitFor(() => expect(showError).toHaveBeenCalledWith('Failed to change group'))
  })

  it('redirects aggregate keys to the editor and imports native keys through CC-Switch with client selection', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const claudeKey = { ...testKey, key: 'sk-claude-secret', group: { id: 3, name: 'Claude', platform: 'anthropic', rate_multiplier: 2 } }
    const openaiKey = { ...testKey, id: 2, name: 'OpenAI Key', key: 'sk-openai-secret', group: { id: 2, name: 'Standard', platform: 'openai', rate_multiplier: 1 } }
    const aggregate = { ...testKey, id: 3, name: 'Aggregate Key', group_id: null, group: undefined, group_binding_mode: 'all' }
    mocks.list.mockResolvedValue({ items: [claudeKey, openaiKey, aggregate], total: 3, page: 1, page_size: 20, pages: 1 })
    mocks.getById.mockResolvedValue(aggregate)
    await renderUser(<KeysPage />)
    await screen.findByTestId('keys-endpoint-bar')
    await screen.findByText('Primary')
    await openRowAction('Import to CCS')
    expect(open).toHaveBeenCalledWith(expect.stringContaining('ccswitch://v1/import?'), '_self')
    const firstLink = String(open.mock.calls[0][0])
    expect(new URLSearchParams(firstLink.split('?')[1]).get('app')).toBe('claude')
    expect(new URLSearchParams(firstLink.split('?')[1]).get('apiKey')).toBe('sk-claude-secret')

    await openRowAction('Import to CCS', 'OpenAI Key')
    const dialog = screen.getByRole('dialog', { name: 'Select Codex Transport' })
    expect(within(dialog).getByText('Codex CLI (HTTP)')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByText('Codex CLI (WebSocket)'))
    await waitFor(() => expect(open).toHaveBeenCalledTimes(2))
    const codexLink = String(open.mock.calls[1][0])
    expect(new URLSearchParams(codexLink.split('?')[1]).get('app')).toBe('codex')
    expect(new URLSearchParams(codexLink.split('?')[1]).get('endpoint')).toBe('https://api.example.com')

    await openRowAction('Import to CCS', 'Aggregate Key')
    expect(await screen.findByRole('dialog')).toHaveTextContent('Use API Key')
    expect(open).toHaveBeenCalledTimes(2)
  })

  it('reports a missing protocol handler after focus probing and hides the import action when configured', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => { throw new Error('blocked') })
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    mocks.list.mockResolvedValue({ items: [{ ...testKey, group: { id: 3, name: 'Claude', platform: 'anthropic', rate_multiplier: 2 } }], total: 1, page: 1, page_size: 20, pages: 1 })
    const first = await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    await openRowAction('Import to CCS')
    expect(showError).toHaveBeenCalledWith('CC-Switch is not installed or the protocol handler is not registered. Please install CC-Switch first or manually copy the API key.')
    first.unmount()
    showError.mockClear()

    open.mockReturnValue(null)
    hasFocus.mockReturnValue(true)
    const second = await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    await openRowAction('Import to CCS')
    expect(showError).not.toHaveBeenCalled()
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 120)) })
    expect(showError).toHaveBeenCalledWith('CC-Switch is not installed or the protocol handler is not registered. Please install CC-Switch first or manually copy the API key.')
    second.unmount()

    mocks.settings.mockResolvedValue({ ...testSettings, site_name: 'Sub2API Test', hide_ccs_import_button: true })
    await renderUser(<KeysPage />)
    await screen.findByTestId('keys-endpoint-bar')
    await screen.findByText('Primary')
    const row = (await screen.findByText('Primary')).closest('tr') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: 'More' }))
    expect(screen.queryByRole('menuitem', { name: 'Import to CCS' })).not.toBeInTheDocument()
  }, 15_000)
})

describe('KeysPage use-key modal, custom dates, bulk selection and quote retry', () => {
  it('opens and closes the use-key modal from a row and clears bulk selection', async () => {
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    const row = (await screen.findByText('Primary')).closest('tr') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: 'Use Key' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Use API Key')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close modal' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select key Primary' }))
    expect(screen.getByRole('button', { name: 'Bulk Edit' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(screen.queryByRole('button', { name: 'Bulk Edit' })).not.toBeInTheDocument()
  })

  it('selects the first available provider when the default provider has no groups', async () => {
    mocks.groups.mockResolvedValue([group({ id: 2, name: 'Standard', platform: 'openai' })])
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    fireEvent.click(screen.getByRole('button', { name: 'Create API Key' }))
    const dialog = await screen.findByRole('dialog')
    expect((dialog.querySelector('[data-tour="key-form-provider"] input[value="openai"]') as HTMLInputElement)).toBeChecked()
    fireEvent.click(toggleFor('Expiration', dialog))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Custom' }))
    expect(within(dialog).getByRole('button', { name: 'Expiration Date' })).toBeInTheDocument()
  })

  it('retries failed group rate quotes from the create form summary', async () => {
    mocks.quotes.mockReset()
    mocks.quotes.mockRejectedValueOnce(new Error('quotes offline')).mockResolvedValue({ user_rate_status: 'ok', groups: [] })
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    fireEvent.click(screen.getByRole('button', { name: 'Create API Key' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(dialog.querySelector('#key-form-group') as HTMLElement)
    fireEvent.click(await screen.findByRole('option', { name: /Claude/ }))
    const retry = await within(dialog).findByRole('button', { name: 'Retry quote' })
    fireEvent.click(retry)
    await waitFor(() => expect(mocks.quotes).toHaveBeenCalledTimes(2))
  }, 15_000)

  it('opens creation from the empty state and cancels reset/delete dialogs without writes', async () => {
    mocks.list.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20, pages: 1 })
    const emptyView = await renderUser(<KeysPage />)
    await waitFor(() => expect(mocks.list).toHaveBeenCalled())
    const createButtons = await screen.findAllByRole('button', { name: 'Create API Key' })
    fireEvent.click(createButtons.at(-1)!)
    expect(await screen.findByRole('dialog')).toHaveTextContent('Create API Key')
    emptyView.unmount()

    localStorage.setItem('api-key-hidden-columns', '[]')
    localStorage.setItem('api-key-column-settings-version', '3')
    const rich = { ...testKey, rate_limit_5h: 10, usage_5h: 5, quota: 100, quota_used: 20 }
    mocks.list.mockResolvedValue({ items: [rich], total: 1, page: 1, page_size: 20, pages: 1 })
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    fireEvent.click(await screen.findByTitle('Reset Rate Limit Usage'))
    const rateDialog = screen.getByRole('dialog', { name: 'Confirm Reset Rate Limit' })
    fireEvent.click(within(rateDialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Confirm Reset Rate Limit' })).not.toBeInTheDocument())
    expect(mocks.update).not.toHaveBeenCalled()

    await openRowAction('Edit')
    const editDialog = await screen.findByRole('dialog')
    fireEvent.click(within(editDialog).getByTitle('Reset used quota to 0'))
    const quotaDialog = screen.getByRole('dialog', { name: 'Confirm Reset Quota' })
    fireEvent.click(within(quotaDialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Confirm Reset Quota' })).not.toBeInTheDocument())
    expect(mocks.update).not.toHaveBeenCalled()
    fireEvent.click(within(editDialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await openRowAction('Delete')
    const deleteDialog = screen.getByRole('dialog', { name: 'Delete API Key' })
    fireEvent.click(within(deleteDialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete API Key' })).not.toBeInTheDocument())
    expect(mocks.remove).not.toHaveBeenCalled()
  }, 15_000)

  it('shows and retries failed quotes from the inline group selector', async () => {
    mocks.groups.mockResolvedValue([group(), group({ id: 3, name: 'Claude', platform: 'anthropic' })])
    mocks.quotes.mockReset()
    mocks.quotes.mockRejectedValueOnce(new Error('quotes offline')).mockResolvedValue({ user_rate_status: 'ok', groups: [] })
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    fireEvent.click(screen.getByTitle('Click to change group'))
    const selector = document.querySelector('[data-test="key-inline-group-selector"]') as HTMLElement
    const retry = await within(selector).findByRole('button', { name: 'Retry quote' })
    fireEvent.click(retry)
    await waitFor(() => expect(mocks.quotes).toHaveBeenCalledTimes(2))
    expect(document.querySelector('[data-test="key-inline-group-selector"]')).not.toBeNull()
  }, 15_000)
})
