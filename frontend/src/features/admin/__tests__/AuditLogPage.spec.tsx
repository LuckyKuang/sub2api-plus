import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AuditLogPage from '../AuditLogPage'
import type { AuditLog, AuditLogListResponse } from '@/api/admin/audit'

const api = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn(), clear: vi.fn(), getStatus: vi.fn() }))
const toast = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn() }))

vi.mock('@/api/admin/audit', () => ({ default: api }))
vi.mock('@/api', () => ({ totpAPI: { getStatus: api.getStatus } }))
vi.mock('@/stores/app', () => ({
  useAppStore: (selector: (state: typeof toast) => unknown) => selector(toast),
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number; defaultValue?: string }) =>
      options?.count === undefined ? (options?.defaultValue ?? key) : `${key}:${options.count}`,
    i18n: { language: 'en' },
  }),
}))

const NOW = new Date('2026-01-15T10:30:00.000Z')

function log(overrides: Partial<AuditLog> = {}): AuditLog {
  return {
    id: 1,
    created_at: '2026-01-15T09:00:00.000Z',
    actor_email: 'admin@example.test',
    actor_role: 'admin',
    auth_method: 'jwt',
    credential_masked: 'sk-***-42',
    action: 'account.update',
    method: 'PUT',
    path: '/api/v1/admin/accounts/1',
    request_id: 'req-1',
    client_ip: '203.0.113.8',
    user_agent: 'AuditTest/1.0',
    status_code: 200,
    latency_ms: 17,
    request_body: '{"name":"renamed","nested":{"enabled":true}}',
    extra: { changed: ['name'] },
    ...overrides,
  }
}

function pageOf(items: AuditLog[], total = items.length, pageNumber = 1, pageSize = 20): AuditLogListResponse {
  return { items, total, page: pageNumber, page_size: pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}

async function mount() {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime, delay: null })
  const view = render(<AuditLogPage />)
  await waitFor(() => expect(api.list).toHaveBeenCalledOnce())
  return { user, view }
}

async function mountLoaded(items: AuditLog[] = [log()], total = items.length) {
  api.list.mockResolvedValueOnce(pageOf(items, total))
  const result = await mount()
  if (items.length) await screen.findByText(items[0]!.action)
  else await screen.findByText('admin.audit.empty')
  return result
}

async function chooseOption(trigger: HTMLElement, name: string | RegExp) {
  fireEvent.click(trigger)
  const listbox = await screen.findByRole('listbox')
  const label = within(listbox).getByText(name, { selector: '.select-option-label', exact: typeof name === 'string' })
  const option = label.closest('[role="option"]') as HTMLElement
  vi.setSystemTime(NOW)
  fireEvent.click(option)
}

function filterSelect(label: string) {
  return within(screen.getByTestId('audit-filters-card')).getByText(label, { selector: 'label' }).parentElement!.querySelector('[role="combobox"]') as HTMLElement
}

async function openTotp(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'admin.audit.clearAll' }))
  const confirmation = await screen.findByRole('dialog', { name: 'admin.audit.clearConfirm.title' })
  expect(api.clear).not.toHaveBeenCalled()
  await user.click(within(confirmation).getByRole('button', { name: 'admin.audit.clearAll' }))
  return screen.getByRole('dialog', { name: 'admin.audit.clearConfirm.totpTitle' })
}

