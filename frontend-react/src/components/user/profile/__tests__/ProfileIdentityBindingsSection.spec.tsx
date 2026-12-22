import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import userEvent from '@testing-library/user-event'
import ProfileIdentityBindingsSection from '../ProfileIdentityBindingsSection'
import { bindEmailIdentity, buildOAuthBindingStartURL, sendEmailBindingCode, startOAuthBinding, unbindAuthIdentity } from '@/api/user'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { deferred, renderUser, testSettings } from '@/features/user/__tests__/helpers'
import type { User } from '@/types'

vi.mock('@/lib/vueCompatServices', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/vueCompatServices')>(),
  useRoute: () => ({ fullPath: '/profile' }),
}))

vi.mock('@/api/user', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/user')>(),
  sendEmailBindingCode: vi.fn(),
  bindEmailIdentity: vi.fn(),
  unbindAuthIdentity: vi.fn(),
  startOAuthBinding: vi.fn(),
}))

function user(overrides: Partial<User> = {}): User {
  return {
    id: 7, username: 'alice', email: 'alice@example.com', role: 'user', balance: 10, concurrency: 2,
    status: 'active', balance_notify_enabled: true, balance_notify_threshold: null, balance_notify_extra_emails: [],
    created_at: '2026-04-20T00:00:00Z', updated_at: '2026-04-20T00:00:00Z', ...overrides,
  }
}
const email = () => screen.getByTestId('profile-binding-email-input') as HTMLInputElement
const code = () => screen.getByTestId('profile-binding-email-code-input') as HTMLInputElement
const password = () => screen.getByTestId('profile-binding-email-password-input') as HTMLInputElement
const sendCode = () => screen.getByTestId('profile-binding-email-send-code')
const submitEmail = () => screen.getByTestId('profile-binding-email-submit')

// Re-rendering through the raw root would drop the shared providers and remount
// the section, losing its draft state; keep the same tree and flush watchers.
async function rerenderSection(view: { rerender: (ui: ReactNode) => void }, ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } })
  await act(async () => {
    view.rerender(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route path="/custom/:id" element={ui} />
            <Route path="*" element={ui} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    )
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  useAppStore.setState({ cachedPublicSettings: { ...testSettings }, toasts: [] })
  vi.mocked(sendEmailBindingCode).mockResolvedValue(undefined)
  vi.mocked(bindEmailIdentity).mockResolvedValue(user({ email: 'new@example.com', email_bound: true }))
  vi.mocked(unbindAuthIdentity).mockResolvedValue(user({ linuxdo_bound: false }))
  vi.mocked(startOAuthBinding).mockResolvedValue(undefined)
})

