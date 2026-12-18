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
  applyOAuthCredentials,
  batchClearError,
  batchCreate,
  batchDelete,
  batchRefresh,
  batchUpdateCredentials,
  bulkUpdate,
  checkMixedChannelRisk,
  clearError,
  clearRateLimit,
  create,
  createOpenAICodexPAT,
  createSparkShadow,
  deleteAccount,
  exchangeCode,
  generateAuthUrl,
  getAvailableModels,
  getBatchTodayStats,
  getBatchUsage,
  getById,
  getGrokMediaEligibility,
  getStats,
  getTempUnschedulableStatus,
  getTodayStats,
  getUsage,
  importCodexSession,
  importData,
  list,
  listWithEtag,
  pollOpenAIDeviceCode,
  previewFromCrs,
  recoverState,
  refreshCredentials,
  refreshOpenAIQuota,
  refreshOpenAIToken,
  resetAccountQuota,
  resetOpenAIQuota,
  resetTempUnschedulable,
  revertProxyFallback,
  setPrivacy,
  setSchedulable,
  startOpenAIDeviceCode,
  syncFromCrs,
  syncUpstreamModels,
  syncUpstreamModelsPreview,
  testAccount,
  testUsageAlert,
  testWeComUsageAlert,
  toggleStatus,
  update,
  updateGrokMediaEligibility,
  updateUsageAlert,
  updateWeComUsageAlert,
} from '@/api/admin/accounts'

const response = { data: { ok: true } }

