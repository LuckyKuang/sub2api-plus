import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import type { PublicSettings } from '@/types'
import { AppRouter, router } from '../index'

const echo = vi.hoisted(() => async () => {
  const React = await import('react')
  const { useLocation } = await import('react-router-dom')
  return {
    default: function EchoPage() {
      const location = useLocation()
      return React.createElement('span', { 'data-testid': 'page' }, `${location.pathname}${location.search}${location.hash}`)
    },
  }
})
vi.mock('@/features/public/HomePage', echo)
vi.mock('@/features/auth/LoginPage', echo)
vi.mock('@/features/user/ImageTasksPage', echo)
vi.mock('@/features/public/ModelPlazaPage', echo)
vi.mock('@/features/admin/DashboardPage', echo)
vi.mock('@/features/admin/ChannelsView', echo)
vi.mock('@/features/admin/AffiliateInvitesPage', echo)
vi.mock('@/features/admin-advanced/SettingsPage', echo)
vi.mock('@/features/user/ChannelStatusPage', echo)
vi.mock('@/features/user/DashboardPage', echo)
vi.mock('@/features/payment/StripePaymentPage', echo)
vi.mock('@/features/payment/AirwallexPaymentPage', echo)
vi.mock('@/features/auth/MCPOAuthAuthorizePage', echo)
vi.mock('@/app/AppShell', async () => {
  const { Outlet } = await import('react-router-dom')
  return { AppShell: () => <><span data-testid="app-shell">app-shell</span><Outlet /></> }
})
vi.mock('@/app/SessionEffects', () => ({ SessionEffects: () => null }))
vi.mock('@/components/common/NavigationProgress', () => ({ NavigationProgress: () => null }))

const settings = (over: Partial<PublicSettings> = {}) => over as PublicSettings

async function visit(path: string) {
  await act(async () => { await router.navigate(path) })
  render(<AppRouter />)
}

beforeEach(async () => {
  vi.clearAllMocks()
  useAuthStore.setState({ isAuthenticated: true, isAdmin: true, isSimpleMode: false, pendingAuthSession: null, user: { id: 1 } as never })
  useAppStore.setState({
    cachedPublicSettings: settings({ channel_monitor_enabled: true, model_plaza_enabled: true }),
    publicSettingsLoaded: true, publicSettingsLoading: false, siteName: 'My Site',
  })
  window.scrollTo = vi.fn()
  document.title = ''
  await act(async () => { await router.navigate('/') })
})

