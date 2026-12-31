/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls, sty } from '@/utils/classNames'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { opsAPI, type OpsRuntimeLogConfig, type OpsSystemLog, type OpsSystemLogSinkHealth } from '@/api/admin/ops'
import { useAppStore } from '@/stores/app'
import { extractApiErrorMessage } from '@/utils/apiError'
import { Select } from '@/components/common/Select'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { Pagination } from '@/components/common/Pagination'
import { Dialog as BaseDialog } from '@/components/common/overlay'

interface Props {
  platformFilter?: string
  refreshToken?: number

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

interface SystemLogFilters {
  time_range: '5m' | '30m' | '1h' | '6h' | '24h' | '7d' | '30d'
  start_time: string
  end_time: string
  host: string
  level: string
  component: string
  request_id: string
  client_request_id: string
  user_id: string
  api_key_id: string
  account_id: string
  platform: string
  model: string
  q: string
}

function defaultFilters(): SystemLogFilters {
  return {
    time_range: '1h',
    start_time: '',
    end_time: '',
    host: '',
    level: '',
    component: '',
    request_id: '',
    client_request_id: '',
    user_id: '',
    api_key_id: '',
    account_id: '',
    platform: '',
    model: '',
    q: ''
  }
}

function toRuntimeConfig(cfg: OpsRuntimeLogConfig): OpsRuntimeLogConfig {
  return {
    level: cfg.level,
    persist_access_logs: cfg.persist_access_logs,
    enable_sampling: cfg.enable_sampling,
    sampling_initial: cfg.sampling_initial,
    sampling_thereafter: cfg.sampling_thereafter,
    caller: cfg.caller,
    stacktrace_level: cfg.stacktrace_level,
    retention_days: cfg.retention_days
  }
}

const runtimeLevelOptions = [
  { value: 'debug', label: 'debug' },
  { value: 'info', label: 'info' },
  { value: 'warn', label: 'warn' },
  { value: 'error', label: 'error' }
]

const stacktraceLevelOptions = [
  { value: 'none', label: 'none' },
  { value: 'error', label: 'error' },
  { value: 'fatal', label: 'fatal' }
]

const timeRangeOptions = [
  { value: '5m', label: '5m' },
  { value: '30m', label: '30m' },
  { value: '1h', label: '1h' },
  { value: '6h', label: '6h' },
  { value: '24h', label: '24h' },
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' }
]

export default function OpsSystemLogTable(rawProps: Props) {
  const platformFilter = rawProps.platformFilter ?? ''
  const refreshToken = rawProps.refreshToken ?? 0
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t

  // 与 DataTable 一致：< 768px 切换为卡片视图，避免宽表在移动端被截断。
  const isDesktopViewport = useMediaQuery('(min-width: 768px)')

  const [loading, setLoading] = useState(false)
  const [logs, setLogs] = useState<OpsSystemLog[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const [health, setHealth] = useState<OpsSystemLogSinkHealth>({
    queue_depth: 0,
    queue_capacity: 0,
    dropped_count: 0,
    write_failed_count: 0,
    written_count: 0,
    avg_write_delay_ms: 0
  })

  const [runtimeLoading, setRuntimeLoading] = useState(false)
  const [runtimeSaving, setRuntimeSaving] = useState(false)
  const runtimeSavingRef = useRef(false)
  const [showRuntimeConfigDialog, setShowRuntimeConfigDialog] = useState(false)
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false)
  const [runtimeConfig, setRuntimeConfig] = useState<OpsRuntimeLogConfig>({
    level: 'info',
    persist_access_logs: false,
    enable_sampling: false,
    sampling_initial: 100,
    sampling_thereafter: 100,
    caller: true,
    stacktrace_level: 'error',
    retention_days: 30
  })

  const [filters, setFilters] = useState<SystemLogFilters>(defaultFilters)
  const filtersRef = useRef(filters)
  filtersRef.current = filters
  const pageRef = useRef(page)
  pageRef.current = page
  const pageSizeRef = useRef(pageSize)
  pageSizeRef.current = pageSize

  function updateFilter<K extends keyof SystemLogFilters>(key: K, value: SystemLogFilters[K]) {
    const next = { ...filtersRef.current, [key]: value }
    filtersRef.current = next
    setFilters(next)
  }

  function replaceFilters(next: SystemLogFilters) {
    filtersRef.current = next
    setFilters(next)
  }

  function updatePage(next: number) {
    pageRef.current = next
    setPage(next)
  }

  function updatePageSize(next: number) {
    pageSizeRef.current = next
    setPageSize(next)
  }

  const filterLevelOptions = [
    { value: '', label: t('admin.ops.systemLogs.all') },
    { value: 'debug', label: 'debug' },
    { value: 'info', label: 'info' },
    { value: 'warn', label: 'warn' },
    { value: 'error', label: 'error' }
  ]

  const levelBadgeClass = (level: string) => {
    const v = String(level || '').toLowerCase()
    if (v === 'error' || v === 'fatal') return 'bg-rose-100/[0.15] text-rose-700 dark:bg-rose-900/30 dark:text-rose-300'
    if (v === 'warn' || v === 'warning') return 'bg-amber-100/[0.15] text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
    if (v === 'debug') return 'border border-[var(--surface-edge)] text-slate-700 dark:text-slate-300'
    return 'bg-indigo-100/[0.15] text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300'
  }

  const formatTime = (value: string) => {
    if (!value) return '-'
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) return value
    return d.toLocaleString()
  }

