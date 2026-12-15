import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { initI18n, setLocale } from '@/i18n'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { AppHeader } from '@/app/AppHeader'

// Shared tools move exactly once at the 1000px content-width boundary. Invalid
// documentation URLs produce no link. Menus return focus on Escape, exclude
// personal balances in management and never log out while navigating tools.
vi.mock('@/components/common/SubscriptionProgressMini', () => ({
  SubscriptionProgressMini: ({ inline }: { inline: boolean }) => <span data-testid="subscription" data-inline={inline} />,
}))
const settings = { doc_url: 'https://example.test/docs', model_plaza_enabled: true, subscription_enabled: true, contact_info: 'Help desk' }
const logout = vi.fn()
let resize: (width: number) => void
beforeAll(async () => { await initI18n(); await setLocale('en') })
beforeEach(() => {
  useAuthStore.setState({ user: { id: 7, role: 'admin', username: 'Alex', email: 'alex@example.test', balance: 2, frozen_balance: 1.5 } as never, isAdmin: true, isSimpleMode: false, logout })
  useAppStore.setState({ cachedPublicSettings: settings as never })
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: (entries: unknown[]) => void) {
      resize = width => act(() => callback([{ contentRect: { width } }]))
    }
    observe() {}
    disconnect() {}
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('header tools in the fluid workspace', () => {
  it('moves tools into the menu at narrow widths and restores them when space returns', () => {
    render(<MemoryRouter initialEntries={['/dashboard']}><AppHeader /></MemoryRouter>)
    const trigger = screen.getByRole('button', { name: 'User menu' })
    resize(1000)
    expect(screen.getAllByRole('combobox')).toHaveLength(1)
    expect(screen.getByTestId('subscription')).toHaveAttribute('data-inline', 'false')
    expect(screen.getByText('$3.50')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Announcements' })).toBeInTheDocument()
    resize(999)
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.queryByTestId('subscription')).toBeNull()
    expect(screen.getByRole('heading')).toHaveTextContent('Dashboard')
    trigger.focus()
    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    const menu = within(document.querySelector<HTMLElement>('.header-user-dropdown')!)
    expect(menu.getByTestId('subscription')).toHaveAttribute('data-inline', 'true')
    expect(menu.getByRole('link', { name: 'Docs' })).toHaveAttribute('href', 'https://example.test/docs')
    expect(menu.getByRole('link', { name: 'Model Plaza' })).toHaveAttribute('href', '/model-plaza?embedded=1')
    expect(menu.getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/profile')
    expect(menu.getByRole('link', { name: 'API Keys' })).toHaveAttribute('href', '/keys')
    expect(menu.getByText('Help desk')).toBeInTheDocument()
    const locale = menu.getByRole('combobox')
    locale.focus()
    fireEvent.keyDown(locale, { key: 'Escape' })
    expect(trigger).toHaveFocus()
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(document.querySelector('.header-user-dropdown')).toBeNull()
    resize(1200)
    expect(screen.getAllByRole('combobox')).toHaveLength(1)
    expect(screen.getAllByTestId('subscription')).toHaveLength(1)
    expect(logout).not.toHaveBeenCalled()
  })
  it('keeps shared tools and logout in the admin console without personal widgets', () => {
    render(<MemoryRouter initialEntries={['/admin/dashboard']}><AppHeader /></MemoryRouter>)
    expect(screen.queryByRole('button', { name: 'Announcements' })).toBeNull()
    expect(screen.queryByTestId('subscription')).toBeNull()
    expect(screen.queryByText('$2.00')).toBeNull()
    expect(screen.getByRole('link', { name: 'Docs' })).toHaveAttribute('href', 'https://example.test/docs')
    expect(screen.getAllByRole('combobox')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'User menu' }))
    expect(screen.queryByRole('link', { name: 'Profile' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'API Keys' })).toBeNull()
    expect(screen.getByRole('link', { name: 'GitHub' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Restart Onboarding Tour' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Logout' })).toHaveClass('text-red-600')
    expect(screen.getByRole('link', { name: 'Model Plaza' })).toBeInTheDocument()
  })
  it('omits invalid documentation links and hides replay in simple mode', () => {
    useAuthStore.setState({ isSimpleMode: true })
    useAppStore.setState({ cachedPublicSettings: { doc_url: 'invalid url' } as never })
    render(<MemoryRouter initialEntries={['/admin/dashboard']}><AppHeader /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: 'User menu' }))
    expect(screen.queryByRole('link', { name: 'Docs' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Restart Onboarding Tour' })).toBeNull()
  })
})