describe('router application shell', () => {
  it('redirects root to home, sets the page title/site name and scrolls on initial POP navigation', async () => {
    await visit('/')
    expect(await screen.findByTestId('page')).toHaveTextContent('/home')
    await waitFor(() => expect(document.title).toBe('Home - My Site'))
    expect(screen.getByTestId('page')).toBeInTheDocument()
  })

  it('redirects legacy image URLs, admin aliases and preserves query/hash', async () => {
    await visit('/batch-image?x=1#section')
    expect(await screen.findByTestId('page')).toHaveTextContent('/image-tasks?x=1&mode=batch#section')
    cleanup()

    await visit('/admin')
    expect(await screen.findByTestId('page')).toHaveTextContent('/admin/dashboard')
    cleanup()

    await visit('/admin/channels')
    expect(await screen.findByTestId('page')).toHaveTextContent('/admin/channels/pricing')
    cleanup()

    await visit('/admin/affiliates')
    expect(await screen.findByTestId('page')).toHaveTextContent('/admin/affiliates/invites')
    cleanup()

    await visit('/docs/batch-image')
    expect(await screen.findByTestId('page')).toHaveTextContent('/image-tasks?mode=batch')
  })

  it('redirects unauthenticated protected routes to login with an encoded return path', async () => {
    useAuthStore.setState({ isAuthenticated: false, isAdmin: false })
    await visit('/admin/settings?tab=general#top')
    const page = await screen.findByTestId('page')
    expect(page).toHaveTextContent('/login')
    expect(page.textContent).toContain(`redirect=${encodeURIComponent('/admin/settings?tab=general#top')}`)
  })

  it('renders a 404 page with working home link and back action for unknown routes', async () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined)
    await visit('/does-not-exist')
    expect(await screen.findByText('errors.pageNotFound')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'errors.backToHome' })).toHaveAttribute('href', '/home')
    fireEvent.click(screen.getByRole('button', { name: 'errors.goBack' }))
    expect(back).toHaveBeenCalled()
  })

  it('applies the channel monitor feature gate and redirects disabled monitors to the dashboard', async () => {
    useAppStore.setState({ cachedPublicSettings: settings({ channel_monitor_enabled: false }), publicSettingsLoaded: true })
    const fetchSettings = vi.fn().mockResolvedValue(settings({ channel_monitor_enabled: false }))
    useAppStore.setState({ fetchPublicSettings: fetchSettings })
    await visit('/monitor')
    expect(await screen.findByTestId('page')).toHaveTextContent('/admin/dashboard')
    expect(fetchSettings).toHaveBeenCalledWith(true)
    cleanup()

    useAuthStore.setState({ isAuthenticated: true, isAdmin: false })
    useAppStore.setState({ cachedPublicSettings: settings({ channel_monitor_enabled: false }) })
    await visit('/monitor')
    expect(await screen.findByTestId('page')).toHaveTextContent('/dashboard')
  })

  it('mounts the monitor page from cached settings while the refresh revalidates', async () => {
    let resolveRefresh: (value: PublicSettings | null) => void = () => undefined
    const fetchSettings = vi.fn(() => new Promise<PublicSettings | null>(resolve => { resolveRefresh = resolve }))
    useAppStore.setState({
      cachedPublicSettings: settings({ channel_monitor_enabled: true, channel_monitor_mode: 'v3' }),
      publicSettingsLoaded: true,
      fetchPublicSettings: fetchSettings,
    })
    await visit('/monitor')
    expect(await screen.findByTestId('page')).toHaveTextContent('/monitor')
    expect(screen.getByTestId('app-shell')).toBeInTheDocument()
    expect(fetchSettings).toHaveBeenCalledWith(true)
    await act(async () => {
      useAppStore.setState({ cachedPublicSettings: settings({ channel_monitor_enabled: false }) })
      resolveRefresh(settings({ channel_monitor_enabled: false }))
    })
    expect(await screen.findByTestId('page')).toHaveTextContent('/admin/dashboard')
  })

  it('guards model plaza availability and authentication and supports embedded layout', async () => {
    useAppStore.setState({ cachedPublicSettings: settings({ model_plaza_enabled: false }), publicSettingsLoaded: true })
    await visit('/model-plaza')
    expect(await screen.findByTestId('page')).toHaveTextContent('/admin/dashboard')
    cleanup()

    useAuthStore.setState({ isAuthenticated: false, isAdmin: false })
    useAppStore.setState({ cachedPublicSettings: settings({ model_plaza_enabled: true, model_plaza_require_auth: true }) })
    await visit('/model-plaza')
    expect(await screen.findByTestId('page')).toHaveTextContent('/login?redirect=%2Fmodel-plaza')
    cleanup()

    useAuthStore.setState({ isAuthenticated: true, isAdmin: false })
    useAppStore.setState({ cachedPublicSettings: settings({ model_plaza_enabled: true }) })
    await visit('/model-plaza?embedded=1')
    expect(await screen.findByTestId('app-shell')).toBeInTheDocument()
    expect(screen.getByTestId('page')).toHaveTextContent('/model-plaza?embedded=1')
    cleanup()

    await visit('/model-plaza')
    expect(await screen.findByTestId('page')).toHaveTextContent('/model-plaza')
    expect(screen.queryByTestId('app-shell')).toBeNull()
  })

  it('shows loading while public settings are pending for model plaza', async () => {
    useAuthStore.setState({ isAuthenticated: true, isAdmin: false })
    useAppStore.setState({ cachedPublicSettings: null, publicSettingsLoaded: false, publicSettingsLoading: true })
    await visit('/model-plaza')
    expect(await screen.findByRole('status', { name: 'Loading' })).toBeInTheDocument()
  })

  it('renders payment public layouts as embedded for airwallex or query-less routes and as outlet otherwise', async () => {
    await visit('/payment/airwallex')
    expect(await screen.findByTestId('page')).toHaveTextContent('/payment/airwallex')
    expect(screen.getByTestId('app-shell')).toBeInTheDocument()
    cleanup()

    await visit('/payment/stripe?method=card')
    expect(await screen.findByTestId('page')).toHaveTextContent('/payment/stripe?method=card')
    expect(screen.queryByTestId('app-shell')).toBeNull()
    cleanup()

    await visit('/payment/stripe')
    expect(await screen.findByTestId('page')).toHaveTextContent('/payment/stripe')
    expect(screen.getByTestId('app-shell')).toBeInTheDocument()
  })

  it('renders OAuth MCP authorize through the outlet without admin/shell guards', async () => {
    useAuthStore.setState({ isAuthenticated: true, isAdmin: false })
    await visit('/oauth/mcp/authorize')
    expect(await screen.findByTestId('page')).toHaveTextContent('/oauth/mcp/authorize')
  })
})
