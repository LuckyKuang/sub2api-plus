import { useLayoutEffect, useRef, type CSSProperties, type RefObject } from 'react'

export interface SplitHeaderGeometry {
  frame: CSSProperties
  left: number
  width: number
  tableWidth: number
  height: number
  columns: number[]
}

/**
 * React equivalent of the legacy global `useStaticTableHeaders` split for the
 * hand-written prompt-audit event table: lifts the <thead> into a sibling rail
 * above the scrollport (rendered by the component) and keeps both scroll
 * positions in sync. Only splits when the viewport really overflows vertically.
 */
export function useSplitTableHeader(
  viewportRef: RefObject<HTMLDivElement | null>,
  tableRef: RefObject<HTMLTableElement | null>,
  railRef: RefObject<HTMLDivElement | null>,
  geometry: SplitHeaderGeometry | null,
  setGeometry: (next: SplitHeaderGeometry | null | ((previous: SplitHeaderGeometry | null) => SplitHeaderGeometry | null)) => void,
) {
  const measureRef = useRef<() => void>(() => {})
  const split = geometry !== null

  measureRef.current = () => {
    const viewport = viewportRef.current
    const table = tableRef.current
    if (!viewport || !table) return
    const head = table.querySelector<HTMLTableSectionElement>(':scope > thead')
    if (!head) return
    if (!viewport.clientHeight || !viewport.clientWidth) return
    const css = getComputedStyle(viewport)
    const overflowing = viewport.scrollHeight > viewport.clientHeight + 1 && ['auto', 'scroll'].includes(css.overflowY)
    setGeometry(previous => {
      if (!previous && !overflowing) return previous
      const height = head.getBoundingClientRect().height
      const tableWidth = table.getBoundingClientRect().width
      if (!height || !tableWidth) return previous
      const paddingLeft = parseFloat(css.paddingLeft) || 0
      const paddingRight = parseFloat(css.paddingRight) || 0
      const authoredMaxHeight = viewport.style.maxHeight || css.getPropertyValue('--record-table-max-height').trim()
      const layout: CSSProperties = {
        flex: css.flex,
        maxHeight: authoredMaxHeight || css.maxHeight,
        margin: css.margin,
        paddingTop: css.paddingTop,
      }
      const next: SplitHeaderGeometry = {
        frame: previous ? { ...previous.frame, maxHeight: authoredMaxHeight || previous.frame.maxHeight } : layout,
        left: viewport.clientLeft + paddingLeft,
        width: viewport.clientWidth - paddingLeft - paddingRight,
        tableWidth,
        height,
        columns: Array.from(head.rows[0]?.cells ?? [], cell => cell.getBoundingClientRect().width),
      }
      return JSON.stringify(previous) === JSON.stringify(next) ? previous : next
    })
  }

  // Measure on every render (data, language and loading changes all alter layout).
  useLayoutEffect(() => {
    measureRef.current()
  })

  // Re-observe the active DOM tree; the split swaps the viewport/table nodes.
  useLayoutEffect(() => {
    const viewport = viewportRef.current
    const table = tableRef.current
    if (!viewport || !table) return
    const run = () => measureRef.current()
    let observer: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(run)
      observer.observe(viewport)
      observer.observe(table)
      const head = table.querySelector(':scope > thead')
      if (head) observer.observe(head)
    }
    window.addEventListener('resize', run)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', run)
    }
  }, [split, viewportRef, tableRef])

  // Mirror horizontal scroll between the header rail and the body scrollport.
  useLayoutEffect(() => {
    const viewport = viewportRef.current
    const rail = railRef.current
    if (!geometry || !viewport || !rail) return
    const syncHeader = () => { if (rail.scrollLeft !== viewport.scrollLeft) rail.scrollLeft = viewport.scrollLeft }
    const syncBody = () => { if (viewport.scrollLeft !== rail.scrollLeft) viewport.scrollLeft = rail.scrollLeft }
    syncHeader()
    viewport.addEventListener('scroll', syncHeader, { passive: true })
    rail.addEventListener('scroll', syncBody, { passive: true })
    return () => {
      viewport.removeEventListener('scroll', syncHeader)
      rail.removeEventListener('scroll', syncBody)
    }
  }, [geometry, viewportRef, railRef])
}
