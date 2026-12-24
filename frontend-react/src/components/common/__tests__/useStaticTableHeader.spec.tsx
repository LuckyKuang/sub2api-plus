import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRef, useState } from 'react'
import { DataTable, type DataColumn } from '..'
import { useStaticTableHeader } from '../useStaticTableHeader'

// Approved static-header contract: only a genuinely overflowing bounded list
// splits; the real interactive header stays above the native body, column widths
// follow leaf cells, and vertical scrolling performs no layout work.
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
const rect = (x: number, y: number, width: number, height: number): DOMRect => ({ x, y, width, height, top: y, left: x, right: x + width, bottom: y + height, toJSON: () => ({}) })
const notifyAll = async (target?: Element) => {
  await act(async () => {
    for (const observer of Observer.instances) {
      if (target) { if (observer.targets.has(target)) observer.notify(target) }
      else for (const observed of [...observer.targets]) observer.notify(observed)
    }
  })
}
beforeEach(() => {
  overflowing = true
  Observer.instances = []
  vi.stubGlobal('ResizeObserver', Observer)
  const computedStyle = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
    const style = computedStyle(element)
    if (element.classList.contains('record-table-scroll')) {
      style.overflowY = 'auto'
      if (!style.maxHeight) style.maxHeight = '240px'
    }
    return style
  })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(240)
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('record-table-scroll') && overflowing ? 900 : 240 })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.classList.contains('record-table-scroll')) return rect(100, 160, 324, 240)
    if (this.tagName === 'TH') return rect(100, 160, this.dataset.field === 'name' ? 180 : 120, 48)
    if (this.tagName === 'THEAD') return rect(100, 160, 600, 48)
    if (this.tagName === 'TABLE') return rect(100, 160, 600, 900)
    return rect(100, 160, 300, 48)
  })
})
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = '' })

