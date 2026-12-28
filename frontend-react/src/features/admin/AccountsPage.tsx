import { advanceOnboarding } from '@/stores/onboarding'
import { AccountCapacityCell } from '@/components/account/AccountCapacityCell'
import { AccountGroupsCell } from '@/components/account/AccountGroupsCell'
import { AccountNameCell, AccountPlatformCell } from '@/components/account/AccountPlatformCell'
import { AccountPriorityCell } from '@/components/account/AccountPriorityCell'
import { AccountStatusIndicator } from '@/components/account/AccountStatusIndicator'
import { AccountTodayStatsCell } from '@/components/account/AccountTodayStatsCell'
import AccountUsageCell from '@/components/account/AccountUsageCell'
import { fetchAllAccountIds } from '@/utils/accountSelection'
import { buildAccountUsageRefreshKey, buildGrokUsageRefreshKey } from '@/utils/accountUsageRefresh'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { Icon } from '@/components/common/Icon'
import { AccountTableFilters } from '@/components/admin/account/AccountTableFilters'
import { TablePageLayout } from '@/components/layout/TablePageLayout'
import { AccountTableActions } from '@/components/admin/account/AccountTableActions'
import { AccountBulkActionsBar } from '@/components/admin/account/AccountBulkActionsBar'
import { AccountActionMenu } from '@/components/admin/account/AccountActionMenu'
import { DataTable as RecordDataTable } from '@/components/common/DataTable'
import { Pagination as RecordPagination } from '@/components/common/Pagination'
import { Toggle } from '@/components/common/Toggle'
import './accountsPage.css'
import { useTranslation } from 'react-i18next'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import accountsAPI from '@/api/admin/accounts'
import groupsAPI from '@/api/admin/groups'
import proxiesAPI from '@/api/admin/proxies'
import tlsFingerprintProfileAPI from '@/api/admin/tlsFingerprintProfile'
import type { Account, AccountPlatform, AccountType } from '@/types'
import { Dialog, ConfirmDialog } from '@/components/common/overlay'
import { Button, Checkbox, Input, Switch, Textarea } from '@/components/common/primitives'
import { formatDate, formatDateTime, formatRelativeTime } from '@/utils/format'
import { proxyExpiryBadgeClass, proxyExpiryLabelKey } from '@/utils/proxyExpiry'
import { ChoiceField, StringMapField } from './formControls'
import { adminQueryKey, downloadBlob, JsonBlock, useAdminListCache, useAdminMutation, useAdminQuery, usePageState } from './hooks'
import { useQueryClient } from '@tanstack/react-query'
import type { Column } from './AdminUI'
import { ProviderOAuthSetup } from './ProviderOAuthSetup'
import { ADMIN_PROVIDERS, assertCredentialOwner, assertSupportGeneration } from './safety'
import { supportRequestGeneration } from '@/utils/adminSupportContext'
import { usePolling } from '@/lib/usePolling'
import CodexImportDialog from './CodexImportDialog'
import ScheduledTestsPanel from './ScheduledTestsPanel'
import EditAccountModal from '@/components/account/EditAccountModal'
import CreateAccountModal from '@/components/account/CreateAccountModal'
import AccountTestModal from '@/components/admin/account/AccountTestModal'
import AccountStatsModal from '@/components/admin/account/AccountStatsModal'
import UsageAlertPanel from '@/components/admin/account/UsageAlertPanel'
import ReAuthAccountModal from '@/components/admin/account/ReAuthAccountModal'
import SyncFromCrsModal from '@/components/account/SyncFromCrsModal'
import AccountImportDataModal from '@/components/admin/account/ImportDataModal'
import ErrorPassthroughRulesModal from '@/components/admin/ErrorPassthroughRulesModal'
import TLSFingerprintProfilesModal from '@/components/admin/TLSFingerprintProfilesModal'
import BulkEditAccountModal from '@/components/account/BulkEditAccountModal'
import TempUnschedStatusModalV2 from '@/components/account/TempUnschedStatusModal'
import { useAccountUsageBatch } from './useAccountUsageBatch'
import { HelpTooltip } from '@/components/common/HelpTooltip'

interface AccountDraft {
  id?: number; name: string; platform: AccountPlatform; type: AccountType; credentials: Record<string, unknown>
  secretFields: Record<string, string>; extra: string; proxy_id: string; concurrency: number; priority: number
  rate_multiplier: number; group_ids: number[]; schedulable: boolean; status: 'active' | 'inactive'; notes: string; expectedOwner: string | null
  tlsEnabled: boolean; tlsProfileId: number | null
}
const isCodexTLSPlatform = (platform: AccountPlatform, type: AccountType) => platform === 'openai' && (type === 'oauth' || type === 'setup-token' || type === 'apikey')
const isTLSFingerprintEligible = (platform: AccountPlatform, type: AccountType) => (platform === 'anthropic' && (type === 'oauth' || type === 'setup-token')) || isCodexTLSPlatform(platform, type)
function withTLSFingerprintExtra(extra: Record<string, unknown>, draft: AccountDraft) {
  if (draft.tlsEnabled) {
    extra.enable_tls_fingerprint = true
    if (draft.tlsProfileId) extra.tls_fingerprint_profile_id = draft.tlsProfileId
    else delete extra.tls_fingerprint_profile_id
  } else if (isCodexTLSPlatform(draft.platform, draft.type)) {
    extra.enable_tls_fingerprint = false
    delete extra.tls_fingerprint_profile_id
  } else {
    delete extra.enable_tls_fingerprint
    delete extra.tls_fingerprint_profile_id
  }
  return extra
}
const providerOptions = [...ADMIN_PROVIDERS, 'deepseek', 'minimax', 'stepfun', 'opencode_go', 'ollama_cloud']
const ACCOUNT_SORTABLE = new Set(['id', 'name', 'status', 'schedulable', 'priority', 'rate_multiplier', 'last_used_at', 'created_at', 'expires_at'])
const zeroDailyStats = { requests: 0, tokens: 0, cost: 0, standard_cost: 0, user_cost: 0 }
const ACCOUNT_DEFAULT_HIDDEN = ['today_stats', 'proxy', 'notes', 'scheduler_score', 'rate_multiplier']

function loadAccountSort(): { key: string; order: 'asc' | 'desc' } {
  try {
    const saved = JSON.parse(localStorage.getItem('account-table-sort') || 'null') as { key?: string; order?: string } | null
    if (saved?.key && ACCOUNT_SORTABLE.has(saved.key)) return { key: saved.key, order: saved.order === 'desc' ? 'desc' : 'asc' }
  } catch { /* Invalid preferences use the Vue-compatible default. */ }
  return { key: 'name', order: 'asc' }
}

function loadAccountFilters(): { platform: string; status: string } {
  try {
    const saved = JSON.parse(localStorage.getItem('account-filter-values') || '{}') as { platform?: string; status?: string }
    return { platform: providerOptions.includes(saved.platform || '') ? saved.platform! : '', status: ['active', 'inactive', 'error', 'rate_limited', 'temp_unschedulable', 'unschedulable'].includes(saved.status || '') ? saved.status! : '' }
  } catch { return { platform: '', status: '' } }
}

function loadAccountHidden(): Set<string> {
  const hidden = new Set<string>()
  try {
    const saved = localStorage.getItem('account-hidden-columns')
    if (saved) {
      JSON.parse(saved).filter((key: unknown) => typeof key === 'string').forEach((key: string) => hidden.add(key))
      if (localStorage.getItem('account-hidden-columns-version') !== 'scheduler-score-hidden-by-default') hidden.add('scheduler_score')
    } else ACCOUNT_DEFAULT_HIDDEN.forEach(key => hidden.add(key))
  } catch { ACCOUNT_DEFAULT_HIDDEN.forEach(key => hidden.add(key)) }
  return hidden
}

function loadAutoRefresh(): { enabled: boolean; interval_seconds: number } {
  try {
    const saved = JSON.parse(localStorage.getItem('account-auto-refresh') || 'null') as { enabled?: boolean; interval_seconds?: number } | null
    return { enabled: saved?.enabled === true, interval_seconds: [5, 10, 15, 30].includes(Number(saved?.interval_seconds)) ? Number(saved?.interval_seconds) : 30 }
  } catch { return { enabled: false, interval_seconds: 30 } }
}

