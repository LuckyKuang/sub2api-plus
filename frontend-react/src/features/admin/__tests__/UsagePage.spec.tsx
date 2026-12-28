import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminUsageLog, AdminUsageQueryParams } from '@/api/admin/usage'
import UsagePage from '../UsagePage'

const mocks = vi.hoisted(() => ({
  list: vi.fn(), getStats: vi.fn(), getModelStats: vi.fn(), getUserById: vi.fn(), listErrors: vi.fn(), breakdown: vi.fn(),
  searchUsers: vi.fn(), searchApiKeys: vi.fn(), groups: vi.fn(), accounts: vi.fn(),
  listClientDisconnectEvents: vi.fn(),
  listCleanupTasks: vi.fn(), createCleanupTask: vi.fn(), cancelCleanupTask: vi.fn(),
  showError: vi.fn(), showSuccess: vi.fn(),
  aoaToSheet: vi.fn(), bookNew: vi.fn(), bookAppendSheet: vi.fn(), write: vi.fn(() => new Uint8Array()), saveAs: vi.fn(),
}))

vi.mock('@/api/admin/usage', () => ({
  default: { list: mocks.list, getStats: mocks.getStats, listCleanupTasks: mocks.listCleanupTasks, createCleanupTask: mocks.createCleanupTask, cancelCleanupTask: mocks.cancelCleanupTask },
  adminUsageAPI: { list: mocks.list, getStats: mocks.getStats, listClientDisconnectEvents: mocks.listClientDisconnectEvents, searchUsers: mocks.searchUsers, searchApiKeys: mocks.searchApiKeys, listCleanupTasks: mocks.listCleanupTasks, createCleanupTask: mocks.createCleanupTask, cancelCleanupTask: mocks.cancelCleanupTask },
}))
vi.mock('@/api/admin', () => ({ adminAPI: {
  usage: { searchUsers: mocks.searchUsers, searchApiKeys: mocks.searchApiKeys },
  dashboard: { getModelStats: mocks.getModelStats }, users: { getById: mocks.getUserById },
  ops: { listRequestErrors: mocks.listErrors }, groups: { list: mocks.groups }, accounts: { list: mocks.accounts },
} }))
vi.mock('@/api/admin/dashboard', () => ({ getUserBreakdown: mocks.breakdown }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign(() => ({ showError: mocks.showError, showSuccess: mocks.showSuccess }), { getState: () => ({ showError: mocks.showError, showSuccess: mocks.showSuccess }) }) }))
vi.mock('@/lib/vueCompatServices', () => ({ useAppStore: () => ({ showError: mocks.showError, showSuccess: mocks.showSuccess }) }))
vi.mock('@/components/admin/user/UserBalanceHistoryModal', () => ({ default: ({ show, user }: { show: boolean; user: { email: string } | null }) => show ? <div role="dialog" aria-label="Balance history">{user?.email}</div> : null }))
vi.mock('@/views/admin/ops/components/OpsErrorDetailModal', () => ({ default: ({ show, errorId, onUpdateShow }: { show: boolean; errorId: number | null; onUpdateShow?: (value: boolean) => void }) => show ? <div role="dialog" aria-label="Error detail">error detail {errorId}<button type="button" onClick={() => onUpdateShow?.(false)}>close detail</button></div> : null }))
vi.mock('xlsx', () => ({ default: { utils: { aoa_to_sheet: mocks.aoaToSheet, book_new: mocks.bookNew, book_append_sheet: mocks.bookAppendSheet }, write: mocks.write }, utils: { aoa_to_sheet: mocks.aoaToSheet, book_new: mocks.bookNew, book_append_sheet: mocks.bookAppendSheet }, write: mocks.write }))
vi.mock('file-saver', () => ({ saveAs: mocks.saveAs }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key, i18n: { language: 'en' } }) }))

const log = {
  id: 1, user_id: 42, user: { id: 42, email: 'route-user@test.com' }, model: 'gpt-5',
  input_tokens: 10, output_tokens: 20, cache_read_tokens: 0, cache_creation_tokens: 0,
  input_cost: 0.001, output_cost: 0.003, total_cost: 0.004, actual_cost: 0.004,
  rate_multiplier: 1, account_rate_multiplier: 1, created_at: '2026-08-01T00:00:00Z',
} as AdminUsageLog

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function LocationProbe() {
  return <output data-testid="route-search">{useLocation().search}</output>
}

function renderPage(route = '/admin/usage') {
  return render(<MemoryRouter initialEntries={[route]}><UsagePage /><LocationProbe /></MemoryRouter>)
}

async function settlePage(route?: string) {
  renderPage(route)
  await waitFor(() => expect(mocks.list).toHaveBeenCalled())
  await waitFor(() => expect(mocks.getStats).toHaveBeenCalled())
  await waitFor(() => expect(mocks.getModelStats).toHaveBeenCalled())
}

function listCalls() { return mocks.list.mock.calls.map(([params]) => params as AdminUsageQueryParams) }
function lastListParams() { return listCalls().at(-1)! }

async function choose(comboboxName: string, optionName: string) {
  const user = userEvent.setup()
  await user.click(screen.getByRole('combobox', { name: comboboxName }))
  await user.click(within(screen.getByRole('listbox', { name: comboboxName })).getByRole('option', { name: optionName, exact: true }))
}

async function openDates() {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: /dates\.last24Hours|^\d{4}-\d{2}-\d{2} - \d{4}-\d{2}-\d{2}$/ }))
  return screen.getByRole('dialog', { name: 'dates.selectDateRange' })
}

async function pickDate(dialog: HTMLElement, label: 'dates.startDate' | 'dates.endDate', value: string) {
  const user = userEvent.setup()
  await user.click(within(dialog).getByRole('button', { name: label }))
  const picker = screen.getByRole('dialog', { name: 'Select date' })
  const targetMonth = new Date(`${value.slice(0, 7)}-01T00:00:00`)
  for (let month = 0; month < 24; month += 1) {
    const labelText = picker.querySelector('[aria-live="polite"]')?.textContent
    expect(labelText).toBeTruthy()
    const [monthName, year] = labelText!.split(' ')
    const monthIndex = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].indexOf(monthName!)
    expect(monthIndex).toBeGreaterThanOrEqual(0)
    const currentMonth = new Date(Number(year), monthIndex, 1)
    const direction = Math.sign(targetMonth.getTime() - currentMonth.getTime())
    if (direction === 0) break
    await user.click(within(picker).getByRole('button', { name: direction > 0 ? 'Next month' : 'Previous month' }))
  }
  expect(picker.querySelector('[aria-live="polite"]')).toHaveTextContent(new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(targetMonth))
  const day = picker.querySelector<HTMLElement>(`[data-date="${value}"]`)
  expect(day).not.toBeNull()
  await user.click(day!)
  await user.click(within(picker).getByRole('button', { name: 'Apply' }))
}

