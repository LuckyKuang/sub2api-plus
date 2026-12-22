import { fireEvent, render, screen } from '@testing-library/react'
import { beforeAll, describe, expect, it } from 'vitest'
import { initI18n } from '@/i18n'
import { PlanModelCatalogList } from '../PlanModelCatalogList'
import type { SaleModelCatalog } from '@/types/billingRate'

// Requirement: sale model rows show the platform, unit and server quote;
// disclosure toggles are local and collapse again when a new catalog arrives;
// an empty catalog explicitly reports no sale models instead of a blank list.
const quote = {
  base_multiplier: 1,
  platform_multiplier: 1.1,
  model_multiplier: 1,
  rate_calculation: 'product_v2' as const,
  peak_scope: 'all_meters' as const,
  policy_multiplier: 1,
  peak_multiplier: 1,
  effective_multiplier: 1.1,
  source: 'platform' as const,
  base_source: 'group' as const,
  policy_version: 1,
  platform: 'openai',
  model: 'gpt-5',
  billing_unit: 'token',
  as_of: '2026-01-01T00:00:00Z',
}

const catalog: SaleModelCatalog = {
  policy_version: 1,
  as_of: '2026-01-01T00:00:00Z',
  platforms: ['openai'],
  rate_min: 1.1,
  rate_max: 1.1,
  models: [
    {
      offer_key: 'openai:gpt-5:token',
      name: 'gpt-5',
      platform: 'openai',
      billing_unit: 'token',
      billing_mode: 'token',
      price_status: 'resolved',
      source: { name: 'Test', description: 'test' },
      rate_quote: quote,
    },
    {
      offer_key: 'gemini:gemini-2.5-pro:request',
      name: 'gemini-2.5-pro',
      platform: 'gemini',
      billing_unit: 'request',
      billing_mode: 'per_request',
      price_status: 'unknown',
      source: { name: 'Test', description: 'test' },
      rate_quote: null,
    },
  ] as never[],
}

beforeAll(async () => { await initI18n() })

describe('PlanModelCatalogList', () => {
  it('renders model identity, unit and server quote source', () => {
    render(<PlanModelCatalogList catalog={catalog} />)
    expect(screen.getByText('Rates describe current usage charges, separate from the subscription purchase price. Future usage follows the rules in effect when each request starts. Model listings do not guarantee live account availability.')).toBeInTheDocument()
    const rows = document.querySelectorAll('details')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('gpt-5')
    expect(rows[0]).toHaveTextContent('OpenAI')
    expect(rows[0]).toHaveTextContent('Tokens')
    expect(rows[0]).toHaveTextContent('×1.1')
    expect(rows[0]).toHaveTextContent('Platform factor')
    expect(rows[0]).not.toHaveAttribute('open')
    expect(rows[1]).toHaveTextContent('gemini-2.5-pro')
    expect(rows[1]).toHaveTextContent('Rate unavailable')
    expect(rows[1]).not.toHaveTextContent('Platform factor')
    expect(screen.getByText(/Quoted at/)).toBeInTheDocument()
  })

  it('toggles one row without touching another and collapses all rows when the catalog changes', () => {
    const { rerender } = render(<PlanModelCatalogList catalog={catalog} />)
    const summaries = document.querySelectorAll('summary')
    fireEvent.click(summaries[0])
    expect(document.querySelectorAll('details')[0]).toHaveAttribute('open')
    expect(document.querySelectorAll('details')[1]).not.toHaveAttribute('open')
    fireEvent.click(summaries[0])
    expect(document.querySelectorAll('details')[0]).not.toHaveAttribute('open')
    fireEvent.click(summaries[1])
    expect(document.querySelectorAll('details')[1]).toHaveAttribute('open')

    rerender(<PlanModelCatalogList catalog={{ ...catalog, as_of: '2026-02-01T00:00:00Z' }} />)
    expect(document.querySelectorAll('details')[1]).not.toHaveAttribute('open')
  })

  it('reports an empty model catalog and omits the quote timestamp when absent', () => {
    render(<PlanModelCatalogList catalog={{ ...catalog, as_of: '', models: [] }} />)
    expect(screen.getByText('No configured sale models.')).toBeInTheDocument()
    expect(document.querySelectorAll('details')).toHaveLength(0)
    expect(screen.queryByText(/Quoted at/)).not.toBeInTheDocument()
  })
})
