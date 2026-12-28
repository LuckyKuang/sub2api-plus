import { useState, type ReactNode } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import IntervalRow from '../IntervalRow'
import ModelTagInput from '../ModelTagInput'
import PricingEntryCard from '../PricingEntryCard'
import TimePricingSection from '../TimePricingSection'
import { createDefaultTimePricingForm, type IntervalFormEntry, type PricingFormEntry } from '../types'

const channels = vi.hoisted(() => ({ getModelDefaultPricing: vi.fn() }))
vi.mock('@/api/admin/channels', () => ({ default: channels }))

const interval = (over: Partial<IntervalFormEntry> = {}): IntervalFormEntry => ({
  min_tokens: 0, max_tokens: null, tier_label: '', input_price: null, output_price: null,
  cache_write_price: null, cache_write_1h_price: null, cache_write_12h_price: null, cache_read_price: null,
  input_multiplier: null, output_multiplier: null, cache_write_multiplier: null, cache_read_multiplier: null,
  per_request_price: null, sort_order: 0, ...over,
})

const entry = (over: Partial<PricingFormEntry> = {}): PricingFormEntry => ({
  models: [], billing_mode: 'token', input_price: null, output_price: null, cache_write_price: null,
  cache_write_1h_price: null, cache_write_12h_price: null, cache_read_price: null, image_input_price: null,
  image_output_price: null, per_request_price: null, intervals: [], time_pricing: createDefaultTimePricingForm(), ...over,
})

