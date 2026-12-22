import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import type { Account } from '@/types'

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key,
  }),
}))
enableAutoUnmount(afterEach)

const { getUsage, queryQuota } = vi.hoisted(() => ({
  getUsage: vi.fn(),
  queryQuota: vi.fn(),
}))
vi.mock('@/api/admin', () => ({
  adminAPI: { accounts: { getUsage }, grok: { queryQuota } },
}))

import AccountUsageCell from '../AccountUsageCell.vue'

function makeAccount(overrides: Partial<Account>): Account {
  return {
    id: 1,
    name: 'account',
    platform: 'antigravity',
    type: 'oauth',
    proxy_id: null,
    concurrency: 1,
    priority: 1,
    status: 'active',
    error_message: null,
    last_used_at: null,
    expires_at: null,
    auto_pause_on_expired: true,
    created_at: '2026-03-15T00:00:00Z',
    updated_at: '2026-03-15T00:00:00Z',
    schedulable: true,
    rate_limited_at: null,
    rate_limit_reset_at: null,
    overload_until: null,
    temp_unschedulable_until: null,
    temp_unschedulable_reason: null,
    session_window_start: null,
    session_window_end: null,
    session_window_status: null,
    extra: {},
    credentials: {},
    ...overrides,
  } as Account
}

const ProgressStub = {
  name: 'UsageProgressBar',
  props: ['label', 'utilization', 'resetsAt', 'color', 'title', 'windowStats', 'estimatedTotalCost', 'showNowWhenIdle', 'utilizationUnknown'],
  template: '<div class="progress-stub">{{ label }}|{{ utilization }}|{{ resetsAt }}</div>',
}
const HelpTooltipStub = {
  name: 'HelpTooltip',
  props: ['content', 'widthClass'],
  template: '<div class="help-stub"><slot name="trigger" /><slot /><span>{{ content }}</span></div>',
}
const AccountQuotaInfoStub = { name: 'AccountQuotaInfo', template: '<div data-testid="account-quota-info" />' }
const GrokProbeStub = { name: 'GrokQuotaProbeCell', props: ['account', 'compact'], emits: ['probed'], template: '<div data-testid="grok-probe" />' }
const baseStubs = {
  UsageProgressBar: ProgressStub,
  HelpTooltip: HelpTooltipStub,
  AccountQuotaInfo: AccountQuotaInfoStub,
  GrokQuotaProbeCell: GrokProbeStub,
  ClaudeResetCreditsCell: { template: '<div><slot name="pre-actions" /></div>' },
  OpenAIQuotaResetCell: { template: '<div><slot name="pre-actions" /></div>' },
  CNProviderQuotaCell: true,
  CNProviderBalanceCell: true,
  OllamaCloudUsageCell: true,
  ZhipuStartPlanCell: true,
}

function mountCell(props: Record<string, unknown>) {
  return mount(AccountUsageCell, {
    props,
    global: { stubs: baseStubs },
  })
}

type View = Record<string, any>