  const getExtraString = (extra: Record<string, any> | undefined, key: string) => {
    if (!extra) return ''
    const v = extra[key]
    if (v == null) return ''
    if (typeof v === 'string') return v.trim()
    if (typeof v === 'number' || typeof v === 'boolean') return String(v)
    return ''
  }

  const formatSystemLogDetail = (row: OpsSystemLog) => {
    const parts: string[] = []
    const msg = String(row.message || '').trim()
    if (msg) parts.push(msg)

    const extra = row.extra || {}
    const statusCode = getExtraString(extra, 'status_code')
    const latencyMs = getExtraString(extra, 'latency_ms')
    const method = getExtraString(extra, 'method')
    const path = getExtraString(extra, 'path')
    const clientIP = getExtraString(extra, 'client_ip')
    const protocol = getExtraString(extra, 'protocol')

    const accessParts: string[] = []
    if (statusCode) accessParts.push(`status=${statusCode}`)
    if (latencyMs) accessParts.push(`latency_ms=${latencyMs}`)
    if (method) accessParts.push(`method=${method}`)
    if (path) accessParts.push(`path=${path}`)
    if (clientIP) accessParts.push(`ip=${clientIP}`)
    if (protocol) accessParts.push(`proto=${protocol}`)
    if (accessParts.length > 0) parts.push(accessParts.join(' '))

    const corrParts: string[] = []
    if (row.request_id) corrParts.push(`req=${row.request_id}`)
    if (row.client_request_id) corrParts.push(`client_req=${row.client_request_id}`)
    if (row.user_id != null) corrParts.push(`user=${row.user_id}`)
    if (row.api_key_id != null) corrParts.push(`key=${row.api_key_id}`)
    if (row.account_id != null) corrParts.push(`acc=${row.account_id}`)
    if (row.platform) corrParts.push(`platform=${row.platform}`)
    if (row.model) corrParts.push(`model=${row.model}`)
    if (corrParts.length > 0) parts.push(corrParts.join(' '))

    const errors = getExtraString(extra, 'errors')
    if (errors) parts.push(`errors=${errors}`)
    const err = getExtraString(extra, 'err') || getExtraString(extra, 'error')
    if (err) parts.push(`error=${err}`)

    // 用空格拼接，交给 CSS 自动换行，尽量“填满再换行”。
    return parts.join('  ')
  }

