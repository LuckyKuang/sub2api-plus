import { createContext, useContext, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type InputHTMLAttributes, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useVirtualizer } from '@tanstack/react-virtual'
import { EmptyState, cx } from './primitives'
import { useStaticTableHeader } from './useStaticTableHeader'
import './DataTable.css'

export const UserTableLayout = createContext(false)

export type RowKey = string | number
export interface SortState { key: string; order: 'asc' | 'desc' }
export interface DataColumn<T = Record<string, unknown>> {
  key: string
  label: ReactNode
  mobileLabel?: ReactNode
  sortable?: boolean
  sticky?: 'left' | 'right' | false
  width?: number | string
  /** Vue `column.class`. */
  className?: string
  formatter?: (value: unknown, row: T) => ReactNode
  /** Vue `cell-<key>` slot. */
  render?: (row: T, value: unknown) => ReactNode
  /** Vue `header-<key>` slot. */
  renderHeader?: (column: DataColumn<T>, state: { sortKey: string; sortOrder: 'asc' | 'desc' }) => ReactNode
}

interface Preferences { version: 1; sort: SortState | null; visible: string[]; order: string[] }

function readPreferences<T>(key: string | undefined, columns: DataColumn<T>[]): Preferences | null {
  if (!key) return null
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<Preferences>
    if (parsed.version !== 1 || !Array.isArray(parsed.visible) || !Array.isArray(parsed.order)) return null
    const keys = new Set(columns.map(column => column.key))
    const visible = [...new Set(parsed.visible.filter(item => typeof item === 'string' && keys.has(item)))]
    const order = [...new Set(parsed.order.filter(item => typeof item === 'string' && keys.has(item)))]
    for (const column of columns) if (!order.includes(column.key)) order.push(column.key)
    if (!visible.length) return null
    const sort = parsed.sort && keys.has(parsed.sort.key) && columns.find(column => column.key === parsed.sort?.key)?.sortable && (parsed.sort.order === 'asc' || parsed.sort.order === 'desc') ? parsed.sort : null
    return { version: 1, sort, visible, order }
  } catch { return null }
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const isNullishOrEmpty = (value: unknown) => value === null || value === undefined || value === ''
function toFiniteNumberOrNull(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return null
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}
function toSortableString(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (value instanceof Date) return value.toISOString()
  try { return JSON.stringify(value) } catch { return String(value) }
}
function compareSortValues(a: unknown, b: unknown): number {
  const aEmpty = isNullishOrEmpty(a)
  const bEmpty = isNullishOrEmpty(b)
  if (aEmpty && bEmpty) return 0
  if (aEmpty) return 1
  if (bEmpty) return -1
  const aNum = toFiniteNumberOrNull(a)
  const bNum = toFiniteNumberOrNull(b)
  if (aNum !== null && bNum !== null) return aNum === bNum ? 0 : aNum < bNum ? -1 : 1
  const result = collator.compare(toSortableString(a), toSortableString(b))
  return result === 0 ? 0 : result < 0 ? -1 : 1
}

function sameIdentityMultiset(left: unknown[], right: unknown[]) {
  if (left.length !== right.length) return false
  const counts = new Map<unknown, number>()
  for (const value of left) counts.set(value, (counts.get(value) ?? 0) + 1)
  for (const value of right) {
    const count = counts.get(value)
    if (!count) return false
    if (count === 1) counts.delete(value); else counts.set(value, count - 1)
  }
  return counts.size === 0
}

export interface DataTableProps<T = Record<string, unknown>> {
  columns: DataColumn<T>[]
  data: T[]
  loading?: boolean
  error?: ReactNode
  onRetry?: () => void
  preferencesKey?: string
  dataTest?: string
  stickyFirstColumn?: boolean
  stickyActionsColumn?: boolean
  rowKey?: string | ((row: T) => RowKey)
  /** Default sort configuration (only applied when there is no persisted sort state). */
  defaultSortKey?: string
  defaultSortOrder?: 'asc' | 'desc'
  /** Persist sort state (key + order) to localStorage using this key. */
  sortStorageKey?: string
  /** Server-side sorting emits `onSortChange` and never reorders the rows. */
  serverSideSort?: boolean
  onSortChange?: (key: string, order: 'asc' | 'desc') => void
  clickableRows?: boolean
  onRowClick?: (row: T) => void
  activeRowKey?: RowKey | null
  estimateRowHeight?: number
  overscan?: number
  virtualizeThreshold?: number
  selectable?: boolean
  selectedKeys?: RowKey[]
  onSelectionChange?: (keys: RowKey[]) => void
  selectionLabel?: string | ((row: T) => string)
  /** Vue USER_TABLE_LAYOUT_KEY: fall back to cards when the table cannot fit. */
  userTableLayout?: boolean
  forceMobile?: boolean
  /** Vue `empty` slot. */
  emptyState?: ReactNode
  /** Vue named slots (e.g. cell-*, header-*, empty) from 1:1 ports. */
  slots?: Record<string, (scope: any) => ReactNode>
  className?: string
}

