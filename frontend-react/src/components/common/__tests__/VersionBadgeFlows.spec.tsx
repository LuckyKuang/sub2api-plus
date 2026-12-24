import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { VersionBadge } from '../VersionBadge'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'

const api = vi.hoisted(() => ({ checkUpdates: vi.fn(), performUpdate: vi.fn(), restartService: vi.fn(), getRollbackVersions: vi.fn(), rollback: vi.fn() }))
vi.mock('@/api/admin/system', () => ({ ...api, default: api }))
vi.mock('../FrontendSwitcher', () => ({ FrontendSwitcher: () => null }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { version?: string }) => options?.version ? `${key}:${options.version}` : key }) }))

const base = { current_version: '1.2.3', latest_version: '1.2.4', has_update: false, build_type: 'release' }
const release = { html_url: 'https://github.com/luckykuang/sub2api-plus/releases/tag/v1.2.4', body: 'notes', published_at: '2026-01-02T03:04:05Z' }
const versions = { versions: [
  { version: '1.2.2', published_at: '2026-01-01T00:00:00Z', html_url: '#' },
  { version: '1.2.1', published_at: 'invalid-date', html_url: '#' },
] }

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }

async function openBadge(info: Record<string, unknown> = base) {
  api.checkUpdates.mockResolvedValueOnce({ ...info, cached: false })
  useAuthStore.setState({ isAdmin: true })
  render(<VersionBadge />)
  const button = await screen.findByText(`v${info.current_version}`)
  await click(button)
  return button
}

beforeEach(() => {
  vi.clearAllMocks()
  useAuthStore.setState({ isAdmin: false })
  useAppStore.getState().clearVersionCache()
  api.checkUpdates.mockResolvedValue({ ...base, cached: false })
  api.performUpdate.mockResolvedValue({ need_restart: false })
  api.restartService.mockResolvedValue({ message: 'ok' })
  api.getRollbackVersions.mockResolvedValue(versions)
  api.rollback.mockResolvedValue({ need_restart: true })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } })
  window.isSecureContext = true
  document.execCommand = vi.fn(() => true)
  vi.spyOn(window, 'fetch').mockResolvedValue({ ok: true } as Response)
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
})

describe('VersionBadge up-to-date and manual rollback flows', () => {
  it('shows release link, loads rollback versions, switches manual commands, copies and rolls back', async () => {
    await openBadge({ ...base, release_info: release })
    expect(screen.getByText('version.upToDate')).toBeInTheDocument()
    const releaseLink = screen.getByRole('link', { name: /version.viewRelease/ })
    expect(releaseLink).toHaveAttribute('href', release.html_url)
    expect(releaseLink).toHaveAttribute('target', '_blank')
    await click(screen.getByRole('button', { name: /version.rollback/ }))
    expect(await screen.findByText('v1.2.2')).toBeInTheDocument()
    expect(screen.getByText('v1.2.1')).toBeInTheDocument()
    expect(screen.getByText('version.rollbackSelectVersion')).toBeInTheDocument()
    await click(screen.getByText('v1.2.2').closest('button')!)
    expect(screen.getByText(/deploy\/install\.sh/)).toHaveTextContent('1.2.2')
    await click(screen.getByRole('button', { name: 'version.deployDocker' }))
    expect(screen.getByText(/image: ghcr\.io\/luckykuang\/sub2api-plus:v1\.2\.2/)).toBeInTheDocument()
    await click(screen.getByRole('button', { name: /version.copyCommand/ }))
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining('image: ghcr.io/luckykuang/sub2api-plus:v1.2.2')))
    expect(await screen.findByText('version.copied')).toBeInTheDocument()

    api.rollback.mockReturnValueOnce(new Promise(() => {}))
    await click(screen.getByRole('button', { name: 'version.rollbackConfirm:v1.2.2' }))
    expect(screen.getByText('version.rollingBack')).toBeInTheDocument()
  })

  it('shows rollback success with restart action and reports rollback failures with retry', async () => {
    await openBadge({ ...base, release_info: release })
    await click(screen.getByRole('button', { name: /version.rollback/ }))
    await screen.findByText('v1.2.2')
    await click(screen.getByText('v1.2.2').closest('button')!)
    api.rollback.mockRejectedValueOnce({ response: { data: { message: 'rollback blocked' } } })
    await click(screen.getByRole('button', { name: 'version.rollbackConfirm:v1.2.2' }))
    expect(await screen.findByText('rollback blocked')).toBeInTheDocument()
    api.rollback.mockResolvedValueOnce({ need_restart: true })
    await click(screen.getByRole('button', { name: 'version.rollbackConfirm:v1.2.2' }))
    expect(await screen.findByText('version.rollbackComplete')).toBeInTheDocument()
    expect(screen.getByText('version.restartRequired')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /version.restartNow/ })).toBeInTheDocument()
  })

  it('shows loading, errors and empty states for rollback versions and retries failed loads', async () => {
    let resolveVersions!: (value: typeof versions) => void
    api.getRollbackVersions.mockReturnValueOnce(new Promise(resolve => { resolveVersions = resolve }))
    await openBadge(base)
    await click(screen.getByRole('button', { name: /version.rollback/ }))
    expect(document.querySelector('.animate-spin')).not.toBeNull()
    await act(async () => resolveVersions({ versions: [] }))
    expect(screen.getByText('version.noRollbackVersions')).toBeInTheDocument()

    await click(screen.getByRole('button', { name: /version.rollback/ }))
    api.getRollbackVersions.mockRejectedValueOnce(new Error('offline'))
    await click(screen.getByRole('button', { name: /version.rollback/ }))
    expect(await screen.findByText('offline')).toBeInTheDocument()
    api.getRollbackVersions.mockResolvedValueOnce(versions)
    await click(screen.getByRole('button', { name: 'version.retry' }))
    expect(await screen.findByText('v1.2.2')).toBeInTheDocument()
  })

  it('shows a source-build hint without fetching versions', async () => {
    await openBadge({ ...base, build_type: 'source' })
    await click(screen.getByRole('button', { name: /version.rollback/ }))
    expect(screen.getByText('version.rollbackSourceHint')).toBeInTheDocument()
    expect(api.getRollbackVersions).not.toHaveBeenCalled()
  })
})

