import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { update } from '@/api/admin/accounts'
import type { Account } from '@/types'
import { AccountPriorityCell } from '../AccountPriorityCell'

vi.mock('@/api/admin/accounts', () => ({ update: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const cell = (part: string) => screen.getByTestId('account-priority-' + part)
const row = (priority = 3) => ({ id: 7, priority } as Account)
const updated = vi.fn()
const failed = vi.fn()
function mount(priority = 3) {
  return render(<AccountPriorityCell account={row(priority)} onUpdated={updated} onError={failed} />)
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  vi.mocked(update).mockImplementation(async (_id, patch) => row(patch.priority))
})
afterEach(() => { vi.useRealTimers() })

// legacy priority contract: debounce clicks, clamp the range, save only the
// edited account's priority. Escape/no change never writes. Failure restores
// the original value. A pending click is flushed once on page change.
describe('AccountPriorityCell', () => {
  it('batches rapid +/- clicks into a single priority-only update', async () => {
    mount()
    fireEvent.click(cell('increment'))
    fireEvent.click(cell('increment'))
    fireEvent.click(cell('decrement'))
    expect(cell('value')).toHaveTextContent('4')
    await act(() => vi.advanceTimersByTimeAsync(449))
    expect(update).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(update).toHaveBeenCalledExactlyOnceWith(7, { priority: 4 })
    expect(updated).toHaveBeenCalledExactlyOnceWith({ id: 7, priority: 4 })
  })
  it('does not go below 1', async () => {
    mount(1)
    expect(cell('decrement')).toBeDisabled()
    expect(cell('decrement')).toHaveClass('opacity-0')
    expect(cell('decrement').className).not.toMatch(/disabled:opacity/)
    fireEvent.click(cell('decrement'))
    await act(() => vi.runAllTimersAsync())
    expect(update).not.toHaveBeenCalled()
  })
  it('saves a typed value on Enter and ignores unchanged input', async () => {
    const view = mount()
    fireEvent.click(cell('value'))
    fireEvent.change(cell('input'), { target: { value: '12' } })
    await act(async () => { fireEvent.keyDown(cell('input'), { key: 'Enter' }) })
    expect(update).toHaveBeenCalledExactlyOnceWith(7, { priority: 12 })
    view.rerender(<AccountPriorityCell account={row(12)} />)
    vi.mocked(update).mockClear()
    fireEvent.click(cell('value'))
    fireEvent.keyDown(cell('input'), { key: 'Enter' })
    await act(() => vi.runAllTimersAsync())
    expect(update).not.toHaveBeenCalled()
  })
  it('Escape cancels typing without saving', async () => {
    mount()
    fireEvent.click(cell('value'))
    fireEvent.change(cell('input'), { target: { value: '290' } })
    fireEvent.keyDown(cell('input'), { key: 'Escape' })
    await act(() => vi.runAllTimersAsync())
    expect(update).not.toHaveBeenCalled()
    expect(cell('value')).toHaveTextContent('3')
  })
  it('reverts and emits an error when the update fails', async () => {
    vi.mocked(update).mockRejectedValueOnce(new Error('Save failed'))
    mount()
    fireEvent.click(cell('decrement'))
    await act(() => vi.runAllTimersAsync())
    expect(cell('value')).toHaveTextContent('3')
    expect(failed).toHaveBeenCalledOnce()
    expect(updated).not.toHaveBeenCalled()
  })
  it('flushes a final bounded change once when navigating away', async () => {
    const view = mount(9998)
    fireEvent.click(cell('increment'))
    expect(cell('increment')).toBeDisabled()
    view.unmount()
    await act(() => vi.runAllTimersAsync())
    expect(update).toHaveBeenCalledExactlyOnceWith(7, { priority: 9999 })
  })
})