  const toRFC3339 = (value: string) => {
    if (!value) return undefined
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) return undefined
    return d.toISOString()
  }

  const buildQuery = () => {
    const f = filtersRef.current
    const query: Record<string, any> = {
      page: pageRef.current,
      page_size: pageSizeRef.current,
      time_range: f.time_range
    }

    if (f.time_range === '30d') {
      query.time_range = '30d'
    }
    if (f.start_time) query.start_time = toRFC3339(f.start_time)
    if (f.end_time) query.end_time = toRFC3339(f.end_time)
    if (f.host.trim()) query.host = f.host.trim()
    if (f.level.trim()) query.level = f.level.trim()
    if (f.component.trim()) query.component = f.component.trim()
    if (f.request_id.trim()) query.request_id = f.request_id.trim()
    if (f.client_request_id.trim()) query.client_request_id = f.client_request_id.trim()
    if (f.user_id.trim()) {
      const v = Number.parseInt(f.user_id.trim(), 10)
      if (Number.isFinite(v) && v > 0) query.user_id = v
    }
    if (f.api_key_id.trim()) {
      const v = Number.parseInt(f.api_key_id.trim(), 10)
      if (Number.isFinite(v) && v > 0) query.api_key_id = v
    }
    if (f.account_id.trim()) {
      const v = Number.parseInt(f.account_id.trim(), 10)
      if (Number.isFinite(v) && v > 0) query.account_id = v
    }
    if (f.platform.trim()) query.platform = f.platform.trim()
    if (f.model.trim()) query.model = f.model.trim()
    if (f.q.trim()) query.q = f.q.trim()
    return query
  }

  const fetchLogs = async () => {
    setLoading(true)
    try {
      const res = await opsAPI.listSystemLogs(buildQuery())
      setLogs(res.items || [])
      setTotal(res.total || 0)
    } catch (err: any) {
      console.error('[OpsSystemLogTable] Failed to fetch logs', err)
      useAppStore.getState().showError(err?.response?.data?.detail || tRef.current('admin.ops.systemLogs.loadFailed'))
    } finally {
      setLoading(false)
    }
  }

  const fetchHealth = async () => {
    try {
      setHealth(await opsAPI.getSystemLogSinkHealth())
    } catch {
      // 忽略健康数据读取失败，不影响主流程。
    }
  }

  const loadRuntimeConfig = async () => {
    setRuntimeLoading(true)
    try {
      const cfg = await opsAPI.getRuntimeLogConfig()
      setRuntimeConfig(toRuntimeConfig(cfg))
    } catch (err: any) {
      console.error('[OpsSystemLogTable] Failed to load runtime log config', err)
    } finally {
      setRuntimeLoading(false)
    }
  }

  const saveRuntimeConfig = async () => {
    if (runtimeSavingRef.current) return
    runtimeSavingRef.current = true
    setRuntimeSaving(true)
    try {
      const saved = await opsAPI.updateRuntimeLogConfig({ ...runtimeConfig })
      setRuntimeConfig(toRuntimeConfig(saved))
      useAppStore.getState().showSuccess(tRef.current('admin.ops.systemLogs.runtimeConfigActive'))
    } catch (err: any) {
      console.error('[OpsSystemLogTable] Failed to save runtime log config', err)
      useAppStore.getState().showError(err?.response?.data?.detail || tRef.current('admin.ops.systemLogs.runtimeConfigSaveFailed'))
    } finally {
      runtimeSavingRef.current = false
      setRuntimeSaving(false)
    }
  }

  const resetRuntimeConfig = async () => {
    const ok = window.confirm(tRef.current('admin.ops.systemLogs.resetRuntimeConfigConfirm'))
    if (!ok) return
    if (runtimeSavingRef.current) return

    runtimeSavingRef.current = true
    setRuntimeSaving(true)
    try {
      const saved = await opsAPI.resetRuntimeLogConfig()
      setRuntimeConfig(toRuntimeConfig(saved))
      useAppStore.getState().showSuccess(tRef.current('admin.ops.systemLogs.runtimeConfigReset'))
      await fetchHealth()
    } catch (err: any) {
      console.error('[OpsSystemLogTable] Failed to reset runtime log config', err)
      useAppStore.getState().showError(err?.response?.data?.detail || tRef.current('admin.ops.systemLogs.runtimeConfigResetFailed'))
    } finally {
      runtimeSavingRef.current = false
      setRuntimeSaving(false)
    }
  }

  const cleanupCurrentFilter = async () => {
    const ok = window.confirm(tRef.current('admin.ops.systemLogs.cleanupConfirm'))
    if (!ok) return
    try {
      const f = filtersRef.current
      const payload = {
        start_time: toRFC3339(f.start_time),
        end_time: toRFC3339(f.end_time),
        host: f.host.trim() || undefined,
        level: f.level.trim() || undefined,
        component: f.component.trim() || undefined,
        request_id: f.request_id.trim() || undefined,
        client_request_id: f.client_request_id.trim() || undefined,
        user_id: f.user_id.trim() ? Number.parseInt(f.user_id.trim(), 10) : undefined,
        api_key_id: f.api_key_id.trim() ? Number.parseInt(f.api_key_id.trim(), 10) : undefined,
        account_id: f.account_id.trim() ? Number.parseInt(f.account_id.trim(), 10) : undefined,
        platform: f.platform.trim() || undefined,
        model: f.model.trim() || undefined,
        q: f.q.trim() || undefined
      }
      const res = await opsAPI.cleanupSystemLogs(payload)
      useAppStore.getState().showSuccess(tRef.current('admin.ops.systemLogs.cleanupSuccess', { count: res.deleted || 0 }))
      updatePage(1)
      await Promise.all([fetchLogs(), fetchHealth()])
    } catch (err: any) {
      console.error('[OpsSystemLogTable] Failed to cleanup logs', err)
      useAppStore.getState().showError(
        extractApiErrorMessage(err, tRef.current('admin.ops.systemLogs.cleanupFailed'), {
          OPS_SYSTEM_LOG_CLEANUP_FILTER_REQUIRED: tRef.current('admin.ops.systemLogs.cleanupFilterRequired')
        })
      )
    }
  }

  const resetFilters = () => {
    replaceFilters({
      ...defaultFilters(),
      platform: platformFilter || ''
    })
    updatePage(1)
    void fetchLogs()
  }

  const previousPlatformFilter = useRef(platformFilter)
  useEffect(() => {
    const prev = previousPlatformFilter.current
    previousPlatformFilter.current = platformFilter
    if (prev === platformFilter) return
    if (platformFilter && !filtersRef.current.platform) {
      updateFilter('platform', platformFilter)
      updatePage(1)
      void fetchLogs()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platformFilter])

  const previousRefreshToken = useRef(refreshToken)
  useEffect(() => {
    const prev = previousRefreshToken.current
    previousRefreshToken.current = refreshToken
    if (prev === refreshToken) return
    void fetchLogs()
    void fetchHealth()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshToken])

  const onPageChange = (next: number) => {
    updatePage(next)
    void fetchLogs()
  }

  const onPageSizeChange = (next: number) => {
    updatePageSize(next)
    updatePage(1)
    void fetchLogs()
  }

  const applyFilters = () => {
    updatePage(1)
    void fetchLogs()
  }

  const hasData = logs.length > 0

  const activeAdvancedFilterCount = (() => {
    const keys = [
      filters.start_time,
      filters.end_time,
      filters.host,
      filters.platform,
      filters.model,
      filters.request_id,
      filters.client_request_id,
      filters.user_id,
      filters.api_key_id,
      filters.account_id
    ]
    return keys.filter((value) => String(value ?? '').trim() !== '').length
  })()

  useEffect(() => {
    if (platformFilter) updateFilter('platform', platformFilter)
    void Promise.all([fetchLogs(), fetchHealth(), loadRuntimeConfig()])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      <section className={cls("card", rawProps.className)}>
              <div className="section-head flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h3 className="card-title">{t('admin.ops.systemLogs.title')}</h3>
                  <p className="mt-1 text-xs surface-muted">{t('admin.ops.systemLogs.description')}</p>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2 text-xs tabular-nums">
                  <span className="rounded-md border border-[var(--surface-edge)] px-2 py-1 surface-muted">
                    {t('admin.ops.systemLogs.queue')}
                    {" "}
                    {health.queue_depth}
                    /
                    {health.queue_capacity}
                  </span>
                  <span className="rounded-md border border-[var(--surface-edge)] px-2 py-1 surface-muted">{t('admin.ops.systemLogs.written')}{" "}{health.written_count}</span>
                  <span className="rounded-md bg-amber-100/[0.15] px-2 py-1 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">{t('admin.ops.systemLogs.dropped')}{" "}{health.dropped_count}</span>
                  <span className="rounded-md bg-red-100/[0.15] px-2 py-1 text-red-700 dark:bg-red-900/30 dark:text-red-300">{t('admin.ops.systemLogs.failed')}{" "}{health.write_failed_count}</span>
                </div>
              </div>
              <div className="section-body flex min-h-0 flex-1 flex-col">
              {health.last_error ? <p className="mb-3 text-xs text-red-600 dark:text-red-400">{t('admin.ops.systemLogs.latestWriteError')}{" "}{health.last_error}</p> : null}
              <div className="mb-3 flex flex-wrap items-end gap-2.5" data-testid="ops-system-logs-main-filters">
                <label className="w-full text-xs surface-muted sm:w-[110px]">
                  {t('admin.ops.systemLogs.timeRange')}
                  {" "}
                  <Select className="mt-1" options={timeRangeOptions} value={filters.time_range} onChange={(v: any) => { updateFilter('time_range', v) }} />
                </label>
                <label className="w-full text-xs surface-muted sm:w-[116px]">
                  {t('admin.ops.systemLogs.level')}
                  {" "}
                  <Select className="mt-1" options={filterLevelOptions} value={filters.level} onChange={(v: any) => { updateFilter('level', v) }} />
                </label>
                <label className="w-full text-xs surface-muted sm:w-[152px]">
                  {t('admin.ops.systemLogs.component')}
                  {" "}
                  <input className="input mt-1"
                    type="text"
                    placeholder={t('admin.ops.systemLogs.componentPlaceholder')}
                    value={filters.component ?? ''}
                    onChange={($event: any) => { updateFilter('component', $event.target.value) }} />
                </label>
                <label className="w-full text-xs surface-muted sm:w-[180px]">
                  {t('admin.ops.systemLogs.keyword')}
                  {" "}
                  <input className="input mt-1"
                    type="text"
                    placeholder={t('admin.ops.systemLogs.keywordPlaceholder')}
                    value={filters.q ?? ''}
                    onChange={($event: any) => { updateFilter('q', $event.target.value) }} />
                </label>
                <button className="btn btn-secondary btn-sm inline-flex items-center gap-1.5"
                  type="button"
                  data-testid="ops-system-logs-advanced-toggle"
                  aria-expanded={showAdvancedFilters}
                  onClick={() => { setShowAdvancedFilters(v => !v) }}>
                  <span>{t('admin.ops.systemLogs.advancedFilters')}</span>
                  {activeAdvancedFilterCount > 0 ? <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-blue-600 dark:text-blue-300"
                      data-testid="ops-system-logs-advanced-count">{activeAdvancedFilterCount}</span> : null}
                </button>
                <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                  <button className="btn btn-primary btn-sm" type="button" onClick={applyFilters}>{t('admin.ops.systemLogs.search')}</button>
                  <button className="btn btn-secondary btn-sm" type="button" onClick={resetFilters}>{t('common.reset')}</button>
                  <button className="btn btn-danger btn-sm" type="button" onClick={cleanupCurrentFilter}>{t('admin.ops.systemLogs.cleanCurrentFilters')}</button>
                  <button className="btn btn-secondary btn-sm" type="button" onClick={fetchHealth}>{t('admin.ops.systemLogs.refreshHealth')}</button>
                  <button className="btn btn-secondary btn-sm"
                    type="button"
                    data-testid="ops-system-logs-runtime-config-btn"
                    onClick={() => { setShowRuntimeConfigDialog(true) }}>{t('admin.ops.systemLogs.runtimeConfigBtn')}</button>
                </div>
              </div>
              <div className="surface-subcard mb-4 p-3"
                data-testid="ops-system-logs-advanced-panel"
                style={sty({ display: (showAdvancedFilters) ? undefined : 'none' })}>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <label className="text-xs surface-muted">
                    {t('admin.ops.systemLogs.startTime')}
                    {" "}
                    <DateTimePicker className="input mt-1"
                      aria-label={t('admin.ops.systemLogs.startTime')}
                      type="datetime-local"
                      value={filters.start_time}
                      onChange={(v: any) => { updateFilter('start_time', v) }} />
                  </label>
                  <label className="text-xs surface-muted">
                    {t('admin.ops.systemLogs.endTime')}
                    {" "}
                    <DateTimePicker className="input mt-1"
                      aria-label={t('admin.ops.systemLogs.endTime')}
                      type="datetime-local"
                      value={filters.end_time}
                      onChange={(v: any) => { updateFilter('end_time', v) }} />
                  </label>
                  <label className="text-xs surface-muted">
                    {t('admin.ops.systemLogs.host')}
                    {" "}
                    <input className="input mt-1"
                      type="text"
                      value={filters.host ?? ''}
                      onChange={($event: any) => { updateFilter('host', $event.target.value) }} />
                  </label>
                  <label className="text-xs surface-muted">
                    {t('admin.ops.systemLogs.platform')}
                    {" "}
                    <input className="input mt-1"
                      type="text"
                      value={filters.platform ?? ''}
                      onChange={($event: any) => { updateFilter('platform', $event.target.value) }} />
                  </label>
                  <label className="text-xs surface-muted">
                    {t('admin.ops.systemLogs.model')}
                    {" "}
                    <input className="input mt-1"
                      type="text"
                      value={filters.model ?? ''}
                      onChange={($event: any) => { updateFilter('model', $event.target.value) }} />
                  </label>
                  <label className="text-xs surface-muted">
                    {" request_id "}
                    <input className="input mt-1"
                      type="text"
                      value={filters.request_id ?? ''}
                      onChange={($event: any) => { updateFilter('request_id', $event.target.value) }} />
                  </label>
                  <label className="text-xs surface-muted">
                    {" client_request_id "}
                    <input className="input mt-1"
                      type="text"
                      value={filters.client_request_id ?? ''}
                      onChange={($event: any) => { updateFilter('client_request_id', $event.target.value) }} />
                  </label>
                  <label className="text-xs surface-muted">
                    {" user_id "}
                    <input className="input mt-1"
                      type="text"
                      value={filters.user_id ?? ''}
                      onChange={($event: any) => { updateFilter('user_id', $event.target.value) }} />
                  </label>
                  <label className="text-xs surface-muted">
                    {t('admin.ops.systemLogs.keyId')}
                    {" "}
                    <input className="input mt-1"
                      type="text"
                      value={filters.api_key_id ?? ''}
                      onChange={($event: any) => { updateFilter('api_key_id', $event.target.value) }} />
                  </label>
                  <label className="text-xs surface-muted">
                    {" account_id "}
                    <input className="input mt-1"
                      type="text"
                      value={filters.account_id ?? ''}
                      onChange={($event: any) => { updateFilter('account_id', $event.target.value) }} />
                  </label>
                </div>
              </div>
              <div className="workspace-shell overflow-hidden rounded-lg border border-[var(--surface-edge)]">
                {loading ? <div className="px-4 py-8 text-center text-sm surface-muted">{t('common.loading')}</div> : !hasData ? <div className="px-4 py-8 text-center text-sm surface-muted">{t('admin.ops.systemLogs.empty')}</div> : !isDesktopViewport ? <div className="divide-y divide-[var(--surface-edge)]">
                    {logs.map((row) => (<div className="space-y-1.5 p-3" key={row.id}>
                        <div className="flex items-center justify-between gap-2">
                          <span className={cls("inline-flex rounded-md px-2 py-0.5 text-xs font-semibold", levelBadgeClass(row.level))}>{row.level}</span>
                          <span className="text-xs tabular-nums surface-muted">{formatTime(row.created_at)}</span>
                        </div>
                        {row.host ? <div className="truncate text-xs surface-muted" title={row.host}>{row.host}</div> : null}
                        <div className="whitespace-normal break-all text-xs surface-muted">{formatSystemLogDetail(row)}</div>
                      </div>))}
                  </div> : <div className="record-table-scroll table-container overflow-auto">
                    <table className="record-table min-w-full table-fixed divide-y divide-[var(--surface-edge)]">
                      <thead className="sticky top-0 z-10">
                        <tr>
                          <th className="w-[170px] px-3 py-2 text-left text-[11px] font-semibold surface-muted">{t('admin.ops.systemLogs.time')}</th>
                          <th className="w-[160px] px-3 py-2 text-left text-[11px] font-semibold surface-muted">{t('admin.ops.systemLogs.host')}</th>
                          <th className="w-[80px] px-3 py-2 text-left text-[11px] font-semibold surface-muted">{t('admin.ops.systemLogs.level')}</th>
                          <th className="px-3 py-2 text-left text-[11px] font-semibold surface-muted">{t('admin.ops.systemLogs.logDetails')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--surface-edge)]">
                        {logs.map((row) => (<tr className="align-top" key={row.id}>
                            <td className="px-3 py-2 text-xs surface-muted">{formatTime(row.created_at)}</td>
                            <td className="px-3 py-2 text-xs surface-muted"><span className="block truncate" title={row.host || '-'}>{row.host || '-'}</span></td>
                            <td className="px-3 py-2 text-xs">
                              <span className={cls("inline-flex rounded-md px-2 py-0.5 font-semibold", levelBadgeClass(row.level))}>{row.level}</span>
                            </td>
                            <td className="px-3 py-2 text-xs whitespace-normal break-all surface-muted">{formatSystemLogDetail(row)}</td>
                          </tr>))}
                      </tbody>
                    </table>
                  </div>}
                <Pagination total={total}
                  page={page}
                  pageSize={pageSize}
                  onPageChange={onPageChange}
                  onPageSizeChange={onPageSizeChange} />
              </div>
              </div>
              <BaseDialog open={showRuntimeConfigDialog}
                title={t('admin.ops.systemLogs.runtimeConfig')}
                width="wide"
                onClose={() => { setShowRuntimeConfigDialog(false) }}
                footer={<Fragment><div className="flex flex-wrap items-center justify-end gap-2">
                    <button className="btn btn-secondary btn-sm" type="button" disabled={runtimeSaving} onClick={resetRuntimeConfig}>{t('admin.ops.systemLogs.resetDefaults')}</button>
                    <button className="btn btn-primary btn-sm" type="button" disabled={runtimeSaving} onClick={saveRuntimeConfig}>{runtimeSaving ? t('common.saving') : t('admin.ops.systemLogs.saveAndApply')}</button>
                  </div></Fragment>}>
                <div className="space-y-4" data-testid="ops-system-logs-runtime-config-form">
                  {runtimeLoading ? <div className="text-xs surface-muted">{t('common.loading')}</div> : null}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <label className="text-xs surface-muted">
                      {t('admin.ops.systemLogs.level')}
                      {" "}
                      <Select className="mt-1"
                        options={runtimeLevelOptions}
                        value={runtimeConfig.level}
                        onChange={(v: any) => { setRuntimeConfig(current => ({ ...current, level: v })) }} />
                    </label>
                    <label className="text-xs surface-muted">
                      {t('admin.ops.systemLogs.stacktraceThreshold')}
                      {" "}
                      <Select className="mt-1"
                        options={stacktraceLevelOptions}
                        value={runtimeConfig.stacktrace_level}
                        onChange={(v: any) => { setRuntimeConfig(current => ({ ...current, stacktrace_level: v })) }} />
                    </label>
                    <label className="text-xs surface-muted">
                      {t('admin.ops.systemLogs.samplingInitial')}
                      {" "}
                      <input className="input mt-1"
                        type="number"
                        min="1"
                        value={runtimeConfig.sampling_initial ?? ''}
                        onChange={($event: any) => { const value = Number($event.target.value); setRuntimeConfig(current => ({ ...current, sampling_initial: value })) }} />
                    </label>
                    <label className="text-xs surface-muted">
                      {t('admin.ops.systemLogs.samplingThereafter')}
                      {" "}
                      <input className="input mt-1"
                        type="number"
                        min="1"
                        value={runtimeConfig.sampling_thereafter ?? ''}
                        onChange={($event: any) => { const value = Number($event.target.value); setRuntimeConfig(current => ({ ...current, sampling_thereafter: value })) }} />
                    </label>
                    <label className="text-xs surface-muted sm:col-span-2">
                      {t('admin.ops.systemLogs.retentionDays')}
                      {" "}
                      <input className="input mt-1"
                        type="number"
                        min="1"
                        max="3650"
                        value={runtimeConfig.retention_days ?? ''}
                        onChange={($event: any) => { const value = Number($event.target.value); setRuntimeConfig(current => ({ ...current, retention_days: value })) }} />
                      <span className="mt-1 block text-[11px] surface-muted">{t('admin.ops.systemLogs.retentionDaysHint')}</span>
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--surface-edge)] pt-3">
                    <label className="inline-flex items-center gap-2 text-xs surface-muted">
                      <input type="checkbox"
                        checked={runtimeConfig.caller}
                        onChange={($event: any) => { const checked = $event.target.checked; setRuntimeConfig(current => ({ ...current, caller: checked })) }} />
                      {" "}
                      {t('admin.ops.systemLogs.caller')}
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs surface-muted">
                      <input type="checkbox"
                        checked={runtimeConfig.enable_sampling}
                        onChange={($event: any) => { const checked = $event.target.checked; setRuntimeConfig(current => ({ ...current, enable_sampling: checked })) }} />
                      {" "}
                      {t('admin.ops.systemLogs.sampling')}
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs surface-muted">
                      <input type="checkbox"
                        checked={runtimeConfig.persist_access_logs}
                        onChange={($event: any) => { const checked = $event.target.checked; setRuntimeConfig(current => ({ ...current, persist_access_logs: checked })) }} />
                      {" "}
                      {t('admin.ops.systemLogs.persistAccessLogs')}
                    </label>
                  </div>
                  <p className="text-xs surface-muted">{t('admin.ops.systemLogs.persistAccessLogsHint')}</p>
                  {health.last_error ? <p className="text-xs text-red-600 dark:text-red-400">{t('admin.ops.systemLogs.latestWriteError')}{" "}{health.last_error}</p> : null}
                </div>
              </BaseDialog>
            </section>
    </>
  )
}
