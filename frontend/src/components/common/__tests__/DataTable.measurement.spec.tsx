import { act, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DataTable } from '../DataTable'

// The shared static header can replace its measured source copy. Re-measuring
// after the source header is replaced must keep the table free of pinned cells.
describe('DataTable header measurement refresh', () => {
  it('keeps all columns unpinned after the source header is replaced', () => {
    const callbacks: ResizeObserverCallback[] = []
    vi.stubGlobal('ResizeObserver', class {
      constructor(public callback: ResizeObserverCallback) { callbacks.push(callback) }
      observe() {} unobserve() {} disconnect() {}
    })
    render(<DataTable columns={[{ key: 'user', label: 'User' }, { key: 'account', label: 'Account' }]} data={[{ id: 1, user: 'User', account: 'Account' }]} />)
    const source = document.querySelector('thead')!
    const replacement = source.cloneNode(true) as HTMLTableSectionElement
    source.replaceWith(replacement)
    act(() => { for (const callback of callbacks) callback([], {} as ResizeObserver) })
    expect(document.querySelectorAll('.sticky-col')).toHaveLength(0)
    expect(document.querySelectorAll('[data-sticky]')).toHaveLength(0)
    expect(document.querySelector<HTMLElement>('tbody [data-field="account"]')?.style.left).toBe('')
  })
})
