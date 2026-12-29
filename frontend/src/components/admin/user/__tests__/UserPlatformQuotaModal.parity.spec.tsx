import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import UserPlatformQuotaModal from '../UserPlatformQuotaModal'
import { platformQuotaPlatforms } from '@/api/admin/users'
import type { AdminUser, PlatformQuotaUpdateItem } from '@/types'

const users = vi.hoisted(() => ({
  getPlatformQuotas: vi.fn(), updatePlatformQuotas: vi.fn(), resetPlatformQuotaWindow: vi.fn(),
}))
const notices = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn() }))
vi.mock('@/api/admin', () => ({ adminAPI: { users } }))
vi.mock('@/lib/compatServices', () => ({ useAppStore: () => notices }))
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return { ...actual, useI18n: () => ({ t: (key: string) => key, te: () => false, locale: { value: 'en' } }) }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
const QUOTA_PLATFORMS = platformQuotaPlatforms()
const makeUser = (overrides: Record<string, unknown> = {}) => ({ id: 99, email: 'u@example.com', ...overrides }) as unknown as AdminUser

async function mountAndOpen(extraProps: Record<string, unknown> = {}) {
  const view = render(<UserPlatformQuotaModal show={false} user={makeUser()} {...extraProps} />)
  view.rerender(<UserPlatformQuotaModal show user={makeUser()} {...extraProps} />)
  await waitFor(() => expect(users.getPlatformQuotas).toHaveBeenCalledWith(99))
  return view
}
const saveButton = () => screen.getByRole('button', { name: 'admin.users.platformQuota.save' })
const numberInputs = () => screen.getAllByRole('spinbutton')
const rowFor = (platform: string) => screen.getByText(platform).closest('tr')!
const resetButtons = () => screen.getAllByRole('button').filter(button => button.textContent === '↻')

beforeEach(() => {
  vi.clearAllMocks()
  users.getPlatformQuotas.mockResolvedValue({ platform_quotas: [] })
  users.updatePlatformQuotas.mockResolvedValue({ platform_quotas: [] })
  users.resetPlatformQuotaWindow.mockResolvedValue({ platform_quotas: [] })
})