async function applyDates(startDate: string, endDate: string) {
  const dialog = await openDates()
  await pickDate(dialog, 'dates.startDate', startDate)
  await pickDate(dialog, 'dates.endDate', endDate)
  await userEvent.setup().click(within(dialog).getByRole('button', { name: 'dates.apply' }))
}

function usagePager() {
  const desktop = document.querySelector<HTMLElement>('.pagination-desktop')
  expect(desktop).not.toBeNull()
  return within(desktop!)
}

async function goToPage2() {
  const user = userEvent.setup()
  await user.click(usagePager().getByRole('button', { name: 'Go to page 2' }))
  await waitFor(() => expect(lastListParams().page).toBe(2))
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  mocks.list.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20, pages: 0 })
  mocks.getStats.mockResolvedValue({ total_requests: 0, total_tokens: 0, total_actual_cost: 0, average_duration_ms: 0 })
  mocks.getModelStats.mockResolvedValue({ models: [{ model: 'gpt-5' }] })
  mocks.getUserById.mockResolvedValue({ id: 42, email: 'route-user@test.com' })
  mocks.listErrors.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20 })
  mocks.breakdown.mockResolvedValue({ items: [] })
  mocks.searchUsers.mockResolvedValue([])
  mocks.listClientDisconnectEvents.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20, pages: 0 })
  mocks.searchApiKeys.mockResolvedValue([])
  mocks.groups.mockResolvedValue({ items: [], total: 0 })
  mocks.accounts.mockResolvedValue({ items: [], total: 0 })
  mocks.listCleanupTasks.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 5 })
  mocks.createCleanupTask.mockResolvedValue({ id: 10 })
  mocks.cancelCleanupTask.mockResolvedValue({ id: 10, status: 'canceled' })
  mocks.aoaToSheet.mockReturnValue({})
  mocks.bookNew.mockReturnValue({})
  mocks.write.mockReset().mockReturnValue(new Uint8Array())
  mocks.saveAs.mockReset()
})

afterEach(() => { vi.useRealTimers() })

describe('admin UsagePage column preferences and ranking', () => {
  const visibleColumnKeys = () => screen.getAllByRole('columnheader').map(header => header.getAttribute('data-field'))
  const preferenceKey = 'admin-usage-native-v3-hidden-columns:anonymous:self'

  it('shows the recommended default columns in order and enables service tier rendering', async () => {
    await settlePage()
    expect(visibleColumnKeys()).toEqual(['user', 'account', 'model', 'endpoint', 'group', 'stream', 'tokens', 'cost', 'latency', 'created_at', 'outbound'])
    expect(localStorage.getItem(preferenceKey)).toBeNull()
  })

  it('keeps the column menu open for multiple choices and persists personal choices across mounts', async () => {
    const first = renderPage()
    await waitFor(() => expect(mocks.list).toHaveBeenCalled())
    const user = userEvent.setup()
    await user.click(screen.getByTestId('usage-column-settings'))
    await user.click(screen.getByTestId('usage-column-toggle-api_key'))
    await user.click(screen.getByTestId('usage-column-toggle-billing_mode'))
    expect(screen.getByTestId('usage-column-menu')).toBeInTheDocument()
    expect(visibleColumnKeys()).toEqual(expect.arrayContaining(['api_key', 'billing_mode']))
    expect(JSON.parse(localStorage.getItem(preferenceKey)!)).toEqual(expect.arrayContaining(['request_id', 'session_id', 'ip_address', 'service_tier']))
    first.unmount()
    await settlePage()
    expect(visibleColumnKeys()).toEqual(expect.arrayContaining(['api_key', 'billing_mode']))
  })

  it.each(['{invalid', 'unavailable'])('falls back to recommended columns with %s storage', async failure => {
    if (failure === 'unavailable') vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('unavailable') })
    else localStorage.setItem(preferenceKey, '{invalid')
    await settlePage()
    expect(visibleColumnKeys()).toEqual(['user', 'account', 'model', 'endpoint', 'group', 'stream', 'tokens', 'cost', 'latency', 'created_at', 'outbound'])
  })

  it('restores recommended columns after a show-all preference', async () => {
    localStorage.setItem(preferenceKey, '[]')
    await settlePage()
    expect(visibleColumnKeys()).toHaveLength(17)
    const user = userEvent.setup()
    await user.click(screen.getByTestId('usage-column-settings'))
    await user.click(screen.getByRole('button', { name: 'inspection.resetColumns' }))
    expect(visibleColumnKeys()).toEqual(['user', 'account', 'model', 'endpoint', 'group', 'stream', 'tokens', 'cost', 'latency', 'created_at', 'outbound'])
    expect(JSON.parse(localStorage.getItem(preferenceKey)!)).toEqual(['api_key', 'billing_mode', 'request_id', 'session_id', 'ip_address', 'service_tier'])
  })

  it('drills down from a ranking user into the usage list with that user filter', async () => {
    mocks.breakdown.mockResolvedValue({ users: [{ user_id: 5, email: 'rank@test.com', requests: 2, input_tokens: 10, output_tokens: 20, cache_tokens: 0, total_tokens: 100, cost: 1, actual_cost: 0.5, account_cost: 0 }] })
    await settlePage()
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.ranking' }))
    await user.click(await screen.findByText('rank@test.com'))
    await waitFor(() => expect(lastListParams()).toMatchObject({ page: 1, user_id: 5 }))
    expect(screen.getByRole('tab', { name: 'usage.tabs.usage' })).toHaveAttribute('aria-selected', 'true')
  })
})

