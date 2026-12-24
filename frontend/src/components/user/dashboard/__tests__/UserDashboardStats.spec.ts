import { describe, it, expect, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'

// t() 回显 key；带参数时附上 JSON，便于断言计数
vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string, params?: Record<string, unknown>) =>
        params ? `${key}:${JSON.stringify(params)}` : key,
    }),
  }
})

import UserDashboardStats from '../UserDashboardStats.vue'
import type { UserDashboardStats as UserStatsType, PlatformDashboardStats } from '@/api/usage'
import type { PlatformQuotaItem } from '@/types'

function makeStats(over: Partial<UserStatsType> = {}): UserStatsType {
  return {
    total_api_keys: 1,
    active_api_keys: 1,
    total_requests: 0,
    total_input_tokens: 0,
    total_output_tokens: 0,
    total_cache_creation_tokens: 0,
    total_cache_read_tokens: 0,
    total_tokens: 0,
    total_cost: 0,
    total_actual_cost: 0,
    today_requests: 0,
    today_input_tokens: 0,
    today_output_tokens: 0,
    today_cache_creation_tokens: 0,
    today_cache_read_tokens: 0,
    today_tokens: 0,
    today_cost: 0,
    today_actual_cost: 0,
    average_duration_ms: 0,
    rpm: 0,
    tpm: 0,
    by_platform: [],
    ...over,
  }
}

function usage(platform: string, cost: number): PlatformDashboardStats {
  return {
    platform,
    total_requests: 1,
    total_tokens: 10,
    total_actual_cost: cost,
    today_requests: 1,
    today_tokens: 10,
    today_actual_cost: cost,
  }
}

function quota(over: Partial<PlatformQuotaItem> & { platform: string }): PlatformQuotaItem {
  return {
    daily_limit_usd: null,
    weekly_limit_usd: null,
    monthly_limit_usd: null,
    daily_usage_usd: 0,
    weekly_usage_usd: 0,
    monthly_usage_usd: 0,
    ...over,
  } as PlatformQuotaItem
}

function mountStats(stats: UserStatsType, platformQuotas: PlatformQuotaItem[] | null = null, isSimple = false) {
  return mount(UserDashboardStats, {
    props: { stats, balance: 0, isSimple, platformQuotas },
    global: { stubs: { Icon: true } },
  })
}

/** 渲染出的平台卡片，按 DOM 顺序返回 data-platform */
function cardPlatforms(w: VueWrapper): string[] {
  return w.findAll('[data-testid="platform-card"]').map((c) => c.attributes('data-platform') ?? '')
}

