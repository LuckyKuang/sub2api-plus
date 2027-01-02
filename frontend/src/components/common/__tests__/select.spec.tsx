import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CheckboxDropdown, DateTimePicker, SearchableSelect, type SelectValue } from '..'

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear() })

function viewport(width = 1024, height = 800) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height })
}

// Success: select/search/apply. Failure: disabled and empty choices. Boundary:
// disabled/group options and min/max dates. Side effects: cancel/browse emits
// nothing, remote searches debounce, and multi-selection stays open.
describe('select controls', () => {
  it('searches, skips unavailable options, selects with the keyboard, clears, and restores focus', async () => {
    const user = userEvent.setup(); const change = vi.fn()
    function Harness() { const [value, setValue] = useState<SelectValue>('a'); return <SearchableSelect value={value} onChange={(next, option) => { change(next, option); setValue(next) }} clearable ariaLabel="Account" searchable options={[
      { value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta', disabled: true }, { value: 'group', label: 'Group', kind: 'group' }, { value: 'c', label: 'Gamma' },
    ]} /> }
    render(<Harness />)
    const trigger = screen.getByRole('combobox', { name: 'Account' })
    trigger.focus(); await user.keyboard('{ArrowDown}')
    const search = screen.getByRole('textbox', { name: 'Search' })
    expect(search).toHaveFocus()
    await user.keyboard('{ArrowDown}{Enter}')
    expect(change).toHaveBeenLastCalledWith('c', expect.objectContaining({ value: 'c' }))
    expect(trigger).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(change).toHaveBeenLastCalledWith(null, null)
  })

  it('keeps a disabled trigger closed and shows empty and loading states', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<SearchableSelect disabled ariaLabel="Empty" options={[]} />)
    await user.click(screen.getByRole('combobox', { name: 'Empty' }))
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    rerender(<SearchableSelect ariaLabel="Empty" options={[]} loading emptyText="No matches" searchable />)
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Empty' }), { key: 'ArrowDown' })
    expect(screen.getByRole('status')).toHaveTextContent('Loading…')
  })

  it('debounces remote search and cancels a pending search when the panel closes', async () => {
    vi.useFakeTimers()
    const search = vi.fn()
    render(<SearchableSelect remote ariaLabel="Remote" options={[]} onSearch={search} />)
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Remote' }), { key: 'ArrowDown' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: '  account  ' } })
    expect(search).not.toHaveBeenCalled()
    fireEvent.keyDown(document, { key: 'Escape' })
    vi.advanceTimersByTime(300)
    expect(search).not.toHaveBeenCalled()
  })

  it('keeps checkbox selections open, preserves rich metadata, and closes with Escape', async () => {
    const user = userEvent.setup(); const change = vi.fn()
    function Harness() { const [value, setValue] = useState<number[]>([2]); return <CheckboxDropdown label="Groups" value={value} searchable onChange={next => { change(next); setValue(next) }}
      renderSelected={options => <span>{options.map(option => `${option.label}:${option.value}`).join(',')}</span>}
      options={[{ value: 1, label: 'One' }, { value: 2, label: 'Two' }, { value: 3, label: 'Three' }]} /> }
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: /Two:2/ }))
    const search = screen.getByRole('searchbox', { name: 'Groups' })
    await user.type(search, 'One')
    await user.click(screen.getByRole('checkbox', { name: 'One' }))
    expect(change).toHaveBeenLastCalledWith([2, 1])
    expect(screen.getByRole('dialog', { name: 'Groups' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /One:1/ })).toHaveFocus()
  })
  it('emits successful remote searches without filtering supplied options and filters locally otherwise', async () => {
    vi.useFakeTimers()
    const search = vi.fn()
    const options = [{ value: 'alpha', label: 'Alpha account' }, { value: 'beta', label: 'Beta account' }]
    const view = render(<SearchableSelect remote ariaLabel="Remote" options={options} onSearch={search} />)
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Remote' }), { key: 'ArrowDown' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: '  zzz  ' } })
    expect(search).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(299) })
    expect(search).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(1) })
    expect(search).toHaveBeenCalledExactlyOnceWith('zzz')
    expect(screen.getAllByRole('option').map(option => option.textContent)).toEqual(['Alpha account', 'Beta account'])
    view.unmount()
    search.mockClear()
    render(<SearchableSelect searchable ariaLabel="Local" options={options} onSearch={search} />)
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Local' }), { key: 'ArrowDown' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: 'alpha' } })
    act(() => { vi.advanceTimersByTime(300) })
    expect(search).not.toHaveBeenCalled()
    expect(screen.getAllByRole('option').map(option => option.textContent)).toEqual(['Alpha account'])
  })

  it.each(['Enter', 'Escape', 'ArrowDown', 'ArrowUp'])('leaves composing %s to the input method', key => {
    const change = vi.fn()
    render(<SearchableSelect searchable ariaLabel="IME" options={[{ value: 1, label: 'One' }]} onChange={change} />)
    const trigger = screen.getByRole('combobox', { name: 'IME' })
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    const search = screen.getByRole('textbox', { name: 'Search' })
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    Object.defineProperty(event, 'isComposing', { value: true })
    fireEvent(search, event)
    expect(event.defaultPrevented).toBe(false)
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    expect(change).not.toHaveBeenCalled()
  })

  it('supports custom value and label keys, rich content, automatic search, and trigger attributes', async () => {
    const user = userEvent.setup(); const change = vi.fn()
    const options = Array.from({ length: 6 }, (_, id) => ({ id, name: `Option ${id}`, detail: `Detail ${id}` }))
    const { rerender } = render(<SelectValueHarness />)
    function SelectValueHarness() {
      const [value, setValue] = useState<SelectValue>(2)
      return <SearchableSelect value={value} valueKey="id" labelKey="name" ariaLabel="Custom" className="layout-wrapper" triggerClass="compact-trigger" ariaDescribedby="hint" error title="Choose"
        options={options} onChange={(next, option) => { change(next, option); setValue(next) }}
        renderSelected={option => <strong>Selected {option?.name}</strong>} renderOption={(option, selected) => <span>{option.name} {selected ? 'checked' : option.detail}</span>} />
    }
    rerender(<SelectValueHarness />)
    const trigger = screen.getByRole('combobox', { name: 'Custom' })
    expect(trigger).toHaveClass('compact-trigger')
    expect(trigger).toHaveAttribute('aria-invalid', 'true')
    expect(trigger).toHaveAttribute('aria-describedby', 'hint')
    expect(trigger).toHaveAttribute('title', 'Choose')
    expect(trigger.parentElement).toHaveClass('layout-wrapper')
    expect(within(trigger).getByText('Selected Option 2')).toBeInTheDocument()
    await user.click(trigger)
    expect(screen.getByRole('textbox', { name: 'Search' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: /Option 2 checked/ })).toBeInTheDocument()
    await user.click(screen.getByRole('option', { name: /Option 3 Detail 3/ }))
    expect(change).toHaveBeenCalledExactlyOnceWith(3, expect.objectContaining({ id: 3, name: 'Option 3' }))
  })

  it('keeps typed false and zero values and disables the trigger accessibly', async () => {
    const user = userEvent.setup()
    const view = render(<SearchableSelect value={false} ariaLabel="Typed" options={[{ value: false, label: 'False value' }, { value: 0, label: 'Zero value' }]} />)
    expect(screen.getByRole('combobox', { name: 'Typed' })).toHaveTextContent('False value')
    view.rerender(<SearchableSelect value={0} ariaLabel="Typed" options={[{ value: false, label: 'False value' }, { value: 0, label: 'Zero value' }]} />)
    expect(screen.getByRole('combobox', { name: 'Typed' })).toHaveTextContent('Zero value')
    view.rerender(<SearchableSelect disabled ariaLabel="Typed" options={[]} />)
    const trigger = screen.getByRole('combobox', { name: 'Typed' })
    expect(trigger).toHaveAttribute('aria-disabled', 'true')
    expect(trigger).toHaveAttribute('tabindex', '-1')
    await user.click(trigger)
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('closes a select disabled while open and reopens it after becoming enabled', async () => {
    const user = userEvent.setup()
    const view = render(<SearchableSelect searchable ariaLabel="Mutable" options={[{ value: 1, label: 'One' }]} />)
    await user.click(screen.getByRole('combobox', { name: 'Mutable' }))
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    view.rerender(<SearchableSelect disabled searchable ariaLabel="Mutable" options={[{ value: 1, label: 'One' }]} />)
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    view.rerender(<SearchableSelect searchable ariaLabel="Mutable" options={[{ value: 1, label: 'One' }]} />)
    await user.click(screen.getByRole('combobox', { name: 'Mutable' }))
    expect(screen.getByRole('listbox')).toBeInTheDocument()
  })
})

