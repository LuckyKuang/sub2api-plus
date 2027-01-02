import userEvent from '@testing-library/user-event'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { group, offer, rateQuote } from '@/components/channels/__tests__/catalogFixtures'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { useAdminSupportViewStore } from '@/stores/adminSupportView'
import { setAdminSupportContext } from '@/utils/adminSupportContext'
import { setLocale } from '@/i18n'
import { clearAvailableChannelCatalogCache } from '@/utils/availableChannelCatalogCache'
import { renderUser, testSettings, testUser } from './helpers'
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
afterEach(() => { cleanup(); clearAvailableChannelCatalogCache(); setAdminSupportContext(null); useAdminSupportViewStore.getState().clearTarget(); vi.restoreAllMocks() })

describe('available channels user page (port parity)', () => {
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
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true })
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await page()
    await screen.findByText('first')
    fireEvent.click(screen.getByRole('button', { name: 'Copy model ID: first' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('first'))
    expect(screen.getByRole('button', { name: 'Copy model ID: first' }).className).toContain('is-copied')
  })
})

const detailButton = (model: string) => screen.getByRole('button', { name: `View all quotes for ${model}` })

describe('available channels caching, identities and refresh ownership', () => {
  it('locks each single layout and adopts policy updates without another read', async () => {
    await page()
    await screen.findByText('first')
    expect(document.querySelector('.segmented-control')).toBeNull()
    expect(names()).toEqual(['claude', 'first', 'second'])
    fireEvent.click(detailButton('claude'))
    expect(await screen.findByRole('dialog')).toHaveTextContent('claude')
    policy('card')
    expect(document.querySelectorAll('.catalog-model-card')).toHaveLength(3)
    expect(screen.getByRole('dialog')).toHaveTextContent('claude')
    expect(document.querySelector('.segmented-control')).toBeNull()
    policy('list')
    expect(names()).toEqual(['claude', 'first', 'second'])
    expect(screen.getByRole('dialog')).toHaveTextContent('claude')
    expect(mocks.catalog).toHaveBeenCalledTimes(1)
  }, 15_000)

  it('expires the catalog at 180 seconds without extending freshness on cache reads', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const started = new Date('2026-10-29T12:00:00Z')
      vi.setSystemTime(started)
      const first = await page()
      await screen.findByText('first')
      first.unmount()

      vi.setSystemTime(started.getTime() + 179_999)
      const fresh = await page()
      expect(document.querySelectorAll('.catalog-model-name')).toHaveLength(3)
      expect(mocks.catalog).toHaveBeenCalledTimes(1)
      fresh.unmount()

      vi.setSystemTime(started.getTime() + 180_000)
      mocks.catalog.mockResolvedValueOnce(data(group(1, [offer('after-expiry')])))
      await page()
      expect(document.querySelector('[aria-busy="true"]')).toBeTruthy()
      expect(mocks.catalog).toHaveBeenCalledTimes(2)
      expect(await screen.findByText('after-expiry')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('isolates cached user catalogs and ignores same-user profile refreshes', async () => {
    mocks.catalog.mockResolvedValueOnce(data(group(1, [offer('first-user')]))).mockResolvedValueOnce(data(group(2, [offer('second-user')])))
    await page()
    expect(await screen.findByText('first-user')).toBeInTheDocument()
    act(() => useAuthStore.setState({ user: { ...testUser, id: 7 } }))
    await act(async () => { await Promise.resolve() })
    expect(mocks.catalog).toHaveBeenCalledTimes(1)
    act(() => useAuthStore.setState({ user: { ...testUser, id: 8 } }))
    expect(await screen.findByText('second-user')).toBeInTheDocument()
    act(() => useAuthStore.setState({ user: { ...testUser, id: 7 } }))
    expect(await screen.findByText('first-user')).toBeInTheDocument()
    expect(mocks.catalog).toHaveBeenCalledTimes(2)
  }, 15_000)

  it('isolates assistance targets, assistance actors and the actor own-user view', async () => {
    mocks.catalog.mockResolvedValueOnce(data(group(1, [offer('own-view')])))
      .mockResolvedValueOnce(data(group(1, [offer('assisted-view')])))
      .mockResolvedValueOnce(data(group(2, [offer('other-target')])))
      .mockResolvedValueOnce(data(group(1, [offer('other-actor')])))
    await page()
    expect(await screen.findByText('own-view')).toBeInTheDocument()

    useAdminSupportViewStore.setState({ target: { id: 7, role: 'user' } as never })
    act(() => setAdminSupportContext({ actorId: 7, userId: 7 }))
    expect(await screen.findByText('assisted-view')).toBeInTheDocument()

    useAdminSupportViewStore.setState({ target: { id: 8, role: 'user' } as never })
    act(() => setAdminSupportContext({ actorId: 7, userId: 8 }))
    expect(await screen.findByText('other-target')).toBeInTheDocument()

    useAdminSupportViewStore.setState({ target: { id: 7, role: 'user' } as never })
    act(() => setAdminSupportContext({ actorId: 7, userId: 7 }))
    expect(await screen.findByText('assisted-view')).toBeInTheDocument()
    expect(mocks.catalog).toHaveBeenCalledTimes(3)

    act(() => useAuthStore.setState({ user: { ...testUser, id: 9 } }))
    act(() => setAdminSupportContext({ actorId: 9, userId: 7 }))
    expect(await screen.findByText('other-actor')).toBeInTheDocument()
    expect(mocks.catalog).toHaveBeenCalledTimes(4)
  }, 15_000)

  it('keeps localized catalogs separate while preserving the current model details', async () => {
    const catalogIn = (groupName: string) => data(group(1, [offer('first')], { name: groupName }))
    mocks.catalog.mockResolvedValueOnce(catalogIn('English group')).mockResolvedValueOnce(catalogIn('中文分组'))
    mocks.detail.mockResolvedValueOnce(catalogIn('English group')).mockResolvedValueOnce(catalogIn('中文分组')).mockResolvedValueOnce(catalogIn('English group'))
    try {
      await page()
      await screen.findByText('first')
      fireEvent.click(detailButton('first'))
      const dialog = await screen.findByRole('dialog')
      await waitFor(() => expect(within(dialog).getAllByText('English group').length).toBeGreaterThan(0))
      await setLocale('zh')
      await waitFor(() => expect(within(dialog).getAllByText('中文分组').length).toBeGreaterThan(0))
      await setLocale('en')
      await waitFor(() => expect(within(dialog).getAllByText('English group').length).toBeGreaterThan(0))
      expect(mocks.catalog).toHaveBeenCalledTimes(2)
    } finally {
      await setLocale('en')
    }
  }, 15_000)

  it.each(['unavailable', 'not_requested'] as const)('does not reuse a %s response as a fresh successful catalog', async (status) => {
    mocks.catalog.mockResolvedValueOnce({ groups: [group(1, [offer('incomplete')])], user_rate_status: status })
    const first = await page()
    await screen.findByText('incomplete')
    first.unmount()
    await page()
    expect(await screen.findByText('first')).toBeInTheDocument()
    expect(mocks.catalog).toHaveBeenCalledTimes(2)
  })

  it.each(['error', 'unavailable'] as const)('invalidates an older success when a manual refresh returns %s', async (outcome) => {
    const first = await page()
    await screen.findByText('first')
    if (outcome === 'error') mocks.catalog.mockRejectedValueOnce(new Error('offline'))
    else mocks.catalog.mockResolvedValueOnce({ groups: [], user_rate_status: 'unavailable' })
    refresh()
    if (outcome === 'error') await screen.findByRole('alert')
    else await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Default-rate reference prices'))
    first.unmount()
    mocks.catalog.mockResolvedValueOnce(data(group(1, [offer('new-success')])))
    await page()
    expect(await screen.findByText('new-success')).toBeInTheDocument()
    expect(mocks.catalog).toHaveBeenCalledTimes(3)
  }, 15_000)

  it('aborts an abandoned request and never caches its late successful response', async () => {
    let finish!: (catalog: ChannelCatalog) => void
    mocks.catalog.mockImplementationOnce(() => new Promise<ChannelCatalog>(resolve => { finish = resolve }))
    const first = await page()
    await waitFor(() => expect(mocks.catalog).toHaveBeenCalledTimes(1))
    const signal = mocks.catalog.mock.calls[0][0].signal as AbortSignal
    first.unmount()
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(signal.aborted).toBe(true)
    finish(data(group(1, [offer('abandoned')])))
    await act(async () => { await Promise.resolve() })
    await page()
    expect(await screen.findByText('first')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('abandoned')
    expect(document.querySelectorAll('.catalog-model-name')).toHaveLength(3)
    expect(mocks.catalog).toHaveBeenCalledTimes(2)
  })

  it('clears current details and rejects old responses when a new session uses the same user ID', async () => {
    const pageView = await page()
    await screen.findByText('first')
    fireEvent.click(detailButton('first'))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toBeTruthy()
    let finish!: (catalog: ChannelCatalog) => void
    mocks.catalog.mockImplementationOnce(() => new Promise<ChannelCatalog>(resolve => { finish = resolve }))
    refresh()
    const oldSignal = mocks.catalog.mock.calls[1][0].signal as AbortSignal
    mocks.catalog.mockResolvedValueOnce(data(group(1, [offer('new-session')])))
    act(() => clearAvailableChannelCatalogCache())
    expect(await screen.findByText('new-session')).toBeInTheDocument()
    expect(oldSignal.aborted).toBe(true)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    finish(data(group(1, [offer('old-session')])))
    await act(async () => { await Promise.resolve() })
    expect(screen.queryByText('old-session')).not.toBeInTheDocument()
    pageView.unmount()
    await page()
    expect(await screen.findByText('new-session')).toBeInTheDocument()
    expect(mocks.catalog).toHaveBeenCalledTimes(3)
  }, 15_000)

  it('aborts the previous locale read and does not cache a late response under another language', async () => {
    let finish!: (catalog: ChannelCatalog) => void
    mocks.catalog.mockImplementationOnce(() => new Promise<ChannelCatalog>(resolve => { finish = resolve }))
    try {
      await page()
      await waitFor(() => expect(mocks.catalog).toHaveBeenCalledTimes(1))
      const englishSignal = mocks.catalog.mock.calls[0][0].signal as AbortSignal
      mocks.catalog.mockResolvedValueOnce(data(group(1, [offer('中文模型')])))
      await setLocale('zh')
      expect(await screen.findByText('中文模型')).toBeInTheDocument()
      expect(englishSignal.aborted).toBe(true)
      finish(data(group(1, [offer('late-english')])))
      await act(async () => { await Promise.resolve() })
      expect(screen.queryByText('late-english')).not.toBeInTheDocument()
      expect(screen.getByText('中文模型')).toBeInTheDocument()
      mocks.catalog.mockResolvedValueOnce(data(group(1, [offer('fresh-english')])))
      await setLocale('en')
      expect(await screen.findByText('fresh-english')).toBeInTheDocument()
      expect(mocks.catalog).toHaveBeenCalledTimes(3)
    } finally {
      await setLocale('en')
    }
  }, 15_000)

  it('does not let one consumer cancellation cancel another consumer request', async () => {
    const finishes: Array<(catalog: ChannelCatalog) => void> = []
    mocks.catalog.mockImplementation(() => new Promise<ChannelCatalog>(resolve => finishes.push(resolve)))
    const first = await page()
    const second = await page()
    await waitFor(() => expect(mocks.catalog).toHaveBeenCalledTimes(2))
    const signals = mocks.catalog.mock.calls.map(call => call[0].signal as AbortSignal)
    first.unmount()
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(signals.map(signal => signal.aborted)).toEqual([true, false])
    finishes[1](data(group(1, [offer('remaining-consumer')])))
    finishes[0](data(group(1, [offer('cancelled-consumer')])))
    expect(await screen.findByText('remaining-consumer')).toBeInTheDocument()
    second.unmount()
    await page()
    expect(await screen.findByText('remaining-consumer')).toBeInTheDocument()
    expect(mocks.catalog).toHaveBeenCalledTimes(2)
  }, 15_000)

  it('keeps catalog requests manual across timers, focus and visibility changes', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    try {
      await page()
      await screen.findByText('first')
      expect(mocks.catalog).toHaveBeenCalledTimes(1)
      await act(async () => { await vi.advanceTimersByTimeAsync(180_000) })
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
      await act(async () => { await Promise.resolve() })
      expect(mocks.catalog).toHaveBeenCalledTimes(1)
      refresh()
      await waitFor(() => expect(mocks.catalog).toHaveBeenCalledTimes(2))
    } finally {
      vi.useRealTimers()
    }
  }, 15_000)

  it('keeps the consolidated toolbar with live summary outside the independently scrolling channel results', async () => {
    await page()
    await screen.findByText('first')
    const results = screen.getByTestId('catalog-results')
    const filters = screen.getByTestId('catalog-filters')
    expect(document.querySelector('.catalog-page')?.classList.contains('workspace-page')).toBe(true)
    expect(results.classList.contains('workspace-scroll')).toBe(true)
    expect(results.querySelectorAll('.catalog-list-row')).toHaveLength(3)
    expect(screen.queryByTestId('catalog-heading')).not.toBeInTheDocument()
    // The page title lives in the top bar (usePageMeta); the page body must not
    // repeat it as a second heading.
    expect(document.querySelector('.catalog-page .page-head-title')).toBeNull()
    expect(filters.classList.contains('workspace-fixed')).toBe(true)
    expect(filters.parentElement).toBe(results.parentElement)
    expect(results.contains(filters)).toBe(false)
    expect(filters.querySelector('[aria-live="polite"]')).toBeTruthy()
    expect(within(filters).getByRole('button', { name: 'Refresh' })).toBeInTheDocument()
    expect(filters.querySelector('.segmented-control')).toBeNull()
    expect(within(filters).getByRole('searchbox')).toBeInTheDocument()
  })

  it('preserves the platform and search through refresh in the pinned filter card', async () => {
    mocks.catalog.mockResolvedValue(data(
      group(1, [offer('model-a'), offer('model-z')]),
      group(2, [offer('model-other', { platform: 'anthropic' })]),
    ))
    await page()
    await screen.findByText('model-a')
    const filters = screen.getByTestId('catalog-filters')
    const results = screen.getByTestId('catalog-results')
    fireEvent.click(within(filters).getByRole('button', { name: /openai/ }))
    expect(mocks.catalog).toHaveBeenCalledOnce()
    fireEvent.change(within(filters).getByRole('searchbox'), { target: { value: 'model-' } })
    refresh()
    await waitFor(() => expect(mocks.catalog).toHaveBeenCalledTimes(2))
    expect(screen.getByTestId('catalog-results')).toBe(results)
    expect(within(filters).getByRole('searchbox')).toHaveValue('model-')
    expect(within(filters).getByRole('button', { name: /openai/ })).toHaveAttribute('aria-pressed', 'true')
    expect(names()).toEqual(['model-a', 'model-z'])
  })

  it('clears old quotes and open details on refresh error, then retries', async () => {
    await page()
    await screen.findByText('first')
    fireEvent.click(detailButton('claude'))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    mocks.catalog.mockRejectedValueOnce(new Error('offline'))
    refresh()
    expect(await screen.findByRole('alert')).toHaveTextContent('offline')
    expect(document.querySelectorAll('.catalog-list-row')).toHaveLength(0)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('first')).toBeInTheDocument()
    expect(document.querySelectorAll('.catalog-list-row')).toHaveLength(3)
  })

  it('discards stale responses across user changes and logout', async () => {
    let finish!: (catalog: ChannelCatalog) => void
    mocks.catalog.mockImplementationOnce(() => new Promise<ChannelCatalog>(resolve => { finish = resolve }))
    await page()
    await waitFor(() => expect(mocks.catalog).toHaveBeenCalledTimes(1))
    act(() => useAuthStore.setState({ user: { ...testUser, id: 8 } }))
    expect(await screen.findByText('first')).toBeInTheDocument()
    finish(data(group(9, [offer('previous-user-secret')])))
    await act(async () => { await Promise.resolve() })
    expect(document.body.textContent).not.toContain('previous-user-secret')
    act(() => useAuthStore.setState({ user: null }))
    await waitFor(() => expect(document.querySelectorAll('.catalog-list-row')).toHaveLength(0))
  }, 15_000)

  it('shows no-models when the authorized directory contains only empty groups', async () => {
    mocks.catalog.mockResolvedValue({ groups: [group(1, [])], user_rate_status: 'loaded' })
    await page()
    expect(await screen.findByText('No models configured')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'absent' } })
    expect(screen.getByText('No models configured')).toBeInTheDocument()
  })

  it('reconciles filters and closes details for an offer a successful refresh removed', async () => {
    await page()
    await screen.findByText('first')
    fireEvent.click(detailButton('claude'))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('claude')
    mocks.catalog.mockResolvedValueOnce(data(group(1, [offer('replacement')])))
    refresh()
    expect(await screen.findByText('replacement')).toBeInTheDocument()
    expect(names()).toEqual(['replacement'])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  }, 15_000)

  it('updates open model details when one referenced group is removed', async () => {
    const both = data(group(1, [offer('same', { offer_key: 'one' })]), group(2, [offer('same', { offer_key: 'two' })]))
    const onlySecond = data(group(2, [offer('same', { offer_key: 'two' })]))
    mocks.catalog.mockResolvedValueOnce(both)
    mocks.detail.mockResolvedValueOnce(both).mockResolvedValueOnce(onlySecond)
    await page()
    await screen.findByText('same')
    fireEvent.click(detailButton('same'))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(dialog.querySelectorAll('.catalog-comparison-row')).toHaveLength(2))
    mocks.catalog.mockResolvedValueOnce(onlySecond)
    refresh()
    await waitFor(() => expect(dialog.querySelectorAll('.catalog-comparison-row')).toHaveLength(1))
    expect(dialog.querySelectorAll('.catalog-quote-disclosure')).toHaveLength(1)
    expect(dialog.textContent).not.toContain('Group 1')
  }, 15_000)

  it('skips collapsed tier prices when wrapping dialog keyboard focus', async () => {
    mocks.catalog.mockResolvedValue(data(group(1, [offer('tiered', {
      service_tier_pricing: [{ name: 'priority', pricing: { ...offer('x').pricing!, input_price: 6e-6 } }, { name: 'flex', pricing: { ...offer('x').pricing!, input_price: 1e-6 } }],
    })])))
    mocks.detail.mockResolvedValue(data(group(1, [offer('tiered', {
      service_tier_pricing: [{ name: 'priority', pricing: { ...offer('x').pricing!, input_price: 6e-6 } }, { name: 'flex', pricing: { ...offer('x').pricing!, input_price: 1e-6 } }],
    })])))
    await page()
    await screen.findByText('tiered')
    fireEvent.click(detailButton('tiered'))
    const dialog = await screen.findByRole('dialog')
    const close = dialog.querySelector<HTMLButtonElement>('[aria-label="Close modal"]')!
    dialog.querySelector<HTMLElement>('.catalog-quote-disclosure > summary')!.click()
    await waitFor(() => expect(dialog.querySelectorAll('.catalog-quote details').length).toBeGreaterThan(0))
    const flex = Array.from(dialog.querySelectorAll<HTMLElement>('summary')).find(s => s.textContent!.includes('Flex'))!
    close.focus()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }))
    expect(document.activeElement).toBe(flex)
    const forward = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    document.dispatchEvent(forward)
    expect(forward.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(close)
    flex.click()
    await waitFor(() => expect(flex.parentElement!.querySelector('table')).toBeTruthy())
    const visiblePrice = flex.parentElement!.querySelector<HTMLElement>('[tabindex="0"]')!
    close.focus()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }))
    expect(document.activeElement).toBe(visiblePrice)
  }, 15_000)

  it('keeps dialog keyboard focus trapped when expanding via comparison row click and restores focus on Escape', async () => {
    mocks.catalog.mockResolvedValue(data(
      group(1, [offer('shared', { offer_key: 'q-1', service_tier_pricing: [{ name: 'priority', pricing: offer('x').pricing! }] })]),
      group(2, [offer('shared', { offer_key: 'q-2' })]),
    ))
    mocks.detail.mockResolvedValue(data(
      group(1, [offer('shared', { offer_key: 'q-1', service_tier_pricing: [{ name: 'priority', pricing: offer('x').pricing! }] })]),
      group(2, [offer('shared', { offer_key: 'q-2' })]),
    ))
    await page()
    await screen.findByText('shared')
    const trigger = detailButton('shared')
    trigger.focus()
    fireEvent.click(trigger)
    const dialog = await screen.findByRole('dialog')
    const close = dialog.querySelector<HTMLButtonElement>('[aria-label="Close modal"]')!
    const rowToggles = dialog.querySelectorAll<HTMLButtonElement>('.catalog-row-toggle')
    close.focus()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }))
    expect(document.activeElement).toBe(rowToggles[1])
    rowToggles[0].click()
    await waitFor(() => expect(dialog.querySelectorAll('.catalog-quote').length).toBeGreaterThan(0))
    const prioritySummary = Array.from(dialog.querySelectorAll<HTMLElement>('summary')).find(s => /priority/i.test(s.textContent || ''))!
    close.focus()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }))
    expect(document.activeElement).toBe(prioritySummary)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(document.activeElement).toBe(trigger)
  }, 15_000)

  it('resets service tiers after closing details and when opening another model', async () => {
    const tiers = [{ name: 'priority', pricing: offer('x').pricing! }, { name: 'flex', pricing: offer('x').pricing! }]
    const catalog = data(group(1, [offer('first', { service_tier_pricing: tiers }), offer('second', { service_tier_pricing: tiers })]))
    mocks.catalog.mockResolvedValue(catalog)
    mocks.detail.mockResolvedValue(catalog)
    await page()
    await screen.findByText('first')
    fireEvent.click(detailButton('first'))
    await screen.findByRole('dialog')
    document.querySelector<HTMLElement>('.catalog-quote-disclosure > summary')!.click()
    await waitFor(() => expect(document.querySelector('.catalog-quote')).toBeTruthy())
    document.querySelector<HTMLElement>('.catalog-quote summary')!.click()
    await waitFor(() => expect(document.querySelector<HTMLDetailsElement>('.catalog-quote details')!.open).toBe(true))
    fireEvent.click(document.querySelector<HTMLButtonElement>('[aria-label="Close modal"]')!)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.click(detailButton('first'))
    await screen.findByRole('dialog')
    expect(Array.from(document.querySelectorAll<HTMLDetailsElement>('details')).every(details => !details.open)).toBe(true)
    document.querySelector<HTMLElement>('.catalog-quote-disclosure > summary')!.click()
    await waitFor(() => expect(document.querySelector('.catalog-quote')).toBeTruthy())
    expect(Array.from(document.querySelectorAll<HTMLDetailsElement>('.catalog-quote details')).every(details => !details.open)).toBe(true)
    fireEvent.click(document.querySelector<HTMLButtonElement>('[aria-label="Close modal"]')!)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.click(detailButton('second'))
    expect(await screen.findByRole('dialog')).toHaveTextContent('second')
    expect(document.querySelectorAll('.catalog-quote-disclosure')).toHaveLength(1)
    expect(document.querySelectorAll('.catalog-quote')).toHaveLength(0)
    expect(Array.from(document.querySelectorAll<HTMLDetailsElement>('details')).every(details => !details.open)).toBe(true)
  }, 15_000)

  it('switches between configured categories without another catalog request', async () => {
    const ordinary = group(1, [offer('ordinary-only')])
    const composite = group(2, [offer('aggregate-only')], { platform: 'composite' })
    mocks.catalog.mockResolvedValueOnce(data(ordinary, composite))
    await page()
    expect(await screen.findByText('ordinary-only')).toBeInTheDocument()
    const tabs = screen.getAllByRole('tab')
    expect(tabs).toHaveLength(2)
    fireEvent.click(tabs[1])
    expect(names()).toEqual(['aggregate-only'])
    fireEvent.click(tabs[0])
    expect(names()).toEqual(['ordinary-only'])
    expect(mocks.catalog).toHaveBeenCalledOnce()
    mocks.catalog.mockResolvedValueOnce(data(composite))
    refresh()
    expect(await screen.findByText('aggregate-only')).toBeInTheDocument()
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
  }, 15_000)
})