const pricedCard = {
  platform: 'openai', models: ['gpt-5'], billing_mode: 'token' as const,
  input_price: 2e-6, output_price: 10e-6, cache_write_price: 2.5e-6, cache_write_1h_price: null,
  cache_read_price: 2e-7, fast_multiplier: 2, flex_multiplier: 0.5, reasoning_effort_multipliers: null,
  image_input_price: null, image_output_price: null, per_request_price: null, intervals: [],
}
const reference = (over: Record<string, unknown> = {}) => ({
  model: 'gpt-5', matched_model: 'gpt-5', platform: 'openai', status: 'priced', source: 'release_catalog',
  reason_code: '', pricing: pricedCard, ...over,
})

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
const type = async (element: Element, value: string) => { await act(async () => { fireEvent.input(element, { target: { value } }) }) }
const deferred = <T,>() => { let resolve!: (value: T) => void; let reject!: (error: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
const chooseSelectOption = async (trigger: Element, optionName: string | RegExp) => {
  await click(trigger)
  const option = await screen.findByRole('option', { name: optionName })
  await click(option)
}

beforeEach(() => { vi.clearAllMocks() })

describe('IntervalRow', () => {
  it('renders token fields for OpenAI including 12h cache pricing and emits normalized values', async () => {
    const update = vi.fn()
    const remove = vi.fn()
    const { container } = render(<IntervalRow interval={interval()} mode="token" platform="openai" enableMultipliers onUpdate={update} onRemove={remove} />)
    expect(container.querySelector('.pricing-interval-grid')).toHaveClass('items-end')
    expect(screen.getByText(/admin\.channels\.form\.cacheWrite30mPriceShort/)).toBeInTheDocument()
    expect(screen.queryByText(/admin\.channels\.form\.cacheWrite30mPrice(?!Short)/)).toBeNull()
    const priceLabels = Array.from(container.querySelectorAll('label')).filter(label => label.textContent?.includes('$/M'))
    expect(priceLabels).toHaveLength(5)
    expect(priceLabels.every(label => !label.querySelector('.text-gray-300'))).toBe(true)
    expect(screen.getAllByText('*')).toHaveLength(2)
    const inputs = screen.getAllByRole('spinbutton')
    expect(inputs).toHaveLength(11)
    await type(inputs[0]!, '100')
    expect(update).toHaveBeenLastCalledWith({ ...interval(), min_tokens: 100 })
    await type(inputs[1]!, '')
    expect(update).toHaveBeenLastCalledWith({ ...interval(), max_tokens: null })
    await type(inputs[1]!, '250')
    expect(update).toHaveBeenLastCalledWith({ ...interval(), max_tokens: 250 })
    await type(inputs[2]!, '1.5')
    expect(update).toHaveBeenLastCalledWith({ ...interval(), input_price: '1.5' })
    await type(inputs[2]!, '')
    expect(update).toHaveBeenLastCalledWith({ ...interval(), input_price: null })
    await type(inputs[4]!, '3')
    expect(update).toHaveBeenLastCalledWith({ ...interval(), cache_write_price: '3' })
    await type(inputs[5]!, '4')
    expect(update).toHaveBeenLastCalledWith({ ...interval(), cache_write_12h_price: '4' })
    await type(inputs[6]!, '5')
    expect(update).toHaveBeenLastCalledWith({ ...interval(), cache_read_price: '5' })
    await type(inputs[7]!, '2')
    expect(update).toHaveBeenLastCalledWith({ ...interval(), input_multiplier: '2' })
    await type(inputs[8]!, '3')
    await type(inputs[9]!, '4')
    await type(inputs[10]!, '5')
    expect(update).toHaveBeenLastCalledWith({ ...interval(), cache_read_multiplier: '5' })
    await click(screen.getByRole('button'))
    expect(remove).toHaveBeenCalledOnce()
  })

  it('shows 1h cache pricing for non-OpenAI and parses invalid min tokens to safe defaults', async () => {
    const update = vi.fn()
    render(<IntervalRow interval={interval({ min_tokens: 5, max_tokens: 9, input_price: 1 })} mode="token" platform="anthropic" onUpdate={update} />)
    expect(screen.queryByText('*')).toBeNull()
    const inputs = screen.getAllByRole('spinbutton')
    expect(inputs).toHaveLength(7)
    await type(inputs[5]!, '2')
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ cache_write_1h_price: '2' }))
    await type(inputs[0]!, '')
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ min_tokens: 0 }))
    expect(screen.queryByText('admin.channels.form.inputMultiplier')).toBeNull()
  })

  it('renders resolution/image tiers and highlights an empty tier row', async () => {
    const update = vi.fn()
    const { container } = render(<IntervalRow interval={interval()} mode="image" onUpdate={update} />)
    expect(container.querySelector('.border-red-400')).not.toBeNull()
    expect(screen.getByPlaceholderText('1K / 2K / 4K / 8K')).toBeInTheDocument()
    const priceLabel = screen.getByText(/admin\.channels\.form\.perRequestPrice/)
    expect(priceLabel).toHaveTextContent('$')
    expect(priceLabel.querySelector('.text-gray-300')).toBeNull()
    const text = screen.getByRole('textbox')
    await type(text, '2K')
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ tier_label: '2K' }))
    const spin = screen.getAllByRole('spinbutton')
    await type(spin[2]!, '0.04')
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ per_request_price: '0.04' }))
    expect(container.querySelector('.border-red-400')).not.toBeNull()
  })

  it('applies the non-empty surface when a tier has a per-request price', () => {
    const { container } = render(<IntervalRow interval={interval({ per_request_price: 0.04, tier_label: '1K' })} mode="per_request" />)
    expect(container.querySelector('.border-red-400')).toBeNull()
    expect(screen.getByText('admin.channels.form.tierLabel')).toBeInTheDocument()
  })
})

