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

describe('model plaza browsing (port parity)', () => {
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

describe('model plaza pricing (port parity)', () => {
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

// legacy PlazaModelPricingTable pricing contracts: each paid tier uses the effective
// rate, official tiers never do, and non-token meters never share token units.
describe('model plaza pricing table missing parity', () => {
  const ladder = [
    { ...basePricing, min_tokens: 0, max_tokens: 272000, tier_label: '≤272K', input_price: 5e-6, output_price: 30e-6, cache_write_price: 6.25e-6, cache_read_price: 0.5e-6 },
    { ...basePricing, min_tokens: 272000, max_tokens: null, tier_label: '>272K', input_price: 10e-6, output_price: 45e-6, cache_write_price: 12.5e-6, cache_read_price: 1e-6 },
  ]
  const ladderModel = (overrides: Partial<PlazaModel> = {}): PlazaModel => model('gpt-5.6-sol', 'openai', {
    pricing: { ...basePricing, input_price: 5e-6, output_price: 30e-6, cache_write_price: 6.25e-6, cache_read_price: 0.5e-6, intervals: ladder },
    official_pricing: { ...basePricing, input_price: 5e-6, output_price: 30e-6, cache_write_price: 6.25e-6, cache_read_price: 0.5e-6, intervals: ladder },
    long_context_basis: 'whole_request', ...overrides,
  })
  const cells = (page: ReturnType<typeof render>) => Array.from(page.container.querySelector('tbody.record-group tr')!.querySelectorAll('td'))
  const timed = (): PlazaModel => model('deepseek-chat', 'deepseek', {
    pricing: { ...basePricing, input_price: 3e-6, output_price: 15e-6, cache_write_price: 3.75e-6, cache_read_price: 0.3e-6, intervals: [] },
    official_pricing: { input_price: 3e-6, output_price: 15e-6, cache_write_price: 3.75e-6, cache_write_1h_price: 6e-6, cache_read_price: 0.3e-6 },
    time_pricing: { timezone: 'Asia/Shanghai', periods: [
      { start_time: '00:30', end_time: '08:30:00', multiplier: 0.5 },
      { start_time: '18:00', end_time: '22:00', multiplier: 1.2 },
    ] },
  })

  it('preserves source precision at multiplier one including cache write and read', () => {
    const page = render(<PlazaModelPricingTable models={[ladderModel({ pricing: { ...basePricing, intervals: [] } })]} rateMultiplier={1} />)
    expect(page.container.textContent).toContain('$5.00')
    expect(page.container.textContent).toContain('$30.00')
    expect(page.container.textContent).toContain('$6.25')
    expect(page.container.textContent).toContain('$0.50')
    expect(page.container.textContent).toContain('1x')
  })
  it('orders every configured reasoning level and omits unconfigured Fable charges', () => {
    const page = render(<PlazaModelPricingTable models={[ladderModel({ name: 'claude-fable-5-1', pricing: { ...basePricing, intervals: [], reasoning_effort_multipliers: { max: 3, none: 0.5, high: 1.5 } as never } })]} rateMultiplier={1} />)
    const badges = Array.from(page.container.querySelectorAll('[data-reasoning-effort]'))
    expect(badges.map(badge => badge.getAttribute('data-reasoning-effort'))).toEqual(['none', 'high', 'max'])
    expect(badges.map(badge => badge.getAttribute('title'))).toEqual(['none', 'high', 'max'].map(effort => i18next.t('modelPlaza.table.reasoningMultiplierHint', { effort, multiplier: { none: 0.5, high: 1.5, max: 3 }[effort] })))
    page.rerender(<PlazaModelPricingTable models={[ladderModel({ name: 'claude-fable-5-1', pricing: { ...basePricing, intervals: [] } })]} rateMultiplier={1} />)
    expect(page.container.querySelector('[data-reasoning-effort]')).toBeNull()
  })
  it('breaks equal official output price ties by descending model version', () => {
    const page = render(<PlazaModelPricingTable models={[ladderModel({ name: 'gpt-5.5' }), ladderModel({ name: 'gpt-5.6-sol' })]} rateMultiplier={1} />)
    expect(Array.from(page.container.querySelectorAll('tbody.record-group tr')).map(row => row.querySelector('td button')?.textContent)).toEqual(['gpt-5.6-sol', 'gpt-5.5'])
  })
  it('keeps token models ahead of image meters regardless of official price', () => {
    const image = ladderModel({ name: 'gpt-image-2', pricing: { ...basePricing, billing_mode: 'image', per_request_price: 0.002, intervals: [] } })
    const low = ladderModel({ name: 'gpt-5.6-luna', official_pricing: { ...basePricing, output_price: 6e-6, intervals: [] } })
    const high = ladderModel({ name: 'gpt-5.6-terra', official_pricing: { ...basePricing, output_price: 15e-6, intervals: [] } })
    const page = render(<PlazaModelPricingTable models={[high, image, low]} rateMultiplier={1} />)
    expect(Array.from(page.container.querySelectorAll('tbody.record-group tr')).map(row => row.querySelector('td button')?.textContent)).toEqual(['gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-image-2'])
  })
  it('separates paid and official headers into input output and cache columns', () => {
    const page = render(<PlazaModelPricingTable models={[ladderModel()]} rateMultiplier={1} />)
    const headings = Array.from(page.container.querySelectorAll('thead tr')).map(row => Array.from(row.querySelectorAll('th'), th => [th.textContent?.trim(), th.getAttribute('colspan')]))
    expect(headings[0]).toContainEqual([expect.stringContaining(i18next.t('modelPlaza.table.paidPrice')), '3'])
    expect(headings[0]).toContainEqual([expect.stringContaining(i18next.t('modelPlaza.table.officialPrice')), '3'])
    expect(headings[1].map(([label]) => label)).toEqual([i18next.t('modelPlaza.table.input'), i18next.t('modelPlaza.table.output'), i18next.t('modelPlaza.table.cache'), i18next.t('modelPlaza.table.input'), i18next.t('modelPlaza.table.output'), i18next.t('modelPlaza.table.cache')])
    expect(cells(page)).toHaveLength(8)
  })
  it('shows official 1h cache and dashes all official columns when absent', () => {
    const page = render(<PlazaModelPricingTable models={[timed()]} rateMultiplier={1} />)
    expect(cells(page)[6].textContent).toContain('(1h $6.00)')
    page.rerender(<PlazaModelPricingTable models={[{ ...timed(), official_pricing: null }]} rateMultiplier={1} />)
    expect(cells(page).slice(4, 6).map(cell => cell.textContent?.trim())).toEqual(['-', '-'])
  })
  it('keeps paid 5m and 1h cache durations separate', () => {
    const m = timed(); m.pricing!.cache_write_1h_price = 7e-6
    const page = render(<PlazaModelPricingTable models={[m]} rateMultiplier={1} />)
    expect(cells(page)[3].textContent).toContain('$3.75')
    expect(cells(page)[3].textContent).toContain('(1h $7.00)')
  })
  it('multiplies per-request prices without presenting token official prices', () => {
    const m = ladderModel({ name: 'search', official_pricing: null, pricing: { ...basePricing, billing_mode: 'per_request', per_request_price: 0.04, intervals: [] } })
    const page = render(<PlazaModelPricingTable models={[m]} rateMultiplier={0.5} />)
    expect(cells(page)[1]).toHaveTextContent('$0.02')
    expect(cells(page)[1]).toHaveTextContent(i18next.t('modelPlaza.table.perUnitRequest'))
    expect(cells(page).slice(2, 5).map(cell => cell.textContent?.trim())).toEqual(['-', '-', '-'])
  })
  it('inlines discounted token tiers into input and output columns', () => {
    const page = render(<PlazaModelPricingTable models={[ladderModel()]} rateMultiplier={0.5} />)
    expect(cells(page)[1].textContent).toContain('≤272K $2.50')
    expect(cells(page)[1].textContent).toContain('>272K $5.00')
    expect(cells(page)[2].textContent).toContain('$15.00')
    expect(cells(page)[2].textContent).toContain('$22.50')
    expect(cells(page)[2].textContent).not.toContain('272K')
  })
  it('derives all meter tiers from base prices when only interval multipliers are set', () => {
    const m = ladderModel({ official_pricing: null, pricing: { ...basePricing, input_price: 10e-6, output_price: 50e-6, cache_write_price: 12.5e-6, cache_write_1h_price: 12.5e-6, cache_read_price: 2e-6, intervals: [
      { ...basePricing, min_tokens: 0, max_tokens: 272000, tier_label: '≤272K', input_price: null, output_price: null },
      { ...basePricing, min_tokens: 272000, max_tokens: null, tier_label: '>272K', input_price: null, output_price: null, cache_write_price: null, cache_read_price: null, input_multiplier: 2, output_multiplier: 1.5, cache_write_multiplier: 2, cache_read_multiplier: 2 },
    ] } })
    const page = render(<PlazaModelPricingTable models={[m]} rateMultiplier={1} />)
    expect(cells(page)[1].textContent).toContain('$10.00')
    expect(cells(page)[1].textContent).toContain('$20.00')
    expect(cells(page)[2].textContent).toContain('$50.00')
    expect(cells(page)[2].textContent).toContain('$75.00')
    expect(cells(page)[3].textContent).toContain('$12.50')
    expect(cells(page)[3].textContent).toContain('$2.00')
    expect(cells(page)[3].textContent).toContain('$25.00')
    expect(cells(page)[3].textContent).toContain('$4.00')
  })
  it('still uses group rates for image meters when independent image rates are off', () => {
    const m = ladderModel({ pricing: { ...basePricing, billing_mode: 'image', per_request_price: 0.2, intervals: [] } })
    const page = render(<PlazaModelPricingTable models={[m]} rateMultiplier={0.1} imageRateIndependent={false} imageRateMultiplier={9} />)
    expect(cells(page)[1]).toHaveTextContent('$0.02')
    expect(cells(page).at(-1)).toHaveTextContent('0.1x')
  })
  it('renders image resolution chips without treating image output token price as a request meter', () => {
    const m = ladderModel({ pricing: { ...basePricing, billing_mode: 'image', image_output_price: 3e-5, per_request_price: null, intervals: [
      { ...basePricing, min_tokens: 0, max_tokens: null, tier_label: '1K', per_request_price: 0.01 },
      { ...basePricing, min_tokens: 0, max_tokens: null, tier_label: '2K', per_request_price: 0.02 },
    ] } })
    const page = render(<PlazaModelPricingTable models={[m]} rateMultiplier={0.1} />)
    expect(cells(page)[1].textContent).toContain('1K $0.001')
    expect(cells(page)[1].textContent).toContain('2K $0.002')
    expect(cells(page)[1].textContent).toContain(i18next.t('modelPlaza.table.perUnitImage'))
    expect(page.container.textContent).not.toContain('$0.000003')
  })
  it('distinguishes same-named composite offers by platform badge', () => {
    const page = render(<PlazaModelPricingTable models={[ladderModel({ platform: 'anthropic' }), ladderModel()]} platform="composite" rateMultiplier={1} />)
    const rows = Array.from(page.container.querySelectorAll('tbody.record-group tr'))
    expect(rows).toHaveLength(2)
    expect(rows.map(row => row.querySelector('td')?.textContent)).toEqual(['gpt-5.6-solAnthropic', 'gpt-5.6-solOpenAI'])
  })
  it('aligns discounted paid cache tiers and labels tiers only in input', () => {
    const page = render(<PlazaModelPricingTable models={[ladderModel()]} rateMultiplier={0.5} />)
    const td = cells(page)
    expect(Array.from(td[3].querySelectorAll('.leading-5')).map(row => row.textContent)).toEqual([
      expect.stringContaining('$3.125'), expect.stringContaining('$6.25'),
    ])
    expect(td[3].textContent).toContain('$6.25')
    expect(td[3].textContent).toContain('$0.50')
    expect(td[1].textContent).toContain('≤272K')
    expect(td[1].textContent).toContain('>272K')
    expect(td[2].textContent).not.toContain('272K')
    expect(td[3].textContent).not.toContain('272K')
    expect(td[1].querySelectorAll('.leading-5')).toHaveLength(2)
    expect(td[2].querySelectorAll('.leading-5')).toHaveLength(2)
  })
  it('keeps official tiers unmultiplied and excludes inline 1h cache', () => {
    const page = render(<PlazaModelPricingTable models={[ladderModel()]} rateMultiplier={0.5} />)
    const td = cells(page)
    expect(td[4].textContent).toContain('$5.00')
    expect(td[4].textContent).toContain('$10.00')
    expect(td[5].textContent).toContain('$30.00')
    expect(td[5].textContent).toContain('$45.00')
    expect(td[6].textContent).toContain('$6.25')
    expect(td[6].textContent).toContain('$12.50')
    expect(td[6].textContent).not.toContain('(1h')
  })
  it('uses whole-request hints or marginal badge and explanation for tier labels', () => {
    const whole = render(<PlazaModelPricingTable models={[ladderModel()]} rateMultiplier={1} />)
    expect(Array.from(whole.container.querySelectorAll('[title]')).map(el => el.getAttribute('title'))).toContain(i18next.t('modelPlaza.table.tierHint'))
    expect(whole.container.textContent).not.toContain(i18next.t('modelPlaza.table.marginalBadge'))
    whole.rerender(<PlazaModelPricingTable models={[ladderModel({ long_context_basis: 'marginal' })]} rateMultiplier={1} />)
    expect(Array.from(whole.container.querySelectorAll('[title]')).map(el => el.getAttribute('title'))).toContain(i18next.t('modelPlaza.table.tierHintMarginal'))
    expect(whole.container.querySelector('tbody td')?.textContent).toContain(i18next.t('modelPlaza.table.marginalBadge'))
  })
  it('generates and sorts unlabeled tiers by ascending lower bound', () => {
    const m = ladderModel({ pricing: { ...basePricing, intervals: [
      { ...ladder[1], min_tokens: 1000000, tier_label: '' },
      { ...ladder[0], min_tokens: 100000, max_tokens: 200000, tier_label: '' },
      { ...ladder[0], max_tokens: 100000, tier_label: '' },
      { ...ladder[1], min_tokens: 200000, max_tokens: 1000000, tier_label: '' },
    ] } })
    const page = render(<PlazaModelPricingTable models={[m]} rateMultiplier={1} />)
    expect(Array.from(cells(page)[1].querySelectorAll('.leading-5')).map(row => row.textContent?.trim().split(/\s+/)[0])).toEqual(['≤100K', '≤200K', '≤1M', '>1M'])
  })
  it('keeps flat official prices and two paid cache rows for legacy responses without intervals', () => {
    const page = render(<PlazaModelPricingTable models={[timed()]} rateMultiplier={1} />)
    const td = cells(page)
    expect(td[3].querySelectorAll('.leading-5')).toHaveLength(0)
    expect(td[3].textContent).toContain(i18next.t('modelPlaza.table.cacheWrite'))
    expect(td[3].textContent).toContain(i18next.t('modelPlaza.table.cacheRead'))
    expect(td[6].textContent).toContain('(1h')
  })
  it('wraps base and time rows in one card with only outer corners', () => {
    const page = render(<PlazaModelPricingTable models={[timed()]} rateMultiplier={1} />)
    const rows = Array.from(page.container.querySelectorAll('tbody.record-group tr'))
    expect(rows).toHaveLength(3)
    expect(rows.map(row => Array.from(row.querySelectorAll('td'), cell => cell.getAttribute('data-record-edges')))).toEqual([
      ['t l tl', 't', 't', 't', 't', 't', 't', 't r tr'],
      ['l', '', '', '', '', '', '', 'r'],
      ['b l bl', 'b', 'b', 'b', 'b', 'b', 'b', 'b r br'],
    ])
  })
  it('prefixes weekday-only rows and replaces the weekend fallback hint', () => {
    const m = timed(); m.time_pricing!.weekdays_only = true
    const page = render(<PlazaModelPricingTable models={[m]} rateMultiplier={1} />)
    const rows = page.container.querySelectorAll('tbody.record-group tr')
    expect(rows[1].querySelector('td')?.textContent).toContain(i18next.t('modelPlaza.table.timePricingWeekdays'))
    const hint = rows[1].querySelector('td [title*="Asia/Shanghai"]')?.getAttribute('title')
    expect(hint).toContain('weekends')
    expect(hint).toContain('On weekdays (Mon–Fri) only')
  })
  it('omits weekday prefix for daily time pricing', () => {
    const page = render(<PlazaModelPricingTable models={[timed()]} rateMultiplier={1} />)
    expect(page.container.textContent).not.toContain(i18next.t('modelPlaza.table.timePricingWeekdays'))
    expect(page.container.querySelector('td [title*="Asia/Shanghai"]')).toBeInTheDocument()
  })
  it('discloses peak windows in hints without applying peak to row prices or rates', () => {
    const window = '14:00-18:00 ×1.5 (UTC+08:00)'
    const page = render(<PlazaModelPricingTable models={[timed()]} rateMultiplier={0.8} peakWindow={window} peakRateMultiplier={1.5} />)
    const row = page.container.querySelectorAll('tbody.record-group tr')[1]
    const hint = row.querySelector('td [title*="Asia/Shanghai"]')?.getAttribute('title')
    expect(hint).toContain(window)
    expect(hint).toContain('exclude the peak-hour rate')
    expect(row.querySelectorAll('td')[1]).toHaveTextContent('$1.20')
    expect(row.querySelector('td:last-child')).toHaveTextContent('0.4x')
  })
  it('omits peak disclosure when no window is configured', () => {
    const page = render(<PlazaModelPricingTable models={[timed()]} rateMultiplier={1} />)
    expect(page.container.querySelector('[title*="peak"]')?.getAttribute('title') ?? '').not.toContain(i18next.t('modelPlaza.table.timePricingRowHintPeak'))
  })
})
