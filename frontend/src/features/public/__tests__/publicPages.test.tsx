import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useAppStore } from '@/stores/app'
import { deferred, renderPage } from './helpers'
import KeyUsagePage from '../KeyUsagePage'
import LegalDocumentPage from '../LegalDocumentPage'
import ModelPlazaPage from '../ModelPlazaPage'

const mocks = vi.hoisted(() => ({ plaza: vi.fn(), publicSettings: vi.fn() }))
vi.mock('@/components/common', async () => ({ ...(await import('@/components/common/primitives')), ...(await import('@/components/common/Select')) }))
vi.mock('@/api/modelPlaza', () => ({ getModelPlaza: mocks.plaza }))
vi.mock('@/api/auth', () => ({ getPublicSettings: mocks.publicSettings }))
beforeEach(() => {
  vi.clearAllMocks(); mocks.publicSettings.mockResolvedValue({ site_name: 'Test', site_logo: '', doc_url: '', registration_enabled: false, login_agreement_documents: [], login_agreement_updated_at: '2026-01-01' })
  useAppStore.setState({ cachedPublicSettings: null, publicSettingsLoaded: false, publicSettingsLoading: false, siteName: 'Test' })
})

describe('KeyUsagePage requirement scenarios', () => {
  it('success sends the key only as Authorization, uses date bounds, and renders usage', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ mode: 'quota_limited', status: 'active', quota: { used: 2, limit: 10, remaining: 8 }, usage: { today: { requests: 3, total_tokens: 100, actual_cost: 0.2 } }, model_stats: [{ model: 'gpt', requests: 3, total_tokens: 100, actual_cost: 0.2 }], daily_usage: [{ date: '2026-12-13', requests: 3, cost: 0.2 }] }), { status: 200 }))
    const u = userEvent.setup(); await renderPage(<KeyUsagePage />)
    await u.type(await screen.findByLabelText('API Key Usage'), 'sk-secret')
    await u.click(screen.getByRole('button', { name: 'Query' }))
    await screen.findByText('gpt')
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toContain('/v1/usage?'); expect(String(url)).toContain('start_date='); expect(String(url)).toContain('end_date=')
    expect(init?.headers).toEqual({ Authorization: 'Bearer sk-secret' })
    expect(String(url)).not.toContain('sk-secret'); expect(init?.body).toBeUndefined()
    expect(localStorage.getItem('auth_token')).toBeNull()
    expect(screen.getByRole('progressbar', { name: 'Total Quota' })).toHaveAttribute('aria-valuenow', '20')
  })
  it('failure surfaces the API message and retry action', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ mode: 'quota_limited', status: 'active', quota: { used: 1, limit: 10, remaining: 9 }, daily_usage: [{ date: '2026-12-13', requests: 1, cost: 0.1 }] }), { status: 200 }))
    const u = userEvent.setup(); await renderPage(<KeyUsagePage />)
    await u.type(await screen.findByLabelText('API Key Usage'), 'bad'); await u.click(screen.getByRole('button', { name: 'Query' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid API key')
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Daily Detail')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const retried = String(fetchMock.mock.calls[1][0])
    expect(retried).toContain('/v1/usage?')
    expect(retried).toContain('days=30')
    expect(fetchMock.mock.calls[1][1]).toEqual({ headers: { Authorization: 'Bearer bad' } })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
  it('boundary empty key performs no request', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch'); const u = userEvent.setup(); await renderPage(<KeyUsagePage />)
    await u.click(await screen.findByRole('button', { name: 'Query' }))
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('custom reversed dates perform no request', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch'); const u = userEvent.setup(); await renderPage(<KeyUsagePage />)
    await u.type(await screen.findByLabelText('API Key Usage'), 'secret'); await u.click(screen.getByRole('button', { name: 'Custom' }))
    await u.type(screen.getByLabelText('Start Date'), '2026-12-13'); await u.type(screen.getByLabelText('End Date'), '2026-12-01')
    await u.click(screen.getByRole('button', { name: 'Query' }))
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('late successful response after unmount cannot update usage', async () => {
    const pending = deferred<Response>(); vi.spyOn(globalThis, 'fetch').mockReturnValue(pending.promise)
    const u = userEvent.setup(); const view = await renderPage(<KeyUsagePage />)
    await u.type(await screen.findByLabelText('API Key Usage'), 'secret'); await u.click(screen.getByRole('button', { name: 'Query' }))
    view.unmount(); pending.resolve(new Response(JSON.stringify({ usage: { total: { requests: 1 } } }), { status: 200 }))
    await Promise.resolve(); expect(document.body.textContent).toBe('')
  })
})

describe('LegalDocumentPage requirement scenarios', () => {
  it('renders configured document content while stripping executable HTML and unsafe links', async () => {
    mocks.publicSettings.mockResolvedValue({ site_name: 'Test', login_agreement_documents: [{ id: 'terms', title: 'Terms', content_md: '# Terms\n\nSafe **text**\n\n<script>window.pwned=1</script>\n\n[bad](javascript:alert(1))\n\n<img src=x onerror=alert(1)>' }] })
    await renderPage(<LegalDocumentPage />, '/legal/terms')
    expect((await screen.findAllByText('Terms')).length).toBeGreaterThan(0)
    expect(document.querySelector('script')).toBeNull(); expect(document.querySelector('[onerror]')).toBeNull()
    expect(document.querySelector('a[href^="javascript:"]')).toBeNull()
  })
  it('missing document is not found, not an HTML error', async () => {
    await renderPage(<LegalDocumentPage />, '/legal/missing')
    expect(await screen.findByText('Document not found')).toBeInTheDocument()
  })
  it('renders a table-of-contents card linking to heading anchors and skips fenced headings', async () => {
    mocks.publicSettings.mockResolvedValue({ site_name: 'Test', login_agreement_documents: [{ id: 'terms', title: 'Terms', content_md: '# Terms\n\n## First Section\n\nBody\n\n### Nested\n\n```\n## Not a heading\n```' }] })
    await renderPage(<LegalDocumentPage />, '/legal/terms')
    const toc = await screen.findByRole('navigation', { name: 'Contents' })
    expect(within(toc).getByRole('link', { name: 'First Section' })).toHaveAttribute('href', '#section-0')
    expect(within(toc).getByRole('link', { name: 'Nested' })).toHaveAttribute('href', '#section-1')
    expect(within(toc).queryByRole('link', { name: 'Not a heading' })).toBeNull()
    expect(document.querySelector('#section-0')?.textContent).toBe('First Section')
    expect(document.querySelector('#section-1')?.textContent).toBe('Nested')
  })
})

describe('ModelPlazaPage requirement scenarios', () => {
  it('renders group/model pricing and filters by model name', async () => {
    mocks.plaza.mockResolvedValue({ description: 'Prices', groups: [{ id: 1, name: 'Group', description: 'Desc', platform: 'openai', subscription_type: 'standard', rate_multiplier: 1, peak_rate_enabled: false, peak_start: '', peak_end: '', peak_rate_multiplier: 1, is_exclusive: false, image_rate_independent: false, image_rate_multiplier: 1, video_rate_independent: false, video_rate_multiplier: 1, long_context_pricing_enabled: false, models: [{ name: 'gpt-5', platform: 'openai', pricing: { input_price: 0.000003, output_price: 0.00001, cache_write_price: null, cache_read_price: null, image_input_price: null, image_output_price: null, per_request_price: null, intervals: [] }, official_pricing: null }] }] })
    const u = userEvent.setup(); await renderPage(<ModelPlazaPage />)
    expect(await screen.findByText('gpt-5')).toBeInTheDocument(); expect(screen.getByText('$3.00')).toBeInTheDocument()
    await u.type(screen.getByRole('searchbox'), 'no-match')
    await waitFor(() => expect(screen.queryByText('gpt-5')).not.toBeInTheDocument())
  })
  it('stale response cannot overwrite a newer request', async () => {
    const first = deferred<unknown>(); const second = deferred<unknown>(); const third = deferred<unknown>()
    mocks.plaza.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockReturnValueOnce(third.promise)
    const view = await renderPage(<ModelPlazaPage />)
    await waitFor(() => expect(mocks.plaza).toHaveBeenCalledTimes(1))
    window.dispatchEvent(new Event('sub2api:locale-changed'))
    await waitFor(() => expect(mocks.plaza).toHaveBeenCalledTimes(2))
    second.resolve({ description: 'New', groups: [] })
    first.resolve({ description: 'Old', groups: [] })
    await screen.findByText('New')
    expect(view.container.textContent).toContain('New')
    expect(view.container.textContent).not.toContain('Old')
    view.unmount(); third.resolve({ description: 'Late', groups: [] }); await Promise.resolve()
  })
})
