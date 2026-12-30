/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { cls, sty } from '@/utils/classNames'
import './usagePage.css'
import { Portal } from '@/components/common/overlay'
import { useLocaleRefresh } from '@/utils/localeRefresh'
import { firstByteMs, strictFirstTokenMs, averageTps, tpsNote } from '@/utils/usageTiming'
import { useAppStore } from '@/stores/app'
import { FeatureFlags, resolveFeatureFlag } from '@/utils/featureFlags'
import { keysAPI, usageAPI, userGroupsAPI } from '@/api'
import { getPersistedPageSize } from '@/hooks/usePersistedPageSize'
import { useColumnPreferenceKey } from '@/hooks/useColumnPreferenceKey'
import { createUsageSnapshot } from '@/hooks/useUsageSnapshot'
import { formatReasoningEffort } from '@/utils/format'
import { getBillingModeLabel, getDisplayBillingMode as resolveDisplayBillingMode } from '@/utils/billingMode'
import { resolveUsageRequestType, requestTypeToLegacyStream } from '@/utils/usageRequestType'
import type {
  ApiKey,
  Group,
  UsageLog,
  UsageQueryParams,
  UserErrorRequest,
} from '@/types'
import type { DataColumn } from '@/components/common/DataTable'
import { COMMON_ERROR_STATUS_CODES } from '@/utils/errorBadges'
import { IpGeoBatchToolbar } from '@/components/common/IpGeoBatchToolbar'
import { DateRangePicker } from '@/components/common/DateRangePicker'
import { Select, type SelectOption } from '@/components/common/Select'
import { Icon } from '@/components/common/Icon'
import { UsageTable } from '@/components/admin/usage/UsageTable'
import { Pagination } from '@/components/common/Pagination'
import UserErrorRequestsTable from '@/components/user/UserErrorRequestsTable'

const EXPORT_PAGE_SIZE = 1000
const EXPORT_RATE_LIMIT_MAX_RETRIES = 3
const EXPORT_RATE_LIMIT_MAX_WAIT_SECONDS = 60
const ALWAYS_VISIBLE = ['created_at']
const DEFAULT_HIDDEN_COLUMNS = ['user_agent']
const ERR_ALWAYS_VISIBLE = ['status', 'created_at']
const ERR_DEFAULT_HIDDEN_COLUMNS = ['user_agent', 'endpoint', 'client_ip', 'group', 'type', 'platform']
const errorCategoryCodes = ['auth', 'rate_limit', 'quota', 'invalid_request', 'service_unavailable', 'upstream', 'internal', 'cyber', 'security_audit']

function formatLocalDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function getLast24HoursRangeDates() {
  const end = new Date()
  const start = new Date(end.getTime() - 24 * 60 * 60 * 1000)
  return { start: formatLocalDate(start), end: formatLocalDate(end) }
}

