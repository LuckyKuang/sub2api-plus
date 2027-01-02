import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'

interface HeaderGeometry {
  frame: CSSProperties
  left: number
  width: number
  tableWidth: number
  height: number
  columns: number[]
}

/** Column widths belong to the body table, including grouped/rowspan headers. */
function columnWidths(head: HTMLTableSectionElement): number[] {
  const occupied: boolean[][] = []
  const widths: number[] = []
  const spans: Array<{ start: number; count: number; width: number }> = []
  for (const [rowIndex, row] of [...head.rows].entries()) {
    const slots = occupied[rowIndex] ?? (occupied[rowIndex] = [])
    let column = 0
    for (const cell of row.cells) {
      while (slots[column]) column++
      const count = cell.colSpan
      const width = cell.getBoundingClientRect().width
      if (count === 1) widths[column] = width
      else spans.push({ start: column, count, width })
      for (let r = rowIndex; r < rowIndex + cell.rowSpan; r++) {
        const covered = occupied[r] ?? (occupied[r] = [])
        for (let c = column; c < column + count; c++) covered[c] = true
      }
      column += count
    }
  }
  for (const span of spans) {
    const missing = Array.from({ length: span.count }, (_, i) => span.start + i).filter(i => widths[i] === undefined)
    const assigned = Array.from({ length: span.count }, (_, i) => widths[span.start + i] ?? 0).reduce((a, b) => a + b, 0)
    for (const index of missing) widths[index] = Math.max(0, span.width - assigned) / missing.length
  }
  return widths
}

/** Keep authored responsive expressions instead of freezing computed vh in px. */
function authoredMaxHeight(element: HTMLElement, styles: CSSStyleDeclaration): string {
  return element.style.maxHeight || styles.getPropertyValue('--record-table-max-height').trim()
}

// Keep the live controls outside the scrollport. The body's noninteractive
// header determines the actual widths, including translations and sort icons.
export function useStaticTableHeader(viewport: RefObject<HTMLDivElement | null>, active: boolean, columnsKey: string) {
  const rail = useRef<HTMLDivElement>(null)
  const [geometry, setGeometry] = useState<HeaderGeometry | null>(null)
  const split = !!geometry
  useLayoutEffect(() => {
    const element = viewport.current
    const table = element?.querySelector<HTMLTableElement>(':scope > table')
    const head = table?.tHead
    if (!active || !element || !table || !head) {
      setGeometry(null)
      return
    }
    const measure = () => {
      if (!element.clientHeight || !element.clientWidth) return
      const css = getComputedStyle(element)
      if (!split && (element.scrollHeight <= element.clientHeight || !['scroll', 'auto'].includes(css.overflowY))) return
      const height = head.getBoundingClientRect().height
      const tableWidth = table.getBoundingClientRect().width
      if (!height || !tableWidth) return
      const padding = parseFloat(css.paddingLeft) || 0
      const authored = authoredMaxHeight(element, css)
      const layout = {
        flex: css.flex,
        maxHeight: authored || css.maxHeight,
        margin: css.margin,
        paddingTop: css.paddingTop,
      }
      const next = {
        left: element.clientLeft + padding,
        width: element.clientWidth - padding - (parseFloat(css.paddingRight) || 0),
        tableWidth,
        height,
        columns: columnWidths(head),
      }
      setGeometry(previous => {
        const frame = previous ? { ...previous.frame, maxHeight: authored || previous.frame.maxHeight } : layout
        const measured = { frame, ...next }
        return JSON.stringify(previous) === JSON.stringify(measured) ? previous : measured
      })
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    if (observer) {
      observer.observe(element)
      observer.observe(table)
      for (const cell of head.rows[0].cells) observer.observe(cell)
    } else window.addEventListener('resize', measure)
    const header = rail.current
    const syncHeader = () => {
      if (header && header.scrollLeft !== element.scrollLeft) header.scrollLeft = element.scrollLeft
    }
    const syncBody = () => {
      if (header && element.scrollLeft !== header.scrollLeft) element.scrollLeft = header.scrollLeft
    }
    syncHeader()
    element.addEventListener('scroll', syncHeader, { passive: true })
    header?.addEventListener('scroll', syncBody, { passive: true })
    return () => {
      observer?.disconnect()
      if (!observer) window.removeEventListener('resize', measure)
      element.removeEventListener('scroll', syncHeader)
      header?.removeEventListener('scroll', syncBody)
    }
  }, [viewport, active, split, columnsKey])
  return { rail, geometry }
}
