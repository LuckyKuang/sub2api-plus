import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import UserCardScroll from '../UserCardScroll.vue'

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('aligned user card scroll area', () => {
  // Approved review: the scrollbar sits outside the card column, so its
  // measured width must be added without shrinking the cards under the header.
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
    const wrapper = mount(UserCardScroll, { props: { label: 'Subscription cards' }, slots: { default: '<article>Real subscription</article>' } })
    await wrapper.vm.$nextTick()
    const viewport = wrapper.get('.user-card-scroll-viewport')
    expect((viewport.element as HTMLElement).style.getPropertyValue('--user-card-scrollbar')).toBe('8px')
    expect(viewport.attributes('aria-label')).toBe('Subscription cards')
    clientWidth = 1608
    callback?.([], {} as ResizeObserver)
    await wrapper.vm.$nextTick()
    expect((viewport.element as HTMLElement).style.getPropertyValue('--user-card-scrollbar')).toBe('0px')
    wrapper.unmount()
    expect(disconnect).toHaveBeenCalledOnce()
  })

  // Both the unlabelled dashboard and labelled subscription region keep
  // their scroll position when the accessible label changes.
  it('preserves scroll position when adding or updating the region label', async () => {
    const wrapper = mount(UserCardScroll)
    const viewport = wrapper.get('.user-card-scroll-viewport').element as HTMLElement
    viewport.scrollTop = 240
    expect(viewport.hasAttribute('role')).toBe(false)
    await wrapper.setProps({ label: 'My subscriptions' })
    expect(viewport.getAttribute('role')).toBe('region')
    expect(viewport.scrollTop).toBe(240)
    await wrapper.setProps({ label: '我的订阅' })
    expect(viewport.getAttribute('aria-label')).toBe('我的订阅')
    expect(viewport.scrollTop).toBe(240)
    wrapper.unmount()
  })
})
