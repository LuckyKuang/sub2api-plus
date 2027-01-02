import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '@/types'
import ReAuthAccountModal from '../ReAuthAccountModal'

const {
  applyOAuthCredentials,
  createFromSSO,
  getCapabilities,
  refreshGrokToken,
  validateSSOToken,
  showError,
  showSuccess,
  copyToClipboard,
} = vi.hoisted(() => ({
  applyOAuthCredentials: vi.fn(),
  createFromSSO: vi.fn(),
  getCapabilities: vi.fn(),
  refreshGrokToken: vi.fn(),
  validateSSOToken: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
  copyToClipboard: vi.fn(),
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    accounts: { applyOAuthCredentials },
    grok: { createFromSSO, getCapabilities, refreshGrokToken, validateSSOToken },
  },
}))

vi.mock('@/stores/app', () => ({
  useAppStore: { getState: () => ({ showError, showSuccess }) },
}))
vi.mock('@/hooks/useClipboard', () => ({
  useClipboard: () => ({ copyToClipboard }),
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const owner = 'a'.repeat(64)
const tokenInfo = {
  access_token: 'access-token',
  refresh_token: 'new-refresh-token',
  token_type: 'Bearer',
  expires_at: 123,
  email: 'grok@example.com',
}

function account(overrides: Partial<Account> = {}): Account {
  return {
    id: 42,
    name: 'Grok account',
    platform: 'grok',
    type: 'oauth',
    status: 'active',
    oauth_credential_owner: owner,
    credentials: {},
    ...overrides,
  } as Account
}

function renderModal(value: Account = account(), onReauthorized = vi.fn()) {
  return {
    onReauthorized,
    ...render(<ReAuthAccountModal show account={value} onReauthorized={onReauthorized} />),
  }
}

async function enterSecret(value: string) {
  const input = screen.getByRole('textbox')
  await userEvent.type(input, value)
  expect(input).toHaveValue(value)
}

function clickValidation(method: 'sso' | 'refresh' = 'refresh') {
  fireEvent.click(screen.getByRole('button', {
    name: method === 'sso'
      ? 'admin.accounts.oauth.grok.convertSSOAndCreate'
      : 'admin.accounts.oauth.grok.validateAndCreate',
  }))
}

beforeAll(async () => {
  await i18next.init({ lng: 'en', fallbackLng: 'en', resources: { en: { translation: {} } } })
})

beforeEach(() => {
  vi.clearAllMocks()
  getCapabilities.mockResolvedValue({ password_auth_enabled: true })
  refreshGrokToken.mockResolvedValue(tokenInfo)
  validateSSOToken.mockResolvedValue(tokenInfo)
  applyOAuthCredentials.mockImplementation(async (_id, payload) => account({ credentials: payload.credentials }))
})

describe('ReAuthAccountModal Grok re-auth', () => {
  it.each([
    ['refresh token credential', { credentials: { refresh_token: 'old-rt' } }],
    ['refresh token status', { credentials: {}, credentials_status: { has_refresh_token: true } }],
    ['refresh token status flag', { credentials: { has_refresh_token: true } }],
  ])('defaults to refresh token for %s and hides password and code exchange', async (_label, overrides) => {
    renderModal(account(overrides as Partial<Account>))

    expect(screen.getByDisplayValue('refresh_token')).toBeChecked()
    expect(screen.getByDisplayValue('sso_cookie')).not.toBeChecked()
    expect(screen.queryByDisplayValue('email_password')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'admin.accounts.oauth.completeAuth' })).not.toBeInTheDocument())
  })

  it('defaults to SSO without a refresh token and offers only manual, SSO and refresh-token methods', async () => {
    renderModal()

    expect(screen.getByDisplayValue('sso_cookie')).toBeChecked()
    expect(screen.getAllByRole('radio').map((radio) => (radio as HTMLInputElement).value)).toEqual([
      'manual',
      'refresh_token',
      'sso_cookie',
    ])
    await waitFor(() => expect(screen.queryByRole('button', { name: 'admin.accounts.oauth.completeAuth' })).not.toBeInTheDocument())
  })

  it('shows the footer code exchange only for manual authorization', async () => {
    renderModal()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'admin.accounts.oauth.completeAuth' })).not.toBeInTheDocument())
    fireEvent.click(screen.getByDisplayValue('manual'))
    expect(screen.getByDisplayValue('manual')).toBeChecked()
    expect(await screen.findByRole('button', { name: 'admin.accounts.oauth.completeAuth' })).toBeDisabled()
    fireEvent.click(screen.getByDisplayValue('sso_cookie'))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'admin.accounts.oauth.completeAuth' })).not.toBeInTheDocument())
  })

  it('converts one SSO secret and updates the existing account with its expected owner', async () => {
    const onReauthorized = vi.fn()
    renderModal(account({ proxy_id: 7 }), onReauthorized)
    await enterSecret('raw-sso-secret\nsecond-secret')
    expect(screen.getByRole('button', { name: 'admin.accounts.oauth.grok.convertSSOAndCreate' })).toBeEnabled()
    clickValidation('sso')

    await waitFor(() => expect(validateSSOToken).toHaveBeenCalled())
    await waitFor(() => expect(onReauthorized).toHaveBeenCalledTimes(1))
    expect(validateSSOToken).toHaveBeenCalledExactlyOnceWith('raw-sso-secret', 7)
    expect(createFromSSO).not.toHaveBeenCalled()
    expect(applyOAuthCredentials).toHaveBeenCalledExactlyOnceWith(42, {
      expected_owner: owner,
      type: 'oauth',
      credentials: {
        access_token: 'access-token',
        refresh_token: 'new-refresh-token',
        token_type: 'Bearer',
        expires_at: 123,
        email: 'grok@example.com',
      },
      extra: { email: 'grok@example.com' },
    })
    expect(JSON.stringify(applyOAuthCredentials.mock.calls)).not.toContain('raw-sso-secret')
    expect(screen.getByRole('textbox')).toHaveValue('')
    expect(showSuccess).toHaveBeenCalledWith('admin.accounts.reAuthorizedSuccess')
  })

  it('validates one refresh token and updates the existing account without batch creation', async () => {
    const onReauthorized = vi.fn()
    renderModal(account({ credentials: { refresh_token: 'old-rt' }, proxy_id: 9 }), onReauthorized)
    await enterSecret('replacement-rt\nignored-rt')
    clickValidation()

    await waitFor(() => expect(onReauthorized).toHaveBeenCalledTimes(1))
    expect(refreshGrokToken).toHaveBeenCalledExactlyOnceWith('replacement-rt', 9)
    expect(createFromSSO).not.toHaveBeenCalled()
    expect(applyOAuthCredentials).toHaveBeenCalledWith(42, expect.objectContaining({ expected_owner: owner }))
    expect(JSON.stringify(applyOAuthCredentials.mock.calls[0][1].credentials)).not.toContain('replacement-rt')
  })

  it('ignores a validation response after the credential owner changes', async () => {
    let resolveValidation!: (value: typeof tokenInfo) => void
    refreshGrokToken.mockReturnValueOnce(new Promise((resolve) => { resolveValidation = resolve }))
    const onReauthorized = vi.fn()
    const view = renderModal(account({ credentials: { refresh_token: 'old-rt' } }), onReauthorized)
    await enterSecret('replacement-rt')
    clickValidation()
    await waitFor(() => expect(refreshGrokToken).toHaveBeenCalledTimes(1))

    view.rerender(<ReAuthAccountModal show account={account({ oauth_credential_owner: 'b'.repeat(64), credentials: { refresh_token: 'old-rt' } })} onReauthorized={onReauthorized} />)
    await act(async () => { resolveValidation(tokenInfo) })

    expect(applyOAuthCredentials).not.toHaveBeenCalled()
    expect(onReauthorized).not.toHaveBeenCalled()
    expect(showSuccess).not.toHaveBeenCalled()
  })

  it('ignores a late credential-apply response after the modal closes', async () => {
    let resolveApply!: (value: Account) => void
    applyOAuthCredentials.mockReturnValueOnce(new Promise((resolve) => { resolveApply = resolve }))
    const onReauthorized = vi.fn()
    const view = renderModal(account({ credentials: { refresh_token: 'old-rt' } }), onReauthorized)
    await enterSecret('replacement-rt')
    clickValidation()
    await waitFor(() => expect(applyOAuthCredentials).toHaveBeenCalledTimes(1))

    view.rerender(<ReAuthAccountModal show={false} account={account({ credentials: { refresh_token: 'old-rt' } })} onReauthorized={onReauthorized} />)
    await act(async () => { resolveApply(account()) })

    expect(onReauthorized).not.toHaveBeenCalled()
    expect(showSuccess).not.toHaveBeenCalled()
  })

  it('shows validation failure and allows retry without retaining secrets after success', async () => {
    refreshGrokToken.mockRejectedValueOnce(new Error('RT expired'))
    const onReauthorized = vi.fn()
    renderModal(account({ credentials: { refresh_token: 'old-rt' } }), onReauthorized)
    await enterSecret('replacement-rt')
    clickValidation()

    expect(await screen.findByText('RT expired')).toBeInTheDocument()
    expect(applyOAuthCredentials).not.toHaveBeenCalled()
    clickValidation()
    await waitFor(() => expect(onReauthorized).toHaveBeenCalledTimes(1))
    expect(refreshGrokToken).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('textbox')).toHaveValue('')
    expect(localStorage.length).toBe(0)
  })
})
