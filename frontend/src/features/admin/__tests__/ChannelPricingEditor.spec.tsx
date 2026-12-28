import type { ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChannelModelPricing, ModelPricingReference } from '@/api/admin/channels'
import {
  ChannelPricingEditor,
  FeaturesConfigEditor,
  emptyPricing,
  findChannelModelConflict,
  normalizeChannelPricing,
  referenceToChannelPricing,
  validateChannelPricing,
} from '../ChannelPricingEditor'

const api = vi.hoisted(() => ({ getModelDefaultPricing: vi.fn() }))
vi.mock('@/api/admin/channels', () => ({ default: api }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }),
}))

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{children}</QueryClientProvider>
}
const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
const pricing = (patch: Partial<ChannelModelPricing> = {}): ChannelModelPricing => ({ ...emptyPricing('openai'), models: ['gpt-5'], ...patch })
const interval = (patch = {}) => ({
  min_tokens: 0, max_tokens: 100, tier_label: '', input_price: null, output_price: null,
  cache_write_price: null, cache_write_1h_price: null, cache_write_12h_price: null, cache_read_price: null,
  input_multiplier: null, output_multiplier: null, cache_write_multiplier: null, cache_read_multiplier: null,
  per_request_price: null, sort_order: 0, ...patch,
})

beforeEach(() => {
  vi.clearAllMocks()
  api.getModelDefaultPricing.mockResolvedValue({
    model: 'gpt-5', matched_model: 'gpt-5', platform: 'openai', status: 'priced', source: 'release_catalog',
    reason_code: '', pricing: { ...emptyPricing('openai'), models: ['gpt-5'], input_price: 1e-6, output_price: 2e-6, intervals: [] },
  })
})

