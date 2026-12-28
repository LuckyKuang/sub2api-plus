import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { createRef } from 'react'
import { Dialog, Drawer, Dropdown, FocusStack, Popover, Tooltip, ConfirmDialog } from '..'

// Requirements: default/focus/disabled/loading/empty/error/overflow states;
// nested overlays close only the top layer, loop Tab, restore the opener, lock
// scrolling, and expose descriptions without interpreting tooltip HTML.
describe('overlay focus and layering', () => {
  it('traps Tab in the dialog, handles Escape once, restores focus and unlocks scrolling', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const view = (open: boolean) => <><button>Opener</button><Dialog open={open} onClose={onClose} title="Settings" footer={<button>Save</button>}><input aria-label="Name" /></Dialog></>
    const result = render(view(false))
    const opener = screen.getByRole('button', { name: 'Opener' })
    opener.focus()
    result.rerender(view(true))
    await waitFor(() => expect(document.body.classList.contains('modal-open')).toBe(true))
    const close = screen.getByRole('button', { name: 'Close modal' })
    close.focus()
    await user.keyboard('{Shift>}{Tab}{/Shift}')
    expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
    result.rerender(<><button>Opener</button><Dialog open={false} onClose={onClose} title="Settings" /></>)
    await waitFor(() => expect(opener).toHaveFocus())
    expect(document.body.classList.contains('modal-open')).toBe(false)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('only the top overlay consumes Escape and a child that disallows Escape shields its parent', async () => {
    const parentClose = vi.fn(); const childClose = vi.fn()
    const view = (childOpen: boolean, childEscape = true) => <><Dialog open onClose={parentClose} title="Parent"><p>Parent body</p></Dialog><Drawer open={childOpen} onClose={childClose} title="Child" closeOnEscape={childEscape}><button>Child action</button></Drawer></>
    const result = render(view(true))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(childClose).toHaveBeenCalledTimes(1)
    expect(parentClose).not.toHaveBeenCalled()
    result.rerender(view(true, false))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(childClose).toHaveBeenCalledTimes(1)
    expect(parentClose).not.toHaveBeenCalled()
    result.rerender(view(false))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(parentClose).toHaveBeenCalledTimes(1)
  })

  it('does not let background activation or a disabled confirm produce side effects', async () => {
    const user = userEvent.setup(); const onConfirm = vi.fn(); const onClose = vi.fn()
    render(<ConfirmDialog open onClose={onClose} onConfirm={onConfirm} title="Delete" message="Cannot be undone" loading />)
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Confirm' }))
    await user.keyboard('{Escape}')
    expect(onConfirm).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('keeps focus and scrolling with the upper surface when a lower surface closes', () => {
    const view = (lower: boolean) => <><Dialog open={lower} onClose={() => undefined} title="Lower"><button>Lower action</button></Dialog><Dialog open onClose={() => undefined} title="Upper"><button>Upper action</button></Dialog></>
    const { rerender, unmount } = render(view(true))
    const upperAction = screen.getByRole('button', { name: 'Upper action' })
    upperAction.focus()
    rerender(view(false))
    expect(upperAction).toHaveFocus()
    expect(document.body.classList.contains('modal-open')).toBe(true)
    unmount()
    expect(document.body.classList.contains('modal-open')).toBe(false)
  })

  it('contains Tab in an empty panel by keeping focus on the panel itself', () => {
    render(<Dialog open onClose={() => undefined} title="Empty" showCloseButton={false} />)
    const panel = screen.getByRole('dialog', { name: 'Empty' })
    expect(panel).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(panel).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(panel).toHaveFocus()
  })

  it('does not lock scroll or steal focus when closed before the opening effect', () => {
    const opener = document.createElement('button')
    document.body.append(opener)
    opener.focus()
    const { unmount } = render(<Dialog open={false} onClose={() => undefined} title="Never opened" />)
    expect(opener).toHaveFocus()
    expect(document.body.classList.contains('modal-open')).toBe(false)
    unmount()
    opener.remove()
  })

  it('exposes tooltip text as text on focus and closes it before an enclosing dialog', async () => {
    const close = vi.fn()
    render(<Dialog open onClose={close} title="Parent"><Tooltip content="<b>Plain text</b>"><button>Help</button></Tooltip></Dialog>)
    screen.getByRole('button', { name: 'Help' }).focus()
    expect(await screen.findByRole('tooltip')).toHaveTextContent('<b>Plain text</b>')
    expect(screen.getByRole('tooltip').querySelector('b')).toBeNull()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('preserves tooltip child refs and focus handlers while exposing text', async () => {
    const ref = createRef<HTMLButtonElement>(); const focus = vi.fn()
    const { unmount } = render(<Tooltip content="Help text"><button ref={ref} onFocus={focus}>Help</button></Tooltip>)
    const trigger = screen.getByRole('button', { name: 'Help' })
    expect(ref.current).toBe(trigger)
    fireEvent.focus(trigger)
    expect(focus).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Help text')
    unmount()
    expect(ref.current).toBeNull()
  })

  it('keeps a non-modal focus stack available without a scroll lock', () => {
    const { unmount } = render(<FocusStack open onClose={() => undefined} lockScroll={false} makeInert={false} ariaLabel="Floating editor"><button>Editor action</button></FocusStack>)
    expect(screen.getByRole('dialog', { name: 'Floating editor' })).toBeInTheDocument()
    expect(document.body.classList.contains('modal-open')).toBe(false)
    unmount()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

// Requirements: uncontrolled disclosure owns its state; controlled disclosure
// only requests changes. Success, failure, boundary, and side-effect cases cover
// trigger/Escape/outside closing, focus restoration, and exactly one selection.
describe('popover and dropdown disclosure modes', () => {
  it('opens an uncontrolled popover, closes from its content, and restores trigger focus', async () => {
    const user = userEvent.setup()
    render(<Popover label="Filters" trigger={props => <button {...props}>Filters</button>}>
      {close => <><button>Apply filters</button><button onClick={close}>Close filters</button></>}
    </Popover>)
    const trigger = screen.getByRole('button', { name: 'Filters' })
    await user.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('dialog', { name: 'Filters' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Close filters' }))
    expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    await user.click(trigger)
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument()
  })

  it('keeps a controlled popover closed until its owner accepts the request', async () => {
    const user = userEvent.setup(); const change = vi.fn()
    const view = (open: boolean) => <Popover open={open} onOpenChange={change} label="Controlled" trigger={props => <button {...props}>Open</button>}><button>Panel action</button></Popover>
    const result = render(view(false))
    const trigger = screen.getByRole('button', { name: 'Open' })
    await user.click(trigger)
    expect(change).toHaveBeenLastCalledWith(true)
    expect(screen.queryByRole('dialog', { name: 'Controlled' })).not.toBeInTheDocument()
    result.rerender(view(true))
    expect(screen.getByRole('dialog', { name: 'Controlled' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(change).toHaveBeenLastCalledWith(false)
    expect(screen.getByRole('dialog', { name: 'Controlled' })).toBeInTheDocument()
    result.rerender(view(false))
    expect(screen.queryByRole('dialog', { name: 'Controlled' })).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('supports uncontrolled dropdown keyboard selection and controlled open notifications', async () => {
    const user = userEvent.setup(); const select = vi.fn(); const change = vi.fn()
    const items = [{ key: 'view', label: 'View' }, { key: 'delete', label: 'Delete', disabled: true }, { key: 'retry', label: 'Retry' }]
    const { rerender } = render(<Dropdown label="Operations" onSelect={select} items={items} trigger={props => <button {...props}>Actions</button>} />)
    const trigger = screen.getByRole('button', { name: 'Actions' })
    trigger.focus(); await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('menuitem', { name: 'View' })).toHaveFocus()
    await user.keyboard('{ArrowDown}{Enter}')
    expect(select).toHaveBeenCalledExactlyOnceWith('retry')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    rerender(<Dropdown open={false} onOpenChange={change} label="Operations" onSelect={select} items={items} trigger={props => <button {...props}>Actions</button>} />)
    await user.click(trigger)
    expect(change).toHaveBeenLastCalledWith(true)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })
})
