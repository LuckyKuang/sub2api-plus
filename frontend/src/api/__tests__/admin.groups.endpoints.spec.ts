import { beforeEach, describe, expect, it, vi } from 'vitest'

const { get, post, put, delete: del } = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
}))

vi.mock('@/api/client', () => ({
  apiClient: { get, post, put, delete: del },
}))

import {
  batchSetGroupRateMultipliers,
  batchSetGroupRPMOverrides,
  clearGroupRateMultipliers,
  clearGroupRPMOverrides,
  create,
  createCompositeRoute,
  deleteCompositeRoute,
  deleteGroup,
  duplicate,
  getById,
  getByPlatform,
  getCapacitySummary,
  getAll,
  getAllIncludingInactive,
  getGroupApiKeys,
  getGroupRateMultipliers,
  getGroupRPMOverrides,
  getLiveCapability,
  getModelAllowlistCandidates,
  getStats,
  list,
  listCompositeRoutes,
  previewCompositeRoute,
  toggleStatus,
  update,
  updateCompositeRoute,
  updateSortOrder,
} from '@/api/admin/groups'

const response = { data: { ok: true } }

describe('admin groups API', () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue(response)
    post.mockReset().mockResolvedValue(response)
    put.mockReset().mockResolvedValue(response)
    del.mockReset().mockResolvedValue(response)
    localStorage.clear()
    sessionStorage.clear()
  })

  it('lists groups with defaults, filters and abort signal', async () => {
    const controller = new AbortController()
    await list()
    expect(get).toHaveBeenCalledWith('/admin/groups', {
      params: { page: 1, page_size: 20 },
      signal: undefined,
    })
    await list(2, 30, { platform: 'openai', status: 'active' }, { signal: controller.signal })
    expect(get).toHaveBeenLastCalledWith('/admin/groups', {
      params: { page: 2, page_size: 30, platform: 'openai', status: 'active' },
      signal: controller.signal,
    })
  })

  it('reads all, inactive, platform and capability groups', async () => {
    await getAll()
    expect(get).toHaveBeenCalledWith('/admin/groups/all', { params: undefined })
    await getAll('anthropic')
    expect(get).toHaveBeenLastCalledWith('/admin/groups/all', { params: { platform: 'anthropic' } })
    await getAllIncludingInactive()
    expect(get).toHaveBeenLastCalledWith('/admin/groups/all', { params: { include_inactive: true } })
    await getByPlatform('openai')
    expect(get).toHaveBeenLastCalledWith('/admin/groups/all', { params: { platform: 'openai' } })
    await getLiveCapability()
    expect(get).toHaveBeenCalledWith('/admin/groups/live-capability')
    await getById(5)
    expect(get).toHaveBeenCalledWith('/admin/groups/5')
  })

  it('reads model allowlist candidates with and without platform or models', async () => {
    get.mockResolvedValueOnce({ data: { models: ['a'] } })
    await expect(getModelAllowlistCandidates(1)).resolves.toEqual(['a'])
    expect(get).toHaveBeenCalledWith('/admin/groups/1/model-allowlist-candidates', {
      params: undefined,
    })
    get.mockResolvedValueOnce({ data: {} })
    await expect(getModelAllowlistCandidates(0, 'openai')).resolves.toEqual([])
    expect(get).toHaveBeenLastCalledWith('/admin/groups/0/model-allowlist-candidates', {
      params: { platform: 'openai' },
    })
  })

  it('creates, updates, toggles and deletes groups', async () => {
    await create({ name: 'g' } as never)
    expect(post).toHaveBeenCalledWith('/admin/groups', { name: 'g' })
    await update(4, { name: 'h' } as never)
    expect(put).toHaveBeenCalledWith('/admin/groups/4', { name: 'h' })
    await toggleStatus(4, 'inactive')
    expect(put).toHaveBeenLastCalledWith('/admin/groups/4', { status: 'inactive' })
    await deleteGroup(4)
    expect(del).toHaveBeenCalledWith('/admin/groups/4')
  })

  it('handles duplicate idempotency for missing or malformed admin identities', async () => {
    await duplicate(9)
    expect(post.mock.calls[0][2].headers['Idempotency-Key']).toContain('group-duplicate-unknown-admin-9-')

    localStorage.setItem('auth_user', JSON.stringify(null))
    await duplicate(9)
    expect(post.mock.calls[1][2].headers['Idempotency-Key']).toContain('group-duplicate-unknown-admin-9-')

    localStorage.setItem('auth_user', JSON.stringify({ id: 0 }))
    await duplicate(9)
    expect(post.mock.calls[2][2].headers['Idempotency-Key']).toContain('group-duplicate-unknown-admin-9-')

    localStorage.setItem('auth_user', JSON.stringify({ id: -2 }))
    await duplicate(9)
    expect(post.mock.calls[3][2].headers['Idempotency-Key']).toContain('group-duplicate-unknown-admin-9-')

    localStorage.removeItem('auth_user')
    await duplicate(9)
    expect(post.mock.calls[4][2].headers['Idempotency-Key']).toContain('group-duplicate-unknown-admin-9-')
    expect(sessionStorage.length).toBe(0)
  })

  it('reads stats and group API keys with defaults', async () => {
    await getStats(3)
    expect(get).toHaveBeenCalledWith('/admin/groups/3/stats')
    await getGroupApiKeys(3)
    expect(get).toHaveBeenCalledWith('/admin/groups/3/api-keys', {
      params: { page: 1, page_size: 20 },
    })
    await getGroupApiKeys(3, 2, 50)
    expect(get).toHaveBeenLastCalledWith('/admin/groups/3/api-keys', {
      params: { page: 2, page_size: 50 },
    })
  })

  it('manages composite routes', async () => {
    await listCompositeRoutes(3)
    expect(get).toHaveBeenCalledWith('/admin/groups/3/composite-routes')
    await createCompositeRoute(3, { model: 'm' } as never)
    expect(post).toHaveBeenCalledWith('/admin/groups/3/composite-routes', { model: 'm' })
    await updateCompositeRoute(3, 7, { model: 'm2' } as never)
    expect(put).toHaveBeenCalledWith('/admin/groups/3/composite-routes/7', { model: 'm2' })
    await deleteCompositeRoute(3, 7)
    expect(del).toHaveBeenCalledWith('/admin/groups/3/composite-routes/7')
    await previewCompositeRoute(3, { model: 'm' } as never)
    expect(post).toHaveBeenCalledWith('/admin/groups/3/composite-routes/preview', { model: 'm' })
  })

  it('manages rate multipliers and RPM overrides', async () => {
    const entries = [
      { user_id: 1, user_name: 'a', user_email: 'a@x', user_notes: '', user_status: 'active', rate_multiplier: 2, rpm_override: 10 },
      { user_id: 2, user_name: 'b', user_email: 'b@x', user_notes: '', user_status: 'active', rate_multiplier: 1 },
    ]
    get.mockResolvedValueOnce({ data: entries })
    await expect(getGroupRPMOverrides(3)).resolves.toEqual([
      { user_id: 1, user_name: 'a', user_email: 'a@x', user_notes: '', user_status: 'active', rpm_override: 10 },
    ])
    expect(get).toHaveBeenLastCalledWith('/admin/groups/3/rate-multipliers')
    get.mockResolvedValueOnce({ data: entries })
    await expect(getGroupRateMultipliers(3)).resolves.toEqual(entries)

    await updateSortOrder([{ id: 1, sort_order: 2 }])
    expect(put).toHaveBeenCalledWith('/admin/groups/sort-order', {
      updates: [{ id: 1, sort_order: 2 }],
    })
    await clearGroupRateMultipliers(3)
    expect(del).toHaveBeenCalledWith('/admin/groups/3/rate-multipliers')
    await batchSetGroupRateMultipliers(3, [{ user_id: 1, rate_multiplier: 2 }])
    expect(put).toHaveBeenCalledWith('/admin/groups/3/rate-multipliers', {
      entries: [{ user_id: 1, rate_multiplier: 2 }],
    })
    await batchSetGroupRPMOverrides(3, [{ user_id: 1, rpm_override: 10 }])
    expect(put).toHaveBeenCalledWith('/admin/groups/3/rpm-overrides', {
      entries: [{ user_id: 1, rpm_override: 10 }],
    })
    await clearGroupRPMOverrides(3)
    expect(del).toHaveBeenCalledWith('/admin/groups/3/rpm-overrides')
  })

  it('reads capacity summary', async () => {
    await getCapacitySummary()
    expect(get).toHaveBeenCalledWith('/admin/groups/capacity-summary')
  })
})
