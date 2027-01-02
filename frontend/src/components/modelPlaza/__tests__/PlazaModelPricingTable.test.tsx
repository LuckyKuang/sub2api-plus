import { fireEvent, render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PlazaModelPricingTable from '../PlazaModelPricingTable'
import type { PlazaModel } from '@/api/modelPlaza'

const { copyToClipboard } = vi.hoisted(() => ({ copyToClipboard: vi.fn() }))
vi.mock('@/hooks/useClipboard', () => ({ useClipboard: () => ({ copied: false, copyToClipboard }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('i18next', () => ({
  default: {
    t: (key: string) => key,
    resolvedLanguage: 'en', language: 'en', on: vi.fn(), off: vi.fn(),
  },
}))

function tokenModel(overrides: Partial<PlazaModel> = {}): PlazaModel {
  return {
    name: 'claude-sonnet',
    platform: 'anthropic',
    pricing: {
      billing_mode: 'token',
      input_price: 3e-6,
      output_price: 1.5e-5,
      cache_write_price: 3.75e-6,
      cache_read_price: 3e-7,
      image_input_price: null,
      image_output_price: null,
      per_request_price: null,
      intervals: [],
    },
    official_pricing: {
      input_price: 3e-6,
      output_price: 1.5e-5,
      cache_write_price: 3.75e-6,
      cache_write_1h_price: 6e-6,
      cache_read_price: 3e-7,
    },
    ...overrides,
  }
}

function mountTable(models: PlazaModel[], rateMultiplier: number, userRateMultiplier?: number | null, extraProps?: Record<string, unknown>) {
  return render(<PlazaModelPricingTable models={models} rateMultiplier={rateMultiplier} userRateMultiplier={userRateMultiplier ?? null} {...extraProps} />)
}

beforeEach(() => { vi.clearAllMocks(); copyToClipboard.mockResolvedValue(true) })

describe('PlazaModelPricingTable', () => {
  it('rounds one complete token or colspan media record and aligns both header rows', () => {
    const token = tokenModel()
    const image = tokenModel({ name: 'image-test', official_pricing: null })
    image.pricing!.billing_mode = 'image'
    image.pricing!.per_request_price = 0.04
    const { container } = mountTable([token, image], 1)
    const groups = Array.from(container.querySelectorAll('tbody.record-group'))
    expect(groups).toHaveLength(2)
    for (const group of groups) {
      expect(group.querySelectorAll('tr')).toHaveLength(1)
      const cells = Array.from(group.querySelectorAll('td'))
      expect(cells[0]!.getAttribute('data-record-edges')).toBe('t b l tl bl')
      expect(cells.at(-1)!.getAttribute('data-record-edges')).toBe('t b r tr br')
      expect(cells.slice(1, -1).every(cell => cell.getAttribute('data-record-edges') === 't b')).toBe(true)
    }
    expect(groups[1]!.querySelector('td[colspan="3"]')!.textContent).toContain('$0.04')
    expect(container.querySelectorAll('th[rowspan="2"][data-header-edge-bottom]')).toHaveLength(2)
  })

  it('copies the exact model ID from the clicked pricing row', () => {
    const model = tokenModel({
      name: 'provider/Model-v2',
      time_pricing: { timezone: 'Asia/Shanghai', periods: [{ start_time: '09:00', end_time: '12:00', multiplier: 0.5 }] },
    })
    const { container } = mountTable([tokenModel(), model], 1)
    const rows = Array.from(container.querySelectorAll('tbody tr')).filter(row => row.textContent?.includes(model.name))
    expect(rows).toHaveLength(2)
    for (const row of rows) {
      fireEvent.click(row.querySelector('button[aria-label="modelPlaza.table.copyModelId"]')!)
    }
    expect(copyToClipboard.mock.calls).toEqual([[model.name], [model.name]])
  })

  it.each([false, true])('shows independent 12h prices without a 1h label (intervals=%s)', intervals => {
    const model = tokenModel({ name: 'gpt-6-luna', platform: 'openai' })
    model.pricing!.cache_write_price = null
    model.pricing!.cache_write_12h_price = 2e-6
    model.pricing!.cache_read_price = null
    model.official_pricing = { input_price: 1e-6, output_price: 5e-6, cache_write_price: null, cache_write_12h_price: 4e-6, cache_read_price: null } as never
    if (intervals) {
      model.pricing!.intervals = [{ min_tokens: 0, max_tokens: null, input_price: null, output_price: null, cache_write_price: null, cache_write_12h_price: 2e-6, cache_read_price: null, per_request_price: null }]
      model.official_pricing!.intervals = [{ min_tokens: 0, max_tokens: null, input_price: 1e-6, output_price: 5e-6, cache_write_price: null, cache_write_12h_price: 4e-6, cache_read_price: null, per_request_price: null }]
    }
    const { container } = mountTable([model], 0.5)
    expect(container.textContent).toContain('(12h $1.00)')
    expect(container.textContent).toContain('(12h $4.00)')
    expect(container.textContent).not.toContain('(1h')
  })

  it.each([
    { enabled: true, multiplier: 1, userRate: 0.05, expected: 1 },
    { enabled: true, multiplier: 0.5, userRate: null, expected: 0.5 },
    { enabled: true, multiplier: 0, userRate: 0.05, expected: 0 },
    { enabled: true, multiplier: -1, userRate: null, expected: 0 },
    { enabled: false, multiplier: 1, userRate: 0.05, expected: 0.05 },
    { enabled: false, multiplier: 1, userRate: null, expected: 0.15 },
  ])('uses the video billing multiplier $expected when independent=$enabled', tc => {
    const model = tokenModel({ name: 'video-test', official_pricing: null })
    model.pricing!.billing_mode = 'video'
    model.pricing!.per_request_price = 2
    const { container } = mountTable([model], 0.15, tc.userRate, {
      imageRateIndependent: true, imageRateMultiplier: 9,
      videoRateIndependent: tc.enabled, videoRateMultiplier: tc.multiplier,
    })
    expect(container.textContent).toContain(`$${(2 * tc.expected).toFixed(2)}`)
    const rateCell = Array.from(container.querySelectorAll('tbody tr td')).at(-1)!
    if (tc.enabled) expect(rateCell.textContent).toBe(`${tc.expected}x`)
    else expect(rateCell.textContent).toContain(`${tc.expected}x`)
  })

  it('applies video independent rates to resolution tiers', () => {
    const model = tokenModel({ name: 'video-tier-test', official_pricing: null })
    model.pricing!.billing_mode = 'video'
    model.pricing!.intervals = [{
      min_tokens: 0, max_tokens: null, tier_label: '720p', input_price: null, output_price: null,
      cache_write_price: null, cache_read_price: null, per_request_price: 2,
    }]
    const { container } = mountTable([model], 0.15, 0.05, { videoRateIndependent: true, videoRateMultiplier: 0.5 })
    expect(container.textContent).toContain('720p')
    expect(container.textContent).toContain('modelPlaza.table.perUnitSecond')
    expect(container.textContent).not.toContain('modelPlaza.table.perUnitRequest')
    expect(container.textContent).toContain('$1.00')
  })

  it('renders one row without time-period badges when no time pricing is configured', () => {
    const { container } = mountTable([tokenModel()], 1)
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1)
    expect(container.querySelector('[title*="modelPlaza.table.timePricingRowHint"]')).toBeNull()
  })
})
