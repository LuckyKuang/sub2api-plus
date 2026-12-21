import { beforeEach, describe, expect, it, vi } from 'vitest'

const { get, post, put, delete: del, patch } = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
  patch: vi.fn(),
}))

vi.mock('@/api/client', () => ({
  apiClient: { get, post, put, delete: del, patch },
}))

import dataManagementAPI, {
  createBackupJob,
  deleteS3Profile,
  deleteSourceProfile,
  getBackupJob,
  listBackupJobs,
} from '@/api/admin/dataManagement'
import riskControlAPI, {
  clearFlaggedHashes,
  clearSessionBlocks,
  deleteFlaggedHash,
  deleteSessionBlock,
  setEndpointPaused,
  testAPIKeys,
  unbanUser,
} from '@/api/admin/riskControl'
import affiliatesAPI, {
  batchSetRate,
  clearUserSettings,
  getUserOverview,
  listInviteRecords,
  listRebateRecords,
  listTransferRecords,
  listUsers,
  lookupUsers,
  updateUserSettings,
} from '@/api/admin/affiliates'
import subscriptionsAPI, {
  bulkAction,
  listByGroup,
  listByUser,
  resetQuota,
} from '@/api/admin/subscriptions'
import {
  batchDelete as redeemBatchDelete,
  batchUpdate as redeemBatchUpdate,
  deleteCode,
  expire,
  exportCodes,
  generate,
  getById as getRedeemById,
  getStats as getRedeemStats,
  list as listRedeem,
} from '@/api/admin/redeem'
import adminUsageAPI, {
  cancelCleanupTask,
  createCleanupTask,
  getById as getAdminUsageById,
  listCleanupTasks,
  listClientDisconnectEvents,
  searchApiKeys,
  searchUsers,
} from '@/api/admin/usage'
import userAttributesAPI, {
  createDefinition,
  deleteDefinition,
  getBatchUserAttributes,
  getUserAttributeValues,
  listDefinitions,
  listEnabledDefinitions,
  reorderDefinitions,
  updateDefinition,
  updateUserAttributeValues,
} from '@/api/admin/userAttributes'
import ipAccessControlAPI from '@/api/admin/ipAccessControl'

const response = { data: { ok: true } }

describe('admin data management API', () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue(response)
    post.mockReset().mockResolvedValue(response)
    put.mockReset().mockResolvedValue(response)
    del.mockReset().mockResolvedValue(response)
  })

  it('reads agent health and config', async () => {
    await dataManagementAPI.getAgentHealth()
    expect(get).toHaveBeenCalledWith('/admin/data-management/agent/health')
    await dataManagementAPI.getConfig()
    expect(get).toHaveBeenCalledWith('/admin/data-management/config')
    await dataManagementAPI.updateConfig({} as never)
    expect(put).toHaveBeenCalledWith('/admin/data-management/config', {})
    await dataManagementAPI.testS3({} as never)
    expect(post).toHaveBeenCalledWith('/admin/data-management/s3/test', {})
  })

  it('manages source and S3 profiles', async () => {
    await dataManagementAPI.listSourceProfiles('postgres')
    expect(get).toHaveBeenCalledWith('/admin/data-management/sources/postgres/profiles')
    await dataManagementAPI.createSourceProfile('postgres', {} as never)
    expect(post).toHaveBeenCalledWith('/admin/data-management/sources/postgres/profiles', {})
    await dataManagementAPI.updateSourceProfile('postgres', 'p1', {} as never)
    expect(put).toHaveBeenCalledWith('/admin/data-management/sources/postgres/profiles/p1', {})
    await deleteSourceProfile('redis', 'p2')
    expect(del).toHaveBeenCalledWith('/admin/data-management/sources/redis/profiles/p2')
    await dataManagementAPI.setActiveSourceProfile('redis', 'p2')
    expect(post).toHaveBeenCalledWith('/admin/data-management/sources/redis/profiles/p2/activate')

    await dataManagementAPI.listS3Profiles()
    expect(get).toHaveBeenCalledWith('/admin/data-management/s3/profiles')
    await dataManagementAPI.createS3Profile({} as never)
    expect(post).toHaveBeenCalledWith('/admin/data-management/s3/profiles', {})
    await dataManagementAPI.updateS3Profile('s1', {} as never)
    expect(put).toHaveBeenCalledWith('/admin/data-management/s3/profiles/s1', {})
    await deleteS3Profile('s1')
    expect(del).toHaveBeenCalledWith('/admin/data-management/s3/profiles/s1')
    await dataManagementAPI.setActiveS3Profile('s1')
    expect(post).toHaveBeenLastCalledWith('/admin/data-management/s3/profiles/s1/activate')
  })

  it('submits idempotent backup jobs and queries jobs', async () => {
    await createBackupJob({ backup_type: 'full', idempotency_key: 'key-1' })
    expect(post).toHaveBeenCalledWith(
      '/admin/data-management/backups',
      { backup_type: 'full', idempotency_key: 'key-1' },
      { headers: { 'X-Idempotency-Key': 'key-1' } },
    )
    await createBackupJob({ backup_type: 'postgres' })
    expect(post).toHaveBeenLastCalledWith(
      '/admin/data-management/backups',
      { backup_type: 'postgres' },
      { headers: undefined },
    )
    await listBackupJobs({ page_size: 5 })
    expect(get).toHaveBeenCalledWith('/admin/data-management/backups', { params: { page_size: 5 } })
    await getBackupJob('job-9')
    expect(get).toHaveBeenCalledWith('/admin/data-management/backups/job-9')
  })
})

