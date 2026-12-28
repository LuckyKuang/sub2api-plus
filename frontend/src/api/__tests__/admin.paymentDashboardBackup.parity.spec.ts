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

import adminPaymentAPI, {
  adminPaymentAPI as paymentApiNamed,
  type RefundResult,
} from '@/api/admin/payment'
import { dashboardAPI, getUserBreakdown } from '@/api/admin/dashboard'
import { backupAPI, createBackup } from '@/api/admin/backup'

const response = { data: { ok: true } }

describe('admin payment API', () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue(response)
    post.mockReset().mockResolvedValue(response)
    put.mockReset().mockResolvedValue(response)
    del.mockReset().mockResolvedValue(response)
  })

  it('reads and updates the admin payment config', async () => {
    await expect(adminPaymentAPI.getConfig()).resolves.toBe(response)
    expect(get).toHaveBeenCalledWith('/admin/payment/config')

    const update = { enabled: true, min_amount: 1 }
    await adminPaymentAPI.updateConfig(update)
    expect(put).toHaveBeenCalledWith('/admin/payment/config', update)
  })

  it('forwards dashboard filters and omits an empty order source', async () => {
    await adminPaymentAPI.getDashboard(7, 'balance')
    expect(get).toHaveBeenCalledWith('/admin/payment/dashboard', {
      params: { days: 7, order_source: 'balance' },
    })

    await adminPaymentAPI.getDashboard()
    expect(get).toHaveBeenLastCalledWith('/admin/payment/dashboard', {
      params: { days: undefined, order_source: undefined },
    })
  })

  it('queries, cancels, retries and refunds orders', async () => {
    const params = { page: 2, page_size: 10, status: 'pending' }
    await adminPaymentAPI.getOrders(params)
    expect(get).toHaveBeenCalledWith('/admin/payment/orders', { params })
    await adminPaymentAPI.getOrders()
    expect(get).toHaveBeenLastCalledWith('/admin/payment/orders', { params: undefined })

    await adminPaymentAPI.getOrder(12)
    expect(get).toHaveBeenCalledWith('/admin/payment/orders/12')

    await adminPaymentAPI.cancelOrder(12)
    expect(post).toHaveBeenCalledWith('/admin/payment/orders/12/cancel')

    await adminPaymentAPI.retryRecharge(12)
    expect(post).toHaveBeenCalledWith('/admin/payment/orders/12/retry')

    const refund: RefundResult = { success: true }
    post.mockResolvedValueOnce({ data: refund })
    const refundPayload = { amount: 5, reason: 'duplicate', deduct_balance: true, force: true }
    await expect(adminPaymentAPI.refundOrder(12, refundPayload)).resolves.toEqual({ data: refund })
    expect(post).toHaveBeenCalledWith('/admin/payment/orders/12/refund', refundPayload)

    await adminPaymentAPI.queryRefund(12)
    expect(post).toHaveBeenCalledWith('/admin/payment/orders/12/refund/query')
  })

  it('creates, updates and deletes payment channels, plans and providers', async () => {
    await adminPaymentAPI.getChannels()
    expect(get).toHaveBeenCalledWith('/admin/payment/channels')
    await adminPaymentAPI.createChannel({ name: 'stripe' })
    expect(post).toHaveBeenCalledWith('/admin/payment/channels', { name: 'stripe' })
    await adminPaymentAPI.updateChannel(3, { enabled: true })
    expect(put).toHaveBeenCalledWith('/admin/payment/channels/3', { enabled: true })
    await adminPaymentAPI.deleteChannel(3)
    expect(del).toHaveBeenCalledWith('/admin/payment/channels/3')

    await adminPaymentAPI.getPlans()
    expect(get).toHaveBeenCalledWith('/admin/payment/plans')
    await adminPaymentAPI.createPlan({ name: 'pro' })
    expect(post).toHaveBeenCalledWith('/admin/payment/plans', { name: 'pro' })
    await adminPaymentAPI.updatePlan(4, { price: 9 })
    expect(put).toHaveBeenCalledWith('/admin/payment/plans/4', { price: 9 })
    await adminPaymentAPI.deletePlan(4)
    expect(del).toHaveBeenCalledWith('/admin/payment/plans/4')

    await adminPaymentAPI.getProviders()
    expect(get).toHaveBeenCalledWith('/admin/payment/providers')
    await adminPaymentAPI.createProvider({ name: 'p' })
    expect(post).toHaveBeenCalledWith('/admin/payment/providers', { name: 'p' })
    await adminPaymentAPI.updateProvider(5, { enabled: false })
    expect(put).toHaveBeenCalledWith('/admin/payment/providers/5', { enabled: false })
    await adminPaymentAPI.deleteProvider(5)
    expect(del).toHaveBeenCalledWith('/admin/payment/providers/5')
  })

  it('exports the same default and named admin payment client', () => {
    expect(adminPaymentAPI).toBe(paymentApiNamed)
    expect(paymentApiNamed.getConfig).toBeTypeOf('function')
  })
})

