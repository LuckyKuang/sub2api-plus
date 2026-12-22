import { useAppStore } from '@/stores/app'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ActionMenu, Button, Checkbox, ErrorState, Input, LoadingSpinner, RadioGroup, Switch, Textarea, ToastProvider, useToast } from '..'

// Requirements cover success, failure, boundary, and side-effect cases:
// values change only through enabled controls, validation text is associated,
// busy controls cannot activate, indeterminate is exposed, and each toast owns
// only its timer and dismissal.
describe('shared controls', () => {
  it('emits input and textarea values and associates errors and hints', () => {
    const change = vi.fn()
    const view = render(<><Input label="Name" error="Required" value="" onChange={change} /><Textarea label="Notes" hint="Plain text" value="old" onChange={change} /></>)
    fireEvent.change(screen.getByLabelText(/Name/), { target: { value: 'A' } })
    expect(change).toHaveBeenLastCalledWith('A')
    expect(screen.getByLabelText(/Name/)).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText(/Name/)).toHaveAccessibleDescription('Required')
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'new' } })
    expect(change).toHaveBeenLastCalledWith('new')
    expect(screen.getByLabelText('Notes')).toHaveAccessibleDescription('Plain text')
    view.rerender(<Input label="Boundary" hint="Zero allowed" type="number" value={0} onChange={change} />)
    expect(screen.getByLabelText('Boundary')).toHaveValue(0)
  })

  it('renders numeric affixes and reserves input padding for them', () => {
    render(<Input label="Amount" value="1" prefix={0} suffix={0} onChange={() => undefined} />)
    expect(screen.getAllByText('0')).toHaveLength(2)
    expect(screen.getByLabelText('Amount')).toHaveClass('pl-11', 'pr-11')
    expect(screen.getByLabelText('Amount').className).not.toMatch(/(?:^|\s)0(?:\s|$)/)
  })

  it('announces indeterminate and prevents disabled or loading actions', async () => {
    const user = userEvent.setup(); const onChange = vi.fn(); const activate = vi.fn()
    render(<><Checkbox label="Rows" indeterminate onChange={onChange} /><Button loading onClick={activate}>Save</Button><Switch checked={false} disabled label="Muted" onChange={onChange} /></>)
    expect(screen.getByRole('checkbox', { name: 'Rows' })).toHaveProperty('indeterminate', true)
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await user.click(screen.getByRole('switch', { name: 'Muted' }))
    expect(activate).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('aria-busy', 'true')
  })

  it('exposes a single radio choice and only changes on an enabled selection', async () => {
    const user = userEvent.setup(); const change = vi.fn()
    render(<RadioGroup label="Mode" value="a" onChange={change} options={[{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }, { value: 'c', label: 'Gamma', disabled: true }]} />)
    expect(screen.getByRole('radio', { name: 'Alpha' })).toBeChecked()
    await user.click(screen.getByRole('radio', { name: 'Beta' }))
    expect(change).toHaveBeenCalledWith('b')
    await user.click(screen.getByRole('radio', { name: 'Gamma' }))
    expect(change).toHaveBeenCalledTimes(1)
  })

  it('opens one action menu, skips disabled items, and restores focus after selection', async () => {
    const user = userEvent.setup(); const select = vi.fn()
    render(<ActionMenu assistanceReadonly label="Operations" onSelect={select} items={[
      { key: 'view', label: 'View' }, { key: 'delete', label: 'Delete', tone: 'danger', mutates: true }, { key: 'retry', label: 'Retry', disabled: true },
    ]} />)
    const trigger = screen.getByRole('button', { name: 'Operations' })
    trigger.focus(); await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('menu')).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'View' })).toHaveFocus()
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeDisabled()
    await user.keyboard('{Enter}')
    expect(select).toHaveBeenCalledWith('view')
    expect(trigger).toHaveFocus()
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('keeps loading status readable and invokes only the requested retry', async () => {
    const user = userEvent.setup(); const retry = vi.fn()
    render(<><LoadingSpinner label="Loading accounts" /><ErrorState title="Load failed" message="Network unavailable" onRetry={retry} /></>)
    expect(screen.getByRole('status', { name: 'Loading accounts' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })
})

function ToastHarness() {
  const { showToast, dismissToast } = useToast()
  return <><button onClick={() => showToast('success', 'Saved', 0)}>Persistent</button><button onClick={() => showToast('info', 'Zero', 0)}>Zero</button><button onClick={() => showToast('warning', 'Negative', -1)}>Negative</button><button onClick={() => showToast('error', 'Failed', 1000, { title: 'Details' })}>Timed</button><button onClick={() => dismissToast('toast-1')}>Dismiss first</button></>
}

describe('toast provider', () => {
  it('keeps persistent notifications, expires only its own timer, and dismisses only the chosen card', async () => {
    vi.useFakeTimers()
    try {
      render(<ToastProvider><ToastHarness /></ToastProvider>)
      fireEvent.click(screen.getByRole('button', { name: 'Persistent' }))
      fireEvent.click(screen.getByRole('button', { name: 'Timed' }))
      expect(document.querySelectorAll('.toast-card')).toHaveLength(2)
      expect(screen.getByText('Details')).toBeInTheDocument()
      expect(document.querySelector('[data-toast-id="toast-2"] .toast-progress')).toHaveStyle({ animationDuration: '1000ms' })
      act(() => { vi.advanceTimersByTime(999) })
      expect(document.querySelectorAll('.toast-card')).toHaveLength(2)
      act(() => { vi.advanceTimersByTime(1) })
      expect(document.querySelectorAll('.toast-card')).toHaveLength(1)
      expect(screen.getByText('Saved')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
      expect(document.querySelectorAll('.toast-card')).toHaveLength(0)
    } finally { vi.useRealTimers() }
  })

  it('does not create a timer for zero or negative duration', () => {
    vi.useFakeTimers()
    try {
      render(<ToastProvider><ToastHarness /></ToastProvider>)
      fireEvent.click(screen.getByRole('button', { name: 'Persistent' }))
      fireEvent.click(screen.getByRole('button', { name: 'Zero' }))
      fireEvent.click(screen.getByRole('button', { name: 'Negative' }))
      act(() => { vi.advanceTimersByTime(60000) })
      expect(within(document.querySelector('.toast-stack')!).getByText('Saved')).toBeInTheDocument()
      expect(within(document.querySelector('.toast-stack')!).getByText('Zero')).toBeInTheDocument()
      expect(within(document.querySelector('.toast-stack')!).getByText('Negative')).toBeInTheDocument()
    } finally { vi.useRealTimers() }
  })
})

// A store notification must appear once, even for failed mutations. Dismissing one
// must leave its sibling visible; unmount must release the pending timer.
it('renders notifications sent by pages through the global store', () => {
  vi.useFakeTimers()
  try {
    const view = render(<ToastProvider><span /></ToastProvider>)
    act(() => {
      useAppStore.getState().showToast('error', 'Save failed', 0)
      useAppStore.getState().showToast('success', 'Recovered', 2000)
    })
    expect(screen.getAllByText('Save failed')).toHaveLength(1)
    fireEvent.click(screen.getAllByRole('button')[0])
    expect(screen.queryByText('Save failed')).toBeNull()
    expect(screen.getByText('Recovered')).toBeVisible()
    view.unmount()
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})
