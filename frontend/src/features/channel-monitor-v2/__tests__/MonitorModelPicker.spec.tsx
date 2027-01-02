import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import MonitorModelPicker from '../MonitorModelPicker'
import { renderUser } from '@/features/user/__tests__/helpers'

async function picker() {
  const anchor = document.createElement('button'); anchor.textContent = 'Add models'; document.body.append(anchor); anchor.focus()
  const onApply = vi.fn(); const onClose = vi.fn()
  const view = await renderUser(<MonitorModelPicker open anchor={anchor} title="Add models" candidates={[{ model: 'Alpha', source: 'observed' }, { model: 'alpha', source: 'preset' }, { model: 'existing', source: 'configured' }]} unavailable={['existing']} onApply={onApply} onClose={onClose} />)
  return { view, anchor, dialog: screen.getByTestId('model-picker'), onApply, onClose }
}

describe('single composite model picker', () => {
  it('repositions on resize and clamps a scrolled trigger to the viewport', async () => {
    let resize!: () => void
    const disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class { constructor(callback: () => void) { resize = callback } observe() {} disconnect = disconnect })
    vi.stubGlobal('innerWidth', 1024); vi.stubGlobal('innerHeight', 800)
    const { view, anchor, dialog } = await picker()
    let height = 240
    vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue({ top: 900, bottom: 920, left: 1100, right: 1120, width: 20, height: 20, x: 1100, y: 900, toJSON() {} })
    vi.spyOn(dialog, 'getBoundingClientRect').mockImplementation(() => ({ top: 0, bottom: height, left: 0, right: 440, width: 440, height, x: 0, y: 0, toJSON() {} }))
    act(resize)
    expect(dialog.style.left).toBe('568px'); expect(dialog.style.top).toBe('544px')
    height = 500; act(resize)
    expect(dialog.style.top).toBe('284px')
    view.unmount(); expect(disconnect).toHaveBeenCalled(); vi.unstubAllGlobals()
  })

  it('keeps search and checkboxes together, applies only on Apply and cancels local selection', async () => {
    const u = userEvent.setup()
    const { view, anchor, onApply, onClose } = await picker()
    expect(screen.getByRole('searchbox')).toBeInTheDocument()
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
    await u.type(screen.getByRole('searchbox'), 'Alpha')
    await u.click(screen.getAllByRole('checkbox')[0])
    expect(onApply).not.toHaveBeenCalled()
    await u.click(screen.getByTestId('picker-apply'))
    expect(onApply).toHaveBeenCalledWith(['Alpha'])
    expect(onClose).toHaveBeenCalledTimes(1)
    view.rerender(<MonitorModelPicker open={false} anchor={anchor} title="Add models" candidates={[]} unavailable={[]} />)
    view.rerender(<MonitorModelPicker open anchor={anchor} title="Add models" candidates={[{ model: 'Alpha', source: 'observed' }]} unavailable={[]} />)
    expect(screen.getByTestId('picker-apply')).toBeDisabled()
  })

  it('parses newlines and both comma forms, preserves case and skips existing IDs', async () => {
    const u = userEvent.setup()
    const { onApply } = await picker()
    await u.click(screen.getByRole('button', { name: /Bulk/ }))
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: ' gpt-render\nNOVA\r\nNOVA，nova, existing, __other__ ' } })
    await u.click(screen.getByTestId('picker-apply'))
    expect(onApply).toHaveBeenCalledWith(['NOVA', 'gpt-render', 'nova'])
  })

  it('traps Tab, cancels on Escape and outside pointerdown, and restores trigger focus', async () => {
    const u = userEvent.setup()
    const { view, anchor, dialog, onApply, onClose } = await picker()
    const buttons = Array.from(dialog.querySelectorAll('button'))
    const first = buttons[0]; const last = screen.getByTestId('picker-apply')
    await u.click(screen.getAllByRole('checkbox')[0])
    last.focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(first).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onApply).not.toHaveBeenCalled()
    view.rerender(<MonitorModelPicker open={false} anchor={anchor} title="Add models" candidates={[]} unavailable={[]} onApply={onApply} onClose={onClose} />)
    expect(anchor).toHaveFocus()
    view.rerender(<MonitorModelPicker open anchor={anchor} title="Add models" candidates={[]} unavailable={[]} onApply={onApply} onClose={onClose} />)
    fireEvent.pointerDown(document.body)
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(onApply).not.toHaveBeenCalled()
  })
})
