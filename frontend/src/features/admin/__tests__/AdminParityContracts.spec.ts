import { describe, expect, it } from 'vitest'
import type { ChannelModelPricing, ModelPricingReference } from '@/api/admin/channels'
import { buildBulkUpdatePayload, emptyBulkDraft } from '../BulkEditAccountDialog'
import { isAgentIdentityImportContent } from '../CodexImportDialog'
import { parseTlsFingerprintYaml } from '../TLSFingerprintProfilesPanel'
import { emptyPricing, referenceToChannelPricing, validateChannelPricing } from '../ChannelPricingEditor'
import { subscriptionCnyPreview } from '../PaymentPlansPage'

const pricing = (patch: Partial<ChannelModelPricing> = {}): ChannelModelPricing => ({ ...emptyPricing('openai'), models: ['gpt-5'], ...patch })

describe('admin parity contracts', () => {
  describe('account bulk editing', () => {
    it('sends only enabled sections and preserves explicit zero and clear-proxy sentinels', () => {
      const draft = { ...emptyBulkDraft(), proxy: true, proxyId: null, rate: true, rateValue: 0, groups: true, groupIds: [2, 3], rpm: true, rpmValue: 0 }
      const payload = buildBulkUpdatePayload(draft, { mode: 'selected', count: 2 })
      expect(payload).toEqual({ account_ids: [], proxy_id: 0, rate_multiplier: 0, group_ids: [2, 3], extra: { base_rpm: 0, rpm_strategy: 'tiered', rpm_sticky_buffer: 0 } })
      expect(payload).not.toHaveProperty('priority')
      expect(payload).not.toHaveProperty('credentials')
    })

    it('targets the complete filtered set without collapsing it to the visible page', () => {
      const filters = { search: 'team', platform: 'openai' }
      const payload = buildBulkUpdatePayload(emptyBulkDraft(), { mode: 'filtered', count: 921, filters }, true)
      expect(payload).toEqual({ filters, confirm_mixed_channel_risk: true })
      expect(payload).not.toHaveProperty('account_ids')
    })

    it('uses the backend merge keys and explicit sentinels for OpenAI bulk controls', () => {
      const draft = { ...emptyBulkDraft(), imageTiers: true, imageTiersValue: ['1K', '4K'], capabilities: true, capabilitiesValue: ['chat_completions'], fingerprint: true, fingerprintValue: 'session', headerOverride: true, headerOverrideValue: false, passthroughFilter: true, passthroughFilterValue: false, umq: true, umqMode: 'serialize' }
      expect(buildBulkUpdatePayload(draft, { mode: 'selected', count: 1, ids: [7] })).toEqual({ account_ids: [7], credentials: { openai_capabilities: ['chat_completions'], header_override_enabled: false, header_overrides: {} }, extra: { openai_passthrough_model_filter: false, openai_image_size_tiers: ['1K', '4K'], codex_fingerprint_mode: 'session', user_msg_queue_mode: 'serialize', user_msg_queue_enabled: false } })
    })

    it('does not write OpenAI-only controls into a mixed-platform selection', () => {
      const draft = { ...emptyBulkDraft(), fingerprint: true, fingerprintValue: 'full', imageTiers: true, imageTiersValue: ['1K'] }
      expect(buildBulkUpdatePayload(draft, { mode: 'selected', count: 2, ids: [1, 2], platforms: ['anthropic', 'openai'] })).toEqual({ account_ids: [1, 2] })
    })

    it('does not invent empty credential or extra updates for untouched sections', () => {
      expect(buildBulkUpdatePayload(emptyBulkDraft(), { mode: 'selected', count: 1 })).toEqual({ account_ids: [] })
    })
  })

  describe('TLS fingerprint YAML import', () => {
    it('parses generated flat YAML including hexadecimal arrays and quoted ALPN values', () => {
      expect(parseTlsFingerprintYaml(`profile:\n  name: "Browser profile"\n  enable_grease: true\n  cipher_suites: [4865, 0x1301]\n  alpn_protocols: ["h2", 'http/1.1']\n`)).toEqual({ name: 'Browser profile', enable_grease: true, cipher_suites: [4865, 4865], alpn_protocols: ['h2', 'http/1.1'] })
    })

    it('rejects YAML without a name instead of creating an unnamed profile', () => {
      expect(parseTlsFingerprintYaml('profile:\n  enable_grease: false\n')).toBeNull()
    })
  })

  describe('Codex advanced imports', () => {
    it.each([
      ['snake case', '{"auth_mode":"agentIdentity","agent_identity":{"agent_runtime_id":"runtime"}}'],
      ['camel case', '{"authMode":"agentIdentity","agentIdentity":{"agentRuntimeId":"runtime"}}'],
      ['JSON lines', '{"auth_mode":"agentIdentity"}\n{"agent_identity":{"id":"second"}}'],
    ])('accepts %s agent identity material', (_name, content) => {
      expect(isAgentIdentityImportContent(content)).toBe(true)
    })

    it('rejects OAuth session material from the agent-identity path', () => {
      expect(isAgentIdentityImportContent('{"tokens":{"access_token":"secret"}}')).toBe(false)
      expect(isAgentIdentityImportContent('not json')).toBe(false)
    })
  })

  describe('channel pricing validation and reference lookup', () => {
    it('rejects wildcard conflicts across pricing rules on the same platform', () => {
      expect(validateChannelPricing([pricing({ models: ['gpt-*'] }), pricing({ models: ['GPT-5'] })])).toMatch(/conflict across pricing rules/i)
    })

    it('allows the same model on different platforms', () => {
      expect(validateChannelPricing([pricing({ models: ['shared'] }), pricing({ platform: 'anthropic', models: ['shared'] })])).toBeNull()
    })

    it('rejects overlapping token intervals and an unbounded interval that is not last', () => {
      const interval = emptyPricing('openai').intervals
      const base = { ...interval[0], min_tokens: 0, max_tokens: 100, sort_order: 0 }
      expect(validateChannelPricing([pricing({ intervals: [{ ...base, max_tokens: null, sort_order: 0 }, { ...base, min_tokens: 100, max_tokens: 200, sort_order: 1 }] })])).toMatch(/unbounded interval must be last/i)
      expect(validateChannelPricing([pricing({ intervals: [{ ...base, max_tokens: 200 }, { ...base, min_tokens: 100, max_tokens: 300, sort_order: 1 }] })])).toMatch(/overlap/i)
    })

    it('accepts adjacent intervals and label-based image tiers', () => {
      const base = { ...emptyPricing('openai').intervals[0], min_tokens: 0, max_tokens: 100, sort_order: 0 }
      expect(validateChannelPricing([pricing({ intervals: [base, { ...base, min_tokens: 100, max_tokens: null, sort_order: 1 }] })])).toBeNull()
      expect(validateChannelPricing([pricing({ billing_mode: 'image', per_request_price: null, intervals: [{ ...base, tier_label: '1K', per_request_price: 0 }, { ...base, tier_label: '2K', sort_order: 1, per_request_price: 0.1 }] })])).toBeNull()
    })

    it('validates timezone, midnight ranges, multiplier precision and overlap', () => {
      const time = (periods: ChannelModelPricing['time_pricing'] extends infer _T ? NonNullable<ChannelModelPricing['time_pricing']>['periods'] : never, timezone = 'UTC') => pricing({ time_pricing: { timezone, periods } })
      expect(validateChannelPricing([time([{ start_time: '22:00', end_time: '02:00', multiplier: 1 }])])).toMatch(/cross midnight/i)
      expect(validateChannelPricing([time([{ start_time: '09:00', end_time: '12:00', multiplier: 1.001 }])])).toMatch(/two decimals/i)
      expect(validateChannelPricing([time([{ start_time: '09:00', end_time: '12:00', multiplier: 1 }, { start_time: '11:00', end_time: '13:00', multiplier: 1 }])])).toMatch(/overlap/i)
      expect(validateChannelPricing([time([{ start_time: '09:00', end_time: '12:00', multiplier: 1 }], 'UTC+8')])).toMatch(/timezone/i)
    })

    it('keeps unavailable reference prices null and explicit zero prices free', () => {
      const unavailable: ModelPricingReference = { model: 'manual', matched_model: 'manual', platform: 'openai', status: 'manual_required', source: 'none', reason_code: 'exact_price_unavailable', pricing: null }
      expect(referenceToChannelPricing(unavailable, 'openai').input_price).toBeNull()
      const free: ModelPricingReference = { ...unavailable, status: 'priced', pricing: { ...emptyPricing('openai'), input_price: 0, output_price: null } }
      const converted = referenceToChannelPricing(free, 'openai')
      expect(converted.input_price).toBe(0)
      expect(converted.output_price).toBeNull()
    })
  })

  describe('subscription CNY preview', () => {
    it('uses the subscription exchange rate and adds the fee after conversion', () => {
      expect(subscriptionCnyPreview(10, { subscription_usd_to_cny_rate: 7.15, recharge_fee_rate: 2.5 })).toEqual({ amount: '71.50', feeRate: 2.5, total: '73.29' })
    })

    it('does not invent a conversion when the subscription rate is disabled', () => {
      expect(subscriptionCnyPreview(10, { subscription_usd_to_cny_rate: 0, recharge_fee_rate: 20 })).toBeNull()
    })
  })
})
