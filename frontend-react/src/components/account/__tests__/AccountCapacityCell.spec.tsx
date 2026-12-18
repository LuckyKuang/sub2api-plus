import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Account } from '@/types'
import AccountCapacityCell from '../AccountCapacityCell'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

function account(overrides: Partial<Account> = {}): Account {
  return {
    id: 1, platform: 'anthropic', type: 'oauth', concurrency: 5,
    current_concurrency: 0, window_cost_limit: 10, window_cost_sticky_reserve: 2,
    current_window_cost: 0, max_sessions: 5, active_sessions: 0,
    session_idle_timeout_minutes: 7, base_rpm: 10, current_rpm: 0,
    ...overrides,
  } as Account
}
function capacity(view: HTMLElement) {
  return Array.from(view.firstElementChild!.children) as HTMLElement[]
}

describe('AccountCapacityCell', () => {
  it('renders threshold boundaries, strategy suffixes, and only eligible positive quotas', () => {
    for (const [current, color] of [[0, 'surface-muted'], [1, 'text-yellow-700'], [5, 'text-red-700']] as const) {
      const { container } = render(<AccountCapacityCell account={account({ current_concurrency: current })} />)
      const badge = capacity(container)[0]
      expect(badge).toHaveClass(color)
      expect(badge).toHaveTextContent(`${current}/5`)
    }

    for (const [current, color, tooltip] of [
      [7.99, 'text-emerald-700', 'admin.accounts.capacity.windowCost.normal'],
      [8, 'text-yellow-700', 'admin.accounts.capacity.windowCost.normal'],
      [10, 'text-orange-700', 'admin.accounts.capacity.windowCost.stickyOnly'],
      [12, 'text-red-700', 'admin.accounts.capacity.windowCost.blocked'],
    ] as const) {
      const { container } = render(<AccountCapacityCell account={account({ current_window_cost: current })} />)
      const badge = capacity(container)[1]
      expect(badge).toHaveClass(color)
      expect(badge).toHaveAttribute('title', tooltip)
      expect(badge).toHaveTextContent(`$${current.toFixed(2)}`)
    }

    for (const [sessions, color, tooltip] of [
      [3, 'text-emerald-700', 'admin.accounts.capacity.sessions.normal'],
      [4, 'text-yellow-700', 'admin.accounts.capacity.sessions.normal'],
      [5, 'text-red-700', 'admin.accounts.capacity.sessions.full'],
    ] as const) {
      const { container } = render(<AccountCapacityCell account={account({ active_sessions: sessions })} />)
      const badge = capacity(container)[2]
      expect(badge).toHaveClass(color)
      expect(badge).toHaveAttribute('title', tooltip)
    }

    for (const [rpm, strategy, color, tooltip, suffix] of [
      [7, 'tiered', 'text-emerald-700', 'admin.accounts.capacity.rpm.tieredNormal', '[T]'],
      [8, 'tiered', 'text-yellow-700', 'admin.accounts.capacity.rpm.tieredWarning', '[T]'],
      [10, 'tiered', 'text-orange-700', 'admin.accounts.capacity.rpm.tieredStickyOnly', '[T]'],
      [12, 'tiered', 'text-red-700', 'admin.accounts.capacity.rpm.tieredBlocked', '[T]'],
      [10, 'sticky_exempt', 'text-orange-700', 'admin.accounts.capacity.rpm.stickyExemptOver', '[S]'],
      [20, 'sticky_exempt', 'text-orange-700', 'admin.accounts.capacity.rpm.stickyExemptOver', '[S]'],
    ] as const) {
      const { container } = render(<AccountCapacityCell account={account({ current_rpm: rpm, rpm_strategy: strategy })} />)
      const badge = capacity(container)[3]
      expect(badge).toHaveClass(color)
      expect(badge).toHaveAttribute('title', tooltip)
      expect(badge).toHaveTextContent(suffix)
    }

    const quotaView = render(<AccountCapacityCell account={account({
      type: 'apikey', window_cost_limit: null, max_sessions: 0, base_rpm: -1,
      quota_daily_limit: 5, quota_daily_used: 2, quota_weekly_limit: 0, quota_limit: 9,
    })} />)
    expect(capacity(quotaView.container)).toHaveLength(3)
    expect(capacity(quotaView.container)[0]).toHaveTextContent('0/5')
    expect(capacity(quotaView.container)[1]).toHaveTextContent('D')
    expect(capacity(quotaView.container)[1]).toHaveTextContent('$2.00')
    expect(capacity(quotaView.container)[1]).toHaveTextContent('$5.00')
    expect(capacity(quotaView.container)[2]).not.toHaveTextContent('W')
    expect(capacity(quotaView.container)[2]).toHaveTextContent('$0.00')
    expect(capacity(quotaView.container)[2]).toHaveTextContent('$9.00')

    quotaView.rerender(<AccountCapacityCell account={account({ type: 'oauth', quota_daily_limit: 5, quota_limit: 9 })} />)
    expect(quotaView.container).not.toHaveTextContent('D')
    expect(quotaView.container).not.toHaveTextContent('$2.00')
  })
})
