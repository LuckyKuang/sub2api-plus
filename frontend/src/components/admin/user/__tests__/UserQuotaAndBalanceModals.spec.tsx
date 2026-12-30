import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminUser } from '@/types'
import UserBalanceHistoryModal from '../UserBalanceHistoryModal'
import UserPlatformQuotaModal from '../UserPlatformQuotaModal'

const users = vi.hoisted(() => ({
  getPlatformQuotas: vi.fn(), updatePlatformQuotas: vi.fn(), resetPlatformQuotaWindow: vi.fn(), getUserBalanceHistory: vi.fn(),
}))
const notices = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn() }))
vi.mock('@/api/admin', () => ({ adminAPI: { users } }))
vi.mock('@/api/admin/users', () => ({ platformQuotaPlatforms: () => ['openai', 'anthropic'] }))
vi.mock('@/stores/app', () => {
  const state = { showError: notices.showError, showSuccess: notices.showSuccess }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('@/lib/compatServices', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/compatServices')>()),
  useAppStore: () => notices,
}))
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string, values?: Record<string, unknown>) => values && Object.keys(values).length ? `${key}:${JSON.stringify(values)}` : key,
      te: () => false,
      locale: { value: 'en' },
    }),
  }
})
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown> | string) => typeof values === 'string'
      ? values
      : values?.defaultValue !== undefined
        ? String(values.defaultValue)
        : values && Object.keys(values).length ? `${key}:${JSON.stringify(values)}` : key,
  }),
}))

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }

function openQuota(userValue: AdminUser | null = user, props: Record<string, unknown> = {}) {
  const view = render(<UserPlatformQuotaModal show={false} user={userValue} {...props} />)
  view.rerender(<UserPlatformQuotaModal show user={userValue} {...props} />)
  return view
}
function openHistory(userValue: AdminUser | null = user, props: Record<string, unknown> = {}) {
  const view = render(<UserBalanceHistoryModal show={false} user={userValue} {...props} />)
  view.rerender(<UserBalanceHistoryModal show user={userValue} {...props} />)
  return view
}

const user = {
  id: 7, email: 'tester@example.com', username: 'tester', role: 'user', status: 'active', balance: 12.5,
  concurrency: 2, notes: 'a note', created_at: '2026-01-02T03:04:05Z', deleted_at: null, updated_at: '2026-01-02T03:04:05Z',
  allowed_groups: null, balance_notify_enabled: false, balance_notify_threshold: null, balance_notify_extra_emails: [],
  subscriptions: [{ id: 1, status: 'active', group: { name: 'Plan' }, expires_at: '2030-01-01T00:00:00Z' }],
} as unknown as AdminUser

const quota = (overrides: Record<string, unknown> = {}) => ({
  platform: 'openai', daily_limit_usd: 5, weekly_limit_usd: null, monthly_limit_usd: 20,
  daily_usage_usd: 1.235, weekly_usage_usd: 2, monthly_usage_usd: 3, ...overrides,
})
const history = (id: number, overrides: Record<string, unknown> = {}) => ({
  id, code: `CODE-${id}-abcdefgh`, type: 'balance', value: 10, status: 'unused', used_by: null,
  used_at: null, created_at: '2026-01-01T00:00:00Z', group_id: null, validity_days: 0, notes: '', ...overrides,
})

beforeEach(() => {
  vi.resetAllMocks()
  users.getPlatformQuotas.mockResolvedValue({ platform_quotas: [quota(), quota({ platform: 'future', daily_limit_usd: 1, daily_usage_usd: Number.NaN, monthly_limit_usd: null, weekly_usage_usd: null, monthly_usage_usd: null })] })
  users.updatePlatformQuotas.mockResolvedValue({ platform_quotas: [] })
  users.resetPlatformQuotaWindow.mockResolvedValue({ platform_quotas: [quota({ daily_usage_usd: 0 })] })
  users.getUserBalanceHistory.mockResolvedValue({ items: [history(1)], total: 1, page: 1, page_size: 15, pages: 1, total_recharged: 25 })
})

