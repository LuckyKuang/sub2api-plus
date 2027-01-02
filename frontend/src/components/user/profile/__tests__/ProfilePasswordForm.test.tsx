import { fireEvent, render, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProfilePasswordForm from '../ProfilePasswordForm'

const { changePassword, showSuccess, showError } = vi.hoisted(() => ({
  changePassword: vi.fn(), showSuccess: vi.fn(), showError: vi.fn(),
}))
vi.mock('@/api', () => ({ userAPI: { changePassword } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: object) => unknown) => selector({ showSuccess, showError }), { getState: () => ({ showSuccess, showError }), subscribe: () => () => {} }) }))
const translations = {
  'profile.changePassword': 'Change Password',
  'profile.currentPassword': 'Current Password',
  'profile.newPassword': 'New Password',
  'profile.confirmNewPassword': 'Confirm New Password',
  'profile.passwordHint': 'Password must be at least 8 characters long',
  'profile.changingPassword': 'Changing...',
  'profile.changePasswordButton': 'Change Password',
  'profile.passwordsNotMatch': 'New passwords do not match',
  'profile.passwordTooShort': 'Password must be at least 8 characters long',
  'profile.passwordChangeSuccess': 'Password changed successfully',
  'profile.passwordChangeFailed': 'Failed to change password',
} as Record<string, string>
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => translations[key] ?? key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}))

beforeEach(() => { vi.clearAllMocks() })

describe('ProfilePasswordForm', () => {
  it('shows validation failures as toast messages instead of inline errors', () => {
    const view = render(<ProfilePasswordForm />)
    fireEvent.change(view.container.querySelector('#old_password')!, { target: { value: 'old-password' } })
    fireEvent.change(view.container.querySelector('#new_password')!, { target: { value: 'new-password' } })
    fireEvent.change(view.container.querySelector('#confirm_password')!, { target: { value: 'different-password' } })
    fireEvent.submit(view.container.querySelector('form')!)
    expect(changePassword).not.toHaveBeenCalled()
    expect(showError).toHaveBeenCalledWith('New passwords do not match')
    expect(view.container.querySelector('.input-error-text')).toBeNull()
  })

  it.each([
    [{ status: 400, code: 'PASSWORD_INCORRECT', message: 'current password is incorrect' }, 'current password is incorrect'],
    [{ response: { data: { detail: 'backend failure' } } }, 'backend failure'],
    [{}, 'Failed to change password'],
  ])('shows API failure %j as a toast', async (error, expectedMessage) => {
    changePassword.mockRejectedValue(error)
    const view = render(<ProfilePasswordForm />)
    fireEvent.change(view.container.querySelector('#old_password')!, { target: { value: 'old-password' } })
    fireEvent.change(view.container.querySelector('#new_password')!, { target: { value: 'new-password' } })
    fireEvent.change(view.container.querySelector('#confirm_password')!, { target: { value: 'new-password' } })
    fireEvent.submit(view.container.querySelector('form')!)
    await waitFor(() => expect(changePassword).toHaveBeenCalledWith('old-password', 'new-password'))
    expect(showError).toHaveBeenLastCalledWith(expectedMessage)
    expect(view.container.querySelector('.input-error-text')).toBeNull()
  })
})
