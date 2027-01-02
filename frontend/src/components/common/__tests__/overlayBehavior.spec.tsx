import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Dialog } from '..'

// Long translated titles remain readable and keyboard reachable without moving
// the close button. Each dialog owns a stable accessible-title association.
describe('dialog title and scroll lifecycle', () => {
  it('associates simultaneous dialogs with their own title and keeps IDs stable on reopen', () => {
    const view = (firstOpen: boolean, secondOpen: boolean, title = 'Edit account') => <>
      <Dialog open={firstOpen} onClose={() => undefined} title={title} />
      <Dialog open={secondOpen} onClose={() => undefined} title="Confirm deletion" />
    </>
    const result = render(view(true, true))
    const dialogs = screen.getAllByRole('dialog')
    expect(dialogs.map(dialog => document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent)).toEqual(['Edit account', 'Confirm deletion'])
    const id = dialogs[0]!.getAttribute('aria-labelledby')
    result.rerender(view(false, true))
    result.rerender(view(true, true, 'Updated account'))
    expect(screen.getByRole('dialog', { name: 'Updated account' })).toHaveAttribute('aria-labelledby', id!)
    expect(document.getElementById(id!)).toHaveTextContent('Updated account')
  })

  it('resets body scroll when reopened', () => {
    const view = (open: boolean) => <Dialog open={open} onClose={() => undefined} title="Details"><div style={{ height: 2000 }}>content</div></Dialog>
    const result = render(view(true))
    const body = document.querySelector<HTMLElement>('.modal-body')!
    body.scrollTop = 480
    result.rerender(view(false)); result.rerender(view(true))
    expect(document.querySelector<HTMLElement>('.modal-body')!.scrollTop).toBe(0)
  })

  it('adds only an overflowing title to the tab order and removes it for a short title', () => {
    let contentHeight = 240
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('modal-title') ? 100 : 0 })
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('modal-title') ? contentHeight : 0 })
    const result = render(<Dialog open onClose={() => undefined} title={'Long title '.repeat(20)} />)
    const title = screen.getByRole('heading', { name: /Long title/ })
    expect(title).toHaveAttribute('tabindex', '0')
    title.focus(); expect(title).toHaveFocus()
    contentHeight = 28
    result.rerender(<Dialog open onClose={() => undefined} title="Details" />)
    expect(screen.getByRole('heading', { name: 'Details' })).not.toHaveAttribute('tabindex')
  })

  it('updates title keyboard access when its available height changes', () => {
    const callbacks: ResizeObserverCallback[] = []
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { callbacks.push(callback) }
      observe() {} unobserve() {} disconnect() {}
    })
    let availableHeight = 240
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('modal-title') ? availableHeight : 0 })
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('modal-title') ? 180 : 0 })
    render(<Dialog open onClose={() => undefined} title="A translated title that wraps in a narrow window" />)
    const title = screen.getByRole('heading')
    expect(title).not.toHaveAttribute('tabindex')
    availableHeight = 100
    act(() => { for (const callback of callbacks) callback([], {} as ResizeObserver) })
    expect(title).toHaveAttribute('tabindex', '0')
    availableHeight = 240
    act(() => { for (const callback of callbacks) callback([], {} as ResizeObserver) })
    expect(title).not.toHaveAttribute('tabindex')
  })
})
