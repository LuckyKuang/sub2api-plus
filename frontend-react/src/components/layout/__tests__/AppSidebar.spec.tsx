import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { initI18n, setLocale } from '@/i18n'
import { useAppStore } from '@/stores/app'
import { useAdminSettingsStore } from '@/stores/adminSettings'
import { useAuthStore } from '@/stores/auth'
import { useAdminSupportViewStore } from '@/stores/adminSupportView'
import { adminSupportContext, consumeSupportExit, setAdminSupportContext, supportTransitioning } from '@/utils/adminSupportContext'
import { AppSidebar } from '../AppSidebar'

// Portal-specific navigation and feature switches. Equal account names must
// remain distinct by ID. A failed directory read cannot replace auth. Cover
// collapsed groups, scroll restoration, custom SVG colors and translated labels.
vi.mock('@/api/imageTasks', () => ({ getImageTaskModes: async () => ({}) }))
vi.mock('@/app/prefetch', () => ({ prefetchRoute: vi.fn() }))
const actor = { id: 1, username: 'Taylor', email: 'self@example.test', role: 'admin', status: 'active' }
const profile = { ...actor, id: 42, role: 'user', email: 'target@example.test' }
const settings = { payment_enabled: true, subscription_enabled: true, channel_monitor_enabled: true }
const configure = (values: object) => useAppStore.setState({ cachedPublicSettings: { ...settings, ...values } as never })
function Path() { return <output>{useLocation().pathname}</output> }
function mount(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><AppSidebar /><Path /></MemoryRouter></QueryClientProvider>)
}
beforeAll(async () => { await initI18n(); await setLocale('en') })
beforeEach(() => {
  vi.spyOn(window, 'matchMedia').mockImplementation(query => ({ matches: query === '(min-width: 1024px)', media: query, addEventListener() {}, removeEventListener() {} }) as MediaQueryList)
  useAuthStore.setState({ isAdmin: true, isAuthenticated: true, user: actor as never, isSimpleMode: false })
  useAppStore.setState({ siteName: 'Gateway', publicSettingsLoaded: true, siteLogo: '/brand.svg', sidebarCollapsed: false, sidebarScrollTop: 0, currentVersion: '1.0.0', fetchVersion: vi.fn() })
  configure({})
  useAdminSettingsStore.setState({ paymentEnabled: true, fetch: vi.fn().mockResolvedValue(undefined), customMenuItems: [] })
  useAdminSupportViewStore.setState({ accounts: [profile] as never, accountsLoaded: true, accountsError: '', target: null })
})

describe('AppSidebar admin console and user portal separation', () => {
  it('renders the admin console without personal menus and with a user portal entry', () => {
    renderSidebar()
    expect(screen.getByRole('link', { name: 'Gateway' })).toHaveAttribute('href', '/admin/dashboard')
    expect(screen.getByRole('img', { name: 'Logo' })).toHaveAttribute('src', '/brand.svg')
    expect(screen.getByText('v1.0.0')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Accounts' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'API Keys' })).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Account view' })).toBeNull()
    expect(screen.getByRole('button', { name: 'User Portal' })).toBeInTheDocument()
  })
  it('places the portal switch directly above the theme toggle', () => {
    renderSidebar()
    const footer = within(document.querySelector<HTMLElement>('.sidebar-footer')!)
    const [portal, theme, collapse] = footer.getAllByRole('button')
    expect(portal).toHaveAccessibleName('User Portal')
    expect(theme).toHaveAccessibleName('Dark Mode')
    expect(theme).not.toHaveAttribute('title')
    expect(collapse).toHaveAccessibleName('Collapse')
  })
  it('mounts the account selector only in the administrator user portal and keeps target navigation scoped', () => {
    mount('/admin/support/users/42/orders')
    expect(screen.getByRole('link', { name: 'My Orders' })).toHaveAttribute('href', '/admin/support/users/42/orders')
    expect(screen.getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/admin/support/users/42/profile')
    expect(screen.getByRole('combobox', { name: 'Account view' })).toHaveTextContent('Read-only assistance · #42')
    expect(screen.queryByText('v1.0.0')).toBeNull()
    expect(screen.getByRole('button', { name: 'Back to Admin' })).toBeInTheDocument()
  })
  it('clears assistance when entering the user portal and returns through the admin console', async () => {
    renderSidebar()
    fireEvent.click(screen.getByRole('button', { name: 'User Portal' }))
    await screen.findByText('/dashboard')
    expect(screen.getByRole('link', { name: 'Gateway' })).toHaveAttribute('href', '/dashboard')
    expect(screen.getByRole('combobox', { name: 'Account view' })).toHaveTextContent('You · #1')
    fireEvent.click(screen.getByRole('button', { name: 'Back to Admin' }))
    await screen.findByText('/admin/dashboard')
    expect(useAuthStore.getState().user).toEqual(actor)
  })
})