async function setPickerValue(triggerLabel: string, value: string) {
  fireEvent.click(screen.getByRole('button', { name: triggerLabel, exact: true }))
  const panel = screen.getByRole('dialog', { name: 'Select date and time' })
  const [date, time = '00:00'] = value.split('T')
  const [hour, minute] = time.split(':')
  const day = within(panel).getByRole('gridcell', { name: new Intl.DateTimeFormat('en', { month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${date}T12:00:00`)) })
  fireEvent.click(day)
  fireEvent.change(within(panel).getByRole('spinbutton', { name: 'Hours' }), { target: { value: hour } })
  fireEvent.change(within(panel).getByRole('spinbutton', { name: 'Minutes' }), { target: { value: minute } })
  fireEvent.click(within(panel).getByRole('button', { name: 'Apply' }))
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(NOW)
  api.list.mockReset().mockResolvedValue(pageOf([]))
  api.get.mockReset().mockResolvedValue(log())
  api.clear.mockReset().mockResolvedValue({ deleted: 0 })
  api.getStatus.mockReset().mockResolvedValue({ enabled: true })
  toast.showError.mockReset()
  toast.showSuccess.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
})

// Success/failure/boundary and forbidden-side-effect expectations follow the
// legacy AuditLogView flow and the backend audit/TOTP contracts.
describe('AuditLogPage list and filters', () => {
  it('loads the default page once, disables actions while pending, then renders rows and fallbacks', async () => {
    const pending = deferred<AuditLogListResponse>()
    api.list.mockReturnValueOnce(pending.promise)
    render(<AuditLogPage />)

    expect(api.list).toHaveBeenCalledOnce()
    expect(api.list).toHaveBeenCalledWith({
      page: 1, page_size: 20, q: undefined, actor_email: undefined, action: undefined,
      client_ip: undefined, method: undefined, auth_method: undefined, success: undefined,
    })
    expect(screen.getByRole('button', { name: 'common.search' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'common.reset' })).toBeDisabled()
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument()
    expect(api.get).not.toHaveBeenCalled()
    expect(api.clear).not.toHaveBeenCalled()

    await act(async () => pending.resolve(pageOf([
      log(), log({ id: 2, actor_email: '', actor_role: 'viewer', auth_method: 'mcp_oauth', client_ip: '', latency_ms: 0 }),
    ])))
    expect((await screen.findAllByText('account.update'))[0]).toBeVisible()
    expect(screen.getByText('admin@example.test')).toBeVisible()
    expect(screen.getByText(/MCP OAuth/)).toBeVisible()
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('17 ms').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'common.search' })).toBeEnabled()
    expect(document.querySelector('[aria-busy="true"]')).not.toBeInTheDocument()
  })

  it('renders the empty state without pagination and does not invent records', async () => {
    await mountLoaded([], 0)
    expect(screen.getByText('admin.audit.empty')).toBeVisible()
    expect(screen.queryByRole('navigation', { name: 'Pagination' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'admin.audit.columns.detail' })).not.toBeInTheDocument()
    expect(api.clear).not.toHaveBeenCalled()
  })

  it('reports an initial failure and recovers on search without duplicate requests', async () => {
    api.list.mockRejectedValueOnce(new Error('list offline')).mockResolvedValueOnce(pageOf([log()]))
    const { user } = await mount()
    await waitFor(() => expect(toast.showError).toHaveBeenCalledWith('list offline'))
    expect(screen.getByText('admin.audit.empty')).toBeVisible()
    expect(screen.getByRole('button', { name: 'common.search' })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: 'common.search' }))
    expect(await screen.findByText('account.update')).toBeVisible()
    expect(api.list).toHaveBeenCalledTimes(2)
    expect(toast.showError).toHaveBeenCalledOnce()
  })

  it('falls back to the localized list error when the failure has no message', async () => {
    api.list.mockRejectedValueOnce({})
    await mount()
    await waitFor(() => expect(toast.showError).toHaveBeenCalledWith('admin.audit.loadFailed'))
  })

  it('submits exact trimmed text filters with Enter and search, including whitespace-only omission', async () => {
    const { user } = await mountLoaded()
    const fields = screen.getByTestId('audit-filters-card')
    const q = within(fields).getByPlaceholderText('admin.audit.filters.qPlaceholder')
    await user.click(screen.getByTestId('audit-more-filters'))
    const actor = within(within(fields).getByText('admin.audit.filters.actorEmail', { selector: 'label' }).parentElement!).getByRole('textbox')
    const action = within(within(fields).getByText('admin.audit.filters.action', { selector: 'label' }).parentElement!).getByRole('textbox')
    const ip = within(within(fields).getByText('admin.audit.filters.clientIp', { selector: 'label' }).parentElement!).getByRole('textbox')
    for (const [input, value] of [[q, '  account.update  '], [actor, '  admin@example.test  '], [action, '  account.update  '], [ip, '  203.0.113.8  ']] as const) {
      fireEvent.change(input, { target: { value } })
      expect(input).toHaveValue(value.trim())
    }
    fireEvent.keyUp(action, { key: 'Enter' })
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2))
    expect(api.list).toHaveBeenLastCalledWith({
      page: 1, page_size: 20, q: 'account.update', actor_email: 'admin@example.test',
      action: 'account.update', client_ip: '203.0.113.8', method: undefined,
      auth_method: undefined, success: undefined,
    })

    fireEvent.change(q, { target: { value: '   ' } })
    await user.click(screen.getByRole('button', { name: 'common.search' }))
    expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ q: undefined, actor_email: 'admin@example.test' }))
  })

  it('collapses secondary conditions behind a more-filters toggle with an active count badge', async () => {
    const { user } = await mountLoaded()
    const advanced = screen.getByTestId('audit-advanced-filters')
    const toggle = screen.getByTestId('audit-more-filters')
    expect(advanced.style.display).toBe('none')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(toggle).toHaveTextContent('admin.audit.filters.moreFilters')
    expect(screen.queryByTestId('audit-advanced-filter-count')).not.toBeInTheDocument()

    await user.click(toggle)
    expect(advanced.style.display).toBe('')
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(toggle).toHaveTextContent('admin.audit.filters.fewerFilters')

    const actor = within(within(advanced).getByText('admin.audit.filters.actorEmail', { selector: 'label' }).parentElement!).getByRole('textbox')
    fireEvent.change(actor, { target: { value: 'admin@example.test' } })
    await user.click(toggle)
    expect(advanced.style.display).toBe('none')
    expect(screen.getByTestId('audit-advanced-filter-count')).toHaveTextContent('1')

    await user.click(toggle)
    fireEvent.change(actor, { target: { value: '' } })
    await user.click(toggle)
    expect(screen.queryByTestId('audit-advanced-filter-count')).not.toBeInTheDocument()
  })

  it('searches immediately when method, auth method, or result changes and resets every filter', async () => {
    const { user } = await mountLoaded()
    await chooseOption(filterSelect('admin.audit.filters.method'), 'DELETE')
    expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ method: 'DELETE', page: 1 }))
    await chooseOption(filterSelect('admin.audit.filters.authMethod'), 'MCP OAuth')
    expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ method: 'DELETE', auth_method: 'mcp_oauth' }))
    await chooseOption(filterSelect('admin.audit.filters.result'), 'admin.audit.filters.resultFailure')
    expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ auth_method: 'mcp_oauth', success: 'false' }))
    await chooseOption(filterSelect('admin.audit.filters.authMethod'), 'Admin API Key')
    expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ auth_method: 'admin_api_key' }))
    await chooseOption(filterSelect('admin.audit.filters.result'), 'admin.audit.filters.resultSuccess')
    expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ success: 'true' }))

    await waitFor(() => expect(screen.getByRole('button', { name: 'common.reset' })).toBeEnabled())
    const calls = api.list.mock.calls.length
    await user.click(screen.getByRole('button', { name: 'common.reset' }))
    expect(api.list).toHaveBeenCalledTimes(calls + 1)
    expect(api.list).toHaveBeenLastCalledWith({
      page: 1, page_size: 20, q: undefined, actor_email: undefined, action: undefined,
      client_ip: undefined, method: undefined, auth_method: undefined, success: undefined,
    })
    expect(filterSelect('admin.audit.filters.method')).toHaveTextContent('admin.audit.filters.all')
    expect(filterSelect('admin.audit.filters.authMethod')).toHaveTextContent('admin.audit.filters.all')
    expect(filterSelect('admin.audit.filters.result')).toHaveTextContent('admin.audit.filters.all')
  })

  it.each([
    ['30m', 30], ['1h', 60], ['6h', 360], ['24h', 1440], ['7d', 10080], ['30d', 43200],
  ])('uses the frozen system time for the %s preset', async (preset, minutes) => {
    await mountLoaded()
    await chooseOption(filterSelect('admin.dashboard.timeRange'), `admin.ops.timeRange.${preset}`)
    expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({
      start_time: new Date(NOW.getTime() - minutes * 60000).toISOString(), page: 1,
    }))
    expect(api.list.mock.calls.at(-1)![0]).not.toHaveProperty('end_time')
  })

  it('opens a local-time custom range, converts to RFC3339, retains values on reopen, and cancels without searching', async () => {
    const { user } = await mountLoaded()
    await chooseOption(filterSelect('admin.dashboard.timeRange'), 'admin.ops.timeRange.custom')
    const dialog = screen.getByRole('dialog', { name: 'admin.ops.timeRange.custom' })
    expect(within(dialog).getByRole('button', { name: 'admin.ops.customTimeRange.startTime' })).toHaveTextContent(
      `${NOW.toLocaleString('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).replaceAll('/', '-')} ${NOW.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }).replace(':', ':')}`.replace('10:30', '09:30'),
    )
    expect(api.list).toHaveBeenCalledOnce()

    const pad = (n: number) => String(n).padStart(2, '0')
    const local = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
    const start = new Date(NOW.getTime() - 2 * 3600000)
    const end = new Date(NOW.getTime() - 3600000)
    await setPickerValue('admin.ops.customTimeRange.startTime', local(start))
    await setPickerValue('admin.ops.customTimeRange.endTime', local(end))
    await user.click(within(dialog).getByRole('button', { name: 'common.confirm' }))
    expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({
      start_time: start.toISOString(), end_time: end.toISOString(), page: 1,
    }))
    expect(screen.queryByRole('dialog', { name: 'admin.ops.timeRange.custom' })).not.toBeInTheDocument()

    const calls = api.list.mock.calls.length
    await user.click(filterSelect('admin.dashboard.timeRange'))
    await user.click(await screen.findByRole('option', { name: /admin.ops.timeRange.custom \(/ }))
    expect(within(screen.getByRole('dialog', { name: 'admin.ops.timeRange.custom' })).getByRole('button', { name: 'admin.ops.customTimeRange.startTime' })).toHaveTextContent(local(start).replace('T', ' '))
    await user.click(within(screen.getByRole('dialog', { name: 'admin.ops.timeRange.custom' })).getByRole('button', { name: 'common.cancel' }))
    expect(api.list).toHaveBeenCalledTimes(calls)
    expect(filterSelect('admin.dashboard.timeRange')).toHaveTextContent(/admin.ops.timeRange.custom \(/)
  })

  it('keeps the applied range when custom confirmation is cancelled', async () => {
    const { user } = await mountLoaded()
    await chooseOption(filterSelect('admin.dashboard.timeRange'), 'admin.ops.timeRange.30m')
    await chooseOption(filterSelect('admin.dashboard.timeRange'), 'admin.ops.timeRange.custom')
    await user.click(within(screen.getByRole('dialog', { name: 'admin.ops.timeRange.custom' })).getByRole('button', { name: 'common.cancel' }))
    expect(api.list).toHaveBeenCalledTimes(2)
    expect(filterSelect('admin.dashboard.timeRange')).toHaveTextContent('admin.ops.timeRange.30m')
  })

  it('requires both custom endpoints and refuses invalid or reversed ranges without changing the applied filter', async () => {
    const { user } = await mountLoaded()
    await chooseOption(filterSelect('admin.dashboard.timeRange'), 'admin.ops.timeRange.custom')
    const dialog = screen.getByRole('dialog', { name: 'admin.ops.timeRange.custom' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'admin.ops.customTimeRange.startTime' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Select date and time' })).getByRole('button', { name: 'Clear' }))
    expect(within(dialog).getByRole('button', { name: 'common.confirm' })).toBeDisabled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'common.confirm' }))
    expect(api.list).toHaveBeenCalledOnce()

    const pad = (n: number) => String(n).padStart(2, '0')
    const date = `${NOW.getFullYear()}-${pad(NOW.getMonth() + 1)}-${pad(NOW.getDate())}`
    await setPickerValue('admin.ops.customTimeRange.startTime', `${date}T11:00`)
    await setPickerValue('admin.ops.customTimeRange.endTime', `${date}T10:30`)
    await user.click(within(dialog).getByRole('button', { name: 'common.confirm' }))
    expect(api.list).toHaveBeenCalledOnce()
    expect(toast.showError).toHaveBeenCalledWith('dates.outOfRange')
    expect(dialog).toBeVisible()
    expect(filterSelect('admin.dashboard.timeRange')).toHaveTextContent('admin.audit.filters.all')

    await setPickerValue('admin.ops.customTimeRange.startTime', `${date}T10:30`)
    await user.click(within(dialog).getByRole('button', { name: 'common.confirm' }))
    expect(api.list).toHaveBeenCalledOnce()
    expect(toast.showError).toHaveBeenCalledTimes(2)
    expect(dialog).toBeVisible()
  })

  it('resets custom and preset time filters back to all time', async () => {
    const { user } = await mountLoaded()
    await chooseOption(filterSelect('admin.dashboard.timeRange'), 'admin.ops.timeRange.24h')
    await waitFor(() => expect(screen.getByRole('button', { name: 'common.reset' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'common.reset' }))
    expect(filterSelect('admin.dashboard.timeRange')).toHaveTextContent('admin.audit.filters.all')
    expect(api.list.mock.calls.at(-1)![0]).not.toHaveProperty('start_time')
    expect(api.list.mock.calls.at(-1)![0]).not.toHaveProperty('end_time')
  })

  it('paginates and resets to page one when page size or filters change', async () => {
    api.list.mockImplementation(async (query: { page: number; page_size: number }) => pageOf([log({ action: `audit.page.${query.page}` })], 120, query.page, query.page_size))
    const { user } = await mountLoaded([log()], 120)
    const pagination = document.querySelector('.pagination-desktop') as HTMLElement
    fireEvent.click(within(pagination).getByRole('button', { name: 'Next page' }))
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, page_size: 20 })))
    expect(within(pagination).getByRole('button', { name: 'Go to page 2' })).toHaveAttribute('aria-current', 'page')

    await user.click(within(pagination).getByRole('combobox', { name: 'Rows per page' }))
    await user.click(await screen.findByRole('option', { name: '50' }))
    expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, page_size: 50 }))
    expect(within(pagination).getByRole('button', { name: 'Go to page 1' })).toHaveAttribute('aria-current', 'page')

    fireEvent.click(within(pagination).getByRole('button', { name: 'Next page' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'common.search' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'common.search' }))
    expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, page_size: 50 }))
  })

  it('keeps the newest list result and loading state when requests resolve out of order', async () => {
    await mountLoaded()
    const older = deferred<AuditLogListResponse>()
    api.list.mockReset().mockReturnValueOnce(older.promise).mockResolvedValueOnce(pageOf([log({ action: 'newest.action' })], 1))
    await chooseOption(filterSelect('admin.dashboard.timeRange'), 'admin.ops.timeRange.30m')
    expect(screen.getByRole('button', { name: 'common.search' })).toBeDisabled()
    await chooseOption(filterSelect('admin.dashboard.timeRange'), 'admin.ops.timeRange.1h')
    expect(await screen.findByText('newest.action')).toBeVisible()
    expect(screen.getByRole('button', { name: 'common.search' })).toBeEnabled()

    await act(async () => older.resolve(pageOf([log({ action: 'stale.action' })], 1)))
    expect(screen.getByText('newest.action')).toBeVisible()
    expect(screen.queryByText('stale.action')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'common.search' })).toBeEnabled()
  })

  it('ignores stale list failures and stale loading completion after a newer success', async () => {
    await mountLoaded()
    const older = deferred<AuditLogListResponse>()
    api.list.mockReset().mockReturnValueOnce(older.promise).mockResolvedValueOnce(pageOf([log({ action: 'fresh.action' })]))
    await chooseOption(filterSelect('admin.dashboard.timeRange'), 'admin.ops.timeRange.30m')
    await chooseOption(filterSelect('admin.dashboard.timeRange'), 'admin.ops.timeRange.1h')
    await screen.findByText('fresh.action')
    await act(async () => older.reject(new Error('stale failure')))
    expect(toast.showError).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'common.search' })).toBeEnabled()
    expect(screen.getByText('fresh.action')).toBeVisible()
  })
})

