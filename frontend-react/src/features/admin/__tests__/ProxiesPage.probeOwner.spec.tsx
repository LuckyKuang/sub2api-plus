import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProxiesPage from '../ProxiesPage'

const api = vi.hoisted(() => ({ list: vi.fn(), getAllWithCount: vi.fn(), update: vi.fn(), testProxy: vi.fn(), checkProxyQuality: vi.fn() }))
const notify = vi.hoisted(() => {
  const success = vi.fn()
  const error = vi.fn()
  const info = vi.fn()
  return { success, error, info, showSuccess: success, showError: error, showInfo: info }
})
vi.mock('@/api/admin', () => ({ adminAPI: { proxies: api } }))
vi.mock('@/stores/app', () => ({
  useAppStore: Object.assign((selector?: (state: typeof notify) => unknown) => selector ? selector(notify) : notify, { getState: () => notify }),
}))
vi.mock('@/lib/vueCompatServices', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/vueCompatServices')>(),
  useAppStore: Object.assign((selector?: (state: typeof notify) => unknown) => selector ? selector(notify) : notify, { getState: () => notify }),
}))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('i18next', () => ({ default: { t: (key: string) => key, resolvedLanguage: 'en', language: 'en' } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

let saved: Record<string, unknown>
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}
function result(country: string) {
  return { success: true, message: country, country, latency_ms: 23, score: 100, grade: 'A', summary: country,
    checked_at: 100, challenge_count: 0, failed_count: 0, warn_count: 0,
    items: [{ target: 'base_connectivity', status: 'pass' }], base_latency_ms: 23 }
}
function send(kind: 'connectivity' | 'quality') {
  return kind === 'connectivity' ? api.testProxy : api.checkProxyQuality
}
beforeEach(() => {
  vi.clearAllMocks()
  saved = { id: 31, name: 'Business route', protocol: 'http', host: 'original.example', port: 8080, status: 'active', updated_at: '2026-10-25T10:00:00Z' }
  api.list.mockImplementation(async () => ({ items: [{ ...saved }], total: 1, pages: 1 }))
  api.getAllWithCount.mockResolvedValue([{ ...saved }])
  api.update.mockImplementation(async (_id: number, changes: Record<string, unknown>) => {
    saved = { ...saved, ...changes, updated_at: '2026-10-25T10:01:00Z' }
    return { ...saved }
  })
})
async function openPage() {
  const view = render(<ProxiesPage />)
  await screen.findByText('Business route')
  return view
}
function row() {
  return screen.getByText('Business route').closest('tr')!
}
async function single(kind: 'connectivity' | 'quality') {
  if (kind === 'connectivity') return within(row()).getByRole('button', { name: 'admin.proxies.testConnection' })
  const closeReport = screen.queryByRole('button', { name: 'Close modal' })
  if (closeReport) fireEvent.click(closeReport)
  const existing = screen.queryByRole('menuitem', { name: 'admin.proxies.qualityCheck' })
  if (existing) return existing
  fireEvent.click(within(row()).getByRole('button', { name: 'common.more' }))
  return screen.findByRole('menuitem', { name: 'admin.proxies.qualityCheck' })
}
function batch(kind: 'connectivity' | 'quality') {
  return screen.getAllByRole('button', { name: kind === 'connectivity' ? 'admin.proxies.testConnection' : 'admin.proxies.batchQualityCheck' })[0]!
}

// One visible route is reachable through independent single and batch actions.
// Unchanged probes share pending work; a replacement route owns its own result.
describe('proxy management single and batch probe ownership', () => {
  it.each(['connectivity', 'quality'] as const)('%s batch shares a pending single probe for an unchanged route', async kind => {
    const pending = deferred<ReturnType<typeof result>>()
    send(kind).mockImplementation(() => pending.promise)
    await openPage()
    fireEvent.click(within(document.querySelector<HTMLElement>('thead')!).getByRole('checkbox'))
    fireEvent.click(await single(kind))
    fireEvent.click(batch(kind))
    await waitFor(() => expect(send(kind)).toHaveBeenCalledTimes(1))
    expect(await single(kind)).toBeDisabled()
    expect(batch(kind)).toBeDisabled()
    await act(async () => { pending.resolve(result('NL')); await Promise.resolve() })
    await waitFor(async () => {
      expect(await single(kind)).toBeEnabled()
      expect(batch(kind)).toBeEnabled()
    })
  })

  it.each(['connectivity', 'quality'] as const)('%s old single completion cannot release or certify a replacement batch route', async kind => {
    const old = deferred<ReturnType<typeof result>>()
    const current = deferred<ReturnType<typeof result>>()
    send(kind).mockImplementationOnce(() => old.promise).mockImplementationOnce(() => current.promise)
    await openPage()
    fireEvent.click(await single(kind))
    fireEvent.click(within(row()).getByRole('button', { name: 'common.edit' }))
    const host = screen.getByDisplayValue('original.example')
    fireEvent.change(host, { target: { value: 'repaired.example' } })
    fireEvent.submit(document.getElementById('edit-proxy-form')!)
    await waitFor(() => expect(screen.getByText('repaired.example:8080')).toBeInTheDocument())
    fireEvent.click(batch(kind))
    await waitFor(() => expect(send(kind)).toHaveBeenCalledTimes(2))
    notify.success.mockClear()
    await act(async () => { old.resolve(result('STALE')); await Promise.resolve() })
    expect(await single(kind)).toBeDisabled()
    expect(row().textContent).not.toContain('STALE')
    expect(screen.queryByRole('dialog', { name: 'admin.proxies.qualityReportTitle' })).not.toBeInTheDocument()
    expect(notify.success).not.toHaveBeenCalled()
    await act(async () => { current.resolve(result('NL')); await Promise.resolve() })
    await waitFor(async () => {
      expect(await single(kind)).toBeEnabled()
      expect(batch(kind)).toBeEnabled()
    })
  })

  it.each(['connectivity', 'quality'].flatMap(kind => (['single', 'batch'] as const).flatMap(mode => (['success', 'failure'] as const).map(outcome => [kind, mode, outcome] as const))))('%s %s %s is discarded after leaving the management page', async (kind, mode, outcome) => {
    const pending = deferred<ReturnType<typeof result>>()
    send(kind).mockImplementation(() => pending.promise)
    const view = await openPage()
    if (mode === 'batch') fireEvent.click(within(document.querySelector<HTMLElement>('thead')!).getByRole('checkbox'))
    fireEvent.click(mode === 'single' ? await single(kind) : batch(kind))
    await waitFor(() => expect(send(kind)).toHaveBeenCalledTimes(1))
    const listCalls = api.list.mock.calls.length
    const allCalls = api.getAllWithCount.mock.calls.length
    notify.success.mockClear()
    notify.error.mockClear()
    notify.info.mockClear()
    view.unmount()
    // vueCompat defers unmount hooks to a macrotask.
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    await act(async () => {
      if (outcome === 'success') pending.resolve(result('OLD PAGE'))
      else pending.reject(new Error('old page proxy unavailable'))
      await Promise.resolve()
    })
    expect(notify.success).not.toHaveBeenCalled()
    expect(notify.error).not.toHaveBeenCalled()
    expect(notify.info).not.toHaveBeenCalled()
    expect(api.list).toHaveBeenCalledTimes(listCalls)
    expect(api.getAllWithCount).toHaveBeenCalledTimes(allCalls)
    expect(send(kind)).toHaveBeenCalledTimes(1)
  })

  it.each(['connectivity', 'quality'] as const)('%s batch ignores repeated clicks while its probe is pending', async kind => {
    const pending = deferred<ReturnType<typeof result>>()
    send(kind).mockImplementation(() => pending.promise)
    await openPage()
    fireEvent.click(within(document.querySelector<HTMLElement>('thead')!).getByRole('checkbox'))
    const button = batch(kind)
    fireEvent.click(button)
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(send(kind)).toHaveBeenCalledTimes(1)
    await act(async () => { pending.resolve(result('NL')); await Promise.resolve() })
    await waitFor(() => expect(button).toBeEnabled())
  })

  it('rolls back connectivity status and surfaces the server failure on a failed single probe', async () => {
    api.testProxy.mockRejectedValueOnce({ response: { data: { detail: 'tunnel refused' } } })
    await openPage()
    fireEvent.click(await single('connectivity'))
    expect(await within(row()).findByText('admin.proxies.latencyFailed')).toBeVisible()
    expect(within(row()).getByTitle('tunnel refused')).toBeVisible()
    expect(notify.error).toHaveBeenCalledWith('tunnel refused')
    expect(notify.success).not.toHaveBeenCalled()
    expect(await single('connectivity')).toBeEnabled()
  })

  it('keeps prior quality data and does not open a report when a quality probe fails', async () => {
    api.checkProxyQuality.mockRejectedValueOnce({ response: { data: { detail: 'quality unavailable' } } })
    await openPage()
    fireEvent.click(await single('quality'))
    await waitFor(() => expect(notify.error).toHaveBeenCalledWith('quality unavailable'))
    expect(screen.queryByRole('dialog', { name: 'admin.proxies.qualityReportTitle' })).not.toBeInTheDocument()
    expect(row().textContent).not.toContain('admin.proxies.qualityStatusHealthy')
    expect(await single('quality')).toBeEnabled()
  })

  it('counts a failed batch quality probe and refreshes the current page', async () => {
    api.checkProxyQuality.mockRejectedValueOnce(new Error('quality unavailable'))
    await openPage()
    const listCalls = api.list.mock.calls.length
    fireEvent.click(batch('quality'))
    await waitFor(() => expect(notify.success).toHaveBeenCalledWith('admin.proxies.batchQualityDone'))
    expect(notify.error).not.toHaveBeenCalled()
    await waitFor(() => expect(api.list.mock.calls.length).toBeGreaterThan(listCalls))
    expect(batch('quality')).toBeEnabled()
  })
})
