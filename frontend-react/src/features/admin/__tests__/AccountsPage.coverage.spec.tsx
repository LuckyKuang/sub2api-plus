import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AccountsPage from '../AccountsPage'
import { setAdminSupportContext } from '@/utils/adminSupportContext'

const accountsAPI = vi.hoisted(() => ({
  list: vi.fn(), getUsage: vi.fn(), getBatchUsage: vi.fn(), getBatchTodayStats: vi.fn(), getById: vi.fn(),
  create: vi.fn(), update: vi.fn(), delete: vi.fn(), duplicate: vi.fn(), testAccount: vi.fn(),
  refreshCredentials: vi.fn(), clearError: vi.fn(), toggleStatus: vi.fn(), setSchedulable: vi.fn(),
  batchDelete: vi.fn(), batchClearError: vi.fn(), batchRefresh: vi.fn(), bulkUpdate: vi.fn(),
  checkMixedChannelRisk: vi.fn(), importData: vi.fn(), getExportRequirements: vi.fn(), exportData: vi.fn(),
  getAvailableModels: vi.fn(), setPrivacy: vi.fn(), createSparkShadow: vi.fn(), resetAccountQuota: vi.fn(),
  recoverState: vi.fn(), getTempUnschedulableStatus: vi.fn(),
}))
const groupsAPI = vi.hoisted(() => ({ getAllIncludingInactive: vi.fn() }))
const proxiesAPI = vi.hoisted(() => ({ getAll: vi.fn() }))
const tlsAPI = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('@/api/admin/accounts', () => ({ default: accountsAPI, update: accountsAPI.update }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/proxies', () => ({ default: proxiesAPI }))
vi.mock('@/api/admin/tlsFingerprintProfile', () => ({ default: tlsAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 }, isSimpleMode: false }) } }))
const appState = vi.hoisted(() => ({ showSuccess: vi.fn(), showError: vi.fn(), showToast: vi.fn(), showInfo: vi.fn(), showWarning: vi.fn() }))
vi.mock('@/stores/app', () => ({
  useAppStore: Object.assign(
    (selector?: (state: typeof appState) => unknown) => selector ? selector(appState) : appState,
    { getState: () => appState, subscribe: () => () => undefined },
  ),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

vi.mock('@/components/account/CreateAccountModal', () => ({ default: (props: { show: boolean; onClose: () => void }) => props.show ? <div data-testid="create-account-modal"><button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/account/EditAccountModal', () => ({ default: (props: { show: boolean; account: { name: string } | null; onClose: () => void }) => props.show ? <div data-testid="edit-account-modal">{props.account?.name}<button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/account/AccountTestModal', () => ({ default: (props: { show: boolean; account: { name: string } | null; onClose: () => void }) => props.show ? <div data-testid="account-test-modal">{props.account?.name}<button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/account/AccountStatsModal', () => ({ default: (props: { show: boolean; account: { name: string } | null; onClose: () => void }) => props.show ? <div data-testid="account-stats-modal">{props.account?.name}<button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/account/UsageAlertPanel', () => ({ default: (props: { show: boolean; accountId: number | null; onClose: () => void }) => props.show ? <div data-testid="usage-alert-modal">{props.accountId}<button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/account/ReAuthAccountModal', () => ({ default: (props: { show: boolean; account: { name: string } | null; onClose: () => void }) => props.show ? <div data-testid="reauth-modal">{props.account?.name}<button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/account/SyncFromCrsModal', () => ({ default: (props: { show: boolean; onClose: () => void }) => props.show ? <div data-testid="sync-crs-modal"><button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/account/ImportDataModal', () => ({ default: (props: { show: boolean; onClose: () => void }) => props.show ? <div data-testid="import-data-modal"><button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/ErrorPassthroughRulesModal', () => ({ default: (props: { show: boolean; onClose: () => void }) => props.show ? <div data-testid="error-rules-modal"><button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/TLSFingerprintProfilesModal', () => ({ default: (props: { show: boolean; onClose: () => void }) => props.show ? <div data-testid="tls-modal"><button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/account/BulkEditAccountModal', () => ({ default: (props: { show: boolean; target?: { mode: string; previewCount?: number } | null; accountIds: number[]; onClose: () => void }) => props.show ? <div data-testid="bulk-edit-modal">{props.target?.mode}:{props.target?.previewCount ?? props.accountIds.length}<button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/account/TempUnschedStatusModal', () => ({ default: (props: { show: boolean; onClose: () => void }) => props.show ? <div data-testid="temp-unsched-modal"><button onClick={props.onClose}>close</button></div> : null }))
vi.mock('../CodexImportDialog', () => ({ default: (props: { open: boolean; onClose: () => void }) => props.open ? <div data-testid="codex-import-modal"><button onClick={props.onClose}>close</button></div> : null }))
vi.mock('../ScheduledTestsPanel', () => ({ default: (props: { show: boolean; accountId: number | null; onClose: () => void }) => props.show ? <div data-testid="schedule-modal">{props.accountId}<button onClick={props.onClose}>close</button></div> : null }))

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{children}</QueryClientProvider>
}
const row = { id: 1, name: 'Primary', platform: 'openai', type: 'apikey', status: 'active', schedulable: true, priority: 0, rate_multiplier: 1.5, group_ids: [], notes: 'Keep me', created_at: '2026-01-01', updated_at: '2026-01-01', concurrency: 1 }

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  setAdminSupportContext(null)
  accountsAPI.list.mockResolvedValue({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 })
  accountsAPI.getUsage.mockResolvedValue({})
  accountsAPI.getBatchUsage.mockResolvedValue({ usage: {}, errors: {} })
  accountsAPI.getBatchTodayStats.mockResolvedValue({ stats: {} })
  accountsAPI.getById.mockResolvedValue(row)
  accountsAPI.duplicate.mockResolvedValue({ ...row, id: 2 })
  accountsAPI.delete.mockResolvedValue(undefined)
  accountsAPI.refreshCredentials.mockResolvedValue(undefined)
  accountsAPI.recoverState.mockResolvedValue(row)
  accountsAPI.resetAccountQuota.mockResolvedValue(row)
  accountsAPI.createSparkShadow.mockResolvedValue(row)
  accountsAPI.setPrivacy.mockResolvedValue({ ...row, platform: 'openai', extra: { privacy_mode: 'training_off' } })
  accountsAPI.getAvailableModels.mockResolvedValue([{ id: 'model-a', display_name: 'Model A' }, { id: 'model-b', display_name: '' }])
  accountsAPI.batchClearError.mockResolvedValue({ total: 1, success: 1, failed: 0 })
  accountsAPI.batchRefresh.mockResolvedValue({ total: 1, success: 1, failed: 0 })
  accountsAPI.batchDelete.mockResolvedValue({ total: 1, success: 1, failed: 0 })
  accountsAPI.checkMixedChannelRisk.mockResolvedValue({ has_risk: false })
  accountsAPI.importData.mockResolvedValue({ imported: 1 })
  accountsAPI.getExportRequirements.mockResolvedValue({ step_up_required: true })
  accountsAPI.exportData.mockResolvedValue({ exported: 1 })
  groupsAPI.getAllIncludingInactive.mockResolvedValue([])
  proxiesAPI.getAll.mockResolvedValue([])
  tlsAPI.list.mockResolvedValue([])
})

async function openRowMenu(name = 'Primary') {
  const user = userEvent.setup()
  const record = (await screen.findByText(name)).closest('tr') as HTMLElement
  await user.click(within(record).getByRole('button', { name: 'common.more' }))
  return { user, menu: await waitFor(() => { const el = document.querySelector<HTMLElement>('.action-menu-content'); if (!el) throw new Error('menu missing'); return el }) }
}

describe('AccountsPage requirement coverage', () => {
  // Boundary: corrupt persisted preferences fall back to safe defaults without writing.
  it('falls back to defaults for corrupt stored preferences and validates unknown saved values', async () => {
    localStorage.setItem('account-table-sort', '{broken')
    localStorage.setItem('account-filter-values', '{broken')
    localStorage.setItem('account-hidden-columns', '{broken')
    localStorage.setItem('account-auto-refresh', '{broken')
    const first = render(<AccountsPage />, { wrapper })
    expect(await screen.findByText('Primary')).toBeInTheDocument()
    expect(accountsAPI.list).toHaveBeenCalledWith(1, 20, expect.objectContaining({ sort_by: 'name', sort_order: 'asc', platform: '', status: '', include_scheduler_score: '0' }), expect.anything())
    expect(JSON.parse(localStorage.getItem('account-hidden-columns') || '[]')).toEqual(expect.arrayContaining(['today_stats', 'proxy', 'notes', 'scheduler_score', 'rate_multiplier']))
    expect(JSON.parse(localStorage.getItem('account-auto-refresh') || '{}')).toEqual({ enabled: false, interval_seconds: 30 })
    first.unmount()

    localStorage.setItem('account-table-sort', JSON.stringify({ key: 'unknown', order: 'desc' }))
    localStorage.setItem('account-filter-values', JSON.stringify({ platform: 'unknown', status: 'unknown' }))
    localStorage.setItem('account-hidden-columns', JSON.stringify(['notes', 42]))
    localStorage.setItem('account-hidden-columns-version', 'scheduler-score-hidden-by-default')
    localStorage.setItem('account-auto-refresh', JSON.stringify({ enabled: true, interval_seconds: 7 }))
    accountsAPI.list.mockClear()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Primary')
    expect(accountsAPI.list).toHaveBeenCalledWith(1, 20, expect.objectContaining({ sort_by: 'name', sort_order: 'asc', platform: '', status: '' }), expect.anything())
    expect(JSON.parse(localStorage.getItem('account-auto-refresh') || '{}')).toEqual({ enabled: true, interval_seconds: 30 })
  })

  // Boundary: the compact badge distinguishes force modes, boolean support and checked timestamps.
  it('renders compact badges for every mode without breaking the badge layout', async () => {
    accountsAPI.list.mockResolvedValue({
      items: [
        { ...row, id: 1, name: 'Forced On', extra: { openai_compact_mode: 'force_on' } },
        { ...row, id: 2, name: 'Forced Off', extra: { openai_compact_mode: 'force_off' } },
        { ...row, id: 3, name: 'Supported', extra: { openai_compact_supported: true, openai_compact_checked_at: '2026-01-01T00:00:00Z' } },
        { ...row, id: 4, name: 'Unsupported', extra: { openai_compact_supported: false } },
        { ...row, id: 5, name: 'Auto', type: 'oauth', extra: {} },
        { ...row, id: 6, name: 'Anthropic', platform: 'anthropic', extra: { openai_compact_mode: 'force_on' } },
      ],
      total: 6, page: 1, page_size: 20, pages: 1,
    })
    render(<AccountsPage />, { wrapper })
    expect(await screen.findByText('Forced On')).toBeInTheDocument()
    expect(screen.getAllByText('admin.accounts.openai.compactSupported')).toHaveLength(2)
    expect(screen.getAllByText('admin.accounts.openai.compactUnsupported')).toHaveLength(2)
    expect(screen.getAllByText('admin.accounts.openai.compactAuto')).toHaveLength(1)
    expect(screen.getByTitle(/admin.accounts.openai.compactLastChecked/)).toBeInTheDocument()
  })

  // Side effect: search, filters and auto-refresh settings update query parameters and preferences only.
  it('applies debounced search, each filter change and auto-refresh interval selection', async () => {
    const user = userEvent.setup()
    groupsAPI.getAllIncludingInactive.mockResolvedValue([{ id: 7, name: 'Team', platform: 'openai', status: 'active' }])
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Primary')
    const search = screen.getByPlaceholderText('admin.accounts.searchAccounts')
    fireEvent.change(search, { target: { value: 'needle' } })
    await waitFor(() => expect(accountsAPI.list).toHaveBeenCalledWith(1, 20, expect.objectContaining({ search: 'needle' }), expect.anything()), { timeout: 2000 })

    const picks: Array<[number, string, Record<string, unknown>]> = [
      [0, 'OpenAI', { platform: 'openai' }],
      [1, 'admin.accounts.oauthType', { type: 'oauth' }],
      [2, 'admin.accounts.status.active', { status: 'active' }],
      [3, 'Privacy', { privacy_mode: 'training_off' }],
      [4, 'Team', { group: '7' }],
    ]
    for (const [index, label, expected] of picks) {
      const combos = document.querySelectorAll<HTMLElement>('.filter-bar [role="combobox"]')
      await user.click(combos[index]!)
      await user.click(await screen.findByRole('option', { name: label }))
      await waitFor(() => expect(accountsAPI.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining(expected), expect.anything()))
    }

    await user.click(screen.getByTitle('admin.accounts.autoRefresh'))
    await user.click(screen.getByText('admin.accounts.refreshInterval15s'))
    expect(JSON.parse(localStorage.getItem('account-auto-refresh') || '{}')).toEqual({ enabled: false, interval_seconds: 15 })
    fireEvent.click(document.body)
    expect(screen.queryByText('admin.accounts.enableAutoRefresh')).not.toBeInTheDocument()
  })

  // Success/failure: row actions resolve details, mutate the scoped account and never act on another row.
  it('runs row actions and keeps detail-loading failures from opening modals', async () => {
    const oauth = { ...row, id: 11, name: 'OAuth Row', type: 'oauth', status: 'error', quota_limit: 0, parent_account_id: null }
    const apiRow = { ...row, id: 12, name: 'API Row', quota_limit: 5 }
    accountsAPI.list.mockResolvedValue({ items: [oauth, apiRow], total: 2, page: 1, page_size: 20, pages: 1 })
    accountsAPI.getById.mockResolvedValue(oauth)
    accountsAPI.getAvailableModels.mockResolvedValueOnce([{ id: 'm1', display_name: 'M1' }]).mockRejectedValueOnce(new Error('models offline'))
    render(<AccountsPage />, { wrapper })
    await screen.findByText('OAuth Row')

    let opened = await openRowMenu('OAuth Row')
    await userEvent.click(within(opened.menu).getByRole('button', { name: 'admin.accounts.setPrivacy' }))
    await waitFor(() => expect(accountsAPI.setPrivacy).toHaveBeenCalledExactlyOnceWith(11))
    expect(appState.showSuccess).toHaveBeenCalledWith('admin.accounts.privacyTrainingOff')

    opened = await openRowMenu('OAuth Row')
    await userEvent.click(within(opened.menu).getByRole('button', { name: 'admin.accounts.createSparkShadow' }))
    const confirm = await screen.findByRole('dialog', { name: 'admin.accounts.createSparkShadow' })
    await userEvent.click(within(confirm).getByRole('button', { name: 'common.confirm' }))
    await waitFor(() => expect(accountsAPI.createSparkShadow).toHaveBeenCalledExactlyOnceWith(11, { name: 'OAuth Row (Spark)' }))

    opened = await openRowMenu('OAuth Row')
    await userEvent.click(within(opened.menu).getByRole('button', { name: 'admin.accounts.testConnection' }))
    expect(await screen.findByTestId('account-test-modal')).toHaveTextContent('OAuth Row')
    await userEvent.click(within(screen.getByTestId('account-test-modal')).getByRole('button', { name: 'close' }))

    opened = await openRowMenu('OAuth Row')
    await userEvent.click(within(opened.menu).getByRole('button', { name: 'admin.accounts.viewStats' }))
    expect(await screen.findByTestId('account-stats-modal')).toHaveTextContent('OAuth Row')
    await userEvent.click(within(screen.getByTestId('account-stats-modal')).getByRole('button', { name: 'close' }))

    opened = await openRowMenu('OAuth Row')
    await userEvent.click(within(opened.menu).getByRole('button', { name: 'admin.scheduledTests.schedule' }))
    expect(await screen.findByTestId('schedule-modal')).toHaveTextContent('11')
    await userEvent.click(within(screen.getByTestId('schedule-modal')).getByRole('button', { name: 'close' }))

    opened = await openRowMenu('OAuth Row')
    await userEvent.click(within(opened.menu).getByRole('button', { name: 'admin.usageAlert.menu' }))
    expect(await screen.findByTestId('usage-alert-modal')).toHaveTextContent('11')
    await userEvent.click(within(screen.getByTestId('usage-alert-modal')).getByRole('button', { name: 'close' }))

    opened = await openRowMenu('OAuth Row')
    await userEvent.click(within(opened.menu).getByRole('button', { name: 'admin.accounts.reAuthorize' }))
    expect(await screen.findByTestId('reauth-modal')).toHaveTextContent('OAuth Row')
    await userEvent.click(within(screen.getByTestId('reauth-modal')).getByRole('button', { name: 'close' }))

    opened = await openRowMenu('OAuth Row')
    await userEvent.click(within(opened.menu).getByRole('button', { name: 'admin.accounts.refreshToken' }))
    await waitFor(() => expect(accountsAPI.refreshCredentials).toHaveBeenCalledExactlyOnceWith(11))

    opened = await openRowMenu('OAuth Row')
    await userEvent.click(within(opened.menu).getByRole('button', { name: 'admin.accounts.recoverState' }))
    await waitFor(() => expect(accountsAPI.recoverState).toHaveBeenCalledExactlyOnceWith(11))

    opened = await openRowMenu('API Row')
    await userEvent.click(within(opened.menu).getByRole('button', { name: 'admin.accounts.duplicateAccount' }))
    await waitFor(() => expect(accountsAPI.duplicate).toHaveBeenCalledExactlyOnceWith(12))

    opened = await openRowMenu('API Row')
    await userEvent.click(within(opened.menu).getByRole('button', { name: 'admin.accounts.resetQuota' }))
    await waitFor(() => expect(accountsAPI.resetAccountQuota).toHaveBeenCalledExactlyOnceWith(12))

    accountsAPI.getById.mockRejectedValueOnce(new Error('detail unavailable'))
    opened = await openRowMenu('OAuth Row')
    await userEvent.click(within(opened.menu).getByRole('button', { name: 'admin.accounts.testConnection' }))
    await waitFor(() => expect(appState.showError).toHaveBeenCalledWith('detail unavailable'))
    expect(screen.queryByTestId('account-test-modal')).not.toBeInTheDocument()

    accountsAPI.setPrivacy.mockResolvedValueOnce({ ...oauth, extra: {} })
    opened = await openRowMenu('OAuth Row')
    await userEvent.click(within(opened.menu).getByRole('button', { name: 'admin.accounts.setPrivacy' }))
    await waitFor(() => expect(appState.showError).toHaveBeenCalledWith('admin.accounts.privacyFailed'))
  })

  // Success/cancellation/failure: tools menu owners open independently and export requires credentials and step-up.
  it('opens tool modals and validates export credentials, step-up and failure handling', async () => {
    const user = userEvent.setup()
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:export')
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Primary')

    for (const [menuKey, testId] of [
      ['admin.accounts.syncFromCrs', 'sync-crs-modal'],
      ['admin.accounts.dataImport', 'import-data-modal'],
      ['admin.errorPassthrough.title', 'error-rules-modal'],
      ['admin.tlsFingerprintProfiles.title', 'tls-modal'],
    ] as const) {
      await user.click(screen.getByTitle('admin.accounts.moreActions'))
      await user.click(await screen.findByText(menuKey))
      const modal = await screen.findByTestId(testId)
      await user.click(within(modal).getByRole('button', { name: 'close' }))
      expect(screen.queryByTestId(testId)).not.toBeInTheDocument()
    }

    accountsAPI.getExportRequirements.mockRejectedValueOnce(new Error('requirements offline'))
    await user.click(screen.getByTitle('admin.accounts.moreActions'))
    await user.click(await screen.findByText('admin.accounts.dataExport'))
    await waitFor(() => expect(appState.showError).toHaveBeenCalledWith('requirements offline'))
    expect(screen.queryByRole('dialog', { name: 'admin.accounts.dataExport' })).not.toBeInTheDocument()

    await user.click(screen.getByTitle('admin.accounts.moreActions'))
    await user.click(await screen.findByText('admin.accounts.dataExport'))
    const dialog = await screen.findByRole('dialog', { name: 'admin.accounts.dataExport' })
    const confirm = within(dialog).getByRole('button', { name: 'admin.accounts.dataExportConfirm' })
    expect(confirm).toBeDisabled()
    fireEvent.click(within(dialog).getByRole('checkbox'))
    fireEvent.change(within(dialog).getByLabelText('admin.accounts.dataExportPassword'), { target: { value: 'pw' } })
    expect(confirm).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText('admin.accounts.dataExportTotpCode'), { target: { value: '123456' } })
    expect(confirm).toBeEnabled()
    fireEvent.click(confirm)
    await waitFor(() => expect(accountsAPI.exportData).toHaveBeenCalledWith({
      password: 'pw', totpCode: '123456',
      filters: { search: undefined, platform: undefined, type: undefined, status: undefined, sort_by: 'name', sort_order: 'asc' },
      includeProxies: false,
    }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'admin.accounts.dataExport' })).not.toBeInTheDocument())
    expect(appState.showToast).toHaveBeenCalledWith('success', 'Export downloaded')
    expect(anchorClick).toHaveBeenCalled()
    createObjectURL.mockRestore(); revokeObjectURL.mockRestore(); anchorClick.mockRestore()
  })

  // Selection: select-all spans pages, drops stale results and keeps selection local.
  it('selects all filtered results across pages and reports incomplete selection failures', async () => {
    const user = userEvent.setup()
    const allRows = Array.from({ length: 205 }, (_, index) => ({ ...row, id: index + 1, name: `Account ${index + 1}` }))
    accountsAPI.list.mockImplementation(async (_page: number, size: number) => {
      if (size === 1000) {
        return { items: allRows, total: 205, page: 1, page_size: 1000, pages: 1 }
      }
      return { items: [row], total: 205, page: 1, page_size: size, pages: 11 }
    })
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Primary')
    await user.click(screen.getByText('admin.accounts.bulkActions.selectAllResults'))
    await waitFor(() => expect(accountsAPI.list).toHaveBeenCalledWith(1, 1000, expect.objectContaining({ lite: '1' })))
    await waitFor(() => expect(screen.getByText('admin.accounts.bulkActions.selected')).toBeInTheDocument())
    await user.click(screen.getByText('admin.accounts.bulkActions.clear'))
    expect(screen.queryByText('admin.accounts.bulkActions.selected')).not.toBeInTheDocument()

    accountsAPI.list.mockImplementation(async (_page: number, size: number) => {
      if (size === 1000) throw new Error('select all failed')
      return { items: [row], total: 205, page: 1, page_size: size, pages: 11 }
    })
    await user.click(screen.getByText('admin.accounts.bulkActions.selectAllResults'))
    await waitFor(() => expect(appState.showToast).toHaveBeenCalledWith('error', 'admin.accounts.bulkActions.selectAllFailed'))
  })

  // Bulk side effects: reset/refresh only update results after success; filtered preview failure keeps modal usable.
  it('runs bulk reset/refresh, clears selection and falls back when preview loading fails', async () => {
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Primary')
    const checkboxes = screen.getAllByRole('checkbox')
    await user.click(checkboxes[0]!)
    await user.click(screen.getByRole('button', { name: 'admin.accounts.bulkActions.resetStatus' }))
    await waitFor(() => expect(accountsAPI.batchClearError).toHaveBeenCalledExactlyOnceWith([1]))
    expect(await screen.findByRole('dialog', { name: 'Batch operation result' })).toHaveTextContent('"success": 1')
    await user.click(within(screen.getByRole('dialog', { name: 'Batch operation result' })).getByRole('button', { name: /close/i }))

    await user.click(screen.getAllByRole('checkbox')[0]!)
    await user.click(screen.getByRole('button', { name: 'admin.accounts.bulkActions.refreshToken' }))
    await waitFor(() => expect(accountsAPI.batchRefresh).toHaveBeenCalledExactlyOnceWith([1]))
    expect(await screen.findByRole('dialog', { name: 'Batch operation result' })).toBeInTheDocument()
    await user.click(within(screen.getByRole('dialog', { name: 'Batch operation result' })).getByRole('button', { name: /close/i }))

    accountsAPI.list.mockRejectedValueOnce(new Error('preview unavailable'))
    await user.click(screen.getByRole('button', { name: 'admin.accounts.bulkEdit.submit' }))
    expect(await screen.findByTestId('bulk-edit-modal')).toHaveTextContent('filtered:1')
    await user.click(within(screen.getByTestId('bulk-edit-modal')).getByRole('button', { name: 'close' }))

    await user.click(screen.getAllByRole('checkbox')[0]!)
    await user.click(screen.getByText('admin.accounts.bulkActions.clear'))
    expect(screen.queryByRole('button', { name: 'admin.accounts.bulkActions.resetStatus' })).not.toBeInTheDocument()
  })

  // Deletion/import boundaries: confirmation is required, failed deletes keep the row, imports reject malformed JSON locally.
  it('confirms row deletion, handles failures and rejects malformed imports before the API', async () => {
    Object.defineProperty(File.prototype, 'text', { configurable: true, value(this: File) { return new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsText(this) }) } })
    const user = userEvent.setup()
    const view = render(<AccountsPage />, { wrapper })
    await screen.findByText('Primary')
    await user.click(screen.getByRole('button', { name: 'common.delete' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.accounts.deleteAccount' })
    await user.click(within(dialog).getByRole('button', { name: 'common.cancel' }))
    expect(accountsAPI.delete).not.toHaveBeenCalled()
    accountsAPI.delete.mockRejectedValueOnce(new Error('delete blocked'))
    await user.click(screen.getByRole('button', { name: 'common.delete' }))
    await user.click(within(await screen.findByRole('dialog', { name: 'admin.accounts.deleteAccount' })).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(appState.showToast).toHaveBeenCalledWith('error', 'delete blocked'))
    expect(screen.getByText('Primary')).toBeInTheDocument()
    await user.click(within(screen.getByRole('dialog', { name: 'admin.accounts.deleteAccount' })).getByRole('button', { name: 'common.cancel' }))

    const fileInput = view.container.querySelector<HTMLInputElement>('input[type="file"]')!
    const badFile = new File(['{broken'], 'bad.json', { type: 'application/json' })
    fireEvent.change(fileInput, { target: { files: [badFile] } })
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Import result' })).toBeInTheDocument())
    expect(accountsAPI.importData).not.toHaveBeenCalled()
    await user.click(within(screen.getByRole('dialog', { name: 'Import result' })).getByRole('button', { name: /close/i }))

    const goodFile = new File([JSON.stringify({ data: [] })], 'accounts.json', { type: 'application/json' })
    accountsAPI.importData.mockResolvedValueOnce({ imported: 2 })
    fireEvent.change(fileInput, { target: { files: [goodFile] } })
    await waitFor(() => expect(accountsAPI.importData).toHaveBeenCalledExactlyOnceWith({ data: { data: [] } }))
    expect(await screen.findByRole('dialog', { name: 'Import result' })).toHaveTextContent('"imported": 2')
  })
})

describe('AccountsPage selection, scheduling, edit and load-error branches', () => {
  it('selects rows via header/row checkboxes, toggles scheduling, and offers every auto-refresh interval', async () => {
    const user = userEvent.setup()
    accountsAPI.setSchedulable.mockResolvedValue({ ...row, schedulable: false })
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Primary')
    await user.click(screen.getByTitle('admin.accounts.autoRefresh'))
    for (const interval of ['5s', '10s', '30s', '15s']) await user.click(screen.getByText(`admin.accounts.refreshInterval${interval}`))
    expect(JSON.parse(localStorage.getItem('account-auto-refresh') || '{}')).toEqual({ enabled: false, interval_seconds: 15 })
    await user.click(screen.getByText('admin.accounts.enableAutoRefresh'))
    expect(JSON.parse(localStorage.getItem('account-auto-refresh') || '{}')).toEqual({ enabled: true, interval_seconds: 15 })
    fireEvent.click(document.body)

    const headerCheckbox = document.querySelector('thead input[type="checkbox"]') as HTMLInputElement
    await user.click(headerCheckbox)
    expect(screen.getByText('admin.accounts.bulkActions.selected')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'admin.accounts.bulkActions.enableScheduling' }))
    await user.click(screen.getByRole('button', { name: 'admin.accounts.bulkActions.disableScheduling' }))
    await user.click(screen.getByText('admin.accounts.bulkActions.selectCurrentPage'))
    expect(screen.getByText('admin.accounts.bulkActions.selected')).toBeInTheDocument()
    await user.click(headerCheckbox)
    expect(screen.queryByText('admin.accounts.bulkActions.selected')).not.toBeInTheDocument()

    await user.click(screen.getByRole('switch', { name: 'admin.accounts.schedulableEnabled' }))
    await waitFor(() => expect(accountsAPI.setSchedulable).toHaveBeenCalledExactlyOnceWith(1, false))
  })

  it('opens the edit modal, reports edit-detail failures and shows list errors without stale rows', async () => {
    const user = userEvent.setup()
    const view = render(<AccountsPage />, { wrapper })
    await screen.findByText('Primary')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    expect(await screen.findByTestId('edit-account-modal')).toHaveTextContent('Primary')
    await user.click(within(screen.getByTestId('edit-account-modal')).getByRole('button', { name: 'close' }))

    accountsAPI.getById.mockRejectedValueOnce(new Error('detail offline'))
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    await waitFor(() => expect(appState.showError).toHaveBeenCalledWith('detail offline'))
    expect(screen.queryByTestId('edit-account-modal')).not.toBeInTheDocument()

    accountsAPI.getById.mockRejectedValueOnce('not an error')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    await waitFor(() => expect(appState.showError).toHaveBeenCalledWith('Could not load account'))
    view.unmount()

    accountsAPI.list.mockRejectedValueOnce(new Error('accounts offline'))
    render(<AccountsPage />, { wrapper })
    expect(await screen.findByRole('alert')).toHaveTextContent('accounts offline')
  })

  it('keeps schedule open on model-load failure and falls back for non-Error detail/export failures', async () => {
    const user = userEvent.setup()
    accountsAPI.getAvailableModels.mockRejectedValueOnce(new Error('models offline'))
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Primary')
    let opened = await openRowMenu('Primary')
    await user.click(within(opened.menu).getByRole('button', { name: 'admin.scheduledTests.schedule' }))
    expect(await screen.findByTestId('schedule-modal')).toHaveTextContent('1')
    await user.click(within(screen.getByTestId('schedule-modal')).getByRole('button', { name: 'close' }))

    accountsAPI.getById.mockRejectedValueOnce('raw failure')
    opened = await openRowMenu('Primary')
    await user.click(within(opened.menu).getByRole('button', { name: 'admin.accounts.viewStats' }))
    await waitFor(() => expect(appState.showError).toHaveBeenCalledWith('common.error'))
    expect(screen.queryByTestId('account-stats-modal')).not.toBeInTheDocument()

    accountsAPI.getExportRequirements.mockRejectedValueOnce('offline requirement')
    await user.click(screen.getByTitle('admin.accounts.moreActions'))
    await user.click(await screen.findByText('admin.accounts.dataExport'))
    await waitFor(() => expect(appState.showError).toHaveBeenCalledWith('admin.accounts.dataExportFailed'))
    expect(screen.queryByRole('dialog', { name: 'admin.accounts.dataExport' })).not.toBeInTheDocument()
  })
})