describe('AuditLogPage detail', () => {
  it('loads detail on demand, renders metadata and pretty JSON/raw body/extra, and closes without another fetch', async () => {
    const { user } = await mountLoaded()
    expect(api.get).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'admin.audit.columns.detail' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.audit.detail.title' })
    expect(api.get).toHaveBeenCalledWith(1)
    expect(within(dialog).getByText('admin@example.test')).toBeVisible()
    expect(within(dialog).getByText('JWT')).toBeVisible()
    expect(within(dialog).getByText('sk-***-42')).toBeVisible()
    expect(within(dialog).getByText('req-1')).toBeVisible()
    expect(within(dialog).getByText('AuditTest/1.0')).toBeVisible()
    const prettyBody = JSON.stringify({ name: 'renamed', nested: { enabled: true } }, null, 2)
    const prettyExtra = JSON.stringify({ changed: ['name'] }, null, 2)
    expect(within(dialog).getByText((_, element) => element?.tagName === 'PRE' && element.textContent === prettyBody)).toBeVisible()
    expect(within(dialog).getByText((_, element) => element?.tagName === 'PRE' && element.textContent === prettyExtra)).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'Close modal' }))
    expect(screen.queryByRole('dialog', { name: 'admin.audit.detail.title' })).not.toBeInTheDocument()
    expect(api.get).toHaveBeenCalledOnce()
  })

  it('renders malformed JSON unchanged and omits absent body and empty extra sections', async () => {
    api.get.mockResolvedValueOnce(log({ request_body: '{not json', extra: {} }))
    const { user } = await mountLoaded()
    await user.click(screen.getByRole('button', { name: 'admin.audit.columns.detail' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.audit.detail.title' })
    expect(within(dialog).getByText('{not json')).toBeVisible()
    expect(within(dialog).queryByRole('heading', { name: 'admin.audit.detail.extra' })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('heading', { name: 'admin.audit.detail.requestBody' })).toBeVisible()
  })

  it('shows detail loading, reports failure, closes the dialog, and can recover', async () => {
    const pending = deferred<AuditLog>()
    api.get.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(log({ id: 2, action: 'recovered.detail' }))
    const { user } = await mountLoaded([log(), log({ id: 2, action: 'second.row' })])
    await user.click(screen.getAllByRole('button', { name: 'admin.audit.columns.detail' })[0]!)
    expect(within(screen.getByRole('dialog', { name: 'admin.audit.detail.title' })).getByText('common.loading')).toBeVisible()
    expect(within(screen.getByRole('dialog', { name: 'admin.audit.detail.title' })).queryByText('account.update')).not.toBeInTheDocument()
    await act(async () => pending.reject(new Error('detail offline')))
    await waitFor(() => expect(toast.showError).toHaveBeenCalledWith('detail offline'))
    expect(screen.queryByRole('dialog', { name: 'admin.audit.detail.title' })).not.toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'admin.audit.columns.detail' })[1]!)
    expect(within(await screen.findByRole('dialog', { name: 'admin.audit.detail.title' })).getByText('recovered.detail')).toBeVisible()
    expect(api.get).toHaveBeenNthCalledWith(2, 2)
  })

  it('keeps the newest detail and ignores a late older response', async () => {
    const older = deferred<AuditLog>()
    api.get.mockReturnValueOnce(older.promise).mockResolvedValueOnce(log({ id: 2, action: 'new.detail' }))
    const { user } = await mountLoaded([log(), log({ id: 2, action: 'second.row' })])
    await user.click(screen.getAllByRole('button', { name: 'admin.audit.columns.detail' })[0]!)
    await user.click(within(screen.getByRole('dialog', { name: 'admin.audit.detail.title' })).getByRole('button', { name: 'Close modal' }))
    await user.click(screen.getAllByRole('button', { name: 'admin.audit.columns.detail' })[1]!)
    const dialog = await screen.findByRole('dialog', { name: 'admin.audit.detail.title' })
    expect(within(dialog).getByText('new.detail')).toBeVisible()
    await act(async () => older.resolve(log({ action: 'old.detail' })))
    expect(within(dialog).getByText('new.detail')).toBeVisible()
    expect(within(dialog).queryByText('old.detail')).not.toBeInTheDocument()
  })

  it('ignores stale detail failures without closing or loading over the newer detail', async () => {
    const older = deferred<AuditLog>()
    api.get.mockReturnValueOnce(older.promise).mockResolvedValueOnce(log({ id: 2, action: 'new.detail' }))
    const { user } = await mountLoaded([log(), log({ id: 2, action: 'second.row' })])
    await user.click(screen.getAllByRole('button', { name: 'admin.audit.columns.detail' })[0]!)
    await user.click(screen.getAllByRole('button', { name: 'admin.audit.columns.detail' })[1]!)
    const dialog = await screen.findByRole('dialog', { name: 'admin.audit.detail.title' })
    await act(async () => older.reject(new Error('stale detail failure')))
    expect(toast.showError).not.toHaveBeenCalled()
    expect(dialog).toBeVisible()
    expect(within(dialog).getByText('new.detail')).toBeVisible()
    expect(within(dialog).queryByText('common.loading')).not.toBeInTheDocument()
  })

  it('does not reopen a closed detail dialog when its pending request resolves', async () => {
    const pending = deferred<AuditLog>()
    api.get.mockReturnValueOnce(pending.promise)
    const { user } = await mountLoaded()
    await user.click(screen.getByRole('button', { name: 'admin.audit.columns.detail' }))
    await user.click(within(screen.getByRole('dialog', { name: 'admin.audit.detail.title' })).getByRole('button', { name: 'Close modal' }))
    await act(async () => pending.resolve(log()))
    expect(screen.queryByRole('dialog', { name: 'admin.audit.detail.title' })).not.toBeInTheDocument()
  })
})

