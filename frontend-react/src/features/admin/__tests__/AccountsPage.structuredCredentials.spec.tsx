import type { ReactNode } from 'react'
import { act, render, screen, waitFor, within } from '@testing-library/react'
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
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: vi.fn() }), { getState: () => ({ showToast: vi.fn() }) }) }))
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
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('admin.tlsFingerprintProfiles.loadFailed')).toBeVisible()
    expect(screen.getByLabelText(/Name/)).toBeEnabled()
    expect(accountsAPI.create).not.toHaveBeenCalled()
  })
  it('creates API-key accounts from fields without a credentials JSON editor', async () => {
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    await user.click(screen.getByRole('button', { name: 'oauth' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Type' })).getByRole('button', { name: 'apikey' }))
    await user.type(screen.getByLabelText(/Name/), 'Typed API account')
    await user.type(screen.getByLabelText('API key'), 'new-secret')
    await user.type(screen.getByLabelText('Base URL'), 'https://new.example')
    expect(screen.queryByLabelText('Credentials JSON')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save account' }))
    await waitFor(() => expect(accountsAPI.create).toHaveBeenCalled())
    expect(accountsAPI.create.mock.calls[0][0]).toMatchObject({ name: 'Typed API account', platform: 'anthropic', type: 'apikey', credentials: { api_key: 'new-secret', base_url: 'https://new.example' } })
  })

  it('does not resend stored secrets and blocks a save when the credential owner changed', async () => {
    accountsAPI.getById.mockResolvedValueOnce(account).mockResolvedValueOnce({ ...account, oauth_credential_owner: 'b'.repeat(64) })
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    const name = await screen.findByLabelText(/Name/)
    await waitFor(() => expect(name).toHaveValue('Existing'))
    expect(screen.getByLabelText('API key')).toHaveValue('')
    await user.click(screen.getByRole('button', { name: 'Save account' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/changed|reopen/i)
    expect(accountsAPI.update).not.toHaveBeenCalled()
  })

  it('drops a late account detail response after the assistance target changes', async () => {
    let resolveDetail!: (value: typeof account) => void
    accountsAPI.getById.mockReturnValue(new Promise(resolve => { resolveDetail = resolve }))
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    await act(async () => {
      setAdminSupportContext({ userId: 2, actorId: 99 })
      resolveDetail(account)
      await Promise.resolve()
    })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Edit Existing/ })).not.toBeInTheDocument())
    expect(accountsAPI.update).not.toHaveBeenCalled()
    act(() => setAdminSupportContext(null))
  })

  it('edits eligible TLS fingerprint profiles without losing unrelated extra fields', async () => {
    const oauth = { ...account, type: 'oauth', extra: { future_extra: { keep: true }, enable_tls_fingerprint: true, tls_fingerprint_profile_id: 3 } }
    accountsAPI.list.mockResolvedValue({ items: [oauth], total: 1, page: 1, page_size: 20, pages: 1 })
    accountsAPI.getById.mockResolvedValue(oauth)
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    await screen.findByLabelText(/Name/)
    expect(screen.getByRole('switch', { name: 'Enable TLS fingerprint' })).toHaveAttribute('aria-checked', 'true')
    expect(await screen.findByRole('button', { name: 'Browser TLS' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Browser TLS' }))
    const profileMenu = await screen.findByRole('dialog', { name: 'TLS fingerprint profile' })
    expect(within(profileMenu).getByRole('button', { name: 'Random Anthropic profile' })).toBeInTheDocument()
    await user.click(within(profileMenu).getByRole('button', { name: 'Browser TLS' }))
    await user.click(screen.getByRole('button', { name: 'Save account' }))
    await waitFor(() => expect(accountsAPI.update).toHaveBeenCalled())
    expect(accountsAPI.update.mock.calls[0][1].extra).toEqual({ future_extra: { keep: true }, enable_tls_fingerprint: true, tls_fingerprint_profile_id: 3 })
  })

  it('bulk edits only enabled fields and reports partial success', async () => {
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('checkbox', { name: 'Select page' }))
    await user.click(screen.getByRole('button', { name: 'Bulk edit' }))
    const dialog = await screen.findByRole('dialog', { name: 'Bulk edit accounts' })
    await user.click(within(dialog).getByRole('switch', { name: 'Enable Rate multiplier' }))
    await user.clear(within(dialog).getByLabelText('Rate multiplier'))
    await user.type(within(dialog).getByLabelText('Rate multiplier'), '0')
    await user.click(within(dialog).getByRole('button', { name: /Apply to 1 selected accounts/ }))
    await waitFor(() => expect(accountsAPI.bulkUpdate).toHaveBeenCalled())
    expect(accountsAPI.bulkUpdate.mock.calls[0][0]).toEqual({ account_ids: [7], rate_multiplier: 0 })
    const result = await screen.findByRole('heading', { name: 'Bulk update result' })
    expect(result.parentElement).toHaveTextContent(/"failed": 1/)
    expect(result.parentElement).toHaveTextContent(/conflict/)
  })

  it('confirms mixed-channel group risk before the bulk write', async () => {
    accountsAPI.checkMixedChannelRisk.mockResolvedValue({ has_risk: true, message: 'Groups mix providers' })
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('checkbox', { name: 'Select page' }))
    await user.click(screen.getByRole('button', { name: 'Bulk edit' }))
    const dialog = await screen.findByRole('dialog', { name: 'Bulk edit accounts' })
    await user.click(within(dialog).getByRole('switch', { name: 'Enable Groups' }))
    await user.click(within(dialog).getByRole('button', { name: /Apply to 1 selected accounts/ }))
    const confirmation = await screen.findByRole('dialog', { name: 'Confirm mixed-channel group binding' })
    expect(accountsAPI.bulkUpdate).not.toHaveBeenCalled()
    await user.click(within(confirmation).getByRole('button', { name: 'Confirm and update' }))
    await waitFor(() => expect(accountsAPI.bulkUpdate).toHaveBeenCalledWith({ account_ids: [7], group_ids: [], confirm_mixed_channel_risk: true }))
  })

  it('reports partial batch success instead of claiming every account was deleted', async () => {
    const user = userEvent.setup()
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('checkbox', { name: 'Select page' }))
    await user.click(screen.getAllByRole('button', { name: 'Delete' })[0])
    await waitFor(() => expect(accountsAPI.batchDelete).toHaveBeenCalledWith([7]))
    const dialog = await screen.findByRole('dialog', { name: 'Batch operation result' })
    expect(within(dialog).getByText(/conflict/)).toBeInTheDocument()
    expect(within(dialog).getByText(/"failed": 1/)).toBeInTheDocument()
  })
})
