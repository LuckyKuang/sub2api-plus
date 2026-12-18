import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSetup } from '@/lib/vueCompat'
import { setAdminSupportContext } from '@/utils/adminSupportContext'
import { useAuthStore } from '@/stores/auth'

const api = vi.hoisted(() => ({ getKeyQuotes: vi.fn(), getImageTaskModes: vi.fn() }))
vi.mock('@/api/channels', () => ({ getKeyQuotes: api.getKeyQuotes }))
vi.mock('@/api/imageTasks', () => ({ getImageTaskModes: api.getImageTaskModes }))
import { useGroupRateQuotes } from '@/lib/vueQuoteComposables'
import { useImageTaskModes } from '@/lib/vueImageTaskModes'
import { canViewAsyncImage, keyAllowsAsyncImage, keyCanManageAsyncImage } from '@/lib/vueAsyncImageAccess'
import type { ApiKey } from '@/types'

const allowed = { ordinary: { enabled: true, can_view: true, can_submit: true }, batch: { enabled: true, can_view: true, can_submit: true } }
const denied = { ordinary: { enabled: false, can_view: false, can_submit: false, reason: 'disabled' }, batch: { enabled: false, can_view: false, can_submit: false, reason: 'disabled' } }
afterEach(async () => {
  cleanup()
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  vi.useRealTimers()
})
const flush = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(0); await Promise.resolve() }) }
const quotes = () => renderHook(() => useSetup(() => useGroupRateQuotes()))

let identity = 7
beforeEach(() => {
  identity += 1
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
  api.getKeyQuotes.mockReset()
  api.getImageTaskModes.mockReset()
  setAdminSupportContext(null)
  useAuthStore.setState({ user: { id: identity } as never, isAuthenticated: true, token: 'session' })
})
describe('authorized group rate quotes', () => {
  it('ignores late results and clears stale values while refreshing and after failure', async () => {
    let first!: (value: unknown) => void
    api.getKeyQuotes.mockImplementationOnce(() => new Promise(resolve => { first = resolve }))
      .mockResolvedValueOnce({ groups: [{ id: 2 }], user_rate_status: 'loaded' })
      .mockRejectedValueOnce(new Error('network unavailable'))
    const { result } = quotes()
    let old!: ReturnType<typeof result.current.refresh>
    act(() => { old = result.current.refresh() })
    await act(async () => { await result.current.refresh() })
    expect(result.current.groups.value.map(group => group.id)).toEqual([2])
    await act(async () => { first({ groups: [{ id: 1 }], user_rate_status: 'loaded' }); await old })
    expect(result.current.groups.value.map(group => group.id)).toEqual([2])
    await act(async () => { await result.current.refresh() })
    expect(result.current.groups.value).toEqual([])
    expect(result.current.failed.value).toBe(true)
    expect(result.current.loading.value).toBe(false)
  })

  it('discards all quotes when personal rate resolution is unavailable', async () => {
    api.getKeyQuotes.mockResolvedValue({ groups: [{ id: 1 }], user_rate_status: 'unavailable' })
    const { result } = quotes()
    await act(async () => { await result.current.refresh() })
    expect(result.current.groups.value).toEqual([])
    expect(result.current.failed.value).toBe(true)
    expect(result.current.loading.value).toBe(false)
  })
})

