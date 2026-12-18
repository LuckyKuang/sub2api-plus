import { act, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DataTable } from '../DataTable'

// The shared static header can replace its measured source copy. Sticky body
// offsets must be recalculated from the current header, not detached old cells.
describe('DataTable header measurement refresh', () => {
  it('refreshes measurement refs and sticky offsets after the source header is replaced', () => {
    let width = 120
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, 0, this.dataset.field === 'user' ? width : 80, 48)
    })
    const callbacks: ResizeObserverCallback[] = []
    vi.stubGlobal('ResizeObserver', class {
      constructor(public callback: ResizeObserverCallback) { callbacks.push(callback) }
      observe() {} unobserve() {} disconnect() {}
    })
    render(<DataTable columns={[{ key: 'user', label: 'User', sticky: 'left' }, { key: 'account', label: 'Account', sticky: 'left' }]} data={[{ id: 1, user: 'User', account: 'Account' }]} />)
    const source = document.querySelector('thead')!
    const replacement = source.cloneNode(true) as HTMLTableSectionElement
    source.replaceWith(replacement)
    width = 221
    act(() => { for (const callback of callbacks) callback([], {} as ResizeObserver) })
    // The current header is read after replacement, not the detached old cells.
    expect(document.querySelector('tbody [data-field="account"]')).toHaveStyle({ left: '221px' })
    expect(replacement.querySelector('[data-field="account"]')).toHaveStyle({ left: '221px' })
  })
})
