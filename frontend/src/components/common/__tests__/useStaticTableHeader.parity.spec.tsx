import { act, render } from '@testing-library/react'
import { useRef, type CSSProperties, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DataTable, type DataColumn } from '..'
import { useStaticTableHeader } from '../useStaticTableHeader'

class Observer {
  static instances: Observer[] = []
  targets = new Set<Element>()
  constructor(readonly callback: ResizeObserverCallback) { Observer.instances.push(this) }
  observe(target: Element) { this.targets.add(target) }
  unobserve(target: Element) { this.targets.delete(target) }
  disconnect() { this.targets.clear() }
  notify(target: Element) { this.callback([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver) }
}

interface Row { id: number; name: string }
const columns: DataColumn<Row>[] = [{ key: 'name', label: 'Account', sortable: true }, { key: 'id', label: 'Cost' }]
const rows: Row[] = [{ id: 1, name: 'Ada' }]
let overflowing = true

const rect = (x: number, y: number, width: number, height: number): DOMRect =>
  ({ x, y, width, height, top: y, left: x, right: x + width, bottom: y + height, toJSON: () => ({}) })

function isHidden(element: Element): boolean {
  let current: Element | null = element
  while (current) {
    if ((current as HTMLElement).hidden || (current as HTMLElement).style?.display === 'none') return true
    current = current.parentElement
  }
  return false
}

let nativeGetComputedStyle: typeof window.getComputedStyle

function computedStyleMock(element: Element): CSSStyleDeclaration {
  const style = nativeGetComputedStyle(element)
  const inline = (element as HTMLElement).style
  if (element.classList.contains('record-table-scroll')) {
    style.overflowY = 'auto'
    if (!style.maxHeight || style.maxHeight === 'none') style.maxHeight = '240px'
  }
  return new Proxy(style, {
    get(target, property) {
      if (property === 'getPropertyValue') {
        return (name: string) => {
          if (name === '--record-table-max-height' && inline?.getPropertyValue(name)) return inline.getPropertyValue(name)
          return target.getPropertyValue(name)
        }
      }
      if (property === 'display' && inline?.display) return inline.display
      if (property === 'maxHeight' && inline?.maxHeight && (!target.maxHeight || target.maxHeight === 'none')) return inline.maxHeight
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
    set(target, property, value) {
      (target as unknown as Record<string, unknown>)[property as string] = value
      return true
    },
  }) as CSSStyleDeclaration
}

async function notifyHeader(table: Element) {
  await act(async () => {
    for (const observer of Observer.instances) {
      if (observer.targets.has(table)) observer.notify(table)
    }
  })
}

function HookHarness({
  head,
  columnsKey = '',
  viewportStyle,
  theadStyle,
  onRender,
}: {
  head: (measure: boolean) => ReactNode
  columnsKey?: string
  viewportStyle?: CSSProperties
  theadStyle?: CSSProperties
  onRender?: () => void
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const { rail, geometry } = useStaticTableHeader(viewport, true, columnsKey)
  onRender?.()
  return <div data-testid="static-harness" className={geometry ? 'static-table-frame' : undefined} style={geometry?.frame} data-columns={geometry?.columns.join(',')}>
    {geometry && <div key="rail" ref={rail} className="static-table-header-rail" style={{ marginLeft: geometry.left, width: geometry.width }}>
      <table role="presentation" className="static-table-header-table" style={{ width: geometry.tableWidth }}>
        <colgroup>{geometry.columns.map((width, index) => <col key={index} style={{ width }} />)}</colgroup>
        <thead style={theadStyle}>{head(false)}</thead>
      </table>
    </div>}
    <div key="viewport" ref={viewport} className="record-table-scroll" data-static-table-body-viewport={geometry ? '' : undefined} style={viewportStyle}>
      <table className="record-table">
        <thead className="static-table-measure-head" style={theadStyle}>{head(true)}</thead>
        <tbody><tr><td>Ada</td><td>1</td></tr></tbody>
      </table>
    </div>
  </div>
}

beforeEach(() => {
  overflowing = true
  Observer.instances = []
  vi.stubGlobal('ResizeObserver', Observer)
  nativeGetComputedStyle = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation(element => computedStyleMock(element))
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return isHidden(this) ? 0 : 300 })
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return isHidden(this) ? 0 : 240 })
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return !isHidden(this) && this.classList.contains('record-table-scroll') && overflowing ? 900 : 240
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (isHidden(this)) return rect(0, 0, 0, 0)
    if (this.classList.contains('record-table-scroll')) return rect(100, this.hasAttribute('data-static-table-body-viewport') ? 208 : 160, 324, 240)
    if (this.tagName === 'TH') {
      const width = this.dataset.width ? Number(this.dataset.width) : this.dataset.field === 'name' ? 180 : this.dataset.field === 'id' ? 120 : 100
      return rect(100, 160, width, 48)
    }
    if (this.tagName === 'THEAD') return rect(100, 160, 600, 48)
    if (this.tagName === 'TABLE') {
      const head = (this as HTMLTableElement).tHead
      const cells = [...(head?.rows[0]?.cells ?? [])]
      const width = cells.some(cell => cell.dataset.width) ? cells.reduce((sum, cell) => sum + (Number(cell.dataset.width) || 100), 0) : 600
      return rect(100, 160, width, 900)
    }
    return rect(100, 160, 300, 48)
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

const headerRow = () => <tr>
  <th data-width="180">Account</th>
  <th data-width="120">Cost</th>
</tr>

describe('static table headers', () => {
  it('measures all resized tables before applying any header width changes', async () => {
    const first = render(<HookHarness head={headerRow} columnsKey="first" />)
    const second = render(<HookHarness head={headerRow} columnsKey="second" />)
    const firstTable = first.container.querySelector('table.record-table')!
    const secondTable = second.container.querySelector('table.record-table')!
    const firstCol = first.container.querySelector<HTMLElement>('.static-table-header-table col')!
    const secondCol = second.container.querySelector<HTMLElement>('.static-table-header-table col')!
    expect(firstCol.style.width).toBe('180px')
    expect(secondCol.style.width).toBe('180px')

    const observerFor = (table: Element) => Observer.instances.find(observer => observer.targets.has(table))!
    const firstObserver = observerFor(firstTable)
    const secondObserver = observerFor(secondTable)
    const read = vi.mocked(HTMLElement.prototype.getBoundingClientRect)
    const base = read.getMockImplementation()!
    let readingSecond = false
    let wroteBeforeSecondRead = false
    read.mockImplementation(function (this: HTMLElement) {
      if (readingSecond && firstCol.style.width === '90px') wroteBeforeSecondRead = true
      return base.call(this)
    })
    firstTable.querySelectorAll<HTMLElement>('th').forEach(cell => { cell.dataset.width = '90' })
    secondTable.querySelectorAll<HTMLElement>('th').forEach(cell => { cell.dataset.width = '90' })

    await act(async () => {
      readingSecond = true
      firstObserver.notify(firstTable)
      secondObserver.notify(secondTable)
      readingSecond = false
    })
    expect(firstCol.style.width).toBe('90px')
    expect(secondCol.style.width).toBe('90px')
    expect(wroteBeforeSecondRead).toBe(false)
  })

  it('preserves separated body layout while legacy rewrites its root classes during a resize render', () => {
    const view = render(<DataTable columns={columns} data={rows} className="root-class" />)
    const frame = view.container.querySelector('.static-table-frame')!
    const viewport = view.container.querySelector<HTMLElement>('.record-table-scroll')!
    expect(viewport.getBoundingClientRect().top).toBe(208)
    const frameStyle = frame.getAttribute('style')
    const observers = Observer.instances.length

    view.rerender(<DataTable columns={columns} data={rows} className="root-class refreshed" />)
    expect(viewport.className).toContain('refreshed')
    expect(viewport.getBoundingClientRect().top).toBe(208)
    expect(viewport.closest('.static-table-frame')).toBe(frame)
    expect(frame.getAttribute('style')).toBe(frameStyle)
    expect(viewport).toHaveAttribute('data-static-table-body-viewport')
    expect(viewport.querySelector('table.record-table')).toHaveClass('static-table-source')
    expect(Observer.instances.length).toBe(observers)
  })

  it('remeasures after resize and supports source-root and ancestor v-show without a feedback loop', async () => {
    let renders = 0
    const view = render(<div className="ancestor"><HookHarness head={() => <tr>
      <th data-width="80">Account</th>
      <th data-width="120">Cost</th>
    </tr>} onRender={() => { renders += 1 }} /></div>)
    const harness = view.container.querySelector<HTMLElement>('[data-testid="static-harness"]')!
    const viewport = view.container.querySelector<HTMLElement>('.record-table-scroll')!
    const table = view.container.querySelector('table.record-table')!
    const ancestor = view.container.querySelector<HTMLElement>('.ancestor')!
    expect(harness.dataset.columns).toBe('80,120')
    expect(Observer.instances.filter(observer => observer.targets.size > 0)).toHaveLength(1)

    table.querySelector<HTMLElement>('th')!.dataset.width = '96'
    await notifyHeader(table)
    expect(harness.dataset.columns).toBe('96,120')

    viewport.style.display = 'none'
    const rendersBeforeHide = renders
    await notifyHeader(table)
    expect(harness.dataset.columns).toBe('96,120')
    expect(renders).toBe(rendersBeforeHide)
    await Promise.resolve()
    expect(renders).toBe(rendersBeforeHide)
    viewport.style.display = ''

    ancestor.style.display = 'none'
    await notifyHeader(table)
    expect(harness.dataset.columns).toBe('96,120')
    ancestor.style.display = 'flex'
    table.querySelectorAll<HTMLElement>('th')[1]!.dataset.width = '140'
    await notifyHeader(table)
    expect(harness.dataset.columns).toBe('96,140')
    expect(Observer.instances.filter(observer => observer.targets.size > 0)).toHaveLength(1)
    await Promise.resolve()
    expect(renders).toBeGreaterThan(0)
  })

  it('separates compact distribution headers even when the original header is not sticky', () => {
    const view = render(<HookHarness head={headerRow} columnsKey="static-head" theadStyle={{ position: 'static' }} />)
    const harness = view.container.querySelector<HTMLElement>('[data-testid="static-harness"]')!
    const viewport = view.container.querySelector<HTMLElement>('.record-table-scroll')!
    const rail = view.container.querySelector<HTMLElement>('.static-table-header-rail')!
    expect(harness).toHaveClass('static-table-frame')
    expect(rail.querySelector('thead')).not.toBeNull()
    expect(rail.nextElementSibling).toBe(viewport)
    expect(viewport).toHaveAttribute('data-static-table-body-viewport')
    expect(harness.style.maxHeight).toBe('240px')
  })

  it('refreshes an authored height budget when a responsive breakpoint changes its padding allowance', async () => {
    vi.stubGlobal('ResizeObserver', undefined)
    const viewportStyle = { '--record-table-max-height': 'max(0px, calc(min(52vh, 520px) - 2rem))' } as CSSProperties
    const view = render(<HookHarness head={headerRow} columnsKey="budget-breakpoint" viewportStyle={viewportStyle} />)
    const harness = view.container.querySelector<HTMLElement>('[data-testid="static-harness"]')!
    const viewport = view.container.querySelector<HTMLElement>('.record-table-scroll')!
    expect(harness.style.maxHeight).toBe('max(0px, calc(min(52vh, 520px) - 2rem))')
    viewport.style.setProperty('--record-table-max-height', 'max(0px, calc(min(52vh, 520px) - 2.5rem))')
    await act(async () => { window.dispatchEvent(new Event('resize')) })
    expect(harness.style.maxHeight).toBe('max(0px, calc(min(52vh, 520px) - 2.5rem))')
  })

  it('follows dynamic inline height changes and resumes the stylesheet budget when the override is cleared', async () => {
    const viewportStyle = { maxHeight: 'min(30vh, 300px)', '--record-table-max-height': 'min(42vh, 420px)' } as CSSProperties
    const view = render(<HookHarness head={headerRow} columnsKey="budget-dynamic" viewportStyle={viewportStyle} />)
    const harness = view.container.querySelector<HTMLElement>('[data-testid="static-harness"]')!
    const viewport = view.container.querySelector<HTMLElement>('.record-table-scroll')!
    const table = view.container.querySelector('table.record-table')!
    expect(harness.style.maxHeight).toBe('min(30vh, 300px)')
    viewport.style.maxHeight = 'min(35vh, 350px)'
    await notifyHeader(table)
    expect(harness.style.maxHeight).toBe('min(35vh, 350px)')
    viewport.style.removeProperty('max-height')
    await notifyHeader(table)
    expect(harness.style.maxHeight).toBe('min(42vh, 420px)')
  })

  it('registers an initially hidden viewport when it becomes visible', async () => {
    const view = render(<HookHarness head={headerRow} columnsKey="hidden" viewportStyle={{ display: 'none' }} />)
    expect(view.container.querySelector('.static-table-header-rail')).toBeNull()
    expect(view.container.querySelector('[data-testid="static-harness"]')).not.toHaveClass('static-table-frame')
    const viewport = view.container.querySelector<HTMLElement>('.record-table-scroll')!
    const table = view.container.querySelector('table.record-table')!
    viewport.style.display = ''
    await notifyHeader(table)
    expect(view.container.querySelector('.static-table-header-rail thead')).not.toBeNull()
    expect(view.container.querySelector('[data-testid="static-harness"]')).toHaveClass('static-table-frame')
    expect(viewport).toHaveAttribute('data-static-table-body-viewport')
  })

  it('preserves leaf column widths for grouped headers with rowspans', () => {
    const grouped = () => <>
      <tr><th rowSpan={2} data-width="80">Account</th><th colSpan={3} data-width="520">Usage</th></tr>
      <tr><th data-width="120">Input</th><th data-width="200">Output</th><th data-width="200">Cost</th></tr>
    </>
    const view = render(<HookHarness head={grouped} columnsKey="grouped" />)
    const harness = view.container.querySelector<HTMLElement>('[data-testid="static-harness"]')!
    expect(harness.dataset.columns).toBe('80,120,200,200')
    expect(Array.from(view.container.querySelectorAll<HTMLElement>('.static-table-header-table col'), col => col.style.width))
      .toEqual(['80px', '120px', '200px', '200px'])
  })

  it('does not reinsert an obsolete real header when legacy replaces the table header', () => {
    const view = render(<DataTable columns={columns} data={rows} />)
    expect(view.container.querySelector('.static-table-header-rail thead')).toHaveTextContent('Account')
    const next: DataColumn<Row>[] = [{ key: 'name', label: 'Model', sortable: true }, { key: 'id', label: 'Cost' }]
    view.rerender(<DataTable columns={next} data={rows} />)
    const rails = view.container.querySelectorAll('.static-table-header-rail thead')
    expect(rails).toHaveLength(1)
    expect(rails[0]).toHaveTextContent('Model')
    expect(rails[0]).not.toHaveTextContent('Account')
    const table = view.container.querySelector('table.record-table')!
    expect(table.querySelectorAll('thead')).toHaveLength(1)
    expect(table.querySelector('thead')).toHaveClass('static-table-measure-head')
    expect(view.container.querySelectorAll('thead')).toHaveLength(2)
  })

  it('discovers a returning header after legacy removes it without a table resize', () => {
    function Conditional({ show }: { show: boolean }) {
      return show ? <DataTable columns={columns} data={rows} /> : <div>No table</div>
    }
    const view = render(<Conditional show />)
    expect(view.container.querySelector('.static-table-header-rail thead')).not.toBeNull()
    view.rerender(<Conditional show={false} />)
    expect(view.container.querySelector('.static-table-header-rail')).toBeNull()
    expect(view.container.querySelector('.record-table-scroll')).toBeNull()
    view.rerender(<Conditional show />)
    expect(view.container.querySelector('.static-table-header-rail thead')).not.toBeNull()
    expect(view.container.querySelector('table.record-table thead')).toHaveClass('static-table-measure-head')
  })

  it('preserves the replacement legacy root when desktop tables switch to mobile cards', () => {
    const view = render(<DataTable columns={columns} data={rows} />)
    expect(view.container.querySelector('.static-table-frame')).not.toBeNull()
    view.rerender(<DataTable columns={columns} data={rows} forceMobile />)
    const cards = view.container.querySelector('.record-cards')!
    expect(cards).toBeInTheDocument()
    expect(cards).toHaveTextContent('Ada')
    expect(view.container.querySelector('.static-table-frame')).toBeNull()
    expect(view.container.querySelector('.record-table-scroll')).toBeNull()
    view.rerender(<DataTable columns={columns} data={rows} />)
    expect(view.container.querySelector('.static-table-header-rail thead')).not.toBeNull()
  })
})
