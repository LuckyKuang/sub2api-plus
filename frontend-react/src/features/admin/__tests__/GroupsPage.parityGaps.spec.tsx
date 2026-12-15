import type { ReactNode } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GroupsPage from '../GroupsPage'

const groupsAPI = vi.hoisted(() => ({ list: vi.fn(), getUsageSummary: vi.fn(), getAllIncludingInactive: vi.fn(), getById: vi.fn(), create: vi.fn(), update: vi.fn(), updateSortOrder: vi.fn(), getModelAllowlistCandidates: vi.fn(), toggleStatus: vi.fn(), listCompositeRoutes: vi.fn(), createCompositeRoute: vi.fn(), updateCompositeRoute: vi.fn(), deleteCompositeRoute: vi.fn(), previewCompositeRoute: vi.fn(), getGroupRateMultipliers: vi.fn(), batchSetGroupRateMultipliers: vi.fn(), batchSetGroupRPMOverrides: vi.fn(), clearGroupRateMultipliers: vi.fn(), clearGroupRPMOverrides: vi.fn() }))
const accountsAPI = vi.hoisted(() => ({ list: vi.fn(), getById: vi.fn() }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/accounts', () => ({ default: accountsAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: vi.fn() }), { getState: () => ({ showToast: vi.fn() }) }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{children}</QueryClientProvider>
}
const row = { id: 1, name: 'Composite', sort_order: 0, platform: 'composite', status: 'active', rate_multiplier: 1, rpm_limit: 0, created_at: '2026-01-01', billing_policy_version: 3, billing_rate_policy: { platform_multipliers: {}, model_multipliers: [] } }

beforeEach(() => {
  vi.clearAllMocks()
  groupsAPI.list.mockResolvedValue({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 })
  groupsAPI.getUsageSummary.mockResolvedValue([])
  groupsAPI.getAllIncludingInactive.mockResolvedValue([row])
  groupsAPI.getModelAllowlistCandidates.mockResolvedValue([])
  groupsAPI.getById.mockResolvedValue(row)
  groupsAPI.create.mockResolvedValue(row)
  groupsAPI.update.mockResolvedValue(row)
  groupsAPI.toggleStatus.mockResolvedValue(row)
  groupsAPI.listCompositeRoutes.mockResolvedValue([])
  groupsAPI.createCompositeRoute.mockResolvedValue({ id: 9 })
  groupsAPI.getGroupRateMultipliers.mockResolvedValue([{ user_id: 4, user_name: 'User', user_email: 'user@example.com', user_notes: '', user_status: 'active', rate_multiplier: null, rpm_override: null }])
  groupsAPI.batchSetGroupRateMultipliers.mockResolvedValue({ message: 'ok' })
  groupsAPI.batchSetGroupRPMOverrides.mockResolvedValue({ message: 'ok' })
  accountsAPI.list.mockResolvedValue({ items: [{ id: 999, name: 'Remote account', platform: 'anthropic', type: 'apikey' }], total: 1, page: 1, page_size: 50, pages: 1 })
  accountsAPI.getById.mockResolvedValue({ id: 999, name: 'Remote account' })
})

describe('group parity gaps', () => {
  it('creates composite routes through the existing route endpoints', async () => {
    const user = userEvent.setup()
    render(<GroupsPage />, { wrapper })
    await user.click(await screen.findByRole('button', { name: 'Composite' }))
    const details = await screen.findByRole('dialog', { name: 'Composite' })
    await user.click(within(details).getByRole('button', { name: 'routes' }))
    await user.click(within(details).getByRole('button', { name: 'Add route' }))
    await user.type(within(details).getByLabelText('Public model'), 'claude-public')
    await user.type(within(details).getByLabelText('Upstream model'), 'claude-upstream')
    await user.click(within(details).getByRole('button', { name: 'Save route' }))
    await waitFor(() => expect(groupsAPI.createCompositeRoute).toHaveBeenCalledWith(1, expect.objectContaining({ public_model: 'claude-public', upstream_model: 'claude-upstream', target_platform: 'anthropic', endpoint: 'any' })))
  })

  it('edits rate and RPM overrides independently while preserving zero', async () => {
    const user = userEvent.setup()
    render(<GroupsPage />, { wrapper })
    await user.click(await screen.findByRole('button', { name: 'Composite' }))
    const details = await screen.findByRole('dialog', { name: 'Composite' })
    await user.click(within(details).getByRole('button', { name: 'rates' }))
    const rate = await within(details).findByLabelText('Rate for user@example.com')
    const rpm = within(details).getByLabelText('RPM for user@example.com')
    await user.type(rate, '0')
    await user.type(rpm, '0')
    await user.click(within(details).getByRole('button', { name: 'Save rate changes' }))
    await user.click(within(details).getByRole('button', { name: 'Save RPM changes' }))
    await waitFor(() => expect(groupsAPI.batchSetGroupRateMultipliers).toHaveBeenCalledWith(1, [{ user_id: 4, rate_multiplier: 0 }]))
    await waitFor(() => expect(groupsAPI.batchSetGroupRPMOverrides).toHaveBeenCalledWith(1, [{ user_id: 4, rpm_override: 0 }]))
  })

  it('searches the remote account directory instead of limiting routing choices to 200 accounts', async () => {
    const user = userEvent.setup()
    render(<GroupsPage />, { wrapper })
    await user.click(await screen.findByRole('button', { name: 'Create group' }))
    await user.type(screen.getByLabelText(/Name/), 'Remote routing')
    await user.click(screen.getByRole('button', { name: 'routing' }))
    await user.click(screen.getByRole('switch', { name: 'Enable model routing' }))
    await user.click(screen.getByRole('button', { name: 'Add routing rule' }))
    await user.type(screen.getByLabelText('Search accounts for rule 1'), 'needle')
    await waitFor(() => expect(accountsAPI.list).toHaveBeenCalledWith(1, 50, { search: 'needle' }, expect.anything()))
    await user.click(await screen.findByRole('button', { name: /Remote account/ }))
    expect(screen.getAllByText('Remote account').length).toBeGreaterThan(0)
  })

  it('submits structured billing policy with model multipliers and the billing revision', async () => {
    groupsAPI.list.mockResolvedValue({ items: [{ ...row, platform: 'anthropic' }], total: 1, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getAllIncludingInactive.mockResolvedValue([{ ...row, platform: 'anthropic' }])
    groupsAPI.getById.mockResolvedValue({ ...row, platform: 'anthropic', billing_rate_policy: { platform_multipliers: { anthropic: 1.5 }, model_multipliers: [], future_policy_field: { keep: true } } })
    const user = userEvent.setup()
    render(<GroupsPage />, { wrapper })
    await user.click(await screen.findByRole('button', { name: 'Composite' }))
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    await screen.findByLabelText(/Name/)
    await user.click(screen.getByRole('button', { name: 'pricing' }))
    await user.click(screen.getByRole('button', { name: 'Add model multiplier' }))
    await user.type(screen.getByLabelText('Model 1'), 'claude-*')
    await user.click(screen.getByRole('button', { name: 'Save group' }))
    await waitFor(() => expect(groupsAPI.update).toHaveBeenCalled())
    expect(groupsAPI.update.mock.calls[0][1]).toMatchObject({ expected_billing_policy_version: 3, billing_rate_policy: { platform_multipliers: { anthropic: 1.5 }, model_multipliers: [expect.objectContaining({ platform: 'anthropic', model: 'claude-*', multiplier: 1 })], future_policy_field: { keep: true } } })
  })
})
