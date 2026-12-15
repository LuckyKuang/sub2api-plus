import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import { initI18n } from '@/i18n'
import type { ModelPlazaGroup, ModelPlazaResponse, PlazaModel } from '@/api/modelPlaza'
import type { CatalogLayout } from '@/types'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import ModelPlazaContent from '@/components/modelPlaza/ModelPlazaContent'
import PlazaModelPricingTable from '@/components/modelPlaza/PlazaModelPricingTable'
import PlazaGroupSection from '@/components/modelPlaza/PlazaGroupSection'
import PlazaPriceBreakdown from '@/components/modelPlaza/PlazaPriceBreakdown'

beforeAll(async () => { await initI18n() })
beforeEach(() => {
  useAuthStore.setState({ isAuthenticated: true })
  useAppStore.setState({ cachedPublicSettings: { server_utc_offset: '+08:00' } as never })
})

function model(name: string, platform = 'openai', overrides: Partial<PlazaModel> = {}): PlazaModel {
  return { name, platform, pricing: null, official_pricing: null, ...overrides }
}
const basePricing = {
  billing_mode: 'token' as const, input_price: 2e-6, output_price: 10e-6, per_request_price: null,
  cache_write_price: null, cache_write_1h_price: null, cache_write_12h_price: null, cache_read_price: null,
  image_input_price: null, image_output_price: null,
}
function group(id: number, name: string, models: PlazaModel[], overrides: Partial<ModelPlazaGroup> = {}): ModelPlazaGroup {
  return {
    id, name, models, description: '', platform: 'openai', rate_multiplier: 1,
    subscription_type: 'standard', is_exclusive: false, peak_rate_enabled: false,
    peak_start: '', peak_end: '', peak_rate_multiplier: 1, long_context_pricing_enabled: true,
    image_rate_independent: false, image_rate_multiplier: 1, video_rate_independent: false,
    video_rate_multiplier: 1, ...overrides,
  }
}
const plus = group(1, 'Plus', [model('provider/Mix'), model('plus-only')], { user_rate_multiplier: 0.2 })
const pro = group(2, 'Pro', [model('provider/Mix'), model('pro-only')], { rate_multiplier: 0.5 })
const composite = group(3, 'Composite', [model('provider/Mix', 'anthropic')], { platform: 'composite', rate_multiplier: 2 })
const response: ModelPlazaResponse = { description: '', groups: [pro, composite, plus] }

function renderContent(layout?: CatalogLayout, embedded = false, data: ModelPlazaResponse = response) {
  return render(<ModelPlazaContent response={data} loading={false} embedded={embedded} layout={layout} />)
}
const cardNames = (container: HTMLElement) => Array.from(container.querySelectorAll('.plaza-model-card .model-name')).map(e => e.textContent)