const checkboxClass = 'h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500 dark:border-dark-600 dark:bg-dark-800'
const mobileQuery = '(width < 768px)'

function readPersistedSort<T>(storageKey: string | undefined, columns: DataColumn<T>[]): SortState | null {
  if (!storageKey) return null
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SortState>
    const key = typeof parsed.key === 'string' ? parsed.key : ''
    if (!key || !columns.some(column => column.sortable && column.key === key)) return null
    return { key, order: parsed.order === 'desc' ? 'desc' : 'asc' }
  } catch (error) {
    console.error('[DataTable] Failed to read persisted sort state:', error)
    return null
  }
}

function IndeterminateCheckbox({ indeterminate, ...props }: InputHTMLAttributes<HTMLInputElement> & { indeterminate?: boolean }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (ref.current) ref.current.indeterminate = !!indeterminate }, [indeterminate])
  return <input ref={ref} type="checkbox" {...props} />
}

/** Port of Vue components/common/DataTable.vue (same DOM, classes and behaviour). */
export function DataTable<T = Record<string, unknown>>({
  columns: available, data, loading = false, error, onRetry, preferencesKey, dataTest, stickyFirstColumn = true, stickyActionsColumn = true, rowKey, defaultSortKey, defaultSortOrder = 'asc',
  sortStorageKey, serverSideSort = false, onSortChange, clickableRows, onRowClick, activeRowKey, estimateRowHeight = 56, overscan = 5,
  virtualizeThreshold = 100, selectable = false, selectedKeys, onSelectionChange, selectionLabel, userTableLayout: userLayoutOverride, forceMobile, emptyState: emptyStateProp, slots, className,
}: DataTableProps<T>) {
  const { t } = useTranslation()
  const personal = useContext(UserTableLayout)
  const userTableLayout = userLayoutOverride ?? personal
  const preferences = useMemo(() => readPreferences(preferencesKey, available), [preferencesKey, available])
  const baseColumns = preferences
    ? preferences.order.flatMap(key => available.filter(col => col.key === key && preferences.visible.includes(key)))
    : available
  const columns = useMemo(() => !slots ? baseColumns : baseColumns.map(column => {
    const cellSlot = slots[`cell-${column.key}`]
    const headSlot = slots[`header-${column.key}`]
    if (!cellSlot && !headSlot) return column
    return {
      ...column,
      render: cellSlot ? (row: T, value: unknown) => cellSlot({ row, value }) : column.render,
      renderHeader: headSlot ? (col: DataColumn<T>, state: { sortKey: string; sortOrder: 'asc' | 'desc' }) => headSlot({ column: col, ...state }) : column.renderHeader,
    }
  }), [baseColumns, slots])
  const emptyState = emptyStateProp ?? slots?.empty?.({})
  const rows = data
  const selected = useMemo(() => selectedKeys ?? [], [selectedKeys])
  const [isDesktop, setIsDesktop] = useState(() => typeof window === 'undefined' ? true : forceMobile !== undefined ? !forceMobile : !window.matchMedia(mobileQuery).matches)
  const [tableDoesNotFit, setTableDoesNotFit] = useState(false)
  const tableWrapperRef = useRef<HTMLDivElement>(null)
  const cardsWrapperRef = useRef<HTMLDivElement>(null)
  const requiredTableWidth = useRef(0)
  const [stickyOffsets, setStickyOffsets] = useState<Record<string, number>>({})
  const showDesktopTable = isDesktop && (!userTableLayout || !tableDoesNotFit)

  const [sort, setSort] = useState<SortState | null>(() => {
    const persisted = preferences?.sort ?? readPersistedSort(sortStorageKey, columns)
    if (persisted) return persisted
    if (defaultSortKey && columns.some(column => column.sortable && column.key === defaultSortKey)) return { key: defaultSortKey, order: defaultSortOrder === 'desc' ? 'desc' : 'asc' }
    return null
  })
  const sortKey = sort?.key ?? ''
  const sortOrder = sort?.order ?? 'asc'

  useEffect(() => {
    if (forceMobile !== undefined) { setIsDesktop(!forceMobile); return }
    const query = window.matchMedia(mobileQuery)
    setIsDesktop(!query.matches)
    const change = (event: MediaQueryListEvent) => setIsDesktop(!event.matches)
    if (typeof query.addEventListener === 'function') query.addEventListener('change', change)
    else query.addListener?.(change)
    return () => {
      if (typeof query.removeEventListener === 'function') query.removeEventListener('change', change)
      else query.removeListener?.(change)
    }
  }, [forceMobile])

  // Keep the active sort consistent with the current columns (Vue columnsSignature watcher).
  const columnsSignature = columns.map(column => `${column.key}:${column.sortable ? 1 : 0}`).join('|')
  useEffect(() => {
    if (sort && columns.some(column => column.sortable && column.key === sort.key)) return
    const persisted = preferences?.sort ?? readPersistedSort(sortStorageKey, columns)
    if (persisted) { setSort(persisted); return }
    if (defaultSortKey && columns.some(column => column.sortable && column.key === defaultSortKey)) setSort({ key: defaultSortKey, order: defaultSortOrder === 'desc' ? 'desc' : 'asc' })
    else if (sort) setSort(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columnsSignature])
  useEffect(() => {
    if (!sort || !sortStorageKey || !columns.some(column => column.sortable && column.key === sort.key)) return
    try { localStorage.setItem(sortStorageKey, JSON.stringify(sort)) } catch (error) { console.error('[DataTable] Failed to persist sort state:', error) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort, sortStorageKey])

  const handleSort = (key: string) => {
    const order: 'asc' | 'desc' = sortKey === key && sortOrder === 'asc' ? 'desc' : 'asc'
    setSort({ key, order })
    if (preferencesKey) {
      const keys = available.map(column => column.key)
      const next = { version: 1, sort: { key, order }, visible: preferences?.visible ?? keys, order: preferences?.order ?? keys }
      try { localStorage.setItem(preferencesKey, JSON.stringify(next)) } catch { /* Storage is optional. */ }
    }
    if (serverSideSort) onSortChange?.(key, order)
  }

  const sortedData = useMemo(() => {
    if (serverSideSort || !sortKey) return rows
    return rows.map((row, index) => ({ row, index })).sort((a, b) => {
      const result = compareSortValues((a.row as Record<string, unknown>)?.[sortKey], (b.row as Record<string, unknown>)?.[sortKey])
      if (result !== 0) return sortOrder === 'asc' ? result : -result
      return a.index - b.index
    }).map(item => item.row)
  }, [rows, serverSideSort, sortKey, sortOrder])

  const resolveStableRowKey = useCallback((row: T): RowKey | undefined => {
    if (typeof rowKey === 'function') return rowKey(row) ?? undefined
    if (typeof rowKey === 'string' && rowKey) return ((row as Record<string, unknown>)?.[rowKey] as RowKey | undefined) ?? undefined
    return ((row as Record<string, unknown>)?.id as RowKey | undefined) ?? undefined
  }, [rowKey])
  const resolveRowKey = useCallback((row: T, index: number): RowKey => resolveStableRowKey(row) ?? index, [resolveStableRowKey])

  const dataColumns = columns.filter(column => column.key !== 'actions')
  const primaryDataColumnKey = dataColumns.find(column => column.key !== 'select')?.key ?? ''
  const hasActionsColumn = columns.some(column => column.key === 'actions')
  const tableColumnCount = columns.length + (selectable ? 1 : 0)
  const selectedSet = useMemo(() => new Set(selected), [selected])
  const visibleRowKeys = sortedData.map((row, index) => resolveRowKey(row, index))
  const allVisibleSelected = visibleRowKeys.length > 0 && visibleRowKeys.every(key => selectedSet.has(key))
  const someVisibleSelected = !allVisibleSelected && visibleRowKeys.some(key => selectedSet.has(key))
  const emitSelection = (next: Set<RowKey>) => onSelectionChange?.(Array.from(next))
  const isRowSelected = (row: T, index: number) => selectedSet.has(resolveRowKey(row, index))
  const getRowSelectionLabel = (row: T, index: number) => {
    if (typeof selectionLabel === 'function') return selectionLabel(row)
    if (selectionLabel) return selectionLabel
    return `${t('common.selectRow', { defaultValue: 'Select row' })} ${resolveRowKey(row, index)}`
  }
  const toggleRowSelection = (row: T, index: number, checked: boolean) => {
    const next = new Set(selected)
    const key = resolveRowKey(row, index)
    if (checked) next.add(key); else next.delete(key)
    emitSelection(next)
  }
  const toggleAllVisible = (checked: boolean) => {
    const next = new Set(selected)
    for (const key of visibleRowKeys) { if (checked) next.add(key); else next.delete(key) }
    emitSelection(next)
  }
  const handleRowClick = (event: ReactMouseEvent, row: T) => {
    if (!clickableRows || (event.target as Element | null)?.closest('button, a, input, select, textarea, [role="button"]')) return
    onRowClick?.(row)
  }

  // Marquee selection commits the range once, on release. A cancelled gesture
  // or a data change must never select records on the next page.
  const drag = useRef<AbortController | null>(null)
  useEffect(() => () => drag.current?.abort(), [sortedData, selectable, showDesktopTable])
  const startSelection = (event: ReactPointerEvent<HTMLTableRowElement>, index: number) => {
    if (!selectable || event.button > 0 || event.pointerType === 'touch' ||
      (event.target as Element).closest('button, a, input, select, textarea, [role="button"]')) return
    drag.current?.abort()
    const controller = new AbortController()
    drag.current = controller
    const { signal } = controller
    let end = index
    document.addEventListener('pointermove', move => {
      if (move.pointerId !== event.pointerId) return
      const wrapper = tableWrapperRef.current
      if (!wrapper) return
      const bounds = wrapper.getBoundingClientRect()
      if (move.clientY < bounds.top + 24) wrapper.scrollTop -= 12
      else if (move.clientY > bounds.bottom - 24) wrapper.scrollTop += 12
      for (const row of wrapper.querySelectorAll<HTMLElement>('tr[data-index]')) {
        const rect = row.getBoundingClientRect()
        if (rect.top <= move.clientY && move.clientY <= rect.bottom) end = Number(row.dataset.index)
      }
    }, { signal })
    document.addEventListener('pointercancel', () => controller.abort(), { signal })
    document.addEventListener('pointerup', up => {
      if (up.pointerId !== event.pointerId) return
      controller.abort()
      const next = new Set(selected)
      for (let i = Math.min(index, end); i <= Math.max(index, end); i++) next.add(visibleRowKeys[i])
      emitSelection(next)
    }, { signal })
  }

  // --- Sticky columns -------------------------------------------------------
  const hasSelectColumn = columns.length > 0 && columns[0]!.key === 'select'
  const getStickyColumnSide = (column: DataColumn<T>, index: number): 'left' | 'right' | undefined => {
    if (userTableLayout) return undefined
    if (column.sticky !== undefined) return column.sticky || undefined
    if (stickyFirstColumn && (index === 0 || (hasSelectColumn && index === 1))) return 'left'
    if (stickyActionsColumn && column.key === 'actions') return 'right'
    return undefined
  }
  const getStickyColumnStyle = (column: DataColumn<T>, index: number): CSSProperties | undefined => {
    const side = getStickyColumnSide(column, index)
    return side ? { [side]: `${stickyOffsets[column.key] ?? 0}px` } : undefined
  }
  const getStickyColumnClass = (column: DataColumn<T>, index: number) => {
    const side = getStickyColumnSide(column, index)
    return side ? `sticky-col sticky-col-${side}` : ''
  }
  const columnCount = columns.length
  const adaptivePadding = columnCount >= 10 ? 'px-2' : columnCount >= 7 ? 'px-3' : columnCount >= 5 ? 'px-4' : 'px-6'
  const stickyFirstSelect = stickyFirstColumn && !userTableLayout

  const updateStickyOffsets = useCallback(() => {
    const headers = [...(tableWrapperRef.current?.querySelectorAll<HTMLTableCellElement>('thead th') ?? [])]
    const offsets: Record<string, number> = {}
    for (const side of ['left', 'right'] as const) {
      let offset = 0
      for (const cell of side === 'left' ? headers : [...headers].reverse()) {
        if (cell.dataset.sticky !== side) continue
        if (cell.dataset.field) { offsets[cell.dataset.field] = offset; cell.style.left = `${offset}px` }
        offset += cell.getBoundingClientRect().width
      }
    }
    setStickyOffsets(previous => JSON.stringify(previous) === JSON.stringify(offsets) ? previous : offsets)
  }, [])

  const { rail, geometry } = useStaticTableHeader(tableWrapperRef, showDesktopTable && !error, columnsSignature + selectable)
  const splitHeader = !!geometry
  const measureUserTable = useCallback(() => {
    if (!userTableLayout || !isDesktop) return
    const wrapper = tableWrapperRef.current
    const table = wrapper?.querySelector<HTMLTableElement>('table.record-table')
    if (!wrapper || !table || wrapper.clientWidth <= 0) return
    const width = Math.max(table.scrollWidth, table.getBoundingClientRect().width)
    requiredTableWidth.current = Math.ceil(width + wrapper.offsetWidth - wrapper.clientWidth)
    setTableDoesNotFit(width > wrapper.clientWidth + 1)
  }, [userTableLayout, isDesktop])

  const [probingTable, setProbingTable] = useState(false)
  const probeWidth = useRef(0)
  const userFitContent = useMemo(() => {
    if (!userTableLayout) return ''
    try { return JSON.stringify(data) } catch { return String(data) }
  }, [data, userTableLayout])
  const fitKey = `${userFitContent}|${columnsSignature}|${selectable}|${isDesktop}|${userTableLayout}`
  const previousFitKey = useRef<string | null>(null)
  useEffect(() => {
    if (previousFitKey.current === null) { previousFitKey.current = fitKey; return }
    if (previousFitKey.current === fitKey) return
    previousFitKey.current = fitKey
    if (!userTableLayout || !isDesktop) return
    if (showDesktopTable) { measureUserTable(); return }
    const width = cardsWrapperRef.current?.getBoundingClientRect().width ?? 0
    if (width <= 0) return
    probeWidth.current = width
    setProbingTable(true)
  }, [fitKey, userTableLayout, isDesktop, showDesktopTable, measureUserTable])
  useLayoutEffect(() => {
    if (!probingTable) return
    measureUserTable()
    setProbingTable(false)
  }, [probingTable, measureUserTable])

  useLayoutEffect(() => {
    if (!showDesktopTable) return
    updateStickyOffsets()
    measureUserTable()
    const wrapper = tableWrapperRef.current
    if (!wrapper) return
    if (typeof ResizeObserver === 'undefined') {
      const handler = () => { updateStickyOffsets(); measureUserTable() }
      window.addEventListener('resize', handler)
      return () => window.removeEventListener('resize', handler)
    }
    const observer = new ResizeObserver(() => { updateStickyOffsets(); measureUserTable() })
    observer.observe(wrapper)
    wrapper.querySelectorAll('thead th').forEach(cell => observer.observe(cell))
    return () => observer.disconnect()
  }, [showDesktopTable, splitHeader, error, columnsSignature, selectable, rows.length, stickyFirstColumn, stickyActionsColumn, updateStickyOffsets, measureUserTable])

  useEffect(() => {
    if (!userTableLayout || !isDesktop || showDesktopTable || typeof ResizeObserver === 'undefined') return
    const root = cardsWrapperRef.current?.parentElement
    if (!root) return
    const observer = new ResizeObserver(() => {
      if ((cardsWrapperRef.current?.getBoundingClientRect().width ?? 0) >= requiredTableWidth.current) setTableDoesNotFit(false)
    })
    observer.observe(root)
    return () => observer.disconnect()
  }, [userTableLayout, isDesktop, showDesktopTable])

  // --- Virtual scrolling ----------------------------------------------------
  const shouldVirtualize = showDesktopTable && sortedData.length > virtualizeThreshold
  const virtualizer = useVirtualizer({
    count: shouldVirtualize ? sortedData.length : 0,
    getScrollElement: () => tableWrapperRef.current,
    getItemKey: index => { const row = sortedData[index]; return row != null ? resolveRowKey(row, index) : index },
    estimateSize: () => estimateRowHeight,
    overscan,
    initialRect: { width: 0, height: typeof window === 'undefined' ? 600 : Math.max(window.innerHeight - 320, 400) },
  })
  const virtualItems = shouldVirtualize ? virtualizer.getVirtualItems() : []
  const cacheIdentity = useMemo(() => sortedData.map(row => resolveStableRowKey(row) ?? row), [sortedData, resolveStableRowKey])
  const previousCacheIdentity = useRef<unknown[] | null>(null)
  useEffect(() => {
    const previous = previousCacheIdentity.current
    previousCacheIdentity.current = cacheIdentity
    if (!previous || sameIdentityMultiset(previous, cacheIdentity)) return
    virtualizer.itemSizeCache.clear()
    virtualizer.elementsCache.clear()
    virtualizer.measure()
  }, [cacheIdentity, virtualizer])
  const virtualPaddingTop = virtualItems.length > 0 ? virtualItems[0]!.start : 0
  const virtualPaddingBottom = virtualItems.length > 0 ? virtualizer.getTotalSize() - virtualItems[virtualItems.length - 1]!.end : 0
  const renderRows = shouldVirtualize
    ? virtualItems.map(item => ({ index: item.index, row: sortedData[item.index]!, measure: true }))
    : sortedData.map((row, index) => ({ index, row, measure: false }))

  const renderCell = (column: DataColumn<T>, row: T) => column.render
    ? column.render(row, (row as Record<string, unknown>)?.[column.key])
    : column.formatter ? column.formatter((row as Record<string, unknown>)?.[column.key], row) : ((row as Record<string, unknown>)?.[column.key] as ReactNode)
  const sortIndicatorClass = (key: string, order: 'asc' | 'desc') => sortKey === key && sortOrder === order
    ? 'text-primary-600 dark:text-primary-400' : 'text-gray-300 transition-colors dark:text-dark-500'
  const ariaSort = (key: string) => sortKey !== key ? 'none' : sortOrder === 'asc' ? 'ascending' : 'descending'
  const headerAlignment = (column: DataColumn<T>) => {
    const columnClass = column.className || ''
    if (columnClass.includes('text-center')) return 'justify-center'
    if (columnClass.includes('text-right')) return 'justify-end'
    return 'justify-start'
  }
  const actionsColumn = columns.find(column => column.key === 'actions')

  if (error) return <div role="alert" className={cx('surface-card p-4', className)}>
    <p className="text-sm text-red-600">{error}</p>
    {onRetry && <button type="button" className="btn btn-secondary mt-2" onClick={onRetry}>{t('common.retry', { defaultValue: 'Retry' })}</button>}
  </div>
  const cardsView = !showDesktopTable ? (<div ref={cardsWrapperRef} data-test={dataTest} className={cx('record-cards space-y-3', userTableLayout && 'user-record-cards', className)} aria-busy={loading}>
      {loading && !rows.length ? Array.from({ length: 5 }, (_, index) => <div key={index} className="surface-card rounded-xl p-4">
        <div className="space-y-3">
          {dataColumns.map(column => <div key={column.key} className="flex justify-between">
            <div className="h-4 w-20 animate-pulse rounded bg-gray-200 dark:bg-dark-700" />
            <div className="h-4 w-32 animate-pulse rounded bg-gray-200 dark:bg-dark-700" />
          </div>)}
          {hasActionsColumn && <div className="border-t border-[var(--surface-edge)] pt-3"><div className="h-8 w-full animate-pulse rounded bg-gray-200 dark:bg-dark-700" /></div>}
        </div>
      </div>)
        : !rows.length ? <div className="surface-card rounded-xl p-6 text-center">{emptyState ?? <EmptyState size="sm" title={t('empty.noData')} />}</div>
        : <>
          {selectable && <div className="surface-subcard flex items-center justify-between gap-2 px-3 py-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium surface-muted">
              <IndeterminateCheckbox className={checkboxClass} checked={allVisibleSelected} indeterminate={someVisibleSelected} data-test="select-all-mobile"
                onChange={event => toggleAllVisible(event.target.checked)} />
              <span>{t('common.selectAll', { defaultValue: 'Select all' })}</span>
            </label>
            {selected.length > 0 && <span className="badge badge-primary">{t('common.selectedCount', { count: selected.length })}</span>}
          </div>}
          {sortedData.map((row, index) => {
            const key = resolveRowKey(row, index)
            return <div key={key} onClick={event => handleRowClick(event, row)}
              className={cx('surface-card rounded-xl p-3.5 transition-colors sm:p-4', clickableRows && 'cursor-pointer hover:border-[var(--console-control-hover-edge)]',
                ((selectable && isRowSelected(row, index)) || activeRowKey === key) && 'table-row-selected border-[var(--console-control-hover-edge)]')}>
              <div className={cx('record-card-fields', userTableLayout ? 'user-record-fields' : 'space-y-3')}>
                {selectable && <div className={cx('record-card-selection flex items-center justify-between border-b border-[var(--surface-edge)] pb-2.5', userTableLayout && 'user-record-selection')}>
                  <span className="text-xs font-medium surface-muted">#{key}</span>
                  <input type="checkbox" className={checkboxClass} checked={isRowSelected(row, index)} aria-label={getRowSelectionLabel(row, index)} data-test="select-row"
                    onClick={event => event.stopPropagation()} onChange={event => toggleRowSelection(row, index, event.target.checked)} />
                </div>}
                {dataColumns.map(column => <div key={column.key} data-field={column.key}
                  className={cx('flex min-w-0 items-start justify-between gap-4', column.key === primaryDataColumnKey && !userTableLayout && 'record-card-primary', column.key === 'select' && 'record-card-select-row')}>
                  {column.key !== 'select' && (column.mobileLabel ?? column.label) ? <span className="text-xs font-medium surface-muted">{column.mobileLabel ?? column.label}</span> : null}
                  <div className={cx('min-w-0 max-w-full text-sm text-gray-900 dark:text-gray-100', column.key !== 'select' && (column.mobileLabel ?? column.label) ? 'text-right' : 'ml-auto', column.key === primaryDataColumnKey && 'font-medium')}>
                    {renderCell(column, row)}
                  </div>
                </div>)}
                {actionsColumn && <div className={cx('record-card-actions border-t border-[var(--surface-edge)] pt-3', userTableLayout && 'user-record-actions')}>{renderCell(actionsColumn, row)}</div>}
              </div>
            </div>
          })}
        </>}
    </div>) : null
  if (!showDesktopTable && !probingTable) return cardsView

  const header = (measure: boolean) => <thead className={cx('table-header surface-inset', measure && 'static-table-measure-head')}>
        <tr>
          {selectable && <th scope="col" aria-label={measure ? t('common.selectAll') : undefined} className={cx('sticky-header-cell w-11 min-w-11 px-3 py-3 text-center', stickyFirstSelect && 'sticky-col sticky-col-left')}
            data-sticky={stickyFirstSelect ? 'left' : undefined} style={stickyFirstSelect ? { left: '0px' } : undefined}>
            <IndeterminateCheckbox className={checkboxClass} checked={allVisibleSelected} indeterminate={someVisibleSelected}
              aria-label={t('common.selectAll', { defaultValue: 'Select all' })} aria-hidden={measure || undefined} disabled={measure || loading || !sortedData.length} data-test={measure ? undefined : 'select-all'} onChange={event => toggleAllVisible(event.target.checked)} />
          </th>}
          {columns.map((column, index) => <th key={column.key} data-field={column.key} scope="col"
            aria-label={measure && typeof column.label === 'string' ? column.label : undefined}
            aria-sort={column.sortable ? ariaSort(column.key) : undefined}
            data-sticky={getStickyColumnSide(column, index)} style={getStickyColumnStyle(column, index)}
            className={cx('sticky-header-cell py-3 text-left text-xs font-medium uppercase tracking-wider surface-muted', adaptivePadding,
              column.sortable && 'cursor-pointer hover:surface-hover dark:hover:surface-hover', getStickyColumnClass(column, index), column.className)}
            onClick={() => { if (!measure && column.sortable) handleSort(column.key) }}>
            <div aria-hidden={measure || undefined} inert={measure || undefined} className={cx('flex items-center space-x-1', headerAlignment(column))}>
              {column.renderHeader && !measure ? column.renderHeader(column, { sortKey, sortOrder }) : (column.sortable || preferencesKey)
                ? <button type="button" className="text-left uppercase disabled:cursor-default" disabled={measure || !column.sortable}>{column.label}</button>
                : <span>{column.label}</span>}
              {column.sortable && <span className="inline-flex h-5 w-4 flex-col items-center justify-center" aria-hidden="true">
                <svg className={cx('h-2.5 w-2.5', sortIndicatorClass(column.key, 'asc'))} fill="currentColor" viewBox="0 0 10 10"><path d="M5 2L1.5 6.5h7L5 2z" /></svg>
                <svg className={cx('-mt-0.5 h-2.5 w-2.5', sortIndicatorClass(column.key, 'desc'))} fill="currentColor" viewBox="0 0 10 10"><path d="M5 8L1.5 3.5h7L5 8z" /></svg>
              </span>}
            </div>
          </th>)}
        </tr>
      </thead>

  const probeActive = probingTable && !showDesktopTable
  const viewport = <div ref={tableWrapperRef} data-test={dataTest} className={cx('table-wrapper table-container record-table-scroll', probeActive && 'data-table-fit-probe', className)}
      data-static-table-body-viewport={geometry ? '' : undefined} aria-busy={loading}
      aria-hidden={probeActive || undefined} inert={probeActive || undefined}
      style={probeActive ? { position: 'absolute', visibility: 'hidden', pointerEvents: 'none', width: `${probeWidth.current}px`, top: '0', left: '0' } : undefined}>
    <table className={cx('record-table w-full min-w-max divide-y divide-gray-200 dark:divide-dark-700', geometry && 'static-table-source')}
      style={geometry ? { '--static-table-head-height': geometry.height + 'px' } as CSSProperties : undefined}>
      {header(!!geometry)}
      <tbody className="table-body divide-y divide-gray-200 dark:divide-dark-700">
        {loading && !rows.length ? Array.from({ length: 5 }, (_, index) => <tr key={index}>
          {selectable && <td className="w-11 min-w-11 px-3 py-4"><div className="mx-auto h-4 w-4 animate-pulse rounded bg-gray-200 dark:bg-dark-700" /></td>}
          {columns.map(column => <td key={column.key} className={cx('whitespace-nowrap py-4', adaptivePadding)}>
            <div className="animate-pulse"><div className="h-4 w-3/4 rounded bg-gray-200 dark:bg-dark-700" /></div>
          </td>)}
        </tr>)
          : !rows.length ? <tr><td colSpan={tableColumnCount} className={cx('empty-state-cell', adaptivePadding)}>
            <div className="empty-state-fill surface-muted">{emptyState ?? <EmptyState size="sm" title={t('empty.noData')} />}</div>
          </td></tr>
          : <>
            {virtualPaddingTop > 0 && <tr aria-hidden="true"><td colSpan={tableColumnCount} style={{ height: virtualPaddingTop, padding: 0, border: 'none' }} /></tr>}
            {renderRows.map(item => {
              const key = resolveRowKey(item.row, item.index)
              return <tr key={key} data-row-id={key} data-index={item.index} ref={item.measure ? virtualizer.measureElement : undefined}
                className={cx('table-data-row', clickableRows && 'cursor-pointer', ((selectable && isRowSelected(item.row, item.index)) || activeRowKey === key) && 'table-row-selected')}
                onPointerDown={event => startSelection(event, item.index)} onClick={event => handleRowClick(event, item.row)}>
                {selectable && <td className={cx('w-11 min-w-11 px-3 py-4 text-center', stickyFirstSelect && 'sticky-col sticky-col-left')} style={stickyFirstSelect ? { left: '0px' } : undefined}>
                  <input type="checkbox" className={checkboxClass} checked={isRowSelected(item.row, item.index)} aria-label={getRowSelectionLabel(item.row, item.index)} data-test="select-row"
                    onClick={event => event.stopPropagation()} onChange={event => toggleRowSelection(item.row, item.index, event.target.checked)} />
                </td>}
                {columns.map((column, columnIndex) => <td key={column.key} data-field={column.key} style={getStickyColumnStyle(column, columnIndex)}
                  className={cx('whitespace-nowrap py-4 text-sm text-gray-900 dark:text-gray-100', adaptivePadding, getStickyColumnClass(column, columnIndex), column.className)}>
                  {renderCell(column, item.row)}
                </td>)}
              </tr>
            })}
            {virtualPaddingBottom > 0 && <tr aria-hidden="true"><td colSpan={tableColumnCount} style={{ height: virtualPaddingBottom, padding: 0, border: 'none' }} /></tr>}
          </>}
      </tbody>
    </table>
  </div>
  if (!showDesktopTable) return <>{cardsView}{viewport}</>
  if (!geometry) return viewport
  return <div className="static-table-frame" style={geometry.frame}>
    <div className="static-table-header-rail" ref={rail} style={{ marginLeft: geometry.left, width: geometry.width }}>
      <table role="presentation" className="static-table-header-table" style={{ width: geometry.tableWidth }}>
        <colgroup>{geometry.columns.map((width, index) => <col key={index} style={{ width }} />)}</colgroup>
        {header(false)}
      </table>
    </div>
    {viewport}
  </div>
}
