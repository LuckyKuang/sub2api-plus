import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UserBalanceModal from '../UserBalanceModal'

const mocks = vi.hoisted(() => ({ updateBalance: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() }))
vi.mock('@/api/admin', () => ({ adminAPI: { users: { updateBalance: mocks.updateBalance } } }))
vi.mock('@/lib/compatServices', () => ({ useAppStore: () => ({ showSuccess: mocks.showSuccess, showError: mocks.showError }) }))
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return { ...actual, useI18n: () => ({ t: (key: string) => key, te: () => false, locale: { value: 'en' } }) }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
const submit = async () => { await act(async () => { fireEvent.submit(document.querySelector('form')!) }) }
const makeUser = (overrides: Record<string, unknown> = {}) => ({ id: 42, email: 'member@example.com', balance: 10.5, ...overrides })
async function mountModal(props: Record<string, unknown> = {}) {
  const user = (props.user as Record<string, unknown> | null | undefined) === undefined ? makeUser() : props.user
  const merged = { show: false, operation: 'add', ...props, user }
  const view = render(<UserBalanceModal {...(merged as never)} />)
  view.rerender(<UserBalanceModal {...({ ...merged, show: true } as never)} />)
  await act(async () => {})
  return view
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.updateBalance.mockResolvedValue({})
})
afterEach(() => { vi.restoreAllMocks() })

describe('UserBalanceModal parity', () => {
  it('deposits the entered amount with notes and closes after success', async () => {
    const onSuccess = vi.fn()
    const onClose = vi.fn()
    await mountModal({ onSuccess, onClose })
    await change(screen.getByRole('spinbutton'), '2.5')
    await change(screen.getByRole('textbox'), 'manual top up')
    expect(document.body.textContent).toContain('$13.00')
    await submit()
    await waitFor(() => expect(mocks.updateBalance).toHaveBeenCalledWith(42, 2.5, 'add', 'manual top up'))
    expect(mocks.showSuccess).toHaveBeenCalledWith('common.success')
    expect(mocks.showError).not.toHaveBeenCalled()
    expect(onSuccess).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('withdraws the full balance and previews a zero balance without negative zero formatting', async () => {
    await mountModal({ operation: 'subtract' })
    await click(screen.getByRole('button', { name: 'admin.users.withdrawAll' }))
    expect(screen.getByRole('spinbutton')).toHaveValue(10.5)
    expect(document.body.textContent).toContain('$0.00')
    await submit()
    await waitFor(() => expect(mocks.updateBalance).toHaveBeenCalledWith(42, 10.5, 'subtract', ''))
  })

  it.each([
    ['0', 'admin.users.amountRequired'],
    ['-1', 'admin.users.amountRequired'],
  ])('rejects a non-positive amount %s without calling the API', async (amount, errorKey) => {
    const onSuccess = vi.fn()
    await mountModal({ onSuccess })
    await change(screen.getByRole('spinbutton'), amount)
    await submit()
    expect(mocks.updateBalance).not.toHaveBeenCalled()
    expect(mocks.showError).toHaveBeenCalledWith(errorKey)
    expect(onSuccess).not.toHaveBeenCalled()
  })

  it('rejects a withdrawal larger than the current balance', async () => {
    const onClose = vi.fn()
    await mountModal({ operation: 'subtract', onClose })
    await change(screen.getByRole('spinbutton'), '10.51')
    await submit()
    expect(mocks.updateBalance).not.toHaveBeenCalled()
    expect(mocks.showError).toHaveBeenCalledWith('admin.users.insufficientBalance')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('shows the API failure detail and allows a retry', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const onSuccess = vi.fn()
    const onClose = vi.fn()
    mocks.updateBalance.mockRejectedValueOnce({ response: { data: { detail: 'balance locked' } } })
    await mountModal({ onSuccess, onClose })
    await change(screen.getByRole('spinbutton'), '1')
    await submit()
    await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith('balance locked'))
    expect(onSuccess).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /common\.(confirm|saving)/ })).toBeEnabled()
    mocks.updateBalance.mockResolvedValueOnce({})
    await submit()
    await waitFor(() => expect(mocks.updateBalance).toHaveBeenCalledTimes(2))
    expect(error).toHaveBeenCalled()
  })

  it('falls back to a generic error when the API rejects without details', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.updateBalance.mockRejectedValueOnce(new Error('network down'))
    await mountModal()
    await change(screen.getByRole('spinbutton'), '1')
    await submit()
    await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith('common.error'))
    expect(error).toHaveBeenCalled()
  })

  it('disables the confirm button while a request is in flight', async () => {
    let resolveUpdate!: () => void
    mocks.updateBalance.mockReturnValueOnce(new Promise<void>(resolve => { resolveUpdate = resolve }))
    await mountModal()
    await change(screen.getByRole('spinbutton'), '1')
    await submit()
    await waitFor(() => expect(screen.getByRole('button', { name: /common\.(confirm|saving)/ })).toBeDisabled())
    await act(async () => { resolveUpdate() })
    await waitFor(() => expect(screen.getByRole('button', { name: /common\.(confirm|saving)/ })).toBeEnabled())
  })

  it.each([
    [0, '0.00'],
    [1.5, '1.50'],
    [1.23456789, '1.23456789'],
    [1000000, '1000000.00'],
  ])('formats balance %s as %s and resets state when reopened', async (balance, expected) => {
    const view = await mountModal({ user: makeUser({ balance }) })
    expect(document.body.textContent).toContain(`$${expected}`)
    await change(screen.getByRole('spinbutton'), '2')
    await change(screen.getByRole('textbox'), 'draft')
    view.rerender(<UserBalanceModal show={false} operation="add" user={makeUser({ balance })} />)
    await act(async () => {})
    view.rerender(<UserBalanceModal show operation="add" user={makeUser({ balance })} />)
    await waitFor(() => expect(screen.getByRole('spinbutton')).toHaveValue(0))
    expect(screen.getByRole('textbox')).toHaveValue('')
  })

  it('emits close from cancel and submits nothing when there is no user', async () => {
    const onClose = vi.fn()
    await mountModal({ user: null, onClose })
    expect(document.querySelector('form')).not.toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(mocks.updateBalance).not.toHaveBeenCalled()
  })
})
