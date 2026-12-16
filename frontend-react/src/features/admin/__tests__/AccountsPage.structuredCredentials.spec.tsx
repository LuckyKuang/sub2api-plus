import type { ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AccountsPage from '../AccountsPage'
import { setAdminSupportContext } from '@/utils/adminSupportContext'

const accountsAPI = vi.hoisted(() => ({ list: vi.fn(), getUsage: vi.fn(), getBatchTodayStats: vi.fn(), getById: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), duplicate: vi.fn(), testAccount: vi.fn(), refreshCredentials: vi.fn(), clearError: vi.fn(), toggleStatus: vi.fn(), setSchedulable: vi.fn(), batchDelete: vi.fn(), batchClearError: vi.fn(), batchRefresh: vi.fn(), bulkUpdate: vi.fn(), checkMixedChannelRisk: vi.fn(), importData: vi.fn(), getExportRequirements: vi.fn(), exportData: vi.fn() }))
const groupsAPI = vi.hoisted(() => ({ getAllIncludingInactive: vi.fn() }))
const proxiesAPI = vi.hoisted(() => ({ getAll: vi.fn() }))
const tlsAPI = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('@/api/admin/accounts', () => ({ default: accountsAPI }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/proxies', () => ({ default: proxiesAPI }))
vi.mock('@/api/admin/tlsFingerprintProfile', () => ({ default: tlsAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
const authState = vi.hoisted(() => ({
  user: { id: 99, role: 'admin' },
  token: 'test-token',
  isAuthenticated: true,
  isAdmin: true,
  isSimpleMode: false,
  runMode: 'standard'
}))
const appState = vi.hoisted(() => ({
  showSuccess: vi.fn(),
  showError: vi.fn(),
  showInfo: vi.fn(),
  showWarning: vi.fn(),
  showToast: vi.fn()
}))
vi.mock('@/stores/auth', () => ({
  useAuthStore: Object.assign(
    (selector?: (state: typeof authState) => unknown) => selector ? selector(authState) : authState,
    { getState: () => authState, subscribe: () => () => undefined }
  )
}))
vi.mock('@/stores/app', () => ({
  useAppStore: Object.assign(
    (selector?: (state: typeof appState) => unknown) => selector ? selector(appState) : appState,
    { getState: () => appState, subscribe: () => () => undefined }
  )
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
}
const owner = 'a'.repeat(64)
const account = { id: 7, name: 'Existing', platform: 'anthropic', type: 'apikey', credentials: { api_key: 'stored-secret', base_url: 'https://api.example', model_mapping: { public: 'upstream' } }, oauth_credential_owner: owner, proxy_id: null, concurrency: 1, priority: 0, rate_multiplier: 1, group_ids: [], schedulable: true, status: 'active', notes: '', created_at: '2026-01-01', updated_at: '2026-01-01' }

beforeEach(() => {
  vi.clearAllMocks(); setAdminSupportContext(null)
  accountsAPI.getUsage.mockResolvedValue({})
  accountsAPI.getBatchTodayStats.mockResolvedValue({ stats: {} })
  accountsAPI.list.mockResolvedValue({ items: [account], total: 1, page: 1, page_size: 20, pages: 1 })
  accountsAPI.getById.mockResolvedValue(account)
  accountsAPI.create.mockResolvedValue(account)
  accountsAPI.update.mockResolvedValue(account)
  accountsAPI.batchDelete.mockResolvedValue({ total: 2, success: 1, failed: 1, results: [{ account_id: 7, success: true }, { account_id: 8, success: false, error: 'conflict' }] })
  accountsAPI.batchRefresh.mockResolvedValue({ total: 2, success: 1, failed: 1, results: [{ account_id: 7, success: true }, { account_id: 8, success: false, error: 'conflict' }] })
  accountsAPI.bulkUpdate.mockResolvedValue({ success: 1, failed: 1, results: [{ account_id: 7, success: true }, { account_id: 8, success: false, error: 'conflict' }] })
  accountsAPI.checkMixedChannelRisk.mockResolvedValue({ has_risk: false })
  groupsAPI.getAllIncludingInactive.mockResolvedValue([])
  proxiesAPI.getAll.mockResolvedValue([])
  tlsAPI.list.mockResolvedValue([{ id: 3, name: 'Browser TLS' }])
})

describe('structured account credentials and batch safety', () => {
  // Opening the editor with malformed profile options must show a local error,
  // keep the draft usable, and never automatically submit it.
  it('keeps the account editor mounted if the TLS list is not an array', async () => {
    tlsAPI.list.mockResolvedValueOnce({ items: [] })
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'admin.accounts.createAccount' }))
    expect(await screen.findByText('admin.tlsFingerprintProfiles.loadFailed')).toBeVisible()
    expect(screen.getByPlaceholderText('admin.accounts.enterAccountName')).toBeEnabled()
    expect(accountsAPI.create).not.toHaveBeenCalled()
  })
  it('creates API-key accounts from fields without a credentials JSON editor', async () => {
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'admin.accounts.createAccount' }))
    await user.click(screen.getByRole('button', { name: /admin.accounts.claudeConsole/ }))
    await user.type(screen.getByPlaceholderText('admin.accounts.enterAccountName'), 'Typed API account')
    await user.type(screen.getByPlaceholderText('sk-ant-...'), 'new-secret')
    await user.clear(screen.getByPlaceholderText('https://api.anthropic.com'))
    await user.type(screen.getByPlaceholderText('https://api.anthropic.com'), 'https://new.example')
    expect(screen.queryByText(/Credentials JSON/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(accountsAPI.create).toHaveBeenCalled())
    expect(accountsAPI.create.mock.calls[0][0]).toMatchObject({ name: 'Typed API account', platform: 'anthropic', type: 'apikey' })
    expect(accountsAPI.create.mock.calls[0][0].credentials).toMatchObject({ api_key: 'new-secret', base_url: 'https://new.example' })
  })

  it('does not resend stored secrets and blocks a save when the credential owner changed', async () => {
    accountsAPI.getById.mockResolvedValueOnce(account).mockResolvedValueOnce({ ...account, oauth_credential_owner: 'b'.repeat(64) })
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    const name = await screen.findByDisplayValue('Existing')
    await waitFor(() => expect(name).toBeEnabled())
    expect(screen.getByPlaceholderText('sk-ant-...')).toHaveValue('')
    fireEvent.submit(document.getElementById('edit-account-form')!)
    expect(accountsAPI.update).not.toHaveBeenCalled()
    await waitFor(() => expect(appState.showError).toHaveBeenCalledWith(expect.stringMatching(/changed|reopen/i)))
  })

  it('drops a late account detail response after the assistance target changes', async () => {
    let resolveDetail!: (value: typeof account) => void
    accountsAPI.getById.mockReturnValue(new Promise(resolve => { resolveDetail = resolve }))
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    await act(async () => {
      setAdminSupportContext({ userId: 2, actorId: 99 })
      resolveDetail(account)
      await Promise.resolve()
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(accountsAPI.update).not.toHaveBeenCalled()
    act(() => setAdminSupportContext(null))
  })

  it('edits eligible TLS fingerprint profiles without losing unrelated extra fields', async () => {
    const oauth = { ...account, type: 'oauth', enable_tls_fingerprint: true, tls_fingerprint_profile_id: 3, extra: { future_extra: { keep: true }, enable_tls_fingerprint: true, tls_fingerprint_profile_id: 3 } }
    accountsAPI.list.mockResolvedValue({ items: [oauth], total: 1, page: 1, page_size: 20, pages: 1 })
    accountsAPI.getById.mockResolvedValue(oauth)
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    await screen.findByDisplayValue('Existing')
    expect(screen.getByTestId('edit-tls-fingerprint-toggle')).toHaveAttribute('aria-checked', 'true')
    const tlsSection = screen.getByTestId('edit-tls-fingerprint')
    await user.click(within(tlsSection).getByRole('combobox'))
    const profileMenu = await screen.findByRole('listbox')
    expect(within(profileMenu).getByRole('option', { name: 'Browser TLS' })).toBeInTheDocument()
    await user.click(within(profileMenu).getByRole('option', { name: 'Browser TLS' }))
    fireEvent.submit(document.getElementById('edit-account-form')!)
    await waitFor(() => expect(accountsAPI.update).toHaveBeenCalled())
    expect(accountsAPI.update.mock.calls[0][1].extra).toEqual({ future_extra: { keep: true }, enable_tls_fingerprint: true, tls_fingerprint_profile_id: 3 })
  })

  it('bulk edits only enabled fields and reports partial success', async () => {
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(within(screen.getAllByRole('columnheader')[0]).getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'admin.accounts.bulkActions.edit' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.accounts.bulkEdit.title' })
    await user.click(within(dialog).getByRole('checkbox', { name: 'admin.accounts.billingRateMultiplier' }))
    await user.clear(within(dialog).getByRole('spinbutton', { name: 'admin.accounts.billingRateMultiplier' }))
    await user.type(within(dialog).getByRole('spinbutton', { name: 'admin.accounts.billingRateMultiplier' }), '0')
    await user.click(within(dialog).getByRole('button', { name: 'admin.accounts.bulkEdit.submit' }))
    await waitFor(() => expect(accountsAPI.bulkUpdate).toHaveBeenCalled())
    expect(accountsAPI.bulkUpdate.mock.calls[0][0]).toEqual([7])
    expect(accountsAPI.bulkUpdate.mock.calls[0][1]).toEqual({ rate_multiplier: 0 })
    await waitFor(() => expect(appState.showError).toHaveBeenCalledWith('admin.accounts.bulkEdit.partialSuccess'))
  })

  it('confirms mixed-channel group risk before the bulk write', async () => {
    accountsAPI.checkMixedChannelRisk.mockResolvedValue({ has_risk: true, message: 'Groups mix providers' })
    groupsAPI.getAllIncludingInactive.mockResolvedValue([{ id: 7, name: 'Risk group', platform: 'anthropic', status: 'active' }])
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(within(screen.getAllByRole('columnheader')[0]).getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'admin.accounts.bulkActions.edit' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.accounts.bulkEdit.title' })
    await user.click(within(dialog).getByRole('checkbox', { name: 'nav.groups' }))
    await user.click(within(dialog).getByRole('checkbox', { name: /Risk group/ }))
    await user.click(within(dialog).getByRole('button', { name: 'admin.accounts.bulkEdit.submit' }))
    const confirmation = await screen.findByRole('dialog', { name: 'admin.accounts.mixedChannelWarningTitle' })
    expect(accountsAPI.bulkUpdate).not.toHaveBeenCalled()
    await user.click(within(confirmation).getByRole('button', { name: 'common.confirm' }))
    await waitFor(() => expect(accountsAPI.bulkUpdate).toHaveBeenCalledWith([7], { group_ids: [7], confirm_mixed_channel_risk: true }))
  })

  it('reports partial batch success instead of claiming every account was deleted', async () => {
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(within(screen.getAllByRole('columnheader')[0]).getByRole('checkbox'))
    await user.click(within(screen.getByTestId('account-bulk-actions-card')).getByRole('button', { name: 'admin.accounts.bulkActions.delete' }))
    await waitFor(() => expect(accountsAPI.batchDelete).toHaveBeenCalledWith([7]))
    const dialog = await screen.findByRole('dialog', { name: 'Batch operation result' })
    expect(within(dialog).getByText(/conflict/)).toBeInTheDocument()
    expect(within(dialog).getByText(/"failed": 1/)).toBeInTheDocument()
  })
})
