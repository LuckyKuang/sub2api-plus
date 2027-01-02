import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAdminComplianceStore } from '@/stores/adminCompliance'
import { useAnnouncementStore } from '@/stores/announcements'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { useSubscriptionStore } from '@/stores/subscriptions'
import { SessionEffects } from './SessionEffects'

const api = vi.hoisted(() => ({ getStatus: vi.fn(), accept: vi.fn(), list: vi.fn(), subscriptions: vi.fn() }))
vi.mock('@/api/admin/compliance', () => ({ default: api }))
vi.mock('@/api/announcements', () => ({ default: { list: api.list } }))
vi.mock('@/api/subscriptions', () => ({ default: {}, getActiveSubscriptions: api.subscriptions }))
vi.mock('@/i18n', async original => ({ ...await original<typeof import('@/i18n')>(), getLocale: () => 'en' }))
vi.mock('react-i18next', async original => ({ ...await original<typeof import('react-i18next')>(), useTranslation: () => ({ i18n: { language: 'en' }, t: (key: string) => key }) }))

// Session boundaries: a new login triggers one delayed forced refresh. Logout
// cancels refresh and polling. A compliance event must beat any old status,
// reject mismatched phrases, survive a failed submission and ignore late replies.
function login(admin = false) {
  useAuthStore.setState({ user: { id: 76, role: admin ? 'admin' : 'user' } as never, isAdmin: admin, isAuthenticated: true })
}
function logout() {
  useAuthStore.setState({ isAuthenticated: false, isAdmin: false, user: null })
}
function mount() {
  render(<MemoryRouter><SessionEffects /></MemoryRouter>)
}
const required = () => window.dispatchEvent(new CustomEvent('admin-compliance-required', { detail: { version: 'test', ack_phrase_en: 'I accept' } }))
beforeEach(() => {
  vi.resetAllMocks()
  logout()
  api.list.mockResolvedValue([])
  api.subscriptions.mockResolvedValue([{ id: 3, status: 'active' }])
  api.getStatus.mockResolvedValue({ required: false })
  useAppStore.setState({ cachedPublicSettings: { subscription_enabled: false } as never, toasts: [] })
})
afterEach(() => {
  cleanup()
  useSubscriptionStore.getState().clear()
  useAnnouncementStore.getState().reset()
  useAdminComplianceStore.getState().reset()
  vi.useRealTimers()
})

describe('session effects', () => {
  it('refreshes announcements once at login and forces a second read after 3 seconds', async () => {
    vi.useFakeTimers()
    mount()
    expect(api.list).not.toHaveBeenCalled()
    await act(async () => login())
    expect(api.list).toHaveBeenCalledOnce()
    await act(async () => vi.advanceTimersByTimeAsync(2999))
    expect(api.list).toHaveBeenCalledOnce()
    await act(async () => vi.advanceTimersByTimeAsync(1))
    expect(api.list).toHaveBeenCalledTimes(2)
    await act(async () => vi.advanceTimersByTimeAsync(3000))
    expect(api.list).toHaveBeenCalledTimes(2)
  })
  it('cancels the login refresh and subscription polling on logout', async () => {
    vi.useFakeTimers()
    mount()
    await act(async () => login())
    expect(api.subscriptions).not.toHaveBeenCalled()
    await act(async () => useAppStore.setState({ cachedPublicSettings: { subscription_enabled: true } as never }))
    expect(api.subscriptions).toHaveBeenCalledOnce()
    expect(useSubscriptionStore.getState().activeSubscriptions).toHaveLength(1)
    act(logout)
    await act(async () => vi.advanceTimersByTimeAsync(600000))
    expect(api.list).toHaveBeenCalledOnce()
    expect(api.subscriptions).toHaveBeenCalledOnce()
    expect(useSubscriptionStore.getState().activeSubscriptions).toEqual([])
  })
  it('ignores compliance events outside an administrator session', async () => {
    login()
    await act(async () => mount())
    act(() => { required() })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.getStatus).not.toHaveBeenCalled()
    expect(api.accept).not.toHaveBeenCalled()
  })
  it('keeps a 423 challenge open through stale status and rejection, then accepts only the matching phrase', async () => {
    const pending = Promise.withResolvers<object>()
    api.getStatus.mockReturnValueOnce(pending.promise)
    api.accept.mockRejectedValueOnce(new Error('retry')).mockResolvedValueOnce({ required: false })
    login(true)
    mount()
    await act(async () => { required(); pending.resolve({ required: false }) })
    const input = screen.getByLabelText('adminCompliance.inputLabel')
    const submit = screen.getByText('adminCompliance.accept').closest('button')!
    fireEvent.change(input, { target: { value: 'i accept' } })
    fireEvent.keyUp(input, { key: 'Enter' })
    expect(submit).toBeDisabled()
    expect(screen.getByText('adminCompliance.inputMismatch')).toBeVisible()
    expect(api.accept).not.toHaveBeenCalled()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByRole('dialog')).toBeVisible()
    fireEvent.change(input, { target: { value: ' I accept ' } })
    await act(async () => { fireEvent.click(submit) })
    expect(api.accept).toHaveBeenCalledExactlyOnceWith({ phrase: 'I accept', language: 'en' })
    expect(screen.getByRole('dialog')).toBeVisible()
    expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'error', message: 'retry' })
    await act(async () => { fireEvent.click(submit) })
    expect(api.accept).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'success', message: 'adminCompliance.accepted' })
  })
  it('clears the challenge on logout and suppresses a late acceptance', async () => {
    const result = Promise.withResolvers<object>()
    api.accept.mockReturnValueOnce(result.promise)
    login(true)
    await act(async () => mount())
    act(() => { required() })
    fireEvent.change(screen.getByLabelText('adminCompliance.inputLabel'), { target: { value: 'I accept' } })
    fireEvent.click(screen.getByText('adminCompliance.accept'))
    expect(api.accept).toHaveBeenCalledOnce()
    act(logout)
    await act(async () => result.resolve({ required: false }))
    expect(useAdminComplianceStore.getState().status).toBeNull()
    expect(useAppStore.getState().toasts).toEqual([])
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
