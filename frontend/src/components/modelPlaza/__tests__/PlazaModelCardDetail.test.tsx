import { act, fireEvent, render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PlazaModelCard from '../PlazaModelCard'
import PlazaModelDetail from '../PlazaModelDetail'
import type { ModelPlazaGroup, PlazaModel } from '@/api/modelPlaza'

const { copyToClipboard, translate } = vi.hoisted(() => ({
  copyToClipboard: vi.fn(),
  translate: (key: string, params: Record<string, unknown> = {}) => [key, ...Object.values(params)].join(' '),
}))
vi.mock('@/lib/compatServices', () => ({ useClipboard: () => ({ copied: { value: false }, copyToClipboard }), useAppStore: () => ({ cachedPublicSettings: { server_utc_offset: '+08:00' } }) }))
vi.mock('@/hooks/useClipboard', () => ({ useClipboard: () => ({ copied: false, copyToClipboard }) }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: object) => unknown) => selector({ cachedPublicSettings: { server_utc_offset: '+08:00' } }), { getState: () => ({ cachedPublicSettings: { server_utc_offset: '+08:00' } }), subscribe: () => () => {} }) }))
vi.mock('i18next', () => ({
  default: { t: (key: string, params?: Record<string, unknown>) => translate(key, params), resolvedLanguage: 'en', language: 'en', on: vi.fn(), off: vi.fn() },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => translate(key, params), i18n: { language: 'en' } }) }))

const base = {
  billing_mode: 'token' as const, input_price: 2e-6, output_price: 10e-6, per_request_price: null,
  cache_write_price: null, cache_write_1h_price: null, cache_write_12h_price: 4e-6, cache_read_price: 0,
  image_input_price: null, image_output_price: null,
}
const model: PlazaModel = {
  platform: 'openai', name: 'Same-ID',
  pricing: { ...base, intervals: [
    { ...base, min_tokens: 272000, max_tokens: null, input_price: null, input_multiplier: 2 },
    { ...base, min_tokens: 0, max_tokens: 272000 },
  ] },
  official_pricing: { ...base, input_price: 5e-6, output_price: 20e-6 },
  long_context_basis: 'whole_request',
} as PlazaModel
const group: ModelPlazaGroup = {
  id: 1, name: 'Plus', description: '', platform: 'openai', subscription_type: 'standard',
  is_exclusive: false, rate_multiplier: 0.8, user_rate_multiplier: 0.3, image_rate_independent: false,
  image_rate_multiplier: 1, video_rate_independent: false, video_rate_multiplier: 1, peak_rate_enabled: false,
  peak_start: '', peak_end: '', peak_rate_multiplier: 1, long_context_pricing_enabled: true, models: [model],
} as ModelPlazaGroup

beforeEach(() => { vi.clearAllMocks(); copyToClipboard.mockResolvedValue(true) })

describe('model card pricing and actions', () => {
  it('names the quoted group and tier and uses personal rates in the source currency', () => {
    const onOpen = vi.fn()
    const { container } = render(<PlazaModelCard model={model} group={group} groupCount={2} onOpen={onOpen} />)
    expect(container.textContent).toContain('Plus')
    expect(container.textContent).toContain('≤272K')
    expect(container.textContent).toContain('$0.60')
    expect(container.textContent).toContain('$3.00')
    expect(container.textContent).toContain('modelPlaza.catalog.compareGroups 2')
    expect(container.textContent).not.toContain('$1.20')
    fireEvent.click(container.querySelector('button[title]')!)
    expect(copyToClipboard).toHaveBeenCalledWith('Same-ID')
    expect(onOpen).not.toHaveBeenCalled()
    fireEvent.click(container.querySelector('button[aria-haspopup="dialog"]')!)
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['image', true, -0.2, '$0.00', 'perUnitImage'],
    ['video', true, 0.25, '$0.50', 'perUnitSecond'],
    ['per_request', false, 1, '$0.60', 'perUnitRequest'],
  ] as const)('uses the configured unit and meter rate for %s', (mode, independent, multiplier, price, unit) => {
    const media = { ...model, pricing: { ...base, billing_mode: mode, per_request_price: 2, intervals: [] } } as PlazaModel
    const rates = {
      ...group, image_rate_independent: independent, image_rate_multiplier: multiplier,
      video_rate_independent: independent, video_rate_multiplier: multiplier,
    }
    const { container } = render(<PlazaModelCard model={media} group={rates} groupCount={1} />)
    expect(container.textContent).toContain(price)
    expect(container.textContent).toContain('modelPlaza.table.' + unit)
    expect(container.textContent).not.toContain('perMillion')
  })

  it('distinguishes a missing paid price from an explicit zero', () => {
    const { container } = render(<PlazaModelCard model={{ ...model, pricing: null }} group={group} groupCount={1} />)
    expect(container.textContent).toContain('modelPlaza.detail.noPricing')
    expect(container.textContent).not.toContain('$')
  })
})

describe('model price detail', () => {
  it('shows the selected quote and official reference, discloses each tier and changes all pricing on group selection', async () => {
    const timed = { ...model, time_pricing: { timezone: 'Asia/Shanghai', weekdays_only: true, periods: [{ start_time: '10:30:00', end_time: '11:00:20', multiplier: 0.5 }] } } as PlazaModel
    const plus = { ...group, peak_rate_enabled: true, peak_start: '10:00', peak_end: '12:00', peak_rate_multiplier: 1.5 }
    const pro = { ...group, id: 2, name: 'Pro', user_rate_multiplier: 0.5 }
    const proModel = { ...model, pricing: { ...base, input_price: 8e-6, output_price: 12e-6, intervals: [] } } as PlazaModel
    render(<PlazaModelDetail show model={timed} group={plus} offers={[{ model: timed, group: plus }, { model: proModel, group: pro }]} />)
    await act(async () => { await Promise.resolve() })
    const sections = () => Array.from(document.querySelectorAll('.price-section'))
    let current = sections()
    expect(current[0]!.textContent).toContain('$0.60')
    expect(current[0]!.querySelector('details')!.textContent).toContain('>272K')
    expect(current[0]!.querySelector('details')!.textContent).toContain('modelPlaza.catalog.cacheWriteDuration 12h')
    expect(current[0]!.querySelector('details')!.textContent).toContain('$1.20')
    expect(current[0]!.querySelector('details')!.textContent).toContain('$0.00')
    expect(current[1]!.textContent).toContain('$5.00')
    expect(current[1]!.textContent).toContain('$20.00')
    const rules = document.querySelector('.billing-rules')!
    expect(rules.textContent).toContain('modelPlaza.table.timePricingRowHintWeekdays Asia/Shanghai')
    expect(rules.textContent).toContain('modelPlaza.table.timePricingRowHintPeak 10:00-12:00 ×1.5 (UTC+08:00)')
    expect(current[2]!.textContent).toContain('10:30–11:00:20')
    expect(current[2]!.textContent).toContain('$0.30')
    expect(document.querySelector('header')!.textContent).toContain('Plus')
    fireEvent.click(document.querySelector('button[aria-pressed="false"]')!)
    current = sections()
    expect(document.querySelector('header')!.textContent).toContain('Pro')
    expect(current[0]!.textContent).toContain('$4.00')
    expect(current[0]!.textContent).toContain('$6.00')
    expect(current[0]!.textContent).not.toContain('272K')
    expect(current[1]!.textContent).toContain('$5.00')
    expect(document.body.textContent).not.toContain('UTC+08:00')
  })
})
