import { act, fireEvent, render, screen } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DataTable, type DataColumn } from '../DataTable'

interface Row { id: number; model: string; group: string; cost: string }
const row: Row = { id: 1, model: 'gpt-ui-audit-long-model-name-example', group: 'A long audit group', cost: '$0.001' }
const columns: DataColumn<Row>[] = [
  { key: 'model', label: 'Model', sticky: 'left' }, { key: 'group', label: 'Group' },
  { key: 'cost', label: 'Actual cost' }, { key: 'actions', label: 'Actions', sticky: 'right', render: () => <><button>View</button><button>Edit</button></> },
]

// User tables may fall back to cards only when content cannot fit. Administrator
// tables never change presentation; polling identity must not remount card cells.
function geometry(initialAvailable: number, initialContent: number) {
  let available = initialAvailable; let content = initialContent
  const observers: Array<{ callback: ResizeObserverCallback; targets: Set<Element> }> = []
  vi.stubGlobal('ResizeObserver', class {
    targets = new Set<Element>()
    constructor(public callback: ResizeObserverCallback) { observers.push(this) }
    observe(element: Element) { this.targets.add(element) }
    unobserve(element: Element) { this.targets.delete(element) }
    disconnect() { this.targets.clear() }
  })
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() })))
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) { return this.classList.contains('table-wrapper') ? available : available + 24 })
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('table-wrapper') ? available + 24 : 80 })
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(function (this: Element) { return this.matches('table') ? Math.max(content, available) : available })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const width = this.matches('table') ? Math.max(content, available) : this.classList.contains('user-record-cards') ? available + 24 : 80
    return new DOMRect(0, 0, width, 48)
  })
  return {
    setAvailable(value: number) { available = value }, setContent(value: number) { content = value },
    resize() { act(() => { for (const observer of [...observers]) if (observer.targets.size) observer.callback([], observer as unknown as ResizeObserver) }) },
  }
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('DataTable user fit layout', () => {
  it('uses cards only when the table cannot fit, retains fields and selection, then restores the table', () => {
    const layout = geometry(1200, 1000); const select = vi.fn()
    render(<DataTable userTableLayout selectable columns={columns} data={[row]} onSelectionChange={select} />)
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(document.querySelectorAll('.sticky-col')).toHaveLength(0)
    layout.setAvailable(800); layout.resize()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    for (const text of [row.model, row.group, row.cost, 'Model', 'Group', 'Actual cost', 'View', 'Edit']) expect(screen.getByText(text)).toBeInTheDocument()
    expect(document.querySelector('.user-record-selection')).toBeInTheDocument()
    expect(document.querySelector('.user-record-actions')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select row 1' }))
    expect(select).toHaveBeenCalledWith([1])
    layout.resize()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    layout.setAvailable(1500); layout.resize()
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(document.querySelector('.user-record-cards')).not.toBeInTheDocument()
    expect(document.querySelector('.data-table-fit-probe')).not.toBeInTheDocument()
    expect(document.querySelectorAll('.sticky-col')).toHaveLength(0)
  })

  it('keeps card state for identical polling and remeasures changed content without a permanent probe', () => {
    const layout = geometry(800, 1400); const mounted = vi.fn()
    const Cell = () => { useEffect(() => { mounted() }, []); return <span>Audit model</span> }
    const measuredColumns = columns.map(column => column.key === 'model' ? { ...column, render: () => <Cell /> } : column)
    const view = render(<DataTable userTableLayout columns={measuredColumns} data={[row]} />)
    view.rerender(<DataTable userTableLayout columns={measuredColumns} data={[row]} />)
    const cards = document.querySelector('.user-record-cards')
    const previousMounts = mounted.mock.calls.length
    expect(previousMounts).toBeGreaterThan(0)
    view.rerender(<DataTable userTableLayout columns={measuredColumns} data={[{ ...row }]} />)
    expect(document.querySelector('.user-record-cards')).toBe(cards)
    expect(mounted).toHaveBeenCalledTimes(previousMounts)
    layout.setContent(700)
    view.rerender(<DataTable userTableLayout columns={measuredColumns} data={[{ ...row, model: 'Short model' }]} />)
    layout.resize()
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(document.querySelector('.user-record-cards')).not.toBeInTheDocument()
    expect(document.querySelector('.data-table-fit-probe')).not.toBeInTheDocument()
  })

  it('preserves administrator tables and sticky columns when content is wider', () => {
    const layout = geometry(800, 1600)
    render(<DataTable selectable columns={columns} data={[row]} />)
    layout.resize()
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(document.querySelector('.user-record-cards')).not.toBeInTheDocument()
    expect(document.querySelector('thead [data-field="model"]')).toHaveClass('sticky-col-left')
    expect(document.querySelector('thead [data-field="actions"]')).toHaveClass('sticky-col-right')
    expect(document.querySelector('thead th')).toHaveClass('sticky-col-left')
  })
})
