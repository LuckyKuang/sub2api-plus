import { act, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ChannelStatusPage from '../ChannelStatusPage'
import { useAppStore } from '@/stores/app'
import type { PublicSettings } from '@/types'
import { renderUser } from './helpers'

const mocks = vi.hoisted(() => ({ getPublicSettings: vi.fn() }))
vi.mock('@/api/auth', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/auth')>(),
  getPublicSettings: mocks.getPublicSettings,
}))
vi.mock('@/features/user/channelStatus/ChannelStatusV1View', () => ({ default: () => <div data-testid="v1" /> }))
vi.mock('@/features/user/channelStatus/ChannelStatusV2View', () => ({ default: () => <div data-testid="v2" /> }))
vi.mock('@/features/user/channelStatus/ChannelStatusV3View', () => ({ default: () => <div data-testid="v3" /> }))

function settings(mode: 'v1' | 'v2' | 'v3', enabled = true) {
  return { channel_monitor_mode: mode, channel_monitor_enabled: enabled } as PublicSettings
}

beforeEach(() => {
  vi.clearAllMocks()
  delete window.__APP_CONFIG__
  useAppStore.setState({ cachedPublicSettings: settings('v1'), publicSettingsLoaded: true })
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
})
afterEach(() => {
  vi.restoreAllMocks()
  delete window.__APP_CONFIG__
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
})

describe('ChannelStatusPage modes and user visibility', () => {
  it.each([
    ['v1', 'v2'], ['v1', 'v3'], ['v2', 'v1'],
    ['v2', 'v3'], ['v3', 'v1'], ['v3', 'v2'],
  ] as const)('replaces %s with saved %s when the existing tab regains focus', async (oldMode, savedMode) => {
    useAppStore.setState({ cachedPublicSettings: settings(oldMode) })
    await renderUser(<ChannelStatusPage />)
    expect(screen.getByTestId(oldMode)).toBeInTheDocument()
    mocks.getPublicSettings.mockResolvedValue(settings(savedMode))
    act(() => { window.dispatchEvent(new Event('focus')) })
    expect(await screen.findByTestId(savedMode)).toBeInTheDocument()
    await waitFor(() => expect(mocks.getPublicSettings).toHaveBeenCalledOnce())
    expect(screen.queryAllByTestId(new RegExp(`^v[123]$`))).toHaveLength(1)
    expect(screen.queryByTestId(oldMode)).not.toBeInTheDocument()
  })

  it('does not refresh a hidden tab', async () => {
    await renderUser(<ChannelStatusPage />)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(mocks.getPublicSettings).not.toHaveBeenCalled()
  })
})