function CompactBadge({ account }: { account: Account }) {
  const { t } = useTranslation()
  if (account.platform !== 'openai' || (account.type !== 'oauth' && account.type !== 'apikey')) return null
  const extra = account.extra as Record<string, unknown> | undefined
  const mode = typeof extra?.openai_compact_mode === 'string' ? extra.openai_compact_mode : 'auto'
  let state: 'active' | 'blocked' | 'auto' = 'auto'
  if (mode === 'force_on') state = 'active'
  else if (mode === 'force_off') state = 'blocked'
  else if (typeof extra?.openai_compact_supported === 'boolean') state = extra.openai_compact_supported ? 'active' : 'blocked'
  const meta = state === 'active'
    ? { label: t('admin.accounts.openai.compactSupported'), className: 'text-emerald-600 dark:text-emerald-300', dotClass: 'bg-emerald-500 shadow-[0_0_0_2px_rgba(16,185,129,0.14)]' }
    : state === 'blocked'
      ? { label: t('admin.accounts.openai.compactUnsupported'), className: 'text-rose-600 dark:text-rose-300', dotClass: 'bg-rose-500 shadow-[0_0_0_2px_rgba(244,63,94,0.14)]' }
      : { label: t('admin.accounts.openai.compactAuto'), className: 'text-slate-500 dark:text-slate-400', dotClass: 'bg-slate-300 dark:bg-slate-500' }
  const checkedAt = typeof extra?.openai_compact_checked_at === 'string' ? extra.openai_compact_checked_at : ''
  const title = checkedAt ? `${meta.label} | ${t('admin.accounts.openai.compactLastChecked')}: ${formatDateTime(new Date(checkedAt))}` : meta.label
  return <div className={'inline-flex items-center gap-1.5 pl-0.5 text-[11px] font-medium leading-4 ' + meta.className} title={title}>
    <span className={'console-data-mark h-1.5 w-1.5 rounded-full ' + meta.dotClass} />
    <span>{meta.label}</span>
  </div>
}

function formatSchedulerScore(value: unknown): string {
  const num = Number(value)
  if (!Number.isFinite(num)) return '-'
  return num.toFixed(6).replace(/\.?0+$/, '')
}
function formatStickySchedulerScore(score: { sticky_score?: number; sticky_score_infinity?: boolean }): string {
  if (score.sticky_score_infinity) return '+∞'
  return formatSchedulerScore(score.sticky_score)
}
function shouldReplaceAutoRefreshRow(current: any, next: any) {
  return current.updated_at !== next.updated_at ||
    current.oauth_credential_owner !== next.oauth_credential_owner ||
    current.current_concurrency !== next.current_concurrency ||
    current.current_window_cost !== next.current_window_cost ||
    current.active_sessions !== next.active_sessions ||
    current.schedulable !== next.schedulable ||
    current.status !== next.status ||
    current.rate_limit_reset_at !== next.rate_limit_reset_at ||
    current.overload_until !== next.overload_until ||
    current.temp_unschedulable_until !== next.temp_unschedulable_until ||
    buildAccountUsageRefreshKey(current) !== buildAccountUsageRefreshKey(next) ||
    buildGrokUsageRefreshKey(current) !== buildGrokUsageRefreshKey(next)
}
function SchedulerScoreCell({ account }: { account: Account }) {
  const { t } = useTranslation()
  const groupRows = Array.isArray(account.scheduler_scores)
    ? account.scheduler_scores.filter(score => score.group_id != null)
    : []
  const rows = groupRows.length ? groupRows : account.scheduler_score ? [{ group_id: null, ...account.scheduler_score }] : []
  if (!rows.length) return <span className="text-sm surface-muted">-</span>
  return <div className="flex min-w-[7rem] flex-col gap-0.5 font-mono text-[11px] leading-4">
    {rows.map((score: any) => {
      const group = 'group_name' in score && score.group_name
        ? score.group_name
        : 'group_id' in score && score.group_id != null ? `#${score.group_id}` : t('admin.accounts.schedulerScore.ungrouped')
      return <div key={String(score.group_id)} className="flex items-center gap-1 whitespace-nowrap surface-muted"
        title={`${group} / ${formatSchedulerScore(score.base_score)} / ${formatStickySchedulerScore(score)}`}>
        <span className="max-w-[4.75rem] truncate surface-muted">{group}</span>
        <span className="text-gray-300 dark:text-gray-600">/</span>
        <span>{formatSchedulerScore(score.base_score)}</span>
        <span className="text-gray-300 dark:text-gray-600">/</span>
        <span className="text-primary-700 dark:text-primary-300">{formatStickySchedulerScore(score)}</span>
      </div>
    })}
  </div>
}

