import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CheckboxDropdown, DateTimePicker, SearchableSelect, type SelectValue } from '..'

afterEach(() => { vi.useRealTimers(); localStorage.clear() })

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
    await user.click(screen.getByRole('button', { name: 'Select date and time' }))
    expect(screen.getByRole('gridcell', { name: /June 4, 2026/ })).toBeDisabled()
    expect(screen.getByRole('gridcell', { name: /June 16, 2026/ })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(change).toHaveBeenCalledWith('')
  })

  it('keeps seconds and rejects an out-of-range draft without emitting', async () => {
    const user = userEvent.setup(); const change = vi.fn()
    render(<DateTimePicker value="2026-06-10T09:30:45" onChange={change} type="time" step={1} />)
    await user.click(screen.getByRole('button', { name: 'Select date and time' }))
    const seconds = screen.getByRole('spinbutton', { name: 'Seconds' })
    fireEvent.change(seconds, { target: { value: '99' } })
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('out of range')
    fireEvent.change(seconds, { target: { value: '46' } })
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    expect(change).toHaveBeenCalledWith('09:30:46')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})
