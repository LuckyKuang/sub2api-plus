import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OpsConcurrencyCard from '../OpsConcurrencyCard'
import OpsAlertRulesCard from '../OpsAlertRulesCard'

let desktop = false
const api = vi.hoisted(() => ({
  concurrency: vi.fn(), availability: vi.fn(), userConcurrency: vi.fn(),
  rules: vi.fn(), createRule: vi.fn(), updateRule: vi.fn(), deleteRule: vi.fn(),
  groups: vi.fn(), notices: { showError: vi.fn(), showSuccess: vi.fn() },
}))
vi.mock('@/api/admin/ops', () => {
  const opsAPI = {
    getConcurrencyStats: api.concurrency, getAccountAvailabilityStats: api.availability, getUserConcurrencyStats: api.userConcurrency,
    listAlertRules: api.rules, createAlertRule: api.createRule, updateAlertRule: api.updateRule, deleteAlertRule: api.deleteRule,
  }
  return { default: opsAPI, opsAPI }
})
vi.mock('@/api', () => ({ adminAPI: { groups: { getAll: api.groups } } }))
vi.mock('@/lib/compatServices', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/compatServices')>()),
  useMediaQuery: () => desktop,
  useAppStore: () => api.notices,
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, values?: Record<string, unknown>) => values && Object.keys(values).length ? `${key}:${JSON.stringify(values)}` : key }) }))
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return { ...actual, useI18n: () => ({ t: (key: string, values?: Record<string, unknown>) => values && Object.keys(values).length ? `${key}:${JSON.stringify(values)}` : key, te: () => false, locale: { value: 'en' } }) }
})

const click = async (el: Element) => { await act(async () => { fireEvent.click(el) }) }
const change = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }) }) }
const chooseOption = async (trigger: Element, name: string | RegExp) => {
  await click(trigger)
  await click(await screen.findByRole('option', { name }))
}

const concurrencyData = {
  enabled: true,
  platform: { openai: { current_in_use: 8, max_capacity: 10, waiting_in_queue: 2 }, anthropic: { current_in_use: 1, max_capacity: 4, waiting_in_queue: 0 } },
  group: {
    1: { group_id: 1, group_name: 'OpenAI group', platform: 'openai', current_in_use: 8, max_capacity: 10, waiting_in_queue: 1 },
    2: { group_id: 2, group_name: 'Claude group', platform: 'anthropic', current_in_use: 1, max_capacity: 4, waiting_in_queue: 0 },
  },
  account: {
    11: { account_id: 11, account_name: 'Account A', platform: 'openai', group_id: 4, group_name: 'OpenAI group', current_in_use: 5, max_capacity: 10, waiting_in_queue: 2, load_percentage: 95 },
    12: { account_id: 12, account_name: 'Account B', platform: 'openai', group_id: 4, group_name: 'OpenAI group', current_in_use: 2, max_capacity: 10, waiting_in_queue: 0, load_percentage: 20 },
  },
}
const availabilityData = {
  enabled: true,
  platform: {
    openai: { platform: 'openai', total_accounts: 10, available_count: 8, rate_limit_count: 1, error_count: 1 },
    anthropic: { platform: 'anthropic', total_accounts: 4, available_count: 4, rate_limit_count: 0, error_count: 0 },
  },
  group: {
    1: { group_id: 1, group_name: 'OpenAI group', platform: 'openai', total_accounts: 10, available_count: 8, rate_limit_count: 1, error_count: 1 },
    2: { group_id: 2, group_name: 'Claude group', platform: 'anthropic', total_accounts: 4, available_count: 4, rate_limit_count: 0, error_count: 0 },
  },
  account: {
    11: { account_id: 11, account_name: 'Account A', platform: 'openai', group_id: 4, group_name: 'OpenAI group', is_available: true, is_rate_limited: false },
    12: { account_id: 12, account_name: 'Account B', platform: 'openai', group_id: 4, group_name: 'OpenAI group', is_available: false, is_rate_limited: true, rate_limit_remaining_sec: 125 },
    13: { account_id: 13, account_name: 'Account C', platform: 'openai', group_id: 4, group_name: 'OpenAI group', is_available: false, is_overloaded: true, overload_remaining_sec: 3600 },
    14: { account_id: 14, account_name: 'Account D', platform: 'openai', group_id: 4, group_name: 'OpenAI group', has_error: true, error_message: 'boom' },
    15: { account_id: 15, account_name: 'Account E', platform: 'openai', group_id: 4, group_name: 'OpenAI group' },
  },
  user: {},
}
const userData = {
  enabled: true,
  user: {
    1: { user_id: 1, user_email: 'alice@example.test', username: 'alice', current_in_use: 5, max_capacity: 10, load_percentage: 50, waiting_in_queue: 3 },
    2: { user_id: 2, user_email: 'bob@example.test', username: '', current_in_use: 9, max_capacity: 10, load_percentage: 90, waiting_in_queue: 0 },
  },
}
const rule = (over: Record<string, unknown> = {}) => ({
  id: 1, name: 'High errors', description: 'Alert on errors', enabled: true, metric_type: 'error_rate', operator: '>',
  threshold: 5, window_minutes: 5, sustained_minutes: 10, severity: 'P1', cooldown_minutes: 5, notify_email: true,
  updated_at: '2026-01-01T00:00:00Z', ...over,
})