describe('admin UsagePage queries and navigation', () => {
  it('loads a rolling 24-hour window with newest-first, non-exact totals and all four detail tabs', async () => {
    await settlePage()
    const params = lastListParams()
    expect(params).toMatchObject({ page: 1, page_size: 20, exact_total: false, sort_by: 'created_at', sort_order: 'desc', native_compaction_v2: null, billing_type: null })
    expect(new Date(params.end_date!).getTime() - new Date(params.start_date!).getTime()).toBe(86_400_000)
    expect(screen.getAllByRole('tab').map(tab => tab.getAttribute('data-tab'))).toEqual(['usage', 'errors', 'ranking', 'disconnects'])
    expect(screen.getByRole('tab', { name: 'usage.tabs.usage' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('usage-records-panel')).toBeVisible()
    expect(screen.getByTestId('usage-range-conditions')).toBeVisible()
  })

  it('applies routed dates and user_id to list, stats and model queries and removes the record marker', async () => {
    await settlePage('/admin/usage?start_date=2026-08-01&end_date=2026-08-02&user_id=42&record=10')
    for (const params of listCalls()) expect(params).toMatchObject(expect.objectContaining({ user_id: 42, start_date: '2026-08-01', end_date: '2026-08-02' }))
    expect(mocks.getStats).toHaveBeenCalledWith(expect.objectContaining({ user_id: 42, start_date: '2026-08-01', end_date: '2026-08-02' }))
    expect(mocks.getModelStats).toHaveBeenCalledWith(expect.objectContaining({ user_id: 42, start_date: '2026-08-01', end_date: '2026-08-02' }))
    expect(screen.getByTestId('route-search')).not.toHaveTextContent('record=10')
  })

  it('uses the routed user ID as the filter label when its user lookup is unavailable', async () => {
    mocks.getUserById.mockRejectedValue(new Error('missing user'))
    await settlePage('/admin/usage?user_id=42')
    expect(screen.getByDisplayValue('42')).toBeInTheDocument()
    expect(lastListParams().user_id).toBe(42)
  })

  it('resets pagination and propagates a custom date range to every query family', async () => {
    mocks.list.mockResolvedValue({ items: [], total: 80, page: 1, page_size: 20, pages: 4 })
    await settlePage()
    await goToPage2()
    await applyDates('2026-08-01', '2026-08-02')
    await waitFor(() => expect(lastListParams()).toMatchObject({ page: 1, start_date: '2026-08-01', end_date: '2026-08-02' }))
    expect(mocks.getStats).toHaveBeenLastCalledWith(expect.objectContaining({ start_date: '2026-08-01', end_date: '2026-08-02' }))
    expect(mocks.getModelStats).toHaveBeenLastCalledWith(expect.objectContaining({ start_date: '2026-08-01', end_date: '2026-08-02' }))
  })

  it('requests page two without changing filters, dates, sort or page size', async () => {
    mocks.list.mockResolvedValue({ items: [], total: 80, page: 1, page_size: 20, pages: 4 })
    await settlePage()
    const first = lastListParams()
    await goToPage2()
    expect(lastListParams()).toEqual({ ...first, page: 2 })
    expect(usagePager().getByRole('button', { name: 'Go to page 2' })).toHaveAttribute('aria-current', 'page')
  })

  it('persists page size and returns to page one when it changes', async () => {
    mocks.list.mockResolvedValue({ items: [], total: 200, page: 1, page_size: 20, pages: 10 })
    await settlePage()
    await goToPage2()
    await choose('Rows per page', '50')
    await waitFor(() => expect(lastListParams()).toMatchObject({ page: 1, page_size: 50 }))
    expect(localStorage.getItem('table-page-size')).toBe('50')
  })

  it('applies model selection to list, stats and model discovery and preserves zero billing type', async () => {
    mocks.getModelStats.mockResolvedValue({ models: [{ model: 'gpt-5' }, { model: 'claude' }] })
    await settlePage()
    await choose('usage.model', 'gpt-5')
    await waitFor(() => expect(lastListParams().model).toBe('gpt-5'))
    expect(mocks.getStats).toHaveBeenLastCalledWith(expect.objectContaining({ model: 'gpt-5' }))
    expect(mocks.getModelStats).toHaveBeenLastCalledWith(expect.objectContaining({ model: 'gpt-5' }))
    await userEvent.setup().click(screen.getByRole('button', { name: 'admin.usage.moreFilters' }))
    await choose('admin.usage.billingType', 'admin.usage.billingTypeBalance')
    await waitFor(() => expect(lastListParams().billing_type).toBe(0))
    expect(mocks.getStats).toHaveBeenLastCalledWith(expect.objectContaining({ billing_type: 0 }))
    expect(mocks.getModelStats).toHaveBeenLastCalledWith(expect.objectContaining({ billing_type: 0 }))
  })

  it('forwards native compaction to all query families and clears it on reset', async () => {
    mocks.list.mockResolvedValue({ items: [], total: 40, page: 1, page_size: 20, pages: 2 })
    await settlePage()
    await goToPage2()
    await userEvent.setup().click(screen.getByRole('button', { name: 'admin.usage.moreFilters' }))
    await choose('usage.compactionFilter', 'usage.compactionOnly')
    await waitFor(() => expect(lastListParams()).toMatchObject({ page: 1, native_compaction_v2: true }))
    expect(mocks.getStats).toHaveBeenLastCalledWith(expect.objectContaining({ native_compaction_v2: true }))
    expect(mocks.getModelStats).toHaveBeenLastCalledWith(expect.objectContaining({ native_compaction_v2: true }))
    await userEvent.setup().click(screen.getByRole('button', { name: 'common.reset' }))
    await waitFor(() => expect(lastListParams()).toMatchObject({ page: 1, native_compaction_v2: null }))
    expect(mocks.getStats).toHaveBeenLastCalledWith(expect.objectContaining({ native_compaction_v2: null }))
    expect(mocks.getModelStats).toHaveBeenLastCalledWith(expect.objectContaining({ native_compaction_v2: null }))
  })

  it('refreshes with nocache while retaining the current filters and page', async () => {
    mocks.list.mockResolvedValue({ items: [], total: 80, page: 1, page_size: 20, pages: 4 })
    await settlePage()
    await choose('usage.model', 'gpt-5')
    await goToPage2()
    const before = lastListParams()
    mocks.getStats.mockClear()
    await userEvent.setup().click(screen.getByRole('button', { name: 'common.refresh' }))
    await waitFor(() => expect(mocks.getStats).toHaveBeenCalledWith(expect.objectContaining({ ...before, nocache: 1 })))
    expect(lastListParams()).toEqual(before)
  })

  it('emits ascending then descending server sort and returns to page one', async () => {
    mocks.list.mockResolvedValue({ items: [], total: 80, page: 1, page_size: 20, pages: 4 })
    await settlePage()
    await goToPage2()
    await userEvent.setup().click(screen.getByRole('button', { name: 'usage.model' }))
    await waitFor(() => expect(lastListParams()).toMatchObject({ page: 1, sort_by: 'model', sort_order: 'asc' }))
    await userEvent.setup().click(screen.getByRole('button', { name: 'usage.model' }))
    await waitFor(() => expect(lastListParams()).toMatchObject({ page: 1, sort_by: 'model', sort_order: 'desc' }))
  })

  it('retains dates, filters and page while switching detail tabs and hides the range for disconnects', async () => {
    mocks.list.mockResolvedValue({ items: [], total: 80, page: 1, page_size: 20, pages: 4 })
    await settlePage()
    await applyDates('2026-08-01', '2026-08-02')
    await goToPage2()
    const before = lastListParams()
    const callsBeforeTabs = mocks.list.mock.calls.length
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.ranking' }))
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.usage' }))
    expect(mocks.list).toHaveBeenCalledTimes(callsBeforeTabs)
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.disconnects' }))
    expect(screen.getByTestId('usage-range-conditions')).not.toBeVisible()
    expect(screen.getByTestId('usage-disconnect-hint')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.usage' }))
    expect(lastListParams()).toEqual(before)
  })

  it('opens the selected user with deleted users included', async () => {
    mocks.list.mockResolvedValue({ items: [log], total: 1, page: 1, page_size: 20, pages: 1 })
    await settlePage()
    await userEvent.setup().click(screen.getByRole('button', { name: 'route-user@test.com' }))
    expect(await screen.findByRole('dialog', { name: 'Balance history' })).toHaveTextContent('route-user@test.com')
    expect(mocks.getUserById).toHaveBeenCalledWith(42, true)
  })

  // Success: the error tab retains model/account/group filters. Boundary: the
  // default window stays rolling; explicit dates and error-only fields are separate.
  it('forwards model, account and group to the rolling-window errors API', async () => {
    mocks.groups.mockResolvedValue({ items: [{ id: 3, name: 'Group Three' }], total: 1 })
    mocks.accounts.mockResolvedValue({ items: [{ id: 7, name: 'Account Seven' }], total: 1 })
    await settlePage()
    await choose('usage.model', 'gpt-5')
    const user = userEvent.setup()
    await user.type(screen.getByPlaceholderText('admin.usage.searchAccountPlaceholder'), 'Seven')
    await user.click(await within(await screen.findByTestId('usage-account-options')).findByRole('button', { name: /Account Seven/ }))
    await user.click(screen.getByRole('button', { name: 'admin.usage.moreFilters' }))
    await choose('admin.usage.group', 'Group Three')
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.errors' }))
    await waitFor(() => expect(mocks.listErrors).toHaveBeenLastCalledWith(expect.objectContaining({
      view: 'errors', time_range: '24h', start_time: undefined, end_time: undefined,
      model: 'gpt-5', account_id: 7, group_id: 3,
    })))
  })

  it('forwards error filters, explicit day boundaries and All view to the errors API', async () => {
    await settlePage()
    await applyDates('2026-08-01', '2026-08-02')
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.errors' }))
    await user.click(screen.getByRole('button', { name: 'admin.usage.moreFilters' }))
    await choose('admin.ops.errorDetails.view', 'admin.ops.errorDetails.viewAll')
    await choose('admin.ops.errorLog.status', '429')
    await waitFor(() => expect(mocks.listErrors).toHaveBeenLastCalledWith(expect.objectContaining({
      view: 'all', page: 1, status_codes: '429', time_range: undefined,
      start_time: new Date('2026-08-01T00:00:00').toISOString(), end_time: new Date('2026-08-02T23:59:59.999').toISOString(),
    })))
  })
})

describe('admin UsagePage empty, failure and request races', () => {
  it('renders both empty-state messages and a zero-result pager', async () => {
    await settlePage()
    expect(screen.getByRole('heading', { name: 'common.noData' })).toBeInTheDocument()
    expect(screen.getByText('usage.noRecords')).toBeInTheDocument()
    expect(document.querySelector('.pagination-container')).toHaveTextContent(/Showing.*0.*to.*0.*of.*0.*results/)
    expect(usagePager().getByRole('button', { name: 'Previous page' })).toBeDisabled()
    expect(usagePager().getByRole('button', { name: 'Next page' })).toBeDisabled()
  })

  it('labels a lookahead total as a lower bound', async () => {
    mocks.list.mockResolvedValue({ items: [log], total: 21, total_is_lower_bound: true, page: 1, page_size: 20, pages: 2 })
    await settlePage()
    expect(document.querySelector('.pagination-container')).toHaveTextContent(/Showing.*1.*to.*20.*of at least.*21.*results/)
  })

  it('retries a failed list with the same date range, filters, sort and page', async () => {
    mocks.list.mockResolvedValue({ items: [], total: 80, page: 1, page_size: 20, pages: 4 })
    await settlePage()
    await applyDates('2026-08-01', '2026-08-02')
    await choose('usage.model', 'gpt-5')
    await goToPage2()
    const failedQuery = lastListParams()
    mocks.list.mockRejectedValueOnce(new Error('temporary failure'))
    await userEvent.setup().click(screen.getByRole('button', { name: 'common.refresh' }))
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith(failedQuery, expect.anything()))
    await userEvent.setup().click(screen.getByRole('button', { name: 'common.refresh' }))
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith(failedQuery, expect.anything()))
  })

  it('aborts the superseded request and ignores its late response', async () => {
    const first = deferred<{ items: AdminUsageLog[]; total: number }>()
    const second = deferred<{ items: AdminUsageLog[]; total: number }>()
    mocks.list.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    await settlePage()
    const firstSignal = mocks.list.mock.calls[0][1].signal as AbortSignal
    await userEvent.setup().click(screen.getByRole('button', { name: 'common.refresh' }))
    expect(firstSignal.aborted).toBe(true)
    await act(async () => second.resolve({ items: [log], total: 1 }))
    expect(await screen.findByText('route-user@test.com')).toBeInTheDocument()
    await act(async () => first.resolve({ items: [{ ...log, id: 2, model: 'stale-model' }], total: 1 }))
    expect(screen.queryByText('stale-model')).not.toBeInTheDocument()
    expect(screen.getByText('route-user@test.com')).toBeInTheDocument()
  })

  it('aborts an in-flight list request on unmount', async () => {
    mocks.list.mockReturnValueOnce(deferred<{ items: never[]; total: number }>().promise)
    const view = renderPage()
    await waitFor(() => expect(mocks.list).toHaveBeenCalled())
    const signal = mocks.list.mock.calls[0][1].signal as AbortSignal
    view.unmount()
    expect(signal.aborted).toBe(true)
  })

  it('keeps the previous model choices visible while refreshed discovery is pending', async () => {
    mocks.getModelStats.mockResolvedValueOnce({ models: [{ model: 'A' }] })
    await settlePage()
    const pending = deferred<{ models: { model: string }[] }>()
    mocks.getModelStats.mockReturnValueOnce(pending.promise)
    await userEvent.setup().click(screen.getByRole('button', { name: 'common.refresh' }))
    await userEvent.setup().click(screen.getByRole('combobox', { name: 'usage.model' }))
    expect(within(screen.getByRole('listbox', { name: 'usage.model' })).getByRole('option', { name: 'A' })).toBeInTheDocument()
    await userEvent.setup().keyboard('{Escape}')
    await act(async () => pending.resolve({ models: [{ model: 'B' }] }))
    await userEvent.setup().click(screen.getByRole('combobox', { name: 'usage.model' }))
    expect(within(screen.getByRole('listbox', { name: 'usage.model' })).getByRole('option', { name: 'B' })).toBeInTheDocument()
  })
})

describe('admin UsagePage error request races', () => {
  it('keeps the latest error rows when requests finish in reverse order', async () => {
    const first = deferred<{ items: any[]; total: number }>()
    mocks.listErrors.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ items: [{ id: 22, message: 'latest-error', status_code: 500, created_at: '2026-08-01T00:00:00Z' }], total: 22 })
    await settlePage()
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.errors' }))
    await user.click(screen.getByRole('button', { name: 'common.refresh' }))
    expect(await screen.findByText('latest-error')).toBeInTheDocument()
    await act(async () => first.resolve({ items: [{ id: 11, message: 'stale-error', status_code: 500, created_at: '2026-08-01T00:00:00Z' }], total: 11 }))
    expect(screen.queryByText('stale-error')).not.toBeInTheDocument()
    expect(screen.getByText('latest-error')).toBeInTheDocument()
  })

  it('ignores a stale error failure while the next error page is loading', async () => {
    const first = deferred<{ items: any[]; total: number }>()
    const second = deferred<{ items: any[]; total: number }>()
    mocks.listErrors.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    await settlePage()
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.errors' }))
    await user.click(screen.getByRole('button', { name: 'common.refresh' }))
    await act(async () => first.reject(new Error('stale')))
    expect(mocks.showError).not.toHaveBeenCalled()
    await act(async () => second.resolve({ items: [{ id: 21, message: 'next-error', status_code: 500, created_at: '2026-08-01T00:00:00Z' }], total: 21 }))
    expect(await screen.findByText('next-error')).toBeInTheDocument()
  })

  it('discards pending error results when filters change on another tab', async () => {
    const first = deferred<{ items: any[]; total: number }>()
    mocks.listErrors.mockReturnValueOnce(first.promise).mockResolvedValue({ items: [], total: 0 })
    await settlePage()
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.errors' }))
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.usage' }))
    await choose('usage.model', 'gpt-5')
    await act(async () => first.resolve({ items: [{ id: 11, message: 'hidden-error', status_code: 500, created_at: '2026-08-01T00:00:00Z' }], total: 11 }))
    expect(screen.queryByText('hidden-error')).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.errors' }))
    await waitFor(() => expect(mocks.listErrors).toHaveBeenLastCalledWith(expect.objectContaining({ model: 'gpt-5' })))
  })

  it('discards pending error results when resetting filters on another tab', async () => {
    const first = deferred<{ items: any[]; total: number }>()
    mocks.listErrors.mockReturnValueOnce(first.promise).mockResolvedValue({ items: [], total: 0 })
    await settlePage()
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.errors' }))
    await waitFor(() => expect(mocks.listErrors).toHaveBeenCalled())
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.usage' }))
    await user.click(screen.getByRole('button', { name: 'common.reset' }))
    await act(async () => first.resolve({ items: [{ id: 12, message: 'reset-hidden', status_code: 500, created_at: '2026-08-01T00:00:00Z' }], total: 12 }))
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.errors' }))
    expect(screen.queryByText('reset-hidden')).not.toBeInTheDocument()
    await waitFor(() => expect(mocks.listErrors).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 })))
  })

  it('discards pending error results when changing dates on another tab', async () => {
    const first = deferred<{ items: any[]; total: number }>()
    mocks.listErrors.mockReturnValueOnce(first.promise).mockResolvedValue({ items: [], total: 0 })
    await settlePage()
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.errors' }))
    await waitFor(() => expect(mocks.listErrors).toHaveBeenCalled())
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.usage' }))
    await applyDates('2026-08-01', '2026-08-02')
    await act(async () => first.resolve({ items: [{ id: 13, message: 'date-hidden', status_code: 500, created_at: '2026-08-01T00:00:00Z' }], total: 13 }))
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.errors' }))
    expect(screen.queryByText('date-hidden')).not.toBeInTheDocument()
    await waitFor(() => expect(mocks.listErrors).toHaveBeenLastCalledWith(expect.objectContaining({
      start_time: new Date('2026-08-01T00:00:00').toISOString(),
      end_time: new Date('2026-08-02T23:59:59.999').toISOString(),
    })))
  })

  it('discards pending error results when drilling down from ranking', async () => {
    const first = deferred<{ items: any[]; total: number }>()
    mocks.listErrors.mockReturnValueOnce(first.promise).mockResolvedValue({ items: [], total: 0 })
    mocks.breakdown.mockResolvedValue({ users: [{ user_id: 5, email: 'rank@test.com', requests: 2, input_tokens: 10, output_tokens: 20, cache_tokens: 0, total_tokens: 100, cost: 1, actual_cost: 0.5, account_cost: 0 }] })
    await settlePage()
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.errors' }))
    await waitFor(() => expect(mocks.listErrors).toHaveBeenCalled())
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.ranking' }))
    await user.click(await screen.findByText('rank@test.com'))
    await waitFor(() => expect(lastListParams()).toMatchObject({ page: 1, user_id: 5 }))
    await act(async () => first.resolve({ items: [{ id: 14, message: 'ranking-hidden', status_code: 500, created_at: '2026-08-01T00:00:00Z' }], total: 14 }))
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.errors' }))
    expect(screen.queryByText('ranking-hidden')).not.toBeInTheDocument()
    await waitFor(() => expect(mocks.listErrors).toHaveBeenLastCalledWith(expect.objectContaining({ user_id: 5 })))
  })

  it('does not notify after the view is unmounted', async () => {
    const first = deferred<{ items: any[]; total: number }>()
    mocks.listErrors.mockReturnValueOnce(first.promise)
    const view = renderPage()
    await waitFor(() => expect(mocks.list).toHaveBeenCalled())
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.errors' }))
    await waitFor(() => expect(mocks.listErrors).toHaveBeenCalled())
    view.unmount()
    await act(async () => first.reject(new Error('unmounted')))
    expect(mocks.showError).not.toHaveBeenCalled()
  })
})

