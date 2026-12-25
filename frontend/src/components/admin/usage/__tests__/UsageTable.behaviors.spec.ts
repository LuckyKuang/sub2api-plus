import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { nextTick } from 'vue'

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key,
  }),
}))
const appMocks = vi.hoisted(() => ({ showSuccess: vi.fn(), showError: vi.fn() }))
vi.mock('@/stores/app', () => ({ useAppStore: () => appMocks }))
enableAutoUnmount(afterEach)

import UsageTable from '../UsageTable.vue'

const DataTableStub = {
  name: 'DataTable',
  props: ['data', 'columns'],
  emits: ['sort'],
  template: `
    <div>
      <button class="emit-sort" @click="$emit('sort', 'created_at', 'desc')">sort</button>
      <div v-for="row in data" :key="row.request_id" :data-request-id="row.request_id">
        <slot name="cell-user" :row="row" />
        <slot name="cell-api_key" :row="row" />
        <slot name="cell-account" :row="row" />
        <slot name="cell-model" :row="row" :value="row.model" />
        <slot name="cell-service_tier" :row="row" />
        <slot name="cell-outbound" :row="row" />
        <slot name="cell-endpoint" :row="row" />
        <slot name="cell-group" :row="row" />
        <slot name="cell-stream" :row="row" />
        <slot name="cell-billing_mode" :row="row" />
        <slot name="cell-tokens" :row="row" />
        <slot name="cell-cost" :row="row" />
        <slot name="cell-latency" :row="row" />
        <slot name="cell-created_at" :row="row" :value="row.created_at" />
        <slot name="cell-request_id" :row="row" />
        <slot name="cell-user_agent" :row="row" />
        <slot name="cell-session_id" :row="row" />
        <slot name="cell-ip_address" :row="row" />
      </div>
      <slot name="empty" />
    </div>
  `,
}

const baseRow = (overrides: Record<string, unknown> = {}) => ({
  timing_version: 1,
  request_id: 'req-1',
  user_id: 7,
  user: { email: 'user@example.com', deleted_at: '2026-12-01T00:00:00Z' },
  api_key: { name: 'Key A' },
  account: { name: 'Account A' },
  group: { name: 'Group A' },
  model: 'gpt-5',
  upstream_model: 'gpt-5-upstream',
  effective_platform: 'openai',
  requested_service_tier: 'priority',
  response_service_tier: 'priority',
  service_tier: 'priority',
  user_agent: 'client-agent',
  outbound_transport: 'native',
  outbound_metadata: { transport: 'native', evidence: 'gateway_send', user_agent: 'native-agent', tier_known: false },
  inbound_domain: 'api.example.com',
  inbound_endpoint: ' /v1/responses ',
  upstream_endpoint: ' /upstream ',
  request_type: 'stream',
  stream: true,
  native_compaction_v2: false,
  billing_mode: 'token',
  actual_cost: 1.5,
  total_cost: 2,
  account_stats_cost: 1,
  account_rate_multiplier: 0.5,
  rate_multiplier: 1.5,
  input_cost: 1,
  output_cost: 0.5,
  cache_creation_cost: 0.25,
  cache_read_cost: 0.25,
  image_input_cost: 0,
  image_output_cost: 0,
  input_tokens: 100,
  output_tokens: 50,
  cache_read_tokens: 20,
  cache_creation_tokens: 10,
  cache_creation_1h_tokens: 0,
  cache_creation_12h_tokens: 0,
  cache_creation_5m_tokens: 0,
  cache_creation_30m_tokens: 0,
  cache_ttl_overridden: false,
  image_input_tokens: 0,
  image_output_tokens: 0,
  audio_output_tokens: 0,
  is_complete: true,
  image_count: 0,
  first_byte_ms: 50,
  first_token_ms: 100,
  last_token_ms: 200,
  first_output_ms: 100,
  first_output_kind: 'text',
  duration_ms: 2000,
  created_at: '2026-12-18T00:00:00Z',
  request_id_value: 'req-1',
  session_id: 'session-1',
  ip_address: '1.2.3.4',
  ...overrides,
})