describe('AuditLogPage clear-all', () => {
  it('does not open confirmation or clear when TOTP is disabled', async () => {
    api.getStatus.mockResolvedValueOnce({ enabled: false })
    const { user } = await mountLoaded()
    await user.click(screen.getByRole('button', { name: 'admin.audit.clearAll' }))
    await waitFor(() => expect(toast.showError).toHaveBeenCalledWith('stepUp.notEnabled'))
    expect(api.getStatus).toHaveBeenCalledOnce()
    expect(screen.queryByRole('dialog', { name: 'admin.audit.clearConfirm.title' })).not.toBeInTheDocument()
    expect(api.clear).not.toHaveBeenCalled()
  })

  it('reports TOTP status failure without confirmation and allows retry', async () => {
    api.getStatus.mockRejectedValueOnce(new Error('status offline'))
    const { user } = await mountLoaded()
    await user.click(screen.getByRole('button', { name: 'admin.audit.clearAll' }))
    await waitFor(() => expect(toast.showError).toHaveBeenCalledWith('status offline'))
    expect(screen.queryByRole('dialog', { name: 'admin.audit.clearConfirm.title' })).not.toBeInTheDocument()
    expect(api.clear).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'admin.audit.clearAll' }))
    expect(await screen.findByRole('dialog', { name: 'admin.audit.clearConfirm.title' })).toBeVisible()
    expect(api.clear).not.toHaveBeenCalled()
  })

  it('deduplicates the status check and cancels confirmation without clearing', async () => {
    const pending = deferred<{ enabled: boolean }>()
    api.getStatus.mockReturnValueOnce(pending.promise)
    const { user } = await mountLoaded()
    const clear = screen.getByRole('button', { name: 'admin.audit.clearAll' })
    await user.click(clear)
    await user.click(clear)
    expect(api.getStatus).toHaveBeenCalledOnce()
    await act(async () => pending.resolve({ enabled: true }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.audit.clearConfirm.title' })
    await user.click(within(dialog).getByRole('button', { name: 'common.cancel' }))
    expect(screen.queryByRole('dialog', { name: 'admin.audit.clearConfirm.title' })).not.toBeInTheDocument()
    expect(api.clear).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog', { name: 'admin.audit.clearConfirm.totpTitle' })).not.toBeInTheDocument()
  })

  it('requires exactly six digits and ignores Enter/click until the gate passes', async () => {
    const { user } = await mountLoaded()
    const dialog = await openTotp(user)
    const input = within(dialog).getByRole('textbox')
    const submit = within(dialog).getByRole('button', { name: 'admin.audit.clearAll' })
    expect(input).toHaveAttribute('inputmode', 'numeric')
    expect(input).toHaveAttribute('maxlength', '6')
    expect(submit).toBeDisabled()
    for (const value of ['12345', 'abcdef', '1234567']) {
      fireEvent.change(input, { target: { value } })
      fireEvent.keyUp(input, { key: 'Enter' })
      fireEvent.click(submit)
      expect(api.clear).not.toHaveBeenCalled()
    }
    fireEvent.change(input, { target: { value: '  123456  ' } })
    expect(input).toHaveValue('123456')
    expect(submit).toBeEnabled()
    await user.click(submit)
    expect(api.clear).toHaveBeenCalledOnce()
    expect(api.clear).toHaveBeenCalledWith('123456')
  })

  it('prevents duplicate clear calls from click and Enter while pending', async () => {
    const pending = deferred<{ deleted: number }>()
    api.clear.mockReturnValueOnce(pending.promise)
    const { user } = await mountLoaded()
    const dialog = await openTotp(user)
    const input = within(dialog).getByRole('textbox')
    fireEvent.change(input, { target: { value: '123456' } })
    const submit = within(dialog).getByRole('button', { name: 'admin.audit.clearAll' })
    fireEvent.click(submit)
    fireEvent.keyUp(input, { key: 'Enter' })
    fireEvent.click(submit)
    expect(api.clear).toHaveBeenCalledOnce()
    expect(submit).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'common.cancel' })).toBeDisabled()
    expect(within(dialog).queryByRole('button', { name: 'Close modal' })).not.toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(dialog).toBeVisible()
    await act(async () => pending.resolve({ deleted: 2 }))
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2))
  })

  it('refreshes page one after success, reports the server count, and closes the TOTP dialog', async () => {
    api.clear.mockResolvedValueOnce({ deleted: 42 })
    api.list.mockImplementation(async (query: { page: number; page_size: number }) => pageOf([log({ action: `after.clear.${query.page}` })], 1, query.page, query.page_size))
    const { user } = await mountLoaded([log()], 120)
    const pagination = document.querySelector('.pagination-desktop') as HTMLElement
    fireEvent.click(within(pagination).getByRole('button', { name: 'Next page' }))
    const dialog = await openTotp(user)
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: '654321' } })
    await user.click(within(dialog).getByRole('button', { name: 'admin.audit.clearAll' }))
    await waitFor(() => expect(toast.showSuccess).toHaveBeenCalledWith('admin.audit.clearConfirm.success:42'))
    expect(api.clear).toHaveBeenCalledWith('654321')
    expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, page_size: 20 }))
    expect(screen.queryByRole('dialog', { name: 'admin.audit.clearConfirm.totpTitle' })).not.toBeInTheDocument()
    expect(toast.showError).not.toHaveBeenCalled()
  })

  it('resets the code and does not refresh on failure, then allows a corrected retry', async () => {
    api.clear.mockRejectedValueOnce(new Error('bad totp')).mockResolvedValueOnce({ deleted: 0 })
    const { user } = await mountLoaded()
    const dialog = await openTotp(user)
    const input = within(dialog).getByRole('textbox')
    fireEvent.change(input, { target: { value: '111111' } })
    await user.click(within(dialog).getByRole('button', { name: 'admin.audit.clearAll' }))
    await waitFor(() => expect(toast.showError).toHaveBeenCalledWith('bad totp'))
    expect(input).toHaveValue('')
    expect(dialog).toBeVisible()
    expect(api.list).toHaveBeenCalledOnce()
    expect(toast.showSuccess).not.toHaveBeenCalled()
    expect(within(dialog).getByRole('button', { name: 'admin.audit.clearAll' })).toBeDisabled()

    fireEvent.change(input, { target: { value: '222222' } })
    await user.click(within(dialog).getByRole('button', { name: 'admin.audit.clearAll' }))
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2))
    expect(api.clear).toHaveBeenNthCalledWith(2, '222222')
    expect(toast.showSuccess).toHaveBeenCalledWith('admin.audit.clearConfirm.success:0')
  })

  it('uses the localized clear failure fallback', async () => {
    api.clear.mockRejectedValueOnce({})
    const { user } = await mountLoaded()
    const dialog = await openTotp(user)
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: '123456' } })
    await user.click(within(dialog).getByRole('button', { name: 'admin.audit.clearAll' }))
    await waitFor(() => expect(toast.showError).toHaveBeenCalledWith('admin.audit.clearConfirm.failed'))
    expect(api.list).toHaveBeenCalledOnce()
  })

  it('cancels TOTP without clearing when idle', async () => {
    const { user } = await mountLoaded()
    const dialog = await openTotp(user)
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: '123456' } })
    await user.click(within(dialog).getByRole('button', { name: 'common.cancel' }))
    expect(screen.queryByRole('dialog', { name: 'admin.audit.clearConfirm.totpTitle' })).not.toBeInTheDocument()
    expect(api.clear).not.toHaveBeenCalled()
  })
})