// Profile binding requirements: provider capability gates are authoritative;
// email drafts survive same-account refreshes but reset across accounts; successful
// writes adopt the returned user, while failures preserve the draft and secrets.
describe('ProfileIdentityBindingsSection parity', () => {
  it('renders provider states and provider-specific bind actions', async () => {
    await renderUser(<ProfileIdentityBindingsSection user={user({ auth_bindings: { email: { bound: true }, linuxdo: { bound: true }, oidc: { bound: false }, wechat: false } })} linuxdoEnabled oidcEnabled oidcProviderName="ExampleID" wechatEnabled wechatOpenEnabled wechatMpEnabled={false} />)
    expect(screen.getByTestId('profile-binding-email-status')).toHaveTextContent('Bound')
    expect(screen.getByTestId('profile-binding-linuxdo-status')).toHaveTextContent('Bound')
    expect(screen.getByTestId('profile-binding-oidc-status')).toHaveTextContent('Not bound')
    expect(screen.getByTestId('profile-binding-oidc-action')).toHaveTextContent('Bind ExampleID')
    expect(screen.getByTestId('profile-binding-wechat-action')).toHaveTextContent('Bind WeChat')
  })

  it.each([
    { name: 'explicit open mode', settings: { wechat_oauth_enabled: true, wechat_oauth_open_enabled: true, wechat_oauth_mp_enabled: false }, props: { wechatEnabled: true, wechatOpenEnabled: true, wechatMpEnabled: false } },
    { name: 'legacy aggregate mode', settings: { wechat_oauth_enabled: true }, props: { wechatEnabled: true } },
  ])('starts the WeChat bind flow for the current profile page using $name', async ({ settings, props }) => {
    useAppStore.setState({ cachedPublicSettings: { ...testSettings, ...settings } as never })
    await renderUser(<ProfileIdentityBindingsSection user={user()} {...props} />, '/profile')
    fireEvent.click(screen.getByTestId('profile-binding-wechat-action'))
    await waitFor(() => expect(startOAuthBinding).toHaveBeenCalledTimes(1))
    const [provider, options] = vi.mocked(startOAuthBinding).mock.calls[0]!
    expect(provider).toBe('wechat')
    const url = buildOAuthBindingStartURL(provider, options)
    expect(url).toContain('/api/v1/auth/oauth/wechat/bind/start?')
    expect(url).toContain('mode=open')
    expect(url).toContain('intent=bind_current_user')
    expect(url).toContain('redirect=%2Fprofile')
  })

  it('hides WeChat bind outside the WeChat browser when only mp mode is configured', async () => {
    await renderUser(<ProfileIdentityBindingsSection user={user()} wechatEnabled wechatOpenEnabled={false} wechatMpEnabled />)
    expect(screen.queryByTestId('profile-binding-wechat-action')).not.toBeInTheDocument()
  })

  it('keeps WeChat bind visible with the legacy aggregate setting', async () => {
    await renderUser(<ProfileIdentityBindingsSection user={user()} wechatEnabled />)
    expect(screen.getByTestId('profile-binding-wechat-action')).toBeInTheDocument()
  })

  it('uses explicit cached WeChat capabilities instead of legacy prop fallbacks', async () => {
    useAppStore.setState({ cachedPublicSettings: { ...testSettings, wechat_oauth_enabled: false, wechat_oauth_open_enabled: true, wechat_oauth_mp_enabled: false } as never })
    await renderUser(<ProfileIdentityBindingsSection user={user()} wechatEnabled={false} />)
    expect(screen.getByTestId('profile-binding-wechat-action')).toBeInTheDocument()
  })

  it('sends an email code and binds the address from the profile card', async () => {
    vi.mocked(bindEmailIdentity).mockResolvedValueOnce(user({ email: 'bound@example.com', email_bound: true }))
    const u = userEvent.setup()
    const initial = user({ email: 'legacy@linuxdo-connect.invalid', email_bound: false, auth_bindings: { email: { bound: false } } })
    useAuthStore.setState({ user: initial })
    await renderUser(<ProfileIdentityBindingsSection user={initial} />)
    await u.clear(email()); await u.type(email(), 'bound@example.com')
    await u.click(sendCode())
    await waitFor(() => expect(sendEmailBindingCode).toHaveBeenCalledWith('bound@example.com'))
    expect(useAppStore.getState().toasts.at(-1)?.message).toBe('Code sent to bound@example.com')
    await u.type(code(), '123456'); await u.type(password(), 'new-password'); await u.click(submitEmail())
    await waitFor(() => expect(bindEmailIdentity).toHaveBeenCalledWith({ email: 'bound@example.com', verify_code: '123456', password: 'new-password' }))
    expect(screen.getByTestId('profile-binding-email-status')).toHaveTextContent('Bound')
    expect(useAuthStore.getState().user?.email).toBe('bound@example.com')
  })

  it('keeps the email form visible when no email identity exists', async () => {
    await renderUser(<ProfileIdentityBindingsSection user={user({ email: 'legacy@example.com', email_bound: false, auth_bindings: { email: { bound: false } } })} />)
    expect(screen.getByTestId('profile-binding-email-status')).toHaveTextContent('Not bound')
    expect(email()).toBeInTheDocument()
  })

  it.each([
    { address: 'legacy-user@linuxdo-connect.invalid', bindings: { auth_bindings: { email: { bound: false } } } },
    { address: 'legacy-user@wechat-connect.invalid', bindings: { auth_bindings: { email: { bound: false } } } },
  ])('does not display synthetic OAuth email $address as bound', async ({ address, bindings }) => {
    const view = await renderUser(<ProfileIdentityBindingsSection user={user({ email: address, ...bindings } as never)} />)
    expect(view.container.textContent).not.toContain(address)
    expect(screen.getByTestId('profile-binding-email-status')).toHaveTextContent('Not bound')
  })

  it('shows a bound email once and localizes its management note', async () => {
    const view = await renderUser(<ProfileIdentityBindingsSection user={user({ email_bound: true, auth_bindings: { email: { bound: true, display_name: 'alice@example.com', subject_hint: 'a***e@example.com', note_key: 'profile.authBindings.notes.emailManagedFromProfile', note: 'Primary account email is managed from the profile form.' } as never } })} />)
    expect(view.container.textContent?.match(/alice@example\.com/g)).toHaveLength(1)
    expect(view.container.textContent).not.toContain('a***e@example.com')
    expect(view.container).toHaveTextContent('Primary email is managed in the profile form')
  })

  it('keeps replacement controls and sends the current password for a bound email', async () => {
    const u = userEvent.setup()
    await renderUser(<ProfileIdentityBindingsSection user={user({ email: 'current@example.com', email_bound: true, auth_bindings: { email: { bound: true } } })} />)
    expect(email()).toBeInTheDocument()
    expect(submitEmail()).toHaveTextContent('Replace primary email')
    expect(password()).toHaveAttribute('placeholder', 'Enter current password')
    await u.clear(email()); await u.type(email(), 'new@example.com'); await u.click(sendCode())
    await u.type(code(), '123456'); await u.type(password(), 'current-password'); await u.click(submitEmail())
    await waitFor(() => expect(bindEmailIdentity).toHaveBeenCalledWith({ email: 'new@example.com', verify_code: '123456', password: 'current-password' }))
    expect(useAppStore.getState().toasts.at(-1)?.message).toBe('Primary email updated')
  })

  it.each([true, false])('preserves an edited target email across same-account refreshes (bound=%s)', async bound => {
    const u = userEvent.setup()
    const view = await renderUser(<ProfileIdentityBindingsSection user={user({ email_bound: bound })} />)
    await u.clear(email()); await u.type(email(), 'new@example.com')
    await rerenderSection(view, <ProfileIdentityBindingsSection user={user({ email_bound: bound, balance: 20 })} />)
    expect(email()).toHaveValue('new@example.com')
    await u.click(sendCode())
    await rerenderSection(view, <ProfileIdentityBindingsSection user={user({ email_bound: bound, balance: 30 })} />)
    expect(sendEmailBindingCode).toHaveBeenCalledWith('new@example.com')
    expect(email()).toHaveValue('new@example.com')
    await u.type(code(), '123456'); await u.type(password(), 'current-password')
    await rerenderSection(view, <ProfileIdentityBindingsSection user={user({ email: 'updated-elsewhere@example.com', email_bound: bound })} />)
    await u.click(submitEmail())
    await waitFor(() => expect(bindEmailIdentity).toHaveBeenCalledWith({ email: 'new@example.com', verify_code: '123456', password: 'current-password' }))
  })

  it('preserves the code recipient while an unedited request is pending', async () => {
    const pending = deferred<void>()
    vi.mocked(sendEmailBindingCode).mockReturnValueOnce(pending.promise)
    const u = userEvent.setup()
    const view = await renderUser(<ProfileIdentityBindingsSection user={user({ email_bound: true })} />)
    await u.click(sendCode())
    await rerenderSection(view, <ProfileIdentityBindingsSection user={user({ email: 'updated-elsewhere@example.com', email_bound: true })} />)
    expect(email()).toHaveValue('alice@example.com')
    await act(async () => pending.resolve())
    expect(useAppStore.getState().toasts.at(-1)?.message).toBe('Code sent to alice@example.com')
    await rerenderSection(view, <ProfileIdentityBindingsSection user={user({ email: 'updated-elsewhere@example.com', email_bound: true, balance: 20 })} />)
    expect(email()).toHaveValue('alice@example.com')
  })

  it('preserves an intentionally cleared email across refreshes', async () => {
    const u = userEvent.setup()
    const view = await renderUser(<ProfileIdentityBindingsSection user={user()} />)
    await u.clear(email())
    await rerenderSection(view, <ProfileIdentityBindingsSection user={user({ balance: 20 })} />)
    expect(email()).toHaveValue('')
  })

  it.each(['code', 'password'] as const)('preserves the target email when only %s is edited', async field => {
    const u = userEvent.setup()
    const view = await renderUser(<ProfileIdentityBindingsSection user={user({ email_bound: true })} />)
    await u.type(field === 'code' ? code() : password(), field === 'code' ? '123456' : 'current-password')
    await rerenderSection(view, <ProfileIdentityBindingsSection user={user({ email: 'updated-elsewhere@example.com', email_bound: true })} />)
    expect(email()).toHaveValue('alice@example.com')
    expect(field === 'code' ? code() : password()).toHaveValue(field === 'code' ? '123456' : 'current-password')
  })

  it('hydrates an untouched form and clears synthetic addresses', async () => {
    const view = await renderUser(<ProfileIdentityBindingsSection user={null} />)
    expect(email()).toHaveValue('')
    await rerenderSection(view, <ProfileIdentityBindingsSection user={user()} />)
    expect(email()).toHaveValue('alice@example.com')
    await rerenderSection(view, <ProfileIdentityBindingsSection user={user({ email: 'updated@example.com' })} />)
    expect(email()).toHaveValue('updated@example.com')
    await rerenderSection(view, <ProfileIdentityBindingsSection user={user({ email: 'oauth@linuxdo-connect.invalid', email_bound: false })} />)
    expect(email()).toHaveValue('')
  })

  it.each([
    { name: 'another account', next: user({ id: 8, email: 'bob@example.com' }), expected: 'bob@example.com' },
    { name: 'an OAuth-only account', next: user({ id: 8, email: 'oauth@linuxdo-connect.invalid', email_bound: false }), expected: '' },
    { name: 'a signed-out user', next: null, expected: '' },
  ])('resets draft and credentials for $name', async ({ next, expected }) => {
    const u = userEvent.setup()
    const view = await renderUser(<ProfileIdentityBindingsSection user={user()} />)
    await u.type(email(), 'new@example.com'); await u.type(code(), '123456'); await u.type(password(), 'current-password')
    await rerenderSection(view, <ProfileIdentityBindingsSection user={next} />)
    expect(email()).toHaveValue(expected)
    expect(code()).toHaveValue('')
    expect(password()).toHaveValue('')
    await rerenderSection(view, <ProfileIdentityBindingsSection user={user({ id: 8, email: 'refreshed@example.com' })} />)
    expect(email()).toHaveValue('refreshed@example.com')
  })

  it('preserves the draft after a failed submission and same-account refresh', async () => {
    vi.mocked(bindEmailIdentity).mockRejectedValueOnce(new Error('Incorrect password'))
    const u = userEvent.setup()
    const view = await renderUser(<ProfileIdentityBindingsSection user={user({ email_bound: true })} />)
    await u.clear(email()); await u.type(email(), 'new@example.com'); await u.type(code(), '123456'); await u.type(password(), 'current-password'); await u.click(submitEmail())
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)?.message).toBe('Incorrect password'))
    await rerenderSection(view, <ProfileIdentityBindingsSection user={user({ email_bound: true, balance: 20 })} />)
    expect(email()).toHaveValue('new@example.com')
    expect(code()).toHaveValue('123456')
    expect(password()).toHaveValue('current-password')
  })

  it('resets to the canonical email after success and resumes synchronization', async () => {
    const updated = user({ email: 'new@example.com', email_bound: true })
    vi.mocked(bindEmailIdentity).mockResolvedValueOnce(updated)
    const u = userEvent.setup()
    const view = await renderUser(<ProfileIdentityBindingsSection user={user({ email_bound: true })} />)
    await u.clear(email()); await u.type(email(), 'New@Example.com'); await u.type(code(), '123456'); await u.type(password(), 'current-password'); await u.click(submitEmail())
    await waitFor(() => expect(email()).toHaveValue('new@example.com'))
    expect(code()).toHaveValue(''); expect(password()).toHaveValue('')
    await rerenderSection(view, <ProfileIdentityBindingsSection user={updated} />)
    await rerenderSection(view, <ProfileIdentityBindingsSection user={user({ email: 'refreshed@example.com', email_bound: true })} />)
    expect(email()).toHaveValue('refreshed@example.com')
  })

  it('collapses the compact email form until expanded', async () => {
    const u = userEvent.setup()
    await renderUser(<ProfileIdentityBindingsSection user={user({ email: 'legacy@example.com', email_bound: false })} compact />)
    expect(screen.queryByTestId('profile-binding-email-input')).not.toBeInTheDocument()
    await u.click(screen.getByTestId('profile-binding-email-toggle'))
    expect(email()).toBeInTheDocument()
  })

  it('shows provider details and adopts the user returned by unbinding', async () => {
    const u = userEvent.setup()
    await renderUser(<ProfileIdentityBindingsSection compact linuxdoEnabled user={user({ email_bound: true, linuxdo_bound: true, auth_bindings: { email: { bound: true }, linuxdo: { bound: true, display_name: 'linuxdo-handle', subject_hint: 'lin***3456', note: 'Linked from LinuxDo', can_unbind: true } } })} />)
    expect(screen.getByText('linuxdo-handle')).toBeInTheDocument()
    expect(screen.getByText('lin***3456')).toBeInTheDocument()
    expect(screen.getByText('Linked from LinuxDo')).toBeInTheDocument()
    await u.click(screen.getByTestId('profile-binding-linuxdo-unbind'))
    await waitFor(() => expect(unbindAuthIdentity).toHaveBeenCalledWith('linuxdo'))
    expect(screen.getByTestId('profile-binding-linuxdo-status')).toHaveTextContent('Not bound')
  })

  it('localizes unbind guidance from note_key without the legacy punctuation', async () => {
    const view = await renderUser(<ProfileIdentityBindingsSection linuxdoEnabled user={user({ email_bound: true, linuxdo_bound: true, auth_bindings: { email: { bound: true }, linuxdo: { bound: true, display_name: 'linuxdo-handle', note_key: 'profile.authBindings.notes.canUnbind', note: 'You can unbind this sign-in method.', can_unbind: true } as never } })} />)
    expect(view.container).toHaveTextContent('You can unbind this sign-in method')
    expect(view.container).not.toHaveTextContent('You can unbind this sign-in method.')
  })

  it('hides bind actions for disabled providers even when details allow binding', async () => {
    await renderUser(<ProfileIdentityBindingsSection user={user({ auth_bindings: { linuxdo: { bound: false, can_bind: true }, oidc: { bound: false, can_bind: true } } })} />)
    expect(screen.queryByTestId('profile-binding-linuxdo-action')).not.toBeInTheDocument()
    expect(screen.queryByTestId('profile-binding-oidc-action')).not.toBeInTheDocument()
  })
})
