import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ProfileInfoCard from '../ProfileInfoCard'
import type { User } from '@/types'

vi.mock('../ProfileAvatarCard', () => ({ default: () => <div data-testid="avatar-card" /> }))
vi.mock('../ProfileEditForm', () => ({ default: () => <div data-testid="edit-form" /> }))
vi.mock('../ProfileIdentityBindingsSection', () => ({ default: () => <div data-testid="bindings-section" /> }))
const translate = vi.hoisted(() => (key: string, params?: Record<string, string>) => {
  if (key === 'profile.accountBalance') return 'Account Balance'
  if (key === 'profile.concurrencyLimit') return 'Concurrency Limit'
  if (key === 'profile.memberSince') return 'Member Since'
  if (key === 'profile.administrator') return 'Administrator'
  if (key === 'profile.user') return 'User'
  if (key === 'profile.authBindings.providers.email') return 'Email'
  if (key === 'profile.authBindings.providers.linuxdo') return 'LinuxDo'
  if (key === 'profile.authBindings.providers.wechat') return 'WeChat'
  if (key === 'profile.authBindings.providers.oidc') return params?.providerName || 'OIDC'
  if (key === 'profile.authBindings.source.avatar') return `Avatar synced from ${params?.providerName || 'provider'}`
  if (key === 'profile.authBindings.source.username') return `Username synced from ${params?.providerName || 'provider'}`
  return key
})
vi.mock('i18next', () => ({
  default: { t: translate, resolvedLanguage: 'en', language: 'en', on: vi.fn(), off: vi.fn() },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: translate }) }))

function createUser(overrides: Partial<User> = {}): User {
  return {
    id: 5, username: 'alice', email: 'alice@example.com', avatar_url: null, role: 'user', balance: 10,
    concurrency: 2, status: 'active', allowed_groups: null, balance_notify_enabled: true,
    balance_notify_threshold: null, balance_notify_extra_emails: [],
    created_at: '2026-04-20T00:00:00Z', updated_at: '2026-04-20T00:00:00Z',
    ...overrides,
  }
}

describe('ProfileInfoCard', () => {
  it('renders basic account information inside the overview shell', () => {
    render(<ProfileInfoCard user={createUser()} />)
    expect(screen.getByText('alice@example.com')).toBeInTheDocument()
    expect(screen.getByText('alice')).toBeInTheDocument()
    expect(screen.getByText('User')).toBeInTheDocument()
    expect(screen.getByTestId('profile-basics-panel')).toBeInTheDocument()
    expect(screen.getByTestId('profile-auth-bindings-panel')).toBeInTheDocument()
  })

  it('renders third-party source hints from profile sources', () => {
    render(<ProfileInfoCard user={createUser({
      avatar_url: 'https://cdn.example.com/linuxdo.png',
      profile_sources: {
        avatar: { provider: 'linuxdo', source: 'linuxdo' },
        username: { provider: 'linuxdo', source: 'linuxdo' },
      },
    })} />)
    expect(screen.getAllByText('Avatar synced from LinuxDo').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Username synced from LinuxDo').length).toBeGreaterThan(0)
  })

  it('uses the configured OIDC provider name in source hints', () => {
    render(<ProfileInfoCard user={createUser({
      profile_sources: { username: { provider: 'oidc', source: 'oidc' } },
    })} oidcProviderName="ExampleID" />)
    expect(screen.getAllByText('Username synced from ExampleID').length).toBeGreaterThan(0)
  })

  it('does not display synthetic oauth-only emails as a real bound email', () => {
    const { container } = render(<ProfileInfoCard user={createUser({
      email: 'legacy-user@oidc-connect.invalid',
      email_bound: false,
      auth_bindings: { email: { bound: false } },
    })} />)
    expect(container.textContent).not.toContain('legacy-user@oidc-connect.invalid')
  })

  it('does not display synthetic oauth-only emails when legacy identity bindings mark email unbound', () => {
    const { container } = render(<ProfileInfoCard user={createUser({
      email: 'legacy-user@wechat-connect.invalid',
      identity_bindings: { email: { bound: false } },
    })} />)
    expect(container.textContent).not.toContain('legacy-user@wechat-connect.invalid')
  })

  it('renders the approved overview hero and two-column content shell', () => {
    render(<ProfileInfoCard user={createUser()} />)
    expect(screen.getByTestId('profile-overview-hero')).toHaveTextContent('alice@example.com')
    expect(screen.getByTestId('profile-overview-metric-balance')).toHaveTextContent('Account Balance')
    expect(screen.getByTestId('profile-overview-metric-concurrency')).toHaveTextContent('Concurrency Limit')
    expect(screen.getByTestId('profile-overview-metric-member-since')).toHaveTextContent('Member Since')
    const hero = screen.getByTestId('profile-overview-hero')
    expect(hero.querySelector('.h-16.w-16')).toBeInTheDocument()
    const metrics = screen.getByTestId('profile-overview-metric-balance').parentElement
    expect(metrics?.parentElement).toBe(hero.querySelector('.section-body'))
    expect(document.querySelector('[data-testid="profile-info-summary-grid"]')).toBeNull()
    expect(screen.getByTestId('profile-main-column')).toBeInTheDocument()
    expect(screen.getByTestId('profile-side-column')).toBeInTheDocument()
    expect(screen.getByTestId('profile-side-column')).not.toBeVisible()
    expect(screen.getByTestId('profile-basics-panel')).toBeInTheDocument()
    expect(screen.getByTestId('profile-auth-bindings-panel')).toBeInTheDocument()
  })

  it('shows group-scoped balances with each batch expiry in the overview hero', () => {
    render(<ProfileInfoCard user={createUser()} groupBalances={[
      {
        group_id: 5,
        group_name: 'GPT-5.2 旗舰池',
        available_balance: 35.5,
        grants: [
          { available_balance: 10, expires_at: '2026-12-31T06:59:40Z' },
          { available_balance: 25.5, expires_at: null },
        ],
      },
    ]} />)
    const section = screen.getByTestId('profile-group-balances')
    expect(section).toHaveTextContent('GPT-5.2 旗舰池')
    expect(section).toHaveTextContent('$35.50')
    expect(section).toHaveTextContent('$10.00')
    expect(section).toHaveTextContent('$25.50')
    expect(section).toHaveTextContent('redeem.expiresAtLabel')
    expect(section).toHaveTextContent('redeem.permanentBalance')
  })
})