export default function AccountsPage() {
  const { t } = useTranslation()
  const pagination = usePageState()
  const [savedFilters] = useState(loadAccountFilters)
  const [appliedSearch, setAppliedSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [showAutoRefreshDropdown, setShowAutoRefreshDropdown] = useState(false)
  const [showAccountToolsDropdown, setShowAccountToolsDropdown] = useState(false)
  const [menu, setMenu] = useState<{ show: boolean; acc: Account | null; rect: DOMRect | null }>({ show: false, acc: null, rect: null })
  const autoRefreshRef = useRef<HTMLDivElement>(null)
  const toolsRef = useRef<HTMLDivElement>(null)
  const [platform, setPlatform] = useState(savedFilters.platform)
  const [privacy,setPrivacy] = useState('')
  const [group,setGroup] = useState('')
  const [type, setType] = useState('')
  const [status, setStatus] = useState(savedFilters.status)
  const [sort, setSort] = useState(loadAccountSort)
  const [hiddenColumns, setHiddenColumns] = useState(loadAccountHidden)
  const [autoRefresh, setAutoRefresh] = useState(loadAutoRefresh)
  const [selected, setSelected] = useState<number[]>([])
  const [selectedAllIds, setSelectedAllIds] = useState<number[] | null>(null)
  const allResultsSelected = !!selectedAllIds?.length && selectedAllIds.length === selected.length && selectedAllIds.every(id => selected.includes(id))
  const [draft, setDraft] = useState<AccountDraft | null>(null)
  const [editAcc, setEditAcc] = useState<Account | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [testingAcc, setTestingAcc] = useState<Account | null>(null)
  const [showTest, setShowTest] = useState(false)
  const [statsAcc, setStatsAcc] = useState<Account | null>(null)
  const [showStatsModal, setShowStatsModal] = useState(false)
  const [scheduleAcc, setScheduleAcc] = useState<Account | null>(null)
  const [showSchedule, setShowSchedule] = useState(false)
  const [scheduleModelOptions, setScheduleModelOptions] = useState<{ value: string; label: string }[]>([])
  const [usageAlertAcc, setUsageAlertAcc] = useState<Account | null>(null)
  const [showUsageAlert, setShowUsageAlert] = useState(false)
  const [syncCrsOpen, setSyncCrsOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [sparkShadowAcc, setSparkShadowAcc] = useState<Account | null>(null)
  const [showSparkShadow, setShowSparkShadow] = useState(false)
  const [formError, setFormError] = useState('')
  const [deleting, setDeleting] = useState<Account | null>(null)
  const [reauthorizing, setReauthorizing] = useState<Account | null>(null)
  const [exporting, setExporting] = useState(false)
  const [includeProxyOnExport, setIncludeProxyOnExport] = useState(true)
  const [exportStepUpRequired, setExportStepUpRequired] = useState(false)
  const [password, setPassword] = useState('')
  const [totp, setTotp] = useState('')
  const [importResult, setImportResult] = useState<unknown>(null)
  const [batchResult, setBatchResult] = useState<unknown>(null)
  const [paused, setPaused] = useState<Account | null>(null)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulkMode, setBulkMode] = useState<'selected' | 'filtered'>('selected')
  const [bulkTargetState, setBulkTargetState] = useState<{ mode: 'selected' | 'filtered'; filters?: Record<string, unknown>; previewCount?: number; selectedPlatforms: AccountPlatform[]; selectedTypes: AccountType[] } | null>(null)
  const [tlsOpen, setTlsOpen] = useState(false)
  const [errorRulesOpen, setErrorRulesOpen] = useState(false)
  const [codexImportOpen, setCodexImportOpen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const editorRequest = useRef(0)
  useEffect(() => () => { editorRequest.current += 1 }, [])
  useEffect(() => { if (!draft) editorRequest.current += 1 }, [draft])
  const filters = { search:appliedSearch, platform, type, status, group, privacy_mode:privacy, sort_by:sort.key, sort_order:sort.order }
  const queryKey = ['admin-accounts', pagination.page, pagination.pageSize, filters, hiddenColumns.has('scheduler_score')] as const
  const accounts = useAdminQuery(queryKey, signal => accountsAPI.list(pagination.page, pagination.pageSize, { ...filters, lite:'1', include_scheduler_score: hiddenColumns.has('scheduler_score') ? '0' : '1' }, { signal }))
  const queryClient = useQueryClient()
  const patchAccount = (updated: Pick<Account, 'id'> & Partial<Account>) => {
    queryClient.setQueryData(adminQueryKey(queryKey), (old: any) => old ? { ...old, items: (old.items || []).map((item: Account) => item.id === updated.id ? { ...item, ...updated } : item) } : old)
  }
  const bulkMutationPending = useRef(false)
  const autoRefreshEtag = useRef<string | null>(null)
  const autoRefreshFetching = useRef(false)
  const querySignature = JSON.stringify(queryKey)
  useEffect(() => { autoRefreshEtag.current = null }, [querySignature])
  const refreshAccountsIncrementally = async () => {
    if (autoRefreshFetching.current) return
    autoRefreshFetching.current = true
    try {
      const result = await accountsAPI.listWithEtag(pagination.page, pagination.pageSize, { ...filters, lite: '1', include_scheduler_score: hiddenColumns.has('scheduler_score') ? '0' : '1' }, { etag: autoRefreshEtag.current })
      if (result.etag) autoRefreshEtag.current = result.etag
      if (!result.notModified && result.data) {
        queryClient.setQueryData(adminQueryKey(queryKey), (old: any) => {
          const currentRows: Account[] = old?.items ?? []
          const currentByID = new Map(currentRows.map(item => [item.id, item]))
          const nextRows = result.data!.items ?? []
          const mergedRows = nextRows.map(nextRow => {
            const currentRow = currentByID.get(nextRow.id)
            return !currentRow || shouldReplaceAutoRefreshRow(currentRow, nextRow) ? nextRow : currentRow
          })
          return { ...(old ?? {}), ...result.data, items: mergedRows }
        })
      }
    } catch { /* Manual refresh and the next poll report availability. */ } finally {
      autoRefreshFetching.current = false
    }
  }
  usePolling(() => refreshAccountsIncrementally(), autoRefresh.interval_seconds * 1000, autoRefresh.enabled)
  useEffect(() => { try { localStorage.setItem('account-table-sort', JSON.stringify(sort)) } catch { /* Preferences are optional. */ } }, [sort])
  useEffect(() => { try { localStorage.setItem('account-filter-values', JSON.stringify({ platform, status })) } catch { /* Preferences are optional. */ } }, [platform, status])
  useEffect(() => { try { localStorage.setItem('account-hidden-columns', JSON.stringify([...hiddenColumns])); localStorage.setItem('account-hidden-columns-version', 'scheduler-score-hidden-by-default') } catch { /* Preferences are optional. */ } }, [hiddenColumns])
  useEffect(() => { try { localStorage.setItem('account-auto-refresh', JSON.stringify(autoRefresh)) } catch { /* Preferences are optional. */ } }, [autoRefresh])
  useEffect(() => {
    const timer = window.setTimeout(() => { setAppliedSearch(searchInput); pagination.setPage(1) }, 300)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput])
  useEffect(() => {
    if (!menu.show) return
    const onScroll = (event: Event) => {
      const target = event.target as Element | null
      if (target?.closest?.('.action-menu-content')) return
      setMenu({ show: false, acc: null, rect: null })
    }
    window.addEventListener('scroll', onScroll, true)
    return () => window.removeEventListener('scroll', onScroll, true)
  }, [menu.show])
  useEffect(() => {
    const outside = (event: MouseEvent) => {
      const target = event.target as Node
      if (autoRefreshRef.current && !autoRefreshRef.current.contains(target)) setShowAutoRefreshDropdown(false)
      if (toolsRef.current && !toolsRef.current.contains(target)) setShowAccountToolsDropdown(false)
    }
    document.addEventListener('click', outside)
    return () => document.removeEventListener('click', outside)
  }, [])

  const groups = useAdminQuery(['admin-account-groups'], groupsAPI.getAllIncludingInactive)
  const proxies = useAdminQuery(['admin-account-proxies'], proxiesAPI.getAll)
  const tlsProfiles = useAdminQuery(['admin-account-tls-profiles'], tlsFingerprintProfileAPI.list, !!draft)
  const profiles = Array.isArray(tlsProfiles.data) ? tlsProfiles.data : []
  const profileLoadFailed = tlsProfiles.isError || (tlsProfiles.isSuccess && !Array.isArray(tlsProfiles.data))
  const { refresh } = useAdminListCache(queryKey)
  const save = useAdminMutation({ mutate: async (value: AccountDraft) => {
    const generation = supportRequestGeneration()
    const credentials = { ...value.credentials }
    for (const [key, secret] of Object.entries(value.secretFields)) if (secret.trim()) credentials[key] = secret.trim()
    if (value.type === 'service_account' && value.secretFields.service_account_json?.trim()) credentials.service_account_json = JSON.parse(value.secretFields.service_account_json)
    const extra = withTLSFingerprintExtra(JSON.parse(value.extra) as Record<string, unknown>, value)
    if (value.id) {
      const current = await accountsAPI.getById(value.id)
      assertSupportGeneration(generation)
      assertCredentialOwner(value.expectedOwner, current, value.type)
      return accountsAPI.update(value.id, { name: value.name, notes: value.notes || null, type: value.type, ...(Object.keys(credentials).length ? { credentials } : {}), extra, proxy_id: value.proxy_id ? Number(value.proxy_id) : null, concurrency: value.concurrency, priority: value.priority, rate_multiplier: value.rate_multiplier, group_ids: value.group_ids, schedulable: value.schedulable, status: value.status })
    }
    return accountsAPI.create({ name: value.name, platform: value.platform, type: value.type, credentials, extra, proxy_id: value.proxy_id ? Number(value.proxy_id) : null, concurrency: value.concurrency, priority: value.priority, rate_multiplier: value.rate_multiplier, group_ids: value.group_ids, notes: value.notes || undefined })
  }, successMessage: t('adminConsole.accountSaved', { defaultValue: 'Account saved' }), onSuccess: () => { advanceOnboarding('[data-tour="account-form-submit"]'); setDraft(null); void refresh() } })
  const remove = useAdminMutation({ mutate: (account: Account) => accountsAPI.delete(account.id), successMessage: t('adminConsole.accountDeleted', { defaultValue: 'Account deleted' }), onSuccess: () => { setDeleting(null); void refresh() } })
  const duplicate = useAdminMutation({ mutate: (account: Account) => accountsAPI.duplicate(account.id), successMessage: t('adminConsole.accountDuplicated', { defaultValue: 'Account duplicated' }), onSuccess: () => void refresh() })
  const recoverState = useAdminMutation({ mutate: (account: Account) => accountsAPI.recoverState(account.id), successMessage: t('admin.accounts.recoverStateSuccess'), onSuccess: () => void refresh() })
  const resetQuotaMutation = useAdminMutation({ mutate: (account: Account) => accountsAPI.resetAccountQuota(account.id), successMessage: t('common.success'), onSuccess: () => void refresh() })
  const setPrivacyMutation = useAdminMutation({ mutate: (account: Account) => accountsAPI.setPrivacy(account.id), onSuccess: (updated: Account) => { const mode = typeof updated.extra?.privacy_mode === 'string' ? updated.extra.privacy_mode : ''; if (updated.platform === 'openai' && mode === 'training_off') useAppStore.getState().showSuccess(t('admin.accounts.privacyTrainingOff')); else if (updated.platform === 'antigravity' && mode === 'privacy_set') useAppStore.getState().showSuccess(t('admin.accounts.privacyAntigravitySet')); else useAppStore.getState().showError(t('admin.accounts.privacyFailed')); void refresh() }, onError: (err: any) => { useAppStore.getState().showError(err?.message || t('admin.accounts.privacyFailed')) } })
  const createSparkShadowMutation = useAdminMutation({ mutate: (account: Account) => accountsAPI.createSparkShadow(account.id, { name: `${account.name} (Spark)` }), successMessage: t('admin.accounts.createSparkShadowSuccess'), onSuccess: () => { setShowSparkShadow(false); setSparkShadowAcc(null); void refresh() } })
  const refreshCredentials = useAdminMutation({ mutate: (account: Account) => accountsAPI.refreshCredentials(account.id), successMessage: t('adminConsole.credentialsRefreshed', { defaultValue: 'Credentials refreshed' }), onSuccess: result => {
    if (result && 'warning' in result && result.warning) useAppStore.getState().showWarning(result.message)
    if (result?.account) {
      patchAccount(result.account)
    } else void refresh()
  } })
  const schedulable = useAdminMutation({ mutate: (account: Account) => accountsAPI.setSchedulable(account.id, !account.schedulable), successMessage: t('adminConsole.schedulingUpdated', { defaultValue: 'Scheduling updated' }), onSuccess: () => void refresh() })
  const batchDelete = useAdminMutation({ mutate: (ids: number[]) => accountsAPI.batchDelete(ids), onSuccess: result => { setBatchResult(result); setSelected([]); void refresh() } })
  const batchClear = useAdminMutation({ mutate: (ids: number[]) => accountsAPI.batchClearError(ids), onSuccess: result => { setBatchResult(result); setSelected([]); void refresh() } })
  const batchRefresh = useAdminMutation({ mutate: (ids: number[]) => accountsAPI.batchRefresh(ids), onSuccess: (result: any, accountIds: number[]) => {
    setBatchResult(result)
    void refresh()
    if (result.failed > 0) {
      useAppStore.getState().showToast('error', t('admin.accounts.bulkActions.partialSuccess', { success: result.success, failed: result.failed }))
      const failedIds: number[] = Array.isArray(result.errors) ? result.errors.map((error: any) => error.account_id).filter((id: unknown) => typeof id === 'number') : []
      setSelected(failedIds.length ? failedIds : accountIds)
    } else {
      useAppStore.getState().showToast('success', t('admin.accounts.bulkActions.refreshTokenSuccess', { count: result.success }))
      setSelected([]); setSelectedAllIds(null)
    }
  } })
  const runBulkMutation = async (action: () => Promise<unknown>) => {
    if (bulkMutationPending.current) return
    bulkMutationPending.current = true
    try { await action() } catch { /* mutation hook reports failures */ } finally { bulkMutationPending.current = false }
  }
  const importData = useAdminMutation({ mutate: (data: unknown) => accountsAPI.importData({ data: data as Parameters<typeof accountsAPI.importData>[0]['data'] }), successMessage: t('adminConsole.accountImportCompleted', { defaultValue: 'Account import completed' }), onSuccess: setImportResult })
  const exportData = useAdminMutation({ mutate: (input: { password: string; totp: string }) => accountsAPI.exportData({ password: input.password, totpCode: input.totp || undefined, ...(selected.length ? { ids: selected } : { filters: { search: appliedSearch || undefined, platform: platform || undefined, type: type || undefined, status: status || undefined, sort_by: sort.key, sort_order: sort.order } }), includeProxies: includeProxyOnExport }), successMessage: t('adminConsole.exportDownloaded', { defaultValue: 'Export downloaded' }), onSuccess: payload => { downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), `accounts-export-${Date.now()}.json`); setExporting(false); setPassword(''); setTotp('') } })
  const openExportDialog = async () => {
    try {
      const requirements = await accountsAPI.getExportRequirements()
      setIncludeProxyOnExport(true)
      setPassword('')
      setTotp('')
      setExportStepUpRequired(requirements.step_up_required === true)
      setExporting(true)
    } catch (err) {
      useAppStore.getState().showError(err instanceof Error ? err.message : t('admin.accounts.dataExportFailed'))
    }
  }
  const loadAccountDetails = async (account: Account): Promise<Account | null> => {
    try {
      return await accountsAPI.getById(account.id)
    } catch (err) {
      useAppStore.getState().showError(err instanceof Error ? err.message : t('common.error'))
      return null
    }
  }
  const handleTest = async (account: Account) => {
    const full = await loadAccountDetails(account)
    if (!full) return
    setTestingAcc(full)
    setShowTest(true)
  }
  const handleViewStats = async (account: Account) => {
    const full = await loadAccountDetails(account)
    if (!full) return
    setStatsAcc(full)
    setShowStatsModal(true)
  }
  const handleSchedule = async (account: Account) => {
    setScheduleAcc(account)
    setScheduleModelOptions([])
    setShowSchedule(true)
    try {
      const models = await accountsAPI.getAvailableModels(account.id)
      setScheduleModelOptions(models.map(model => ({ value: model.id, label: model.display_name || model.id })))
    } catch { setScheduleModelOptions([]) }
  }
  const handleReAuth = async (account: Account) => {
    const full = await loadAccountDetails(account)
    if (!full) return
    setReauthorizing(full)
  }
  const handleUsageAlert = (account: Account) => {
    setUsageAlertAcc(account)
    setShowUsageAlert(true)
  }
  const openEditAccount = async (account: Account) => {
    const generation = supportRequestGeneration()
    const request = ++editorRequest.current
    try {
      const full = await accountsAPI.getById(account.id)
      assertSupportGeneration(generation)
      if (request !== editorRequest.current) return
      setEditAcc(full)
    } catch (err) {
      useAppStore.getState().showError(err instanceof Error ? err.message : 'Could not load account')
    }
  }
  const updateDraft = (patch: Partial<AccountDraft>) => setDraft(current => current ? { ...current, ...patch } : current)
  const changePlatform = (platform: AccountPlatform) => updateDraft({ platform, tlsEnabled: isCodexTLSPlatform(platform, draft?.type ?? 'oauth'), tlsProfileId: null })
  const changeType = (type: AccountType) => updateDraft({ type, tlsEnabled: isCodexTLSPlatform(draft?.platform ?? 'anthropic', type), tlsProfileId: null })
  const updateSecret = (key: string, value: string) => setDraft(current => current ? { ...current, secretFields: { ...current.secretFields, [key]: value } } : current)
  const submit = () => {
    if (!draft) return
    try {
      if (!draft.name.trim()) throw new Error('Name is required')
      if (!draft.id && draft.type !== 'oauth' && draft.type !== 'setup-token' && !Object.keys(draft.credentials).length && !Object.values(draft.secretFields).some(value => value.trim())) throw new Error('Credentials must be provided')
      JSON.parse(draft.extra)
      setFormError('')
      save.mutate(draft)
    } catch (err) { setFormError(err instanceof Error ? err.message : 'Invalid account form') }
  }
  const oauthCredentials = (result: { credentials: Record<string, unknown>; extra?: Record<string, unknown>; type: 'oauth' | 'setup-token' }) => {
    if (!draft) return
    let extra: Record<string, unknown> = {}
    try { extra = JSON.parse(draft.extra) } catch { setFormError('Extra JSON is invalid'); return }
    save.mutate({ ...draft, type: result.type, credentials: result.credentials, extra: JSON.stringify({ ...extra, ...(result.extra ?? {}) }, null, 2) })
  }
  const toggleSort = (key: string) => { pagination.setPage(1); setSort(current => ({ key, order: current.key === key && current.order === 'asc' ? 'desc' : 'asc' })) }
  const toggleColumn = (key: string) => setHiddenColumns(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next })
  const rows = accounts.data?.items ?? []
  const usage = useAccountUsageBatch(rows, t('common.error'))
  const ids = rows.map(row => row.id)
  const showStats = !hiddenColumns.has('today_stats') || !hiddenColumns.has('usage')
  const stats = useAdminQuery(['admin-account-today', ids, accounts.dataUpdatedAt], () => accountsAPI.getBatchTodayStats(ids), showStats && !!ids.length)
  const dailyStats = (id: number) => stats.isSuccess ? stats.data.stats?.[id] ?? zeroDailyStats : undefined
  const simple = useAuthStore.getState().isSimpleMode
  const catalog = Array.isArray(groups.data) ? groups.data : []
  const proxyList = Array.isArray(proxies.data) ? proxies.data : []
  const groupById = new Map(catalog.map(group => [group.id,group]))
  const labels: Record<string,string> = {
    id:t('admin.accounts.columns.id'), platform_type:t('admin.accounts.columns.platformType'), capacity:t('admin.accounts.columns.capacity'),
    status:t('admin.accounts.columns.status'), schedulable:t('admin.accounts.columns.schedulable'), today_stats:t('admin.accounts.columns.todayStats'),
    ...(!simple && { groups:t('admin.accounts.columns.groups') }), usage:t('admin.accounts.columns.usageWindows'), proxy:t('admin.accounts.columns.proxy'),
    priority:t('admin.accounts.columns.priority'), scheduler_score:t('admin.accounts.columns.schedulerScore'),
    rate_multiplier:t('admin.accounts.columns.billingRateMultiplier', {defaultValue:'Rate multiplier'}),
    last_used_at:t('admin.accounts.columns.lastUsed'), created_at:t('admin.accounts.columns.createdAt'), expires_at:t('admin.accounts.columns.expiresAt'),
    notes:t('admin.accounts.columns.notes', {defaultValue:'Notes'}),
  }
  const heading = (key:string) => {
    const label = key === 'name' ? t('admin.accounts.columns.name') : labels[key]
    return <span className="inline-flex cursor-pointer items-center gap-1" onClick={() => toggleSort(key)}>
      <span>{label}</span>
      <span className="inline-flex h-5 w-4 flex-col items-center justify-center" aria-hidden="true">
        <svg className={'h-2.5 w-2.5 ' + (sort.key === key && sort.order === 'asc' ? 'text-primary-600 dark:text-primary-400' : 'text-gray-300 dark:text-dark-500')} fill="currentColor" viewBox="0 0 10 10"><path d="M5 2L1.5 6.5h7L5 2z" /></svg>
        <svg className={'-mt-0.5 h-2.5 w-2.5 ' + (sort.key === key && sort.order === 'desc' ? 'text-primary-600 dark:text-primary-400' : 'text-gray-300 dark:text-dark-500')} fill="currentColor" viewBox="0 0 10 10"><path d="M5 8L1.5 3.5h7L5 8z" /></svg>
      </span>
    </span>
  }
  const columns: Column<Account>[] = [
    { key: 'select', header: <input type="checkbox" className="block h-4 w-4 cursor-pointer rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500" checked={rows.length > 0 && rows.every(row => selected.includes(row.id))} onChange={event => setSelected(event.target.checked ? [...new Set([...selected, ...rows.map(row => row.id)])] : selected.filter(id => !rows.some(row => row.id === id)))} />, render: row => <input type="checkbox" checked={selected.includes(row.id)} onChange={event => setSelected(event.target.checked ? [...selected, row.id] : selected.filter(id => id !== row.id))} className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500" /> },
    { key:'name', header:heading('name'), render:row => <AccountNameCell account={row} /> },
    { key:'id', header:heading('id'), render:row => <span className="font-mono text-xs surface-muted">#{row.id}</span> },
    { key:'platform_type', header:labels.platform_type, render:row => <div className="flex min-w-0 flex-col gap-1">
      <AccountPlatformCell account={row} /><CompactBadge account={row} />
    </div> },
    { key:'capacity', header:labels.capacity, render:row => <AccountCapacityCell account={row} /> },
    { key:'status', header:heading('status'), render:row => <AccountStatusIndicator account={row} onShowTempUnsched={setPaused} /> },
    { key:'schedulable', header:heading('schedulable'), render:row => <Toggle modelValue={!!row.schedulable} disabled={schedulable.readOnly || schedulable.isPending} title={row.schedulable ? t('admin.accounts.schedulableEnabled') : t('admin.accounts.schedulableDisabled')} onChange={() => schedulable.mutate(row)} /> },
    { key:'today_stats', header:labels.today_stats, render:row => <AccountTodayStatsCell stats={dailyStats(row.id)}
      loading={stats.isLoading} error={stats.isError ? t('common.error', { defaultValue: 'Failed' }) : null} /> },
    { key:'groups', header:labels.groups, render:row => <AccountGroupsCell groups={row.groups ?? (row.group_ids ?? []).flatMap(id => {
      const group = groupById.get(id)
      return group ? [group] : []
    })} maxDisplay={4} /> },
    { key:'usage', mobileLabel:labels.usage, header:<div className="flex items-center">
      {labels.usage}<HelpTooltip content={t('admin.accounts.usageWindowsHint')} widthClass="w-72" />
    </div>, render:row => save.readOnly ? '-' : <AccountUsageCell account={row} todayStats={dailyStats(row.id)}
      todayStatsLoading={stats.isLoading} {...usage.props(row)} onAccountUpdated={patchAccount}
      onAccountError={({ id, message }) => patchAccount({ id, status: 'error', schedulable: false, error_message: message })} /> },
    { key:'proxy', header:labels.proxy, render:row => {
      const proxy = row.proxy ?? proxyList.find(item => item.id === row.proxy_id)
      return <div className="flex flex-col gap-1">
        {proxy ? <div className="flex items-center gap-2">
          <span className="text-sm surface-muted">{proxy.name}</span>
          {proxy.country_code && <span className="text-xs surface-muted">({proxy.country_code})</span>}
        </div> : <span className="text-sm surface-muted">-</span>}
        {proxy?.expires_at && <div className="flex items-center gap-2 text-xs">
          <span className="surface-muted">{formatDateTime(proxy.expires_at)}</span>
          <span className={proxyExpiryBadgeClass(proxy.expires_at, proxy.status)}>{(() => {
            const label = proxyExpiryLabelKey(proxy.expires_at, proxy.status)
            return label.params ? t(label.key, label.params) : t(label.key)
          })()}</span>
        </div>}
      </div>
    } },
    { key:'priority', header:heading('priority'), render:row => save.readOnly ? row.priority :
      <AccountPriorityCell account={row} onUpdated={() => void refresh()} onError={message => useAppStore.getState().showToast('error', message)} /> },
    { key:'scheduler_score', header:labels.scheduler_score, render:row => <SchedulerScoreCell account={row} /> },
    { key:'rate_multiplier', header:heading('rate_multiplier'), render:row => row.rate_multiplier ?? 1 },
    { key:'last_used_at', header:heading('last_used_at'), render:row => row.last_used_at ? formatRelativeTime(row.last_used_at) : t('common.time.never') },
    { key:'created_at', header:heading('created_at'), render:row => formatDateTime(row.created_at) },
    { key:'expires_at', header:heading('expires_at'), render:row => {
      const expiresAt = typeof row.expires_at === 'number' && Number.isFinite(row.expires_at) ? row.expires_at : null
      const expired = !!expiresAt && expiresAt * 1000 <= Date.now()
      const autoPauseOnExpired = !!row.auto_pause_on_expired && !!expiresAt
      return <div className="flex flex-col items-start gap-1">
        <span className="text-sm surface-muted">{expiresAt ? formatDate(new Date(expiresAt * 1000)) : '-'}</span>
        {(expired || autoPauseOnExpired) && <div className="flex items-center gap-1">
          {expired && <span className="inline-flex items-center rounded-md bg-amber-100/[0.15] px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">{t('admin.accounts.expired')}</span>}
          {autoPauseOnExpired && <span className="inline-flex items-center rounded-md bg-emerald-100/[0.15] px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">{t('admin.accounts.autoPauseOnExpired')}</span>}
        </div>}
      </div>
    } },
    { key:'notes', header:labels.notes, render:row => row.notes || '-' },
    { key:'actions', header:t('admin.accounts.columns.actions'), render:row => <div className="table-actions">
      <button onClick={() => void openEditAccount(row)} className="table-action">
        <Icon name="edit" size="sm" /><span className="text-xs">{t('common.edit')}</span>
      </button>
      <button onClick={() => setDeleting(row)} className="table-action table-action-danger">
        <Icon name="trash" size="sm" /><span className="text-xs">{t('common.delete')}</span>
      </button>
      <button onClick={event => setMenu({ show: true, acc: row, rect: event.currentTarget.getBoundingClientRect() })} className="table-action table-action-neutral">
        <Icon name="more" size="sm" /><span className="text-xs">{t('common.more')}</span>
      </button>
    </div> },
  ]
  const visibleColumns = columns.filter(col => ['select','name','actions'].includes(col.key) || (col.key in labels && !hiddenColumns.has(col.key)))
  const oauthCreate = !!draft && !draft.id && (draft.type === 'oauth' || draft.type === 'setup-token')
  const openBulkEditSelected = () => {
    const chosen = rows.filter(row => selected.includes(row.id))
    setBulkTargetState({ mode: 'selected', selectedPlatforms: Array.from(new Set(chosen.map(row => row.platform))), selectedTypes: Array.from(new Set(chosen.map(row => row.type))) })
    setBulkMode('selected')
    setBulkOpen(true)
  }
  const openBulkEditFiltered = async () => {
    const snapshot = { search: appliedSearch || undefined, platform: platform || undefined, type: type || undefined, status: status || undefined, group: group || undefined, privacy_mode: privacy || undefined, sort_by: sort.key, sort_order: sort.order }
    try {
      const preview = await accountsAPI.list(1, 100, { ...snapshot, lite: '1' })
      const items = preview.items ?? []
      setBulkTargetState({ mode: 'filtered', filters: snapshot, previewCount: preview.total, selectedPlatforms: Array.from(new Set(items.map(row => row.platform))), selectedTypes: Array.from(new Set(items.map(row => row.type))) })
    } catch {
      setBulkTargetState({ mode: 'filtered', filters: snapshot, previewCount: accounts.data?.total ?? 0, selectedPlatforms: platform ? [platform as AccountPlatform] : [], selectedTypes: type ? [type as AccountType] : [] })
    }
    setBulkMode('filtered')
    setBulkOpen(true)
  }
  const [selecting, setSelecting] = useState(false)
  const selectionVersion = useRef(0)
  useEffect(() => {
    selectionVersion.current++
    setSelecting(false)
    setSelected([])
    setSelectedAllIds(null)
  }, [appliedSearch,platform,type,status,group,privacy,sort,pagination.page,pagination.pageSize])
  const selectAll = async () => {
    if (selecting || !(accounts.data?.total ?? 0)) return
    const version = ++selectionVersion.current
    const generation = supportRequestGeneration()
    setSelecting(true)
    try {
      const all = await fetchAllAccountIds((page,size,request) => accountsAPI.list(page,size,request), filters)
      if (version === selectionVersion.current && generation === supportRequestGeneration()) {
        setSelected(all)
        setSelectedAllIds(all)
      }
    } catch {
      if (version === selectionVersion.current) useAppStore.getState().showToast('error',t('admin.accounts.bulkActions.selectAllFailed'))
    } finally { if (version === selectionVersion.current) setSelecting(false) }
  }
  const visibleRecordColumns = visibleColumns.map(column => ({
    key: column.key,
    label: column.header as unknown as ReactNode,
    mobileLabel: column.key === 'select' ? '' : column.key === 'name' ? t('admin.accounts.columns.name') : column.mobileLabel ?? labels[column.key] ?? '',
    render: (row: Account) => column.render(row),
  }))
  const activeGroups = catalog.filter(item => item.status === 'active')
  const intervalLabel = (sec: number) => sec === 5 ? t('admin.accounts.refreshInterval5s') : sec === 10 ? t('admin.accounts.refreshInterval10s') : sec === 15 ? t('admin.accounts.refreshInterval15s') : sec === 30 ? t('admin.accounts.refreshInterval30s') : `${sec}s`
  const refreshAll = () => { usage.refresh(); void accounts.refetch() }
  return <><TablePageLayout filters={<>
    <div className="filter-bar">
        <AccountTableFilters
          searchQuery={searchInput}
          filters={{ platform, type, status, privacy_mode: privacy, group }}
          groups={activeGroups}
          onSearchQueryChange={value => setSearchInput(value)}
          onFiltersChange={patch => {
            if ('platform' in patch) setPlatform(patch.platform ?? '')
            if ('type' in patch) setType(patch.type ?? '')
            if ('status' in patch) setStatus(patch.status ?? '')
            if ('privacy_mode' in patch) setPrivacy(patch.privacy_mode ?? '')
            if ('group' in patch) setGroup(patch.group ?? '')
          }}
          onChange={() => pagination.setPage(1)}
        />
        <AccountTableActions loading={accounts.isFetching} onRefresh={refreshAll} onCreate={() => setCreateOpen(true)}
          after={<>
            <div ref={autoRefreshRef} className="relative">
              <button onClick={() => { setShowAutoRefreshDropdown(value => !value); setShowAccountToolsDropdown(false) }} className="btn btn-secondary px-2 md:px-3" title={t('admin.accounts.autoRefresh')}>
                <Icon name="refresh" size="sm" className={autoRefresh.enabled ? 'animate-spin' : ''} />
                <span className="hidden md:inline">{autoRefresh.enabled ? t('admin.accounts.autoRefreshCountdown', { seconds: autoRefresh.interval_seconds }) : t('admin.accounts.autoRefresh')}</span>
              </button>
              {showAutoRefreshDropdown && <div className="absolute right-0 z-50 mt-2 w-56 origin-top-right rounded-lg border border-[var(--surface-edge)] shadow-lg surface-panel">
                <div className="p-2">
                  <button onClick={() => setAutoRefresh(current => ({ ...current, enabled: !current.enabled }))} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm hover:surface-hover surface-control surface-muted">
                    <span>{t('admin.accounts.enableAutoRefresh')}</span>
                    {autoRefresh.enabled && <Icon name="check" size="sm" className="text-primary-500" />}
                  </button>
                  <div className="my-1 border-t border-[var(--surface-edge)]" />
                  {[5, 10, 15, 30].map(sec => <button key={sec} onClick={() => setAutoRefresh(current => ({ ...current, interval_seconds: sec }))} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm hover:surface-hover surface-control surface-muted">
                    <span>{intervalLabel(sec)}</span>
                    {autoRefresh.interval_seconds === sec && <Icon name="check" size="sm" className="text-primary-500" />}
                  </button>)}
                </div>
              </div>}
            </div>
            <div ref={toolsRef} className="relative">
              <button onClick={() => setShowAccountToolsDropdown(value => !value)} className="btn btn-secondary px-2 md:px-3" title={t('admin.accounts.moreActions')} aria-expanded={showAccountToolsDropdown}>
                <Icon name="more" size="sm" className="md:mr-1.5" />
                <span className="hidden md:inline">{t('admin.accounts.moreActions')}</span>
                <Icon name="chevronDown" size="xs" className="ml-1 hidden md:inline" />
              </button>
              {showAccountToolsDropdown && <div className="absolute right-0 z-50 mt-2 w-[320px] origin-top-right overflow-hidden rounded-lg border border-[var(--surface-edge)] shadow-xl surface-panel" onClick={event => event.stopPropagation()}>
                <div className="overflow-y-auto p-2" style={{ maxHeight: 'calc(100vh - 270px)' }}>
                  <div className="px-2 py-2"><div className="text-xs font-semibold uppercase tracking-wide surface-muted">{t('admin.accounts.dataActions')}</div></div>
                  <button className="account-tools-menu-item surface-control" onClick={() => { setShowAccountToolsDropdown(false); setSyncCrsOpen(true) }}>
                    <span className="account-tools-menu-icon bg-blue-50/[0.15] text-blue-600 dark:bg-blue-900/30 dark:text-blue-300"><Icon name="sync" size="sm" /></span>
                    <span className="flex-1 text-left">{t('admin.accounts.syncFromCrs')}</span>
                  </button>
                  <button className="account-tools-menu-item surface-control" onClick={() => { setShowAccountToolsDropdown(false); setImportOpen(true) }}>
                    <span className="account-tools-menu-icon bg-emerald-50/[0.15] text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300"><Icon name="upload" size="sm" /></span>
                    <span className="flex-1 text-left">{t('admin.accounts.dataImport')}</span>
                  </button>
                  <button className="account-tools-menu-item surface-control" onClick={() => { setShowAccountToolsDropdown(false); void openExportDialog() }}>
                    <span className="account-tools-menu-icon bg-violet-50/[0.15] text-violet-600 dark:bg-violet-900/30 dark:text-violet-300"><Icon name="download" size="sm" /></span>
                    <span className="flex-1 text-left">{selected.length ? t('admin.accounts.dataExportSelected') : t('admin.accounts.dataExport')}</span>
                    {selected.length > 0 && <span className="rounded-md bg-primary-100/[0.15] px-2 py-0.5 text-xs font-medium text-primary-700 dark:bg-primary-900/40 dark:text-primary-300">{t('admin.accounts.selectedCount', { count: selected.length })}</span>}
                  </button>
                  <div className="my-2 border-t border-[var(--surface-edge)]" />
                  <div className="px-2 py-2"><div className="text-xs font-semibold uppercase tracking-wide surface-muted">{t('admin.accounts.toolActions')}</div></div>
                  <button className="account-tools-menu-item surface-control" onClick={() => { setShowAccountToolsDropdown(false); setErrorRulesOpen(true) }}>
                    <span className="account-tools-menu-icon bg-amber-50/[0.15] text-amber-600 dark:bg-amber-900/30 dark:text-amber-300"><Icon name="shield" size="sm" /></span>
                    <span className="flex-1 text-left">{t('admin.errorPassthrough.title')}</span>
                  </button>
                  <button className="account-tools-menu-item surface-control" onClick={() => { setShowAccountToolsDropdown(false); setTlsOpen(true) }}>
                    <span className="account-tools-menu-icon surface-inset text-slate-600 dark:text-slate-200"><Icon name="lock" size="sm" /></span>
                    <span className="flex-1 text-left">{t('admin.tlsFingerprintProfiles.title')}</span>
                  </button>
                  <div className="my-2 border-t border-[var(--surface-edge)]" />
                  <div className="px-2 py-2">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-semibold uppercase tracking-wide surface-muted">{t('admin.accounts.viewColumns')}</span>
                      <Icon name="grid" size="sm" className="text-gray-400" />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-1">
                    {Object.entries(labels).map(([key, label]) => <button key={key} onClick={() => toggleColumn(key)} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm transition-colors hover:surface-hover surface-control surface-muted">
                      <span className="truncate">{label}</span>
                      {!hiddenColumns.has(key) && <Icon name="check" size="sm" className="text-primary-500" />}
                    </button>)}
                  </div>
                </div>
              </div>}
            </div>
          </>}
        />
      </div>
      <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={async event => { const file = event.target.files?.[0]; event.target.value = ''; if (!file) return; try { const data = JSON.parse(await file.text()); setImportResult(await importData.mutateAsync(data)) } catch (err) { setImportResult({ error: err instanceof Error ? err.message : 'Import failed' }) } }} />
    </>}
    bulkActions={<>
      <AccountBulkActionsBar selectedIds={selected} totalResults={accounts.data?.total ?? 0} selectingAll={selecting} allResultsSelected={allResultsSelected}
        onDelete={() => void runBulkMutation(() => batchDelete.mutateAsync(selected))}
        onResetStatus={() => void runBulkMutation(() => batchClear.mutateAsync(selected))}
        onRefreshToken={() => void runBulkMutation(() => batchRefresh.mutateAsync(selected))}
        onEditSelected={openBulkEditSelected}
        onEditFiltered={() => { void openBulkEditFiltered() }}
        onClear={() => { setSelected([]); setSelectedAllIds(null) }}
        onSelectPage={() => setSelected(current => [...new Set([...current, ...rows.map(row => row.id)])])}
        onSelectAllResults={() => void selectAll()}
        onToggleSchedulable={() => { /* bulk scheduling is handled by the bulk editor */ }}
      />
    </>}
    table={<>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-busy={accounts.isLoading || (accounts.isFetching && rows.length > 0)} inert={accounts.isLoading || (accounts.isFetching && rows.length > 0) || undefined}>
          <RecordDataTable<Account>
            columns={visibleRecordColumns as any}
            data={rows}
            loading={accounts.isLoading}
            rowKey="id"
            emptyState={<span className="text-sm surface-muted">{t('adminConsole.noRecords')}</span>}
          />
          {accounts.error && <p role="alert" className="p-3 text-red-600">{(accounts.error as Error).message}</p>}
        </div>
      </>}
    pagination={(accounts.data?.total ?? 0) > 0 ? <RecordPagination total={accounts.data?.total ?? 0} page={pagination.page} pageSize={pagination.pageSize}
      onPageChange={next => pagination.setPagination(next, pagination.pageSize)}
      onPageSizeChange={size => pagination.setPagination(1, size)} /> : undefined}
    />
    <AccountActionMenu show={menu.show} account={menu.acc} anchorRect={menu.rect} onClose={() => setMenu({ show: false, acc: null, rect: null })}
      onTest={account => { void handleTest(account) }}
      onStats={account => { void handleViewStats(account) }}
      onSchedule={account => { void handleSchedule(account) }}
      onUsageAlert={account => handleUsageAlert(account)}
      onDuplicate={account => duplicate.mutate(account)}
      onReauth={account => { void handleReAuth(account) }}
      onRefreshToken={account => refreshCredentials.mutate(account)}
      onRecoverState={account => recoverState.mutate(account)}
      onResetQuota={account => resetQuotaMutation.mutate(account)}
      onSetPrivacy={account => setPrivacyMutation.mutate(account)}
      onCreateSparkShadow={account => { setSparkShadowAcc(account); setShowSparkShadow(true) }}
    />
    <AccountTestModal show={showTest} account={testingAcc} onClose={() => { setShowTest(false); setTestingAcc(null) }} />
    <AccountStatsModal show={showStatsModal} account={statsAcc} onClose={() => { setShowStatsModal(false); setStatsAcc(null) }} />
    <ScheduledTestsPanel show={showSchedule} accountId={scheduleAcc?.id ?? null} modelOptions={scheduleModelOptions} onClose={() => { setShowSchedule(false); setScheduleAcc(null); setScheduleModelOptions([]) }} />
    <UsageAlertPanel show={showUsageAlert} accountId={usageAlertAcc?.id ?? null} onClose={() => { setShowUsageAlert(false); setUsageAlertAcc(null) }} />
    <ConfirmDialog open={showSparkShadow} onClose={() => { setShowSparkShadow(false); setSparkShadowAcc(null) }} title={t('admin.accounts.createSparkShadow')} message={t('admin.accounts.createSparkShadowConfirm', { name: sparkShadowAcc?.name ?? '' })} confirmText={t('common.confirm')} cancelText={t('common.cancel')} loading={createSparkShadowMutation.isPending} onConfirm={() => sparkShadowAcc && createSparkShadowMutation.mutate(sparkShadowAcc)} />
    <CreateAccountModal show={createOpen} proxies={proxyList} groups={catalog as any[]} onClose={() => setCreateOpen(false)} onCreated={() => { setCreateOpen(false); void refresh() }} />
    <EditAccountModal show={!!editAcc} account={editAcc} proxies={proxyList} groups={catalog}
      onClose={() => setEditAcc(null)} onUpdated={() => { setEditAcc(null); void refresh() }} />
    <Dialog open={!!draft} onClose={() => { if (!save.isPending) setDraft(null) }} title={draft?.id ? `Edit ${draft.name}` : t('admin.accounts.oauth.zhipu.create', { defaultValue: 'Create account' })} width="extra-wide" footer={<><Button variant="secondary" disabled={save.isPending} onClick={() => setDraft(null)}>{t('common.cancel', { defaultValue: 'Cancel' })}</Button>{!oauthCreate && <Button data-tour="account-form-submit" loading={save.isPending} onClick={submit}>{t('adminConsole.saveAccount', { defaultValue: 'Save account' })}</Button>}</>}>
      {draft && <div className="space-y-5"><div className="grid gap-3 sm:grid-cols-2"><div data-tour="account-form-name"><Input label={t('common.name', { defaultValue: 'Name' })} required value={draft.name} onChange={name => updateDraft({ name })} /></div>{!draft.id && <div data-tour="account-form-platform"><ChoiceField label={t('common.platform', { defaultValue: 'Platform' })} value={draft.platform} onChange={value => changePlatform(value as AccountPlatform)} options={providerOptions.map(value => ({ value, label: value }))} /></div>}<div data-tour="account-form-type"><ChoiceField label={t('admin.dataManagement.history.columns.type', { defaultValue: 'Type' })} value={draft.type} onChange={value => changeType(value as AccountType)} options={['oauth', 'setup-token', 'apikey', 'upstream', 'bedrock', 'service_account'].map(value => ({ value, label: value }))} disabled={!!draft.id} /></div><ChoiceField label={t('admin.accounts.columns.proxy', { defaultValue: 'Proxy' })} value={draft.proxy_id} onChange={proxy_id => updateDraft({ proxy_id })} options={proxyList.map(proxy => ({ value: proxy.id, label: proxy.name }))} /><Input label={t('admin.users.form.concurrencyLabel', { defaultValue: 'Concurrency' })} type="number" min={0} value={draft.concurrency} onChange={value => updateDraft({ concurrency: Number(value) })} /><div data-tour="account-form-priority"><Input label={t('admin.groups.columns.priority', { defaultValue: 'Priority' })} type="number" value={draft.priority} onChange={value => updateDraft({ priority: Number(value) })} /></div><Input label={t('adminConsole.rateMultiplier', { defaultValue: 'Rate multiplier' })} type="number" min={0} step="0.1" value={draft.rate_multiplier} onChange={value => updateDraft({ rate_multiplier: Number(value) })} /><div className="flex items-center gap-2"><Switch label={t('admin.accounts.schedulable', { defaultValue: 'Schedulable' })} checked={draft.schedulable} onChange={schedulable => updateDraft({ schedulable })} />{t('admin.accounts.schedulable', { defaultValue: 'Schedulable' })}</div>{draft.id && <div className="flex items-center gap-2"><Switch label={t('common.active', { defaultValue: 'Active' })} checked={draft.status === 'active'} onChange={value => updateDraft({ status: value ? 'active' : 'inactive' })} />{t('common.active', { defaultValue: 'Active' })}</div>}</div>
        {isTLSFingerprintEligible(draft.platform, draft.type) && <fieldset className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4"><legend className="input-label">{t('adminConsole.tlsFingerprint', { defaultValue: 'TLS fingerprint' })}</legend>
          {profileLoadFailed && <p role="alert" className="text-red-600">{t('admin.tlsFingerprintProfiles.loadFailed')}</p>}<div className="flex items-center gap-2"><Switch label={t('adminConsole.enableTlsFingerprint', { defaultValue: 'Enable TLS fingerprint' })} checked={draft.tlsEnabled} onChange={tlsEnabled => updateDraft({ tlsEnabled, tlsProfileId: null })} disabled={save.readOnly} />{t('adminConsole.enableTlsFingerprint', { defaultValue: 'Enable TLS fingerprint' })}</div><ChoiceField label={t('adminConsole.tlsFingerprintProfile', { defaultValue: 'TLS fingerprint profile' })} value={draft.tlsProfileId ?? ''} onChange={value => updateDraft({ tlsProfileId: value ? Number(value) : null })} options={[{ value: '', label: isCodexTLSPlatform(draft.platform, draft.type) ? t('adminConsole.officialCodexCliProfile', { defaultValue: 'Official Codex CLI profile' }) : t('adminConsole.defaultProfile', { defaultValue: 'Default profile' }) }, ...(draft.platform === 'anthropic' && profiles.length ? [{ value: -1, label: t('adminConsole.randomAnthropicProfile', { defaultValue: 'Random Anthropic profile' }) }] : []), ...profiles.map(profile => ({ value: profile.id, label: profile.name }))]} disabled={!draft.tlsEnabled || save.readOnly} /><p className="text-xs surface-muted">{t('adminConsole.onlyAnthropicOauthSetupTokenAndOpenai', { defaultValue: 'Only Anthropic OAuth/setup-token and OpenAI OAuth/setup-token/API-key accounts can send a custom ClientHello. Random profiles are Anthropic-only.' })}</p></fieldset>}
        {oauthCreate ? <div data-tour="account-form-submit"><ProviderOAuthSetup platform={draft.platform} type={draft.type === 'setup-token' ? 'setup-token' : 'oauth'} proxyId={draft.proxy_id ? Number(draft.proxy_id) : null} accountInput={{ name: draft.name, concurrency: draft.concurrency, priority: draft.priority, group_ids: draft.group_ids }} onCredentials={oauthCredentials} onCompleted={() => { advanceOnboarding('[data-tour="account-form-submit"]'); setDraft(null); void refresh() }} /></div> : <CredentialFields draft={draft} update={updateDraft} updateSecret={updateSecret} />}
        <Textarea label={t('adminConsole.extraJsonAdvanced', { defaultValue: 'Extra JSON (advanced)' })} value={draft.extra} onChange={extra => updateDraft({ extra })} rows={5} hint={t('adminConsole.unknownExtraFieldsArePreservedOauthReauthorization', { defaultValue: 'Unknown extra fields are preserved. OAuth reauthorization uses the merge endpoint and never clears them.' })} />
        <Textarea label={t('admin.users.notes', { defaultValue: 'Notes' })} value={draft.notes} onChange={notes => updateDraft({ notes })} rows={2} />
        <fieldset data-tour="account-form-groups"><legend className="input-label mb-2">{t('adminConsole.groups', { defaultValue: 'Groups' })}</legend><div className="grid gap-2 sm:grid-cols-3">{catalog.map(group => <Checkbox key={group.id} label={group.name} checked={draft.group_ids.includes(group.id)} onChange={checked => updateDraft({ group_ids: checked ? [...draft.group_ids, group.id] : draft.group_ids.filter(id => id !== group.id) })} />)}</div></fieldset>
        {formError && <p role="alert" className="text-red-600">{formError}</p>}
        {save.error && <p role="alert" className="text-red-600">{save.error.message}</p>}
      </div>}
    </Dialog>
    <ReAuthAccountModal show={!!reauthorizing} account={reauthorizing} onClose={() => setReauthorizing(null)} onReauthorized={() => { setReauthorizing(null); void refresh() }} />
    <Dialog open={exporting} onClose={() => { if (!exportData.isPending) { setExporting(false); setPassword(''); setTotp('') } }} title={t('admin.accounts.dataExport')} width="narrow" footer={<><button type="button" className="btn btn-secondary" disabled={exportData.isPending} onClick={() => { setExporting(false); setPassword(''); setTotp('') }}>{t('common.cancel')}</button><button type="submit" form="account-export-form" className="btn btn-primary" disabled={exportData.isPending || !password || (exportStepUpRequired && !totp)} onClick={() => exportData.mutate({ password, totp })}>{exportData.isPending ? t('admin.accounts.dataExporting') : t('admin.accounts.dataExportConfirm')}</button></>}>
      <form id="account-export-form" className="space-y-4" onSubmit={event => { event.preventDefault(); if (password && (!exportStepUpRequired || totp)) exportData.mutate({ password, totp }) }}>
        <p className="text-sm surface-muted">{t('admin.accounts.dataExportConfirmMessage')}</p>
        <label className="flex items-center gap-2 text-sm surface-muted">
          <input type="checkbox" checked={includeProxyOnExport} onChange={event => setIncludeProxyOnExport(event.target.checked)} className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500" />
          <span>{t('admin.accounts.dataExportIncludeProxies')}</span>
        </label>
        <div>
          <label htmlFor="account-export-password" className="input-label">{t('admin.accounts.dataExportPassword')}</label>
          <input id="account-export-password" type="password" autoComplete="current-password" className="input w-full" disabled={exportData.isPending} required value={password} onChange={event => setPassword(event.target.value)} />
        </div>
        {exportStepUpRequired ? <div>
          <label htmlFor="account-export-totp" className="input-label">{t('admin.accounts.dataExportTotpCode')}</label>
          <input id="account-export-totp" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="input w-full" disabled={exportData.isPending} required value={totp} onChange={event => setTotp(event.target.value)} />
        </div> : null}
      </form>
    </Dialog>
    <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} title={t('admin.accounts.deleteAccount')} message={t('admin.accounts.deleteConfirm', { name: deleting?.name ?? '' })} danger confirmText={t('common.delete')} cancelText={t('common.cancel')} loading={remove.isPending} onConfirm={() => deleting && remove.mutate(deleting)} />
    <TempUnschedStatusModalV2 show={!!paused && !save.readOnly} account={paused} onClose={() => setPaused(null)} onReset={() => { setPaused(null); void refresh() }} />
    <Dialog open={!!importResult} onClose={() => setImportResult(null)} title={t('adminConsole.importResult', { defaultValue: 'Import result' })} width="wide"><JsonBlock value={importResult} /></Dialog>
    <Dialog open={!!batchResult} onClose={() => setBatchResult(null)} title={t('adminConsole.batchOperationResult', { defaultValue: 'Batch operation result' })} width="wide"><JsonBlock value={batchResult} /></Dialog>
    <BulkEditAccountModal show={bulkOpen}
      accountIds={bulkMode === 'selected' ? selected : []}
      selectedPlatforms={bulkTargetState?.selectedPlatforms ?? []}
      selectedTypes={bulkTargetState?.selectedTypes ?? []}
      target={bulkTargetState ?? undefined}
      groups={catalog} proxies={proxyList} onClose={() => setBulkOpen(false)} onUpdated={() => { setSelected([]); void refresh() }} />
    <CodexImportDialog open={codexImportOpen} onClose={() => setCodexImportOpen(false)} onImported={() => void refresh()} groups={catalog} proxies={proxyList} />
    <TLSFingerprintProfilesModal show={tlsOpen} onClose={() => setTlsOpen(false)} />
    <ErrorPassthroughRulesModal show={errorRulesOpen} onClose={() => setErrorRulesOpen(false)} />
    <SyncFromCrsModal show={syncCrsOpen} onClose={() => setSyncCrsOpen(false)} onSynced={() => void refresh()} />
    <AccountImportDataModal show={importOpen} onClose={() => setImportOpen(false)} onImported={() => void refresh()} />
  </>
}

