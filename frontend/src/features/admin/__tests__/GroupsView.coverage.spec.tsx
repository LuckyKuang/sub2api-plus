import type { ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
const setups = vi.hoisted(() => [] as Record<string, any>[])
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return { ...actual, useSetup: (setup: Parameters<typeof actual.useSetup>[0], props: unknown) => {
    const state = actual.useSetup(setup, props)
    setups.push(state)
    return state
  } }
})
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
vi.mock('@/components/common/DraggableList', () => ({ DraggableList: ({ modelValue, onChange, children }: any) => <div><button type="button" onClick={() => onChange?.([...modelValue].reverse())}>Reverse order</button>{children}</div> }))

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
  for (const fn of [...Object.values(groupsAPI), ...Object.values(accountsAPI)]) fn.mockReset()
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

describe('GroupsView advanced create and edit controls', () => {
  it('covers subscription limits, image pricing, allowlist actions, fast flags, dispatch mappings and filters', async () => {
    const user = userEvent.setup()
    groupsAPI.getModelAllowlistCandidates.mockResolvedValue(['gpt-*', 'gpt-5'])
    groupsAPI.getAllIncludingInactive.mockResolvedValue([row, { ...row, id: 2, name: 'Source OpenAI', platform: 'openai', account_count: 1 }])
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'admin.groups.createGroup' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.groups.createGroup' })
    await user.click(dialog.querySelector('[data-tour="group-form-platform"] [role="combobox"]')!)
    await user.click(await screen.findByRole('option', { name: 'OpenAI' }))
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'admin.groups.form.name' }), { target: { value: 'OpenAI advanced' } })

    await user.click(within(dialog).getByRole('combobox', { name: 'admin.groups.subscription.type' }))
    await user.click(await screen.findByRole('option', { name: 'admin.groups.subscription.subscription' }))
    fireEvent.change(within(dialog).getByLabelText('admin.groups.subscription.dailyLimit'), { target: { value: '10' } })
    fireEvent.change(within(dialog).getByLabelText('admin.groups.subscription.weeklyLimit'), { target: { value: '20' } })
    fireEvent.change(within(dialog).getByText('admin.groups.subscription.monthlyLimit').parentElement!.querySelector('input')!, { target: { value: '30' } })
    fireEvent.change(within(dialog).getByText('admin.groups.subscription.fiveHourLimit').parentElement!.querySelector('input')!, { target: { value: '5' } })

    const allowImageLabel = within(dialog).getByText('admin.groups.imagePricing.allowImageGeneration').closest('label')!
    fireEvent.click(allowImageLabel.querySelector('input')!)
    fireEvent.click(within(dialog).getByText('admin.groups.imagePricing.perImageBilling').closest('label')!.querySelector('input')!)
    fireEvent.click(within(dialog).getByText('admin.groups.imagePricing.independentMultiplier').closest('label')!.querySelector('input')!)
    fireEvent.change(within(dialog).getByText('admin.groups.imagePricing.imageMultiplier').parentElement!.querySelector('input')!, { target: { value: '0.5' } })
    fireEvent.change(within(dialog).getByText('2K ($)').parentElement!.querySelector('input')!, { target: { value: '0.3' } })
    fireEvent.change(within(dialog).getByText('4K ($)').parentElement!.querySelector('input')!, { target: { value: '0.4' } })

    await user.click(within(dialog).getByRole('switch', { name: 'admin.groups.modelAllowlist.title' }))
    await within(dialog).findByText('gpt-*')
    await user.click(within(dialog).getByRole('button', { name: 'admin.groups.modelAllowlist.selectAll' }))
    await user.click(within(dialog).getByRole('button', { name: 'admin.groups.modelAllowlist.invertSelection' }))
    const allowlistItems = within(dialog).getByText('gpt-*').closest('.flex.items-center.gap-2')!
    const moveButtons = allowlistItems.querySelectorAll('button')
    await user.click(moveButtons[1]!)
    const custom = within(dialog).getByPlaceholderText('admin.groups.modelAllowlist.customPlaceholder')
    await user.type(custom, 'gpt-custom')
    fireEvent.keyDown(custom, { key: 'Enter' })

    await user.click(within(dialog).getByTestId('create-force-openai-fast'))
    await user.click(within(dialog).getByTestId('create-force-openai-ultrafast'))
    await user.click(within(dialog).getByTestId('create-free-openai-fast'))

    const dispatchToggle = within(dialog).getByText('admin.groups.openaiMessages.allowDispatch').parentElement!.querySelector('[role="switch"]')!
    await user.click(dispatchToggle)
    await user.click(within(dialog).getByRole('button', { name: /admin\.groups\.openaiMessages\.addExactMapping/ }))
    fireEvent.change(within(dialog).getByPlaceholderText('admin.groups.openaiMessages.claudeModelPlaceholder'), { target: { value: 'claude-x' } })
    fireEvent.change(within(dialog).getByPlaceholderText('admin.groups.openaiMessages.targetModelPlaceholder'), { target: { value: 'gpt-x' } })
    await user.click(within(dialog).getByTitle('admin.groups.openaiMessages.removeExactMapping'))
    await user.click(within(dialog).getByRole('button', { name: /admin\.groups\.openaiMessages\.addExactMapping/ }))
    await user.click(within(dialog).getByRole('switch', { name: 'admin.groups.accountFilters.oauthOnly' }))
    await user.click(within(dialog).getByRole('switch', { name: 'admin.groups.accountFilters.privacySetOnly' }))
    await user.click(within(dialog).getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(groupsAPI.create).toHaveBeenCalledWith(expect.objectContaining({
      platform: 'openai', subscription_type: 'subscription', daily_limit_usd: 10, weekly_limit_usd: 20, monthly_limit_usd: 30, five_hour_limit_usd: 5,
      allow_image_generation: true, image_count_billing: true, image_rate_independent: true, image_rate_multiplier: 0.5, image_price_2k: 0.3, image_price_4k: 0.4,
      force_openai_fast: true, force_openai_ultrafast: true, free_openai_fast: true,
      allow_messages_dispatch: true, require_oauth_only: true, require_privacy_set: true,
      model_allowlist: expect.objectContaining({ enabled: true }),
    })))
  }, 20_000)

  it('covers anthropic routing rules creation with account search and rule management', async () => {
    const user = userEvent.setup()
    accountsAPI.getById.mockResolvedValue({ id: 99, name: 'Source' })
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'admin.groups.createGroup' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.groups.createGroup' })
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'admin.groups.form.name' }), { target: { value: 'Anthropic routing' } })
    await user.click(within(dialog).getByRole('switch', { name: 'admin.groups.modelRouting.title' }))
    await user.click(within(dialog).getByRole('button', { name: /admin\.groups\.modelRouting\.addRule/ }))
    fireEvent.change(within(dialog).getByLabelText('admin.groups.modelRouting.modelPattern'), { target: { value: 'claude-*' } })
    const accountSearch = within(dialog).getByLabelText('admin.groups.modelRouting.searchAccountPlaceholder')
    fireEvent.focus(accountSearch)
    fireEvent.input(accountSearch, { target: { value: 'source' } })
    await user.click(await within(dialog).findByRole('button', { name: /Source/ }))
    await user.click(within(dialog).getByRole('button', { name: /admin\.groups\.modelRouting\.addRule/ }))
    await user.click(within(dialog).getAllByTitle('admin.groups.modelRouting.removeRule')[0]!)
    await user.click(within(dialog).getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(groupsAPI.create).toHaveBeenCalledWith(expect.objectContaining({ platform: 'anthropic', model_routing_enabled: true })))
  }, 20_000)

  it('edits antigravity allowlist ordering and supported-model scope toggles', async () => {
    const user = userEvent.setup()
    const detailed = {
      ...row, id: 1, name: 'Alpha', platform: 'antigravity', status: 'active',
      model_allowlist: { enabled: true, models: ['claude-a', 'claude-*'] }, supported_model_scopes: ['claude'],
    }
    groupsAPI.list.mockResolvedValue({ items: [detailed], total: 1, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getById.mockResolvedValue(detailed)
    groupsAPI.getAllIncludingInactive.mockResolvedValue([detailed])
    groupsAPI.getModelAllowlistCandidates.mockResolvedValue(['claude-a', 'claude-b'])
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.groups.editGroup' })
    await waitFor(() => expect(within(dialog).getByText('claude-a')).toBeInTheDocument())
    await user.click(within(dialog).getByRole('button', { name: 'admin.groups.modelAllowlist.selectAll' }))
    await user.click(within(dialog).getByRole('button', { name: 'admin.groups.modelAllowlist.invertSelection' }))
    const custom = within(dialog).getByPlaceholderText('admin.groups.modelAllowlist.customPlaceholder')
    await user.type(custom, 'claude-custom{Enter}')
    const item = within(dialog).getByText('claude-custom').closest('.flex.items-center.gap-2')!
    await user.click(item.querySelectorAll('button')[0]!)
    await user.click(item.querySelectorAll('button')[1]!)
    const scopeLabel = within(dialog).getByText('admin.groups.supportedScopes.geminiText').closest('label')!
    fireEvent.click(scopeLabel.querySelector('input')!)
    await user.click(within(dialog).getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(groupsAPI.update).toHaveBeenCalled())
    expect(groupsAPI.update.mock.calls[0]![1]).toMatchObject({ platform: 'antigravity', model_allowlist: expect.objectContaining({ enabled: true }) })
  }, 20_000)
})

