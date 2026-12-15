// Success: one row per platform and model; independently calculated ranges.
// Failure: clipboard rejection and missing prices. Boundaries: free and mixed units.
// Effects: copy must not open details, and feedback expires after 1400ms.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { CatalogResults } from '../CatalogResults'
import { catalogModels } from '../catalog'
import { group, offer, pricing, rateQuote } from './catalogFixtures'
import { useAppStore } from '@/stores/app'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

describe('available-channel list', () => {
  afterEach(() => {
    useAppStore.getState().clearAllToasts()
    vi.useRealTimers()
  })

  it('renders a unified directory, keeps duplicate names across platforms and copies the actual ID with feedback', async () => {
    vi.useFakeTimers()
    const models = catalogModels([
      group(1, [offer('Exact-ID'), offer('second')]),
      group(2, [offer('Exact-ID', { platform: 'anthropic' })]),
    ])
    const copy = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copy } })
    const select = vi.fn()
    const { container } = render(<CatalogResults models={models} layout="list" unavailable={false} onSelect={select} />)
    expect(container.querySelectorAll('section')).toHaveLength(0)
    const rows = screen.getAllByRole('listitem')
    expect(rows.map(row => row.dataset.platform)).toEqual(['openai', 'openai', 'anthropic'])
    expect(screen.getAllByRole('heading').map(node => node.textContent)).toEqual(['Exact-ID', 'second', 'Exact-ID'])
    const trigger = rows[0]!.querySelector('.catalog-list-open')!
    expect(trigger.tagName).toBe('BUTTON')
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog')
    expect(trigger.querySelector('button')).toBeNull()
    fireEvent.click(trigger)
    expect(select.mock.calls[0]![0]).toMatchObject({ name: 'Exact-ID', platform: 'openai', quotes: [{ group: { id: 1 }, offer: { name: 'Exact-ID' } }] })
    const button = rows[0]!.querySelector('.catalog-copy-model')!
    await act(async () => { fireEvent.click(button) })
    expect(copy).toHaveBeenLastCalledWith('Exact-ID')
    expect(select).toHaveBeenCalledOnce()
    expect(button).toHaveClass('is-copied')
    await act(async () => { await vi.advanceTimersByTimeAsync(1400) })
    expect(button).not.toHaveClass('is-copied')
    copy.mockRejectedValueOnce(new Error('denied'))
    await act(async () => { fireEvent.click(button) })
    expect(button).not.toHaveClass('is-copied')
  })

  it('shows independently calculated effective input/output ranges and all condition labels', () => {
    // $2/$10 per million, at effective rates 0.5 and 2, yields $1–$4/$5–$20.
    const models = catalogModels([
      group(1, [offer('shared', { rate_quote: rateQuote(0.5, { base_source: 'personal' }) })], { is_exclusive: true }),
      group(2, [offer('shared', { rate_quote: rateQuote(2), pricing: { ...pricing(), intervals: [{ ...pricing(), min_tokens: 0, max_tokens: 1000, per_request_price: null }] } })], { peak_rate_enabled: true }),
    ])
    const { container } = render(<CatalogResults models={models} layout="list" unavailable={false} onSelect={vi.fn()} />)
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(container.textContent).toContain('$1–$4')
    expect(container.textContent).toContain('$5–$20')
    expect(container.textContent).toContain('availableChannels.catalog.personalRate')
    expect(container.textContent).toContain('availableChannels.exclusive')
    expect(container.textContent).toContain('availableChannels.catalog.someTiered')
    expect(container.textContent).toContain('availableChannels.catalog.someDynamic')
    expect(models[0]!.quotes).toHaveLength(2)
  })

  it('keeps zero, unknown and mixed billing units distinct, and labels unavailable rates', () => {
    const models = catalogModels([
      group(1, [
        offer('free', { pricing: { ...pricing(0), output_price: 0 } }),
        offer('unknown', { pricing: null, price_status: 'unknown', price_reason: 'pricing_unavailable' }),
        offer('mixed'),
      ]),
      group(2, [offer('mixed', { billing_unit: 'image', billing_mode: 'image', pricing: { ...pricing(), billing_mode: 'image', per_request_price: 0.25 } })]),
    ])
    const { container } = render(<CatalogResults models={models} layout="list" unavailable={true} onSelect={vi.fn()} />)
    const rows = screen.getAllByRole('listitem')
    expect(rows[0]!.textContent).toContain('$0')
    expect(rows[1]!.textContent).toContain('—')
    expect(rows[1]!.textContent).not.toContain('$0')
    expect(rows[1]!.textContent).toContain('availableChannels.catalog.reasons.pricing_unavailable')
    expect(rows[2]!.textContent).toContain('availableChannels.catalog.multipleUnits')
    expect(rows[2]!.textContent).toContain('availableChannels.catalog.units.token')
    expect(rows[2]!.textContent).toContain('availableChannels.catalog.units.image')
    expect(rows[2]!.textContent).toContain('$0.25')
    expect(container.textContent).toContain('availableChannels.catalog.referenceRange')
  })
})
