import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { SubscriptionPlanCard } from '../SubscriptionPlanCard'
import { useAppStore } from '@/stores/app'
import { offer, pricing, rateQuote } from '@/components/channels/__tests__/catalogFixtures'
import type { SubscriptionPlan } from '@/types/payment'

const { translate, translateI18n } = vi.hoisted(() => {
  const translate = (key: string, params?: Record<string, unknown>) => {
    const values: Record<string, unknown> = params ?? {}
    if (key === 'billingRates.factorBreakdown') return `Base ${values.base} × platform ${values.platform} × model ${values.model} × peak ${values.peak}`
    if (key === 'billingRates.legacyFactorBreakdown') return `Historical base ${values.base} × policy ${values.policy} × peak ${values.peak}`
    if (key === 'billingRates.asOf') return `Quoted at ${values.time}`
    if (key === 'payment.days') return 'days'
    if (key === 'payment.weeks') return 'weeks'
    if (key === 'payment.months') return 'months'
    if (key === 'payment.perMonth') return 'month'
    if (key === 'payment.subscribeNow') return 'Subscribe now'
    return key
  }
  const translateI18n = (key: string, params?: unknown) => translate(key, (params ?? {}) as Record<string, unknown>)
  return { translate, translateI18n }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: translate, i18n: { language: 'en' } }) }))
vi.mock('i18next', () => ({
  default: {
    t: (key: string, params?: unknown) => translateI18n(key, params),
    resolvedLanguage: 'en', language: 'en', on: vi.fn(), off: vi.fn(),
  },
}))
vi.mock('@/utils/format', () => ({ formatDateTime: (value: string) => `fmt(${value})` }))

const basePlan: SubscriptionPlan = {
  id: 1, group_id: 10, group_platform: 'openai', name: 'Pro', description: '', price: 10,
  original_price: 0, currency: 'USD', validity_days: 30, validity_unit: 'day', rate_multiplier: 1,
  monthly_limit_usd: null, weekly_limit_usd: null, daily_limit_usd: null, five_hour_limit_usd: null,
  peak_rate_enabled: false, peak_start: '', peak_end: '', peak_rate_multiplier: 1,
  features: [], for_sale: true, sort_order: 1,
  supported_model_scopes: ['claude', 'gemini_text', 'gemini_image'],
} as SubscriptionPlan

function mountPlanCard(groupPlatform: string, overrides: Partial<SubscriptionPlan> = {}, props: Record<string, unknown> = {}) {
  return render(<MemoryRouter><SubscriptionPlanCard plan={{ ...basePlan, group_platform: groupPlatform, ...overrides }} onSelect={vi.fn()} {...props} /></MemoryRouter>)
}

beforeEach(() => {
  vi.clearAllMocks()
  act(() => { useAppStore.setState({ cachedPublicSettings: { server_utc_offset: '+00:00' } as never }) })
})

