import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { adminAPI, type AuditLog } from '@/api/admin'
import { totpAPI } from '@/api'
import { useAppStore } from '@/stores/app'
import { TablePageLayout } from '@/components/layout/TablePageLayout'
import { PageHead } from '@/components/layout/PageHead'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'
import { DataTable, type DataColumn } from '@/components/common/DataTable'
import { Pagination } from '@/components/common/Pagination'
import { ConfirmDialog, Dialog as BaseDialog } from '@/components/common/overlay'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { cx } from '@/components/common/primitives'
import './auditLogPage.css'

interface AuditFilters {
  q: string
  actor_email: string
  action: string
  client_ip: string
  method: string
  auth_method: string
  success: string
}

const EMPTY_FILTERS: AuditFilters = { q: '', actor_email: '', action: '', client_ip: '', method: '', auth_method: '', success: '' }

const TIME_RANGE_MINUTES: Record<string, number> = {
  '30m': 30,
  '1h': 60,
  '6h': 6 * 60,
  '24h': 24 * 60,
  '7d': 7 * 24 * 60,
  '30d': 30 * 24 * 60,
}

function formatCustomTimeRangeLabel(startTime: string, endTime: string): string {
  const fmt = (raw: string) => {
    const d = new Date(raw)
    if (Number.isNaN(d.getTime())) return raw
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
  }
  return `${fmt(startTime)} ~ ${fmt(endTime)}`
}

