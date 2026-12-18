import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '../client'
import * as plugins from '../admin/plugins'
import * as subscriptions from '../subscriptions'
import * as antigravity from '../admin/antigravity'
import * as gemini from '../admin/gemini'
import * as cnProviders from '../admin/cnProviders'
import * as claudeReset from '../admin/claudeResetCredits'

afterEach(() => vi.restoreAllMocks())

describe('small admin API contracts', () => {
  it('lists, uploads, enables, disables and removes plugins with their declared payloads', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: [] })
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { id: 1 } })
    const remove = vi.spyOn(apiClient, 'delete').mockResolvedValue({ data: undefined })
    const file = new File(['plugin'], 'plugin.zip', { type: 'application/zip' })

    await expect(plugins.list()).resolves.toEqual([])
    await plugins.upload(file)
    await plugins.enable(1, 25, true)
    await plugins.disable(1)
    await plugins.remove(1)

    expect(get).toHaveBeenCalledWith('/admin/plugins')
    const uploadCall = post.mock.calls.find(([url]) => url === '/admin/plugins/upload')!
    expect(uploadCall[1]).toBeInstanceOf(FormData)
    expect((uploadCall[1] as FormData).get('plugin')).toBe(file)
    expect(uploadCall[2]).toEqual({ headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 })
    expect(post).toHaveBeenCalledWith('/admin/plugins/1/enable', { rollout_percent: 25, accept_untested: true })
    expect(post).toHaveBeenCalledWith('/admin/plugins/1/disable')
    expect(remove).toHaveBeenCalledWith('/admin/plugins/1')
  })

  it('loads and saves plugin configuration and opens runtime test/status/UI sessions', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { enabled: true } })
    const put = vi.spyOn(apiClient, 'put').mockResolvedValue({ data: { enabled: false } })
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { healthy: true } })

    await expect(plugins.getConfig(2)).resolves.toEqual({ enabled: true })
    await expect(plugins.saveConfig(2, { enabled: false })).resolves.toEqual({ enabled: false })
    await plugins.test(2)
    await plugins.status(2)
    await plugins.createUISession(2)

    expect(get).toHaveBeenNthCalledWith(1, '/admin/plugins/2/config')
    expect(get).toHaveBeenNthCalledWith(2, '/admin/plugins/2/status')
    expect(put).toHaveBeenCalledWith('/admin/plugins/2/config', { enabled: false })
    expect(post).toHaveBeenCalledWith('/admin/plugins/2/test')
    expect(post).toHaveBeenCalledWith('/admin/plugins/2/ui-session')
  })

  it('uses each user subscription endpoint and interpolates the subscription id', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: [] })
    await subscriptions.getMySubscriptions()
    await subscriptions.getActiveSubscriptions()
    await subscriptions.getSubscriptionsProgress()
    await subscriptions.getSubscriptionSummary()
    await subscriptions.getSubscriptionProgress(42)
    expect(get.mock.calls.map(([url]) => url)).toEqual([
      '/subscriptions', '/subscriptions/active', '/subscriptions/progress', '/subscriptions/summary', '/subscriptions/42/progress',
    ])
  })

  it('preserves Antigravity OAuth payloads and omits an absent proxy on refresh', async () => {
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { access_token: 'access' } })
    const auth = { proxy_id: 3 }
    const exchange = { session_id: 's', state: 'state', code: 'code', proxy_id: 3 }
    const response = { auth_url: 'https://auth.test', session_id: 's', state: 'state' }
    post.mockResolvedValueOnce({ data: response })
    await expect(antigravity.generateAuthUrl(auth)).resolves.toEqual(response)
    await antigravity.exchangeCode(exchange)
    await antigravity.refreshAntigravityToken('refresh')
    await antigravity.refreshAntigravityToken('refresh', 4)
    expect(post).toHaveBeenNthCalledWith(1, '/admin/antigravity/oauth/auth-url', auth)
    expect(post).toHaveBeenNthCalledWith(2, '/admin/antigravity/oauth/exchange-code', exchange)
    expect(post).toHaveBeenNthCalledWith(3, '/admin/antigravity/oauth/refresh-token', { refresh_token: 'refresh' })
    expect(post).toHaveBeenNthCalledWith(4, '/admin/antigravity/oauth/refresh-token', { refresh_token: 'refresh', proxy_id: 4 })
  })

  it('preserves Gemini OAuth request fields and reads capabilities', async () => {
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { access_token: 'access' } })
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { ai_studio_oauth_enabled: true } })
    const auth = { proxy_id: 2, project_id: 'project', oauth_type: 'ai_studio' as const, tier_id: 'tier' }
    const exchange = { session_id: 's', state: 'state', code: 'code', ...auth }
    const response = { auth_url: 'https://gemini.test', session_id: 'gemini-session', state: 'gemini-state' }
    post.mockResolvedValueOnce({ data: response }).mockResolvedValueOnce({ data: { access_token: 'gemini-access' } })
    await expect(gemini.generateAuthUrl(auth)).resolves.toEqual(response)
    await expect(gemini.exchangeCode(exchange)).resolves.toEqual({ access_token: 'gemini-access' })
    await gemini.getCapabilities()
    expect(post).toHaveBeenNthCalledWith(1, '/admin/gemini/oauth/auth-url', auth)
    expect(post).toHaveBeenNthCalledWith(2, '/admin/gemini/oauth/exchange-code', exchange)
    expect(get).toHaveBeenCalledWith('/admin/gemini/oauth/capabilities')
  })

  it('uses account-scoped CN quota and balance endpoints', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({ data: { provider: 'kimi', success: true, fetched_at: 1, persisted: true } }).mockResolvedValueOnce({ data: { provider: 'deepseek', success: true, balance: 2, available: true, fetched_at: 1, persisted: true } })
    await expect(cnProviders.queryQuota(7)).resolves.toEqual({ provider: 'kimi', success: true, fetched_at: 1, persisted: true })
    await expect(cnProviders.queryBalance(7)).resolves.toEqual({ provider: 'deepseek', success: true, balance: 2, available: true, fetched_at: 1, persisted: true })
    expect(get).toHaveBeenNthCalledWith(1, '/admin/cn-providers/accounts/7/quota')
    expect(get).toHaveBeenNthCalledWith(2, '/admin/cn-providers/accounts/7/balance')
  })

  it('sends the operator confirmation key when redeeming a Claude reset credit', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { eligible: true } })
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { outcome: 'reset', replayed: false } })
    await claudeReset.getClaudeResetCredits(9)
    await claudeReset.redeemClaudeResetCredit(9, 'confirmation-1')
    expect(get).toHaveBeenCalledWith('/admin/accounts/9/claude/reset-credits')
    expect(post).toHaveBeenCalledWith('/admin/accounts/9/claude/reset-credits/redeem', undefined, { headers: { 'Idempotency-Key': 'confirmation-1' } })
  })
})
