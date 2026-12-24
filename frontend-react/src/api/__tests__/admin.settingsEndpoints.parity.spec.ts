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

import * as settingsApi from '@/api/admin/settings'

const response = { data: { ok: true } }

describe('admin settings API endpoints', () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue(response)
    post.mockReset().mockResolvedValue(response)
    put.mockReset().mockResolvedValue(response)
    del.mockReset().mockResolvedValue(response)
    patch.mockReset().mockResolvedValue(response)
  })

  it('reads and patches codex error messages', async () => {
    const snapshot = {
      revision: 'r1',
      custom_enabled: false,
      items: [{
        key: 'rate_limit_exceeded', group: 'service', public_code: 'rate_limit_exceeded',
        default_message: 'Rate limited', custom_message: null, effective_message: 'Rate limited',
        auto_switch_allowed: true, auto_switch: false,
      }],
    }
    get.mockResolvedValueOnce({ data: snapshot })
    await expect(settingsApi.getCodexErrorMessages()).resolves.toEqual(snapshot)
    expect(get).toHaveBeenCalledWith('/admin/settings/codex-error-messages')
    const payload = { revision: 'r1', changes: { rate_limit_exceeded: null }, auto_switch: { rate_limit_exceeded: true } }
    await settingsApi.patchCodexErrorMessages(payload)
    expect(patch).toHaveBeenCalledWith('/admin/settings/codex-error-messages', payload)
  })

  it('reads, updates, tests SMTP and sends test email', async () => {
    await settingsApi.getSettings()
    expect(get).toHaveBeenCalledWith('/admin/settings')
    await settingsApi.updateSettings({} as never)
    expect(put).toHaveBeenCalledWith('/admin/settings', {})
    await settingsApi.testSmtpConnection({} as never)
    expect(post).toHaveBeenCalledWith('/admin/settings/test-smtp', {})
    await settingsApi.sendTestEmail({} as never)
    expect(post).toHaveBeenCalledWith('/admin/settings/send-test-email', {})
  })

  it('manages email templates', async () => {
    await settingsApi.getEmailTemplates()
    expect(get).toHaveBeenCalledWith('/admin/settings/email-templates')
    await settingsApi.getEmailTemplate('welcome', 'zh')
    expect(get).toHaveBeenCalledWith('/admin/settings/email-templates/welcome/zh')
    await settingsApi.updateEmailTemplate('welcome', 'zh', { subject: 's', html: 'h' })
    expect(put).toHaveBeenCalledWith('/admin/settings/email-templates/welcome/zh', {
      subject: 's',
      html: 'h',
    })
    await settingsApi.restoreOfficialEmailTemplate('welcome', 'zh')
    expect(post).toHaveBeenCalledWith('/admin/settings/email-templates/welcome/zh/restore-official')
    await settingsApi.previewEmailTemplate({
      event: 'welcome',
      locale: 'zh',
      subject: 's',
      html: 'h',
    })
    expect(post).toHaveBeenCalledWith('/admin/settings/email-template-preview', {
      event: 'welcome',
      locale: 'zh',
      subject: 's',
      html: 'h',
    })
  })

  it('reads, regenerates and deletes the admin API key', async () => {
    await settingsApi.getAdminApiKey()
    expect(get).toHaveBeenCalledWith('/admin/settings/admin-api-key')
    await settingsApi.regenerateAdminApiKey()
    expect(post).toHaveBeenCalledWith('/admin/settings/admin-api-key/regenerate')
    await settingsApi.deleteAdminApiKey()
    expect(del).toHaveBeenCalledWith('/admin/settings/admin-api-key')
  })

  it('handles cooldown, blacklist, rate limit, timeout, rectifier, policy and web search settings', async () => {
    const pairs: Array<[string, () => Promise<unknown>, () => Promise<unknown>]> = [
      ['overload-cooldown', () => settingsApi.getOverloadCooldownSettings(), () => settingsApi.updateOverloadCooldownSettings({} as never)],
      ['rate-limit-429-cooldown', () => settingsApi.getRateLimit429CooldownSettings(), () => settingsApi.updateRateLimit429CooldownSettings({} as never)],
      ['registration-email-blacklist', () => settingsApi.getRegistrationEmailBlacklist(), () => settingsApi.updateRegistrationEmailBlacklist(['a@b.c'])],
      ['panel-rate-limit', () => settingsApi.getPanelRateLimitSettings(), () => settingsApi.updatePanelRateLimitSettings({} as never)],
      ['stream-timeout', () => settingsApi.getStreamTimeoutSettings(), () => settingsApi.updateStreamTimeoutSettings({} as never)],
      ['rectifier', () => settingsApi.getRectifierSettings(), () => settingsApi.updateRectifierSettings({} as never)],
      ['beta-policy', () => settingsApi.getBetaPolicySettings(), () => settingsApi.updateBetaPolicySettings({} as never)],
      ['web-search-emulation', () => settingsApi.getWebSearchEmulationConfig(), () => settingsApi.updateWebSearchEmulationConfig({} as never)],
    ]
    for (const [path, read, write] of pairs) {
      await read()
      expect(get).toHaveBeenLastCalledWith(`/admin/settings/${path}`)
      await write()
      expect(put).toHaveBeenLastCalledWith(
        `/admin/settings/${path}`,
        path === 'registration-email-blacklist' ? { emails: ['a@b.c'] } : {},
      )
    }
    await settingsApi.testWebSearchEmulation('query')
    expect(post).toHaveBeenCalledWith('/admin/settings/web-search-emulation/test', { query: 'query' })
    await expect(settingsApi.resetWebSearchUsage({ provider_type: 'brave' })).resolves.toBeUndefined()
    expect(post).toHaveBeenLastCalledWith('/admin/settings/web-search-emulation/reset-usage', {
      provider_type: 'brave',
    })
  })

  it('covers helper edge branches', () => {
    expect(settingsApi.sanitizePlatformQuotasMap()).toEqual(settingsApi.normalizePlatformQuotasMap())
    expect(settingsApi.buildAuthSourceDefaultsState({
      auth_source_default_email_subscriptions: 'invalid',
    } as never).email.subscriptions).toEqual([])
    expect(settingsApi.normalizePaymentVisibleMethodSource('alipay', '   ')).toBe('')
    expect(settingsApi.normalizeWeChatConnectMode('   ')).toBe('open')
    expect(settingsApi.resolveWeChatConnectModeCapabilities(undefined, undefined, undefined, 'mp'))
      .toEqual({ openEnabled: false, mpEnabled: true, mobileEnabled: false })
    expect(settingsApi.resolveWeChatConnectModeCapabilities(undefined, undefined, undefined, 'mobile'))
      .toEqual({ openEnabled: false, mpEnabled: false, mobileEnabled: true })
    expect(settingsApi.getWeChatConnectModeOptions().length).toBeGreaterThan(0)
    expect(settingsApi.deriveWeChatConnectStoredMode(false, false, false, 'mp')).toBe('mp')
  })
})
