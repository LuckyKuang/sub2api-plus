import { act, fireEvent, render, screen } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DataTable, type DataColumn, type RowKey } from '../DataTable'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string; count?: number }) => options?.defaultValue ?? key }) }))

const stubDesktopMatchMedia = () => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: false, media: query, onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })),
  })
}

beforeEach(() => {
  stubDesktopMatchMedia()
  localStorage.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function SelectionHarness({ select, ...props }: { select: (keys: RowKey[]) => void } & Record<string, any>) {
  const [selected, setSelected] = useState<RowKey[]>(props.selectedKeys ?? [])
  const incoming = props.selectedKeys === undefined ? '' : JSON.stringify(props.selectedKeys)
  useEffect(() => { if (props.selectedKeys !== undefined) setSelected(props.selectedKeys) }, [incoming])
  return <DataTable {...props} selectable selectedKeys={selected} onSelectionChange={next => { select(next); setSelected(next) }} />
}

describe('DataTable rendering and interaction branches', () => {
  it('renders mobile loading skeletons, empty slots, formatters and selection controls', () => {
    const formatter = vi.fn((value: unknown) => `formatted-${value}`)
    const columns: DataColumn<any>[] = [
      { key: 'name', label: 'Name', formatter },
      { key: 'plain', label: '' },
      { key: 'actions', label: 'Actions', render: () => <button className="action-btn">act</button> },
    ]
    const emptyState = <div className="empty-slot">empty</div>
    const select = vi.fn(); const rowClick = vi.fn()
    const view = render(<SelectionHarness select={select} forceMobile columns={columns} data={[]} loading selectable onRowClick={rowClick} emptyState={emptyState} />)
    expect(document.querySelectorAll('.surface-card').length).toBeGreaterThan(0)
    expect(document.querySelector('[data-test="select-all-mobile"]')).toBeNull()

    view.rerender(<SelectionHarness select={select} forceMobile columns={columns} data={[]} selectable onRowClick={rowClick} emptyState={emptyState} />)
    expect(document.querySelector('.empty-slot')?.textContent).toBe('empty')

    view.rerender(<SelectionHarness select={select} forceMobile columns={columns} selectable selectedKeys={[1]} selectionLabel={(row: { name: string }) => `pick-${row.name}`} clickableRows onRowClick={rowClick}
      data={[{ id: 1, name: 'Alpha', plain: 'P1', actions: 'A' }, { id: 2, name: 'Beta', plain: 'P2', actions: 'B' }]} />)
    expect(screen.getByText('formatted-Alpha')).toBeInTheDocument()
    expect(screen.getByText('common.selectedCount')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'pick-Alpha' })).toBeChecked()

    const selectAll = document.querySelector<HTMLInputElement>('[data-test="select-all-mobile"]')!
    fireEvent.click(selectAll)
    expect(select).toHaveBeenLastCalledWith([1, 2])
    fireEvent.click(selectAll)
    expect(select).toHaveBeenLastCalledWith([])
    const rows = document.querySelectorAll<HTMLInputElement>('[data-test="select-row"]')
    fireEvent.click(rows[1]!)
    expect(select).toHaveBeenLastCalledWith([2])

    fireEvent.click(document.querySelectorAll('.surface-card')[0]!)
    expect(rowClick).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }))
    fireEvent.click(document.querySelector('.action-btn')!)
    expect(rowClick).toHaveBeenCalledTimes(1)

    view.rerender(<SelectionHarness select={select} forceMobile columns={columns} selectable selectionLabel="choose row" data={[{ id: 1, name: 'Alpha', plain: 'P1', actions: 'A' }]} />)
    expect(screen.getByRole('checkbox', { name: 'choose row' })).toBeInTheDocument()
    view.rerender(<SelectionHarness select={select} forceMobile columns={columns} selectable data={[{ id: 1, name: 'Alpha', plain: 'P1', actions: 'A' }]} />)
    expect(screen.getByRole('checkbox', { name: /Select row 1/ })).toBeInTheDocument()

    view.rerender(<SelectionHarness select={select} forceMobile columns={columns} clickableRows={false} data={[{ id: 1, name: 'Alpha', plain: 'P1', actions: 'A' }]} />)
    const before = rowClick.mock.calls.length
    fireEvent.click(document.querySelectorAll('.surface-card')[0]!)
    expect(rowClick).toHaveBeenCalledTimes(before)
  })

  it('renders desktop loading, empty and formatted rows with header alignment and sticky variants', () => {
    const columns: DataColumn<any>[] = [
      { key: 'select', label: 'Select', className: 'text-center' },
      { key: 'name', label: 'Name', className: 'text-right', sticky: false, sortable: true },
      { key: 'value', label: 'Value', className: 'text-left', sortable: true, formatter: (v: unknown) => `v:${v}` },
      { key: 'actions', label: 'Actions', render: () => <div><button>a</button><button>b</button></div> },
    ]
    const select = vi.fn(); const rowClick = vi.fn()
    const emptyState = <div className="empty-slot">none</div>
    const view = render(<SelectionHarness select={select} columns={columns} data={[]} loading selectable clickableRows onRowClick={rowClick} stickyFirstColumn={false} stickyActionsColumn={false} emptyState={emptyState} />)
    expect(document.querySelectorAll('tbody tr')).toHaveLength(5)
    expect(document.querySelectorAll('thead th')).toHaveLength(5)

    view.rerender(<SelectionHarness select={select} columns={columns} data={[]} selectable clickableRows onRowClick={rowClick} stickyFirstColumn={false} stickyActionsColumn={false} emptyState={emptyState} />)
    expect(document.querySelector('.empty-slot')?.textContent).toBe('none')

    view.rerender(<SelectionHarness select={select} columns={columns} selectable selectedKeys={[1]} clickableRows onRowClick={rowClick} stickyFirstColumn={false} stickyActionsColumn={false}
      data={[{ id: 1, name: 'A', value: 1 }, { id: 2, name: 'B', value: 2 }]} />)
    expect(screen.getByText('v:1')).toBeInTheDocument()
    const headers = document.querySelectorAll('thead th')
    expect(headers[1]!.querySelector('div')?.className).toContain('justify-center')
    expect(headers[2]!.querySelector('div')?.className).toContain('justify-end')
    expect(headers[3]!.querySelector('div')?.className).toContain('justify-start')
    expect(document.querySelector('thead th[data-field="name"]')?.getAttribute('data-sticky')).toBeNull()
    expect(document.querySelector('thead th[data-field="actions"]')?.getAttribute('data-sticky')).toBeNull()

    const nameHeader = document.querySelector<HTMLElement>('thead th[data-field="name"]')!
    const valueHeader = document.querySelector<HTMLElement>('thead th[data-field="value"]')!
    const actionsHeader = document.querySelector<HTMLElement>('thead th[data-field="actions"]')!
    fireEvent.click(nameHeader)
    expect(nameHeader).toHaveAttribute('aria-sort', 'ascending')
    fireEvent.click(nameHeader)
    expect(nameHeader).toHaveAttribute('aria-sort', 'descending')
    fireEvent.click(valueHeader)
    expect(valueHeader).toHaveAttribute('aria-sort', 'ascending')
    fireEvent.click(actionsHeader)
    expect(valueHeader).toHaveAttribute('aria-sort', 'ascending')

    fireEvent.click(document.querySelectorAll('tbody tr[data-row-id]')[0]!)
    expect(rowClick).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }))
    const rowChecks = document.querySelectorAll<HTMLInputElement>('[data-test="select-row"]')
    fireEvent.click(rowChecks[1]!)
    expect(select).toHaveBeenLastCalledWith([1, 2])
    fireEvent.click(rowChecks[1]!)
    expect(select).toHaveBeenLastCalledWith([1])
    const selectAll = document.querySelector<HTMLInputElement>('[data-test="select-all"]')!
    fireEvent.click(selectAll)
    expect(select).toHaveBeenLastCalledWith([1, 2])
    fireEvent.click(selectAll)
    expect(select).toHaveBeenLastCalledWith([])
  })

  it('sorts dates, booleans, objects and circular values without throwing', () => {
    const circular: Record<string, unknown> = {}
    circular.self = circular
    const data = [
      { id: 1, val: new Date('2020-01-01T00:00:00Z') },
      { id: 2, val: true },
      { id: 3, val: false },
      { id: 4, val: { b: 1, a: 2 } },
      { id: 5, val: circular },
      { id: 6, val: 2 },
      { id: 7, val: '2' },
      { id: 8, val: '' },
    ]
    render(<DataTable columns={[{ key: 'val', label: 'Val', sortable: true, formatter: (value: unknown) => typeof value === 'object' ? 'obj' : String(value) }]} data={data} />)
    const header = screen.getByRole('columnheader', { name: /Val/ })
    fireEvent.click(header)
    expect(header).toHaveAttribute('aria-sort', 'ascending')
    let ids = [...document.querySelectorAll<HTMLElement>('tbody tr[data-row-id]')].map(row => row.dataset.rowId)
    expect(ids.at(-1)).toBe('8')
    fireEvent.click(header)
    expect(header).toHaveAttribute('aria-sort', 'descending')
    ids = [...document.querySelectorAll<HTMLElement>('tbody tr[data-row-id]')].map(row => row.dataset.rowId)
    expect(ids[0]).toBe('8')
  })

  it('resolves row keys from functions, strings and fallback indexes', () => {
    const columns: DataColumn<any>[] = [{ key: 'name', label: 'Name', sortable: true }]
    const data = [{ name: 'a' }, { id: 5, name: 'b' }]
    const ids = () => [...document.querySelectorAll<HTMLElement>('tbody tr[data-row-id]')].map(row => row.dataset.rowId)
    const view = render(<DataTable columns={columns} data={data} rowKey={(row: { id?: number }) => row.id as RowKey} />)
    expect(ids()).toEqual(['0', '5'])
    view.rerender(<DataTable columns={columns} data={data} rowKey="id" />)
    expect(ids()).toEqual(['0', '5'])
    view.rerender(<DataTable columns={columns} data={data} rowKey="" />)
    expect(ids()).toEqual(['0', '5'])
    view.rerender(<DataTable columns={columns} data={data} rowKey="missing" />)
    expect(ids()).toEqual(['0', '1'])
  })

  it('measures expandable action widths and falls back to window resize without ResizeObserver', async () => {
    vi.stubGlobal('ResizeObserver', undefined)
    const offsetSpy = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(120)
    const clientSpy = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(200)
    const addSpy = vi.spyOn(window, 'addEventListener')
    const removeSpy = vi.spyOn(window, 'removeEventListener')
    const make = (buttons: number) => {
      const columns: DataColumn<any>[] = [
        { key: 'name', label: 'Name' },
        { key: 'actions', label: 'Actions', render: () => <div>{Array.from({ length: buttons }, (_, index) => <button key={index}>b{index}</button>)}</div> },
      ]
      return render(<DataTable columns={columns} data={[{ id: 1, name: 'A' }]} />)
    }
    const views = [make(3), make(2), make(0)]
    await act(async () => { window.dispatchEvent(new Event('resize')); await Promise.resolve() })
    for (const view of views) expect(view.container.querySelector('table')).not.toBeNull()
    expect(views[0]!.container.querySelectorAll('button')).toHaveLength(3)
    expect(views[1]!.container.querySelectorAll('button')).toHaveLength(2)
    expect(views[2]!.container.querySelectorAll('button')).toHaveLength(0)
    expect(addSpy.mock.calls.some(([type]) => type === 'resize')).toBe(true)
    for (const view of views) view.unmount()
    expect(removeSpy.mock.calls.some(([type]) => type === 'resize')).toBe(true)
    offsetSpy.mockRestore(); clientSpy.mockRestore()
  })

  it('supports legacy media query listeners and cleans up on unmount', () => {
    let listener: ((event: MediaQueryListEvent) => void) | null = null
    const addListener = vi.fn((fn: (event: MediaQueryListEvent) => void) => { listener = fn })
    const removeListener = vi.fn()
    Object.defineProperty(window, 'matchMedia', {
      writable: true, configurable: true,
      value: vi.fn((query: string) => ({ matches: false, media: query, addListener, removeListener, addEventListener: undefined, removeEventListener: undefined })),
    })
    const view = render(<DataTable columns={[{ key: 'name', label: 'Name' }]} data={[{ id: 1, name: 'A' }]} />)
    expect(addListener).toHaveBeenCalledTimes(1)
    act(() => { listener!({ matches: true } as MediaQueryListEvent) })
    expect(view.container.querySelector('.record-cards')).not.toBeNull()
    act(() => { listener!({ matches: false } as MediaQueryListEvent) })
    expect(view.container.querySelector('table')).not.toBeNull()
    view.unmount()
    expect(removeListener).toHaveBeenCalledTimes(1)
  })

  it('keeps row selection labels stable and handles empty data arrays', () => {
    const columns: DataColumn<any>[] = [{ key: 'name', label: 'Name' }]
    const empty = render(<DataTable columns={columns} data={[]} selectable selectedKeys={[]} />)
    expect(empty.getByText('empty.noData')).toBeInTheDocument()
    empty.unmount()

    const select = vi.fn()
    const view = render(<SelectionHarness select={select} columns={columns} data={[{ id: 1, name: 'One' }, { id: 2, name: 'Two' }]} selectable />)
    const labelBefore = document.querySelector<HTMLInputElement>('[data-test="select-row"]')?.getAttribute('aria-label')
    expect(labelBefore).toBe('Select row 1')
    const selectAll = document.querySelector<HTMLInputElement>('[data-test="select-all"]')!
    fireEvent.click(selectAll)
    expect(select).toHaveBeenLastCalledWith([1, 2])
    expect(document.querySelector<HTMLInputElement>('[data-test="select-row"]')?.getAttribute('aria-label')).toBe('Select row 1')
    fireEvent.click(selectAll)
    expect(select).toHaveBeenLastCalledWith([])
    expect(view.queryByText('empty.noData')).toBeNull()
  })
})
