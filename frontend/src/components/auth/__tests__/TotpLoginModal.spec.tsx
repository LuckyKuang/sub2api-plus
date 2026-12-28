import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useAppStore } from '@/stores/app'
import { TotpLoginModal } from '../TotpLoginModal'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

// Six digits trigger one verification. Incomplete input, cancellation and
// concurrent events cannot submit. Failed codes are cleared for another try.
describe('TotpLoginModal', () => {
  afterEach(() => { useAppStore.getState().clearAllToasts() })
  it('sends verification errors to toast and does not render inline red text', async () => {
    const verify = vi.fn().mockRejectedValueOnce(new Error('Incorrect code')).mockResolvedValue(undefined)
    const user = userEvent.setup()
    render(<TotpLoginModal onVerify={verify} onCancel={vi.fn()} />)
    const cells = screen.getAllByRole('textbox')
    await user.type(cells[0], '012345')
    await waitFor(() => expect(useAppStore.getState().toasts).toMatchObject([{ type: 'error', message: 'Incorrect code' }]))
    expect(screen.getByRole('dialog')).not.toHaveTextContent('Incorrect code')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(cells[0]).toHaveFocus()
    cells.forEach(cell => expect(cell).toHaveValue(''))
    await user.paste('6 54-321')
    expect(verify.mock.calls).toEqual([['012345'], ['654321']])
  })
  it('ignores non-digits, steps back from an empty cell and cancels without submitting', async () => {
    const user = userEvent.setup()
    const verify = vi.fn()
    const cancel = vi.fn()
    render(<TotpLoginModal onVerify={verify} onCancel={cancel} />)
    const cells = screen.getAllByRole('textbox')
    await user.type(cells[0], 'a1b2')
    expect(cells[2]).toHaveFocus()
    await user.keyboard('{Backspace}')
    expect(cells[1]).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(verify).not.toHaveBeenCalled()
  })
  it('locks cancellation and repeated autofill until the first verification settles', async () => {
    let finish!: () => void
    const verify = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
    const cancel = vi.fn()
    render(<TotpLoginModal onVerify={verify} onCancel={cancel} />)
    const autofill = document.querySelector('input[autocomplete="one-time-code"]')!
    fireEvent.change(autofill, { target: { value: '001122' } })
    fireEvent.change(autofill, { target: { value: '334455' } })
    expect(screen.getByRole('status')).toBeVisible()
    expect(screen.getByRole('button')).toBeDisabled()
    fireEvent.click(screen.getByRole('button'))
    expect(verify).toHaveBeenCalledExactlyOnceWith('001122')
    expect(cancel).not.toHaveBeenCalled()
    await act(async () => finish())
  })
})
