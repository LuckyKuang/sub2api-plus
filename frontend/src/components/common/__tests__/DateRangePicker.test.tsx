// Successful apply publishes one range. Escape/outside clicks discard it.
// Boundaries: month limits, clipping, keyboard resize and viewport panning.
// Side effects: nested dialogs restore focus in order; no speculative query.
import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { initI18n, setLocale } from '@/i18n'
import { DateRangePicker } from '../DateRangePicker'
import { Dialog } from '../overlay'

const change = vi.fn()
const picker = (startDate = '2026-10-01', endDate = '2026-10-22') =>
  <DateRangePicker startDate={startDate} endDate={endDate} onChange={change} />
const trigger = () => document.querySelector<HTMLButtonElement>('.date-picker-trigger')!
const panel = () => document.querySelector<HTMLElement>('.date-picker-dropdown')!
const calendar = () => document.querySelector<HTMLElement>('.date-time-panel')!
const open = () => { trigger().focus(); fireEvent.click(trigger()) }
const escape = () => expect(fireEvent.keyDown(document, { key: 'Escape' })).toBe(false)
const start = () => within(panel()).getByRole('button', { name: 'Start Date' })
const openCalendar = () => { start().focus(); fireEvent.click(start()) }
beforeAll(async () => { await initI18n(); await setLocale('en') })
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 9, 24, 12))
  change.mockClear()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('DateRangePicker', () => {
  it('keeps the range open while its calendar is used and publishes only on range apply', () => {
    render(picker())
    open()
    openCalendar()
    expect(panel().contains(calendar())).toBe(false)
    expect(calendar().querySelector('[data-date="2026-10-23"]')).toBeDisabled()
    const day = calendar().querySelector('[data-date="2026-10-05"]')!
    expect(day).toBeEnabled()
    fireEvent.click(day)
    expect(day).toHaveAttribute('aria-selected', 'true')
    expect(change).not.toHaveBeenCalled()
    fireEvent.click(within(calendar()).getByText('Apply'))
    expect(calendar()).toBeNull()
    expect(start()).toHaveTextContent('2026-10-05')
    expect(change).not.toHaveBeenCalled()
    fireEvent.click(within(panel()).getByText('Apply'))
    expect(change).toHaveBeenCalledExactlyOnceWith({ startDate: '2026-10-05', endDate: '2026-10-22', preset: null })
  })

  it('closes only the calendar on the first Escape, then closes the containing range menu', () => {
    render(picker())
    open()
    openCalendar()
    escape()
    expect(calendar()).toBeNull()
    expect(start()).toHaveFocus()
    escape()
    expect(panel()).toBeNull()
    expect(trigger()).toHaveFocus()
    expect(change).not.toHaveBeenCalled()
  })

  it('keeps keyboard focus in the range popup and closes calendar, range, and parent dialog one Escape at a time', () => {
    const close = vi.fn()
    function Parent() {
      const [shown, setShown] = useState(true)
      return <Dialog open={shown} title="Usage filters" onClose={() => { close(); setShown(false) }}>{picker()}</Dialog>
    }
    render(<Parent />)
    open()
    expect(trigger()).toHaveAttribute('aria-controls', panel().id)
    expect(trigger()).toHaveAttribute('aria-expanded', 'true')
    expect(trigger()).toHaveAttribute('aria-haspopup', 'dialog')
    expect(panel()).toHaveAttribute('aria-label', 'Select date range')
    expect(panel()).toHaveAttribute('role', 'dialog')
    const first = panel().querySelector('button')
    expect(first).toHaveFocus()
    within(panel()).getByText('Apply').focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(first).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(within(panel()).getByText('Apply')).toHaveFocus()
    openCalendar()
    escape()
    expect(calendar()).toBeNull()
    expect(start()).toHaveFocus()
    expect(close).not.toHaveBeenCalled()
    escape()
    expect(panel()).toBeNull()
    expect(trigger()).toHaveFocus()
    expect(document.body).toHaveClass('modal-open')
    expect(change).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
    escape()
    expect(close).toHaveBeenCalledOnce()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('preserves the clicked outside control focus when dismissing the popup', () => {
    render(<>{picker()}<button>Other action</button></>)
    open()
    const other = screen.getByText('Other action')
    other.focus()
    fireEvent.click(other)
    expect(panel()).toBeNull()
    expect(other).toHaveFocus()
    expect(change).not.toHaveBeenCalled()
  })

  it('uses last 24 hours as the default recognized preset', () => {
    render(picker('2026-10-23', '2026-10-24'))
    expect(trigger()).toHaveTextContent('Last 24 Hours')
  })

  it('emits range updates with last24Hours preset when applied', () => {
    render(picker('2026-10-24', '2026-10-24'))
    open()
    fireEvent.click(within(panel()).getByText('Last 24 Hours'))
    expect(change).not.toHaveBeenCalled()
    fireEvent.click(within(panel()).getByText('Apply'))
    expect(change).toHaveBeenCalledExactlyOnceWith({ startDate: '2026-10-23', endDate: '2026-10-24', preset: 'last24Hours' })
  })

  it('keeps an overlapping preset label and active state when presets share the same calendar days', () => {
    // On the 2nd, This Month (1st..2nd) and Last 24 Hours share the same dates.
    vi.setSystemTime(new Date(2026, 9, 2, 12))
    render(picker('2026-10-01', '2026-10-02'))
    open()
    fireEvent.click(within(panel()).getByText('This Month'))
    expect(within(panel()).getByRole('button', { name: 'This Month' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(within(panel()).getByText('Apply'))
    expect(change).toHaveBeenLastCalledWith({ startDate: '2026-10-01', endDate: '2026-10-02', preset: 'thisMonth' })
    expect(trigger()).toHaveTextContent('This Month')
    // Reopening keeps This Month active instead of the first matching preset.
    open()
    expect(within(panel()).getByRole('button', { name: 'This Month' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(within(panel()).getByText('Last 24 Hours'))
    fireEvent.click(within(panel()).getByText('Apply'))
    expect(change).toHaveBeenLastCalledWith({ startDate: '2026-10-01', endDate: '2026-10-02', preset: 'last24Hours' })
    expect(trigger()).toHaveTextContent('Last 24 Hours')
  })

  it('translates the open calendar without committing the draft', async () => {
    render(picker())
    open()
    openCalendar()
    try {
      await act(() => setLocale('zh'))
      expect(within(calendar()).getByRole('button', { name: '上个月' })).toBeVisible()
      expect(within(calendar()).getByText('应用')).toBeVisible()
      expect(calendar()).toHaveTextContent('2026年10月')
      expect(calendar()).not.toHaveTextContent('Mon')
      expect(change).not.toHaveBeenCalled()
    } finally { await act(() => setLocale('en')) }
  })
  it('escapes a clipping container and stays inside the viewport when resized or scrolled near the bottom', async () => {
    vi.stubGlobal('innerWidth', 1280)
    vi.stubGlobal('innerHeight', 800)
    let anchor = new DOMRect(96, 100, 200, 40)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('date-picker-dropdown') ? new DOMRect(0, 0, 320, 260) : anchor
    })
    const clipped = document.createElement('div')
    clipped.className = 'modal-body workspace-scroll'
    clipped.style.overflow = 'hidden'
    clipped.style.height = '100px'
    document.body.append(clipped)
    const wrapper = render(picker(), { container: clipped })
    open()
    const panel = document.querySelector<HTMLElement>('.date-picker-dropdown')!
    expect(document.body.contains(panel)).toBe(true)
    expect(clipped.contains(panel)).toBe(false)
    expect(panel.closest('.modal-body, .workspace-scroll')).toBeNull()
    expect(panel.style.left).toBe('96px')
    expect(panel.style.top).toBe('148px')

    vi.stubGlobal('innerWidth', 390)
    act(() => { window.dispatchEvent(new Event('resize')) })
    // A 320px panel must start at x=58 and end at x=378, preserving 12px.
    expect(panel.style.left).toBe('58px')
    anchor = new DOMRect(300, 700, 200, 40)
    act(() => { clipped.dispatchEvent(new Event('scroll')) })
    // The menu opens above the trigger and ends at y=692, with an 8px gap.
    expect(panel.style.top).toBe('432px')
    expect(panel.style.maxHeight).toBe('680px')
    expect(change).not.toHaveBeenCalled()
    fireEvent.click(document.body)
    expect(document.querySelector('.date-picker-dropdown')).toBeNull()
    wrapper.unmount()
    clipped.remove()
  })

  it('constrains the scrollable panel to the visible viewport after keyboard resize and viewport panning', async () => {
    vi.stubGlobal('innerWidth', 390)
    vi.stubGlobal('innerHeight', 800)
    const viewport = Object.assign(new EventTarget(), { width: 390, height: 800, offsetLeft: 0, offsetTop: 0 })
    vi.stubGlobal('visualViewport', viewport)
    const removeListener = vi.spyOn(viewport, 'removeEventListener')
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('date-picker-dropdown') ? new DOMRect(0, 0, 320, 260) : new DOMRect(300, 200, 80, 40)
    })
    const wrapper = render(picker())
    open()

    // A keyboard leaves only y=100..400 visible: the panel must fit either
    // side and retain access to its content through its scroll container.
    Object.assign(viewport, { width: 300, height: 300, offsetLeft: 40, offsetTop: 100 })
    act(() => { viewport.dispatchEvent(new Event('resize')) })
    const panel = document.querySelector<HTMLElement>('.date-picker-dropdown')!
    expect(panel.style.left).toBe('52px')
    expect(panel.style.maxWidth).toBe('276px')
    expect(panel.style.top).toBe('248px')
    expect(panel.style.maxHeight).toBe('140px')
    expect(Number.parseFloat(panel.style.top) + Number.parseFloat(panel.style.maxHeight)).toBe(388)
    expect(!!panel.querySelector('.date-picker-apply')).toBe(true)

    Object.assign(viewport, { offsetTop: 180 })
    act(() => { viewport.dispatchEvent(new Event('scroll')) })
    expect(panel.style.top).toBe('248px')
    expect(panel.style.maxHeight).toBe('220px')
    expect(change).not.toHaveBeenCalled()
    wrapper.unmount()
    expect(removeListener).toHaveBeenCalledWith('resize', expect.any(Function))
    expect(removeListener).toHaveBeenCalledWith('scroll', expect.any(Function))
  })

})