function CredentialFields({ draft, update, updateSecret }: { draft: AccountDraft; update: (patch: Partial<AccountDraft>) => void; updateSecret: (key: string, value: string) => void }) {
  const { t } = useTranslation()
  if (draft.type === 'apikey' || draft.type === 'upstream') return <section className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4"><h3 className="text-sm font-semibold">{t('adminConsole.apiCredentials', { defaultValue: 'API credentials' })}</h3><Input label={t('admin.plugins.roleAccountTypes.apikey', { defaultValue: 'API key' })} type="password" autoComplete="new-password" value={draft.secretFields.api_key ?? ''} onChange={value => updateSecret('api_key', value)} hint={draft.id ? 'Leave blank to keep the stored key.' : undefined} /><Input label={t('adminConsole.baseUrl', { defaultValue: 'Base URL' })} value={typeof draft.credentials.base_url === 'string' ? draft.credentials.base_url : ''} onChange={base_url => update({ credentials: { ...draft.credentials, base_url } })} /><StringMapField label={t('inspection.mapping', { defaultValue: 'Model mapping' })} value={draft.credentials.model_mapping as Record<string, string> | undefined} onChange={model_mapping => update({ credentials: { ...draft.credentials, model_mapping } })} /></section>
  if (draft.type === 'bedrock') return <section className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4"><h3 className="text-sm font-semibold">{t('adminConsole.awsBedrockCredentials', { defaultValue: 'AWS Bedrock credentials' })}</h3><Input label={t('adminConsole.awsAccessKeyId', { defaultValue: 'AWS access key ID' })} value={draft.secretFields.aws_access_key_id ?? ''} onChange={value => updateSecret('aws_access_key_id', value)} /><Input label={t('adminConsole.awsSecretAccessKey', { defaultValue: 'AWS secret access key' })} type="password" autoComplete="new-password" value={draft.secretFields.aws_secret_access_key ?? ''} onChange={value => updateSecret('aws_secret_access_key', value)} /><Input label={t('adminConsole.awsSessionToken', { defaultValue: 'AWS session token' })} type="password" autoComplete="new-password" value={draft.secretFields.aws_session_token ?? ''} onChange={value => updateSecret('aws_session_token', value)} /><Input label={t('adminConsole.awsRegion', { defaultValue: 'AWS region' })} value={typeof draft.credentials.region === 'string' ? draft.credentials.region : ''} onChange={region => update({ credentials: { ...draft.credentials, region } })} /></section>
  if (draft.type === 'service_account') return <section className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4"><h3 className="text-sm font-semibold">{t('admin.plugins.roleAccountTypes.service_account', { defaultValue: 'Service account' })}</h3><Textarea label={t('adminConsole.serviceAccountJson', { defaultValue: 'Service account JSON' })} value={draft.secretFields.service_account_json ?? ''} onChange={value => updateSecret('service_account_json', value)} rows={8} spellCheck={false} hint={draft.id ? 'Leave blank to keep the stored service account.' : undefined} /></section>
  return <section className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4"><h3 className="text-sm font-semibold">{t('codexCli.account.authTitle', { defaultValue: 'OAuth credentials' })}</h3><p className="text-sm surface-muted">{t('adminConsole.storedOauthSecretsAreNeverReturnedTo', { defaultValue: 'Stored OAuth secrets are never returned to the editor. Use Reauthorize to rotate credentials for this exact account owner.' })}</p></section>
}
