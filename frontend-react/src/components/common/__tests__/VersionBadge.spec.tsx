import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { VersionBadge } from '../VersionBadge'

const api = vi.hoisted(() => ({ checkUpdates: vi.fn(), performUpdate: vi.fn(), restartService: vi.fn(), getRollbackVersions: vi.fn(), rollback: vi.fn() }))
vi.mock('@/api/admin/system', () => ({ ...api, default: api }))
vi.mock('../FrontendSwitcher', () => ({ FrontendSwitcher: () => null }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

// Only administrators should fetch, refresh or act on a version. A loss of
// access must evict both visible and pending state, even with an open menu.
// Long release names and source builds retain their separate display rules.
const info = { current_version: '0.2.29+custom.001', latest_version: '0.2.30', has_update: true, build_type: 'release' }
const role = (isAdmin: boolean) => act(() => useAuthStore.setState({ isAdmin }))
beforeEach(() => {
  vi.clearAllMocks()
  api.checkUpdates.mockResolvedValue(info)
  useAuthStore.setState({ isAdmin: false })
  useAppStore.getState().clearVersionCache()
})
async function open() {
  role(true)
  const view = render(<VersionBadge />)
  fireEvent.click(await screen.findByText('v0.2.29+custom.001'))
  return view
}
describe('VersionBadge dropdown width', () => {
  it('keeps the 20rem preferred width for long custom version strings', async () => {
    const { container } = await open()
    expect(container.querySelector('.version-dropdown')).toHaveClass('w-80', 'whitespace-normal')
  })
})
describe('VersionBadge admin-only rendering', () => {
  it('does not render a static version for non-admins', () => {
    useAppStore.setState({ currentVersion: info.current_version })
    expect(render(<VersionBadge />).container).toBeEmptyDOMElement()
    expect(useAppStore.getState().currentVersion).toBe('')
  })
  it('renders nothing and does not fetch updates for a regular user', async () => {
    const { container } = render(<VersionBadge />)
    await act(async () => {})
    expect(container).toBeEmptyDOMElement()
    expect(api.checkUpdates).not.toHaveBeenCalled()
  })
  it('fetches and shows the admin version badge only after the user is an admin', async () => {
    render(<VersionBadge />)
    expect(api.checkUpdates).not.toHaveBeenCalled()
    role(true)
    expect(await screen.findByText('v0.2.29+custom.001')).toBeVisible()
    expect(api.checkUpdates).toHaveBeenCalledExactlyOnceWith(false)
    fireEvent.click(screen.getByTitle('version.updateAvailable'))
    fireEvent.click(screen.getByTitle('version.refresh'))
    await waitFor(() => expect(api.checkUpdates).toHaveBeenLastCalledWith(true))
  })
  it('removes the badge and clears cached version state when the user loses admin', async () => {
    const { container } = await open()
    role(false)
    expect(container).toBeEmptyDOMElement()
    expect(useAppStore.getState()).toMatchObject({ currentVersion: '', latestVersion: '', hasUpdate: false, versionLoaded: false, releaseInfo: null })
  })
  it('does not call update or restart APIs after losing admin', async () => {
    await open()
    const button = screen.getByText('version.updateNow')
    role(false)
    fireEvent.click(button)
    expect(api.performUpdate).not.toHaveBeenCalled()
    expect(api.restartService).not.toHaveBeenCalled()
  })
  it('does not restore a cleared version from a delayed response', async () => {
    let finish!: (value: typeof info) => void
    api.checkUpdates.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    role(true)
    render(<VersionBadge />)
    await waitFor(() => expect(api.checkUpdates).toHaveBeenCalledTimes(1))
    role(false)
    await act(async () => finish(info))
    expect(useAppStore.getState()).toMatchObject({ versionLoaded: false, versionLoading: false, currentVersion: '' })
  })
  it('offers manual guidance and no in-place update for source builds', async () => {
    api.checkUpdates.mockResolvedValueOnce({ ...info, build_type: 'source' })
    await open()
    expect(screen.getByText('version.sourceModeHint')).toBeVisible()
    expect(screen.queryByText('version.updateNow')).toBeNull()
    expect(api.performUpdate).not.toHaveBeenCalled()
  })
})