describe('AuditLogPage unmount isolation', () => {
  it.each(['resolve', 'reject'] as const)('ignores a pending clear %s after unmount without refreshing or toasting', async outcome => {
    const pending = deferred<{ deleted: number }>()
    api.clear.mockReturnValueOnce(pending.promise)
    const { user, view } = await mountLoaded()
    const dialog = await openTotp(user)
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: '123456' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'admin.audit.clearAll' }))
    expect(api.clear).toHaveBeenCalledOnce()
    view.unmount()
    await act(async () => {
      if (outcome === 'resolve') pending.resolve({ deleted: 9 })
      else pending.reject(new Error('late clear failure'))
    })
    expect(api.list).toHaveBeenCalledOnce()
    expect(toast.showSuccess).not.toHaveBeenCalled()
    expect(toast.showError).not.toHaveBeenCalled()
  })

  it('does not open confirmation when a pending TOTP status check resolves after unmount', async () => {
    const pending = deferred<{ enabled: boolean }>()
    api.getStatus.mockReturnValueOnce(pending.promise)
    const { user, view } = await mountLoaded()
    await user.click(screen.getByRole('button', { name: 'admin.audit.clearAll' }))
    view.unmount()
    await act(async () => pending.resolve({ enabled: true }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(api.clear).not.toHaveBeenCalled()
    expect(toast.showError).not.toHaveBeenCalled()
    expect(toast.showSuccess).not.toHaveBeenCalled()
  })

  it('ignores a pending list resolution or rejection after unmount without toasting', async () => {
    const pending = deferred<AuditLogListResponse>()
    api.list.mockReturnValueOnce(pending.promise)
    const view = render(<AuditLogPage />)
    view.unmount()
    await act(async () => pending.reject(new Error('late list failure')))
    expect(toast.showError).not.toHaveBeenCalled()
    expect(toast.showSuccess).not.toHaveBeenCalled()
    expect(api.list).toHaveBeenCalledOnce()
  })

  it('ignores pending detail resolution and rejection after unmount without toasting', async () => {
    const pending = deferred<AuditLog>()
    api.get.mockReturnValueOnce(pending.promise)
    const { user, view } = await mountLoaded()
    await user.click(screen.getByRole('button', { name: 'admin.audit.columns.detail' }))
    view.unmount()
    await act(async () => pending.reject(new Error('late detail failure')))
    expect(toast.showError).not.toHaveBeenCalled()
    expect(toast.showSuccess).not.toHaveBeenCalled()
    expect(api.get).toHaveBeenCalledOnce()
  })
})