describe('admin accounts API', () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue(response)
    post.mockReset().mockResolvedValue(response)
    put.mockReset().mockResolvedValue(response)
    del.mockReset().mockResolvedValue(response)
  })

  it('lists accounts with defaults, filters and abort signal', async () => {
    const controller = new AbortController()
    await list()
    expect(get).toHaveBeenCalledWith('/admin/accounts', {
      params: { page: 1, page_size: 20 },
      signal: undefined,
    })
    await list(2, 50, { platform: 'openai' }, { signal: controller.signal })
    expect(get).toHaveBeenLastCalledWith('/admin/accounts', {
      params: { page: 2, page_size: 50, platform: 'openai' },
      signal: controller.signal,
    })
  })

  it('handles listWithEtag 304, etag headers and normal responses', async () => {
    const controller = new AbortController()
    get.mockResolvedValueOnce({
      status: 304,
      headers: { etag: '"abc"' },
      data: undefined,
    })
    await expect(listWithEtag(3, 10, { status: 'active' }, { signal: controller.signal, etag: '"old"' }))
      .resolves.toEqual({ notModified: true, etag: '"abc"', data: null })
    expect(get).toHaveBeenCalledWith('/admin/accounts', {
      params: { page: 3, page_size: 10, status: 'active' },
      headers: { 'If-None-Match': '"old"' },
      signal: controller.signal,
      validateStatus: expect.any(Function),
    })
    const validateStatus = get.mock.calls[0][1].validateStatus
    expect(validateStatus(200)).toBe(true)
    expect(validateStatus(304)).toBe(true)
    expect(validateStatus(500)).toBe(false)

    get.mockResolvedValueOnce({ status: 200, headers: { etag: 42 }, data: { items: [] } })
    await expect(listWithEtag()).resolves.toEqual({
      notModified: false,
      etag: null,
      data: { items: [] },
    })
    expect(get).toHaveBeenLastCalledWith('/admin/accounts', {
      params: { page: 1, page_size: 20 },
      headers: {},
      signal: undefined,
      validateStatus: expect.any(Function),
    })

    get.mockResolvedValueOnce({ status: 200, data: { items: [] } })
    await expect(listWithEtag(1, 20)).resolves.toEqual({
      notModified: false,
      etag: null,
      data: { items: [] },
    })
  })

  it('reads, creates, updates and deletes accounts', async () => {
    await getById(5)
    expect(get).toHaveBeenCalledWith('/admin/accounts/5')
    await create({ name: 'a' } as never)
    expect(post).toHaveBeenCalledWith('/admin/accounts', { name: 'a' })
    await update(5, { name: 'b' } as never)
    expect(put).toHaveBeenCalledWith('/admin/accounts/5', { name: 'b' })
    await deleteAccount(5)
    expect(del).toHaveBeenCalledWith('/admin/accounts/5')
    await toggleStatus(5, 'active')
    expect(put).toHaveBeenLastCalledWith('/admin/accounts/5', { status: 'active' })
  })

  it('reads and updates grok media eligibility and mixed channel risk', async () => {
    await getGrokMediaEligibility(5)
    expect(get).toHaveBeenCalledWith('/admin/accounts/5/grok-media-eligibility')
    await updateGrokMediaEligibility(5, 'observe')
    expect(put).toHaveBeenCalledWith('/admin/accounts/5/grok-media-eligibility', { mode: 'observe' })
    await checkMixedChannelRisk({ group_id: 1 } as never)
    expect(post).toHaveBeenCalledWith('/admin/accounts/check-mixed-channel', { group_id: 1 })
  })

  it('tests and refreshes credentials in both response shapes', async () => {
    await testAccount(5)
    expect(post).toHaveBeenCalledWith('/admin/accounts/5/test')
    post.mockResolvedValueOnce({ data: { id: 5, name: 'a' } })
    await expect(refreshCredentials(5)).resolves.toEqual({ account: { id: 5, name: 'a' } })
    post.mockResolvedValueOnce({
      data: { account: { id: 5 }, message: 'ok', warning: 'missing_project_id_temporary' },
    })
    await expect(refreshCredentials(5)).resolves.toEqual({
      account: { id: 5 },
      message: 'ok',
      warning: 'missing_project_id_temporary',
    })
  })

  it('rejects invalid OAuth owner and applies valid credentials', async () => {
    await expect(applyOAuthCredentials(5, {
      expected_owner: 'short',
      type: 'oauth',
      credentials: {},
    })).rejects.toThrow('Account authorization changed or is unavailable')
    expect(post).not.toHaveBeenCalled()

    const owner = 'a'.repeat(64)
    await applyOAuthCredentials(5, { expected_owner: owner, type: 'oauth', credentials: { x: 1 } })
    expect(post).toHaveBeenCalledWith('/admin/accounts/5/apply-oauth-credentials', {
      expected_owner: owner,
      type: 'oauth',
      credentials: { x: 1 },
    })
  })

  it('reads stats, errors, usage, limits and quotas', async () => {
    await getStats(5)
    expect(get).toHaveBeenCalledWith('/admin/accounts/5/stats', { params: { days: 30 } })
    await getStats(5, 7)
    expect(get).toHaveBeenLastCalledWith('/admin/accounts/5/stats', { params: { days: 7 } })
    await clearError(5)
    expect(post).toHaveBeenCalledWith('/admin/accounts/5/clear-error')
    await getUsage(5)
    expect(get).toHaveBeenCalledWith('/admin/accounts/5/usage', { params: undefined })
    await getUsage(5, 'active', true)
    expect(get).toHaveBeenLastCalledWith('/admin/accounts/5/usage', {
      params: { source: 'active', force: 'true' },
    })
    await getBatchUsage([1, 2], true)
    expect(post).toHaveBeenCalledWith('/admin/accounts/usage/batch', {
      account_ids: [1, 2],
      force: true,
    })
    await getBatchUsage([1])
    expect(post).toHaveBeenLastCalledWith('/admin/accounts/usage/batch', {
      account_ids: [1],
      force: false,
    })
    await clearRateLimit(5)
    expect(post).toHaveBeenCalledWith('/admin/accounts/5/clear-rate-limit')
    await recoverState(5)
    expect(post).toHaveBeenCalledWith('/admin/accounts/5/recover-state')
    await resetAccountQuota(5)
    expect(post).toHaveBeenCalledWith('/admin/accounts/5/reset-quota')
    await getTempUnschedulableStatus(5)
    expect(get).toHaveBeenCalledWith('/admin/accounts/5/temp-unschedulable')
    await resetTempUnschedulable(5)
    expect(del).toHaveBeenCalledWith('/admin/accounts/5/temp-unschedulable')
  })

  it('generates OAuth URLs, device codes and exchanges codes', async () => {
    await generateAuthUrl('/admin/oauth/url', { proxy_id: 2 })
    expect(post).toHaveBeenCalledWith('/admin/oauth/url', { proxy_id: 2 })
    await startOpenAIDeviceCode('/admin/device/start')
    expect(post).toHaveBeenLastCalledWith('/admin/device/start', {})
    await pollOpenAIDeviceCode('/admin/device/poll', 's1')
    expect(post).toHaveBeenLastCalledWith('/admin/device/poll', { session_id: 's1' })
    await exchangeCode('/admin/exchange', { session_id: 's1', code: 'c1' })
    expect(post).toHaveBeenLastCalledWith('/admin/exchange', { session_id: 's1', code: 'c1' })
  })

  it('runs batch operations and bulk updates in both payload shapes', async () => {
    await batchCreate([{ name: 'a' } as never])
    expect(post).toHaveBeenCalledWith('/admin/accounts/batch', { accounts: [{ name: 'a' }] })
    await batchUpdateCredentials({ account_ids: [1], field: 'proxy', value: 2 })
    expect(post).toHaveBeenCalledWith('/admin/accounts/batch-update-credentials', {
      account_ids: [1],
      field: 'proxy',
      value: 2,
    })
    await bulkUpdate([1, 2], { priority: 1 })
    expect(post).toHaveBeenCalledWith('/admin/accounts/bulk-update', {
      account_ids: [1, 2],
      priority: 1,
    })
    await bulkUpdate([1])
    expect(post).toHaveBeenLastCalledWith('/admin/accounts/bulk-update', { account_ids: [1] })
    const payload = { account_ids: [3], status: 'active' }
    await bulkUpdate(payload)
    expect(post).toHaveBeenLastCalledWith('/admin/accounts/bulk-update', payload)
    await batchDelete([1, 2])
    expect(post).toHaveBeenCalledWith('/admin/accounts/batch-delete', { account_ids: [1, 2] })
    await batchClearError([1])
    expect(post).toHaveBeenCalledWith('/admin/accounts/batch-clear-error', { account_ids: [1] })
    await batchRefresh([1])
    expect(post).toHaveBeenCalledWith(
      '/admin/accounts/batch-refresh',
      { account_ids: [1] },
      { timeout: 120000 },
    )
  })

  it('reads today stats, models and toggles schedulable/privacy', async () => {
    await getTodayStats(5)
    expect(get).toHaveBeenCalledWith('/admin/accounts/5/today-stats')
    await getBatchTodayStats([1, 2])
    expect(post).toHaveBeenCalledWith('/admin/accounts/today-stats/batch', { account_ids: [1, 2] })
    await setSchedulable(5, false)
    expect(post).toHaveBeenCalledWith('/admin/accounts/5/schedulable', { schedulable: false })
    await getAvailableModels(5)
    expect(get).toHaveBeenCalledWith('/admin/accounts/5/models')
    await syncUpstreamModels(5)
    expect(post).toHaveBeenCalledWith('/admin/accounts/5/models/sync-upstream')
    await syncUpstreamModelsPreview({
      platform: 'openai',
      type: 'oauth',
      api_key: 'k',
    })
    expect(post).toHaveBeenCalledWith('/admin/accounts/models/sync-upstream-preview', {
      platform: 'openai',
      type: 'oauth',
      api_key: 'k',
    })
    await setPrivacy(5)
    expect(post).toHaveBeenCalledWith('/admin/accounts/5/set-privacy')
  })

  it('syncs CRS, imports data and creates Codex PAT and spark shadow', async () => {
    await previewFromCrs({ base_url: 'u', username: 'x', password: 'p' })
    expect(post).toHaveBeenCalledWith('/admin/accounts/sync/crs/preview', {
      base_url: 'u',
      username: 'x',
      password: 'p',
    })
    await syncFromCrs({ base_url: 'u', username: 'x', password: 'p' })
    expect(post).toHaveBeenCalledWith(
      '/admin/accounts/sync/crs',
      { base_url: 'u', username: 'x', password: 'p' },
      { timeout: 180000 },
    )
    await importData({ data: {} as never, skip_default_group_bind: true })
    expect(post).toHaveBeenCalledWith('/admin/accounts/data', {
      data: {},
      skip_default_group_bind: true,
    })
    await importCodexSession({} as never)
    expect(post).toHaveBeenCalledWith('/admin/accounts/import/codex-session', {}, { timeout: 120000 })
    await createOpenAICodexPAT({} as never)
    expect(post).toHaveBeenCalledWith('/admin/openai/create-from-codex-pat', {})
    await createSparkShadow(5, { name: 'shadow' })
    expect(post).toHaveBeenCalledWith('/admin/accounts/5/shadow', { name: 'shadow' })
  })

  it('reverts proxy fallback and manages OpenAI quota/refresh tokens', async () => {
    await revertProxyFallback(5)
    expect(post).toHaveBeenCalledWith('/admin/accounts/5/revert-proxy-fallback')
    await refreshOpenAIToken('rt')
    expect(post).toHaveBeenCalledWith('/admin/openai/refresh-token', { refresh_token: 'rt' })
    await refreshOpenAIToken('rt', 3, '/custom', 'cid')
    expect(post).toHaveBeenLastCalledWith('/custom', {
      refresh_token: 'rt',
      proxy_id: 3,
      client_id: 'cid',
    })
    await refreshOpenAIQuota(5)
    expect(post).toHaveBeenCalledWith('/admin/openai/accounts/5/quota/refresh')
    await resetOpenAIQuota(5)
    expect(post).toHaveBeenCalledWith(
      '/admin/openai/accounts/5/reset-quota',
      undefined,
      { timeout: 90000 },
    )
  })

  it('reads and updates usage alert rules including legacy aliases', async () => {
    await updateUsageAlert(5, { rules: [] })
    expect(put).toHaveBeenCalledWith('/admin/accounts/5/usage-alert', { rules: [] })
    await testUsageAlert(5)
    expect(post).toHaveBeenCalledWith('/admin/accounts/5/usage-alert/test', {})
    await testUsageAlert(5, { rule_id: 'r1' })
    expect(post).toHaveBeenLastCalledWith('/admin/accounts/5/usage-alert/test', { rule_id: 'r1' })
    await updateWeComUsageAlert(5, { rules: [] })
    expect(put).toHaveBeenLastCalledWith('/admin/accounts/5/usage-alert', { rules: [] })
    await testWeComUsageAlert(5)
    expect(post).toHaveBeenLastCalledWith('/admin/accounts/5/usage-alert/test', {})
  })
})
