import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '@/types'
import AccountQuotaInfo from '../AccountQuotaInfo.vue'

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string, params?: { time?: string }) => params?.time ? `${key}:${params.time}` : key }) }))
const base = { id: 1, platform: 'gemini', type: 'oauth', credentials: {} } as Account
const badge = (wrapper: ReturnType<typeof mount>) => wrapper.get('.badge')

// Quota labels and countdowns are read-only observations; invalid or expired
// reset timestamps must never turn into an active rate-limit warning.
describe('AccountQuotaInfo', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] }))
  afterEach(() => vi.useRealTimers())

  it('normalizes tiers and countdown boundaries without showing non-Gemini quotas', async () => {
    vi.setSystemTime(new Date('2026-12-17T12:00:00Z'))
    for (const [credentials, label, color] of [
      [{ oauth_type: 'code_assist', tier_id: ' gcp_enterprise ' }, 'GCP Enterprise', 'text-purple-600'],
      [{ oauth_type: 'code_assist', tier_id: 'legacy_ultra' }, 'GCP Enterprise', 'text-purple-600'],
      [{ oauth_type: 'code_assist', tier_id: 'gcp_standard' }, 'GCP Standard', 'text-blue-600'],
      [{ oauth_type: 'code_assist' }, 'GCP', 'text-blue-600'],
      [{ oauth_type: 'google_one', tier_id: 'google_ai_ultra' }, 'Google AI Ultra', 'text-purple-600'],
      [{ oauth_type: 'google_one', tier_id: 'AI_PREMIUM' }, 'Google AI Pro', 'text-blue-600'],
      [{ oauth_type: 'google_one', tier_id: 'GOOGLE_ONE_UNLIMITED' }, 'Google AI Ultra', 'text-purple-600'],
      [{ oauth_type: 'google_one', tier_id: 'google_one_free' }, 'Google One Free', 'surface-muted'],
      [{ oauth_type: 'google_one', tier_id: 'future_tier' }, 'Google One FUTURE_TIER', 'surface-muted'],
      [{ oauth_type: 'google_one' }, 'Google One', 'surface-muted'],
      [{ project_id: 'legacy-project' }, 'GCP', 'text-blue-600'],
      [{ tier_id: 'aistudio_paid' }, 'AI Studio Pay-as-you-go', 'text-blue-600'],
      [{ tier_id: 'aistudio_free' }, 'AI Studio Free Tier', 'surface-muted'],
      [{}, 'AI Studio', 'text-blue-600']
    ] as const) {
      const wrapper = mount(AccountQuotaInfo, { props: { account: { ...base, credentials } } })
      expect(badge(wrapper).text()).toBe(label)
      expect(badge(wrapper).classes()).toContain(color)
      expect(wrapper.text()).toContain('admin.accounts.gemini.rateLimit.unlimited')
      wrapper.unmount()
    }

    for (const [offset, text, urgent] of [
      [45_000, '45s', true], [125_000, '2m 5s', false], [3_725_000, '1h 2m', false]
    ] as const) {
      const reset = new Date(Date.now() + offset).toISOString()
      const wrapper = mount(AccountQuotaInfo, { props: { account: { ...base, rate_limit_reset_at: reset } } })
      expect(wrapper.text()).toContain(`admin.accounts.gemini.rateLimit.limited:${text}`)
      expect(wrapper.find('.animate-pulse').exists()).toBe(urgent)
      await vi.advanceTimersByTimeAsync(60_000)
      await flushPromises()
      expect(wrapper.text()).not.toContain(text)
      wrapper.unmount()
    }

    for (const reset of ['not-a-date', '2026-12-17T11:59:59Z']) {
      const wrapper = mount(AccountQuotaInfo, { props: { account: { ...base, rate_limit_reset_at: reset } } })
      expect(wrapper.text()).toContain('admin.accounts.gemini.rateLimit.unlimited')
      expect(wrapper.find('.animate-pulse').exists()).toBe(false)
      wrapper.unmount()
    }
    const other = mount(AccountQuotaInfo, { props: { account: { ...base, platform: 'anthropic' } } })
    expect(other.text()).toBe('')
    other.unmount()
    await flushPromises()
  })
})