function renderSidebar() { return mount('/admin/dashboard') }
describe('AppSidebar collapsible groups', () => {
  it('lets the user collapse a group even while a child route is active', () => {
    mount('/admin/orders/plans')
    const group = screen.getByRole('button', { name: 'Orders' })
    expect(group).toHaveAttribute('aria-expanded', 'true')
    expect(group).not.toHaveClass('sidebar-link-active')
    expect(document.querySelector('[href="/admin/orders/plans"]')).toHaveClass('sidebar-link-active')
    expect(document.querySelector('[href="/admin/orders"]')).not.toHaveClass('sidebar-link-active')
    fireEvent.click(group)
    expect(group).toHaveClass('sidebar-link-active')
    expect(group).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(screen.getByRole('button', { name: 'Collapse' }))
    fireEvent.click(group)
    expect(group).toHaveAttribute('aria-expanded', 'true')
    expect(useAppStore.getState().sidebarCollapsed).toBe(false)
  })
})
describe('AppSidebar scroll position persistence', () => {
  it('restores scroll position on mount', () => {
    const first = renderSidebar()
    screen.getByRole('navigation').scrollTop = 170
    first.unmount()
    expect(useAppStore.getState().sidebarScrollTop).toBe(170)
    renderSidebar()
    expect(screen.getByRole('navigation').scrollTop).toBe(170)
  })
})
describe('AppSidebar subscription feature flag', () => {
  it('gates the My Subscriptions entry behind the subscription public-settings flag', () => {
    mount('/dashboard')
    expect(screen.getByRole('link', { name: 'My Subscriptions' })).toBeInTheDocument()
    act(() => configure({ subscription_enabled: false }))
    expect(screen.queryByRole('link', { name: 'My Subscriptions' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Recharge' })).toBeInTheDocument()
  })
  it('also hides the admin Subscription Management entry on recharge-only sites', () => {
    renderSidebar()
    expect(screen.getByRole('link', { name: 'Subscriptions' })).toBeInTheDocument()
    act(() => configure({ subscription_enabled: false }))
    expect(screen.queryByRole('link', { name: 'Subscriptions' })).toBeNull()
  })
  it('derives the purchase entry label from the site billing mode', () => {
    mount('/dashboard')
    expect(screen.getByRole('link', { name: 'Recharge / Subscription' })).toHaveAttribute('href', '/purchase')
    act(() => configure({ payment_balance_disabled: true }))
    expect(screen.getByRole('link', { name: 'Subscription' })).toHaveAttribute('href', '/purchase')
    act(() => configure({ payment_enabled: false }))
    expect(document.querySelector('[href="/purchase"]')).toBeNull()
  })
})
describe('ordinary-user monitor navigation', () => {
  it('retains the user entry across mode changes and hides it when disabled', () => {
    useAuthStore.setState({ isAdmin: false, user: profile as never })
    mount('/dashboard')
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Back to Admin' })).toBeNull()
    const link = () => document.querySelector('a[href="/monitor"]')
    const initial = link()?.textContent
    expect(link()).toBeInTheDocument()
    act(() => configure({ channel_monitor_mode: 'v2' }))
    expect(link()).toHaveTextContent(initial!)
    act(() => configure({ channel_monitor_mode: 'v3' }))
    expect(link()).not.toHaveTextContent(initial!)
    act(() => configure({ channel_monitor_enabled: false }))
    expect(link()).toBeNull()
  })
})
describe('AppSidebar MCP entry', () => {
  it('uses the MCP logo and shows the entry only when the deployment enables MCP', () => {
    mount('/dashboard')
    expect(document.querySelector('a[href="/settings/mcp"]')).toBeNull()
    act(() => configure({ mcp_enabled: true }))
    expect(document.querySelector('a[href="/settings/mcp"] svg')).toBeInTheDocument()
  })
})
describe('administrator support account selector', () => {
  it('defaults to the authenticated administrator and navigates without replacing auth state', async () => {
    mount('/orders')
    const selector = screen.getByRole('combobox', { name: 'Account view' })
    expect(selector).toHaveTextContent('You · #1')
    fireEvent.click(selector)
    const list = await screen.findByRole('listbox')
    expect(within(list).getAllByRole('option')).toHaveLength(2)
    fireEvent.change(within(list).getByRole('textbox'), { target: { value: '#42' } })
    expect(within(list).getAllByRole('option')).toHaveLength(1)
    fireEvent.click(within(list).getByText('target@example.test · #42'))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('/admin/support/users/42/orders'))
    expect(selector).toHaveTextContent('Read-only assistance · #42')
    expect(useAuthStore.getState().user).toEqual(actor)
  })
  // A return to self holds the old read-only target until navigation settles.
  // No auth replacement or one-shot exit request may leak past that transition.
  it('locks the old page during a target switch instead of clearing the context early', async () => {
    const target = { actorId: 1, userId: 42 }
    setAdminSupportContext(target)
    const changes: Array<[boolean, number | undefined]> = []
    const stop = supportTransitioning.subscribe(() => changes.push([supportTransitioning.value, adminSupportContext.value?.userId]))
    try {
      mount('/admin/support/users/42/orders')
      fireEvent.click(screen.getByRole('combobox'))
      const list = await screen.findByRole('listbox')
      fireEvent.click(within(list).getByText('self@example.test · #1'))
      expect(supportTransitioning.value).toBe(true)
      expect(adminSupportContext.value).toEqual(target)
      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('/orders'))
      await waitFor(() => expect(supportTransitioning.value).toBe(false))
      expect(changes).toEqual([[true, 42], [false, 42]])
      expect(consumeSupportExit()).toBe(false)
      expect(useAuthStore.getState().user).toEqual(actor)
    } finally { stop(); act(() => setAdminSupportContext(null)) }
  })
  it('identifies the selected account by id so equal display names stay distinct', () => {
    mount('/admin/support/users/42/profile')
    expect(screen.getByRole('combobox')).toHaveTextContent('TaylorRead-only assistance · #42')
    expect(screen.getByRole('combobox')).not.toHaveTextContent('You · #1')
  })
})
