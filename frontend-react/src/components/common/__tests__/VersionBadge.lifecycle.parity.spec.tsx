import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { VersionBadge } from '../VersionBadge'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'

const api = vi.hoisted(() => ({ checkUpdates: vi.fn(), performUpdate: vi.fn(), restartService: vi.fn(), getRollbackVersions: vi.fn(), rollback: vi.fn() }))
vi.mock('@/api/admin/system', () => ({ ...api, default: api }))
vi.mock('../FrontendSwitcher', () => ({ FrontendSwitcher: () => null }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { version?: string }) => options?.version ? `${key}:${options.version}` : key }) }))

const base = { current_version: '1.2.3', latest_version: '1.2.4', has_update: false, build_type: 'release', cached: false }
const releaseInfo = { html_url: 'https://github.com/luckykuang/sub2api-plus/releases/tag/v1.2.4', body: 'notes', published_at: '2026-01-02T03:04:05Z' }
const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }

async function openBadge(info: Record<string, unknown> = base) {
  api.checkUpdates.mockResolvedValueOnce({ ...info, cached: false })
  useAuthStore.setState({ isAdmin: true })
  const view = render(<VersionBadge />)
  const button = await screen.findByText(`v${info.current_version}`)
  await click(button)
  return { view, button }
}

beforeEach(() => {
  vi.clearAllMocks()
  useAuthStore.setState({ isAdmin: false })
  useAppStore.getState().clearVersionCache()
  api.checkUpdates.mockResolvedValue({ ...base, cached: false })
  api.performUpdate.mockResolvedValue({ need_restart: false })
  api.restartService.mockResolvedValue({ message: 'ok' })
  api.getRollbackVersions.mockResolvedValue({ versions: [] })
  api.rollback.mockResolvedValue({ need_restart: true })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } })
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true })
  document.execCommand = vi.fn(() => true)
  vi.spyOn(window, 'fetch').mockResolvedValue({ ok: true } as Response)
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
})