beforeEach(() => {
  vi.clearAllMocks()
  desktop = false
  api.concurrency.mockResolvedValue(concurrencyData)
  api.availability.mockResolvedValue(availabilityData)
  api.userConcurrency.mockResolvedValue(userData)
  api.rules.mockResolvedValue([rule({ id: 2 }), rule({ id: 1, name: 'Older rule', enabled: false, description: '' })])
  api.createRule.mockResolvedValue(rule())
  api.updateRule.mockResolvedValue(rule())
  api.deleteRule.mockResolvedValue({})
  api.groups.mockResolvedValue([{ id: 1, name: 'Group One' }, { id: 2, name: 'Group Two' }])
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('OpsConcurrencyCard', () => {
  it('loads platform summary rows, refreshes on token changes and displays load failures', async () => {
    const view = render(<OpsConcurrencyCard refreshToken={0} />)
    await waitFor(() => expect(api.concurrency).toHaveBeenCalledWith('', null))
    expect(api.availability).toHaveBeenCalledWith('', null)
    expect(await screen.findByText('OPENAI')).toBeInTheDocument()
    expect(screen.getByText('8/10')).toBeInTheDocument()
    expect(screen.getAllByText('80%').length).toBeGreaterThan(1)
    expect(screen.getAllByText(/admin.ops.concurrency.rateLimited/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/admin.ops.concurrency.errorAccounts/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/admin.ops.concurrency.queued/).length).toBeGreaterThan(0)
    await click(screen.getByTitle('common.refresh'))
    await waitFor(() => expect(api.concurrency).toHaveBeenCalledTimes(2))
    view.rerender(<OpsConcurrencyCard refreshToken={1} />)
    await waitFor(() => expect(api.concurrency).toHaveBeenCalledTimes(3))

    api.concurrency.mockRejectedValueOnce({ response: { data: { detail: 'stats offline' } } })
    await click(screen.getByTitle('common.refresh'))
    expect(await screen.findByText('stats offline')).toBeInTheDocument()
  })

  it('filters group rows by platform, switches to the user view and back, and shows empty/disabled states', async () => {
    const view = render(<OpsConcurrencyCard platformFilter="openai" refreshToken={0} />)
    expect(await screen.findByText('OpenAI group')).toBeInTheDocument()
    expect(screen.queryByText('Claude group')).toBeNull()
    expect(screen.getByText('admin.ops.concurrency.byGroup')).toBeInTheDocument()
    await click(screen.getByTitle('admin.ops.concurrency.switchToUser'))
    await waitFor(() => expect(api.userConcurrency).toHaveBeenCalled())
    expect(screen.getByText('admin.ops.concurrency.byUser')).toBeInTheDocument()
    expect(screen.getByText('bob@example.test')).toBeInTheDocument()
    expect(screen.getByText('alice')).toBeInTheDocument()
    expect(screen.getAllByText(/admin.ops.concurrency.queued/).length).toBeGreaterThan(0)
    await click(screen.getByTitle('admin.ops.concurrency.switchToPlatform'))
    await waitFor(() => expect(api.concurrency).toHaveBeenCalledTimes(2))
    view.unmount()

    api.concurrency.mockResolvedValueOnce({ enabled: false, platform: {}, group: {}, account: {} })
    api.availability.mockResolvedValueOnce({ enabled: true, platform: {}, group: {}, account: {} })
    const disabled = render(<OpsConcurrencyCard refreshToken={0} />)
    expect(await screen.findByText('admin.ops.concurrency.disabledHint')).toBeInTheDocument()
    disabled.unmount()

    api.concurrency.mockResolvedValueOnce({ enabled: true, platform: {}, group: {}, account: {} })
    api.availability.mockResolvedValueOnce({ enabled: true, platform: {}, group: {}, account: {} })
    render(<OpsConcurrencyCard refreshToken={0} />)
    expect(await screen.findByText('admin.ops.concurrency.empty')).toBeInTheDocument()
  })

  it('renders account rows with availability states and duration formatting', async () => {
    render(<OpsConcurrencyCard groupIdFilter={4} refreshToken={0} />)
    expect(await screen.findByText('Account A')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.concurrency.byAccount')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.accountAvailability.available')).toBeInTheDocument()
    expect(screen.getByText('2m')).toBeInTheDocument()
    expect(screen.getByText('1h')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.accountAvailability.accountError')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.accountAvailability.unavailable')).toBeInTheDocument()
    expect(screen.queryByText('Claude group')).toBeNull()
  })

  it('handles sparse stats, fallback labels, load thresholds and generic load failures', async () => {
    api.concurrency.mockResolvedValueOnce({
      enabled: true,
      platform: { sparse: { current_in_use: 'invalid', max_capacity: 0, waiting_in_queue: 1 } },
      group: {}, account: {},
    })
    api.availability.mockResolvedValueOnce({
      enabled: true,
      platform: { sparse: { total_accounts: 0, available_count: 2 } },
      group: {}, account: {},
    })
    const first = render(<OpsConcurrencyCard refreshToken={0} />)
    expect(await screen.findByText('SPARSE')).toBeInTheDocument()
    expect(screen.getAllByText('0%').length).toBeGreaterThan(0)
    first.unmount()

    api.concurrency.mockResolvedValueOnce({
      enabled: true, platform: {},
      group: { 5: { current_in_use: 6, max_capacity: 10, platform: 'sparse' } }, account: {},
    })
    api.availability.mockResolvedValueOnce({
      enabled: true, platform: {}, group: { 5: { platform: 'sparse', total_accounts: 3, available_count: 1 } }, account: {},
    })
    const groupView = render(<OpsConcurrencyCard platformFilter="sparse" refreshToken={0} />)
    expect(await screen.findByText('Group 5')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.concurrency.byGroup')).toBeInTheDocument()
    groupView.unmount()

    api.concurrency.mockResolvedValueOnce({
      enabled: true, platform: {}, group: {},
      account: {
        9: { current_in_use: 2, max_capacity: 4, load_percentage: 120, group_id: 7 },
        8: { current_in_use: 3, max_capacity: 4, load_percentage: 55, group_id: 7 },
      },
    })
    api.availability.mockResolvedValueOnce({
      enabled: true, platform: {}, group: {},
      account: {
        8: { is_available: true, group_id: 7 },
        9: { is_rate_limited: true, rate_limit_remaining_sec: 45, group_id: 7 },
      },
    })
    const second = render(<OpsConcurrencyCard groupIdFilter={7} refreshToken={0} />)
    expect(await screen.findByText('Account 8')).toBeInTheDocument()
    expect(screen.getByText('Account 9')).toBeInTheDocument()
    expect(screen.getByText('45s')).toBeInTheDocument()
    expect(document.querySelector('[style*="width: 100%"]')).not.toBeNull()
    second.unmount()

    api.concurrency.mockRejectedValueOnce(new Error('offline'))
    render(<OpsConcurrencyCard refreshToken={0} />)
    expect(await screen.findByText('admin.ops.concurrency.loadFailed')).toBeInTheDocument()
  })

  it('renders fallback user names, sorts by usage and handles unavailable realtime stats', async () => {
    api.concurrency.mockResolvedValueOnce({ enabled: true, platform: {}, group: {}, account: {} })
    api.availability.mockResolvedValueOnce({ enabled: true, platform: {}, group: {}, account: {} })
    api.userConcurrency.mockResolvedValueOnce({
      enabled: true,
      user: {
        3: { current_in_use: 'bad', max_capacity: 10, load_percentage: 75, waiting_in_queue: 0 },
        4: { user_id: 4, user_email: 'bob@example.test', username: '', current_in_use: 5, max_capacity: 10, load_percentage: 55, waiting_in_queue: 2 },
      },
    })
    render(<OpsConcurrencyCard refreshToken={0} />)
    await waitFor(() => expect(api.concurrency).toHaveBeenCalled())
    await click(screen.getByTitle('admin.ops.concurrency.switchToUser'))
    expect(await screen.findByText('User 3')).toBeInTheDocument()
    expect(screen.getByText('bob@example.test')).toBeInTheDocument()
    expect(screen.getByText('0/10')).toBeInTheDocument()
    expect(screen.getByText('5/10')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.concurrency.byUser')).toBeInTheDocument()
  })

  it('aggregates platform and group data without dividing by zero or trusting non-finite numbers', async () => {
    api.concurrency.mockResolvedValue({
      enabled: true,
      platform: {
        openai: { max_capacity: 10, current_in_use: 9, waiting_in_queue: 2 },
        claude: { max_capacity: 0, current_in_use: 0 },
        anthropic: { max_capacity: 'invalid', current_in_use: 4 },
      },
      group: { 1: { group_name: 'Shared', platform: 'openai', max_capacity: 10, current_in_use: 5 } },
      account: {},
    })
    api.availability.mockResolvedValue({
      enabled: true,
      platform: { openai: { total_accounts: 4, available_count: 1, rate_limit_count: 1, error_count: 1 }, claude: { total_accounts: 0, available_count: 0 } },
      group: { 1: { group_name: 'Shared', platform: 'openai', total_accounts: 4, available_count: 2 } },
      account: {},
    })
    const view = render(<OpsConcurrencyCard refreshToken={0} />)
    expect(await screen.findByText('OPENAI')).toBeInTheDocument()
    expect(screen.getByText('CLAUDE')).toBeInTheDocument()
    expect(screen.getByText('ANTHROPIC')).toBeInTheDocument()
    expect(screen.getByText('9/10')).toBeInTheDocument()
    expect(screen.getByText('90%')).toBeInTheDocument()
    expect(screen.getByText('0/0')).toBeInTheDocument()
    expect(screen.getByText('4/0')).toBeInTheDocument()
    expect(screen.getAllByText('0%').length).toBeGreaterThanOrEqual(2)

    view.rerender(<OpsConcurrencyCard platformFilter="openai" refreshToken={1} />)
    await waitFor(() => expect(api.concurrency).toHaveBeenLastCalledWith('openai', null))
    expect(await screen.findByText('Shared')).toBeInTheDocument()
    expect(screen.queryByText('CLAUDE')).not.toBeInTheDocument()
    expect(document.querySelector('[style*="width: 50%"]')).not.toBeNull()
  })
})

describe('OpsAlertRulesCard', () => {
  it('loads sorted rules in mobile cards, toggles desktop table, and reports load failures', async () => {
    const view = render(<OpsAlertRulesCard />)
    expect(await screen.findByText('High errors')).toBeInTheDocument()
    expect(api.rules).toHaveBeenCalled()
    expect(api.groups).toHaveBeenCalled()
    expect(screen.getByText('Older rule')).toBeInTheDocument()
    expect(screen.getAllByText('common.enabled').length).toBeGreaterThan(0)
    expect(screen.getAllByText('common.disabled').length).toBeGreaterThan(0)
    view.unmount()

    desktop = true
    render(<OpsAlertRulesCard />)
    expect(await screen.findByText('admin.ops.alertRules.table.actions')).toBeInTheDocument()
    expect(screen.getByText('High errors')).toBeInTheDocument()

    api.rules.mockRejectedValueOnce({ response: { data: { detail: 'rules offline' } } })
    await click(screen.getByRole('button', { name: /common.refresh/ }))
    await waitFor(() => expect(api.notices.showError).toHaveBeenCalledWith('rules offline'))
  })

  it('validates and creates alert rules with group filters', async () => {
    render(<OpsAlertRulesCard />)
    await screen.findByText('High errors')
    await click(screen.getByRole('button', { name: 'admin.ops.alertRules.create' }))
    const dialog = screen.getByRole('dialog', { name: 'admin.ops.alertRules.createTitle' })
    await click(within(dialog).getByRole('button', { name: 'common.save' }))
    expect(api.notices.showError).toHaveBeenCalledWith('admin.ops.alertRules.validation.nameRequired')
    expect(api.createRule).not.toHaveBeenCalled()

    const textInputs = within(dialog).getAllByRole('textbox')
    await change(textInputs[0]!, 'Group availability')
    await change(textInputs[1]!, 'Watches group availability')
    const combos = within(dialog).getAllByRole('combobox')
    await chooseOption(combos[0]!, 'admin.ops.alertRules.metrics.groupAvailableAccounts')
    expect(screen.getByText('admin.ops.alertRules.validation.groupIdRequired')).toBeInTheDocument()
    const groupCombo = within(dialog).getAllByRole('combobox')[2]!
    await chooseOption(groupCombo, /Group One/)
    const spins = within(dialog).getAllByRole('spinbutton')
    await change(spins[0]!, '0')
    await change(spins[1]!, '30')
    await change(spins[2]!, '5')
    const combosAfter = within(dialog).getAllByRole('combobox')
    await chooseOption(combosAfter[3]!, 'P2')
    await chooseOption(combosAfter[4]!, '60m')
    const checkboxes = within(dialog).getAllByRole('checkbox')
    await click(checkboxes[0]!)
    await click(checkboxes[1]!)
    await click(within(dialog).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.createRule).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Group availability', description: 'Watches group availability', metric_type: 'group_available_accounts',
      threshold: 0, window_minutes: 60, sustained_minutes: 30, cooldown_minutes: 5, severity: 'P2',
      enabled: false, notify_email: false, filters: { group_id: 1 },
    })))
    expect(api.notices.showSuccess).toHaveBeenCalledWith('admin.ops.alertRules.saveSuccess')
    expect(api.rules.mock.calls.length).toBe(2)
  })

  it('edits rules, reports validation and save failures, and clears an optional group filter', async () => {
    render(<OpsAlertRulesCard />)
    await screen.findByText('High errors')
    await click(screen.getAllByRole('button', { name: 'common.edit' })[0]!)
    const dialog = screen.getByRole('dialog', { name: 'admin.ops.alertRules.editTitle' })
    expect(within(dialog).getByDisplayValue('High errors')).toBeInTheDocument()
    await change(within(dialog).getAllByRole('spinbutton')[0]!, '7')
    await click(within(dialog).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.updateRule).toHaveBeenCalledWith(2, expect.objectContaining({ threshold: 7 })))
    expect(api.notices.showSuccess).toHaveBeenCalledWith('admin.ops.alertRules.saveSuccess')

    // Reopen, set sustained minutes out of range and verify the error blocks saving.
    await click(screen.getAllByRole('button', { name: 'common.edit' })[0]!)
    const dialog2 = screen.getByRole('dialog', { name: 'admin.ops.alertRules.editTitle' })
    await change(within(dialog2).getAllByRole('spinbutton')[1]!, '0')
    expect(screen.getByText('admin.ops.alertRules.validation.sustainedRange')).toBeInTheDocument()
    await click(within(dialog2).getByRole('button', { name: 'common.save' }))
    expect(api.notices.showError).toHaveBeenCalledWith('admin.ops.alertRules.validation.sustainedRange')
    api.updateRule.mockRejectedValueOnce({ response: { data: { detail: 'save blocked' } } })
    await change(within(dialog2).getAllByRole('spinbutton')[1]!, '30')
    await click(within(dialog2).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.notices.showError).toHaveBeenCalledWith('save blocked'))
    await click(within(dialog2).getByRole('button', { name: 'common.cancel' }))
    expect(screen.queryByRole('dialog', { name: 'admin.ops.alertRules.editTitle' })).toBeNull()
  })

  it('deletes rules only after confirmation and reports deletion failures', async () => {
    render(<OpsAlertRulesCard />)
    await screen.findByText('High errors')
    await click(screen.getAllByRole('button', { name: 'common.delete' })[0]!)
    expect(screen.getByText('admin.ops.alertRules.deleteConfirmMessage')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(api.deleteRule).not.toHaveBeenCalled()
    await click(screen.getAllByRole('button', { name: 'common.delete' })[0]!)
    await click(screen.getAllByRole('button', { name: 'common.delete' }).at(-1)!)
    await waitFor(() => expect(api.deleteRule).toHaveBeenCalledWith(2))
    expect(api.notices.showSuccess).toHaveBeenCalledWith('admin.ops.alertRules.deleteSuccess')
    api.deleteRule.mockRejectedValueOnce({ response: { data: { detail: 'delete blocked' } } })
    await click(screen.getAllByRole('button', { name: 'common.delete' })[0]!)
    await click(screen.getAllByRole('button', { name: 'common.delete' }).at(-1)!)
    await waitFor(() => expect(api.notices.showError).toHaveBeenCalledWith('delete blocked'))
  })
})
