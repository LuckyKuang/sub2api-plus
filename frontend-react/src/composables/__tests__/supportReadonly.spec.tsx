import { StrictMode } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { beginSupportTransition, endSupportTransition, setAdminSupportContext } from '@/utils/adminSupportContext'
import { useSupportReadonly } from '../useSupportReadonly'

// Normal users can submit. During assistance or transition allow copying only.
// React may recreate a ref or remove an attribute during a rerender. Preserve
// disabled controls owned by the form after restoring the other controls.
describe('assistance preserves reading and disables writes', () => {
  const mutate = vi.fn()
  const copy = vi.fn()
  const assist = () => setAdminSupportContext({ actorId: 1, userId: 42 })
  function Editor() {
    const ref = useSupportReadonly<HTMLFormElement>()
    return <><form ref={ref} aria-label="Editor" onSubmit={event => { event.preventDefault(); mutate() }}>
      <input defaultValue="existing configuration" />
      <button type="submit">Save</button>
      <button type="button" disabled>Restricted</button>
    </form><button type="button" onClick={copy}>Copy key</button></>
  }
  const mount = () => render(<StrictMode><Editor /></StrictMode>)
  const submit = () => fireEvent.submit(screen.getByRole('form'))
  const save = () => screen.getByRole('button', { name: 'Save' })
  afterEach(() => {
    act(() => { endSupportTransition(); setAdminSupportContext(null) })
    vi.clearAllMocks()
  })
  it('retains values and copy actions while blocking both mouse and form submission', async () => {
    assist()
    mount()
    expect(screen.getByRole('textbox')).toHaveValue('existing configuration')
    expect(screen.getByRole('textbox')).toHaveAttribute('readonly')
    expect(save()).toBeDisabled()
    fireEvent.click(save())
    submit()
    fireEvent.click(screen.getByText('Copy key'))
    expect(mutate).not.toHaveBeenCalled()
    expect(copy).toHaveBeenCalledTimes(1)
    save().removeAttribute('disabled')
    await waitFor(() => expect(save()).toBeDisabled())
  })
  it('restores editable controls after assistance ends', () => {
    assist()
    mount()
    act(() => setAdminSupportContext(null))
    expect(screen.getByRole('textbox')).not.toHaveAttribute('readonly')
    expect(save()).toBeEnabled()
    expect(screen.getByText('Restricted')).toBeDisabled()
    submit()
    expect(mutate).toHaveBeenCalledTimes(1)
  })
  it('keeps writes locked while a target switch is in flight after the old context clears', () => {
    assist()
    beginSupportTransition()
    mount()
    act(() => setAdminSupportContext(null))
    expect(screen.getByRole('textbox')).toHaveAttribute('readonly')
    expect(save()).toBeDisabled()
    submit()
    expect(mutate).not.toHaveBeenCalled()
    act(() => endSupportTransition())
    expect(screen.getByRole('textbox')).not.toHaveAttribute('readonly')
    submit()
    expect(mutate).toHaveBeenCalledTimes(1)
  })
  it('keeps normal-user mutation behavior', () => {
    mount()
    expect(screen.getByRole('textbox')).not.toHaveAttribute('readonly')
    submit()
    expect(mutate).toHaveBeenCalledTimes(1)
  })
})
