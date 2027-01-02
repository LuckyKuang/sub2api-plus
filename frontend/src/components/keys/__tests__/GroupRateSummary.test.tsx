import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import GroupRateSummary from '../GroupRateSummary'
import { group } from '@/components/channels/__tests__/catalogFixtures'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, params?: unknown) => key + (params ? JSON.stringify(params) : '') }),
}))

describe('API key group rates', () => {
  it('treats absent, empty and unavailable server summaries explicitly', () => {
    const view = render(<GroupRateSummary group={group()} compact />)
    expect(view.container.textContent).toContain('billingRates.unknown')
    view.rerender(<GroupRateSummary group={group(1, [], { rate_summary: { status: 'empty', policy_version: 1, as_of: 'now', entries: [] } })} compact />)
    expect(view.container.textContent).toContain('billingRates.noModels')
    view.rerender(<GroupRateSummary group={group(1, [], { rate_summary: { status: 'unavailable', policy_version: 1, as_of: 'now', entries: [] } })} compact />)
    expect(view.container.textContent).toContain('billingRates.unknown')
  })
})