describe('channel pricing model helpers', () => {
  it('normalizes blank reasoning keys, interval copies and clock precision without mutating inputs', () => {
    const source = pricing({
      reasoning_effort_multipliers: { high: 2, '  ': 3 },
      intervals: [interval({ id: 4 })],
      time_pricing: {
        timezone: 'UTC', weekdays_only: false,
        periods: [
          { start_time: '09:00', end_time: '12:30:15', multiplier: 1 },
          { start_time: 'bad', end_time: '18:00', multiplier: 1 },
        ],
      },
    })
    const [normalized] = normalizeChannelPricing([source])
    expect(normalized.reasoning_effort_multipliers).toEqual({ high: 2 })
    expect(normalized.intervals[0]).not.toBe(source.intervals[0])
    expect(normalized.time_pricing?.periods).toEqual([
      { start_time: '09:00:00', end_time: '12:30:15', multiplier: 1 },
      { start_time: 'bad', end_time: '18:00:00', multiplier: 1 },
    ])
    expect(source.time_pricing?.periods[0].start_time).toBe('09:00')
    expect(source.intervals[0]).toHaveProperty('id', 4)
  })

  it('keeps null multiplier maps and copies missing interval lists safely', () => {
    const [normalized] = normalizeChannelPricing([pricing({ reasoning_effort_multipliers: null, intervals: undefined as unknown as ChannelModelPricing['intervals'] })])
    expect(normalized.reasoning_effort_multipliers).toBeNull()
    expect(normalized.intervals).toEqual([])
  })

  it.each([
    ['unknown reasoning effort', pricing({ reasoning_effort_multipliers: { turbo: 1 } }), /Unknown reasoning effort/],
    ['non-positive reasoning multiplier', pricing({ reasoning_effort_multipliers: { high: 0 } }), /needs a positive multiplier/],
    ['negative interval minimum', pricing({ intervals: [interval({ min_tokens: -1 })] }), /minimum tokens must be a non-negative integer/],
    ['fractional interval minimum', pricing({ intervals: [interval({ min_tokens: 1.5 })] }), /minimum tokens must be a non-negative integer/],
    ['interval maximum not greater than minimum', pricing({ intervals: [interval({ min_tokens: 10, max_tokens: 10 })] }), /maximum tokens must be greater than minimum tokens/],
    ['non-integer interval maximum', pricing({ intervals: [interval({ max_tokens: 1.5 })] }), /maximum tokens must be greater than minimum tokens/],
    ['negative interval price', pricing({ intervals: [interval({ input_price: -0.1 })] }), /input price cannot be negative/],
    ['infinite interval price', pricing({ intervals: [interval({ output_price: Number.POSITIVE_INFINITY })] }), /output price cannot be negative/],
    ['non-positive interval multiplier', pricing({ intervals: [interval({ cache_read_multiplier: 0 })] }), /cache read multiplier must be positive/],
    ['infinite interval multiplier', pricing({ intervals: [interval({ input_multiplier: Number.POSITIVE_INFINITY })] }), /input multiplier must be positive/],
    ['per-request pricing without price or interval', pricing({ billing_mode: 'per_request' }), /require a price or token interval/],
    ['image pricing without price or interval', pricing({ billing_mode: 'image' }), /require a price or token interval/],
    ['invalid time period format', pricing({ time_pricing: { timezone: 'UTC', weekdays_only: false, periods: [{ start_time: '9:00', end_time: '10:00', multiplier: 1 }] } }), /HH:mm or HH:mm:ss/],
    ['equal period boundaries', pricing({ time_pricing: { timezone: 'UTC', weekdays_only: false, periods: [{ start_time: '09:00', end_time: '09:00:00', multiplier: 1 }] } }), /start and end must differ/],
    ['non-positive time multiplier', pricing({ time_pricing: { timezone: 'UTC', weekdays_only: false, periods: [{ start_time: '09:00', end_time: '10:00', multiplier: 0 }] } }), /time multipliers must be positive/],
  ])('rejects %s', (_label, entry, message) => {
    expect(validateChannelPricing([entry])).toMatch(message)
  })

  it('rejects missing platform and models, same-rule duplicates and conflicts with wildcard directions', () => {
    expect(validateChannelPricing([pricing({ platform: '  ' })])).toBe('Pricing rule 1 needs a platform')
    expect(validateChannelPricing([pricing({ models: [] })])).toBe('Pricing rule 1 needs at least one model')
    expect(validateChannelPricing([pricing({ models: ['gpt-5', 'GPT-5'] })])).toMatch(/conflict/)
    expect(validateChannelPricing([pricing({ models: ['gpt-*', 'gpt-5'] })])).toMatch(/conflict/)
    expect(findChannelModelConflict([pricing({ models: ['gpt-*'] }), pricing({ models: ['gpt-5*'] })])).toEqual(['gpt-*', 'gpt-5*'])
    expect(findChannelModelConflict([pricing({ models: ['gpt*'] }), pricing({ models: ['other'] })])).toBeNull()
  })

  it('copies the complete priced reference and leaves unavailable references empty', () => {
    const reference: ModelPricingReference = {
      model: 'gpt-5', matched_model: 'gpt-5', platform: 'openai', status: 'priced', source: 'catalog', reason_code: '',
      pricing: {
        ...emptyPricing('openai'), models: ['gpt-5'], billing_mode: 'token', input_price: 1, output_price: 2,
        cache_write_price: 3, cache_write_1h_price: 4, cache_write_12h_price: 5, cache_read_price: 6,
        fast_multiplier: 1.1, flex_multiplier: 0.9, reasoning_effort_multipliers: { high: 2 },
        image_input_price: 7, image_output_price: 8, per_request_price: 9, intervals: [interval({ input_price: 1 })],
      },
    }
    const converted = referenceToChannelPricing(reference, 'openai')
    expect(converted).toMatchObject({
      platform: 'openai', models: ['gpt-5'], billing_mode: 'token', input_price: 1, output_price: 2,
      cache_write_price: 3, cache_write_1h_price: 4, cache_write_12h_price: 5, cache_read_price: 6,
      fast_multiplier: 1.1, flex_multiplier: 0.9, reasoning_effort_multipliers: { high: 2 },
      image_input_price: 7, image_output_price: 8, per_request_price: 9,
    })
    expect(converted.intervals[0]).not.toBe(reference.pricing?.intervals[0])
    expect(referenceToChannelPricing({ ...reference, status: 'manual_required', pricing: null }, 'openai').models).toEqual(['gpt-5'])
  })
})

