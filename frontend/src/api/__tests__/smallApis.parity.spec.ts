import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
  patch: vi.fn(),
  supportImageFetch: vi.fn(),
}))

vi.mock('@/api/client', () => ({
  apiClient: {
    get: mocks.get,
    post: mocks.post,
    put: mocks.put,
    delete: mocks.delete,
    patch: mocks.patch,
  },
  buildApiUrl: (path: string) => `/api/v1${path}`,
  buildGatewayUrl: (path: string) => `/gw${path}`,
}))
vi.mock('@/utils/adminSupportContext', () => ({
  supportImageFetch: mocks.supportImageFetch,
}))

import * as totp from '@/api/totp'
import * as templates from '@/api/admin/channelMonitorTemplate'
import * as channelMonitor from '@/api/admin/channelMonitor'
import * as adminChannels from '@/api/admin/channels'
import * as userChannels from '@/api/channels'
import { channelMonitorUserAPI } from '@/api/channelMonitor'
import * as promo from '@/api/admin/promo'
import * as adminAnnouncements from '@/api/admin/announcements'
import * as errorPassthrough from '@/api/admin/errorPassthrough'
import * as adminAccessKeys from '@/api/admin/adminAccessKeys'
import * as scheduledTests from '@/api/admin/scheduledTests'
import * as audit from '@/api/admin/audit'
import { adminComplianceAPI } from '@/api/admin/compliance'
import { apiKeysAPI } from '@/api/admin/apiKeys'
import * as userAnnouncements from '@/api/announcements'
import * as userGroups from '@/api/groups'
import * as system from '@/api/admin/system'
import * as tlsProfiles from '@/api/admin/tlsFingerprintProfile'
import * as grok from '@/api/admin/grok'
import * as outboundIdentity from '@/api/admin/outboundIdentity'
import * as monitorV2 from '@/api/channelMonitorV2'
import * as keys from '@/api/keys'
import { paymentAPI } from '@/api/payment'
import { passkeyAPI } from '@/api/passkey'
import * as proxies from '@/api/admin/proxies'
import * as asyncImage from '@/api/asyncImage'

const response = { data: { ok: true } }