describe('VersionBadge states and lifecycle branches', () => {
  it('opens the dropdown, renders loading, refreshes and closes on outside clicks', async () => {
    const { button } = await openBadge()
    await flush()
    act(() => { useAppStore.setState({ versionLoading: true }) })
    fireEvent.click(document.body)
    await click(button)
    expect(document.querySelector('.version-dropdown')).not.toBeNull()
    expect(document.querySelector('.version-dropdown')!.textContent).not.toContain('version.upToDate')

    act(() => { useAppStore.setState({ versionLoading: false }) })
    expect(document.querySelector('.version-dropdown')!.textContent).toContain('version.upToDate')
    await click(screen.getByTitle('version.refresh'))
    await waitFor(() => expect(api.checkUpdates).toHaveBeenLastCalledWith(true))

    await act(async () => { document.body.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(document.querySelector('.version-dropdown')).toBeNull()

    await click(button)
    const dropdown = document.querySelector('.version-dropdown')!
    await act(async () => { dropdown.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(document.querySelector('.version-dropdown')).not.toBeNull()
  })

  it('renders update-available source build with and without release links', async () => {
    await openBadge({ ...base, current_version: '1.0.0', latest_version: '1.1.0', has_update: true, build_type: 'source' })
    await flush()
    await act(async () => {
      useAppStore.setState({ currentVersion: '1.0.0', latestVersion: '1.1.0', hasUpdate: true, buildType: 'source', releaseInfo: null })
    })
    expect(screen.getByText('version.sourceModeHint')).toBeVisible()
    expect(document.querySelector('a[target="_blank"]')).toBeNull()

    await act(async () => {
      useAppStore.setState({ releaseInfo: { name: 'r', body: '', published_at: '', html_url: 'https://example.com/release' } })
    })
    expect(document.querySelector('a[href="https://example.com/release"]')).not.toBeNull()

    await act(async () => {
      useAppStore.setState({ releaseInfo: { name: 'r', body: '', published_at: '', html_url: '#' } })
    })
    expect(document.querySelector('a[target="_blank"]')).toBeNull()
  })

  it('renders release build update actions, default error messages and restart countdown', async () => {
    await openBadge({ ...base, has_update: true, latest_version: '1.2.4', release_info: releaseInfo })
    await flush()
    const updateButton = () => screen.getAllByRole('button').find(button => button.textContent?.includes('version.updateNow'))!

    api.performUpdate.mockRejectedValueOnce({ message: 'plain failure' })
    await click(updateButton())
    expect(await screen.findByText('plain failure')).toBeInTheDocument()
    expect(screen.getByText('version.retry')).toBeInTheDocument()

    api.performUpdate.mockRejectedValueOnce({})
    await click(screen.getByText('version.retry').closest('button')!)
    expect(await screen.findAllByText('version.updateFailed')).toHaveLength(2)

    api.performUpdate.mockResolvedValueOnce({ need_restart: false })
    await click(screen.getByText('version.retry').closest('button')!)
    expect(await screen.findByText('version.upToDate')).toBeInTheDocument()
    expect(screen.queryByText('version.retry')).toBeNull()

    api.performUpdate.mockResolvedValueOnce({ need_restart: true })
    await act(async () => {
      useAppStore.setState({ currentVersion: '1.2.3', latestVersion: '1.2.4', hasUpdate: true, buildType: 'release', releaseInfo, versionLoaded: true })
    })
    await click(updateButton())
    expect(await screen.findByText('version.updateComplete')).toBeInTheDocument()

    const reload = vi.fn()
    const originalLocation = window.location
    Object.defineProperty(window, 'location', { configurable: true, value: { ...originalLocation, origin: originalLocation.origin, reload } })
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue({ ok: true, json: async () => ({ status: 'ok' }) })
    vi.stubGlobal('fetch', fetchMock)
    vi.useFakeTimers()
    try {
      api.restartService.mockResolvedValue({ message: 'ok' })
      await click(screen.getByRole('button', { name: /version.restartNow/ }))
      expect(api.restartService).toHaveBeenCalled()
      expect(screen.getByText('version.restarting')).toBeInTheDocument()
      await act(async () => { await vi.advanceTimersByTimeAsync(7000) })
      expect(screen.getByText('(1s)')).toBeInTheDocument()
      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
      expect(fetchMock).toHaveBeenCalledWith(`${originalLocation.origin}/health`, expect.objectContaining({ cache: 'no-store' }))
      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
      await act(async () => { await Promise.resolve() })
      expect(reload).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
      Object.defineProperty(window, 'location', { configurable: true, value: originalLocation })
    }
  })

  it('retries unhealthy probes one second apart before reloading', async () => {
    await openBadge({ ...base, has_update: true, latest_version: '1.2.4' })
    await flush()
    api.performUpdate.mockResolvedValueOnce({ need_restart: true })
    await click(screen.getAllByRole('button').find(button => button.textContent?.includes('version.updateNow'))!)
    expect(await screen.findByText('version.updateComplete')).toBeInTheDocument()

    const reload = vi.fn()
    const originalLocation = window.location
    Object.defineProperty(window, 'location', { configurable: true, value: { ...originalLocation, origin: originalLocation.origin, reload } })
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce({ ok: false, json: async () => ({ status: 'draining' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'ok' }) })
    vi.stubGlobal('fetch', fetchMock)
    vi.useFakeTimers()
    try {
      await click(screen.getByRole('button', { name: /version.restartNow/ }))
      await act(async () => { await vi.advanceTimersByTimeAsync(8000) })
      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
      expect(fetchMock).toHaveBeenCalledTimes(3)
      expect(reload).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
      Object.defineProperty(window, 'location', { configurable: true, value: originalLocation })
    }
  })

  it('renders source-build rollback hint and toggles the panel', async () => {
    await openBadge({ ...base, build_type: 'source' })
    await flush()
    await act(async () => { useAppStore.setState({ buildType: 'source', releaseInfo: null }) })
    const rollbackToggle = () => screen.getAllByRole('button').find(button => button.textContent?.includes('version.rollback'))!
    await click(rollbackToggle())
    expect(screen.getByText('version.rollbackSourceHint')).toBeInTheDocument()
    expect(api.getRollbackVersions).not.toHaveBeenCalled()
    await click(rollbackToggle())
    expect(screen.queryByText('version.rollbackSourceHint')).toBeNull()
    expect(document.querySelector('a[target="_blank"]')).toBeNull()
  })

  it('loads rollback versions, handles errors, selection and manual command tabs', async () => {
    await openBadge({ ...base, release_info: releaseInfo })
    await flush()
    const rollbackToggle = () => screen.getAllByRole('button').find(button => button.textContent?.includes('version.rollback'))!
    api.getRollbackVersions.mockRejectedValueOnce({ response: { data: { message: 'load detail' } } })
    await click(rollbackToggle())
    expect(await screen.findByText('load detail')).toBeInTheDocument()

    api.getRollbackVersions.mockRejectedValueOnce({ message: 'load message' })
    await click(screen.getByRole('button', { name: 'version.retry' }))
    expect(await screen.findByText('load message')).toBeInTheDocument()

    api.getRollbackVersions.mockRejectedValueOnce({})
    await click(screen.getByRole('button', { name: 'version.retry' }))
    expect(await screen.findByText('version.loadVersionsFailed')).toBeInTheDocument()

    api.getRollbackVersions.mockResolvedValueOnce({ versions: [
      { version: '0.1.176', published_at: '2026-01-01T00:00:00Z', html_url: '' },
      { version: '0.1.175', published_at: '', html_url: '' },
    ] })
    await click(screen.getByRole('button', { name: 'version.retry' }))
    expect(await screen.findByText('v0.1.176')).toBeInTheDocument()
    expect(screen.getByText('version.rollbackSelectVersion')).toBeInTheDocument()

    const versionButton = screen.getByText('v0.1.176').closest('button')!
    await click(versionButton)
    expect(screen.getByText('version.manualRollbackCommand')).toBeInTheDocument()
    expect(screen.getByText('version.deployScript')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'version.deployDocker' }))
    expect(screen.getByText(/ghcr\.io\/luckykuang\/sub2api-plus:v0\.1\.176/)).toBeInTheDocument()
    await click(screen.getAllByRole('button').find(button => button.textContent?.includes('version.copyCommand'))!)
    await flush()
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining('ghcr.io/luckykuang/sub2api-plus:v0.1.176'))
    await click(versionButton)
    expect(screen.queryByText('version.manualRollbackCommand')).toBeNull()
  })

  it('renders empty rollback versions and guards non-admin calls', async () => {
    await openBadge(base)
    await flush()
    await act(async () => { useAppStore.setState({ buildType: 'release' }) })
    api.getRollbackVersions.mockResolvedValueOnce({})
    await click(screen.getAllByRole('button').find(button => button.textContent?.includes('version.rollback'))!)
    expect(await screen.findByText('version.noRollbackVersions')).toBeInTheDocument()

    api.performUpdate.mockClear(); api.restartService.mockClear(); api.rollback.mockClear(); api.getRollbackVersions.mockClear()
    await act(async () => { useAuthStore.setState({ isAdmin: false }) })
    await flush()
    expect(screen.queryByText(/v1\.2\.3/)).toBeNull()
    expect(api.performUpdate).not.toHaveBeenCalled()
    expect(api.restartService).not.toHaveBeenCalled()
    expect(api.rollback).not.toHaveBeenCalled()
    expect(api.getRollbackVersions).not.toHaveBeenCalled()
  })

  it('handles rollback failure default message and formatPublishedAt boundaries', async () => {
    await openBadge({ ...base, release_info: releaseInfo })
    await flush()
    api.getRollbackVersions.mockResolvedValueOnce({ versions: [
      { version: '0.1.176', published_at: '2026-01-01T00:00:00Z', html_url: '' },
      { version: '0.1.175', published_at: 'not-a-date', html_url: '' },
    ] })
    await click(screen.getAllByRole('button').find(button => button.textContent?.includes('version.rollback'))!)
    await screen.findByText('v0.1.176')
    expect(document.body.textContent).not.toContain('Invalid Date')
    await click(screen.getByText('v0.1.176').closest('button')!)
    api.rollback.mockRejectedValueOnce({})
    await click(screen.getByRole('button', { name: /version.rollbackConfirm:v0\.1\.176/ }))
    expect(await screen.findByText('version.rollbackFailed')).toBeInTheDocument()
  })
})
