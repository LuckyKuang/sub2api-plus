import { act, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PublicSettings } from '@/types'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { Protected } from '../index'

vi.mock('@/app/AppShell', () => ({ AppShell: () => <span>allowed</span> }))
const load = vi.fn()
function Location() { return <span>{useLocation().pathname}</span> }
function visit(path: string, admin = false, settings?: Partial<PublicSettings>) {
  useAuthStore.setState({ isAuthenticated: true, isAdmin: admin, isSimpleMode: false })
  useAppStore.setState({ cachedPublicSettings: settings as PublicSettings ?? null,
    publicSettingsLoaded: !!settings, publicSettingsLoading: false, fetchPublicSettings: load })
  render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path={path} element={<Protected admin={path.startsWith('/admin/')} />} />
    <Route path="*" element={<Location />} />
  </Routes></MemoryRouter>)
}
function loaded(settings: Partial<PublicSettings>) {
  useAppStore.setState({ cachedPublicSettings: settings as PublicSettings, publicSettingsLoaded: true })
  return settings
}

// legacy feature guard: success, failed/unknown settings, opt-in and opt-out flags,
// admin vs user redirect destinations, and exactly one read when required.
describe('feature route guard', () => {
  beforeEach(() => { load.mockReset().mockResolvedValue(null) })
  it.each([['v1', false], ['v1', true], ['v2', false], ['v2', true], ['v3', false], ['v3', true]] as const)(
    'guards the actual monitor route for mode %s and admin %s', async (mode, admin) => {
      load.mockImplementation(async () => loaded({ channel_monitor_enabled: true, channel_monitor_mode: mode }))
      visit('/monitor', admin)
      expect(await screen.findByText('allowed')).toBeVisible()
      expect(load).toHaveBeenCalledOnce()
    })
  it('blocks a monitor route when settings are disabled or unavailable', async () => {
    visit('/monitor')
    expect(await screen.findByText('/dashboard')).toBeVisible()
  })
  it('refreshes an already cached mode before entering the monitor route', async () => {
    load.mockImplementation(async () => loaded({ channel_monitor_enabled: true, channel_monitor_mode: 'v2' }))
    visit('/monitor', false, { channel_monitor_enabled: true, channel_monitor_mode: 'v3' })
    expect(await screen.findByText('allowed')).toBeVisible()
    expect(load).toHaveBeenCalledWith(true)
  })
  it('waits for the first public-settings request before deciding payment access', async () => {
    let finish!: () => void
    load.mockImplementation(() => new Promise(resolve => { finish = () => resolve(loaded({ payment_enabled: true })) }))
    visit('/purchase')
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('allowed')).toBeNull()
    await act(async () => finish())
    expect(await screen.findByText('allowed')).toBeVisible()
  })
  it.each([undefined, false, true])('requires explicit promo-code enablement (%s)', async enabled => {
    load.mockImplementation(async () => enabled === undefined ? null : loaded({ promo_code_enabled: enabled }))
    visit('/admin/promo-codes', true)
    expect(await screen.findByText(enabled ? 'allowed' : '/admin/settings')).toBeVisible()
    expect(load).toHaveBeenCalledOnce()
  })
  const features = [
    ['payment', '/purchase', { payment_enabled: false }, '/dashboard'],
    ['risk control', '/admin/risk-control', { risk_control_enabled: false }, '/admin/settings'],
    ['ip access control', '/admin/ip-access-control', { global_ip_access_control_enabled: false }, '/admin/settings'],
    ['subscription', '/subscriptions', { subscription_enabled: false }, '/dashboard'],
  ] as const
  it.each(features)('does not treat a failed %s settings load as explicitly disabled', async (_name, path) => {
    visit(path, path.startsWith('/admin/'))
    expect(await screen.findByText('allowed')).toBeVisible()
    expect(load).toHaveBeenCalledOnce()
    expect(useAppStore.getState().publicSettingsLoaded).toBe(false)
  })
  it.each(features)('redirects when loaded settings explicitly disable %s', async (_name, path, settings, target) => {
    visit(path, path.startsWith('/admin/'), settings)
    expect(await screen.findByText(target)).toBeVisible()
    expect(load).not.toHaveBeenCalled()
  })
  it('does not redirect a user without an async-capable key away from the image task page', () => {
    visit('/image-tasks')
    expect(screen.getByText('allowed')).toBeVisible()
    expect(load).not.toHaveBeenCalled()
  })
})
describe('subscription route guard (opt-out flag)', () => {
  it.each([['missing key', {}], ['explicit true', { subscription_enabled: true }]] as const)(
    'lets /subscriptions through when the flag is %s', async (_name, settings) => {
      visit('/subscriptions', false, settings)
      expect(await screen.findByText('allowed')).toBeVisible()
    })
  it('sends admins to the admin dashboard when subscriptions are disabled', async () => {
    visit('/subscriptions', true, { subscription_enabled: false })
    expect(await screen.findByText('/admin/dashboard')).toBeVisible()
  })
})
