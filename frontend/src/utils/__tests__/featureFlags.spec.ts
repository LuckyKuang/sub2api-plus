import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useAppStore } from '@/stores/app'
import { FeatureFlags, isFeatureFlagEnabled, makeSidebarFlag, resolveFeatureFlag, getChannelMonitorMode, isChannelMonitorActiveProbeEnabled, isChannelMonitorV1Mode } from '@/utils/featureFlags'
import type { PublicSettings } from '@/types'

vi.mock('@/api/admin/system', () => ({
  checkUpdates: vi.fn(),
}))

vi.mock('@/api/auth', () => ({
  getPublicSettings: vi.fn(),
}))

describe('FeatureFlags.subscription', () => {
  beforeEach(() => {
    useAppStore.setState({ cachedPublicSettings: null })
    delete (window as any).__APP_CONFIG__
  })

  it('reads subscription_enabled as an opt-out flag: visible before settings load', () => {
    expect(FeatureFlags.subscription.key).toBe('subscription_enabled')
    expect(FeatureFlags.subscription.mode).toBe('opt-out')
    expect(useAppStore.getState().cachedPublicSettings).toBeNull()
    expect(isFeatureFlagEnabled(FeatureFlags.subscription)).toBe(true)
  })

  it('hides only when the backend explicitly sends false', () => {
    const sidebarFlag = makeSidebarFlag(FeatureFlags.subscription)

    useAppStore.setState({ cachedPublicSettings: { subscription_enabled: false } as PublicSettings })
    expect(sidebarFlag()).toBe(false)

    useAppStore.setState({ cachedPublicSettings: { subscription_enabled: true } as PublicSettings })
    expect(sidebarFlag()).toBe(true)

    useAppStore.setState({ cachedPublicSettings: {} as PublicSettings })
    expect(sidebarFlag()).toBe(true)
  })
})

describe('resolveFeatureFlag', () => {
  beforeEach(() => {
    useAppStore.setState({ cachedPublicSettings: null })
  })

  it('reads an explicit boolean from the given settings object', () => {
    expect(resolveFeatureFlag({ subscription_enabled: false } as PublicSettings, FeatureFlags.subscription)).toBe(false)
    expect(resolveFeatureFlag({ subscription_enabled: true } as PublicSettings, FeatureFlags.subscription)).toBe(true)
    expect(resolveFeatureFlag({ available_channels_enabled: true } as PublicSettings, FeatureFlags.availableChannels)).toBe(true)
  })

  it('falls back to the declared mode when settings are missing or the key is absent', () => {
    expect(resolveFeatureFlag(undefined, FeatureFlags.subscription)).toBe(true)
    expect(resolveFeatureFlag(null, FeatureFlags.subscription)).toBe(true)
    expect(resolveFeatureFlag({} as PublicSettings, FeatureFlags.subscription)).toBe(true)
    expect(resolveFeatureFlag({} as PublicSettings, FeatureFlags.availableChannels)).toBe(false)
  })

  it('backs isFeatureFlagEnabled with the same resolution', () => {
    useAppStore.setState({ cachedPublicSettings: { subscription_enabled: false } as PublicSettings })
    expect(isFeatureFlagEnabled(FeatureFlags.subscription)).toBe(false)
  })
})

describe('channel monitor modes', () => {
  beforeEach(() => useAppStore.setState({ cachedPublicSettings: null }))
  it.each(['v1', 'v2', 'v3'])('preserves configured %s', (mode) => {
    useAppStore.setState({ cachedPublicSettings: { channel_monitor_mode: mode } as PublicSettings })
    expect(getChannelMonitorMode()).toBe(mode)
  })
  it('defaults to v1 when settings are absent', () => expect(getChannelMonitorMode()).toBe('v1'))

  // User requirement: V3 may run V1 probes while users still only see V3.
  it.each([
    ['v1', true, false, true, true],
    ['v1', false, true, false, false],
    ['v2', true, true, false, false],
    ['v3', true, false, false, false],
    ['v3', true, true, true, false],
    ['v3', false, true, false, false],
  ])('gates probe actions independently of user visibility (%s, %s, %s)', (mode, enabled, probes, active, visibleV1) => {
    useAppStore.setState({ cachedPublicSettings: {
      channel_monitor_mode: mode,
      channel_monitor_enabled: enabled,
      channel_monitor_v1_enabled: probes,
    } as PublicSettings })
    expect(isChannelMonitorActiveProbeEnabled()).toBe(active)
    expect(isChannelMonitorV1Mode()).toBe(visibleV1)
  })
})

describe('FeatureFlags.mcp', () => {
  beforeEach(() => {
    useAppStore.setState({ cachedPublicSettings: null })
    delete (window as any).__APP_CONFIG__
  })

  it('stays hidden unless the deployment explicitly enables MCP', () => {
    expect(FeatureFlags.mcp.key).toBe('mcp_enabled')
    expect(FeatureFlags.mcp.mode).toBe('opt-in')
    expect(isFeatureFlagEnabled(FeatureFlags.mcp)).toBe(false)
    expect(resolveFeatureFlag({} as PublicSettings, FeatureFlags.mcp)).toBe(false)
    expect(resolveFeatureFlag({ mcp_enabled: false } as PublicSettings, FeatureFlags.mcp)).toBe(false)
    expect(resolveFeatureFlag({ mcp_enabled: true } as PublicSettings, FeatureFlags.mcp)).toBe(true)
  })
})

// MODEL_QUALITY_INSPECTION is admin-only and opt-in: unloaded or stale public
// settings must never expose an enabled feature before the flag is explicit.
describe('FeatureFlags.qualityInspection', () => {
  beforeEach(() => useAppStore.setState({ cachedPublicSettings: null }))
  it('requires an explicit enabled flag', () => {
    for (const settings of [null, {}, { model_quality_inspection_enabled: false }]) {
      expect(resolveFeatureFlag(settings as PublicSettings | null, FeatureFlags.qualityInspection)).toBe(false)
    }
    expect(resolveFeatureFlag({ model_quality_inspection_enabled: true } as PublicSettings, FeatureFlags.qualityInspection)).toBe(true)
  })
})