describe('UserPlatformQuotaModal parity', () => {
  it.each([0, 4, 14, 17])('does not turn a negative limit in input %s into unlimited', async index => {
    await mountAndOpen()
    await change(numberInputs()[index]!, '-1')
    await click(saveButton())
    expect(users.updatePlatformQuotas).not.toHaveBeenCalled()
    expect(notices.showError).toHaveBeenCalledWith('admin.users.platformQuota.invalidNumber')
  })

  it.each([['0', 0], ['', null]] as const)('preserves the meaning of a limit entered as %j', async (input, expected) => {
    await mountAndOpen()
    await change(numberInputs()[0]!, input)
    await click(saveButton())
    await waitFor(() => expect(users.updatePlatformQuotas).toHaveBeenCalledTimes(1))
    expect(users.updatePlatformQuotas.mock.calls[0]![1][0].daily_limit_usd).toBe(expected)
  })

  it('renders all fourteen supported platforms with empty limits', async () => {
    await mountAndOpen()
    const rows = screen.getAllByRole('row').filter(row => row.closest('tbody'))
    expect(rows.map(row => within(row).getAllByRole('cell')[0]!.textContent)).toEqual([
      'anthropic', 'openai', 'gemini', 'antigravity', 'grok',
      'kimi', 'zhipu', 'deepseek', 'minimax', 'stepfun', 'opencode_go', 'typesafe', 'command_code', 'cline', 'ollama_cloud',
    ])
    for (const platform of QUOTA_PLATFORMS) {
      expect(screen.getByText(platform)).toBeInTheDocument()
    }
    for (const row of rows) {
      const inputs = within(row).getAllByRole('spinbutton') as HTMLInputElement[]
      expect(inputs).toHaveLength(3)
      expect(inputs.map(input => input.value)).toEqual(['', '', ''])
    }
  })

  it.each(['kimi', 'zhipu', 'deepseek', 'minimax', 'stepfun', 'opencode_go', 'typesafe', 'command_code', 'cline', 'ollama_cloud'] as const)(
    'saves edits to %s without erasing existing platform limits', async platform => {
      const existing: PlatformQuotaUpdateItem[] = [
        { platform: 'openai', daily_limit_usd: 10, weekly_limit_usd: 20, monthly_limit_usd: 100 },
        ...(['kimi', 'zhipu', 'deepseek', 'minimax', 'stepfun', 'opencode_go', 'typesafe', 'command_code', 'cline', 'ollama_cloud'] as const).map(p => ({
          platform: p, daily_limit_usd: 0, weekly_limit_usd: null, monthly_limit_usd: 50,
        })),
      ]
      users.getPlatformQuotas.mockResolvedValueOnce({ platform_quotas: existing })
      const onSuccess = vi.fn()
      await mountAndOpen({ onSuccess })
      const inputs = within(rowFor(platform)).getAllByRole('spinbutton') as HTMLInputElement[]
      expect(inputs.map(input => input.value)).toEqual(['0', '', '50'])
      await change(inputs[1]!, '12.5')
      await click(saveButton())
      await waitFor(() => expect(users.updatePlatformQuotas).toHaveBeenCalledTimes(1))
      const expected = existing.map(item => item.platform === platform ? { ...item, weekly_limit_usd: 12.5 } : item)
      expect(users.updatePlatformQuotas).toHaveBeenCalledWith(99, expect.arrayContaining(expected))
      expect(users.updatePlatformQuotas.mock.calls[0]![1]).toHaveLength(15)
      expect(onSuccess).toHaveBeenCalledTimes(1)
    },
  )

  it('fills existing limit inputs', async () => {
    users.getPlatformQuotas.mockResolvedValueOnce({
      platform_quotas: [{ platform: 'anthropic', daily_limit_usd: 10, weekly_limit_usd: null, monthly_limit_usd: null, daily_usage_usd: 3.2, weekly_usage_usd: 0, monthly_usage_usd: 0 }],
    })
    await mountAndOpen()
    const inputs = numberInputs() as HTMLInputElement[]
    expect(inputs).toHaveLength(45)
    expect(inputs[0]!.value).toBe('10')
  })

  it('submits the complete platform payload including existing values', async () => {
    users.getPlatformQuotas.mockResolvedValueOnce({
      platform_quotas: [{ platform: 'openai', daily_limit_usd: null, weekly_limit_usd: 20, monthly_limit_usd: null, daily_usage_usd: 0, weekly_usage_usd: 0, monthly_usage_usd: 0 }],
    })
    await mountAndOpen()
    await click(saveButton())
    await waitFor(() => expect(users.updatePlatformQuotas).toHaveBeenCalledTimes(1))
    const [uid, payload] = users.updatePlatformQuotas.mock.calls[0]!
    expect(uid).toBe(99)
    expect(payload).toHaveLength(15)
    expect(payload.find((item: PlatformQuotaUpdateItem) => item.platform === 'openai').weekly_limit_usd).toBe(20)
  })

  it('keeps ollama_cloud and preset lower-tier platform quotas when saving without edits', async () => {
    users.getPlatformQuotas.mockResolvedValueOnce({
      platform_quotas: [
        { platform: 'ollama_cloud', daily_limit_usd: 3, weekly_limit_usd: 30, monthly_limit_usd: 300, daily_usage_usd: 0.5, weekly_usage_usd: 2, monthly_usage_usd: 10 },
        ...(['kimi', 'zhipu', 'deepseek', 'minimax', 'opencode_go'] as const).map((platform, index) => ({
          platform, daily_limit_usd: index + 1, weekly_limit_usd: null, monthly_limit_usd: null, daily_usage_usd: 0, weekly_usage_usd: 0, monthly_usage_usd: 0,
        })),
      ],
    })
    await mountAndOpen()
    await click(saveButton())
    await waitFor(() => expect(users.updatePlatformQuotas).toHaveBeenCalledTimes(1))
    const payload = users.updatePlatformQuotas.mock.calls[0]![1] as PlatformQuotaUpdateItem[]
    expect(payload.find(item => item.platform === 'ollama_cloud')).toEqual({ platform: 'ollama_cloud', daily_limit_usd: 3, weekly_limit_usd: 30, monthly_limit_usd: 300 })
    for (const platform of ['kimi', 'zhipu', 'deepseek', 'minimax', 'opencode_go']) {
      expect(payload.find(item => item.platform === platform)?.daily_limit_usd).not.toBeNull()
    }
  })

  it('preserves unknown platform keys from the response and saves them', async () => {
    users.getPlatformQuotas.mockResolvedValueOnce({
      platform_quotas: [{ platform: 'some_future_platform', daily_limit_usd: 7, weekly_limit_usd: null, monthly_limit_usd: 9, daily_usage_usd: 0, weekly_usage_usd: 0, monthly_usage_usd: 0 }],
    } as never)
    await mountAndOpen()
    expect(screen.getByText('some_future_platform')).toBeInTheDocument()
    await click(saveButton())
    await waitFor(() => expect(users.updatePlatformQuotas).toHaveBeenCalledTimes(1))
    const payload = users.updatePlatformQuotas.mock.calls[0]![1] as PlatformQuotaUpdateItem[]
    expect(payload.find(item => item.platform === ('some_future_platform' as never))).toEqual({
      platform: 'some_future_platform', daily_limit_usd: 7, weekly_limit_usd: null, monthly_limit_usd: 9,
    })
  })

  it('disables all reset buttons with the unavailable hint when no quota is configured', async () => {
    await mountAndOpen()
    const buttons = resetButtons()
    expect(buttons).toHaveLength(45)
    for (const button of buttons) {
      expect(button).toBeDisabled()
      expect(button).toHaveAttribute('title', 'admin.users.platformQuota.reset.unavailable')
    }
  })

  it('enables resets only on saved configured platforms', async () => {
    users.getPlatformQuotas.mockResolvedValueOnce({
      platform_quotas: [{ platform: 'anthropic', daily_limit_usd: 10, weekly_limit_usd: null, monthly_limit_usd: null, daily_usage_usd: 0, weekly_usage_usd: 0, monthly_usage_usd: 0 }],
    })
    await mountAndOpen()
    const enabled = resetButtons().filter(button => !(button as HTMLButtonElement).disabled)
    expect(enabled).toHaveLength(3)
    expect(enabled[0]).toHaveAttribute('title', 'admin.users.platformQuota.reset.button')
  })

  it('does not call the reset API when confirmation is cancelled', async () => {
    users.getPlatformQuotas.mockResolvedValueOnce({
      platform_quotas: [{ platform: 'anthropic', daily_limit_usd: 10, weekly_limit_usd: null, monthly_limit_usd: null, daily_usage_usd: 0, weekly_usage_usd: 0, monthly_usage_usd: 0 }],
    })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await mountAndOpen()
    await click(resetButtons()[0]!)
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(users.resetPlatformQuotaWindow).not.toHaveBeenCalled()
    confirm.mockRestore()
  })

  it('resets the chosen quota window after confirmation', async () => {
    users.getPlatformQuotas.mockResolvedValueOnce({
      platform_quotas: [{ platform: 'anthropic', daily_limit_usd: 10, weekly_limit_usd: null, monthly_limit_usd: null, daily_usage_usd: 0, weekly_usage_usd: 0, monthly_usage_usd: 0 }],
    })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    await mountAndOpen()
    await click(resetButtons()[0]!)
    await waitFor(() => expect(users.resetPlatformQuotaWindow).toHaveBeenCalledWith(99, 'anthropic', 'daily'))
    confirm.mockRestore()
  })

  describe('subscription warning banner', () => {
    it('displays subscription warning when user has active subscription', async () => {
      users.getPlatformQuotas.mockResolvedValue({ platform_quotas: [] })
      render(<UserPlatformQuotaModal show user={makeUser({ subscriptions: [{ id: 1, status: 'active' }] })} />)
      expect(screen.getByText('admin.users.platformQuota.subscriptionWarning')).toBeInTheDocument()
    })

    it('hides subscription warning when user has only expired subscriptions', async () => {
      users.getPlatformQuotas.mockResolvedValue({ platform_quotas: [] })
      render(<UserPlatformQuotaModal show user={makeUser({ subscriptions: [{ id: 2, status: 'expired' }] })} />)
      expect(screen.queryByText('admin.users.platformQuota.subscriptionWarning')).not.toBeInTheDocument()
    })

    it('hides subscription warning when subscriptions is empty array', async () => {
      users.getPlatformQuotas.mockResolvedValue({ platform_quotas: [] })
      render(<UserPlatformQuotaModal show user={makeUser({ subscriptions: [] })} />)
      expect(screen.queryByText('admin.users.platformQuota.subscriptionWarning')).not.toBeInTheDocument()
    })
  })
})