function toDatetimeLocal(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function toRFC3339(local: string): string | undefined {
  if (!local) return undefined
  const d = new Date(local)
  if (Number.isNaN(d.getTime())) return undefined
  return d.toISOString()
}

export default function AuditLogPage() {
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t
  const showError = useAppStore(state => state.showError)
  const showSuccess = useAppStore(state => state.showSuccess)

  const [loading, setLoading] = useState(false)
  const [logs, setLogs] = useState<AuditLog[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const [filters, setFiltersState] = useState<AuditFilters>(EMPTY_FILTERS)
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false)
  const [timeRange, setTimeRangeState] = useState('')
  const [customStartTime, setCustomStartTime] = useState('')
  const [customEndTime, setCustomEndTime] = useState('')
  const [showCustomTimeRangeDialog, setShowCustomTimeRangeDialog] = useState(false)
  const [customStartTimeInput, setCustomStartTimeInput] = useState('')
  const [customEndTimeInput, setCustomEndTimeInput] = useState('')

  // Synchronous mirrors so handlers can read the latest values right after updating them.
  const queryRef = useRef({ filters: EMPTY_FILTERS, timeRange: '', customStartTime: '', customEndTime: '', page: 1, pageSize: 20 })
  const mountedRef = useRef(false)
  const listRequestRef = useRef(0)
  const detailRequestRef = useRef(0)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      listRequestRef.current += 1
      detailRequestRef.current += 1
    }
  }, [])

  const updateFilters = useCallback((patch: Partial<AuditFilters>) => {
    const next = { ...queryRef.current.filters, ...patch }
    queryRef.current.filters = next
    setFiltersState(next)
  }, [])

  const updateTimeRange = useCallback((value: string) => {
    queryRef.current.timeRange = value
    setTimeRangeState(value)
  }, [])

  const timeRangeOptions = useMemo(() => [
    { value: '', label: t('admin.audit.filters.all') },
    { value: '30m', label: t('admin.ops.timeRange.30m') },
    { value: '1h', label: t('admin.ops.timeRange.1h') },
    { value: '6h', label: t('admin.ops.timeRange.6h') },
    { value: '24h', label: t('admin.ops.timeRange.24h') },
    { value: '7d', label: t('admin.ops.timeRange.7d') },
    { value: '30d', label: t('admin.ops.timeRange.30d') },
    {
      value: 'custom',
      label:
        timeRange === 'custom' && customStartTime && customEndTime
          ? `${t('admin.ops.timeRange.custom')} (${formatCustomTimeRangeLabel(customStartTime, customEndTime)})`
          : t('admin.ops.timeRange.custom'),
    },
  ], [t, timeRange, customStartTime, customEndTime])

  const methodOptions = useMemo(() => [
    { value: '', label: t('admin.audit.filters.all') },
    { value: 'POST', label: 'POST' },
    { value: 'PUT', label: 'PUT' },
    { value: 'PATCH', label: 'PATCH' },
    { value: 'DELETE', label: 'DELETE' },
    { value: 'GET', label: 'GET' },
  ], [t])

  const authMethodOptions = useMemo(() => [
    { value: '', label: t('admin.audit.filters.all') },
    { value: 'jwt', label: 'JWT' },
    { value: 'admin_api_key', label: 'Admin API Key' },
    { value: 'mcp_oauth', label: 'MCP OAuth' },
  ], [t])

  const resultOptions = useMemo(() => [
    { value: '', label: t('admin.audit.filters.all') },
    { value: 'true', label: t('admin.audit.filters.resultSuccess') },
    { value: 'false', label: t('admin.audit.filters.resultFailure') },
  ], [t])

  const authMethodLabel = useCallback((method: string): string => {
    const found = authMethodOptions.find(o => o.value === method)
    return found && found.value ? found.label : method
  }, [authMethodOptions])

  const buildTimeRangeQuery = useCallback((): { start_time?: string; end_time?: string } => {
    const state = queryRef.current
    if (state.timeRange === 'custom') {
      return { start_time: toRFC3339(state.customStartTime), end_time: toRFC3339(state.customEndTime) }
    }
    const minutes = TIME_RANGE_MINUTES[state.timeRange]
    if (!minutes) return {}
    return { start_time: new Date(Date.now() - minutes * 60 * 1000).toISOString() }
  }, [])

  const fetchLogs = useCallback(async () => {
    const request = ++listRequestRef.current
    const state = queryRef.current
    setLoading(true)
    try {
      const f = state.filters
      const res = await adminAPI.audit.list({
        page: state.page,
        page_size: state.pageSize,
        q: f.q || undefined,
        actor_email: f.actor_email || undefined,
        action: f.action || undefined,
        client_ip: f.client_ip || undefined,
        method: f.method || undefined,
        auth_method: f.auth_method || undefined,
        success: f.success || undefined,
        ...buildTimeRangeQuery(),
      })
      if (!mountedRef.current || request !== listRequestRef.current) return
      setLogs(res.items)
      setTotal(res.total)
    } catch (err: unknown) {
      if (!mountedRef.current || request !== listRequestRef.current) return
      showError((err as { message?: string })?.message || tRef.current('admin.audit.loadFailed'))
    } finally {
      if (mountedRef.current && request === listRequestRef.current) setLoading(false)
    }
  }, [buildTimeRangeQuery, showError])

  const search = useCallback(() => {
    queryRef.current.page = 1
    setPage(1)
    void fetchLogs()
  }, [fetchLogs])

  const handleTimeRangeChange = useCallback((val: unknown) => {
    const value = String(val ?? '')
    if (value === 'custom') {
      const now = new Date()
      setCustomStartTimeInput(queryRef.current.customStartTime || toDatetimeLocal(new Date(now.getTime() - 60 * 60 * 1000)))
      setCustomEndTimeInput(queryRef.current.customEndTime || toDatetimeLocal(now))
      setShowCustomTimeRangeDialog(true)
      return
    }
    updateTimeRange(value)
    search()
  }, [search, updateTimeRange])

  const handleCustomTimeRangeConfirm = useCallback(() => {
    if (!customStartTimeInput || !customEndTimeInput) return
    const start = new Date(customStartTimeInput).getTime()
    const end = new Date(customEndTimeInput).getTime()
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
      showError(tRef.current('dates.outOfRange'))
      return
    }
    queryRef.current.customStartTime = customStartTimeInput
    queryRef.current.customEndTime = customEndTimeInput
    setCustomStartTime(customStartTimeInput)
    setCustomEndTime(customEndTimeInput)
    updateTimeRange('custom')
    setShowCustomTimeRangeDialog(false)
    search()
  }, [customStartTimeInput, customEndTimeInput, search, showError, updateTimeRange])

  const handleCustomTimeRangeCancel = useCallback(() => {
    setShowCustomTimeRangeDialog(false)
  }, [])

  const resetFilters = useCallback(() => {
    queryRef.current.filters = EMPTY_FILTERS
    queryRef.current.timeRange = ''
    queryRef.current.customStartTime = ''
    queryRef.current.customEndTime = ''
    setFiltersState(EMPTY_FILTERS)
    setTimeRangeState('')
    setCustomStartTime('')
    setCustomEndTime('')
    search()
  }, [search])

  const onPageChange = useCallback((p: number) => {
    queryRef.current.page = p
    setPage(p)
    void fetchLogs()
  }, [fetchLogs])

  const onPageSizeChange = useCallback((ps: number) => {
    queryRef.current.pageSize = ps
    queryRef.current.page = 1
    setPageSize(ps)
    setPage(1)
    void fetchLogs()
  }, [fetchLogs])

  useEffect(() => {
    void fetchLogs()
    // Initial load only (legacy onMounted).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Detail dialog
  const [detailVisible, setDetailVisible] = useState(false)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detail, setDetail] = useState<AuditLog | null>(null)

  const closeDetail = useCallback(() => {
    detailRequestRef.current += 1
    setDetailVisible(false)
  }, [])

  const openDetail = useCallback(async (id: number) => {
    const request = ++detailRequestRef.current
    setDetailVisible(true)
    setDetailLoading(true)
    setDetail(null)
    try {
      const item = await adminAPI.audit.get(id)
      if (!mountedRef.current || request !== detailRequestRef.current) return
      setDetail(item)
    } catch (err: unknown) {
      if (!mountedRef.current || request !== detailRequestRef.current) return
      showError((err as { message?: string })?.message || tRef.current('admin.audit.loadFailed'))
      setDetailVisible(false)
    } finally {
      if (mountedRef.current && request === detailRequestRef.current) setDetailLoading(false)
    }
  }, [showError])

  const prettyBody = useCallback((body: string): string => {
    try {
      return JSON.stringify(JSON.parse(body), null, 2)
    } catch {
      return body
    }
  }, [])

  // Clear-all flow: confirm → TOTP → clear
  const [clearConfirmVisible, setClearConfirmVisible] = useState(false)
  const [clearTotpVisible, setClearTotpVisible] = useState(false)
  const [clearTotpCode, setClearTotpCode] = useState('')
  const [clearing, setClearing] = useState(false)
  const checkingTotpStatus = useRef(false)
  const clearingRef = useRef(false)

  const openClearDialog = useCallback(async () => {
    if (checkingTotpStatus.current) return
    checkingTotpStatus.current = true
    try {
      const status = await totpAPI.getStatus()
      if (!mountedRef.current) return
      if (!status.enabled) {
        showError(tRef.current('stepUp.notEnabled'))
        return
      }
    } catch (err: unknown) {
      if (!mountedRef.current) return
      showError((err as { message?: string })?.message || tRef.current('admin.audit.loadFailed'))
      return
    } finally {
      checkingTotpStatus.current = false
    }
    if (mountedRef.current) setClearConfirmVisible(true)
  }, [showError])

  const onClearConfirmed = useCallback(() => {
    setClearConfirmVisible(false)
    setClearTotpCode('')
    setClearTotpVisible(true)
  }, [])

  const cancelClearTotp = useCallback(() => {
    if (clearingRef.current) return
    setClearTotpVisible(false)
  }, [])

  const submitClear = useCallback(async () => {
    if (!/^\d{6}$/.test(clearTotpCode) || clearingRef.current) return
    clearingRef.current = true
    setClearing(true)
    try {
      const res = await adminAPI.audit.clear(clearTotpCode)
      if (!mountedRef.current) return
      setClearTotpVisible(false)
      showSuccess(tRef.current('admin.audit.clearConfirm.success', { count: res.deleted }))
      search()
    } catch (err: unknown) {
      if (!mountedRef.current) return
      showError((err as { message?: string })?.message || tRef.current('admin.audit.clearConfirm.failed'))
      setClearTotpCode('')
    } finally {
      clearingRef.current = false
      if (mountedRef.current) setClearing(false)
    }
  }, [clearTotpCode, search, showError, showSuccess])

  const formatTime = useCallback((iso: string): string => {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return iso
    return d.toLocaleString()
  }, [])

  const statusText = useCallback((status: number): string =>
    status < 400 ? t('admin.audit.filters.resultSuccess') : t('admin.audit.filters.resultFailure'), [t])

  const statusBadgeClass = (status: number): string => {
    const base = 'badge gap-1.5 tabular-nums '
    if (status >= 500) return base + 'badge-danger'
    if (status >= 400) return base + 'badge-warning'
    return base + 'badge-success'
  }

  const statusDotClass = (status: number): string => {
    if (status >= 500) return 'bg-red-500'
    if (status >= 400) return 'bg-amber-500'
    return 'bg-green-500'
  }

  const columns = useMemo<DataColumn<AuditLog>[]>(() => [
    {
      key: 'created_at',
      label: t('admin.audit.columns.time'),
      render: (row, value) => <span className="whitespace-nowrap tabular-nums surface-muted">{formatTime(String(value ?? row.created_at))}</span>,
    },
    {
      key: 'actor',
      label: t('admin.audit.columns.actor'),
      render: row => (
        <div className="min-w-0 max-w-[220px]">
          <div className="truncate font-medium text-gray-900 dark:text-white" title={row.actor_email}>
            {row.actor_email || '—'}
          </div>
          <div className="mt-0.5 truncate text-xs surface-muted">
            {row.actor_role}
            {row.auth_method ? <span> · {authMethodLabel(row.auth_method)}</span> : null}
          </div>
        </div>
      ),
    },
    {
      key: 'action',
      label: t('admin.audit.columns.action'),
      render: row => (
        <div className="min-w-0 max-w-xs">
          <div className="truncate font-mono text-sm text-gray-800 dark:text-gray-200" title={row.action}>
            {row.action}
          </div>
          <div className="mt-0.5 truncate font-mono text-xs surface-muted" title={`${row.method} ${row.path}`}>
            {row.method} {row.path}
          </div>
        </div>
      ),
    },
    {
      key: 'status_code',
      label: t('admin.audit.columns.result'),
      render: row => (
        <span className={cx(statusBadgeClass(row.status_code))}>
          <span className={cx('console-data-mark h-1.5 w-1.5 rounded-full', statusDotClass(row.status_code))}></span>
          {' '}
          {row.status_code}
        </span>
      ),
    },
    {
      key: 'latency_ms',
      label: t('admin.audit.detail.latency'),
      render: (row, value) => <span className="whitespace-nowrap tabular-nums surface-muted">{String(value ?? row.latency_ms)}{' ms'}</span>,
    },
    {
      key: 'client_ip',
      label: t('admin.audit.columns.clientIp'),
      render: row => <span className="whitespace-nowrap font-mono surface-muted">{row.client_ip || '—'}</span>,
    },
    {
      key: 'actions',
      label: t('common.actions'),
      render: row => (
        <button
          className="table-action"
          type="button"
          onClick={() => void openDetail(row.id)}
        >
          <Icon name="eye" size="sm" />
          <span>{t('admin.audit.columns.detail')}</span>
        </button>
      ),
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [t, formatTime, authMethodLabel, openDetail])

  const activeAdvancedFilterCount = [filters.actor_email, filters.action, filters.client_ip, filters.method, filters.auth_method]
    .filter(value => value !== '').length

  const filtersCard: ReactNode = (
    <div data-testid="audit-filters-card">
      <div className="filter-bar">
        <div className="filter-bar filter-bar--inline">
          <div className="filter-field filter-field--search audit-search-field">
            <label className="input-label">{t('admin.audit.filters.q')}</label>
            <div className="relative">
              <Icon className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" name="search" size="sm" />
              <input
                className="input pl-8"
                type="text"
                placeholder={t('admin.audit.filters.qPlaceholder')}
                value={filters.q}
                onChange={e => updateFilters({ q: e.target.value.trim() })}
                onKeyUp={e => { if (e.key === 'Enter') search() }}
              />
            </div>
          </div>
          <div className="filter-field">
            <label className="input-label">{t('admin.audit.filters.result')}</label>
            <Select options={resultOptions} value={filters.success} onChange={v => { updateFilters({ success: String(v ?? '') }); search() }} />
          </div>
          <div className="filter-field">
            <label className="input-label">{t('admin.dashboard.timeRange')}</label>
            <Select options={timeRangeOptions} value={timeRange} onChange={handleTimeRangeChange} />
          </div>
          <button
            type="button"
            className={'audit-filter-more' + (showAdvancedFilters ? ' is-active' : '')}
            aria-expanded={showAdvancedFilters}
            data-testid="audit-more-filters"
            onClick={() => setShowAdvancedFilters(value => !value)}
          >
            <span>{showAdvancedFilters ? t('admin.audit.filters.fewerFilters') : t('admin.audit.filters.moreFilters')}</span>
            {!showAdvancedFilters && activeAdvancedFilterCount > 0 ? (
              <span className="audit-filter-more-badge" data-testid="audit-advanced-filter-count">{activeAdvancedFilterCount}</span>
            ) : null}
            <Icon name="chevronDown" size="sm" className={showAdvancedFilters ? 'rotate-180' : ''} />
          </button>
        </div>
        <div className="filter-actions">
          <button className="btn btn-primary" type="button" disabled={loading} onClick={search}>{t('common.search')}</button>
          <button className="btn btn-secondary" type="button" disabled={loading} onClick={resetFilters}>{t('common.reset')}</button>
          <button className="btn btn-danger" type="button" onClick={() => void openClearDialog()}>
            <Icon className="mr-1.5" name="trash" size="sm" />
            {' '}
            {t('admin.audit.clearAll')}
          </button>
        </div>
      </div>
      <div
        className="audit-filter-advanced filter-bar mt-3 border-t border-[var(--surface-edge)] pt-3"
        data-testid="audit-advanced-filters"
        style={{ display: showAdvancedFilters ? undefined : 'none' }}
      >
        <div className="filter-field">
          <label className="input-label">{t('admin.audit.filters.actorEmail')}</label>
          <input
            className="input"
            type="text"
            value={filters.actor_email}
            onChange={e => updateFilters({ actor_email: e.target.value.trim() })}
            onKeyUp={e => { if (e.key === 'Enter') search() }}
          />
        </div>
        <div className="filter-field">
          <label className="input-label">{t('admin.audit.filters.action')}</label>
          <input
            className="input"
            type="text"
            value={filters.action}
            onChange={e => updateFilters({ action: e.target.value.trim() })}
            onKeyUp={e => { if (e.key === 'Enter') search() }}
          />
        </div>
        <div className="filter-field">
          <label className="input-label">{t('admin.audit.filters.clientIp')}</label>
          <input
            className="input"
            type="text"
            value={filters.client_ip}
            onChange={e => updateFilters({ client_ip: e.target.value.trim() })}
            onKeyUp={e => { if (e.key === 'Enter') search() }}
          />
        </div>
        <div className="filter-field">
          <label className="input-label">{t('admin.audit.filters.method')}</label>
          <Select options={methodOptions} value={filters.method} onChange={v => { updateFilters({ method: String(v ?? '') }); search() }} />
        </div>
        <div className="filter-field">
          <label className="input-label">{t('admin.audit.filters.authMethod')}</label>
          <Select options={authMethodOptions} value={filters.auth_method} onChange={v => { updateFilters({ auth_method: String(v ?? '') }); search() }} />
        </div>
      </div>
    </div>
  )

  return (
    <>
      <TablePageLayout
        actions={<PageHead title={t('admin.audit.title')} description={t('admin.audit.description')} />}
        filters={filtersCard}
        table={<DataTable
          columns={columns}
          data={logs}
          loading={loading}
          rowKey="id"
          emptyState={<div className="flex flex-col items-center py-8">
            <Icon className="mb-4 h-12 w-12 text-gray-300 dark:text-dark-600" name="shield" size="xl" />
            <p className="text-sm font-medium surface-muted">{t('admin.audit.empty')}</p>
          </div>}
        />}
        pagination={total > 0 ? <Pagination
          total={total}
          page={page}
          pageSize={pageSize}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
        /> : undefined}
      />

      <BaseDialog
        open={detailVisible}
        title={t('admin.audit.detail.title')}
        width="wide"
        closeOnClickOutside
        onClose={closeDetail}
      >
        {detailLoading ? (
          <div className="flex items-center justify-center py-16">
            <div className="flex flex-col items-center gap-3">
              <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary-600"></div>
              <div className="text-sm font-medium surface-muted">{t('common.loading')}</div>
            </div>
          </div>
        ) : detail ? (
          <div className="space-y-5 py-2">
            <div className="modal-section">
              <div className="flex flex-wrap items-center gap-3">
                <span className={cx(statusBadgeClass(detail.status_code))}>
                  <span className={cx('console-data-mark h-1.5 w-1.5 rounded-full', statusDotClass(detail.status_code))}></span>
                  {' '}
                  {detail.status_code}
                  {' '}
                  {statusText(detail.status_code)}
                </span>
                <span className="break-all font-mono text-base font-semibold text-gray-900 dark:text-white">{detail.action}</span>
              </div>
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-[var(--surface-edge)] surface-field px-3 py-2">
                <span className="rounded border border-[var(--surface-edge)] px-1.5 py-0.5 font-mono text-[11px] font-bold surface-muted">{detail.method}</span>
                <span className="break-all font-mono text-xs surface-muted">{detail.path}</span>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs tabular-nums surface-muted">
                <span className="inline-flex items-center gap-1.5"><Icon name="clock" size="xs" />{' '}{formatTime(detail.created_at)}</span>
                <span>{t('admin.audit.detail.latency')}{' '}{detail.latency_ms}{' ms'}</span>
                {detail.request_id ? (
                  <span className="inline-flex items-center gap-1">
                    {t('admin.audit.detail.requestId')}
                    {' '}
                    <span className="break-all font-mono">{detail.request_id}</span>
                  </span>
                ) : null}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="modal-section">
                <div className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.audit.columns.actor')}</div>
                <div className="mt-1 break-all text-sm font-medium text-gray-900 dark:text-white">{detail.actor_email || '—'}</div>
                <div className="mt-0.5 text-xs surface-muted">{detail.actor_role}</div>
              </div>
              <div className="modal-section">
                <div className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.audit.filters.authMethod')}</div>
                <div className="mt-1 text-sm font-medium text-gray-900 dark:text-white">{authMethodLabel(detail.auth_method) || '—'}</div>
                {detail.credential_masked ? <div className="mt-0.5 break-all font-mono text-xs surface-muted">{detail.credential_masked}</div> : null}
              </div>
              <div className="modal-section">
                <div className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.audit.columns.clientIp')}</div>
                <div className="mt-1 break-all font-mono text-sm font-medium text-gray-900 dark:text-white">{detail.client_ip || '—'}</div>
              </div>
            </div>
            <section>
              <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.audit.detail.userAgent')}</h4>
              <div className="modal-section break-all font-mono text-xs leading-relaxed surface-muted">{detail.user_agent || '—'}</div>
            </section>
            {detail.request_body ? (
              <section>
                <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.audit.detail.requestBody')}</h4>
                <pre className="max-h-72 overflow-auto rounded-lg border border-[var(--surface-edge)] surface-field p-4 font-mono text-xs leading-relaxed surface-muted">{prettyBody(detail.request_body)}</pre>
              </section>
            ) : null}
            {detail.extra && Object.keys(detail.extra).length ? (
              <section>
                <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.audit.detail.extra')}</h4>
                <pre className="max-h-48 overflow-auto rounded-lg border border-[var(--surface-edge)] surface-field p-4 font-mono text-xs leading-relaxed surface-muted">{JSON.stringify(detail.extra, null, 2)}</pre>
              </section>
            ) : null}
          </div>
        ) : null}
      </BaseDialog>

      <BaseDialog
        open={showCustomTimeRangeDialog}
        title={t('admin.ops.timeRange.custom')}
        width="narrow"
        onClose={handleCustomTimeRangeCancel}
        footer={<>
          <button className="btn btn-secondary" type="button" onClick={handleCustomTimeRangeCancel}>{t('common.cancel')}</button>
          <button
            className="btn btn-primary"
            type="button"
            disabled={!customStartTimeInput || !customEndTimeInput}
            onClick={handleCustomTimeRangeConfirm}
          >{t('common.confirm')}</button>
        </>}
      >
        <div className="modal-section">
          <div>
            <label className="input-label">{t('admin.ops.customTimeRange.startTime')}</label>
            <DateTimePicker
              className="input"
              aria-label={t('admin.ops.customTimeRange.startTime')}
              type="datetime-local"
              value={customStartTimeInput}
              onChange={setCustomStartTimeInput}
            />
          </div>
          <div>
            <label className="input-label">{t('admin.ops.customTimeRange.endTime')}</label>
            <DateTimePicker
              className="input"
              aria-label={t('admin.ops.customTimeRange.endTime')}
              type="datetime-local"
              value={customEndTimeInput}
              onChange={setCustomEndTimeInput}
            />
          </div>
        </div>
      </BaseDialog>

      <ConfirmDialog
        open={clearConfirmVisible}
        title={t('admin.audit.clearConfirm.title')}
        message={t('admin.audit.clearConfirm.message')}
        confirmText={t('admin.audit.clearAll')}
        cancelText={t('common.cancel')}
        danger
        onConfirm={onClearConfirmed}
        onClose={() => setClearConfirmVisible(false)}
      />

      <BaseDialog
        open={clearTotpVisible}
        title={t('admin.audit.clearConfirm.totpTitle')}
        width="narrow"
        zIndex={60}
        showCloseButton={!clearing}
        onClose={cancelClearTotp}
        footer={<>
          <button className="btn btn-secondary" type="button" disabled={clearing} onClick={cancelClearTotp}>{t('common.cancel')}</button>
          <button
            className="btn btn-danger"
            type="button"
            disabled={clearing || !/^\d{6}$/.test(clearTotpCode)}
            onClick={() => void submitClear()}
          >{clearing ? t('common.loading') : t('admin.audit.clearAll')}</button>
        </>}
      >
        <div className="modal-section">
          <p className="text-sm surface-muted">{t('admin.audit.clearConfirm.totpHint')}</p>
          <input
            className="input mt-4 text-center text-lg tracking-[0.5em]"
            type="text"
            inputMode="numeric"
            maxLength={6}
            autoComplete="one-time-code"
            placeholder="••••••"
            value={clearTotpCode}
            onChange={e => setClearTotpCode(e.target.value.trim())}
            onKeyUp={e => { if (e.key === 'Enter') void submitClear() }}
          />
        </div>
      </BaseDialog>
    </>
  )
}