function mountTable(props: Record<string, unknown> = {}) {
  return mount(UsageTable, {
    props: {
      data: [baseRow()],
      columns: [
        { key: 'user', label: 'User' }, { key: 'api_key', label: 'Key' }, { key: 'account', label: 'Account' },
        { key: 'model', label: 'Model' }, { key: 'service_tier', label: 'Tier' }, { key: 'outbound', label: 'Outbound' },
        { key: 'endpoint', label: 'Endpoint' }, { key: 'group', label: 'Group' }, { key: 'stream', label: 'Stream' },
        { key: 'billing_mode', label: 'Billing' }, { key: 'tokens', label: 'Tokens' }, { key: 'cost', label: 'Cost' },
        { key: 'latency', label: 'Latency' }, { key: 'created_at', label: 'Created' }, { key: 'request_id', label: 'Request' },
        { key: 'user_agent', label: 'UA' }, { key: 'session_id', label: 'Session' }, { key: 'ip_address', label: 'IP' },
      ],
      ...props,
    },
    global: { stubs: { DataTable: DataTableStub, EmptyState: true, Icon: true, IpGeoCell: true, Teleport: true } },
  })
}

describe('UsageTable behavior coverage', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, top: 20, left: 20, right: 120, bottom: 40, width: 100, height: 20, toJSON: () => ({}),
    } as DOMRect)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('renders every cell slot and emits sort and user click interactions', async () => {
    const wrapper = mountTable({
      showUpstreamEndpoint: true,
      data: [
        baseRow(),
        baseRow({
          request_id: 'req-2', user_id: 9, user: { email: '', deleted_at: null }, api_key: null, account: null,
          group: null, upstream_model: 'gpt-5', upstream_endpoint: '', inbound_endpoint: '',
          outbound_transport: 'codex_cli_bridge', outbound_metadata: null,
          requested_service_tier: null, response_service_tier: null, service_tier: null,
          first_byte_ms: null, first_token_ms: null, last_token_ms: null, first_output_ms: null,
          first_output_kind: null, duration_ms: null, session_id: null, ip_address: null, user_agent: '',
        }),
      ],
      showServiceTier: true,
    })
    expect(wrapper.text()).toContain('user@example.com')
    expect(wrapper.text()).toContain('admin.usage.userDeletedBadge')
    expect(wrapper.text()).toContain('-')
    expect(wrapper.text()).toContain('admin.usage.outboundNativeEvidence')
    expect(wrapper.text()).toContain('admin.usage.outboundNotRecorded')
    expect(wrapper.text()).toContain('native-agent')
    expect(wrapper.text()).toContain('Group A')
    expect(wrapper.text()).toContain('api.example.com')
    expect(wrapper.text()).toContain('/v1/responses')
    expect(wrapper.text()).toContain('/upstream')
    expect(wrapper.find('[data-testid="service-tier-cell"]').exists()).toBe(true)

    await wrapper.get('.emit-sort').trigger('click')
    expect(wrapper.emitted('sort')).toEqual([['created_at', 'desc']])
    await wrapper.get('[data-request-id="req-1"] button.font-medium').trigger('click')
    expect(wrapper.emitted('userClick')).toEqual([[7, 'user@example.com']])

    const noTier = mountTable({ showServiceTier: false, showUpstreamEndpoint: false })
    expect(noTier.find('[data-testid="service-tier-cell"]').exists()).toBe(false)
    expect(noTier.text()).not.toContain('/upstream')
  })

  it('copies request IDs and user agents with independent reset timers and reports failures', async () => {
    vi.useFakeTimers()
    const wrapper = mountTable({
      columns: [{ key: 'request_id', label: 'Request' }, { key: 'user_agent', label: 'UA' }],
      data: [baseRow(), baseRow({ request_id: 'req-2', request_id_value: 'req-2', user_agent: 'other-agent' })],
    })
    const settle = async () => { await Promise.resolve(); await Promise.resolve(); await nextTick() }
    const copyButtons = wrapper.findAll('button[title="keys.copyToClipboard"]')
    expect(copyButtons.length).toBeGreaterThanOrEqual(4)
    await copyButtons[0].trigger('click')
    await settle()
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('req-1')
    expect(appMocks.showSuccess).toHaveBeenCalledWith('admin.usage.requestIdCopied')
    expect(wrapper.findAll('button[title="keys.copied"]').length).toBeGreaterThan(0)

    vi.advanceTimersByTime(2000)
    await settle()
    expect(wrapper.findAll('button[title="keys.copyToClipboard"]').length).toBe(copyButtons.length)

    const copyAgent = wrapper.findAll('[data-request-id="req-2"] button').at(-1)!
    await copyAgent.trigger('click')
    await settle()
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('other-agent')
    expect(appMocks.showSuccess).toHaveBeenCalledWith('admin.usage.userAgentCopied')
    vi.advanceTimersByTime(1999)
    await settle()
    expect(wrapper.findAll('button[title="keys.copied"]').length).toBeGreaterThan(0)
    vi.advanceTimersByTime(1)
    await settle()
    expect(wrapper.findAll('button[title="keys.copied"]').length).toBe(0)

    vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(new Error('denied'))
    await copyButtons[0].trigger('click')
    await settle()
    expect(appMocks.showError).toHaveBeenCalledWith('common.copyFailed')

    vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(new Error('denied'))
    const secondAgent = wrapper.findAll('[data-request-id="req-2"] button').at(-1)!
    await secondAgent.trigger('click')
    await settle()
    expect(appMocks.showError).toHaveBeenCalledTimes(2)
  })

  it('renders token tooltip branches for text, image, cache buckets and TTL overrides and hides on leave', async () => {
    const wrapper = mountTable({
      columns: [{ key: 'tokens', label: 'Tokens' }],
      data: [
        baseRow({
          request_id: 'req-image-tokens', input_tokens: 150, image_input_tokens: 50, output_tokens: 80, image_output_tokens: 30,
          cache_creation_tokens: 500, cache_creation_1h_tokens: 100, cache_creation_12h_tokens: 50,
          cache_creation_5m_tokens: 25, cache_creation_30m_tokens: 75, cache_ttl_overridden: true,
          cache_read_tokens: 1000,
        }),
        baseRow({
          request_id: 'req-text-only', input_tokens: 100, image_input_tokens: 0, output_tokens: 50, image_output_tokens: 0,
          cache_creation_tokens: 0, cache_read_tokens: 0, first_output_kind: 'text',
        }),
      ],
    })
    const triggers = wrapper.findAll('.group.relative').filter((item) => !item.attributes('data-testid'))
    expect(triggers).toHaveLength(2)
    await triggers[0].trigger('mouseenter')
    await nextTick()
    let text = wrapper.get('.fixed').text()
    for (const expected of [
      'admin.usage.inputTokens', 'usage.imageInputTokens', 'admin.usage.outputTokens', 'usage.imageOutputTokens',
      '100', '50', '25', '75', '1,000',
    ]) expect(text).toContain(expected)
    expect(text).toContain('usage.cacheTtlOverriddenLabel')
    expect(text).toContain('R-5m')
    expect(text).toContain('usage.cacheTtlOverridden1h')
    await triggers[0].trigger('mouseleave')
    await nextTick()
    expect(wrapper.find('.fixed').exists()).toBe(false)

    await triggers[1].trigger('mouseenter')
    await nextTick()
    text = wrapper.get('.fixed').text()
    expect(text).toContain('admin.usage.inputTokens')
    expect(text).not.toContain('usage.imageInputTokens')
    expect(text).toContain('admin.usage.outputTokens')
    expect(text).not.toContain('usage.imageOutputTokens')
    expect(text).not.toContain('usage.cacheTtlOverridden1h')
    await triggers[1].trigger('mouseleave')
    await nextTick()
    expect(wrapper.find('.fixed').exists()).toBe(false)
  })

  it('renders cost tooltip branches for token prices, image breakdowns, cache costs and account billing visibility', async () => {
    const wrapper = mountTable({
      columns: [{ key: 'cost', label: 'Cost' }],
      data: [
        baseRow({
          request_id: 'req-token-cost', billing_mode: 'token', input_cost: 1, output_cost: 0.5,
          image_input_cost: 0.1, image_output_cost: 0.2,
          input_tokens: 150, image_input_tokens: 50, output_tokens: 80, image_output_tokens: 30,
          cache_creation_cost: 0.25, cache_read_cost: 0.25,
        }),
        baseRow({
          request_id: 'req-image-cost', billing_mode: 'image', image_count: 2, image_size: '2K',
          image_input_size: '1K', image_output_size: '2K', image_size_source: 'output',
          image_size_breakdown: { '1K': 1, '2K': 2, '4K': 0 }, total_cost: 0,
          input_cost: 0, output_cost: 0, image_input_cost: 0.1, image_output_cost: 0.2,
          cache_creation_cost: 0, cache_read_cost: 0,
        }),
        baseRow({
          request_id: 'req-other-cost', billing_mode: 'per_request', image_count: 0, total_cost: null,
          input_cost: 0, output_cost: 0, image_input_cost: 0, image_output_cost: 0,
          cache_creation_cost: 0, cache_read_cost: 0, actual_cost: 0,
        }),
      ],
    })
    const triggers = wrapper.findAll('[data-testid="cost-details-trigger"]')
    await triggers[0].trigger('mouseenter')
    await nextTick()
    let text = wrapper.get('.fixed').text()
    expect(text).toContain('usage.inputTokenPrice')
    expect(text).toContain('usage.imageInputTokenPrice')
    expect(text).toContain('usage.outputTokenPrice')
    expect(text).toContain('usage.imageOutputTokenPrice')
    expect(text).toContain('admin.usage.cacheCreationCost')
    expect(text).toContain('admin.usage.cacheReadCost')
    expect(text).toContain('accountBilled')
    await triggers[0].trigger('mouseleave')
    await nextTick()
    expect(wrapper.find('.fixed').exists()).toBe(false)

    await triggers[1].trigger('mouseenter')
    await nextTick()
    text = wrapper.get('.fixed').text()
    expect(text).toContain('usage.imageCount')
    expect(text).toContain('usage.imageBillingSize')
    expect(text).toContain('usage.imageSizeSource')
    expect(text).toContain('usage.imageInputSize')
    expect(text).toContain('usage.imageOutputSize')
    expect(text).toContain('usage.imageSizeBreakdown')
    expect(text).toContain('1K x 1, 2K x 2')
    expect(text).toContain('usage.imageUnitPrice')
    expect(text).toContain('usage.imageTotalPrice')
    await triggers[1].trigger('mouseleave')
    await nextTick()

    await triggers[2].trigger('mouseenter')
    await nextTick()
    text = wrapper.get('.fixed').text()
    expect(text).toContain('usage.unitPrice')
    await triggers[2].trigger('mouseleave')

    const noAccount = mountTable({ showAccountBilling: false, columns: [{ key: 'cost', label: 'Cost' }] })
    await noAccount.get('[data-testid="cost-details-trigger"]').trigger('mouseenter')
    await nextTick()
    expect(noAccount.get('.fixed').text()).not.toContain('usage.accountBilled')
    await noAccount.get('[data-testid="cost-details-trigger"]').trigger('mouseleave')
  })

  it('renders latency details tooltip variants and reacts to focus, click, keyboard and blur events', async () => {
    const rows = [
      baseRow({ request_id: 'req-mixed', first_byte_ms: 0, first_output_kind: 'image', first_output_ms: 80, first_token_ms: 120, last_token_ms: 200, duration_ms: 500, output_tokens: 50 }),
      baseRow({ request_id: 'req-media-only', first_byte_ms: null, first_output_kind: 'audio', first_output_ms: 70, first_token_ms: null, last_token_ms: null, duration_ms: 400, output_tokens: 0, image_output_tokens: 0 }),
      baseRow({ request_id: 'req-reasoning', first_output_kind: 'reasoning', first_output_ms: 85, first_token_ms: 85, last_token_ms: 95, duration_ms: 300, output_tokens: 30 }),
      baseRow({ request_id: 'req-tool', first_output_kind: 'tool', first_output_ms: null, first_token_ms: 80, last_token_ms: 90, duration_ms: 300, output_tokens: 30 }),
      baseRow({ request_id: 'req-text-diff', first_output_kind: 'text', first_output_ms: 120, first_token_ms: 100, last_token_ms: 200, duration_ms: 300, output_tokens: 30 }),
      baseRow({ request_id: 'req-compaction', first_output_kind: 'compaction', first_output_ms: null, first_token_ms: null, last_token_ms: null, duration_ms: 300, output_tokens: 30, is_complete: false }),
      baseRow({ request_id: 'req-unknown-kind', first_output_kind: 'custom', first_output_ms: 60, first_token_ms: 60, last_token_ms: 70, duration_ms: 300, output_tokens: 30, first_byte_ms: 20 }),
    ]
    const wrapper = mountTable({ columns: [{ key: 'latency', label: 'Latency' }], data: rows })
    const triggers = wrapper.findAll('[data-testid="latency-details-trigger"]')
    expect(triggers).toHaveLength(rows.length)

    await triggers[0].trigger('focus')
    await nextTick()
    let text = wrapper.get('[data-testid="latency-details-tooltip"]').text()
    expect(text).toContain('usage.latencyDetails')
    expect(text).toContain('usage.latencyFirstOutputKind')
    expect(text).toContain('usage.latencyFirstImage')
    expect(text).toContain('usage.latencyFirstToken')
    expect(text).toContain('usage.latencyLastToken')
    expect(text).toContain('usage.latencyDuration')
    expect(text).toContain('usage.latencyMixedModalityHint')
    await triggers[0].trigger('blur')
    await nextTick()
    expect(wrapper.find('[data-testid="latency-details-tooltip"]').exists()).toBe(false)

    await triggers[1].trigger('click')
    await nextTick()
    text = wrapper.get('[data-testid="latency-details-tooltip"]').text()
    expect(text).toContain('usage.latencyFirstByteUnavailable')
    expect(text).toContain('usage.latencyFirstAudio')
    expect(text).toContain('usage.timingUnavailableNoTokens')
    await triggers[1].trigger('keydown', { key: 'Escape' })
    await nextTick()
    expect(wrapper.find('[data-testid="latency-details-tooltip"]').exists()).toBe(false)

    for (const [index, expected] of [
      [2, 'usage.latencyFirstReasoning'], [3, 'usage.latencyFirstTool'], [4, 'usage.latencyMixedModalityHint'],
      [5, 'usage.latencyCompaction'], [6, 'custom'],
    ] as const) {
      await triggers[index].trigger('click')
      await nextTick()
      expect(wrapper.get('[data-testid="latency-details-tooltip"]').text()).toContain(expected)
      await triggers[index].trigger('mouseleave')
      await nextTick()
    }

    await triggers[2].trigger('keydown', { key: 'Enter' })
    await nextTick()
    expect(wrapper.find('[data-testid="latency-details-tooltip"]').exists()).toBe(true)
    await triggers[2].trigger('mouseleave')
    await nextTick()
    expect(wrapper.find('[data-testid="latency-details-tooltip"]').exists()).toBe(false)

    await triggers[5].trigger('click')
    await nextTick()
    const textCompact = wrapper.get('[data-testid="latency-details-tooltip"]').text()
    expect(textCompact).toContain('usage.timingUnavailableCompaction')
    await triggers[5].trigger('mouseleave')
  })

  it('renders request type badges and exposes helper functions for duration, classes and billing math', async () => {
    const wrapper = mountTable({
      columns: [{ key: 'stream', label: 'Stream' }],
      data: [
        baseRow({ request_id: 'cyber', request_type: 'cyber' }),
        baseRow({ request_id: 'live', request_type: 'live' }),
        baseRow({ request_id: 'ws', request_type: 'ws_v2' }),
        baseRow({ request_id: 'sync', request_type: 'sync' }),
        baseRow({ request_id: 'unknown', request_type: 'unknown' }),
        baseRow({ request_id: 'bad', request_type: 'invalid' as never, stream: false, openai_ws_mode: true }),
      ],
    })
    const badges = wrapper.findAll('[data-testid="request-type-badge"]')
    expect(badges.map((badge) => badge.text())).toEqual([
      'usage.cyber', 'usage.live', 'usage.ws', 'usage.sync', 'usage.unknown', 'usage.ws',
    ])
    expect(badges[0].classes().join(' ')).toContain('red')
    expect(badges[1].classes().join(' ')).toContain('emerald')
    expect(badges[2].classes().join(' ')).toContain('violet')
    expect(badges[3].classes().join(' ')).toContain('surface-inset')
    expect(badges[4].classes().join(' ')).toContain('amber')

    const vm = wrapper.vm as Record<string, any>
    expect(vm.formatDuration(null)).toBe('-')
    expect(vm.formatDuration(500)).toBe('500ms')
    expect(vm.formatDuration(1500)).toBe('1.50s')
    expect(vm.formatDuration(65_000)).toBe('1m 5s')
    expect(vm.formatDuration(3_725_000)).toBe('1h 2m')
    expect(vm.accountBilled({ total_cost: 10, account_rate_multiplier: 2 })).toBe(20)
    expect(vm.accountBilled({ account_stats_cost: 5, total_cost: 10, account_rate_multiplier: 2 })).toBe(10)
    expect(vm.accountBilled({ total_cost: Number.NaN })).toBe(0)
    expect(vm.formatTpsDisplay(null)).toBe('-')
    expect(vm.formatTpsDisplay(12.5)).toBe('12.5 tok/s')
    expect(vm.hasLatencyDetails(baseRow())).toBe(true)
    expect(vm.hasLatencyDetails({})).toBe(true)
    expect(vm.firstOutputModalityLabel(null, 'kind')).toBe('-')
    expect(vm.firstOutputModalityLabel({ first_output_kind: 'text' }, 'kind')).toBe('usage.latencyOutputKindText')
    expect(vm.firstOutputModalityLabel({ first_output_kind: 'text' }, 'timing')).toBe('usage.latencyFirstOutput')
    expect(vm.firstOutputModalityLabel({ first_output_kind: 'image' }, 'timing')).toBe('usage.latencyFirstImage')
    expect(vm.latencyDetailFirstOutputMs(null)).toBeNull()
    expect(vm.latencyDetailFirstOutputMs({ first_output_kind: 'text' })).toBeNull()
    expect(vm.latencyDetailFirstOutputMs({ first_output_ms: 0 })).toBe(0)
    expect(vm.latencyTooltipNote(null)).toBeNull()
    expect(vm.latencyTooltipNote(baseRow({ first_output_kind: 'text', first_output_ms: 50, first_token_ms: 100 }))).toBe('usage.latencyMixedModalityHint')
    expect(vm.latencyTooltipNote(baseRow({ first_output_kind: 'text', first_output_ms: 100, first_token_ms: 100 }))).toBeNull()
    expect(vm.latencyTooltipNote(baseRow({ first_output_kind: 'tool', first_token_ms: 100 }))).toBe('usage.latencyNonTextFirstHint')
    expect(vm.durationTextClass({ duration_ms: null })).toBe('surface-muted')
    expect(vm.primaryFirstByteTextClass({ first_byte_ms: null })).toBe('surface-muted')
    expect(vm.latencyBarClasses({ duration_ms: null })).toBe('bg-gray-300 dark:bg-gray-600')
    expect(Array.isArray(vm.latencyBarClasses(baseRow({ duration_ms: 1000, first_byte_ms: 10 })))).toBe(true)
    expect(typeof vm.latencyBarClasses(baseRow({ duration_ms: 1000, first_byte_ms: null }))).toBe('string')
    expect(vm.hasReasoningEffortMapping({ reasoning_effort: ' high ', upstream_reasoning_effort: 'high' })).toBe(false)
    expect(vm.hasReasoningEffortMapping({ reasoning_effort: ' high ', upstream_reasoning_effort: 'low' })).toBe(true)
    expect(vm.sentUpstreamModel({ upstream_model: ' up ', model: 'm' })).toBe('up')
    expect(vm.sentUpstreamModel({ upstream_model: '', model: ' m ' })).toBe('m')
    expect(vm.isLikelyModelVariant({ model: 'gpt-5', upstream_response_model: 'gpt-5-2026-01-01' })).toBe(true)
    expect(vm.isLikelyModelVariant({ model: 'gpt-5', upstream_response_model: 'other' })).toBe(false)
    expect(vm.isLikelyModelVariant({})).toBe(false)
  })
})
