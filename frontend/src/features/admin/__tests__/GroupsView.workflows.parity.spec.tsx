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
const baseRow = {
  id: 1, name: 'Alpha', sort_order: 0, platform: 'anthropic', status: 'active', rate_multiplier: 1, created_at: '2026-01-01',
  billing_policy_version: 2, account_count: 2, active_account_count: 1, rate_limited_account_count: 1,
  subscription_type: 'standard', daily_limit_usd: null, weekly_limit_usd: null, monthly_limit_usd: null, five_hour_limit_usd: null,
  description: null, rpm_limit: 0, is_exclusive: false, updated_at: '2026-01-01',
  claude_code_only: false, fallback_group_id: null, fallback_group_id_on_invalid_request: null,
  model_allowlist: undefined, supported_model_scopes: [], allow_messages_dispatch: false,
}
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }
const platformLabels: Record<string, string> = {
  anthropic: 'Anthropic', openai: 'OpenAI', gemini: 'Gemini', grok: 'Grok', antigravity: 'Antigravity', composite: 'Composite',
}

function findSwitchByNeighborText(scope: HTMLElement, text: string) {
  return within(scope).getAllByRole('switch').find(el => el.parentElement?.textContent?.includes(text))!
}

async function optionLabels(user: ReturnType<typeof userEvent.setup>, scope: HTMLElement, target: string | HTMLElement) {
  const combo = typeof target === 'string' ? within(scope).getByRole('combobox', { name: target }) : target
  await user.click(combo)
  const listbox = await screen.findByRole('listbox')
  const labels = within(listbox).getAllByRole('option').map(option => option.querySelector('.select-option-label')?.textContent?.trim())
  await user.click(combo)
  return labels
}
const comboboxByText = (scope: HTMLElement, text: string) =>
  within(scope).getAllByRole('combobox').find(el => el.textContent?.includes(text))!

beforeEach(() => {
  vi.clearAllMocks()
  for (const fn of [...Object.values(groupsAPI), ...Object.values(accountsAPI)]) fn.mockReset()
  localStorage.clear()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  groupsAPI.list.mockResolvedValue({ items: [baseRow], total: 1, page: 1, page_size: 20, pages: 1 })
  groupsAPI.getUsageSummary.mockResolvedValue([])
  groupsAPI.getCapacitySummary.mockResolvedValue([])
  groupsAPI.getAllIncludingInactive.mockResolvedValue([baseRow])
  groupsAPI.getAll.mockResolvedValue([baseRow])
  groupsAPI.getById.mockResolvedValue(baseRow)
  groupsAPI.create.mockResolvedValue(baseRow)
  groupsAPI.update.mockResolvedValue(baseRow)
  groupsAPI.duplicate.mockResolvedValue({ ...baseRow, id: 9, name: 'Alpha copy' })
  groupsAPI.delete.mockResolvedValue(undefined)
  groupsAPI.getModelAllowlistCandidates.mockResolvedValue([])
  groupsAPI.getLiveCapability.mockResolvedValue({ supported: false })
  groupsAPI.listCompositeRoutes.mockResolvedValue([])
  groupsAPI.previewCompositeRoute.mockResolvedValue({ matched: true, target_platform: 'openai', upstream_model: 'gpt-5', source: 'route' })
  accountsAPI.list.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 100, pages: 0 })
  accountsAPI.getById.mockResolvedValue({ id: 1, name: 'Account 1' })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

