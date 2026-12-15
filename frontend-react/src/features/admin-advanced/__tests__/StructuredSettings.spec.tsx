import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import PricingFallbackSettings from '../settings/PricingFallbackSettings'
import OpenAIFastPolicySettings from '../settings/OpenAIFastPolicySettings'
import { renderWithQuery } from '../testUtils'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/api/admin/usage', () => ({ searchUsers: vi.fn().mockResolvedValue([]) }))
vi.mock('@/api/admin/users', () => ({ getById: vi.fn() }))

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
})
