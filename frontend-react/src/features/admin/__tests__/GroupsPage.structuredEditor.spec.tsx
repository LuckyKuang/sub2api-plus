import type { ReactNode } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GroupsView from '../GroupsView'

const groupsAPI = vi.hoisted(() => ({ list: vi.fn(), getUsageSummary: vi.fn(), getCapacitySummary: vi.fn(), getAllIncludingInactive: vi.fn(), getById: vi.fn(), create: vi.fn(), update: vi.fn(), updateSortOrder: vi.fn(), getModelAllowlistCandidates: vi.fn(), getLiveCapability: vi.fn(), toggleStatus: vi.fn(), delete: vi.fn() }))
const accountsAPI = vi.hoisted(() => ({ list: vi.fn() }))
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
const row = { id: 1, name: 'Alpha', sort_order: 0, platform: 'anthropic', status: 'active', rate_multiplier: 1, created_at: '2026-01-01' }

beforeEach(() => {
  vi.clearAllMocks()
  groupsAPI.list.mockResolvedValue({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 })
  groupsAPI.getUsageSummary.mockResolvedValue([])
  groupsAPI.getCapacitySummary.mockResolvedValue([])
  groupsAPI.getAllIncludingInactive.mockResolvedValue([row])
  groupsAPI.getModelAllowlistCandidates.mockResolvedValue([])
  groupsAPI.getLiveCapability.mockResolvedValue({ supported: false })
  groupsAPI.create.mockResolvedValue(row)
  groupsAPI.update.mockResolvedValue(row)
  groupsAPI.toggleStatus.mockResolvedValue(row)
  groupsAPI.delete.mockResolvedValue(undefined)
  accountsAPI.list.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 200, pages: 1 })
})

describe('structured group editor', () => {
  // Editing unrelated fields must not clear supported composite switches.
  // An unknown future model survives, blank is absent and zero is a real price.
  it('preserves composite fast settings when editing unrelated fields', async () => {
    groupsAPI.getById.mockResolvedValue({ ...row, platform: 'composite', force_openai_fast: true,
      force_openai_ultrafast: true, free_openai_fast: true })
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    const name = await screen.findByRole('textbox', { name: 'admin.groups.form.name' })
    await user.type(name, ' updated')
    expect(groupsAPI.update).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(groupsAPI.update).toHaveBeenCalledWith(1, expect.objectContaining({
      force_openai_fast: true, force_openai_ultrafast: true, free_openai_fast: true,
    })))
  })

  it('distinguishes blank from free video prices and preserves unknown model families', async () => {
    const grok = { ...row, platform: 'grok' }
    groupsAPI.list.mockResolvedValue({ items: [grok], total: 1, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getById.mockResolvedValue({ ...grok, video_model_prices: { future: { '4k': 0.9 } } })
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    const first = screen.getAllByLabelText(/480p/)[0]
    await user.type(first, '0')
    const next = screen.getAllByLabelText(/720p/)[0]
    await user.type(next, '5')
    await user.clear(next)
    expect(groupsAPI.update).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(groupsAPI.update).toHaveBeenCalledWith(1, expect.objectContaining({
      video_model_prices: { 'grok-imagine-video': { '480p': 0 }, future: { '4k': 0.9 } },
    })))
  })

  it('submits typed routing and limit fields while preserving empty limits', async () => {
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'admin.groups.createGroup' }))
    await user.type(screen.getByRole('textbox', { name: 'admin.groups.form.name' }), 'Typed group')
    await user.click(screen.getByRole('combobox', { name: 'admin.groups.subscription.type' }))
    await user.click(await screen.findByRole('option', { name: 'admin.groups.subscription.subscription' }))
    await user.type(screen.getByLabelText('admin.groups.subscription.weeklyLimit'), '12.5')
    await user.click(screen.getByRole('switch', { name: 'admin.groups.modelAllowlist.title' }))
    const models = screen.getByRole('textbox', { name: 'admin.groups.modelAllowlist.customPlaceholder' })
    await user.type(models, 'claude-sonnet{Enter}claude-opus{Enter}')
    await user.click(screen.getByRole('switch', { name: 'admin.groups.modelRouting.title' }))
    await user.click(screen.getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(groupsAPI.create).toHaveBeenCalled())
    const payload = groupsAPI.create.mock.calls[0][0]
    expect(payload).toMatchObject({ name: 'Typed group', platform: 'anthropic' })
    expect(payload.weekly_limit_usd).toBe(12.5)
    expect(payload.daily_limit_usd).toBeNull()
    expect(payload.model_allowlist).toEqual({ enabled: true, models: ['claude-sonnet', 'claude-opus'] })
    expect(payload).not.toHaveProperty('id')
  })

  it('loads full detail before editing and preserves unknown server contracts plus billing revision', async () => {
    const full = { ...row, description: 'full detail', billing_policy_version: 4, future_group_contract: { nested: ['keep'] }, model_allowlist: { enabled: true, models: ['kept-model'] } }
    groupsAPI.getById.mockResolvedValue(full)
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    const name = await screen.findByRole('textbox', { name: 'admin.groups.form.name' })
    await waitFor(() => expect(name).toHaveValue('Alpha'))
    await user.clear(name)
    await user.type(name, 'Renamed')
    await user.click(screen.getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(groupsAPI.update).toHaveBeenCalled())
    expect(groupsAPI.update).toHaveBeenCalledWith(1, expect.objectContaining({ name: 'Renamed', expected_billing_policy_version: 4, future_group_contract: { nested: ['keep'] }, model_allowlist: { enabled: true, models: ['kept-model'] } }))
  })

  it('reports per-group partial success without discarding failed IDs', async () => {
    const beta = { ...row, id: 2, name: 'Beta' }
    groupsAPI.list.mockResolvedValueOnce({ items: [row, beta], total: 2, page: 1, page_size: 20, pages: 1 })
      .mockResolvedValueOnce({ items: [beta], total: 1, page: 1, page_size: 20, pages: 1 })
    groupsAPI.delete.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('conflict'))
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Beta')
    const remove = async (name: string) => {
      const record = screen.getByText(name).closest('tr') as HTMLElement
      await user.click(within(record).getByRole('button', { name: 'common.more' }))
      await user.click(await screen.findByRole('menuitem', { name: 'common.delete' }))
      await user.click(await screen.findByRole('button', { name: 'common.delete' }))
    }
    await remove('Alpha')
    await waitFor(() => expect(screen.queryByText('Alpha')).toBeNull())
    await remove('Beta')
    await waitFor(() => expect(toast).toHaveBeenCalledWith('admin.groups.failedToDelete'))
    expect(screen.getByText('Beta')).toBeInTheDocument()
    expect(groupsAPI.delete.mock.calls).toEqual([[1], [2]])
  })

  it('rejects an enabled empty model allowlist without writing', async () => {
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'admin.groups.createGroup' }))
    await user.type(screen.getByRole('textbox', { name: 'admin.groups.form.name' }), 'Invalid allowlist')
    await user.click(screen.getByRole('switch', { name: 'admin.groups.modelAllowlist.title' }))
    await user.click(screen.getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('admin.groups.modelAllowlist.emptySelectionError'))
    expect(groupsAPI.create).not.toHaveBeenCalled()
  })
})