// Viewport contract: 176px preferred width, 480px cap, 8px gutters, and the
// larger vertical side. Repositioning must follow resize, scroll and visualViewport.
describe('select viewport constraints', () => {
  function anchor(left: number, top: number, width: number) {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('select-dropdown-portal')) return new DOMRect(0, 0, 176, 320)
      return new DOMRect(left, top, width, 40)
    })
  }
  const options = [{ value: 'long', label: 'very-long-unbroken-option-value-that-must-not-overflow' }]
  const open = () => {
    render(<SearchableSelect ariaLabel="Bounds" options={options} />)
    fireEvent.click(screen.getByRole('combobox', { name: 'Bounds' }))
    return screen.getByRole('listbox')
  }

  it.each([480, 481, 640])('caps a %ipx trigger menu at 480px', width => {
    viewport(1200); anchor(20, 20, width)
    const panel = open()
    expect(panel.style.minWidth).toBe('480px')
    expect(panel.style.maxWidth).toBe('480px')
    expect(panel.style.left).toBe('20px')
  })

  it('preserves the existing 176px minimum width when space is available', () => {
    viewport(1024); anchor(20, 20, 80)
    const panel = open()
    expect(panel.style.left).toBe('20px')
    expect(panel.style.minWidth).toBe('176px')
    expect(panel.style.maxWidth).toBe('480px')
  })

  it('selects and reopens when the wall clock moves backwards between interactions', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_760_000_000_000)
    const change = vi.fn()
    const options = [
      { value: '', label: 'Empty' }, { value: 2, label: 'Numeric two' },
      { value: 1, label: 'Numeric one' }, { value: '1', label: 'Text one' },
    ]
    function Harness() {
      const [value, setValue] = useState<SelectValue>('')
      return <SearchableSelect value={value} searchable={false} ariaLabel="Clock" options={options} onChange={(next, option) => { change(next, option); setValue(next) }} />
    }
    render(<Harness />)
    const trigger = screen.getByRole('combobox', { name: 'Clock' })
    fireEvent.click(trigger)
    now.mockReturnValue(1_759_999_999_995)
    fireEvent.click(screen.getByRole('option', { name: 'Numeric one' }))
    expect(change).toHaveBeenLastCalledWith(1, expect.objectContaining({ value: 1 }))
    expect(trigger).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('option', { name: 'Text one' }))
    expect(change).toHaveBeenLastCalledWith('1', expect.objectContaining({ value: '1' }))
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })

  it('preserves the 176px floor, left/right edge clamping, and offscreen containment', () => {
    viewport(320); anchor(220, 20, 80)
    const panel = open()
    expect(panel.style.left).toBe('136px')
    expect(panel.style.minWidth).toBe('176px')
    expect(panel.style.maxWidth).toBe('176px')
  })

  it('clamps an offscreen left trigger to safe padding', () => {
    viewport(320); anchor(-20, 20, 80)
    const panel = open()
    expect(panel.style.left).toBe('8px')
    expect(panel.style.minWidth).toBe('176px')
  })

  it('clamps an offscreen right trigger inside the viewport', () => {
    viewport(320); anchor(400, 20, 80)
    const panel = open()
    expect(panel.style.left).toBe('136px')
    expect(panel.style.minWidth).toBe('176px')
  })

  it.each([true, false])('contains eleven options and reaches the last by keyboard (searchable=%s)', searchable => {
    viewport(1024, 480); anchor(200, 131, 144)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('select-dropdown-portal')) return Math.min(359, Number.parseFloat(this.style.maxHeight) || Infinity)
      return this.getAttribute('role') === 'option' ? 28 : 40
    })
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    render(<SearchableSelect searchable={searchable} value={0} ariaLabel="Long" options={Array.from({ length: 11 }, (_, value) => ({ value, label: `Status ${value}` }))} />)
    fireEvent.click(screen.getByRole('combobox', { name: 'Long' }))
    const panel = screen.getByRole('listbox')
    expect(Number.parseFloat(panel.style.top) + Number(panel.offsetHeight)).toBeLessThanOrEqual(472)
    expect(screen.getAllByRole('option')).toHaveLength(11)
    expect(!!screen.queryByRole('textbox', { name: 'Search' })).toBe(searchable)
    fireEvent.keyDown(searchable ? screen.getByRole('textbox', { name: 'Search' }) : screen.getByRole('combobox', { name: 'Long' }), { key: 'ArrowUp' })
    const last = screen.getAllByRole('option').at(-1)!
    expect(last).toHaveClass('select-option-focused')
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' })
    fireEvent.keyDown(searchable ? screen.getByRole('textbox', { name: 'Search' }) : screen.getByRole('combobox', { name: 'Long' }), { key: 'Enter' })
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Long' })).toHaveFocus()
  })

  it('uses the larger side after shrinking and recomputes on resize and trigger scroll', () => {
    viewport(1024, 700); anchor(200, 131, 144)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('select-dropdown-portal')) return Math.min(359, Number.parseFloat(this.style.maxHeight) || Infinity)
      return 40
    })
    render(<SearchableSelect searchable ariaLabel="Move" options={options} />)
    fireEvent.click(screen.getByRole('combobox', { name: 'Move' }))
    const panel = screen.getByRole('listbox')
    expect(panel.style.top).toBe('175px')
    viewport(1024, 480); fireEvent(window, new Event('resize'))
    expect(panel.style.maxHeight).toBe('297px')
    expect(Number.parseFloat(panel.style.top) + Number(panel.offsetHeight)).toBeLessThanOrEqual(472)
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('select-dropdown-portal') ? new DOMRect(0, 0, 176, 320) : new DOMRect(200, 340, 144, 40)
    })
    fireEvent(window, new Event('scroll'))
    expect(Number.parseFloat(panel.style.top)).toBeLessThanOrEqual(328)
    expect(Number.parseFloat(panel.style.top) + Number(panel.offsetHeight)).toBeLessThanOrEqual(472)
  })

  it('follows visual viewport keyboard resizing and panning without emitting a selection', () => {
    viewport(1024, 800)
    const visible = Object.assign(new EventTarget(), { offsetLeft: 0, offsetTop: 0, width: 1024, height: 800 })
    vi.stubGlobal('visualViewport', visible)
    anchor(200, 131, 144)
    const change = vi.fn()
    render(<SearchableSelect searchable ariaLabel="Visual" options={options} onChange={change} />)
    fireEvent.click(screen.getByRole('combobox', { name: 'Visual' }))
    const panel = screen.getByRole('listbox')
    Object.assign(visible, { width: 390, height: 300 }); act(() => { visible.dispatchEvent(new Event('resize')) })
    expect(panel.style.left).toBe('200px')
    expect(panel.style.maxWidth).toBe('182px')
    Object.assign(visible, { offsetLeft: 140, offsetTop: 100, width: 250 }); act(() => { visible.dispatchEvent(new Event('scroll')) })
    expect(Number.parseFloat(panel.style.left)).toBeGreaterThanOrEqual(148)
    expect(Number.parseFloat(panel.style.left) + Number.parseFloat(panel.style.maxWidth)).toBeLessThanOrEqual(382)
    expect(Number.parseFloat(panel.style.top) + Number(panel.offsetHeight)).toBeLessThanOrEqual(392)
    Object.assign(visible, { offsetLeft: 230, offsetTop: 160, width: 160, height: 260 }); act(() => { visible.dispatchEvent(new Event('scroll')) })
    expect(panel.style.left).toBe('238px')
    expect(panel.style.minWidth).toBe('144px')
    expect(panel.style.maxWidth).toBe('144px')
    expect(Number.parseFloat(panel.style.top) + Number(panel.offsetHeight)).toBeLessThanOrEqual(412)
    expect(screen.getByRole('textbox', { name: 'Search' })).toHaveFocus()
    expect(change).not.toHaveBeenCalled()
  })

  it('removes viewport listeners on close and unmount', () => {
    const visible = Object.assign(new EventTarget(), { offsetLeft: 0, offsetTop: 0, width: 390, height: 800 })
    vi.stubGlobal('visualViewport', visible)
    const add = vi.spyOn(visible, 'addEventListener'); const remove = vi.spyOn(visible, 'removeEventListener')
    anchor(200, 131, 144)
    const view = render(<SearchableSelect searchable ariaLabel="Lifetime" options={options} />)
    const trigger = screen.getByRole('combobox', { name: 'Lifetime' })
    fireEvent.click(trigger)
    const listeners = add.mock.calls.filter(([type]) => type === 'resize' || type === 'scroll')
    expect(listeners.map(([type]) => type).sort()).toEqual(['resize', 'scroll'])
    fireEvent.click(trigger)
    for (const [type, listener] of listeners) expect(remove).toHaveBeenCalledWith(type, listener)
    const read = vi.mocked(HTMLElement.prototype.getBoundingClientRect); read.mockClear()
    visible.dispatchEvent(new Event('resize')); visible.dispatchEvent(new Event('scroll'))
    expect(read).not.toHaveBeenCalled()
    add.mockClear()
    fireEvent.click(trigger)
    listeners.splice(0, listeners.length, ...add.mock.calls.filter(([type]) => type === 'resize' || type === 'scroll'))
    remove.mockClear(); view.unmount()
    for (const [type, listener] of listeners) expect(remove).toHaveBeenCalledWith(type, listener)
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })
})

