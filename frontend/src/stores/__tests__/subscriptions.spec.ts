import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { hasActiveSubscriptions, useSubscriptionStore } from '../subscriptions'

// Active subscriptions load once per minute unless forced or invalidated. Offline reads
// must reject and be retryable. Concurrent calls, logout and the five-minute poller
// must never install duplicate intervals or publish an earlier user's response.
const read = vi.hoisted(() => vi.fn())
vi.mock('@/api/subscriptions', () => ({ getActiveSubscriptions: read }))
const store = useSubscriptionStore.getState
const rows = [{ id: 1, status: 'active' }, { id: 2, status: 'active' }]
beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  read.mockReset().mockResolvedValue(rows)
})
afterEach(() => { store().clear(); vi.useRealTimers() })

describe('useSubscriptionStore', () => {
  describe('fetchActiveSubscriptions', () => {
    it('成功获取活跃订阅', async () => {
      expect(await store().fetchActiveSubscriptions()).toEqual(rows)
      expect(store()).toMatchObject({ activeSubscriptions: rows, loading: false, loaded: true })
    })
    it('缓存有效时返回缓存数据', async () => {
      await store().fetchActiveSubscriptions()
      vi.advanceTimersByTime(59_999)
      expect(await store().fetchActiveSubscriptions()).toEqual(rows)
      expect(read).toHaveBeenCalledTimes(1)
    })
    it('缓存过期后重新请求', async () => {
      await store().fetchActiveSubscriptions()
      vi.advanceTimersByTime(60_000)
      read.mockResolvedValueOnce([])
      expect(await store().fetchActiveSubscriptions()).toEqual([])
      expect(read).toHaveBeenCalledTimes(2)
    })
    it('force=true 强制重新请求', async () => {
      await store().fetchActiveSubscriptions()
      await store().fetchActiveSubscriptions(true)
      expect(read).toHaveBeenCalledTimes(2)
    })
    it('并发请求共享同一个 Promise（去重）', async () => {
      const first = store().fetchActiveSubscriptions()
      expect(store().fetchActiveSubscriptions()).toBe(first)
      await first
      expect(read).toHaveBeenCalledOnce()
    })
    it('API 错误时抛出异常', async () => {
      read.mockRejectedValueOnce(new Error('offline'))
      await expect(store().fetchActiveSubscriptions()).rejects.toThrow('offline')
      expect(store().loading).toBe(false)
      expect(await store().fetchActiveSubscriptions()).toEqual(rows)
    })
  })
  describe('hasActiveSubscriptions', () => {
    it('有订阅时返回 true', async () => {
      await store().fetchActiveSubscriptions()
      expect(hasActiveSubscriptions(store())).toBe(true)
    })
    it('无订阅时返回 false', () => { expect(hasActiveSubscriptions(store())).toBe(false) })
    it('清除后返回 false', async () => {
      await store().fetchActiveSubscriptions()
      store().clear()
      expect(hasActiveSubscriptions(store())).toBe(false)
    })
  })
  describe('invalidateCache', () => {
    it('失效缓存后下次请求重新获取数据', async () => {
      await store().fetchActiveSubscriptions()
      store().invalidateCache()
      await store().fetchActiveSubscriptions()
      expect(read).toHaveBeenCalledTimes(2)
    })
  })
  describe('clear', () => {
    it('清除所有订阅数据', async () => {
      await store().fetchActiveSubscriptions()
      store().startPolling()
      store().clear()
      await vi.advanceTimersByTimeAsync(300000)
      expect(read).toHaveBeenCalledOnce()
      expect(store()).toMatchObject({ activeSubscriptions: [], loading: false, loaded: false, lastFetchedAt: null })
    })
  })
  describe('startPolling / stopPolling', () => {
    it('startPolling 不会创建重复 interval', async () => {
      store().startPolling()
      store().startPolling()
      await vi.advanceTimersByTimeAsync(299999)
      expect(read).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(read).toHaveBeenCalledOnce()
    })
    it('stopPolling 停止定期刷新', async () => {
      store().startPolling()
      await vi.advanceTimersByTimeAsync(300000)
      store().stopPolling()
      await vi.advanceTimersByTimeAsync(300000)
      expect(read).toHaveBeenCalledOnce()
    })
  })
})

describe('clearing in-flight subscriptions', () => {
  it.each(['resolve', 'reject'])('resets loading immediately and after the old request %s', async outcome => {
    const pending = Promise.withResolvers<unknown>()
    read.mockReturnValueOnce(pending.promise)
    const request = store().fetchActiveSubscriptions().catch(() => [])
    expect(store().loading).toBe(true)
    store().clear()
    expect(store().loading).toBe(false)
    if (outcome === 'resolve') pending.resolve(rows)
    else pending.reject(new Error('offline'))
    await request
    expect(store().loading).toBe(false)
    expect(store().activeSubscriptions).toEqual([])
  })
  it('keeps a new request loading when an older cleared request finishes', async () => {
    const previous = Promise.withResolvers<unknown>()
    const latest = Promise.withResolvers<unknown>()
    read.mockReturnValueOnce(previous.promise).mockReturnValueOnce(latest.promise)
    const first = store().fetchActiveSubscriptions()
    store().clear()
    const second = store().fetchActiveSubscriptions()
    previous.resolve(rows)
    await first
    expect(store().loading).toBe(true)
    expect(store().activeSubscriptions).toEqual([])
    latest.resolve([{ id: 3 }])
    await second
    expect(store().loading).toBe(false)
    expect(store().activeSubscriptions).toEqual([{ id: 3 }])
  })
})
