import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { DataTable, Pagination, pageWindow, type DataColumn, type RowKey } from '..'

interface Row { id: number; name: string; amount: number }
const columns: DataColumn<Row>[] = [
  { key: 'name', label: 'Name', sortable: true },
  { key: 'amount', label: 'Amount', sortable: true },
  { key: 'actions', label: 'Actions', render: row => <button onClick={() => undefined}>Open {row.name}</button> },
]
const rows: Row[] = [{ id: 1, name: 'Beta', amount: 2 }, { id: 2, name: 'Alpha', amount: 1 }]

// Requirements: desktop/mobile presentations, virtualization, static headers,
// sticky offsets, persisted preferences, selection boundaries, numbered paging,
// and loading/empty/error states without stale data.
describe('DataTable', () => {
  it('renders every selected field in mobile record cards with selection and actions', async () => {
    const user = userEvent.setup(); const select = vi.fn(); const open = vi.fn()
    render(<DataTable forceMobile columns={columns} data={rows} selectable selectedKeys={[2]} onSelectionChange={select} clickableRows onRowClick={open} />)
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getByText('Beta')).toBeInTheDocument()
    expect(screen.getByText('Alpha')).toBeInTheDocument()
    const first = screen.getByRole('checkbox', { name: 'Select row 1' })
    expect(first).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Select row 2' })).toBeChecked()
    await user.click(first)
    expect(select).toHaveBeenCalledWith([2, 1])
    await user.click(screen.getByRole('button', { name: 'Open Alpha' }))
    expect(open).not.toHaveBeenCalled()
  })

  it('sorts client data stably, emits server sort requests, and preserves row identity', async () => {
    const user = userEvent.setup(); const sort = vi.fn()
    const { rerender } = render(<DataTable columns={columns} data={rows} defaultSortKey="name" />)
    const table = screen.getByRole('table')
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('Alpha')
    rerender(<DataTable columns={columns} data={rows} serverSideSort onSortChange={sort} />)
    await user.click(screen.getByRole('button', { name: /Amount/ }))
    expect(sort).toHaveBeenCalledWith('amount', 'asc')
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('Beta')
  })

  it('retains off-page selections when selecting or clearing the current page', async () => {
    const user = userEvent.setup(); const select = vi.fn()
    function Harness() { const [selected, setSelected] = useState<RowKey[]>([99]); return <DataTable columns={columns} data={rows} selectable selectedKeys={selected} onSelectionChange={next => { select(next); setSelected(next) }} /> }
    render(<Harness />)
    await user.click(screen.getByRole('checkbox', { name: 'Select all' }))
    expect(select).toHaveBeenLastCalledWith([99, 1, 2])
    await user.click(screen.getByRole('checkbox', { name: 'Select all' }))
    expect(select).toHaveBeenLastCalledWith([99])
  })

  it('supports pointer marquee selection without retaining document listeners', () => {
    const select = vi.fn()
    function Harness() { const [selected, setSelected] = useState<RowKey[]>([]); return <DataTable columns={columns} data={rows} selectable selectedKeys={selected} onSelectionChange={next => { select(next); setSelected(next) }} /> }
    render(<Harness />)
    fireEvent.pointerDown(screen.getByText('Beta'), { button: 0, pointerId: 1 })
    fireEvent.pointerUp(document, { pointerId: 1 })
    expect(select).toHaveBeenCalledWith([1])
    fireEvent.pointerMove(document, { clientY: 10, pointerId: 1 })
    expect(select).toHaveBeenCalledTimes(1)
  })

  it('commits a contracted pointer range once and ignores native controls', () => {
    const select = vi.fn()
    function Harness() { const [selected, setSelected] = useState<RowKey[]>([]); return <DataTable columns={columns} data={rows} selectable selectedKeys={selected} onSelectionChange={next => { select(next); setSelected(next) }} /> }
    render(<Harness />)
    const first = screen.getByText('Beta')
    const second = screen.getByText('Alpha')
    vi.spyOn(first.closest('tr')!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 500, 100))
    vi.spyOn(second.closest('tr')!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 200, 500, 100))
    fireEvent.pointerDown(first, { button: 0, pointerId: 1, clientY: 110 })
    fireEvent.pointerMove(document, { pointerId: 1, clientY: 210 })
    expect(select).not.toHaveBeenCalled()
    fireEvent.pointerUp(document, { pointerId: 1, clientY: 110 })
    expect(select).toHaveBeenCalledExactlyOnceWith([1])
    fireEvent.pointerDown(screen.getByRole('checkbox', { name: 'Select row 1' }), { button: 0, pointerId: 2, clientY: 110 })
    fireEvent.pointerMove(document, { pointerId: 2, clientY: 210 })
    fireEvent.pointerUp(document, { pointerId: 2, clientY: 210 })
    expect(select).toHaveBeenCalledTimes(1)
  })

  it('shows initial skeletons and errors with retry instead of stale records', () => {
    const retry = vi.fn()
    const { rerender } = render(<DataTable forceMobile columns={columns} data={[]} loading />)
    expect(document.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0)
    rerender(<DataTable forceMobile columns={columns} data={[]} error="Network failed" onRetry={retry} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Network failed')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(retry).toHaveBeenCalledTimes(1)
    rerender(<DataTable forceMobile columns={columns} data={[]} emptyState={<p>No accounts yet</p>} />)
    expect(screen.getByText('No accounts yet')).toBeInTheDocument()
  })

  it('virtualizes ten thousand rows with a bounded mounted window', () => {
    const many = Array.from({ length: 10000 }, (_, index) => ({ id: index, name: `Row ${index}`, amount: index }))
    render(<DataTable columns={columns} data={many} />)
    expect(document.querySelectorAll('tbody tr[data-index]').length).toBeLessThan(100)
    expect(screen.getByRole('table')).toBeInTheDocument()
  })

  it('pins an explicit prefix using measured widths and updates offsets after resize', () => {
    const widths: Record<string, number> = { user: 187.5, api_key: 104.25, account: 143.75 }
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, 0, widths[this.dataset.field ?? ''] ?? 40, 48)
    })
    const callbacks: ResizeObserverCallback[] = []
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { callbacks.push(callback) }
      observe() {} unobserve() {} disconnect() {}
    })
    const sticky: DataColumn<Row>[] = [
      { key: 'user', label: 'User', sticky: 'left' }, { key: 'api_key', label: 'API Key', sticky: 'left' },
      { key: 'account', label: 'Account', sticky: 'left' }, { key: 'amount', label: 'Cost' },
    ]
    const view = render(<DataTable columns={sticky} data={rows} />)
    for (const section of ['thead', 'tbody']) {
      const account = document.querySelector(`${section} [data-field="account"]`) as HTMLElement
      expect(account).toHaveClass('sticky-col-left')
      expect(account.style.left).toBe('291.75px')
      expect(document.querySelector(`${section} [data-field="amount"]`)).not.toHaveClass('sticky-col')
    }
    widths.user = 221
    act(() => { for (const callback of callbacks) callback([], {} as ResizeObserver) })
    for (const section of ['thead', 'tbody']) expect(document.querySelector(`${section} [data-field="account"]`)).toHaveStyle({ left: '325.25px' })
    view.unmount()
  })

  it('pins the first and actions columns by default and honors explicit opt-out', () => {
    const view = render(<DataTable columns={[{ key: 'name', label: 'Name' }, { key: 'amount', label: 'Cost' }, { key: 'actions', label: 'Actions' }]} data={rows} />)
    for (const section of ['thead', 'tbody']) {
      expect(document.querySelector(`${section} [data-field="name"]`)).toHaveClass('sticky-col-left')
      expect(document.querySelector(`${section} [data-field="actions"]`)).toHaveClass('sticky-col-right')
      expect(document.querySelector(`${section} [data-field="amount"]`)).not.toHaveClass('sticky-col')
    }
    view.rerender(<DataTable columns={[{ key: 'name', label: 'Name', sticky: false }, { key: 'actions', label: 'Actions', sticky: false }]} data={rows} />)
    expect(document.querySelectorAll('.sticky-col')).toHaveLength(0)
  })

  it('includes the measured selection control width in the first pinned column offset', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, 0, this.dataset.field ? 180 : 46, 48)
    })
    render(<DataTable selectable columns={[{ key: 'name', label: 'Name' }]} data={rows} />)
    expect(document.querySelector('thead th')).toHaveClass('sticky-col-left')
    for (const section of ['thead', 'tbody']) expect(document.querySelector(`${section} [data-field="name"]`)).toHaveStyle({ left: '46px' })
  })

  it.each([false, true])('retains mounted rows during background refresh (mobile=%s)', forceMobile => {
    const view = render(<DataTable forceMobile={forceMobile} columns={columns} data={rows} />)
    const original = screen.getByText('Beta')
    view.rerender(<DataTable forceMobile={forceMobile} columns={columns} data={rows} loading />)
    expect(screen.getByText('Beta')).toBe(original)
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument()
    expect(document.querySelector('.animate-pulse')).not.toBeInTheDocument()
  })

  it('renders paired sort arrows and highlights only the active direction', async () => {
    const user = userEvent.setup()
    render(<DataTable columns={columns} data={rows} defaultSortKey="name" defaultSortOrder="asc" />)
    const header = screen.getByRole('columnheader', { name: /Name/ })
    expect(header).toHaveAttribute('aria-sort', 'ascending')
    expect(header.querySelectorAll('svg')).toHaveLength(2)
    expect(header.querySelectorAll('svg')[0]).toHaveClass('text-primary-600')
    expect(header.querySelectorAll('svg')[1]).toHaveClass('text-gray-300')
    await user.click(header)
    expect(header).toHaveAttribute('aria-sort', 'descending')
    expect(header.querySelectorAll('svg')[0]).toHaveClass('text-gray-300')
    expect(header.querySelectorAll('svg')[1]).toHaveClass('text-primary-600')
  })

  it('renders every small-data row without virtual spacers and windows above the threshold', () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
    const small = Array.from({ length: 8 }, (_, index) => ({ id: index + 1, name: `Row ${index + 1}`, amount: index }))
    const view = render(<DataTable columns={columns} data={small} />)
    expect(document.querySelectorAll('tbody tr[data-index]')).toHaveLength(8)
    expect(document.querySelectorAll('tbody tr[aria-hidden="true"]')).toHaveLength(0)
    const windowed = Array.from({ length: 20 }, (_, index) => ({ id: index + 1, name: `Row ${index + 1}`, amount: index }))
    view.rerender(<DataTable columns={columns} data={windowed} virtualizeThreshold={3} />)
    expect(document.querySelectorAll('tbody tr[data-index]').length).toBeLessThan(windowed.length)
    expect(document.querySelector('tbody tr[aria-hidden="true"]')).toBeInTheDocument()
  })

  it('keeps the usage field shrinkable and offers current-page select all on mobile', async () => {
    const user = userEvent.setup(); const select = vi.fn()
    render(<DataTable forceMobile selectable selectedKeys={[99]} onSelectionChange={select} columns={[{ key: 'usage', label: 'Usage' }]} data={[{ id: 1, usage: 'snapshot' }]} />)
    const field = document.querySelector('[data-field="usage"]')!
    expect(field).toHaveClass('min-w-0')
    expect(field.querySelector('div')).toHaveClass('min-w-0', 'max-w-full')
    expect(document.querySelectorAll('[data-field="usage"]')).toHaveLength(1)
    await user.click(screen.getByRole('checkbox', { name: 'Select all' }))
    expect(select).toHaveBeenCalledWith([99, 1])
  })

  it('restores valid preferences and falls back from corrupt or obsolete preferences', () => {
    localStorage.setItem('table-prefs', JSON.stringify({ version: 1, sort: { key: 'amount', order: 'desc' }, visible: ['amount', 'name'], order: ['name', 'amount'] }))
    const { unmount } = render(<DataTable columns={columns} data={rows} preferencesKey="table-prefs" />)
    expect(screen.queryByRole('button', { name: /Actions/ })).not.toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: /Amount/ })).toHaveAttribute('aria-sort', 'descending')
    unmount()
    localStorage.setItem('table-prefs', '{bad json')
    render(<DataTable columns={columns} data={rows} preferencesKey="table-prefs" />)
    expect(screen.getByRole('button', { name: /Actions/ })).toBeInTheDocument()
  })
})

