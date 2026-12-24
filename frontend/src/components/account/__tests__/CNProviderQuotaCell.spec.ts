import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive, ref } from 'vue'
import CNProviderQuotaCell from '../CNProviderQuotaCell.vue'
import UsageProgressBar from '../UsageProgressBar.vue'
import type { Account } from '@/types'

const { queryQuota } = vi.hoisted(() => ({
  queryQuota: vi.fn()
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    cnProviders: { queryQuota }
  }
}))

// 保留 vue-i18n 真实导出：UsageProgressBar 依赖 @/utils/format → @/i18n，
// 其模块级 createI18n 需要真实 createI18n 存在。
vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({
      locale: ref('en-US'),
      t: (key: string, values?: Record<string, unknown>) => values ? `${key} ${Object.values(values).join(' ')}` : key
    })
  }
})

const account = {
  id: 7,
  platform: 'zhipu',
  type: 'apikey',
  credentials: { account_mode: 'coding' },
  extra: {
    zhipu_5h_used_percent: 0,
    zhipu_weekly_used_percent: 27,
    zhipu_5h_reset_at: '2026-08-18T12:30:00+08:00',
    zhipu_weekly_reset_at: '2026-08-22T00:00:00+08:00',
    zhipu_usage_updated_at: new Date().toISOString()
  }
} as Account

const stepAccount: Account = {
  ...account,
  id: 42,
  type: 'oauth',
  platform: 'stepfun',
  credentials: { account_mode: 'payg', oauth_provider: 'stepfun' },
  oauth_credential_owner: 'first',
  extra: {
    stepfun_usage_updated_at: new Date().toISOString(),
    stepfun_5h_unlimited: true,
    stepfun_weekly_used_percent: 28,
  },
}

