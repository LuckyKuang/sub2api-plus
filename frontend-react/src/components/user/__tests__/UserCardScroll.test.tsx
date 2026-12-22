import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { UserCardScroll } from '../UserCardScroll'

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('aligned user card scroll area', () => {
  it('tracks classic and overlay scrollbar widths and releases its resize observer', async () => {
    let callback: ResizeObserverCallback | undefined
    const disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      constructor(value: ResizeObserverCallback) { callback = value }
      observe() {}
      disconnect = disconnect
    })
    let clientWidth = 1600
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1608)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => clientWidth)
    const view = render(<UserCardScroll label="Subscription cards" resetKey={1}><article>Real subscription</article></UserCardScroll>)
    await act(async () => { await Promise.resolve() })
    const viewport = document.querySelector<HTMLElement>('.user-card-scroll-viewport')!
    expect(viewport.style.getPropertyValue('--user-card-scrollbar')).toBe('8px')
    expect(viewport).toHaveAttribute('aria-label', 'Subscription cards')
    clientWidth = 1608
    act(() => { callback?.([], {} as ResizeObserver) })
    expect(viewport.style.getPropertyValue('--user-card-scrollbar')).toBe('0px')
    view.unmount()
    expect(disconnect).toHaveBeenCalledOnce()
  })

  it('returns to the top only when the displayed page changes', () => {
    const view = render(<UserCardScroll resetKey={1} />)
    const viewport = document.querySelector<HTMLElement>('.user-card-scroll-viewport')!
    viewport.scrollTop = 240
    view.rerender(<UserCardScroll resetKey={1} />)
    expect(viewport.scrollTop).toBe(240)
    view.rerender(<UserCardScroll resetKey={2} />)
    expect(viewport.scrollTop).toBe(0)
  })
})
