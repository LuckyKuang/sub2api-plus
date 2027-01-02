import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { AdminUser } from '@/types'
import type { AdminGroupBalanceBatch } from '@/api/admin/users'
import UserGroupBalancesModal from '../UserGroupBalancesModal'

const getUserGroupBalancesMock = vi.hoisted(() => vi.fn())
const onCloseMock = vi.hoisted(() => vi.fn())

vi.mock('@/api/admin', () => ({
  adminAPI: { users: { getUserGroupBalances: getUserGroupBalancesMock } }
}))

vi.mock('react-i18next', () => {
  const t = (key: string, params?: { shown?: number; total?: number }) =>
    params?.shown !== undefined ? `${key}:${params.shown}/${params.total}` : key
  return { useTranslation: () => ({ t }) }
})

vi.mock('@/components/common/Select', () => ({
  Select: ({ options, onChange }: { options: Array<{ value: unknown; label: string }>; onChange?: (v: unknown) => void }) => (
    <div className="select-stub">
      {options.map(o => (
        <button key={String(o.value)} type="button" data-value={String(o.value)} onClick={() => onChange?.(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}))

const baseUser = { id: 42, email: 'admin@infoq.cc', username: 'admin', role: 'admin', balance: 13.38, status: 'active' } as unknown as AdminUser

const makeBatch = (overrides: Partial<AdminGroupBalanceBatch> = {}): AdminGroupBalanceBatch => ({
  id: 1,
  group_id: 11,
  group_name: 'Claude 专属',
  platform: 'anthropic',
  group_available: true,
  group_billing_type: 'balance',
  source_redeem_code_id: 501,
  source_code: 'GB-001',
  amount: 100,
  remaining: 100,
  reserved: 0,
  available: 100,
  expires_at: new Date(Date.now() + 10 * 86400 * 1000).toISOString(),
  created_at: '2026-01-01T00:00:00Z',
  ...overrides
})

const renderModal = async () => {
  render(<UserGroupBalancesModal show user={baseUser} onClose={onCloseMock} />)
  await waitFor(() => expect(getUserGroupBalancesMock).toHaveBeenCalledWith(42))
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

beforeEach(() => {
  vi.clearAllMocks()
  getUserGroupBalancesMock.mockResolvedValue({ user_id: 42, groups: [], batches: [] })
})

describe('UserGroupBalancesModal', () => {
  it('loads and renders batch platform, group, source code, amount, available and status columns', async () => {
    getUserGroupBalancesMock.mockResolvedValue({
      user_id: 42,
      groups: [],
      batches: [
        makeBatch({ id: 1, remaining: 80, reserved: 0, available: 80, amount: 100 }),
        makeBatch({ id: 2, group_id: 22, group_name: 'OpenAI 组', platform: 'openai', source_code: '', remaining: 28.4, reserved: 10, available: 18.4, amount: 50, expires_at: null })
      ]
    })
    renderModal()

    await waitFor(() => expect(document.querySelectorAll('[data-testid="group-balance-row"]')).toHaveLength(2))
    const headers = Array.from(document.querySelectorAll('th')).map(th => th.textContent?.trim())
    expect(headers).toContain('admin.users.groupBalances.colPlatform')
    expect(headers).toContain('admin.users.groupBalances.colExpiresAt')
    expect(headers).not.toContain('colRemaining')
    expect(headers).not.toContain('colReserved')
    expect(headers).toHaveLength(7)

    const rows = document.querySelectorAll('[data-testid="group-balance-row"]')
    expect(rows[0].textContent).toContain('Claude 专属')
    expect(rows[0].textContent).toContain('GB-001')
    expect(rows[0].textContent).toContain('$100.00')
    expect(rows[0].textContent).toContain('$80.00')
    expect(rows[0].innerHTML).toContain('bg-orange-500/10')
    expect(rows[0].textContent).toContain('admin.users.groupBalances.statusAvailable')

    expect(rows[1].innerHTML).toContain('bg-emerald-500/10')
    expect(rows[1].textContent).toContain('admin.users.groupBalances.manualGrant')
    expect(rows[1].textContent).toContain('admin.users.groupBalances.permanent')
    expect(rows[1].textContent).toContain('$18.40')
    expect(rows[1].textContent).not.toContain('$28.40')
  })

  it('renders notice icon with label only for unavailable groups', async () => {
    getUserGroupBalancesMock.mockResolvedValue({
      user_id: 42,
      groups: [],
      batches: [
        makeBatch({ id: 1, group_name: '正常分组' }),
        makeBatch({ id: 2, group_id: 22, group_name: '订阅分组', group_available: false, group_billing_type: 'subscription' }),
        makeBatch({ id: 3, group_id: 33, group_name: '停用分组', group_available: false, group_billing_type: 'balance' })
      ]
    })
    renderModal()

    await waitFor(() => expect(document.querySelectorAll('[data-testid="group-notice"]')).toHaveLength(2))
    const notices = Array.from(document.querySelectorAll('[data-testid="group-notice"]'))
    expect(notices[0].getAttribute('aria-label')).toBe('admin.users.groupBalances.billingSubscription')
    expect(notices[1].getAttribute('aria-label')).toBe('admin.users.groupBalances.groupDisabled')
    const rows = document.querySelectorAll('[data-testid="group-balance-row"]')
    expect(rows[0].querySelectorAll('[data-testid="group-notice"]')).toHaveLength(0)
    expect(rows[1].textContent).toContain('admin.users.groupBalances.statusGroupUnavailable')
  })

  it('filters batches by status and group filters', async () => {
    getUserGroupBalancesMock.mockResolvedValue({
      user_id: 42,
      groups: [
        { group_id: 11, group_name: 'Claude 专属', platform: 'anthropic', group_available: true, group_billing_type: 'balance' },
        { group_id: 22, group_name: 'OpenAI 组', platform: 'openai', group_available: true, group_billing_type: 'balance' }
      ],
      batches: [
        makeBatch({ id: 1, group_id: 11, source_code: 'GB-A' }),
        makeBatch({ id: 2, group_id: 22, group_name: 'OpenAI 组', source_code: 'GB-B', available: 0, remaining: 0 })
      ]
    })
    renderModal()

    await waitFor(() => expect(document.querySelectorAll('[data-testid="group-balance-row"]')).toHaveLength(2))
    const clickOption = (value: string) => {
      const btn = Array.from(document.querySelectorAll<HTMLButtonElement>('.select-stub button')).find(b => b.dataset.value === value)
      if (btn) fireEvent.click(btn)
    }

    clickOption('available')
    expect(document.querySelectorAll('[data-testid="group-balance-row"]')).toHaveLength(1)
    expect(document.body.textContent).toContain('GB-A')
    expect(document.body.textContent).not.toContain('GB-B')

    clickOption('')
    clickOption('22')
    expect(document.querySelectorAll('[data-testid="group-balance-row"]')).toHaveLength(1)
    expect(document.body.textContent).toContain('GB-B')
    expect(document.body.textContent).not.toContain('GB-A')
  })

  it('shows empty state when no batches are returned', async () => {
    getUserGroupBalancesMock.mockResolvedValue({ user_id: 42, groups: [], batches: [] })
    render(<UserGroupBalancesModal show user={baseUser} onClose={onCloseMock} />)

    await screen.findByTestId('group-balances-empty')
    expect(document.querySelectorAll('[data-testid="group-balance-row"]')).toHaveLength(0)
  })

  it('shows load error and recovers after retry', async () => {
    let succeed = false
    getUserGroupBalancesMock.mockImplementation(async () => {
      if (!succeed) throw new Error('network down')
      return {
        user_id: 42,
        groups: [],
        batches: [makeBatch({ id: 9, source_code: 'GB-RECOVER' })]
      }
    })
    render(<UserGroupBalancesModal show user={baseUser} onClose={onCloseMock} />)

    await screen.findByText(/network down/)
    const before = getUserGroupBalancesMock.mock.calls.length
    succeed = true
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }))

    await waitFor(() => expect(document.querySelectorAll('[data-testid="group-balance-row"]')).toHaveLength(1))
    expect(document.body.textContent).toContain('GB-RECOVER')
    expect(getUserGroupBalancesMock.mock.calls.length).toBeGreaterThan(before)
  })

  it('closes via close button emit', async () => {
    render(<UserGroupBalancesModal show user={baseUser} onClose={onCloseMock} />)
    await waitFor(() => expect(getUserGroupBalancesMock).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: 'common.close' }))
    expect(onCloseMock).toHaveBeenCalledTimes(1)
  })
})
