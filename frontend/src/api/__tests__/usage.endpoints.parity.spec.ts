import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { get, post, put, delete: del } = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
}))

vi.mock('@/api/client', () => ({
  apiClient: { get, post, put, delete: del },
}))

import * as usage from '@/api/usage'
import * as adminUsers from '@/api/admin/users'
import * as user from '@/api/user'

const response = { data: { ok: true } }

describe('usage API endpoints', () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue(response)
    post.mockReset().mockResolvedValue(response)
  })

  it('lists and queries usage logs with filters and abort signal', async () => {
    await usage.list()
    expect(get).toHaveBeenCalledWith('/usage', { params: { page: 1, page_size: 20 } })
    await usage.list(2, 50, 9)
    expect(get).toHaveBeenLastCalledWith('/usage', {
      params: { page: 2, page_size: 50, api_key_id: 9 },
    })
    const controller = new AbortController()
    await usage.query({ page: 1, sort_by: 'created_at' }, { signal: controller.signal })
    expect(get).toHaveBeenLastCalledWith('/usage', {
      signal: controller.signal,
      params: { page: 1, sort_by: 'created_at' },
    })
  })

  it('reads stats for period, params and date ranges', async () => {
    await usage.getStats()
    expect(get).toHaveBeenCalledWith('/usage/stats', { params: { period: 'today' } })
    await usage.getStats('week', 4)
    expect(get).toHaveBeenLastCalledWith('/usage/stats', {
      params: { period: 'week', api_key_id: 4 },
    })
    await usage.getStats({ period: 'month', timezone: 'UTC' })
    expect(get).toHaveBeenLastCalledWith('/usage/stats', {
      params: { period: 'month', timezone: 'UTC' },
    })
    await usage.getStatsByDateRange('2026-01-01', '2026-01-02', 4)
    expect(get).toHaveBeenLastCalledWith('/usage/stats', {
      params: { start_date: '2026-01-01', end_date: '2026-01-02', api_key_id: 4 },
    })
    await usage.getStatsByDateRange('2026-01-01', '2026-01-02')
    expect(get).toHaveBeenLastCalledWith('/usage/stats', {
      params: { start_date: '2026-01-01', end_date: '2026-01-02' },
    })
    await usage.getByDateRange('2026-01-01', '2026-01-02', 4)
    expect(get).toHaveBeenLastCalledWith('/usage', {
      params: {
        start_date: '2026-01-01',
        end_date: '2026-01-02',
        page: 1,
        page_size: 100,
        api_key_id: 4,
      },
    })
    await usage.getByDateRange('2026-01-01', '2026-01-02')
    expect(get).toHaveBeenLastCalledWith('/usage', {
      params: { start_date: '2026-01-01', end_date: '2026-01-02', page: 1, page_size: 100 },
    })
    await usage.getById(7)
    expect(get).toHaveBeenLastCalledWith('/usage/7', { signal: undefined })
  })

  it('reads dashboard stats, trend, models and daily usage', async () => {
    await usage.getDashboardStats()
    expect(get).toHaveBeenCalledWith('/usage/dashboard/stats')
    await usage.getDashboardTrend({ granularity: 'hour' })
    expect(get).toHaveBeenCalledWith('/usage/dashboard/trend', { params: { granularity: 'hour' } })
    await usage.getDashboardTrend()
    expect(get).toHaveBeenLastCalledWith('/usage/dashboard/trend', { params: undefined })
    await usage.getDashboardModels({ model: 'm' })
    expect(get).toHaveBeenLastCalledWith('/usage/dashboard/models', { params: { model: 'm' } })
    await usage.getMyApiKeyDailyUsage(3)
    expect(get).toHaveBeenLastCalledWith('/user/api-keys/3/usage/daily', { params: { days: 30 } })
    await usage.getMyApiKeyDailyUsage(3, 7)
    expect(get).toHaveBeenLastCalledWith('/user/api-keys/3/usage/daily', { params: { days: 7 } })
    await usage.getDashboardSnapshotV2({ include_trend: true })
    expect(get).toHaveBeenLastCalledWith('/usage/dashboard/snapshot-v2', {
      params: { include_trend: true },
    })
  })

  it('posts batch API key usage and reads error lists', async () => {
    const controller = new AbortController()
    await usage.getDashboardApiKeysUsage([1, 2], { signal: controller.signal })
    expect(post).toHaveBeenCalledWith(
      '/usage/dashboard/api-keys-usage',
      { api_key_ids: [1, 2] },
      { signal: controller.signal },
    )
    await usage.getDashboardApiKeysUsage([3])
    expect(post).toHaveBeenLastCalledWith(
      '/usage/dashboard/api-keys-usage',
      { api_key_ids: [3] },
      { signal: undefined },
    )
    await usage.listMyErrorRequests({ page: 2 } as never)
    expect(get).toHaveBeenLastCalledWith('/usage/errors', { params: { page: 2 } })
    await usage.getMyErrorDetail(8)
    expect(get).toHaveBeenLastCalledWith('/usage/errors/8')
  })
})

