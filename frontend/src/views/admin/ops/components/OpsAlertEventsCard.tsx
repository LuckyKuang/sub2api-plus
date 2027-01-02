/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from 'react'
import type { UIEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useAppStore } from '@/stores/app'
import { opsAPI, type AlertEventsQuery } from '@/api/admin/ops'
import type { AlertEvent } from '../types'
import { formatDateTime } from '../utils/opsFormatters'
import { Select } from '@/components/common/Select'
import { Icon } from '@/components/common/Icon'
import { Dialog as BaseDialog } from '@/components/common/overlay'

interface Props { workspace?: boolean
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpsAlertEventsCard(props: Props) {
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t

  // 与 DataTable 一致：< 768px 切换为卡片视图，避免宽表在移动端被截断。
  const isDesktopViewport = useMediaQuery('(min-width: 768px)')

  const PAGE_SIZE = 10

  const [loading, setLoading] = useState(false)
  const loadingRef = useRef(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const loadingMoreRef = useRef(false)
  const [events, setEvents] = useState<AlertEvent[]>([])
  const [hasMore, setHasMore] = useState(true)
  const listRequestId = useRef(0)
  useEffect(() => () => { listRequestId.current++ }, [])

  // Detail modal
  const [showDetail, setShowDetail] = useState(false)
  const [selected, setSelected] = useState<AlertEvent | null>(null)
  const selectedRef = useRef<AlertEvent | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailActionLoading, setDetailActionLoading] = useState(false)
  const detailActionLoadingRef = useRef(false)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [history, setHistory] = useState<AlertEvent[]>([])
  const [historyRange, setHistoryRange] = useState('7d')
  const historyRangeOptions = [
    { value: '7d', label: t('admin.ops.timeRange.7d') },
    { value: '30d', label: t('admin.ops.timeRange.30d') }
  ]

  const [silenceDuration, setSilenceDuration] = useState('1h')
  const silenceDurationOptions = [
    { value: '1h', label: t('admin.ops.timeRange.1h') },
    { value: '24h', label: t('admin.ops.timeRange.24h') },
    { value: '7d', label: t('admin.ops.timeRange.7d') }
  ]

  // Filters
  const [timeRange, setTimeRange] = useState('24h')
  const timeRangeOptions = [
    { value: '5m', label: t('admin.ops.timeRange.5m') },
    { value: '30m', label: t('admin.ops.timeRange.30m') },
    { value: '1h', label: t('admin.ops.timeRange.1h') },
    { value: '6h', label: t('admin.ops.timeRange.6h') },
    { value: '24h', label: t('admin.ops.timeRange.24h') },
    { value: '7d', label: t('admin.ops.timeRange.7d') },
    { value: '30d', label: t('admin.ops.timeRange.30d') }
  ]

  const [severity, setSeverity] = useState('')
  const severityOptions = [
    { value: '', label: t('common.all') },
    { value: 'P0', label: 'P0' },
    { value: 'P1', label: 'P1' },
    { value: 'P2', label: 'P2' },
    { value: 'P3', label: 'P3' }
  ]

  const [status, setStatus] = useState('')
  const statusOptions = [
    { value: '', label: t('common.all') },
    { value: 'firing', label: t('admin.ops.alertEvents.status.firing') },
    { value: 'resolved', label: t('admin.ops.alertEvents.status.resolved') },
    { value: 'manual_resolved', label: t('admin.ops.alertEvents.status.manualResolved') }
  ]

  const [emailSent, setEmailSent] = useState('')
  const emailSentOptions = [
    { value: '', label: t('common.all') },
    { value: 'true', label: t('admin.ops.alertEvents.table.emailSent') },
    { value: 'false', label: t('admin.ops.alertEvents.table.emailIgnored') }
  ]

  function buildQuery(overrides: Partial<AlertEventsQuery> = {}): AlertEventsQuery {
    const q: AlertEventsQuery = {
      limit: PAGE_SIZE,
      time_range: timeRange
    }
    if (severity) q.severity = severity
    if (status) q.status = status
    if (emailSent === 'true') q.email_sent = true
    if (emailSent === 'false') q.email_sent = false
    return { ...q, ...overrides }
  }

  function applySelected(value: AlertEvent | null) {
    selectedRef.current = value
    setSelected(value)
  }

  async function loadFirstPage() {
    const requestId = ++listRequestId.current
    loadingMoreRef.current = false
    setLoadingMore(false)
    loadingRef.current = true
    setLoading(true)
    try {
      const data = await opsAPI.listAlertEvents(buildQuery())
      if (requestId !== listRequestId.current) return
      setEvents(data)
      setHasMore(data.length === PAGE_SIZE)
    } catch (err: any) {
      if (requestId !== listRequestId.current) return
      console.error('[OpsAlertEventsCard] Failed to load alert events', err)
      useAppStore.getState().showError(err?.response?.data?.detail || tRef.current('admin.ops.alertEvents.loadFailed'))
      setEvents([])
      setHasMore(false)
    } finally {
      if (requestId === listRequestId.current) {
        loadingRef.current = false
        setLoading(false)
      }
    }
  }

  async function loadMore() {
    if (loadingMoreRef.current || loadingRef.current) return
    if (!hasMore) return
    const last = events[events.length - 1]
    if (!last) return

    const requestId = listRequestId.current
    loadingMoreRef.current = true
    setLoadingMore(true)
    try {
      const data = await opsAPI.listAlertEvents(
        buildQuery({ before_fired_at: last.fired_at || last.created_at, before_id: last.id })
      )
      if (requestId !== listRequestId.current) return
      if (!data.length) {
        setHasMore(false)
        return
      }
      setEvents(current => [...current, ...data])
      if (data.length < PAGE_SIZE) setHasMore(false)
    } catch (err: any) {
      if (requestId !== listRequestId.current) return
      console.error('[OpsAlertEventsCard] Failed to load more alert events', err)
      setHasMore(false)
    } finally {
      if (requestId === listRequestId.current) {
        loadingMoreRef.current = false
        setLoadingMore(false)
      }
    }
  }

  function onScroll(e: UIEvent<HTMLDivElement>) {
    const el = e.currentTarget
    const nearBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 120
    if (nearBottom) void loadMore()
  }

  function getDimensionString(event: AlertEvent | null | undefined, key: string): string {
    const v = event?.dimensions?.[key]
    if (v == null) return ''
    if (typeof v === 'string') return v
    if (typeof v === 'number' || typeof v === 'boolean') return String(v)
    return ''
  }

  function formatDurationMs(ms: number): string {
    const safe = Math.max(0, Math.floor(ms))
    const sec = Math.floor(safe / 1000)
    if (sec < 60) return `${sec}s`
    const min = Math.floor(sec / 60)
    if (min < 60) return `${min}m`
    const hr = Math.floor(min / 60)
    if (hr < 24) return `${hr}h`
    const day = Math.floor(hr / 24)
    return `${day}d`
  }

  function formatDurationLabel(event: AlertEvent): string {
    const firedAt = new Date(event.fired_at || event.created_at)
    if (Number.isNaN(firedAt.getTime())) return '-'
    const resolvedAtStr = event.resolved_at || null
    const status = String(event.status || '').trim().toLowerCase()

    if (resolvedAtStr) {
      const resolvedAt = new Date(resolvedAtStr)
      if (!Number.isNaN(resolvedAt.getTime())) {
        const ms = resolvedAt.getTime() - firedAt.getTime()
        const prefix = status === 'manual_resolved'
          ? t('admin.ops.alertEvents.status.manualResolved')
          : t('admin.ops.alertEvents.status.resolved')
        return `${prefix} ${formatDurationMs(ms)}`
      }
    }

    const now = Date.now()
    const ms = now - firedAt.getTime()
    return `${t('admin.ops.alertEvents.status.firing')} ${formatDurationMs(ms)}`
  }

  function formatDimensionsSummary(event: AlertEvent): string {
    const parts: string[] = []
    const platform = getDimensionString(event, 'platform')
    if (platform) parts.push(`platform=${platform}`)
    const groupId = event.dimensions?.group_id
    if (groupId != null && groupId !== '') parts.push(`group_id=${String(groupId)}`)
    const region = getDimensionString(event, 'region')
    if (region) parts.push(`region=${region}`)
    return parts.length ? parts.join(' ') : '-'
  }

  function closeDetail() {
    setShowDetail(false)
    applySelected(null)
    setHistory([])
  }

  async function openDetail(row: AlertEvent) {
    setShowDetail(true)
    applySelected(row)
    setDetailLoading(true)
    setHistoryLoading(true)

    try {
      const detail = await opsAPI.getAlertEvent(row.id)
      applySelected(detail)
    } catch (err: any) {
      console.error('[OpsAlertEventsCard] Failed to load alert detail', err)
      useAppStore.getState().showError(err?.response?.data?.detail || tRef.current('admin.ops.alertEvents.detail.loadFailed'))
    } finally {
      setDetailLoading(false)
    }

    await loadHistory()
  }

  async function loadHistory() {
    const ev = selectedRef.current
    if (!ev) {
      setHistory([])
      setHistoryLoading(false)
      return
    }

    setHistoryLoading(true)
    try {
      const platform = getDimensionString(ev, 'platform')
      const groupIdRaw = ev.dimensions?.group_id
      const groupId = typeof groupIdRaw === 'number' ? groupIdRaw : undefined

      const items = await opsAPI.listAlertEvents({
        limit: 20,
        time_range: historyRange,
        platform: platform || undefined,
        group_id: groupId,
        status: ''
      })

      // Best-effort: narrow to same rule_id + dimensions
      setHistory(items.filter((it) => {
        if (it.rule_id !== ev.rule_id) return false
        const p1 = getDimensionString(it, 'platform')
        const p2 = getDimensionString(ev, 'platform')
        if ((p1 || '') !== (p2 || '')) return false
        const g1 = it.dimensions?.group_id
        const g2 = ev.dimensions?.group_id
        return (g1 ?? null) === (g2 ?? null)
      }))
    } catch (err: any) {
      console.error('[OpsAlertEventsCard] Failed to load alert history', err)
      setHistory([])
    } finally {
      setHistoryLoading(false)
    }
  }

  function durationToUntilRFC3339(duration: string): string {
    const now = Date.now()
    if (duration === '1h') return new Date(now + 60 * 60 * 1000).toISOString()
    if (duration === '24h') return new Date(now + 24 * 60 * 60 * 1000).toISOString()
    if (duration === '7d') return new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString()
    return new Date(now + 60 * 60 * 1000).toISOString()
  }

  async function silenceAlert() {
    const ev = selectedRef.current
    if (!ev) return
    if (detailActionLoadingRef.current) return
    detailActionLoadingRef.current = true
    setDetailActionLoading(true)
    try {
      const platform = getDimensionString(ev, 'platform')
      const groupIdRaw = ev.dimensions?.group_id
      const groupId = typeof groupIdRaw === 'number' ? groupIdRaw : null
      const region = getDimensionString(ev, 'region') || null

      await opsAPI.createAlertSilence({
        rule_id: ev.rule_id,
        platform: platform || '',
        group_id: groupId ?? undefined,
        region: region ?? undefined,
        until: durationToUntilRFC3339(silenceDuration),
        reason: `silence from UI (${silenceDuration})`
      })

      useAppStore.getState().showSuccess(tRef.current('admin.ops.alertEvents.detail.silenceSuccess'))
    } catch (err: any) {
      console.error('[OpsAlertEventsCard] Failed to silence alert', err)
      useAppStore.getState().showError(err?.response?.data?.detail || tRef.current('admin.ops.alertEvents.detail.silenceFailed'))
    } finally {
      detailActionLoadingRef.current = false
      setDetailActionLoading(false)
    }
  }

  async function manualResolve() {
    const ev = selectedRef.current
    if (!ev) return
    if (detailActionLoadingRef.current) return
    detailActionLoadingRef.current = true
    setDetailActionLoading(true)
    try {
      await opsAPI.updateAlertEventStatus(ev.id, 'manual_resolved')
      useAppStore.getState().showSuccess(tRef.current('admin.ops.alertEvents.detail.manualResolvedSuccess'))

      // Refresh detail + first page to reflect new status
      const detail = await opsAPI.getAlertEvent(ev.id)
      applySelected(detail)
      await loadFirstPage()
      await loadHistory()
    } catch (err: any) {
      console.error('[OpsAlertEventsCard] Failed to resolve alert', err)
      useAppStore.getState().showError(err?.response?.data?.detail || tRef.current('admin.ops.alertEvents.detail.manualResolvedFailed'))
    } finally {
      detailActionLoadingRef.current = false
      setDetailActionLoading(false)
    }
  }

  useEffect(() => {
    void loadFirstPage()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const previousFilters = useRef(JSON.stringify([timeRange, severity, status, emailSent]))
  useEffect(() => {
    const key = JSON.stringify([timeRange, severity, status, emailSent])
    if (previousFilters.current === key) return
    previousFilters.current = key
    setEvents([])
    setHasMore(true)
    void loadFirstPage()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeRange, severity, status, emailSent])

  useEffect(() => {
    if (showDetail) void loadHistory()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyRange])

  function severityBadgeClass(severity: string | undefined): string {
    const s = String(severity || '').trim().toLowerCase()
    if (s === 'p0' || s === 'critical') return 'bg-rose-100/[0.15] text-rose-700 dark:bg-rose-900/30 dark:text-rose-300'
    if (s === 'p1' || s === 'warning') return 'bg-amber-100/[0.15] text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
    if (s === 'p2' || s === 'info') return 'bg-indigo-100/[0.15] text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300'
    if (s === 'p3') return 'border border-[var(--surface-edge)] surface-muted'
    return 'border border-[var(--surface-edge)] surface-muted'
  }

  function statusBadgeClass(status: string | undefined): string {
    const s = String(status || '').trim().toLowerCase()
    if (s === 'firing') return 'bg-rose-50/[0.15] text-rose-700 ring-rose-600/20 dark:bg-rose-900/30 dark:text-rose-300 dark:ring-rose-500/30'
    if (s === 'resolved') return 'bg-emerald-50/[0.15] text-emerald-700 ring-emerald-600/20 dark:bg-emerald-900/30 dark:text-emerald-300 dark:ring-emerald-500/30'
    if (s === 'manual_resolved') return 'border border-[var(--surface-edge)] text-slate-700 ring-slate-600/20 dark:text-slate-300 dark:ring-slate-500/30'
    return 'border border-[var(--surface-edge)] surface-muted ring-gray-600/20 dark:ring-gray-500/30'
  }

  function formatStatusLabel(status: string | undefined): string {
    const s = String(status || '').trim().toLowerCase()
    if (!s) return '-'
    if (s === 'firing') return t('admin.ops.alertEvents.status.firing')
    if (s === 'resolved') return t('admin.ops.alertEvents.status.resolved')
    if (s === 'manual_resolved') return t('admin.ops.alertEvents.status.manualResolved')
    return s.toUpperCase()
  }

  const empty = events.length === 0 && !loading

  return (
    <>
      <div className={cls("card", { 'workspace-table-card': props.workspace, 'workspace-shell': props.workspace, 'ops-workspace-alerts': props.workspace }, props.className)}>
              <div className="section-head ops-alert-heading workspace-fixed flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
                <div>
                  <h3 className="card-title">{t('admin.ops.alertEvents.title')}</h3>
                  <p className="mt-1 text-xs surface-muted">{t('admin.ops.alertEvents.description')}</p>
                </div>
                <div className="ops-alert-filters flex flex-wrap items-center gap-2 sm:justify-end">
                  <Select className="w-[120px]"
                    value={timeRange}
                    options={timeRangeOptions}
                    onChange={($event: any) => setTimeRange(String($event || '24h'))} />
                  <Select className="w-[88px]"
                    value={severity}
                    options={severityOptions}
                    onChange={($event: any) => setSeverity(String($event || ''))} />
                  <Select className="w-52"
                    value={status}
                    options={statusOptions}
                    onChange={($event: any) => setStatus(String($event || ''))} />
                  <Select className="w-32"
                    value={emailSent}
                    options={emailSentOptions}
                    onChange={($event: any) => setEmailSent(String($event || ''))} />
                  <button className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors hover:surface-hover disabled:cursor-not-allowed disabled:opacity-50 surface-control surface-muted"
                    disabled={loading}
                    onClick={loadFirstPage}>
                    <svg className={cls("h-3.5 w-3.5", { 'animate-spin': loading })} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2"
                        d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path>
                    </svg>
                    {" "}
                    {t('common.refresh')}
                  </button>
                </div>
              </div>
              <div className="section-body flex min-h-0 flex-1 flex-col">
              {loading ? <div className="flex items-center gap-2 text-sm surface-muted">
                  <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  {" "}
                  {t('admin.ops.alertEvents.loading')}
                </div> : empty ? <div className="state-card text-sm surface-muted">{t('admin.ops.alertEvents.empty')}</div> : <div className={cls("overflow-hidden rounded-lg border border-[var(--surface-edge)]", { 'workspace-body': props.workspace, 'workspace-shell': props.workspace })}>
                  <div className={cls("record-table-scroll max-h-[600px] overflow-y-auto", { 'workspace-table-viewport': props.workspace })}
                    onScroll={onScroll}>
                    {!isDesktopViewport ? <div className="divide-y divide-[var(--surface-edge)]">
                        {events.map((row) => (<div className="cursor-pointer space-y-2 p-4 hover:surface-hover" onClick={() => openDetail(row)} key={row.id}>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={cls("rounded-md px-2 py-1 text-[10px] font-bold", severityBadgeClass(String(row.severity || '')))}>{row.severity || '-'}</span>
                              <span className={cls("inline-flex items-center rounded-md px-2 py-1 text-[10px] font-bold ring-1 ring-inset", statusBadgeClass(row.status))}>{formatStatusLabel(row.status)}</span>
                              <span className="ml-auto text-[11px] tabular-nums surface-muted">{formatDateTime(row.fired_at || row.created_at)}</span>
                            </div>
                            <div className="text-xs font-semibold text-gray-900 dark:text-white">{row.title || '-'}</div>
                            {row.description ? <div className="line-clamp-2 text-[11px] surface-muted">{row.description}</div> : null}
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] surface-muted">
                              <span><span className="font-mono">#{row.rule_id}</span>{" · "}{formatDurationLabel(row)}</span>
                              <span className="inline-flex items-center gap-1">
                                {row.email_sent ? <Icon className="text-emerald-600 dark:text-emerald-400" name="checkCircle" size="xs" /> : <Icon className="surface-muted" name="ban" size="xs" />}
                                {row.email_sent ? t('admin.ops.alertEvents.table.emailSent') : t('admin.ops.alertEvents.table.emailIgnored')}
                              </span>
                            </div>
                            <div className="text-[11px] surface-muted">{formatDimensionsSummary(row)}</div>
                          </div>))}
                      </div> : <table className="record-table min-w-full divide-y divide-[var(--surface-edge)]">
                        <thead className="sticky top-0 z-10">
                          <tr>
                            <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.alertEvents.table.time')}</th>
                            <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.alertEvents.table.severity')}</th>
                            <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.alertEvents.table.platform')}</th>
                            <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.alertEvents.table.ruleId')}</th>
                            <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.alertEvents.table.title')}</th>
                            <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.alertEvents.table.duration')}</th>
                            <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.alertEvents.table.dimensions')}</th>
                            <th className="px-4 py-3 text-right text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.alertEvents.table.email')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--surface-edge)]">
                          {events.map((row) => (<tr className="cursor-pointer hover:surface-hover"
                              onClick={() => openDetail(row)}
                              title={row.title || ''}
                              key={row.id}>
                              <td className="whitespace-nowrap px-4 py-3 text-xs surface-muted">{formatDateTime(row.fired_at || row.created_at)}</td>
                              <td className="whitespace-nowrap px-4 py-3">
                                <div className="flex items-center gap-2">
                                  <span className={cls("rounded-md px-2 py-1 text-[10px] font-bold", severityBadgeClass(String(row.severity || '')))}>{row.severity || '-'}</span>
                                  <span className={cls("inline-flex items-center rounded-md px-2 py-1 text-[10px] font-bold ring-1 ring-inset", statusBadgeClass(row.status))}>{formatStatusLabel(row.status)}</span>
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-4 py-3 text-xs surface-muted">{getDimensionString(row, 'platform') || '-'}</td>
                              <td className="whitespace-nowrap px-4 py-3 text-xs surface-muted"><span className="font-mono">#{row.rule_id}</span></td>
                              <td className="min-w-[260px] px-4 py-3 text-xs surface-muted">
                                <div className="font-semibold truncate max-w-[360px]">{row.title || '-'}</div>
                                {row.description ? <div className="mt-0.5 line-clamp-2 text-[11px] surface-muted">{row.description}</div> : null}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3 text-xs surface-muted">{formatDurationLabel(row)}</td>
                              <td className="whitespace-nowrap px-4 py-3 text-[11px] surface-muted">{formatDimensionsSummary(row)}</td>
                              <td className="whitespace-nowrap px-4 py-3 text-right text-xs">
                                <span className="inline-flex items-center justify-end gap-1.5"
                                  title={row.email_sent ? t('admin.ops.alertEvents.table.emailSent') : t('admin.ops.alertEvents.table.emailIgnored')}>
                                  {row.email_sent ? <Icon className="text-emerald-600 dark:text-emerald-400" name="checkCircle" size="sm" /> : <Icon className="surface-muted" name="ban" size="sm" />}
                                  <span className="text-[11px] font-bold surface-muted">
                                    {row.email_sent ? t('admin.ops.alertEvents.table.emailSent') : t('admin.ops.alertEvents.table.emailIgnored')}
                                  </span>
                                </span>
                              </td>
                            </tr>))}
                        </tbody>
                      </table>}
                    {loadingMore ? <div className="flex items-center justify-center gap-2 py-3 text-xs surface-muted">
                        <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75"
                            fill="currentColor"
                            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg>
                        {" "}
                        {t('admin.ops.alertEvents.loading')}
                      </div> : !hasMore && events.length > 0 ? <div className="py-3 text-center text-xs surface-muted">{" - "}</div> : null}
                  </div>
                </div>}
              </div>
              <BaseDialog open={showDetail}
                title={t('admin.ops.alertEvents.detail.title')}
                width="wide"
                closeOnClickOutside={true}
                onClose={closeDetail}>
                {detailLoading ? <div className="flex items-center justify-center py-10 text-sm surface-muted">{t('admin.ops.alertEvents.detail.loading')}</div> : !selected ? <div className="py-10 text-center text-sm surface-muted">{t('admin.ops.alertEvents.detail.empty')}</div> : <div className="space-y-5">
                    <div className="surface-subcard p-4">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={cls("inline-flex items-center rounded-md px-2 py-1 text-[10px] font-bold", severityBadgeClass(String(selected.severity || '')))}>{selected.severity || '-'}</span>
                            <span className={cls("inline-flex items-center rounded-md px-2 py-1 text-[10px] font-bold ring-1 ring-inset", statusBadgeClass(selected.status))}>{formatStatusLabel(selected.status)}</span>
                          </div>
                          <div className="mt-2 text-sm font-semibold text-gray-900 dark:text-white">{selected.title || '-'}</div>
                          {selected.description ? <div className="mt-1 whitespace-pre-wrap text-xs surface-muted">{selected.description}</div> : null}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <div className="flex items-center gap-2 rounded-lg border border-[var(--surface-edge)] px-2 py-1">
                            <span className="text-[11px] font-bold surface-muted">{t('admin.ops.alertEvents.detail.silence')}</span>
                            <Select className="w-44"
                              value={silenceDuration}
                              options={silenceDurationOptions}
                              onChange={($event: any) => setSilenceDuration(String($event || '1h'))} />
                            <button className="btn btn-secondary btn-sm" type="button" disabled={detailActionLoading} onClick={silenceAlert}><Icon name="ban" size="sm" />{" "}{t('common.apply')}</button>
                          </div>
                          <button className="btn btn-secondary btn-sm" type="button" disabled={detailActionLoading} onClick={manualResolve}>
                            <Icon name="checkCircle" size="sm" />
                            {" "}
                            {t('admin.ops.alertEvents.detail.manualResolve')}
                          </button>
                        </div>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="surface-subcard p-4">
                        <div className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.ops.alertEvents.detail.firedAt')}</div>
                        <div className="mt-1 text-sm font-medium tabular-nums text-gray-900 dark:text-white">{formatDateTime(selected.fired_at || selected.created_at)}</div>
                      </div>
                      <div className="surface-subcard p-4">
                        <div className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.ops.alertEvents.detail.resolvedAt')}</div>
                        <div className="mt-1 text-sm font-medium tabular-nums text-gray-900 dark:text-white">{selected.resolved_at ? formatDateTime(selected.resolved_at) : '-'}</div>
                      </div>
                      <div className="surface-subcard p-4">
                        <div className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.ops.alertEvents.detail.ruleId')}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <div className="font-mono text-sm font-bold text-gray-900 dark:text-white">#{selected.rule_id}</div>
                          <a className="inline-flex items-center gap-1 rounded-md border border-[var(--surface-edge)] px-2 py-1 text-[11px] font-bold hover:surface-hover surface-control surface-muted"
                            href={`/admin/ops?open_alert_rules=1&alert_rule_id=${selected.rule_id}`}><Icon name="externalLink" size="xs" />{" "}{t('admin.ops.alertEvents.detail.viewRule')}</a>
                          <a className="inline-flex items-center gap-1 rounded-md border border-[var(--surface-edge)] px-2 py-1 text-[11px] font-bold hover:surface-hover surface-control surface-muted"
                            href={`/admin/ops?platform=${encodeURIComponent(getDimensionString(selected,'platform')||'')}&group_id=${selected.dimensions?.group_id || ''}&error_type=request&open_error_details=1`}><Icon name="externalLink" size="xs" />{" "}{t('admin.ops.alertEvents.detail.viewLogs')}</a>
                        </div>
                      </div>
                      <div className="surface-subcard p-4">
                        <div className="text-xs font-bold uppercase tracking-wider surface-muted">{t('admin.ops.alertEvents.detail.dimensions')}</div>
                        <div className="mt-1 text-sm text-gray-900 dark:text-white">
                          {getDimensionString(selected, 'platform') ? <div>platform={getDimensionString(selected, 'platform')}</div> : null}
                          {selected.dimensions?.group_id ? <div>group_id={selected.dimensions.group_id}</div> : null}
                          {getDimensionString(selected, 'region') ? <div>region={getDimensionString(selected, 'region')}</div> : null}
                        </div>
                      </div>
                    </div>
                    <div className="surface-subcard p-4">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-bold text-gray-900 dark:text-white">{t('admin.ops.alertEvents.detail.historyTitle')}</div>
                          <div className="mt-0.5 text-xs surface-muted">{t('admin.ops.alertEvents.detail.historyHint')}</div>
                        </div>
                        <Select className="w-[140px]"
                          value={historyRange}
                          options={historyRangeOptions}
                          onChange={($event: any) => setHistoryRange(String($event || '7d'))} />
                      </div>
                      {historyLoading ? <div className="py-6 text-center text-xs surface-muted">{t('admin.ops.alertEvents.detail.historyLoading')}</div> : history.length === 0 ? <div className="py-6 text-center text-xs surface-muted">{t('admin.ops.alertEvents.detail.historyEmpty')}</div> : <div className="record-table-scroll overflow-hidden rounded-lg border border-[var(--surface-edge)]">
                          <table className="record-table record-table-compact min-w-full divide-y divide-[var(--surface-edge)]">
                            <thead>
                              <tr>
                                <th className="px-3 py-2 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.alertEvents.table.time')}</th>
                                <th className="px-3 py-2 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.alertEvents.table.status')}</th>
                                <th className="px-3 py-2 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.alertEvents.table.metric')}</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--surface-edge)]">
                              {history.map((it) => (<tr className="hover:surface-hover" key={it.id}>
                                  <td className="px-3 py-2 text-xs surface-muted">{formatDateTime(it.fired_at || it.created_at)}</td>
                                  <td className="px-3 py-2 text-xs">
                                    <span className={cls("inline-flex items-center rounded-md px-2 py-1 text-[10px] font-bold ring-1 ring-inset", statusBadgeClass(it.status))}>{formatStatusLabel(it.status)}</span>
                                  </td>
                                  <td className="px-3 py-2 text-xs surface-muted">
                                    {typeof it.metric_value === 'number' && typeof it.threshold_value === 'number' ? <span>{it.metric_value.toFixed(2)}{" / "}{it.threshold_value.toFixed(2)}</span> : <span>-</span>}
                                  </td>
                                </tr>))}
                            </tbody>
                          </table>
                        </div>}
                    </div>
                  </div>}
              </BaseDialog>
            </div>
    </>
  )
}
