import { useEffect, useRef, useState } from 'react'

/**
 * WeChat-style swipe/drag to select rows in a DataTable,
 * with a semi-transparent marquee overlay showing the selection area.
 *
 * Port of frontend/src/hooks/useSwipeSelect.ts. The container ref may be
 * a ref object (`value`) as used by migrated admin pages or a React ref (`current`).
 */
export interface SwipeSelectAdapter {
  isSelected: (id: number) => boolean
  select: (id: number) => void
  deselect: (id: number) => void
  batchUpdate?: (updater: (draft: Set<number>) => void) => void
}

export interface SwipeSelectVirtualizer {
  scrollElement?: HTMLElement | null
  getVirtualItems: () => Array<{ index: number; start: number; end: number }>
  options: { estimateSize: (index: number) => number }
}

export interface SwipeSelectVirtualContext {
  getVirtualizer: () => SwipeSelectVirtualizer | null
  getSortedData: () => any[]
  getRowId: (row: any, index: number) => number
}

type ContainerRef = { value: HTMLElement | null } | { current: HTMLElement | null }

function containerOf(containerRef: ContainerRef): HTMLElement | null {
  return 'current' in containerRef ? containerRef.current : containerRef.value
}

/**
 * Locate a row index from a viewport Y coordinate using the real DOM rows
 * (`tbody tr[data-index]`). Used when the virtualizer window is empty because the
 * list is small enough to be rendered in full (virtualization disabled). Rows are
 * vertically ordered, so this binary-searches — mirroring findRowIndexAtY — and
 * returns each row's `data-index` (its absolute index in the sorted data), or -1
 * when no rows are rendered.
 */
export function findRowIndexByDomPosition(scrollEl: Element, clientY: number): number {
  const domRows = Array.from(scrollEl.querySelectorAll('tbody tr[data-index]')) as HTMLElement[]
  const len = domRows.length
  if (len === 0) return -1
  const idxOf = (el: HTMLElement) => Number(el.getAttribute('data-index'))

  if (clientY < domRows[0].getBoundingClientRect().top) return idxOf(domRows[0])
  if (clientY > domRows[len - 1].getBoundingClientRect().bottom) return idxOf(domRows[len - 1])

  let lo = 0, hi = len - 1
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    const rect = domRows[mid].getBoundingClientRect()
    if (clientY < rect.top) hi = mid - 1
    else if (clientY > rect.bottom) lo = mid + 1
    else return idxOf(domRows[mid])
  }
  if (hi < 0) return idxOf(domRows[0])
  if (lo >= len) return idxOf(domRows[len - 1])
  const rHi = domRows[hi].getBoundingClientRect()
  const rLo = domRows[lo].getBoundingClientRect()
  return (clientY - rHi.bottom < rLo.top - clientY) ? idxOf(domRows[hi]) : idxOf(domRows[lo])
}

const DRAG_THRESHOLD = 5
const SCROLL_ZONE = 60
const SCROLL_SPEED = 8

interface DragState {
  dragMode: 'select' | 'deselect'
  startRowIndex: number
  lastEndIndex: number
  startY: number
  lastMouseY: number
  pendingStartY: number
  initialSelectedSnapshot: Map<number, boolean>
  cachedRows: HTMLElement[]
  marqueeEl: HTMLDivElement | null
  cachedScrollParent: HTMLElement | null
  moveRAF: number
  scrollRAF: number
}

