import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { UserDashboardStats } from '../UserDashboardStats'
import type { UserDashboardStats as UserStatsType, PlatformDashboardStats } from '@/api/usage'
import type { PlatformQuotaItem } from '@/types'
import { renderUser } from '@/features/user/__tests__/helpers'

function stats(overrides: Partial<UserStatsType> = {}): UserStatsType {
  return {
    total_api_keys: 1, active_api_keys: 1, total_requests: 0,
    total_input_tokens: 0, total_output_tokens: 0, total_cache_creation_tokens: 0, total_cache_read_tokens: 0,
    total_tokens: 0, total_cost: 0, total_actual_cost: 0, today_requests: 0,
    today_input_tokens: 0, today_output_tokens: 0, today_cache_creation_tokens: 0, today_cache_read_tokens: 0,
    today_tokens: 0, today_cost: 0, today_actual_cost: 0, average_duration_ms: 0, rpm: 0, tpm: 0,
    by_platform: [], ...overrides,
  }
}
const usage = (platform: string, cost: number): PlatformDashboardStats => ({
  platform, total_requests: 1, total_tokens: 10, total_actual_cost: cost,
  today_requests: 1, today_tokens: 10, today_actual_cost: cost,
})
const quota = (overrides: Partial<PlatformQuotaItem> & { platform: string }): PlatformQuotaItem => ({
  daily_limit_usd: null, weekly_limit_usd: null, monthly_limit_usd: null,
  daily_usage_usd: 0, weekly_usage_usd: 0, monthly_usage_usd: 0, ...overrides,
} as PlatformQuotaItem)
const platforms = (container: HTMLElement) => Array.from(container.querySelectorAll('[data-testid="platform-card"]'), card => card.getAttribute('data-platform'))

