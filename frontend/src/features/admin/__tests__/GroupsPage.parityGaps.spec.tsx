import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GroupsView from '../GroupsView'

const groupsAPI = vi.hoisted(() => ({ list: vi.fn(), getUsageSummary: vi.fn(), getCapacitySummary: vi.fn(), getAllIncludingInactive: vi.fn(), getById: vi.fn(), create: vi.fn(), update: vi.fn(), updateSortOrder: vi.fn(), getModelAllowlistCandidates: vi.fn(), getLiveCapability: vi.fn(), toggleStatus: vi.fn(), listCompositeRoutes: vi.fn(), createCompositeRoute: vi.fn(), updateCompositeRoute: vi.fn(), deleteCompositeRoute: vi.fn(), previewCompositeRoute: vi.fn(), getGroupRateMultipliers: vi.fn(), getGroupRPMOverrides: vi.fn(), batchSetGroupRateMultipliers: vi.fn(), batchSetGroupRPMOverrides: vi.fn(), clearGroupRateMultipliers: vi.fn(), clearGroupRPMOverrides: vi.fn() }))
const accountsAPI = vi.hoisted(() => ({ list: vi.fn(), getById: vi.fn() }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/accounts', () => ({ default: accountsAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en', availableLocales: [{ code: 'en', name: 'English' }, { code: 'zh', name: '中文' }] }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 }, isSimpleMode: false }) } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn>; showError: ReturnType<typeof vi.fn>; showSuccess: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: toast, showError: toast, showSuccess: toast }), { getState: () => ({ showToast: toast, showError: toast, showSuccess: toast }) }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{children}</QueryClientProvider>
}
const row = { id: 1, name: 'Composite', sort_order: 0, platform: 'composite', status: 'active', rate_multiplier: 1, rpm_limit: 0, created_at: '2026-01-01', billing_policy_version: 3, billing_rate_policy: { platform_multipliers: {}, model_multipliers: [] } }

async function openAction(name: string) {
  const user = userEvent.setup()
  render(<GroupsView />, { wrapper })
  await screen.findByText('Composite')
  const record = screen.getByText('Composite').closest('tr') as HTMLElement
  await user.click(within(record).getByRole('button', { name: 'common.more' }))
  await user.click(await screen.findByRole('menuitem', { name }))
  return user
}

beforeEach(() => {
  vi.clearAllMocks()
  groupsAPI.list.mockResolvedValue({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 })
  groupsAPI.getUsageSummary.mockResolvedValue([])
  groupsAPI.getCapacitySummary.mockResolvedValue([])
  groupsAPI.getAllIncludingInactive.mockResolvedValue([row])
  groupsAPI.getModelAllowlistCandidates.mockResolvedValue([])
  groupsAPI.getLiveCapability.mockResolvedValue({ supported: false })
  groupsAPI.getById.mockResolvedValue(row)
  groupsAPI.create.mockResolvedValue(row)
  groupsAPI.update.mockResolvedValue(row)
  groupsAPI.toggleStatus.mockResolvedValue(row)
  groupsAPI.listCompositeRoutes.mockResolvedValue([])
  groupsAPI.createCompositeRoute.mockResolvedValue({ id: 9 })
  groupsAPI.getGroupRateMultipliers.mockResolvedValue([{ user_id: 4, user_name: 'User', user_email: 'user@example.com', user_notes: '', user_status: 'active', rate_multiplier: 1, rpm_override: 1 }])
  groupsAPI.getGroupRPMOverrides.mockResolvedValue([{ user_id: 4, user_name: 'User', user_email: 'user@example.com', user_notes: '', user_status: 'active', rate_multiplier: 1, rpm_override: 1 }])
  groupsAPI.batchSetGroupRateMultipliers.mockResolvedValue({ message: 'ok' })
  groupsAPI.batchSetGroupRPMOverrides.mockResolvedValue({ message: 'ok' })
  accountsAPI.list.mockResolvedValue({ items: [{ id: 999, name: 'Remote account', platform: 'anthropic', type: 'apikey' }], total: 1, page: 1, page_size: 50, pages: 1 })
  accountsAPI.getById.mockResolvedValue({ id: 999, name: 'Remote account' })
})

