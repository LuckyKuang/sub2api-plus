import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Account } from '@/types'
import { AccountPlatformCell } from '../AccountPlatformCell'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

// Explicit tiers win, malformed fields fall through, and only a fresh 4.5 observation
// can upgrade ambiguous plans. Never change the supplied snapshots or persist a guess.
describe('admin AccountsView — 账号行展示', () => {
  const display = (credentials: object, extra: object = {}) => {
    const account = Object.freeze({ platform: 'grok', type: 'oauth', credentials, extra }) as Account
    return render(<AccountPlatformCell account={account} />).container.textContent
  }
  it('prefers persisted Grok JWT tier over lagging billing/quota snapshots', () => {
    const usage = { model: 'grok-4.5', last_headers_seen_at: new Date().toISOString(), requests: { limit: 8300 } }
    const extra = { grok_usage_snapshot: usage, grok_billing_snapshot: { plan: 'SuperGrok' } }
    expect(display({ subscription_tier: 'FREE' }, extra)).toContain('Grok Free')
    expect(display({ subscription_tier: 'SuperGrokPro' }, extra)).toContain('SuperGrok Heavy')
    expect(display({}, extra)).toContain('SuperGrok Heavy')
    expect(display({}, { grok_usage_snapshot: { subscription_tier: 'SuperGrok' }, grok_quota_snapshot: { subscription_tier: 'FREE' } })).toContain('SuperGrok')
    expect(display({ plan_type: 'SuperGrok' }, { subscription_tier: 'BASIC' })).toContain('Grok Free')
    expect(display({}, { grok_billing_snapshot: { plan: 'SuperGrok Heavy' }, subscription_tier: 'BASIC' })).toContain('SuperGrok Heavy')
  })
  it('skips malformed Grok plan fields and safely uses the next valid fallback', () => {
    const extra = { grok_usage_snapshot: { subscription_tier: {} }, grok_billing_snapshot: { plan: [] }, subscription_tier: '   ' }
    expect(display({}, { ...extra, grok_quota_snapshot: { subscription_tier: 'SuperGrok' } })).toContain('SuperGrok')
    expect(display({ subscription_tier: 0, plan_type: 'SuperGrok Heavy' }, extra)).toContain('SuperGrok Heavy')
    expect(display({ subscription_tier: {}, plan_type: 2 }, extra)).toBe('GrokOAuth')
  })
  it('respects model, date, limit and carried hint boundaries', () => {
    const now = Date.parse('2026-03-10T12:00:00Z')
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
    try {
      const plan = (ms: number, patch: object = {}) => display({ subscription_tier: 'super_grok_pro' }, {
        grok_usage_snapshot: { model: 'x-ai/grok-4.5-fast', updated_at: new Date(now + ms).toISOString(), tokens: { limit: 53_000_000 }, ...patch },
      })
      expect(plan(-86400000)).toContain('Heavy')
      expect(plan(-86400001)).not.toContain('Heavy')
      expect(plan(300000)).toContain('Heavy')
      expect(plan(300001)).not.toContain('Heavy')
      expect(plan(0, { tokens: { limit: 52999999 } })).not.toContain('Heavy')
      expect(plan(0, { model: 'grok-4.6' })).not.toContain('Heavy')
      expect(plan(0, { model: 'grok-4.6', plan_from_45_responses: 'supergrok_heavy', plan_from_45_responses_at: new Date(now).toISOString() })).toContain('Heavy')
    } finally { clock.mockRestore() }
  })
})