describe('ChannelPricingEditor component', () => {
  it('renders an empty-state prompt and adds or removes rules with the supplied platform default', async () => {
    const onChange = vi.fn()
    const first = render(<ChannelPricingEditor value={[]} onChange={onChange} platform="openai" />, { wrapper })
    expect(screen.getByText('No pricing rules.')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'Add pricing rule' }))
    expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ platform: 'openai', models: [], billing_mode: 'token' })])
    first.unmount()

    const value = pricing({ id: 3, models: ['gpt-5'] })
    render(<ChannelPricingEditor value={[value]} onChange={onChange} />, { wrapper })
    await change(screen.getByRole('textbox', { name: 'Platform' }), 'anthropic')
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ platform: 'anthropic' })])
    await change(screen.getByRole('textbox', { name: 'Models' }), 'gpt-5\ngpt-4')
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ models: ['gpt-5', 'gpt-4'] })])
    await click(screen.getByRole('button', { name: 'Token' }))
    await click(await screen.findByRole('button', { name: 'Per request' }))
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ billing_mode: 'per_request' })])
    await click(screen.getByRole('button', { name: 'Remove rule' }))
    expect(onChange).toHaveBeenLastCalledWith([])
  })

  it('looks up and applies a priced reference while preserving the rule id', async () => {
    const onChange = vi.fn()
    const value = pricing({ id: 8, models: ['gpt-5'], input_price: null, output_price: null })
    render(<ChannelPricingEditor value={[value]} onChange={onChange} />, { wrapper })
    await change(screen.getByRole('textbox', { name: 'Reference model' }), 'gpt-5')
    await click(screen.getByRole('button', { name: 'Look up reference' }))
    await waitFor(() => expect(api.getModelDefaultPricing).toHaveBeenCalledWith('openai', 'gpt-5'))
    expect(await screen.findByText('gpt-5 · priced · release_catalog')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'Apply reference' }))
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ id: 8, input_price: 1e-6, output_price: 2e-6 })])
  })

  it('reports matched models, unavailable reasons and lookup errors without substituting zero', async () => {
    api.getModelDefaultPricing.mockResolvedValueOnce({
      model: 'gpt-5', matched_model: 'gpt-5-2026', platform: 'openai', status: 'manual_required', source: 'none', reason_code: 'exact_price_unavailable', pricing: null,
    }).mockRejectedValueOnce(new Error('lookup offline'))
    render(<ChannelPricingEditor value={[pricing({ models: ['gpt-5'] })]} onChange={vi.fn()} />, { wrapper })
    await click(screen.getByRole('button', { name: 'Look up reference' }))
    expect(await screen.findByText(/Matched model:/)).toHaveTextContent('gpt-5-2026')
    expect(screen.getByText('exact_price_unavailable')).toBeInTheDocument()
    expect(screen.getByText('Manual pricing is required; no zero price was substituted.')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'Look up reference' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('lookup offline')
  })

  it('edits numeric fields, reasoning effort multipliers and their keys', async () => {
    const onChange = vi.fn()
    const value = pricing({ reasoning_effort_multipliers: { high: 2 }, input_price: 1 })
    render(<ChannelPricingEditor value={[value]} onChange={onChange} />, { wrapper })
    const inputPrice = screen.getByRole('spinbutton', { name: 'Input price / token' })
    await change(inputPrice, '')
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ input_price: null })])
    await change(inputPrice, '0.5')
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ input_price: 0.5 })])

    const effort = screen.getByRole('textbox', { name: 'Effort high' })
    await change(effort, 'low')
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ reasoning_effort_multipliers: { low: 2 } })])
    const multiplier = screen.getAllByRole('spinbutton', { name: 'Multiplier' }).at(-1)!
    await change(multiplier, '3')
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ reasoning_effort_multipliers: { high: 3 } })])
    await click(screen.getByRole('button', { name: 'Add effort' }))
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ reasoning_effort_multipliers: { high: 2, '': 1 } })])
    await click(screen.getByRole('button', { name: 'Remove' }))
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ reasoning_effort_multipliers: {} })])
  })

  it('adds, edits and removes token intervals', async () => {
    const onChange = vi.fn()
    const first = render(<ChannelPricingEditor value={[pricing({ intervals: [] })]} onChange={onChange} />, { wrapper })
    await click(screen.getByRole('button', { name: 'Add interval' }))
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ intervals: [expect.objectContaining({ min_tokens: 0, max_tokens: null })] })])
    first.unmount()

    render(<ChannelPricingEditor value={[pricing({ intervals: [interval({ id: 2 })] })]} onChange={onChange} />, { wrapper })
    await change(screen.getByRole('spinbutton', { name: 'Minimum tokens' }), '')
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ intervals: [expect.objectContaining({ min_tokens: 0 })] })])
    await change(screen.getByRole('spinbutton', { name: 'Maximum tokens (blank = unlimited)' }), '250')
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ intervals: [expect.objectContaining({ max_tokens: 250 })] })])
    await change(screen.getByRole('textbox', { name: 'Tier label' }), '1K')
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ intervals: [expect.objectContaining({ tier_label: '1K' })] })])
    await change(screen.getByRole('spinbutton', { name: 'input price' }), '0.25')
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ intervals: [expect.objectContaining({ input_price: 0.25 })] })])
    await click(screen.getByRole('button', { name: 'Remove interval' }))
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ intervals: [] })])
  })

  it('enables, edits and removes time-based pricing periods', async () => {
    const onChange = vi.fn()
    const first = render(<ChannelPricingEditor value={[pricing()]} onChange={onChange} />, { wrapper })
    const toggle = screen.getByRole('switch', { name: 'Enable time pricing' })
    await click(toggle)
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ time_pricing: { timezone: 'UTC', weekdays_only: false, periods: [] } })])
    first.unmount()

    const value = pricing({ time_pricing: { timezone: 'UTC', weekdays_only: false, periods: [{ start_time: '09:00', end_time: '17:00', multiplier: 1 }] } })
    render(<ChannelPricingEditor value={[value]} onChange={onChange} />, { wrapper })
    await change(screen.getByRole('textbox', { name: 'Timezone' }), 'Asia/Shanghai')
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ time_pricing: expect.objectContaining({ timezone: 'Asia/Shanghai' }) })])
    await click(screen.getAllByRole('switch', { name: 'Weekdays only' })[0]!)
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ time_pricing: expect.objectContaining({ weekdays_only: true }) })])
    await change(screen.getAllByLabelText('Start')[0]!, '08:00')
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ time_pricing: expect.objectContaining({ periods: [expect.objectContaining({ start_time: '08:00' })] }) })])
    await change(screen.getAllByLabelText('End')[0]!, '18:00')
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ time_pricing: expect.objectContaining({ periods: [expect.objectContaining({ end_time: '18:00' })] }) })])
    await change(screen.getAllByRole('spinbutton', { name: 'Multiplier' }).at(-1)!, '2')
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ time_pricing: expect.objectContaining({ periods: [expect.objectContaining({ multiplier: 2 })] }) })])
    await click(screen.getByRole('button', { name: 'Add period' }))
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ time_pricing: expect.objectContaining({ periods: expect.arrayContaining([expect.objectContaining({ start_time: '00:00', end_time: '23:59', multiplier: 1 })]) }) })])
    await click(screen.getByRole('button', { name: 'Remove' }))
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ time_pricing: expect.objectContaining({ periods: [] }) })])
    await click(screen.getByRole('switch', { name: 'Enable time pricing' }))
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ time_pricing: null })])
  })
})