// Approved dashboard audit: performance is permanent; platform cards fuse usage
// and configured quotas, preserve zero limits, and never invent empty records.
describe('UserDashboardStats platform parity', () => {
  it('shows all four performance metrics without a collapse control', async () => {
    await renderUser(<UserDashboardStats stats={stats({ active_api_keys: 2, total_api_keys: 4, total_requests: 20, rpm: 12, tpm: 3000, average_duration_ms: 1250, total_tokens: 12000 })} balance={0} isSimple={false} />)
    const performance = screen.getByTestId('dashboard-performance')
    expect(performance.tagName).toBe('SECTION')
    expect(withinText(performance, 'Performance')).toBe(true)
    expect(performance.querySelector('summary')).toBeNull()
    const cards = Array.from(performance.querySelectorAll('[data-testid="performance-card"]'))
    expect(cards).toHaveLength(4)
    expect(cards[0]).toHaveTextContent('2 / 4')
    expect(cards[1]).toHaveTextContent('RPM / TPM')
    expect(cards[2]).toHaveTextContent('Avg Response')
    expect(cards[3]).toHaveTextContent('Total Tokens')
  })

  it('keeps summary cards fixed while details retain performance and every quota', async () => {
    const value = stats({ today_requests: 123, total_actual_cost: 0.03, today_actual_cost: 0.03, by_platform: [usage('grok', 0.03)] })
    const quotas = [quota({ platform: 'openai', daily_limit_usd: 10, daily_usage_usd: 2.5 })]
    const summary = await renderUser(<UserDashboardStats stats={value} balance={5} isSimple={false} platformQuotas={quotas} section="summary" workspace />)
    expect(screen.getByText('123')).toBeInTheDocument()
    expect(screen.getByText('$5.00')).toBeInTheDocument()
    expect(document.querySelector('details')).toBeNull()
    expect(platforms(summary.container)).toEqual([])
    summary.unmount()
    const details = await renderUser(<UserDashboardStats stats={value} balance={5} isSimple={false} platformQuotas={quotas} section="details" />)
    expect(screen.queryByText('Today Requests')).not.toBeInTheDocument()
    expect(document.querySelector('details')).toBeNull()
    expect(screen.getByTestId('dashboard-performance')).toBeInTheDocument()
    expect(details.container.querySelectorAll('[data-testid="performance-card"]')).toHaveLength(4)
    expect(platforms(details.container)).toEqual(['openai', 'grok'])
    expect(screen.getByText('$2.50 / $10.00')).toBeInTheDocument()
  })

  it('separates unified KPI cards and the performance panel from the platforms section', async () => {
    const value = stats({ today_requests: 123, total_actual_cost: 0.03, today_actual_cost: 0.03, by_platform: [usage('grok', 0.03)] })
    const quotas = [quota({ platform: 'openai', daily_limit_usd: 10, daily_usage_usd: 2.5 })]
    const overview = await renderUser(<UserDashboardStats stats={value} balance={5} isSimple={false} platformQuotas={quotas} section="overview" workspace />)
    const kpis = Array.from(overview.container.querySelectorAll('[data-testid="kpi-card"]'))
    expect(kpis).toHaveLength(4)
    expect(kpis.every(card => card.classList.contains('card') && card.classList.contains('kpi-card'))).toBe(true)
    expect(kpis.every(card => Array.from(card.classList).some(name => name.startsWith('tone-')))).toBe(true)
    expect(overview.container.querySelectorAll('[data-testid="performance-card"]')).toHaveLength(4)
    expect(screen.getByTestId('dashboard-performance').className).toContain('card')
    expect(screen.getByTestId('dashboard-performance').querySelector('.section-head')).toBeTruthy()
    expect(platforms(overview.container)).toEqual([])
    overview.unmount()
    const section = await renderUser(<UserDashboardStats stats={value} balance={5} isSimple={false} platformQuotas={quotas} section="platforms" />)
    expect(section.container.querySelectorAll('[data-testid="kpi-card"]')).toHaveLength(0)
    expect(screen.queryByTestId('dashboard-performance')).not.toBeInTheDocument()
    expect(platforms(section.container)).toEqual(['openai', 'grok'])
    const grid = section.container.querySelector('.dashboard-platform-grid')
    expect(grid).not.toBeNull()
    expect(grid?.querySelectorAll('[data-testid="platform-card"]')).toHaveLength(2)
  })

  it('omits platforms whose quota limits are all null even when usage exists elsewhere', async () => {
    const view = await renderUser(<UserDashboardStats stats={stats({ total_actual_cost: 0.03, today_actual_cost: 0.03, by_platform: [usage('grok', 0.03)] })} balance={0} isSimple={false} platformQuotas={[quota({ platform: 'anthropic' }), quota({ platform: 'openai' }), quota({ platform: 'gemini' }), quota({ platform: 'grok' })]} />)
    expect(platforms(view.container)).toEqual(['grok'])
    expect(screen.getByText('1 platforms')).toBeInTheDocument()
    expect(screen.queryByText('Quota Usage')).not.toBeInTheDocument()
  })

  it('includes configured quota-only platforms and preserves fixed platform order', async () => {
    const view = await renderUser(<UserDashboardStats stats={stats({ total_actual_cost: 0.03, today_actual_cost: 0.03, by_platform: [usage('grok', 0.03)] })} balance={0} isSimple={false} platformQuotas={[quota({ platform: 'openai', daily_limit_usd: 10, daily_usage_usd: 2.5 }), quota({ platform: 'anthropic' })]} />)
    expect(platforms(view.container)).toEqual(['openai', 'grok'])
    expect(screen.getByText('Quota Usage')).toBeInTheDocument()
    expect(screen.getByText('2 platforms')).toBeInTheDocument()
  })

  it('fuses usage and quota for the same platform into one card', async () => {
    const view = await renderUser(<UserDashboardStats stats={stats({ total_actual_cost: 1, today_actual_cost: 1, by_platform: [usage('openai', 1)] })} balance={0} isSimple={false} platformQuotas={[quota({ platform: 'openai', daily_limit_usd: 10, daily_usage_usd: 1 })]} />)
    expect(platforms(view.container)).toEqual(['openai'])
    expect(screen.getByText('Quota Usage')).toBeInTheDocument()
  })

  it('treats a zero limit as configured and renders its disabled state', async () => {
    const view = await renderUser(<UserDashboardStats stats={stats()} balance={0} isSimple={false} platformQuotas={[quota({ platform: 'gemini', weekly_limit_usd: 0 })]} />)
    expect(platforms(view.container)).toEqual(['gemini'])
    expect(screen.getByText('Disabled')).toBeInTheDocument()
    expect(screen.getByText('1 platforms')).toBeInTheDocument()
  })

  it('places unknown platforms after the fixed order and labels TypeSafe / Jev', async () => {
    const view = await renderUser(<UserDashboardStats stats={stats({ total_actual_cost: 0.5, today_actual_cost: 0, by_platform: [usage('kimi', 0.3), usage('typesafe', 0.2)] })} balance={0} isSimple={false} />)
    expect(platforms(view.container)).toEqual(['typesafe', 'kimi'])
    expect(screen.getByText('TypeSafe / Jev')).toBeInTheDocument()
  })

  it('adds an Other card for unallocated totals without counting it as a platform', async () => {
    const view = await renderUser(<UserDashboardStats stats={stats({ total_actual_cost: 1, today_actual_cost: 0, by_platform: [usage('anthropic', 0.4)] })} balance={0} isSimple={false} />)
    expect(platforms(view.container)).toEqual(['anthropic', '__other__'])
    expect(screen.getByText('Other')).toBeInTheDocument()
    expect(screen.getByText('1 platforms')).toBeInTheDocument()
  })

  it('renders no platform block without usage or configured limits', async () => {
    const view = await renderUser(<UserDashboardStats stats={stats()} balance={0} isSimple={false} platformQuotas={[quota({ platform: 'anthropic' }), quota({ platform: 'openai' })]} />)
    expect(screen.queryByText('Per-platform Breakdown')).not.toBeInTheDocument()
    expect(platforms(view.container)).toEqual([])
  })

  it('omits the platform block in simple mode', async () => {
    const view = await renderUser(<UserDashboardStats stats={stats({ by_platform: [usage('openai', 1)] })} balance={0} isSimple />)
    expect(screen.queryByText('Per-platform Breakdown')).not.toBeInTheDocument()
    expect(platforms(view.container)).toEqual([])
  })

  it('renders group balances in the overview section only', async () => {
    const groupBalances = [{
      group_id: 5,
      group_name: 'GPT-5.2 旗舰池',
      available_balance: 35.5,
      grants: [
        { available_balance: 10, expires_at: '2026-12-31T06:59:40Z' },
        { available_balance: 25.5, expires_at: null },
      ],
    }]
    const overview = await renderUser(<UserDashboardStats stats={stats()} balance={0} isSimple={false} section="overview" groupBalances={groupBalances} />)
    const block = screen.getByTestId('dashboard-group-balances')
    expect(block).toHaveTextContent('GPT-5.2 旗舰池')
    expect(block).toHaveTextContent('$35.50')
    expect(block).toHaveTextContent('$25.50')
    expect(block).toHaveTextContent('Expires:')
    expect(block).toHaveTextContent('Never expires')
    expect(block.querySelector('.group-balance-list')).toHaveClass('group-balance-list--framed')
    // Framed dashboard balances keep each group as its own small subcard inside the section card.
    expect(block.querySelectorAll('.group-balance-item.surface-subcard')).toHaveLength(1)
    overview.unmount()

    const section = await renderUser(<UserDashboardStats stats={stats()} balance={0} isSimple={false} section="platforms" groupBalances={groupBalances} />)
    expect(screen.queryByTestId('dashboard-group-balances')).not.toBeInTheDocument()
    section.unmount()
  })
})

function withinText(element: HTMLElement, text: string) {
  return element.textContent?.includes(text) ?? false
}
