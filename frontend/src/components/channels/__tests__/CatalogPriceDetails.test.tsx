import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CatalogPriceDetails from '../CatalogPriceDetails'
import { catalogModels } from '../catalog'
import { group, offer, pricing } from './catalogFixtures'

const copy = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/useClipboard', () => ({ useClipboard: () => ({ copied: false, copyToClipboard: copy }) }))
vi.mock('i18next', () => ({
  default: {
    t: (key: string, params?: unknown) => key + (params ? JSON.stringify(params) : ''),
    resolvedLanguage: 'en', language: 'en', on: vi.fn(), off: vi.fn(),
  },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

beforeEach(() => {
  vi.clearAllMocks()
  copy.mockResolvedValue(true)
})

function mountDetails(model: ReturnType<typeof catalogModels>[number], onClose = vi.fn()) {
  return { ...render(<CatalogPriceDetails model={model} rateUnavailable={false} onClose={onClose} />), onClose }
}
const ready = () => act(async () => { await Promise.resolve() })

describe('catalog quote disclosure', () => {
  it('omits duplicate h3 title, copies the currently opened model ID and resets disclosures when switching models', async () => {
    const models = catalogModels([group(1, [offer('Exact-ID'), offer('another-ID')])])
    const view = mountDetails(models[0]!)
    await ready()
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Exact-ID')
    expect(document.querySelector('.catalog-dialog-topbar h3')).toBeNull()
    fireEvent.click(document.querySelector('.catalog-copy-model')!)
    expect(copy).toHaveBeenLastCalledWith('Exact-ID')
    expect(view.onClose).not.toHaveBeenCalled()
    fireEvent.click(document.querySelector('.catalog-toggle-all-btn')!)
    expect(document.querySelector('.catalog-toggle-all-btn')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(document.querySelector('summary')!)
    expect(document.querySelector('.catalog-quote')).not.toBeNull()
    view.rerender(<CatalogPriceDetails model={models[1]!} rateUnavailable={false} onClose={view.onClose} />)
    await ready()
    expect(screen.getByRole('dialog')).toHaveTextContent('another-ID')
    expect(document.querySelector('.catalog-quote')).toBeNull()
    expect(document.querySelector('.catalog-toggle-all-btn')).toHaveAttribute('aria-pressed', 'false')
    expect(document.querySelector('.catalog-quote-disclosure')).toHaveAttribute('hidden')
    fireEvent.click(document.querySelector('.catalog-copy-model')!)
    expect(copy).toHaveBeenLastCalledWith('another-ID')
  })

  it.each([26, 50, 200])('compares all %i authorized quotes immediately, hides closed disclosures and mounts detailed tables only on demand', async count => {
    const model = catalogModels(Array.from({ length: count }, (_, index) => group(index + 1, [offer('claude-sonnet-4-6', {
      offer_key: `quote-${index}`, service_tier_pricing: [{ name: 'priority', pricing: pricing(6e-6) }],
    })])))[0]!
    mountDetails(model)
    await ready()
    expect(document.querySelectorAll('.catalog-comparison tbody tr')).toHaveLength(count)
    const disclosures = Array.from(document.querySelectorAll('.catalog-quote-disclosure'))
    expect(disclosures).toHaveLength(count)
    expect(disclosures.every(disclosure => disclosure.hasAttribute('hidden'))).toBe(true)
    expect(document.querySelectorAll('.catalog-quote')).toHaveLength(0)
    expect(document.querySelectorAll('table')).toHaveLength(1)
    const requested = disclosures.find(disclosure => disclosure.querySelector('summary .font-semibold')?.textContent === `Group ${count}`)!
    fireEvent.click(requested.querySelector('summary')!)
    expect(requested).not.toHaveAttribute('hidden')
    expect(document.querySelectorAll('.catalog-quote')).toHaveLength(1)
    expect(requested.querySelector('.catalog-quote')).toHaveTextContent(`Group ${count}`)
    expect(requested.querySelector('.catalog-quote details table')).toBeNull()
    fireEvent.click(requested.querySelector('summary')!)
    expect(document.querySelectorAll('.catalog-quote')).toHaveLength(0)
    expect(requested).toHaveAttribute('hidden')
  })

  it('links comparison table row clicks in single-focus mode and supports multi-open when showing all disclosures', async () => {
    const model = catalogModels([
      group(1, [offer('shared-model', { offer_key: 'q-1' })]),
      group(2, [offer('shared-model', { offer_key: 'q-2' })]),
      group(3, [offer('shared-model', { offer_key: 'q-3' })]),
    ])[0]!
    mountDetails(model)
    await ready()
    const rows = Array.from(document.querySelectorAll('.catalog-comparison tbody tr')) as HTMLElement[]
    const disclosures = Array.from(document.querySelectorAll('.catalog-quote-disclosure'))
    expect(disclosures.every(disclosure => disclosure.hasAttribute('hidden'))).toBe(true)

    fireEvent.click(rows[1]!)
    expect(rows[1]).toHaveClass('is-selected')
    expect(disclosures[1]).not.toHaveAttribute('hidden')
    expect(disclosures[0]).toHaveAttribute('hidden')
    expect(document.querySelectorAll('.catalog-quote')).toHaveLength(1)
    expect(document.querySelector('.catalog-quote')).toHaveTextContent('Group 2')

    fireEvent.click(rows[2]!)
    expect(rows[1]).not.toHaveClass('is-selected')
    expect(rows[2]).toHaveClass('is-selected')
    expect(disclosures[1]).toHaveAttribute('hidden')
    expect(disclosures[2]).not.toHaveAttribute('hidden')
    expect(document.querySelectorAll('.catalog-quote')).toHaveLength(1)
    expect(document.querySelector('.catalog-quote')).toHaveTextContent('Group 3')

    fireEvent.click(rows[2]!)
    expect(rows[2]).not.toHaveClass('is-selected')
    expect(document.querySelectorAll('.catalog-quote')).toHaveLength(0)

    fireEvent.click(document.querySelector('.catalog-toggle-all-btn')!)
    expect(disclosures.every(disclosure => !disclosure.hasAttribute('hidden'))).toBe(true)
    fireEvent.click(rows[0]!)
    fireEvent.click(rows[1]!)
    expect(document.querySelectorAll('.catalog-quote')).toHaveLength(2)
    expect(rows[0]).toHaveClass('is-selected')
    expect(rows[1]).toHaveClass('is-selected')
  })
})