describe('static table header DOM behavior', () => {
  it('keeps short bounded tables native and splits only after real overflow', async () => {
    overflowing = false
    const { container } = render(<DataTable columns={columns} data={rows} />)
    expect(container.querySelector('.static-table-header-rail')).toBeNull()
    expect(screen.getAllByRole('table')).toHaveLength(1)
    overflowing = true
    await notifyAll(container.querySelector('.record-table-scroll')!)
    expect(container.querySelector('.static-table-header-rail thead')).not.toBeNull()
    expect(container.querySelectorAll('.static-table-header-table col')).toHaveLength(2)
  })

  it('places the real header before the unchanged viewport and preserves native associations', async () => {
    const { container } = render(<DataTable columns={columns} data={rows} selectable stickyFirstColumn />)
    const rail = container.querySelector('.static-table-header-rail')!
    const viewport = container.querySelector('.record-table-scroll')!
    const table = viewport.querySelector('table')!
    const realHead = rail.querySelector('thead')!
    const measure = table.tHead!
    expect(rail.nextElementSibling).toBe(viewport)
    expect(viewport.querySelector('table')).toBe(table)
    expect(realHead).not.toBe(measure)
    expect(measure.classList).toContain('static-table-measure-head')
    expect(measure.querySelector('input')).toBeDisabled()
    expect(measure.querySelector('input')).toHaveAttribute('aria-hidden', 'true')
    expect(realHead.querySelector('[data-test="select-all"]')).not.toBeDisabled()
    expect(viewport).toHaveAttribute('data-static-table-body-viewport')
    expect(table.style.getPropertyValue('--static-table-head-height')).toBe('48px')
    expect(rail.querySelector('table')).toHaveAttribute('role', 'presentation')
  })

  it('performs no measurement or header mutation during vertical scrolling', async () => {
    const { container } = render(<DataTable columns={columns} data={rows} />)
    const read = vi.mocked(HTMLElement.prototype.getBoundingClientRect)
    read.mockClear()
    const head = container.querySelector('.static-table-header-rail thead')!
    const html = head.innerHTML
    const viewport = container.querySelector<HTMLElement>('.record-table-scroll')!
    for (let index = 0; index < 100; index++) {
      viewport.scrollTop = index % 2 ? 0 : 660
      fireEvent.scroll(viewport)
    }
    expect(read).not.toHaveBeenCalled()
    expect(head.innerHTML).toBe(html)
    expect(viewport.scrollTop).toBe(0)
  })

  it('keeps sorting and selection handlers on the real nodes', async () => {
    const onSortChange = vi.fn()
    const onSelectionChange = vi.fn()
    function SelectableTable() {
      const [selected, setSelected] = useState<number[]>([])
      return <DataTable columns={columns} data={rows} selectable selectedKeys={selected} onSelectionChange={next => { onSelectionChange(next); setSelected(next) }} serverSideSort onSortChange={onSortChange} />
    }
    const { container } = render(<SelectableTable />)
    const head = container.querySelector('.static-table-header-rail thead')!
    const select = head.querySelector<HTMLInputElement>('input[data-test="select-all"]')!
    fireEvent.click(head.querySelector('th[data-field="name"] button')!)
    fireEvent.click(select)
    expect(onSortChange).toHaveBeenCalledWith('name', 'asc')
    expect(onSelectionChange).toHaveBeenCalledWith([1])
    expect(select).toBeChecked()
  })

  it('synchronizes horizontal scrolling both ways without measuring', async () => {
    const { container } = render(<DataTable columns={columns} data={rows} />)
    const rail = container.querySelector<HTMLElement>('.static-table-header-rail')!
    const viewport = container.querySelector<HTMLElement>('.record-table-scroll')!
    const read = vi.mocked(HTMLElement.prototype.getBoundingClientRect)
    read.mockClear()
    viewport.scrollLeft = 180
    fireEvent.scroll(viewport)
    expect(rail.scrollLeft).toBe(180)
    rail.scrollLeft = 240
    fireEvent.scroll(rail)
    expect(viewport.scrollLeft).toBe(240)
    expect(rail.scrollTop).toBe(0)
    expect(read).not.toHaveBeenCalled()
  })

  it('updates translated labels and column widths after resize', async () => {
    const { container, rerender } = render(<DataTable columns={columns} data={rows} />)
    const next: DataColumn<Row>[] = [{ key: 'name', label: '模型', sortable: true }, { key: 'id', label: 'Cost' }, { key: 'extra', label: 'Endpoint' }]
    rerender(<DataTable columns={next} data={rows} />)
    await notifyAll(container.querySelector('.record-table-scroll')!)
    expect(container.querySelector('.static-table-header-rail')).toHaveTextContent('模型')
    expect(container.querySelector('.static-table-header-rail')).toHaveTextContent('Endpoint')
    expect(container.querySelectorAll('.static-table-header-table col')).toHaveLength(3)
  })

  it('keeps short unconstrained tables in document flow', () => {
    overflowing = false
    const { container } = render(<DataTable columns={columns} data={rows} />)
    expect(container.querySelector('.static-table-frame')).toBeNull()
    expect(container.querySelector('.record-table-scroll thead')).not.toBeNull()
  })

  it('does not move sibling dialog content into the table shell', async () => {
    const { container } = render(<section><p>Choose a quota account</p><DataTable columns={columns} data={rows} /><button>Close</button></section>)
    const frame = container.querySelector('.static-table-frame')!
    expect(frame.contains(container.querySelector('.record-table-scroll'))).toBe(true)
    expect(frame).not.toHaveTextContent('Choose a quota account')
    expect(frame).not.toHaveTextContent('Close')
    expect(container.querySelector('p')?.nextElementSibling).toBe(frame)
    expect(frame.nextElementSibling).toBe(screen.getByRole('button', { name: 'Close' }))
  })

  it('preserves an inline viewport-relative height budget in the frame', () => {
    function BudgetTable() {
      const viewport = useRef<HTMLDivElement>(null)
      const { geometry } = useStaticTableHeader(viewport, true, 'budget')
      return <div className="static-table-frame" style={geometry?.frame}><div className="record-table-scroll" ref={viewport} style={{ maxHeight: 'min(42vh, 420px)', overflowY: 'auto' }}><table><thead><tr><th>Account</th></tr></thead><tbody><tr><td>Ada</td></tr></tbody></table></div></div>
    }
    const { container } = render(<BudgetTable />)
    expect(container.querySelector<HTMLElement>('.static-table-frame')?.style.maxHeight).toBe('min(42vh, 420px)')
  })

  it('removes observers and listeners when unmounted', () => {
    const { container, unmount } = render(<DataTable columns={columns} data={rows} />)
    const viewport = container.querySelector('.record-table-scroll')!
    const remove = vi.spyOn(viewport, 'removeEventListener')
    unmount()
    expect(Observer.instances.every(observer => observer.targets.size === 0)).toBe(true)
    expect(remove).toHaveBeenCalledWith('scroll', expect.any(Function))
    expect(document.querySelector('.static-table-frame')).toBeNull()
  })
})
