import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProxiesPage from '../ProxiesPage'

const api = vi.hoisted(() => ({ list: vi.fn(), getAllWithCount: vi.fn() }))
const toast = vi.hoisted(() => ({ showSuccess: vi.fn(), showError: vi.fn(), showInfo: vi.fn() }))
vi.mock('@/api/admin', () => ({ adminAPI: { proxies: api } }))
vi.mock('@/stores/app', () => ({
  useAppStore: Object.assign((selector?: (state: typeof toast) => unknown) => selector ? selector(toast) : toast, { getState: () => toast }),
}))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('i18next', () => ({ default: { t: (key: string) => key, resolvedLanguage: 'en', language: 'en' } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.setItem('table-page-size', '10')
  api.getAllWithCount.mockResolvedValue([])
  api.list.mockResolvedValue({ items: [], total: 100, pages: 5 })
})

async function renderPage() {
  const view = render(<ProxiesPage />)
  await waitFor(() => expect(api.list).toHaveBeenCalled())
  return view
}

async function choose(name: string, option: string) {
  const labels: Record<string, string> = { socks5: 'SOCKS5', expired: 'admin.proxies.expired' }
  fireEvent.click(screen.getByRole('combobox', { name }))
  fireEvent.click(await screen.findByRole('option', { name: labels[option] ?? option }))
}

function pageButton(page: number) {
  return within(document.querySelector<HTMLElement>('.pagination-pages')!).getByText(String(page)).closest('button')!
}

async function goToPageTwo() {
  fireEvent.click(pageButton(2))
  await waitFor(() => expect(api.list.mock.lastCall?.[0]).toBe(2))
}

describe('proxy list reads', () => {
  it('loads and renders the server page with the default query', async () => {
    api.list.mockResolvedValue({ items: [{ id: 1, name: 'loaded-proxy', protocol: 'http', host: 'proxy.example', port: 8080, status: 'active' }], total: 1, pages: 1 })
    await renderPage()
    expect(await screen.findByText('loaded-proxy')).toBeVisible()
    expect(api.list).toHaveBeenCalledWith(1, 10, { protocol: undefined, status: undefined, search: undefined, sort_by: 'id', sort_order: 'desc' }, { signal: expect.any(AbortSignal) })
  })

  it('reports a failed read without inventing proxy rows', async () => {
    api.list.mockRejectedValueOnce(new Error('list unavailable'))
    await renderPage()
    await waitFor(() => expect(toast.showError).toHaveBeenCalledWith('admin.proxies.failedToLoad'))
    expect(screen.getByText('admin.proxies.noProxiesYet')).toBeVisible()
    expect(screen.queryByText('loaded-proxy')).not.toBeInTheDocument()
  })

  it('keeps the empty state actionable when the server has no proxies', async () => {
    api.list.mockResolvedValue({ items: [], total: 0, pages: 0 })
    await renderPage()
    expect(await screen.findByText('admin.proxies.noProxiesYet')).toBeVisible()
    fireEvent.click(screen.getAllByRole('button', { name: 'admin.proxies.createProxy' })[0]!)
    expect(await screen.findByRole('dialog', { name: 'admin.proxies.createProxy' })).toBeVisible()
  })

  it('disables refresh and batch actions while a read is pending', async () => {
    let finish!: (value: object) => void
    api.list.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    render(<ProxiesPage />)
    await waitFor(() => expect(screen.getByTitle('common.refresh')).toBeDisabled())
    expect(screen.getByRole('button', { name: 'admin.proxies.testConnection' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'admin.proxies.batchQualityCheck' })).toBeDisabled()
    await act(async () => { finish({ items: [], total: 0, pages: 0 }); await Promise.resolve() })
    await waitFor(() => expect(screen.getByTitle('common.refresh')).toBeEnabled())
  })
})

describe('proxy list filter pagination', () => {
  it.each([
    ['protocol', 'admin.proxies.allProtocols', 'socks5', ''],
    ['protocol', 'admin.proxies.allProtocols', '', 'http'],
    ['status', 'admin.proxies.allStatus', 'expired', ''],
    ['status', 'admin.proxies.allStatus', '', 'active'],
  ])('starts at page one when changing %s through %s to "%s"', async (field, placeholder, value, initial) => {
    await renderPage()
    if (initial) {
      await choose(placeholder, initial === 'http' ? 'HTTP' : 'admin.accounts.status.active')
      await waitFor(() => expect(api.list.mock.lastCall?.[2][field]).toBe(initial))
    }
    await goToPageTwo()
    const [, pageSize, previousFilters] = api.list.mock.lastCall!
    api.list.mockImplementation(async (page: number) => ({
      items: page === 1 ? [{ id: 1, name: 'matching-proxy', protocol: 'http', host: 'proxy.example', port: 8080, status: 'active' }] : [],
      total: 1, pages: 1,
    }))
    await choose(placeholder, value || placeholder)
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith(
      1, pageSize, { ...previousFilters, [field]: value || undefined }, { signal: expect.any(AbortSignal) },
    ))
    expect(pageButton(1)).toHaveAttribute('aria-current', 'page')
    expect(await screen.findByText('matching-proxy')).toBeVisible()
  })

  it('keeps the current page when refreshing the same filter', async () => {
    await renderPage()
    await goToPageTwo()
    fireEvent.click(screen.getByTitle('common.refresh'))
    await waitFor(() => expect(api.list.mock.lastCall?.[0]).toBe(2))
    expect(pageButton(2)).toHaveAttribute('aria-current', 'page')
  })

  it('resets to page one and passes trimmed search query when searching by IP, then clears it', async () => {
    await renderPage()
    await goToPageTwo()
    vi.useFakeTimers()
    try {
      api.list.mockResolvedValueOnce({ items: [{ id: 10, name: 'ip-matched-proxy' }], total: 1, pages: 1 })
      const search = screen.getByPlaceholderText('admin.proxies.searchProxies')
      fireEvent.input(search, { target: { value: '  192.168.1.10  ' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(300) })
      expect(api.list).toHaveBeenLastCalledWith(1, 10, expect.objectContaining({ search: '192.168.1.10' }), { signal: expect.any(AbortSignal) })
      expect(screen.getByText('ip-matched-proxy')).toBeVisible()
      expect(pageButton(1)).toHaveAttribute('aria-current', 'page')
      fireEvent.input(search, { target: { value: '   ' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(300) })
      expect(api.list).toHaveBeenLastCalledWith(1, 10, expect.objectContaining({ search: undefined }), { signal: expect.any(AbortSignal) })
    } finally {
      vi.useRealTimers()
    }
  })
})
