import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from './app'
import { getPublicSettings } from '@/api/auth'
import type { PublicSettings } from '@/types'

vi.mock('@/api/auth', () => ({ getPublicSettings: vi.fn() }))

describe('public settings store', () => {
  beforeEach(() => { useAppStore.setState({ cachedPublicSettings: null, publicSettingsLoaded: false, publicSettingsLoading: false }); vi.clearAllMocks() })
  it('applies injected settings before the first render', () => {
    const injected = window as Window & { __APP_CONFIG__?: PublicSettings }
    injected.__APP_CONFIG__ = { site_name: 'Gateway', site_logo: '/logo.svg', subscription_enabled: false } as PublicSettings
    useAppStore.getState().initFromInjectedConfig()
    expect(useAppStore.getState().siteName).toBe('Gateway')
    expect(useAppStore.getState().cachedPublicSettings?.subscription_enabled).toBe(false)
    delete (window as Window & { __APP_CONFIG__?: PublicSettings }).__APP_CONFIG__
  })
  it('deduplicates concurrent fallback requests and keeps the app usable on failure', async () => {
    let resolve: (value: PublicSettings) => void = () => undefined
    vi.mocked(getPublicSettings).mockReturnValue(new Promise<PublicSettings>(done => { resolve = done }))
    const first = useAppStore.getState().fetchPublicSettings()
    const second = useAppStore.getState().fetchPublicSettings()
    expect(getPublicSettings).toHaveBeenCalledTimes(1)
    resolve({ site_name: 'Fallback' } as PublicSettings)
    await Promise.all([first, second])
    expect(useAppStore.getState().siteName).toBe('Fallback')
    vi.mocked(getPublicSettings).mockRejectedValue(new Error('offline'))
    useAppStore.setState({ cachedPublicSettings: null, publicSettingsLoaded: false })
    await expect(useAppStore.getState().fetchPublicSettings()).resolves.toBeNull()
    expect(useAppStore.getState().publicSettingsLoading).toBe(false)
  })
})