describe('admin users API endpoints', () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue(response)
    post.mockReset().mockResolvedValue(response)
    put.mockReset().mockResolvedValue(response)
    del.mockReset().mockResolvedValue(response)
  })

  it('lists users with defaults, filters, attributes and signal', async () => {
    const controller = new AbortController()
    await adminUsers.list()
    expect(get).toHaveBeenCalledWith('/admin/users', {
      params: {
        page: 1,
        page_size: 20,
        status: undefined,
        role: undefined,
        search: undefined,
        group_name: undefined,
        api_key_group_id: undefined,
        include_subscriptions: undefined,
        sort_by: undefined,
        sort_order: undefined,
      },
      signal: undefined,
    })
    await adminUsers.list(2, 10, {
      status: 'active',
      role: 'admin',
      search: 'alice',
      group_name: 'g',
      api_key_group_id: 5,
      include_subscriptions: true,
      sort_by: 'email',
      sort_order: 'asc',
      attributes: { 1: 'v1', 2: '' },
    }, { signal: controller.signal })
    expect(get).toHaveBeenLastCalledWith('/admin/users', {
      params: {
        page: 2,
        page_size: 10,
        status: 'active',
        role: 'admin',
        search: 'alice',
        group_name: 'g',
        api_key_group_id: 5,
        include_subscriptions: true,
        sort_by: 'email',
        sort_order: 'asc',
        'attr[1]': 'v1',
      },
      signal: controller.signal,
    })
  })

  it('reads users with soft deleted flag and creates/updates/deletes', async () => {
    await adminUsers.getById(3)
    expect(get).toHaveBeenCalledWith('/admin/users/3')
    await adminUsers.getById(3, true)
    expect(get).toHaveBeenLastCalledWith('/admin/users/3?include_deleted=true')
    await adminUsers.create({ email: 'a', password: 'p' })
    expect(post).toHaveBeenCalledWith('/admin/users', { email: 'a', password: 'p' })
    await adminUsers.update(3, { username: 'u' })
    expect(put).toHaveBeenCalledWith('/admin/users/3', { username: 'u' })
    await adminUsers.deleteUser(3)
    expect(del).toHaveBeenCalledWith('/admin/users/3')
    await adminUsers.toggleStatus(3, 'disabled')
    expect(put).toHaveBeenLastCalledWith('/admin/users/3', { status: 'disabled' })
  })

  it('updates balance, concurrency, batch limits and blacklist actions', async () => {
    await adminUsers.updateBalance(3, 10, 'add', 'bonus')
    expect(post).toHaveBeenCalledWith('/admin/users/3/balance', {
      balance: 10,
      operation: 'add',
      notes: 'bonus',
    })
    await adminUsers.updateBalance(3, 0)
    expect(post).toHaveBeenLastCalledWith('/admin/users/3/balance', {
      balance: 0,
      operation: 'set',
      notes: '',
    })
    await adminUsers.updateConcurrency(3, 5)
    expect(put).toHaveBeenLastCalledWith('/admin/users/3', { concurrency: 5 })
    await adminUsers.batchUpdateLimits({ user_ids: [1, 2] })
    expect(post).toHaveBeenCalledWith('/admin/users/batch-limits', { user_ids: [1, 2] })
    await adminUsers.findBlacklistedEmailUsers(['a@b'])
    expect(post).toHaveBeenCalledWith('/admin/users/blacklist-matches', { emails: ['a@b'] })
    await adminUsers.batchDisable([1, 2])
    expect(post).toHaveBeenCalledWith('/admin/users/batch-disable', { user_ids: [1, 2] })
  })

  it('reads API keys, usage, balance history, replaces group and binds identity', async () => {
    await adminUsers.getUserApiKeys(3)
    expect(get).toHaveBeenCalledWith('/admin/users/3/api-keys')
    await adminUsers.getUserUsageStats(3)
    expect(get).toHaveBeenCalledWith('/admin/users/3/usage', { params: { period: 'month' } })
    await adminUsers.getUserUsageStats(3, 'week')
    expect(get).toHaveBeenLastCalledWith('/admin/users/3/usage', { params: { period: 'week' } })
    await adminUsers.getUserBalanceHistory(3)
    expect(get).toHaveBeenLastCalledWith('/admin/users/3/balance-history', {
      params: { page: 1, page_size: 20 },
    })
    await adminUsers.getUserBalanceHistory(3, 2, 10, 'balance')
    expect(get).toHaveBeenLastCalledWith('/admin/users/3/balance-history', {
      params: { page: 2, page_size: 10, type: 'balance' },
    })
    await adminUsers.replaceGroup(3, 1, 2)
    expect(post).toHaveBeenCalledWith('/admin/users/3/replace-group', {
      old_group_id: 1,
      new_group_id: 2,
    })
    await adminUsers.bindUserAuthIdentity(3, { provider_type: 'wechat', provider_key: 'k', provider_subject: 's' })
    expect(post).toHaveBeenCalledWith('/admin/users/3/auth-identities', {
      provider_type: 'wechat',
      provider_key: 'k',
      provider_subject: 's',
    })
  })

  it('reads and updates platform quotas and exposes quota platforms', async () => {
    expect(adminUsers.platformQuotaPlatforms().length).toBeGreaterThan(0)
    await adminUsers.getPlatformQuotas(3)
    expect(get).toHaveBeenCalledWith('/admin/users/3/platform-quotas')
    await adminUsers.updatePlatformQuotas(3, [])
    expect(put).toHaveBeenCalledWith('/admin/users/3/platform-quotas', { quotas: [] })
    await adminUsers.resetPlatformQuotaWindow(3, 'openai', 'daily')
    expect(post).toHaveBeenCalledWith('/admin/users/3/platform-quotas/reset', {
      platform: 'openai',
      window: 'daily',
    })
  })
})