describe('TimePricingSection', () => {
  it('adds, normalizes, formats and removes periods and updates day scope/timezone', async () => {
    const update = vi.fn()
    const value = { timezone: 'Asia/Shanghai', weekdays_only: false, periods: [{ start_time: '09:00:00', end_time: '12:00:00', multiplier: '2' }] }
    render(<TimePricingSection modelValue={value} onUpdateModelValue={update} />)
    const heading = screen.getByText('admin.channels.form.timePricing')
    const header = heading.parentElement!
    const controls = header.nextElementSibling as HTMLElement
    expect(heading.tagName).toBe('H4')
    expect(header).toHaveClass('flex', 'flex-wrap', 'items-center', 'justify-between', 'gap-2')
    expect(header).toContainElement(screen.getByTestId('add-time-period'))
    expect(controls).toHaveClass('mt-2', 'grid', 'grid-cols-1', 'sm:grid-cols-2')
    expect(controls).toContainElement(screen.getByTestId('time-pricing-timezone'))
    expect(controls).toContainElement(screen.getByTestId('time-pricing-day-scope'))
    expect(screen.getByTestId('time-pricing-timezone').querySelector('.w-full')).not.toBeNull()
    expect(screen.getByTestId('time-pricing-day-scope').querySelector('.w-full')).not.toBeNull()
    await click(screen.getByTestId('add-time-period'))
    expect(update).toHaveBeenLastCalledWith({ ...value, periods: [...value.periods, { start_time: '', end_time: '', multiplier: '1.00' }] })

    const start = screen.getByLabelText('admin.channels.form.startTime')
    const end = screen.getByLabelText('admin.channels.form.endTime')
    await type(start, '24:00:00')
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ periods: [{ ...value.periods[0], start_time: '00:00:00' }] }))
    await type(end, '12：30：00')
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ periods: [{ ...value.periods[0], end_time: '12:30:00' }] }))

    const multiplier = screen.getByLabelText('admin.channels.form.multiplier')
    await act(async () => { fireEvent.blur(multiplier, { target: { value: '1.5' } }) })
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ periods: [{ ...value.periods[0], multiplier: '1.50' }] }))
    await act(async () => { fireEvent.blur(multiplier, { target: { value: '1.50' } }) })
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ periods: [{ ...value.periods[0], multiplier: '1.50' }] }))
    await act(async () => { fireEvent.blur(multiplier, { target: { value: '0' } }) })
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ periods: [{ ...value.periods[0], multiplier: '1.50' }] }))

    await click(screen.getByTestId('remove-time-period-0'))
    expect(update).toHaveBeenLastCalledWith({ ...value, periods: [] })

    const dayScope = within(screen.getByTestId('time-pricing-day-scope')).getByRole('combobox')
    await chooseSelectOption(dayScope, 'admin.channels.form.timePricingWeekdaysOnly')
    expect(update).toHaveBeenLastCalledWith({ ...value, weekdays_only: true })

    const timezone = within(screen.getByTestId('time-pricing-timezone')).getByRole('combobox')
    await click(timezone)
    const search = document.querySelector<HTMLInputElement>('.select-search-input')!
    await change(search, 'Europe/London')
    const option = await screen.findByRole('option', { name: /^Europe\/London \(/ })
    await click(option)
    expect(update).toHaveBeenLastCalledWith({ ...value, timezone: 'Europe/London' })
  })

  it('supports creating a custom timezone and hides period rows when empty', async () => {
    const update = vi.fn()
    render(<TimePricingSection modelValue={{ ...createDefaultTimePricingForm(), periods: [] }} onUpdateModelValue={update} />)
    expect(screen.queryByLabelText('admin.channels.form.startTime')).toBeNull()
    const timezone = within(screen.getByTestId('time-pricing-timezone')).getByRole('combobox')
    await click(timezone)
    await change(document.querySelector<HTMLInputElement>('.select-search-input')!, 'Mars/Base')
    const option = await screen.findByRole('option', { name: /Mars\/Base/ })
    await click(option)
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ timezone: 'Mars/Base' }))
  })
})