export function useSwipeSelect(
  containerRef: ContainerRef,
  adapter: SwipeSelectAdapter,
  virtualContext?: SwipeSelectVirtualContext
) {
  const [isDragging, setIsDragging] = useState(false)
  const isDraggingRef = useRef(false)
  const dragRef = useRef<DragState>({
    dragMode: 'select',
    startRowIndex: -1,
    lastEndIndex: -1,
    startY: 0,
    lastMouseY: 0,
    pendingStartY: 0,
    initialSelectedSnapshot: new Map(),
    cachedRows: [],
    marqueeEl: null,
    cachedScrollParent: null,
    moveRAF: 0,
    scrollRAF: 0,
  })
  const optionsRef = useRef({ containerRef, adapter, virtualContext })
  optionsRef.current = { containerRef, adapter, virtualContext }

  function setDragging(value: boolean) {
    isDraggingRef.current = value
    setIsDragging(value)
  }

  function getActivationRoot(): HTMLElement | null {
    const container = containerOf(optionsRef.current.containerRef)
    if (!container) return null
    return container.closest('.table-page-layout') as HTMLElement | null || container
  }

  function getDataRows(): HTMLElement[] {
    const container = containerOf(optionsRef.current.containerRef)
    if (!container) return []
    return Array.from(container.querySelectorAll('tbody tr[data-row-id]'))
  }

  function getRowId(el: HTMLElement): number | null {
    const raw = el.getAttribute('data-row-id')
    if (raw === null) return null
    const id = Number(raw)
    return Number.isFinite(id) ? id : null
  }

  function findRowIndexAtY(clientY: number): number {
    const cachedRows = dragRef.current.cachedRows
    const len = cachedRows.length
    if (len === 0) return -1

    const firstRect = cachedRows[0].getBoundingClientRect()
    if (clientY < firstRect.top) return 0
    const lastRect = cachedRows[len - 1].getBoundingClientRect()
    if (clientY > lastRect.bottom) return len - 1

    let lo = 0, hi = len - 1
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1
      const rect = cachedRows[mid].getBoundingClientRect()
      if (clientY < rect.top) hi = mid - 1
      else if (clientY > rect.bottom) lo = mid + 1
      else return mid
    }
    if (hi < 0) return 0
    if (lo >= len) return len - 1
    const rHi = cachedRows[hi].getBoundingClientRect()
    const rLo = cachedRows[lo].getBoundingClientRect()
    return (clientY - rHi.bottom < rLo.top - clientY) ? hi : lo
  }

  function findRowIndexAtYVirtual(clientY: number): number {
    const virtual = optionsRef.current.virtualContext!
    const virt = virtual.getVirtualizer()
    if (!virt) return -1
    const scrollEl = virt.scrollElement
    if (!scrollEl) return -1

    const scrollRect = scrollEl.getBoundingClientRect()
    const thead = scrollEl.querySelector('thead')
    const theadHeight = thead ? thead.getBoundingClientRect().height : 0
    const contentY = clientY - scrollRect.top - theadHeight + scrollEl.scrollTop

    const items = virt.getVirtualItems()
    for (const item of items) {
      if (contentY >= item.start && contentY < item.end) return item.index
    }

    if (items.length === 0) {
      const domIdx = findRowIndexByDomPosition(scrollEl, clientY)
      if (domIdx >= 0) return domIdx
    }

    const totalCount = virtual.getSortedData().length
    if (totalCount === 0) return -1
    const est = virt.options.estimateSize(0)
    const guess = Math.floor(contentY / est)
    return Math.max(0, Math.min(totalCount - 1, guess))
  }

  function onSelectStart(e: Event) { e.preventDefault() }

  function createMarquee() {
    removeMarquee()
    const marqueeEl = document.createElement('div')
    const isDark = document.documentElement.classList.contains('dark')
    Object.assign(marqueeEl.style, {
      position: 'fixed',
      background: isDark ? 'rgba(96, 165, 250, 0.15)' : 'rgba(59, 130, 246, 0.12)',
      border: isDark ? '1.5px solid rgba(96, 165, 250, 0.5)' : '1.5px solid rgba(59, 130, 246, 0.4)',
      borderRadius: '4px',
      pointerEvents: 'none',
      zIndex: '9999',
      transition: 'none',
    })
    document.body.appendChild(marqueeEl)
    dragRef.current.marqueeEl = marqueeEl
  }

  function updateMarquee(currentY: number) {
    const drag = dragRef.current
    const container = containerOf(optionsRef.current.containerRef)
    if (!drag.marqueeEl || !container) return
    const containerRect = container.getBoundingClientRect()
    const top = Math.min(drag.startY, currentY)
    const bottom = Math.max(drag.startY, currentY)
    drag.marqueeEl.style.left = containerRect.left + 'px'
    drag.marqueeEl.style.width = containerRect.width + 'px'
    drag.marqueeEl.style.top = top + 'px'
    drag.marqueeEl.style.height = (bottom - top) + 'px'
  }

  function removeMarquee() {
    const drag = dragRef.current
    if (drag.marqueeEl) { drag.marqueeEl.remove(); drag.marqueeEl = null }
  }

  function applyRange(endIndex: number) {
    const drag = dragRef.current
    const adapter = optionsRef.current.adapter
    const cachedRows = drag.cachedRows
    if (drag.startRowIndex < 0 || endIndex < 0) return
    const rangeMin = Math.min(drag.startRowIndex, endIndex)
    const rangeMax = Math.max(drag.startRowIndex, endIndex)
    const prevMin = drag.lastEndIndex >= 0 ? Math.min(drag.startRowIndex, drag.lastEndIndex) : rangeMin
    const prevMax = drag.lastEndIndex >= 0 ? Math.max(drag.startRowIndex, drag.lastEndIndex) : rangeMax
    const lo = Math.min(rangeMin, prevMin)
    const hi = Math.max(rangeMax, prevMax)

    if (adapter.batchUpdate) {
      adapter.batchUpdate((draft) => {
        for (let i = lo; i <= hi && i < cachedRows.length; i++) {
          const id = getRowId(cachedRows[i])
          if (id === null) continue
          const shouldBeSelected = (i >= rangeMin && i <= rangeMax)
            ? (drag.dragMode === 'select')
            : (drag.initialSelectedSnapshot.get(id) ?? false)
          if (shouldBeSelected) draft.add(id)
          else draft.delete(id)
        }
      })
    } else {
      for (let i = lo; i <= hi && i < cachedRows.length; i++) {
        const id = getRowId(cachedRows[i])
        if (id === null) continue
        if (i >= rangeMin && i <= rangeMax) {
          if (drag.dragMode === 'select') adapter.select(id)
          else adapter.deselect(id)
        } else {
          const wasSelected = drag.initialSelectedSnapshot.get(id) ?? false
          if (wasSelected) adapter.select(id)
          else adapter.deselect(id)
        }
      }
    }
    drag.lastEndIndex = endIndex
  }

  function applyRangeVirtual(endIndex: number) {
    const drag = dragRef.current
    const adapter = optionsRef.current.adapter
    const virtual = optionsRef.current.virtualContext!
    if (drag.startRowIndex < 0 || endIndex < 0) return
    const rangeMin = Math.min(drag.startRowIndex, endIndex)
    const rangeMax = Math.max(drag.startRowIndex, endIndex)
    const prevMin = drag.lastEndIndex >= 0 ? Math.min(drag.startRowIndex, drag.lastEndIndex) : rangeMin
    const prevMax = drag.lastEndIndex >= 0 ? Math.max(drag.startRowIndex, drag.lastEndIndex) : rangeMax
    const lo = Math.min(rangeMin, prevMin)
    const hi = Math.max(rangeMax, prevMax)
    const data = virtual.getSortedData()

    if (adapter.batchUpdate) {
      adapter.batchUpdate((draft) => {
        for (let i = lo; i <= hi && i < data.length; i++) {
          const id = virtual.getRowId(data[i], i)
          const shouldBeSelected = (i >= rangeMin && i <= rangeMax)
            ? (drag.dragMode === 'select')
            : (drag.initialSelectedSnapshot.get(id) ?? false)
          if (shouldBeSelected) draft.add(id)
          else draft.delete(id)
        }
      })
    } else {
      for (let i = lo; i <= hi && i < data.length; i++) {
        const id = virtual.getRowId(data[i], i)
        if (i >= rangeMin && i <= rangeMax) {
          if (drag.dragMode === 'select') adapter.select(id)
          else adapter.deselect(id)
        } else {
          const wasSelected = drag.initialSelectedSnapshot.get(id) ?? false
          if (wasSelected) adapter.select(id)
          else adapter.deselect(id)
        }
      }
    }
    drag.lastEndIndex = endIndex
  }

  function getScrollParent(el: HTMLElement): HTMLElement {
    let parent = el.parentElement
    while (parent && parent !== document.documentElement) {
      const { overflow, overflowY } = getComputedStyle(parent)
      if (/(auto|scroll)/.test(overflow + overflowY)) return parent
      parent = parent.parentElement
    }
    return document.documentElement
  }

  function isOnScrollbar(e: MouseEvent): boolean {
    let el = e.target as HTMLElement | null
    while (el && el !== document.documentElement) {
      const hasVScroll = el.scrollHeight > el.clientHeight
      const hasHScroll = el.scrollWidth > el.clientWidth
      if (hasVScroll || hasHScroll) {
        const rect = el.getBoundingClientRect()
        if (hasVScroll && e.clientX > rect.left + el.clientWidth) return true
        if (hasHScroll && e.clientY > rect.top + el.clientHeight) return true
      }
      el = el.parentElement
    }
    const docEl = document.documentElement
    if (e.clientX >= docEl.clientWidth || e.clientY >= docEl.clientHeight) return true
    return false
  }

  function shouldPreferNativeTextSelection(target: HTMLElement): boolean {
    const row = target.closest('tbody tr[data-row-id]')
    if (!row) return false

    const cell = target.closest('td, th')
    if (!cell) return false

    return target !== cell && !target.closest('[data-swipe-select-handle]')
  }

  function hasDirectTextContent(target: HTMLElement): boolean {
    return Array.from(target.childNodes).some(
      (node) => node.nodeType === Node.TEXT_NODE && (node.textContent?.trim().length ?? 0) > 0
    )
  }

  function shouldPreferNativeSelectionOutsideRows(target: HTMLElement): boolean {
    const activationRoot = getActivationRoot()
    if (!activationRoot) return false
    if (!activationRoot.contains(target)) return false
    if (target.closest('tbody tr[data-row-id]')) return false

    return hasDirectTextContent(target)
  }

  function onMouseDown(e: MouseEvent) {
    if (e.button !== 0) return
    if (!containerOf(optionsRef.current.containerRef)) return

    const target = e.target as HTMLElement
    const activationRoot = getActivationRoot()
    if (!activationRoot || !activationRoot.contains(target)) return

    if (isOnScrollbar(e)) return

    if (target.closest('button, a, input, select, textarea, [role="button"], [role="menuitem"], [role="combobox"], [role="dialog"]')) return
    if (shouldPreferNativeTextSelection(target)) return
    if (shouldPreferNativeSelectionOutsideRows(target)) return

    if (optionsRef.current.virtualContext) {
      const data = optionsRef.current.virtualContext.getSortedData()
      if (data.length === 0) return
    } else {
      dragRef.current.cachedRows = getDataRows()
      if (dragRef.current.cachedRows.length === 0) return
    }

    dragRef.current.pendingStartY = e.clientY
    document.addEventListener('selectstart', onSelectStart)
    document.addEventListener('mousemove', onThresholdMove)
    document.addEventListener('mouseup', onThresholdUp)
  }

  function onThresholdMove(e: MouseEvent) {
    const drag = dragRef.current
    if (Math.abs(e.clientY - drag.pendingStartY) < DRAG_THRESHOLD) return
    document.removeEventListener('mousemove', onThresholdMove)
    document.removeEventListener('mouseup', onThresholdUp)

    if (optionsRef.current.virtualContext) {
      beginDragVirtual(drag.pendingStartY)
    } else {
      beginDrag(drag.pendingStartY)
    }

    dragRef.current.lastMouseY = e.clientY
    updateMarquee(e.clientY)
    const findIdx = optionsRef.current.virtualContext ? findRowIndexAtYVirtual : findRowIndexAtY
    const apply = optionsRef.current.virtualContext ? applyRangeVirtual : applyRange
    const rowIdx = findIdx(e.clientY)
    if (rowIdx >= 0) apply(rowIdx)
    autoScroll(e)

    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
    document.addEventListener('wheel', onWheel, { passive: true })
  }

  function onThresholdUp() {
    document.removeEventListener('mousemove', onThresholdMove)
    document.removeEventListener('mouseup', onThresholdUp)
    document.removeEventListener('selectstart', onSelectStart)
    dragRef.current.cachedRows = []
  }

  function beginDrag(clientY: number) {
    const drag = dragRef.current
    const adapter = optionsRef.current.adapter
    const cachedRows = drag.cachedRows
    drag.startRowIndex = findRowIndexAtY(clientY)
    const startRowId = drag.startRowIndex >= 0 ? getRowId(cachedRows[drag.startRowIndex]) : null
    drag.dragMode = (startRowId !== null && adapter.isSelected(startRowId)) ? 'deselect' : 'select'

    drag.initialSelectedSnapshot = new Map()
    for (const row of cachedRows) {
      const id = getRowId(row)
      if (id !== null) drag.initialSelectedSnapshot.set(id, adapter.isSelected(id))
    }

    setDragging(true)
    drag.startY = clientY
    drag.lastMouseY = clientY
    drag.lastEndIndex = -1
    const container = containerOf(optionsRef.current.containerRef)
    drag.cachedScrollParent = cachedRows.length > 0
      ? getScrollParent(cachedRows[0])
      : (container ? getScrollParent(container) : null)

    createMarquee()
    updateMarquee(clientY)
    applyRange(drag.startRowIndex)
    window.getSelection()?.removeAllRanges()
  }

  function beginDragVirtual(clientY: number) {
    const drag = dragRef.current
    const adapter = optionsRef.current.adapter
    const virtual = optionsRef.current.virtualContext!
    drag.startRowIndex = findRowIndexAtYVirtual(clientY)
    const data = virtual.getSortedData()
    const startRowId = drag.startRowIndex >= 0 && drag.startRowIndex < data.length
      ? virtual.getRowId(data[drag.startRowIndex], drag.startRowIndex)
      : null
    drag.dragMode = (startRowId !== null && adapter.isSelected(startRowId)) ? 'deselect' : 'select'

    drag.initialSelectedSnapshot = new Map()
    for (let i = 0; i < data.length; i++) {
      const id = virtual.getRowId(data[i], i)
      drag.initialSelectedSnapshot.set(id, adapter.isSelected(id))
    }

    setDragging(true)
    drag.startY = clientY
    drag.lastMouseY = clientY
    drag.lastEndIndex = -1

    const virt = virtual.getVirtualizer()
    const container = containerOf(optionsRef.current.containerRef)
    drag.cachedScrollParent = virt?.scrollElement ?? (container ? getScrollParent(container) : null)

    createMarquee()
    updateMarquee(clientY)
    applyRangeVirtual(drag.startRowIndex)
    window.getSelection()?.removeAllRanges()
  }

  function onMouseMove(e: MouseEvent) {
    const drag = dragRef.current
    if (!isDraggingRef.current) return
    drag.lastMouseY = e.clientY
    const findIdx = optionsRef.current.virtualContext ? findRowIndexAtYVirtual : findRowIndexAtY
    const apply = optionsRef.current.virtualContext ? applyRangeVirtual : applyRange
    cancelAnimationFrame(drag.moveRAF)
    drag.moveRAF = requestAnimationFrame(() => {
      const current = dragRef.current
      updateMarquee(current.lastMouseY)
      const rowIdx = findIdx(current.lastMouseY)
      if (rowIdx >= 0 && rowIdx !== current.lastEndIndex) apply(rowIdx)
    })
    autoScroll(e)
  }

  function onWheel() {
    const drag = dragRef.current
    if (!isDraggingRef.current) return
    const findIdx = optionsRef.current.virtualContext ? findRowIndexAtYVirtual : findRowIndexAtY
    const apply = optionsRef.current.virtualContext ? applyRangeVirtual : applyRange
    requestAnimationFrame(() => {
      if (!isDraggingRef.current) return
      const rowIdx = findIdx(dragRef.current.lastMouseY)
      if (rowIdx >= 0) apply(rowIdx)
    })
  }

  function cleanupDrag() {
    const drag = dragRef.current
    setDragging(false)
    drag.startRowIndex = -1
    drag.lastEndIndex = -1
    drag.cachedRows = []
    drag.initialSelectedSnapshot.clear()
    drag.cachedScrollParent = null
    cancelAnimationFrame(drag.moveRAF)
    stopAutoScroll()
    removeMarquee()
    document.removeEventListener('selectstart', onSelectStart)
    document.removeEventListener('mousemove', onMouseMove)
    document.removeEventListener('mouseup', onMouseUp)
    document.removeEventListener('wheel', onWheel)
  }

  function onMouseUp() {
    cleanupDrag()
  }

  function onWindowBlur() {
    if (isDraggingRef.current) cleanupDrag()
    document.removeEventListener('mousemove', onThresholdMove)
    document.removeEventListener('mouseup', onThresholdUp)
    document.removeEventListener('selectstart', onSelectStart)
  }

  function autoScroll(e: MouseEvent) {
    const drag = dragRef.current
    cancelAnimationFrame(drag.scrollRAF)
    const scrollEl = drag.cachedScrollParent
    if (!scrollEl) return

    let dy = 0
    if (scrollEl === document.documentElement) {
      if (e.clientY < SCROLL_ZONE) dy = -SCROLL_SPEED
      else if (e.clientY > window.innerHeight - SCROLL_ZONE) dy = SCROLL_SPEED
    } else {
      const rect = scrollEl.getBoundingClientRect()
      if (e.clientY < rect.top + SCROLL_ZONE) dy = -SCROLL_SPEED
      else if (e.clientY > rect.bottom - SCROLL_ZONE) dy = SCROLL_SPEED
    }

    if (dy !== 0) {
      const findIdx = optionsRef.current.virtualContext ? findRowIndexAtYVirtual : findRowIndexAtY
      const apply = optionsRef.current.virtualContext ? applyRangeVirtual : applyRange
      const step = () => {
        const current = dragRef.current
        const prevScrollTop = scrollEl.scrollTop
        scrollEl.scrollTop += dy
        if (scrollEl.scrollTop !== prevScrollTop) {
          const rowIdx = findIdx(current.lastMouseY)
          if (rowIdx >= 0 && rowIdx !== current.lastEndIndex) apply(rowIdx)
        }
        current.scrollRAF = requestAnimationFrame(step)
      }
      drag.scrollRAF = requestAnimationFrame(step)
    }
  }

  function stopAutoScroll() {
    cancelAnimationFrame(dragRef.current.scrollRAF)
  }

  useEffect(() => {
    document.addEventListener('mousedown', onMouseDown)
    window.addEventListener('blur', onWindowBlur)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('blur', onWindowBlur)
      document.removeEventListener('mousemove', onThresholdMove)
      document.removeEventListener('mouseup', onThresholdUp)
      document.removeEventListener('selectstart', onSelectStart)
      cleanupDrag()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return { isDragging }
}
