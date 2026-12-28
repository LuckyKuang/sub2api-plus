import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { initI18n } from '@/i18n'
import {
  PaymentMethodSelector,
  PlanModelCatalog,
  RenewalDialog,
  SubscriptionPlanCard,
} from '../components/PlanCard'
import type { SubscriptionPlan, UserSubscription } from '@/types'

// Requirement: plan cards present the server quote, group limits and renewal
// state without inventing a rate; catalog entries open on demand; selecting a
// plan or payment method emits exactly the selected value.
const plan: SubscriptionPlan = {
  id: 3,
  group_id: 9,
  group_platform: 'openai',
  name: 'Pro plan',
  description: 'Includes premium models',
  price: 80,
  original_price: 100,
  currency: 'USD',
  validity_days: 30,
  validity_unit: 'day',
  rate_multiplier: 0.8,
  daily_limit_usd: 5,
  weekly_limit_usd: 25,
  features: ['Priority support'],
  for_sale: true,
  sort_order: 1,
  peak_rate_enabled: true,
  peak_start: '14:00',
  peak_end: '18:00',
  peak_rate_multiplier: 1.5,
  model_catalog: {
    policy_version: 1,
    as_of: '2026-01-01T00:00:00Z',
    rate_min: 0.8,
    rate_max: 1.2,
    platforms: ['openai'],
    models: [
      { offer_key: 'gpt', name: 'gpt-5', platform: 'openai' },
      { offer_key: 'claude', name: 'claude-4', platform: 'anthropic' },
    ] as never[],
  },
}

const activeSubscription = {
  id: 1,
  user_id: 7,
  group_id: 9,
  status: 'active',
} as UserSubscription

beforeAll(async () => { await initI18n() })

describe('PaymentMethodSelector', () => {
  it('renders available and disabled methods with fee labels and selects only enabled methods', () => {
    const select = vi.fn()
    render(
      <PaymentMethodSelector
        methods={[
          { type: 'alipay_direct', fee_rate: 0, available: true },
          { type: 'wxpay', display_name: 'WeChat', fee_rate: 1.5, available: false },
        ]}
        selected="alipay_direct"
        onSelect={select}
      />,
    )
    const alipay = screen.getByRole('button', { name: /Alipay/i })
    expect(alipay).toHaveAttribute('aria-pressed', 'true')
    expect(alipay).toHaveTextContent('Alipay')
    const wechat = screen.getByRole('button', { name: /WeChat/i })
    expect(wechat).toBeDisabled()
    expect(wechat).toHaveTextContent('1.5%')
    expect(alipay).not.toHaveTextContent('1.5%')
    fireEvent.click(alipay)
    expect(select).toHaveBeenCalledExactlyOnceWith('alipay_direct')
    fireEvent.click(wechat)
    expect(select).toHaveBeenCalledTimes(1)
  })

  it('uses the generic label and payment icon for unknown methods', () => {
    render(
      <PaymentMethodSelector
        methods={[{ type: 'custom_wallet', fee_rate: 0, available: true }]}
        selected=""
        onSelect={vi.fn()}
      />,
    )
    const button = screen.getByRole('button', { name: 'custom_wallet' })
    expect(button).toBeEnabled()
    expect(button).not.toHaveAttribute('aria-pressed', 'true')
  })
})

