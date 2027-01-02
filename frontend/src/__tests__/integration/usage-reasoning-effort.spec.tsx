import { act, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import UserUsagePage from '@/features/user/UsagePage'
import AdminUsagePage from '@/features/admin/UsagePage'
import { useAppStore } from '@/stores/app'

const api = vi.hoisted(() => ({ query: vi.fn(), stats: vi.fn(), models: vi.fn(), snapshot: vi.fn(),
  keys: vi.fn(), groups: vi.fn(), adminList: vi.fn(), adminStats: vi.fn(), adminSnapshot: vi.fn(),
  adminModels: vi.fn(), user: vi.fn(), errors: vi.fn(), searchUsers: vi.fn(), searchKeys: vi.fn(),
  adminGroups: vi.fn(), accounts: vi.fn(), cleanup: vi.fn() }))
vi.mock('@/api', () => ({ usageAPI: { query: api.query, getStats: api.stats, getDashboardModels: api.models, getDashboardSnapshotV2: api.snapshot },
  keysAPI: { list: api.keys }, userGroupsAPI: { getAvailable: api.groups } }))
vi.mock('@/api/admin/usage', () => ({ default: { list: api.adminList, getStats: api.adminStats, listCleanupTasks: api.cleanup }, adminUsageAPI: { list: api.adminList, getStats: api.adminStats } }))
vi.mock('@/api/admin', () => ({ adminAPI: { usage: { searchUsers: api.searchUsers, searchApiKeys: api.searchKeys },
  dashboard: { getSnapshotV2: api.adminSnapshot, getModelStats: api.adminModels }, users: { getById: api.user },
  ops: { listRequestErrors: api.errors }, groups: { list: api.adminGroups }, accounts: { list: api.accounts } } }))
vi.mock('i18next', () => ({ default: { t: (key: string) => key, resolvedLanguage: 'en', language: 'en' } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/views/admin/ops/components/OpsErrorDetailModal', () => ({ default: () => null }))

const base = { model: 'gpt-5.4', reasoning_effort: 'max', actual_cost: 0.01, total_cost: 0.01,
  rate_multiplier: 1, input_cost: 0.01, output_cost: 0, cache_creation_cost: 0, cache_read_cost: 0,
  input_tokens: 8, output_tokens: 2, cache_creation_tokens: 0, cache_read_tokens: 0,
  cache_creation_5m_tokens: 0, cache_creation_1h_tokens: 0, image_count: 0, billing_mode: 'token',
  request_type: 'sync', stream: false, created_at: '2026-08-25T00:00:00Z', api_key: { name: 'user-key' } }
const userLog = { ...base, id: 11, request_id: 'req-user-mapped' }
const adminLog = { ...userLog, request_id: 'req-admin-mapped', user_id: 7,
  user: { email: 'user@example.test' }, account: { name: 'codex-wang' }, upstream_reasoning_effort: 'xhigh' }
const emptyStats = { total_requests: 1, total_input_tokens: 10, total_output_tokens: 20, total_cache_tokens: 0,
  total_tokens: 30, total_cost: 0.1, total_actual_cost: 0.08, average_duration_ms: 12,
  endpoints: [], upstream_endpoints: [], endpoint_paths: [] }

beforeEach(() => {
  vi.resetAllMocks()
  Object.defineProperty(window, 'matchMedia', { writable: true, value: vi.fn().mockImplementation(query => ({ matches: false, media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() })) })
  useAppStore.setState({ showError: vi.fn(), showSuccess: vi.fn(), showWarning: vi.fn(), showInfo: vi.fn() })
  api.query.mockResolvedValue({ items: [userLog], total: 1, pages: 1 })
  api.stats.mockResolvedValue(emptyStats)
  api.models.mockResolvedValue({ models: [], start_date: '2026-08-25', end_date: '2026-08-25' })
  api.snapshot.mockResolvedValue({ generated_at: '2026-08-25T00:00:00Z', start_date: '2026-08-25', end_date: '2026-08-25', granularity: 'hour', trend: [], groups: [] })
  api.keys.mockResolvedValue({ items: [{ id: 1, name: 'user-key' }], pages: 1 })
  api.groups.mockResolvedValue([{ id: 1, name: 'default' }])
  api.adminList.mockResolvedValue({ items: [adminLog], total: 1, pages: 1 })
  api.adminStats.mockResolvedValue(emptyStats)
  api.adminSnapshot.mockResolvedValue({ trend: [], models: [], groups: [] })
  api.adminModels.mockResolvedValue({ models: [] })
  api.user.mockResolvedValue({ id: 7, email: 'user@example.test' })
  api.errors.mockResolvedValue({ items: [], total: 0 })
  api.searchUsers.mockResolvedValue([])
  api.searchKeys.mockResolvedValue([])
  api.adminGroups.mockResolvedValue({ items: [], total: 0 })
  api.accounts.mockResolvedValue({ items: [], total: 0 })
  api.cleanup.mockResolvedValue({ items: [], total: 0 })
})
async function settle() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) }) }