describe('CNProviderQuotaCell', () => {
  beforeEach(() => {
    queryQuota.mockReset()
  })

  it.each(['manual', 'auto'] as const)('shows exact Step Plan API-key Credits without probing on mount in %s mode', async mode => {
    const wrapper = mount(CNProviderQuotaCell, { props: { account: {
      ...stepAccount,
      type: 'apikey',
      credentials: { base_url: 'https://api.stepfun.com/step_plan/v1', stepfun_usage_query: mode },
      extra: {
        stepfun_usage_updated_at: '2026-12-01T10:00:00Z',
        stepfun_usage_error: true,
        stepfun_plan_usage: { family: 'token', quota_state: 'known', name: 'Token Plus', credits: [
          { type: 'subscription', total: '9007199254740993', remaining: '983000000', remaining_percent: 67.5 },
        ] },
      },
    } } })
    await flushPromises()
    expect(queryQuota).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Token Plus')
    expect(wrapper.text()).toContain('9,007,199,254,740,993')
    expect(wrapper.text()).toContain('983,000,000')
    expect(wrapper.text()).toContain('32.5%')
    expect(wrapper.text()).toContain('admin.accounts.cnProviders.stepfun.refreshFailed')
    const button = wrapper.find('[data-test="cn-provider-quota-probe"]')
    expect(button.exists()).toBe(mode === 'manual')
    if (mode === 'manual') {
      queryQuota.mockResolvedValue({ success: false, error: 'HTTP 401' })
      await button.trigger('click')
      await flushPromises()
      expect(queryQuota).toHaveBeenCalledOnce()
      expect(wrapper.text()).toContain('HTTP 401')
      expect(wrapper.text()).toContain('983,000,000')
    }
  })

  it('renders StepFun Coding Plan windows and transitions to a persisted Token Plan', async () => {
    const wrapper = mount(CNProviderQuotaCell, { props: { account: stepAccount } })
    expect(wrapper.get('[data-test="cn-provider-quota-unlimited"]').text()).toContain('admin.accounts.cnProviders.unlimited')
    expect(wrapper.get('[data-test="cn-provider-quota-tier"]').text()).toContain('28%')
    await wrapper.setProps({ account: {
      ...stepAccount,
      extra: {
        stepfun_usage_updated_at: new Date().toISOString(),
        stepfun_plan_usage: {
          family: 'token', quota_state: 'known', unsupported_credits: true,
          credits: [
            { type: 'subscription', remaining_percent: 76, resets_at_ms: 1793000000000 },
            { type: 'topup', expires_at_ms: 1793600000000 },
          ],
        },
      },
    } })
    expect(wrapper.find('[data-test="cn-provider-quota-tier"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="cn-provider-quota-unlimited"]').exists()).toBe(false)
    const [subscription, topup] = wrapper.findAll('[data-test="stepfun-credit"]')
    expect(subscription.text()).toContain('76%')
    expect(subscription.text()).toContain('admin.accounts.cnProviders.stepfun.resetsAt')
    expect(subscription.getComponent(UsageProgressBar).props('remainingCapacity')).toBe(true)
    expect(topup.getComponent(UsageProgressBar).props('utilizationUnknown')).toBe(true)
    expect(topup.text()).toContain('admin.accounts.cnProviders.stepfun.expiresAt')
    expect(wrapper.text()).toContain('admin.accounts.cnProviders.stepfun.unsupportedCredits')
    expect(queryQuota).not.toHaveBeenCalled()
  })

  it.each([
    ['token', 'partial', 'creditsUnavailable'],
    ['token', 'known', 'noCredits'],
    ['none', 'known', 'noPlan'],
  ])('shows the StepFun %s %s availability after a manual query', async (family, quotaState, label) => {
    queryQuota.mockResolvedValue({ success: true, stepfun_plan: { family, quota_state: quotaState } })
    const wrapper = mount(CNProviderQuotaCell, { props: { account: stepAccount } })
    await wrapper.get('[data-test="cn-provider-quota-probe"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain(`admin.accounts.cnProviders.stepfun.${label}`)
    expect(wrapper.findAllComponents(UsageProgressBar)).toHaveLength(0)
  })

  it('drops a pending StepFun Credit result when the OAuth owner changes on the same row', async () => {
    let resolveProbe!: (value: unknown) => void
    queryQuota.mockReturnValue(new Promise(resolve => { resolveProbe = resolve }))
    const wrapper = mount(CNProviderQuotaCell, { props: { account: stepAccount } })
    await wrapper.get('[data-test="cn-provider-quota-probe"]').trigger('click')
    await wrapper.setProps({ account: { ...stepAccount, oauth_credential_owner: 'second', extra: {} } })
    resolveProbe({ success: true, stepfun_plan: {
      family: 'token', quota_state: 'known', credits: [{ type: 'topup', remaining_percent: 60 }],
    } })
    await flushPromises()
    expect(wrapper.find('[data-test="stepfun-credit"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('admin.accounts.cnProviders.stepfun.noSnapshot')
  })

  it('renders tier rows through the shared UsageProgressBar inside the account table cell', async () => {
    queryQuota.mockResolvedValue({
      success: true,
      tiers: [
        { window: '5h', used_percent: 0, reset_at: '2026-08-18T12:30:00+08:00' },
        { window: 'weekly', used_percent: 27, reset_at: '2026-08-22T00:00:00+08:00' }
      ]
    })
    const wrapper = mount(CNProviderQuotaCell, { props: { account } })

    const root = wrapper.get('[data-test="cn-provider-quota"]')
    expect(root.classes()).toContain('min-w-[220px]')

    // 新鲜快照：挂载即渲染条形图，不触发探测
    await flushPromises()
    expect(queryQuota).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('27%')

    // probe 按钮文案是动词 key（i18n mock 返回 key 本身），点击触发查询
    const probeButton = root.get('[data-test="cn-provider-quota-probe"]')
    expect(probeButton.text()).toBe('admin.accounts.cnProviders.probe')
    await probeButton.trigger('click')
    await flushPromises()
    expect(queryQuota).toHaveBeenCalledWith(account.id)

    // tier 行由 UsageProgressBar 渲染：数量、label/color/utilization/reset 逐行对齐
    expect(root.findAll('[data-test="cn-provider-quota-tier"]')).toHaveLength(2)
    const bars = root.findAllComponents(UsageProgressBar)
    expect(bars).toHaveLength(2)
    expect(bars[0].props('label')).toBe('admin.accounts.cnProviders.window5h')
    expect(bars[0].props('utilization')).toBe(0)
    expect(bars[0].props('color')).toBe('indigo')
    expect(bars[0].props('resetsAt')).toBe('2026-08-18T12:30:00+08:00')
    expect(bars[1].props('label')).toBe('admin.accounts.cnProviders.windowWeekly')
    expect(bars[1].props('utilization')).toBe(27)
    expect(bars[1].props('color')).toBe('emerald')
    expect(bars[1].props('resetsAt')).toBe('2026-08-22T00:00:00+08:00')
  })

  it('labels the refresh control with an explicit action verb, not a data caption', async () => {
    const wrapper = mount(CNProviderQuotaCell, { props: { account } })
    await flushPromises()

    // The snapshot is fresh (usage_updated_at = now): bars render without probing.
    expect(queryQuota).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('27%')

    // The control reads as an action ("query"), unlike the old noun label
    // ("5-hour window/weekly window") which looked like a passive caption.
    // The i18n mock returns the key itself.
    const probeButton = wrapper.get('[data-test="cn-provider-quota-probe"]')
    expect(probeButton.text()).toBe('admin.accounts.cnProviders.probe')

    await probeButton.trigger('click')
    await flushPromises()
    expect(queryQuota).toHaveBeenCalledWith(account.id)
  })

  it('renders replacement quota values and windows for the same account without probing', async () => {
    const wrapper = mount(CNProviderQuotaCell, { props: { account } })
    await wrapper.setProps({ account: {
      ...account,
      extra: {
        ...account.extra,
        zhipu_5h_used_percent: 52,
        zhipu_weekly_used_percent: null,
        zhipu_monthly_used_percent: 81,
        zhipu_monthly_reset_at: '2026-12-01T00:00:00Z'
      }
    } })
    const bars = wrapper.findAllComponents(UsageProgressBar)
    expect(bars.map(bar => bar.props('utilization'))).toEqual([52, 81])
    expect(bars[1].props('label')).toBe('admin.accounts.cnProviders.windowMonthly')
    expect(bars[1].props('resetsAt')).toBe('2026-12-01T00:00:00Z')
    expect(queryQuota).not.toHaveBeenCalled()
  })

  it('reacts to quota changes inside the existing extra object', async () => {
    const row = reactive({ ...account, extra: { ...account.extra } })
    const wrapper = mount(CNProviderQuotaCell, { props: { account: row } })
    row.extra.zhipu_5h_used_percent = 63
    await flushPromises()
    expect(wrapper.findAllComponents(UsageProgressBar)[0].props('utilization')).toBe(63)
    expect(queryQuota).not.toHaveBeenCalled()
  })

  it('removes bars when a refreshed snapshot clears all quota windows', async () => {
    const wrapper = mount(CNProviderQuotaCell, { props: { account } })
    await wrapper.setProps({ account: {
      ...account,
      extra: { ...account.extra, zhipu_5h_used_percent: null, zhipu_weekly_used_percent: null }
    } })
    expect(wrapper.findAllComponents(UsageProgressBar)).toHaveLength(0)
    expect(queryQuota).not.toHaveBeenCalled()
  })

  it('keeps a manual result through unrelated refreshes, then adopts a changed snapshot', async () => {
    queryQuota.mockResolvedValue({ success: true, tiers: [{ window: '5h', used_percent: 44 }] })
    const wrapper = mount(CNProviderQuotaCell, { props: { account } })
    await wrapper.get('[data-test="cn-provider-quota-probe"]').trigger('click')
    await flushPromises()
    await wrapper.setProps({ account: {
      ...account, extra: { ...account.extra, unrelated_field: true }
    } })
    expect(wrapper.findAllComponents(UsageProgressBar).map(bar => bar.props('utilization'))).toEqual([44])
    await wrapper.setProps({ account: {
      ...account, extra: { ...account.extra, zhipu_5h_used_percent: 66 }
    } })
    expect(wrapper.findAllComponents(UsageProgressBar).map(bar => bar.props('utilization'))).toEqual([66, 27])
    expect(queryQuota).toHaveBeenCalledTimes(1)
  })

  it('adopts a new snapshot version even if its quota values equal the old snapshot', async () => {
    queryQuota.mockResolvedValue({ success: true, tiers: [{ window: '5h', used_percent: 44 }] })
    const wrapper = mount(CNProviderQuotaCell, { props: { account } })
    await wrapper.get('[data-test="cn-provider-quota-probe"]').trigger('click')
    await flushPromises()
    await wrapper.setProps({ account: {
      ...account,
      extra: { ...account.extra, zhipu_usage_updated_at: new Date(Date.now() + 1000).toISOString() }
    } })
    expect(wrapper.findAllComponents(UsageProgressBar).map(bar => bar.props('utilization'))).toEqual([0, 27])
  })

  it('keeps the new account snapshot when the previous account probe finishes late', async () => {
    let resolveProbe!: (value: unknown) => void
    queryQuota.mockReturnValue(new Promise(resolve => { resolveProbe = resolve }))
    const wrapper = mount(CNProviderQuotaCell, { props: { account } })
    await wrapper.get('[data-test="cn-provider-quota-probe"]').trigger('click')
    await wrapper.setProps({ account: {
      ...account, id: 8, extra: { ...account.extra, zhipu_5h_used_percent: 91 }
    } })
    expect(wrapper.findAllComponents(UsageProgressBar)[0].props('utilization')).toBe(91)
    resolveProbe({ success: true, tiers: [{ window: '5h', used_percent: 44 }] })
    await flushPromises()
    expect(wrapper.findAllComponents(UsageProgressBar)[0].props('utilization')).toBe(91)
    expect(wrapper.get('[data-test="cn-provider-quota-probe"]').attributes('disabled')).toBeUndefined()
  })

  it('auto-probes a missing or stale snapshot once, debounces remounts per account, and ignores duplicate calls while loading', async () => {
    let resolveProbe!: (value: unknown) => void
    queryQuota.mockReturnValueOnce(new Promise(resolve => { resolveProbe = resolve }))
    const missing = { ...account, id: 5101, extra: {} } as Account
    const wrapper = mount(CNProviderQuotaCell, { props: { account: missing } })
    expect(queryQuota).toHaveBeenCalledTimes(1)
    expect(queryQuota).toHaveBeenCalledWith(5101)
    // A second invocation while the first is in flight must not query upstream twice.
    await (wrapper.vm as any).handleProbe()
    expect(queryQuota).toHaveBeenCalledTimes(1)
    resolveProbe({ success: true, tiers: [{ window: '5h', used_percent: 35 }] })
    await flushPromises()
    expect(wrapper.text()).toContain('35%')
    wrapper.unmount()

    // Same row re-mounted within the debounce window (pagination/filter refresh) skips the probe.
    const remount = mount(CNProviderQuotaCell, { props: { account: missing } })
    await flushPromises()
    expect(queryQuota).toHaveBeenCalledTimes(1)
    remount.unmount()

    // An invalid timestamp is also treated as stale, but a different account is not debounced.
    queryQuota.mockResolvedValueOnce({ success: true, tiers: [{ window: 'weekly', used_percent: 66 }] })
    const invalid = mount(CNProviderQuotaCell, { props: { account: {
      ...account,
      id: 5102,
      extra: { zhipu_usage_updated_at: 'not-a-date', zhipu_weekly_used_percent: 12 }
    } } })
    await flushPromises()
    expect(queryQuota).toHaveBeenCalledTimes(2)
    expect(queryQuota).toHaveBeenLastCalledWith(5102)
    expect(invalid.findAllComponents(UsageProgressBar)[0].props('utilization')).toBe(66)
    invalid.unmount()

    const stale = mount(CNProviderQuotaCell, { props: { account: {
      ...account,
      id: 5103,
      extra: { zhipu_usage_updated_at: '2020-01-01T00:00:00Z', zhipu_5h_used_percent: 12 }
    } } })
    await flushPromises()
    expect(queryQuota).toHaveBeenCalledTimes(3)
    expect(queryQuota).toHaveBeenLastCalledWith(5103)
    stale.unmount()
  })

  it.each([
    [{ reason: 'reason refused' }, 'reason refused'],
    [{ response: { data: { message: 'nested message' } } }, 'nested message'],
    [{ response: { data: { error: 'nested error' } } }, 'nested error'],
    [{}, 'common.error']
  ])('surfaces probe failure metadata %j', async (failure, expected) => {
    const wrapper = mount(CNProviderQuotaCell, { props: { account } })
    queryQuota.mockRejectedValueOnce(failure)
    await wrapper.get('[data-test="cn-provider-quota-probe"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain(expected)
    // Failed probes retain the snapshot bars.
    expect(wrapper.findAllComponents(UsageProgressBar)).toHaveLength(2)
    wrapper.unmount()
  })

  it('uses the generic error for an empty failed result and truncates long error messages', async () => {
    const wrapper = mount(CNProviderQuotaCell, { props: { account } })
    queryQuota.mockResolvedValueOnce({ success: false, error: '' })
    await wrapper.get('[data-test="cn-provider-quota-probe"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('common.error')
    expect(wrapper.text()).not.toContain('...')

    const longError = 'x'.repeat(90)
    const second = mount(CNProviderQuotaCell, { props: { account: { ...account, id: 5104 } } })
    queryQuota.mockRejectedValueOnce(new Error(longError))
    await second.get('[data-test="cn-provider-quota-probe"]').trigger('click')
    await flushPromises()
    expect(second.text()).toContain(`${'x'.repeat(80)}...`)
    expect(second.text()).not.toContain(longError)
    wrapper.unmount()
    second.unmount()
  })

  it('labels monthly windows per platform and renders StepFun plan expiry and credit amounts without a percentage', async () => {
    const kimi = mount(CNProviderQuotaCell, { props: { account: {
      ...account,
      id: 5105,
      platform: 'kimi',
      extra: {
        kimi_usage_updated_at: new Date().toISOString(),
        kimi_monthly_used_percent: 20,
        kimi_monthly_code_used_percent: 30
      }
    } } })
    const kimiLabels = kimi.findAllComponents(UsageProgressBar).map(bar => bar.props('label'))
    expect(kimiLabels).toEqual([
      'admin.accounts.cnProviders.windowMonthlyTotal',
      'admin.accounts.cnProviders.windowMonthlyCode'
    ])
    kimi.unmount()

    const stepfun = mount(CNProviderQuotaCell, { props: { account: {
      ...stepAccount,
      id: 5106,
      type: 'apikey',
      credentials: { base_url: 'https://api.stepfun.com/step_plan/v1', stepfun_usage_query: 'auto' },
      extra: {
        stepfun_usage_updated_at: new Date().toISOString(),
        stepfun_plan_usage: {
          family: 'token',
          quota_state: 'known',
          name: 'Token Plus',
          expires_at_ms: 1793600000000,
          credits: [{ type: 'topup', remaining: '1000', total: '2000' }]
        }
      }
    } } })
    expect(stepfun.text()).toContain('admin.accounts.cnProviders.stepfun.expiresAt')
    expect(stepfun.text()).toContain('admin.accounts.cnProviders.stepfun.creditAmounts')
    expect(stepfun.text()).not.toContain('admin.accounts.cnProviders.stepfun.usedPercent')
    stepfun.unmount()
  })
})