describe('SubscriptionPlanCard consumption quotes', () => {
  it.each([
    { name: 'standard', asOf: '2026-10-26T08:00:00Z', peak: 1, effective: 6, calculation: 'product_v2' as const, scope: 'all_meters' as const, policy: 6, charge: '$12' },
    { name: 'peak', asOf: '2026-10-26T10:00:00Z', peak: 1.5, effective: 9, calculation: 'product_v2' as const, scope: 'all_meters' as const, policy: 6, charge: '$18' },
    { name: 'historical override', asOf: '2026-10-26T10:00:00Z', peak: 1, effective: 3, calculation: 'override_v1' as const, scope: 'token_only' as const, policy: 3, charge: '$6' },
  ])('shows the $name consumption charge, quote time and peak window before purchase', ({ asOf, peak, effective, calculation, scope, policy, charge }) => {
    const plan = {
      ...basePlan, group_platform: 'composite', rate_multiplier: 99,
      peak_rate_enabled: true, peak_start: '09:00', peak_end: '12:00', peak_rate_multiplier: 1.5,
      model_catalog: {
        policy_version: 7, as_of: asOf, platforms: ['openai'], rate_min: effective, rate_max: effective,
        models: [offer('model001', {
          offer_key: 'openai-model001', billing_mode: 'per_request', billing_unit: 'request',
          pricing: { ...pricing(), billing_mode: 'per_request', input_price: null, output_price: null, per_request_price: 2 },
          rate_quote: rateQuote(effective, {
            base_multiplier: 1, platform_multiplier: 2, model_multiplier: 3, policy_multiplier: policy,
            peak_multiplier: peak, rate_calculation: calculation, peak_scope: scope, model: 'model001', billing_unit: 'request', as_of: asOf,
          }),
        })],
      },
    } as unknown as SubscriptionPlan
    const onSelect = vi.fn()
    const { container } = render(<MemoryRouter><SubscriptionPlanCard plan={plan} onSelect={onSelect} /></MemoryRouter>)
    expect(container.textContent).toContain('09:00-12:00 ×1.5 (UTC+00:00)')
    expect(container.textContent).toContain(`${effective}x`)
    expect(container.textContent).not.toContain('×99')
    fireEvent.click(screen.getByRole('button', { name: 'billingRates.models · 1' }))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(dialog.querySelector('details > summary')!)
    expect(Array.from(dialog.querySelectorAll('table tbody td')).map(cell => cell.textContent)).toEqual([charge])
    expect(dialog.textContent).toContain(`Quoted at fmt(${asOf})`)
    if (calculation === 'override_v1') {
      expect(dialog.textContent).toContain('Historical base 1 × policy 3 × peak 1')
      expect(dialog.textContent).not.toContain('Base 1 × platform 2 × model 3')
      expect(dialog.querySelector('table')!.textContent).not.toContain('$18')
    } else {
      expect(dialog.textContent).toContain(`Base 1 × platform 2 × model 3 × peak ${peak}`)
    }
    expect(onSelect).not.toHaveBeenCalled()
    fireEvent.click(container.querySelector('.plan-purchase-action')!)
    expect(onSelect).toHaveBeenCalledWith(plan)
  })
})

