import type { ReactNode } from 'react'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { beginSupportTransition, endSupportTransition } from '@/utils/adminSupportContext'
import AccountsPage from '../AccountsPage'

const accountsAPI = vi.hoisted(() => ({ list: vi.fn(), getExportRequirements: vi.fn(), getBatchTodayStats: vi.fn(), getBatchUsage: vi.fn(), getUsage: vi.fn(), update: vi.fn(), getTempUnschedulableStatus: vi.fn(), recoverState: vi.fn() }))
const groupsAPI = vi.hoisted(() => ({ getAllIncludingInactive: vi.fn() }))
const proxiesAPI = vi.hoisted(() => ({ getAll: vi.fn() }))
const tlsAPI = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('@/api/admin/accounts', () => ({ default: accountsAPI, update: accountsAPI.update }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/proxies', () => ({ default: proxiesAPI }))
vi.mock('@/api/admin/tlsFingerprintProfile', () => ({ default: tlsAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn>; showSuccess: ReturnType<typeof vi.fn>; showError: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() }), { getState: () => ({ showToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() }) }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
const row = { id: 1, name: 'Primary', platform: 'openai', type: 'apikey', status: 'active', schedulable: true, priority: 0, rate_multiplier: 1.5, group_ids: [], notes: 'Keep me', created_at: '2026-01-01' }

beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear()
  accountsAPI.list.mockResolvedValue({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 })
  accountsAPI.getUsage.mockResolvedValue({})
  accountsAPI.getBatchUsage.mockResolvedValue({ usage: {}, errors: {} })
  accountsAPI.getBatchTodayStats.mockResolvedValue({ stats: {} })
  accountsAPI.getExportRequirements.mockResolvedValue({ step_up_required: false })
  groupsAPI.getAllIncludingInactive.mockResolvedValue([])
  proxiesAPI.getAll.mockResolvedValue([])
  tlsAPI.list.mockResolvedValue([])
})

describe('account preference requirements', () => {
  it('uses the shared collapsed filter layout on narrow screens', async () => {
    vi.stubGlobal('innerWidth', 375)
    try {
      const user = userEvent.setup()
      render(<AccountsPage />, { wrapper })
      const toggle = await screen.findByRole('button', { name: /common.filters/ })
      expect(toggle).toHaveAttribute('aria-expanded', 'false')
      expect(document.querySelector('.mobile-filters-collapsed')).not.toBeNull()
      await user.click(toggle)
      expect(toggle).toHaveAttribute('aria-expanded', 'true')
      expect(document.querySelector('.mobile-filters-collapsed')).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('uses plain labels in mobile record cards instead of sortable headers', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('width <'), addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }) as unknown as MediaQueryList)
    try {
      render(<AccountsPage />, { wrapper })
      await screen.findByText('Primary')
      const statusField = document.querySelector('.record-cards [data-field="status"]')!
      expect(statusField.querySelector('span')).toHaveTextContent('admin.accounts.columns.status')
      expect(statusField.querySelector('span')?.children).toHaveLength(0)
      expect(statusField.querySelector('button')).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('uses Vue-compatible sort and hidden-column defaults', async () => {
    render(<AccountsPage />, { wrapper })
    expect(await screen.findByText('Primary')).toBeInTheDocument()
    expect(accountsAPI.list).toHaveBeenCalledWith(1, 20, expect.objectContaining({ sort_by: 'name', sort_order: 'asc', include_scheduler_score: '0' }), expect.anything())
    expect(screen.queryByText('Rate multiplier')).not.toBeInTheDocument()
    expect(screen.queryByText('Notes')).not.toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem('account-hidden-columns') || '[]')).toEqual(expect.arrayContaining(['rate_multiplier', 'notes', 'scheduler_score']))
    expect(localStorage.getItem('account-hidden-columns-version')).toBe('scheduler-score-hidden-by-default')
  })

  it('restores filters, sort and auto-refresh settings', async () => {
    localStorage.setItem('account-filter-values', JSON.stringify({ platform: 'openai', status: 'error' }))
    localStorage.setItem('account-table-sort', JSON.stringify({ key: 'priority', order: 'desc' }))
    localStorage.setItem('account-auto-refresh', JSON.stringify({ enabled: true, interval_seconds: 5 }))
    localStorage.setItem('account-hidden-columns', '[]')
    localStorage.setItem('account-hidden-columns-version', 'scheduler-score-hidden-by-default')
    render(<AccountsPage />, { wrapper })
    expect(await screen.findByText('Primary')).toBeInTheDocument()
    expect(accountsAPI.list).toHaveBeenCalledWith(1, 20, expect.objectContaining({ platform: 'openai', status: 'error', sort_by: 'priority', sort_order: 'desc' }), expect.anything())
    expect(JSON.parse(localStorage.getItem('account-auto-refresh') || '{}')).toEqual({ enabled: true, interval_seconds: 5 })
    await userEvent.click(screen.getByTitle('admin.accounts.autoRefresh'))
    expect(screen.getByText('admin.accounts.enableAutoRefresh')).toBeInTheDocument()
    expect(screen.getByText('Rate multiplier')).toBeInTheDocument()
  })

  it('persists auto-refresh and column changes', async () => {
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Primary')
    await user.click(screen.getByTitle('admin.accounts.autoRefresh'))
    await user.click(screen.getByText('admin.accounts.enableAutoRefresh'))
    expect(JSON.parse(localStorage.getItem('account-auto-refresh') || '{}')).toEqual({ enabled: true, interval_seconds: 30 })
    await user.click(screen.getByTitle('admin.accounts.moreActions'))
    await user.click(screen.getByText('Notes'))
    await waitFor(() => expect(JSON.parse(localStorage.getItem('account-hidden-columns') || '[]')).not.toContain('notes'))
    expect(screen.getByText('Keep me')).toBeInTheDocument()
  })
})

// Success covers lite rows, inherited labels, group expansion and inline edits under name sort.
// Invalid URLs stay plain. Expired or failed reads and assistance transitions must never write.
// Recovery is explicit, scoped to the displayed row, and refreshes the list only after success.
describe('admin AccountsView — 账号行展示', () => {
  function show(...rows: object[]) {
    accountsAPI.list.mockResolvedValue({ items: rows.map((data, i) => ({ ...row, id: i + 1, ...data })), total: rows.length, page: 1, page_size: 20, pages: 1 })
    return render(<AccountsPage />, { wrapper })
  }
  it('影子行 email 单元格显示 parent_email，PlatformTypeBadge 接收 parent_plan_type/parent_privacy_mode', async () => {
    show({ type: 'oauth', credentials: { auth_mode: 'personalAccessToken' }, parent_email: 'parent@example.test', parent_plan_type: 'plus',
      parent_privacy_mode: 'training_off', parent_subscription_expires_at: '2027-01-01T12:00:00Z' })
    expect(await screen.findByText('parent@example.test')).toBeVisible()
    for (const label of ['PAT', 'Plus', 'Private']) expect(screen.getByText(label)).toBeVisible()
    expect(screen.getByTitle('2027-01-01T12:00:00Z')).toHaveTextContent('2027-01-01')
  })
  it('仅将具有安全 base_url 的 API Key 账号名称链接到站点主页', async () => {
    show({ credentials: { base_url: 'https://relay.example.test/api/v1/?extra=1' } },
      { name: 'OAuth account', type: 'oauth', credentials: { base_url: 'https://auth.example.test' } },
      { name: 'Invalid URL', credentials: { base_url: 'javascript:void(0)' } })
    const link = await screen.findByRole('link', { name: 'Primary' })
    expect(link).toHaveAttribute('href', 'https://relay.example.test')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(link).toHaveClass('border-dotted', 'text-gray-900', 'dark:text-white')
    for (const label of ['OAuth account', 'Invalid URL']) expect(screen.getByText(label).closest('a')).toBeNull()
  })
  it('shows catalog groups and batch counters and saves priority under the default sort', async () => {
    const user = userEvent.setup()
    localStorage.setItem('account-hidden-columns', '[]')
    groupsAPI.getAllIncludingInactive.mockResolvedValue([1,2,3,4,5].map(id => ({ id, name: 'project-' + id, platform: 'openai' })))
    accountsAPI.getBatchTodayStats.mockResolvedValue({ stats: { 1: { requests: 37, tokens: 3800, cost: 5, user_cost: 0 } } })
    accountsAPI.update.mockResolvedValue({ ...row, priority: 6 })
    show({ group_ids: [1,2,3,4,5,99], priority: 5, concurrency: 28, current_concurrency: 28 })
    const daily = (await screen.findByText('admin.accounts.stats.tokens:')).closest('td')!
    expect(within(daily).getByText('3.8K')).toBeVisible()
    expect(screen.getAllByText('3.8K')).toHaveLength(2)
    expect(screen.getAllByText('28')[0].parentElement).toHaveClass('text-red-700')
    expect(screen.getByText('usage.userBilled:')).toBeVisible()
    await user.click(screen.getByText('+2'))
    expect(within(screen.getByRole('dialog')).getByText('project-5')).toBeVisible()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(screen.getByTestId('account-priority-increment'))
    await waitFor(() => expect(accountsAPI.update).toHaveBeenCalledExactlyOnceWith(1, { priority: 6 }))
    await waitFor(() => expect(accountsAPI.list).toHaveBeenCalledTimes(2))
  })
  it('discards a pending priority edit on entering assistance', async () => {
    const user = userEvent.setup()
    const view = show({ priority: 5 })
    await user.click(await screen.findByTestId('account-priority-increment'))
    act(() => beginSupportTransition())
    try {
      expect(screen.queryByTestId('account-priority-increment')).toBeNull()
      view.unmount()
      expect(accountsAPI.update).not.toHaveBeenCalled()
    } finally { act(() => endSupportTransition()) }
  })
  const status = { active: true, state: { until_unix: 4102444800, status_code: 429, rule_index: 2, matched_keyword: 'limit', trigger_count: 3, trigger_window_minutes: 5, trigger_threshold: 2 } }
  async function inspect() {
    const user = userEvent.setup()
    show({ temp_unschedulable_until: '2100-01-01T00:00:00Z' })
    await user.click(await screen.findByTitle('admin.accounts.status.viewTempUnschedDetails'))
    expect(accountsAPI.getTempUnschedulableStatus).toHaveBeenCalledExactlyOnceWith(1)
    return user
  }
  it('shows threshold evidence, keeps failed recovery open and refreshes once on retry', async () => {
    accountsAPI.getTempUnschedulableStatus.mockResolvedValue(status)
    accountsAPI.recoverState.mockRejectedValueOnce(new Error('Retry later')).mockResolvedValueOnce(row)
    const user = await inspect()
    expect(await screen.findByTestId('temp-unsched-trigger-evidence')).toHaveTextContent('multipleErrorTrigger')
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('3')).toBeVisible()
    expect(accountsAPI.recoverState).not.toHaveBeenCalled()
    const recover = within(dialog).getByRole('button', { name: 'admin.accounts.recoverState' })
    await user.click(recover)
    await waitFor(() => expect(recover).toBeEnabled())
    expect(accountsAPI.list).toHaveBeenCalledOnce()
    await user.click(recover)
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    expect(accountsAPI.recoverState).toHaveBeenCalledTimes(2)
    expect(accountsAPI.recoverState).toHaveBeenLastCalledWith(1)
    expect(accountsAPI.list).toHaveBeenCalledTimes(2)
  })
  it('ignores a late status response after switching accounts', async () => {
    let resolveFirst!: (value: unknown) => void
    accountsAPI.getTempUnschedulableStatus
      .mockReturnValueOnce(new Promise(resolve => { resolveFirst = resolve }))
      .mockResolvedValueOnce({ ...status, state: { ...status.state, matched_keyword: 'current-keyword' } })
    const user = userEvent.setup()
    show(
      { temp_unschedulable_until: '2100-01-01T00:00:00Z' },
      { name: 'Secondary', temp_unschedulable_until: '2100-01-01T00:00:00Z' },
    )
    const triggers = await screen.findAllByTitle('admin.accounts.status.viewTempUnschedDetails')
    await user.click(triggers[0]!)
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'common.close' }))
    await user.click(triggers[1]!)
    expect(await screen.findByText('current-keyword')).toBeVisible()
    await act(async () => {
      resolveFirst({ ...status, state: { ...status.state, matched_keyword: 'stale-keyword' } })
      await Promise.resolve()
    })
    expect(screen.queryByText('stale-keyword')).not.toBeInTheDocument()
    expect(screen.getByText('current-keyword')).toBeVisible()
  })
  it('does not close or refresh a different account when recovery resolves late', async () => {
    let resolveRecovery!: (value: unknown) => void
    accountsAPI.getTempUnschedulableStatus.mockResolvedValue(status)
    accountsAPI.recoverState.mockReturnValueOnce(new Promise(resolve => { resolveRecovery = resolve }))
    const user = userEvent.setup()
    show(
      { temp_unschedulable_until: '2100-01-01T00:00:00Z' },
      { name: 'Secondary', temp_unschedulable_until: '2100-01-01T00:00:00Z' },
    )
    const triggers = await screen.findAllByTitle('admin.accounts.status.viewTempUnschedDetails')
    await user.click(triggers[0]!)
    const recover = await screen.findByRole('button', { name: 'admin.accounts.recoverState' })
    await user.click(recover)
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'common.close' }))
    await user.click(triggers[1]!)
    expect(within(screen.getByRole('dialog')).getByText('Secondary')).toBeVisible()
    await act(async () => {
      resolveRecovery(row)
      await Promise.resolve()
    })
    expect(screen.getByRole('dialog')).toBeVisible()
    expect(within(screen.getByRole('dialog')).getByText('Secondary')).toBeVisible()
    expect(accountsAPI.list).toHaveBeenCalledOnce()
  })
  it.each(['inactive', 'expired', 'failed'])('blocks recovery for %s status', async reason => {
    if (reason === 'failed') accountsAPI.getTempUnschedulableStatus.mockRejectedValueOnce(new Error('Unavailable'))
    else accountsAPI.getTempUnschedulableStatus.mockResolvedValueOnce(reason === 'inactive'
      ? { ...status, active: false } : { active: true, state: { ...status.state, until_unix: 1 } })
    const user = await inspect()
    expect(await screen.findByText('admin.accounts.tempUnschedulable.notActive')).toBeVisible()
    const recover = screen.getByRole('button', { name: 'admin.accounts.recoverState' })
    expect(recover).toBeDisabled()
    await user.click(recover)
    expect(accountsAPI.recoverState).not.toHaveBeenCalled()
  })
})