describe('GroupsView workflow coverage: composite routes and helpers', () => {
  it('renders eligible fallback, copy-account, and routing options for anthropic groups', async () => {
    const anthropicPrimary = { ...baseRow, id: 100, name: 'Anthropic Primary', platform: 'anthropic', account_count: 2, claude_code_only: false, status: 'active', subscription_type: 'standard', fallback_group_id_on_invalid_request: null }
    const anthropicChild = { ...baseRow, id: 101, name: 'Anthropic Child', platform: 'anthropic', account_count: 1, claude_code_only: true, status: 'active', subscription_type: 'standard', fallback_group_id_on_invalid_request: null }
    const anthropicInactive = { ...baseRow, id: 102, name: 'Anthropic Inactive', platform: 'anthropic', account_count: 1, claude_code_only: false, status: 'inactive', subscription_type: 'standard', fallback_group_id_on_invalid_request: null }
    const anthropicSubscription = { ...baseRow, id: 103, name: 'Anthropic Subscription', platform: 'anthropic', account_count: 1, claude_code_only: false, status: 'active', subscription_type: 'subscription', fallback_group_id_on_invalid_request: null }
    const anthropicFallbackUsed = { ...baseRow, id: 104, name: 'Anthropic Fallback Used', platform: 'anthropic', account_count: 1, claude_code_only: false, status: 'active', subscription_type: 'standard', fallback_group_id_on_invalid_request: 9 }
    const anthropicNoAccounts = { ...baseRow, id: 105, name: 'Anthropic Empty', platform: 'anthropic', account_count: undefined, claude_code_only: false, status: 'active', subscription_type: 'standard', fallback_group_id_on_invalid_request: null }
    const openaiOther = { ...baseRow, id: 106, name: 'OpenAI Other', platform: 'openai', account_count: 1 }
    const rows = [anthropicPrimary, anthropicChild, anthropicInactive, anthropicSubscription, anthropicFallbackUsed, anthropicNoAccounts, openaiOther]
    groupsAPI.list.mockResolvedValue({ items: rows, total: rows.length, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getAllIncludingInactive.mockResolvedValue(rows)
    groupsAPI.getById.mockResolvedValue(anthropicPrimary)
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Anthropic Primary')

    await user.click(screen.getByRole('button', { name: 'admin.groups.createGroup' }))
    const createDialog = await screen.findByRole('dialog', { name: 'admin.groups.createGroup' })
    await user.click(findSwitchByNeighborText(createDialog, 'admin.groups.claudeCode.'))
    await user.click(within(createDialog).getByRole('switch', { name: 'admin.groups.modelRouting.title' }))
    expect(await optionLabels(user, createDialog, 'admin.groups.claudeCode.noFallback')).toEqual([
      'admin.groups.claudeCode.noFallback', 'Anthropic Primary', 'Anthropic Subscription', 'Anthropic Fallback Used', 'Anthropic Empty',
    ])
    expect(await optionLabels(user, createDialog, 'admin.groups.invalidRequestFallback.noFallback')).toEqual([
      'admin.groups.invalidRequestFallback.noFallback', 'Anthropic Primary', 'Anthropic Child', 'Anthropic Empty',
    ])
    const createCopyLabels = await optionLabels(user, createDialog, comboboxByText(createDialog, 'admin.groups.copyAccounts.selectPlaceholder'))
    expect(createCopyLabels.map(label => label?.split(' - ')[0])).toEqual([
      'admin.groups.copyAccounts.selectPlaceholder', 'Anthropic Primary', 'Anthropic Child', 'Anthropic Inactive', 'Anthropic Subscription', 'Anthropic Fallback Used',
    ])
    await user.click(within(createDialog).getByRole('button', { name: 'admin.groups.modelRouting.addRule' }))
    expect(createDialog.querySelectorAll('.account-search-container').length).toBeGreaterThanOrEqual(1)
    await user.click(within(createDialog).getByRole('button', { name: 'common.cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'admin.groups.createGroup' })).toBeNull())

    const primaryRow = screen.getByText('Anthropic Primary').closest('tr') as HTMLElement
    await user.click(within(primaryRow).getByRole('button', { name: 'common.edit' }))
    const editDialog = await screen.findByRole('dialog', { name: 'admin.groups.editGroup' })
    await waitFor(() => expect(within(editDialog).getByRole('textbox', { name: 'admin.groups.form.name' })).toHaveValue('Anthropic Primary'))
    await user.click(findSwitchByNeighborText(editDialog, 'admin.groups.claudeCode.'))
    await user.click(within(editDialog).getByRole('switch', { name: 'admin.groups.modelRouting.title' }))
    expect(await optionLabels(user, editDialog, 'admin.groups.claudeCode.noFallback')).toEqual([
      'admin.groups.claudeCode.noFallback', 'Anthropic Subscription', 'Anthropic Fallback Used', 'Anthropic Empty',
    ])
    expect(await optionLabels(user, editDialog, 'admin.groups.invalidRequestFallback.noFallback')).toEqual([
      'admin.groups.invalidRequestFallback.noFallback', 'Anthropic Child', 'Anthropic Empty',
    ])
    const editCopyLabels = await optionLabels(user, editDialog, comboboxByText(editDialog, 'admin.groups.copyAccounts.selectPlaceholder'))
    expect(editCopyLabels.map(label => label?.split(' - ')[0])).toEqual([
      'admin.groups.copyAccounts.selectPlaceholder', 'Anthropic Child', 'Anthropic Inactive', 'Anthropic Subscription', 'Anthropic Fallback Used',
    ])
    await user.click(within(editDialog).getByRole('button', { name: 'admin.groups.modelRouting.addRule' }))
    expect(editDialog.querySelectorAll('.account-search-container').length).toBeGreaterThanOrEqual(1)
  })

  it('closes account-search and column dropdowns on outside clicks while preserving inside clicks', async () => {
    accountsAPI.list.mockResolvedValue({ items: [{ id: 1, name: 'Remote account', platform: 'anthropic', type: 'apikey' }], total: 1, page: 1, page_size: 20, pages: 1 })
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    const columnButton = screen.getByTitle('admin.groups.columnSettings')
    const columnOption = () => within(columnButton.parentElement!).queryByRole('button', { name: 'admin.groups.columns.platform' })
    fireEvent.click(columnButton)
    expect(columnOption()).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'admin.groups.createGroup' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.groups.createGroup' })
    await user.click(within(dialog).getByRole('switch', { name: 'admin.groups.modelRouting.title' }))
    await user.click(within(dialog).getByRole('button', { name: 'admin.groups.modelRouting.addRule' }))
    const search = within(dialog).getByRole('textbox', { name: 'admin.groups.modelRouting.searchAccountPlaceholder' })
    await user.click(search)
    fireEvent.change(search, { target: { value: 'needle' } })
    expect(await screen.findByRole('button', { name: /Remote account/ }, { timeout: 2000 })).toBeInTheDocument()

    fireEvent.click(search)
    await waitFor(() => expect(columnOption()).toBeNull())
    expect(screen.getByRole('button', { name: /Remote account/ })).toBeInTheDocument()

    fireEvent.click(columnButton)
    await waitFor(() => expect(screen.queryByRole('button', { name: /Remote account/ })).toBeNull())
    expect(columnOption()).toBeInTheDocument()

    fireEvent.click(columnButton.parentElement!)
    expect(columnOption()).toBeInTheDocument()
  })

  it('keeps an invalid saved quota reset source visible while no bound account matches', async () => {
    const group = {
      ...baseRow, id: 71, name: 'Follow reset', platform: 'openai', subscription_type: 'subscription',
      quota_reset_source_account_id: 501, quota_reset_source_account_name: undefined, quota_reset_source_status: 'waiting',
    }
    groupsAPI.list.mockResolvedValue({ items: [group], total: 1, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getAllIncludingInactive.mockResolvedValue([group])
    groupsAPI.getById.mockResolvedValue(group)
    accountsAPI.list.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 100, pages: 0 })
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Follow reset')
    const row = screen.getByText('Follow reset').closest('tr') as HTMLElement
    await user.click(within(row).getByRole('button', { name: 'common.edit' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.groups.editGroup' })
    await waitFor(() => expect(within(dialog).getByRole('textbox', { name: 'admin.groups.form.name' })).toHaveValue('Follow reset'))
    const quotaSelect = within(screen.getByTestId('edit-quota-reset-source')).getByRole('combobox')
    await waitFor(() => expect(quotaSelect).toHaveTextContent('admin.groups.subscription.quotaFollowReset.invalidSourceOption'))
    await user.click(quotaSelect)
    const listbox = await screen.findByRole('listbox')
    expect(within(listbox).getByRole('option', { name: 'admin.groups.subscription.quotaFollowReset.invalidSourceOption' })).toBeInTheDocument()
  })

  it('covers formatters, quota labels, delete confirmations, and disabled batch image pricing', async () => {
    const rows = [
      { ...baseRow, id: 11, name: 'Red over', platform: 'openai', subscription_type: 'subscription', daily_limit_usd: 5 },
      { ...baseRow, id: 12, name: 'Amber near', platform: 'openai', subscription_type: 'subscription', daily_limit_usd: 10 },
      { ...baseRow, id: 13, name: 'Muted low', platform: 'openai', subscription_type: 'subscription', daily_limit_usd: 10 },
      { ...baseRow, id: 14, name: 'Waiting reset', platform: 'openai', subscription_type: 'subscription', quota_reset_source_account_id: 7 },
      { ...baseRow, id: 15, name: 'Running reset', platform: 'openai', subscription_type: 'subscription', quota_reset_source_account_id: 8, quota_reset_source_account_name: 'Source', quota_reset_source_status: 'running' },
      { ...baseRow, id: 16, name: 'Big cost', platform: 'openai', subscription_type: 'subscription', daily_limit_usd: 10000 },
      { ...baseRow, id: 17, name: 'Standard row' },
    ]
    groupsAPI.list.mockResolvedValue({ items: rows, total: rows.length, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getAllIncludingInactive.mockResolvedValue(rows)
    groupsAPI.getUsageSummary.mockResolvedValue([
      { group_id: 11, today_cost: 10, yesterday_cost: 0, total_cost: 10 },
      { group_id: 12, today_cost: 8, yesterday_cost: 0, total_cost: 8 },
      { group_id: 13, today_cost: 2, yesterday_cost: 0, total_cost: 2 },
      { group_id: 16, today_cost: 123.456, yesterday_cost: 1200, total_cost: 12.3 },
    ])
    const user = userEvent.setup()
    render(<GroupsView />, { wrapper })
    await screen.findByText('Red over')
    await waitFor(() => expect(groupsAPI.getUsageSummary).toHaveBeenCalled())

    const rowOf = (name: string) => screen.getByText(name).closest('tr') as HTMLElement
    const dailyQuotaValue = (name: string) => rowOf(name).querySelector('span.whitespace-nowrap')?.firstElementChild as HTMLElement
    await waitFor(() => expect(dailyQuotaValue('Red over')).toBeTruthy())
    expect(dailyQuotaValue('Red over').className).toContain('text-red-600')
    expect(dailyQuotaValue('Amber near').className).toContain('text-amber-600')
    expect(dailyQuotaValue('Muted low').className).toBe('font-medium surface-muted')
    expect(within(rowOf('Big cost')).getAllByText('$123.5').length).toBeGreaterThan(0)
    expect(within(rowOf('Big cost')).getAllByText('$1200').length).toBeGreaterThan(0)
    expect(within(rowOf('Big cost')).getAllByText('$12.30').length).toBeGreaterThan(0)
    expect(within(rowOf('Waiting reset')).getAllByText('$0.00').length).toBeGreaterThan(0)
    expect(within(rowOf('Waiting reset')).getByText('admin.groups.subscription.quotaFollowReset.status.waiting')).toBeInTheDocument()
    expect(within(rowOf('Running reset')).getByText('admin.groups.subscription.quotaFollowReset.status.running')).toBeInTheDocument()

    const openDelete = async (name: string) => {
      const row = rowOf(name)
      await user.click(within(row).getByRole('button', { name: 'common.more' }))
      await user.click(await screen.findByRole('menuitem', { name: 'common.delete' }))
      return screen.findByRole('dialog')
    }
    const subscriptionDelete = await openDelete('Red over')
    expect(within(subscriptionDelete).getByText('admin.groups.deleteConfirmSubscription')).toBeInTheDocument()
    await user.click(within(subscriptionDelete).getByRole('button', { name: 'common.cancel' }))
    const standardDelete = await openDelete('Standard row')
    expect(within(standardDelete).getByText('admin.groups.deleteConfirm')).toBeInTheDocument()
    await user.click(within(standardDelete).getByRole('button', { name: 'common.cancel' }))

    await user.click(screen.getByRole('button', { name: 'admin.groups.createGroup' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.groups.createGroup' })
    const selectPlatform = async (platform: string) => {
      await user.click(dialog.querySelector('[data-tour="group-form-platform"] [role="combobox"]')!)
      await user.click(await screen.findByRole('option', { name: platformLabels[platform] }))
    }
    const selectSubscription = async () => {
      await user.click(within(dialog).getByRole('combobox', { name: 'admin.groups.subscription.type' }))
      await user.click(await screen.findByRole('option', { name: 'admin.groups.subscription.subscription' }))
    }
    const selectStandard = async () => {
      await user.click(within(dialog).getByRole('combobox', { name: 'admin.groups.subscription.type' }))
      await user.click(await screen.findByRole('option', { name: 'admin.groups.subscription.standard' }))
    }
    const checkboxByText = (text: string) => within(dialog).getByText(text).closest('label')!.querySelector('input')! as HTMLInputElement
    const inputByText = (text: string) => within(dialog).getByText(text).parentElement!.querySelector('input')! as HTMLInputElement

    await selectPlatform('gemini')
    await waitFor(() => expect(checkboxByText('admin.groups.imagePricing.allowImageGeneration').checked).toBe(true))
    const batchCheckbox = () => checkboxByText('admin.groups.imagePricing.allowBatchImageGeneration')
    await user.click(batchCheckbox())
    fireEvent.change(inputByText('admin.groups.imagePricing.batchDiscountMultiplier'), { target: { value: '0.9' } })
    fireEvent.change(inputByText('admin.groups.imagePricing.batchHoldMultiplier'), { target: { value: '0.8' } })
    await selectSubscription()
    await waitFor(() => expect(within(dialog).queryByText('admin.groups.imagePricing.allowBatchImageGeneration')).toBeNull())
    await selectStandard()
    expect(batchCheckbox().checked).toBe(false)
    await user.click(batchCheckbox())
    expect(inputByText('admin.groups.imagePricing.batchDiscountMultiplier').value).toBe('0.5')
    expect(inputByText('admin.groups.imagePricing.batchHoldMultiplier').value).toBe('0.6')
    await user.click(checkboxByText('admin.groups.imagePricing.allowImageGeneration'))
    await waitFor(() => expect(within(dialog).queryByText('admin.groups.imagePricing.allowBatchImageGeneration')).toBeNull())
    await user.click(checkboxByText('admin.groups.imagePricing.allowImageGeneration'))
    expect(batchCheckbox().checked).toBe(false)
    await user.click(batchCheckbox())
    expect(inputByText('admin.groups.imagePricing.batchDiscountMultiplier').value).toBe('0.5')
    expect(inputByText('admin.groups.imagePricing.batchHoldMultiplier').value).toBe('0.6')

    await selectPlatform('openai')
    await waitFor(() => expect(checkboxByText('admin.groups.imagePricing.allowImageGeneration').checked).toBe(false))
    await user.click(checkboxByText('admin.groups.imagePricing.allowImageGeneration'))
    const imageCountCheckbox = () => checkboxByText('admin.groups.imagePricing.perImageBilling')
    await user.click(imageCountCheckbox())
    await selectSubscription()
    expect(imageCountCheckbox().checked).toBe(true)

    await selectPlatform('composite')
    await waitFor(() => expect(checkboxByText('admin.groups.imagePricing.allowImageGeneration').checked).toBe(false))
    await user.click(checkboxByText('admin.groups.imagePricing.allowImageGeneration'))
    await user.click(imageCountCheckbox())
    expect(imageCountCheckbox().checked).toBe(true)
    await user.click(checkboxByText('admin.groups.imagePricing.allowImageGeneration'))
    await user.click(checkboxByText('admin.groups.imagePricing.allowImageGeneration'))
    expect(imageCountCheckbox().checked).toBe(false)
  })
})

describe('GroupsView interactive forms and table cells', () => {
  it('renders subscription limits, reset sources, capacity, and platform badges for every row variant', async () => {
    const platforms = ['anthropic', 'openai', 'antigravity', 'grok', 'kimi', 'zhipu', 'deepseek', 'minimax', 'opencode_go', 'ollama_cloud', 'composite']
    const platformRows = platforms.map((platform, index) => ({
      ...baseRow, id: 100 + index, name: `Platform ${platform}`, platform,
      account_count: index % 2, active_account_count: index % 2, rate_limited_account_count: index === 0 ? 2 : 0,
      is_exclusive: index % 2 === 0, status: index === 1 ? 'inactive' : 'active',
    }))
    const subscriptionBase = { ...baseRow, platform: 'openai', subscription_type: 'subscription', quota_reset_source_account_id: 77 }
    const subscriptionRows = [
      { ...subscriptionBase, id: 201, name: 'Daily only', daily_limit_usd: 5, quota_reset_source_status: 'invalid' },
      { ...subscriptionBase, id: 202, name: 'Weekly only', weekly_limit_usd: 15 },
      { ...subscriptionBase, id: 203, name: 'Monthly only', monthly_limit_usd: 30 },
      { ...subscriptionBase, id: 204, name: 'Five hour only', five_hour_limit_usd: 2 },
      { ...subscriptionBase, id: 205, name: 'Monthly and five hour', monthly_limit_usd: 30, five_hour_limit_usd: 2 },
      { ...subscriptionBase, id: 206, name: 'All limits', daily_limit_usd: 5, weekly_limit_usd: 15, monthly_limit_usd: 30, five_hour_limit_usd: 2, quota_reset_source_status: 'active' },
      { ...subscriptionBase, id: 207, name: 'No limits', quota_reset_source_account_id: null },
    ]
    const rows = [...platformRows, ...subscriptionRows]
    groupsAPI.list.mockResolvedValue({ items: rows, total: rows.length, page: 1, page_size: 50, pages: 1 })
    groupsAPI.getAllIncludingInactive.mockResolvedValue(rows)
    groupsAPI.getById.mockImplementation(async (id: number) => rows.find(row => row.id === id) ?? baseRow)
    groupsAPI.getUsageSummary.mockResolvedValue([
      { group_id: 206, today_cost: 1.5, yesterday_cost: 2.5, total_cost: 9 },
      { group_id: 207, today_cost: 0, yesterday_cost: 0, total_cost: 0 },
    ])
    groupsAPI.getCapacitySummary.mockResolvedValue([
      { group_id: 206, concurrency_used: 1, concurrency_max: 4, sessions_used: 2, sessions_max: 5, rpm_used: 3, rpm_max: 60 },
    ])
    const view = render(<GroupsView />, { wrapper })
    await screen.findByText('Platform grok')
    await flush()
    const text = view.container.textContent ?? ''
    expect(view.container.querySelectorAll('tbody tr')).toHaveLength(rows.length)
    expect(text).toContain('Platform grok')
    expect(text).toContain('All limits')
    expect(text).toContain('admin.groups.limitFiveHours')
    expect(text).toContain('admin.groups.subscription.noLimit')
    expect(text).toContain('admin.groups.accountsRateLimited')
    expect(text).toContain('—')
    expect(text).toContain('admin.groups.exclusive')
    expect(text).toContain('admin.groups.public')
  }, 30_000)

  it('edits create and edit group forms across platform-specific sections without persisting cancelled drafts', async () => {
    const user = userEvent.setup()
    groupsAPI.list.mockResolvedValue({ items: [baseRow], total: 1, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getById.mockResolvedValue(baseRow)
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: 'admin.groups.createGroup' }))
    const createDialog = await screen.findByRole('dialog', { name: 'admin.groups.createGroup' })

    const sweep = async (scope: HTMLElement, platform: string) => {
      const toggled = new WeakSet<Element>()
      const edited = new WeakSet<Element>()
      for (let pass = 0; pass < 3; pass += 1) {
        let changed = false
        for (const box of [...scope.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]) {
          if (toggled.has(box) || box.disabled) continue
          toggled.add(box)
          if (!box.checked) { fireEvent.click(box); changed = true }
        }
        for (const control of [...scope.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select')]) {
          if (edited.has(control) || control.disabled || control.readOnly) continue
          const tag = control.tagName.toLowerCase()
          if (tag === 'input') {
            const input = control as HTMLInputElement
            if (['checkbox', 'radio', 'file', 'color', 'hidden', 'submit', 'button'].includes(input.type)) continue
            edited.add(control)
            if (input.type === 'number') {
              const min = input.min !== '' ? Number(input.min) : Number.NEGATIVE_INFINITY
              const max = input.max !== '' ? Number(input.max) : Number.POSITIVE_INFINITY
              const step = input.step && input.step !== 'any' ? Number(input.step) : 1
              const current = input.value === '' ? Number.NaN : Number(input.value)
              let next = Number.isFinite(current) ? current + (Number.isFinite(step) ? step : 1) : 1
              if (Number.isFinite(min) && next < min) next = min
              if (Number.isFinite(max) && next > max) next = Number.isFinite(min) ? min : max
              if (next === current) next = current === 0 ? 1 : 0
              fireEvent.change(control, { target: { value: String(Number(next.toFixed(6))) } })
            } else if (input.type === 'time') {
              fireEvent.change(control, { target: { value: '12:30' } })
            } else if (input.type === 'date') {
              fireEvent.change(control, { target: { value: '2026-02-03' } })
            } else {
              fireEvent.change(control, { target: { value: input.type === 'url' ? 'https://example.test/page' : `updated-${platform}` } })
            }
          } else if (tag === 'textarea') {
            edited.add(control)
            fireEvent.change(control, { target: { value: `updated-${platform}` } })
          } else {
            const select = control as HTMLSelectElement
            const options = Array.from(select.options).filter(option => !option.disabled)
            if (options.length === 0) continue
            edited.add(control)
            const choice = options.find(option => option.value !== select.value) ?? options[0]!
            fireEvent.change(control, { target: { value: choice.value } })
          }
          changed = true
          await flush()
        }
        if (!changed) break
        await flush()
      }
    }

    const selectCreatePlatform = async (platform: string) => {
      await user.click(createDialog.querySelector('[data-tour="group-form-platform"] [role="combobox"]')!)
      await user.click(await screen.findByRole('option', { name: platformLabels[platform] }))
    }
    const selectSubscription = async (scope: HTMLElement) => {
      await user.click(within(scope).getByRole('combobox', { name: 'admin.groups.subscription.type' }))
      await user.click(await screen.findByRole('option', { name: 'admin.groups.subscription.subscription' }))
    }

    try {
      for (const platform of ['anthropic', 'openai', 'gemini', 'grok', 'antigravity', 'composite']) {
        await selectCreatePlatform(platform)
        await flush()
        await sweep(createDialog, platform)
      }
      await selectCreatePlatform('openai')
      await selectSubscription(createDialog)
      await flush()
      await sweep(createDialog, 'openai')
      expect(createDialog.textContent).toContain('admin.groups.peakRate.enable')
      expect(createDialog.textContent).toContain('admin.groups.profitControl.enable')
      await user.click(within(createDialog).getByRole('button', { name: 'common.cancel' }))
      expect(screen.queryByRole('dialog', { name: 'admin.groups.createGroup' })).toBeNull()
      expect(groupsAPI.create).not.toHaveBeenCalled()

      for (const platform of ['openai', 'gemini', 'grok', 'antigravity']) {
        groupsAPI.getById.mockResolvedValue({ ...baseRow, platform })
        await user.click(screen.getByRole('button', { name: 'common.edit' }))
        const editDialog = await screen.findByRole('dialog', { name: 'admin.groups.editGroup' })
        await waitFor(() => expect(within(editDialog).getByRole('textbox', { name: 'admin.groups.form.name' })).toHaveValue('Alpha'))
        await sweep(editDialog, platform)
        await user.click(within(editDialog).getByRole('button', { name: 'common.cancel' }))
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'admin.groups.editGroup' })).toBeNull())
      }
      expect(groupsAPI.update).not.toHaveBeenCalled()
    } finally {
      expect(groupsAPI.create).not.toHaveBeenCalled()
    }
  }, 60_000)
})
