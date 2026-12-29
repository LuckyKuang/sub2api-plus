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
const baseRow = {
  id: 1, name: 'Alpha', sort_order: 0, platform: 'anthropic', status: 'active', rate_multiplier: 1, created_at: '2026-01-01',
  billing_policy_version: 2, account_count: 2, active_account_count: 1, rate_limited_account_count: 1,
  subscription_type: 'standard', daily_limit_usd: null, weekly_limit_usd: null, monthly_limit_usd: null, five_hour_limit_usd: null,
  description: null, rpm_limit: 0, is_exclusive: false, updated_at: '2026-01-01',
  claude_code_only: false, fallback_group_id: null, fallback_group_id_on_invalid_request: null,
  model_allowlist: undefined, supported_model_scopes: [], allow_messages_dispatch: false,
}
const state = () => setups.filter(candidate => typeof candidate.handleCreateGroup === 'function').at(-1)!
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }

beforeEach(() => {
  vi.clearAllMocks()
  setups.length = 0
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
    render(<GroupsView />, { wrapper })
    const st = state()
    await waitFor(() => expect(st.groups.value).toHaveLength(rows.length))
    st.openCreateModal()
    await flush()
    act(() => {
      st.createForm.claude_code_only = true
      st.createForm.model_routing_enabled = true
      st.createModelRoutingRules.value = [{ pattern: 'claude-*', accounts: [{ id: 1, name: 'Primary account' }] }]
    })
    await flush()
    expect(st.fallbackGroupOptions.value.map((o: any) => o.value)).toEqual([null, 100, 103, 104, 105])
    expect(st.invalidRequestFallbackOptions.value.map((o: any) => o.value)).toEqual([null, 100, 101, 105])
    expect(st.copyAccountsGroupOptions.value.map((o: any) => o.value)).toEqual([100, 101, 102, 103, 104])
    expect(document.querySelectorAll('.account-search-container').length).toBeGreaterThanOrEqual(1)

    st.closeCreateModal()
    await act(async () => { await st.handleEdit(anthropicPrimary) })
    await flush()
    act(() => {
      st.editForm.claude_code_only = true
      st.editForm.model_routing_enabled = true
      st.editModelRoutingRules.value = [{ pattern: 'claude-opus-*', accounts: [{ id: 1, name: 'Primary account' }] }]
    })
    await flush()
    expect(st.fallbackGroupOptionsForEdit.value.map((o: any) => o.value)).toEqual([null, 103, 104, 105])
    expect(st.invalidRequestFallbackOptionsForEdit.value.map((o: any) => o.value)).toEqual([null, 101, 105])
    expect(st.copyAccountsGroupOptionsForEdit.value.map((o: any) => o.value)).toEqual([101, 102, 103, 104])
    expect(document.querySelectorAll('.account-search-container').length).toBeGreaterThanOrEqual(1)
  })

  it('closes account-search and column dropdowns on outside clicks while preserving inside clicks', async () => {
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    const st = state()
    const insideSearch = document.createElement('div')
    insideSearch.className = 'account-search-container'
    document.body.appendChild(insideSearch)
    try {
      const columnButton = screen.getByTitle('admin.groups.columnSettings')
      fireEvent.click(columnButton)
      expect(st.showColumnDropdown.value).toBe(true)

      act(() => { st.showAccountDropdown.value = { rule: true } })
      act(() => { insideSearch.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
      await flush()
      expect(st.showAccountDropdown.value).toEqual({ rule: true })
      expect(st.showColumnDropdown.value).toBe(false)

      fireEvent.click(columnButton)
      expect(st.showColumnDropdown.value).toBe(true)
      act(() => { st.showAccountDropdown.value = { rule: true } })
      act(() => { columnButton.parentElement!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
      await flush()
      expect(st.showAccountDropdown.value).toEqual({ rule: false })
      expect(st.showColumnDropdown.value).toBe(true)
    } finally {
      insideSearch.remove()
    }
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
    render(<GroupsView />, { wrapper })
    await screen.findByText('Follow reset')
    const st = state()
    await act(async () => { await st.handleEdit(group) })
    await flush()
    expect(st.editForm.quota_reset_source_account_id).toBe(501)
    const option = st.editQuotaResetSourceOptions.value.find((item: any) => item.value === 501)
    expect(option?.label).toBe('admin.groups.subscription.quotaFollowReset.invalidSourceOption')
  })

  it('covers query helpers, formatters, delete confirmations, and disabled batch image pricing', async () => {
    render(<GroupsView />, { wrapper })
    await screen.findByText('Alpha')
    const st = state()

    expect(st.formatCost(1200)).toBe('1200')
    expect(st.formatCost(123.456)).toBe('123.5')
    expect(st.formatCost(12.3)).toBe('12.30')
    expect(st.formatUsd(null)).toBe('$0.00')
    expect(st.formatUsd(1200)).toBe('$1200')
    expect(st.getQuotaUsageClass(0, 0)).toBe('font-medium surface-muted')
    expect(st.getQuotaUsageClass(10, 5)).toContain('text-red-600')
    expect(st.getQuotaUsageClass(8, 10)).toContain('text-amber-600')
    expect(st.getQuotaUsageClass(2, 10)).toBe('font-medium surface-muted')
    expect(st.quotaResetStatusLabel({ ...baseRow, quota_reset_source_account_id: 7 })).toBe('admin.groups.subscription.quotaFollowReset.status.waiting')
    expect(st.quotaResetStatusLabel({ ...baseRow, quota_reset_source_account_name: 'Source', quota_reset_source_status: 'running' })).toBe('admin.groups.subscription.quotaFollowReset.status.running')

    expect(st.deleteConfirmMessage.value).toBe('')
    act(() => { st.handleGroupRowAction({ ...baseRow, subscription_type: 'subscription' }, 'delete') })
    expect(st.deleteConfirmMessage.value).toBe('admin.groups.deleteConfirmSubscription')
    act(() => { st.handleGroupRowAction(baseRow, 'delete') })
    expect(st.deleteConfirmMessage.value).toBe('admin.groups.deleteConfirm')
    act(() => { st.showDeleteDialog.value = false })

    act(() => { st.createForm.platform = 'gemini' })
    await flush()
    act(() => {
      st.createForm.subscription_type = 'standard'
      st.createForm.allow_image_generation = true
      st.createForm.allow_batch_image_generation = true
      st.createForm.image_count_billing = true
      st.createForm.batch_image_discount_multiplier = 0.9
      st.createForm.batch_image_hold_multiplier = 0.8
    })
    await flush()
    act(() => { st.createForm.subscription_type = 'subscription' })
    await flush()
    expect(st.createForm.allow_batch_image_generation).toBe(false)
    expect(st.createForm.batch_image_discount_multiplier).toBe(0.5)
    expect(st.createForm.batch_image_hold_multiplier).toBe(0.6)
    expect(st.createForm.image_count_billing).toBe(false)

    act(() => { st.createForm.platform = 'openai' })
    await flush()
    act(() => {
      st.createForm.subscription_type = 'standard'
      st.createForm.allow_image_generation = true
      st.createForm.allow_batch_image_generation = true
      st.createForm.image_count_billing = true
      st.createForm.batch_image_discount_multiplier = 0.9
      st.createForm.batch_image_hold_multiplier = 0.8
    })
    await flush()
    expect(st.createForm.allow_batch_image_generation).toBe(false)
    expect(st.createForm.image_count_billing).toBe(true)

    act(() => { st.createForm.platform = 'composite' })
    await flush()
    act(() => {
      st.createForm.subscription_type = 'standard'
      st.createForm.allow_image_generation = false
      st.createForm.allow_batch_image_generation = true
      st.createForm.image_count_billing = true
    })
    await flush()
    expect(st.createForm.image_count_billing).toBe(false)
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
    const st = state()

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

    try {
      for (const platform of ['anthropic', 'openai', 'gemini', 'grok', 'antigravity', 'composite']) {
        act(() => { st.createForm.platform = platform })
        await flush()
        await sweep(createDialog, platform)
      }
      act(() => { st.createForm.platform = 'openai'; st.createForm.subscription_type = 'subscription' })
      await flush()
      await sweep(createDialog, 'openai')
      expect(createDialog.textContent).toContain('admin.groups.peakRate.enable')
      expect(createDialog.textContent).toContain('admin.groups.profitControl.enable')
      await user.click(within(createDialog).getByRole('button', { name: 'common.cancel' }))
      expect(screen.queryByRole('dialog', { name: 'admin.groups.createGroup' })).toBeNull()
      expect(groupsAPI.create).not.toHaveBeenCalled()

      await user.click(screen.getByRole('button', { name: 'common.edit' }))
      const editDialog = await screen.findByRole('dialog', { name: 'admin.groups.editGroup' })
      for (const platform of ['openai', 'gemini', 'grok', 'antigravity']) {
        act(() => { st.editForm.platform = platform })
        await flush()
        await sweep(editDialog, platform)
      }
      await user.click(within(editDialog).getByRole('button', { name: 'common.cancel' }))
      expect(screen.queryByRole('dialog', { name: 'admin.groups.editGroup' })).toBeNull()
      expect(groupsAPI.update).not.toHaveBeenCalled()
    } finally {
      expect(groupsAPI.create).not.toHaveBeenCalled()
    }
  }, 30_000)
})
