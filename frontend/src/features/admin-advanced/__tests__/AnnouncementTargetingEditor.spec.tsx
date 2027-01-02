import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AnnouncementTargetingEditor from '../AnnouncementTargetingEditor'
import type { AdminGroup, AnnouncementTargeting } from '@/types'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const groups = [
  { id: 1, name: 'OpenAI', platform: 'openai', subscription_type: 'standard', rate_multiplier: 1 },
  { id: 2, name: 'Claude', platform: 'anthropic', subscription_type: 'subscription', rate_multiplier: 2 },
] as unknown as AdminGroup[]

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
const chooseOption = async (trigger: Element, name: string | RegExp) => {
  await click(trigger)
  const option = await screen.findByRole('option', { name })
  await click(option)
}
const subscriptionCondition = (over: Record<string, unknown> = {}) => ({ type: 'subscription' as const, operator: 'in' as const, group_ids: [1], ...over })
const balanceCondition = (over: Record<string, unknown> = {}) => ({ type: 'balance' as const, operator: 'gte' as const, value: 10, ...over })
const value = (any_of: Array<{ all_of?: Array<Record<string, unknown>> }>): AnnouncementTargeting => ({ any_of: any_of as never })

beforeEach(() => { vi.clearAllMocks() })

describe('AnnouncementTargetingEditor', () => {
  it('toggles all/custom mode and emits the default subscription condition', async () => {
    const onChange = vi.fn()
    const { rerender } = render(<AnnouncementTargetingEditor value={{}} groups={groups} onChange={onChange} />)
    const all = screen.getByRole('radio', { name: 'admin.announcements.form.targetingAll' })
    const custom = screen.getByRole('radio', { name: 'admin.announcements.form.targetingCustom' })
    expect(all).toBeChecked()
    expect(custom).not.toBeChecked()
    await click(custom)
    expect(onChange).toHaveBeenLastCalledWith({ any_of: [{ all_of: [{ type: 'subscription', operator: 'in', group_ids: [] }] }] })

    onChange.mockClear()
    rerender(<AnnouncementTargetingEditor value={value([{ all_of: [subscriptionCondition()] }])} groups={groups} onChange={onChange} />)
    expect(custom).toBeChecked()
    await click(custom)
    expect(onChange).not.toHaveBeenCalled()
    await click(all)
    expect(onChange).toHaveBeenCalledWith({ any_of: [] })
  })

  it('adds/removes OR groups, adds/removes AND conditions and respects limits', async () => {
    const onChange = vi.fn()
    const groupValue = value([{ all_of: [subscriptionCondition()] }])
    const { rerender } = render(<AnnouncementTargetingEditor value={groupValue} groups={groups} onChange={onChange} />)
    await click(screen.getByRole('button', { name: 'admin.announcements.form.addOrGroup' }))
    expect(onChange).toHaveBeenLastCalledWith({ any_of: [
      { all_of: [subscriptionCondition()] },
      { all_of: [{ type: 'subscription', operator: 'in', group_ids: [] }] },
    ] })
    onChange.mockClear()
    await click(screen.getByRole('button', { name: /admin.announcements.form.addAndCondition/ }))
    expect(onChange).toHaveBeenLastCalledWith({ any_of: [{ all_of: [subscriptionCondition(), { type: 'subscription', operator: 'in', group_ids: [] }] }] })
    await click(screen.getAllByRole('button', { name: /common.delete/ })[0]!)
    expect(onChange).toHaveBeenLastCalledWith({ any_of: [] })

    // Limit 50 OR groups disables the add button and mutations become no-ops.
    const fiftyGroups = value(Array.from({ length: 50 }, () => ({ all_of: [subscriptionCondition()] })))
    onChange.mockClear()
    rerender(<AnnouncementTargetingEditor value={fiftyGroups} groups={groups} onChange={onChange} />)
    expect(screen.getByRole('button', { name: 'admin.announcements.form.addOrGroup' })).toBeDisabled()
    await click(screen.getByRole('button', { name: 'admin.announcements.form.addOrGroup' }))
    expect(onChange).not.toHaveBeenCalled()

    // Limit 50 conditions disables per-group add.
    const fiftyConditions = value([{ all_of: Array.from({ length: 50 }, () => subscriptionCondition()) }])
    rerender(<AnnouncementTargetingEditor value={fiftyConditions} groups={groups} onChange={onChange} />)
    expect(screen.getByRole('button', { name: /admin.announcements.form.addAndCondition/ })).toBeDisabled()
  })

  it('edits subscription condition types, group packages and balance operators/values', async () => {
    const onChange = vi.fn()
    const condition = { type: 'subscription', operator: 'in', group_ids: [1] }
    const { rerender } = render(<AnnouncementTargetingEditor value={value([{ all_of: [condition] }])} groups={groups} onChange={onChange} />)
    // Toggle a group off and on through the embedded GroupSelector.
    const claude = screen.getByRole('checkbox', { name: /Claude/ })
    await click(claude)
    expect(onChange).toHaveBeenLastCalledWith({ any_of: [{ all_of: [{ type: 'subscription', operator: 'in', group_ids: [1, 2] }] }] })
    rerender(<AnnouncementTargetingEditor value={value([{ all_of: [{ type: 'subscription', operator: 'in', group_ids: [1, 2] }] }])} groups={groups} onChange={onChange} />)
    await click(screen.getByRole('checkbox', { name: /OpenAI/ }))
    expect(onChange).toHaveBeenLastCalledWith({ any_of: [{ all_of: [{ type: 'subscription', operator: 'in', group_ids: [2] }] }] })

    const selects = screen.getAllByRole('combobox')
    await chooseOption(selects[0]!, 'admin.announcements.form.conditionBalance')
    expect(onChange).toHaveBeenLastCalledWith({ any_of: [{ all_of: [{ type: 'balance', operator: 'gte', value: 0 }] }] })

    const balanceValue = { type: 'balance', operator: 'gte', value: 10 }
    rerender(<AnnouncementTargetingEditor value={value([{ all_of: [balanceValue] }])} groups={groups} onChange={onChange} />)
    await chooseOption(screen.getAllByRole('combobox')[1]!, 'admin.announcements.operators.lt')
    expect(onChange).toHaveBeenLastCalledWith({ any_of: [{ all_of: [{ type: 'balance', operator: 'lt', value: 10 }] }] })
    const numberInput = screen.getByRole('spinbutton')
    await change(numberInput, '25')
    expect(onChange).toHaveBeenLastCalledWith({ any_of: [{ all_of: [{ type: 'balance', operator: 'gte', value: 25 }] }] })
    await change(numberInput, '')
    expect(onChange).toHaveBeenLastCalledWith({ any_of: [{ all_of: [{ type: 'balance', operator: 'gte', value: 0 }] }] })
    await click(screen.getAllByRole('button', { name: /common.delete/ })[1]!)
    expect(onChange).toHaveBeenLastCalledWith({ any_of: [{ all_of: [] }] })
  })

  it('reports validation errors for empty conditions, missing packages and oversized groups', () => {
    const { rerender } = render(<AnnouncementTargetingEditor value={value([{ all_of: [] }])} groups={groups} />)
    expect(screen.getAllByText('admin.announcements.form.addAndCondition').length).toBeGreaterThan(1)
    rerender(<AnnouncementTargetingEditor value={value([{ all_of: [subscriptionCondition({ group_ids: [] })] }])} groups={groups} />)
    expect(screen.getAllByText('admin.announcements.form.selectPackages').length).toBeGreaterThan(1)
    rerender(<AnnouncementTargetingEditor value={value([{ all_of: Array.from({ length: 51 }, () => balanceCondition()) }])} groups={groups} />)
    expect(screen.getByText('all_of > 50')).toBeInTheDocument()
    rerender(<AnnouncementTargetingEditor value={{ any_of: Array.from({ length: 51 }, () => ({ all_of: [balanceCondition()] })) }} groups={groups} />)
    expect(screen.getByText('any_of > 50')).toBeInTheDocument()
    rerender(<AnnouncementTargetingEditor value={value([{ all_of: [balanceCondition()] }])} groups={groups} />)
    expect(screen.queryByText(/selectPackages/)).toBeNull()
  })
})
