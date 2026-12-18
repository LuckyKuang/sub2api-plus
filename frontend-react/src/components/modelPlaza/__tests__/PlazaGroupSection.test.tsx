import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import PlazaGroupSection from '../PlazaGroupSection'
import type { ModelPlazaGroup, PlazaModel } from '@/api/modelPlaza'

const captured = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }))
vi.mock('@/lib/vueCompatServices', () => ({ useAppStore: () => ({ cachedPublicSettings: null }) }))
vi.mock('i18next', () => ({
  default: { t: (key: string) => key, resolvedLanguage: 'en', language: 'en', on: vi.fn(), off: vi.fn() },
}))
vi.mock('@/components/common/GroupBadge', () => ({ GroupBadge: () => null }))
vi.mock('@/components/common/Icon', () => ({ Icon: () => null }))
vi.mock('../PlazaModelPricingTable', () => ({
  default: (props: Record<string, unknown>) => {
    captured.props = props
    return <div data-testid="pricing-table" />
  },
}))

function ladderModel(tiers: number): PlazaModel {
  const intervals = Array.from({ length: tiers }, (_, i) => ({
    min_tokens: i * 272000,
    max_tokens: i === tiers - 1 ? null : (i + 1) * 272000,
    tier_label: '',
    input_price: 5e-6,
    output_price: 3e-5,
    cache_write_price: null,
    cache_read_price: null,
    per_request_price: null,
  }))
  return {
    name: 'gpt-5.6-sol', platform: 'openai',
    pricing: {
      billing_mode: 'token', input_price: 5e-6, output_price: 3e-5, cache_write_price: null,
      cache_read_price: null, image_input_price: null, image_output_price: null, per_request_price: null, intervals: [],
    },
    official_pricing: { input_price: 5e-6, output_price: 3e-5, cache_write_price: null, cache_read_price: null, intervals },
  } as PlazaModel
}

function group(overrides: Partial<ModelPlazaGroup> = {}): ModelPlazaGroup {
  return {
    id: 1, name: 'g', description: '', platform: 'openai', subscription_type: 'standard',
    rate_multiplier: 1, peak_rate_enabled: false, peak_start: '', peak_end: '', peak_rate_multiplier: 1,
    is_exclusive: false, image_rate_independent: false, image_rate_multiplier: 1,
    video_rate_independent: false, video_rate_multiplier: 1, long_context_pricing_enabled: true,
    models: [ladderModel(2)], ...overrides,
  } as ModelPlazaGroup
}

const NOTE = 'modelPlaza.detail.longContextDisabledNote'

describe('PlazaGroupSection long-context and video configuration', () => {
  it('passes video-specific rates to the pricing table', () => {
    captured.props = null
    render(<PlazaGroupSection group={group({ video_rate_independent: true, video_rate_multiplier: 0 })} />)
    expect(captured.props).toMatchObject({ videoRateIndependent: true, videoRateMultiplier: 0 })
  })

  it('shows the note when tiers are disabled and a model has official tiers', () => {
    const { container } = render(<PlazaGroupSection group={group({ long_context_pricing_enabled: false })} />)
    expect(container.textContent).toContain(NOTE)
  })

  it('does not show the note when tiers are enabled', () => {
    const { container } = render(<PlazaGroupSection group={group({ long_context_pricing_enabled: true })} />)
    expect(container.textContent).not.toContain(NOTE)
  })

  it('does not show the note when tiers are disabled but no model has official tiers', () => {
    const { container } = render(<PlazaGroupSection group={group({ long_context_pricing_enabled: false, models: [ladderModel(1)] })} />)
    expect(container.textContent).not.toContain(NOTE)
  })

  it('does not show the note when the backend omits the switch field', () => {
    const legacy = group()
    delete (legacy as Partial<ModelPlazaGroup>).long_context_pricing_enabled
    const { container } = render(<PlazaGroupSection group={legacy} />)
    expect(container.textContent).not.toContain(NOTE)
  })
})

describe('PlazaGroupSection peak configuration', () => {
  it('passes the window description and multiplier when peak is enabled', () => {
    captured.props = null
    render(<PlazaGroupSection group={group({
      subscription_type: 'subscription', peak_rate_enabled: true, peak_start: '14:00', peak_end: '18:00', peak_rate_multiplier: 1.5,
    })} />)
    expect(captured.props?.peakWindow).toBe('14:00-18:00 ×1.5')
    expect(captured.props?.peakRateMultiplier).toBe(1.5)
  })

  it('passes an empty window description when peak is disabled', () => {
    captured.props = null
    render(<PlazaGroupSection group={group()} />)
    expect(captured.props?.peakWindow).toBe('')
  })
})
