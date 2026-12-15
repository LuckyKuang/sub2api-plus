import userEvent from '@testing-library/user-event'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { group, offer, rateQuote } from '@/components/channels/__tests__/catalogFixtures'
import { useAppStore } from '@/stores/app'
import { clearAvailableChannelCatalogCache } from '@/utils/availableChannelCatalogCache'
import { renderUser, testSettings } from './helpers'
import AvailableChannelsPage from '../AvailableChannelsPage'
import type { CatalogGroup, ChannelCatalog } from '@/api/channels'
import type { CatalogLayout } from '@/types'

const mocks = vi.hoisted(() => ({ catalog: vi.fn(), detail: vi.fn() }))
vi.mock('@/api/channels', () => ({
  getCatalog: mocks.catalog, getCatalogDetail: mocks.detail,
  default: { getCatalog: mocks.catalog, getCatalogDetail: mocks.detail, getAvailable: vi.fn(), getKeyQuotes: vi.fn() },
}))
const data = (...groups: CatalogGroup[]): ChannelCatalog => ({ groups, user_rate_status: 'loaded' })
const initial = data(group(1, [offer('second'), offer('first'), offer('claude', { platform: 'anthropic' })]))
const page = () => renderUser(<AvailableChannelsPage />)
const policy = (layout: CatalogLayout) => act(() => {
  useAppStore.setState({ cachedPublicSettings: { ...testSettings, available_channels_layout: layout } })
})
const names = () => Array.from(document.querySelectorAll('[data-testid="catalog-results"] .catalog-model-name, [data-testid="catalog-results"] .catalog-card-name'), e => e.textContent)
const refresh = () => fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
beforeEach(() => {
  mocks.catalog.mockReset().mockResolvedValue(initial)
  mocks.detail.mockReset().mockResolvedValue(initial)
  localStorage.clear(); clearAvailableChannelCatalogCache(); policy('list')
})
afterEach(() => { cleanup(); clearAvailableChannelCatalogCache(); vi.restoreAllMocks() })

describe('available channels user page (Vue parity)', () => {
  it('renders the full sorted catalog, platform counts and the live summary', async () => {
    await page()
    await screen.findByText('first')
    expect(names()).toEqual(['claude', 'first', 'second'])
    expect(screen.getByText('3 models')).toBeInTheDocument()
    const chip = screen.getByRole('button', { name: /anthropic/ })
    expect(within(chip).getByText('1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reset filters' }).className).toContain('is-idle')
  })

  it('filters locally by search and platform without another catalog read, then resets', async () => {
    const u = userEvent.setup()
    await page()
    await screen.findByText('first')
    await u.type(screen.getByRole('searchbox'), 'cl')
    expect(names()).toEqual(['claude'])
    await u.click(screen.getByRole('button', { name: 'Reset filters' }))
    expect(names()).toEqual(['claude', 'first', 'second'])
    await u.click(screen.getByRole('button', { name: /anthropic/ }))
    expect(names()).toEqual(['claude'])
    expect(screen.getByRole('button', { name: 'Reset filters' }).className).not.toContain('is-idle')
    expect(mocks.catalog).toHaveBeenCalledTimes(1)
  })

  it('shows the reference-range notice when personal rates are unavailable', async () => {
    mocks.catalog.mockResolvedValueOnce({ groups: [group(1, [offer('first')])], user_rate_status: 'unavailable' })
    await page()
    await screen.findByText('first')
    expect(screen.getByRole('status')).toHaveTextContent('Default-rate reference prices')
  })

  it('opens model details with every quote, expands one quote and toggles all disclosures', async () => {
    const duplicate = data(
      group(1, [offer('same', { offer_key: 'one' })]),
      group(2, [offer('same', { offer_key: 'two', rate_quote: rateQuote(0) })], { is_exclusive: true }),
    )
    mocks.catalog.mockResolvedValueOnce(duplicate); mocks.detail.mockResolvedValueOnce(duplicate)
    const u = userEvent.setup()
    await page()
    await screen.findByText('same')
    expect(screen.getAllByText('same')).toHaveLength(1)
    await u.click(screen.getByRole('button', { name: 'View all quotes for same' }))
    const dialog = await screen.findByRole('dialog')
    expect((await within(dialog).findAllByText('Group 1')).length).toBeGreaterThan(0)
    expect(within(dialog).getAllByText('Group 2').length).toBeGreaterThan(0)
    expect(within(dialog).getAllByText(/Exclusive/).length).toBeGreaterThan(0)
    fireEvent.click(dialog.querySelectorAll('.catalog-comparison-row')[0])
    await waitFor(() => expect(dialog.querySelectorAll('.catalog-quote').length).toBeGreaterThan(0))
    await u.click(within(dialog).getByRole('button', { name: 'Show all disclosures (2)' }))
    expect(within(dialog).getByRole('button', { name: 'Show selected only' })).toBeInTheDocument()
    expect(mocks.detail).toHaveBeenCalledTimes(1)
  })

  it('shows the error state with retry and recovers on demand', async () => {
    mocks.catalog.mockRejectedValueOnce(new Error('offline'))
    await page()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('offline')
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }))
    await screen.findByText('first')
    expect(mocks.catalog).toHaveBeenCalledTimes(2)
  })

  it('reuses the successful catalog on return and bypasses it on manual refresh', async () => {
    const first = await page()
    await screen.findByText('first')
    first.unmount()
    await page()
    await screen.findByText('first')
    expect(mocks.catalog).toHaveBeenCalledTimes(1)
    refresh()
    await waitFor(() => expect(mocks.catalog).toHaveBeenCalledTimes(2))
  })

  it('switches between list and card when both layouts are enabled and keeps browsing state', async () => {
    policy('both')
    const u = userEvent.setup()
    await page()
    await screen.findByText('first')
    const search = screen.getByRole('searchbox')
    await u.type(search, 'f')
    await u.click(screen.getByRole('button', { name: 'Cards' }))
    expect(document.querySelectorAll('.catalog-model-card')).toHaveLength(1)
    await u.click(screen.getByRole('button', { name: 'List' }))
    expect(names()).toEqual(['first'])
    expect(search).toHaveValue('f')
  })

  it('copies a model id from the list and marks the copy button as copied', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await page()
    await screen.findByText('first')
    fireEvent.click(screen.getByRole('button', { name: 'Copy model ID: first' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('first'))
    expect(screen.getByRole('button', { name: 'Copy model ID: first' }).className).toContain('is-copied')
  })
})
