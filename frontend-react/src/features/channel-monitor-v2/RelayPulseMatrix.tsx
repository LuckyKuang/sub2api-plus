import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/common/Icon'
import VueEmptyState from '@/components/common/VueEmptyState'
import { formatCompactNumber } from '@/utils/format'
import type { MonitorCoverage, MonitorHealth, MonitorMatrixBucket, MonitorMatrixRow, MonitorMetric } from '@/api/channelMonitorV2'
import {
  formatLatencyPrivacy, formatMonitorMs, monitorIntlLocale, tokensPerSecondFromTpm,
  healthModeScore, healthScoreClass,
} from './monitorFormat'
import { applyWheelZoom, clientXRatio, isZoomed, resetZoom, sliceByZoom, type ZoomState, type MatrixViewState } from './monitorZoom'
import './RelayPulseMatrix.css'

type HealthMode = 'overall' | 'success' | 'ttft' | 'cache'
type AlignedSlot = { start: string; bucket?: MonitorMatrixBucket }

interface Props {
  rows: MonitorMatrixRow[]
  coverage: MonitorCoverage
  healthMode: HealthMode
  showThroughput?: boolean
  dimensionKey?: string
  viewState?: MatrixViewState
  onUpdateViewState?: (state: MatrixViewState) => void
  onViewState?: (state: MatrixViewState) => void
  className?: string
}

function rowKey(row: MonitorMatrixRow) { return [row.platform, row.group_id || 0, row.model || ''].join(':') }