describe('Pagination', () => {
  it('exposes reached pages plus the next one for cursor lists without a total', async () => {
    const user = userEvent.setup(); const change = vi.fn()
    const view = render(<Pagination total={null} page={3} pageSize={20} hasMore onPageChange={change} showPageSizeSelector={false} />)
    const desktop = within(document.querySelector('.pagination-desktop')!)
    const labels = () => desktop.getAllByRole('button').filter(button => /^\d+$/.test(button.textContent ?? '')).map(button => button.textContent)
    expect(labels()).toEqual(['1', '2', '3', '4'])
    expect(desktop.getByText('Page 3 of 4')).toBeInTheDocument()
    await user.click(desktop.getByRole('button', { name: 'Next page' }))
    expect(change).toHaveBeenCalledWith(4)

    view.rerender(<Pagination total={null} page={4} pageSize={20} hasMore={false} onPageChange={change} showPageSizeSelector={false} />)
    expect(labels()).toEqual(['1', '2', '3', '4'])
    expect(desktop.getByRole('button', { name: 'Next page' })).toBeDisabled()
  })

  it('uses separate numbered buttons, gaps, current page, and boundary disabling', async () => {
    const user = userEvent.setup(); const change = vi.fn()
    render(<Pagination total={100} page={5} pageSize={10} onPageChange={change} showPageSizeSelector={false} />)
    const desktop = within(document.querySelector('.pagination-desktop')!)
    expect(desktop.getByRole('button', { name: 'Go to page 5' })).toHaveAttribute('aria-current', 'page')
    expect(desktop.getAllByText('…').length).toBeGreaterThan(0)
    expect(desktop.getByRole('button', { name: 'Previous page' })).toBeEnabled()
    await user.click(desktop.getByRole('button', { name: 'Go to page 6' }))
    expect(change).toHaveBeenCalledWith(6)
  })

  it('keeps numbered pages in both layouts, supports embedding, and replaces summary text', () => {
    const view = render(<Pagination total={200} page={5} pageSize={20} showPageSizeSelector={false} renderInfo={() => <span>custom summary</span>} />)
    const desktop = within(document.querySelector('.pagination-desktop')!)
    const mobile = within(document.querySelector('.pagination-mobile')!)
    expect(desktop.getAllByRole('button').filter(button => /^\d+$/.test(button.textContent ?? '')).map(button => button.textContent)).toEqual(['1', '3', '4', '5', '6', '7', '10'])
    expect(mobile.getAllByRole('button').filter(button => /^\d+$/.test(button.textContent ?? '')).map(button => button.textContent)).toEqual(['1', '4', '5', '6', '10'])
    expect(screen.getByText('custom summary')).toBeInTheDocument()
    expect(document.querySelector('.pagination-card')).toHaveClass('card')
    view.rerender(<Pagination total={200} page={5} pageSize={20} showPageSizeSelector={false} embedded />)
    expect(document.querySelector('.pagination-container')).toHaveClass('pagination-embedded')
    expect(document.querySelector('.pagination-container')).not.toHaveClass('card')
  })

  it('locks actionable controls while disabled and keeps empty lists on page one', async () => {
    const user = userEvent.setup(); const change = vi.fn()
    const view = render(<Pagination total={200} page={5} pageSize={20} disabled showPageSizeSelector={false} showJump onPageChange={change} />)
    for (const button of screen.getAllByRole('button')) {
      if (button.getAttribute('aria-current') === 'page') continue
      expect(button).toBeDisabled()
    }
    await user.click(within(document.querySelector('.pagination-desktop')!).getByRole('button', { name: 'Next page' }))
    expect(change).not.toHaveBeenCalled()
    view.rerender(<Pagination total={0} page={1} pageSize={20} showPageSizeSelector={false} showJump onPageChange={change} />)
    for (const nav of document.querySelectorAll('nav')) {
      expect(within(nav as HTMLElement).getByRole('button', { name: 'Previous page' })).toBeDisabled()
      expect(within(nav as HTMLElement).getByRole('button', { name: 'Next page' })).toBeDisabled()
    }
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Jump to' }), { target: { value: '9' } })
    await user.click(screen.getByRole('button', { name: 'Go' }))
    expect(change).not.toHaveBeenCalled()
  })

  it.each(['click', 'enter'])('jumps to a numeric page using %s and ignores empty input', async action => {
    const user = userEvent.setup(); const change = vi.fn()
    render(<Pagination total={200} page={1} pageSize={20} showPageSizeSelector={false} showJump onPageChange={change} />)
    const input = screen.getByRole('spinbutton', { name: 'Jump to' })
    await user.click(screen.getByRole('button', { name: 'Go' }))
    expect(change).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: '3' } })
    if (action === 'click') await user.click(screen.getByRole('button', { name: 'Go' }))
    else await user.keyboard('{Enter}')
    expect(change).toHaveBeenCalledExactlyOnceWith(3)
    expect(input).toHaveValue(null)
  })

  it('clamps jumps and computes deterministic page windows', async () => {
    const user = userEvent.setup(); const change = vi.fn()
    render(<Pagination total={100} page={1} pageSize={10} showPageSizeSelector={false} showJump onPageChange={change} />)
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Jump to' }), { target: { value: '999' } })
    await user.click(screen.getByRole('button', { name: 'Go' }))
    expect(change).toHaveBeenCalledWith(10)
    expect(pageWindow(10, 1, 5, 1)).toEqual([1, 2, 'gap-end', 10])
    expect(pageWindow(3, 2, 5, 1)).toEqual([1, 2, 3])
  })
})
