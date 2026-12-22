import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { PlanModelCatalog } from '../PlanModelCatalog'
import { offer, pricing, rateQuote } from '@/components/channels/__tests__/catalogFixtures'
import type { SaleModelCatalog } from '@/types/billingRate'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, params?: unknown) => key + (params ? JSON.stringify(params) : '') }) }))
vi.mock('i18next', () => ({
  default: {
    t: (key: string, params?: unknown) => key + (params ? JSON.stringify(params) : ''),
    resolvedLanguage: 'en', language: 'en', on: vi.fn(), off: vi.fn(),
  },
}))
vi.mock('@/utils/format', () => ({ formatDateTime: (value: string) => `fmt(${value})` }))

function renderCatalog(catalog: SaleModelCatalog) {
  return render(<MemoryRouter><PlanModelCatalog catalog={catalog} /></MemoryRouter>)
}

describe('subscription sale model catalog', () => {
  it.each([
    { name: 'standard', asOf: '2026-10-26T08:00:00Z', peak: 1, effective: 6, calculation: 'product_v2' as const, scope: 'all_meters' as const, policy: 6, charge: '$12' },
    { name: 'peak', asOf: '2026-10-26T10:00:00Z', peak: 1.5, effective: 9, calculation: 'product_v2' as const, scope: 'all_meters' as const, policy: 6, charge: '$18' },
    { name: 'historical override', asOf: '2026-10-26T10:00:00Z', peak: 1, effective: 3, calculation: 'override_v1' as const, scope: 'token_only' as const, policy: 3, charge: '$6' },
  ])('shows the accepted $name quote and literal request price at its fixed quote time', ({ asOf, peak, effective, calculation, scope, policy, charge }) => {
    const catalog: SaleModelCatalog = { policy_version: 7, as_of: asOf, platforms: ['openai'], rate_min: effective, rate_max: effective,
      models: [offer('model001', {
        offer_key: 'openai-model001', billing_mode: 'per_request', billing_unit: 'request',
        pricing: { ...pricing(), billing_mode: 'per_request', input_price: null, output_price: null, per_request_price: 2 },
        rate_quote: rateQuote(effective, {
          base_multiplier: 1, platform_multiplier: 2, model_multiplier: 3, policy_multiplier: policy,
          peak_multiplier: peak, rate_calculation: calculation, peak_scope: scope, model: 'model001', billing_unit: 'request', as_of: asOf,
        }),
      })] as never }
    const { container } = renderCatalog(catalog)
    expect(container.querySelector('details > details > summary')!.textContent).toContain(`×${effective}`)
    fireEvent.click(container.querySelector('details > summary')!)
    fireEvent.click(container.querySelector('details > details > summary')!)
    expect(Array.from(container.querySelectorAll('table tbody td')).map(cell => cell.textContent)).toEqual([charge])
    expect(container.textContent).toContain(`fmt(${asOf})`)
    if (calculation === 'override_v1') {
      expect(container.textContent).toContain('legacyFactorBreakdown{"base":1,"policy":3,"peak":1}')
      expect(container.textContent).not.toContain('factorBreakdown{"base":1,"platform":2,"model":3')
      expect(container.querySelector('table')!.textContent).not.toContain('$18')
    } else {
      expect(container.textContent).toContain(`factorBreakdown{"base":1,"platform":2,"model":3,"peak":${peak}}`)
    }
  })

  it('shows actual server-quoted token prices, source breakdown and time rules before purchase', () => {
    const catalog: SaleModelCatalog = {
      policy_version: 3, as_of: '2026-10-26T12:00:00Z', platforms: ['openai'], rate_min: 2, rate_max: 2,
      models: [offer('public-model', {
        pricing: pricing(2e-6), price_time_multiplier: 0.5,
        rate_quote: rateQuote(1, { base_multiplier: 1, platform_multiplier: 1, model_multiplier: 2, policy_multiplier: 2, effective_multiplier: 2, source: 'model', as_of: '2026-10-26T12:00:00Z' }),
      })] as never,
    }
    const { container } = renderCatalog(catalog)
    expect(container.textContent).toContain('public-model')
    expect(container.textContent).toContain('×2')
    expect(container.querySelector('table')).toBeNull()
    fireEvent.click(container.querySelector('details > details > summary')!)
    const table = container.querySelector('table')!
    expect(table.textContent).toContain('$2')
    expect(table.textContent).toContain('$10')
    expect(container.textContent).toContain('factorBreakdown{"base":1,"platform":1,"model":2,"peak":1}')
    expect(container.textContent).toContain('source.model')
    expect(container.textContent).toContain('fmt(2026-10-26T12:00:00Z)')
    expect(container.textContent).toContain('priceTimeFactor{"factor":0.5}')
    expect(container.textContent).not.toContain('availableChannels.public')
  })
})