// One desktop batch includes eligible accounts only. Manual refresh forces a
// fresh batch. A failed row must not hide sibling data or turn into zero quota.
describe('desktop usage windows', () => {
  it('batches OAuth rows, shows partial failures and replaces the snapshot on refresh', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(min-width: 768px)', addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }) as unknown as MediaQueryList)
    try {
      accountsAPI.list.mockResolvedValue({ items: [
        { ...row, type: 'oauth', extra: { codex_5h_used_percent: 91 } },
        { ...row, id: 2, platform: 'anthropic', type: 'setup-token' }, { ...row, id: 3 }
      ], total: 3, page: 1, page_size: 20, pages: 1 })
      accountsAPI.getBatchUsage.mockResolvedValueOnce({ usage: { 1: { five_hour: { utilization: 42 } } }, errors: { 2: 'No sample' } })
        .mockResolvedValueOnce({ usage: { 1: { five_hour: { utilization: 51 } }, 2: { seven_day: { utilization: 27 } } }, errors: {} })
      const user = userEvent.setup()
      render(<AccountsPage />, { wrapper })
      expect(await screen.findByText('42%')).toBeVisible()
      expect(screen.queryByText(/91%/)).toBeNull()
      expect(screen.getByText('No sample')).toBeVisible()
      expect(accountsAPI.getBatchUsage).toHaveBeenCalledExactlyOnceWith([1, 2], false)
      await user.click(screen.getByRole('button', { name: 'common.refresh' }))
      expect(await screen.findByText('51%')).toBeVisible()
      expect(screen.getByText('27%')).toBeVisible()
      expect(screen.queryByText('No sample')).toBeNull()
      expect(accountsAPI.getBatchUsage).toHaveBeenLastCalledWith([1, 2], true)
      expect(accountsAPI.getUsage).not.toHaveBeenCalled()
    } finally { vi.unstubAllGlobals() }
  })
})

