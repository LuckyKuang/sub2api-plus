import type { ReactNode } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GroupsPage from '../GroupsPage'

const groupsAPI = vi.hoisted(() => ({ list: vi.fn(), getUsageSummary: vi.fn(), getAllIncludingInactive: vi.fn(), getById: vi.fn(), create: vi.fn(), update: vi.fn(), updateSortOrder: vi.fn(), getModelAllowlistCandidates: vi.fn(), toggleStatus: vi.fn() }))
const accountsAPI = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/accounts', () => ({ default: accountsAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: vi.fn() }), { getState: () => ({ showToast: vi.fn() }) }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
}
const row = { id: 1, name: 'Alpha', sort_order: 0, platform: 'anthropic', status: 'active', rate_multiplier: 1, created_at: '2026-01-01' }

beforeEach(() => {
  vi.clearAllMocks()
  groupsAPI.list.mockResolvedValue({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 })
  groupsAPI.getUsageSummary.mockResolvedValue([])
  groupsAPI.getAllIncludingInactive.mockResolvedValue([row])
  groupsAPI.getModelAllowlistCandidates.mockResolvedValue([])
  groupsAPI.create.mockResolvedValue(row)
  groupsAPI.update.mockResolvedValue(row)
  groupsAPI.toggleStatus.mockResolvedValue(row)
  accountsAPI.list.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 200, pages: 1 })
})

describe('structured group editor', () => {
  // Editing unrelated fields must not clear supported composite switches.
  // An unknown future model survives, blank is absent and zero is a real price.
  it('preserves composite fast settings and distinguishes blank from free video prices', async () => {
    groupsAPI.getById.mockResolvedValue({ ...row, platform: 'composite', force_openai_fast: true,
      force_openai_ultrafast: true, free_openai_fast: true, video_model_prices: { future: { '4k': 0.9 } } })
    const user = userEvent.setup()
    render(<GroupsPage />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getAllByRole('button', { name: 'Edit' })[0])
    await user.click(await screen.findByRole('button', { name: 'media' }))
    const first = screen.getAllByLabelText('480p')[0]
    await user.type(first, '0')
    const next = screen.getAllByLabelText('720p')[0]
    await user.type(next, '5')
    await user.clear(next)
    expect(groupsAPI.update).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Save group' }))
    await waitFor(() => expect(groupsAPI.update).toHaveBeenCalledWith(1, expect.objectContaining({
      force_openai_fast: true, force_openai_ultrafast: true, free_openai_fast: true,
      video_model_prices: { 'grok-imagine-video': { '480p': 0 }, future: { '4k': 0.9 } },
    })))
  })

  it('submits typed routing and limit fields while preserving null versus zero', async () => {
    const user = userEvent.setup()
    render(<GroupsPage />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'Create group' }))
    await user.type(screen.getByLabelText(/Name/), 'Typed group')
    await user.click(screen.getByRole('button', { name: 'limits' }))
    await user.type(screen.getByLabelText('weekly limit usd'), '0')
    await user.click(screen.getByRole('button', { name: 'routing' }))
    await user.click(screen.getByRole('switch', { name: 'Enable model allowlist' }))
    await user.type(screen.getByLabelText('Allowed models'), 'claude-sonnet{Enter}claude-opus')
    await user.click(screen.getByRole('button', { name: 'Save group' }))
    await waitFor(() => expect(groupsAPI.create).toHaveBeenCalled())
    const payload = groupsAPI.create.mock.calls[0][0]
    expect(payload).toMatchObject({ name: 'Typed group', platform: 'anthropic', weekly_limit_usd: 0, daily_limit_usd: null, model_allowlist: { enabled: true, models: ['claude-sonnet', 'claude-opus'] } })
    expect(payload).not.toHaveProperty('id')
  })

  it('loads full detail before editing and preserves unknown server contracts plus billing revision', async () => {
    const full = { ...row, description: 'full detail', billing_policy_version: 4, future_group_contract: { nested: ['keep'] }, model_allowlist: { enabled: true, models: ['kept-model'] } }
    groupsAPI.getById.mockResolvedValue(full)
    const user = userEvent.setup()
    render(<GroupsPage />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getAllByRole('button', { name: 'Edit' })[0])
    const name = await screen.findByLabelText(/Name/)
    await waitFor(() => expect(name).toHaveValue('Alpha'))
    await user.clear(name)
    await user.type(name, 'Renamed')
    await user.click(screen.getByRole('button', { name: 'Save group' }))
    await waitFor(() => expect(groupsAPI.update).toHaveBeenCalled())
    expect(groupsAPI.update).toHaveBeenCalledWith(1, expect.objectContaining({ name: 'Renamed', expected_billing_policy_version: 4, future_group_contract: { nested: ['keep'] }, model_allowlist: { enabled: true, models: ['kept-model'] } }))
  })

  it('reports per-group partial success without discarding failed IDs', async () => {
    groupsAPI.list.mockResolvedValue({ items: [row, { ...row, id: 2, name: 'Beta' }], total: 2, page: 1, page_size: 20, pages: 1 })
    groupsAPI.toggleStatus.mockResolvedValueOnce(row).mockRejectedValueOnce(new Error('conflict'))
    const user = userEvent.setup()
    render(<GroupsPage />, { wrapper })
    await screen.findByText('Beta')
    await user.click(screen.getAllByRole('checkbox', { name: 'Select page' })[0])
    await user.click(screen.getByRole('button', { name: 'Activate' }))
    const dialog = await screen.findByRole('dialog', { name: 'Batch group operation result' })
    expect(dialog).toHaveTextContent(/"failed": 1/)
    expect(dialog).toHaveTextContent(/conflict/)
  })

  it('rejects an enabled empty model allowlist without writing', async () => {
    const user = userEvent.setup()
    render(<GroupsPage />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'Create group' }))
    await user.type(screen.getByLabelText(/Name/), 'Invalid allowlist')
    await user.click(screen.getByRole('button', { name: 'routing' }))
    await user.click(screen.getByRole('switch', { name: 'Enable model allowlist' }))
    await user.click(screen.getByRole('button', { name: 'Save group' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/at least one model/i)
    expect(groupsAPI.create).not.toHaveBeenCalled()
  })
})