describe('small API endpoint coverage', () => {
  beforeEach(() => {
    mocks.get.mockReset().mockResolvedValue(response)
    mocks.post.mockReset().mockResolvedValue(response)
    mocks.put.mockReset().mockResolvedValue(response)
    mocks.delete.mockReset().mockResolvedValue(response)
    mocks.patch.mockReset().mockResolvedValue(response)
    mocks.supportImageFetch.mockReset()
    localStorage.clear()
    sessionStorage.clear()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('covers TOTP endpoints and default setup request', async () => {
    await totp.getStatus()
    expect(mocks.get).toHaveBeenCalledWith('/user/totp/status')
    await totp.getVerificationMethod()
    expect(mocks.get).toHaveBeenCalledWith('/user/totp/verification-method')
    await totp.sendVerifyCode()
    expect(mocks.post).toHaveBeenCalledWith('/user/totp/send-code')
    await totp.initiateSetup()
    expect(mocks.post).toHaveBeenCalledWith('/user/totp/setup', {})
    await totp.initiateSetup({ password: 'p' })
    expect(mocks.post).toHaveBeenLastCalledWith('/user/totp/setup', { password: 'p' })
    await totp.enable({ code: '123456', setup_token: 's' })
    expect(mocks.post).toHaveBeenCalledWith('/user/totp/enable', { code: '123456', setup_token: 's' })
    await totp.disable({ password: 'p' })
    expect(mocks.post).toHaveBeenCalledWith('/user/totp/disable', { password: 'p' })
    await totp.stepUp('123456')
    expect(mocks.post).toHaveBeenCalledWith('/user/totp/step-up', { code: '123456' })
    expect(totp.totpAPI.stepUp).toBe(totp.stepUp)
  })

  it('covers channel monitor template endpoints', async () => {
    await templates.list()
    expect(mocks.get).toHaveBeenCalledWith('/admin/channel-monitor-templates', { params: {} })
    await templates.get(3)
    expect(mocks.get).toHaveBeenCalledWith('/admin/channel-monitor-templates/3')
    await templates.create({ name: 't', provider: 'openai' })
    expect(mocks.post).toHaveBeenCalledWith('/admin/channel-monitor-templates', { name: 't', provider: 'openai' })
    await templates.update(3, { name: 'u' })
    expect(mocks.put).toHaveBeenCalledWith('/admin/channel-monitor-templates/3', { name: 'u' })
    await templates.del(3)
    expect(mocks.delete).toHaveBeenCalledWith('/admin/channel-monitor-templates/3')
    await templates.apply(3, [1, 2])
    expect(mocks.post).toHaveBeenCalledWith('/admin/channel-monitor-templates/3/apply', { monitor_ids: [1, 2] })
    await templates.listAssociatedMonitors(3)
    expect(mocks.get).toHaveBeenCalledWith('/admin/channel-monitor-templates/3/monitors')
  })

  it('covers admin channel monitor endpoints and duplicate identity fallback', async () => {
    const signal = new AbortController().signal
    await channelMonitor.list({ page: 2 }, { signal })
    expect(mocks.get).toHaveBeenCalledWith('/admin/channel-monitors', { params: { page: 2 }, signal })
    await channelMonitor.list()
    expect(mocks.get).toHaveBeenLastCalledWith('/admin/channel-monitors', { params: {}, signal: undefined })
    await channelMonitor.get(4)
    expect(mocks.get).toHaveBeenCalledWith('/admin/channel-monitors/4')
    await channelMonitor.create({ name: 'm' } as never)
    expect(mocks.post).toHaveBeenCalledWith('/admin/channel-monitors', { name: 'm' })
    await channelMonitor.update(4, { name: 'u' })
    expect(mocks.put).toHaveBeenCalledWith('/admin/channel-monitors/4', { name: 'u' })
    await channelMonitor.del(4)
    expect(mocks.delete).toHaveBeenCalledWith('/admin/channel-monitors/4')
    await channelMonitor.runNow(4)
    expect(mocks.post).toHaveBeenCalledWith('/admin/channel-monitors/4/run', undefined, { timeout: 200000 })
    await channelMonitor.listHistory(4, { limit: 5 })
    expect(mocks.get).toHaveBeenCalledWith('/admin/channel-monitors/4/history', { params: { limit: 5 } })
    await channelMonitor.listHistory(4)
    expect(mocks.get).toHaveBeenLastCalledWith('/admin/channel-monitors/4/history', { params: {} })

    localStorage.setItem('auth_user', JSON.stringify({ id: 7 }))
    sessionStorage.clear()
    await channelMonitor.duplicate(4)
    expect(mocks.post.mock.calls.at(-1)?.[2]?.headers['Idempotency-Key']).toContain('channel-monitor-duplicate-7-4-')
    localStorage.setItem('auth_user', JSON.stringify({ id: 0 }))
    await channelMonitor.duplicate(4)
    expect(mocks.post.mock.calls.at(-1)?.[2]?.headers['Idempotency-Key']).toContain('unknown-admin')
    localStorage.setItem('auth_user', '{bad')
    await channelMonitor.duplicate(4)
    expect(mocks.post.mock.calls.at(-1)?.[2]?.headers['Idempotency-Key']).toContain('unknown-admin')
  })

  it('covers admin and user channel endpoints', async () => {
    const signal = new AbortController().signal
    await adminChannels.list()
    expect(mocks.get).toHaveBeenCalledWith('/admin/channels', {
      params: { page: 1, page_size: 20 },
      signal: undefined,
    })
    await adminChannels.list(2, 10, { search: 'x' }, { signal })
    expect(mocks.get).toHaveBeenLastCalledWith('/admin/channels', {
      params: { page: 2, page_size: 10, search: 'x' },
      signal,
    })
    await adminChannels.getById(2)
    expect(mocks.get).toHaveBeenCalledWith('/admin/channels/2')
    await adminChannels.create({ name: 'c' } as never)
    expect(mocks.post).toHaveBeenCalledWith('/admin/channels', { name: 'c' })
    await adminChannels.update(2, { name: 'u' } as never)
    expect(mocks.put).toHaveBeenCalledWith('/admin/channels/2', { name: 'u' })
    await adminChannels.remove(2)
    expect(mocks.delete).toHaveBeenCalledWith('/admin/channels/2')
    await adminChannels.getModelDefaultPricing('openai', 'gpt')
    expect(mocks.get).toHaveBeenCalledWith('/admin/channels/model-pricing', {
      params: { platform: 'openai', model: 'gpt' },
    })
    await adminChannels.syncPricingModels('openai')
    expect(mocks.post).toHaveBeenCalledWith('/admin/channels/pricing/sync-models', { platform: 'openai' })

    await userChannels.getAvailable({ signal })
    expect(mocks.get).toHaveBeenCalledWith('/channels/available', { signal })
    await userChannels.getCatalog()
    expect(mocks.get).toHaveBeenCalledWith('/channels/available', { params: { view: 'catalog' }, signal: undefined })
    await userChannels.getCatalogDetail({ category: 'c', platform: 'openai', name: 'm' }, { signal })
    expect(mocks.get).toHaveBeenCalledWith('/channels/available', {
      params: { view: 'catalog', category: 'c', platform: 'openai', model: 'm' },
      signal,
    })
    await userChannels.getKeyQuotes({ signal })
    expect(mocks.get).toHaveBeenCalledWith('/channels/available', {
      params: { view: 'key_quotes' },
      signal,
    })
    await channelMonitorUserAPI.list({ signal })
    expect(mocks.get).toHaveBeenCalledWith('/channel-monitors', { signal })
    await channelMonitorUserAPI.status(5)
    expect(mocks.get).toHaveBeenCalledWith('/channel-monitors/5/status')
  })

  it('covers promo, announcements, passthrough, compliance and access key endpoints', async () => {
    await promo.list(2, 10, { status: 'active' })
    expect(mocks.get).toHaveBeenCalledWith('/admin/promo-codes', {
      params: { page: 2, page_size: 10, status: 'active' },
      signal: undefined,
    })
    await promo.list()
    expect(mocks.get).toHaveBeenLastCalledWith('/admin/promo-codes', {
      params: { page: 1, page_size: 20 },
      signal: undefined,
    })
    await promo.getById(1)
    expect(mocks.get).toHaveBeenCalledWith('/admin/promo-codes/1')
    await promo.create({} as never)
    expect(mocks.post).toHaveBeenCalledWith('/admin/promo-codes', {})
    await promo.update(1, {} as never)
    expect(mocks.put).toHaveBeenCalledWith('/admin/promo-codes/1', {})
    await promo.deleteCode(1)
    expect(mocks.delete).toHaveBeenCalledWith('/admin/promo-codes/1')
    await promo.getUsages(1)
    expect(mocks.get).toHaveBeenCalledWith('/admin/promo-codes/1/usages', {
      params: { page: 1, page_size: 20 },
    })

    await adminAnnouncements.list()
    expect(mocks.get).toHaveBeenCalledWith('/admin/announcements', {
      params: { page: 1, page_size: 20 },
      signal: undefined,
    })
    await adminAnnouncements.getById(2)
    expect(mocks.get).toHaveBeenCalledWith('/admin/announcements/2')
    await adminAnnouncements.create({} as never)
    expect(mocks.post).toHaveBeenCalledWith('/admin/announcements', {})
    await adminAnnouncements.update(2, {} as never)
    expect(mocks.put).toHaveBeenCalledWith('/admin/announcements/2', {})
    await adminAnnouncements.deleteAnnouncement(2)
    expect(mocks.delete).toHaveBeenCalledWith('/admin/announcements/2')
    await adminAnnouncements.getReadStatus(2, 3, 15, { search: 'a' }, { signal: undefined })
    expect(mocks.get).toHaveBeenCalledWith('/admin/announcements/2/read-status', {
      params: { page: 3, page_size: 15, search: 'a' },
      signal: undefined,
    })
    await adminAnnouncements.getReadStatus(2)
    expect(mocks.get).toHaveBeenLastCalledWith('/admin/announcements/2/read-status', {
      params: { page: 1, page_size: 20 },
      signal: undefined,
    })

    await errorPassthrough.list()
    expect(mocks.get).toHaveBeenCalledWith('/admin/error-passthrough-rules')
    await errorPassthrough.getById(3)
    expect(mocks.get).toHaveBeenCalledWith('/admin/error-passthrough-rules/3')
    await errorPassthrough.create({ name: 'r' })
    expect(mocks.post).toHaveBeenCalledWith('/admin/error-passthrough-rules', { name: 'r' })
    await errorPassthrough.update(3, { name: 'u' })
    expect(mocks.put).toHaveBeenCalledWith('/admin/error-passthrough-rules/3', { name: 'u' })
    await errorPassthrough.deleteRule(3)
    expect(mocks.delete).toHaveBeenCalledWith('/admin/error-passthrough-rules/3')
    await errorPassthrough.toggleEnabled(3, false)
    expect(mocks.put).toHaveBeenLastCalledWith('/admin/error-passthrough-rules/3', { enabled: false })

    await adminAccessKeys.list()
    expect(mocks.get).toHaveBeenCalledWith('/admin/settings/admin-api-keys')
    await adminAccessKeys.create({} as never)
    expect(mocks.post).toHaveBeenCalledWith('/admin/settings/admin-api-keys', {})
    await adminAccessKeys.update('a/b', {} as never)
    expect(mocks.put).toHaveBeenCalledWith('/admin/settings/admin-api-keys/a%2Fb', {})
    await adminAccessKeys.rotate('a/b')
    expect(mocks.post).toHaveBeenCalledWith('/admin/settings/admin-api-keys/a%2Fb/rotate')
    await adminAccessKeys.revoke('a/b')
    expect(mocks.delete).toHaveBeenCalledWith('/admin/settings/admin-api-keys/a%2Fb')
    await adminAccessKeys.deleteRecord('a/b')
    expect(mocks.delete).toHaveBeenCalledWith('/admin/settings/admin-api-keys/a%2Fb/record')

    await adminComplianceAPI.getStatus()
    expect(mocks.get).toHaveBeenCalledWith('/admin/compliance')
    await adminComplianceAPI.accept({ phrase: 'ok', language: 'en' })
    expect(mocks.post).toHaveBeenCalledWith('/admin/compliance/accept', { phrase: 'ok', language: 'en' })
    await apiKeysAPI.updateApiKeyGroup(4, null)
    expect(mocks.put).toHaveBeenCalledWith('/admin/api-keys/4', { group_id: 0 })
    await apiKeysAPI.updateApiKeyGroup(4, 9)
    expect(mocks.put).toHaveBeenLastCalledWith('/admin/api-keys/4', { group_id: 9 })
  })

  it('covers scheduled tests, audit, user announcements and groups', async () => {
    mocks.get.mockResolvedValueOnce({ data: null })
    await expect(scheduledTests.listByAccount(5)).resolves.toEqual([])
    expect(mocks.get).toHaveBeenCalledWith('/admin/accounts/5/scheduled-test-plans')
    await scheduledTests.create({} as never)
    expect(mocks.post).toHaveBeenCalledWith('/admin/scheduled-test-plans', {})
    await scheduledTests.update(2, {} as never)
    expect(mocks.put).toHaveBeenCalledWith('/admin/scheduled-test-plans/2', {})
    await scheduledTests.deletePlan(2)
    expect(mocks.delete).toHaveBeenCalledWith('/admin/scheduled-test-plans/2')
    mocks.get.mockResolvedValueOnce({ data: undefined })
    await expect(scheduledTests.listResults(2)).resolves.toEqual([])
    expect(mocks.get).toHaveBeenCalledWith('/admin/scheduled-test-plans/2/results', { params: undefined })
    await scheduledTests.listResults(2, 5)
    expect(mocks.get).toHaveBeenLastCalledWith('/admin/scheduled-test-plans/2/results', { params: { limit: 5 } })

    await audit.list({ page: 1 })
    expect(mocks.get).toHaveBeenCalledWith('/admin/audit-logs', { params: { page: 1 } })
    await audit.get(7)
    expect(mocks.get).toHaveBeenCalledWith('/admin/audit-logs/7')
    await audit.clear('123456')
    expect(mocks.post).toHaveBeenCalledWith('/admin/audit-logs/clear', { totp_code: '123456' })

    await userAnnouncements.list()
    expect(mocks.get).toHaveBeenCalledWith('/announcements', { params: {} })
    await userAnnouncements.list(true)
    expect(mocks.get).toHaveBeenLastCalledWith('/announcements', { params: { unread_only: 1 } })
    await userAnnouncements.markRead(3)
    expect(mocks.post).toHaveBeenCalledWith('/announcements/3/read')

    await userGroups.getAvailable()
    expect(mocks.get).toHaveBeenCalledWith('/groups/available')
    mocks.get.mockResolvedValueOnce({ data: null })
    await expect(userGroups.getUserGroupRates()).resolves.toEqual({})
    await userGroups.getUserGroupRates()
    expect(mocks.get).toHaveBeenLastCalledWith('/groups/rates')
  })

  it('covers system, TLS profiles, grok and outbound identity endpoints', async () => {
    await system.getVersion()
    expect(mocks.get).toHaveBeenCalledWith('/admin/system/version')
    await system.checkUpdates()
    expect(mocks.get).toHaveBeenLastCalledWith('/admin/system/check-updates', { params: undefined })
    await system.checkUpdates(true)
    expect(mocks.get).toHaveBeenLastCalledWith('/admin/system/check-updates', { params: { force: 'true' } })
    await system.performUpdate()
    expect(mocks.post).toHaveBeenCalledWith('/admin/system/update', undefined, { timeout: 900000 })
    await system.rollback()
    expect(mocks.post).toHaveBeenLastCalledWith('/admin/system/rollback', undefined, { timeout: 900000 })
    await system.rollback('1.2.3')
    expect(mocks.post).toHaveBeenLastCalledWith('/admin/system/rollback', { version: '1.2.3' }, { timeout: 900000 })
    await system.restartService()
    expect(mocks.post).toHaveBeenLastCalledWith('/admin/system/restart')

    await tlsProfiles.list()
    expect(mocks.get).toHaveBeenCalledWith('/admin/tls-fingerprint-profiles')
    await tlsProfiles.getById(3)
    expect(mocks.get).toHaveBeenCalledWith('/admin/tls-fingerprint-profiles/3')
    await tlsProfiles.create({ name: 'p' } as never)
    expect(mocks.post).toHaveBeenCalledWith('/admin/tls-fingerprint-profiles', { name: 'p' })
    await tlsProfiles.update(3, { name: 'u' } as never)
    expect(mocks.put).toHaveBeenCalledWith('/admin/tls-fingerprint-profiles/3', { name: 'u' })
    await tlsProfiles.deleteProfile(3)
    expect(mocks.delete).toHaveBeenCalledWith('/admin/tls-fingerprint-profiles/3')

    await grok.getCapabilities()
    expect(mocks.get).toHaveBeenCalledWith('/admin/grok/oauth/capabilities')
    await grok.queryQuota(5)
    expect(mocks.get).toHaveBeenCalledWith('/admin/grok/accounts/5/quota')
    await grok.resetQuota(5)
    expect(mocks.post).toHaveBeenCalledWith('/admin/grok/accounts/5/reset-quota')
    await grok.refreshGrokToken('rt')
    expect(mocks.post).toHaveBeenCalledWith('/admin/grok/oauth/refresh-token', { refresh_token: 'rt' })
    await grok.refreshGrokToken('rt', 9)
    expect(mocks.post).toHaveBeenLastCalledWith('/admin/grok/oauth/refresh-token', {
      refresh_token: 'rt',
      proxy_id: 9,
    })
    await grok.validateSSOToken('sso')
    expect(mocks.post).toHaveBeenCalledWith('/admin/grok/oauth/sso-token', { sso_token: 'sso' }, { timeout: 120000 })
    await grok.validateSSOToken('sso', 3)
    expect(mocks.post).toHaveBeenLastCalledWith(
      '/admin/grok/oauth/sso-token',
      { sso_token: 'sso', proxy_id: 3 },
      { timeout: 120000 },
    )
    await grok.authorizePassword('user@example.com----pa-ss')
    expect(mocks.post).toHaveBeenCalledWith('/admin/grok/oauth/password', {
      email: 'user@example.com',
      password: 'pa-ss',
    }, { timeout: 120000 })
    await grok.authorizePassword('no-separator', 4)
    expect(mocks.post).toHaveBeenLastCalledWith('/admin/grok/oauth/password', {
      email: 'no-separator',
      password: '',
      proxy_id: 4,
    }, { timeout: 120000 })
    await grok.createFromSSO({ sso_tokens: ['a', 'b', 'c', 'd'] })
    expect(mocks.post).toHaveBeenCalledWith(
      '/admin/grok/sso-to-oauth',
      { sso_tokens: ['a', 'b', 'c', 'd'] },
      { timeout: 270000 },
    )
    expect(grok.getGrokSSOImportTimeout(0)).toBe(180000)

    await outboundIdentity.getOutboundIdentity()
    expect(mocks.get).toHaveBeenCalledWith('/admin/settings/outbound-identity')
    await outboundIdentity.updateOutboundIdentity({ profiles: {}, defaults: {} })
    expect(mocks.put).toHaveBeenCalledWith('/admin/settings/outbound-identity', { profiles: {}, defaults: {} })
    await outboundIdentity.previewOutboundIdentity('openai', 'oauth', { preset: 'codex' }, 'ua')
    expect(mocks.post).toHaveBeenCalledWith('/admin/settings/outbound-identity/preview', {
      platform: 'openai',
      type: 'oauth',
      selection: { preset: 'codex' },
      user_agent: 'ua',
    })
    expect(outboundIdentity.hasIdentityTimezone('deepseek')).toBe(true)
    expect(outboundIdentity.hasIdentityTimezone('codex')).toBe(false)
  })

  it('covers channel monitor v2 filters, serializer and catalog branches', async () => {
    expect(monitorV2.repeatedArrayParamsSerializer({
      a: ['1', '2'],
      b: '',
      c: null,
      d: 'x',
      e: [null, ''],
      f: [undefined, 'y'],
    })).toBe('a=1&a=2&d=x&f=y')

    const signal = new AbortController().signal
    const filter = {
      range: '24h' as const,
      platforms: ['openai', 'anthropic'],
      groupIds: [1, 2],
      models: ['m'],
    }
    await monitorV2.getDimensions(filter, true, signal)
    expect(mocks.get).toHaveBeenCalledWith('/admin/channel-monitor-v2/dimensions', expect.objectContaining({
      params: { range: '24h', platform: ['openai', 'anthropic'], group_id: [1, 2], model: ['m'] },
      signal,
      paramsSerializer: { serialize: monitorV2.repeatedArrayParamsSerializer },
    }))
    await monitorV2.getSnapshot({ range: '24h', platforms: [], groupIds: [], models: [] })
    expect(mocks.get).toHaveBeenLastCalledWith('/channel-monitor-v2/snapshot', expect.objectContaining({
      params: { range: '24h', platform: undefined, group_id: undefined, model: undefined },
      signal: undefined,
    }))
    await monitorV2.getMatrix(filter, 'platform' as never, false, signal)
    expect(mocks.get).toHaveBeenLastCalledWith('/channel-monitor-v2/matrix', expect.objectContaining({
      params: expect.objectContaining({ group_by: 'platform' }),
    }))
    await monitorV2.getModels(filter)
    expect(mocks.get).toHaveBeenLastCalledWith('/channel-monitor-v2/models', expect.any(Object))
    await monitorV2.getErrors(filter)
    expect(mocks.get).toHaveBeenLastCalledWith('/channel-monitor-v2/errors', expect.any(Object))
    await monitorV2.getUsers(filter)
    expect(mocks.get).toHaveBeenLastCalledWith('/channel-monitor-v2/users', expect.any(Object))
    await monitorV2.getConfig()
    expect(mocks.get).toHaveBeenCalledWith('/admin/channel-monitor-v2/config')
    await monitorV2.updateConfig({} as never)
    expect(mocks.put).toHaveBeenCalledWith('/admin/channel-monitor-v2/config', {})
    await monitorV2.getModelCatalog('openai')
    expect(mocks.get).toHaveBeenCalledWith('/admin/channel-monitor-v2/model-catalog', expect.objectContaining({
      params: { range: '30d', platform: ['openai'], group_id: undefined },
      signal: undefined,
    }))
    await monitorV2.getModelCatalog('openai', [1, 2], signal)
    expect(mocks.get).toHaveBeenLastCalledWith('/admin/channel-monitor-v2/model-catalog', expect.objectContaining({
      params: { range: '30d', platform: ['openai'], group_id: [1, 2] },
      signal,
    }))
  })

  it('covers keys, payment and proxy endpoint coverage', async () => {
    const signal = new AbortController().signal
    await keys.list()
    expect(mocks.get).toHaveBeenCalledWith('/keys', {
      params: { page: 1, page_size: 10 },
      signal: undefined,
    })
    await keys.list(2, 5, { search: 'a' }, { signal })
    expect(mocks.get).toHaveBeenLastCalledWith('/keys', {
      params: { page: 2, page_size: 5, search: 'a' },
      signal,
    })
    await keys.getById(3)
    expect(mocks.get).toHaveBeenCalledWith('/keys/3')
    await keys.create('name')
    expect(mocks.post).toHaveBeenCalledWith('/keys', { name: 'name' })
    await keys.create('name', 4, 'custom', ['1.1.1.1'], ['2.2.2.2'], 10, 5, {
      rate_limit_5h: 1,
      rate_limit_1d: 2,
      rate_limit_7d: 3,
    }, { conversion_enabled: true, default_client: 'cc', default_endpoint: 'e' }, {
      group_binding_mode: 'single',
    } as never)
    expect(mocks.post).toHaveBeenLastCalledWith('/keys', {
      name: 'name',
      conversion_enabled: true,
      default_client: 'cc',
      default_endpoint: 'e',
      group_binding_mode: 'single',
      group_id: 4,
      custom_key: 'custom',
      ip_whitelist: ['1.1.1.1'],
      ip_blacklist: ['2.2.2.2'],
      quota: 10,
      expires_in_days: 5,
      rate_limit_5h: 1,
      rate_limit_1d: 2,
      rate_limit_7d: 3,
    })
    await keys.create('name', null, '', [], [], 0, 0, { rate_limit_5h: 0 })
    expect(mocks.post).toHaveBeenLastCalledWith('/keys', { name: 'name', group_id: null })
    await keys.update(3, { name: 'u' })
    expect(mocks.put).toHaveBeenCalledWith('/keys/3', { name: 'u' })
    await keys.deleteKey(3)
    expect(mocks.delete).toHaveBeenCalledWith('/keys/3')
    await keys.toggleStatus(3, 'inactive')
    expect(mocks.put).toHaveBeenLastCalledWith('/keys/3', { status: 'inactive' })

    mocks.put.mockReset()
      .mockResolvedValueOnce({ data: { ok: 1 } })
      .mockRejectedValueOnce(new Error('fail'))
      .mockResolvedValue({ data: { ok: 2 } })
    const bulk = await keys.bulkUpdate([1, 1, 2, 3, 4, 5, 6], { name: 'u' })
    expect(bulk.succeededIds).toEqual([1, 3, 4, 5, 6])
    expect(bulk.failures).toHaveLength(1)
    expect(bulk.failures[0].id).toBe(2)

    await paymentAPI.getConfig()
    expect(mocks.get).toHaveBeenCalledWith('/payment/config')
    await paymentAPI.getPlans()
    expect(mocks.get).toHaveBeenCalledWith('/payment/plans')
    await paymentAPI.getCheckoutInfo()
    expect(mocks.get).toHaveBeenCalledWith('/payment/checkout-info')
    await paymentAPI.getLimits()
    expect(mocks.get).toHaveBeenCalledWith('/payment/limits')
    await paymentAPI.createOrder({} as never)
    expect(mocks.post).toHaveBeenCalledWith('/payment/orders', {})
    await paymentAPI.getMyOrders({ page: 2 })
    expect(mocks.get).toHaveBeenCalledWith('/payment/orders/my', { params: { page: 2 } })
    await paymentAPI.getMyOrders()
    expect(mocks.get).toHaveBeenLastCalledWith('/payment/orders/my', { params: undefined })
    await paymentAPI.getOrder(4)
    expect(mocks.get).toHaveBeenCalledWith('/payment/orders/4')
    await paymentAPI.cancelOrder(4)
    expect(mocks.post).toHaveBeenCalledWith('/payment/orders/4/cancel')
    await paymentAPI.verifyOrder('trade')
    expect(mocks.post).toHaveBeenCalledWith('/payment/orders/verify', { out_trade_no: 'trade' })
    await paymentAPI.requestRefund(4, { reason: 'r' })
    expect(mocks.post).toHaveBeenCalledWith('/payment/orders/4/refund-request', { reason: 'r' })
    await paymentAPI.getRefundEligibleProviders()
    expect(mocks.get).toHaveBeenCalledWith('/payment/orders/refund-eligible-providers')

    await proxies.getById(3)
    expect(mocks.get).toHaveBeenCalledWith('/admin/proxies/3')
    await proxies.toggleStatus(3, 'inactive')
    expect(mocks.put).toHaveBeenLastCalledWith('/admin/proxies/3', { status: 'inactive' })
    await proxies.getStats(3)
    expect(mocks.get).toHaveBeenCalledWith('/admin/proxies/3/stats')
    await proxies.getProxyAccounts(3)
    expect(mocks.get).toHaveBeenCalledWith('/admin/proxies/3/accounts')
    await proxies.batchCreate([{ protocol: 'http', host: 'h', port: 80 }])
    expect(mocks.post).toHaveBeenCalledWith('/admin/proxies/batch', {
      proxies: [{ protocol: 'http', host: 'h', port: 80 }],
    })
    await proxies.batchDelete([1, 2])
    expect(mocks.post).toHaveBeenCalledWith('/admin/proxies/batch-delete', { ids: [1, 2] })
    await proxies.exportData({ ids: [1, 2] })
    expect(mocks.get).toHaveBeenCalledWith('/admin/proxies/data', { params: { ids: '1,2' } })
    await proxies.exportData({
      filters: {
        protocol: 'http',
        status: 'active',
        search: 's',
        sort_by: 'name',
        sort_order: 'desc',
      },
    })
    expect(mocks.get).toHaveBeenLastCalledWith('/admin/proxies/data', {
      params: { protocol: 'http', status: 'active', search: 's', sort_by: 'name', sort_order: 'desc' },
    })
    await proxies.exportData()
    expect(mocks.get).toHaveBeenLastCalledWith('/admin/proxies/data', { params: {} })
    await proxies.importData({ data: {} as never })
    expect(mocks.post).toHaveBeenCalledWith('/admin/proxies/data', { data: {} })
  })

  it('covers passkey list, rename and removal endpoints', async () => {
    await passkeyAPI.list()
    expect(mocks.get).toHaveBeenCalledWith('/user/passkeys')
    await passkeyAPI.rename(3, 'new name')
    expect(mocks.patch).toHaveBeenCalledWith('/user/passkeys/3', { name: 'new name' })
    await passkeyAPI.remove(3, 'password')
    expect(mocks.delete).toHaveBeenCalledWith('/user/passkeys/3', { data: { password: 'password' } })
    expect(typeof passkeyAPI.isSupported()).toBe('boolean')
  })
})

describe('async image API coverage', () => {
  const jsonResponse = (body: unknown, overrides: Record<string, unknown> = {}) => ({
    ok: true,
    status: 200,
    statusText: 'OK',
    json: vi.fn().mockResolvedValue(body),
    headers: { get: vi.fn().mockReturnValue('application/zip') },
    blob: vi.fn().mockResolvedValue(new Blob(['PK\u0003\u0004data'], { type: 'application/zip' })),
    ...overrides,
  })

  beforeEach(() => {
    mocks.supportImageFetch.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('covers preferred model, model listing, generation, edit, list and get requests', async () => {
    expect(asyncImage.preferredAsyncImageModel(['a', 'gpt-image-2'])).toBe('gpt-image-2')
    expect(asyncImage.preferredAsyncImageModel(['a'])).toBe('a')
    expect(asyncImage.preferredAsyncImageModel([])).toBe('')

    mocks.supportImageFetch.mockResolvedValueOnce(jsonResponse({
      data: ['m1', { id: 'm2' }, { id: 'm2' }, { id: 3 }, { id: '  ' }, 'm1', ''],
    }))
    await expect(asyncImage.listAsyncImageModels('key')).resolves.toEqual(['m1', 'm2'])
    expect(mocks.supportImageFetch).toHaveBeenCalledWith(
      '/v1/models',
      'key',
      { headers: { Authorization: 'Bearer key' } },
      expect.any(Function),
      expect.any(Function),
    )
    mocks.supportImageFetch.mockResolvedValueOnce(jsonResponse({}))
    await expect(asyncImage.listAsyncImageModels('key')).resolves.toEqual([])

    mocks.supportImageFetch.mockResolvedValueOnce(jsonResponse({ error: { message: 'bad request', code: 'E_BAD' } }, { ok: false, status: 400 }))
    await expect(asyncImage.listAsyncImageModels('key')).rejects.toMatchObject({
      message: 'bad request',
      status: 400,
      code: 'E_BAD',
    })

    mocks.supportImageFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: '',
      json: vi.fn().mockRejectedValue(new Error('not json')),
    })
    await expect(asyncImage.submitAsyncImageGeneration('key', { model: 'm', prompt: 'p' })).rejects.toMatchObject({
      message: 'HTTP 500',
      status: 500,
    })
    mocks.supportImageFetch.mockResolvedValueOnce({
      ok: false,
      status: 502,
      statusText: 'Bad Gateway',
      json: vi.fn().mockResolvedValue({ message: 'plain message' }),
    })
    await expect(asyncImage.submitAsyncImageGeneration('key', { model: 'm', prompt: 'p' })).rejects.toMatchObject({
      message: 'plain message',
      status: 502,
    })
    mocks.supportImageFetch.mockResolvedValueOnce(jsonResponse({ task_id: 't1' }))
    await expect(asyncImage.submitAsyncImageGeneration('key', { model: 'm', prompt: 'p' })).resolves.toEqual({ task_id: 't1' })
    expect(mocks.supportImageFetch).toHaveBeenLastCalledWith(
      '/v1/images/generations/async',
      'key',
      expect.objectContaining({
        method: 'POST',
        headers: { Authorization: 'Bearer key', 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'm', prompt: 'p' }),
      }),
      expect.any(Function),
      expect.any(Function),
    )

    mocks.supportImageFetch.mockResolvedValueOnce(jsonResponse({ task_id: 'edit-full' }, { ok: false, status: 409 }))
    await expect(asyncImage.submitAsyncImageEdit('key', {
      model: 'm',
      prompt: 'p',
      size: '1024x1024',
      n: 2,
      quality: 'high',
      background: 'transparent',
      images: [new File(['x'], 'a.png', { type: 'image/png' })],
      mask: new File(['y'], 'mask.png', { type: 'image/png' }),
    })).rejects.toMatchObject({ status: 409 })
    const editInit = mocks.supportImageFetch.mock.calls.at(-1)?.[2] as RequestInit
    expect((editInit.body as FormData).get('model')).toBe('m')
    expect((editInit.body as FormData).get('size')).toBe('1024x1024')
    expect((editInit.body as FormData).get('n')).toBe('2')
    expect((editInit.body as FormData).get('quality')).toBe('high')
    expect((editInit.body as FormData).get('background')).toBe('transparent')
    expect((editInit.body as FormData).getAll('image[]')).toHaveLength(1)
    expect((editInit.body as FormData).get('mask')).toBeTruthy()

    mocks.supportImageFetch.mockResolvedValueOnce(jsonResponse({ task_id: 'edit-min' }))
    await asyncImage.submitAsyncImageEdit('key', {
      model: 'm',
      prompt: 'p',
      images: [new File(['x'], 'a.png', { type: 'image/png' })],
    })
    const minInit = mocks.supportImageFetch.mock.calls.at(-1)?.[2] as RequestInit
    expect((minInit.body as FormData).get('size')).toBeNull()
    expect((minInit.body as FormData).get('mask')).toBeNull()

    mocks.supportImageFetch.mockResolvedValueOnce(jsonResponse({ data: [], has_more: false }))
    await asyncImage.listAsyncImageTasks('key')
    expect(mocks.supportImageFetch).toHaveBeenLastCalledWith(
      '/v1/images/tasks?limit=20&offset=0',
      'key',
      { headers: { Authorization: 'Bearer key' } },
      expect.any(Function),
      expect.any(Function),
    )
    mocks.supportImageFetch.mockResolvedValueOnce(jsonResponse({ data: [], has_more: false }))
    await asyncImage.listAsyncImageTasks('key', { status: 'failed', limit: 5, offset: 10 })
    expect(mocks.supportImageFetch).toHaveBeenLastCalledWith(
      '/v1/images/tasks?limit=5&offset=10&status=failed',
      'key',
      expect.any(Object),
      expect.any(Function),
      expect.any(Function),
    )
    mocks.supportImageFetch.mockResolvedValueOnce(jsonResponse({ task_id: 'a/b' }))
    await asyncImage.getAsyncImageTask('key', 'a/b')
    expect(mocks.supportImageFetch).toHaveBeenLastCalledWith(
      '/v1/images/tasks/a%2Fb',
      'key',
      expect.any(Object),
      expect.any(Function),
      expect.any(Function),
    )
  })

  it('covers zip validation, download and blob saving', async () => {
    await expect(asyncImage.assertAsyncImageZipResponse('text/html', new Blob(['PK']))).rejects.toBeInstanceOf(
      asyncImage.AsyncImageDownloadValidationError,
    )
    await expect(asyncImage.assertAsyncImageZipResponse('application/zip; charset=x', new Blob(['ab']))).rejects.toBeInstanceOf(
      asyncImage.AsyncImageDownloadValidationError,
    )
    const validZip = new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2])], { type: 'application/zip' })
    await expect(asyncImage.assertAsyncImageZipResponse('application/x-zip-compressed', validZip))
      .resolves.toBeInstanceOf(Blob)
    await expect(asyncImage.assertAsyncImageZipResponse('application/octet-stream', validZip))
      .resolves.toBeInstanceOf(Blob)

    const errorJson = vi.fn().mockResolvedValue({ error: { type: 'not_found' } })
    mocks.supportImageFetch.mockResolvedValueOnce({ ...jsonResponse(null, { ok: false, status: 404 }), json: errorJson })
    await expect(asyncImage.downloadAsyncImageZip('key', 'task')).rejects.toMatchObject({ status: 404 })
    expect(errorJson).toHaveBeenCalled()

    mocks.supportImageFetch.mockResolvedValueOnce(jsonResponse(null))
    const blob = await asyncImage.downloadAsyncImageZip('key', 'task')
    expect(blob.type).toBe('application/zip')

    mocks.supportImageFetch.mockResolvedValueOnce(jsonResponse({ task_id: 't' }))
    await asyncImage.deleteAsyncImageTask('key', 't')
    expect(mocks.supportImageFetch).toHaveBeenLastCalledWith(
      '/v1/images/tasks/t',
      'key',
      { method: 'DELETE', headers: { Authorization: 'Bearer key' } },
      expect.any(Function),
      expect.any(Function),
    )

    const createObjectURL = vi.fn().mockReturnValue('blob:url')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    vi.useFakeTimers()
    asyncImage.saveAsyncImageBlob(new Blob(['x']), 'file.zip')
    expect(click).toHaveBeenCalled()
    expect(document.querySelector('a[download="file.zip"]')).toBeNull()
    vi.advanceTimersByTime(1000)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:url')
  })
})
