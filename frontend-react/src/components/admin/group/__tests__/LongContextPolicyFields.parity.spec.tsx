import { createRef, useState } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LongContextPolicyFields, type LongContextPolicyFieldsHandle } from '../LongContextPolicyFields'
import { BillingRatePolicyFields } from '../BillingRatePolicyFields'
import type { BillingRatePolicy } from '@/types/billingRate'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/api/client', () => ({ apiClient: api }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const typeText = async (element: Element, value: string) => { await act(async () => { fireEvent.input(element, { target: { value } }) }) }

beforeEach(() => {
  vi.clearAllMocks()
  api.get.mockResolvedValue({ data: { openai: [{ model: 'gpt-6.1-sol', threshold: 272000 }, { model: 'gpt-small', threshold: 0 }], anthropic: [{ model: 'claude-opus-5-5', threshold: 200000 }] } })
})

describe('LongContextPolicyFields parity', () => {
  it('retains zero and custom prices across edits from both policy editors', async () => {
    const longRef = createRef<LongContextPolicyFieldsHandle>()
    let latest: BillingRatePolicy | undefined
    function Page() {
      const [policy, setPolicyState] = useState<BillingRatePolicy>({
        platform_multipliers: { openai: 1 }, model_multipliers: [],
        long_context_platforms: { openai: 0 },
        long_context_models: [{ platform: 'openai', model: 'gpt-6.1-sol', threshold: 0, mode: 'prices', input: 10, output: 20, cache_read: 0 }],
      })
      const setPolicy = (next: BillingRatePolicy) => { latest = next; setPolicyState(next) }
      return <>
        <BillingRatePolicyFields value={policy} onChange={setPolicy} platform="openai" idPrefix="test" showModels={false} />
        <LongContextPolicyFields ref={longRef} value={policy} onChange={setPolicy} platform="openai" />
      </>
    }
    render(<Page />)
    await act(async () => {})
    await typeText(document.querySelector('#test-openai-rate')!, '2')
    expect(latest!.long_context_models![0]).toMatchObject({ threshold: 0, input: 10, output: 20, cache_read: 0 })
    const numbers = within(document.querySelector<HTMLElement>('[data-testid="long-context-policy"]')!).getAllByRole('spinbutton')
    await typeText(numbers[1]!, '100000')
    expect(latest!.long_context_models![0]!.threshold).toBe(100000)
    expect(latest!.platform_multipliers.openai).toBe(2)
    expect(longRef.current!.validate()).toBe(true)
  })

  it('rejects fractional thresholds before saving', async () => {
    const ref = createRef<LongContextPolicyFieldsHandle>()
    render(<LongContextPolicyFields ref={ref} platform="composite" value={{ platform_multipliers: {}, model_multipliers: [], long_context_platforms: { openai: 1.5 } }} onChange={vi.fn()} />)
    await act(async () => {})
    expect(ref.current!.validate()).toBe(false)
  })

  it('shows actual default thresholds and zero without turning inherited values into overrides', async () => {
    const onChange = vi.fn()
    const view = render(<LongContextPolicyFields platform="composite" value={{ platform_multipliers: {}, model_multipliers: [], long_context_platforms: { anthropic: 123456 } }} onChange={onChange} />)
    await waitFor(() => expect(screen.getByPlaceholderText('0 / 272000')).toBeInTheDocument())
    expect(screen.getByText('longContext.platformDefaults').closest('details')).toHaveAttribute('open')
    const openai = document.querySelector<HTMLInputElement>('[data-platform="openai"] input')!
    expect(openai).toHaveAttribute('placeholder', '0 / 272000')
    expect(document.querySelector<HTMLInputElement>('[data-platform="deepseek"] input')!).toHaveAttribute('placeholder', '0')
    const anthropic = document.querySelector<HTMLInputElement>('[data-platform="anthropic"] input')!
    expect(anthropic).toHaveValue(123456)
    expect(anthropic).toHaveAttribute('placeholder', '200000')
    expect(onChange).not.toHaveBeenCalled()
    await typeText(openai, '0')
    expect(onChange.mock.calls[0]![0]).toMatchObject({ long_context_platforms: { anthropic: 123456, openai: 0 } })
    view.unmount()
  })
})