/** Port of frontend/src/features/channel-monitor-v2/RelayPulseMatrix.vue (rows rendered in flow). */
export default function RelayPulseMatrix({ rows, coverage, healthMode, showThroughput = true, dimensionKey, viewState, onUpdateViewState, onViewState, className }: Props) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language || undefined
  const emitState = (state: MatrixViewState) => { onViewState?.(state); onUpdateViewState?.(state) }
  const tooltipRef = useRef<HTMLDivElement>(null)
  const matrixFrameRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const headerRailRef = useRef<HTMLDivElement>(null)
  const headerRef = useRef<HTMLDivElement>(null)
  const tableRef = useRef<HTMLDivElement>(null)
  const [viewport, setViewport] = useState(() => ({ width: typeof window === 'undefined' ? 1024 : window.innerWidth, height: 0 }))
  const [scrollTop, setScrollTop] = useState(0)
  const [pendingFocus, setPendingFocus] = useState<{ row: number; column: number; key: string; start: string } | null>(null)
  const [focusedCell, setFocusedCell] = useState<{ key: string; row: number; column: number } | null>(null)
  const [headerHeight, setHeaderHeight] = useState(36)
  const [headerWidth, setHeaderWidth] = useState<number | null>(null)
  const [scrollbarWidth, setScrollbarWidth] = useState(0)
  const domainKey = useMemo(() => JSON.stringify([
    dimensionKey || [coverage.requested_start, coverage.requested_end], coverage.bucket_seconds,
  ]), [dimensionKey, coverage.requested_start, coverage.requested_end, coverage.bucket_seconds])
  const [zoom, setZoom] = useState<ZoomState>(() => viewState?.zoom || resetZoom())
  const [tooltipLines, setTooltipLines] = useState<string[]>([])
  const pointRef = useRef({ x: 0, y: 0 })
  const frameRef = useRef(0)

  const saveViewport = useCallback((nextZoom = zoom) => {
    const element = scrollRef.current
    emitState({
      zoom: nextZoom,
      scrollTop: element?.scrollTop ?? viewState?.scrollTop ?? 0,
      scrollLeft: element?.scrollLeft ?? viewState?.scrollLeft ?? 0,
      domainKey,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [domainKey, viewState?.scrollLeft, viewState?.scrollTop, zoom, onUpdateViewState, onViewState])
  const zoomed = isZoomed(zoom)
  const coverageStart = coverage.requested_start
  const coverageEnd = coverage.requested_end
  const dataThrough = coverage.data_through
  const bucketSeconds = coverage.bucket_seconds
  const allBucketStarts = useMemo(() => {
    const step = Math.max(60, bucketSeconds) * 1000
    const requestedStart = new Date(coverageStart).getTime()
    const requestedEndRaw = coverageEnd ? new Date(coverageEnd).getTime() : NaN
    const dataThroughTs = new Date(dataThrough).getTime()
    const end = Number.isFinite(requestedEndRaw) && requestedEndRaw > requestedStart ? requestedEndRaw : dataThroughTs
    if (![requestedStart, end].every(Number.isFinite) || requestedStart >= end) return []
    const starts: string[] = []
    for (let cursor = Math.floor(requestedStart / step) * step; cursor < end; cursor += step) starts.push(new Date(cursor).toISOString())
    return starts
  }, [coverageStart, coverageEnd, dataThrough, bucketSeconds])
  const bucketStarts = useMemo(() => sliceByZoom(allBucketStarts, zoom), [allBucketStarts, zoom])
  const axisFormatter = useMemo(() => new Intl.DateTimeFormat(locale, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }), [locale])
  const timeFormatter = useMemo(() => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }), [locale])
  const numberFormatter = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }), [locale])
  const rateFormatter = useMemo(() => new Intl.NumberFormat(monitorIntlLocale(), { maximumFractionDigits: 1 }), [locale]) // eslint-disable-line react-hooks/exhaustive-deps
  const percentFormatters = useMemo(() => [1, 2].map(digits => new Intl.NumberFormat(monitorIntlLocale(), { minimumFractionDigits: digits, maximumFractionDigits: digits })), [locale]) // eslint-disable-line react-hooks/exhaustive-deps
  const formatAxisTime = (value: string) => axisFormatter.format(new Date(value))
  const bucketRanges = useMemo(() => new Map(allBucketStarts.map(start => [start,
    `${formatAxisTime(start)} - ${timeFormatter.format(new Date(new Date(start).getTime() + bucketSeconds * 1000))}`,
  ])), [allBucketStarts, bucketSeconds, axisFormatter, timeFormatter]) // eslint-disable-line react-hooks/exhaustive-deps
  const formatBucketRange = (value: string) => bucketRanges.get(new Date(value).toISOString()) || ''
  const bucketLabel = useMemo(() => {
    const minutes = Math.max(60, bucketSeconds) / 60
    if (minutes < 60) return t('channelMonitorV2.bucket.minutes', { count: minutes })
    const hours = minutes / 60
    if (hours < 24) return t('channelMonitorV2.bucket.hours', { count: hours })
    return t('channelMonitorV2.bucket.days', { count: hours / 24 })
  }, [bucketSeconds, t])
  const formatPercent = (value: number) => `${percentFormatters[value < 0.01 ? 1 : 0].format((value || 0) * 100)}%`
  const formatRate = (value: number) => value == null || Number.isNaN(Number(value)) ? '0' : Math.abs(value) < 1000 ? rateFormatter.format(value) : formatCompactNumber(value)
  const formatMs = (value: number | null) => formatMonitorMs(value)
  const formatTps = (tpm: number | null | undefined) => formatRate(tokensPerSecondFromTpm(tpm))
  const exactTps = (tpm: number | null | undefined) => numberFormatter.format(tokensPerSecondFromTpm(tpm))
  const latencyPrivacy = (metric: { p50_ms?: number | null; p90_ms?: number | null; avg_ms?: number | null; p95_ms?: number | null } | null | undefined) =>
    formatLatencyPrivacy(metric?.p50_ms ?? null, metric?.p90_ms, metric?.avg_ms, metric?.p95_ms ?? null)
  const cellClass = (health: MonitorHealth, requestCount: number) => healthScoreClass(health, healthMode, requestCount)
  const successRate = (metrics: MonitorMetric) => {
    const noCount = metrics.request_count <= 0
    const noTP = (metrics.rpm || 0) <= 0 && (metrics.tpm || 0) <= 0
    if (noCount && noTP && showThroughput) return '-'
    return formatPercent(1 - (metrics.error_rate || 0))
  }
  const rowLabel = (row: MonitorMatrixRow) => {
    const parts = [row.platform]
    if (row.group_name || row.group_id) parts.push(row.group_name || `#${row.group_id}`)
    if (row.model) parts.push(row.model === '__other__' ? t('channelMonitorV2.otherModels') : row.model)
    return parts.join(' / ')
  }
  const formatScore = (health: MonitorHealth) => {
    const score = healthModeScore(health, healthMode)
    return score == null ? '—' : `${Math.round(score)}`
  }
  const bucketTooltipLines = (bucket: MonitorMatrixBucket) => {
    const metrics = bucket.metrics
    const lines = [
      formatBucketRange(bucket.bucket_start),
      t('channelMonitorV2.matrix.scoreLine', { score: formatScore(bucket.health) }),
      t('channelMonitorV2.metrics.successRateValue', { value: successRate(metrics) }),
      t('channelMonitorV2.metrics.ttftValue', { value: latencyPrivacy(metrics.ttft) }),
    ]
    if (showThroughput) lines.push(t('channelMonitorV2.metrics.tpsValue', { value: formatTps(metrics.tpm) }))
    lines.push(
      t('channelMonitorV2.metrics.cacheRateValue', { value: formatPercent(metrics.cache_rate) }),
      t('channelMonitorV2.metrics.errorRateValue', { value: formatPercent(metrics.error_rate) }),
    )
    if (showThroughput) lines.push(t('channelMonitorV2.metrics.rpmValue', { value: formatRate(metrics.rpm) }))
    lines.push(t('channelMonitorV2.metrics.durationValue', { value: latencyPrivacy(metrics.duration) }))
    return lines
  }
  const bucketTooltip = (bucket: MonitorMatrixBucket) => bucketTooltipLines(bucket).join('\n')
  const positionTooltip = () => {
    frameRef.current = 0
    const element = tooltipRef.current
    if (!element) return
    const point = pointRef.current
    const { width, height } = element.getBoundingClientRect()
    const left = Math.max(12, Math.min(window.innerWidth - width - 12, point.x - width / 2))
    const above = point.y - height - 12
    const top = Math.max(12, Math.min(window.innerHeight - height - 12, above >= 12 ? above : point.y + 12))
    element.style.left = `${left}px`
    element.style.top = `${top}px`
  }
  const schedulePosition = () => { if (!frameRef.current) frameRef.current = requestAnimationFrame(positionTooltip) }
  const showTooltip = (event: React.MouseEvent | React.FocusEvent, slot: AlignedSlot) => {
    if ('clientX' in event) pointRef.current = { x: event.clientX, y: event.clientY }
    else {
      const rect = (event.target as HTMLElement | null)?.getBoundingClientRect()
      if (!rect) return
      pointRef.current = { x: rect.left + rect.width / 2, y: rect.top }
    }
    const lines = slot.bucket ? bucketTooltipLines(slot.bucket) : [formatBucketRange(slot.start), t('channelMonitorV2.matrix.noTraffic')]
    setTooltipLines(lines)
  }
  const moveTooltip = (event: React.MouseEvent) => {
    pointRef.current = { x: event.clientX, y: event.clientY }
    if (tooltipLines.length) schedulePosition()
  }
  const hideTooltip = () => setTooltipLines([])
  useLayoutEffect(() => {
    if (!tooltipLines.length) return
    positionTooltip()
    return () => { if (frameRef.current) cancelAnimationFrame(frameRef.current); frameRef.current = 0 }
  }, [tooltipLines])
  useEffect(() => () => { if (frameRef.current) cancelAnimationFrame(frameRef.current) }, [])

  const bucketStartIndex = useMemo(() => {
    const map = new Map<string, number>()
    bucketStarts.forEach((start, index) => map.set(start, index))
    return map
  }, [bucketStarts])
  const alignedRows = useMemo(() => rows.map(row => {
    const slots: AlignedSlot[] = bucketStarts.map(start => ({ start }))
    for (const bucket of row.buckets || []) {
      const index = bucketStartIndex.get(new Date(bucket.bucket_start).toISOString())
      if (index != null) slots[index] = { start: bucketStarts[index], bucket }
    }
    return { row, slots, key: rowKey(row) }
  }), [rows, bucketStarts, bucketStartIndex])
  const rowHeight = viewport.width <= 640 ? 48 : 36
  const overscan = 4
  const bodyHeight = alignedRows.length * rowHeight
  const focusedIndex = focusedCell ? alignedRows.findIndex(entry => entry.key === focusedCell.key) : -1
  const resolvedFocused = useMemo(() => {
    if (!focusedCell || !alignedRows.length || !bucketStarts.length) return null
    const rowIndex = focusedIndex >= 0 ? focusedIndex : Math.min(focusedCell.row, alignedRows.length - 1)
    const column = Math.min(focusedCell.column, bucketStarts.length - 1)
    return { rowIndex, column, key: alignedRows[rowIndex]!.key }
  }, [focusedCell, focusedIndex, alignedRows, bucketStarts.length])
  const pendingRowIndex = pendingFocus ? alignedRows.findIndex(entry => entry.key === pendingFocus.key) : -1
  const resolvedPending = useMemo(() => {
    if (!pendingFocus || pendingRowIndex < 0 || !bucketStarts.length) return null
    const exactColumn = bucketStarts.indexOf(pendingFocus.start)
    const column = exactColumn >= 0 ? exactColumn : Math.min(pendingFocus.column, bucketStarts.length - 1)
    return { rowIndex: pendingRowIndex, column, key: pendingFocus.key, start: bucketStarts[column]! }
  }, [pendingFocus, pendingRowIndex, bucketStarts])
  const visibleStart = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan)
  const visibleCount = Math.max(1, Math.ceil(Math.max(viewport.height, rowHeight) / rowHeight)) + overscan * 2 + 1
  const visibleEnd = Math.min(alignedRows.length, visibleStart + visibleCount)
  const renderedIndexes = new Set<number>()
  for (let index = visibleStart; index < visibleEnd; index += 1) renderedIndexes.add(index)
  if (resolvedPending) renderedIndexes.add(resolvedPending.rowIndex)
  if (resolvedFocused) renderedIndexes.add(resolvedFocused.rowIndex)
  const visibleRows = [...renderedIndexes].sort((left, right) => left - right).map(index => ({
    index, entry: alignedRows[index]!, start: index * rowHeight,
  }))
  useLayoutEffect(() => {
    if (!pendingFocus) return
    if (!resolvedPending) { setPendingFocus(null); return }
    const cell = scrollRef.current?.querySelector<HTMLElement>(`[data-index="${resolvedPending.rowIndex}"] [data-column="${resolvedPending.column}"]`)
    if (!cell) return
    cell.focus({ preventScroll: true })
    if (document.activeElement !== cell) return
    setFocusedCell({ key: resolvedPending.key, row: resolvedPending.rowIndex, column: resolvedPending.column })
    setPendingFocus(null)
  }, [pendingFocus, resolvedPending, rows.length, viewport.width, viewport.height, scrollTop])
  useLayoutEffect(() => {
    if (!focusedCell || pendingFocus) return
    if (!resolvedFocused) { setFocusedCell(null); return }
    const cell = scrollRef.current?.querySelector<HTMLElement>(`[data-index="${resolvedFocused.rowIndex}"] [data-column="${resolvedFocused.column}"]`)
    if (!cell) return
    if (document.activeElement !== cell) cell.focus({ preventScroll: true })
    if (resolvedFocused.key !== focusedCell.key || resolvedFocused.rowIndex !== focusedCell.row || resolvedFocused.column !== focusedCell.column) {
      setFocusedCell({ key: resolvedFocused.key, row: resolvedFocused.rowIndex, column: resolvedFocused.column })
    }
  }, [focusedCell, resolvedFocused, pendingFocus])
  const intensity = zoomed ? Math.min(12, Math.round((1 - zoom.span) / 0.08)) : 0
  const pulseMinWidth = useMemo(() => {
    const count = Math.max(1, bucketStarts.length)
    if (!zoomed) return '0px'
    const width = 6 + intensity * 4
    const gap = intensity >= 4 ? 3 : 2
    return `${count * width + Math.max(0, count - 1) * gap}px`
  }, [bucketStarts.length, zoomed, intensity])
  const pulseStyle = useMemo(() => {
    const count = Math.max(1, bucketStarts.length)
    const gapPx = !zoomed ? (count > 24 ? 1 : 2) : intensity >= 4 ? 3 : 2
    const minCell = !zoomed ? '0' : `${6 + intensity * 4}px`
    return { gridTemplateColumns: `repeat(${count}, minmax(${minCell}, 1fr))`, gap: `${gapPx}px`, height: '16px', minWidth: pulseMinWidth }
  }, [bucketStarts.length, zoomed, intensity, pulseMinWidth])
  const tableStyle = useMemo(() => ({
    '--bucket-count': String(Math.max(1, bucketStarts.length)),
    minWidth: zoomed ? `calc(260px + ${pulseMinWidth})` : '0',
  } as React.CSSProperties), [bucketStarts.length, zoomed, pulseMinWidth])
  const headerStyle = useMemo(() => ({ ...tableStyle, ...(headerWidth == null ? {} : { width: `${headerWidth}px` }) }), [tableStyle, headerWidth])
  const scrollStyle = useMemo(() => ({ maxHeight: `max(0px, calc(min(42vh, 420px) - ${headerHeight + 16}px))` }), [headerHeight])
  const headerRailStyle = useMemo(() => ({ marginRight: `${scrollbarWidth}px` }), [scrollbarWidth])
  const axisStart = bucketStarts.length ? formatAxisTime(bucketStarts[0]) : '时间脉冲'
  const axisEnd = bucketStarts.length ? formatAxisTime(bucketStarts[bucketStarts.length - 1]) : ''

  const syncHeaderGeometry = () => {
    const viewport = scrollRef.current
    const table = tableRef.current
    if (!viewport || !table) return
    const width = table.getBoundingClientRect().width
    if (width > 0) setHeaderWidth(width)
    const gutter = Math.max(0, viewport.offsetWidth - viewport.clientWidth)
    setScrollbarWidth(gutter)
    const height = headerRef.current?.getBoundingClientRect().height
    if (height) setHeaderHeight(height)
  }
  const hasRows = rows.length > 0
  useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    const restored = viewState?.domainKey === domainKey ? viewState : undefined
    element.scrollTop = restored?.scrollTop || 0
    element.scrollLeft = restored?.scrollLeft || 0
    setScrollTop(element.scrollTop)
    if (headerRailRef.current) headerRailRef.current.scrollLeft = element.scrollLeft
    const measureViewport = () => {
      const rect = element.getBoundingClientRect()
      const width = rect.width || element.clientWidth || window.innerWidth
      const height = rect.height || element.clientHeight
      setViewport(previous => previous.width === width && previous.height === height ? previous : { width, height })
    }
    measureViewport()
    syncHeaderGeometry()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => { measureViewport(); syncHeaderGeometry() })
    observer.observe(element)
    if (tableRef.current) observer.observe(tableRef.current)
    if (headerRef.current) observer.observe(headerRef.current)
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [domainKey, hasRows])
  useEffect(() => {
    setZoom(viewState?.zoom || resetZoom())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [domainKey])
  useLayoutEffect(() => {
    const element = scrollRef.current
    if (!element || !hasRows) return
    const maximum = Math.max(0, alignedRows.length * rowHeight - (viewport.height || rowHeight))
    if (element.scrollTop > maximum) {
      element.scrollTop = maximum
      setScrollTop(maximum)
      saveViewport()
    }
  }, [alignedRows.length, rowHeight, viewport.height, hasRows, saveViewport])
  const onMatrixWheel = (event: WheelEvent) => {
    if (!event.ctrlKey) return
    event.preventDefault()
    const pulse = (event.target as HTMLElement | null)?.closest<HTMLElement>('.pulse-track')
    const next = applyWheelZoom(zoom, event, clientXRatio(event.clientX, pulse || scrollRef.current))
    if (next === zoom) return
    hideTooltip()
    setZoom(next)
    saveViewport(next)
  }
  const wheelHandlerRef = useRef(onMatrixWheel)
  wheelHandlerRef.current = onMatrixWheel
  useEffect(() => {
    const frame = matrixFrameRef.current
    if (!frame || !hasRows) return
    const listener = (event: WheelEvent) => wheelHandlerRef.current(event)
    frame.addEventListener('wheel', listener, { passive: false })
    return () => frame.removeEventListener('wheel', listener)
  }, [hasRows])
  const resetMatrixZoom = () => {
    if (!zoomed) return
    const next = resetZoom()
    hideTooltip()
    setZoom(next)
    saveViewport(next)
  }
  const onScroll = () => {
    if (headerRailRef.current && scrollRef.current && headerRailRef.current.scrollLeft !== scrollRef.current.scrollLeft) headerRailRef.current.scrollLeft = scrollRef.current.scrollLeft
    setScrollTop(scrollRef.current?.scrollTop ?? 0)
    hideTooltip()
    saveViewport()
  }
  const onHeaderScroll = () => {
    if (headerRailRef.current && scrollRef.current && headerRailRef.current.scrollLeft !== scrollRef.current.scrollLeft) scrollRef.current.scrollLeft = headerRailRef.current.scrollLeft
    hideTooltip()
    saveViewport()
  }
  const focusCell = (rowIndex: number, column: number) => {
    if (!rows.length || !bucketStarts.length) return
    const nextRow = Math.max(0, Math.min(rowIndex, rows.length - 1))
    const nextColumn = Math.max(0, Math.min(column, bucketStarts.length - 1))
    const element = scrollRef.current
    if (element) {
      const rowSize = viewport.width <= 640 ? 48 : 36
      const targetTop = nextRow * rowSize
      const maximum = Math.max(0, rows.length * rowSize - viewport.height)
      const currentTop = element.scrollTop
      const currentBottom = currentTop + (viewport.height || rowSize)
      let nextTop = currentTop
      if (targetTop < currentTop) nextTop = targetTop
      else if (targetTop + rowSize > currentBottom) nextTop = Math.min(maximum, targetTop + rowSize - viewport.height)
      nextTop = Math.max(0, Math.min(nextTop, maximum))
      if (nextTop !== currentTop) {
        element.scrollTop = nextTop
        setScrollTop(nextTop)
      }
    }
    setPendingFocus({ row: nextRow, column: nextColumn, key: alignedRows[nextRow]!.key, start: bucketStarts[nextColumn]! })
  }
  const onCellKeydown = (event: React.KeyboardEvent, rowIndex: number, column: number) => {
    const columns = bucketStarts.length
    let nextRow = rowIndex
    let nextColumn = column
    if (event.key === 'ArrowDown') nextRow++
    else if (event.key === 'ArrowUp') nextRow--
    else if (event.key === 'ArrowRight') nextColumn++
    else if (event.key === 'ArrowLeft') nextColumn--
    else if (event.key === 'Home') { nextColumn = 0; if (event.ctrlKey) nextRow = 0 }
    else if (event.key === 'End') { nextColumn = columns - 1; if (event.ctrlKey) nextRow = rows.length - 1 }
    else if (event.key === 'PageDown' || event.key === 'PageUp') {
      const page = Math.max(1, Math.floor((scrollRef.current?.clientHeight || 360) / (viewport.width <= 640 ? 48 : 36)) - 1)
      nextRow += event.key === 'PageDown' ? page : -page
    } else if (event.key === 'Tab') {
      const flat = rowIndex * columns + column + (event.shiftKey ? -1 : 1)
      if (flat < 0 || flat >= rows.length * columns) { setFocusedCell(null); return }
      nextRow = Math.floor(flat / columns); nextColumn = flat % columns
    } else if (event.key === 'Escape') { hideTooltip(); return } else return
    event.preventDefault()
    focusCell(Math.max(0, Math.min(nextRow, rows.length - 1)), Math.max(0, Math.min(nextColumn, columns - 1)))
  }

  return <section className={'card workspace-shell flex min-h-[360px] flex-col overflow-visible !p-6' + (className ? ' ' + className : '')}>
    <div className="card-header mb-4 flex shrink-0 flex-wrap items-start justify-between gap-3 !border-0 !p-0">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-sm font-bold text-gray-900 dark:text-white">
          <span className="inline-flex h-4 w-4 text-emerald-500" aria-hidden="true"><Icon name="grid" size="sm" /></span>
          {t('channelMonitorV2.matrix.title')}
        </h2>
        <p className="mt-0.5 text-xs surface-muted">{t('channelMonitorV2.matrix.description')}</p>
      </div>
      <div className="flex w-full min-w-0 flex-wrap items-center justify-end gap-2 text-xs sm:w-auto surface-muted">
        <span className="badge badge-gray shrink-0">{bucketLabel}</span>
        <span className="hidden text-[11px] sm:inline surface-muted">{t('channelMonitorV2.matrix.wheelZoomX')}</span>
        <button type="button" className="btn btn-secondary btn-xs shrink-0" disabled={!zoomed} onClick={resetMatrixZoom}>{t('channelMonitorV2.matrix.resetZoom')}</button>
      </div>
    </div>
    <div className="card-body min-h-0 flex-1 !p-0">
      {rows.length > 0 ? <div ref={matrixFrameRef} className="matrix-frame max-h-[min(42vh,420px)] max-w-full rounded-lg border border-[var(--surface-edge)] surface-inset p-2">
        <div ref={headerRailRef} className="matrix-header-rail" style={headerRailStyle} onScroll={onHeaderScroll}>
          <div ref={headerRef} className={'matrix-header matrix-row w-full text-[10px] font-semibold uppercase tracking-wide surface-muted ' + (showThroughput ? 'matrix-row--with-tps' : '')} style={headerStyle}>
            <span>{t('channelMonitorV2.matrix.dimension')}</span>
            <span>{t('channelMonitorV2.metrics.successRate')}</span>
            <span>{t('channelMonitorV2.metrics.ttft')}</span>
            {showThroughput && <span>{t('channelMonitorV2.metrics.tps')}</span>}
            <span>{t('channelMonitorV2.metrics.cacheRate')}</span>
            <span className="pulse-axis flex justify-between gap-3"><i className="not-italic">{axisStart}</i><i className="not-italic">{axisEnd}</i></span>
          </div>
        </div>
        <div ref={scrollRef} className="matrix-scroll max-w-full overflow-auto" style={scrollStyle} onScroll={onScroll}  onBlur={event => { if (!scrollRef.current?.contains(event.relatedTarget as Node | null)) { setFocusedCell(null); setPendingFocus(null); hideTooltip() } }}>
          <div ref={tableRef} className="matrix-table w-full" style={tableStyle}>
            <div className="matrix-virtual-body relative" style={{ height: `${bodyHeight}px` }}>
              {visibleRows.map(({ entry, index: rowIndex, start }) => <div key={entry.key} data-index={rowIndex} data-row-key={entry.key}
                style={{ transform: `translateY(${start}px)` }}
                className={'matrix-data-row matrix-row absolute inset-x-0 top-0 border-b border-[var(--surface-edge)] ' + (showThroughput ? 'matrix-row--with-tps' : '')}>
                <div className="dimension-cell flex min-w-0 items-center gap-2 surface-inset" title={rowLabel(entry.row)}>
                  <span className={'status-dot ' + cellClass(entry.row.health, entry.row.metrics.request_count)}></span>
                  <strong className="truncate text-xs font-semibold text-gray-800 dark:text-gray-100">{rowLabel(entry.row)}</strong>
                </div>
                <strong className="summary-value surface-inset text-xs font-medium tabular-nums surface-muted">{successRate(entry.row.metrics)}</strong>
                <strong className="summary-value surface-inset text-xs font-medium tabular-nums surface-muted" title={latencyPrivacy(entry.row.metrics.ttft)}>{formatMs(entry.row.metrics.ttft.p50_ms)}</strong>
                {showThroughput && <strong className="summary-value surface-inset text-xs font-medium tabular-nums surface-muted" title={exactTps(entry.row.metrics.tpm)}>{formatTps(entry.row.metrics.tpm)}</strong>}
                <strong className="summary-value surface-inset text-xs font-medium tabular-nums surface-muted">{formatPercent(entry.row.metrics.cache_rate)}</strong>
                <div className="pulse-track grid items-stretch" style={pulseStyle}>
                  {entry.slots.map((slot, column) => <span key={slot.start}
                    className={'pulse-cell relative rounded-sm border-0 p-0 outline-offset-1 ' + (slot.bucket ? cellClass(slot.bucket.health, slot.bucket.metrics.request_count) : 'health-unknown') + ' ' + (slot.bucket ? 'has-data' : 'is-empty')}
                    data-column={column} tabIndex={0} role="img"
                    aria-label={slot.bucket ? bucketTooltip(slot.bucket) : t('channelMonitorV2.matrix.noTrafficAt', { time: formatBucketRange(slot.start) })}
                    onMouseEnter={event => showTooltip(event, slot)}
                    onMouseMove={moveTooltip}
                    onMouseLeave={hideTooltip}
                    onFocus={event => { setFocusedCell({ key: entry.key, row: rowIndex, column }); showTooltip(event, slot) }}
                    onKeyDown={event => onCellKeydown(event, rowIndex, column)}
                    onBlur={hideTooltip} />)}
                </div>
              </div>)}
            </div>
          </div>
        </div>
      </div> : <div className="flex min-h-[200px] items-center justify-center py-8">
        <VueEmptyState title={t('channelMonitorV2.matrix.emptyTitle')} description={t('channelMonitorV2.empty.description')} />
      </div>}
      <div className="mt-4 flex flex-col gap-2" aria-label={t('channelMonitorV2.matrix.legendAria')}>
        <div className="flex items-center gap-2 text-[11px] surface-muted">
          <span className="shrink-0">{t('channelMonitorV2.matrix.bad')}</span>
          <div className="score-legend h-2.5 flex-1 overflow-hidden rounded-full"></div>
          <span className="shrink-0">{t('channelMonitorV2.matrix.good')}</span>
        </div>
        <div className="flex flex-wrap gap-4 text-[11px] surface-muted">
          <span className="inline-flex items-center gap-1.5"><i className="status-dot health-score10"></i>{t('channelMonitorV2.matrix.healthyLegend')}</span>
          <span className="inline-flex items-center gap-1.5"><i className="status-dot health-score6"></i>{t('channelMonitorV2.matrix.warningLegend')}</span>
          <span className="inline-flex items-center gap-1.5"><i className="status-dot health-score2"></i>{t('channelMonitorV2.matrix.criticalLegend')}</span>
          <span className="inline-flex items-center gap-1.5"><i className="status-dot health-unknown"></i>{t('channelMonitorV2.matrix.unknownLegend')}</span>
        </div>
      </div>
    </div>
    {tooltipLines.length > 0 && createPortal(<div ref={tooltipRef} className="matrix-floating-tooltip surface-panel" role="tooltip">
      {tooltipLines.map((line, index) => <span key={index} className={'matrix-floating-tooltip-line' + (index === 0 ? ' matrix-floating-tooltip-title' : '')}>{line}</span>)}
    </div>, document.body)}
  </section>
}
