import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OpsOpenAITokenStatsCard from '../OpsOpenAITokenStatsCard'

// Requirement: Top-N and pagination are mutually exclusive query modes; refresh preserves
// the selected page, shrinking totals clamp to a valid page, and read failures clear stale rows.
const api = vi.hoisted(() => ({ stats: vi.fn() }))
vi.mock('@/api/admin/ops', () => ({ default: { getOpenAITokenStats: api.stats }, opsAPI: { getOpenAITokenStats: api.stats } }))
vi.mock('@/lib/vueCompatServices', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/vueCompatServices')>()), useMediaQuery: () => true }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const response = {
  time_range: '30d' as const, start_time: '', end_time: '', total: 1, total_output_tokens: 100,
  items: [{ model: 'gpt-5', request_count: 4, avg_tokens_per_sec: 12.345, avg_first_token_ms: 100.5, total_output_tokens: 25, avg_duration_ms: 500.4, requests_with_first_token: 3 }],
}

beforeEach(() => {
  vi.clearAllMocks()
  api.stats.mockResolvedValue(response)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('OpsOpenAITokenStatsCard', () => {
  it('loads Top-N with scoped filters and renders independently calculated token share and rounded metrics', async () => {
    render(<OpsOpenAITokenStatsCard platformFilter="openai" groupIdFilter={3} refreshToken={0} />)
    expect(await screen.findByText('gpt-5')).toBeInTheDocument()
    expect(api.stats).toHaveBeenCalledWith({ time_range: '30d', platform: 'openai', group_id: 3, top_n: 20 })
    expect(screen.getByText('12.35')).toBeInTheDocument()
    expect(screen.getByText('100.50')).toBeInTheDocument()
    expect(screen.getByText('(25.0%)')).toBeInTheDocument()
    expect(screen.getByRole('table')).toBeInTheDocument()
  })

  it('switches from Top-N to paged reads and preserves the current page on refresh', async () => {
    const view = render(<OpsOpenAITokenStatsCard refreshToken={0} />)
    await screen.findByText('gpt-5')
    api.stats.mockResolvedValue({ ...response, total: 100 })
    fireEvent.click(screen.getAllByRole('combobox')[1]!)
    fireEvent.click(await screen.findByRole('option', { name: 'admin.ops.openaiTokenStats.viewModePagination' }))
    await waitFor(() => expect(api.stats).toHaveBeenLastCalledWith({ time_range: '30d', platform: undefined, group_id: undefined, page: 1, page_size: 20 }))
    const pageTwo = screen.getAllByText('2').find(element => element.closest('button'))!
    fireEvent.click(pageTwo)
    await waitFor(() => expect(api.stats).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, page_size: 20 })))
    view.rerender(<OpsOpenAITokenStatsCard refreshToken={1} />)
    await waitFor(() => expect(api.stats).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, page_size: 20 })))
  })

  it('falls back to the last valid page when a refreshed total shrinks', async () => {
    api.stats.mockResolvedValue({ ...response, total: 100 })
    const view = render(<OpsOpenAITokenStatsCard refreshToken={0} />)
    await screen.findByText('gpt-5')
    fireEvent.click(screen.getAllByRole('combobox')[1]!)
    fireEvent.click(await screen.findByRole('option', { name: 'admin.ops.openaiTokenStats.viewModePagination' }))
    const desktopPages = document.querySelector<HTMLElement>('.pagination-desktop')!
    const pageTwo = within(desktopPages).getByText('2').closest('button')!
    await waitFor(() => expect(pageTwo).toBeEnabled())
    fireEvent.click(pageTwo)
    await act(async () => { await Promise.resolve() })
    await waitFor(() => expect(api.stats.mock.calls.map(([params]) => params.page)).toContain(2))
    expect(document.querySelector('.pagination-desktop [aria-current="page"]')).toHaveTextContent('2')
    api.stats.mockReset()
    api.stats.mockResolvedValueOnce({ ...response, total: 10 }).mockResolvedValueOnce({ ...response, total: 10, page: 1 })
    await act(async () => { view.rerender(<OpsOpenAITokenStatsCard refreshToken={1} />) })
    await waitFor(() => expect(api.stats).toHaveBeenCalled(), { timeout: 3000 })
    await waitFor(() => expect(api.stats.mock.calls.at(-1)?.[0].page).toBe(1), { timeout: 3000 })
    expect(api.stats.mock.calls[0]?.[0].page).toBe(2)
  })

  it('shows an explicit read failure and can recover without keeping the old response', async () => {
    api.stats.mockRejectedValueOnce(new Error('stats unavailable'))
    const view = render(<OpsOpenAITokenStatsCard refreshToken={0} />)
    expect(await screen.findByText('stats unavailable')).toBeInTheDocument()
    expect(screen.queryByText('gpt-5')).not.toBeInTheDocument()
    view.rerender(<OpsOpenAITokenStatsCard refreshToken={1} />)
    expect(await screen.findByText('gpt-5')).toBeInTheDocument()
    expect(screen.queryByText('stats unavailable')).not.toBeInTheDocument()
  })

  it('does not request Top-N and page parameters together after changing the top count', async () => {
    render(<OpsOpenAITokenStatsCard refreshToken={0} />)
    await screen.findByText('gpt-5')
    fireEvent.click(screen.getAllByRole('combobox')[2]!)
    fireEvent.click(await screen.findByRole('option', { name: 'Top 50' }))
    await waitFor(() => expect(api.stats).toHaveBeenLastCalledWith({ time_range: '30d', platform: undefined, group_id: undefined, top_n: 50 }))
    expect(api.stats.mock.lastCall![0]).not.toHaveProperty('page')
    expect(api.stats.mock.lastCall![0]).not.toHaveProperty('page_size')
  })
})
