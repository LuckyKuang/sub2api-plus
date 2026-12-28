import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { adminAPI } from '@/api/admin'
import { getUserBreakdown } from '@/api/admin/dashboard'
import usageAPI, { type AdminUsageQueryParams, type AdminUsageStatsResponse } from '@/api/admin/usage'
import { DataTable } from '@/components/common/DataTable'
import { DateRangePicker } from '@/components/common/DateRangePicker'
import { Icon } from '@/components/common/Icon'
import { Pagination, setPersistedPageSize } from '@/components/common/Pagination'
import { EmptyState } from '@/components/common/primitives'
import { UsageFilters } from '@/components/admin/usage/UsageFilters'
import { UsageTable, type UsageColumn } from '@/components/admin/usage/UsageTable'
import { saveAs } from 'file-saver'
import { useColumnPreferenceKey } from '@/composables/useColumnPreferenceKey'
import type { AdminUsageLog, AdminUser } from '@/types'
import { useAppStore } from '@/stores/app'
import UserBalanceHistoryModal from '@/components/admin/user/UserBalanceHistoryModal'
import UsageCleanupDialog from '@/components/admin/usage/UsageCleanupDialog'
import UsageExportProgress from '@/components/admin/usage/UsageExportProgress'
import ClientDisconnectEventsPanel from '@/components/admin/usage/ClientDisconnectEventsPanel'
import OpsErrorDetailModal from '@/views/admin/ops/components/OpsErrorDetailModal'
import { formatDateLocalInput, formatReasoningEffort } from '@/utils/format'
import { requestTypeToLegacyStream, resolveUsageRequestType } from '@/utils/usageRequestType'
import { averageTps, firstByteMs, strictFirstTokenMs, tpsNote } from '@/utils/usageTiming'
import { getConfiguredTableDefaultPageSize, normalizeTablePageSize } from '@/utils/tablePreferences'
import './usageView.css'

type DetailTab = 'usage' | 'errors' | 'ranking' | 'disconnects'
const ALWAYS_VISIBLE = ['user', 'created_at']

function last24HoursRange() {
  const end = new Date()
  const start = new Date(end.getTime() - 24 * 60 * 60 * 1000)
  return { start: formatDateLocalInput(start), end: formatDateLocalInput(end) }
}

function initialPageSize() {
  try {
    const stored = localStorage.getItem('table-page-size')
    if (stored !== null) {
      const parsed = Number(stored)
      if (Number.isFinite(parsed)) return normalizeTablePageSize(parsed)
    }
  } catch { /* storage optional */ }
  return normalizeTablePageSize(getConfiguredTableDefaultPageSize() || 20)
}

function initialRange(searchParams: URLSearchParams) {
  const fallback = last24HoursRange()
  return { start: searchParams.get('start_date') || fallback.start, end: searchParams.get('end_date') || fallback.end }
}

function initialUserId(searchParams: URLSearchParams) {
  const raw = searchParams.get('user_id')
  if (!raw) return undefined
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : undefined
}

