import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PricingEntryCard from '../PricingEntryCard'
import TimePricingSection from '../TimePricingSection'
import { createDefaultTimePricingForm, type PricingFormEntry } from '../types'

const channels = vi.hoisted(() => ({ getModelDefaultPricing: vi.fn() }))
vi.mock('@/api/admin/channels', () => ({ default: channels }))
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return { ...actual, useI18n: () => ({ t: (key: string) => key, te: () => false, locale: { value: 'en' } }) }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const type = async (element: Element, value: string) => { await act(async () => { fireEvent.input(element, { target: { value } }) }) }
const blur = async (element: Element, value: string) => { await act(async () => { fireEvent.blur(element, { target: { value } }) }) }

const entry = (over: Partial<PricingFormEntry> = {}): PricingFormEntry => ({
  models: [], billing_mode: 'token', input_price: null, output_price: null, cache_write_price: null,
  cache_read_price: null, fast_multiplier: null, flex_multiplier: null, ultrafast_multiplier: null,
  reasoning_effort_multipliers: null, image_input_price: null, image_output_price: null, per_request_price: null,
  intervals: [], time_pricing: createDefaultTimePricingForm(), ...over,
})

const timeValue = (multiplier = '2.00') => ({
  timezone: 'Asia/Shanghai', weekdays_only: false, periods: [{ start_time: '09:00:00', end_time: '12:00:00', multiplier }],
})

beforeEach(() => { vi.clearAllMocks() })

describe('TimePricingSection parity', () => {
  it('uses locale-independent 24-hour second inputs', () => {
    render(<TimePricingSection modelValue={timeValue()} onUpdateModelValue={vi.fn()} />)
    const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[inputmode="numeric"]'))
    expect(inputs).toHaveLength(2)
    for (const input of inputs) {
      expect(input.getAttribute('type')).toBe('text')
      expect(input.getAttribute('maxlength')).toBe('8')
      expect(input.getAttribute('placeholder')).toBe('HH:mm:ss')
    }
  })

  it.each(['1e2', '.5'])('keeps invalid multiplier %s unchanged on blur', async invalid => {
    const update = vi.fn()
    render(<TimePricingSection modelValue={timeValue(invalid)} onUpdateModelValue={update} />)
    const multiplier = screen.getByLabelText('admin.channels.form.multiplier')
    await blur(multiplier, invalid)
    expect(update).not.toHaveBeenCalled()
  })

  it('uses unique input ids across component instances', () => {
    const value = timeValue()
    render(<><TimePricingSection modelValue={value} onUpdateModelValue={vi.fn()} /><TimePricingSection modelValue={value} onUpdateModelValue={vi.fn()} /></>)
    const ids = Array.from(document.querySelectorAll('input')).map(input => input.getAttribute('id'))
    expect(ids).toHaveLength(6)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('PricingEntryCard parity', () => {
  it('hides time pricing for non-token pricing even when explicitly enabled', () => {
    render(<PricingEntryCard entry={entry({ billing_mode: 'per_request' })} enableTimePricing />)
    expect(screen.queryByText('admin.channels.form.timePricing')).toBeNull()
  })

  it('shows Fast and Flex controls only when explicitly enabled', () => {
    const hidden = render(<PricingEntryCard entry={entry()} />)
    expect(hidden.container.textContent).not.toContain('admin.channels.form.fastMultiplier')
    hidden.unmount()
    const shown = render(<PricingEntryCard entry={entry()} enableTierMultipliers />)
    expect(shown.container.textContent).toContain('admin.channels.form.fastMultiplier')
    expect(shown.container.textContent).toContain('admin.channels.form.flexMultiplier')
    expect(shown.container.textContent).toContain('admin.channels.form.reasoningEffortMultipliers')
  })

  it('does not assign a model-specific multiplier to Fable', () => {
    render(<PricingEntryCard entry={entry({ models: ['claude-fable-5-1'] })} />)
    const max = document.querySelector<HTMLInputElement>('[data-reasoning-effort="max"]')!
    expect(max.value).toBe('')
    expect(max.getAttribute('placeholder')).toBe('admin.channels.form.reasoningEffortMultiplierDefault')
  })

  it('does not overwrite prices when appending a model to an entry that already has one', async () => {
    const update = vi.fn()
    render(<PricingEntryCard entry={entry({ models: ['claude-opus-4-7'] })} platform="anthropic" onUpdate={update} />)
    const input = document.querySelector<HTMLInputElement>('input[type="text"]')!
    await type(input, 'claude-opus-4-8')
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }) })
    expect(channels.getModelDefaultPricing).not.toHaveBeenCalled()
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ models: ['claude-opus-4-7', 'claude-opus-4-8'] }))
    for (const call of update.mock.calls) {
      expect(call[0].input_price).toBeNull()
      expect(call[0].output_price).toBeNull()
      expect(call[0].cache_write_price).toBeNull()
      expect(call[0].cache_read_price).toBeNull()
    }
  })

  it('keeps manual prices untouched when a model is appended', async () => {
    const update = vi.fn()
    render(<PricingEntryCard entry={entry({ models: ['claude-opus-4-7'], input_price: '1.5' })} platform="anthropic" onUpdate={update} />)
    const input = document.querySelector<HTMLInputElement>('input[type="text"]')!
    await type(input, 'claude-opus-4-8')
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }) })
    expect(channels.getModelDefaultPricing).not.toHaveBeenCalled()
    for (const call of update.mock.calls) expect(call[0].input_price).toBe('1.5')
  })

  it('hides the ultrafast multiplier row when tier multipliers are disabled', () => {
    render(<PricingEntryCard entry={entry({ models: ['gpt-6-astra'] })} platform="openai" enableTierMultipliers={false} />)
    expect(screen.queryByText('admin.channels.form.ultrafastMultiplier')).toBeNull()
  })

  it('emits the parsed ultrafast multiplier and clears it to null', async () => {
    const update = vi.fn()
    render(<PricingEntryCard entry={entry({ models: ['gpt-6-astra'] })} platform="openai" enableTierMultipliers onUpdate={update} />)
    const label = screen.getByText('admin.channels.form.ultrafastMultiplier')
    const input = label.parentElement!.querySelector('input')!
    await type(input, '1.5')
    expect(update.mock.calls.at(-1)![0].ultrafast_multiplier).toBe('1.5')
    await type(input, '')
    expect(update.mock.calls.at(-1)![0].ultrafast_multiplier).toBeNull()
  })

  it('keeps fast and flex multipliers independent from ultrafast', () => {
    render(<PricingEntryCard entry={entry({ models: ['gpt-6-astra'], fast_multiplier: '2.5', flex_multiplier: '0.4', ultrafast_multiplier: '3' })} platform="openai" enableTierMultipliers />)
    const labels = Array.from(document.querySelectorAll('label')).map(label => label.textContent)
    expect(labels).toContain('admin.channels.form.fastMultiplier')
    expect(labels).toContain('admin.channels.form.flexMultiplier')
    expect(labels).toContain('admin.channels.form.ultrafastMultiplier')
    const label = screen.getByText('admin.channels.form.ultrafastMultiplier')
    expect(label.parentElement!.querySelector<HTMLInputElement>('input')!.value).toBe('3')
  })
})