describe('ModelTagInput', () => {
  it('adds trimmed unique models with Enter/Tab/blur and removes them', async () => {
    const update = vi.fn()
    const { rerender } = render(<ModelTagInput models={[]} placeholder="models" onUpdateModels={update} platform="openai" />)
    const input = screen.getByPlaceholderText('models')
    await change(input, '  gpt-5  ')
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }) })
    expect(update).toHaveBeenLastCalledWith(['gpt-5'])
    await change(input, 'claude')
    await act(async () => { fireEvent.keyDown(input, { key: 'Tab' }) })
    expect(update).toHaveBeenLastCalledWith(['claude'])
    await change(input, 'other')
    await act(async () => { fireEvent.blur(input) })
    expect(update).toHaveBeenLastCalledWith(['other'])
    rerender(<ModelTagInput models={['a', 'b']} onUpdateModels={update} />)
    const typed = screen.getByRole('textbox')
    await change(typed, 'a')
    await act(async () => { fireEvent.keyDown(typed, { key: 'Enter' }) })
    expect(update).toHaveBeenLastCalledWith(['other'])
    expect(typed).toHaveValue('')
    expect(screen.queryByPlaceholderText('models')).toBeNull()
    await act(async () => { fireEvent.keyDown(typed, { key: 'Delete' }) })
    expect(update).toHaveBeenLastCalledWith(['a'])
    await click(screen.getAllByRole('button')[0]!)
    expect(update).toHaveBeenLastCalledWith(['b'])
  })

  it.each([false, true])('allows leaving an empty input with Tab (shift: %s)', (shiftKey) => {
    const update = vi.fn()
    render(<ModelTagInput models={['gpt-4o']} onUpdateModels={update} />)
    const input = screen.getByRole('textbox')
    expect(fireEvent.keyDown(input, { key: 'Tab', shiftKey })).toBe(true)
    expect(update).not.toHaveBeenCalled()
  })

  it('allows leaving a whitespace-only input', async () => {
    const update = vi.fn()
    render(<ModelTagInput models={[]} onUpdateModels={update} />)
    const input = screen.getByRole('textbox')
    await change(input, '   ')
    expect(fireEvent.keyDown(input, { key: 'Tab' })).toBe(true)
    expect(update).not.toHaveBeenCalled()
  })

  it('still commits a pending model with Tab, then allows the next Tab to leave', async () => {
    const update = vi.fn()
    const { rerender } = render(<ModelTagInput models={['gpt-4o']} onUpdateModels={update} />)
    const input = screen.getByRole('textbox')
    await change(input, 'gpt-4.1')
    expect(fireEvent.keyDown(input, { key: 'Tab' })).toBe(false)
    expect(update).toHaveBeenLastCalledWith(['gpt-4o', 'gpt-4.1'])
    expect(input).toHaveValue('')
    rerender(<ModelTagInput models={['gpt-4o', 'gpt-4.1']} onUpdateModels={update} />)
    expect(fireEvent.keyDown(input, { key: 'Tab' })).toBe(true)
  })

  it('handles batch paste, deduplicates and ignores empty input', async () => {
    const update = vi.fn()
    render(<ModelTagInput models={['a']} onUpdateModels={update} platform="openai" />)
    const input = screen.getByRole('textbox')
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }) })
    expect(update).not.toHaveBeenCalled()
    await act(async () => { fireEvent.paste(input, { clipboardData: { getData: () => ' a, b\nc; d,, ' } }) })
    expect(update).toHaveBeenLastCalledWith(['a', 'b', 'c', 'd'])
    await act(async () => { fireEvent.paste(input, { clipboardData: { getData: () => ' , ; ' } }) })
    expect(update).toHaveBeenCalledTimes(1)
    await act(async () => { fireEvent.keyDown(input, { key: 'Backspace' }) })
    expect(update).toHaveBeenLastCalledWith([])
  })
})

function CardHarness({ initial, onChange, onRemove, onSplit, ...props }: {
  initial: PricingFormEntry
  onChange?: (entry: PricingFormEntry) => void
  onRemove?: () => void
  onSplit?: (models: string[]) => void
  platform?: string
  hideTokenIntervals?: boolean
  enableTimePricing?: boolean
  enableTierMultipliers?: boolean
  autoFillPricing?: boolean
  splitNewModels?: boolean
  sellingRates?: ReactNode
  children?: ReactNode
}) {
  const [value, setValue] = useState(initial)
  const update = (next: PricingFormEntry) => { setValue(next); onChange?.(next) }
  return <PricingEntryCard entry={value} onUpdate={update} onRemove={onRemove} onSplit={onSplit} {...props} />
}

const clickHeader = async (container: HTMLElement) => { await click(container.querySelector('.cursor-pointer')!) }
const removeTag = (container: HTMLElement, model: string) => {
  const tag = Array.from(container.querySelectorAll('span')).find(node => node.textContent?.trim() === model && node.querySelector('button'))
  if (!tag) throw new Error(`model tag ${model} not found`)
  fireEvent.click(tag.querySelector('button')!)
}

