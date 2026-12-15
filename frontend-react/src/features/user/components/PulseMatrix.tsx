import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState, SectionCard } from './UserUI'
import type { MonitorCoverage, MonitorHealth, MonitorMatrixBucket, MonitorMatrixRow } from '@/api/channelMonitorV2'

export interface ZoomState { span: number; offset: number }
export interface MatrixViewState { zoom: ZoomState; scrollTop: number; scrollLeft: number; domainKey: string }
const MIN_SPAN = 0.12
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
export const resetZoom = (): ZoomState => ({ span: 1, offset: 0 })
export const clampZoom = (state: ZoomState): ZoomState => {
  const span = clamp(Number.isFinite(state.span) ? state.span : 1, MIN_SPAN, 1)
  const offset = clamp(Number.isFinite(state.offset) ? state.offset : 0, 0, Math.max(0, 1 - span))
  return { span, offset }
}
export const isZoomed = (state: ZoomState) => state.span < .999 || state.offset > .001
export function applyWheelZoom(state: ZoomState, event: Pick<WheelEvent, 'deltaY' | 'deltaX' | 'shiftKey'>, ratio: number): ZoomState {
  const current = clampZoom(state)
  const x = clamp(Number.isFinite(ratio) ? ratio : .5, 0, 1)
  if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
    if (current.span >= 1) return current
    return clampZoom({ span: current.span, offset: current.offset + ((event.shiftKey ? event.deltaY : event.deltaX) / 400) * current.span })
  }
  const direction = event.deltaY < 0 ? -1 : event.deltaY > 0 ? 1 : 0
  if (!direction) return current
  const span = clamp(current.span * (1 + direction * .12), MIN_SPAN, 1)
  const dataPosition = current.offset + x * current.span
  return clampZoom({ span, offset: dataPosition - x * span })
}
export function sliceByZoom<T>(items: T[], state: ZoomState): T[] {
  if (!items.length) return []
  const zoom = clampZoom(state)
  if (zoom.span >= .999) return [...items]
  const count = Math.max(1, Math.ceil(items.length * zoom.span))
  const start = Math.min(Math.max(0, items.length - count), Math.max(0, Math.round(zoom.offset * items.length)))
  return items.slice(start, start + count)
}

export type HealthMode = 'overall' | 'success' | 'ttft' | 'cache'
const healthScore = (health: MonitorHealth, mode: HealthMode) => mode === 'success' ? health.error_rate_score : mode === 'ttft' ? health.ttft_score : mode === 'cache' ? health.cache_score : health.score
const healthColor = (health: MonitorHealth, mode: HealthMode) => {
  const score = healthScore(health, mode)
  if (score != null) return `hsl(${clamp(score * 1.2, 0, 120)} 70% 42%)`
  const state = mode === 'success' ? health.error_rate : mode === 'cache' ? health.cache : health.overall
  return ({ healthy: '#22c55e', normal: '#16a34a', warning: '#f59e0b', degraded: '#ca8a04', partial: '#ea580c', failed: '#ef4444', error: '#ef4444', outage: '#dc2626', critical: '#ef4444' } as Record<string, string>)[state || ''] || '#9ca3af'
}
const percent = (value?: number | null) => value == null ? '-' : `${(value * 100).toFixed(2)}%`
const ms = (value?: number | null) => value == null ? '-' : value >= 1000 ? `${(value / 1000).toFixed(1)}s` : `${Math.round(value)}ms`
const rowKey = (row: MonitorMatrixRow) => [row.platform, row.group_id || 0, row.model || ''].join(':')
const rowLabel = (row: MonitorMatrixRow, other: string) => [row.platform, row.group_name || (row.group_id ? `#${row.group_id}` : ''), row.model === '__other__' ? other : row.model].filter(Boolean).join(' / ')

interface PulseMatrixProps {
  rows: MonitorMatrixRow[]
  coverage: MonitorCoverage
  mode: HealthMode
  hideThroughput: boolean
  dimensionKey: string
  viewState?: MatrixViewState
  onViewState: (state: MatrixViewState) => void
}

