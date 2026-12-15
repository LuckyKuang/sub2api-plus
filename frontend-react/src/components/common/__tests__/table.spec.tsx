import { fireEvent, render, screen, within } from '@testing-library/react'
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

  it('clamps jumps, supports unknown totals, and computes deterministic page windows', async () => {
    const user = userEvent.setup(); const change = vi.fn()
    render(<Pagination total={null} page={2} pageSize={10} hasMore onPageChange={change} showPageSizeSelector={false} showJump />)
    const jump = screen.getByRole('spinbutton', { name: 'Jump to' })
    fireEvent.change(jump, { target: { value: '999' } })
    await user.click(screen.getByRole('button', { name: 'Go' }))
    expect(change).toHaveBeenCalledWith(3)
    expect(pageWindow(10, 1, 5, 1)).toEqual([1, 2, 'gap-end', 10])
    expect(pageWindow(3, 2, 5, 1)).toEqual([1, 2, 3])
  })
})
