import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import GroupReplaceModal from '../GroupReplaceModal'

const mocks = vi.hoisted(() => ({ replaceGroup: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() }))
vi.mock('@/api/admin', () => ({ adminAPI: { users: { replaceGroup: mocks.replaceGroup } } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: object) => unknown) => selector({ showSuccess: mocks.showSuccess, showError: mocks.showError }), { getState: () => ({ showSuccess: mocks.showSuccess, showError: mocks.showError }), subscribe: () => () => {} }) }))
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return {
    ...actual,
    useI18n: () => ({ t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key, te: () => false, locale: { value: 'en' } }),
  }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key, i18n: { language: 'en' } }) }))

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const allGroups = [
  { id: 1, name: 'Old', status: 'active', is_exclusive: true, subscription_type: 'standard', platform: 'openai' },
  { id: 2, name: 'Target', status: 'active', is_exclusive: true, subscription_type: 'standard', platform: 'anthropic' },
  { id: 3, name: 'Inactive', status: 'inactive', is_exclusive: true, subscription_type: 'standard', platform: 'openai' },
  { id: 4, name: 'Public', status: 'active', is_exclusive: false, subscription_type: 'standard', platform: 'openai' },
  { id: 5, name: 'Subscription', status: 'active', is_exclusive: true, subscription_type: 'subscription', platform: 'openai' },
]
async function mountModal(props: Record<string, unknown> = {}) {
  const merged = { show: false, user: { id: 42, email: 'member@example.com' }, oldGroup: { id: 1, name: 'Old' }, allGroups, ...props }
  const view = render(<GroupReplaceModal {...(merged as never)} />)
  view.rerender(<GroupReplaceModal {...({ ...merged, show: true } as never)} />)
  await act(async () => {})
  return view
}
const confirmButton = () => screen.getByRole('button', { name: /admin\.users\.replaceGroupConfirm|common\.saving/ })
const radio = () => document.querySelector<HTMLInputElement>('input[type="radio"]')!

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.replaceGroup.mockResolvedValue({ migrated_keys: 3 })
})
afterEach(() => { vi.restoreAllMocks() })

describe('GroupReplaceModal parity', () => {
  it('offers only active exclusive standard groups other than the current group', async () => {
    await mountModal()
    const text = document.body.textContent ?? ''
    expect(text).toContain('Old')
    expect(text).toContain('Target')
    expect(text).not.toContain('Inactive')
    expect(text).not.toContain('Public')
    expect(text).not.toContain('Subscription')
    expect(confirmButton()).toBeDisabled()
  })

  it('migrates keys after selecting a target group and closes after success', async () => {
    const onSuccess = vi.fn()
    const onClose = vi.fn()
    await mountModal({ onSuccess, onClose })
    await click(radio())
    expect(confirmButton()).toBeEnabled()
    await click(confirmButton())
    await waitFor(() => expect(mocks.replaceGroup).toHaveBeenCalledWith(42, 1, 2))
    expect(mocks.showSuccess).toHaveBeenCalledWith('admin.users.replaceGroupSuccess:{"count":3}')
    expect(onSuccess).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('shows no other groups when none are eligible and never calls the API', async () => {
    await mountModal({ allGroups: [allGroups[0], allGroups[2], allGroups[3]] })
    expect(document.body.textContent).toContain('admin.users.noOtherGroups')
    expect(document.querySelector('input[type="radio"]')).not.toBeInTheDocument()
    await click(confirmButton())
    expect(mocks.replaceGroup).not.toHaveBeenCalled()
  })

  it('keeps the dialog open and the selection intact when replacement fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const onSuccess = vi.fn()
    const onClose = vi.fn()
    mocks.replaceGroup.mockRejectedValueOnce(new Error('migration failed'))
    await mountModal({ onSuccess, onClose })
    await click(radio())
    await click(confirmButton())
    await waitFor(() => expect(error).toHaveBeenCalled())
    expect(mocks.showError).not.toHaveBeenCalled()
    expect(mocks.showSuccess).not.toHaveBeenCalled()
    expect(onSuccess).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(confirmButton()).toBeEnabled()
    expect(radio().checked).toBe(true)
  })

  it('disables duplicate submission while replacement is in flight and resets selection on reopen', async () => {
    let resolveReplace!: (value: { migrated_keys: number }) => void
    mocks.replaceGroup.mockReturnValueOnce(new Promise(resolve => { resolveReplace = resolve }))
    const view = await mountModal()
    await click(radio())
    await click(confirmButton())
    await waitFor(() => expect(confirmButton()).toBeDisabled())
    expect(confirmButton().textContent).toContain('common.saving')
    await act(async () => { resolveReplace({ migrated_keys: 1 }) })
    await act(async () => {})
    view.rerender(<GroupReplaceModal show={false} user={{ id: 42, email: 'member@example.com' }} oldGroup={{ id: 1, name: 'Old' }} allGroups={allGroups} />)
    await act(async () => {})
    view.rerender(<GroupReplaceModal show user={{ id: 42, email: 'member@example.com' }} oldGroup={{ id: 1, name: 'Old' }} allGroups={allGroups} />)
    await waitFor(() => expect(radio().checked).toBe(false))
    expect(confirmButton()).toBeDisabled()
  })

  it('does nothing without an old group or user and emits close from cancel', async () => {
    const onClose = vi.fn()
    await mountModal({ oldGroup: null, onClose })
    expect(document.body.textContent).not.toContain('admin.users.replaceGroupHint')
    await click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(mocks.replaceGroup).not.toHaveBeenCalled()
  })
})
