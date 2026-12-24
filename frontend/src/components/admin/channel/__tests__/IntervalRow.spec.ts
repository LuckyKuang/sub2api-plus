import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import IntervalRow from '../IntervalRow.vue'
import type { IntervalFormEntry } from '../types'

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}))

const baseInterval: IntervalFormEntry = {
  min_tokens: 0,
  max_tokens: null,
  tier_label: '',
  input_price: null,
  output_price: null,
  cache_write_price: null,
  cache_write_1h_price: null,
  cache_write_12h_price: null,
  cache_read_price: null,
  input_multiplier: null,
  output_multiplier: null,
  cache_write_multiplier: null,
  cache_read_multiplier: null,
  per_request_price: null,
  sort_order: 0,
}

const priceFields: Array<keyof IntervalFormEntry> = [
  'input_price',
  'output_price',
  'cache_write_price',
  'cache_write_1h_price',
  'cache_write_12h_price',
  'cache_read_price',
  'input_multiplier',
  'output_multiplier',
  'cache_write_multiplier',
  'cache_read_multiplier',
  'per_request_price',
]

function mountRow(overrides: Partial<{ interval: Partial<IntervalFormEntry>; mode: 'token' | 'per_request' | 'image'; platform: string; enableMultipliers: boolean }> = {}) {
  return mount(IntervalRow, {
    props: {
      interval: { ...baseInterval, ...overrides.interval },
      mode: overrides.mode ?? 'token',
      platform: overrides.platform ?? 'anthropic',
      enableMultipliers: overrides.enableMultipliers ?? true,
    },
    global: { stubs: { Icon: true } },
  })
}

function inputByLabel(wrapper: ReturnType<typeof mountRow>, key: string) {
  const field = wrapper.findAll('div').find((item) => item.find('label').text().includes(key))
  if (!field) throw new Error(`field ${key} not found`)
  return field.get('input')
}

afterEach(() => {
  vi.clearAllMocks()
})