// R3/R4: capabilities and history follow the authenticated identity. A late
// response must never republish another user's or assistance scope's capabilities.
describe('image mode capability identity isolation', () => {
  it('rejects a late response from the previous signed-in user', async () => {
    let previous!: (value: typeof allowed) => void
    api.getImageTaskModes.mockReturnValueOnce(new Promise(resolve => { previous = resolve })).mockResolvedValueOnce(denied)
    const { result } = renderHook(() => useSetup(() => useImageTaskModes()))
    act(() => useAuthStore.setState({ user: { id: 8 } as never }))
    await flush()
    expect(result.current.modes.value).toEqual(denied)
    await act(async () => { previous(allowed); await Promise.resolve() })
    expect(result.current.modes.value).toEqual(denied)
  })

  it('clears cached capabilities on logout and makes no anonymous request', async () => {
    api.getImageTaskModes.mockResolvedValue(allowed)
    const { result } = renderHook(() => useSetup(() => useImageTaskModes()))
    await flush()
    expect(result.current.anyAvailable.value).toBe(true)
    act(() => useAuthStore.setState({ isAuthenticated: false, token: null }))
    expect(result.current.modes.value).toBeNull()
    await act(async () => { await result.current.refreshImageTaskModes(true) })
    expect(api.getImageTaskModes).toHaveBeenCalledTimes(1)
  })

  it('clears the previous scope when entering administrator assistance', async () => {
    api.getImageTaskModes.mockResolvedValueOnce(allowed).mockResolvedValueOnce(denied)
    const { result } = renderHook(() => useSetup(() => useImageTaskModes()))
    await flush()
    const original = result.current.scopeKey.value
    act(() => setAdminSupportContext({ actorId: identity, userId: 789 }))
    expect(result.current.modes.value).toBeNull()
    expect(result.current.scopeKey.value).not.toBe(original)
    await flush()
    expect(result.current.anyAvailable.value).toBe(false)
  })
})

function apiKey(overrides: Partial<ApiKey> = {}): ApiKey {
  return { id: 1, user_id: 1, key: 'sk-test', name: 'test', group_id: 1, status: 'active', ip_whitelist: [], ip_blacklist: [], last_used_at: null, last_used_ip: null, quota: 0, quota_used: 0, expires_at: null, created_at: '', updated_at: '', current_concurrency: 0, rate_limit_5h: 0, rate_limit_1d: 0, rate_limit_7d: 0, usage_5h: 0, usage_1h: 0, usage_7d: 0, window_5h_start: null, window_1h_start: null, window_7d_start: null, reset_5h_at: null, reset_1h_at: null, reset_7d_at: null, ...overrides } as ApiKey
}
const imageGroup = { platform: 'composite', allow_image_generation: true } as never

describe('async image access boundaries', () => {
  it('always lets administrators view the feature', () => {
    expect(canViewAsyncImage(true, false)).toBe(true)
    expect(canViewAsyncImage(false, false)).toBe(false)
    expect(canViewAsyncImage(false, true)).toBe(true)
  })

  it.each(['openai', 'grok', 'composite'])('accepts active image-enabled %s keys only', platform => {
    const key = apiKey({ group: { ...imageGroup, platform } as never })
    expect(keyAllowsAsyncImage(key)).toBe(true)
    expect(keyAllowsAsyncImage(apiKey({ group: { ...imageGroup, platform, allow_image_generation: false } as never }))).toBe(false)
    expect(keyAllowsAsyncImage(apiKey({ status: 'inactive', group: key.group }))).toBe(false)
    expect(keyAllowsAsyncImage(apiKey({ group: { ...imageGroup, platform, status: 'inactive' } as never }))).toBe(false)
  })

  it('retains composite keys within expiry and quota boundaries', () => {
    expect(keyAllowsAsyncImage(apiKey({ group: imageGroup, expires_at: '2000-01-01T00:00:00Z' }))).toBe(false)
    expect(keyAllowsAsyncImage(apiKey({ group: imageGroup, quota: 10, quota_used: 10 }))).toBe(false)
    expect(keyAllowsAsyncImage(apiKey({ group: imageGroup, quota: 10, quota_used: 9 }))).toBe(true)
    expect(keyAllowsAsyncImage(apiKey({ group: imageGroup, quota: 10, quota_used: 11 }))).toBe(false)
  })

  it('keeps non-disabled keys available for owner-scoped task management', () => {
    for (const status of ['active', 'quota_exhausted', 'expired'] as const) {
      expect(keyCanManageAsyncImage(apiKey({ status, group: { platform: 'openai', allow_image_generation: false } as never }))).toBe(true)
    }
    expect(keyCanManageAsyncImage(apiKey({ group: { platform: 'anthropic', allow_image_generation: false } as never }))).toBe(true)
    expect(keyCanManageAsyncImage(apiKey({ group_id: null, group: undefined }))).toBe(true)
    expect(keyCanManageAsyncImage(apiKey({ status: 'inactive', group: imageGroup }))).toBe(false)
  })
})