describe('admin UsagePage export', () => {
  it('exports a non-paginated exact-total query with the active filters and workbook filename', async () => {
    mocks.getModelStats.mockResolvedValue({ models: [{ model: 'gpt-5' }] })
    mocks.list.mockResolvedValue({ items: [log], total: 80, page: 1, page_size: 20, pages: 4 })
      .mockResolvedValueOnce({ items: [log], total: 1, page: 1, page_size: 100, pages: 1 })
    await settlePage()
    await applyDates('2026-08-01', '2026-08-02')
    await choose('usage.model', 'gpt-5')
    await goToPage2()
    await userEvent.setup().click(screen.getByRole('button', { name: 'usage.exportExcel' }))
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, page_size: 100, exact_total: true, model: 'gpt-5', start_date: '2026-08-01', end_date: '2026-08-02' }), expect.anything()))
    expect(mocks.write).toHaveBeenCalledWith(expect.anything(), { bookType: 'xlsx', type: 'buffer', compression: true })
    expect(mocks.saveAs).toHaveBeenCalledWith(expect.any(Blob), 'usage_2026-08-01_to_2026-08-02.xlsx')
    expect(mocks.bookAppendSheet).toHaveBeenCalledWith(expect.anything(), expect.anything(), 'Usage')
  })

  it('exports numeric cost components, preserves session IDs and defaults missing costs to zero', async () => {
    mocks.list.mockResolvedValueOnce({ items: [], total: 0 }).mockResolvedValueOnce({ items: [
      { ...log, session_id: '=audit-session-001', input_cost: 0.001, image_input_cost: 0.02, image_output_cost: 0.12, output_cost: 0, cache_read_cost: 0, cache_creation_cost: 0 },
      { ...log, id: 2, session_id: null, input_cost: 0, output_cost: 0.003, cache_read_cost: 0.002, cache_creation_cost: 0.004, image_input_cost: undefined, image_output_cost: undefined },
    ], total: 2 })
    await settlePage()
    await userEvent.setup().click(screen.getByRole('button', { name: 'usage.exportExcel' }))
    await waitFor(() => expect(mocks.aoaToSheet).toHaveBeenCalled())
    const [headers, ...rows] = mocks.aoaToSheet.mock.calls[0][0] as [string[], ...unknown[][]]
    const columns = ['admin.usage.inputCost', 'admin.usage.outputCost', 'usage.imageInputCost', 'usage.imageOutputCost', 'admin.usage.cacheReadCost', 'admin.usage.cacheCreationCost'].map(key => headers.indexOf(key))
    expect(rows.map(row => columns.map(column => row[column]))).toEqual([[0.001, 0, 0.02, 0.12, 0, 0], [0, 0.003, 0, 0, 0.002, 0.004]])
    expect(rows[0][headers.indexOf('usage.sessionId')]).toBe('=audit-session-001')
    expect(rows[1][headers.indexOf('usage.sessionId')]).toBe('')
  })

  it('exports first-token, first-output, modality, duration, TPS and unavailable reason for text and image records', async () => {
    mocks.list.mockResolvedValueOnce({ items: [], total: 0 }).mockResolvedValueOnce({ items: [
      { ...log, first_byte_ms: 30, first_token_ms: 120, first_output_ms: 100, first_output_kind: 'text', duration_ms: 345, timing_version: 1, is_complete: false },
      { ...log, id: 2, output_tokens: 0, first_token_ms: null, first_output_ms: 220, first_output_kind: 'image', duration_ms: 500, timing_version: 1 },
    ], total: 2 })
    await settlePage()
    await userEvent.setup().click(screen.getByRole('button', { name: 'usage.exportExcel' }))
    await waitFor(() => expect(mocks.aoaToSheet).toHaveBeenCalled())
    const [headers, ...rows] = mocks.aoaToSheet.mock.calls[0][0] as [string[], ...unknown[][]]
    const names = ['usage.latencyFirstByte', 'usage.latencyFirstToken', 'usage.latencyFirstOutput', 'usage.latencyFirstOutputKind', 'usage.duration', 'usage.averageTps', 'usage.averageTpsNote']
    const indexes = names.map(name => headers.indexOf(name))
    expect(indexes.every(index => index >= 0)).toBe(true)
    expect(indexes).toEqual([indexes[0], indexes[0]! + 1, indexes[0]! + 2, indexes[0]! + 3, indexes[0]! + 4, indexes[0]! + 5, indexes[0]! + 6])
    expect(rows.map(row => indexes.map(index => row[index]))).toEqual([
      [30, 120, 100, 'text', 345, 20 * 1000 / 345, 'usage.averageTpsIncomplete'],
      ['', '', 220, 'image', 500, '', 'usage.timingUnavailableNoTextTokens'],
    ])
  })

  it('disables duplicate exports until the pending export settles', async () => {
    const pending = deferred<{ items: AdminUsageLog[]; total: number }>()
    mocks.list.mockResolvedValueOnce({ items: [], total: 0 }).mockReturnValueOnce(pending.promise)
    await settlePage()
    const user = userEvent.setup()
    const button = screen.getByRole('button', { name: 'usage.exportExcel' })
    await user.click(button)
    expect(button).toBeDisabled()
    await user.click(button)
    expect(mocks.list).toHaveBeenCalledTimes(2)
    await act(async () => pending.resolve({ items: [], total: 0 }))
    await waitFor(() => expect(button).toBeEnabled())
  })

  it('re-enables export after a failure so the same query can be retried', async () => {
    mocks.list.mockResolvedValueOnce({ items: [], total: 0 }).mockRejectedValueOnce(new Error('export failed')).mockResolvedValueOnce({ items: [], total: 0 })
    await settlePage()
    const user = userEvent.setup()
    const button = screen.getByRole('button', { name: 'usage.exportExcel' })
    await user.click(button)
    await waitFor(() => expect(button).toBeEnabled())
    await user.click(button)
    await waitFor(() => expect(mocks.saveAs).toHaveBeenCalledOnce())
  })
  it('writes compressed xlsx output with buffer mode to avoid binary-string array conversion', async () => {
    mocks.list.mockResolvedValueOnce({ items: [], total: 0 }).mockResolvedValueOnce({ items: [log], total: 1 })
    await settlePage()
    await userEvent.setup().click(screen.getByRole('button', { name: 'usage.exportExcel' }))
    await waitFor(() => expect(mocks.saveAs).toHaveBeenCalledOnce())
    expect(mocks.write).toHaveBeenCalledWith(expect.anything(), { bookType: 'xlsx', type: 'buffer', compression: true })
    const [blob, filename] = mocks.saveAs.mock.calls[0] as [Blob, string]
    expect(blob).toBeInstanceOf(Blob)
    expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    expect(filename).toMatch(/^usage_.*_to_.*\.xlsx$/)
  })

  it('produces a readable ZIP-compressed xlsx payload with SheetJS buffer output', async () => {
    const actualXLSX = await vi.importActual<typeof import('xlsx')>('xlsx')
    const ws = actualXLSX.utils.aoa_to_sheet([
      ['Time', 'Model'],
      ['2026-12-24T00:00:00Z', 'gpt-5.6-sol'],
    ])
    const wb = actualXLSX.utils.book_new()
    actualXLSX.utils.book_append_sheet(wb, ws, 'Usage')
    const output = actualXLSX.write(wb, {
      bookType: 'xlsx',
      type: 'buffer',
      compression: true,
    })
    expect(ArrayBuffer.isView(output)).toBe(true)
    expect(Array.from((output as Uint8Array).slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04])
    expect(Array.from((output as Uint8Array).slice(8, 10))).toEqual([0x08, 0x00])
    const parsed = actualXLSX.read(output, { type: 'array' })
    expect(actualXLSX.utils.sheet_to_json(parsed.Sheets.Usage, { header: 1 })).toEqual([
      ['Time', 'Model'],
      ['2026-12-24T00:00:00Z', 'gpt-5.6-sol'],
    ])
  })
})