// Failures are local. Only active groups are filterable. Legacy column names do
// not duplicate usage. A missing account in a successful batch means zero,
// while a transport failure never creates zero charges or submits a change.
describe('admin AccountsView usage windows hint', () => {
  it('keeps groups available when loading proxies fails', async () => {
    proxiesAPI.getAll.mockRejectedValueOnce(new Error('Unavailable'))
    groupsAPI.getAllIncludingInactive.mockResolvedValueOnce([
      { id: 7, name: 'production', status: 'active' }, { id: 8, name: 'retired', status: 'inactive' },
    ])
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Primary')
    await userEvent.click(screen.getByText('admin.accounts.allGroups'))
    expect(await screen.findByText('production')).toBeVisible()
    expect(screen.queryByText('retired')).toBeNull()
  })
  it('renders an explanatory tooltip next to the usage windows column header', async () => {
    render(<AccountsPage />, { wrapper })
    const header = (await screen.findByText('admin.accounts.columns.usageWindows')).closest('th')!
    await userEvent.hover(within(header).getByRole('button', { name: 'common.info' }))
    expect(screen.getByRole('tooltip')).toHaveTextContent('admin.accounts.usageWindowsHint')
  })
  it('keeps Ollama Cloud in the single usage column and ignores legacy column preferences', async () => {
    localStorage.setItem('account-hidden-columns', '["ollama_cloud_usage"]')
    const { container } = render(<AccountsPage />, { wrapper })
    await screen.findByText('Primary')
    expect(container.querySelectorAll('th[data-field="usage"]')).toHaveLength(1)
    expect(container.querySelector('[data-field="ollama_cloud_usage"]')).toBeNull()
  })
  it('uses zero for missing rows in a successful daily batch', async () => {
    render(<AccountsPage />, { wrapper })
    expect(await screen.findByText('0 req')).toBeVisible()
    expect(screen.getByTitle('usage.userBilled')).toHaveTextContent('U $0.00')
    expect(accountsAPI.getBatchTodayStats).toHaveBeenCalledExactlyOnceWith([1])
  })
  it('never turns a failed daily read into zero charges', async () => {
    localStorage.setItem('account-hidden-columns', '[]')
    accountsAPI.getBatchTodayStats.mockRejectedValueOnce(new Error('Unavailable'))
    render(<AccountsPage />, { wrapper })
    expect(await screen.findByText('Failed')).toBeVisible()
    expect(screen.queryByText('0 req')).toBeNull()
    expect(accountsAPI.update).not.toHaveBeenCalled()
  })
  it('skips both batches if neither usage column is visible', async () => {
    localStorage.setItem('account-hidden-columns', '["today_stats", "usage"]')
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Primary')
    expect(accountsAPI.getBatchUsage).not.toHaveBeenCalled()
    expect(accountsAPI.getBatchTodayStats).not.toHaveBeenCalled()
  })
})
