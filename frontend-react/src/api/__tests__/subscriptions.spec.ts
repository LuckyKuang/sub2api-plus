import { beforeEach, describe, expect, it, vi } from 'vitest'

const { get } = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/api/client', () => ({ apiClient: { get } }))

import subscriptions, {
  getActiveSubscriptions,
  getMySubscriptions,
  getSubscriptionProgress,
  getSubscriptionsProgress,
  getSubscriptionSummary,
} from '../subscriptions'

const cases = [
  ['all', getMySubscriptions, '/subscriptions'],
  ['active', getActiveSubscriptions, '/subscriptions/active'],
  ['progress', getSubscriptionsProgress, '/subscriptions/progress'],
  ['summary', getSubscriptionSummary, '/subscriptions/summary'],
] as const

describe('user subscriptions API', () => {
  beforeEach(() => get.mockReset())

  // Success: return only response data. Failure: propagate auth/server errors once.
  // Boundary: empty collections and null progress are valid; IDs are not rewritten.
  // Side effects: reads never POST and the default export references the same functions.
  it.each(cases)('%s subscriptions use the current-user endpoint and return response data', async (_name, call, path) => {
    const data = _name === 'summary'
      ? { active_count: 0, total_used_usd: 0, subscriptions: [{ id: 4, group_id: 7, group_name: 'Pro', status: 'active' }] }
      : _name === 'progress'
        ? [{ subscription: { id: 9 }, progress: { id: 9, group_name: 'Pro', expires_at: '2026-12-31T00:00:00Z', expires_in_days: 8 } }]
        : []
    get.mockResolvedValueOnce({ data, ignored: 'transport metadata' })

    await expect(call()).resolves.toBe(data)
    expect(get).toHaveBeenCalledTimes(1)
    expect(get).toHaveBeenCalledWith(path)
  })

  it.each([1, 42, 0])('requests progress for subscription %i without client-side rewriting', async id => {
    const data = { id, group_name: 'Pro', expires_at: '2026-12-31T00:00:00Z', expires_in_days: 8 }
    get.mockResolvedValueOnce({ data })

    await expect(getSubscriptionProgress(id)).resolves.toBe(data)
    expect(get).toHaveBeenCalledWith(`/subscriptions/${id}/progress`)
  })

  it.each(cases)('%s propagates a forbidden response without another request', async (_name, call) => {
    const error = Object.assign(new Error('Forbidden'), { status: 403 })
    get.mockRejectedValueOnce(error)

    await expect(call()).rejects.toBe(error)
    expect(get).toHaveBeenCalledTimes(1)
  })

  it('propagates a missing subscription and a network failure without falling back', async () => {
    const missing = Object.assign(new Error('Not found'), { status: 404 })
    get.mockRejectedValueOnce(missing).mockRejectedValueOnce(new Error('offline'))

    await expect(getSubscriptionProgress(999)).rejects.toBe(missing)
    await expect(getSubscriptionProgress(999)).rejects.toThrow('offline')
    expect(get).toHaveBeenCalledTimes(2)
  })

  it('exposes the same read functions through the default API object', () => {
    expect(subscriptions).toEqual({
      getMySubscriptions,
      getActiveSubscriptions,
      getSubscriptionsProgress,
      getSubscriptionSummary,
      getSubscriptionProgress,
    })
  })
})
