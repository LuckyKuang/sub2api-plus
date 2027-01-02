import type { ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AccountsPage from '../AccountsPage'
import { setAdminSupportContext } from '@/utils/adminSupportContext'

const accountsAPI = vi.hoisted(() => ({
  list: vi.fn(), listWithEtag: vi.fn(), getUsage: vi.fn(), getBatchUsage: vi.fn(), getBatchTodayStats: vi.fn(), getById: vi.fn(),
  create: vi.fn(), update: vi.fn(), delete: vi.fn(), duplicate: vi.fn(), testAccount: vi.fn(),
  refreshCredentials: vi.fn(), clearError: vi.fn(), toggleStatus: vi.fn(), setSchedulable: vi.fn(),
  batchDelete: vi.fn(), batchClearError: vi.fn(), batchRefresh: vi.fn(), bulkUpdate: vi.fn(),
  checkMixedChannelRisk: vi.fn(), importData: vi.fn(), getExportRequirements: vi.fn(), exportData: vi.fn(),
  getAvailableModels: vi.fn(), setPrivacy: vi.fn(), createSparkShadow: vi.fn(), resetAccountQuota: vi.fn(),
  recoverState: vi.fn(), getTempUnschedulableStatus: vi.fn(), refreshOpenAIQuota: vi.fn(),
}))
const groupsAPI = vi.hoisted(() => ({ getAllIncludingInactive: vi.fn() }))
const proxiesAPI = vi.hoisted(() => ({ getAll: vi.fn() }))
const tlsAPI = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('@/api/admin/accounts', () => ({ default: accountsAPI, update: accountsAPI.update }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/proxies', () => ({ default: proxiesAPI }))
vi.mock('@/api/admin/tlsFingerprintProfile', () => ({ default: tlsAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en', t: (key: string) => key }))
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
  accountsAPI.listWithEtag.mockResolvedValue({ notModified: true, etag: null, data: null })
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
  // Confirmed owner revocation updates the visible row immediately, including
  // pre-existing cooldowns; no list/detail reload or scheduling write is allowed.
  it.each([
    {}, { rate_limit_reset_at: '2099-01-01T00:00:00Z' },
    { overload_until: '2099-01-01T00:00:00Z' }, { temp_unschedulable_until: '2099-01-01T00:00:00Z' },
  ])('disables the revoked quota owner immediately with previous state %j', async previousState => {
    accountsAPI.list.mockResolvedValue({ items: [{ ...row, type: 'oauth', ...previousState }], total: 1, page: 1, page_size: 20, pages: 1 })
    accountsAPI.refreshOpenAIQuota.mockRejectedValue({ reason: 'OPENAI_QUOTA_UPSTREAM_ERROR', message: 'Token revoked (401)', metadata: { account_error_id: '1' } })
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Primary')
    expect(screen.getByRole('switch', { name: 'admin.accounts.schedulableEnabled' })).toBeChecked()
    // Wait for the lazy usage read to settle so the quota control is not clicked
    // while the cell still swaps between its loading and loaded branches.
    await waitFor(() => expect(accountsAPI.getUsage).toHaveBeenCalled())
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    fireEvent.click(await screen.findByTitle('admin.accounts.openaiQuotaReset.countTooltipLoad'))
    await screen.findAllByText('admin.accounts.needsReauth')
    expect(screen.getByRole('switch', { name: 'admin.accounts.schedulableDisabled' })).not.toBeChecked()
    expect(accountsAPI.refreshOpenAIQuota).toHaveBeenCalledExactlyOnceWith(1)
    expect(accountsAPI.list).toHaveBeenCalledOnce()
    expect(accountsAPI.getById).not.toHaveBeenCalled()
    expect(accountsAPI.setSchedulable).not.toHaveBeenCalled()
  })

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
    await waitFor(() => expect(screen.getByText('admin.accounts.bulkActions.selectedAll')).toBeInTheDocument())
    await user.click(document.querySelectorAll<HTMLElement>('.filter-bar [role="combobox"]')[0]!)
    await user.click(await screen.findByRole('option', { name: 'OpenAI' }))
    await waitFor(() => expect(accountsAPI.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ platform: 'openai' }), expect.anything()))
    await waitFor(() => expect(screen.queryByText('admin.accounts.bulkActions.selectedAll')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.queryByText('admin.accounts.bulkActions.selected')).not.toBeInTheDocument())

    accountsAPI.list.mockImplementation(async (_page: number, size: number) => {
      if (size === 1000) throw new Error('select all failed')
      return { items: [row], total: 205, page: 1, page_size: size, pages: 11 }
    })
    const headerCheckbox = document.querySelector('thead input[type="checkbox"]') as HTMLInputElement
    await user.click(headerCheckbox)
    await waitFor(() => expect(screen.getByText('admin.accounts.bulkActions.selected')).toBeInTheDocument())
    await user.click(screen.getByText('admin.accounts.bulkActions.selectAllResults'))
    await waitFor(() => expect(appState.showToast).toHaveBeenCalledWith('error', 'admin.accounts.bulkActions.selectAllFailed'))
    expect(screen.getByText('admin.accounts.bulkActions.selected')).toBeInTheDocument()
    expect(screen.queryByText('admin.accounts.bulkActions.selectedAll')).not.toBeInTheDocument()
    expect((document.querySelector('tbody input[type="checkbox"]') as HTMLInputElement).checked).toBe(true)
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

  // Side effect/boundary: initial list requests keep lite=1 and invalid array filters fall back.
  it('keeps lite=1 on the initial list request and ignores invalid array filters', async () => {
    localStorage.setItem('account-filter-values', '[]')
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Primary')
    expect(accountsAPI.list).toHaveBeenCalledWith(1, 20, expect.objectContaining({ lite: '1', platform: '', status: '' }), expect.anything())
  })

  // Persistence: changed account filters are stored for the next visit.
  it('persists changed account filters for the next page visit', async () => {
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Primary')
    await user.click(document.querySelectorAll<HTMLElement>('.filter-bar [role="combobox"]')[0]!)
    await user.click(await screen.findByRole('option', { name: 'OpenAI' }))
    await waitFor(() => expect(accountsAPI.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ platform: 'openai' }), expect.anything()))
    expect(JSON.parse(localStorage.getItem('account-filter-values') || '{}')).toEqual({ platform: 'openai', status: '' })
  })

  // Cancellation/loading: existing rows stay mounted and busy during a manual refresh.
  it('keeps existing rows mounted and busy while a manual refresh is pending', async () => {
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    const rowNode = (await screen.findByText('Primary')).closest('tr') as HTMLElement
    let finish!: (value: unknown) => void
    accountsAPI.list.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    await user.click(screen.getByRole('button', { name: 'common.refresh' }))
    await waitFor(() => expect(accountsAPI.list).toHaveBeenCalledTimes(2))
    expect(screen.getByText('Primary').closest('tr')).toBe(rowNode)
    expect(screen.getByRole('button', { name: 'common.refresh' })).toBeDisabled()
    await waitFor(() => expect(Array.from(document.querySelectorAll('[aria-busy="true"]')).some(element => element.hasAttribute('inert'))).toBe(true))
    await act(async () => { finish({ items: [{ ...row, name: 'Updated row' }], total: 1, page: 1, page_size: 20, pages: 1 }); await Promise.resolve() })
    await screen.findByText('Updated row')
    expect(screen.getByText('Updated row').closest('tr')).toBe(rowNode)
    expect(document.querySelector('[aria-busy="true"]')).toBeNull()
  })

  // Boundary/loading: initial loading stays visible while no rows are available.
  it('still shows initial loading when no rows are available', async () => {
    let finish!: (value: unknown) => void
    accountsAPI.list.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    render(<AccountsPage />, { wrapper })
    await waitFor(() => expect(document.querySelector('[aria-busy="true"]')).not.toBeNull())
    expect(Array.from(document.querySelectorAll('[aria-busy="true"]')).some(element => element.hasAttribute('inert'))).toBe(true)
    await act(async () => { finish({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 }); await Promise.resolve() })
    await screen.findByText('Primary')
    expect(document.querySelector('[aria-busy="true"]')).toBeNull()
  })

  // Scroll containment: the row menu survives internal scrolling but closes on table scrolling.
  it('keeps the action menu open during internal scrolling but closes it on table scrolling', async () => {
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Primary')
    const { menu } = await openRowMenu('Primary')
    fireEvent.scroll(menu)
    expect(document.querySelector('.action-menu-content')).not.toBeNull()
    fireEvent.scroll(screen.getByText('Primary').closest('table')!)
    await waitFor(() => expect(document.querySelector('.action-menu-content')).toBeNull())
  })

  // Success/side effect: automatic refresh keeps lite=1 on the conditional list request.
  // Changed usage snapshots refetch passively for each supported credential
  // type; unrelated row edits must not cause another batch or active probe.
  it.each([
    ['anthropic', 'oauth'], ['anthropic', 'setup-token'], ['gemini', 'oauth'], ['openai', 'oauth'],
  ])('auto-refreshes %s %s usage passively without unrelated probes', async (platform, type) => {
    vi.useFakeTimers()
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(min-width: 768px)', addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList)
    try {
      localStorage.setItem('account-auto-refresh', JSON.stringify({ enabled: true, interval_seconds: 5 }))
      const account = { ...row, platform, type, extra: {} }
      accountsAPI.list.mockResolvedValue({ items: [account], total: 1, page: 1, page_size: 20, pages: 1 })
      accountsAPI.getBatchUsage.mockResolvedValue({ usage: { 1: { five_hour: { utilization: 10 }, gemini_shared_daily: { utilization: 10 } } }, errors: {} })
      render(<AccountsPage />, { wrapper })
      await act(async () => { await vi.advanceTimersByTimeAsync(100) })
      await act(async () => { await vi.advanceTimersByTimeAsync(1) })
      expect(accountsAPI.getBatchUsage).toHaveBeenCalledExactlyOnceWith([1], false)
      const next = { ...account, last_used_at: '2026-12-24T00:05:00Z', extra: platform === 'openai'
        ? { codex_usage_updated_at: '2026-12-24T00:05:00Z', codex_5h_used_percent: 44 }
        : { session_window_utilization: 0.44, passive_usage_7d_utilization: 0.54 } }
      accountsAPI.listWithEtag.mockResolvedValue({ notModified: false, etag: 'new', data: { items: [next], total: 1, pages: 1 } })
      accountsAPI.getBatchUsage.mockResolvedValue({ usage: { 1: { five_hour: { utilization: 44 }, seven_day: { utilization: 54 }, gemini_shared_daily: { utilization: 44 } } }, errors: {} })
      await act(async () => { await vi.advanceTimersByTimeAsync(5100) })
      await act(async () => { await vi.advanceTimersByTimeAsync(1) })
      expect(accountsAPI.getBatchUsage).toHaveBeenCalledTimes(2)
      expect(accountsAPI.getBatchUsage).toHaveBeenLastCalledWith([1], false)
      expect(screen.getByText('44%')).toBeVisible()
      // OpenAI's existing refresh contract includes updated_at; keep that
      // timestamp unchanged when testing unrelated concurrency/metadata edits.
      accountsAPI.listWithEtag.mockResolvedValue({ notModified: false, etag: 'unrelated', data: { items: [{ ...next, current_concurrency: 2, extra: { ...next.extra, unrelated: true } }], total: 1, pages: 1 } })
      await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
      expect(accountsAPI.getBatchUsage).toHaveBeenCalledTimes(2)
      expect(accountsAPI.getUsage).not.toHaveBeenCalled()
    } finally { vi.useRealTimers(); vi.unstubAllGlobals() }
  })

  it('keeps lite=1 on automatic refreshes', async () => {
    vi.useFakeTimers()
    try {
      localStorage.setItem('account-auto-refresh', JSON.stringify({ enabled: true, interval_seconds: 5 }))
      render(<AccountsPage />, { wrapper })
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
      expect(accountsAPI.list).toHaveBeenCalledTimes(1)
      await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
      expect(accountsAPI.listWithEtag).toHaveBeenCalledWith(1, 20, expect.objectContaining({ lite: '1' }), expect.objectContaining({ etag: null }))
      expect(accountsAPI.list).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  // Success/warning: a partial Antigravity refresh shows the warning and patches the row.
  it('shows the warning and patches the account after a partial Antigravity refresh', async () => {
    const oauthRow = { ...row, id: 11, name: 'Antigravity Row', platform: 'antigravity', type: 'oauth' }
    accountsAPI.list.mockResolvedValue({ items: [oauthRow], total: 1, page: 1, page_size: 20, pages: 1 })
    accountsAPI.refreshCredentials.mockResolvedValue({
      account: { ...oauthRow, name: 'refreshed account' },
      message: 'Token refreshed, but project_id is temporarily unavailable',
      warning: 'missing_project_id_temporary',
    })
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Antigravity Row')
    const { user, menu } = await openRowMenu('Antigravity Row')
    await user.click(within(menu).getByRole('button', { name: 'admin.accounts.refreshToken' }))
    await waitFor(() => expect(accountsAPI.refreshCredentials).toHaveBeenCalledWith(11))
    await waitFor(() => expect(appState.showWarning).toHaveBeenCalledWith('Token refreshed, but project_id is temporarily unavailable'))
    expect(await screen.findByText('refreshed account')).toBeInTheDocument()
  })

  // Duplicate/forbidden side effects: only one destructive bulk mutation can be pending.
  it('allows only one destructive bulk mutation while its request is pending', async () => {
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Primary')
    await user.click(screen.getAllByRole('checkbox')[0]!)
    let finish!: (result: unknown) => void
    accountsAPI.batchDelete.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    await user.click(screen.getByRole('button', { name: 'admin.accounts.bulkActions.delete' }))
    await user.click(screen.getByRole('button', { name: 'admin.accounts.bulkActions.refreshToken' }))
    expect(accountsAPI.batchDelete).toHaveBeenCalledOnce()
    expect(accountsAPI.batchRefresh).not.toHaveBeenCalled()
    await act(async () => { finish({ total: 1, success: 1, failed: 0 }); await Promise.resolve() })
    const resultDialog = await screen.findByRole('dialog', { name: 'Batch operation result' })
    await user.click(within(resultDialog).getByRole('button', { name: /close/i }))
    expect(screen.queryByText('admin.accounts.bulkActions.selected')).not.toBeInTheDocument()

    accountsAPI.batchRefresh.mockRejectedValueOnce(new Error('refresh denied'))
    await user.click(screen.getAllByRole('checkbox')[0]!)
    await user.click(screen.getByRole('button', { name: 'admin.accounts.bulkActions.refreshToken' }))
    await waitFor(() => expect(appState.showToast).toHaveBeenCalledWith('error', 'refresh denied'))
    expect(screen.getByText('admin.accounts.bulkActions.selected')).toBeInTheDocument()
  })

  // Selection: selecting all results clears when the active filters change.
  it('clears an all-results selection when filters change', async () => {
    const allRows = Array.from({ length: 45 }, (_, index) => ({ ...row, id: index + 1, name: `Account ${index + 1}` }))
    accountsAPI.list.mockImplementation(async (_page: number, size: number) => size === 1000
      ? { items: allRows, total: 45, page: 1, page_size: 1000, pages: 1 }
      : { items: allRows.slice(0, 20), total: 45, page: 1, page_size: 20, pages: 3 })
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Account 1')
    await user.click(screen.getByText('admin.accounts.bulkActions.selectAllResults'))
    await waitFor(() => expect(accountsAPI.list).toHaveBeenCalledWith(1, 1000, expect.objectContaining({ lite: '1', include_scheduler_score: '0' })))
    await waitFor(() => expect(screen.getByText('admin.accounts.bulkActions.selectedAll')).toBeInTheDocument())
    fireEvent.change(screen.getByPlaceholderText('admin.accounts.searchAccounts'), { target: { value: 'needle' } })
    await waitFor(() => expect(accountsAPI.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ search: 'needle' }), expect.anything()), { timeout: 2000 })
    expect(screen.queryByText('admin.accounts.bulkActions.selectedAll')).not.toBeInTheDocument()
    expect(screen.queryByText('admin.accounts.bulkActions.selected')).not.toBeInTheDocument()
  })

  // Duplicate/cancellation/failure: one in-flight duplicate, cancellation skips the API and failures show the backend error.
  it('blocks duplicate duplicates in flight, cancels spark shadows and reports duplicate failures', async () => {
    let finish!: (value: unknown) => void
    accountsAPI.duplicate.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Primary')
    let opened = await openRowMenu('Primary')
    await opened.user.click(within(opened.menu).getByRole('button', { name: 'admin.accounts.duplicateAccount' }))
    await waitFor(() => expect(accountsAPI.duplicate).toHaveBeenCalledExactlyOnceWith(1))
    opened = await openRowMenu('Primary')
    await opened.user.click(within(opened.menu).getByRole('button', { name: 'admin.accounts.duplicateAccount' }))
    expect(accountsAPI.duplicate).toHaveBeenCalledOnce()
    await act(async () => { finish({ ...row, id: 2 }); await Promise.resolve() })

    accountsAPI.duplicate.mockRejectedValueOnce(new Error('duplicate failed'))
    opened = await openRowMenu('Primary')
    await opened.user.click(within(opened.menu).getByRole('button', { name: 'admin.accounts.duplicateAccount' }))
    await waitFor(() => expect(appState.showToast).toHaveBeenCalledWith('error', 'duplicate failed'))

    const oauth = { ...row, id: 21, name: 'OAuth Parent', type: 'oauth' }
    accountsAPI.list.mockResolvedValue({ items: [oauth], total: 1, page: 1, page_size: 20, pages: 1 })
    render(<AccountsPage />, { wrapper })
    await screen.findByText('OAuth Parent')
    opened = await openRowMenu('OAuth Parent')
    await opened.user.click(within(opened.menu).getByRole('button', { name: 'admin.accounts.createSparkShadow' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.accounts.createSparkShadow' })
    await opened.user.click(within(dialog).getByRole('button', { name: 'common.cancel' }))
    expect(accountsAPI.createSparkShadow).not.toHaveBeenCalled()
  })

  // Selection: batch token refresh keeps failed IDs, clears on success and preserves the original selection without error details.
  it.each([
    { name: 'keeps only failed accounts selected', result: { total: 3, success: 2, failed: 1, errors: [{ account_id: 2, error: 'no refresh token available' }] }, expected: [2] },
    { name: 'clears the selection after every account succeeds', result: { total: 3, success: 3, failed: 0 }, expected: [] },
    { name: 'keeps the original selection when failure details are missing', result: { total: 3, success: 2, failed: 1 }, expected: [1, 2, 3] },
  ])('$name after a batch token refresh and table reload', async ({ result, expected }) => {
    const rows = [1, 2, 3].map(id => ({ ...row, id, name: `Account ${id}` }))
    accountsAPI.list.mockResolvedValue({ items: rows, total: 3, page: 1, page_size: 20, pages: 1 })
    accountsAPI.batchRefresh.mockResolvedValue(result)
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Account 1')
    await user.click(screen.getAllByRole('checkbox')[0]!)
    await user.click(screen.getByRole('button', { name: 'admin.accounts.bulkActions.refreshToken' }))
    await waitFor(() => expect(accountsAPI.batchRefresh).toHaveBeenCalledExactlyOnceWith([1, 2, 3]))
    await waitFor(() => expect(accountsAPI.list).toHaveBeenCalledTimes(2))
    for (const id of [1, 2, 3]) {
      const box = screen.getByText(`Account ${id}`).closest('tr')!.querySelector<HTMLInputElement>('input[type="checkbox"]')!
      expect(box.checked).toBe(expected.includes(id))
    }
    if (result.failed > 0) {
      expect(appState.showToast).toHaveBeenCalledWith('error', 'admin.accounts.bulkActions.partialSuccess')
      const dialog = await screen.findByRole('dialog', { name: 'Batch operation result' })
      await user.click(within(dialog).getByRole('button', { name: /close/i }))
      await user.click(screen.getByRole('button', { name: 'admin.accounts.bulkActions.refreshToken' }))
      await waitFor(() => expect(accountsAPI.batchRefresh).toHaveBeenLastCalledWith(expected))
    }
  })

  // Column: scheduler scores fall back to the base score, render grouped rows and show a dash when unavailable.
  it('renders ungrouped and grouped scheduler scores and requests them only when the migrated column is visible', async () => {
    localStorage.setItem('account-hidden-columns', JSON.stringify(['today_stats', 'proxy', 'notes', 'rate_multiplier']))
    localStorage.setItem('account-hidden-columns-version', 'scheduler-score-hidden-by-default')
    accountsAPI.list.mockResolvedValue({
      items: [
        { ...row, id: 1, name: 'Ungrouped', scheduler_score: { base_score: 1.234567, sticky_score: 0, sticky_weighted_enabled: false } },
        { ...row, id: 2, name: 'Grouped', scheduler_score: { base_score: 2, sticky_score: 3, sticky_weighted_enabled: true }, scheduler_scores: [{ group_id: 5, group_name: 'group-five', base_score: 2, sticky_score: 3, sticky_weighted_enabled: true }] },
        { ...row, id: 3, name: 'No Score', platform: 'anthropic' },
      ],
      total: 3, page: 1, page_size: 20, pages: 1,
    })
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Ungrouped')
    expect(accountsAPI.list).toHaveBeenCalledWith(1, 20, expect.objectContaining({ include_scheduler_score: '1' }), expect.anything())
    const cell = (name: string) => screen.getByText(name).closest('tr')!.querySelector<HTMLElement>('td[data-field="scheduler_score"]')!
    const ungrouped = cell('Ungrouped')
    expect(ungrouped).toHaveTextContent('admin.accounts.schedulerScore.ungrouped')
    expect(ungrouped).toHaveTextContent('1.234567')
    expect(ungrouped).not.toHaveTextContent(/^-$/)
    const grouped = cell('Grouped')
    expect(grouped).toHaveTextContent('group-five')
    expect(within(grouped).getByText('2')).toBeInTheDocument()
    expect(within(grouped).getByText('3')).toBeInTheDocument()
    expect(cell('No Score').textContent?.trim()).toBe('-')
  })

  // Auto refresh: credential-owner and proxy changes replace rows while freshness-only observations preserve the current row.
  it.each(['redacted credential owner', 'same proxy endpoint'])('auto refresh propagates %s even when updated_at and credential flags are unchanged', async boundary => {
    vi.useFakeTimers()
    try {
      localStorage.setItem('account-auto-refresh', JSON.stringify({ enabled: true, interval_seconds: 5 }))
      const base = { ...row, id: 81, name: 'Existing login', platform: 'grok', type: 'oauth', oauth_credential_owner: 'a'.repeat(64), proxy_id: 31, proxy: { id: 31, name: 'Saved route', host: 'original.example', port: 8080, protocol: 'http', status: 'active' }, updated_at: '2026-10-25T10:00:00Z', credentials_status: { has_access_token: true, has_refresh_token: true } }
      const next = { ...base, oauth_credential_owner: 'b'.repeat(64), ...(boundary === 'same proxy endpoint' ? { proxy: { ...base.proxy, host: 'repaired.example' } } : {}) }
      accountsAPI.list.mockResolvedValue({ items: [base], total: 1, page: 1, page_size: 20, pages: 1 })
      accountsAPI.listWithEtag.mockResolvedValueOnce({ notModified: false, etag: 'next-owner', data: { items: [next], total: 1, page: 1, page_size: 20, pages: 1 } })
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      render(<AccountsPage />, { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> })
      await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
      const query = () => client.getQueryCache().getAll().find(item => (item.queryKey as unknown[]).includes('admin-accounts'))!
      const original = (query().state.data as any).items[0]
      await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
      expect(accountsAPI.listWithEtag).toHaveBeenCalledOnce()
      const refreshed = (query().state.data as any).items[0]
      expect(refreshed).not.toBe(original)
      expect(refreshed.oauth_credential_owner).toBe('b'.repeat(64))
      expect(refreshed.updated_at).toBe(base.updated_at)
      expect(refreshed.credentials_status).toEqual(base.credentials_status)
      expect(refreshed.proxy.host).toBe(boundary === 'same proxy endpoint' ? 'repaired.example' : 'original.example')
      expect(accountsAPI.list).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('preserves the current row when auto refresh only changes observation freshness', async () => {
    vi.useFakeTimers()
    try {
      localStorage.setItem('account-auto-refresh', JSON.stringify({ enabled: true, interval_seconds: 5 }))
      const base = { ...row, id: 81, name: 'Existing login', platform: 'grok', type: 'oauth', oauth_credential_owner: 'a'.repeat(64), updated_at: '2026-10-25T10:00:00Z', credentials_status: { has_access_token: true, has_refresh_token: true } }
      accountsAPI.list.mockResolvedValue({ items: [base], total: 1, page: 1, page_size: 20, pages: 1 })
      accountsAPI.listWithEtag.mockResolvedValueOnce({ notModified: false, etag: 'fresh-observation', data: { items: [{ ...base, extra: { quota_fetched_at: 1999999999 } }], total: 1, page: 1, page_size: 20, pages: 1 } })
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      render(<AccountsPage />, { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> })
      await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
      const query = () => client.getQueryCache().getAll().find(item => (item.queryKey as unknown[]).includes('admin-accounts'))!
      const original = (query().state.data as any).items[0]
      await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
      expect(accountsAPI.listWithEtag).toHaveBeenCalledOnce()
      const refreshed = (query().state.data as any).items[0]
      expect(refreshed).toBe(original)
      expect(refreshed.oauth_credential_owner).toBe('a'.repeat(64))
    } finally {
      vi.useRealTimers()
    }
  })

  it('replaces a Grok row when auto refresh returns a changed canonical usage snapshot', async () => {
    vi.useFakeTimers()
    try {
      localStorage.setItem('account-auto-refresh', JSON.stringify({ enabled: true, interval_seconds: 5 }))
      const initial = { ...row, id: 213, name: 'refresh-tier', platform: 'grok', type: 'oauth', extra: { grok_usage_snapshot: { subscription_tier: 'Free', status_code: 200 } } }
      const refreshed = { ...initial, extra: { grok_usage_snapshot: { subscription_tier: 'SuperGrok', status_code: 200 } } }
      accountsAPI.list.mockResolvedValue({ items: [initial], total: 1, page: 1, page_size: 20, pages: 1 })
      accountsAPI.listWithEtag.mockResolvedValueOnce({ notModified: false, etag: 'grok-snapshot-2', data: { items: [refreshed], total: 1, page: 1, page_size: 20, pages: 1 } })
      render(<AccountsPage />, { wrapper })
      await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      expect(screen.getByText('refresh-tier')).toBeInTheDocument()
      expect(screen.getByText('Grok Free')).toBeInTheDocument()
      await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
      await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
      expect(accountsAPI.listWithEtag).toHaveBeenCalledOnce()
      expect(screen.getByText('SuperGrok')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})
