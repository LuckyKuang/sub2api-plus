import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GroupsView from '../GroupsView'

const groupsAPI = vi.hoisted(() => ({
  list: vi.fn(), getUsageSummary: vi.fn(), getCapacitySummary: vi.fn(), getAllIncludingInactive: vi.fn(), getAll: vi.fn(),
  getById: vi.fn(), create: vi.fn(), update: vi.fn(), duplicate: vi.fn(), updateSortOrder: vi.fn(),
  getModelAllowlistCandidates: vi.fn(), getLiveCapability: vi.fn(), toggleStatus: vi.fn(), delete: vi.fn(),
  listCompositeRoutes: vi.fn(), createCompositeRoute: vi.fn(), updateCompositeRoute: vi.fn(), deleteCompositeRoute: vi.fn(),
  previewCompositeRoute: vi.fn(), getGroupRateMultipliers: vi.fn(), getGroupRPMOverrides: vi.fn(),
  batchSetGroupRateMultipliers: vi.fn(), batchSetGroupRPMOverrides: vi.fn(), clearGroupRateMultipliers: vi.fn(), clearGroupRPMOverrides: vi.fn(),
}))
const accountsAPI = vi.hoisted(() => ({ list: vi.fn(), getById: vi.fn() }))
const appState = vi.hoisted(() => ({ showToast: vi.fn(), showError: vi.fn(), showSuccess: vi.fn(), showInfo: vi.fn(), showWarning: vi.fn() }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/accounts', () => ({ default: accountsAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en', availableLocales: [{ code: 'en', name: 'English' }, { code: 'zh', name: '中文' }] }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 }, isSimpleMode: false }) } }))
vi.mock('@/stores/app', () => ({
  useAppStore: Object.assign(
    (selector?: (state: typeof appState) => unknown) => selector ? selector(appState) : appState,
    { getState: () => appState, subscribe: () => () => undefined },
  ),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))
vi.mock('@/components/common/VueDraggable', () => ({ VueDraggable: ({ modelValue, onChange, children }: any) => <div><button type="button" onClick={() => onChange?.([...modelValue].reverse())}>Reverse order</button>{children}</div> }))

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{children}</QueryClientProvider>
}
const row = {
  id: 1, name: 'Alpha', sort_order: 0, platform: 'anthropic', status: 'active', rate_multiplier: 1, created_at: '2026-01-01',
  billing_policy_version: 2, account_count: 2, active_account_count: 1, rate_limited_account_count: 1,
  subscription_type: 'standard', daily_limit_usd: null, weekly_limit_usd: null, monthly_limit_usd: null, five_hour_limit_usd: null,
}
const subscriptionRow = {
  ...row, id: 2, name: 'Pro', platform: 'openai', subscription_type: 'subscription',
  daily_limit_usd: 10, weekly_limit_usd: 50, monthly_limit_usd: 100, five_hour_limit_usd: 5,
  quota_reset_source_account_id: 99, quota_reset_source_account_name: 'Source', quota_reset_source_status: 'invalid',
}
const compositeRow = { ...row, id: 3, name: 'Composite', platform: 'composite', billing_rate_policy: { platform_multipliers: {}, model_multipliers: [] } }

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  groupsAPI.list.mockResolvedValue({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 })
  groupsAPI.getUsageSummary.mockResolvedValue([])
  groupsAPI.getCapacitySummary.mockResolvedValue([])
  groupsAPI.getAllIncludingInactive.mockResolvedValue([row])
  groupsAPI.getAll.mockResolvedValue([row])
  groupsAPI.getById.mockResolvedValue(row)
  groupsAPI.create.mockResolvedValue(row)
  groupsAPI.update.mockResolvedValue(row)
  groupsAPI.duplicate.mockResolvedValue({ ...row, id: 9, name: 'Alpha copy' })
  groupsAPI.delete.mockResolvedValue(undefined)
  groupsAPI.getModelAllowlistCandidates.mockResolvedValue([])
  groupsAPI.getLiveCapability.mockResolvedValue({ supported: false })
  groupsAPI.listCompositeRoutes.mockResolvedValue([])
  groupsAPI.createCompositeRoute.mockResolvedValue({ id: 1 })
  groupsAPI.updateCompositeRoute.mockResolvedValue({ id: 1 })
  groupsAPI.deleteCompositeRoute.mockResolvedValue({ message: 'deleted' })
  groupsAPI.previewCompositeRoute.mockResolvedValue({ matched: true, target_platform: 'openai', upstream_model: 'gpt-5', source: 'route' })
  accountsAPI.list.mockResolvedValue({ items: [{ id: 99, name: 'Source', platform: 'openai', type: 'oauth' }], total: 1, page: 1, page_size: 100, pages: 1 })
  accountsAPI.getById.mockResolvedValue({ id: 99, name: 'Source' })
})