describe('model plaza browsing (Vue parity)', () => {
  it('uses the administrator layout in standalone and embedded views', async () => {
    const page = renderContent(undefined, false)
    expect(page.container.querySelectorAll('.plaza-model-card')).toHaveLength(4)
    expect(screen.queryByRole('group', { name: 'View layout' })).toBeNull()
    expect(page.container.querySelectorAll('.plaza-pricing-table')).toHaveLength(0)

    page.rerender(<ModelPlazaContent response={response} loading={false} embedded={false} layout="list" />)
    await waitFor(() => expect(page.container.querySelectorAll('.plaza-pricing-table')).toHaveLength(3))
    expect(page.container.querySelectorAll('.plaza-model-card')).toHaveLength(0)
    expect(screen.queryByRole('group', { name: 'View layout' })).toBeNull()

    page.rerender(<ModelPlazaContent response={response} loading={false} embedded={false} layout="both" />)
    await waitFor(() => expect(page.container.querySelectorAll('.plaza-model-card')).toHaveLength(4))
    expect(screen.getByRole('group', { name: 'View layout' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Table' }))
    await waitFor(() => expect(page.container.querySelectorAll('.plaza-pricing-table')).toHaveLength(3))
    fireEvent.click(screen.getByRole('button', { name: 'Cards' }))
    await waitFor(() => expect(page.container.querySelectorAll('.plaza-model-card')).toHaveLength(4))
    expect(container(page).querySelectorAll('.plaza-pricing-table')).toHaveLength(0)
  })

  it('quotes one visible group per exact platform/model identity and compares every authorized offer', async () => {
    const page = renderContent('both')
    const shared = Array.from(page.container.querySelectorAll('.plaza-model-card'))
      .filter(card => card.querySelector('.model-name')?.textContent === 'provider/Mix')
    expect(shared).toHaveLength(2)
    expect(shared.map(card => card.querySelector('header p')?.textContent?.replace(/\s+/g, ' ').trim()))
      .toEqual(['Plus 0.2×', 'Composite 2×'])
    expect(shared.map(card => card.querySelector('footer')?.textContent?.trim()))
      .toEqual(['Compare 2 groups', 'Pricing details'])

    fireEvent.click(shared[0].querySelector('button[aria-haspopup="dialog"]')!)
    const dialog = await screen.findByRole('dialog')
    expect(dialog.querySelector('header')?.textContent).toContain('Plus')
    const compareButtons = dialog.querySelectorAll('.compare-offer')
    expect(compareButtons).toHaveLength(2)
    expect(Array.from(compareButtons).map(button => button.querySelector('.text-sm.font-medium')?.textContent)).toEqual(['Plus', 'Pro'])
    fireEvent.click(Array.from(compareButtons).find(button => button.textContent?.includes('Pro'))!)
    await waitFor(() => expect(dialog.querySelector('header')?.textContent).toContain('Pro'))

    const u = userEvent.setup()
    await u.click(within(dialog).getByRole('button', { name: /Close modal/i }))
    const search = screen.getByRole('searchbox')
    await u.type(search, 'mix')
    await waitFor(() => expect(page.container.querySelectorAll('.plaza-model-card')).toHaveLength(2))
    await u.type(search, '-absent')
    await waitFor(() => expect(page.container.querySelectorAll('.plaza-model-card')).toHaveLength(0))
  })

  it('retains the group through repricing and drops details when that group loses visibility', async () => {
    const page = renderContent('both')
    const plusCard = Array.from(page.container.querySelectorAll('.plaza-model-card'))
      .find(card => card.textContent?.includes('Plus'))!
    fireEvent.click(plusCard.querySelector('button[aria-haspopup="dialog"]')!)
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    page.rerender(<ModelPlazaContent response={{ description: '', groups: [pro] }} loading={false} layout="both" />)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(page.container.querySelectorAll('.plaza-model-card')).toHaveLength(2)
  })

  it('can clear an empty search and preserves the configured Markdown notes', async () => {
    const data: ModelPlazaResponse = { description: '**Some pricing notes**', groups: [plus] }
    const page = renderContent(undefined, false, data)
    expect(page.container.querySelector('details strong')?.textContent).toBe('Some pricing notes')
    fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'absent' } })
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(i18next.t('modelPlaza.noSearchResult')))
    fireEvent.click(screen.getByRole('button', { name: i18next.t('modelPlaza.catalog.reset') }))
    await waitFor(() => expect(cardNames(page.container)).toHaveLength(2))
    expect(screen.getByRole('searchbox')).toHaveValue('')
  })

  it('keeps search available and toggles advanced filters with the view switch hidden in fixed layout', async () => {
    renderContent('card')
    expect(screen.getByRole('searchbox')).toBeInTheDocument()
    const toggle = screen.getByRole('button', { name: i18next.t('common.filter') })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    await waitFor(() => expect(toggle).toHaveAttribute('aria-expanded', 'true'))
    expect(screen.getByLabelText('Platform')).toBeInTheDocument()
    expect(screen.getByLabelText('Rate')).toBeInTheDocument()
  })
})

function container(page: ReturnType<typeof renderContent>): HTMLElement { return page.container }

const pricingModel = (name: string, officialOutput: number | null, overrides: Partial<PlazaModel> = {}): PlazaModel =>
  model(name, 'openai', {
    pricing: { ...basePricing, input_price: 3e-6, output_price: 15e-6, intervals: [] },
    official_pricing: officialOutput == null ? null : { ...basePricing, input_price: 5e-6, output_price: officialOutput, intervals: [] },
    ...overrides,
  })

