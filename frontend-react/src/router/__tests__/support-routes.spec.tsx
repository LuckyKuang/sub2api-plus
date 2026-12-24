import { act, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '@/stores/auth'
import { adminSupportContext, supportTransitioning, clearSupportExit } from '@/utils/adminSupportContext'
import SupportPage from '@/features/admin/SupportPage'

const getProfile = vi.hoisted(() => vi.fn())
vi.mock('@/api/admin/supportView', () => ({ getProfile }))
vi.mock('@/features/user/ProfilePage', () => ({ default: () => <div>Assisted profile</div> }))
vi.mock('react-i18next', () => {
  const t = (key: string) => key
  return { useTranslation: () => ({ t }) }
})

function open(target: string) {
  const router = createMemoryRouter([
    { path: '/admin/support/users/:user_id/profile', element: <SupportPage /> },
    { path: '/admin/users', element: <div>Admin users</div> },
    { path: '/profile', element: <div>Own profile</div> },
  ], { initialEntries: ['/admin/users', '/admin/support/users/' + target + '/profile'], initialIndex: 1 })
  render(<RouterProvider router={router} />)
  return router
}

// Invalid IDs, self and other users have different destinations. A browser
// history exit during a pending read must never activate a stale profile.
describe('administrator assistance guard', () => {
  beforeEach(() => {
    getProfile.mockReset()
    useAuthStore.setState({ user: { id: 1 } as NonNullable<ReturnType<typeof useAuthStore.getState>['user']> })
  })
  afterEach(() => clearSupportExit())
  it('resolves invalid and self targets without falling back to a writable personal page', async () => {
    const router = open('bad')
    expect(await screen.findByText('Admin users')).toBeVisible()
    expect(screen.queryByText('Own profile')).toBeNull()
    await act(() => router.navigate('/admin/support/users/1/profile'))
    expect(await screen.findByText('Own profile')).toBeVisible()
    expect(getProfile).not.toHaveBeenCalled()
    expect(adminSupportContext.value).toBeNull()
  })
  it('treats browser history navigation as an explicit destination decision', async () => {
    let finish!: (profile: { id: number }) => void
    getProfile.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const router = open('2')
    await waitFor(() => expect(getProfile).toHaveBeenCalledWith(2))
    await act(() => router.navigate(-1))
    await act(async () => finish({ id: 2 }))
    expect(screen.getByText('Admin users')).toBeVisible()
    expect(supportTransitioning.value).toBe(false)
    expect(adminSupportContext.value).toBeNull()
    getProfile.mockResolvedValueOnce({ id: 2, username: 'Example' })
    await act(() => router.navigate(1))
    expect(await screen.findByText('Assisted profile')).toBeVisible()
    expect(adminSupportContext.value).toMatchObject({ userId: 2, actorId: 1 })
    await act(() => router.navigate(-1))
    expect(adminSupportContext.value).toBeNull()
    expect(getProfile).toHaveBeenCalledTimes(2)
  })
})