export default function UsagePage() {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const initial = initialRange(searchParams)
  const [startDate, setStartDate] = useState(initial.start)
  const [endDate, setEndDate] = useState(initial.end)
  const [errorDatePreset, setErrorDatePreset] = useState<string | null>(searchParams.has('start_date') || searchParams.has('end_date') ? null : 'last24Hours')
  const [filters, setFilters] = useState<AdminUsageQueryParams>({
    user_id: initialUserId(searchParams), model: undefined, group_id: undefined, request_type: undefined,
    native_compaction_v2: null, billing_type: null, start_date: initial.start, end_date: initial.end,
  })
  const [pagination, setPagination] = useState({ page: 1, page_size: initialPageSize(), total: 0, totalIsLowerBound: false })
  const [sort, setSort] = useState<{ key: string; order: 'asc' | 'desc' }>({ key: 'created_at', order: 'desc' })
  const [usageLogs, setUsageLogs] = useState<AdminUsageLog[]>([])
  const [loading, setLoading] = useState(false)
  const [, setUsageStats] = useState<AdminUsageStatsResponse | null>(null)
  const [requestedModelStats, setRequestedModelStats] = useState<{ model: string }[]>([])
  const [activeTab, setActiveTab] = useState<DetailTab>('usage')
  const [showColumnMenu, setShowColumnMenu] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportProgress, setExportProgress] = useState({ show: false, progress: 0, current: 0, total: 0, estimatedTime: '' })
  const [disconnectFiltersHost, setDisconnectFiltersHost] = useState<HTMLElement | null>(null)
  const setDisconnectHost = useCallback((node: HTMLDivElement | null) => { setDisconnectFiltersHost(node) }, [])
  const [cleanupOpen, setCleanupOpen] = useState(false)
  const [balanceOpen, setBalanceOpen] = useState(false)
  const [balanceUser, setBalanceUser] = useState<AdminUser | null>(null)
  const [errorDetailShow, setErrorDetailShow] = useState(false)
  const [errorDetailId, setErrorDetailId] = useState<number | null>(null)
  const [errView, setErrView] = useState<'errors' | 'excluded' | 'all'>('errors')
  const [errRows, setErrRows] = useState<any[]>([])
  const [errTotal, setErrTotal] = useState(0)
  const [errLoading, setErrLoading] = useState(false)
  const [errPage, setErrPage] = useState(1)
  const [errPageSize, setErrPageSize] = useState(20)
  const [rankingMounted, setRankingMounted] = useState(false)
  const [disconnectMounted, setDisconnectMounted] = useState(false)
  const [rankingRows, setRankingRows] = useState<any[]>([])
  const columnRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const exportAbortRef = useRef<AbortController | null>(null)
  const exportLockRef = useRef(false)
  const statsSeq = useRef(0)
  const modelStatsSeq = useRef(0)
  const errorSeq = useRef(0)
  const rankingSeq = useRef(0)

  const DEFAULT_HIDDEN_COLUMNS = ['api_key', 'billing_mode', 'request_id', 'session_id', 'ip_address', 'service_tier']
  const LEGACY_HIDDEN_COLUMNS_KEY = useColumnPreferenceKey('admin-usage-restored-v2-hidden-columns')
  const HIDDEN_COLUMNS_KEY = useColumnPreferenceKey('admin-usage-native-v3-hidden-columns')
  const ERR_ALWAYS_VISIBLE = ['user', 'status', 'created_at']
  const ERR_DEFAULT_HIDDEN_COLUMNS = ['api_key', 'platform', 'endpoint', 'group', 'type', 'user_agent', 'client_ip', 'actions']
  const ERR_HIDDEN_COLUMNS_KEY = useColumnPreferenceKey('usage-error-hidden-columns')

  const allColumns: UsageColumn[] = useMemo(() => [
    { key: 'user', label: t('admin.usage.user'), sortable: false, sticky: 'left' },
    { key: 'api_key', label: t('usage.apiKeyFilter'), sortable: false, sticky: 'left' },
    { key: 'account', label: t('admin.usage.account'), sortable: false, sticky: 'left' },
    { key: 'model', label: t('usage.model'), sortable: true },
    { key: 'service_tier', label: t('admin.usage.serviceTier'), sortable: false },
    { key: 'endpoint', label: t('usage.endpoint'), sortable: false },
    { key: 'group', label: t('admin.usage.group'), sortable: false },
    { key: 'stream', label: t('usage.type'), sortable: false },
    { key: 'billing_mode', label: t('admin.usage.billingMode'), sortable: false },
    { key: 'tokens', label: t('usage.tokens'), sortable: false },
    { key: 'cost', label: t('usage.cost'), sortable: false },
    { key: 'latency', label: t('usage.latency'), sortable: false },
    { key: 'created_at', label: t('usage.time'), sortable: true },
    { key: 'request_id', label: t('admin.usage.requestId'), sortable: false },
    { key: 'session_id', label: t('usage.sessionId'), sortable: false },
    { key: 'ip_address', label: t('admin.usage.ipAddress'), sortable: false },
    { key: 'outbound', label: t('admin.usage.outbound'), sortable: false },
  ], [t])

  const errAllColumns = useMemo(() => [
    { key: 'user', label: t('admin.ops.errorLog.user') },
    { key: 'api_key', label: t('admin.ops.errorLog.apiKey') },
    { key: 'account', label: t('admin.ops.errorLog.account') },
    { key: 'platform', label: t('admin.ops.errorLog.platform') },
    { key: 'model', label: t('admin.ops.errorLog.model') },
    { key: 'endpoint', label: t('admin.ops.errorLog.endpoint') },
    { key: 'group', label: t('admin.ops.errorLog.group') },
    { key: 'type', label: t('admin.ops.errorLog.type') },
    { key: 'category', label: t('usage.errors.category') },
    { key: 'status', label: t('admin.ops.errorLog.status') },
    { key: 'message', label: t('admin.ops.errorLog.message') },
    { key: 'created_at', label: t('admin.ops.errorLog.time') },
    { key: 'user_agent', label: t('usage.userAgent') },
    { key: 'client_ip', label: t('admin.ops.errorLog.ip') },
    { key: 'actions', label: t('admin.ops.errorLog.action') },
  ], [t])

  const [hiddenColumns, setHiddenColumns] = useState<Set<string>>(() => {
    try {
      let saved = localStorage.getItem(HIDDEN_COLUMNS_KEY)
      if (!saved) {
        const legacy = localStorage.getItem(LEGACY_HIDDEN_COLUMNS_KEY)
        if (legacy) {
          const values: unknown = JSON.parse(legacy)
          if (Array.isArray(values)) {
            saved = JSON.stringify([...new Set([...values.filter((key): key is string => typeof key === 'string' && key !== 'reasoning_effort' && key !== 'user_agent'), 'service_tier'])])
            localStorage.setItem(HIDDEN_COLUMNS_KEY, saved)
          }
        }
      }
      const keys = saved ? (JSON.parse(saved) as string[]) : DEFAULT_HIDDEN_COLUMNS
      return new Set(Array.isArray(keys) ? keys : DEFAULT_HIDDEN_COLUMNS)
    } catch { return new Set(DEFAULT_HIDDEN_COLUMNS) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  })

  const [errHiddenColumns, setErrHiddenColumns] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem(ERR_HIDDEN_COLUMNS_KEY)
      const keys = saved ? (JSON.parse(saved) as string[]) : ERR_DEFAULT_HIDDEN_COLUMNS
      return new Set(Array.isArray(keys) ? keys : ERR_DEFAULT_HIDDEN_COLUMNS)
    } catch { return new Set(ERR_DEFAULT_HIDDEN_COLUMNS) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  })

  const visibleColumns = useMemo(() => allColumns.filter(column => ALWAYS_VISIBLE.includes(column.key) || !hiddenColumns.has(column.key)), [allColumns, hiddenColumns])
  const modelNameOptions = useMemo(() => Array.from(new Set(requestedModelStats.map(item => item.model).filter(Boolean))).sort(), [requestedModelStats])

  const buildListParams = useCallback((page: number, pageSize: number, exactTotal: boolean): AdminUsageQueryParams => {
    const requestType = filters.request_type
    const legacyStream = requestType ? requestTypeToLegacyStream(requestType) : filters.stream
    return {
      page, page_size: pageSize, exact_total: exactTotal, ...filters,
      stream: legacyStream === null ? undefined : legacyStream,
      sort_by: sort.key, sort_order: sort.order,
    }
  }, [filters, sort])

  const loadLogs = useCallback(async () => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    try {
      const res = await usageAPI.list(buildListParams(pagination.page, pagination.page_size, false), { signal: controller.signal })
      if (!controller.signal.aborted) {
        setUsageLogs(res.items)
        setPagination(current => ({ ...current, total: res.total, totalIsLowerBound: res.total_is_lower_bound === true }))
      }
    } catch (error) {
      const name = (error as { name?: string; code?: string })?.name
      const code = (error as { code?: string })?.code
      if (name !== 'AbortError' && name !== 'CanceledError' && code !== 'ERR_CANCELED') console.error('Failed to load usage logs:', error)
    } finally {
      if (abortRef.current === controller) setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildListParams, pagination.page, pagination.page_size])

  const loadStats = useCallback(async (force = false, listParams?: AdminUsageQueryParams) => {
    const sequence = ++statsSeq.current
    try {
      const requestType = filters.request_type
      const legacyStream = requestType ? requestTypeToLegacyStream(requestType) : filters.stream
      const stats = await usageAPI.getStats({
        ...(listParams ?? filters), stream: legacyStream === null ? undefined : legacyStream,
        ...(force ? { nocache: 1 } : {}),
      } as any)
      if (sequence === statsSeq.current) setUsageStats(stats)
    } catch (error) { if (sequence === statsSeq.current) console.error('Failed to load usage stats:', error) }
  }, [filters])

  const loadModelStats = useCallback(async () => {
    const sequence = ++modelStatsSeq.current
    try {
      const requestType = filters.request_type
      const legacyStream = requestType ? requestTypeToLegacyStream(requestType) : filters.stream
      const response = await adminAPI.dashboard.getModelStats({
        start_date: filters.start_date || startDate, end_date: filters.end_date || endDate,
        user_id: filters.user_id, model: filters.model, api_key_id: filters.api_key_id,
        account_id: filters.account_id, group_id: filters.group_id, request_type: requestType,
        stream: legacyStream === null ? undefined : legacyStream,
        native_compaction_v2: filters.native_compaction_v2, billing_type: filters.billing_type,
        upstream_model_mismatch: filters.upstream_model_mismatch, model_source: 'requested',
      } as any)
      if (sequence === modelStatsSeq.current) setRequestedModelStats(response.models || [])
    } catch (error) {
      if (sequence !== modelStatsSeq.current) return
      console.error('Failed to load model stats:', error); setRequestedModelStats([])
    }
  }, [filters, startDate, endDate])

  const toRFC3339 = (date: string | undefined, endOfDay = false): string | undefined =>
    date ? new Date(date + (endOfDay ? 'T23:59:59.999' : 'T00:00:00')).toISOString() : undefined

  const loadAdminErrors = useCallback(async () => {
    const sequence = ++errorSeq.current
    setErrLoading(true)
    try {
      const resp = await adminAPI.ops.listRequestErrors({
        page: errPage, page_size: errPageSize, view: errView,
        time_range: errorDatePreset === 'last24Hours' ? '24h' : undefined,
        start_time: errorDatePreset === 'last24Hours' ? undefined : toRFC3339(filters.start_date),
        end_time: errorDatePreset === 'last24Hours' ? undefined : toRFC3339(filters.end_date, true),
        user_id: filters.user_id ?? undefined, api_key_id: filters.api_key_id ?? undefined,
        account_id: filters.account_id ?? undefined, group_id: filters.group_id ?? undefined,
        model: filters.model || undefined, phase: (filters as any).error_phase || undefined,
        category: (filters as any).error_category || undefined,
        status_codes: (filters as any).status_code != null ? String((filters as any).status_code) : undefined,
        sort_by: 'created_at', sort_order: 'desc',
      } as any)
      if (sequence !== errorSeq.current) return
      setErrRows(resp.items || [])
      setErrTotal(resp.total || 0)
    } catch (error) {
      if (sequence !== errorSeq.current) return
      console.error('Failed to load admin errors:', error)
      useAppStore.getState().showError(t('usage.errors.failedToLoad'))
    } finally { if (sequence === errorSeq.current) setErrLoading(false) }
  }, [errPage, errPageSize, errView, filters, errorDatePreset])

  const loadRanking = useCallback(async () => {
    const sequence = ++rankingSeq.current
    try {
      const response = await getUserBreakdown({
        start_date: filters.start_date || startDate, end_date: filters.end_date || endDate,
        user_id: filters.user_id, api_key_id: filters.api_key_id, account_id: filters.account_id,
        group_id: filters.group_id, request_type: filters.request_type,
        native_compaction_v2: filters.native_compaction_v2, billing_type: filters.billing_type,
        model: filters.model, sort_by: 'total_tokens', sort_order: 'desc', limit: 100,
      } as any)
      if (sequence === rankingSeq.current) setRankingRows((response as any).items || (response as any).users || (response as any).breakdown || [])
    } catch { if (sequence === rankingSeq.current) setRankingRows([]) }
  }, [filters, startDate, endDate])

  const applyFilters = useCallback((nextFilters: AdminUsageQueryParams, nextActiveTab: DetailTab = activeTab) => {
    setFilters(nextFilters)
    setPagination(current => ({ ...current, page: 1 }))
    setErrPage(1)
    if (nextActiveTab !== 'errors') {
      // A pending response must not repopulate the hidden tab under new filters.
      errorSeq.current++
      setErrLoading(false)
      setErrRows([])
      setErrTotal(0)
    }
  }, [activeTab])

  const refreshData = () => {
    const params = buildListParams(pagination.page, pagination.page_size, false)
    void loadStats(true, params); void loadModelStats()
    if (activeTab === 'errors') void loadAdminErrors()
    if (activeTab === 'ranking') void loadRanking()
    void loadLogs()
  }

  const resetFilters = () => {
    const range = last24HoursRange()
    setErrorDatePreset('last24Hours')
    setStartDate(range.start); setEndDate(range.end)
    applyFilters({ start_date: range.start, end_date: range.end, request_type: undefined, native_compaction_v2: null, billing_type: null, billing_mode: undefined })
  }

  const onDateRangeChange = (range: { startDate: string; endDate: string; preset: string | null }) => {
    setErrorDatePreset(range.preset)
    setStartDate(range.startDate); setEndDate(range.endDate)
    applyFilters({ ...filters, start_date: range.startDate, end_date: range.endDate })
  }

  useEffect(() => { void loadLogs() }, [loadLogs])
  useEffect(() => { void loadStats(); void loadModelStats() }, [loadStats, loadModelStats])
  useEffect(() => { if (activeTab === 'errors') void loadAdminErrors() }, [activeTab, loadAdminErrors])
  useEffect(() => { if (activeTab === 'ranking' && rankingMounted) void loadRanking() }, [activeTab, rankingMounted, loadRanking])

  useEffect(() => {
    if (searchParams.has('record')) {
      const next = new URLSearchParams(searchParams)
      next.delete('record')
      setSearchParams(next, { replace: true })
    }
    // Route-derived state is initialized before the first query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!showColumnMenu) return
    const outside = (event: MouseEvent) => {
      if (columnRef.current && !columnRef.current.contains(event.target as HTMLElement)) setShowColumnMenu(false)
    }
    document.addEventListener('click', outside)
    return () => document.removeEventListener('click', outside)
  }, [showColumnMenu])

  useEffect(() => () => {
    errorSeq.current++
    abortRef.current?.abort()
    exportAbortRef.current?.abort()
  }, [])

  const toggleColumn = (key: string) => {
    setHiddenColumns(current => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key); else next.add(key)
      try { localStorage.setItem(HIDDEN_COLUMNS_KEY, JSON.stringify([...next])) } catch { /* storage */ }
      return next
    })
  }
  const toggleErrColumn = (key: string) => {
    setErrHiddenColumns(current => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key); else next.add(key)
      try { localStorage.setItem(ERR_HIDDEN_COLUMNS_KEY, JSON.stringify([...next])) } catch { /* storage */ }
      return next
    })
  }
  const restoreRecommendedColumns = () => {
    const errors = activeTab === 'errors'
    if (errors) {
      const next = new Set(ERR_DEFAULT_HIDDEN_COLUMNS)
      setErrHiddenColumns(next)
      try { localStorage.setItem(ERR_HIDDEN_COLUMNS_KEY, JSON.stringify([...next])) } catch { /* storage */ }
    } else {
      const next = new Set(DEFAULT_HIDDEN_COLUMNS)
      setHiddenColumns(next)
      try { localStorage.setItem(HIDDEN_COLUMNS_KEY, JSON.stringify([...next])) } catch { /* storage */ }
    }
  }

  const detailTabs: { key: DetailTab; label: string; icon: 'document' | 'exclamationTriangle' | 'chart' | 'shield' }[] = [
    { key: 'usage', label: t('usage.tabs.usage'), icon: 'document' },
    { key: 'errors', label: t('usage.tabs.errors'), icon: 'exclamationTriangle' },
    { key: 'ranking', label: t('usage.tabs.ranking'), icon: 'chart' },
    { key: 'disconnects', label: t('usage.tabs.disconnects'), icon: 'shield' },
  ]

  const switchTab = (tab: DetailTab) => {
    setActiveTab(tab)
    if (tab === 'ranking') setRankingMounted(true)
    if (tab === 'disconnects') setDisconnectMounted(true)
  }

  const currentToggleableColumns = activeTab === 'errors'
    ? errAllColumns.filter(column => !ERR_ALWAYS_VISIBLE.includes(column.key))
    : allColumns.filter(column => !ALWAYS_VISIBLE.includes(column.key))
  const isCurrentColumnVisible = (key: string) => activeTab === 'errors' ? !errHiddenColumns.has(key) : !hiddenColumns.has(key)
  const toggleCurrentColumn = (key: string) => activeTab === 'errors' ? toggleErrColumn(key) : toggleColumn(key)

  const handleUserClick = async (userId: number) => {
    try {
      const user = await adminAPI.users.getById(userId, true)
      setBalanceUser(user)
      setBalanceOpen(true)
    } catch {
      useAppStore.getState().showError(t('admin.usage.failedToLoadUser'))
    }
  }

  const handleRankingSelectUser = (userId: number) => {
    setActiveTab('usage')
    applyFilters({ ...filters, user_id: userId }, 'usage')
  }

  const getRequestTypeLabel = (log: AdminUsageLog) => {
    const requestType = resolveUsageRequestType(log)
    const labels: Record<string, string> = { cyber: 'usage.cyber', live: 'usage.live', ws_v2: 'usage.ws', stream: 'usage.stream', sync: 'usage.sync' }
    return t(labels[requestType] || 'usage.unknown')
  }

  const exportToExcel = async () => {
    if (exportLockRef.current) return
    exportLockRef.current = true
    setExporting(true)
    setExportProgress({ show: true, progress: 0, current: 0, total: 0, estimatedTime: '' })
    const controller = new AbortController()
    exportAbortRef.current = controller
    const exportParams = buildListParams(1, 100, true)
    try {
      const XLSX = await import('xlsx')
      const headers = [t('usage.time'), t('admin.usage.user'), t('usage.apiKeyFilter'), t('admin.usage.account'), t('usage.requestedModel'), t('usage.sentUpstreamModel'), t('usage.upstreamResponseModel'), t('usage.upstreamModelMismatch'), t('usage.requestedReasoningEffort'), t('usage.reasoningEffort'), t('admin.usage.group'), t('usage.inboundEndpoint'), t('usage.upstreamEndpoint'), t('usage.type'), t('admin.usage.inputTokens'), t('admin.usage.outputTokens'), t('admin.usage.cacheReadTokens'), t('admin.usage.cacheCreationTokens'), t('admin.usage.inputCost'), t('admin.usage.outputCost'), t('usage.imageInputCost'), t('usage.imageOutputCost'), t('admin.usage.cacheReadCost'), t('admin.usage.cacheCreationCost'), t('usage.rate'), t('usage.accountMultiplier'), t('usage.original'), t('usage.userBilled'), t('usage.accountBilled'), t('usage.latencyFirstByte'), t('usage.latencyFirstToken'), t('usage.latencyFirstOutput'), t('usage.latencyFirstOutputKind'), t('usage.duration'), t('usage.averageTps'), t('usage.averageTpsNote'), t('admin.usage.requestId'), t('usage.sessionId'), t('usage.userAgent'), t('admin.usage.ipAddress')]
      const rows: unknown[][] = []
      let total = pagination.total
      let exportedCount = 0
      for (let page = 1; ; page += 1) {
        const res = await usageAPI.list({ ...exportParams, page }, { signal: controller.signal })
        if (controller.signal.aborted) return
        if (page === 1) {
          total = res.total
          setExportProgress(current => ({ ...current, total }))
          if (res.snapshot_max_id != null) exportParams.snapshot_max_id = res.snapshot_max_id
        }
        const pageItems = res.items || []
        rows.push(...pageItems.map((log: AdminUsageLog) => [
          log.created_at, log.user?.email || '', log.api_key?.name || '', log.account?.name || '', log.model,
          log.upstream_model || log.model, log.upstream_response_model || '', log.upstream_model_mismatch == null ? '' : t(log.upstream_model_mismatch ? 'common.yes' : 'common.no'), formatReasoningEffort(log.reasoning_effort), formatReasoningEffort(log.upstream_reasoning_effort || log.reasoning_effort), log.group?.name || '',
          log.inbound_endpoint || '', log.upstream_endpoint || '', getRequestTypeLabel(log),
          log.input_tokens, log.output_tokens, log.cache_read_tokens, log.cache_creation_tokens,
          log.input_cost ?? 0, log.output_cost ?? 0, log.image_input_cost ?? 0, log.image_output_cost ?? 0,
          log.cache_read_cost ?? 0, log.cache_creation_cost ?? 0,
          log.rate_multiplier?.toPrecision(4) || '1.00', (log.account_rate_multiplier ?? 1).toPrecision(4),
          log.total_cost?.toFixed(6) || '0.000000', log.actual_cost?.toFixed(6) || '0.000000',
          ((log.account_stats_cost ?? log.total_cost ?? 0) * (log.account_rate_multiplier ?? 1)).toFixed(6),
          firstByteMs(log) ?? '', strictFirstTokenMs(log) ?? '', log.first_output_ms ?? '', log.first_output_kind ?? '', log.duration_ms ?? '', averageTps(log) ?? '', tpsNote(log) ? t(tpsNote(log)!) : '',
          log.request_id || '', log.session_id || '', log.user_agent || '', log.ip_address || '',
        ]))
        exportedCount += pageItems.length
        setExportProgress(current => ({
          ...current,
          current: exportedCount,
          progress: total > 0 ? Math.min(100, Math.round(exportedCount / total * 100)) : 0,
        }))
        if (exportedCount >= total || pageItems.length < 100) break
      }
      const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Usage')
      // Use `type: 'buffer'` with ZIP compression so SheetJS returns a Uint8Array
      // directly in browsers without routing through an intermediate binary string array.
      const workbookBytes = XLSX.write(wb, {
        bookType: 'xlsx',
        type: 'buffer',
        compression: true
      })
      saveAs(
        new Blob([workbookBytes], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        }),
        `usage_${exportParams.start_date}_to_${exportParams.end_date}.xlsx`
      )
      useAppStore.getState().showSuccess(t('usage.exportSuccess'))
    } catch (error) {
      if (!controller.signal.aborted) {
        console.error('Failed to export:', error)
        useAppStore.getState().showError(t('usage.exportFailed'))
      }
    } finally {
      if (exportAbortRef.current === controller) {
        exportAbortRef.current = null
        exportLockRef.current = false
        setExporting(false)
        setExportProgress(current => ({ ...current, show: false }))
      }
    }
  }

  const errVisibleBase = errAllColumns.filter(column => ERR_ALWAYS_VISIBLE.includes(column.key) || !errHiddenColumns.has(column.key))
  const errVisibleColumns = [...errVisibleBase.filter(column => column.key === 'created_at'), ...errVisibleBase.filter(column => column.key !== 'created_at')]

  return <>
    <div className="workspace-page usage-workspace">
      <div className="usage-query-card card workspace-fixed flex flex-col gap-3 px-5 py-3" data-testid="usage-query-card">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="usage-detail-tabs card-tabs" role="tablist" aria-label={t('usage.tabs.usage')}>
            {detailTabs.map(tab => <button key={tab.key} data-tab={tab.key} type="button" role="tab"
              aria-selected={activeTab === tab.key} data-testid="usage-detail-tab" className="card-tab"
              onClick={() => switchTab(tab.key)}>
              <Icon name={tab.icon} size="sm" />
              {tab.label}
            </button>)}
          </div>
          <div style={{ display: activeTab === 'disconnects' ? 'none' : undefined }}
            className="filter-bar min-w-0 items-center justify-end max-lg:w-full" data-testid="usage-range-conditions">
            <div className="filter-pair">
              <span className="text-sm font-medium surface-muted">{t('admin.dashboard.timeRange')}:</span>
              <div className="filter-field filter-field--date">
                <DateRangePicker startDate={startDate} endDate={endDate} onChange={onDateRangeChange} />
              </div>
            </div>
          </div>
          {activeTab === 'disconnects' ? <p data-testid="usage-disconnect-hint" className="text-xs surface-muted">
            {t('admin.usage.disconnectEvents.conciseHint')}
          </p> : null}
        </div>

        <div className="usage-record-controls border-t border-[var(--surface-edge)] pt-3">
          {activeTab !== 'disconnects' ? <UsageFilters
            className="workspace-fixed"
            filters={{ ...filters, start_date: startDate, end_date: endDate }}
            onChange={next => applyFilters(next)}
            onRefresh={refreshData}
            onReset={resetFilters}
            onCleanup={() => setCleanupOpen(true)}
            onExport={() => void exportToExcel()}
            exporting={exporting}
            startDate={startDate}
            endDate={endDate}
            modelOptions={modelNameOptions}
            mode={activeTab as 'usage' | 'errors' | 'ranking'}
            errorView={errView}
            onErrorViewChange={view => { if (errView === view) return; setErrView(view); setErrPage(1) }}
            afterReset={activeTab !== 'ranking' ? <div ref={columnRef} className="relative">
              <button data-testid="usage-column-settings" onClick={() => setShowColumnMenu(value => !value)}
                onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); setShowColumnMenu(false) } }}
                className="btn btn-secondary px-2 md:px-3" title={t('admin.users.columnSettings')}>
                <svg className="h-4 w-4 md:mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m6-15v15m-10.875 0h15.75c.621 0 1.125-.504 1.125-1.125V5.625c0-.621-.504-1.125-1.125-1.125H4.125C3.504 4.5 3 5.004 3 5.625v12.75c0 .621.504 1.125 1.125 1.125z" />
                </svg>
                <span className="hidden md:inline">{t('admin.users.columnSettings')}</span>
              </button>
              {showColumnMenu ? <div className="absolute right-0 top-full z-50 mt-1 max-h-80 w-48 space-y-0.5 overflow-y-auto border border-[var(--surface-edge)] p-1 shadow-lg surface-panel"
                data-testid="usage-column-menu" onClick={event => event.stopPropagation()}>
                {currentToggleableColumns.map(column => <button key={column.key} data-testid={`usage-column-toggle-${column.key}`}
                  onClick={() => toggleCurrentColumn(column.key)}
                  className="flex w-full items-center justify-between rounded-[var(--surface-radius-item)] px-3 py-2 text-left text-sm hover:surface-hover surface-control surface-muted">
                  <span>{column.label}</span>
                  {isCurrentColumnVisible(column.key) ? <Icon name="check" size="sm" className="text-primary-500" strokeWidth={2} /> : null}
                </button>)}
                <button type="button" className="w-full rounded-[var(--surface-radius-item)] border-t border-[var(--surface-edge)] px-3 py-2 text-left text-sm text-primary-600 hover:surface-hover surface-control" onClick={restoreRecommendedColumns}>{t('inspection.resetColumns')}</button>
              </div> : null}
            </div> : null}
          /> : <div ref={setDisconnectHost} data-testid="usage-disconnect-filters-host" />}
        </div>
      </div>

      <div className="workspace-body usage-records-workspace" data-testid="usage-records-panel">
        <div style={{ display: activeTab === 'usage' ? undefined : 'none' }} className="workspace-body usage-history-workspace gap-4">
          <UsageTable workspace modelMetadata showServiceTier data={usageLogs} loading={loading} columns={visibleColumns}
            serverSideSort defaultSortKey="created_at" defaultSortOrder="desc"
            onSort={(key, order) => { setSort({ key, order }); setPagination(current => ({ ...current, page: 1 })) }}
            onUserClick={(userId) => { void handleUserClick(userId) }} />
          <Pagination className="workspace-fixed" total={pagination.total} totalIsLowerBound={pagination.totalIsLowerBound} page={pagination.page} pageSize={pagination.page_size}
            onPageChange={page => setPagination(current => ({ ...current, page }))}
            onPageSizeChange={size => { setPersistedPageSize(size); setPagination(current => ({ ...current, page: 1, page_size: size })) }} />
        </div>

        <div style={{ display: activeTab === 'errors' ? undefined : 'none' }} className="workspace-body usage-errors-workspace gap-4">
          <div className="card overflow-hidden workspace-table-card workspace-shell">
            <div className="min-w-0 workspace-body !gap-0">
              <DataTable
                className="workspace-table-viewport"
                loading={errLoading}
                columns={errVisibleColumns.map(column => ({
                  key: column.key, label: column.label,
                  render: (row: any) => {
                    if (column.key === 'user') return <div className="text-sm"><span className="font-medium">{row.user?.email || '-'}</span><span className="ml-1 surface-muted">#{row.user_id}</span></div>
                    if (column.key === 'status') return <span className="text-sm">{row.status_code}</span>
                    if (column.key === 'created_at') return <span className="text-sm surface-muted">{row.created_at}</span>
                    if (column.key === 'message') return <span className="text-sm">{row.message}</span>
                    if (column.key === 'actions') return <button type="button" className="table-action" onClick={() => { setErrorDetailId(row.id); setErrorDetailShow(true) }}>{t('admin.ops.errorLog.details')}</button>
                    return <span className="text-sm surface-muted">{row[column.key] ?? '-'}</span>
                  },
                })) as any}
                data={errRows}
                rowKey="id"
                emptyState={<EmptyState size="sm" title={t('common.noData')} description={t('admin.ops.errorLog.noErrors', { defaultValue: '该窗口内暂无错误。' })} />}
              />
              <Pagination className="workspace-fixed" total={errTotal} page={errPage} pageSize={errPageSize}
                onPageChange={page => setErrPage(page)}
                onPageSizeChange={size => { setErrPageSize(size); setPersistedPageSize(size); setErrPage(1) }} />
            </div>
          </div>
        </div>

        {rankingMounted ? <div style={{ display: activeTab === 'ranking' ? undefined : 'none' }} className="card workspace-table-card workspace-shell workspace-body !gap-0">
          <div className="card overflow-hidden">
            <div className="p-4 text-sm surface-muted">{t('admin.usage.tokenRanking.subtitle')}</div>
            <DataTable columns={[
              { key: 'user', label: t('admin.usage.tokenRanking.columns.user'), render: (row: any) => <button type="button" className="table-action" onClick={() => handleRankingSelectUser(row.user_id ?? row.id)}>{row.email || row.user_email || row.user?.email || `#${row.user_id ?? row.id}`}</button> },
              { key: 'requests', label: t('admin.usage.tokenRanking.columns.requests'), render: (row: any) => row.request_count ?? row.requests ?? 0 },
              { key: 'total_tokens', label: t('admin.usage.tokenRanking.columns.totalTokens'), render: (row: any) => (row.total_tokens ?? 0).toLocaleString() },
            ]} data={rankingRows} rowKey={row => row.user_id ?? row.id} emptyState={<EmptyState size="sm" title={t('admin.usage.tokenRanking.subtitle')} description={t('admin.usage.tokenRanking.emptyDescription')} />} />
          </div>
        </div> : null}

        {disconnectMounted ? <div style={{ display: activeTab === 'disconnects' ? undefined : 'none' }} className="card workspace-table-card workspace-shell workspace-body !gap-0">
          <ClientDisconnectEventsPanel workspace filtersTarget={disconnectFiltersHost} />
        </div> : null}
      </div>
    </div>

    <UsageExportProgress
      show={exportProgress.show}
      progress={exportProgress.progress}
      current={exportProgress.current}
      total={exportProgress.total}
      estimatedTime={exportProgress.estimatedTime}
      onCancel={() => exportAbortRef.current?.abort()}
    />
    <UsageCleanupDialog show={cleanupOpen} filters={filters} modelOptions={modelNameOptions} startDate={startDate} endDate={endDate} onClose={() => setCleanupOpen(false)} />
    <UserBalanceHistoryModal show={balanceOpen} user={balanceUser} hideActions onClose={() => { setBalanceOpen(false); setBalanceUser(null) }} />
    <OpsErrorDetailModal show={errorDetailShow} errorId={errorDetailId} errorType="request" onUpdateShow={(value: boolean) => setErrorDetailShow(value)} onBack={() => setErrorDetailShow(false)} />
  </>
}
