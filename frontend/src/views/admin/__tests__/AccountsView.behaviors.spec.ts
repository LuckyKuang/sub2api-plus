import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import AccountsView from '../AccountsView.vue'

const {
  listAccounts, listWithEtag, getById, getBatchTodayStats, getBatchUsage, getUsage, getAllProxies, getAllGroups,
  refreshCredentials, batchDelete, batchClearError, batchRefresh, getExportRequirements, exportData, bulkUpdate,
  getAvailableModels, deleteAccount, setSchedulable, recoverState, resetAccountQuota, setPrivacy, revertProxyFallback,
  duplicateAccount, showSuccess, showError, showWarning,
} = vi.hoisted(() => ({
  listAccounts: vi.fn(), listWithEtag: vi.fn(), getById: vi.fn(), getBatchTodayStats: vi.fn(), getBatchUsage: vi.fn(),
  getUsage: vi.fn(), getAllProxies: vi.fn(), getAllGroups: vi.fn(), refreshCredentials: vi.fn(), batchDelete: vi.fn(),
  batchClearError: vi.fn(), batchRefresh: vi.fn(), getExportRequirements: vi.fn(), exportData: vi.fn(), bulkUpdate: vi.fn(),
  getAvailableModels: vi.fn(), deleteAccount: vi.fn(), setSchedulable: vi.fn(), recoverState: vi.fn(),
  resetAccountQuota: vi.fn(), setPrivacy: vi.fn(), revertProxyFallback: vi.fn(), duplicateAccount: vi.fn(),
  showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn(),
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    accounts: {
      list: listAccounts, getById, listWithEtag, getBatchTodayStats, getBatchUsage, getUsage,
      delete: deleteAccount, batchDelete, batchClearError, batchRefresh, toggleSchedulable: vi.fn(),
      refreshCredentials, getExportRequirements, exportData, bulkUpdate, getAvailableModels, duplicate: duplicateAccount,
      setSchedulable, recoverState, resetAccountQuota, setPrivacy, revertProxyFallback,
    },
    proxies: { getAll: getAllProxies },
    groups: { getAllIncludingInactive: getAllGroups },
  },
}))
vi.mock('@/stores/app', () => ({
  useAppStore: () => ({ showError, showWarning, showSuccess, showInfo: vi.fn() }),
}))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ token: 'test-token', isSimpleMode: false }) }))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key }),
}))

const DataTableStub = defineComponent({
  props: { data: { type: Array, default: () => [] }, loading: Boolean },
  template: `<div><template v-if="!loading"><div v-for="row in data" :key="row.id" :data-account-name="row.name">
    <slot name="cell-groups" :row="row" /><slot name="cell-usage" :row="row" /><slot name="cell-actions" :row="row" />
  </div></template></div>`,
})
const EditAccountModalStub = defineComponent({
  props: { show: Boolean, account: { type: Object, default: null } },
  template: '<div data-test="edit-account">{{ show ? account?.name : "" }}</div>',
})

function mountView() {
  return mount(AccountsView, {
    attachTo: document.body,
    global: {
      stubs: {
        AppLayout: { template: '<div><slot /></div>' },
        TablePageLayout: { template: '<div><slot name="filters" /><slot name="table" /><slot name="pagination" /></div>' },
        DataTable: DataTableStub,
        AccountTableActions: { template: '<div><button data-test="manual-refresh" @click="$emit(\'refresh\')">refresh</button><slot name="after" /></div>' },
        AccountTableFilters: true, AccountBulkActionsBar: true, Pagination: true, ConfirmDialog: true, AccountActionMenu: true,
        ImportDataModal: true, ReAuthAccountModal: true, AccountTestModal: true, AccountStatsModal: true,
        ScheduledTestsPanel: true, SyncFromCrsModal: true, TempUnschedStatusModal: true, ErrorPassthroughRulesModal: true,
        TLSFingerprintProfilesModal: true, CreateAccountModal: true, EditAccountModal: EditAccountModalStub,
        BulkEditAccountModal: true, PlatformTypeBadge: true, AccountCapacityCell: true, AccountStatusIndicator: true,
        AccountTodayStatsCell: true, AccountGroupsCell: true, AccountUsageCell: true, UpstreamBillingRateCell: true,
        HelpTooltip: true, Icon: true, Teleport: true,
      },
    },
  })
}

