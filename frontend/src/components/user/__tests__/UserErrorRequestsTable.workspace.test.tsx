import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UserErrorRequestsTable from '../UserErrorRequestsTable'
import type { UserErrorRequest } from '@/types'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/components/common/DataTable', () => ({
  DataTable: ({ data, className, onRowClick }: { data: UserErrorRequest[]; className?: string; onRowClick?: (row: UserErrorRequest) => void }) =>
    <div data-testid="table-scroll" className={className}><button type="button" onClick={() => data[0] && onRowClick?.(data[0])}>Open error</button></div>,
}))
vi.mock('@/components/common/Pagination', () => ({
  Pagination: ({ page, onPageChange }: { page: number; onPageChange?: (page: number) => void }) =>
    <nav data-testid="pagination"><button type="button" onClick={() => onPageChange?.(page + 1)}>Next</button></nav>,
}))
vi.mock('@/components/user/UserErrorDetailModal', () => ({
  default: ({ errorId }: { errorId: number | null }) => <div data-testid="error-detail">{errorId}</div>,
}))

const callbacks: ResizeObserverCallback[] = []
const row = { id: 12, model: 'test-model', client_ip: '203.0.113.1' } as UserErrorRequest

beforeEach(() => {
  callbacks.length = 0
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: ResizeObserverCallback) { callbacks.push(callback) }
    observe() {}
    disconnect() {}
  })
})
afterEach(() => { vi.unstubAllGlobals() })

async function setWidth(width: number) {
  await act(async () => {
    callbacks.forEach(callback => callback([{ contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver))
    await Promise.resolve()
  })
}

const props = (workspace = true) => ({ workspace, rows: [row], total: 120, page: 2, pageSize: 20, loading: false })

describe('user error table workspace', () => {
  it('keeps pagination outside the scrolling table while opening, docking and closing error details', async () => {
    const onPage = vi.fn()
    const view = render(<UserErrorRequestsTable {...props()} onPage={onPage} />)
    const scroll = screen.getByTestId('table-scroll')
    const pager = screen.getByTestId('pagination')
    const content = document.querySelector('.detail-workspace-content')!
    expect(document.querySelector('.detail-workspace')).toHaveClass('detail-workspace-contained')
    expect(scroll).toHaveClass('workspace-table-viewport')
    expect(content.contains(scroll)).toBe(true)
    expect(content.contains(pager)).toBe(true)
    expect(scroll.contains(pager)).toBe(false)
    expect(pager.parentElement).toHaveClass('flex-shrink-0')
    expect(pager.parentElement).toHaveClass('workspace-fixed')

    fireEvent.click(screen.getByRole('button', { name: 'Open error' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('12')
    await setWidth(1600)
    expect(document.querySelector('.detail-workspace')).toHaveClass('detail-workspace-open')
    expect(screen.getByRole('complementary')).toHaveTextContent('12')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('table-scroll')).toBe(scroll)
    expect(screen.getByTestId('pagination')).toBe(pager)

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(onPage).toHaveBeenCalledWith(3)
    view.rerender(<UserErrorRequestsTable {...props()} page={3} onPage={onPage} />)
    await setWidth(900)
    expect(screen.getByRole('dialog')).toHaveTextContent('12')
    expect(screen.getByTestId('pagination')).toBe(pager)

    await setWidth(1600)
    fireEvent.click(screen.getByRole('button', { name: 'inspection.close' }))
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
    expect(screen.getByTestId('table-scroll')).toBe(scroll)
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(onPage).toHaveBeenLastCalledWith(4)
  })

  it('keeps standalone detail layouts outside the contained workspace mode', () => {
    const onPage = vi.fn()
    render(<UserErrorRequestsTable {...props(false)} onPage={onPage} />)
    expect(document.querySelector('.detail-workspace')).not.toHaveClass('detail-workspace-contained')
    expect(screen.getByTestId('table-scroll')).not.toHaveClass('workspace-table-viewport')
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(onPage).toHaveBeenCalledWith(3)
  })

  it('keeps the independent bottom pagination card when the filtered result is empty', async () => {
    const view = render(<UserErrorRequestsTable {...props()} />)
    const pager = screen.getByTestId('pagination')
    view.rerender(<UserErrorRequestsTable workspace rows={[]} total={0} page={1} pageSize={20} loading={false} />)
    await waitFor(() => expect(screen.getByTestId('pagination')).toBe(pager))
    expect(screen.getByTestId('table-scroll').contains(pager)).toBe(false)
  })
})