describe('AccountUsageCell behavior coverage', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockReturnValue({
        matches: true, media: '',
        addEventListener: vi.fn(), removeEventListener: vi.fn(),
      }),
    })
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    })
    getUsage.mockResolvedValue({})
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('renders antigravity tier badges, ineligible warnings, quota groups, credits and error labels', async () => {
    getUsage.mockResolvedValueOnce({
      antigravity_quota_groups: [
        { key: 'gemini', name: 'Gemini', windows: [{ window: '5h', utilization: 12.4, resets_at: 'r1' }, { window: 'weekly', utilization: null }] },
        { key: 'gemini-argon-wtu', name: 'Argon', windows: [{ window: '5h', utilization: 5 }] },
        { key: '3p', name: 'Other', windows: [{ window: 'weekly', utilization: 20 }] },
      ],
      ai_credits: [{ amount: 1.4 }, { amount: 2.2 }],
    })
    const account = makeAccount({
      id: 101, platform: 'antigravity', type: 'oauth',
      extra: { load_code_assist: { paidTier: { id: 'g1-pro-tier' }, ineligibleTiers: [{ id: 'x' }] } },
    })
    const wrapper = mountCell({ account })
    await flushPromises()
    const vm = wrapper.vm as View
    expect(wrapper.text()).toContain('admin.accounts.tier.pro')
    expect(wrapper.text()).toContain('admin.accounts.ineligibleWarning')
    expect(vm.antigravityTierClass).toContain('blue')
    const bars = wrapper.findAllComponents(ProgressStub)
    expect(bars).toHaveLength(4)
    expect(bars.map((bar) => bar.props())).toEqual([
      expect.objectContaining({ label: 'admin.accounts.usageWindow.antigravityGemini5h', utilization: 12, resetsAt: 'r1', color: 'emerald' }),
      expect.objectContaining({ label: 'admin.accounts.usageWindow.antigravityGeminiWeekly', utilization: 0, resetsAt: null, color: 'indigo' }),
      expect.objectContaining({ label: 'admin.accounts.usageWindow.antigravityArgon5h', utilization: 5, color: 'indigo' }),
      expect.objectContaining({ label: 'admin.accounts.usageWindow.antigravityOtherWeekly', utilization: 20, color: 'purple' }),
    ])
    expect(wrapper.text()).toContain('admin.accounts.aiCreditsBalance')
    expect(wrapper.text()).toContain('4')

    await wrapper.setProps({ account: makeAccount({ id: 101, extra: { load_code_assist: { paidTier: { id: 'g1-ultra-tier' }, ineligibleTiers: [] } } }) })
    expect((wrapper.vm as View).antigravityTierLabel).toBe('admin.accounts.tier.ultra')
    expect((wrapper.vm as View).antigravityTierClass).toContain('purple')
    expect((wrapper.vm as View).hasIneligibleTiers).toBe(false)
    await wrapper.setProps({ account: makeAccount({ id: 101, extra: { load_code_assist: { currentTier: { id: 'free-tier' }, ineligibleTiers: 'bad' } } }) })
    expect((wrapper.vm as View).antigravityTierLabel).toBe('admin.accounts.tier.free')
    expect((wrapper.vm as View).antigravityTierClass).toContain('surface-inset')
    expect((wrapper.vm as View).hasIneligibleTiers).toBe(false)
    await wrapper.setProps({ account: makeAccount({ id: 101, extra: {} }) })
    expect((wrapper.vm as View).antigravityTierLabel).toBeNull()
    expect((wrapper.vm as View).hasIneligibleTiers).toBe(false)
    await wrapper.setProps({ account: makeAccount({ id: 101, extra: undefined as never }) })
    expect((wrapper.vm as View).antigravityTierLabel).toBeNull()

    vm.usageInfo = {
      antigravity_quota: {
        'gemini-3-pro-low': { utilization: 5, reset_time: '2026-12-20' },
        'gemini-3-pro-high': { utilization: 9, reset_time: '2026-12-19' },
        'gemini-3-flash': { utilization: 0, reset_time: null },
      },
      ai_credits: [{ amount: 0 }],
    }
    expect(vm.antigravity3ProUsageFromAPI).toEqual({ utilization: 9, resetTime: '2026-12-19' })
    expect(vm.antigravity3FlashUsageFromAPI).toEqual({ utilization: 0, resetTime: null })
    expect(vm.antigravity3ImageUsageFromAPI).toBeNull()
    expect(vm.antigravityClaudeUsageFromAPI).toBeNull()
    expect(vm.aiCreditsDisplay).toBeNull()
    expect(vm.getAntigravityUsageFromAPI(['missing'])).toBeNull()
    vm.usageInfo = { antigravity_quota_groups: [] }
    expect(vm.antigravityQuotaGroupBars).toEqual([])
    vm.usageInfo = { ai_credits: [{ amount: 0 }, { amount: -1 }] }
    expect(vm.aiCreditsDisplay).toBeNull()

    getUsage.mockResolvedValueOnce({ error: 'quota failed', error_code: 'rate_limited' })
    const errored = mountCell({ account: makeAccount({ id: 102 }) })
    await flushPromises()
    expect(errored.text()).toContain('admin.accounts.rateLimited')
    const errorVm = errored.vm as View
    for (const [code, key] of [
      ['access_token_expired', 'admin.accounts.accessTokenExpired'],
      ['unauthenticated', 'admin.accounts.usageAuthenticationFailed'],
      ['other', 'admin.accounts.usageError'],
    ] as const) {
      errorVm.usageInfo = { ...errorVm.usageInfo, error_code: code }
      await nextTick()
      expect(errored.text()).toContain(key)
    }
  })

  it('shows forbidden validation links with timed copy feedback and label variants', async () => {
    getUsage.mockResolvedValueOnce({
      is_forbidden: true, forbidden_type: 'validation', validation_url: 'https://verify.example/url',
    })
    const wrapper = mountCell({ account: makeAccount({ id: 103 }) })
    await flushPromises()
    vi.useFakeTimers()
    const settle = async () => { await Promise.resolve(); await Promise.resolve(); await nextTick() }
    await settle()
    expect(wrapper.text()).toContain('admin.accounts.forbiddenValidation')
    const link = wrapper.get('a')
    expect(link.attributes('href')).toBe('https://verify.example/url')
    expect(wrapper.text()).toContain('admin.accounts.copyLink')
    const vm = wrapper.vm as View
    vm.usageInfo = { ...vm.usageInfo, validation_url: '' }
    await nextTick()
    await vm.copyValidationURL()
    expect(navigator.clipboard.writeText).not.toHaveBeenCalled()
    vm.usageInfo = { ...vm.usageInfo, validation_url: 'https://verify.example/url', forbidden_type: 'violation' }
    await nextTick()
    expect(wrapper.text()).toContain('admin.accounts.forbiddenViolation')
    const copyNow = wrapper.findAll('button').find((button) => button.attributes('title') === 'admin.accounts.copyLink')!
    await copyNow.trigger('click')
    await settle()
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('https://verify.example/url')
    expect(wrapper.text()).toContain('admin.accounts.linkCopied')
    vi.advanceTimersByTime(2000)
    await settle()
    expect(wrapper.text()).toContain('admin.accounts.copyLink')

    vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(new Error('denied'))
    await copyNow.trigger('click')
    await settle()
    expect(wrapper.text()).toContain('admin.accounts.copyLink')

    vm.usageInfo = { is_forbidden: true, forbidden_type: 'other' }
    await nextTick()
    expect(wrapper.text()).toContain('admin.accounts.forbidden')
    expect(wrapper.find('a').exists()).toBe(false)
  })

  it('derives Gemini channel labels, levels, tier classes, quota policies and usage bars', async () => {
    const wrapper = mountCell({ account: makeAccount({ id: 201, platform: 'gemini', type: 'oauth', credentials: {}, extra: {} }) })
    await flushPromises()
    const vm = wrapper.vm as View
    const setAccount = async (overrides: Partial<Account>) => {
      await wrapper.setProps({ account: makeAccount({ id: 201, platform: 'gemini', type: 'oauth', credentials: {}, extra: {}, ...overrides }) })
      await nextTick()
      return wrapper.vm as View
    }

    const cases: Array<[Partial<Account>, string | null, string, string | null, string]> = [
      [{ credentials: { oauth_type: 'google_one', tier_id: 'google_one_free' } }, 'free', 'google one free', 'surface-inset', 'admin.accounts.gemini.quotaPolicy.rows.googleOne.limitsFree'],
      [{ credentials: { oauth_type: 'google_one', tier_id: 'google_ai_pro' } }, 'pro', 'google one pro', 'blue', 'admin.accounts.gemini.quotaPolicy.rows.googleOne.limitsPro'],
      [{ credentials: { oauth_type: 'google_one', tier_id: 'google_ai_ultra' } }, 'ultra', 'google one ultra', 'purple', 'admin.accounts.gemini.quotaPolicy.rows.googleOne.limitsUltra'],
      [{ credentials: { oauth_type: 'google_one', tier_id: 'AI_PREMIUM' } }, 'pro', 'google one pro', 'blue', 'admin.accounts.gemini.quotaPolicy.rows.googleOne.limitsPro'],
      [{ credentials: { oauth_type: 'google_one', tier_id: 'GOOGLE_ONE_STANDARD' } }, 'pro', 'google one pro', 'blue', 'admin.accounts.gemini.quotaPolicy.rows.googleOne.limitsPro'],
      [{ credentials: { oauth_type: 'google_one', tier_id: 'GOOGLE_ONE_UNLIMITED' } }, 'ultra', 'google one ultra', 'purple', 'admin.accounts.gemini.quotaPolicy.rows.googleOne.limitsUltra'],
      [{ credentials: { oauth_type: 'google_one', tier_id: 'FREE' } }, 'free', 'google one free', 'surface-inset', 'admin.accounts.gemini.quotaPolicy.rows.googleOne.limitsFree'],
      [{ credentials: { oauth_type: 'google_one', tier_id: 'GOOGLE_ONE_BASIC' } }, 'free', 'google one free', 'surface-inset', 'admin.accounts.gemini.quotaPolicy.rows.googleOne.limitsFree'],
      [{ credentials: { oauth_type: 'google_one', tier_id: 'GOOGLE_ONE_UNKNOWN' } }, 'free', 'google one free', 'surface-inset', 'admin.accounts.gemini.quotaPolicy.rows.googleOne.limitsFree'],
      [{ credentials: { oauth_type: 'google_one', tier_id: '' } }, 'free', 'google one free', 'surface-inset', 'admin.accounts.gemini.quotaPolicy.rows.googleOne.limitsFree'],
      [{ credentials: { oauth_type: 'google_one', tier_id: 'mystery' } }, null, 'google one', 'surface-inset', 'admin.accounts.gemini.quotaPolicy.rows.googleOne.limitsFree'],
      [{ credentials: { oauth_type: 'code_assist', tier_id: 'gcp_enterprise' } }, 'enterprise', 'gcp enterprise', 'purple', 'admin.accounts.gemini.quotaPolicy.rows.gcp.limitsEnterprise'],
      [{ credentials: { oauth_type: 'code_assist', tier_id: 'gcp_standard' } }, 'standard', 'gcp standard', 'blue', 'admin.accounts.gemini.quotaPolicy.rows.gcp.limitsStandard'],
      [{ credentials: { oauth_type: 'code_assist', tier_id: 'SOMETHING_ULTRA' } }, 'enterprise', 'gcp enterprise', 'purple', 'admin.accounts.gemini.quotaPolicy.rows.gcp.limitsEnterprise'],
      [{ credentials: { oauth_type: 'code_assist', tier_id: 'unknown' } }, 'standard', 'gcp standard', 'blue', 'admin.accounts.gemini.quotaPolicy.rows.gcp.limitsStandard'],
      [{ credentials: { project_id: 'proj', tier_id: 'gcp_standard' } }, 'standard', 'gcp standard', 'blue', 'admin.accounts.gemini.quotaPolicy.rows.gcp.limitsStandard'],
      [{ credentials: { oauth_type: 'ai_studio', tier_id: 'aistudio_paid' } }, 'paid', 'client paid', 'blue', 'admin.accounts.gemini.quotaPolicy.rows.aiStudio.limitsPaid'],
      [{ credentials: { oauth_type: 'ai_studio', tier_id: 'aistudio_free' } }, 'free', 'client free', 'blue', 'admin.accounts.gemini.quotaPolicy.rows.aiStudio.limitsFree'],
      [{ credentials: { oauth_type: 'ai_studio', tier_id: 'GOOGLE PAYG' } }, 'paid', 'client paid', 'blue', 'admin.accounts.gemini.quotaPolicy.rows.aiStudio.limitsPaid'],
      [{ credentials: { oauth_type: 'ai_studio', tier_id: 'FREE TIER' } }, 'free', 'client free', 'blue', 'admin.accounts.gemini.quotaPolicy.rows.aiStudio.limitsFree'],
      [{ credentials: { oauth_type: 'ai_studio', tier_id: 'mystery' } }, null, 'client', 'blue', 'admin.accounts.gemini.quotaPolicy.rows.aiStudio.limitsFree'],
      [{ type: 'apikey', credentials: { tier_id: '' } }, 'free', 'ai studio free', 'blue', 'admin.accounts.gemini.quotaPolicy.rows.aiStudio.limitsFree'],
      [{ type: 'service_account', credentials: { oauth_type: 'code_assist', tier_id: 'gcp_enterprise' } }, null, 'vertex', 'blue', 'admin.accounts.gemini.quotaPolicy.rows.gcp.limitsEnterprise'],
    ]
    let current = vm
    for (const [accountOverrides, level, label, klass, limitsKey] of cases) {
      current = await setAccount(accountOverrides)
      expect(current.geminiUserLevel).toBe(level)
      expect(current.geminiAuthTypeLabel).toBe(label)
      expect(current.geminiTierClass).toContain(klass)
      expect(current.geminiQuotaPolicyLimits).toBe(limitsKey)
    }
    current = await setAccount({ type: 'service_account', credentials: { oauth_type: 'code_assist', tier_id: 'gcp_enterprise' } })
    expect(current.showGeminiQuotaPolicy).toBe(false)

    current = await setAccount({ type: 'apikey', credentials: { base_url: 'https://custom.example' } })
    expect(wrapper.find('[data-testid="account-quota-info"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('-')
    current = await setAccount({ type: 'apikey', credentials: { base_url: '' } })
    expect(wrapper.find('[data-testid="account-quota-info"]').exists()).toBe(false)
    expect(current.geminiAuthTypeLabel).toBe('ai studio free')

    await setAccount({ credentials: { oauth_type: 'google_one', tier_id: 'google_ai_ultra' } })
    vm.usageInfo = { gemini_shared_daily: { utilization: 12, resets_at: 'r', window_stats: null } }
    expect(vm.geminiUsesSharedDaily).toBe(true)
    expect(vm.geminiUsageBars).toEqual([expect.objectContaining({ key: 'shared_daily', utilization: 12, color: 'indigo' })])
    await setAccount({ credentials: { oauth_type: 'ai_studio', tier_id: 'aistudio_free' } })
    vm.usageInfo = {
      gemini_pro_daily: { utilization: 5, resets_at: 'p', window_stats: null },
      gemini_flash_daily: { utilization: 6, resets_at: 'f', window_stats: null },
    }
    expect(vm.geminiUsageBars).toEqual([
      expect.objectContaining({ key: 'pro_daily', utilization: 5, color: 'indigo' }),
      expect.objectContaining({ key: 'flash_daily', utilization: 6, color: 'emerald' }),
    ])
    vm.usageInfo = null
    expect(vm.geminiUsageBars).toEqual([])
    const otherPlatform = await setAccount({ platform: 'openai', type: 'oauth', credentials: {} })
    expect(otherPlatform.geminiChannelShort).toBeNull()
    expect(otherPlatform.geminiUserLevel).toBeNull()
    expect(otherPlatform.geminiTierClass).toBe('')
    expect(otherPlatform.geminiAuthTypeLabel).toBeNull()
    expect(otherPlatform.geminiQuotaPolicyChannel).toBe('admin.accounts.gemini.quotaPolicy.rows.aiStudio.channel')
    expect(otherPlatform.geminiQuotaPolicyDocsUrl).toBe('https://ai.google.dev/pricing')
    expect(otherPlatform.geminiUsageBars).toEqual([])
    expect(otherPlatform.geminiUsesSharedDaily).toBe(false)
  })

  it('derives Grok billing bars, labels, headers and renders free unknown and error states', async () => {
    const account = makeAccount({ id: 301, platform: 'grok', type: 'oauth', extra: {} })
    const wrapper = mountCell({ account })
    await flushPromises()
    const vm = wrapper.vm as View

    expect(vm.formatGrokMoney(null)).toBe('0')
    expect(vm.formatGrokMoney(Number.NaN)).toBe('0')
    expect(vm.formatGrokMoney(5)).toBe('5.00')
    expect(vm.formatGrokMoney(50)).toBe('50.0')
    expect(vm.formatGrokMoney(500)).toBe('500')
    expect(vm.formatGrokMoney(1500)).toBe('1.5K')
    expect(vm.grokPlanLabelIsFree('free plan')).toBe(true)
    expect(vm.grokPlanLabelIsFree('basic')).toBe(true)
    expect(vm.grokPlanLabelIsPaid('pro')).toBe(true)
    expect(vm.grokPlanLabelIsPaid('')).toBe(false)
    expect(vm.grokPlanLabelIsPaid('unknown tier')).toBe(false)
    expect(vm.grokPlanLabelIsPaid('free')).toBe(false)
    expect(vm.grokRetryAfterLabel).toBeNull()
    vm.usageInfo = { grok_retry_after_seconds: 0 }
    expect(vm.grokRetryAfterLabel).toBeNull()
    vm.usageInfo = { grok_retry_after_seconds: 30 }
    expect(vm.grokRetryAfterLabel).toBe('30s')
    vm.usageInfo = { grok_retry_after_seconds: 61 }
    expect(vm.grokRetryAfterLabel).toBe('2m')

    vm.usageInfo = {
      subscription_tier: 'free',
      grok_local_usage_24h: { tokens: 75 },
      grok_free_token_limit: 0,
      grok_request_quota: { limit: 10, remaining: 15, reset_at: '2026-12-19T00:00:00Z' },
      grok_token_quota: { limit: 20, remaining: -5, reset_unix: 1700000000 },
    }
    expect(vm.grokIsFree).toBe(true)
    expect(vm.grokFreeTokenBar).toBeNull()
    expect(vm.grokQuotaUnknown).toBe(true)
    expect(vm.grokHeaderQuotaBars).toEqual([])
    vm.usageInfo = { subscription_tier: 'free', grok_local_usage_24h: { tokens: 75 }, grok_free_token_limit: 100 }
    expect(vm.grokFreeTokenBar).toEqual({ utilization: 75, limit: 100 })

    vm.usageInfo = {
      subscription_tier: 'pro',
      grok_billing: { period_type: 'monthly', usage_percent: 42, used_percent: 42, used_cents: 2500, monthly_limit_cents: 10000, monthly_limit: 0, prepaid_balance: 0, billing_period_end: 'bp', period_end: 'pe' },
    }
    expect(vm.grokIsFree).toBe(false)
    expect(vm.grokWeeklyBillingBar).toBeNull()
    expect(vm.grokMonthlyBillingBar).toMatchObject({ utilization: 42, resetsAt: 'bp' })
    expect(vm.grokPrepaidMoneyLine).toBeNull()
    expect(vm.grokQuotaUnknown).toBe(false)
    vm.usageInfo = {
      grok_billing: { period_type: 'weekly', usage_percent: 150, period_end: 'wend', monthly_limit_cents: null, used_percent: null, prepaid_balance: 1200, monthly_limit: 2000, monthly_used: 500 },
    }
    expect(vm.grokWeeklyBillingBar).toMatchObject({ utilization: 100, resetsAt: 'wend' })
    expect(vm.grokMonthlyBillingBar).toBeNull()
    expect(vm.grokPrepaidMoneyLine).toEqual({ showPrepaid: true, showUsedLimit: true, prepaid: '1.2K', used: '500', limit: '2.0K' })
    vm.usageInfo = { grok_billing: { period_type: 'monthly', used_percent: null, monthly_limit_cents: 1000, used_cents: 500, monthly_used: 5, prepaid_balance: null } }
    expect(vm.grokMonthlyBillingBar).toMatchObject({ utilization: 50, resetsAt: null })
    expect(vm.grokPrepaidMoneyLine).toEqual({ showPrepaid: false, showUsedLimit: true, prepaid: null, used: '5.00', limit: '10.0' })
    vm.usageInfo = { grok_billing: { plan: 'grok-free', period_type: 'none' } }
    expect(vm.grokIsFree).toBe(true)
    vm.usageInfo = { grok_billing: {}, grok_entitlement_status: 'basic' }
    expect(vm.grokIsFree).toBe(true)
    vm.usageInfo = { grok_billing: {} }
    expect(vm.grokIsFree).toBe(true)
    vm.usageInfo = { grok_billing: { usage_percent: 10 }, subscription_tier: 'free' }
    expect(vm.grokIsFree).toBe(true)
    vm.usageInfo = { grok_billing: null, subscription_tier: 'premium' }
    expect(vm.grokIsFree).toBe(false)
    vm.usageInfo = { grok_billing: null, grok_request_quota: { limit: 10, remaining: 15, reset_at: '2026-12-19T00:00:00Z' }, grok_token_quota: { limit: 20, remaining: -5, reset_unix: 0 } }
    expect(vm.grokQuotaUnknown).toBe(false)
    expect(vm.grokHeaderQuotaBars).toEqual([
      expect.objectContaining({ key: 'requests', limit: 10, remaining: 10, utilization: 100, resetsAt: '2026-12-19T00:00:00.000Z' }),
      expect.objectContaining({ key: 'tokens', limit: 20, remaining: 0, utilization: 0, resetsAt: '1970-01-01T00:00:00.000Z' }),
    ])

    getUsage.mockResolvedValueOnce({ grok_billing: { plan: 'free' }, grok_quota_snapshot_state: 'no_headers', error: 'quota failed', error_code: 'rate_limited', grok_retry_after_seconds: 30 })
    const errored = mountCell({ account: makeAccount({ id: 302, platform: 'grok', type: 'oauth' }) })
    await flushPromises()
    const text = errored.text()
    expect(text).toContain('admin.accounts.usageWindow.grokNoHeaders')
    expect(text).toContain('admin.accounts.rateLimited')
    expect(text).toContain('admin.accounts.usageWindow.grokRetryAfter')
    expect(text).toContain('30s')
    vm.usageInfo = null
  })

  it('renders key quota bars with missing extra, placeholder state and today stats formatters', async () => {
    const wrapper = mountCell({
      account: makeAccount({
        id: 401, platform: 'openai', type: 'apikey', extra: undefined as never,
        quota_daily_limit: 10, quota_daily_used: undefined as never,
        quota_weekly_limit: 20, quota_weekly_used: undefined as never,
        quota_limit: 100, quota_used: undefined as never,
      }),
    })
    await flushPromises()
    const bars = wrapper.findAllComponents(ProgressStub)
    expect(bars).toHaveLength(3)
    expect(bars.map((bar) => bar.props())).toEqual([
      expect.objectContaining({ label: '1d', utilization: 0, resetsAt: null }),
      expect.objectContaining({ label: '7d', utilization: 0, resetsAt: null }),
      expect.objectContaining({ label: 'total', utilization: 0, resetsAt: null }),
    ])
    const vm = wrapper.vm as View
    expect(vm.formatKeyRequests).toBe('')
    expect(vm.formatKeyTokens).toBe('')
    expect(vm.formatKeyCost).toBe('0.00')
    expect(vm.formatKeyUserCost).toBe('0.00')
    await wrapper.setProps({ todayStats: { requests: 1234, tokens: 2_000_000, cost: 1.236, user_cost: null } })
    expect(vm.formatKeyRequests).toBe('1.2K')
    expect(vm.formatKeyTokens).toBe('2.0M')
    expect(vm.formatKeyCost).toBe('1.24')
    expect(vm.formatKeyUserCost).toBe('0.00')
    await wrapper.setProps({ todayStats: { requests: 1, tokens: 1, cost: 0, user_cost: 2.5 } })
    expect(vm.formatKeyUserCost).toBe('2.50')
    expect(wrapper.text()).toContain('A $0.00')
    expect(wrapper.text()).toContain('U $2.50')

    const empty = mountCell({ account: makeAccount({ id: 402, platform: 'openai', type: 'apikey', extra: {} }) })
    await flushPromises()
    expect(empty.text()).toContain('-')
    await empty.setProps({ todayStatsLoading: true })
    expect(empty.findAll('.animate-pulse').length).toBeGreaterThan(0)
  })

  it('registers legacy media listeners, lazy-loads mobile usage through the observer and falls back without IntersectionObserver', async () => {
    const addListener = vi.fn()
    const removeListener = vi.fn()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockReturnValue({ matches: true, addListener, removeListener }),
    })
    getUsage.mockResolvedValueOnce({ five_hour: { utilization: 10 } })
    const desktop = mountCell({ account: makeAccount({ id: 501, platform: 'openai', type: 'oauth' }) })
    await flushPromises()
    expect(addListener).toHaveBeenCalledTimes(1)
    expect(getUsage).toHaveBeenCalledWith(501)
    desktop.unmount()
    expect(removeListener).toHaveBeenCalledWith(expect.any(Function))

    let mediaListener: ((event: MediaQueryListEvent) => void) | null = null
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockReturnValue({
        matches: false,
        addEventListener: (_event: string, listener: (event: MediaQueryListEvent) => void) => { mediaListener = listener },
        removeEventListener: vi.fn(),
      }),
    })
    let observerCallback: IntersectionObserverCallback | null = null
    const observe = vi.fn()
    const disconnect = vi.fn()
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: IntersectionObserverCallback) { observerCallback = callback }
      observe = observe
      disconnect = disconnect
      unobserve = vi.fn()
    })
    getUsage.mockClear()
    getUsage.mockResolvedValueOnce({ five_hour: { utilization: 20 } })
    mountCell({ account: makeAccount({ id: 502, platform: 'anthropic', type: 'oauth' }) })
    await flushPromises()
    expect(getUsage).not.toHaveBeenCalled()
    expect(observe).toHaveBeenCalled()
    await observerCallback!([{ isIntersecting: false } as IntersectionObserverEntry], {} as IntersectionObserver)
    expect(getUsage).not.toHaveBeenCalled()
    await observerCallback!([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver)
    await flushPromises()
    expect(getUsage).toHaveBeenCalledWith(502, 'passive', false)
    expect(disconnect).toHaveBeenCalled()

    getUsage.mockClear()
    getUsage.mockResolvedValueOnce({ five_hour: { utilization: 30 } })
    mountCell({ account: makeAccount({ id: 503, platform: 'anthropic', type: 'oauth' }) })
    await flushPromises()
    expect(getUsage).not.toHaveBeenCalled()
    mediaListener!({ matches: true } as MediaQueryListEvent)
    await flushPromises()
    expect(getUsage).toHaveBeenCalledWith(503, 'passive', false)

    vi.stubGlobal('IntersectionObserver', undefined)
    getUsage.mockClear()
    getUsage.mockResolvedValueOnce({ five_hour: { utilization: 40 } })
    mountCell({ account: makeAccount({ id: 504, platform: 'anthropic', type: 'oauth' }) })
    await flushPromises()
    expect(getUsage).toHaveBeenCalledWith(504, 'passive', false)
  })

  it('syncs batch-managed usage across prop transitions and refetches on manual refresh', async () => {
    expectConsoleDiagnostic('error', 'Failed to load usage:')
    const requestBatchedUsage = vi.fn()
    const account = makeAccount({ id: 601, platform: 'openai', type: 'oauth' })
    const wrapper = mountCell({
      account,
      requestBatchedUsage,
      batchedUsage: { five_hour: { utilization: 55 } },
    })
    await flushPromises()
    expect(requestBatchedUsage).toHaveBeenCalledWith(account, undefined)
    expect(getUsage).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('55')
    expect(wrapper.emitted('usage-loaded')).toEqual([[{ five_hour: { utilization: 55 } }]])

    await wrapper.setProps({ batchedUsage: { five_hour: { utilization: 66 } }, batchedUsageError: 'batch error', batchedUsageLoading: true })
    await nextTick()
    expect(wrapper.text()).toContain('66')

    requestBatchedUsage.mockClear()
    await wrapper.setProps({
      account: { ...account, updated_at: '2026-12-19T00:00:00Z' },
    })
    await flushPromises()
    expect(requestBatchedUsage).toHaveBeenCalledWith(expect.objectContaining({ id: 601 }), { force: true })

    await wrapper.setProps({ requestBatchedUsage: null, batchedUsageError: null, batchedUsageLoading: false })
    await nextTick()
    getUsage.mockRejectedValueOnce(new Error('refresh failed'))
    await wrapper.setProps({ manualRefreshToken: 1 })
    await flushPromises()
    expect(getUsage).toHaveBeenCalledWith(601)
    expect((wrapper.vm as View).error).toBe('common.error')

    getUsage.mockClear()
    await wrapper.setProps({ manualRefreshToken: 1 })
    expect(getUsage).not.toHaveBeenCalled()
    await wrapper.setProps({ requestBatchedUsage })
    await flushPromises()
    expect(requestBatchedUsage).toHaveBeenCalledTimes(2)
  })
})