describe('admin dashboard API', () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue(response)
    post.mockReset().mockResolvedValue(response)
  })

  it('returns dashboard stats and realtime metrics', async () => {
    await expect(dashboardAPI.getStats()).resolves.toBe(response.data)
    expect(get).toHaveBeenCalledWith('/admin/dashboard/stats')
    await dashboardAPI.getRealtimeMetrics()
    expect(get).toHaveBeenCalledWith('/admin/dashboard/realtime')
  })

  it('forwards trend, model, group and breakdown params', async () => {
    const params = { start_date: '2026-01-01', end_date: '2026-01-02' }
    await dashboardAPI.getUsageTrend(params)
    expect(get).toHaveBeenCalledWith('/admin/dashboard/trend', { params })
    await dashboardAPI.getUsageTrend()
    expect(get).toHaveBeenLastCalledWith('/admin/dashboard/trend', { params: undefined })

    await dashboardAPI.getModelStats(params)
    expect(get).toHaveBeenCalledWith('/admin/dashboard/models', { params })
    await dashboardAPI.getGroupStats(params)
    expect(get).toHaveBeenCalledWith('/admin/dashboard/groups', { params })
    await dashboardAPI.getSnapshotV2({ ...params, include_stats: true })
    expect(get).toHaveBeenCalledWith('/admin/dashboard/snapshot-v2', {
      params: { ...params, include_stats: true },
    })
    await dashboardAPI.getApiKeyUsageTrend(params)
    expect(get).toHaveBeenCalledWith('/admin/dashboard/api-keys-trend', { params })
    await dashboardAPI.getUserUsageTrend(params)
    expect(get).toHaveBeenCalledWith('/admin/dashboard/users-trend', { params })
    await getUserBreakdown({ ...params, limit: 10 })
    expect(get).toHaveBeenCalledWith('/admin/dashboard/user-breakdown', {
      params: { ...params, limit: 10 },
    })
    await dashboardAPI.getUserSpendingRanking(params)
    expect(get).toHaveBeenCalledWith('/admin/dashboard/users-ranking', { params })
  })

  it('posts batch user and API key usage ids', async () => {
    await dashboardAPI.getBatchUsersUsage([1, 2])
    expect(post).toHaveBeenCalledWith('/admin/dashboard/users-usage', { user_ids: [1, 2] })
    await dashboardAPI.getBatchApiKeysUsage([3, 4])
    expect(post).toHaveBeenCalledWith('/admin/dashboard/api-keys-usage', { api_key_ids: [3, 4] })
  })
})

describe('admin backup API', () => {
  const config = {
    endpoint: 'https://s3.example.com',
    region: 'us-east-1',
    bucket: 'backups',
    access_key_id: 'key',
    prefix: 'sub2api',
    append_date_path: true,
    force_path_style: false,
  }

  beforeEach(() => {
    get.mockReset().mockResolvedValue(response)
    post.mockReset().mockResolvedValue(response)
    put.mockReset().mockResolvedValue(response)
    del.mockReset().mockResolvedValue(response)
  })

  it('manages S3 config and schedule', async () => {
    await backupAPI.getS3Config()
    expect(get).toHaveBeenCalledWith('/admin/backups/s3-config')
    await backupAPI.updateS3Config(config)
    expect(put).toHaveBeenCalledWith('/admin/backups/s3-config', config)
    await backupAPI.testS3Connection(config)
    expect(post).toHaveBeenCalledWith('/admin/backups/s3-config/test', config)

    const schedule = { enabled: true, cron_expr: '0 2 * * *', retain_days: 7, retain_count: 3 }
    await backupAPI.getSchedule()
    expect(get).toHaveBeenCalledWith('/admin/backups/schedule')
    await backupAPI.updateSchedule(schedule)
    expect(put).toHaveBeenCalledWith('/admin/backups/schedule', schedule)
  })

  it('creates, lists, fetches, deletes, downloads and restores backups', async () => {
    await createBackup()
    expect(post).toHaveBeenCalledWith('/admin/backups', {})
    await createBackup({ expire_days: 5 })
    expect(post).toHaveBeenLastCalledWith('/admin/backups', { expire_days: 5 })

    await backupAPI.listBackups()
    expect(get).toHaveBeenCalledWith('/admin/backups')
    await backupAPI.getBackup('b-1')
    expect(get).toHaveBeenCalledWith('/admin/backups/b-1')
    await backupAPI.deleteBackup('b-1')
    expect(del).toHaveBeenCalledWith('/admin/backups/b-1')
    await backupAPI.getDownloadURL('b-1')
    expect(get).toHaveBeenCalledWith('/admin/backups/b-1/download-url')
    await backupAPI.restoreBackup('b-1', 'secret')
    expect(post).toHaveBeenCalledWith('/admin/backups/b-1/restore', { password: 'secret' })
  })
})