export function PulseMatrix({ rows, coverage, mode, hideThroughput, dimensionKey, viewState, onViewState }: PulseMatrixProps) {
  const { t } = useTranslation()
  const scrollRef = useRef<HTMLDivElement>(null)
  const headerRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState<ZoomState>(() => clampZoom(viewState?.domainKey === dimensionKey ? viewState.zoom : resetZoom()))
  const bucketStarts = useMemo(() => {
    const step = Math.max(60, coverage.bucket_seconds) * 1000
    const start = Date.parse(coverage.requested_start)
    const requestedEnd = Date.parse(coverage.requested_end || '')
    const end = Number.isFinite(requestedEnd) && requestedEnd > start ? requestedEnd : Date.parse(coverage.data_through)
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return []
    const starts: string[] = []
    for (let cursor = Math.floor(start / step) * step; cursor < end; cursor += step) starts.push(new Date(cursor).toISOString())
    return starts
  }, [coverage.requested_start, coverage.requested_end, coverage.data_through, coverage.bucket_seconds])
  const starts = useMemo(() => sliceByZoom(bucketStarts, zoom), [bucketStarts, zoom])
  const bucketLabel = coverage.bucket_seconds < 3600 ? t('channelMonitorV2.bucket.minutes', { count: coverage.bucket_seconds / 60 }) : coverage.bucket_seconds < 86400 ? t('channelMonitorV2.bucket.hours', { count: coverage.bucket_seconds / 3600 }) : t('channelMonitorV2.bucket.days', { count: coverage.bucket_seconds / 86400 })
  const zoomed = isZoomed(zoom)
  const intensity = zoomed ? Math.min(12, Math.round((1 - zoom.span) / .08)) : 0
  const cellWidth = zoomed ? 6 + intensity * 4 : 0
  const gap = zoomed ? intensity >= 4 ? 3 : 2 : starts.length > 24 ? 1 : 2
  const pulseMinWidth = zoomed ? starts.length * cellWidth + Math.max(0, starts.length - 1) * gap : 0
  const columns = `${hideThroughput ? '180px 110px 110px 110px ' : '180px 110px 110px 90px 110px '}minmax(${pulseMinWidth}px, 1fr)`
  const save = (element = scrollRef.current) => onViewState({ zoom, scrollTop: element?.scrollTop || 0, scrollLeft: element?.scrollLeft || 0, domainKey: dimensionKey })
  useEffect(() => {
    setZoom(clampZoom(viewState?.domainKey === dimensionKey ? viewState.zoom : resetZoom()))
    // A domain change starts a new viewport; ordinary refresh keeps its state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dimensionKey])
  useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    const restored = viewState?.domainKey === dimensionKey ? viewState : undefined
    element.scrollTop = restored?.scrollTop || 0
    element.scrollLeft = restored?.scrollLeft || 0
    if (headerRef.current) headerRef.current.scrollLeft = element.scrollLeft
    // Restore only when a matrix viewport is mounted, never on every poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dimensionKey])
  useEffect(() => () => { if (scrollRef.current) onViewState({ zoom, scrollTop: scrollRef.current.scrollTop, scrollLeft: scrollRef.current.scrollLeft, domainKey: dimensionKey }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const wheel = useCallback((event: WheelEvent) => {
    if (!event.ctrlKey) return
    event.preventDefault()
    const target = (event.target as HTMLElement).closest<HTMLElement>('.pulse-track') || frameRef.current
    const rect = target?.getBoundingClientRect()
    const ratio = rect && rect.width > 0 ? clamp((event.clientX - rect.left) / rect.width, 0, 1) : .5
    const next = applyWheelZoom(zoom, event, ratio)
    if (next.span === zoom.span && next.offset === zoom.offset) return
    setZoom(next)
    const element = scrollRef.current
    onViewState({ zoom: next, scrollTop: element?.scrollTop || 0, scrollLeft: element?.scrollLeft || 0, domainKey: dimensionKey })
  }, [zoom, dimensionKey, onViewState])
  useEffect(() => {
    const element = frameRef.current
    if (!element) return
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [wheel])
  const tooltip = (bucket: MonitorMatrixBucket) => {
    const metrics = bucket.metrics
    const lines = [new Date(bucket.bucket_start).toLocaleString(), t('channelMonitorV2.matrix.scoreLine', { score: healthScore(bucket.health, mode) == null ? '—' : Math.round(healthScore(bucket.health, mode)!) }), t('channelMonitorV2.metrics.successRateValue', { value: percent(1 - metrics.error_rate) }), t('channelMonitorV2.metrics.ttftValue', { value: ms(metrics.ttft.p50_ms) }), t('channelMonitorV2.metrics.cacheRateValue', { value: percent(metrics.cache_rate) })]
    if (!hideThroughput) lines.push(t('channelMonitorV2.metrics.tpsValue', { value: (metrics.tpm / 60).toLocaleString(undefined, { maximumFractionDigits: 1 }) }), t('channelMonitorV2.metrics.rpmValue', { value: metrics.rpm }))
    return lines.join('\n')
  }
  const focusCell = (row: number, column: number) => {
    const target = scrollRef.current?.querySelector<HTMLElement>(`[data-row="${row}"][data-column="${column}"]`)
    target?.focus({ preventScroll: true }); target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }
  const keyboard = (event: KeyboardEvent<HTMLSpanElement>, row: number, column: number) => {
    let nextRow = row; let nextColumn = column
    if (event.key === 'ArrowDown') nextRow++
    else if (event.key === 'ArrowUp') nextRow--
    else if (event.key === 'ArrowRight') nextColumn++
    else if (event.key === 'ArrowLeft') nextColumn--
    else if (event.key === 'Home') { nextColumn = 0; if (event.ctrlKey) nextRow = 0 }
    else if (event.key === 'End') { nextColumn = starts.length - 1; if (event.ctrlKey) nextRow = rows.length - 1 }
    else if (event.key === 'Escape') return
    else return
    event.preventDefault(); focusCell(clamp(nextRow, 0, rows.length - 1), clamp(nextColumn, 0, starts.length - 1))
  }
  return <SectionCard title={t('channelMonitorV2.matrix.title')} description={t('channelMonitorV2.matrix.description')} actions={<div className="flex items-center gap-2 text-xs surface-muted"><span>{bucketLabel}</span><ButtonLike disabled={!zoomed} onClick={() => { const next = resetZoom(); setZoom(next); onViewState({ zoom: next, scrollTop: scrollRef.current?.scrollTop || 0, scrollLeft: scrollRef.current?.scrollLeft || 0, domainKey: dimensionKey }) }}>{t('channelMonitorV2.matrix.resetZoom')}</ButtonLike></div>}>
    {!rows.length ? <EmptyState title={t('channelMonitorV2.matrix.emptyTitle')} /> : <div ref={frameRef} className="max-h-[min(42vh,420px)] overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-inset p-2" data-testid="matrix-frame">
      <div ref={headerRef} className="overflow-hidden" onScroll={() => { if (scrollRef.current) scrollRef.current.scrollLeft = headerRef.current?.scrollLeft || 0; save() }}><div className="grid items-center gap-2 py-2 text-[10px] font-semibold uppercase surface-muted" style={{ gridTemplateColumns: columns, minWidth: zoomed ? 260 + pulseMinWidth : undefined }}><span>{t('channelMonitorV2.matrix.dimension')}</span><span>{t('channelMonitorV2.metrics.successRate')}</span><span>{t('channelMonitorV2.metrics.ttft')}</span>{!hideThroughput && <span>{t('channelMonitorV2.metrics.tps')}</span>}<span>{t('channelMonitorV2.metrics.cacheRate')}</span><span className="flex justify-between gap-3"><i className="not-italic">{starts[0] ? new Date(starts[0]).toLocaleTimeString() : ''}</i><i className="not-italic">{starts.at(-1) ? new Date(starts.at(-1)!).toLocaleTimeString() : ''}</i></span></div></div>
      <div ref={scrollRef} data-testid="matrix-viewport" className="max-h-[min(42vh,420px)] overflow-auto" tabIndex={-1} onScroll={() => { if (headerRef.current) headerRef.current.scrollLeft = scrollRef.current?.scrollLeft || 0; save() }}>{rows.map((row, rowIndex) => <div key={rowKey(row)} className="grid items-center gap-2 border-b border-[var(--surface-edge)] py-1.5" style={{ gridTemplateColumns: columns, minWidth: zoomed ? 260 + pulseMinWidth : undefined }} data-row={rowIndex}>
        <span className="flex min-w-0 items-center gap-2 surface-inset px-2 py-1 text-xs" title={rowLabel(row, t('channelMonitorV2.otherModels'))}><i className="h-2 w-2 shrink-0 rounded-full" style={{ background: healthColor(row.health, mode) }} /><strong className="truncate">{rowLabel(row, t('channelMonitorV2.otherModels'))}</strong></span>
        <span className="surface-inset px-2 py-1 text-xs tabular-nums">{percent(1 - row.metrics.error_rate)}</span><span className="surface-inset px-2 py-1 text-xs tabular-nums" title={`${ms(row.metrics.ttft.avg_ms)} · P90 ${ms(row.metrics.ttft.p90_ms)}`}>{ms(row.metrics.ttft.p50_ms)}</span>{!hideThroughput && <span className="surface-inset px-2 py-1 text-xs tabular-nums">{(row.metrics.tpm / 60).toLocaleString(undefined, { maximumFractionDigits: 1 })}</span>}<span className="surface-inset px-2 py-1 text-xs tabular-nums">{percent(row.metrics.cache_rate)}</span>
        <div className="pulse-track grid items-stretch" style={{ gridTemplateColumns: `repeat(${Math.max(1, starts.length)}, minmax(${cellWidth}px, 1fr))`, gap, minWidth: pulseMinWidth, height: 16 } as CSSProperties}>{starts.map((start, column) => { const bucket = row.buckets.find(item => new Date(item.bucket_start).toISOString() === start); return <span key={start} role="img" tabIndex={0} data-row={rowIndex} data-column={column} aria-label={bucket ? tooltip(bucket) : t('channelMonitorV2.matrix.noTrafficAt', { time: start })} title={bucket ? tooltip(bucket) : undefined} className="rounded-sm" style={{ background: bucket ? healthColor(bucket.health, mode) : '#d1d5db' }} onKeyDown={event => keyboard(event, rowIndex, column)} /> })}</div>
      </div>)}</div>
    </div>}
    <div className="mt-3 space-y-2 text-[11px] surface-muted" aria-label={t('channelMonitorV2.matrix.legendAria')}><div className="flex items-center gap-2"><span>{t('channelMonitorV2.matrix.bad')}</span><div className="h-2.5 flex-1 rounded-full bg-gradient-to-r from-red-500 via-yellow-400 to-green-500" /><span>{t('channelMonitorV2.matrix.good')}</span></div><div className="flex flex-wrap gap-4">{['healthyLegend', 'warningLegend', 'criticalLegend', 'unknownLegend'].map(key => <span key={key}><i className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: key === 'healthyLegend' ? '#22c55e' : key === 'warningLegend' ? '#f59e0b' : key === 'criticalLegend' ? '#ef4444' : '#9ca3af' }} />{t(`channelMonitorV2.matrix.${key}`)}</span>)}</div></div>
  </SectionCard>
}
function ButtonLike({ children, disabled, onClick }: { children: React.ReactNode; disabled?: boolean; onClick: () => void }) {
  return <button type="button" className="btn btn-secondary btn-xs" disabled={disabled} onClick={onClick}>{children}</button>
}
