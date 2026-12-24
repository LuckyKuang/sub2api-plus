import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useAppStore } from '@/stores/app'
import { adminSupportContext } from '@/utils/adminSupportContext'
import ProfilePage from '../ProfilePage'
import { renderUser, testSettings, testUser } from './helpers'

const mocks = vi.hoisted(() => ({ profile: vi.fn(), update: vi.fn(), password: vi.fn(), totp: vi.fn(), balances: vi.fn() }))
vi.mock('@/api/user', () => ({ userAPI: { updateProfile: mocks.update, changePassword: mocks.password, getProfile: mocks.profile } }))
vi.mock('@/api/redeem', () => ({ redeemAPI: { getGroupBalances: mocks.balances } }))
vi.mock('@/api/totp', () => ({ totpAPI: { getStatus: mocks.totp } }))
vi.mock('@/api/passkey', () => ({ passkeyAPI: { list: vi.fn(async () => []), isSupported: () => false } }))
vi.mock('@/api/auth', async importOriginal => ({ ...(await importOriginal<typeof import('@/api/auth')>()), getCurrentUser: vi.fn(async () => ({ data: testUser })) }))
beforeEach(() => {
  vi.clearAllMocks(); mocks.profile.mockResolvedValue(testUser); mocks.update.mockResolvedValue(testUser); mocks.password.mockResolvedValue({ message: 'ok' }); mocks.totp.mockResolvedValue({ enabled: false, enabled_at: null, feature_enabled: true }); mocks.balances.mockResolvedValue([])
  useAppStore.setState({ cachedPublicSettings: { ...testSettings, balance_low_notify_enabled: false, passkey_enabled: false } })
})

describe('ProfilePage requirement scenarios', () => {
  it('success changes password and clears all secret fields', async () => {
    const u = userEvent.setup(); await renderUser(<ProfilePage />)
    await u.type(await screen.findByLabelText('Current Password'), 'old-secret')
    await u.type(screen.getByLabelText('New Password'), 'new-secret')
    await u.type(screen.getByLabelText('Confirm New Password'), 'new-secret')
    await u.click(screen.getByRole('button', { name: 'Change Password' }))
    await waitFor(() => expect(mocks.password).toHaveBeenCalledWith('old-secret', 'new-secret'))
    await waitFor(() => expect(screen.getByLabelText('Current Password')).toHaveValue(''))
    expect(screen.getByLabelText('New Password')).toHaveValue('')
  })

  it('failure and boundary mismatches never send a password write', async () => {
    const u = userEvent.setup(); await renderUser(<ProfilePage />)
    await u.type(await screen.findByLabelText('Current Password'), 'old-secret')
    await u.type(screen.getByLabelText('New Password'), 'new-secret')
    await u.type(screen.getByLabelText('Confirm New Password'), 'different')
    await u.click(screen.getByRole('button', { name: 'Change Password' }))
    await waitFor(() => expect(useAppStore.getState().toasts.some(toast => /match/i.test(toast.message))).toBe(true))
    expect(mocks.password).not.toHaveBeenCalled()
  })

  it('read-only assistance disables profile and password writes', async () => {
    await renderUser(<ProfilePage />)
    await screen.findByLabelText('Current Password')
    adminSupportContext.value = { userId: 99, actorId: 1 }
    await waitFor(() => expect(screen.getByLabelText('Current Password')).toHaveAttribute('readonly'))
    expect(screen.getByRole('button', { name: 'Update Profile' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Change Password' })).toBeDisabled()
    expect(mocks.update).not.toHaveBeenCalled(); expect(mocks.password).not.toHaveBeenCalled()
  })

  it('profile update sends the entered username and adopts the returned account', async () => {
    mocks.update.mockResolvedValue({ ...testUser, username: 'renamed' })
    const u = userEvent.setup(); await renderUser(<ProfilePage />)
    const input = await screen.findByLabelText('Username')
    await u.clear(input); await u.type(input, 'renamed')
    await u.click(screen.getByRole('button', { name: 'Update Profile' }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith({ username: 'renamed' }))
    expect(input).toHaveValue('renamed')
  })

  it('renders the simplified single-column profile shell without separate stat cards', async () => {
    await renderUser(<ProfilePage />)
    const shell = await screen.findByTestId('profile-shell')
    expect(document.querySelectorAll('.stat-card')).toHaveLength(0)
    expect(shell).toHaveClass('space-y-6')
    expect(screen.getByTestId('profile-overview-hero')).toBeInTheDocument()
    expect(screen.getByTestId('profile-main-column')).toBeInTheDocument()
    expect(screen.getByTestId('profile-side-column')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Change Password' })).toBeInTheDocument()
    expect(screen.getByText('Two-Factor Authentication (2FA)')).toBeInTheDocument()
  })

  it('loads group balances and renders them in the profile overview', async () => {
    mocks.balances.mockResolvedValue([{
      group_id: 5,
      group_name: 'GPT-5.2 旗舰池',
      available_balance: 35.5,
      grants: [{ available_balance: 35.5, expires_at: null }],
    }])
    await renderUser(<ProfilePage />)
    expect(await screen.findByTestId('profile-group-balances')).toHaveTextContent('GPT-5.2 旗舰池')
    expect(screen.getByTestId('profile-group-balances')).toHaveTextContent('$35.50')
    expect(mocks.balances).toHaveBeenCalled()
  })
})