describe('SubscriptionPlanCard and catalog dialog', () => {
  it('shows the quote range, discount, limits, peak window, features and opens the model catalog dialog', () => {
    const select = vi.fn()
    render(<SubscriptionPlanCard plan={plan} onSelect={select} />)
    expect(screen.getByRole('heading', { name: 'Pro plan' })).toBeInTheDocument()
    expect(screen.getByText('Includes premium models')).toBeInTheDocument()
    expect(screen.getByText('×0.8–×1.2')).toBeInTheDocument()
    expect(screen.getByText('-20%')).toBeInTheDocument()
    expect(screen.getAllByText('$5').length).toBeGreaterThan(0)
    expect(screen.getAllByText('$25').length).toBeGreaterThan(0)
    expect(screen.getByText('14:00-18:00 ×1.5')).toBeInTheDocument()
    expect(screen.getByText(/Priority support/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Subscribe Now' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Models (2)' })).toBeInTheDocument()
    expect(screen.queryByText('claude-4')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Models (2)' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('gpt-5')
    expect(screen.getByRole('dialog')).toHaveTextContent('claude-4')
    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Subscribe Now' }))
    expect(select).toHaveBeenCalledExactlyOnceWith(plan)
  })

  it('uses the base multiplier when the catalog has no priced model and shows unlimited when no limits exist', () => {
    const noLimitsPlan = {
      ...plan,
      model_catalog: { ...plan.model_catalog!, models: [], rate_min: null, rate_max: null } as never,
      daily_limit_usd: 0,
      weekly_limit_usd: null,
      monthly_limit_usd: null,
      five_hour_limit_usd: null,
      original_price: undefined,
      features: [],
      peak_rate_enabled: false,
      validity_days: 4,
      validity_unit: 'weeks',
      currency: '',
      group_platform: '',
      description: '',
    } as unknown as SubscriptionPlan
    render(<SubscriptionPlanCard plan={noLimitsPlan} activeSubscriptions={[activeSubscription]} onSelect={vi.fn()} />)
    expect(screen.getByText('×0.8')).toBeInTheDocument()
    expect(screen.getByText(/Unlimited/)).toBeInTheDocument()
    expect(screen.getByText(/4weeks/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Renew' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Models (2)' })).not.toBeInTheDocument()
  })

  it('shows unknown rate for composite plans without a model quote and ignores expired subscriptions for renewal', () => {
    const composite = {
      ...plan,
      group_platform: 'composite',
      model_catalog: undefined,
      rate_multiplier: 2,
      validity_days: 1,
      validity_unit: 'month',
      currency: 'CNY',
    } as SubscriptionPlan
    render(<SubscriptionPlanCard plan={composite} activeSubscriptions={[{ ...activeSubscription, status: 'expired' }]} onSelect={vi.fn()} />)
    expect(screen.getByText('×2')).toBeInTheDocument()
    expect(document.body).toHaveTextContent('/ month')
    expect(screen.getByText('80').parentElement).toHaveTextContent('¥80')
    expect(screen.getByRole('button', { name: 'Subscribe Now' })).toBeInTheDocument()
  })
})

describe('PlanModelCatalog and RenewalDialog', () => {
  it('renders inline model names and compact dialog rows for the catalog', () => {
    const { rerender } = render(<PlanModelCatalog catalog={plan.model_catalog} />)
    expect(screen.getByText('Models')).toBeInTheDocument()
    expect(screen.getByText('gpt-5')).toBeInTheDocument()
    expect(screen.getByText('claude-4')).toBeInTheDocument()

    rerender(<PlanModelCatalog catalog={plan.model_catalog} compact />)
    expect(screen.queryByText('claude-4')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Models (2)' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('claude-4')
    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    rerender(<PlanModelCatalog catalog={undefined} />)
    expect(screen.queryByText('Models')).not.toBeInTheDocument()
  })

  it('lists every plan in the renewal dialog and forwards selection and close', () => {
    const select = vi.fn()
    const close = vi.fn()
    render(
      <MemoryRouter>
        <RenewalDialog open plans={[plan, { ...plan, id: 4, name: 'Team plan' }]} onClose={close} onSelect={select} />
      </MemoryRouter>,
    )
    expect(screen.getByRole('dialog')).toHaveTextContent('Select Plan')
    expect(screen.getByText('Team plan')).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: 'Subscribe Now' })[0])
    expect(select).toHaveBeenCalledExactlyOnceWith(plan)
    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }))
    expect(close).toHaveBeenCalledTimes(1)
  })
})