describe('admin risk control API', () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue(response)
    post.mockReset().mockResolvedValue(response)
    put.mockReset().mockResolvedValue(response)
    del.mockReset().mockResolvedValue(response)
  })

  it('reads config and status', async () => {
    await riskControlAPI.getConfig()
    expect(get).toHaveBeenCalledWith('/admin/risk-control/config')
    await riskControlAPI.updateConfig({ enabled: true })
    expect(put).toHaveBeenCalledWith('/admin/risk-control/config', { enabled: true })
    await riskControlAPI.getStatus()
    expect(get).toHaveBeenCalledWith('/admin/risk-control/status')
  })

  it('tests keys, pauses endpoints and lists logs', async () => {
    await testAPIKeys()
    expect(post).toHaveBeenCalledWith('/admin/risk-control/api-keys/test', {})
    await testAPIKeys({ endpoint_id: 'e1' })
    expect(post).toHaveBeenLastCalledWith('/admin/risk-control/api-keys/test', { endpoint_id: 'e1' })
    await setEndpointPaused('e/1', true)
    expect(post).toHaveBeenCalledWith('/admin/risk-control/endpoints/e%2F1/pause')
    await setEndpointPaused('e1', false)
    expect(post).toHaveBeenLastCalledWith('/admin/risk-control/endpoints/e1/resume')
    await riskControlAPI.listLogs()
    expect(get).toHaveBeenCalledWith('/admin/risk-control/logs', { params: {} })
  })

  it('bans, hashes and session blocks', async () => {
    await unbanUser(7)
    expect(post).toHaveBeenCalledWith('/admin/risk-control/users/7/unban')
    await deleteFlaggedHash('hash')
    expect(del).toHaveBeenCalledWith('/admin/risk-control/hashes', { data: { input_hash: 'hash' } })
    await clearFlaggedHashes()
    expect(del).toHaveBeenCalledWith('/admin/risk-control/hashes/all')
    await riskControlAPI.listSessionBlocks()
    expect(get).toHaveBeenCalledWith('/admin/risk-control/sessions', { params: {} })
    await deleteSessionBlock('block')
    expect(del).toHaveBeenCalledWith('/admin/risk-control/sessions', { data: { block_key: 'block' } })
    await clearSessionBlocks()
    expect(del).toHaveBeenCalledWith('/admin/risk-control/sessions/all')
  })
})