describe('FeaturesConfigEditor', () => {
  it('toggles web search per platform and provider-specific feature switches while preserving unmanaged fields', async () => {
    const onChange = vi.fn()
    const value = { unmanaged: { enabled: true }, web_search_emulation: { openai: false }, codex_image_generation_bridge: { openai: false }, bedrock_cc_compat: false }
    render(<FeaturesConfigEditor value={value} onChange={onChange} platforms={['openai', 'anthropic', 'gemini']} />)
    await click(screen.getByRole('switch', { name: 'openai web search emulation' }))
    expect(onChange).toHaveBeenLastCalledWith({ ...value, web_search_emulation: { openai: true } })
    await click(screen.getByRole('switch', { name: 'OpenAI Codex image generation bridge' }))
    expect(onChange).toHaveBeenLastCalledWith({ ...value, codex_image_generation_bridge: { openai: true } })
    await click(screen.getByRole('switch', { name: 'Anthropic Bedrock Claude Code compatibility' }))
    expect(onChange).toHaveBeenLastCalledWith({ ...value, bedrock_cc_compat: true })
    await click(screen.getByRole('switch', { name: 'gemini web search emulation' }))
    expect(onChange).toHaveBeenLastCalledWith({ ...value, web_search_emulation: { openai: false, gemini: true } })
  })

  it('starts from an empty feature map when no configuration was supplied', async () => {
    const onChange = vi.fn()
    render(<FeaturesConfigEditor value={undefined} onChange={onChange} platforms={['anthropic']} />)
    await click(screen.getByRole('switch', { name: 'anthropic web search emulation' }))
    expect(onChange).toHaveBeenLastCalledWith({ web_search_emulation: { anthropic: true } })
    await click(screen.getByRole('switch', { name: 'Anthropic Bedrock Claude Code compatibility' }))
    expect(onChange).toHaveBeenLastCalledWith({ bedrock_cc_compat: true })
  })
})
