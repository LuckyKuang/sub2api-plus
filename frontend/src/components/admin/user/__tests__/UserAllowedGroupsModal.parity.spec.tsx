import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UserAllowedGroupsModal from '../UserAllowedGroupsModal'

const mocks = vi.hoisted(() => ({ listGroups: vi.fn(), updateUser: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() }))
vi.mock('@/api/admin', () => ({ adminAPI: { groups: { list: mocks.listGroups }, users: { update: mocks.updateUser } } }))
vi.mock('@/lib/compatServices', () => ({ useAppStore: () => ({ showSuccess: mocks.showSuccess, showError: mocks.showError }) }))
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return {
    ...actual,
    useI18n: () => ({ t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key, te: () => false, locale: { value: 'en' } }),
  }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const input = async (element: Element, value: string) => { await act(async () => { fireEvent.input(element, { target: { value } }) }) }
const checkboxes = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))
const rateInputs = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[type="number"]'))
const saveButton = () => screen.getByRole('button', { name: 'common.save' })

const makeGroup = (overrides: Record<string, unknown> = {}) => ({
  id: 1, name: 'Exclusive A', platform: 'openai', rate_multiplier: 1.5, is_exclusive: true, status: 'active', subscription_type: 'standard', ...overrides,
})
const makeUser = (overrides: Record<string, unknown> = {}) => ({
  id: 42, email: 'member@example.com', allowed_groups: [], group_rates: {}, restrict_public_groups: false, ...overrides,
})
async function mountModal(props: Record<string, unknown> = {}) {
  const user = (props.user as Record<string, unknown> | undefined) ?? makeUser()
  const merged = { show: false, ...props, user }
  const view = render(<UserAllowedGroupsModal {...(merged as never)} />)
  view.rerender(<UserAllowedGroupsModal {...({ ...merged, show: true } as never)} />)
  await act(async () => {})
  return view
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.listGroups.mockResolvedValue({
    items: [
      makeGroup(),
      makeGroup({ id: 2, name: 'Public B', platform: 'anthropic', is_exclusive: false, rate_multiplier: 1 }),
      makeGroup({ id: 3, name: 'Inactive', status: 'inactive' }),
      makeGroup({ id: 4, name: 'Subscription', subscription_type: 'subscription' }),
    ],
  })
  mocks.updateUser.mockResolvedValue({})
})
afterEach(() => { vi.restoreAllMocks() })

describe('UserAllowedGroupsModal parity', () => {
  it('shows only active standard groups, keeps public groups implicitly available, and saves', async () => {
    const onSuccess = vi.fn()
    const onClose = vi.fn()
    await mountModal({ onSuccess, onClose })
    await waitFor(() => expect(document.body.textContent).toContain('Exclusive A'))
    expect(mocks.listGroups).toHaveBeenCalledWith(1, 1000)
    const text = document.body.textContent ?? ''
    expect(text).toContain('Exclusive A')
    expect(text).toContain('Public B')
    expect(text).not.toContain('Inactive')
    expect(text).not.toContain('Subscription')
    expect(checkboxes()).toHaveLength(2)

    await click(saveButton())
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledWith(42, {
      allowed_groups: [], restrict_public_groups: false, group_rates: undefined,
    }))
    expect(mocks.showSuccess).toHaveBeenCalledWith('admin.users.groupConfigUpdated')
    expect(onSuccess).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('saves selected exclusive and restricted public groups plus custom rates including cleared original rates', async () => {
    mocks.listGroups.mockResolvedValue({
      items: [
        makeGroup(),
        makeGroup({ id: 2, name: 'Public B', platform: 'anthropic', is_exclusive: false, rate_multiplier: 1 }),
      ],
    })
    await mountModal({ user: makeUser({ group_rates: { 1: 0.8, 2: 1.2 } }) })
    await waitFor(() => expect(checkboxes()).toHaveLength(2))
    await click(checkboxes()[0]!)
    await click(checkboxes()[1]!)
    await waitFor(() => expect(checkboxes()).toHaveLength(3))
    await click(checkboxes()[1]!)
    await click(checkboxes()[1]!)
    await input(rateInputs()[0]!, '1.25')
    await input(rateInputs()[1]!, '')

    await click(saveButton())
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledWith(42, {
      allowed_groups: [1, 2], restrict_public_groups: true, group_rates: { 1: 1.25, 2: null },
    }))
  })

  it('ignores non-numeric custom rates and restores implicit public availability when restriction is turned off', async () => {
    await mountModal({ user: makeUser({ allowed_groups: [1, 2], restrict_public_groups: true }) })
    await waitFor(() => expect(checkboxes()).toHaveLength(3))
    await input(rateInputs()[0]!, 'not-a-number')
    await click(checkboxes()[1]!)
    await waitFor(() => expect(checkboxes()).toHaveLength(2))

    await click(saveButton())
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledWith(42, {
      allowed_groups: [1], restrict_public_groups: false, group_rates: undefined,
    }))
  })

  it('keeps the dialog open and reports no success when saving fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.updateUser.mockRejectedValueOnce(new Error('update denied'))
    const onSuccess = vi.fn()
    const onClose = vi.fn()
    await mountModal({ onSuccess, onClose })
    await waitFor(() => expect(document.body.textContent).toContain('Exclusive A'))
    await click(saveButton())
    await waitFor(() => expect(error).toHaveBeenCalled())
    expect(mocks.showSuccess).not.toHaveBeenCalled()
    expect(onSuccess).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(saveButton()).toBeEnabled()
  })

  it('finishes loading with an empty state when groups cannot be loaded and emits close from the footer', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.listGroups.mockRejectedValueOnce(new Error('groups unavailable'))
    const onClose = vi.fn()
    await mountModal({ onClose })
    await waitFor(() => expect(screen.getByText('common.noGroupsAvailable')).toBeInTheDocument())
    await click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(error).toHaveBeenCalled()
  })

  it.each(['', 'not-a-number'])('clears an existing custom rate when the input becomes %j', async value => {
    await mountModal({ user: makeUser({ group_rates: { 1: 0.8 } }) })
    await waitFor(() => expect(rateInputs()).toHaveLength(2))
    await input(rateInputs()[0]!, value)
    await click(saveButton())
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledWith(42, expect.objectContaining({ group_rates: { 1: null } })))
  })
})