describe('admin affiliates API', () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue(response)
    post.mockReset().mockResolvedValue(response)
    put.mockReset().mockResolvedValue(response)
    del.mockReset().mockResolvedValue(response)
  })

  it('lists, looks up and updates affiliate users', async () => {
    await listUsers()
    expect(get).toHaveBeenCalledWith('/admin/affiliates/users', {
      params: { page: 1, page_size: 20, search: '' },
    })
    await listUsers({ page: 3, page_size: 50, search: 'alice' })
    expect(get).toHaveBeenLastCalledWith('/admin/affiliates/users', {
      params: { page: 3, page_size: 50, search: 'alice' },
    })
    await lookupUsers('bob')
    expect(get).toHaveBeenCalledWith('/admin/affiliates/users/lookup', { params: { q: 'bob' } })
    await updateUserSettings(9, { aff_code: 'code' })
    expect(put).toHaveBeenCalledWith('/admin/affiliates/users/9', { aff_code: 'code' })
    await clearUserSettings(9)
    expect(del).toHaveBeenCalledWith('/admin/affiliates/users/9')
    await batchSetRate({ user_ids: [1, 2], aff_rebate_rate_percent: 5 })
    expect(post).toHaveBeenCalledWith('/admin/affiliates/users/batch-rate', {
      user_ids: [1, 2],
      aff_rebate_rate_percent: 5,
    })
  })

  it('normalizes record query filters and reads user overview', async () => {
    await listInviteRecords()
    expect(get).toHaveBeenCalledWith('/admin/affiliates/invites', {
      params: {
        page: 1,
        page_size: 20,
        search: '',
        start_at: undefined,
        end_at: undefined,
        sort_by: undefined,
        sort_order: undefined,
        timezone: undefined,
      },
    })
    const filters = {
      page: 2,
      page_size: 10,
      search: 'a',
      start_at: '2026-01-01',
      end_at: '2026-01-02',
      sort_by: 'created_at',
      sort_order: 'desc' as const,
      timezone: 'UTC',
    }
    await listRebateRecords(filters)
    expect(get).toHaveBeenLastCalledWith('/admin/affiliates/rebates', { params: filters })
    await listTransferRecords(filters)
    expect(get).toHaveBeenLastCalledWith('/admin/affiliates/transfers', { params: filters })
    await getUserOverview(5)
    expect(get).toHaveBeenCalledWith('/admin/affiliates/users/5/overview')
    expect(affiliatesAPI.lookupUsers).toBe(lookupUsers)
  })
})

describe('admin subscriptions API', () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue(response)
    post.mockReset().mockResolvedValue(response)
  })

  it('lists subscriptions with pagination, filters and signal', async () => {
    const controller = new AbortController()
    await subscriptionsAPI.list(2, 30, { status: 'active', user_id: 4 }, { signal: controller.signal })
    expect(get).toHaveBeenCalledWith('/admin/subscriptions', {
      params: { page: 2, page_size: 30, status: 'active', user_id: 4 },
      signal: controller.signal,
    })
    await subscriptionsAPI.list()
    expect(get).toHaveBeenLastCalledWith('/admin/subscriptions', {
      params: { page: 1, page_size: 20 },
      signal: undefined,
    })
  })

  it('gets, assigns, extends, revokes, restores and resets subscriptions', async () => {
    await subscriptionsAPI.getById(1)
    expect(get).toHaveBeenCalledWith('/admin/subscriptions/1')
    await subscriptionsAPI.getProgress(1)
    expect(get).toHaveBeenCalledWith('/admin/subscriptions/1/progress')
    await subscriptionsAPI.assign({} as never)
    expect(post).toHaveBeenCalledWith('/admin/subscriptions/assign', {})
    await subscriptionsAPI.bulkAssign({} as never)
    expect(post).toHaveBeenCalledWith('/admin/subscriptions/bulk-assign', {})
    await subscriptionsAPI.extend(1, { days: 5 } as never)
    expect(post).toHaveBeenCalledWith('/admin/subscriptions/1/extend', { days: 5 })
    await subscriptionsAPI.revoke(1)
    expect(post).toHaveBeenCalledWith('/admin/subscriptions/1/revoke')
    await subscriptionsAPI.restore(1)
    expect(post).toHaveBeenCalledWith('/admin/subscriptions/1/restore')
    await resetQuota(1, { daily: true, weekly: false, monthly: true })
    expect(post).toHaveBeenCalledWith('/admin/subscriptions/1/reset-quota', {
      daily: true,
      weekly: false,
      monthly: true,
    })
  })

  it('runs bulk actions with idempotency header and lists by group/user', async () => {
    const request = { subscription_ids: [1, 2], action: 'extend' as const, days: 3 }
    await bulkAction(request, 'key-1')
    expect(post).toHaveBeenCalledWith('/admin/subscriptions/bulk-action', request, {
      headers: { 'Idempotency-Key': 'key-1' },
    })
    await listByGroup(8, 2, 15)
    expect(get).toHaveBeenCalledWith('/admin/groups/8/subscriptions', {
      params: { page: 2, page_size: 15 },
    })
    await listByUser(9)
    expect(get).toHaveBeenLastCalledWith('/admin/users/9/subscriptions', {
      params: { page: 1, page_size: 20 },
    })
  })
})

