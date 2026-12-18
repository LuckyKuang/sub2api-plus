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
vi.mock('@/lib/vueCompat', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/vueCompat')>()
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
})
