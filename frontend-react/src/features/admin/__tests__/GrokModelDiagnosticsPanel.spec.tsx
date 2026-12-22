import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GrokModelDiagnosticsPanel } from '../GrokModelDiagnosticsPanel'
import type { GrokModelDiagnostics } from '@/types'
import enAccounts from '@/i18n/locales/en/admin/accounts'
import zhAccounts from '@/i18n/locales/zh/admin/accounts'
const locale = vi.hoisted(() => ({ value: 'en' }))
vi.mock('react-i18next', async () => {
  const en = (await import('@/i18n/locales/en/admin/accounts')).default.accounts.grokModelDiagnostics
  const zh = (await import('@/i18n/locales/zh/admin/accounts')).default.accounts.grokModelDiagnostics
  return { useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => {
    const copy = locale.value === 'zh' ? zh : en
    if (key === 'admin.accounts.grokModelDiagnostics.syncCatalog') return copy.syncCatalog
    if (key === 'admin.accounts.grokModelDiagnostics.syncSavedConfig') return copy.syncSavedConfig
    if (params && typeof params.defaultValue === 'string') return params.defaultValue
    return params ? `${key} ${Object.values(params).join(' ')}` : key
  }, i18n: { language: locale.value } }) }
})
vi.mock('../hooks', () => ({ JsonBlock: () => <pre data-testid="json" />, useAdminMutation: () => ({ mutate: vi.fn(), isPending: false }), useAssistance: () => ({ readOnly: false }) }))
const now = Date.parse('2026-10-25T12:00:00.000Z')
function fresh(overrides: Partial<GrokModelDiagnostics> = {}): GrokModelDiagnostics { return { state: 'fresh', endpoint: 'https://cli-chat-proxy.grok.com/v1/models', fetched_at: '2026-10-25T11:00:00.000Z', expires_at: '2026-10-25T12:00:05.000Z', models: ['grok-4.5', 'grok-4.6', 'grok-4.7', 'grok-4.7-build'], last_attempt: { started_at: '2026-10-25T11:00:00.000Z', finished_at: '2026-10-25T11:00:01.000Z', status: 'success' }, mappings: [{ requested: 'composer-2.5', upstream: 'grok-composer-2.5-fast', status: 'not_listed' }, { requested: 'friendly', upstream: 'grok-4.7', status: 'listed' }, { requested: 'custom-*', status: 'unverifiable' }, { requested: 'grok-imagine-image', upstream: 'grok-imagine-image', status: 'out_of_scope' }], ...overrides } as GrokModelDiagnostics }
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(now) })
afterEach(() => { locale.value = 'en'; vi.useRealTimers(); vi.restoreAllMocks() })
function panel(diagnostics: GrokModelDiagnostics | null = fresh(), extra: Record<string, unknown> = {}) { return render(<GrokModelDiagnosticsPanel diagnostics={diagnostics} {...extra} />) }
function details() { fireEvent.click(screen.getByTestId('grok-diagnostics-details-toggle')) }
function attempt(status: string, error_code?: string): GrokModelDiagnostics['last_attempt'] { return { started_at: '2026-10-25T11:50:00.000Z', finished_at: '2026-10-25T11:50:02.000Z', status, error_code } as GrokModelDiagnostics['last_attempt'] }
describe('GrokModelDiagnosticsPanel behavioral parity', () => {
  it.each([['configuration', 'Configuration error'], ['http_error', 'Upstream HTTP error'], ['transport', 'Transport error'], ['invalid_response', 'Invalid upstream response'], ['empty_catalog', 'Upstream returned an empty catalog'], ['too_large', 'Upstream catalog exceeded the size limit'], ['persistence', 'Catalog persistence failed']])('explains a fresh catalog failure %s without the raw code', (code, label) => {
    panel(fresh({ last_attempt: attempt('failed', code) }))
    expect(screen.getByText('Refresh failed; previous valid catalog retained')).toBeInTheDocument()
    expect(screen.getByText('The previous valid catalog remains usable.')).toBeInTheDocument()
    expect(screen.queryByText(code)).not.toBeInTheDocument()
    details()
    const lastAttempt = screen.getByTestId('grok-diagnostics-last-attempt')
    expect(lastAttempt).toHaveTextContent(label)
    expect(lastAttempt).toHaveTextContent(new Date(attempt('failed')!.finished_at).toLocaleString())
    expect(screen.queryByText(code)).not.toBeInTheDocument()
  })
  it('does not echo an unknown failure code or invent an HTTP status', () => {
    panel(fresh({ last_attempt: attempt('failed', 'upstream_unavailable') })); details()
    const text = document.body.textContent!
    expect(text).toContain('Last sync failed')
    expect(text).not.toMatch(/upstream_unavailable|\b[45]\d\d\b/)
  })
  it.each(['weird_status', '__proto__', 'constructor', 'toString'])('labels attempt status %s as unknown without showing it', status => {
    panel(fresh({ last_attempt: attempt(status, 'http_error') })); details()
    expect(screen.getByTestId('grok-diagnostics-last-attempt')).toHaveTextContent('Unknown attempt status')
    expect(document.body).not.toHaveTextContent(status)
    expect(document.body).not.toHaveTextContent('http_error')
    expect(document.body).not.toHaveTextContent('Upstream HTTP error')
  })
  it.each(['__proto__', 'constructor', 'toString'])('treats inherited error code %s as unavailable without showing it', code => {
    panel(fresh({ last_attempt: attempt('failed', code) }))
    expect(screen.getByText('Last sync failed')).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(code)
    details(); expect(screen.getByTestId('grok-diagnostics-last-attempt')).toHaveTextContent('Last sync failed'); expect(document.body).not.toHaveTextContent(code)
  })
  it('shows a fresh snapshot gap as the previous catalog when the latest attempt fell back', () => {
    panel(fresh({ last_attempt: attempt('configured_fallback') }))
    expect(screen.getByText('Using configured fallback')).toBeInTheDocument()
    expect(screen.getByText('The previous valid catalog remains usable.')).toBeInTheDocument()
    expect(screen.getByText('1 saved mapping(s) are not listed by the current catalog.')).toBeInTheDocument()
    details()
    expect(screen.getByTestId('grok-diagnostics-last-attempt')).toHaveTextContent('Using configured fallback')
  })
  it('does not invent a success time or current gaps when fallback has no trusted catalog', () => {
    panel(fresh({ state: 'unknown', fetched_at: undefined, expires_at: undefined, models: ['configured-only'], last_attempt: attempt('configured_fallback') }))
    expect(screen.queryByText(/saved mapping\(s\) are not listed/)).not.toBeInTheDocument()
    details()
    const dl = screen.getByTestId('grok-diagnostics-details').querySelector('dl')!
    expect(dl.children[1]).toHaveTextContent('Unknown')
    expect(screen.getByText('configured-only')).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('Not listed upstream')
  })
  it.each(['stale', 'source_changed'])('keeps a %s catalog readable without current gap claims', state => {
    panel(fresh({ state: state as GrokModelDiagnostics['state'], models: ['grok-4.7'] }))
    expect(screen.queryByText(/saved mapping\(s\) are not listed/)).not.toBeInTheDocument()
    details()
    const models = screen.getByText('Historical models').nextElementSibling as HTMLElement
    expect(within(models).getByText('grok-4.7')).toBeInTheDocument()
    expect(document.body).toHaveTextContent('Historical comparison')
    expect(document.body).not.toHaveTextContent('Not listed upstream')
  })
  it('labels an unknown catalog and still opens the saved model list', () => {
    panel(fresh({ state: 'mystery' as GrokModelDiagnostics['state'], fetched_at: undefined, expires_at: undefined, models: ['grok-4.7'] }))
    expect(screen.getByText('Unknown catalog state')).toBeInTheDocument()
    expect(screen.queryByText(/saved mapping\(s\) are not listed/)).not.toBeInTheDocument()
    details(); expect(within(screen.getByText('Historical models').nextElementSibling as HTMLElement).getByText('grok-4.7')).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('Not listed upstream')
  })
  it('keeps refresh failure, unsaved hint, and trusted gaps together', () => {
    panel(fresh(), { refreshFailed: true, dirty: true })
    expect(screen.getByTestId('grok-diagnostics-refresh-failed')).toBeInTheDocument()
    expect(screen.getByTestId('grok-diagnostics-dirty')).not.toHaveClass('amber')
    expect(screen.getByText('1 saved mapping(s) are not listed by the current catalog.')).toBeInTheDocument()
    expect(screen.getByText('Fresh upstream catalog')).toBeInTheDocument()
  })
  it.each([false, true])('withdraws current gaps at expiry (open=%s)', open => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch'); panel()
    if (open) fireEvent.click(screen.getByRole('button', { name: 'View differences' }))
    act(() => { vi.advanceTimersByTime(5000) })
    expect(screen.queryByText(/saved mapping\(s\) are not listed/)).not.toBeInTheDocument()
    expect(screen.queryByText('grok-composer-2.5-fast')).not.toBeInTheDocument()
    details(); expect(document.body).toHaveTextContent('Historical comparison')
    expect(fetchSpy).not.toHaveBeenCalled()
  })
  it('advances the existing clock but does not invent a relative success time', () => {
    panel(fresh({ fetched_at: '2026-10-25T11:58:30.000Z', expires_at: '2026-10-25T18:00:00.000Z' })); details()
    const success = screen.getByTestId('grok-diagnostics-details').querySelector('dl')!.children[1]
    expect(success).toHaveTextContent('1m ago')
    act(() => { vi.advanceTimersByTime(30000) })
    expect(success).toHaveTextContent('2m ago')
  })
  it('uses the existing success display independently of fixture locale', () => {
    panel(fresh({ fetched_at: '2026-10-25T11:58:30.000Z', expires_at: '2026-10-25T18:00:00.000Z' })); details()
    expect(screen.getByTestId('grok-diagnostics-last-success')).toHaveTextContent('1m ago')
  })
  it('shows only the parsed host in the summary and keeps the full endpoint in details', () => {
    const endpoint = 'https://user:secret@relay.example.com/v1/models?token=abc'
    const fetchSpy = vi.spyOn(globalThis, 'fetch'); panel(fresh({ endpoint }))
    expect(document.body).toHaveTextContent('relay.example.com')
    expect(document.body).not.toHaveTextContent('secret'); expect(document.body).not.toHaveTextContent('token'); expect(document.body).not.toHaveTextContent('/v1/models')
    details(); expect(screen.getByText(endpoint)).toBeInTheDocument(); expect(fetchSpy).not.toHaveBeenCalled()
  })
  it('does not invent an official host for an unparseable source', () => {
    panel(fresh({ endpoint: 'not a url' })); expect(document.body).not.toHaveTextContent('grok.com'); expect(document.body).not.toHaveTextContent('not a url')
    details(); expect(screen.getByText('not a url')).toBeInTheDocument()
  })
  it('connects disclosures with unique ids and clears its clock on unmount', () => {
    const clearSpy = vi.spyOn(globalThis, 'clearInterval')
    const view = render(<><GrokModelDiagnosticsPanel diagnostics={fresh()} /><GrokModelDiagnosticsPanel diagnostics={fresh()} /></>)
    const toggles = screen.getAllByTestId('grok-diagnostics-details-toggle')
    expect(new Set(toggles.map(toggle => toggle.getAttribute('aria-controls'))).size).toBe(2)
    for (const toggle of toggles) { expect(toggle).toHaveAttribute('type', 'button'); expect(toggle).toHaveAttribute('aria-expanded', 'false') }
    fireEvent.click(toggles[0]!)
    expect(screen.getAllByTestId('grok-diagnostics-details')).toHaveLength(1)
    view.unmount(); expect(clearSpy).toHaveBeenCalled()
  })
  it('keeps details open when the same panel receives updated diagnostics', () => {
    const view = panel(); details(); expect(screen.getByTestId('grok-diagnostics-details-toggle')).toHaveAttribute('aria-expanded', 'true')
    view.rerender(<GrokModelDiagnosticsPanel diagnostics={fresh({ models: ['grok-extra'] })} />)
    expect(screen.getByTestId('grok-diagnostics-details-toggle')).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('grok-extra')).toBeInTheDocument()
  })

  it('keeps English and Chinese diagnostic copy isomorphic and non-empty', () => {
    const en = enAccounts.accounts.grokModelDiagnostics
    const zh = zhAccounts.accounts.grokModelDiagnostics
    expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort())
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(en[key]?.trim()).toBeTruthy()
      expect(zh[key]?.trim()).toBeTruthy()
    }
  })

  it('labels the current endpoint separately from models observed before a source change', () => {
    panel(fresh({ state: 'source_changed', endpoint: 'https://replacement.example/v1/models' }))
    details()
    expect(screen.getByText('Source endpoint')).toBeInTheDocument()
    expect(screen.getByText('https://replacement.example/v1/models')).toBeInTheDocument()
    expect(screen.getByText('Historical models')).toBeInTheDocument()
    const models = screen.getByText('Historical models').nextElementSibling as HTMLElement
    expect(within(models).getByText('grok-4.7')).toBeInTheDocument()
    expect(screen.queryByText('Not listed upstream')).not.toBeInTheDocument()
  })

  it('shows source, last success, latest attempt, and mapping differences for a fresh catalog', () => {
    panel()
    fireEvent.click(screen.getByRole('button', { name: 'View differences' }))
    details()
    const text = document.body.textContent!
    for (const value of ['https://cli-chat-proxy.grok.com/v1/models', '1h ago', 'Last success', 'Last attempt', 'Last sync succeeded', 'Currently listed', 'grok-4.5', 'grok-4.6', 'grok-4.7', 'grok-4.7-build', 'composer-2.5', 'grok-composer-2.5-fast', 'Not listed upstream', 'friendly', 'custom-*', 'Unverifiable', 'grok-imagine-image', 'Out of scope', 'Upstream models']) expect(text).toContain(value)
    expect(text).not.toMatch(/\bsuccess\s+·/)
  })

  it('renders the same sections in English', () => {
    panel()
    details()
    expect(document.body).toHaveTextContent('Grok model catalog')
    expect(document.body).toHaveTextContent('Not listed upstream')
    expect(document.body).toHaveTextContent('Unverifiable')
    expect(document.body).toHaveTextContent('Out of scope')
    expect(document.body).toHaveTextContent('Last success')
    expect(document.body).toHaveTextContent('Last attempt')
    expect(document.body).not.toHaveTextContent('configured_fallback')
  })

  it('shows unknown for invalid timestamps instead of parsing them locally', () => {
    panel(fresh({ fetched_at: '2026-10-25 12:00:00', expires_at: 'tomorrow' }))
    details()
    expect(screen.getAllByText('Unknown').length).toBeGreaterThan(0)
    expect(document.body).not.toHaveTextContent('2026-10-25 12:00:00')
    expect(document.body).not.toHaveTextContent('tomorrow')
    expect(document.body).not.toHaveTextContent('Not listed upstream')
    expect(document.body).not.toHaveTextContent('Fresh upstream catalog')
  })

  it.each(['2026-02-29T12:00:00Z', '2026-02-30T12:00:00Z', '2026-10-25T24:00:00Z', '2026-10-25T12:60:00Z', '2026-10-25T12:00:60Z', '2026-10-25T12:00:00+24:00', '2026-10-25T12:00:00+08:60'])('does not present impossible catalog time %s as a successful observation', invalid => {
    panel(fresh({ fetched_at: invalid, expires_at: invalid }))
    details()
    expect(screen.getAllByText('Unknown').length).toBeGreaterThan(0)
    expect(document.body).not.toHaveTextContent(invalid)
    expect(document.body).not.toHaveTextContent('Not listed upstream')
    expect(document.body).not.toHaveTextContent('Fresh upstream catalog')
    expect(screen.getByText('Historical models')).toBeInTheDocument()
  })

  it('keeps a real leap day, numeric offset, and fractional second as last success', () => {
    const leapDay = '2024-02-29T23:30:00.5+08:00'
    panel(fresh({ fetched_at: leapDay, expires_at: '2026-10-25T20:00:00.123+08:00' }))
    details()
    expect(screen.getByText('Fresh upstream catalog')).toBeInTheDocument()
    expect(screen.getByTestId('grok-diagnostics-last-success')).toHaveTextContent(/ago$/)
    expect(screen.getByText('Not listed upstream')).toBeInTheDocument()
    expect(screen.queryByText('Unknown')).not.toBeInTheDocument()
  })

  it('does not present a future fetched_at echo as a successful observation', () => {
    const future = '2026-10-25T13:00:00.000Z'
    panel(fresh({ state: 'unknown', fetched_at: future, expires_at: undefined, models: ['grok-4.7'], mappings: [{ requested: 'friendly', upstream: 'grok-4.7', status: 'listed' }, { requested: 'composer-2.5', upstream: 'grok-composer-2.5-fast', status: 'not_listed' }] }))
    details()
    expect(screen.getAllByText('Unknown').length).toBeGreaterThan(0)
    expect(document.body).not.toHaveTextContent(new Date(future).toLocaleString())
    expect(document.body).not.toHaveTextContent('Not listed upstream')
    expect(document.body).not.toHaveTextContent('Fresh upstream catalog')
    expect(screen.getAllByText('grok-4.7').length).toBeGreaterThan(0)
  })

  it('treats listed rows in a stale catalog as history rather than a current result', () => {
    panel(fresh({ state: 'stale', fetched_at: '2026-10-25T05:00:00.000Z', expires_at: '2026-10-25T11:00:00.000Z', mappings: [{ requested: 'friendly', upstream: 'grok-4.7', status: 'listed' }, { requested: 'composer-2.5', upstream: 'grok-composer-2.5-fast', status: 'not_listed' }] }))
    details()
    expect(screen.getByText('Historical models')).toBeInTheDocument()
    expect(screen.getAllByText(/Historical comparison/)).toHaveLength(2)
    expect(screen.queryByText('Currently listed')).not.toBeInTheDocument()
    expect(screen.queryByText('Not listed upstream')).not.toBeInTheDocument()
  })

  it('shows a source change without borrowing the previous catalog as current', () => {
    const endpoint = `https://relay.example.com/${'endpoint-segment-'.repeat(12)}v1/models`
    panel(fresh({ state: 'source_changed', endpoint }))
    expect(screen.getByText('Source changed; showing historical catalog')).toBeInTheDocument()
    expect(screen.queryByText('Not listed upstream')).not.toBeInTheDocument()
    details()
    expect(screen.getByText(endpoint)).toHaveClass('break-all')
  })

  it('shows the latest failure together with the previous successful catalog', () => {
    panel(fresh({ last_attempt: attempt('failed', 'upstream_unavailable') }))
    expect(screen.getByText('Refresh failed; previous valid catalog retained')).toBeInTheDocument()
    expect(screen.getByText('The previous valid catalog remains usable.')).toBeInTheDocument()
    details()
    expect(screen.getByTestId('grok-diagnostics-last-success')).toHaveTextContent('1h ago')
    expect(screen.getByTestId('grok-diagnostics-last-attempt')).toHaveTextContent(new Date('2026-10-25T11:50:02.000Z').toLocaleString())
    expect(document.body).not.toHaveTextContent('upstream_unavailable')
    expect(screen.getByText('Not listed upstream')).toBeInTheDocument()
  })

  it('shows unknown without diagnostics and does not offer sync by default', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    panel(null)
    expect(screen.getByText('Unknown catalog state')).toBeInTheDocument()
    expect(screen.queryByTestId('grok-diagnostics-sync')).not.toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it.each(['en', 'zh'] as const)('keeps the %s sync accessible name and suppresses duplicate clicks while syncing', language => {
    locale.value = language
    const onSync = vi.fn()
    const view = panel(fresh(), { canSync: true, onSync })
    const button = screen.getByTestId('grok-diagnostics-sync')
    const copy = language === 'zh' ? zhAccounts.accounts.grokModelDiagnostics : enAccounts.accounts.grokModelDiagnostics
    expect(button).toHaveTextContent(copy.syncCatalog)
    expect(button.getAttribute('aria-label')).toContain(copy.syncCatalog)
    expect(button.getAttribute('aria-label')).toContain(copy.syncSavedConfig)
    expect(button).toHaveAttribute('title', copy.syncSavedConfig)
    fireEvent.click(button)
    expect(onSync).toHaveBeenCalledOnce()
    view.rerender(<GrokModelDiagnosticsPanel diagnostics={fresh()} canSync onSync={onSync} syncing />)
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(onSync).toHaveBeenCalledOnce()
  })

  it('shows loading copy without hiding the catalog', () => {
    panel(fresh(), { loading: true })
    expect(screen.getByRole('status')).toHaveTextContent('common.loading')
    details()
    const models = screen.getByText('Upstream models').nextElementSibling as HTMLElement
    expect(within(models).getByText('grok-4.7')).toBeInTheDocument()
  })

  it('wraps long model ids and stays inside a narrow dark layout', () => {
    const endpoint = `https://relay.example.com/${'endpoint-segment-'.repeat(12)}v1/models`
    const longModel = `grok-${'very-long-model-id-'.repeat(8)}custom`
    const { container } = panel(fresh({ endpoint, models: [longModel], mappings: [{ requested: longModel, upstream: longModel, status: 'listed' }] }))
    expect(container.querySelector('[data-testid="grok-model-diagnostics"]')).toHaveClass('max-w-full', 'overflow-hidden', 'min-w-0')
    expect(container.querySelector('[class*="dark:"]')).not.toBeNull()
    details()
    expect(screen.getByText(endpoint)).toHaveClass('break-all')
    const models = screen.getByText('Upstream models').nextElementSibling as HTMLElement
    expect(within(models).getByText(longModel)).toHaveClass('break-all', 'min-w-0', 'font-mono', 'text-xs')
    expect(models).toHaveClass('max-h-48', 'overflow-y-auto')
  })

  it('summarizes only current gaps and opens full saved diagnostics on demand', () => {
    panel()
    expect(screen.getByTestId('grok-diagnostics-details-toggle')).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('grok-diagnostics-details')).not.toBeInTheDocument()
    expect(screen.getByText('1 saved mapping(s) are not listed by the current catalog.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'View differences' }))
    expect(screen.getByText('grok-composer-2.5-fast')).toBeInTheDocument()
    details()
    expect(screen.getByText('https://cli-chat-proxy.grok.com/v1/models')).toBeInTheDocument()
    expect(document.body).toHaveTextContent('custom-*')
    expect(document.body).toHaveTextContent('Unverifiable')
    expect(document.body).toHaveTextContent('grok-imagine-image')
    expect(document.body).toHaveTextContent('Out of scope')
  })

  it('omits an empty gap warning and still opens wildcard and media rows', () => {
    panel(fresh({ mappings: [{ requested: 'friendly', upstream: 'grok-4.7', status: 'listed' }, { requested: 'custom-*', status: 'unverifiable' }, { requested: 'grok-imagine-image', upstream: 'grok-imagine-image', status: 'out_of_scope' }] }))
    expect(screen.queryByText(/saved mapping\(s\) are not listed/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'View differences' })).not.toBeInTheDocument()
    details()
    expect(document.body).toHaveTextContent('custom-*')
    expect(document.body).toHaveTextContent('Unverifiable')
    expect(document.body).toHaveTextContent('grok-imagine-image')
    expect(document.body).toHaveTextContent('Out of scope')
    expect(document.body).not.toHaveTextContent('Not listed upstream')
  })

  it('counts each not_listed mapping without folding suffixes or wildcard rows', () => {
    panel(fresh({ mappings: [{ requested: 'composer-a', upstream: 'grok-composer-2.5-fast', status: 'not_listed' }, { requested: 'composer-b', upstream: 'grok-composer-2.5-fast', status: 'not_listed' }, { requested: 'custom-*', status: 'unverifiable' }, { requested: 'grok-imagine-image', upstream: 'grok-imagine-image', status: 'out_of_scope' }] }))
    expect(screen.getByText('2 saved mapping(s) are not listed by the current catalog.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'View differences' }))
    const list = screen.getByText('composer-a').closest('ul')!
    expect(list).toHaveTextContent('composer-a')
    expect(list).toHaveTextContent('composer-b')
    expect(list).not.toHaveTextContent('custom-*')
    expect(list).not.toHaveTextContent('grok-imagine-image')
    details()
    expect(document.body).toHaveTextContent('custom-*')
    expect(document.body).toHaveTextContent('Out of scope')
  })
})