describe('PricingEntryCard', () => {
  it('collapses existing models, expands on header click, and removes without toggling collapse', async () => {
    const update = vi.fn()
    const remove = vi.fn()
    const { container } = render(<PricingEntryCard entry={entry({ models: ['a', 'b', 'c', 'd'] })} onUpdate={update} onRemove={remove} />)
    expect(screen.getByText('+1')).toBeInTheDocument()
    expect(container.querySelector('.collapsible-content')).toHaveClass('collapsible-content--collapsed')
    await click(container.querySelector('.cursor-pointer')!)
    expect(container.querySelector('.collapsible-content')).not.toHaveClass('collapsible-content--collapsed')
    await click(container.querySelector('.cursor-pointer')!)
    expect(container.querySelector('.collapsible-content')).toHaveClass('collapsible-content--collapsed')
    await click(container.querySelector('button.flex-shrink-0')!)
    expect(remove).toHaveBeenCalledOnce()
    expect(container.querySelector('.collapsible-content')).toHaveClass('collapsible-content--collapsed')
  })

  it('shows the empty-model hint when collapsed and adds/updates/removes token intervals and tier multipliers', async () => {
    const update = vi.fn()
    const { container } = render(<CardHarness initial={entry()} platform="openai" enableTierMultipliers onChange={update} />)
    await clickHeader(container)
    expect(screen.getByText('admin.channels.form.noModels')).toBeInTheDocument()
    expect(screen.getByText('admin.channels.form.ultrafastMultiplier')).toBeInTheDocument()
    await type(screen.getAllByPlaceholderText('admin.channels.form.pricePlaceholder')[0]!, '2')
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ input_price: '2' }))
    await click(screen.getByRole('button', { name: /admin.channels.form.addInterval/ }))
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ intervals: [expect.objectContaining({ min_tokens: 0, sort_order: 0 })] }))
    const minTokens = document.querySelector<HTMLInputElement>('.pricing-interval-grid input[type="number"]')!
    await type(minTokens, '128')
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ intervals: [expect.objectContaining({ min_tokens: 128 })] }))
    const removeInterval = screen.getAllByRole('button').find(button => button.className.includes('mt-4'))!
    await click(removeInterval)
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ intervals: [] }))
    await type(screen.getAllByPlaceholderText('admin.channels.form.multiplierPlaceholder')[0]!, '2')
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ fast_multiplier: '2' }))
  })

  it('hides ultrafast multipliers on non-OpenAI platforms', () => {
    render(<CardHarness initial={entry({ models: ['a'] })} platform="anthropic" enableTierMultipliers />)
    expect(screen.queryByText('admin.channels.form.ultrafastMultiplier')).toBeNull()
  })

  it('renders per-request and image/video tiers with prefilled labels and emits changes', async () => {
    const update = vi.fn()
    const { unmount } = render(<CardHarness initial={entry({ billing_mode: 'per_request' })} onChange={update} />)
    expect(screen.getByText('admin.channels.form.noTiersYet')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: /admin.channels.form.addTier/ }))
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ intervals: [expect.objectContaining({ sort_order: 0 })] }))
    unmount()

    const imageUpdate = vi.fn()
    const image = render(<CardHarness initial={entry({ billing_mode: 'image' })} onChange={imageUpdate} />)
    expect(screen.getByText('admin.channels.form.imageTiers')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: /admin.channels.form.addTier/ }))
    expect(imageUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ intervals: [expect.objectContaining({ tier_label: '1K' })] }))
    await click(screen.getByRole('button', { name: /admin.channels.form.addTier/ }))
    expect(imageUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ intervals: [expect.anything(), expect.objectContaining({ tier_label: '2K' })] }))
    image.unmount()

    const videoUpdate = vi.fn()
    render(<CardHarness initial={entry({ billing_mode: 'video' })} onChange={videoUpdate} />)
    expect(screen.getByText('admin.channels.form.defaultVideoPrice')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: /admin.channels.form.addTier/ }))
    expect(videoUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ intervals: [expect.objectContaining({ tier_label: '480p' })] }))
  })

  it('changes billing mode while clearing intervals and time periods', async () => {
    const update = vi.fn()
    const model = entry({ models: ['gpt-5'], intervals: [interval()], time_pricing: { timezone: 'UTC', weekdays_only: true, periods: [{ start_time: '09:00:00', end_time: '12:00:00', multiplier: '2.00' }] } })
    render(<CardHarness initial={model} onChange={update} />)
    await chooseSelectOption(document.querySelector('.select-trigger')!, 'admin.channels.billingMode.perRequest')
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({
      billing_mode: 'per_request', intervals: [], time_pricing: { timezone: 'UTC', weekdays_only: true, periods: [] },
    }))
  })

  it('renders time pricing and forwards updates only when enabled', async () => {
    const update = vi.fn()
    const model = entry({ models: ['gpt-5'] })
    const { unmount } = render(<CardHarness initial={model} onChange={update} />)
    expect(screen.queryByText('admin.channels.form.timePricing')).toBeNull()
    unmount()
    render(<CardHarness initial={model} onChange={update} enableTimePricing />)
    expect(screen.getByText('admin.channels.form.timePricing')).toBeInTheDocument()
    await click(screen.getByTestId('add-time-period'))
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ time_pricing: { ...model.time_pricing, periods: [{ start_time: '', end_time: '', multiplier: '1.00' }] } }))
  })

  it.each(['token', 'per_request', 'image', 'video'] as const)('supports every reasoning level for %s pricing and account statistics', billingMode => {
    const { container } = render(<PricingEntryCard entry={entry({ billing_mode: billingMode })} />)
    expect(Array.from(container.querySelectorAll('[data-reasoning-effort]')).map(input => input.getAttribute('data-reasoning-effort')))
      .toEqual(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])
  })

  it('updates reasoning effort multipliers, clears them and reports invalid values', async () => {
    const update = vi.fn()
    const { container } = render(<CardHarness initial={entry({ models: ['gpt-5'], reasoning_effort_multipliers: { high: '2' } })} onChange={update} />)
    const high = container.querySelector<HTMLInputElement>('[data-reasoning-effort="high"]')!
    expect(high).toHaveValue(2)
    await type(high, '')
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ reasoning_effort_multipliers: null }))
    await type(high, '3')
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ reasoning_effort_multipliers: { high: '3' } }))
    await type(high, '0')
    expect(screen.getByRole('alert')).toHaveTextContent('admin.channels.form.reasoningEffortMultiplierPositive')
    expect(high).toHaveAttribute('aria-invalid', 'true')
    await click(screen.getByRole('button', { name: 'admin.channels.form.clearReasoningEffortMultipliers' }))
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ reasoning_effort_multipliers: null }))
  })

  it('auto-fills a priced reference for an added model and shows matched source metadata', async () => {
    channels.getModelDefaultPricing.mockResolvedValue(reference({ matched_model: 'gpt-5-2025' }))
    const update = vi.fn()
    render(<CardHarness initial={entry()} platform="openai" onChange={update} />)
    const input = screen.getByPlaceholderText('admin.channels.form.modelsPlaceholder')
    await type(input, 'gpt-5')
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }) })
    await vi.waitFor(() => expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ models: ['gpt-5'], input_price: 2 })))
    expect(channels.getModelDefaultPricing).toHaveBeenCalledWith('openai', 'gpt-5')
    expect(screen.getByTestId('pricing-lookup-source')).toHaveTextContent('admin.channels.form.pricingLookupSourceCatalog（gpt-5-2025）')
  })

  it('shows manual/unsupported reference state, retries empty field fill, and handles lookup errors', async () => {
    const update = vi.fn()
    const manualRef = reference({ status: 'manual_required', pricing: null, reason_code: 'missing' })
    const view = render(<CardHarness initial={{ ...entry({ models: ['gpt-5'] }), reference: manualRef }} platform="openai" onChange={update} />)
    await clickHeader(view.container)
    expect(screen.getByTestId('pricing-lookup-status')).toHaveTextContent('admin.channels.form.pricingLookupManualRequired')
    channels.getModelDefaultPricing.mockResolvedValueOnce({ ...reference(), pricing: pricedCard, intervals: [] })
    await click(screen.getByTestId('pricing-lookup-retry'))
    await vi.waitFor(() => expect(update).toHaveBeenCalledWith(expect.objectContaining({ input_price: 2, output_price: 10 })))
    expect(screen.getByTestId('pricing-lookup-source')).toBeInTheDocument()
    view.unmount()

    const errorUpdate = vi.fn()
    channels.getModelDefaultPricing.mockRejectedValueOnce(new Error('offline'))
    const second = render(<CardHarness initial={{ ...entry({ models: ['gpt-5'] }), reference: manualRef }} platform="openai" onChange={errorUpdate} />)
    await clickHeader(second.container)
    await click(screen.getByTestId('pricing-lookup-retry'))
    await vi.waitFor(() => expect(screen.getByTestId('pricing-lookup-status')).toHaveTextContent('admin.channels.form.pricingLookupError'))
    expect(errorUpdate).not.toHaveBeenCalled()
    second.unmount()

    const unsupported = render(<CardHarness initial={{ ...entry({ models: ['gpt-5'] }), reference: reference({ status: 'unsupported_unit', pricing: null, reason_code: 'tts' }) }} platform="openai" />)
    await clickHeader(unsupported.container)
    expect(screen.getByTestId('pricing-lookup-status')).toHaveTextContent('admin.channels.form.pricingLookupUnsupportedUnit')
  })

  it('renders priced reference source hints and suppresses manual state when a price already exists', () => {
    const { rerender } = render(<PricingEntryCard entry={{ ...entry({ models: ['gpt-5'] }), reference: reference({ source: 'builtin_fallback', matched_model: 'gpt-5' }) }} platform="openai" />)
    expect(screen.getByTestId('pricing-lookup-source')).toHaveTextContent('admin.channels.form.pricingLookupSourceFallback')
    rerender(<PricingEntryCard entry={{ ...entry({ models: ['gpt-5'] }), reference: reference({ source: 'proxy_reference', matched_model: 'other' }) }} platform="openai" />)
    expect(screen.getByTestId('pricing-lookup-source')).toHaveTextContent('admin.channels.form.pricingLookupSourceProxy（other）')
    rerender(<PricingEntryCard entry={{ ...entry({ models: ['gpt-5'] }), reference: reference({ source: 'unknown', matched_model: 'gpt-5' }) }} platform="openai" />)
    expect(screen.getByTestId('pricing-lookup-source')).toHaveTextContent('admin.channels.form.pricingLookupSourceNone')
    rerender(<PricingEntryCard entry={{ ...entry({ models: ['gpt-5'], input_price: 1 }), reference: reference({ status: 'manual_required', pricing: null, reason_code: 'x' }) }} platform="openai" />)
    expect(screen.queryByTestId('pricing-lookup-status')).toBeNull()
  })

  it('ignores stale pricing lookups when the primary model is replaced twice', async () => {
    const first = deferred<ReturnType<typeof reference>>()
    const second = deferred<ReturnType<typeof reference>>()
    channels.getModelDefaultPricing.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const update = vi.fn()
    const { container } = render(<CardHarness initial={entry({ models: ['a'] })} platform="openai" onChange={update} />)
    await clickHeader(container)
    const input = container.querySelector<HTMLInputElement>('input[type="text"]')!
    await act(async () => { removeTag(container, 'a') })
    await type(input, 'b')
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }) })
    await act(async () => { removeTag(container, 'b') })
    await type(input, 'c')
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }) })
    expect(channels.getModelDefaultPricing).toHaveBeenCalledTimes(2)
    await act(async () => second.resolve(reference({ model: 'c', matched_model: 'c' })))
    await vi.waitFor(() => expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ models: ['c'], input_price: 2 })))
    await act(async () => first.resolve(reference({ model: 'b', matched_model: 'b', pricing: { ...pricedCard, input_price: 9e-6 } })))
    expect(update).not.toHaveBeenCalledWith(expect.objectContaining({ models: ['b'], input_price: 9 }))
  })

  it('preserves prices when auto-fill is disabled and clears stale reference data when it is enabled', async () => {
    const groupUpdate = vi.fn()
    const group = render(<CardHarness initial={entry({ models: ['old'], input_price: 9 })} platform="openai" autoFillPricing={false} onChange={groupUpdate} />)
    await clickHeader(group.container)
    await act(async () => { removeTag(group.container, 'old') })
    expect(groupUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ models: [], input_price: 9 }))
    group.unmount()

    channels.getModelDefaultPricing.mockResolvedValue(reference({ model: 'new', matched_model: 'new' }))
    const update = vi.fn()
    const model = entry({ models: ['old'], input_price: 9, fast_multiplier: 2, intervals: [interval()], reasoning_effort_multipliers: { high: 2 } })
    const view = render(<CardHarness initial={model} platform="openai" onChange={update} />)
    await clickHeader(view.container)
    await act(async () => { removeTag(view.container, 'old') })
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      models: [], input_price: null, fast_multiplier: null, intervals: [], reasoning_effort_multipliers: null,
    }))
    const input = view.container.querySelector<HTMLInputElement>('input[type="text"]')!
    await type(input, 'new')
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }) })
    await vi.waitFor(() => expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ models: ['new'], input_price: 2 })))
  })

  it('splits extra pasted models, or keeps them together when splitting is disabled', async () => {
    const onSplit = vi.fn()
    const update = vi.fn()
    const view = render(<CardHarness initial={entry({ models: ['old'] })} platform="openai" onSplit={onSplit} onChange={update} />)
    await clickHeader(view.container)
    const input = view.container.querySelector<HTMLInputElement>('input[type="text"]')!
    await act(async () => { fireEvent.paste(input, { clipboardData: { getData: () => 'new1, new2, new3' } }) })
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ models: ['old', 'new1'] }))
    expect(onSplit).toHaveBeenCalledWith(['new2', 'new3'])
    view.unmount()

    const noSplit = vi.fn()
    const update2 = vi.fn()
    const second = render(<CardHarness initial={entry({ models: ['old'] })} platform="openai" splitNewModels={false} onSplit={noSplit} onChange={update2} />)
    await clickHeader(second.container)
    const input2 = second.container.querySelector<HTMLInputElement>('input[type="text"]')!
    await act(async () => { fireEvent.paste(input2, { clipboardData: { getData: () => 'new1, new2' } }) })
    expect(update2).toHaveBeenLastCalledWith(expect.objectContaining({ models: ['old', 'new1', 'new2'] }))
    expect(noSplit).not.toHaveBeenCalled()
  })

  it('keeps custom effort multipliers when adding a first model to an empty rule', async () => {
    channels.getModelDefaultPricing.mockResolvedValue(reference())
    const update = vi.fn()
    render(<CardHarness initial={entry({ models: [], reasoning_effort_multipliers: { high: '2' } })} platform="openai" onChange={update} />)
    const input = screen.getByPlaceholderText('admin.channels.form.modelsPlaceholder')
    await type(input, 'gpt-5')
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }) })
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ models: ['gpt-5'], reasoning_effort_multipliers: { high: '2' } }))
    expect(channels.getModelDefaultPricing).not.toHaveBeenCalled()
  })

  it('renders supplied selling rates or children and ignores empty updates', async () => {
    const { rerender } = render(<PricingEntryCard entry={entry({ models: ['a'] })} sellingRates={<div>selling rates</div>}><div>child</div></PricingEntryCard>)
    await click(screen.getAllByText('a')[0]!)
    expect(screen.getByText('selling rates')).toBeInTheDocument()
    expect(screen.queryByText('child')).toBeNull()
    rerender(<PricingEntryCard entry={entry({ models: ['a'] })}><div>child</div></PricingEntryCard>)
    expect(screen.getByText('child')).toBeInTheDocument()
  })

  it('skips auto-fill for an added model without a platform and emits only the model update', async () => {
    const update = vi.fn()
    render(<CardHarness initial={entry()} onChange={update} />)
    const input = screen.getByPlaceholderText('admin.channels.form.modelsPlaceholder')
    await type(input, 'gpt-5')
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }) })
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ models: ['gpt-5'] }))
    expect(channels.getModelDefaultPricing).not.toHaveBeenCalled()
  })
})