describe('UserPlatformQuotaModal', () => {
  it('loads known and unknown platform rows, formats usage and enables resets only for saved limits', async () => {
    openQuota()
    await waitFor(() => expect(users.getPlatformQuotas).toHaveBeenCalledWith(7))
    expect(await screen.findByText('openai')).toBeInTheDocument()
    expect(screen.getByText('anthropic')).toBeInTheDocument()
    expect(screen.getByText('future')).toBeInTheDocument()
    expect(screen.getByText(/admin.users.platformQuota.subscriptionWarning/)).toBeInTheDocument()
    expect(screen.getByText(/tester@example.com/)).toBeInTheDocument()
    expect(screen.getByText('openai').closest('tr')).toHaveTextContent('1.24 / 2.00 / 3.00')
    expect(screen.getByText('future').closest('tr')).toHaveTextContent('- / 0.00 / 0.00')

    const openaiRow = screen.getByText('openai').closest('tr')!
    expect(within(openaiRow).getAllByTitle('admin.users.platformQuota.reset.button')).toHaveLength(3)
    const anthropicRow = screen.getByText('anthropic').closest('tr')!
    expect(within(anthropicRow).getAllByTitle('admin.users.platformQuota.reset.unavailable')).toHaveLength(3)
    expect(within(anthropicRow).getAllByRole('button').every(button => (button as HTMLButtonElement).disabled)).toBe(true)
  })

  it('falls back to empty rows on load failure and ignores a null user', async () => {
    users.getPlatformQuotas.mockRejectedValueOnce(new Error('blocked'))
    openQuota()
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('admin.users.platformQuota.loadFailed'))
    expect(await screen.findByText('openai')).toBeInTheDocument()
    expect(screen.getByText('anthropic')).toBeInTheDocument()
    expect(screen.queryByText('future')).not.toBeInTheDocument()

    users.getPlatformQuotas.mockClear()
    openQuota(null)
    await act(async () => {})
    expect(users.getPlatformQuotas).not.toHaveBeenCalled()
  })

  it('rejects invalid negative values, saves normalized payloads and reports failures', async () => {
    const onSuccess = vi.fn()
    const onClose = vi.fn()
    openQuota(user, { onSuccess, onClose })
    await screen.findByText('openai')
    const openaiRow = screen.getByText('openai').closest('tr')!
    const inputs = within(openaiRow).getAllByRole('spinbutton')
    await change(inputs[0]!, '-1')
    await click(screen.getByRole('button', { name: 'admin.users.platformQuota.save' }))
    expect(notices.showError).toHaveBeenCalledWith(expect.stringContaining('admin.users.platformQuota.invalidNumber'))
    expect(notices.showError).toHaveBeenCalledWith(expect.stringContaining('openai.daily'))
    expect(users.updatePlatformQuotas).not.toHaveBeenCalled()

    await change(inputs[0]!, '7.5')
    await click(screen.getByRole('button', { name: 'admin.users.platformQuota.save' }))
    await waitFor(() => expect(users.updatePlatformQuotas).toHaveBeenCalledWith(7, [
      { platform: 'openai', daily_limit_usd: 7.5, weekly_limit_usd: null, monthly_limit_usd: 20 },
      { platform: 'anthropic', daily_limit_usd: null, weekly_limit_usd: null, monthly_limit_usd: null },
      { platform: 'future', daily_limit_usd: 1, weekly_limit_usd: null, monthly_limit_usd: null },
    ]))
    expect(notices.showSuccess).toHaveBeenCalledWith('admin.users.platformQuota.updateSuccess')
    expect(onSuccess).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)

    users.updatePlatformQuotas.mockRejectedValueOnce({ response: { data: { message: 'quota locked' } } }).mockRejectedValueOnce(new Error('offline'))
    await click(screen.getByRole('button', { name: 'admin.users.platformQuota.save' }))
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('quota locked'))
    await click(screen.getByRole('button', { name: 'admin.users.platformQuota.save' }))
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('admin.users.platformQuota.updateFailed'))
  })

  it('clears all limits only after confirmation and saves the cleared values', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    openQuota()
    await screen.findByText('openai')
    await click(screen.getByRole('button', { name: 'admin.users.platformQuota.clearAll' }))
    expect(confirm).toHaveBeenCalledWith('admin.users.platformQuota.clearAllConfirm')
    const openaiRow = () => screen.getByText('openai').closest('tr')!
    expect(within(openaiRow()).getAllByRole('spinbutton')[0]).toHaveValue(5)
    await click(screen.getByRole('button', { name: 'admin.users.platformQuota.clearAll' }))
    expect(within(openaiRow()).getAllByRole('spinbutton')[0]).toHaveValue(null)
    await click(screen.getByRole('button', { name: 'admin.users.platformQuota.save' }))
    await waitFor(() => expect(users.updatePlatformQuotas).toHaveBeenCalledWith(7, expect.arrayContaining([
      expect.objectContaining({ platform: 'openai', daily_limit_usd: null, weekly_limit_usd: null, monthly_limit_usd: null }),
    ])))
  })

  it('resets a saved platform window only after confirmation and reports success or failure', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true).mockReturnValueOnce(false)
    openQuota()
    await screen.findByText('openai')
    const row = () => screen.getByText('openai').closest('tr')!
    const resetButtons = () => within(row()).getAllByRole('button')
    await click(resetButtons()[0]!)
    expect(users.resetPlatformQuotaWindow).not.toHaveBeenCalled()
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('admin.users.platformQuota.reset.confirm'))
    expect(confirm.mock.calls[0]?.[0]).toContain('"platform":"openai"')
    expect(confirm.mock.calls[0]?.[0]).toContain('"window":"admin.users.platformQuota.windowDaily"')

    await click(resetButtons()[1]!)
    await waitFor(() => expect(users.resetPlatformQuotaWindow).toHaveBeenCalledWith(7, 'openai', 'weekly'))
    expect(notices.showSuccess).toHaveBeenCalledWith(expect.stringContaining('admin.users.platformQuota.reset.success'))
    expect(screen.getByText('openai').closest('tr')).toHaveTextContent('0.00 / 2.00 / 3.00')

    users.resetPlatformQuotaWindow.mockRejectedValueOnce({ response: { data: { message: 'reset denied' } } }).mockRejectedValueOnce(new Error('offline'))
    await click(resetButtons()[2]!)
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('reset denied'))
    await click(resetButtons()[2]!)
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('admin.users.platformQuota.reset.failed'))
  })

  it('does not save or reset without a selected user', async () => {
    openQuota(null)
    await act(async () => {})
    await click(screen.getByRole('button', { name: 'admin.users.platformQuota.save' }))
    expect(users.updatePlatformQuotas).not.toHaveBeenCalled()
    expect(users.getPlatformQuotas).not.toHaveBeenCalled()
  })
})