describe('admin UsagePage cleanup dialog', () => {
  const task = { id: 10, status: 'running', filters: { start_time: '2026-08-01T00:00:00Z', end_time: '2026-08-02T23:59:59Z' }, created_at: '2026-08-01T00:00:00Z', deleted_rows: 1234 }

  it('opens with the current date range and filter snapshot, then lists recent tasks', async () => {
    mocks.getModelStats.mockResolvedValue({ models: [{ model: 'gpt-5' }, { model: 'claude' }] })
    await settlePage()
    await applyDates('2026-08-01', '2026-08-02')
    await choose('usage.model', 'gpt-5')
    mocks.listCleanupTasks.mockResolvedValue({ items: [task], total: 1, page: 1, page_size: 5 })
    await userEvent.setup().click(screen.getByRole('button', { name: 'admin.usage.cleanup.button' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.usage.cleanup.title' })
    expect(within(dialog).getByRole('button', { name: '2026-08-01 - 2026-08-02' })).toBeInTheDocument()
    expect(within(dialog).getByRole('combobox', { name: 'usage.model' })).toHaveTextContent('gpt-5')
    const modelSelect = within(dialog).getByRole('combobox', { name: 'usage.model' })
    await userEvent.setup().click(modelSelect)
    expect(within(screen.getByRole('listbox', { name: 'usage.model' })).getByRole('option', { name: 'claude' })).toBeInTheDocument()
    await userEvent.setup().keyboard('{Escape}')
    expect(within(dialog).getByText(/usage\.model: gpt-5/)).toBeInTheDocument()
    expect(mocks.listCleanupTasks).toHaveBeenCalledWith({ page: 1, page_size: 5 })
    expect(within(dialog).getByText('admin.usage.cleanup.status.running')).toBeInTheDocument()
    expect(within(dialog).getByText(/1,234/)).toBeInTheDocument()
  })

  it('submits only cleanup filters with dates and timezone, then reloads tasks', async () => {
    await settlePage()
    await applyDates('2026-08-01', '2026-08-02')
    await choose('usage.model', 'gpt-5')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'admin.usage.cleanup.button' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.usage.cleanup.title' })
    await user.click(within(dialog).getByRole('button', { name: 'admin.usage.cleanup.submit' }))
    const confirm = await screen.findByRole('dialog', { name: 'admin.usage.cleanup.confirmTitle' })
    await user.click(within(confirm).getByRole('button', { name: 'admin.usage.cleanup.confirmSubmit' }))
    await waitFor(() => expect(mocks.createCleanupTask).toHaveBeenCalledWith({ start_date: '2026-08-01', end_date: '2026-08-02', model: 'gpt-5', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }))
    await waitFor(() => expect(mocks.listCleanupTasks).toHaveBeenCalledTimes(2))
    expect(mocks.showSuccess).toHaveBeenCalledWith('admin.usage.cleanup.submitSuccess')
  })

  it('keeps the dialog open and reports a failed cleanup submission', async () => {
    mocks.createCleanupTask.mockRejectedValue(new Error('cleanup failed'))
    await settlePage()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'admin.usage.cleanup.button' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.usage.cleanup.title' })
    await user.click(within(dialog).getByRole('button', { name: 'admin.usage.cleanup.submit' }))
    await user.click(within(await screen.findByRole('dialog', { name: 'admin.usage.cleanup.confirmTitle' })).getByRole('button', { name: 'admin.usage.cleanup.confirmSubmit' }))
    await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith('admin.usage.cleanup.submitFailed'))
    expect(dialog).toBeInTheDocument()
    expect(mocks.listCleanupTasks).toHaveBeenCalledTimes(1)
  })

  it('allows cancellation only for pending/running tasks and refreshes after confirmation', async () => {
    mocks.listCleanupTasks.mockResolvedValue({ items: [task, { ...task, id: 11, status: 'pending' }, { ...task, id: 12, status: 'succeeded' }], total: 3, page: 1, page_size: 5 })
    await settlePage()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'admin.usage.cleanup.button' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.usage.cleanup.title' })
    const cancelButtons = within(dialog).getAllByRole('button', { name: 'admin.usage.cleanup.cancel' })
    expect(cancelButtons).toHaveLength(2)
    await user.click(cancelButtons[0])
    await user.click(within(await screen.findByRole('dialog', { name: 'admin.usage.cleanup.cancelConfirmTitle' })).getByRole('button', { name: 'admin.usage.cleanup.cancelConfirm' }))
    await waitFor(() => expect(mocks.cancelCleanupTask).toHaveBeenCalledWith(10))
    await waitFor(() => expect(mocks.listCleanupTasks).toHaveBeenCalledTimes(2))
    expect(mocks.showSuccess).toHaveBeenCalledWith('admin.usage.cleanup.cancelSuccess')
  })

  it('stops polling when closed and does not apply a late task response to the next opening', async () => {
    const stale = deferred<{ items: typeof task[]; total: number }>()
    mocks.listCleanupTasks.mockReturnValueOnce(stale.promise).mockResolvedValue({ items: [task], total: 1, page: 1, page_size: 5 })
    await settlePage()
    vi.useFakeTimers()
    fireEvent.click(screen.getByRole('button', { name: 'admin.usage.cleanup.button' }))
    const dialog = screen.getByRole('dialog', { name: 'admin.usage.cleanup.title' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'common.cancel' }))
    expect(screen.queryByRole('dialog', { name: 'admin.usage.cleanup.title' })).not.toBeInTheDocument()
    await act(async () => { vi.advanceTimersByTime(30_000) })
    expect(mocks.listCleanupTasks).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'admin.usage.cleanup.button' }))
    await act(async () => { await Promise.resolve() })
    expect(screen.getByText('admin.usage.cleanup.status.running')).toBeInTheDocument()
    await act(async () => stale.resolve({ items: [], total: 0 }))
    expect(screen.getByText('admin.usage.cleanup.status.running')).toBeInTheDocument()
  })

  it('renders error rows with details, independent column preferences and pagination', async () => {
    mocks.listErrors.mockResolvedValue({ items: [{
      id: 5, user_id: 42, user_email: 'err@test.com', status_code: 500, created_at: '2026-08-01T00:00:00Z',
      message: 'boom', model: 'gpt-5', request_id: 'r-1', client_ip: '1.2.3.4',
    }], total: 40, page: 1, page_size: 20 })
    await settlePage()
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.errors' }))
    expect(await screen.findByText('boom')).toBeInTheDocument()
    expect(screen.getByText('err@test.com')).toBeInTheDocument()
    await user.click(screen.getByTestId('usage-column-settings'))
    let menu = screen.getByTestId('usage-column-menu')
    await user.click(within(menu).getByTestId('usage-column-toggle-actions'))
    await user.click(screen.getByRole('button', { name: 'admin.ops.errorLog.details' }))
    expect(await screen.findByRole('dialog', { name: 'Error detail' })).toHaveTextContent('error detail 5')
    await user.click(screen.getByRole('button', { name: 'close detail' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Error detail' })).not.toBeInTheDocument())

    await user.click(screen.getByTestId('usage-column-settings'))
    menu = screen.getByTestId('usage-column-menu')
    expect(within(menu).getByTestId('usage-column-toggle-message')).toBeInTheDocument()
    await user.click(within(menu).getByTestId('usage-column-toggle-message'))
    expect(screen.getByRole('button', { name: 'admin.ops.errorLog.details' })).toBeInTheDocument()
    await user.click(within(menu).getByRole('button', { name: 'inspection.resetColumns' }))
    const errorPanel = document.querySelector('.usage-errors-workspace') as HTMLElement
    await user.click(within(errorPanel).getAllByRole('button', { name: 'Go to page 2' })[0]!)
    await waitFor(() => expect(mocks.listErrors).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })))
    await user.click(within(errorPanel).getByRole('combobox', { name: 'Rows per page' }))
    await user.click(await screen.findByRole('option', { name: '10' }))
    await waitFor(() => expect(mocks.listErrors).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, page_size: 10 })))
  })

  it('sorts error requests through the error log sort keys', async () => {
    mocks.listErrors.mockResolvedValue({ items: [], total: 0 })
    await settlePage()
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'usage.tabs.errors' }))
    const panel = document.querySelector('.usage-errors-workspace') as HTMLElement
    const statusHeader = within(panel).getAllByRole('columnheader')
      .find(header => header.textContent?.includes('admin.ops.errorLog.status'))!
    await user.click(within(statusHeader).getByRole('button'))
    await waitFor(() => expect(mocks.listErrors).toHaveBeenLastCalledWith(expect.objectContaining({
      sort_by: 'status_code', sort_order: 'asc', page: 1,
    })))
  })

  // Stale label: an older routed user lookup cannot replace a newer selected user label.
  it('does not apply a stale routed user label after user_id changes', async () => {
    let resolveOld!: (user: { id: number; email: string }) => void
    mocks.getUserById.mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve })).mockResolvedValueOnce({ id: 84, email: 'current-user@test.com' })
    mocks.searchUsers.mockResolvedValueOnce([{ id: 84, email: 'current-user@test.com', deleted: false }])
    renderPage('/admin/usage?user_id=42')
    await waitFor(() => expect(mocks.list).toHaveBeenCalled())
    const input = screen.getByPlaceholderText('admin.usage.searchUserPlaceholder')
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: 'current' } })
    const option = await screen.findByRole('button', { name: /current-user@test\.com/ }, { timeout: 1500 })
    await act(async () => { fireEvent.click(option); await Promise.resolve() })
    await waitFor(() => expect(lastListParams().user_id).toBe(84))
    expect(input).toHaveValue('current-user@test.com')
    await act(async () => { resolveOld({ id: 42, email: 'stale-user@test.com' }); await Promise.resolve() })
    expect(input).toHaveValue('current-user@test.com')
  })

  // Cancellation: newer user input is not overwritten when the routed lookup resolves.
  it('does not overwrite newer user input when the routed user lookup succeeds', async () => {
    let resolveLookup!: (user: { id: number; email: string }) => void
    mocks.getUserById.mockReturnValue(new Promise(resolve => { resolveLookup = resolve }))
    renderPage('/admin/usage?user_id=42')
    await waitFor(() => expect(mocks.list).toHaveBeenCalled())
    const input = screen.getByPlaceholderText('admin.usage.searchUserPlaceholder')
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: 'new-search@test.com' } })
    await act(async () => { resolveLookup({ id: 42, email: 'route-user@test.com' }); await Promise.resolve() })
    expect(lastListParams().user_id).toBe(42)
    expect(input).toHaveValue('new-search@test.com')
  })

  // Failure: a rejected routed lookup does not overwrite newer user input.
  it('does not overwrite newer user input when the routed user lookup fails', async () => {
    let rejectLookup!: (error: Error) => void
    mocks.getUserById.mockReturnValue(new Promise((_, reject) => { rejectLookup = reject }))
    renderPage('/admin/usage?user_id=42')
    await waitFor(() => expect(mocks.list).toHaveBeenCalled())
    const input = screen.getByPlaceholderText('admin.usage.searchUserPlaceholder')
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: 'new-search@test.com' } })
    await act(async () => { rejectLookup(new Error('lookup failed')); await Promise.resolve() })
    expect(lastListParams().user_id).toBe(42)
    expect(input).toHaveValue('new-search@test.com')
  })
})
