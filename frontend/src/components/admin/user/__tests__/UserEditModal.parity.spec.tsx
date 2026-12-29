import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import UserEditModal from '../UserEditModal'

const mocks = vi.hoisted(() => ({
  update: vi.fn(), updateUserAttributeValues: vi.fn(), showSuccess: vi.fn(), showError: vi.fn(),
}))
vi.mock('@/api/admin', () => ({ adminAPI: { users: { update: mocks.update }, userAttributes: { updateUserAttributeValues: mocks.updateUserAttributeValues } } }))
vi.mock('@/lib/compatServices', () => ({
  useAppStore: () => ({ showSuccess: mocks.showSuccess, showError: mocks.showError }),
  useClipboard: () => ({ copyToClipboard: vi.fn() }),
}))
vi.mock('@/lib/stepUp', () => ({
  useStepUp: () => ({ run: (fn: () => unknown) => fn(), visible: { value: false }, blockedReason: { value: '' } }),
  isStepUpBlocked: () => false, isStepUpCancelled: () => false, stepUpBlockReason: () => '',
}))
vi.mock('@/components/auth/TotpStepUpDialog', () => ({ default: () => null }))
vi.mock('@/components/user/UserAttributeForm', () => ({ default: () => null }))
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return { ...actual, useI18n: () => ({ t: (key: string) => key, te: () => false, locale: { value: 'en' } }) }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const mountModal = (concurrency: number, props: Record<string, unknown> = {}) => render(
  <UserEditModal
    show
    user={{ id: 7, email: 'user@example.test', username: 'user', notes: '', role: 'user', concurrency, rpm_limit: 0 } as never}
    {...props}
  />,
)
const submit = async () => { await act(async () => { fireEvent.submit(document.querySelector('form')!) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.update.mockResolvedValue({})
})

describe('UserEditModal concurrency', () => {
  it('saves an unlimited (0) concurrency instead of blocking the whole form', async () => {
    const onSuccess = vi.fn()
    mountModal(0, { onSuccess })
    await submit()
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(7, expect.objectContaining({ concurrency: 0 })))
    expect(mocks.showError).not.toHaveBeenCalled()
    expect(onSuccess).toHaveBeenCalled()
  })

  it('still rejects a negative concurrency', async () => {
    mountModal(3)
    await change(document.querySelector('[data-test="concurrency-input"]')!, '-1')
    await submit()
    expect(mocks.showError).toHaveBeenCalledWith('admin.users.concurrencyNonNegative')
    expect(mocks.update).not.toHaveBeenCalled()
  })
})
