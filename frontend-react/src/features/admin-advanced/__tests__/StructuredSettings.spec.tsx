import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import PricingFallbackSettings from '../settings/PricingFallbackSettings'
import OpenAIFastPolicySettings from '../settings/OpenAIFastPolicySettings'
import { renderWithQuery } from '../testUtils'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const users = vi.hoisted(() => ({ search: vi.fn(), get: vi.fn() }))
vi.mock('@/api/admin/usage', () => ({ searchUsers: users.search }))
vi.mock('@/api/admin/users', () => ({ getById: users.get }))

describe('structured settings requirements', () => {
  // Boundary/success: clearing means explicit disabled, not deleting the platform key.
  it('preserves unknown pricing platforms and stores explicit empty strings', () => {
    const change = vi.fn()
    renderWithQuery(<PricingFallbackSettings value={{ openai: 'gpt', future_platform: 'custom' }} onChange={change} />)
    const clear = screen.getAllByRole('button', { name: 'Clear selection' })[0]!
    fireEvent.click(clear)
    expect(change).toHaveBeenCalledWith({ openai: '', future_platform: 'custom' })
    expect(screen.getAllByRole('combobox', { name: 'admin.settings.pricingFallback.modelLabel' })).toHaveLength(16)
  })
  // Boundary/success: reset distinguishes inheritance from disabled.
  it('resets pricing fallback to defaults without preserving disabled entries', () => {
    const change = vi.fn()
    renderWithQuery(<PricingFallbackSettings value={{ openai: '' }} onChange={change} />)
    fireEvent.click(screen.getByTestId('pricing-fallback-restore'))
    expect(change).toHaveBeenCalledWith({})
  })
  // Success: rule action changes expose block errors while preserving rule identity fields.
  it('adds and edits policy rules without replacing unknown settings', () => {
    const change = vi.fn()
    renderWithQuery(<OpenAIFastPolicySettings value={{ rules: [], future: 1 }} onChange={change} />)
    fireEvent.click(screen.getByText('admin.settings.openaiFastPolicy.addRule'))
    expect(change).toHaveBeenCalledWith(expect.objectContaining({ future: 1, rules: [expect.objectContaining({ service_tier: 'all', action: 'pass', scope: 'all' })] }))
  })
  // Boundary: fallback controls only exist when target models are configured.
  it('hides other-model actions until a model pattern exists', () => {
    const { rerender } = renderWithQuery(<OpenAIFastPolicySettings value={{ rules: [{ service_tier: 'all', action: 'pass', scope: 'all', model_whitelist: [] }] }} onChange={vi.fn()} />)
    expect(screen.queryByLabelText('admin.settings.openaiFastPolicy.fallbackAction')).not.toBeInTheDocument()
    rerender(<OpenAIFastPolicySettings value={{ rules: [{ service_tier: 'all', action: 'pass', scope: 'all', model_whitelist: ['gpt-*'] }] }} onChange={vi.fn()} />)
    expect(screen.getByLabelText('admin.settings.openaiFastPolicy.fallbackAction')).toBeInTheDocument()
  })

  // Success/boundary: target/fallback summary disappears when the final target model is cleared.
  it('summarizes target and other-model actions, then switches to all models', () => {
    const { rerender } = renderWithQuery(<OpenAIFastPolicySettings value={{ rules: [{ service_tier: 'all', action: 'filter', scope: 'all', model_whitelist: ['gpt-5.6-sol'], fallback_action: 'pass' }] }} onChange={vi.fn()} />)
    const summary = screen.getByTestId('openai-fast-policy-summary-0')
    expect(summary).toHaveTextContent('admin.settings.openaiFastPolicy.summaryTargetModels')
    expect(summary).toHaveTextContent('filter')
    expect(summary).toHaveTextContent('admin.settings.openaiFastPolicy.summaryOtherModels')
    expect(summary).toHaveTextContent('pass')
    rerender(<OpenAIFastPolicySettings value={{ rules: [{ service_tier: 'all', action: 'filter', scope: 'all', model_whitelist: [], fallback_action: 'pass' }] }} onChange={vi.fn()} />)
    expect(screen.getByTestId('openai-fast-policy-summary-0')).toHaveTextContent('admin.settings.openaiFastPolicy.summaryAllModels')
    expect(screen.getByTestId('openai-fast-policy-summary-0')).not.toHaveTextContent('admin.settings.openaiFastPolicy.summaryOtherModels')
    expect(screen.getByTestId('openai-fast-policy-summary-0')).not.toHaveTextContent('pass')
  })

  // Success/boundary: selecting a searched user emits positive unique IDs and supports removal.
  it('selects and removes OpenAI Fast users without duplicate IDs', async () => {
    users.search.mockResolvedValue([{ id: 7, email: 'user@example.test' }])
    function Policy() {
      const [value, setValue] = useState<{ rules: any[] }>({ rules: [{ service_tier: 'all', action: 'pass', scope: 'all', user_ids: [7, 7, -1], model_whitelist: [] }] })
      return <OpenAIFastPolicySettings value={value} onChange={setValue} />
    }
    renderWithQuery(<Policy />)
    const selector = await screen.findByTestId('rule-0-user-selector')
    expect(within(selector).getByText('#7')).toBeVisible()
    expect(within(selector).getAllByText('#7')).toHaveLength(1)
    fireEvent.click(within(selector).getByRole('combobox'))
    fireEvent.change(await screen.findByPlaceholderText('admin.settings.openaiFastPolicy.userSearchPlaceholder'), { target: { value: 'user@' } })
    await waitFor(() => expect(users.search).toHaveBeenCalledWith('user@'))
    // Already-selected users are omitted from results.
    expect(screen.queryByRole('option', { name: /user@example\.test/ })).not.toBeInTheDocument()
    fireEvent.click(within(selector).getByRole('button', { name: 'admin.settings.openaiFastPolicy.removeUser' }))
    expect(within(selector).queryByText('#7')).not.toBeInTheDocument()
  })

  // Generation isolation: a stale search result must not replace a newer query's options.
  it('ignores stale OpenAI Fast user search responses', async () => {
    users.search.mockReset()
    let resolveOld!: (value: unknown) => void
    users.search.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve }))
    users.search.mockResolvedValueOnce([{ id: 8, email: 'new@example.test' }])
    function Policy() {
      const [value, setValue] = useState<{ rules: any[] }>({ rules: [{ service_tier: 'all', action: 'pass', scope: 'all', user_ids: [], model_whitelist: [] }] })
      return <OpenAIFastPolicySettings value={value} onChange={setValue} />
    }
    renderWithQuery(<Policy />)
    const selector = await screen.findByTestId('rule-0-user-selector')
    fireEvent.click(within(selector).getByRole('combobox'))
    const search = screen.getByPlaceholderText('admin.settings.openaiFastPolicy.userSearchPlaceholder')
    fireEvent.change(search, { target: { value: 'old' } })
    await waitFor(() => expect(users.search).toHaveBeenCalledWith('old'))
    fireEvent.change(search, { target: { value: 'new' } })
    await screen.findByRole('option', { name: /new@example\.test/ })
    await act(async () => resolveOld([{ id: 9, email: 'old@example.test' }]))
    expect(screen.queryByRole('option', { name: /old@example\.test/ })).not.toBeInTheDocument()
    expect(screen.getByRole('option', { name: /new@example\.test/ })).toBeVisible()
  })
})