function escapeCSVValue(value: unknown): string {
  if (value == null) return ''
  const str = String(value)
  const escaped = str.replace(/"/g, '""')
  if (/^[=+\-@\t\r]/.test(str)) return `"'${escaped}"`
  if (/[,"\n\r]/.test(str)) return `"${escaped}"`
  return str
}

export default function UsageView({ className }: { className?: string } = {}) {
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t
  const location = useLocation()
  const navigate = useNavigate()
  const cachedPublicSettings = useAppStore(state => state.cachedPublicSettings)

  const defaultRange = useRef(getLast24HoursRangeDates()).current
  const [usageLogs, setUsageLogs] = useState<UsageLog[]>([])
  const [loading, setLoading] = useState(false)
  const loadingRef = useRef(false)
  const [exporting, setExporting] = useState(false)
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false)
  const [errorRows, setErrorRows] = useState<UserErrorRequest[]>([])
  const errorRowsRef = useRef<UserErrorRequest[]>([])
  errorRowsRef.current = errorRows
  const [errorLoading, setErrorLoading] = useState(false)
  const errorLoadingRef = useRef(false)
  const [errorPage, setErrorPage] = useState(1)
  const errorPageRef = useRef(1)
  const [errorPageSize, setErrorPageSize] = useState(20)
  const errorPageSizeRef = useRef(20)
  const [errorSortBy, setErrorSortBy] = useState('created_at')
  const errorSortByRef = useRef('created_at')
  const [errorSortOrder, setErrorSortOrder] = useState<'asc' | 'desc'>('desc')
  const errorSortOrderRef = useRef<'asc' | 'desc'>('desc')
  const [errorTotal, setErrorTotal] = useState(0)
  const [errorFilter, setErrorFilter] = useState<{ model: string | null; category: string; api_key_id: number | null; status_code: number | null }>({
    model: '',
    category: '',
    api_key_id: null,
    status_code: null,
  })
  const errorFilterRef = useRef(errorFilter)
  errorFilterRef.current = errorFilter
  function updateErrorFilter(patch: Partial<typeof errorFilter>) {
    const next = { ...errorFilterRef.current, ...patch }
    errorFilterRef.current = next
    setErrorFilter(next)
  }
  function updateErrorPage(value: number) {
    errorPageRef.current = value
    setErrorPage(value)
  }
  function updateErrorPageSize(value: number) {
    errorPageSizeRef.current = value
    setErrorPageSize(value)
  }
  function updateErrorSort(by: string, order: 'asc' | 'desc') {
    errorSortByRef.current = by
    errorSortOrderRef.current = order
    setErrorSortBy(by)
    setErrorSortOrder(order)
  }

  const [apiKeys, setApiKeys] = useState<ApiKey[]>([])
  const [groups, setGroups] = useState<Group[]>([])
  const [modelOptionValues, setModelOptionValues] = useState<string[]>([])
  const modelOptionValuesRef = useRef<string[]>([])
  modelOptionValuesRef.current = modelOptionValues

  const errorKeyOptions: SelectOption[] = [
    { value: null, label: t('usage.errors.allKeys') },
    ...apiKeys.map((k) => ({ value: k.id, label: k.name })),
  ]

  // 模型候选取自当前已加载错误中出现过的模型；creatable 允许输入任意片段做后端模糊。
  const errorModelOptions: SelectOption[] = (() => {
    const seen = new Set<string>()
    const opts: SelectOption[] = []
    for (const r of errorRows) {
      if (r.model && !seen.has(r.model)) {
        seen.add(r.model)
        opts.push({ value: r.model, label: r.model })
      }
    }
    return opts
  })()

  const errorCategoryOptions: SelectOption[] = [
    { value: '', label: t('usage.errors.allCategories') },
    ...errorCategoryCodes.map((c) => ({ value: c, label: t('usage.errors.categories.' + c) })),
  ]

  // 状态码候选用固定常用列表(与管理端 UsageFilters 共用常量),不受当前页数据限制:
  // 后端 status_code 过滤对全量生效,若只列当前页出现过的码,用户就选不到仅在后续页的码。
  const errorStatusOptions: SelectOption[] = [
    { value: null, label: t('usage.errors.allStatuses') },
    ...COMMON_ERROR_STATUS_CODES.map((c) => ({ value: c, label: String(c) })),
  ]

  const abortController = useRef<AbortController | null>(null)
  const errorReqSeq = useRef(0)

  const [startDate, setStartDate] = useState(defaultRange.start)
  const startDateRef = useRef(defaultRange.start)
  function updateStartDate(value: string) {
    startDateRef.current = value
    setStartDate(value)
  }
  const [endDate, setEndDate] = useState(defaultRange.end)
  const endDateRef = useRef(defaultRange.end)
  function updateEndDate(value: string) {
    endDateRef.current = value
    setEndDate(value)
  }
  const [activeTab, setActiveTab] = useState<'usage' | 'errors'>('usage')
  const activeTabRef = useRef<'usage' | 'errors'>('usage')
  function updateActiveTab(tab: 'usage' | 'errors') {
    activeTabRef.current = tab
    setActiveTab(tab)
  }
  function selectRecordTab(tab: 'usage') {
    updateActiveTab(tab)
  }
  const errorViewEnabled = cachedPublicSettings?.allow_user_view_error_requests ?? false

  const [filters, setFilters] = useState<UsageQueryParams>({
    start_date: defaultRange.start,
    end_date: defaultRange.end,
    request_type: undefined,
    native_compaction_v2: null,
    billing_type: null,
    billing_mode: null,
  })
  const filtersRef = useRef(filters)
  filtersRef.current = filters
  function updateFilters(patch: Partial<UsageQueryParams>) {
    const next = { ...filtersRef.current, ...patch }
    filtersRef.current = next
    setFilters(next)
  }

  const [pagination, setPagination] = useState({
    page: 1,
    page_size: getPersistedPageSize(),
    total: 0,
  })
  const paginationRef = useRef(pagination)
  paginationRef.current = pagination
  function updatePagination(patch: Partial<typeof pagination>) {
    const next = { ...paginationRef.current, ...patch }
    paginationRef.current = next
    setPagination(next)
  }
  const [sortState, setSortState] = useState({
    sort_by: 'created_at',
    sort_order: 'desc' as 'asc' | 'desc',
  })
  const sortStateRef = useRef(sortState)
  sortStateRef.current = sortState
  function updateSortState(patch: Partial<typeof sortState>) {
    const next = { ...sortStateRef.current, ...patch }
    sortStateRef.current = next
    setSortState(next)
  }

  const requestTypeOptions: SelectOption[] = [
    { value: null, label: t('admin.usage.allTypes') },
    { value: 'ws_v2', label: t('usage.ws') },
    { value: 'live', label: t('usage.live') },
    { value: 'stream', label: t('usage.stream') },
    { value: 'sync', label: t('usage.sync') },
  ]
  const compactionOptions: SelectOption[] = [
    { value: null, label: t('usage.allCompactionTypes') },
    { value: true, label: t('usage.compactionOnly') },
  ]
  // 订阅功能关闭后只剩余额计费，「计费类型」筛选（余额/订阅）失去意义，整块隐藏。
  const subscriptionFeatureEnabled = resolveFeatureFlag(cachedPublicSettings, FeatureFlags.subscription)
  const billingTypeOptions: SelectOption[] = [
    { value: null, label: t('admin.usage.allBillingTypes') },
    { value: 0, label: t('admin.usage.billingTypeBalance') },
    { value: 1, label: t('admin.usage.billingTypeSubscription') },
  ]
  const billingModeOptions: SelectOption[] = [
    { value: null, label: t('admin.usage.allBillingModes') },
    { value: 'token', label: t('admin.usage.billingModeToken') },
    { value: 'per_request', label: t('admin.usage.billingModePerRequest') },
    { value: 'image', label: t('admin.usage.billingModeImage') },
    { value: 'video', label: t('admin.usage.billingModeVideo') },
  ]

  const apiKeyOptions: SelectOption[] = [
    { value: null, label: t('usage.allApiKeys') },
    ...apiKeys.map((key) => ({ value: key.id, label: key.name })),
  ]
  const groupOptions: SelectOption[] = [
    { value: null, label: t('admin.usage.allGroups') },
    ...groups.map((group) => ({ value: group.id, label: group.name })),
  ]
  const modelOptions: SelectOption[] = [
    { value: null, label: t('admin.usage.allModels') },
    ...modelOptionValues.map((model) => ({ value: model, label: model })),
  ]

  const normalizedFilters = (): UsageQueryParams => {
    const f = filtersRef.current
    const requestType = f.request_type
    const legacyStream = requestType ? requestTypeToLegacyStream(requestType) : f.stream
    return {
      ...f,
      start_date: startDateRef.current,
      end_date: endDateRef.current,
      stream: legacyStream === null ? undefined : legacyStream,
    }
  }

  const historySnapshot = useRef<ReturnType<typeof createUsageSnapshot> | null>(null)
  if (!historySnapshot.current) historySnapshot.current = createUsageSnapshot()
  const snapshot = historySnapshot.current
  const buildUsageListParams = (page: number, pageSize: number): UsageQueryParams => ({
    page,
    page_size: pageSize,
    ...normalizedFilters(),
    snapshot_max_id: snapshot.forFilters(normalizedFilters()),
    sort_by: sortStateRef.current.sort_by,
    sort_order: sortStateRef.current.sort_order,
  })

  const loadLogs = async () => {
    abortController.current?.abort()
    const controller = new AbortController()
    abortController.current = controller
    loadingRef.current = true
    setLoading(true)
    try {
      const res = await usageAPI.query(buildUsageListParams(paginationRef.current.page, paginationRef.current.page_size), {
        signal: controller.signal,
      })
      if (!controller.signal.aborted) {
        setUsageLogs(res.items)
        refreshModelOptions(res.items)
        snapshot.accept(res, paginationRef.current.page === 1 && sortStateRef.current.sort_by === 'created_at' && sortStateRef.current.sort_order === 'desc')
        updatePagination({ total: res.total })
      }
    } catch (error: any) {
      if (error?.name !== 'AbortError' && error?.code !== 'ERR_CANCELED') {
        useAppStore.getState().showError(tRef.current('usage.failedToLoad'))
      }
    } finally {
      if (abortController.current === controller) {
        loadingRef.current = false
        setLoading(false)
      }
    }
  }

  // Use loaded records for suggestions; custom model names remain searchable.
  const refreshModelOptions = (models: Pick<UsageLog, 'model'>[]) => {
    const current = filtersRef.current.model
    const set = new Set(modelOptionValuesRef.current)
    models.forEach((item) => {
      if (item.model) set.add(item.model)
    })
    if (current) set.add(current)
    const next = Array.from(set).sort()
    modelOptionValuesRef.current = next
    setModelOptionValues(next)
  }

  const applyFilters = () => {
    updatePagination({ page: 1 })
    void loadLogs()
    resetErrorRows()
  }

  const refreshData = async () => {
    snapshot.reset()
    await Promise.all([loadLogs(), ...(activeTabRef.current === 'errors' ? [loadErrors()] : [])])
  }

  const activeAdvancedCount = (() => {
    let count = 0
    if (filters.native_compaction_v2 != null) count++
    if (subscriptionFeatureEnabled && filters.billing_type != null) count++
    if (filters.billing_mode != null) count++
    return count
  })()

  const resetFilters = () => {
    const range = getLast24HoursRangeDates()
    updateStartDate(range.start)
    updateEndDate(range.end)
    const next: UsageQueryParams = {
      start_date: range.start,
      end_date: range.end,
      request_type: undefined,
      native_compaction_v2: null,
      billing_type: null,
      billing_mode: null,
    }
    filtersRef.current = next
    setFilters(next)
    applyFilters()
    if (activeTabRef.current === 'errors') {
      updateErrorFilter({ model: '', category: '', api_key_id: null, status_code: null })
      applyErrorFilters()
    }
  }

  const onDateRangeChange = (range: { startDate: string; endDate: string; preset: string | null }) => {
    updateStartDate(range.startDate)
    updateEndDate(range.endDate)
    updateFilters({ start_date: range.startDate, end_date: range.endDate })
    applyFilters()
  }

  const handlePageChange = (page: number) => {
    updatePagination({ page })
    void loadLogs()
  }

  const handlePageSizeChange = (pageSize: number) => {
    updatePagination({ page_size: pageSize, page: 1 })
    void loadLogs()
  }

  const handleSort = (key: string, order: 'asc' | 'desc') => {
    updateSortState({ sort_by: key, sort_order: order })
    updatePagination({ page: 1 })
    void loadLogs()
  }

  const handleIpGeoBatchFailed = () => {
    useAppStore.getState().showError(tRef.current('usage.ipGeo.batchFailed'))
  }

  const getRequestTypeExportText = (log: UsageLog): string => {
    const requestType = resolveUsageRequestType(log)
    if (requestType === 'cyber') return 'Cyber'
    if (requestType === 'live') return 'Live'
    if (requestType === 'ws_v2') return 'WS'
    if (requestType === 'stream') return 'Stream'
    if (requestType === 'sync') return 'Sync'
    return 'Unknown'
  }

  const getDisplayBillingMode = (
    row: Pick<UsageLog, 'billing_mode' | 'image_count'> | null | undefined
  ): string | null | undefined => resolveDisplayBillingMode(row)

  const formatTpsNote = (log: UsageLog): string => {
    const reason = tpsNote(log)
    return reason ? tRef.current(reason) : ''
  }

  // 导出逐页请求计入按用户的重查询限流；429 时按 Retry-After 等待后重试同一页。
  const queryExportPage = async (params: UsageQueryParams) => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await usageAPI.query(params)
      } catch (error: any) {
        if (error?.status !== 429 || attempt >= EXPORT_RATE_LIMIT_MAX_RETRIES) throw error
        const waitSeconds = Math.min(
          Math.max(error.retry_after_seconds ?? EXPORT_RATE_LIMIT_MAX_WAIT_SECONDS, 1),
          EXPORT_RATE_LIMIT_MAX_WAIT_SECONDS
        )
        useAppStore.getState().showInfo(tRef.current('usage.exportRateLimited', { seconds: waitSeconds }))
        await new Promise((resolve) => setTimeout(resolve, waitSeconds * 1000))
      }
    }
  }

  const exportToCSV = async () => {
    if (paginationRef.current.total === 0) {
      useAppStore.getState().showWarning(tRef.current('usage.noDataToExport'))
      return
    }
    setExporting(true)
    useAppStore.getState().showInfo(tRef.current('usage.preparingExport'))
    try {
      const allLogs: UsageLog[] = []
      const exportParams = buildUsageListParams(1, EXPORT_PAGE_SIZE)
      const totalPages = Math.ceil(paginationRef.current.total / EXPORT_PAGE_SIZE)
      for (let page = 1; page <= totalPages; page++) {
        const response = await queryExportPage({ ...exportParams, page })
        if (page === 1 && response.snapshot_max_id != null) exportParams.snapshot_max_id = response.snapshot_max_id
        allLogs.push(...response.items)
      }
      if (allLogs.length === 0) {
        useAppStore.getState().showWarning(tRef.current('usage.noDataToExport'))
        return
      }
      const headers = [
        'Time',
        'API Key Name',
        'Model',
        'Reasoning Effort',
        'Inbound Endpoint',
        'IP Address',
        'Type',
        'Billing Mode',
        'Input Tokens',
        'Output Tokens',
        'Cache Read Tokens',
        'Cache Creation Tokens',
        'Rate Multiplier',
        'Billed Cost',
        'Original Cost',
        'First Byte (ms)',
        'First Token (ms)',
        'First Output (ms)',
        'First Output Kind',
        'Duration (ms)',
        'Average TPS',
        'Average TPS note',
      ]
      const rows = allLogs.map((log) => [
        log.created_at,
        log.api_key?.name || '',
        log.model,
        formatReasoningEffort(log.reasoning_effort),
        log.inbound_endpoint || '',
        log.ip_address || '',
        getRequestTypeExportText(log),
        getBillingModeLabel(getDisplayBillingMode(log), tRef.current),
        log.input_tokens,
        log.output_tokens,
        log.cache_read_tokens,
        log.cache_creation_tokens,
        log.rate_multiplier,
        log.actual_cost.toFixed(8),
        log.total_cost.toFixed(8),
        firstByteMs(log) ?? '', strictFirstTokenMs(log) ?? '',
        log.first_output_ms ?? '',
        log.first_output_kind ?? '',
        log.duration_ms ?? '',
        averageTps(log) ?? '',
        formatTpsNote(log),
      ].map(escapeCSVValue))
      const csvContent = [
        headers.map(escapeCSVValue).join(','),
        ...rows.map((row) => row.join(',')),
      ].join('\n')
      const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' })
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `usage_${exportParams.start_date}_to_${exportParams.end_date}.csv`
      link.click()
      window.URL.revokeObjectURL(url)
      useAppStore.getState().showSuccess(tRef.current('usage.exportSuccess'))
    } catch (error) {
      console.error('CSV Export failed:', error)
      useAppStore.getState().showError(tRef.current('usage.exportFailed'))
    } finally {
      setExporting(false)
    }
  }

  const HIDDEN_COLUMNS_KEY = useColumnPreferenceKey('user-usage-restored-v2-hidden-columns')

  const allColumns: Array<DataColumn<UsageLog> & { label: string }> = [
    { key: 'api_key', label: t('usage.apiKeyFilter'), sortable: false },
    { key: 'model', label: t('usage.model'), sortable: true },
    { key: 'endpoint', label: t('usage.endpoint'), sortable: false },
    { key: 'ip_address', label: 'IP', sortable: false },
    { key: 'group', label: t('admin.usage.group'), sortable: false },
    { key: 'stream', label: t('usage.type'), sortable: false },
    { key: 'billing_mode', label: t('admin.usage.billingMode'), sortable: false },
    { key: 'tokens', label: t('usage.tokens'), sortable: false },
    { key: 'cost', label: t('usage.cost'), sortable: false },
    { key: 'latency', label: t('usage.latency'), sortable: false },
    { key: 'created_at', label: t('usage.time'), sortable: true },
    { key: 'user_agent', label: t('usage.userAgent'), sortable: false },
  ]

  const [hiddenColumns, setHiddenColumns] = useState<Set<string>>(() => new Set())
  const toggleableColumns = allColumns.filter((col) => !ALWAYS_VISIBLE.includes(col.key))
  const visibleColumns = allColumns.filter((col) => ALWAYS_VISIBLE.includes(col.key) || !hiddenColumns.has(col.key))
  const isColumnVisible = (key: string) => !hiddenColumns.has(key)
  const toggleColumn = (key: string) => {
    setHiddenColumns(current => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      try { localStorage.setItem(HIDDEN_COLUMNS_KEY, JSON.stringify([...next])) } catch { /* storage unavailable */ }
      return next
    })
  }
  const loadSavedColumns = () => {
    try {
      const saved = localStorage.getItem(HIDDEN_COLUMNS_KEY)
      const values = saved ? JSON.parse(saved) as string[] : DEFAULT_HIDDEN_COLUMNS
      if (!Array.isArray(values)) throw new Error('Invalid column preferences')
      setHiddenColumns(new Set(values.filter(key => allColumns.some(col => col.key === key))))
    } catch {
      setHiddenColumns(new Set(DEFAULT_HIDDEN_COLUMNS))
    }
  }

  // 错误请求 tab 独立列设置(机制同用量列设置,存储互不影响)
  const ERR_HIDDEN_COLUMNS_KEY = useColumnPreferenceKey('user-usage-error-hidden-columns')

  // key 须与 UserErrorRequestsTable 的 allColumns 一致
  const errAllColumns: DataColumn<UserErrorRequest>[] = [
    { key: 'key_name', label: t('usage.errors.keyName') },
    { key: 'model', label: t('usage.errors.model') },
    { key: 'endpoint', label: t('usage.errors.endpoint') },
    { key: 'client_ip', label: 'IP' },
    { key: 'group', label: t('admin.usage.group') },
    { key: 'type', label: t('usage.type') },
    { key: 'platform', label: t('usage.errors.platform') },
    { key: 'category', label: t('usage.errors.category') },
    { key: 'status', label: t('usage.errors.status') },
    { key: 'message', label: t('usage.errors.message') },
    { key: 'created_at', label: t('usage.errors.time') },
    { key: 'user_agent', label: t('usage.userAgent') },
  ]

  const [errHiddenColumns, setErrHiddenColumns] = useState<Set<string>>(() => new Set())
  function restoreRecommendedColumns() {
    const errors = activeTabRef.current === 'errors'
    const defaults = errors ? ERR_DEFAULT_HIDDEN_COLUMNS : DEFAULT_HIDDEN_COLUMNS
    if (errors) setErrHiddenColumns(new Set(defaults))
    else setHiddenColumns(new Set(defaults))
    try { localStorage.setItem(errors ? ERR_HIDDEN_COLUMNS_KEY : HIDDEN_COLUMNS_KEY, JSON.stringify([...defaults])) } catch { /* storage unavailable */ }
  }
  const errToggleableColumns = errAllColumns.filter((col) => !ERR_ALWAYS_VISIBLE.includes(col.key))
  const errVisibleColumnKeys = errAllColumns
    .filter((col) => ERR_ALWAYS_VISIBLE.includes(col.key) || !errHiddenColumns.has(col.key))
    .map((col) => col.key)
  const isErrColumnVisible = (key: string) => !errHiddenColumns.has(key)
  const toggleErrColumn = (key: string) => {
    setErrHiddenColumns(current => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      localStorage.setItem(ERR_HIDDEN_COLUMNS_KEY, JSON.stringify([...next]))
      return next
    })
  }
  const loadSavedErrColumns = () => {
    try {
      const saved = localStorage.getItem(ERR_HIDDEN_COLUMNS_KEY)
      const values = saved ? (JSON.parse(saved) as string[]) : ERR_DEFAULT_HIDDEN_COLUMNS
      setErrHiddenColumns(new Set(values))
    } catch {
      setErrHiddenColumns(new Set(ERR_DEFAULT_HIDDEN_COLUMNS))
    }
  }

  // 列设置下拉按当前 tab 分发
  const currentToggleableColumns = (activeTab === 'errors' ? errToggleableColumns : toggleableColumns) as Array<{ key: string; label: string }>
  const isCurrentColumnVisible = (key: string) =>
    activeTab === 'errors' ? isErrColumnVisible(key) : isColumnVisible(key)
  const toggleCurrentColumn = (key: string) => {
    if (activeTab === 'errors') toggleErrColumn(key)
    else toggleColumn(key)
  }

  const [showColumnDropdown, setShowColumnDropdown] = useState(false)
  const columnDropdownRef = useRef<HTMLDivElement | null>(null)
  const [columnDropdownStyle, setColumnDropdownStyle] = useState<Record<string, string>>({})
  useEffect(() => {
    if (!showColumnDropdown) return
    const update = () => {
      const anchor = columnDropdownRef.current
      if (!anchor) return
      const rect = anchor.getBoundingClientRect()
      const gutter = 12
      const gap = 6
      const width = Math.min(Math.max(rect.width, 240), window.innerWidth - gutter * 2)
      const below = Math.max(0, window.innerHeight - rect.bottom - gap - gutter)
      const above = Math.max(0, rect.top - gap - gutter)
      const upward = below < 160 && above > below
      setColumnDropdownStyle({
        position: 'fixed', margin: '0', width: `${width}px`, right: 'auto',
        left: `${Math.max(gutter, Math.min(rect.left, window.innerWidth - width - gutter))}px`,
        ...(upward ? { bottom: `${window.innerHeight - rect.top + gap}px` } : { top: `${rect.bottom + gap}px` }),
        maxHeight: `${Math.min(240, upward ? above : below)}px`,
      })
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, { capture: true, passive: true } as AddEventListenerOptions)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [showColumnDropdown])
  const handleColumnClickOutside = (event: MouseEvent) => {
    if (columnDropdownRef.current && !columnDropdownRef.current.contains(event.target as HTMLElement)) {
      setShowColumnDropdown(false)
    }
  }

  const loadApiKeys = async () => {
    const firstPage = await keysAPI.list(1, 100)
    const keys = [...firstPage.items]
    for (let page = 2; page <= firstPage.pages && keys.length > 0; page++) {
      const response = await keysAPI.list(page, 100)
      if (response.items.length === 0) break
      keys.push(...response.items)
    }
    return keys
  }

  const filterRequest = useRef(0)
  const loadFilterOptions = async () => {
    const request = ++filterRequest.current
    try {
      const [keys, availableGroups] = await Promise.all([
        loadApiKeys(),
        userGroupsAPI.getAvailable(),
      ])
      if (request !== filterRequest.current) return
      setApiKeys(keys)
      setGroups(availableGroups)
    } catch (error) {
      console.error('Failed to load usage filter options:', error)
    }
  }

  const applyErrorFilters = () => {
    updateErrorPage(1)
    void loadErrors()
  }

  const resetErrorRows = () => {
    updateErrorPage(1)
    if (activeTabRef.current === 'errors') {
      void loadErrors()
    } else {
      ++errorReqSeq.current
      errorLoadingRef.current = false
      setErrorLoading(false)
      setErrorRows([])
      setErrorTotal(0)
    }
  }

  const loadErrors = async () => {
    const seq = ++errorReqSeq.current
    errorLoadingRef.current = true
    setErrorLoading(true)
    try {
      const ef = errorFilterRef.current
      const resp = await usageAPI.listMyErrorRequests({
        page: errorPageRef.current,
        page_size: errorPageSizeRef.current,
        start_date: startDateRef.current,
        end_date: endDateRef.current,
        model: (ef.model ?? '').trim() || undefined,
        category: ef.category || undefined,
        api_key_id: ef.api_key_id ?? undefined,
        status_code: ef.status_code ?? undefined,
        sort_by: errorSortByRef.current,
        sort_order: errorSortOrderRef.current,
      })
      if (seq !== errorReqSeq.current) return
      setErrorRows(resp.items)
      setErrorTotal(resp.total)
    } catch (error) {
      if (seq !== errorReqSeq.current) return
      setErrorRows([])
      setErrorTotal(0)
      console.error('[UsageView] loadErrors failed:', error)
      useAppStore.getState().showError(tRef.current('usage.errors.failedToLoad'))
    } finally {
      if (seq === errorReqSeq.current) {
        errorLoadingRef.current = false
        setErrorLoading(false)
      }
    }
  }

  const onErrorSort = (sortBy: string, sortOrder: 'asc' | 'desc') => {
    updateErrorSort(sortBy, sortOrder)
    updateErrorPage(1)
    void loadErrors()
  }

  const onErrorPage = (page: number) => {
    updateErrorPage(page)
    void loadErrors()
  }

  const onErrorPageSize = (pageSize: number) => {
    updateErrorPageSize(pageSize)
    updateErrorPage(1)
    void loadErrors()
  }

  const switchToErrors = () => {
    updateActiveTab('errors')
    if (errorRowsRef.current.length === 0) void loadErrors()
  }

  useEffect(() => {
    const params = new URLSearchParams(location.search)
    if (params.has('record')) {
      params.delete('record')
      const search = params.toString()
      void navigate(`${location.pathname}${search ? `?${search}` : ''}${location.hash}`, { replace: true })
    }
    loadSavedColumns()
    loadSavedErrColumns()
    document.addEventListener('click', handleColumnClickOutside)
    void loadFilterOptions()
    void refreshData()
    return () => {
      ++errorReqSeq.current
      abortController.current?.abort()
      document.removeEventListener('click', handleColumnClickOutside)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useLocaleRefresh(() => Promise.all([loadLogs(), loadFilterOptions()]))

  return (
    <>
      <div className={cls("workspace-page usage-workspace", className)}>
              <section className="workspace-body usage-records-workspace" data-testid="usage-records-panel">
                <div className="card workspace-fixed overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--surface-edge)] pr-3 sm:pr-4">
                    <div className="usage-detail-tabs card-tabs workspace-fixed" role="tablist" aria-label={t('usage.tabs.usage')}>
                      <button className="card-tab"
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'usage'}
                        onClick={() => selectRecordTab('usage')}>{t('usage.tabs.usage')}</button>
                      {errorViewEnabled ? <button className="card-tab" type="button" role="tab" aria-selected={activeTab === 'errors'} onClick={switchToErrors}>{t('usage.tabs.errors')}</button> : null}
                    </div>
                    <div className="usage-date flex min-w-0 flex-wrap items-center justify-end gap-2 py-2 pl-3 sm:pl-0 max-lg:w-full"
                      data-testid="usage-date-range">
                      {activeTab === 'errors' || isColumnVisible('ip_address') ? <IpGeoBatchToolbar inline
                          showWhenEmpty={activeTab === 'usage'}
                          ips={activeTab === 'errors' ? errorRows.map(row => row.client_ip) : usageLogs.map(row => row.ip_address)}
                          onFailed={handleIpGeoBatchFailed}
                          key={activeTab} /> : null}
                      <div className="filter-pair">
                        <span className="text-sm font-medium surface-muted">{t('admin.dashboard.timeRange')}:</span>
                        <DateRangePicker startDate={startDate} endDate={endDate} onChange={onDateRangeChange} />
                      </div>
                    </div>
                  </div>
                  <div className="usage-workspace-filters workspace-fixed p-3 sm:px-4">
                    <div className="usage-filter-layout flex flex-wrap items-end justify-between gap-2.5">
                      {activeTab === 'errors' ? <div className="usage-filter-fields filter-bar flex-1">
                          <div className="filter-field">
                            <label className="input-label">{t('usage.errors.keyName')}</label>
                            <Select options={errorKeyOptions}
                              value={errorFilter.api_key_id}
                              onChange={(v: any) => { updateErrorFilter({ api_key_id: v }); applyErrorFilters() }} />
                          </div>
                          <div className="filter-field">
                            <label className="input-label">{t('usage.errors.model')}</label>
                            <Select options={errorModelOptions}
                              searchable
                              creatable
                              clearable
                              placeholder={t('usage.errors.modelPlaceholder')}
                              value={errorFilter.model}
                              onChange={(v: any) => { updateErrorFilter({ model: v }); applyErrorFilters() }} />
                          </div>
                          <div className="filter-field">
                            <label className="input-label">{t('usage.errors.category')}</label>
                            <Select options={errorCategoryOptions}
                              value={errorFilter.category}
                              onChange={(v: any) => { updateErrorFilter({ category: v }); applyErrorFilters() }} />
                          </div>
                          <div className="filter-field">
                            <label className="input-label">{t('usage.errors.status')}</label>
                            <Select options={errorStatusOptions}
                              value={errorFilter.status_code}
                              onChange={(v: any) => { updateErrorFilter({ status_code: v }); applyErrorFilters() }} />
                          </div>
                        </div> : <div className="usage-filter-fields filter-bar flex-1 items-end" data-testid="usage-primary-filters">
                          <div className="filter-field">
                            <label className="input-label">{t('usage.apiKeyFilter')}</label>
                            <Select options={apiKeyOptions}
                              value={filters.api_key_id}
                              onChange={(v: any) => { updateFilters({ api_key_id: v }); applyFilters() }} />
                          </div>
                          <div className="filter-field">
                            <label className="input-label">{t('usage.model')}</label>
                            <Select options={modelOptions}
                              searchable
                              creatable
                              clearable
                              value={filters.model}
                              onChange={(v: any) => { updateFilters({ model: v }); applyFilters() }} />
                          </div>
                          <div className="filter-field">
                            <label className="input-label">{t('admin.usage.group')}</label>
                            <Select options={groupOptions}
                              searchable
                              value={filters.group_id}
                              onChange={(v: any) => { updateFilters({ group_id: v }); applyFilters() }} />
                          </div>
                          <div className="filter-field">
                            <label className="input-label">{t('usage.type')}</label>
                            <Select options={requestTypeOptions}
                              value={filters.request_type}
                              onChange={(v: any) => { updateFilters({ request_type: v }); applyFilters() }} />
                          </div>
                          <button className="btn btn-secondary h-[var(--control-height)] gap-1.5 whitespace-nowrap"
                            type="button"
                            data-testid="usage-advanced-toggle"
                            aria-expanded={showAdvancedFilters}
                            onClick={() => setShowAdvancedFilters(v => !v)}>
                            <span>{showAdvancedFilters ? t('admin.usage.fewerFilters') : t('admin.usage.moreFilters')}</span>
                            {activeAdvancedCount > 0 && !showAdvancedFilters ? <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-md bg-primary-500/15 px-1 text-[11px] font-semibold tabular-nums text-primary-600 dark:text-primary-400"
                                data-testid="usage-advanced-count">{activeAdvancedCount}</span> : null}
                            <Icon className={cls(['transition-transform', showAdvancedFilters ? 'rotate-180' : ''])} name="chevronDown" size="sm" />
                          </button>
                        </div>}
                      <div className="usage-filter-actions flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto lg:ml-auto lg:flex-nowrap">
                        <button className="btn btn-secondary h-[var(--control-height)]"
                          type="button"
                          onClick={refreshData}
                          disabled={activeTab === 'errors' ? errorLoading : loading}>{t('common.refresh')}</button>
                        <button className="btn btn-secondary h-[var(--control-height)]" type="button" onClick={resetFilters}>{t('common.reset')}</button>
                        <div className="relative" ref={columnDropdownRef}>
                          <button className="btn btn-secondary h-[var(--control-height)] px-2 md:px-3"
                            type="button"
                            data-testid="usage-column-settings"
                            onClick={() => setShowColumnDropdown(v => !v)}
                            onKeyDown={($event: any) => { if ($event.key !== "Escape") return; $event.stopPropagation(); $event.preventDefault(); setShowColumnDropdown(false) }}
                            title={t('admin.users.columnSettings')}>
                            <Icon name="grid" size="sm" />
                            <span className="hidden md:inline">{t('admin.users.columnSettings')}</span>
                          </button>
                          <Portal><Fragment>{showColumnDropdown ? <div className="absolute right-0 top-full z-50 mt-1 max-h-80 w-48 space-y-0.5 overflow-y-auto border border-[var(--surface-edge)] p-1 shadow-lg surface-panel"
                                  data-testid="usage-column-menu"
                                  onClick={($event: any) => { $event.stopPropagation() }}
                                  onKeyDown={($event: any) => { if ($event.key !== "Escape") return; $event.stopPropagation(); $event.preventDefault(); setShowColumnDropdown(false) }}
                                  style={sty(columnDropdownStyle)}>
                                  {currentToggleableColumns.map((col) => (<button className="flex w-full items-center justify-between rounded-[var(--surface-radius-item)] px-3 py-2 text-left text-sm hover:surface-hover surface-control surface-muted"
                                      type="button"
                                      data-testid={`usage-column-toggle-${col.key}`}
                                      onClick={() => toggleCurrentColumn(col.key)}
                                      key={col.key}>
                                      <span>{col.label}</span>
                                      {isCurrentColumnVisible(col.key) ? <Icon className="text-primary-500" name="check" size="sm" /> : null}
                                    </button>))}
                                  <button className="w-full rounded-[var(--surface-radius-item)] border-t border-[var(--surface-edge)] px-3 py-2 text-left text-sm text-primary-600 hover:surface-hover surface-control"
                                    type="button"
                                    onClick={restoreRecommendedColumns}>{t('inspection.resetColumns')}</button>
                                </div> : null}</Fragment></Portal>
                        </div>
                        {activeTab !== 'errors' ? <button className="btn btn-primary h-[var(--control-height)]" type="button" onClick={exportToCSV} disabled={exporting}>{exporting ? t('usage.exporting') : t('usage.exportCsv')}</button> : null}
                      </div>
                    </div>
                    {activeTab !== 'errors' ? <div className="mt-2.5 border-t border-dashed border-[var(--surface-edge)] pt-2.5"
                        data-testid="usage-advanced-filters"
                        style={sty({ display: (showAdvancedFilters) ? undefined : 'none' })}>
                        <div className="usage-filter-fields filter-bar">
                          <div className="filter-field">
                            <label className="input-label">{t('usage.compactionFilter')}</label>
                            <Select options={compactionOptions}
                              value={filters.native_compaction_v2}
                              onChange={(v: any) => { updateFilters({ native_compaction_v2: v }); applyFilters() }} />
                          </div>
                          {subscriptionFeatureEnabled ? <div className="filter-field">
                              <label className="input-label">{t('admin.usage.billingType')}</label>
                              <Select options={billingTypeOptions}
                                value={filters.billing_type}
                                onChange={(v: any) => { updateFilters({ billing_type: v }); applyFilters() }} />
                            </div> : null}
                          <div className="filter-field">
                            <label className="input-label">{t('admin.usage.billingMode')}</label>
                            <Select options={billingModeOptions}
                              value={filters.billing_mode}
                              onChange={(v: any) => { updateFilters({ billing_mode: v }); applyFilters() }} />
                          </div>
                        </div>
                      </div> : null}
                  </div>
                </div>
                {activeTab === 'usage' ? <div className="workspace-body usage-history-workspace gap-4">
                    <UsageTable workspace
                      data={usageLogs}
                      loading={loading}
                      columns={visibleColumns}
                      serverSideSort={true}
                      showAccountBilling={false}
                      showUpstreamEndpoint={false}
                      modelMetadata
                      defaultSortKey="created_at"
                      defaultSortOrder="desc"
                      onSort={handleSort} />
                    <Pagination className="workspace-fixed"
                      page={pagination.page}
                      total={pagination.total}
                      pageSize={pagination.page_size}
                      onPageChange={handlePageChange}
                      onPageSizeChange={handlePageSizeChange} />
                  </div> : errorViewEnabled ? <UserErrorRequestsTable workspace
                    rows={errorRows}
                    total={errorTotal}
                    loading={errorLoading}
                    page={errorPage}
                    pageSize={errorPageSize}
                    visibleColumnKeys={errVisibleColumnKeys}
                    onSort={onErrorSort}
                    onPage={onErrorPage}
                    onPageSize={onErrorPageSize} /> : null}
              </section>
            </div>
    </>
  )
}
