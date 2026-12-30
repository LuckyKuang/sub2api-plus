import { act, fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import CatalogQuoteDetails from '../CatalogQuoteDetails'
import { group, offer, pricing, rateQuote } from './catalogFixtures'

vi.mock('i18next', () => ({
  default: {
    t: (key: string, params?: unknown) => key + (params ? JSON.stringify(params) : ''),
    resolvedLanguage: 'en', language: 'en', on: vi.fn(), off: vi.fn(),
  },
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, params?: unknown) => key + (params ? JSON.stringify(params) : '') }),
}))

function mountDetails(props: Parameters<typeof CatalogQuoteDetails>[0]) {
  return render(<CatalogQuoteDetails {...props} />)
}
const ready = () => act(async () => { await Promise.resolve() })

describe('catalog price details', () => {
  it('shows separate platform and model factors, while explaining historical snapshots with their old semantics', () => {
    const view = mountDetails({
      group: group(),
      offer: offer('model', { rate_quote: rateQuote(1.8, { base_multiplier: 1, platform_multiplier: 1.2, model_multiplier: 1.5, policy_multiplier: 1.8 }) }),
      rateUnavailable: false,
    })
    expect(view.container.textContent).toContain('factorBreakdown{"base":1,"platform":1.2,"model":1.5,"peak":1}')
    view.rerender(<CatalogQuoteDetails
      group={group()}
      offer={offer('old', { rate_quote: rateQuote(1.5, { rate_calculation: 'override_v1', peak_scope: 'token_only', base_multiplier: 1, policy_multiplier: 1.5 }) })}
      rateUnavailable={false}
    />)
    expect(view.container.textContent).toContain('legacyFactorBreakdown{"base":1,"policy":1.5,"peak":1}')
  })

  it.each([
    { peak: 1, effective: 6, charge: '$12' },
    { peak: 1.5, effective: 9, charge: '$18' },
  ])('shows the per-request total with independent platform, model and peak factors ($charge)', ({ peak, effective, charge }) => {
    const { container } = mountDetails({
      group: group(),
      offer: offer('model001', {
        billing_mode: 'per_request', billing_unit: 'request',
        pricing: { ...pricing(), billing_mode: 'per_request', input_price: null, output_price: null, per_request_price: 2 },
        rate_quote: rateQuote(effective, {
          model: 'model001', billing_unit: 'request', base_multiplier: 1,
          platform_multiplier: 2, model_multiplier: 3, policy_multiplier: 6,
          peak_multiplier: peak, peak_scope: 'all_meters',
        }),
      }),
      rateUnavailable: false,
    })
    expect(container.querySelector('table')!.textContent).toContain(charge)
    expect(container.querySelector('.catalog-effective-rate')!.textContent).toContain(`"rate":${effective}`)
    expect(container.textContent).toContain(`factorBreakdown{"base":1,"platform":2,"model":3,"peak":${peak}}`)
  })

  it('does not mount hidden service-tier price tables before the user expands them', async () => {
    const { container } = mountDetails({
      group: group(),
      offer: offer('token', { service_tier_pricing: [{ name: 'priority', pricing: pricing(6e-6) }] }),
      rateUnavailable: false,
    })
    await ready()
    expect(container.querySelector('details table')).toBeNull()
    fireEvent.click(container.querySelector('details summary')!)
    expect(container.querySelector('details table')!.textContent).toContain('$6')
    fireEvent.click(container.querySelector('details summary')!)
    expect(container.querySelector('details table')).toBeNull()
  })

  it('quotes video seconds with an independent rate and a unit-neutral column label', () => {
    const { container } = mountDetails({
      group: group(1, [], { rate_multiplier: 3, video_rate_independent: true, video_rate_multiplier: 0.5 }),
      offer: offer('video', {
        rate_quote: rateQuote(0.5, { base_source: 'media' }), billing_mode: 'video', billing_unit: 'second',
        pricing: { ...pricing(), input_price: null, output_price: null, per_request_price: 0.4 },
        media_tiers: [{ label: '720p', unit: 'second', price: 0.4 }],
      }),
      rateUnavailable: false,
    })
    expect(container.textContent).toContain('$0.2')
    expect(container.textContent).toContain('availableChannels.catalog.units.second')
    expect(container.textContent).toContain('availableChannels.catalog.unitPrice')
    expect(container.textContent).toContain('availableChannels.catalog.independentRate')
    expect(container.textContent).not.toContain('availableChannels.pricing.perRequestPrice')
  })

  it('preserves token thresholds, null cache fields and separate service-tier prices', async () => {
    const p = { ...pricing(), cache_write_1h_price: 4e-6, intervals: [{ min_tokens: 100, max_tokens: null, input_price: 4e-6 }] }
    const { container } = mountDetails({
      group: group(),
      offer: offer('token', { pricing: p, service_tier_pricing: [{ name: 'priority', pricing: pricing(6e-6) }] }),
      rateUnavailable: false,
    })
    await ready()
    expect(container.textContent).toContain('(100, ∞]')
    expect(container.textContent).toContain('cacheWrite1hPrice')
    expect(container.textContent).not.toContain('cacheReadPrice')
    expect(container.textContent).toContain('tiers.priority')
    fireEvent.click(container.querySelector('summary')!)
    expect(container.textContent).toContain('$6')
  })

  it.each([
    { output: null, status: 'unknown' as const, free: false },
    { output: 0, status: 'resolved' as const, free: true },
  ])('preserves known input prices and distinguishes missing output from explicit zero ($status)', ({ output, status, free }) => {
    const { container } = mountDetails({
      group: group(),
      offer: offer('partial-model', {
        pricing: { ...pricing(2e-6), output_price: output },
        price_status: status,
        price_reason: status === 'unknown' ? 'pricing_unavailable' : undefined,
        rate_quote: rateQuote(6, { base_multiplier: 1, platform_multiplier: 2, model_multiplier: 3, policy_multiplier: 6 }),
      }),
      rateUnavailable: false,
    })
    const table = container.querySelector('table')!
    expect(table.textContent).toContain('$12')
    expect((table.textContent ?? '').includes('pricing.outputPrice')).toBe(free)
    expect((table.textContent ?? '').includes('$0')).toBe(free)
  })

  it('explains request-dependent unknown prices without rendering a free quote', () => {
    const { container } = mountDetails({
      group: group(),
      offer: offer('unknown', { price_status: 'unknown', price_reason: 'request_dependent', pricing: null }),
      rateUnavailable: true,
    })
    expect(container.textContent).toContain('reasons.request_dependent')
    expect(container.textContent).toContain('ratesUnavailable')
    expect(container.textContent).not.toContain('$0')
    expect(container.querySelector('table')).toBeNull()
  })

  it('collapses each service tier by default while keeping official prices visible', async () => {
    const { container } = mountDetails({
      group: group(),
      offer: offer('token', {
        service_tier_pricing: [
          { name: 'priority', pricing: pricing(6e-6) },
          { name: 'flex', pricing: pricing(1e-6) },
          { name: 'ultrafast', pricing: pricing(9e-6) },
        ],
        official_pricing: { input_price: 3e-6, output_price: 15e-6, cache_write_price: null, cache_read_price: null },
      }),
      rateUnavailable: false,
    })
    await ready()
    const disclosures = Array.from(container.querySelectorAll('details'))
    expect(disclosures).toHaveLength(3)
    expect(disclosures.every(disclosure => !(disclosure as HTMLDetailsElement).open)).toBe(true)
    expect(container.querySelectorAll('table')).toHaveLength(2)
    fireEvent.click(disclosures[0]!.querySelector('summary')!)
    expect(disclosures[0]!.querySelector('table')!.textContent).toContain('$6')
    expect((disclosures[1] as HTMLDetailsElement).open).toBe(false)
    fireEvent.click(disclosures[1]!.querySelector('summary')!)
    expect(disclosures[0]!.querySelector('table')).not.toBeNull()
    expect(disclosures[1]!.querySelector('table')!.textContent).toContain('$1')
    expect((disclosures[2] as HTMLDetailsElement).open).toBe(false)
    fireEvent.click(disclosures[2]!.querySelector('summary')!)
    expect(disclosures[2]!.querySelector('table')!.textContent).toContain('$9')
    fireEvent.click(disclosures[0]!.querySelector('summary')!)
    expect(disclosures[0]!.querySelector('table')).toBeNull()
    expect(disclosures[1]!.querySelector('table')).not.toBeNull()
    expect(disclosures[2]!.querySelector('table')).not.toBeNull()
    expect(container.textContent).toContain('tiers.priority')
    expect(container.textContent).toContain('tiers.flex')
    expect(container.textContent).toContain('availableChannels.catalog.official')
  })

  it('highlights a zero personal rate separately from exclusive membership and default rate', () => {
    const { container } = mountDetails({
      group: group(1, [], { is_exclusive: true, rate_multiplier: 2, user_rate_multiplier: 0 }),
      offer: offer('model', { rate_quote: rateQuote(0, { base_source: 'personal' }) }),
      rateUnavailable: false,
    })
    expect(container.querySelector('.catalog-effective-rate')!.textContent).toContain('rateLabels.personal{"rate":0}')
    expect(container.textContent).toContain('defaultRate{"rate":2}')
    expect(container.textContent).toContain('availableChannels.exclusive')
    expect(container.textContent).toContain('$0')
  })
})
