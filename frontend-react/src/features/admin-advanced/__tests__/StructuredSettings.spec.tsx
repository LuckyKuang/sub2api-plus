import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import PricingFallbackSettings from '../settings/PricingFallbackSettings'
import PlatformPricingFallbackSettings from '../settings/PlatformPricingFallbackSettings'
import OpenAIFastPolicySettings from '../settings/OpenAIFastPolicySettings'
import OpenAIFastPolicyUserSelector from '../settings/OpenAIFastPolicyUserSelector'
import enSettings from '@/i18n/locales/en/admin/settings'
import zhSettings from '@/i18n/locales/zh/admin/settings'
import { renderWithQuery } from '../testUtils'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const users = vi.hoisted(() => ({ search: vi.fn(), get: vi.fn() }))
vi.mock('@/api/admin/usage', () => ({ searchUsers: users.search }))
vi.mock('@/api/admin/users', () => ({ getById: users.get }))
vi.mock('@/api/admin', () => ({ adminAPI: { usage: { searchUsers: (...args: unknown[]) => users.search(...args) }, users: { getById: (...args: unknown[]) => users.get(...args) } } }))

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

  // Boundary: a saved aggregate-platform SKU stays visible even without platform suggestions.
  it('keeps a saved aggregate-platform SKU visible without platform suggestions', () => {
    const change = vi.fn()
    const { container } = renderWithQuery(<PlatformPricingFallbackSettings modelValue={{ command_code: 'gpt-6.1-sol' }} onUpdateModelValue={change} />)
    const trigger = container.querySelector('#pricing-fallback-model-command_code')!
    expect(trigger.textContent).toContain('gpt-6.1-sol')
    fireEvent.click(trigger)
    expect(screen.getAllByRole('option').map(option => option.textContent?.replace(/✓$/, ''))).toEqual([
      'admin.settings.pricingFallback.disabledPlaceholder',
      'gpt-6.1-sol',
    ])
    expect(change).not.toHaveBeenCalled()
  })

  // Success: an exact custom SKU is accepted for an aggregate platform while preserving unknown keys.
  it('accepts an exact custom SKU for an aggregate platform', async () => {
    const change = vi.fn()
    const saved = { openai: 'gpt-6.1-sol', command_code: 'claude-opus-4-8', future_platform: 'custom-sku' }
    const { container } = renderWithQuery(<PlatformPricingFallbackSettings modelValue={saved} onUpdateModelValue={change} />)
    fireEvent.click(container.querySelector('#pricing-fallback-model-command_code')!)
    fireEvent.change(await screen.findByPlaceholderText('admin.settings.pricingFallback.searchPlaceholder'), { target: { value: '  gpt-6.1-terra  ' } })
    fireEvent.click(screen.getByRole('option', { name: 'admin.settings.pricingFallback.useModel "gpt-6.1-terra"' }))
    expect(change).toHaveBeenLastCalledWith({ ...saved, command_code: 'gpt-6.1-terra' })
    expect(saved.command_code).toBe('claude-opus-4-8')
  })

  // Boundary/copy: pricing precedence and unchanged request models are documented in both locales.
  it('explains pricing precedence and unchanged request models in both languages', () => {
    expect(enSettings.settings.pricingFallback.precedence).toBe('Pricing priority: configured model price → system price for the same model SKU → this platform’s fallback model price.')
    expect(zhSettings.settings.pricingFallback.precedence).toBe('价格优先级：配置模型价格 → 系统同模型 SKU 价格 → 该平台兜底模型价格。')
    expect(enSettings.settings.pricingFallback.description).toContain('request and upstream model stay unchanged')
    expect(zhSettings.settings.pricingFallback.description).toContain('不改变请求模型或上游模型')
  })

  // Success/side effects: existing IDs hydrate to email labels without emitting a new value.
  it('hydrates existing OpenAI Fast user IDs to email labels without changing IDs', async () => {
    users.get.mockReset()
    users.get.mockResolvedValueOnce({ id: 7, email: 'existing@example.com', deleted_at: null })
    const update = vi.fn()
    renderWithQuery(<OpenAIFastPolicyUserSelector modelValue={[7]} onUpdateModelValue={update} />)
    expect(await screen.findByText('existing@example.com')).toBeVisible()
    expect(users.get).toHaveBeenCalledWith(7, true)
    expect(screen.getByText('#7')).toBeInTheDocument()
    expect(update).not.toHaveBeenCalled()
  })

  // Boundary/success: one-character search starts after debounce and adds the selected user ID.
  it('searches OpenAI Fast users after one character and adds the selected ID', async () => {
    users.search.mockReset()
    vi.useFakeTimers()
    try {
      users.search.mockResolvedValueOnce([{ id: 9, email: 'alice@example.com', deleted: false }])
      const update = vi.fn()
      renderWithQuery(<OpenAIFastPolicyUserSelector modelValue={[]} onUpdateModelValue={update} />)
      const input = screen.getByPlaceholderText('admin.settings.openaiFastPolicy.userSearchPlaceholder')
      fireEvent.focus(input)
      fireEvent.change(input, { target: { value: 'a' } })
      fireEvent.input(input)
      await act(async () => { vi.advanceTimersByTime(300); await Promise.resolve() })
      await act(async () => { await Promise.resolve() })
      expect(users.search).toHaveBeenCalledWith('a')
      fireEvent.click(screen.getByRole('button', { name: /alice@example\.com/ }))
      expect(update).toHaveBeenLastCalledWith([9])
    } finally {
      vi.useRealTimers()
    }
  })
})
