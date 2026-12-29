import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

interface Row { key: React.Key; className?: string; onClick?: () => void; cells: ReactNode[] }
interface Geometry {
  frame: CSSProperties
  left: number
  width: number
  tableWidth: number
  height: number
  columns: number[]
}

/** Plain record-table with the same split sticky header legacy's global useStaticTableHeaders produces. */
export default function MonitorStaticTable({ columns, rows, tableClassName, viewportClassName }: {
  columns: ReactNode[]
  rows: Row[]
  tableClassName: string
  viewportClassName: string
}) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const tableRef = useRef<HTMLTableElement>(null)
  const railRef = useRef<HTMLDivElement>(null)
  const [geometry, setGeometry] = useState<Geometry | null>(null)
  const split = !!geometry
  useLayoutEffect(() => {
    const element = viewportRef.current
    const table = tableRef.current
    if (!element || !table) return
    const head = table.tHead
    if (!head) return
    if (!split && (element.scrollHeight <= element.clientHeight || !['scroll', 'auto'].includes(getComputedStyle(element).overflowY))) return
    const measure = () => {
      if (!element.clientHeight || !element.clientWidth) return
      const css = getComputedStyle(element)
      const height = head.getBoundingClientRect().height
      const tableWidth = table.getBoundingClientRect().width
      if (!height || !tableWidth) return
      const paddingLeft = parseFloat(css.paddingLeft) || 0
      const paddingRight = parseFloat(css.paddingRight) || 0
      const authoredMaxHeight = element.style.maxHeight || css.getPropertyValue('--record-table-max-height').trim()
      const frame: CSSProperties = geometry
        ? { ...geometry.frame, maxHeight: authoredMaxHeight || geometry.frame.maxHeight }
        : {
            flex: css.flex, maxHeight: authoredMaxHeight || (css.maxHeight === 'none' ? undefined : css.maxHeight),
            margin: css.margin, paddingTop: css.paddingTop,
          }
      const next: Geometry = {
        frame, left: element.clientLeft + paddingLeft,
        width: element.clientWidth - paddingLeft - paddingRight, tableWidth, height,
        columns: Array.from(head.rows[0].cells, cell => cell.getBoundingClientRect().width),
      }
      setGeometry(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next)
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    if (observer) {
      observer.observe(element); observer.observe(table)
      for (const cell of head.rows[0].cells) observer.observe(cell)
    } else window.addEventListener('resize', measure)
    const rail = railRef.current
    const syncHeader = () => { if (rail && rail.scrollLeft !== element.scrollLeft) rail.scrollLeft = element.scrollLeft }
    const syncBody = () => { if (rail && element.scrollLeft !== rail.scrollLeft) element.scrollLeft = rail.scrollLeft }
    syncHeader()
    element.addEventListener('scroll', syncHeader, { passive: true })
    rail?.addEventListener('scroll', syncBody, { passive: true })
    return () => {
      observer?.disconnect()
      if (!observer) window.removeEventListener('resize', measure)
      element.removeEventListener('scroll', syncHeader)
      rail?.removeEventListener('scroll', syncBody)
    }
  }, [split, rows.length, columns.length, geometry])
  const head = <thead><tr>{columns.map((column, index) => <th key={index}>{column}</th>)}</tr></thead>
  const body = <tbody>{rows.map(row => <tr key={row.key} className={row.className} onClick={row.onClick}>
    {row.cells.map((cell, index) => <td key={index}>{cell}</td>)}
  </tr>)}</tbody>
  if (!geometry) return <div ref={viewportRef} className={viewportClassName}>
    <table ref={tableRef} className={tableClassName}>{head}{body}</table>
  </div>
  const headerClass = tableClassName.replace(/\brecord-table\b/g, '').replace(/\s+/g, ' ').trim() + ' static-table-header-table'
  return <div className="static-table-frame" style={geometry.frame}>
    <div ref={railRef} className="static-table-header-rail" style={{ marginLeft: geometry.left, width: geometry.width }}>
      <table role="presentation" className={headerClass} style={{ width: geometry.tableWidth }}>
        <colgroup>{geometry.columns.map((width, index) => <col key={index} style={{ width }} />)}</colgroup>
        {head}
      </table>
    </div>
    <div ref={viewportRef} className={viewportClassName} data-static-table-body-viewport="">
      <table ref={tableRef} className={tableClassName + ' static-table-source'} style={{ '--static-table-head-height': `${geometry.height}px` } as CSSProperties}>
        <thead className="static-table-measure-head"><tr>{columns.map((column, index) => <th key={index}>{column}</th>)}</tr></thead>
        {body}
      </table>
    </div>
  </div>
}