describe('admin redeem API', () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue(response)
    post.mockReset().mockResolvedValue(response)
    del.mockReset().mockResolvedValue(response)
  })

  it('lists, fetches and generates codes with type-specific fields', async () => {
    const controller = new AbortController()
    await listRedeem(1, 20, { status: 'active' }, { signal: controller.signal })
    expect(get).toHaveBeenCalledWith('/admin/redeem-codes', {
      params: { page: 1, page_size: 20, status: 'active' },
      signal: controller.signal,
    })
    await listRedeem()
    expect(get).toHaveBeenLastCalledWith('/admin/redeem-codes', {
      params: { page: 1, page_size: 20 },
      signal: undefined,
    })
    await getRedeemById(3)
    expect(get).toHaveBeenCalledWith('/admin/redeem-codes/3')

    await generate(2, 'subscription', 10, 4, 30, 7)
    expect(post).toHaveBeenCalledWith('/admin/redeem-codes/generate', {
      count: 2,
      type: 'subscription',
      value: 10,
      group_id: 4,
      validity_days: 30,
      expires_in_days: 7,
    })

    await generate(1, 'group_balance', 5, 6, 0, 0)
    expect(post).toHaveBeenLastCalledWith('/admin/redeem-codes/generate', {
      count: 1,
      type: 'group_balance',
      value: 5,
      group_id: 6,
    })

    await generate(1, 'balance', 5, 6, 3, 2, {
      generate_order: true,
      order_currency: 'USD',
      order_plan_id: 1,
    })
    expect(post).toHaveBeenLastCalledWith('/admin/redeem-codes/generate', {
      count: 1,
      type: 'balance',
      value: 5,
      expires_in_days: 2,
      generate_order: true,
      order_currency: 'USD',
      order_plan_id: 1,
    })
  })

  it('deletes, updates, expires, stats and exports codes', async () => {
    await deleteCode(1)
    expect(del).toHaveBeenCalledWith('/admin/redeem-codes/1')
    await redeemBatchDelete([1, 2])
    expect(post).toHaveBeenCalledWith('/admin/redeem-codes/batch-delete', { ids: [1, 2] })
    await redeemBatchUpdate([1], { expires_at: null } as never)
    expect(post).toHaveBeenCalledWith('/admin/redeem-codes/batch-update', {
      ids: [1],
      fields: { expires_at: null },
    })
    await expire(1)
    expect(post).toHaveBeenCalledWith('/admin/redeem-codes/1/expire')
    await getRedeemStats()
    expect(get).toHaveBeenCalledWith('/admin/redeem-codes/stats')
    get.mockResolvedValueOnce({ data: new Blob(['csv']) })
    const blob = await exportCodes({ status: 'unused' })
    expect(blob).toBeInstanceOf(Blob)
    expect(get).toHaveBeenLastCalledWith('/admin/redeem-codes/export', {
      params: { status: 'unused' },
      responseType: 'blob',
    })
  })
})

describe('admin usage API', () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue(response)
    post.mockReset().mockResolvedValue(response)
  })

  it('lists usage, stats and error/disconnect endpoints', async () => {
    const controller = new AbortController()
    await adminUsageAPI.list({ page: 2 }, { signal: controller.signal })
    expect(get).toHaveBeenCalledWith('/admin/usage', {
      params: { page: 2 },
      signal: controller.signal,
    })
    await listClientDisconnectEvents({ outcome: 'pending' })
    expect(get).toHaveBeenCalledWith('/admin/usage/client-disconnect-events', {
      params: { outcome: 'pending' },
    })
    await adminUsageAPI.getStats({ user_id: 1 })
    expect(get).toHaveBeenCalledWith('/admin/usage/stats', { params: { user_id: 1 } })
    await getAdminUsageById(5)
    expect(get).toHaveBeenCalledWith('/admin/usage/5', { signal: undefined })
  })

  it('searches users and API keys with optional filters', async () => {
    await searchUsers('alice')
    expect(get).toHaveBeenCalledWith('/admin/usage/search-users', { params: { q: 'alice' } })
    await searchApiKeys()
    expect(get).toHaveBeenLastCalledWith('/admin/usage/search-api-keys', { params: {} })
    await searchApiKeys(4, 'prod')
    expect(get).toHaveBeenLastCalledWith('/admin/usage/search-api-keys', {
      params: { user_id: 4, q: 'prod' },
    })
    await searchApiKeys(4)
    expect(get).toHaveBeenLastCalledWith('/admin/usage/search-api-keys', {
      params: { user_id: 4 },
    })
  })

  it('creates, lists and cancels cleanup tasks', async () => {
    await listCleanupTasks({ page: 1 })
    expect(get).toHaveBeenCalledWith('/admin/usage/cleanup-tasks', {
      params: { page: 1 },
      signal: undefined,
    })
    await createCleanupTask({ start_date: '2026-01-01', end_date: '2026-01-02' })
    expect(post).toHaveBeenCalledWith('/admin/usage/cleanup-tasks', {
      start_date: '2026-01-01',
      end_date: '2026-01-02',
    })
    await cancelCleanupTask(8)
    expect(post).toHaveBeenCalledWith('/admin/usage/cleanup-tasks/8/cancel')
  })
})