describe('SubscriptionPlanCard limits and typography', () => {
  it('renders the recommended badge with the sparkles icon and wordmark', () => {
    const { container } = mountPlanCard('openai', {}, { recommended: true })
    const badge = container.querySelector('.plan-recommended-badge')!
    expect(badge.getAttribute('aria-hidden')).toBeNull()
    expect(badge.querySelector('svg')).not.toBeNull()
    expect(badge.querySelector('.plan-recommended-text')?.textContent).toBe('payment.planCard.recommended')
  })

  it('renders one proportional bar per limit, monthly full and most saturated', () => {
    const { container } = mountPlanCard('openai', { five_hour_limit_usd: 5, daily_limit_usd: 15, weekly_limit_usd: 75, monthly_limit_usd: 250 })
    const bars = ['fiveHour', 'daily', 'weekly', 'monthly'].map(key => container.querySelector(`[data-limit="${key}"]`)!)
    expect(bars.map(bar => (bar.querySelector('.console-data-mark') as HTMLElement).getAttribute('style'))).toEqual([
      'width: 3%;', 'width: 6%;', 'width: 30%;', 'width: 100%;',
    ])
    expect(bars[3]!.textContent).toContain('$250')
    expect(bars[3]!.querySelector('.console-data-mark')!.className).toContain('bg-violet-600')
  })

  it('keeps limit-proportional bars when the user already has an active subscription', () => {
    const { container } = mountPlanCard('openai', { daily_limit_usd: 10, monthly_limit_usd: 100 }, {
      activeSubscriptions: [{ group_id: 10, status: 'active', daily_usage_usd: 2.5, monthly_usage_usd: 0 }],
    })
    const daily = container.querySelector('[data-limit="daily"]')!
    expect(daily.textContent).toContain('$10')
    expect(daily.textContent).not.toContain('/')
    expect((daily.querySelector('.console-data-mark') as HTMLElement).getAttribute('style')).toContain('width: 10%')
    expect((container.querySelector('[data-limit="monthly"] .console-data-mark') as HTMLElement).getAttribute('style')).toContain('width: 100%')
  })

  it('does not show Antigravity model scopes for OpenAI plans', () => {
    const { container } = mountPlanCard('openai')
    expect(container.textContent).not.toContain('Claude')
    expect(container.textContent).not.toContain('Gemini')
    expect(container.textContent).not.toContain('Imagen')
  })

  it.each([
    [2, 'hour', '/ 2days'],
    [24, 'hours', '/ 24days'],
    [1, 'year', '/ 1days'],
    [365, 'unknown', '/ 365days'],
    [30, '', '/ 30days'],
  ])('uses the billing-compatible day fallback for %s %s', (validity_days, validity_unit, expected) => {
    const { container } = mountPlanCard('openai', { validity_days, validity_unit })
    expect(container.querySelector('.plan-price .text-\\[11px\\].surface-muted')!.textContent).toBe(expected)
  })

  it.each([
    ['long Chinese', '企业全球加速专业订阅套餐（含高级模型与优先支持）'],
    ['long English', 'Enterprise Global Acceleration Subscription with Priority Support'],
    ['unbroken token', 'EnterpriseGlobalAccelerationSubscriptionWithPrioritySupport1234567890'],
  ])('keeps the full %s plan title accessible in a bounded two-line area', (_label, name) => {
    const { container } = mountPlanCard('openai', { name })
    const title = container.querySelector('h3')!
    expect(title.textContent).toBe(name)
    expect(title.getAttribute('title')).toBe(name)
    expect(title.className).toContain('min-w-0')
    expect(title.className).toContain('h-10')
    expect(title.className).toContain('break-words')
    expect(title.className).toContain('line-clamp-2')
    expect(title.className).toContain('[overflow-wrap:anywhere]')
    expect(title.className).not.toContain('truncate')
  })

  it('keeps title, badge, price, description, and purchase action in separate bounded regions', () => {
    const { container } = mountPlanCard('openai', {
      name: 'Enterprise Global Acceleration Subscription with Priority Support',
      price: 123.45, currency: 'USD', description: 'Includes advanced models and priority support.',
    })
    const title = container.querySelector('h3')!
    const badge = Array.from(container.querySelectorAll('span')).find(node => node.textContent === 'OpenAI')!
    const price = Array.from(container.querySelectorAll('span')).find(node => node.textContent === '123.45')!
    expect(title.parentElement!.className).toContain('min-w-0')
    expect(title.parentElement!.className).toContain('flex-1')
    expect(badge.className).toContain('shrink-0')
    expect(badge.parentElement!.className).toContain('flex')
    expect(badge.parentElement!.className).toContain('items-center')
    expect(badge.parentElement!.className).toContain('justify-end')
    expect(badge.parentElement!.textContent).toContain('/ 30days')
    expect(badge.parentElement!.parentElement!.className).toContain('shrink-0')
    expect(price.parentElement!.parentElement!.className).toContain('shrink-0')
    expect(container.querySelector('p')!.textContent).toBe('Includes advanced models and priority support.')
    expect(container.querySelector('.plan-purchase-action')!.textContent).toBe('Subscribe now')
  })

  it('keeps short plan titles compact and aligned', () => {
    const { container } = mountPlanCard('openai', { name: 'Pro', description: '' })
    const title = container.querySelector('h3')!
    const badge = Array.from(container.querySelectorAll('span')).find(node => node.textContent === 'OpenAI')!
    expect(title.textContent).toBe('Pro')
    expect(title.getAttribute('title')).toBe('Pro')
    expect(title.className).toContain('text-[15px]')
    expect(title.className).toContain('font-bold')
    expect(title.className).toContain('h-10')
    expect(badge.parentElement!.className).toContain('flex')
    expect(badge.parentElement!.className).toContain('items-center')
    expect(badge.parentElement!.className).toContain('justify-end')
    expect(badge.parentElement!.textContent).toContain('/ 30days')
  })
})
