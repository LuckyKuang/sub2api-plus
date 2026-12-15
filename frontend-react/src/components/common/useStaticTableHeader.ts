import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'

interface HeaderGeometry {
  frame: CSSProperties
  left: number
  width: number
  tableWidth: number
  height: number
  columns: number[]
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
      const layout = {
        flex: css.flex,
        maxHeight: css.getPropertyValue('--record-table-max-height').trim() || css.maxHeight,
        margin: css.margin,
        paddingTop: css.paddingTop,
      }
      const next = {
        left: element.clientLeft + padding,
        width: element.clientWidth - padding - (parseFloat(css.paddingRight) || 0),
        tableWidth,
        height,
        columns: Array.from(head.rows[0].cells, cell => cell.getBoundingClientRect().width),
      }
      setGeometry(previous => {
        const measured = { frame: previous?.frame ?? layout, ...next }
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