describe('checkbox dropdown keyboard interaction', () => {
  const options = [{ value: 1, label: 'One' }, { value: 2, label: 'Two' }, { value: 3, label: 'Three' }]
  it('starts at the first result, preserves IME navigation, and prevents search Enter submission', async () => {
    const user = userEvent.setup(); const submit = vi.fn()
    render(<form onSubmit={submit}><CheckboxDropdown label="Groups" value={[]} options={options} searchable /></form>)
    const trigger = screen.getByRole('button', { name: 'Groups' })
    trigger.focus(); await user.keyboard('{ArrowDown}')
    const search = screen.getByRole('searchbox', { name: 'Groups' })
    expect(search).toHaveFocus()
    await user.type(search, 'Tw')
    const composing = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })
    Object.defineProperty(composing, 'isComposing', { value: true })
    fireEvent(search, composing)
    expect(composing.defaultPrevented).toBe(false)
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(submit).not.toHaveBeenCalled()
    expect(screen.getByRole('checkbox', { name: 'Two' })).toBeInTheDocument()
  })

  it('opens from either arrow and closes at both panel tab boundaries', async () => {
    const user = userEvent.setup()
    render(<><button>Before</button><CheckboxDropdown label="Groups" value={[]} options={options} /><button>After</button></>)
    const trigger = screen.getByRole('button', { name: 'Groups' })
    trigger.focus(); await user.keyboard('{ArrowUp}')
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Three' })).toHaveFocus())
    await user.keyboard('{Tab}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'One' })).toHaveFocus())
    await user.keyboard('{Shift>}{Tab}{/Shift}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('never exposes disabled choices and closes when disabled while open', async () => {
    const user = userEvent.setup()
    const view = render(<CheckboxDropdown disabled label="Groups" value={[]} options={options} />)
    await user.click(screen.getByRole('button', { name: 'Groups' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    view.rerender(<CheckboxDropdown label="Groups" value={[]} options={options} />)
    await user.click(screen.getByRole('button', { name: 'Groups' }))
    expect(screen.getAllByRole('checkbox')).toHaveLength(3)
    view.rerender(<CheckboxDropdown disabled label="Groups" value={[]} options={options} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
describe('date time picker', () => {
  it('does not commit browsing or cancellation and applies a local date only on Apply', async () => {
    const user = userEvent.setup(); const change = vi.fn()
    function Harness() { const [value, setValue] = useState('2026-06-10T09:30'); return <DateTimePicker value={value} onChange={next => { change(next); setValue(next) }} min="2026-06-01" max="2026-06-30" /> }
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: 'Select date and time' }))
    await user.click(screen.getByRole('gridcell', { name: /June 12, 2026/ }))
    expect(change).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(change).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Select date and time' }))
    await user.click(screen.getByRole('gridcell', { name: /June 12, 2026/ }))
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    expect(change).toHaveBeenCalledWith('2026-06-12T09:30')
  })

  it('enforces min/max boundaries and clears only through an explicit action', async () => {
    const user = userEvent.setup(); const change = vi.fn()
    render(<DateTimePicker value="2026-06-10" onChange={change} type="date" min="2026-06-05" max="2026-06-15" />)
    await user.click(screen.getByRole('button', { name: 'Select date' }))
    expect(screen.getByRole('gridcell', { name: /June 4, 2026/ })).toBeDisabled()
    expect(screen.getByRole('gridcell', { name: /June 16, 2026/ })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(change).toHaveBeenCalledWith('')
  })

  it('keeps seconds and rejects an out-of-range draft without emitting', async () => {
    const user = userEvent.setup(); const change = vi.fn()
    render(<DateTimePicker value="2026-06-10T09:30:45" onChange={change} type="time" step={1} />)
    await user.click(screen.getByRole('button', { name: 'Select time' }))
    const seconds = screen.getByRole('spinbutton', { name: 'Seconds' })
    fireEvent.change(seconds, { target: { value: '99' } })
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('out of range')
    fireEvent.change(seconds, { target: { value: '46' } })
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    expect(change).toHaveBeenCalledWith('09:30:46')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('navigates dates and months by keyboard without committing a draft', async () => {
    const change = vi.fn()
    render(<DateTimePicker type="date" value="2026-10-31" onChange={change} />)
    fireEvent.click(screen.getByRole('button', { name: 'Select date' }))
    const selected = screen.getByRole('gridcell', { name: /October 31, 2026/ })
    selected.focus(); fireEvent.keyDown(selected, { key: 'ArrowRight' })
    await waitFor(() => expect(screen.getByRole('gridcell', { name: /November 1, 2026/ })).toHaveFocus())
    fireEvent.keyDown(document.activeElement!, { key: 'Home' })
    await waitFor(() => expect(screen.getByRole('gridcell', { name: /October 26, 2026/ })).toHaveFocus())
    fireEvent.keyDown(document.activeElement!, { key: 'PageDown' })
    await waitFor(() => expect(screen.getByRole('gridcell', { name: /November 26, 2026/ })).toHaveFocus())
    expect(change).not.toHaveBeenCalled()
  })

  it('clamps PageUp and PageDown to the last day of the target month', async () => {
    const change = vi.fn()
    const view = render(<DateTimePicker type="date" value="2026-10-31" onChange={change} />)
    fireEvent.click(screen.getByRole('button', { name: 'Select date' }))
    fireEvent.keyDown(screen.getByRole('gridcell', { name: /October 31, 2026/ }), { key: 'PageDown' })
    await waitFor(() => expect(screen.getByRole('gridcell', { name: /November 30, 2026/ })).toHaveFocus())
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    view.rerender(<DateTimePicker type="date" value="2026-03-31" onChange={change} />)
    fireEvent.click(screen.getByRole('button', { name: 'Select date' }))
    fireEvent.keyDown(screen.getByRole('gridcell', { name: /March 31, 2026/ }), { key: 'PageUp' })
    await waitFor(() => expect(screen.getByRole('gridcell', { name: /February 28, 2026/ })).toHaveFocus())
    expect(change).not.toHaveBeenCalled()
  })

  it('preserves fractional seconds on an unchanged draft and supports second increments', async () => {
    const user = userEvent.setup(); const change = vi.fn()
    const view = render(<DateTimePicker type="time" value="09:15:30.125" step="any" onChange={change} />)
    fireEvent.click(screen.getByRole('button', { name: 'Select time' }))
    expect(screen.getByRole('spinbutton', { name: 'Seconds' })).toHaveValue(30.125)
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Minutes' }), { target: { value: '16' } })
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    expect(change).toHaveBeenCalledWith('09:16:30.125')
    view.rerender(<DateTimePicker type="time" value="09:15:30" step={15} onChange={change} />)
    fireEvent.click(screen.getByRole('button', { name: 'Select time' }))
    const secondsButtons = screen.getByRole('spinbutton', { name: 'Seconds' }).closest('.date-time-clock-part')!.querySelectorAll('button')
    await user.click(secondsButtons[1]!)
    expect(screen.getByRole('spinbutton', { name: 'Seconds' })).toHaveValue(45)
  })

  it('accepts fractional seconds below 60 and preserves step=any', async () => {
    const user = userEvent.setup(); const change = vi.fn()
    render(<DateTimePicker type="time" value="09:15:59.5" step="any" onChange={change} />)
    fireEvent.click(screen.getByRole('button', { name: 'Select time' }))
    const seconds = screen.getByRole('spinbutton', { name: 'Seconds' })
    expect(seconds).toHaveAttribute('step', 'any')
    expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled()
    fireEvent.change(seconds, { target: { value: '60' } })
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled()
    fireEvent.change(seconds, { target: { value: '0.5' } })
    expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    expect(change).toHaveBeenCalledWith('09:15:00.5')
  })

  it('wraps fractional second steps without changing precision or emitting', async () => {
    const user = userEvent.setup(); const change = vi.fn()
    render(<DateTimePicker type="time" value="09:15:59.9" step={0.1} onChange={change} />)
    fireEvent.click(screen.getByRole('button', { name: 'Select time' }))
    const secondsButtons = screen.getByRole('spinbutton', { name: 'Seconds' }).closest('.date-time-clock-part')!.querySelectorAll('button')
    await user.click(secondsButtons[1]!)
    expect(screen.getByRole('spinbutton', { name: 'Seconds' })).toHaveValue(0)
    await user.click(secondsButtons[0]!)
    expect(screen.getByRole('spinbutton', { name: 'Seconds' })).toHaveValue(59.9)
    expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled()
    expect(change).not.toHaveBeenCalled()
  })

  it('keeps fractional min/max inclusive and enforces step alignment', async () => {
    const user = userEvent.setup(); const change = vi.fn()
    render(<DateTimePicker type="time" value="09:15:59.5" min="09:15:59.1" max="09:15:59.9" step={0.1} onChange={change} />)
    fireEvent.click(screen.getByRole('button', { name: 'Select time' }))
    const seconds = screen.getByRole('spinbutton', { name: 'Seconds' })
    const apply = screen.getByRole('button', { name: 'Apply' })
    expect(apply).toBeEnabled()
    for (const invalid of ['59.15', '59.95', '59.0']) {
      fireEvent.change(seconds, { target: { value: invalid } })
      expect(apply).toBeDisabled()
    }
    for (const valid of ['59.1', '59.9']) {
      fireEvent.change(seconds, { target: { value: valid } })
      expect(apply).toBeEnabled()
    }
    await user.click(apply)
    expect(change).toHaveBeenCalledWith('09:15:59.9')
  })

  it('clears to empty and rejects disabled, readonly, and direct DOM guard interactions', async () => {
    const user = userEvent.setup(); const change = vi.fn()
    const view = render(<DateTimePicker value="2026-10-24T08:15" onChange={change} />)
    fireEvent.click(screen.getByRole('button', { name: 'Select date and time' }))
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(change).toHaveBeenCalledExactlyOnceWith('')
    view.rerender(<DateTimePicker disabled value="2026-10-24T08:15" onChange={change} />)
    await user.click(screen.getByRole('button', { name: 'Select date and time' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.querySelector<HTMLInputElement>('.date-time-value-proxy')).toBeDisabled()
    view.rerender(<DateTimePicker readonly value="2026-10-24T08:15" onChange={change} />)
    await user.click(screen.getByRole('button', { name: 'Select date and time' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.querySelector<HTMLInputElement>('.date-time-value-proxy')).toHaveAttribute('readonly')
    view.rerender(<DateTimePicker value="2026-10-24T08:15" onChange={change} />)
    fireEvent.click(screen.getByRole('button', { name: 'Select date and time' }))
    document.querySelector<HTMLInputElement>('.date-time-value-proxy')!.readOnly = true
    screen.getByRole('button', { name: 'Select date and time' }).disabled = true
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    expect(change).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('opens for native required invalidity and submits the applied date through FormData', async () => {
    function Harness() {
      const [value, setValue] = useState('')
      return <form><DateTimePicker type="date" name="expires" required value={value} onChange={setValue} /><button type="submit">Submit</button></form>
    }
    render(<Harness />)
    const native = document.querySelector<HTMLInputElement>('.date-time-value-proxy')!
    const invalid = new Event('invalid', { bubbles: true, cancelable: true })
    fireEvent(native, invalid)
    expect(invalid.defaultPrevented).toBe(true)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(native.validity.valueMissing).toBe(true)
    const selected = document.querySelector<HTMLButtonElement>('[role="gridcell"][aria-selected="true"]')!
    fireEvent.click(selected)
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(native.validity.valid).toBe(true)
    expect(new FormData(native.closest('form')!).get('expires')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('routes wrapping-label activation to the custom card and suppresses the native popup', async () => {
    render(<label>Expiration<DateTimePicker type="date" value="2026-10-24" /></label>)
    const native = document.querySelector<HTMLInputElement>('.date-time-value-proxy')!
    const prevented: boolean[] = []
    document.addEventListener('click', event => { if (event.target === native) prevented.push(event.defaultPrevented) })
    act(() => { screen.getByText('Expiration').closest('label')!.click() })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.click(native)
    expect(prevented).toContain(true)
    expect(native).not.toHaveFocus()
  })

  it('keeps the portal in a narrow viewport and repositions after scroll', () => {
    viewport(390, 844)
    let left = 280
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('date-time-panel') ? new DOMRect(0, 0, 352, 440) : new DOMRect(left, 600, 98, 42)
    })
    const change = vi.fn()
    render(<DateTimePicker value="2026-10-24T08:15" onChange={change} />)
    fireEvent.click(screen.getByRole('button', { name: 'Select date and time' }))
    const panel = screen.getByRole('dialog')
    expect(panel.style.left).toBe('26px')
    expect(panel.style.top).toBe('152px')
    left = 12; fireEvent(window, new Event('scroll'))
    expect(panel.style.left).toBe('12px')
    expect(change).not.toHaveBeenCalled()
  })
})