// Reasoning effort is model metadata, not a separate column. Users see only
// requested effort; admins additionally see the mapped value and arrow. Missing
// mappings must not invent an arrow or a mapped value.
describe('usage reasoning effort integration', () => {
  it('shows only requested effort beneath the user model by default', async () => {
    render(<MemoryRouter><UserUsagePage /></MemoryRouter>)
    await settle()
    const cell = await screen.findByRole('cell', { name: /gpt-5.4/ })
    expect(within(cell).getByTestId('usage-model-metadata')).toHaveTextContent('Max')
    expect(cell).not.toHaveTextContent(/XHigh|↳/)
    expect(screen.queryByTestId('reasoning-effort-cell')).toBeNull()
    expect(screen.queryByRole('columnheader', { name: 'usage.reasoningEffort' })).toBeNull()
  })

  it('shows requested and mapped effort beneath the admin model by default', async () => {
    render(<MemoryRouter initialEntries={['/admin/usage']}><AdminUsagePage /></MemoryRouter>)
    await settle()
    const model = await screen.findByText('gpt-5.4')
    const cell = model.closest('td')!
    expect(within(cell).getByTestId('usage-model-metadata')).toHaveTextContent('Max')
    expect(cell).toHaveTextContent('XHigh')
    expect(cell).toHaveTextContent('↳')
    expect(screen.queryByRole('columnheader', { name: 'usage.reasoningEffort' })).toBeNull()
  })

  it('shows a single requested value when the admin effort was not mapped', async () => {
    api.adminList.mockResolvedValue({ items: [{ ...adminLog, request_id: 'req-admin-plain', reasoning_effort: 'high', upstream_reasoning_effort: null }], total: 1, pages: 1 })
    render(<MemoryRouter initialEntries={['/admin/usage']}><AdminUsagePage /></MemoryRouter>)
    await settle()
    const cell = (await screen.findByText('gpt-5.4')).closest('td')!
    expect(within(cell).getByTestId('usage-model-metadata')).toHaveTextContent('High')
    expect(cell).not.toHaveTextContent('↳')
  })

  it('displays Persistent reasoning effort and downgraded Persistent mapping', async () => {
    api.query.mockResolvedValue({
      items: [{ ...userLog, request_id: 'req-user-persistent', model: 'gpt-6.3-astra', reasoning_effort: 'persistent' }],
      total: 1,
      pages: 1,
    })
    const userView = render(<MemoryRouter><UserUsagePage /></MemoryRouter>)
    await settle()
    const userCell = await screen.findByRole('cell', { name: /gpt-6\.3-astra/ })
    expect(within(userCell).getByTestId('usage-model-metadata')).toHaveTextContent('Persistent')
    userView.unmount()

    api.adminList.mockResolvedValue({
      items: [{ ...adminLog, request_id: 'req-admin-persistent-capped', model: 'gpt-6.3-astra', reasoning_effort: 'persistent', upstream_reasoning_effort: 'high' }],
      total: 1,
      pages: 1,
    })
    render(<MemoryRouter initialEntries={['/admin/usage']}><AdminUsagePage /></MemoryRouter>)
    await settle()
    const adminCell = (await screen.findByText('gpt-6.3-astra')).closest('td')!
    expect(within(adminCell).getByTestId('usage-model-metadata')).toHaveTextContent('Persistent')
    expect(adminCell).toHaveTextContent('High')
    expect(adminCell).toHaveTextContent('↳')
  })
})
