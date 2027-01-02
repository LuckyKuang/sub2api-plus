import { fireEvent, render, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProfileEditForm from '../ProfileEditForm'

const { updateProfile, showError, showSuccess, authState } = vi.hoisted(() => ({
  updateProfile: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
  authState: { user: { username: 'alice' } },
}))
vi.mock('@/api', () => ({ userAPI: { updateProfile } }))
vi.mock('@/stores/app', () => {
  const state = { showError, showSuccess }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('@/stores/auth', () => ({
  useAuthStore: Object.assign(
    (selector?: (state: { user: { username: string } }) => unknown) => selector ? selector({ user: authState.user }) : { user: authState.user },
    { getState: () => ({ user: authState.user }), setState: (patch: { user?: { username: string } }) => { if (patch.user) authState.user = patch.user }, subscribe: () => () => {} },
  ),
}))
vi.mock('i18next', () => ({
  default: { t: (key: string) => key, resolvedLanguage: 'en', language: 'en', on: vi.fn(), off: vi.fn() },
}))

beforeEach(() => {
  vi.clearAllMocks()
  authState.user = { username: 'alice' }
})

describe('ProfileEditForm', () => {
  it.each([
    [{ status: 400, code: 'VALIDATION_ERROR', message: 'username is too long' }, 'username is too long'],
    [{ response: { data: { detail: 'backend failure' } } }, 'backend failure'],
    [{}, 'profile.updateFailed'],
  ])('shows API failure %j without changing the saved profile', async (error, expectedMessage) => {
    updateProfile.mockRejectedValue(error)
    const { container } = render(<ProfileEditForm initialUsername="alice" />)
    const input = container.querySelector<HTMLInputElement>('#username')!
    fireEvent.change(input, { target: { value: 'new-name' } })
    fireEvent.submit(container.querySelector('form')!)
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({ username: 'new-name' }))
    expect(showError).toHaveBeenLastCalledWith(expectedMessage)
    expect(authState.user.username).toBe('alice')
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')).not.toBeDisabled()
  })
})