describe('UserBalanceHistoryModal', () => {
  it('loads balance history with user metadata, type-specific rows, notes and pagination', async () => {
    const longNote = 'A note that is longer than sixty characters so the modal truncates it for display'
    users.getUserBalanceHistory.mockResolvedValue({
      items: [
        history(1, { type: 'balance', value: 10, notes: longNote }),
        history(2, { type: 'affiliate_balance', value: -5 }),
        history(3, { type: 'admin_balance', value: 2 }),
        history(4, { type: 'admin_balance', value: -2 }),
        history(5, { type: 'concurrency', value: 3 }),
        history(6, { type: 'admin_concurrency', value: -1 }),
        history(7, { type: 'admin_concurrency', value: 4 }),
        history(8, { type: 'subscription', value: 1, validity_days: 30, group: { id: 2, name: 'Pro' } }),
        history(9, { type: 'subscription', value: 12, validity_days: 0, group: null }),
        history(10, { type: 'mystery', value: 1, used_at: '2026-02-01T00:00:00Z' }),
      ],
      total: 20, page: 1, page_size: 15, pages: 2, total_recharged: 25,
    })
    const onDeposit = vi.fn()
    const onWithdraw = vi.fn()
    openHistory(user, { onDeposit, onWithdraw })
    await waitFor(() => expect(users.getUserBalanceHistory).toHaveBeenCalledWith(7, 1, 15, undefined))
    expect(await screen.findByText('$12.50')).toBeInTheDocument()
    expect(screen.getByText('tester@example.com')).toBeInTheDocument()
    expect(screen.getAllByText('tester').length).toBeGreaterThan(0)
    expect(screen.getByText(/a note/)).toBeInTheDocument()
    expect(screen.getByText(/A note that is longer than sixty characters/)).toHaveTextContent('...')
    expect(screen.getByText('+$10.00')).toBeInTheDocument()
    expect(screen.getByText('$-5.00')).toBeInTheDocument()
    expect(screen.getByText('+3')).toBeInTheDocument()
    expect(screen.getByText('-1')).toBeInTheDocument()
    expect(screen.getByText('30d - Pro')).toBeInTheDocument()
    expect(screen.getByText('12d')).toBeInTheDocument()
    expect(screen.getByText('redeem.concurrencyReducedAdmin')).toBeInTheDocument()
    expect(screen.getByText('redeem.concurrencyAddedAdmin')).toBeInTheDocument()
    expect(screen.getAllByText('redeem.adminAdjustment').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/CODE-1-a/).length).toBeGreaterThan(0)
    expect(screen.getByText('common.unknown')).toBeInTheDocument()

    await click(screen.getAllByRole('button', { name: 'Next page' })[0]!)
    await waitFor(() => expect(users.getUserBalanceHistory).toHaveBeenLastCalledWith(7, 2, 15, undefined))

    await click(screen.getByRole('button', { name: 'admin.users.deposit' }))
    await click(screen.getByRole('button', { name: 'admin.users.withdraw' }))
    expect(onDeposit).toHaveBeenCalledTimes(1)
    expect(onWithdraw).toHaveBeenCalledTimes(1)
  })

  it('applies the type filter, resets it on reopen, hides actions and handles failures/empty states', async () => {
    users.getUserBalanceHistory.mockResolvedValueOnce({ items: [], total: 1, page: 1, page_size: 15, pages: 1, total_recharged: 0 })
      .mockResolvedValueOnce({ items: [history(2)], total: 1, page: 1, page_size: 15, pages: 1, total_recharged: 0 })
      .mockResolvedValueOnce({ items: [history(3)], total: 1, page: 1, page_size: 15, pages: 1, total_recharged: 0 })
    const view = render(<UserBalanceHistoryModal show={false} user={user} hideActions />)
    expect(users.getUserBalanceHistory).not.toHaveBeenCalled()
    view.rerender(<UserBalanceHistoryModal show user={user} hideActions />)
    await waitFor(() => expect(users.getUserBalanceHistory).toHaveBeenCalledTimes(1))
    expect(await screen.findByText('admin.users.noBalanceHistory')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'admin.users.deposit' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'admin.users.withdraw' })).not.toBeInTheDocument()

    await click(screen.getByRole('combobox'))
    await click(await screen.findByRole('option', { name: 'admin.users.typeBalance' }))
    await waitFor(() => expect(users.getUserBalanceHistory).toHaveBeenLastCalledWith(7, 1, 15, 'balance'))
    expect(await screen.findByText(/CODE-2-a/)).toBeInTheDocument()

    view.rerender(<UserBalanceHistoryModal show={false} user={user} hideActions />)
    await act(async () => {})
    view.rerender(<UserBalanceHistoryModal show user={user} hideActions />)
    await waitFor(() => expect(users.getUserBalanceHistory).toHaveBeenLastCalledWith(7, 1, 15, undefined))
    expect(await screen.findByText(/CODE-3-a/)).toBeInTheDocument()
  })

  it('renders an empty dialog without a selected user and reports load failures', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    users.getUserBalanceHistory.mockRejectedValueOnce(new Error('offline'))
    const view = openHistory()
    await waitFor(() => expect(error).toHaveBeenCalled())
    expect(screen.getByText('tester@example.com')).toBeInTheDocument()
    expect(screen.getByText('admin.users.noBalanceHistory')).toBeInTheDocument()
    view.unmount()

    openHistory(null)
    await act(async () => {})
    expect(users.getUserBalanceHistory).toHaveBeenCalledTimes(1)
  })
})