describe('group parity gaps', () => {
  it('creates composite routes through the existing route endpoints', async () => {
    const user = await openAction('admin.groups.compositeRoutes.action')
    const details = await screen.findByRole('dialog')
    await user.type(within(details).getByLabelText('admin.groups.compositeRoutes.publicModel'), 'claude-public')
    await user.type(within(details).getByLabelText('admin.groups.compositeRoutes.upstreamModel'), 'claude-upstream')
    await user.click(within(details).getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(groupsAPI.createCompositeRoute).toHaveBeenCalledWith(1, expect.objectContaining({ public_model: 'claude-public', upstream_model: 'claude-upstream', target_platform: 'openai', endpoint: 'any' })))
  })

  it('edits rate and RPM overrides independently while preserving zero', async () => {
    const user = await openAction('admin.groups.rateMultipliers')
    const rates = await screen.findByRole('dialog', { name: 'admin.groups.rateMultipliersTitle' })
    const rateRow = within(rates).getByText('user@example.com').closest('tr') as HTMLElement
    const rate = within(rateRow).getByRole('spinbutton')
    fireEvent.blur(rate, { target: { value: '1.5' } })
    await user.click(await within(rates).findByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(groupsAPI.batchSetGroupRateMultipliers).toHaveBeenCalledWith(1, [{ user_id: 4, rate_multiplier: 1.5 }]))
    await user.click(within(rates).getByRole('button', { name: 'common.close' }))

    const record = screen.getByText('Composite').closest('tr') as HTMLElement
    await user.click(within(record).getByRole('button', { name: 'common.more' }))
    await user.click(await screen.findByRole('menuitem', { name: 'admin.groups.rpmOverrides' }))
    const rpmDialog = await screen.findByRole('dialog', { name: 'admin.groups.rpmOverridesTitle' })
    const rpmRow = within(rpmDialog).getByText('user@example.com').closest('tr') as HTMLElement
    const rpm = within(rpmRow).getByRole('spinbutton')
    fireEvent.blur(rpm, { target: { value: '0' } })
    await user.click(await within(rpmDialog).findByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(groupsAPI.batchSetGroupRPMOverrides).toHaveBeenCalledWith(1, [{ user_id: 4, rpm_override: 0 }]))
  })

  it('searches the remote account directory instead of limiting routing choices to 200 accounts', async () => {
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Composite')
    await user.click(screen.getByRole('button', { name: 'admin.groups.createGroup' }))
    await user.type(screen.getByRole('textbox', { name: 'admin.groups.form.name' }), 'Remote routing')
    await user.click(screen.getByRole('switch', { name: 'admin.groups.modelRouting.title' }))
    await user.click(screen.getByRole('button', { name: 'admin.groups.modelRouting.addRule' }))
    await user.type(screen.getByRole('textbox', { name: 'admin.groups.modelRouting.searchAccountPlaceholder' }), 'needle')
    await waitFor(() => expect(accountsAPI.list).toHaveBeenCalledWith(1, 20, { platform: 'anthropic', search: 'needle' }, expect.anything()))
    await user.click(await screen.findByRole('button', { name: /Remote account/ }))
    expect(screen.getAllByText('Remote account').length).toBeGreaterThan(0)
  })

  it('submits structured billing policy with model multipliers and the billing revision', async () => {
    groupsAPI.list.mockResolvedValue({ items: [{ ...row, platform: 'anthropic' }], total: 1, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getAllIncludingInactive.mockResolvedValue([{ ...row, platform: 'anthropic' }])
    groupsAPI.getById.mockResolvedValue({ ...row, platform: 'anthropic', billing_rate_policy: { platform_multipliers: { anthropic: 1.5 }, model_multipliers: [], future_policy_field: { keep: true } } })
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Composite')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    await screen.findByRole('textbox', { name: 'admin.groups.form.name' })
    await user.click(screen.getByRole('button', { name: 'billingRates.editor.addModel' }))
    await user.type(screen.getByLabelText('billingRates.editor.model'), 'claude-*')
    await user.click(screen.getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(groupsAPI.update).toHaveBeenCalled())
    const payload = groupsAPI.update.mock.calls[0][1]
    expect(payload.expected_billing_policy_version).toBe(3)
    expect(payload.billing_rate_policy.platform_multipliers).toEqual({ anthropic: 1.5 })
    expect(payload.billing_rate_policy.model_multipliers).toEqual([expect.objectContaining({ platform: 'anthropic', model: 'claude-*', multiplier: 1 })])
    expect(payload.billing_rate_policy.future_policy_field).toEqual({ keep: true })
  })
})
