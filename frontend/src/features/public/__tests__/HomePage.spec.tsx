import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import type { PublicSettings } from '@/types'
import { renderPage } from './helpers'
import HomePage from '../HomePage'

// legacy HomeView renders a usable default during loading and configuration
// failures. Custom content takes priority over compact mode. Auth and model
// plaza policy determine destinations. A cached configuration is not fetched
// again and a missing configuration must not enable private links.
describe('HomeView compact mode', () => {
  const fetchPublicSettings = vi.fn().mockResolvedValue(null)
  const checkAuth = vi.fn()
  beforeEach(() => {
    vi.clearAllMocks()
    useAuthStore.setState({ isAuthenticated: false, isAdmin: false, user: null, checkAuth })
    useAppStore.setState({ siteName: 'Fallback site', siteLogo: '', cachedPublicSettings: null, publicSettingsLoaded: false, fetchPublicSettings })
  })
  async function home(overrides: Partial<PublicSettings> = {}) {
    useAppStore.setState({
      cachedPublicSettings: { site_name: 'Test site', site_subtitle: 'Test subtitle', ...overrides } as PublicSettings,
      publicSettingsLoaded: true,
    })
    return renderPage(<HomePage />, '/home')
  }
  const plaza = () => document.querySelector('a[href="/model-plaza"]')
  const destination = () => screen.getByTestId('compact-home').querySelector('main a')

  it('renders custom HTML ahead of compact mode', async () => {
    const view = await home({ compact_home_enabled: true, home_content: '<section id="custom-home">Custom home</section>' })
    expect(view.container.querySelector('#custom-home')).toHaveTextContent('Custom home')
    expect(screen.queryByTestId('compact-home')).toBeNull()
  })
  it('renders custom URL content ahead of compact mode', async () => {
    const view = await home({ compact_home_enabled: true, home_content: ' https://example.com/home ' })
    expect(view.container.querySelector('iframe')).toHaveAttribute('src', 'https://example.com/home')
    expect(screen.queryByTestId('compact-home')).toBeNull()
  })
  it('treats whitespace-only custom content as empty and selects compact mode', async () => {
    await home({ compact_home_enabled: true, home_content: ' \n\t ' })
    expect(screen.getByTestId('compact-home')).toHaveTextContent('Test site')
  })
  it.each([undefined, false])('selects the default home when compact mode is %s', async enabled => {
    const view = await home(enabled === undefined ? {} : { compact_home_enabled: enabled })
    expect(screen.queryByTestId('compact-home')).toBeNull()
    expect(view.container.querySelector('.terminal-container')).toBeInTheDocument()
  })
  it('links unauthenticated visitors to login', async () => {
    await home({ compact_home_enabled: true })
    expect(destination()).toHaveAttribute('href', '/login')
  })
  it('links authenticated users to their dashboard', async () => {
    useAuthStore.setState({ isAuthenticated: true })
    await home({ compact_home_enabled: true })
    expect(destination()).toHaveAttribute('href', '/dashboard')
  })
  it('links administrators to the admin dashboard', async () => {
    useAuthStore.setState({ isAuthenticated: true, isAdmin: true })
    await home({ compact_home_enabled: true })
    expect(destination()).toHaveAttribute('href', '/admin/dashboard')
    expect(checkAuth).toHaveBeenCalledOnce()
    expect(fetchPublicSettings).not.toHaveBeenCalled()
  })
  it('shows the model plaza link to anonymous visitors when public access is enabled', async () => {
    await home({ compact_home_enabled: true, model_plaza_enabled: true, model_plaza_require_auth: false })
    expect(plaza()).toBeVisible()
  })
  it('hides the model plaza link from anonymous visitors when sign-in is required', async () => {
    await home({ compact_home_enabled: true, model_plaza_enabled: true, model_plaza_require_auth: true })
    expect(plaza()).toBeNull()
  })
  it('shows the model plaza link to authenticated visitors when sign-in is required', async () => {
    useAuthStore.setState({ isAuthenticated: true })
    await home({ compact_home_enabled: true, model_plaza_enabled: true, model_plaza_require_auth: true })
    expect(plaza()).toBeVisible()
  })
  it('shows the model plaza link in the default home header', async () => {
    await home({ model_plaza_enabled: true, model_plaza_require_auth: false })
    expect(document.querySelector('header a[href="/model-plaza"]')).toBeVisible()
  })
  it('hides the model plaza link when the feature is disabled', async () => {
    await home({ compact_home_enabled: true, model_plaza_enabled: false, model_plaza_require_auth: false })
    expect(plaza()).toBeNull()
  })
  it('keeps the default login path and branding when public settings are unavailable', async () => {
    await renderPage(<HomePage />, '/home')
    expect(fetchPublicSettings).toHaveBeenCalledOnce()
    expect(screen.getByRole('heading', { name: 'Fallback site' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Get Started' })).toHaveAttribute('href', '/login')
    expect(plaza()).toBeNull()
    expect(document.querySelector('a[href="/register"]')).toBeNull()
  })
})