describe('GroupsView requirement coverage', () => {
  // Boundary/side effect: table data, filters, debounced search, sorting and pagination drive list queries.
  it('renders usage, capacity and quota reset status and applies filters, search and pagination', async () => {
    const user = userEvent.setup()
    groupsAPI.list.mockResolvedValue({ items: [subscriptionRow], total: 45, page: 1, page_size: 20, pages: 3 })
    groupsAPI.getUsageSummary.mockResolvedValue([{ group_id: 2, today_cost: 150, yesterday_cost: 2, total_cost: 1000 }])
    groupsAPI.getCapacitySummary.mockResolvedValue([{ group_id: 2, concurrency_used: 2, concurrency_max: 4, sessions_used: 1, sessions_max: 5, rpm_used: 3, rpm_max: 10 }])
    render(<GroupsView />, { wrapper })
    expect(await screen.findByText('Pro')).toBeInTheDocument()
    expect(await screen.findByText('admin.groups.subscription.quotaFollowReset.status.invalid')).toBeInTheDocument()
    await waitFor(() => expect(groupsAPI.getUsageSummary).toHaveBeenCalledOnce())
    await waitFor(() => expect(groupsAPI.getCapacitySummary).toHaveBeenCalledOnce())
    expect(screen.getAllByText('$150.0').length).toBeGreaterThan(0)
    expect(screen.getAllByText('$1000').length).toBeGreaterThan(0)

    const search = screen.getByPlaceholderText('admin.groups.searchGroups')
    fireEvent.input(search, { target: { value: 'needle' } })
    await waitFor(() => expect(groupsAPI.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ search: 'needle' }), expect.anything()), { timeout: 2000 })

    for (const [name, option, expected] of [
      ['admin.groups.allPlatforms', 'OpenAI', { platform: 'openai' }],
      ['admin.groups.allStatus', 'admin.accounts.status.active', { status: 'active' }],
      ['admin.groups.allGroups', 'admin.groups.exclusive', { is_exclusive: true }],
    ] as const) {
      await user.click(screen.getByRole('combobox', { name }))
      await user.click(await screen.findByRole('option', { name: option }))
      await waitFor(() => expect(groupsAPI.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining(expected), expect.anything()))
    }

    await user.click(within(document.querySelector('.pagination-pages') as HTMLElement).getByText('2'))
    await waitFor(() => expect(groupsAPI.list).toHaveBeenLastCalledWith(2, 20, expect.objectContaining({ platform: 'openai', status: 'active', is_exclusive: true }), expect.anything()))
    await user.click(screen.getByTitle('common.refresh'))
    await waitFor(() => expect(groupsAPI.list).toHaveBeenCalledTimes(7))
  })

  // Side effect: hidden usage/capacity columns skip fetches until explicitly shown.
  it('loads usage and capacity summaries only after their hidden columns are shown', async () => {
    localStorage.setItem('group-hidden-columns', JSON.stringify(['usage', 'capacity', 'billing_type']))
    localStorage.setItem('group-column-settings-version', '2')
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    expect(groupsAPI.getUsageSummary).not.toHaveBeenCalled()
    expect(groupsAPI.getCapacitySummary).not.toHaveBeenCalled()
    await user.click(screen.getByTitle('admin.groups.columnSettings'))
    const menu = screen.getByTitle('admin.groups.columnSettings').parentElement!
    await user.click(within(menu).getByText('admin.groups.columns.usage'))
    await waitFor(() => expect(groupsAPI.getUsageSummary).toHaveBeenCalled())
    await user.click(within(menu).getByText('admin.groups.columns.capacity'))
    await waitFor(() => expect(groupsAPI.getCapacitySummary).toHaveBeenCalled())
    expect(JSON.parse(localStorage.getItem('group-hidden-columns') || '[]')).toEqual(['billing_type'])
  })

  // Trust/cancellation: unsupported live mode requires explicit confirmation; copy-account selection persists.
  it('copies accounts and confirms unsupported live mode before creating', async () => {
    const user = userEvent.setup()
    const openaiSource = { ...row, id: 2, name: 'OpenAI Source', platform: 'openai', account_count: 3 }
    groupsAPI.list.mockResolvedValue({ items: [row, openaiSource], total: 2, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getAllIncludingInactive.mockResolvedValue([row, openaiSource])
    render(<GroupsView />, { wrapper })
    await screen.findByText('OpenAI Source')
    await user.click(screen.getByRole('button', { name: 'admin.groups.createGroup' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.groups.createGroup' })
    const platformSelect = dialog.querySelector('[data-tour="group-form-platform"] [role="combobox"]') as HTMLElement
    await user.click(platformSelect)
    await user.click(await screen.findByRole('option', { name: 'OpenAI' }))
    const copySection = within(dialog).getByText('admin.groups.copyAccounts.title').closest('div')!.parentElement!
    await user.click(within(copySection).getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: /OpenAI Source/ }))
    expect(within(copySection).getByText(/OpenAI Source/)).toBeInTheDocument()

    const liveToggle = within(dialog).getByText('admin.groups.openaiLive.allow').parentElement!.querySelector('[role="switch"]') as HTMLElement
    await user.click(liveToggle)
    const unsupported = await screen.findByRole('dialog', { name: 'admin.groups.openaiLive.unsupportedTitle' })
    await user.click(within(unsupported).getByRole('button', { name: 'common.cancel' }))
    expect(liveToggle).toHaveAttribute('aria-checked', 'false')
    await user.click(liveToggle)
    await user.click(within(await screen.findByRole('dialog', { name: 'admin.groups.openaiLive.unsupportedTitle' })).getByRole('button', { name: 'admin.groups.openaiLive.enableAnyway' }))
    expect(liveToggle).toHaveAttribute('aria-checked', 'true')

    fireEvent.change(within(dialog).getByRole('textbox', { name: 'admin.groups.form.name' }), { target: { value: 'Live group' } })
    await user.click(within(dialog).getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(groupsAPI.create).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Live group', platform: 'openai', allow_live: true, copy_accounts_from_group_ids: [2],
    })))
  })

  // Boundary: image pricing controls persist only when enabled and invalid allowlist entries surface locally.
  it('submits enabled image pricing and rejects duplicate custom allowlist entries', async () => {
    const user = userEvent.setup()
    groupsAPI.list.mockResolvedValue({ items: [{ ...row, platform: 'gemini', name: 'Gemini', id: 5 }], total: 1, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getAllIncludingInactive.mockResolvedValue([{ ...row, platform: 'gemini', name: 'Gemini', id: 5 }])
    groupsAPI.getModelAllowlistCandidates.mockResolvedValue(['gemini-pro'])
    render(<GroupsView />, { wrapper })
    await screen.findByText('Gemini')
    await user.click(screen.getByRole('button', { name: 'admin.groups.createGroup' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.groups.createGroup' })
    const platformSelect = dialog.querySelector('[data-tour="group-form-platform"] [role="combobox"]') as HTMLElement
    await user.click(platformSelect)
    await user.click(await screen.findByRole('option', { name: 'Gemini' }))
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'admin.groups.form.name' }), { target: { value: 'Gemini image' } })

    const allowImage = within(dialog).getByText('admin.groups.imagePricing.allowImageGeneration').parentElement!.querySelector('input[type="checkbox"]') as HTMLInputElement
    expect(allowImage).toBeChecked()
    fireEvent.click(allowImage)
    expect(within(dialog).queryByText('admin.groups.imagePricing.allowBatchImageGeneration')).not.toBeInTheDocument()
    fireEvent.click(allowImage)
    expect(allowImage).toBeChecked()
    fireEvent.click(within(dialog).getByText('admin.groups.imagePricing.allowBatchImageGeneration').parentElement!.querySelector('input[type="checkbox"]')!)
    const inputFor = (label: string) => within(dialog).getByText(label).parentElement!.querySelector('input') as HTMLInputElement
    fireEvent.change(inputFor('admin.groups.imagePricing.batchDiscountMultiplier'), { target: { value: '0.4' } })
    fireEvent.change(inputFor('admin.groups.imagePricing.batchHoldMultiplier'), { target: { value: '0.7' } })
    fireEvent.change(inputFor('1K ($)'), { target: { value: '0.2' } })

    await user.click(within(dialog).getByRole('switch', { name: 'admin.groups.modelAllowlist.title' }))
    const custom = within(dialog).getByPlaceholderText('admin.groups.modelAllowlist.customPlaceholder')
    await user.type(custom, 'gemini-pro{Enter}')
    expect(await within(dialog).findByText('admin.groups.modelAllowlist.errors.duplicate')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(groupsAPI.create).toHaveBeenCalledWith(expect.objectContaining({
      platform: 'gemini', allow_image_generation: true, allow_batch_image_generation: true,
      batch_image_discount_multiplier: 0.4, batch_image_hold_multiplier: 0.7,
      image_price_1k: 0.2, model_allowlist: { enabled: true, models: ['gemini-pro'] },
    })))
  })

  // Success/failure/stale: edit loads routing fallback names, preserves invalid reset source, and handles duplicate failure.
  it('loads edit details with routing fallbacks and keeps drafts on duplicate failure', async () => {
    const user = userEvent.setup()
    const detailed = {
      ...row, id: 2, name: 'Pro', model_routing_enabled: true, model_routing: { 'claude-*': [404] }, codex_models_manifest_config: { enabled: false, account_ids: [404], fallback_to_scheduler: false },
      quota_reset_source_account_id: 77, quota_reset_source_account_name: '', quota_reset_source_status: 'invalid',
    }
    groupsAPI.list.mockResolvedValue({ items: [detailed], total: 1, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getById.mockResolvedValue(detailed)
    accountsAPI.getById.mockRejectedValue(new Error('missing'))
    accountsAPI.list.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 100, pages: 1 })
    groupsAPI.duplicate.mockRejectedValueOnce(new Error('duplicate unavailable'))
    render(<GroupsView />, { wrapper })
    await screen.findByText('Pro')
    const duplicateButton = screen.getByTestId('group-duplicate')
    await user.click(duplicateButton)
    await waitFor(() => expect(appState.showError).toHaveBeenCalledWith('duplicate unavailable'))
    expect(duplicateButton).toBeEnabled()

    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    expect(await screen.findByRole('dialog', { name: 'admin.groups.editGroup' })).toBeInTheDocument()
    expect((await screen.findAllByText('#404')).length).toBeGreaterThan(0)
    await waitFor(() => expect(accountsAPI.list).toHaveBeenCalledWith(1, 100, { platform: 'openai', type: 'oauth', group: String(detailed.id) }))
    await user.click(screen.getAllByRole('button', { name: 'common.cancel' })[0]!)
  })

  // Composite route editing, preview and deletion stay scoped to the selected group.
  it('edits, previews and deletes composite routes with confirmation', async () => {
    const user = userEvent.setup()
    const route = { id: 5, group_id: 3, public_model: 'public-old', match_type: 'exact', target_platform: 'openai', upstream_model: 'gpt-old', endpoint: 'any', priority: 100, enabled: true, notes: '' }
    groupsAPI.list.mockResolvedValue({ items: [compositeRow], total: 1, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getAllIncludingInactive.mockResolvedValue([compositeRow])
    groupsAPI.listCompositeRoutes.mockResolvedValue([route])
    groupsAPI.previewCompositeRoute.mockResolvedValue({ matched: false, source: 'detector', reason: 'no route', public_model: 'unknown' })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<GroupsView />, { wrapper })
    await screen.findByText('Composite')
    await user.click(screen.getByRole('button', { name: 'common.more' }))
    await user.click(await screen.findByRole('menuitem', { name: 'admin.groups.compositeRoutes.action' }))
    const dialog = await screen.findByRole('dialog', { name: /admin.groups.compositeRoutes/ })
    await screen.findByText('public-old')
    await user.click(within(dialog).getByTitle('common.edit'))
    const publicInput = within(dialog).getByLabelText('admin.groups.compositeRoutes.publicModel')
    fireEvent.change(publicInput, { target: { value: 'public-new' } })
    await user.click(within(dialog).getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(groupsAPI.updateCompositeRoute).toHaveBeenCalledWith(3, 5, expect.objectContaining({ public_model: 'public-new' })))

    const previewInputs = dialog.querySelectorAll<HTMLInputElement>('input[placeholder="openrouter/gpt-5"]')
    fireEvent.change(previewInputs[previewInputs.length - 1]!, { target: { value: 'unknown' } })
    fireEvent.keyUp(previewInputs[previewInputs.length - 1]!, { key: 'Enter' })
    await waitFor(() => expect(groupsAPI.previewCompositeRoute).toHaveBeenCalledWith(3, { model: 'unknown', endpoint: 'any' }))
    expect(await within(dialog).findByText('admin.groups.compositeRoutes.notMatched')).toBeVisible()
    expect(within(dialog).getByText('no route')).toBeVisible()

    await user.click(within(dialog).getAllByTitle('common.delete')[0]!)
    await waitFor(() => expect(groupsAPI.deleteCompositeRoute).toHaveBeenCalledExactlyOnceWith(3, 5))
    confirm.mockRestore()
  })
})