const listRow = {
  id: 42, name: 'compact row', platform: 'openai', type: 'oauth', status: 'active', schedulable: true,
  concurrency: 2, priority: 1, group_ids: [7], extra: {}, credentials: {},
}
const fullAccount = {
  ...listRow,
  groups: [{ id: 7, name: 'codex', platform: 'openai' }],
  account_groups: [{ account_id: 42, group_id: 7 }],
  credentials: { api_key: 'redacted' },
  extra: { detail_only: true },
}

type View = Record<string, any>

describe('admin AccountsView behavior coverage', () => {
  beforeEach(() => {
    localStorage.clear()
    listAccounts.mockReset().mockResolvedValue({ items: [listRow], total: 1, page: 1, page_size: 20, pages: 1 })
    listWithEtag.mockReset().mockResolvedValue({ notModified: true, etag: 'etag', data: null })
    getById.mockReset().mockResolvedValue(fullAccount)
    getBatchTodayStats.mockReset().mockResolvedValue({ stats: {} })
    getBatchUsage.mockReset().mockResolvedValue({ usage: {}, errors: {} })
    getUsage.mockReset()
    getAllProxies.mockReset().mockResolvedValue([])
    getAllGroups.mockReset().mockResolvedValue([{ id: 7, name: 'codex', platform: 'openai' }])
    refreshCredentials.mockReset().mockResolvedValue({ account: fullAccount })
    batchDelete.mockReset().mockResolvedValue({ success: 0, failed: 0 })
    batchClearError.mockReset().mockResolvedValue({ success: 0, failed: 0 })
    batchRefresh.mockReset().mockResolvedValue({ success: 0, failed: 0 })
    getExportRequirements.mockReset().mockResolvedValue({ step_up_required: true })
    exportData.mockReset().mockResolvedValue({ skipped_shadows: 2 })
    bulkUpdate.mockReset().mockResolvedValue({ success_ids: [42] })
    getAvailableModels.mockReset().mockResolvedValue([{ id: 'claude-sonnet', display_name: 'Claude Sonnet' }, { id: 'claude-id' }])
    deleteAccount.mockReset().mockResolvedValue(undefined)
    setSchedulable.mockReset().mockResolvedValue({ schedulable: false })
    recoverState.mockReset().mockResolvedValue({ ...listRow, extra: { recovered: true } })
    resetAccountQuota.mockReset().mockResolvedValue({ ...listRow, extra: { reset: true } })
    setPrivacy.mockReset().mockResolvedValue({ ...listRow, extra: { privacy_mode: 'training_off' } })
    revertProxyFallback.mockReset().mockResolvedValue(undefined)
    duplicateAccount.mockReset().mockResolvedValue({ ...listRow, id: 99, name: 'copy' })
    showSuccess.mockReset()
    showError.mockReset()
    showWarning.mockReset()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:download') })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('persists column and auto refresh settings, toggles tools dropdowns, navigates pages and formats helpers', async () => {
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as View

    expect(vm.autoRefreshIntervalLabel(5)).toBe('admin.accounts.refreshInterval5s')
    expect(vm.autoRefreshIntervalLabel(10)).toBe('admin.accounts.refreshInterval10s')
    expect(vm.autoRefreshIntervalLabel(15)).toBe('admin.accounts.refreshInterval15s')
    expect(vm.autoRefreshIntervalLabel(30)).toBe('admin.accounts.refreshInterval30s')
    expect(vm.autoRefreshIntervalLabel(45)).toBe('45s')

    vm.setAutoRefreshEnabled(true)
    expect(vm.autoRefreshEnabled).toBe(true)
    expect(JSON.parse(localStorage.getItem('account-auto-refresh')!)).toEqual({ enabled: true, interval_seconds: 30 })
    vm.setAutoRefreshInterval(5)
    vm.setAutoRefreshInterval(10)
    vm.setAutoRefreshInterval(15)
    vm.setAutoRefreshInterval(30)
    expect(JSON.parse(localStorage.getItem('account-auto-refresh')!)).toEqual({ enabled: true, interval_seconds: 30 })
    vm.setAutoRefreshEnabled(false)
    expect(JSON.parse(localStorage.getItem('account-auto-refresh')!)).toEqual({ enabled: false, interval_seconds: 30 })
    expect(vm.autoRefreshCountdown).toBe(0)

    expect(vm.isColumnVisible('today_stats')).toBe(false)
    getBatchTodayStats.mockClear()
    vm.toggleColumn('today_stats')
    await flushPromises()
    expect(vm.isColumnVisible('today_stats')).toBe(true)
    expect(JSON.parse(localStorage.getItem('account-hidden-columns')!)).not.toContain('today_stats')
    vm.toggleColumn('today_stats')
    expect(vm.isColumnVisible('today_stats')).toBe(false)

    listAccounts.mockClear()
    vm.toggleColumn('scheduler_score')
    await flushPromises()
    expect(listAccounts).toHaveBeenCalled()
    expect(vm.toggleableColumns.every((col: { key: string }) => !['select', 'name', 'actions'].includes(col.key))).toBe(true)

    vm.toggleAccountToolsDropdown()
    expect(vm.showAccountToolsDropdown).toBe(true)
    vm.closeAccountToolsDropdown()
    expect(vm.showAccountToolsDropdown).toBe(false)
    vm.openSyncFromCrs()
    expect(vm.showSync).toBe(true)
    vm.openImportData()
    expect(vm.showImportData).toBe(true)
    vm.openErrorPassthrough()
    expect(vm.showErrorPassthrough).toBe(true)
    vm.openTLSFingerprintProfiles()
    expect(vm.showTLSFingerprintProfiles).toBe(true)

    vm.showAccountToolsDropdown = false
    vm.openExportDataDialogFromMenu()
    await flushPromises()
    expect(vm.showExportDataDialog).toBe(true)
    expect(vm.exportStepUpRequired).toBe(true)
    vm.exportPassword = 'pw'
    vm.exportTotpCode = '123456'
    vm.closeExportDataDialog()
    expect(vm.showExportDataDialog).toBe(false)
    expect(vm.exportPassword).toBe('')
    expect(vm.exportTotpCode).toBe('')
    expect(vm.exportStepUpRequired).toBe(false)

    listAccounts.mockClear()
    vm.handlePageChange(2)
    vm.handlePageSizeChange(50)
    await flushPromises()
    expect(listAccounts).toHaveBeenCalled()

    expect(vm.getAntigravityTierClass({ platform: 'antigravity', extra: { load_code_assist: { paidTier: { id: 'free-tier' } } } })).toContain('surface-inset')
    expect(vm.getAntigravityTierClass({ platform: 'antigravity', extra: { load_code_assist: { paidTier: { id: 'g1-pro-tier' } } } })).toContain('blue')
    expect(vm.getAntigravityTierClass({ platform: 'antigravity', extra: { load_code_assist: { paidTier: { id: 'g1-ultra-tier' } } } })).toContain('purple')
    expect(vm.getAntigravityTierClass({ platform: 'antigravity', extra: {} })).toBe('')
    expect(vm.formatExpiresAt(null)).toBe('-')
    expect(vm.formatExpiresAt(0)).toBe('-')
    expect(vm.formatExpiresAt(1893456000)).toContain('2030')
    expect(vm.isExpired(null)).toBe(false)
    expect(vm.isExpired(Math.floor(Date.now() / 1000) - 10)).toBe(true)
    expect(vm.isExpired(Math.floor(Date.now() / 1000) + 3600)).toBe(false)
    expect(vm.formatExportTimestamp()).toMatch(/^\d{14}$/)
    const proxy = { id: 1, expires_at: new Date(Date.now() + 86400000).toISOString(), status: 'active' }
    expect(typeof vm.proxyExpiryBadge(proxy)).toBe('string')
    expect(typeof vm.proxyExpiryText(proxy)).toBe('string')

    vm.menu.show = true
    const menuNode = document.createElement('div')
    menuNode.className = 'action-menu-content'
    document.body.appendChild(menuNode)
    vm.handleScroll({ target: menuNode })
    expect(vm.menu.show).toBe(true)
    vm.handleScroll({ target: document.createElement('div') })
    expect(vm.menu.show).toBe(false)
    menuNode.remove()
    vm.showAccountToolsDropdown = true
    vm.handleViewportResize()
    vm.updateAccountToolsDropdownPosition()
    wrapper.unmount()
  })

  it('covers bulk reset, refresh, schedulable updates, bulk edit, local updates and export flows', async () => {
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as View

    vm.setSelectedIds([42])
    batchClearError.mockResolvedValueOnce({ success: 1, failed: 0 })
    await vm.handleBulkResetStatus()
    expect(showSuccess).toHaveBeenCalledWith('admin.accounts.bulkActions.resetStatusSuccess:{"count":1}')
    expect(vm.selIds).toEqual([])

    vm.setSelectedIds([42])
    batchClearError.mockResolvedValueOnce({ success: 0, failed: 1 })
    await vm.handleBulkResetStatus()
    expect(showError).toHaveBeenCalledWith('admin.accounts.bulkActions.partialSuccess:{"success":0,"failed":1}')

    vm.setSelectedIds([42, 43])
    batchRefresh.mockResolvedValueOnce({ success: 0, failed: 1, errors: [{ account_id: 43 }] })
    await vm.handleBulkRefreshToken()
    expect(vm.selIds).toEqual([43])

    vm.setSelectedIds([42])
    bulkUpdate.mockResolvedValueOnce({})
    await vm.handleBulkToggleSchedulable(true)
    expect(showError).toHaveBeenCalledWith('admin.accounts.bulkSchedulableResultUnknown')
    expect(vm.selIds).toEqual([42])

    bulkUpdate.mockResolvedValueOnce({ results: [{ account_id: 42, success: true }, { account_id: 43, success: false }] })
    vm.setSelectedIds([42, 43])
    await vm.handleBulkToggleSchedulable(false)
    expect(showError).toHaveBeenCalledWith('admin.accounts.bulkSchedulablePartial:{"success":1,"failed":1}')
    expect(vm.selIds).toEqual([43])

    bulkUpdate.mockResolvedValueOnce({ success: 1, failed: 0 })
    vm.setSelectedIds([42])
    await vm.handleBulkToggleSchedulable(true)
    expect(showSuccess).toHaveBeenCalledWith('admin.accounts.bulkSchedulableEnabled:{"count":1}')
    expect(vm.selIds).toEqual([])

    bulkUpdate.mockResolvedValueOnce({ success_ids: [42], failed_ids: [43] })
    vm.setSelectedIds([42, 43])
    await vm.handleBulkToggleSchedulable(false)
    expect(showError).toHaveBeenLastCalledWith('admin.accounts.bulkSchedulablePartial:{"success":1,"failed":1}')
    expect(vm.selIds).toEqual([43])

    bulkUpdate.mockRejectedValueOnce(new Error('bulk failed'))
    await vm.handleBulkToggleSchedulable(true)
    expect(showError).toHaveBeenLastCalledWith('common.error')
    vm.updateSchedulableInList([], true)

    vm.setSelectedIds([42])
    vm.openBulkEditSelected()
    expect(vm.showBulkEdit).toBe(true)
    expect(vm.bulkEditTarget).toMatchObject({ mode: 'selected', accountIds: [42], selectedPlatforms: ['openai'], selectedTypes: ['oauth'] })
    listAccounts.mockClear()
    vm.handleBulkUpdated()
    await flushPromises()
    expect(vm.showBulkEdit).toBe(false)
    expect(vm.bulkEditTarget).toBeNull()
    expect(listAccounts).toHaveBeenCalled()

    vm.showImportData = true
    vm.handleDataImported()
    await flushPromises()
    expect(vm.showImportData).toBe(false)

    await vm.handleEdit(listRow)
    expect(vm.showEdit).toBe(true)
    vm.closeTestModal()
    vm.closeStatsModal()
    vm.closeReAuthModal()
    vm.closeUsageAlertPanel()

    vm.params.status = 'error'
    vm.accounts = [listRow, { ...listRow, id: 43, name: 'second' }]
    vm.pagination.total = 2
    vm.pagination.pages = 1
    vm.pagination.page = 1
    vm.pagination.page_size = 20
    vm.handleAccountUpdated({ ...listRow, status: 'error' })
    expect(vm.accounts).toHaveLength(2)
    vm.handleAccountUpdated({ ...listRow, status: 'active' })
    expect(vm.accounts).toHaveLength(1)
    expect(vm.pagination.total).toBe(1)
    expect(vm.hasPendingListSync).toBe(true)
    vm.pagination.page = 3
    vm.pagination.total = 2
    vm.pagination.pages = 1
    vm.syncPaginationAfterLocalRemoval()
    expect(vm.pagination.page).toBe(1)

    vm.setSelectedIds([42])
    vm.exportPassword = 'secret'
    vm.includeProxyOnExport = true
    vm.exportTotpCode = '123456'
    await vm.handleExportData()
    expect(exportData).toHaveBeenCalledWith({
      password: 'secret', totpCode: '123456', ids: [42], includeProxies: true,
    })
    expect(showWarning).toHaveBeenCalledWith('admin.accounts.dataExportedSkippedShadows:{"count":2}')
    expect(vm.showExportDataDialog).toBe(false)

    vm.setSelectedIds([])
    vm.exportPassword = 'secret'
    vm.exportTotpCode = '123456'
    exportData.mockResolvedValueOnce({ skipped_shadows: 0 })
    await vm.handleExportData()
    expect(exportData).toHaveBeenLastCalledWith({
      password: 'secret', totpCode: '123456', includeProxies: true,
      filters: expect.objectContaining({ status: 'error' }),
    })
    expect(showSuccess).toHaveBeenCalledWith('admin.accounts.dataExported')

    vm.exportPassword = ''
    exportData.mockClear()
    await vm.handleExportData()
    expect(exportData).not.toHaveBeenCalled()
    vm.exportPassword = 'secret'
    exportData.mockRejectedValueOnce({ response: { data: { message: 'export denied' } } })
    await vm.handleExportData()
    expect(showError).toHaveBeenLastCalledWith('export denied')

    getExportRequirements.mockRejectedValueOnce({ message: 'requirements down' })
    vm.showExportDataDialog = true
    await vm.openExportDataDialog()
    expect(showError).toHaveBeenLastCalledWith('requirements down')
    wrapper.unmount()
  })

  it('handles row actions: schedule, test, stats, reauth, privacy, proxy fallback, delete, schedulable, temp unschedule and refresh', async () => {
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as View

    await vm.handleSchedule(listRow)
    expect(vm.showSchedulePanel).toBe(true)
    expect(vm.scheduleModelOptions).toEqual([
      { value: 'claude-sonnet', label: 'Claude Sonnet' },
      { value: 'claude-id', label: 'claude-id' },
    ])
    vm.closeSchedulePanel()
    expect(vm.showSchedulePanel).toBe(false)
    expect(vm.scheduleModelOptions).toEqual([])

    await vm.handleTest(listRow)
    expect(vm.showTest).toBe(true)
    await vm.handleViewStats(listRow)
    expect(vm.showStats).toBe(true)
    await vm.handleReAuth(listRow)
    expect(vm.showReAuth).toBe(true)
    vm.handleUsageAlert(listRow)
    expect(vm.showUsageAlertPanel).toBe(true)

    vm.handleShowTempUnsched(listRow)
    expect(vm.showTempUnsched).toBe(true)
    vm.handleTempUnschedReset({ ...listRow, schedulable: false })
    expect(vm.showTempUnsched).toBe(false)

    expect(vm.privacyResultMessageKey({ platform: 'openai', extra: { privacy_mode: 'training_off' } })).toEqual({ type: 'success', key: 'admin.accounts.privacyTrainingOff' })
    expect(vm.privacyResultMessageKey({ platform: 'openai', extra: { privacy_mode: 'training_set_cf_blocked' } })).toEqual({ type: 'error', key: 'admin.accounts.privacyCfBlocked' })
    expect(vm.privacyResultMessageKey({ platform: 'openai', extra: {} })).toEqual({ type: 'error', key: 'admin.accounts.privacyFailed' })
    expect(vm.privacyResultMessageKey({ platform: 'antigravity', extra: { privacy_mode: 'privacy_set' } })).toEqual({ type: 'success', key: 'admin.accounts.privacyAntigravitySet' })
    expect(vm.privacyResultMessageKey({ platform: 'antigravity', extra: {} })).toEqual({ type: 'error', key: 'admin.accounts.privacyAntigravityFailed' })
    expect(vm.privacyResultMessageKey({ platform: 'other', extra: {} })).toEqual({ type: 'error', key: 'admin.accounts.privacyFailed' })

    setPrivacy.mockResolvedValueOnce({ ...listRow, extra: { privacy_mode: 'training_off' } })
    await vm.handleSetPrivacy(listRow)
    expect(showSuccess).toHaveBeenCalledWith('admin.accounts.privacyTrainingOff')
    setPrivacy.mockResolvedValueOnce({ ...listRow, extra: {} })
    await vm.handleSetPrivacy(listRow)
    expect(showError).toHaveBeenLastCalledWith('admin.accounts.privacyFailed')
    setPrivacy.mockRejectedValueOnce({ response: { data: { message: 'privacy denied' } } })
    await vm.handleSetPrivacy(listRow)
    expect(showError).toHaveBeenLastCalledWith('privacy denied')

    await vm.onRevertFallback(listRow)
    expect(showSuccess).toHaveBeenCalledWith('admin.accounts.revertProxySuccess')
    revertProxyFallback.mockRejectedValueOnce({ response: { data: { message: 'revert denied' } } })
    await vm.onRevertFallback(listRow)
    expect(showError).toHaveBeenLastCalledWith('revert denied')

    recoverState.mockResolvedValueOnce(listRow)
    await vm.handleRecoverState(listRow)
    expect(showSuccess).toHaveBeenCalledWith('admin.accounts.recoverStateSuccess')
    recoverState.mockRejectedValueOnce({})
    await vm.handleRecoverState(listRow)
    expect(showError).toHaveBeenLastCalledWith('admin.accounts.recoverStateFailed')

    resetAccountQuota.mockResolvedValueOnce(listRow)
    await vm.handleResetQuota(listRow)
    expect(showSuccess).toHaveBeenCalledWith('common.success')

    await vm.handleDuplicateAccount(listRow)
    expect(showSuccess).toHaveBeenCalledWith('admin.accounts.duplicateSuccess:{"name":"copy"}')
    expect(vm.duplicatingAccountIDs.has(42)).toBe(false)
    duplicateAccount.mockRejectedValueOnce({ message: 'duplicate failed' })
    await vm.handleDuplicateAccount(listRow)
    expect(showError).toHaveBeenLastCalledWith('duplicate failed')

    vm.handleDelete(listRow)
    expect(vm.showDeleteDialog).toBe(true)
    await vm.confirmDelete()
    expect(deleteAccount).toHaveBeenCalledWith(42)
    expect(vm.showDeleteDialog).toBe(false)
    deleteAccount.mockRejectedValueOnce(new Error('delete failed'))
    vm.handleDelete(listRow)
    await vm.confirmDelete()

    await vm.handleToggleSchedulable({ ...listRow, schedulable: true })
    expect(setSchedulable).toHaveBeenCalledWith(42, false)
    expect(vm.togglingSchedulable).toBeNull()
    setSchedulable.mockRejectedValueOnce(new Error('toggle failed'))
    await vm.handleToggleSchedulable({ ...listRow, schedulable: true })
    expect(showError).toHaveBeenLastCalledWith('admin.accounts.failedToToggleSchedulable')

    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now)
    refreshCredentials.mockResolvedValueOnce({ account: listRow, warning: true, message: 'rotated' })
    await vm.handleRefresh(listRow)
    expect(showWarning).toHaveBeenCalledWith('rotated')
    await vm.handleRefresh(listRow)
    expect(showWarning).toHaveBeenCalledWith('admin.accounts.refreshTokenFrequentWarning')
    refreshCredentials.mockRejectedValueOnce(new Error('refresh failed'))
    await vm.handleRefresh(listRow)

    listAccounts.mockClear()
    await vm.syncPendingListChanges()
    expect(listAccounts).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('handles visible selection, swipe context getters, bulk-edit metadata, filter matching, and tools dropdown styles', async () => {
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as View

    vm.toggleSelectAllVisible({ target: { checked: true } })
    expect(vm.selIds).toEqual([42])
    vm.toggleSelectAllVisible({ target: { checked: false } })
    expect(vm.selIds).toEqual([])

    const context = vm.swipeVirtualContext
    expect(context.getVirtualizer()).toBeNull()
    expect(context.getSortedData()).toEqual([expect.objectContaining({ id: 42 })])
    expect(context.getRowId({ id: 9 })).toBe(9)

    expect(vm.accountToolsDropdownStyle).toEqual({ top: 'auto', bottom: 'auto', left: '16px', width: '320px' })
    vm.accountToolsDropdownPosition.top = 24
    vm.accountToolsDropdownPosition.bottom = null
    expect(vm.accountToolsDropdownStyle.top).toBe('24px')
    expect(vm.accountToolsDropdownStyle.bottom).toBe('auto')
    vm.accountToolsDropdownPosition.top = null
    vm.accountToolsDropdownPosition.bottom = 12
    expect(vm.accountToolsDropdownStyle.top).toBe('auto')
    expect(vm.accountToolsDropdownStyle.bottom).toBe('12px')

    listAccounts.mockResolvedValueOnce({
      items: [
        { ...listRow, id: 1, platform: 'openai', type: 'oauth' },
        { ...listRow, id: 2, platform: 'anthropic', type: 'api_key' },
        { ...listRow, id: 3, platform: 'openai', type: 'oauth' },
      ],
      total: 3,
      page: 1,
      page_size: 100,
      pages: 1,
    })
    await vm.openBulkEditFiltered()
    expect(vm.showBulkEdit).toBe(true)
    expect(vm.bulkEditTarget).toEqual(expect.objectContaining({
      mode: 'filtered',
      previewCount: 3,
      selectedPlatforms: ['openai', 'anthropic'],
      selectedTypes: ['oauth', 'api_key'],
    }))

    vm.params.group = '7'
    vm.params.platform = 'openai'
    vm.params.type = 'oauth'
    vm.params.status = ''
    vm.params.privacy_mode = ''
    vm.params.search = 'compact'
    expect(vm.accountMatchesCurrentFilters({
      ...listRow,
      group_ids: undefined,
      groups: [{ id: 7, name: 'codex' }],
    })).toBe(true)
    expect(vm.accountMatchesCurrentFilters({ ...listRow, group_ids: undefined, groups: [{ id: 8 }] })).toBe(false)
    vm.params.group = 'ungrouped'
    expect(vm.accountMatchesCurrentFilters({ ...listRow, group_ids: undefined, groups: [] })).toBe(true)
    expect(vm.accountMatchesCurrentFilters({ ...listRow, group_ids: [7] })).toBe(false)
    vm.params.group = ''
    vm.params.privacy_mode = '__unset__'
    expect(vm.accountMatchesCurrentFilters({ ...listRow, extra: {} })).toBe(true)
    expect(vm.accountMatchesCurrentFilters({ ...listRow, extra: { privacy_mode: 'training_off' } })).toBe(false)
    vm.params.privacy_mode = 'training_off'
    expect(vm.accountMatchesCurrentFilters({ ...listRow, extra: { privacy_mode: 'training_off' } })).toBe(true)
    expect(vm.accountMatchesCurrentFilters({ ...listRow, extra: { privacy_mode: 'other' } })).toBe(false)
    wrapper.unmount()
  })

  it('tracks modern and legacy desktop viewport media-query listeners', async () => {
    const addEventListener = vi.fn()
    const removeEventListener = vi.fn()
    let changeListener: ((event: MediaQueryListEvent) => void) | null = null
    addEventListener.mockImplementation((_type: string, listener: (event: MediaQueryListEvent) => void) => {
      changeListener = listener
    })
    vi.spyOn(window, 'matchMedia').mockImplementation(() => ({
      matches: true,
      addEventListener,
      removeEventListener,
    }) as unknown as MediaQueryList)
    const modern = mountView()
    await flushPromises()
    expect(addEventListener).toHaveBeenCalled()
    expect((modern.vm as View).isDesktopViewport).toBe(true)
    changeListener?.({ matches: false } as MediaQueryListEvent)
    expect((modern.vm as View).isDesktopViewport).toBe(false)
    modern.unmount()
    expect(removeEventListener).toHaveBeenCalled()

    const addListener = vi.fn()
    const removeListener = vi.fn()
    vi.spyOn(window, 'matchMedia').mockImplementation(() => ({
      matches: false,
      addListener,
      removeListener,
    }) as unknown as MediaQueryList)
    const legacy = mountView()
    await flushPromises()
    expect(addListener).toHaveBeenCalled()
    expect((legacy.vm as View).isDesktopViewport).toBe(false)
    legacy.unmount()
    expect(removeListener).toHaveBeenCalled()
  })
})