describe('admin user attributes API', () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue(response)
    post.mockReset().mockResolvedValue(response)
    put.mockReset().mockResolvedValue(response)
    del.mockReset().mockResolvedValue(response)
  })

  it('manages definitions and reordering', async () => {
    await listDefinitions()
    expect(get).toHaveBeenCalledWith('/admin/user-attributes')
    await listEnabledDefinitions()
    expect(get).toHaveBeenLastCalledWith('/admin/user-attributes', { params: { enabled: true } })
    await createDefinition({} as never)
    expect(post).toHaveBeenCalledWith('/admin/user-attributes', {})
    await updateDefinition(2, {} as never)
    expect(put).toHaveBeenCalledWith('/admin/user-attributes/2', {})
    await deleteDefinition(2)
    expect(del).toHaveBeenCalledWith('/admin/user-attributes/2')
    await reorderDefinitions([3, 1, 2])
    expect(put).toHaveBeenCalledWith('/admin/user-attributes/reorder', { ids: [3, 1, 2] })
  })

  it('reads and updates per-user and batch attribute values', async () => {
    await getUserAttributeValues(5)
    expect(get).toHaveBeenCalledWith('/admin/users/5/attributes')
    await updateUserAttributeValues(5, { 1: 'v' } as never)
    expect(put).toHaveBeenCalledWith('/admin/users/5/attributes', { values: { 1: 'v' } })
    await getBatchUserAttributes([5, 6])
    expect(post).toHaveBeenCalledWith('/admin/user-attributes/batch', { user_ids: [5, 6] })
    expect(userAttributesAPI.listDefinitions).toBe(listDefinitions)
  })
})

describe('admin IP access control API', () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue(response)
    post.mockReset().mockResolvedValue(response)
    put.mockReset().mockResolvedValue(response)
  })

  it('reads and updates settings and trusted proxy status', async () => {
    await ipAccessControlAPI.getSettings()
    expect(get).toHaveBeenCalledWith('/admin/ip-access-control/settings')
    await ipAccessControlAPI.getTrustedProxyStatus()
    expect(get).toHaveBeenCalledWith('/admin/ip-access-control/trusted-proxy-status')
    await ipAccessControlAPI.updateSettings({} as never)
    expect(put).toHaveBeenCalledWith('/admin/ip-access-control/settings', {})
  })

  it('lists and creates rules and failure-state actions', async () => {
    await ipAccessControlAPI.listRules({ page: 1 })
    expect(get).toHaveBeenCalledWith('/admin/ip-access-control/rules', { params: { page: 1 } })
    await ipAccessControlAPI.listFailureStates({ query: '1.2.3.4' })
    expect(get).toHaveBeenCalledWith('/admin/ip-access-control/failure-states', {
      params: { query: '1.2.3.4' },
    })
    await ipAccessControlAPI.createRule({ ip_or_cidr: '1.2.3.4', rule_kind: 'manual_block' })
    expect(post).toHaveBeenCalledWith('/admin/ip-access-control/rules', {
      ip_or_cidr: '1.2.3.4',
      rule_kind: 'manual_block',
    })
    await ipAccessControlAPI.releaseRuleAndReset(7)
    expect(post).toHaveBeenCalledWith('/admin/ip-access-control/rules/7/release-reset')
    await ipAccessControlAPI.resetFailureState('1.2.3.4')
    expect(post).toHaveBeenCalledWith('/admin/ip-access-control/failure-state/reset', {
      ip: '1.2.3.4',
    })
    await ipAccessControlAPI.blockFailureState({ ip: '1.2.3.4' })
    expect(post).toHaveBeenCalledWith('/admin/ip-access-control/failure-state/block', {
      ip: '1.2.3.4',
    })
  })
})