describe('UserDashboardStats 按平台拆分', () => {
  // Approved UI audit: performance is a normal, permanently visible card
  // containing the same four metrics, with no disclosure or extra title text.
  it('shows all four performance metrics without a collapse control', () => {
    const w = mountStats(makeStats({
      active_api_keys: 2, total_api_keys: 4, total_requests: 20,
      rpm: 12, tpm: 3000, average_duration_ms: 1250, total_tokens: 12000,
    }))
    const performance = w.get('[data-testid="dashboard-performance"]')
    expect(performance.get('h3').text()).toBe('dashboard.performance')
    expect(performance.find('summary').exists()).toBe(false)
    expect(performance.element.tagName).toBe('SECTION')
    const cards = performance.findAll('[data-testid="performance-card"]')
    expect(cards).toHaveLength(4)
    expect(cards.map(card => card.isVisible())).toEqual([true, true, true, true])
    expect(cards[0].text()).toContain('2 / 4')
    expect(cards[1].text()).toContain('RPM / TPM')
    expect(cards[2].text()).toContain('dashboard.avgResponse')
    expect(cards[3].text()).toContain('dashboard.totalTokens')
    w.unmount()
  })

  it('keeps summary cards fixed while retaining every quota in the details section', () => {
    const stats = makeStats({
      today_requests: 123,
      total_actual_cost: 0.03,
      today_actual_cost: 0.03,
      by_platform: [usage('grok', 0.03)],
    })
    const platformQuotas = [quota({ platform: 'openai', daily_limit_usd: 10, daily_usage_usd: 2.5 })]
    const summary = mount(UserDashboardStats, { props: { stats, balance: 5, isSimple: false, platformQuotas, section: 'summary', workspace: true } })
    const details = mount(UserDashboardStats, { props: { stats, balance: 5, isSimple: false, platformQuotas, section: 'details' } })

    expect(summary.text()).toContain('123')
    expect(summary.text()).toContain('$5.00')
    expect(summary.find('details').exists()).toBe(false)
    expect(cardPlatforms(summary)).toEqual([])
    expect(details.text()).not.toContain('inspection.todayRecords')
    expect(details.find('details').exists()).toBe(false)
    expect(details.get('[data-testid="dashboard-performance"] h3').text()).toBe('dashboard.performance')
    expect(details.findAll('[data-testid="performance-card"]')).toHaveLength(4)
    expect(cardPlatforms(details)).toEqual(['openai', 'grok'])
    expect(details.text()).toContain('2.50')
    expect(details.text()).toContain('10.00')
    summary.unmount()
    details.unmount()
  })

  it('renders unified overview subcards (KPI + performance) separately from platforms section', () => {
    const stats = makeStats({
      today_requests: 123,
      total_actual_cost: 0.03,
      today_actual_cost: 0.03,
      by_platform: [usage('grok', 0.03)],
    })
    const platformQuotas = [quota({ platform: 'openai', daily_limit_usd: 10, daily_usage_usd: 2.5 })]
    const overview = mount(UserDashboardStats, { props: { stats, balance: 5, isSimple: false, platformQuotas, section: 'overview', workspace: true } })
    const platforms = mount(UserDashboardStats, { props: { stats, balance: 5, isSimple: false, platformQuotas, section: 'platforms' } })

    const kpiCards = overview.findAll('[data-testid="kpi-card"]')
    expect(kpiCards).toHaveLength(4)
    expect(kpiCards.every(card => card.classes().includes('surface-subcard'))).toBe(true)
    expect(overview.findAll('[data-testid="performance-card"]')).toHaveLength(4)
    expect(overview.get('[data-testid="dashboard-performance"]').classes()).not.toContain('card')
    expect(cardPlatforms(overview)).toEqual([])

    expect(platforms.findAll('[data-testid="kpi-card"]')).toHaveLength(0)
    expect(platforms.find('[data-testid="dashboard-performance"]').exists()).toBe(false)
    expect(cardPlatforms(platforms)).toEqual(['openai', 'grok'])
    overview.unmount()
    platforms.unmount()
  })

  it('只有用量的平台才产生卡片；三档全空的限额记录不产生卡片', () => {
    const w = mountStats(
      makeStats({ total_actual_cost: 0.03, today_actual_cost: 0.03, by_platform: [usage('grok', 0.03)] }),
      [
        quota({ platform: 'anthropic' }),
        quota({ platform: 'openai' }),
        quota({ platform: 'gemini' }),
        quota({ platform: 'grok' }),
      ]
    )
    expect(cardPlatforms(w)).toEqual(['grok'])
    expect(w.text()).toContain('dashboard.platformCount:{"count":1}')
    expect(w.html()).not.toContain('dashboard.platformQuota.title')
  })

  it('配置了限额但没有用量的平台也产生卡片，并渲染配额区', () => {
    const w = mountStats(
      makeStats({ total_actual_cost: 0.03, today_actual_cost: 0.03, by_platform: [usage('grok', 0.03)] }),
      [quota({ platform: 'openai', daily_limit_usd: 10, daily_usage_usd: 2.5 }), quota({ platform: 'anthropic' })]
    )
    // 固定顺序：openai 排在 grok 前
    expect(cardPlatforms(w)).toEqual(['openai', 'grok'])
    expect(w.text()).toContain('dashboard.platformQuota.title')
    expect(w.text()).toContain('dashboard.platformCount:{"count":2}')
  })

  it('同一平台既有用量又有限额只产生一张卡片', () => {
    const w = mountStats(
      makeStats({ total_actual_cost: 1, today_actual_cost: 1, by_platform: [usage('openai', 1)] }),
      [quota({ platform: 'openai', daily_limit_usd: 10, daily_usage_usd: 1 })]
    )
    expect(cardPlatforms(w)).toEqual(['openai'])
    expect(w.text()).toContain('dashboard.platformQuota.title')
  })

  it('限额为 0 的平台视为已配置，渲染禁用态', () => {
    const w = mountStats(makeStats(), [quota({ platform: 'gemini', weekly_limit_usd: 0 })])
    expect(cardPlatforms(w)).toEqual(['gemini'])
    expect(w.text()).toContain('dashboard.platformQuota.disabled')
    expect(w.text()).toContain('dashboard.platformCount:{"count":1}')
  })

  it('固定顺序之外的平台也产生卡片，并排在固定顺序之后', () => {
    const w = mountStats(
      makeStats({ total_actual_cost: 0.5, today_actual_cost: 0, by_platform: [usage('kimi', 0.3), usage('anthropic', 0.2)] })
    )
    expect(cardPlatforms(w)).toEqual(['anthropic', 'kimi'])
    expect(w.text()).toContain('Kimi')
  })

  it('TypeSafe 使用 Jev 标签并位于未知平台之前', () => {
    const w = mountStats(
      makeStats({ total_actual_cost: 0.5, today_actual_cost: 0, by_platform: [usage('kimi', 0.3), usage('typesafe', 0.2)] })
    )
    expect(cardPlatforms(w)).toEqual(['typesafe', 'kimi'])
    expect(w.text()).toContain('TypeSafe / Jev')
  })

  it('总值大于各平台之和时追加"其他"卡片，且不计入平台计数', () => {
    const w = mountStats(
      makeStats({ total_actual_cost: 1.0, today_actual_cost: 0, by_platform: [usage('anthropic', 0.4)] })
    )
    expect(cardPlatforms(w)).toEqual(['anthropic', '__other__'])
    expect(w.text()).toContain('dashboard.platformOther')
    expect(w.text()).toContain('dashboard.platformCount:{"count":1}')
  })

  it('没有任何用量也没有配置限额时不渲染整块', () => {
    const w = mountStats(makeStats(), [quota({ platform: 'anthropic' }), quota({ platform: 'openai' })])
    expect(w.html()).not.toContain('dashboard.platformBreakdown')
    expect(cardPlatforms(w)).toEqual([])
  })

  it('简易模式不渲染整块', () => {
    const w = mountStats(makeStats({ by_platform: [usage('openai', 1)] }), null, true)
    expect(w.html()).not.toContain('dashboard.platformBreakdown')
  })

  it('renders group balances in the overview section only', () => {
    const groupBalances = [{
      group_id: 5,
      group_name: 'GPT-5.2 旗舰池',
      available_balance: 35.5,
      grants: [
        { available_balance: 10, expires_at: '2026-12-31T06:59:40Z' },
        { available_balance: 25.5, expires_at: null },
      ],
    }]
    const overview = mount(UserDashboardStats, {
      props: { stats: makeStats(), balance: 0, isSimple: false, section: 'overview', groupBalances },
      global: { stubs: { Icon: true } },
    })
    const block = overview.get('[data-testid="dashboard-group-balances"]')
    expect(block.text()).toContain('GPT-5.2 旗舰池')
    expect(block.text()).toContain('$35.50')
    expect(block.text()).toContain('$25.50')
    expect(block.text()).toContain('redeem.expiresAtLabel')
    expect(block.text()).toContain('redeem.permanentBalance')
    overview.unmount()

    const platforms = mount(UserDashboardStats, {
      props: { stats: makeStats(), balance: 0, isSimple: false, section: 'platforms', groupBalances },
      global: { stubs: { Icon: true } },
    })
    expect(platforms.find('[data-testid="dashboard-group-balances"]').exists()).toBe(false)
    platforms.unmount()
  })
})