describe('user API endpoints', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  beforeEach(() => {
    get.mockReset().mockResolvedValue(response)
    post.mockReset().mockResolvedValue(response)
    put.mockReset().mockResolvedValue(response)
    del.mockReset().mockResolvedValue(response)
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0' })
  })

  it('reads and updates profile and password', async () => {
    await user.getProfile()
    expect(get).toHaveBeenCalledWith('/user/profile')
    await user.updateProfile({ username: 'u' })
    expect(put).toHaveBeenCalledWith('/user', { username: 'u' })
    await user.changePassword('old', 'new')
    expect(put).toHaveBeenCalledWith('/user/password', {
      old_password: 'old',
      new_password: 'new',
    })
  })

  it('manages notify emails and email binding', async () => {
    await user.sendNotifyEmailCode('a@b')
    expect(post).toHaveBeenCalledWith('/user/notify-email/send-code', { email: 'a@b' })
    await user.verifyNotifyEmail('a@b', '123')
    expect(post).toHaveBeenCalledWith('/user/notify-email/verify', { email: 'a@b', code: '123' })
    await user.removeNotifyEmail('a@b')
    expect(del).toHaveBeenCalledWith('/user/notify-email', { data: { email: 'a@b' } })
    await user.toggleNotifyEmail('a@b', true)
    expect(put).toHaveBeenCalledWith('/user/notify-email/toggle', {
      email: 'a@b',
      disabled: true,
    })
    await user.sendEmailBindingCode('a@b')
    expect(post).toHaveBeenCalledWith('/user/account-bindings/email/send-code', { email: 'a@b' })
    await user.bindEmailIdentity({ email: 'a@b', verify_code: '1', password: 'p' })
    expect(post).toHaveBeenCalledWith('/user/account-bindings/email', {
      email: 'a@b',
      verify_code: '1',
      password: 'p',
    })
    await user.unbindAuthIdentity('github')
    expect(del).toHaveBeenCalledWith('/user/account-bindings/github')
  })

  it('resolves WeChat OAuth mode for desktop and WeChat browsers', () => {
    expect(user.resolveWeChatOAuthMode()).toBe('open')
    vi.stubGlobal('navigator', { userAgent: 'MicroMessenger/7' })
    expect(user.resolveWeChatOAuthMode()).toBe('mp')
    vi.stubGlobal('navigator', undefined)
    expect(user.resolveWeChatOAuthMode()).toBe('open')
  })

  it('reads affiliate detail, transfers quota and reads platform quotas', async () => {
    await user.getAffiliateDetail()
    expect(get).toHaveBeenCalledWith('/user/aff')
    await user.transferAffiliateQuota()
    expect(post).toHaveBeenCalledWith('/user/aff/transfer')
    await user.getMyPlatformQuotas()
    expect(get).toHaveBeenCalledWith('/user/platform-quotas')
  })
})