describe('model plaza pricing (Vue parity)', () => {
  it('renders both header rows, paid and official columns, and sorts token models by official output price', () => {
    const page = render(<PlazaModelPricingTable models={[pricingModel('low', 5e-6), pricingModel('high', 20e-6), pricingModel('none', null)]} platform="openai" rateMultiplier={1} />)
    expect(within(page.container).getByText(i18next.t('modelPlaza.table.paidPrice'))).toBeInTheDocument()
    expect(within(page.container).getAllByText(i18next.t('modelPlaza.table.input'))).toHaveLength(2)
    expect(within(page.container).getAllByText(i18next.t('modelPlaza.table.output'))).toHaveLength(2)
    const rows = Array.from(page.container.querySelectorAll('tbody.record-group')).map(body => body.querySelector('tbody button')?.textContent)
    expect(rows).toEqual(['high', 'low', 'none'])
    expect(within(page.container).getAllByText('$3.00').length).toBeGreaterThanOrEqual(3)
    expect(within(page.container).getAllByText('$15.00').length).toBeGreaterThanOrEqual(3)
    expect(within(page.container).getAllByText('$5.00').length).toBe(3)
    expect(within(page.container).getAllByText('$20.00').length).toBe(1)
  })

  it('uses personal rates, strikes the original rate and keeps official prices unmultiplied', () => {
    const page = render(<PlazaModelPricingTable models={[pricingModel('gpt', 20e-6)]} platform="openai" rateMultiplier={0.8} userRateMultiplier={0.3} />)
    expect(within(page.container).getByText('$0.90')).toBeInTheDocument()
    expect(within(page.container).getByText('$4.50')).toBeInTheDocument()
    expect(within(page.container).getByText('0.8x')).toBeInTheDocument()
    expect(within(page.container).getByText('0.3x')).toBeInTheDocument()
    expect(within(page.container).getByText('$5.00')).toBeInTheDocument()
    expect(within(page.container).getByText('$20.00')).toBeInTheDocument()
  })

  it('renders reasoning effort badges and per-model time pricing rows', () => {
    const timed = model('timed', 'openai', {
      pricing: { ...basePricing, reasoning_effort_multipliers: { high: 1.5, low: 0.5, invalid: 0 } as never },
      official_pricing: null,
      time_pricing: { timezone: 'Asia/Shanghai', weekdays_only: true, periods: [{ start_time: '10:30:00', end_time: '11:00:00', multiplier: 0.5 }] },
    })
    const page = render(<PlazaModelPricingTable models={[timed]} platform="openai" rateMultiplier={1} />)
    expect(page.container.querySelector('[data-reasoning-effort="low"]')?.textContent).toContain('0.5')
    expect(page.container.querySelector('[data-reasoning-effort="high"]')?.textContent).toContain('1.5')
    expect(page.container.querySelector('[data-reasoning-effort="invalid"]')).toBeNull()
    const rows = page.container.querySelectorAll('tbody.record-group tr')
    expect(rows).toHaveLength(2)
    expect(rows[1].textContent).toContain('10:30–11:00')
    expect(rows[1].textContent).toContain('0.5x')
  })

  it('applies independent media rates and uses the per-image unit', () => {
    const image = model('img', 'openai', { pricing: { ...basePricing, billing_mode: 'image', per_request_price: 2, intervals: [] }, official_pricing: null })
    const page = render(<PlazaModelPricingTable models={[image]} platform="openai" rateMultiplier={1} imageRateIndependent imageRateMultiplier={-0.2} />)
    expect(within(page.container).getByText('$0.00')).toBeInTheDocument()
    expect(within(page.container).getByText(i18next.t('modelPlaza.table.perUnitImage'))).toBeInTheDocument()
    expect(within(page.container).getByText('0x')).toBeInTheDocument()
  })

  it('shows the long-context note only when the group disables tiers but a model has official tiers', () => {
    const ladder: PlazaModel = model('ladder', 'openai', { official_pricing: { ...basePricing, intervals: [
      { ...basePricing, min_tokens: 0, max_tokens: 272000 },
      { ...basePricing, min_tokens: 272000, max_tokens: null, input_price: 5e-6 },
    ] } })
    const note = i18next.t('modelPlaza.detail.longContextDisabledNote')
    const off = render(<PlazaGroupSection group={group(1, 'g', [ladder], { long_context_pricing_enabled: false })} />)
    expect(off.container.textContent).toContain(note)
    off.unmount()
    const on = render(<PlazaGroupSection group={group(1, 'g', [ladder], { long_context_pricing_enabled: true })} />)
    expect(on.container.textContent).not.toContain(note)
  })

  it('separates untiered official cache quotes and never fills gaps between explicit tiers', () => {
    const first = { ...basePricing, min_tokens: 0, max_tokens: 272000, cache_read_price: null, cache_write_12h_price: null }
    const last = { ...first, min_tokens: 272000, max_tokens: null, input_price: 4e-6 }
    const official = { ...basePricing, cache_write_price: 7e-6, cache_write_1h_price: 8e-6, cache_write_12h_price: 9e-6, cache_read_price: 0, intervals: [first, last] }
    const page = render(<PlazaPriceBreakdown model={model('m', 'openai', { official_pricing: official })} source="official" title="Official" rate={1} />)
    const cacheRows = () => Array.from(page.container.querySelectorAll('.price-line'))
      .map(row => [row.querySelector('dt')?.textContent, row.querySelector('dd')?.textContent])
      .filter(([label]) => label?.startsWith('modelPlaza') === false && (label ?? '').length > 0)
    expect(page.container.textContent).toContain(i18next.t('modelPlaza.catalog.cacheWriteDuration', { duration: '5m' }))
    expect(page.container.textContent).toContain('$7.00')
    expect(page.container.textContent).toContain('$8.00')
    expect(page.container.textContent).toContain('$9.00')
    expect(page.container.textContent).toContain('$0.00')
    expect(page.container.textContent).toContain('$4.00')
    void cacheRows
    page.rerender(<PlazaPriceBreakdown model={model('m', 'openai', { official_pricing: { ...official, intervals: [first, { ...last, cache_write_price: 0 }] } })} source="official" title="Official" rate={1} />)
    expect(page.container.textContent).toContain('$0.00')
    expect(page.container.textContent).not.toContain('$7.00')
  })
})
