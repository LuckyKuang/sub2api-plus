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
vi.mock('@/lib/vueCompatServices', () => ({
  useAppStore: () => ({ showError, showSuccess }),
  useUserView: () => ({
    get user() { return authState.user },
    set user(value: { username: string }) { authState.user = value },
    isAdmin: false,
  }),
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