describe('VersionBadge update and restart flows', () => {
  it('shows update progress, handles success without restart, and reports failed updates for retry', async () => {
    let resolveUpdate!: (value: { need_restart: boolean }) => void
    api.performUpdate.mockReturnValueOnce(new Promise(resolve => { resolveUpdate = resolve }))
    await openBadge({ ...base, has_update: true, latest_version: '1.2.4', release_info: release })
    expect(screen.getAllByText('v1.2.4', { exact: false }).length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: /version.viewChangelog/ })).toHaveAttribute('href', release.html_url)
    await click(screen.getByRole('button', { name: /version.updateNow/ }))
    expect(screen.getByText('version.updating')).toBeInTheDocument()
    await act(async () => resolveUpdate({ need_restart: false }))
    expect(await screen.findByText('version.upToDate')).toBeInTheDocument()
    expect(api.performUpdate).toHaveBeenCalledOnce()

    api.checkUpdates.mockResolvedValueOnce({ ...base, has_update: true, latest_version: '1.2.4', cached: false })
    await click(screen.getByTitle('version.refresh'))
    await waitFor(() => expect(screen.getByRole('button', { name: /version.updateNow/ })).toBeInTheDocument())
    api.performUpdate.mockRejectedValueOnce({ response: { data: { message: 'disk full' } } })
    await click(screen.getByRole('button', { name: /version.updateNow/ }))
    expect(await screen.findByText('disk full')).toBeInTheDocument()
    expect(screen.getByText('version.updateFailed')).toBeInTheDocument()
    api.performUpdate.mockResolvedValueOnce({ need_restart: true })
    await click(screen.getByText('version.retry').closest('button')!)
    expect(await screen.findByText('version.updateComplete')).toBeInTheDocument()
    expect(screen.getByText('version.restartRequired')).toBeInTheDocument()
  })

  it('restarts, counts down and reloads when health succeeds', async () => {
    api.performUpdate.mockResolvedValueOnce({ need_restart: true })
    await openBadge({ ...base, has_update: true, latest_version: '1.2.4' })
    await click(screen.getByRole('button', { name: /version.updateNow/ }))
    expect(await screen.findByText('version.updateComplete')).toBeInTheDocument()
    const reload = vi.fn()
    const origin = window.location.origin
    Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, origin, reload } })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'ok' }) }))
    vi.useFakeTimers()
    await click(screen.getByRole('button', { name: /version.restartNow/ }))
    expect(api.restartService).toHaveBeenCalledOnce()
    expect(screen.getByText('version.restarting')).toBeInTheDocument()
    expect(screen.getByText('(8s)')).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(screen.getByText('(7s)')).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(7000) })
    expect(window.fetch).toHaveBeenCalledWith(`${origin}/health`, expect.objectContaining({ cache: 'no-store' }))
    await act(async () => { await Promise.resolve() })
    expect(reload).toHaveBeenCalled()
    vi.useRealTimers()
  })

  it('closes the dropdown on outside click and refreshes with force on the refresh button', async () => {
    await openBadge({ ...base, has_update: false })
    expect(screen.getByText('version.currentVersion')).toBeInTheDocument()
    await click(screen.getByTitle('version.refresh'))
    await waitFor(() => expect(api.checkUpdates).toHaveBeenLastCalledWith(true))
    expect(screen.getByText('version.currentVersion')).toBeInTheDocument()
    await act(async () => { fireEvent.click(document.body) })
    expect(screen.queryByText('version.currentVersion')).toBeNull()
  })
})
