import { act, render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '@/stores/auth'
import { adminSupportContext } from '@/utils/adminSupportContext'
import type { User } from '@/types'
import { Onboarding, replayOnboarding } from './Onboarding'

const mocks = vi.hoisted(() => ({
  driver: vi.fn(),
  setSteps: vi.fn(),
  drive: vi.fn(),
  destroy: vi.fn(),
  options: null as null | { onDestroyed: () => void },
}))
vi.mock('driver.js', () => ({
  driver: vi.fn((options: { onDestroyed: () => void }) => {
    mocks.driver(options)
    mocks.options = options
    return { setSteps: mocks.setSteps, drive: mocks.drive, destroy: mocks.destroy }
  }),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))

const user = { id: 7, username: 'admin', email: 'admin@example.com', role: 'admin' } as User
const show = (path: string) => render(<MemoryRouter initialEntries={[path]}><Onboarding /></MemoryRouter>)

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  localStorage.clear()
  document.body.innerHTML = ''
  adminSupportContext.value = null
  useAuthStore.setState({ user, isAdmin: true, isAuthenticated: true, isSimpleMode: false })
})
afterEach(() => vi.useRealTimers())

// Complete 17/6-step portal guides include targets mounted after navigation.
// Completed sessions, simple mode and assistance must not start a tour. Unmount
// cancels timers without marking completion. Replay clears only the active key.
describe('Onboarding requirement scenarios', () => {
  it('starts the admin tour and persists the Vue-compatible per-user completion key', () => {
    document.body.innerHTML = '<div id="sidebar-group-manage"></div>'
    show('/admin/users')
    act(() => vi.advanceTimersByTime(1000))
    expect(mocks.drive).toHaveBeenCalledOnce()
    expect(mocks.setSteps.mock.calls[0][0]).toHaveLength(17)
    expect(mocks.setSteps.mock.calls[0][0].some((step: { element?: string }) => step.element === '#sidebar-group-manage')).toBe(true)
    act(() => mocks.options?.onDestroyed())
    expect(localStorage.getItem('admin_guide_7_admin_v4_interactive')).toBe('true')
  })

  it('uses the personal guide and key when an administrator visits the user portal', () => {
    document.body.innerHTML = '<button data-tour="keys-create-btn"></button>'
    show('/keys')
    act(() => vi.advanceTimersByTime(1000))
    expect(mocks.setSteps.mock.calls[0][0]).toHaveLength(6)
    expect(mocks.setSteps.mock.calls[0][0].some((step: { element?: string }) => step.element === '[data-tour="keys-create-btn"]')).toBe(true)
    act(() => mocks.options?.onDestroyed())
    expect(localStorage.getItem('user_guide_7_admin_v4_interactive')).toBe('true')
    expect(localStorage.getItem('admin_guide_7_admin_v4_interactive')).toBeNull()
  })

  it('does not start or rewrite a completed tour', () => {
    localStorage.setItem('admin_guide_7_admin_v4_interactive', 'true')
    show('/admin/users')
    act(() => vi.advanceTimersByTime(1000))
    expect(mocks.driver).not.toHaveBeenCalled()
  })

  it('does not auto-start for normal users or in simple mode', () => {
    useAuthStore.setState({ user: { ...user, role: 'user' } })
    const personal = show('/keys')
    act(() => vi.advanceTimersByTime(1000))
    expect(mocks.driver).not.toHaveBeenCalled()
    personal.unmount()
    useAuthStore.setState({ user, isSimpleMode: true })
    show('/admin/users')
    act(() => vi.advanceTimersByTime(1000))
    expect(mocks.driver).not.toHaveBeenCalled()
  })

  it('waits for future targets and never starts inside an assistance view', () => {
    const view = show('/admin/users')
    act(() => vi.advanceTimersByTime(1000))
    expect(mocks.setSteps.mock.calls[0][0][16].element).toBe('[data-tour="account-form-submit"]')
    expect(mocks.driver).toHaveBeenCalledWith(expect.objectContaining({ waitForElement: 8000 }))
    expect(mocks.destroy).not.toHaveBeenCalled()
    view.unmount()
    expect(mocks.destroy).toHaveBeenCalled()
    expect(localStorage.getItem('admin_guide_7_admin_v4_interactive')).toBeNull()
    mocks.driver.mockClear()
    adminSupportContext.value = { userId: 9, actorId: 7 }
    show('/admin/users')
    act(() => vi.advanceTimersByTime(1000))
    expect(mocks.driver).not.toHaveBeenCalled()
  })

  it('replay clears the current portal key and starts a fresh tour', () => {
    window.history.pushState({}, '', '/admin/users')
    localStorage.setItem('admin_guide_7_admin_v4_interactive', 'true')
    show('/admin/users')
    act(() => replayOnboarding())
    expect(localStorage.getItem('admin_guide_7_admin_v4_interactive')).toBeNull()
    act(() => vi.advanceTimersByTime(0))
    expect(mocks.drive).toHaveBeenCalledOnce()
  })
})