describe('IntervalRow pricing fields', () => {
  it('edits token interval bounds with integer parsing and null clearing', async () => {
    const wrapper = mountRow({ interval: { min_tokens: 10, max_tokens: 20 } })
    const min = inputByLabel(wrapper, 'admin.channels.form.minTokens')
    const max = inputByLabel(wrapper, 'admin.channels.form.maxTokens')

    await min.setValue('15')
    expect(wrapper.emitted('update')?.at(-1)).toEqual([expect.objectContaining({ min_tokens: 15, max_tokens: 20 })])

    await min.setValue('')
    expect(wrapper.emitted('update')?.at(-1)).toEqual([expect.objectContaining({ min_tokens: 0 })])

    await max.setValue('42')
    expect(wrapper.emitted('update')?.at(-1)).toEqual([expect.objectContaining({ max_tokens: 42 })])

    await max.setValue('')
    expect(wrapper.emitted('update')?.at(-1)).toEqual([expect.objectContaining({ max_tokens: null })])

    await max.setValue('not-a-number')
    expect(wrapper.emitted('update')?.at(-1)).toEqual([expect.objectContaining({ max_tokens: null })])
  })

  it('emits string prices as typed and clears empty values to null', async () => {
    const wrapper = mountRow({ interval: { input_price: '1.5' } })
    const inputPrice = inputByLabel(wrapper, 'admin.channels.form.inputPrice')
    await inputPrice.setValue('2.25')
    expect(wrapper.emitted('update')?.at(-1)).toEqual([expect.objectContaining({ input_price: '2.25' })])

    await inputPrice.setValue('')
    expect(wrapper.emitted('update')?.at(-1)).toEqual([expect.objectContaining({ input_price: null })])

    const outputPrice = inputByLabel(wrapper, 'admin.channels.form.outputPrice')
    await outputPrice.setValue('3')
    expect(wrapper.emitted('update')?.at(-1)).toEqual([expect.objectContaining({ output_price: '3' })])
  })

  it('shows provider-specific cache write prices', async () => {
    const anthropic = mountRow({ platform: 'anthropic' })
    expect(anthropic.text()).toContain('admin.channels.form.cacheWrite5mPriceShort')
    expect(anthropic.text()).toContain('admin.channels.form.cacheWrite1hPriceShort')
    expect(anthropic.text()).not.toContain('admin.channels.form.cacheWrite30mPrice')
    expect(anthropic.text()).not.toContain('admin.channels.form.cacheWrite12hPriceShort')

    const openai = mountRow({ platform: 'openai' })
    expect(openai.text()).toContain('admin.channels.form.cacheWrite30mPrice')
    expect(openai.text()).toContain('admin.channels.form.cacheWrite12hPriceShort')
    expect(openai.text()).not.toContain('admin.channels.form.cacheWrite1hPriceShort')

    const cacheWrite1h = inputByLabel(anthropic, 'admin.channels.form.cacheWrite1hPriceShort')
    await cacheWrite1h.setValue('0.5')
    expect(anthropic.emitted('update')?.at(-1)).toEqual([expect.objectContaining({ cache_write_1h_price: '0.5' })])

    const cacheWrite12h = inputByLabel(openai, 'admin.channels.form.cacheWrite12hPriceShort')
    await cacheWrite12h.setValue('0.75')
    expect(openai.emitted('update')?.at(-1)).toEqual([expect.objectContaining({ cache_write_12h_price: '0.75' })])

    const cacheRead = inputByLabel(openai, 'admin.channels.form.cacheReadPriceShort')
    await cacheRead.setValue('0.1')
    expect(openai.emitted('update')?.at(-1)).toEqual([expect.objectContaining({ cache_read_price: '0.1' })])
  })

  it('shows multipliers only when enabled and emits each multiplier field', async () => {
    const disabled = mountRow({ enableMultipliers: false })
    expect(disabled.text()).not.toContain('admin.channels.form.inputMultiplier')

    const enabled = mountRow({ enableMultipliers: true })
    for (const [labelKey, field] of [
      ['admin.channels.form.inputMultiplier', 'input_multiplier'],
      ['admin.channels.form.outputMultiplier', 'output_multiplier'],
      ['admin.channels.form.cacheWriteMultiplier', 'cache_write_multiplier'],
      ['admin.channels.form.cacheReadMultiplier', 'cache_read_multiplier'],
    ] as const) {
      const input = inputByLabel(enabled, labelKey)
      await input.setValue('2')
      expect(enabled.emitted('update')?.at(-1)).toEqual([expect.objectContaining({ [field]: '2' })])
    }

    await inputByLabel(enabled, 'admin.channels.form.inputMultiplier').setValue('')
    expect(enabled.emitted('update')?.at(-1)).toEqual([expect.objectContaining({ input_multiplier: null })])
  })

  it('marks the row invalid only when every price field is empty', async () => {
    const empty = mountRow({ interval: {} })
    expect(empty.classes()).toContain('border-red-400')
    expect(empty.findAll('.text-red-500')).toHaveLength(2)

    for (const field of priceFields) {
      const blank = mountRow({ interval: { [field]: '' } })
      expect(blank.classes()).toContain('border-red-400')
      const filled = mountRow({ interval: { [field]: '1' } })
      expect(filled.classes()).not.toContain('border-red-400')
      filled.unmount()
      blank.unmount()
    }
    empty.unmount()
  })

  it('renders per-request and image tiers and edits their fields', async () => {
    const perRequest = mountRow({ mode: 'per_request', interval: { tier_label: 'standard' } })
    expect(perRequest.text()).toContain('admin.channels.form.tierLabel')
    expect(perRequest.text()).toContain('admin.channels.form.perRequestPrice')
    expect(perRequest.get('input[type="text"]').attributes('placeholder')).toBe('')
    await perRequest.get('input[type="text"]').setValue('premium')
    expect(perRequest.emitted('update')?.at(-1)).toEqual([expect.objectContaining({ tier_label: 'premium' })])

    const image = mountRow({ mode: 'image' })
    expect(image.text()).toContain('admin.channels.form.resolution')
    expect(image.get('input[type="text"]').attributes('placeholder')).toBe('1K / 2K / 4K / 8K')
    const price = inputByLabel(image, 'admin.channels.form.perRequestPrice')
    await price.setValue('0.04')
    expect(image.emitted('update')?.at(-1)).toEqual([expect.objectContaining({ per_request_price: '0.04' })])
    await price.setValue('')
    expect(image.emitted('update')?.at(-1)).toEqual([expect.objectContaining({ per_request_price: null })])
  })

  it('emits remove when the row delete control is clicked', async () => {
    const wrapper = mountRow()
    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('remove')).toHaveLength(1)
  })
})