describe('GroupsView additional requirement coverage', () => {
  const state = () => setups.filter(candidate => typeof candidate.handleCreateGroup === 'function').at(-1)!

  it('shows Gemini grounding pricing and hides Grok voice pricing for Gemini groups', async () => {
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'admin.groups.createGroup' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.groups.createGroup' })
    await user.click(dialog.querySelector('[data-tour="group-form-platform"] [role="combobox"]')!)
    await user.click(await screen.findByRole('option', { name: 'Gemini' }))
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'admin.groups.form.name' }), { target: { value: 'Gemini grounding' } })
    expect(within(dialog).getByText('admin.groups.geminiGroundingPricing.title')).toBeInTheDocument()
    expect(within(dialog).getByText('admin.groups.geminiGroundingPricing.description')).toBeInTheDocument()
    expect(within(dialog).getByText('admin.groups.geminiGroundingPricing.price')).toBeInTheDocument()
    expect(within(dialog).queryByText('admin.groups.voicePricing.audioRealtimePerMin')).not.toBeInTheDocument()
    expect(within(dialog).queryByTestId('create-audio-realtime-price')).not.toBeInTheDocument()
    fireEvent.change(within(dialog).getByTestId('create-search-price'), { target: { value: '0.03' } })
    await user.click(within(dialog).getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(groupsAPI.create).toHaveBeenCalledWith(expect.objectContaining({
      platform: 'gemini',
      name: 'Gemini grounding',
      search_price_per_1k: 0.03,
    })))
  }, 20_000)

  it('creates Grok groups with video pricing, peak pricing and profit control validation', async () => {
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'admin.groups.createGroup' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.groups.createGroup' })
    await user.click(dialog.querySelector('[data-tour="group-form-platform"] [role="combobox"]')!)
    await user.click(await screen.findByRole('option', { name: 'Grok' }))
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'admin.groups.form.name' }), { target: { value: 'Grok video' } })

    await user.click(within(dialog).getByRole('combobox', { name: 'admin.groups.subscription.type' }))
    await user.click(await screen.findByRole('option', { name: 'admin.groups.subscription.subscription' }))

    fireEvent.click(within(dialog).getByText('admin.groups.videoPricing.independentMultiplier').closest('label')!.querySelector('input')!)
    fireEvent.change(within(dialog).getByText('admin.groups.videoPricing.videoMultiplier').parentElement!.querySelector('input')!, { target: { value: '0.5' } })
    fireEvent.change(within(dialog).getAllByText('480p ($/s)')[0]!.parentElement!.querySelector('input')!, { target: { value: '0.1' } })
    fireEvent.change(within(dialog).getAllByText('720p ($/s)')[0]!.parentElement!.querySelector('input')!, { target: { value: '0.2' } })
    fireEvent.change(within(dialog).getAllByText('1080p ($/s)')[0]!.parentElement!.querySelector('input')!, { target: { value: '0.3' } })
    fireEvent.change(within(dialog).getByTestId('create-grok-video-price-grok-imagine-video-480p'), { target: { value: '0.15' } })
    const clearedPrice = within(dialog).getByTestId('create-grok-video-price-grok-imagine-video-1.5-720p')
    fireEvent.change(clearedPrice, { target: { value: '0.25' } })
    fireEvent.change(clearedPrice, { target: { value: '' } })

    fireEvent.click(within(dialog).getByText('admin.groups.peakRate.enable').closest('label')!.querySelector('input')!)
    fireEvent.change(within(dialog).getByTitle('admin.groups.peakRate.multiplierHint'), { target: { value: '1.5' } })
    await act(async () => {
      state().createForm.peak_start = '08:00'
      state().createForm.peak_end = '22:00'
    })

    fireEvent.click(within(dialog).getByText('admin.groups.profitControl.enable').closest('label')!.querySelector('input')!)
    const minMargin = within(dialog).getByTitle('admin.groups.profitControl.minMarginHint')
    const safetyBuffer = within(dialog).getByTitle('admin.groups.profitControl.safetyBufferHint')
    fireEvent.change(minMargin, { target: { value: '60' } })
    fireEvent.change(safetyBuffer, { target: { value: '50' } })
    await user.click(within(dialog).getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(appState.showError).toHaveBeenLastCalledWith('admin.groups.profitControl.sumTooHigh'))
    expect(groupsAPI.create).not.toHaveBeenCalled()
    fireEvent.change(minMargin, { target: { value: '20' } })
    fireEvent.change(safetyBuffer, { target: { value: '10' } })
    await user.click(within(dialog).getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(groupsAPI.create).toHaveBeenCalledWith(expect.objectContaining({
      platform: 'grok',
      name: 'Grok video',
      video_rate_independent: true,
      video_rate_multiplier: 0.5,
      video_price_480p: 0.1,
      video_price_720p: 0.2,
      video_price_1080p: 0.3,
      video_model_prices: { 'grok-imagine-video': { '480p': 0.15 } },
      peak_rate_enabled: true,
      peak_start: '08:00',
      peak_end: '22:00',
      peak_rate_multiplier: 1.5,
      profit_control_enabled: true,
      profit_min_margin: 0.2,
      profit_safety_buffer: 0.1,
    })))
  }, 20_000)

  it('round-trips model pricing entries, removes stale card rates and reports edit conflicts', async () => {
    const user = userEvent.setup()
    const detailed = {
      ...row,
      id: 4,
      name: 'Priced',
      platform: 'composite',
      model_pricing: [
        { platform: 'openai', models: ['gpt-x'], billing_mode: 'token', input_price: 0.000001, reasoning_effort_multipliers: { high: 2 }, intervals: [] },
        { platform: 'anthropic', models: ['claude-x'], billing_mode: 'request', per_request_price: 0.5, intervals: [{ min_tokens: 0, max_tokens: 1000, price: 0.1 }] },
      ],
      i18n: { en: { name: 'Priced EN' }, zh: { name: 'Priced ZH' } },
    }
    groupsAPI.list.mockResolvedValue({ items: [detailed], total: 1, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getById.mockResolvedValue(detailed)
    groupsAPI.getAllIncludingInactive.mockResolvedValue([detailed])
    groupsAPI.update.mockRejectedValueOnce({ reason: 'GROUP_CONFIGURATION_CHANGED' })
    render(<GroupsView />, { wrapper })
    await screen.findByText('Priced')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    await screen.findByRole('dialog', { name: 'admin.groups.editGroup' })
    await waitFor(() => expect(state().editForm.model_pricing).toHaveLength(2))
    expect(state().editForm.model_pricing[0]).toMatchObject({
      platform: 'openai', models: ['gpt-x'], billing_mode: 'token', input_price: 1,
      reasoning_effort_multipliers: { high: 2 },
    })
    expect(state().editForm.model_pricing[1]).toMatchObject({ platform: 'anthropic', models: ['claude-x'], billing_mode: 'request', per_request_price: 0.5 })

    await act(async () => {
      state().addGroupPricing(state().editForm.model_pricing)
      const added = state().editForm.model_pricing[2]
      added.models = ['temp-model']
      added.input_price = 3
      added.platform = 'openai'
      state().removeGroupPricing(state().editForm, 2)
      state().updateGroupPricing(state().editForm, 0, {
        ...state().editForm.model_pricing[0],
        models: ['gpt-y'],
        per_request_price: 2,
      })
    })
    expect(state().editForm.model_pricing).toHaveLength(2)
    expect(state().editForm.model_pricing[0].models).toEqual(['gpt-y'])

    const temporary = { model_pricing: [] as any[], billing_rate_policy: state().editForm.billing_rate_policy, platform: 'openai' }
    await act(async () => {
      state().updateGroupPricing(temporary, 0, state().editForm.model_pricing[0])
      state().removeGroupPricing(temporary, 5)
    })
    expect(temporary.model_pricing).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(appState.showError).toHaveBeenLastCalledWith('billingRates.editConflict'))
    expect(groupsAPI.update).toHaveBeenCalledWith(4, expect.objectContaining({
      model_pricing: [
        expect.objectContaining({ platform: 'openai', models: ['gpt-y'], billing_mode: 'token', input_price: 0.000001, per_request_price: 2, intervals: [] }),
        expect.objectContaining({ platform: 'anthropic', models: ['claude-x'], billing_mode: 'request', per_request_price: 0.5 }),
      ],
    }))
  }, 20_000)

  it('covers composite route ordering, validation, previews, source labels and failures', async () => {
    const user = userEvent.setup()
    const routeA = { id: 9, group_id: 3, public_model: 'p2', match_type: 'regex', target_platform: '', upstream_model: '', endpoint: 'chat', priority: 100, enabled: false, notes: '' }
    const routeB = { id: 4, group_id: 3, public_model: 'p1', match_type: 'exact', target_platform: 'openai', upstream_model: 'gpt-5', endpoint: 'any', priority: 100, enabled: true, notes: '' }
    const routeC = { id: 2, group_id: 3, public_model: 'p0', match_type: 'exact', target_platform: 'kimi', upstream_model: '', endpoint: 'any', priority: 50, enabled: true, notes: '' }
    groupsAPI.list.mockResolvedValue({ items: [compositeRow], total: 1, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getAllIncludingInactive.mockResolvedValue([compositeRow])
    groupsAPI.listCompositeRoutes.mockResolvedValue([routeA as any, routeB, routeC])
    groupsAPI.createCompositeRoute.mockResolvedValue({ id: 10 })
    groupsAPI.deleteCompositeRoute.mockResolvedValue({ message: 'deleted' })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    try {
      render(<GroupsView />, { wrapper })
      await screen.findByText('Composite')
      await user.click(screen.getByRole('button', { name: 'common.more' }))
      await user.click(await screen.findByRole('menuitem', { name: 'admin.groups.compositeRoutes.action' }))
      const dialog = await screen.findByRole('dialog', { name: /admin.groups.compositeRoutes/ })
      await screen.findAllByText('p2')
      const st = state()
      expect(st.compositeRoutes.value.map((route: any) => route.id)).toEqual([2, 4, 9])
      expect(st.formatCompositePlatform('')).toBe('—')
      expect(st.formatCompositePlatform('unknown-platform')).toContain('unknown-platform')
      expect(st.compositeRouteMatchLabel('regex' as any)).toBe('regex')
      expect(st.formatCompositeEndpoint('chat' as any)).toBe('chat')
      expect(st.compositeRouteSourceLabel('route')).toBe('admin.groups.compositeRoutes.sources.route')
      expect(st.compositeRouteSourceLabel('account_model')).toBe('admin.groups.compositeRoutes.sources.accountModel')
      expect(st.compositeRouteSourceLabel('account_pool')).toBe('admin.groups.compositeRoutes.sources.accountPool')
      expect(st.compositeRouteSourceLabel('detector')).toBe('admin.groups.compositeRoutes.sources.detector')
      expect(st.compositeRouteSourceLabel('custom')).toBe('custom')
      expect(st.compositeRouteSourceLabel('')).toBe('—')
      expect(within(dialog).getByText('admin.accounts.status.inactive')).toBeVisible()
      expect(within(dialog).getAllByText('p2').length).toBeGreaterThan(0)

      await act(async () => {
        st.compositeRouteForm.public_model = ''
        await st.saveCompositeRoute()
      })
      expect(appState.showError).toHaveBeenLastCalledWith('admin.groups.compositeRoutes.publicModelRequired')
      await act(async () => {
        st.compositeRouteForm.public_model = 'new-model'
        st.compositeRouteForm.priority = '' as any
        st.compositeRouteForm.notes = ' n '
        await st.saveCompositeRoute()
      })
      expect(groupsAPI.createCompositeRoute).toHaveBeenCalledWith(3, expect.objectContaining({ public_model: 'new-model', priority: 100, notes: 'n' }))

      await act(async () => { st.editCompositeRoute({ ...routeB, priority: 0 }) })
      expect(st.compositeRouteForm.priority).toBe(100)

      for (const [rejection, expected] of [
        [{ response: { data: { detail: 'create detail' } } }, 'create detail'],
        [{ response: { data: { message: 'create message' } } }, 'create message'],
        [new Error('boom'), 'admin.groups.compositeRoutes.failedToSave'],
      ] as const) {
        groupsAPI.createCompositeRoute.mockRejectedValueOnce(rejection)
        await act(async () => {
          st.compositeRouteForm.public_model = 'bad-model'
          st.resetCompositeRouteForm()
          st.compositeRouteForm.public_model = 'bad-model'
          await st.saveCompositeRoute()
        })
        expect(appState.showError).toHaveBeenLastCalledWith(expected)
      }

      groupsAPI.previewCompositeRoute.mockResolvedValueOnce({ matched: true, source: 'route', candidate_platforms: ['openai', 'kimi'], target_platform: 'openai', upstream_model: '', public_model: 'fallback-model' })
      await act(async () => {
        st.compositePreviewModel.value = 'fallback'
        await st.previewCompositeRoute()
      })
      expect(await within(dialog).findByText(/fallback-model/)).toBeVisible()
      groupsAPI.previewCompositeRoute.mockResolvedValueOnce({ matched: true, source: 'account_pool', target_platform: 'openai', upstream_model: 'gpt-5', public_model: 'ignored' })
      await act(async () => { await st.previewCompositeRoute() })
      expect(await within(dialog).findByText(/admin\.groups\.compositeRoutes\.sources\.accountPool/)).toBeVisible()
      groupsAPI.previewCompositeRoute.mockResolvedValueOnce({ matched: true, source: 'account_model', target_platform: 'openai', upstream_model: 'gpt-6', public_model: 'ignored' })
      await act(async () => { await st.previewCompositeRoute() })
      expect(await within(dialog).findByText(/admin\.groups\.compositeRoutes\.sources\.accountModel/)).toBeVisible()

      for (const [rejection, expected] of [
        [{ response: { data: { detail: 'preview detail' } } }, 'preview detail'],
        [{ response: { data: { message: 'preview message' } } }, 'preview message'],
        [new Error('preview boom'), 'admin.groups.compositeRoutes.failedToPreview'],
      ] as const) {
        groupsAPI.previewCompositeRoute.mockRejectedValueOnce(rejection)
        await act(async () => { await st.previewCompositeRoute() })
        expect(appState.showError).toHaveBeenLastCalledWith(expected)
      }

      confirm.mockReturnValue(false)
      await act(async () => { await st.deleteCompositeRoute(st.compositeRoutes.value[0]) })
      expect(groupsAPI.deleteCompositeRoute).not.toHaveBeenCalled()
      confirm.mockReturnValue(true)
      groupsAPI.deleteCompositeRoute.mockRejectedValueOnce({ response: { data: { detail: 'delete detail' } } })
      await act(async () => { await st.deleteCompositeRoute(st.compositeRoutes.value[0]) })
      expect(appState.showError).toHaveBeenLastCalledWith('delete detail')
      groupsAPI.deleteCompositeRoute.mockRejectedValueOnce({ response: { data: { message: 'delete message' } } })
      await act(async () => { await st.deleteCompositeRoute(st.compositeRoutes.value[0]) })
      expect(appState.showError).toHaveBeenLastCalledWith('delete message')
      groupsAPI.deleteCompositeRoute.mockRejectedValueOnce(new Error('delete boom'))
      await act(async () => { await st.deleteCompositeRoute(st.compositeRoutes.value[0]) })
      expect(appState.showError).toHaveBeenLastCalledWith('admin.groups.compositeRoutes.failedToDelete')

      await act(async () => { st.editCompositeRoute(routeB) })
      await act(async () => { await st.deleteCompositeRoute(routeB) })
      expect(st.compositeRouteEditingId.value).toBeNull()

      for (const [rejection, expected] of [
        [{ response: { data: { detail: 'load detail' } } }, 'load detail'],
        [{ response: { data: { message: 'load message' } } }, 'load message'],
        [new Error('load boom'), 'admin.groups.compositeRoutes.failedToLoad'],
      ] as const) {
        groupsAPI.listCompositeRoutes.mockRejectedValueOnce(rejection)
        await act(async () => { await st.loadCompositeRoutes() })
        expect(appState.showError).toHaveBeenLastCalledWith(expected)
      }
      await act(async () => { st.closeCompositeRoutesModal() })
      expect(st.compositeRoutesGroup.value).toBeNull()
    } finally {
      confirm.mockRestore()
    }
  }, 20_000)

  it('validates allowlists, manifests, profit control, live capability and edit guards', async () => {
    const user = userEvent.setup()
    const openaiDetail = {
      ...row,
      id: 2,
      name: 'OpenAI',
      platform: 'openai',
      account_count: 1,
      subscription_type: 'standard',
      codex_models_manifest_config: { enabled: false, account_ids: [], fallback_to_scheduler: false },
      allow_messages_dispatch: false,
      exact_model_mappings: [],
    }
    groupsAPI.getLiveCapability.mockResolvedValue({ supported: true })
    groupsAPI.list.mockResolvedValue({ items: [openaiDetail], total: 1, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getById.mockResolvedValue(openaiDetail)
    groupsAPI.getAllIncludingInactive.mockResolvedValue([openaiDetail])
    render(<GroupsView />, { wrapper })
    await screen.findByText('OpenAI')
    await user.click(screen.getByRole('button', { name: 'admin.groups.createGroup' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.groups.createGroup' })
    const st = state()

    await act(async () => {
      st.createForm.name = '   '
      await st.handleCreateGroup()
    })
    expect(appState.showError).toHaveBeenLastCalledWith('admin.groups.nameRequired')
    await act(async () => {
      st.createForm.name = 'G'
      st.createForm.platform = 'openai'
      st.createForm.profit_control_enabled = true
      st.createForm.profit_min_margin_percent = 80
      st.createForm.profit_safety_buffer_percent = 30
      await st.handleCreateGroup()
    })
    expect(appState.showError).toHaveBeenLastCalledWith('admin.groups.profitControl.sumTooHigh')
    await act(async () => {
      st.createForm.profit_control_enabled = false
      st.createForm.profit_min_margin_percent = 0
      st.createForm.profit_safety_buffer_percent = 0
      st.createModelAllowlistState.enabled = true
      await st.handleCreateGroup()
    })
    expect(appState.showError).toHaveBeenLastCalledWith('admin.groups.modelAllowlist.emptySelectionError')
    expect(groupsAPI.create).not.toHaveBeenCalled()

    await act(async () => { await st.toggleLive('create') })
    expect(st.createForm.allow_live).toBe(true)
    await act(async () => { await st.toggleLive('create') })
    expect(st.createForm.allow_live).toBe(false)

    await user.click(within(dialog).getByRole('button', { name: 'common.cancel' }))
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    await screen.findByRole('dialog', { name: 'admin.groups.editGroup' })
    await waitFor(() => expect(st.editForm.name).toBe('OpenAI'))
    await act(async () => {
      st.editForm.name = '   '
      await st.handleUpdateGroup()
    })
    expect(appState.showError).toHaveBeenLastCalledWith('admin.groups.nameRequired')
    await act(async () => {
      st.editForm.name = 'OpenAI'
      st.editForm.platform = 'openai'
      st.editCodexManifestConfig.value = { enabled: true, account_ids: [], fallback_to_scheduler: false }
      await st.handleUpdateGroup()
    })
    expect(appState.showError).toHaveBeenLastCalledWith('admin.groups.codexModelsManifest.selectAtLeastOne')
    await act(async () => {
      st.editCodexManifestConfig.value = { enabled: false, account_ids: [], fallback_to_scheduler: false }
      st.editForm.profit_control_enabled = true
      st.editForm.profit_min_margin_percent = -1
      await st.handleUpdateGroup()
    })
    expect(appState.showError).toHaveBeenLastCalledWith('admin.groups.profitControl.marginRangeError')
    groupsAPI.update.mockRejectedValueOnce({ reason: 'GROUP_CONFIGURATION_CHANGED' })
    await act(async () => {
      st.editForm.profit_control_enabled = false
      st.editForm.profit_min_margin_percent = 0
      await st.handleUpdateGroup()
    })
    expect(appState.showError).toHaveBeenLastCalledWith('billingRates.editConflict')
    expect(groupsAPI.update).toHaveBeenCalledTimes(1)
    await act(async () => {
      st.editingGroup.value = null
      await st.handleUpdateGroup()
    })
  }, 20_000)

  // Success: consecutive manifest child updates are preserved and submitted.
  it('updates manifest controls immediately and submits the displayed selection', async () => {
    const openai = { ...row, id: 2, name: 'OpenAI', platform: 'openai', codex_models_manifest_config: { enabled: false, account_ids: [], fallback_to_scheduler: false }, allow_messages_dispatch: false }
    groupsAPI.list.mockResolvedValue({ items: [openai], total: 1, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getById.mockResolvedValue(openai)
    groupsAPI.getAllIncludingInactive.mockResolvedValue([openai])
    accountsAPI.list.mockResolvedValue({ items: [{ id: 17, name: 'Manifest account' }], total: 1, page: 1, page_size: 20, pages: 1 })
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('OpenAI')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    await screen.findByRole('dialog', { name: 'admin.groups.editGroup' })
    const toggle = screen.getByTestId('codex-manifest-toggle')
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    const search = screen.getByTestId('codex-manifest-search')
    fireEvent.focus(search)
    fireEvent.change(search, { target: { value: '' } })
    await waitFor(() => expect(accountsAPI.list).toHaveBeenCalledWith(1, 20, { search: '', platform: 'openai', group: '2' }, expect.anything()), { timeout: 1500 })
    await user.click(await screen.findByRole('button', { name: /Manifest account/ }))
    expect(screen.getByTestId('codex-manifest-selected-tags')).toHaveTextContent('Manifest account')
    await user.click(screen.getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(groupsAPI.update).toHaveBeenCalledWith(2, expect.objectContaining({
      codex_models_manifest_config: { enabled: true, account_ids: [17], fallback_to_scheduler: false },
    })))
  })

  // OpenAI forced service tier controls: independent switches, Ultra Fast fallback and full clearing.
  it('keeps OpenAI forced tier switches independent and clears both when turned off', async () => {
    const openai = { ...row, id: 2, name: 'OpenAI', platform: 'openai', force_openai_fast: false, force_openai_ultrafast: false }
    groupsAPI.list.mockResolvedValue({ items: [openai], total: 1, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getById.mockResolvedValue(openai)
    groupsAPI.getAllIncludingInactive.mockResolvedValue([openai])
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('OpenAI')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    await screen.findByRole('dialog', { name: 'admin.groups.editGroup' })
    const fast = screen.getByTestId('edit-force-openai-fast')
    const ultra = screen.getByTestId('edit-force-openai-ultrafast')
    expect(fast).toHaveAttribute('aria-checked', 'false')
    expect(ultra).toHaveAttribute('aria-checked', 'false')
    await user.click(fast)
    expect(fast).toHaveAttribute('aria-checked', 'true')
    expect(ultra).toHaveAttribute('aria-checked', 'false')
    await user.click(ultra)
    expect(fast).toHaveAttribute('aria-checked', 'true')
    expect(ultra).toHaveAttribute('aria-checked', 'true')
    await user.click(screen.getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(groupsAPI.update).toHaveBeenLastCalledWith(2, expect.objectContaining({ force_openai_fast: true, force_openai_ultrafast: true })))

    groupsAPI.getById.mockResolvedValue({ ...openai, force_openai_fast: true, force_openai_ultrafast: true })
    await screen.findByText('OpenAI')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    await screen.findByRole('dialog', { name: 'admin.groups.editGroup' })
    await user.click(screen.getByTestId('edit-force-openai-fast'))
    await user.click(screen.getByTestId('edit-force-openai-ultrafast'))
    await user.click(screen.getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(groupsAPI.update).toHaveBeenLastCalledWith(2, expect.objectContaining({ force_openai_fast: false, force_openai_ultrafast: false })))
  })

  // Boundary: turning on Ultra Fast preserves an existing Force Fast fallback.
  it('turning on Ultra Fast keeps Force Fast as the fallback for other models', async () => {
    const openai = { ...row, id: 2, name: 'OpenAI', platform: 'openai', force_openai_fast: true, force_openai_ultrafast: false }
    groupsAPI.list.mockResolvedValue({ items: [openai], total: 1, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getById.mockResolvedValue(openai)
    groupsAPI.getAllIncludingInactive.mockResolvedValue([openai])
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('OpenAI')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    await screen.findByRole('dialog', { name: 'admin.groups.editGroup' })
    await user.click(screen.getByTestId('edit-force-openai-ultrafast'))
    await user.click(screen.getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(groupsAPI.update).toHaveBeenCalledWith(2, expect.objectContaining({ force_openai_fast: true, force_openai_ultrafast: true })))
  })

  // Cancellation: create and edit forms render their sections and discard cancelled drafts.
  it('renders create and edit form sections without persisting cancelled drafts', async () => {
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'admin.groups.createGroup' }))
    const createDialog = await screen.findByRole('dialog', { name: 'admin.groups.createGroup' })
    expect(within(createDialog).getByRole('textbox', { name: 'admin.groups.form.name' })).toBeInTheDocument()
    const st = state()
    act(() => { st.createForm.name = 'Cancelled draft' })
    await user.click(within(createDialog).getByRole('button', { name: 'common.cancel' }))
    expect(screen.queryByRole('dialog', { name: 'admin.groups.createGroup' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    const editDialog = await screen.findByRole('dialog', { name: 'admin.groups.editGroup' })
    expect(editDialog.querySelector('#edit-group-form')).not.toBeNull()
    act(() => { st.editForm.name = 'Edited draft' })
    await user.click(within(editDialog).getByRole('button', { name: 'common.cancel' }))
    expect(screen.queryByRole('dialog', { name: 'admin.groups.editGroup' })).toBeNull()
    expect(groupsAPI.create).not.toHaveBeenCalled()
    expect(groupsAPI.update).not.toHaveBeenCalled()
  })

  // Cancellation side effects: closing create resets every draft field, routing rule and search state.
  it('resets all create drafts and routing state when the create dialog is cancelled', async () => {
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'admin.groups.createGroup' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.groups.createGroup' })
    const st = state()
    act(() => {
      st.createForm.name = 'Draft'
      st.createForm.allow_live = true
      st.createForm.supported_model_scopes = ['claude']
      st.createModelRoutingRules.value = [{ pattern: 'gpt-*', accounts: [{ id: 1, name: 'One' }] }]
      st.accountSearchKeyword.value = { draft: 'query' }
    })
    await user.click(within(dialog).getByRole('button', { name: 'common.cancel' }))
    expect(st.createForm.name).toBe('')
    expect(st.createForm.platform).toBe('anthropic')
    expect(st.createForm.allow_live).toBe(false)
    expect(st.createForm.supported_model_scopes).toEqual(['claude', 'gemini_text', 'gemini_image'])
    expect(st.createModelRoutingRules.value).toEqual([])
    expect(st.accountSearchKeyword.value).toEqual({})
    expect(groupsAPI.create).not.toHaveBeenCalled()
  })

  // Routing conversion: invalid selections are ignored and unavailable account IDs keep their ID labels.
  it('converts routing rules while preserving unavailable account IDs and ignoring invalid selections', async () => {
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    const st = state()
    expect(st.convertRoutingRulesToApiFormat([
      { pattern: ' ', accounts: [{ id: 1, name: 'One' }] },
      { pattern: 'gpt-*', accounts: [{ id: -1, name: 'Invalid' }] },
    ])).toBeNull()
    accountsAPI.getById.mockResolvedValueOnce({ id: 4, name: 'Available' }).mockRejectedValueOnce(new Error('missing'))
    const rules = await st.convertApiFormatToRoutingRules({ 'gpt-*': [4, 9], 'claude-*': [] })
    expect(rules).toEqual([
      { pattern: 'gpt-*', accounts: [{ id: 4, name: 'Available' }, { id: 9, name: '#9' }] },
      { pattern: 'claude-*', accounts: [] },
    ])
    expect(await st.convertApiFormatToRoutingRules(null)).toEqual([])
    expect(st.convertRoutingRulesToApiFormat(rules)).toEqual({ 'gpt-*': [4, 9] })
  })

  // Exclusivity: the switch stays visible, defaults on for subscriptions and is submitted.
  it('keeps the exclusive switch visible, defaults it on for subscriptions, and submits that value', async () => {
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'admin.groups.createGroup' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.groups.createGroup' })
    const exclusive = within(dialog).getByRole('switch', { name: 'admin.groups.form.exclusive' })
    expect(exclusive).toHaveAttribute('aria-checked', 'false')
    await user.click(within(dialog).getByRole('combobox', { name: 'admin.groups.subscription.type' }))
    await user.click(await screen.findByRole('option', { name: 'admin.groups.subscription.subscription' }))
    expect(exclusive).toHaveAttribute('aria-checked', 'true')
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'admin.groups.form.name' }), { target: { value: 'Subscription default' } })
    await user.click(within(dialog).getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(groupsAPI.create).toHaveBeenCalledWith(expect.objectContaining({
      subscription_type: 'subscription', is_exclusive: true,
    })))
  })

  // Exclusivity stays manual after switching back from subscription to standard billing.
  it('preserves manual exclusivity after switching back to standard billing', async () => {
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'admin.groups.createGroup' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.groups.createGroup' })
    const subscription = within(dialog).getByRole('combobox', { name: 'admin.groups.subscription.type' })
    await user.click(subscription)
    await user.click(await screen.findByRole('option', { name: 'admin.groups.subscription.subscription' }))
    expect(within(dialog).getByRole('switch', { name: 'admin.groups.form.exclusive' })).toHaveAttribute('aria-checked', 'true')
    await user.click(within(dialog).getByRole('combobox', { name: 'admin.groups.subscription.type' }))
    await user.click(await screen.findByRole('option', { name: 'admin.groups.subscription.standard' }))
    const exclusive = within(dialog).getByRole('switch', { name: 'admin.groups.form.exclusive' })
    expect(exclusive).toHaveAttribute('aria-checked', 'true')
    await user.click(exclusive)
    expect(exclusive).toHaveAttribute('aria-checked', 'false')
  })

  // Reset source lookup: obsolete resolve/reject/clear outcomes cannot overwrite the latest result.
  it.each(['resolve', 'reject', 'clear'] as const)('ignores an obsolete source lookup after %s', async outcome => {
    let resolveOld!: (value: unknown) => void
    let rejectOld!: (reason: Error) => void
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'admin.groups.createGroup' }))
    await screen.findByRole('dialog', { name: 'admin.groups.createGroup' })
    const st = state()
    act(() => {
      st.createForm.platform = 'openai'
      st.createForm.subscription_type = 'subscription'
    })
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    accountsAPI.list.mockImplementationOnce(() => new Promise((resolve, reject) => { resolveOld = resolve; rejectOld = reject }))
    act(() => { st.createForm.copy_accounts_from_group_ids = [42] })
    await waitFor(() => expect(st.quotaResetSourcesLoading.value).toBe(true))
    const latest = { id: 502, name: 'Latest', platform: 'openai', type: 'oauth', parent_account_id: null }
    accountsAPI.list.mockResolvedValue({ items: [latest], total: 1, page: 1, page_size: 100, pages: 1 })
    act(() => { st.createForm.copy_accounts_from_group_ids = outcome === 'clear' ? [] : [43] })
    await waitFor(() => expect(st.quotaResetSourcesLoading.value).toBe(false))
    if (outcome !== 'clear') act(() => { st.createForm.quota_reset_source_account_id = 502 })
    if (outcome === 'reject') rejectOld(new Error('Old lookup failed'))
    else resolveOld({ items: [{ ...latest, id: 501 }], total: 1, page: 1, page_size: 100, pages: 1 })
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(st.quotaResetSourceAccounts.value.map((account: { id: number }) => account.id)).toEqual(outcome === 'clear' ? [] : [502])
    expect(st.createForm.quota_reset_source_account_id).toBe(outcome === 'clear' ? null : 502)
  })

  // Replacement members exclude the saved reset source and clear it once loaded.
  it('clears the saved reset source when replacement members exclude it', async () => {
    const subscription = {
      ...row, id: 2, name: 'Pro', platform: 'openai', subscription_type: 'subscription',
      quota_reset_source_account_id: 501, quota_reset_source_account_status: 'active',
    }
    groupsAPI.list.mockResolvedValue({ items: [subscription], total: 1, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getById.mockResolvedValue(subscription)
    groupsAPI.getAllIncludingInactive.mockResolvedValue([subscription])
    accountsAPI.list.mockResolvedValue({ items: [{ id: 501, name: 'Original', platform: 'openai', type: 'oauth', parent_account_id: null }], total: 1, page: 1, page_size: 100, pages: 1 })
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Pro')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    await screen.findByRole('dialog', { name: 'admin.groups.editGroup' })
    const st = state()
    await waitFor(() => expect(st.editForm.quota_reset_source_account_id).toBe(501))
    await waitFor(() => expect(st.editQuotaResetSourceOptions.value.map((option: { value: number | null }) => option.value)).toContain(501))
    accountsAPI.list.mockRejectedValueOnce(new Error('Lookup failed'))
    act(() => { st.editForm.copy_accounts_from_group_ids = [44] })
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(st.editForm.quota_reset_source_account_id).toBe(501)
    accountsAPI.list.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 100, pages: 0 })
    act(() => { st.editForm.copy_accounts_from_group_ids = [43] })
    await waitFor(() => expect(st.editForm.quota_reset_source_account_id).toBeNull())
    expect(st.editQuotaResetSourceOptions.value.map((option: { value: number | null }) => option.value)).not.toContain(501)
  })

  // Edit detail: the current weekly baseline is loaded before opening the editor.
  it('loads the current weekly baseline before opening the editor', async () => {
    const fresh = {
      ...row, id: 2, name: 'Pro', platform: 'openai', subscription_type: 'subscription',
      quota_reset_source_account_id: 501, quota_reset_source_status: 'active',
      quota_reset_source_reset_at: '2026-09-19T06:00:00Z',
    }
    groupsAPI.list.mockResolvedValue({ items: [fresh], total: 1, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getById.mockResolvedValueOnce(fresh)
    accountsAPI.list.mockResolvedValue({ items: [{ id: 501, name: 'Source', platform: 'openai', type: 'oauth', parent_account_id: null }], total: 1, page: 1, page_size: 100, pages: 1 })
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Pro')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    await screen.findByRole('dialog', { name: 'admin.groups.editGroup' })
    const st = state()
    await waitFor(() => expect(st.editingGroup.value.quota_reset_source_reset_at).toBe(fresh.quota_reset_source_reset_at))
    expect(st.editForm.quota_reset_source_account_id).toBe(501)
  })

  // Stale routing loads are ignored after switching, closing, or unmounting the editor.
  it.each(['switch', 'close', 'unmount'] as const)('ignores old routing loads after editor %s', async action => {
    const first = { ...row, model_routing: { 'gpt-*': [501] } }
    const second = { ...row, id: 2, name: 'Second', model_routing: null }
    groupsAPI.getById.mockResolvedValueOnce(first).mockResolvedValueOnce(second)
    let resolveAccount!: (value: { id: number; name: string }) => void
    accountsAPI.getById.mockImplementationOnce(() => new Promise(resolve => { resolveAccount = resolve }))
    const view = render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    const st = state()
    let firstLoad!: Promise<void>
    await act(async () => { firstLoad = st.handleEdit(first as never); await Promise.resolve(); await Promise.resolve() })
    await waitFor(() => expect(accountsAPI.getById).toHaveBeenCalledWith(501))
    if (action === 'switch') await act(async () => { await st.handleEdit(second as never) })
    else if (action === 'close') act(() => { st.closeEditModal() })
    else { view.unmount(); await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) }) }
    await act(async () => {
      resolveAccount({ id: 501, name: 'Old routing account' })
      await firstLoad
      await Promise.resolve()
    })
    expect(st.editModelRoutingRules.value).toEqual([])
    expect(st.showEditModal.value).toBe(action === 'switch')
    if (action === 'switch') expect(st.editingGroup.value.id).toBe(second.id)
  })

  // Baseline polling updates the weekly reset data without overwriting unsaved edits.
  it('refreshes the open baseline without overwriting unsaved group settings', async () => {
    const initial = {
      ...row, id: 2, name: 'Pro', platform: 'openai', subscription_type: 'subscription',
      quota_reset_source_account_id: 501, quota_reset_source_status: 'waiting',
      quota_reset_source_reset_at: null,
    }
    groupsAPI.list.mockResolvedValue({ items: [initial], total: 1, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getById.mockResolvedValueOnce(initial)
    accountsAPI.list.mockResolvedValue({ items: [{ id: 501, name: 'Source', platform: 'openai', type: 'oauth', parent_account_id: null }], total: 1, page: 1, page_size: 100, pages: 1 })
    const view = render(<GroupsView />, { wrapper })
    await screen.findByText('Pro')
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      await user.click(screen.getByRole('button', { name: 'common.edit' }))
      await screen.findByRole('dialog', { name: 'admin.groups.editGroup' })
      const st = state()
      await waitFor(() => expect(st.showEditModal.value).toBe(true))
      act(() => { st.editForm.name = 'Unsaved name' })
      const baseline = '2026-09-19T06:00:00Z'
      groupsAPI.getById.mockResolvedValueOnce({ ...initial, quota_reset_source_status: 'active', quota_reset_source_reset_at: baseline })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(15_000)
        await Promise.resolve(); await Promise.resolve()
      })
      expect(st.editingGroup.value.quota_reset_source_reset_at).toBe(baseline)
      expect(st.editForm.name).toBe('Unsaved name')
    } finally {
      view.unmount()
      vi.useRealTimers()
    }
  })

  // Existing subscription groups display their saved exclusivity state.
  it.each([true, false])('shows the saved exclusivity of an existing subscription: %s', async isExclusive => {
    const subscription = { ...row, subscription_type: 'subscription', is_exclusive: isExclusive }
    groupsAPI.list.mockResolvedValue({ items: [subscription], total: 1, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getById.mockResolvedValue(subscription)
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    await screen.findByRole('dialog', { name: 'admin.groups.editGroup' })
    expect(screen.getByRole('switch', { name: 'admin.groups.form.exclusive' })).toHaveAttribute('aria-checked', String(isExclusive))
  })

  // Duplicate refresh failure: success is retained and the refresh error is reported instead of duplicate failure.
  it('does not report a successful duplicate as failed when the refresh fails', async () => {
    groupsAPI.list.mockReset()
    groupsAPI.list.mockResolvedValueOnce({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 }).mockRejectedValueOnce(new Error('refresh failed'))
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByTestId('group-duplicate'))
    await waitFor(() => expect(appState.showSuccess).toHaveBeenCalledWith('admin.groups.duplicateSuccess'))
    expect(appState.showError).toHaveBeenCalledWith('admin.groups.failedToLoad')
    expect(appState.showError).not.toHaveBeenCalledWith('admin.groups.duplicateFailed')
  })

  // Edit account filters: OAuth-only and privacy-set-only switches toggle independently and submit their values.
  it('keeps OAuth and privacy switches independent and submits their selected values', async () => {
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    await screen.findByRole('dialog', { name: 'admin.groups.editGroup' })
    const oauth = screen.getByRole('switch', { name: 'admin.groups.accountFilters.oauthOnly' })
    const privacy = screen.getByRole('switch', { name: 'admin.groups.accountFilters.privacySetOnly' })
    expect(oauth).toHaveAttribute('aria-checked', 'false')
    expect(privacy).toHaveAttribute('aria-checked', 'false')
    await user.click(oauth)
    expect(oauth).toHaveAttribute('aria-checked', 'true')
    expect(privacy).toHaveAttribute('aria-checked', 'false')
    await user.click(privacy)
    expect(oauth).toHaveAttribute('aria-checked', 'true')
    expect(privacy).toHaveAttribute('aria-checked', 'true')
    await user.click(screen.getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(groupsAPI.update).toHaveBeenCalledWith(1, expect.objectContaining({
      require_oauth_only: true, require_privacy_set: true,
    })))
  })

  // Update failure: the standardized API message is surfaced without closing or retrying.
  it('shows the standardized API message when updating a group fails', async () => {
    groupsAPI.update.mockRejectedValueOnce({ status: 409, code: 409, message: 'group name already exists', reason: 'GROUP_EXISTS' })
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.groups.editGroup' })
    await user.click(within(dialog).getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(appState.showError).toHaveBeenCalledWith('group name already exists'))
    expect(groupsAPI.update).toHaveBeenCalledTimes(1)
  })
})
