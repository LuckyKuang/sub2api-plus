import { createRef, useState } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { BillingRatePolicyFields, type BillingRatePolicyFieldsHandle } from '../BillingRatePolicyFields'
import { billingRatePolicyError, cloneBillingRatePolicy } from '@/utils/billingRate'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
const typeText = async (element: Element, value: string) => { await act(async () => { fireEvent.input(element, { target: { value } }) }) }
const chooseOption = async (trigger: Element, name: string | RegExp) => {
  await click(trigger)
  await click(await screen.findByRole('option', { name }))
}

describe('group billing rate policy parity', () => {
  it('rejects ambiguous, invalid and duplicated rules independently of the resolver', () => {
    const policy = (model: string, multiplier = 1) => ({ platform_multipliers: {}, model_multipliers: [{ platform: 'openai', model, multiplier }] })
    expect(billingRatePolicyError(policy('gpt-*', 0))).toBeNull()
    expect(billingRatePolicyError(policy('*'))).toBeNull()
    expect(billingRatePolicyError(policy('gpt-*-mini'))).toBe('invalidModel')
    expect(billingRatePolicyError(policy(''))).toBe('invalidModel')
    expect(billingRatePolicyError(policy('g'.repeat(256)))).toBeNull()
    expect(billingRatePolicyError(policy('g'.repeat(257)))).toBe('invalidModel')
    expect(billingRatePolicyError(policy('模'.repeat(86)))).toBe('invalidModel')
    for (const model of [' gpt-5', 'gpt-5 ', 'gpt 5', 'gpt\t5', 'gpt\u00a05']) {
      expect(billingRatePolicyError(policy(model))).toBe('invalidModel')
    }
    expect(billingRatePolicyError(policy('gpt-5', -1))).toBe('invalidMultiplier')
    expect(billingRatePolicyError(policy('gpt-5', Infinity))).toBe('invalidMultiplier')
    expect(billingRatePolicyError({ platform_multipliers: {}, model_multipliers: [{ platform: 'grok', model: 'grok-video', multiplier: 1, billing_unit: 'video' }] })).toBe('invalidUnit')
    expect(billingRatePolicyError({ platform_multipliers: { unknown: 1 }, model_multipliers: [] })).toBe('invalidPlatform')
    expect(billingRatePolicyError({ platform_multipliers: {}, model_multipliers: [
      { platform: 'openai', model: 'GPT-5', multiplier: 1 },
      { platform: 'openai', model: 'gpt-5', multiplier: 2 },
    ] })).toBe('duplicateRule')
  })

  it('does not erase long-context overrides when cloning rate policies', () => {
    const source = {
      platform_multipliers: {}, model_multipliers: [],
      long_context_platforms: { openai: 0 },
      long_context_models: [{ platform: 'openai', model: 'model', threshold: 100, mode: 'prices' as const, input: 2, output: 3, cache_read: 0 }],
    }
    const clone = cloneBillingRatePolicy(source)
    clone.long_context_platforms!.openai = 200
    clone.long_context_models![0]!.cache_read = 5
    expect(source.long_context_platforms.openai).toBe(0)
    expect(source.long_context_models[0]!.cache_read).toBe(0)
  })

  it('offers every registered platform and removes a platform override to inherit the group rate', async () => {
    const onChange = vi.fn()
    render(<BillingRatePolicyFields value={{ platform_multipliers: { stepfun: 0 }, model_multipliers: [] }} onChange={onChange} platform="composite" idPrefix="test" />)
    expect(document.querySelector('[data-platform="stepfun"]')).toBeInTheDocument()
    expect(document.querySelector('[data-platform="cline"]')).toBeInTheDocument()
    const checkbox = document.querySelector<HTMLInputElement>('[data-platform="stepfun"] input[type="checkbox"]')!
    await click(checkbox)
    expect(onChange).toHaveBeenLastCalledWith({ platform_multipliers: {}, model_multipliers: [] })
  })

  it('keeps advanced and rate-only rules visible while exact model-card rules use the same policy', async () => {
    const policy = { platform_multipliers: {}, model_multipliers: [
      { platform: 'openai', model: 'a', multiplier: 2 },
      { platform: 'openai', model: 'a', billing_unit: 'image', multiplier: 3 },
      { platform: 'openai', model: 'a*', multiplier: 4 },
    ] }
    const view = render(<BillingRatePolicyFields value={policy} onChange={vi.fn()} platform="composite" idPrefix="test" showPlatforms={false} cardModelKeys={['openai:a']} />)
    expect(document.querySelector('#test-model-0-name')).toBeNull()
    expect(document.querySelector('#test-model-1-name')).not.toBeNull()
    expect(document.querySelector('#test-model-2-name')).not.toBeNull()
    view.rerender(<BillingRatePolicyFields value={policy} onChange={vi.fn()} platform="composite" idPrefix="test" showPlatforms={false} cardModelKeys={[]} />)
    expect(document.querySelector('#test-model-0-name')).not.toBeNull()
  })

  it('preserves unfinished model and invalid numeric drafts when the platform editor changes', async () => {
    const platformRef = createRef<BillingRatePolicyFieldsHandle>()
    const modelRef = createRef<BillingRatePolicyFieldsHandle>()
    let latest: Record<string, unknown> | undefined
    function Harness() {
      const [policy, setPolicyState] = useState<{ platform_multipliers: Record<string, number>; model_multipliers: Array<{ platform: string; model: string; multiplier: number; billing_unit?: string }> }>({ platform_multipliers: { openai: 1 }, model_multipliers: [] })
      const setPolicy = (next: typeof policy) => { latest = next; setPolicyState(next) }
      return <>
        <BillingRatePolicyFields ref={platformRef} value={policy} onChange={setPolicy} platform="openai" idPrefix="platform" showModels={false} />
        <BillingRatePolicyFields ref={modelRef} value={policy} onChange={setPolicy} platform="openai" idPrefix="model" showPlatforms={false} />
      </>
    }
    render(<Harness />)
    await click(screen.getAllByRole('button', { name: 'billingRates.editor.addModel' })[0]!)
    await typeText(document.querySelector('#platform-openai-rate')!, '1.2')
    expect(document.querySelector<HTMLInputElement>('#model-model-0-name')!.value).toBe('')
    expect(platformRef.current!.validate()).toBe(false)
    expect(modelRef.current!.validate()).toBe(false)
    await change(document.querySelector('#model-model-0-name')!, 'model-a')
    await typeText(document.querySelector('#model-model-0-rate')!, '')
    await typeText(document.querySelector('#platform-openai-rate')!, '1.3')
    expect(document.querySelector<HTMLInputElement>('#model-model-0-rate')!.value).toBe('')
    expect(document.querySelector<HTMLInputElement>('#model-model-0-name')!.value).toBe('model-a')
    expect(platformRef.current!.validate()).toBe(false)
    await typeText(document.querySelector('#model-model-0-rate')!, '1.5')
    expect(platformRef.current!.validate()).toBe(true)
    expect(modelRef.current!.validate()).toBe(true)
    expect(latest).toEqual({ platform_multipliers: { openai: 1.3 }, model_multipliers: [{ platform: 'openai', model: 'model-a', multiplier: 1.5 }] })
  })

  it('keeps a newly entered advanced rule visible when its model matches a price card', async () => {
    let latest: Record<string, unknown> | undefined
    function Harness() {
      const [policy, setPolicyState] = useState({ platform_multipliers: { openai: 1 }, model_multipliers: [] as Array<{ platform: string; model: string; multiplier: number; billing_unit?: string }> })
      const setPolicy = (next: typeof policy) => { latest = next; setPolicyState(next) }
      return <>
        <BillingRatePolicyFields value={policy} onChange={setPolicy} platform="openai" idPrefix="platform" showModels={false} />
        <BillingRatePolicyFields value={policy} onChange={setPolicy} platform="openai" idPrefix="advanced" showPlatforms={false} cardModelKeys={['openai:model-a']} />
      </>
    }
    render(<Harness />)
    await click(screen.getAllByRole('button', { name: 'billingRates.editor.addModel' })[0]!)
    await change(document.querySelector('#advanced-model-0-name')!, 'model-a')
    await typeText(document.querySelector('#platform-openai-rate')!, '1.2')
    expect(document.querySelector('#advanced-model-0-unit')).not.toBeNull()
    await chooseOption(document.querySelector('#advanced-model-0-unit')!, 'billingRates.units.image')
    await typeText(document.querySelector('#advanced-model-0-rate')!, '1.5')
    expect(latest).toEqual({ platform_multipliers: { openai: 1.2 }, model_multipliers: [{ platform: 'openai', model: 'model-a', billing_unit: 'image', multiplier: 1.5 }] })
  })
})
