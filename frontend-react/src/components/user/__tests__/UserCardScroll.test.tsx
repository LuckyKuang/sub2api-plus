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
    const view = render(<UserCardScroll label="Subscription cards"><article>Real subscription</article></UserCardScroll>)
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

  it('keeps its scroll position when content rerenders', () => {
    const view = render(<UserCardScroll><article>First</article></UserCardScroll>)
    const viewport = document.querySelector<HTMLElement>('.user-card-scroll-viewport')!
    viewport.scrollTop = 240
    view.rerender(<UserCardScroll label="Subscription cards"><article>Updated</article></UserCardScroll>)
    const labelled = document.querySelector<HTMLElement>('.user-card-scroll-viewport')!
    expect(labelled).toBe(viewport)
    expect(labelled.scrollTop).toBe(240)
    expect(labelled).toHaveAttribute('role', 'region')
    expect(labelled).toHaveAttribute('aria-label', 'Subscription cards')
    view.rerender(<UserCardScroll label="Updated subscription cards"><article>Updated again</article></UserCardScroll>)
    expect(labelled.scrollTop).toBe(240)
    expect(labelled).toHaveAttribute('aria-label', 'Updated subscription cards')
  })
})
