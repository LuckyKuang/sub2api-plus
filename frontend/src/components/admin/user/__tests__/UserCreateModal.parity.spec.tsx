import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UserCreateModal from '../UserCreateModal'

const mocks = vi.hoisted(() => ({
  createUser: vi.fn(), showSuccess: vi.fn(), showError: vi.fn(),
  stepUpRun: vi.fn((action: () => Promise<unknown>) => action()),
  isStepUpBlocked: vi.fn(() => false), isStepUpCancelled: vi.fn(() => false), stepUpBlockReason: vi.fn(() => ''),
}))
vi.mock('@/api/admin', () => ({ adminAPI: { users: { create: mocks.createUser } } }))
vi.mock('@/lib/compatServices', () => ({ useAppStore: () => ({ showSuccess: mocks.showSuccess, showError: mocks.showError }) }))
vi.mock('@/lib/stepUp', () => ({
  useStepUp: () => ({ run: mocks.stepUpRun, visible: { value: false }, blockedReason: { value: '' } }),
  isStepUpBlocked: mocks.isStepUpBlocked, isStepUpCancelled: mocks.isStepUpCancelled, stepUpBlockReason: mocks.stepUpBlockReason,
}))
vi.mock('@/components/auth/TotpStepUpDialog', () => ({ default: () => null }))
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return { ...actual, useI18n: () => ({ t: (key: string) => key, te: () => false, locale: { value: 'en' } }) }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
const submit = async () => { await act(async () => { fireEvent.submit(document.querySelector('form')!) }) }
const fillRequired = async () => {
  const all = Array.from(document.querySelectorAll<HTMLInputElement>('form input'))
  await change(all[0]!, 'new@example.com')
  await change(all[1]!, 'secret-password')
  return all
}
async function openModal(props: Record<string, unknown> = {}) {
  const view = render(<UserCreateModal show={false} {...props} />)
  view.rerender(<UserCreateModal show {...props} />)
  await act(async () => {})
  return view
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.createUser.mockResolvedValue({})
  mocks.stepUpRun.mockImplementation((action: () => Promise<unknown>) => action())
  mocks.isStepUpBlocked.mockReturnValue(false)
  mocks.isStepUpCancelled.mockReturnValue(false)
  mocks.stepUpBlockReason.mockReturnValue('')
})
afterEach(() => { vi.restoreAllMocks() })

describe('UserCreateModal parity', () => {
  it('generates a 16-character password from the documented safe alphabet', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    await openModal()
    const generate = document.querySelector('form button[type="button"]')!
    await act(async () => { fireEvent.click(generate) })
    const password = Array.from(document.querySelectorAll<HTMLInputElement>('form input'))[1]!
    expect(password.value).toBe('A'.repeat(16))
    vi.spyOn(Math, 'random').mockReturnValue(0.999999)
    await act(async () => { fireEvent.click(generate) })
    expect(password.value[0]).toBe('*')
  })

  it('creates a user with a numeric balance and closes after success', async () => {
    const onSuccess = vi.fn()
    const onClose = vi.fn()
    await openModal({ onSuccess, onClose })
    const all = await fillRequired()
    await change(all[2]!, 'new-user')
    await change(all[3]!, '12.5')
    await change(all[4]!, '4')
    await change(all[5]!, '30')
    await submit()
    await waitFor(() => expect(mocks.createUser).toHaveBeenCalledWith({
      email: 'new@example.com', password: 'secret-password', username: 'new-user', notes: '', role: 'user',
      concurrency: 4, rpm_limit: 30, balance: 12.5,
    }))
    expect(mocks.stepUpRun).toHaveBeenCalledTimes(1)
    expect(mocks.showSuccess).toHaveBeenCalledWith('admin.users.userCreated')
    expect(onSuccess).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('omits balance when it is blank or whitespace and resets the form after reopening', async () => {
    const view = await openModal()
    const all = await fillRequired()
    await change(all[3]!, '   ')
    await submit()
    await waitFor(() => expect(mocks.createUser).toHaveBeenCalledTimes(1))
    expect(mocks.createUser.mock.calls[0]![0]).not.toHaveProperty('balance')
    view.rerender(<UserCreateModal show={false} />)
    await act(async () => {})
    view.rerender(<UserCreateModal show />)
    await act(async () => {})
    const reopened = Array.from(document.querySelectorAll<HTMLInputElement>('form input'))
    expect(reopened[0]!.value).toBe('')
    expect(reopened[1]!.value).toBe('')
  })

  it('prevents a duplicate create request while the first one is pending', async () => {
    let resolveCreate!: () => void
    mocks.createUser.mockReturnValueOnce(new Promise<void>(resolve => { resolveCreate = resolve }))
    await openModal()
    await fillRequired()
    const form = document.querySelector('form')!
    await act(async () => { fireEvent.submit(form) })
    await act(async () => { fireEvent.submit(form) })
    expect(mocks.createUser).toHaveBeenCalledOnce()
    await act(async () => { resolveCreate() })
    await waitFor(() => expect(screen.getByRole('button', { name: 'common.create' })).toBeEnabled())
  })

  it('silently ignores a cancelled step-up and keeps the form open', async () => {
    mocks.isStepUpCancelled.mockReturnValue(true)
    mocks.stepUpRun.mockRejectedValueOnce(new Error('cancelled'))
    const onClose = vi.fn()
    const onSuccess = vi.fn()
    await openModal({ onClose, onSuccess })
    await fillRequired()
    await submit()
    expect(mocks.showError).not.toHaveBeenCalled()
    expect(mocks.showSuccess).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(onSuccess).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'common.create' })).toBeEnabled()
  })

  it.each([
    ['STEP_UP_ADMIN_API_KEY_FORBIDDEN', 'stepUp.adminApiKeyForbidden'],
    ['STEP_UP_TOTP_NOT_ENABLED', 'stepUp.notEnabled'],
  ])('reports a blocked step-up reason %s', async (reason, message) => {
    mocks.isStepUpBlocked.mockReturnValue(true)
    mocks.stepUpBlockReason.mockReturnValue(reason)
    mocks.stepUpRun.mockRejectedValueOnce(new Error('blocked'))
    const onClose = vi.fn()
    await openModal({ onClose })
    await fillRequired()
    await submit()
    expect(mocks.showError).toHaveBeenCalledWith(message)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('shows the API error message or fallback and allows retry', async () => {
    mocks.createUser.mockRejectedValueOnce(new Error('email already exists'))
    const onSuccess = vi.fn()
    const onClose = vi.fn()
    await openModal({ onSuccess, onClose })
    await fillRequired()
    await submit()
    expect(mocks.showError).toHaveBeenLastCalledWith('email already exists')
    expect(onClose).not.toHaveBeenCalled()
    mocks.createUser.mockRejectedValueOnce({})
    await submit()
    await waitFor(() => expect(mocks.showError).toHaveBeenLastCalledWith('admin.users.failedToCreate'))
    mocks.createUser.mockResolvedValueOnce({})
    await submit()
    await waitFor(() => expect(onSuccess).toHaveBeenCalled())
    expect(onClose).toHaveBeenCalled()
  })
})
