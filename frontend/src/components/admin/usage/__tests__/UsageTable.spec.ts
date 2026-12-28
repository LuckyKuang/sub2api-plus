const ipGeoMocks = vi.hoisted(() => ({
  getEntry: vi.fn(() => ({ status: 'idle' as const })),
  fetchOne: vi.fn(),
}))

const appStoreMocks = vi.hoisted(() => ({
  showSuccess: vi.fn(),
  showError: vi.fn(),
}))

vi.mock('@/utils/ipGeoLookup', () => ipGeoMocks)
vi.mock('@/stores/app', () => ({ useAppStore: () => appStoreMocks }))

import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'

import en from '@/i18n/locales/en/admin/resources'
import zh from '@/i18n/locales/zh/admin/resources'
import UsageTable from '../UsageTable.vue'

let locale: 'en' | 'zh' = 'en'
const localizedMessages: Record<'en' | 'zh', Record<string, string>> = {
  en: {
    'admin.usage.longContext': en.usage.longContext,
    'admin.usage.longContextPricingTooltip': en.usage.longContextPricingTooltip,
  },
  zh: {
    'admin.usage.longContext': zh.usage.longContext,
    'admin.usage.longContextPricingTooltip': zh.usage.longContextPricingTooltip,
  },
}

const messages: Record<string, string> = {
  'usage.outputTps': 'Output TPS',
  'usage.ingress': 'Ingress',
  'usage.inbound': 'Inbound',
  'usage.upstream': 'Upstream',
  'usage.reasoningEffort': 'Reasoning effort',
  'usage.fastStateLabel': 'Fast',
  'admin.usage.userDeletedBadge': 'Deleted',
  'usage.costDetails': 'Cost Breakdown',
  'usage.serviceTier': 'Service tier',
  'usage.serviceTierPriority': 'Fast',
  'usage.serviceTierStandard': 'Standard',
  'usage.serviceTierFlex': 'Flex',
  'usage.serviceTierUltrafast': 'Ultra Fast',
  'usage.cacheTtlOverriddenLabel': 'TTL Override',
  'usage.cacheTtlOverridden5m': 'Billed as 5m',
  'usage.cacheTtlOverridden1h': 'Billed as 1h',
  'admin.usage.inputCost': 'Input Cost',
  'admin.usage.outputCost': 'Output Cost',
  'admin.usage.cacheCreationCost': 'Cache Creation Cost',
  'admin.usage.cacheReadCost': 'Cache Read Cost',
  'usage.inputTokenPrice': 'Input price',
  'usage.outputTokenPrice': 'Output price',
  'usage.perMillionTokens': '/ 1M tokens',
  'admin.usage.inboundEvidence': '入站',
  'admin.usage.outboundEvidence': '出站',
  'admin.usage.outboundNativeEvidence': '出站(原生)',
  'admin.usage.outboundBridgeEvidence': '出站(CLI 桥)',
  'admin.usage.outboundCLITaskEvidence': 'CLI 任务（仅进程证据，无 Wire UA）',
  'admin.usage.outboundUserAgentMissing': 'UA 未记录',
  'admin.usage.outboundNotRecorded': '未记录出站证据',
  'admin.usage.outboundOriginator': '客户端标识',
  'admin.usage.outboundClientVersion': '客户端版本',
  'admin.usage.outboundCliVersion': 'CLI 版本',
  'admin.usage.outboundTier': '出站 tier',
  'admin.usage.outboundTierUndeclared': '未声明',
  'admin.usage.outboundTierUnknown': '未知',
  'admin.usage.serviceTierRequest': '请求',
  'admin.usage.serviceTierResponse': '响应',
  'admin.usage.serviceTierUnrecorded': '未记录',
  'admin.usage.serviceTierUnspecified': '未指定',
  'admin.usage.serviceTierNotReturned': '未返回',
  'usage.rate': 'Rate',
  'usage.accountMultiplier': 'Account rate',
  'usage.original': 'Original',
  'usage.userBilled': 'User billed',
  'usage.accountBilled': 'Account billed',
  'usage.imageUnit': ' images',
  'usage.imageCount': 'Image count',
  'usage.imageBillingSize': 'Billing size',
  'usage.imageInputSize': 'Input size',
  'usage.imageOutputSize': 'Output size',
  'usage.imageSizeSource': 'Size source',
  'usage.imageSizeBreakdown': 'Size breakdown',
  'usage.imageSizeSourceOutput': 'Upstream output',
  'usage.imageSizeSourceInput': 'Request input',
  'usage.imageSizeSourceDefault': 'Default billing tier',
  'usage.imageSizeSourceLegacy': 'Legacy record',
  'usage.imageSizeSourceMissing': 'Not recorded',
  'usage.imageSizeNotRecorded': 'not recorded',
  'usage.imageSizeLegacyUnstandardized': 'legacy unstandardized',
  'usage.imageSizeUnknown': 'unknown',
  'usage.imageUnitPrice': 'Per-image price',
  'usage.imageTotalPrice': 'Image total price',
	'usage.latencyFirstByte': 'First Byte',
  'usage.latencyFirstByteUnavailable': 'First byte was not observed',
  'usage.latencyFirstToken': 'First Token',
	'usage.latencyLegacyFirstEvent': 'First Event (Legacy)',
	'usage.latencyFirstOutput': 'First Output',
	'usage.latencyFirstOutputKind': 'First Output Kind',
	'usage.latencyOutputKindText': 'Text',
	'usage.latencyFirstImage': 'First Image Data',
	'usage.latencyFirstAudio': 'First Audio Data',
	'usage.latencyFirstReasoning': 'First Reasoning',
	'usage.latencyFirstTool': 'First Tool Output',
	'usage.latencyDetails': 'Latency Details',
	'usage.latencyLegacyFirstEventHint': 'Legacy first event; not comparable to strict first-token TTFT.',
	'usage.latencyMediaOnlyHint': 'Media first output only; no strict first-token sample.',
	'usage.latencyMixedModalityHint': 'First output and first token differ; an earlier non-text or aggregate output arrived first.',
	'usage.latencyNonTextFirstHint': 'First token-like output was reasoning or a tool call, not necessarily final answer text.',
	'usage.latencyDuration': 'Total',
	'usage.latencyTps': 'TPS',
		'usage.latencyLastToken': 'Last Token',
		'usage.timingUnavailableHistorical': 'Verified first-token timing was not collected',
		'usage.timingUnavailableLive': 'Live session summary has no token-generation timing',
		'usage.timingUnavailableCompaction': 'Compaction result has no observable token deltas',
		'usage.timingUnavailableNoTokens': 'No billed text tokens or generation timing observed',
		'usage.averageTpsIncomplete': 'Incomplete request; average uses the recorded partial output and duration',
		'usage.timingUnavailableNoTextTokens': 'No applicable non-media output tokens',
		'usage.incomplete': 'Incomplete',
		'usage.incompleteHint': 'The request ended before a complete terminal result.',
		'usage.clientDisconnected': 'Client disconnected',
		'usage.clientDisconnectedHint': 'The client disconnected after upstream acceptance.',
		'usage.stream': 'Stream',
		'usage.sync': 'Sync',
		'usage.nativeCompactionV2': 'Compaction',
  'admin.usage.billingModeToken': 'Token',
  'admin.usage.billingModePerRequest': 'Per request',
  'admin.usage.billingModeImage': 'Image',
	'admin.usage.requestIdCopied': 'Request ID copied',
	'admin.usage.userAgentCopied': 'User-Agent copied',
	'keys.copied': 'Copied',
	'keys.copyToClipboard': 'Copy to clipboard',
	'common.copyFailed': 'Copy failed',
	'usage.requestedModel': 'Requested',
	'usage.sentUpstreamModel': 'Sent upstream',
	'usage.upstreamResponseModel': 'Upstream response',
	'usage.modelVariant': 'Possible version variant',
	'usage.modelMismatch': 'Different model',
}

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string) => localizedMessages[locale][key] ?? messages[key] ?? key,
    }),
  }
})

const DataTableStub = {
  props: ['data', 'columns'],
  template: `
    <div>
      <div v-for="row in data" :key="row.request_id" :data-request-id="row.request_id">
        <slot v-if="columns.some(col => col.key === 'endpoint')" name="cell-endpoint" :row="row" />
        <slot v-if="columns.some(col => col.key === 'service_tier')" name="cell-service_tier" :row="row" />
        <slot name="cell-model" :row="row" :value="row.model" />
        <slot name="cell-billing_mode" :row="row" />
        <slot name="cell-tokens" :row="row" />
        <slot name="cell-cost" :row="row" />
        <slot name="cell-latency" :row="row" />
        <slot name="cell-session_id" :row="row" />
        <slot name="cell-request_id" :row="row" />
        <slot name="cell-user_agent" :row="row" />
      </div>
    </div>
  `,
}

const baseImageRow = {
  timing_version: 1,
  request_id: 'req-admin-image',
  model: 'gpt-image-2',
  actual_cost: 0.4,
  total_cost: 0.4,
  account_rate_multiplier: 1,
  rate_multiplier: 1,
  service_tier: null,
  input_cost: 0,
  output_cost: 0,
  cache_creation_cost: 0,
  cache_read_cost: 0,
  input_tokens: 0,
  output_tokens: 0,
  image_output_tokens: 0,
  audio_output_tokens: 0,
  is_complete: true,
  last_token_ms: null,
  cache_creation_tokens: 0,
  cache_read_tokens: 0,
  cache_creation_5m_tokens: 0,
  cache_creation_1h_tokens: 0,
  cache_ttl_overridden: false,
  billing_mode: 'image',
  image_count: 2,
  image_size: '2K',
  image_input_size: null,
  image_output_size: null,
  image_size_source: null,
  image_size_breakdown: null,
}

describe('usage endpoint column', () => {
  it.each([true, false])('shows the request domain and historical fallback with upstream visibility %s', (showUpstreamEndpoint) => {
    const wrapper = mount(UsageTable, {
      props: {
        showUpstreamEndpoint,
        data: [
          { ...baseImageRow, inbound_domain: 'a.demo.com', inbound_endpoint: '/v1/images', upstream_endpoint: '/upstream' },
          { ...baseImageRow, request_id: 'historical', inbound_endpoint: '/v1/images' },
        ],
        columns: [{ key: 'endpoint', label: 'Endpoints' }],
      },
      global: { stubs: { DataTable: DataTableStub, EmptyState: true, Icon: true, Teleport: true } },
    })
    const current = wrapper.get('[data-request-id="req-admin-image"]').text()
    expect(current).toContain('Ingress:a.demo.com')
    expect(current).toContain('Inbound:/v1/images')
    expect(current.includes('Upstream:/upstream')).toBe(showUpstreamEndpoint)
    const historical = wrapper.get('[data-request-id="historical"]').text()
    expect(historical).toContain('—')
    expect(historical).toContain('/v1/images')
    expect(historical).not.toContain('a.demo.com')
    wrapper.unmount()
  })
})

describe('user UsageTable model metadata', () => {
  it.each([
    { platform: 'openai', value: true, visible: true },
    { platform: 'openai', value: false, visible: false },
    { platform: 'openai', value: null, visible: false },
    { platform: 'openai', value: undefined, visible: false },
    { platform: 'anthropic', value: true, visible: false },
    { platform: undefined, value: true, visible: false },
  ])('shows Fast only for an enabled OpenAI request ($platform/$value)', ({ platform, value, visible }) => {
    const wrapper = mount(UsageTable, {
      props: {
        modelMetadata: true,
        showAccountBilling: false,
        data: [{ ...baseImageRow, model: 'requested-model', reasoning_effort: 'high', effective_platform: platform, request_fast_enabled: value }],
        columns: [{ key: 'model', label: 'Model' }, { key: 'cost', label: 'Cost' }],
      },
      global: { stubs: { DataTable: DataTableStub, EmptyState: true, Icon: true, Teleport: true } },
    })
    const metadata = wrapper.get('[data-testid="usage-model-metadata"]')
    expect(metadata.text()).toContain('High')
    expect(metadata.find('[data-testid="usage-fast-badge"]').exists()).toBe(visible)
    if (visible) expect(metadata.get('[data-testid="usage-fast-badge"]').text()).toBe('Fast')
    expect(metadata.element.previousElementSibling?.textContent).toBe('requested-model')
    expect(wrapper.find('[data-testid="service-tier-cell"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('$0.4')
    wrapper.unmount()
  })
  it('keeps existing model mappings and incomplete diagnostics with user metadata enabled', () => {
    const wrapper = mount(UsageTable, {
      props: {
        modelMetadata: true,
        data: [{ ...baseImageRow, model: 'requested-model', model_mapping_chain: 'requested-model→mapped-model', reasoning_effort: 'max', upstream_reasoning_effort: 'xhigh', is_complete: false }],
        columns: [{ key: 'model', label: 'Model' }],
      },
      global: { stubs: { DataTable: DataTableStub, EmptyState: true, Icon: true, Teleport: true } },
    })
    expect(wrapper.text()).toContain('requested-model')
    expect(wrapper.text()).toContain('mapped-model')
    expect(wrapper.get('[data-testid="usage-model-metadata"]').text()).toContain('Max ↳ XHigh')
    expect(wrapper.get('[data-testid="usage-incomplete-badge"]').text()).toBe('Incomplete')
  })
  it('leaves the shared admin table without user metadata by default', () => {
    const wrapper = mount(UsageTable, {
      props: { data: [{ ...baseImageRow, request_fast_enabled: true }], columns: [{ key: 'model', label: 'Model' }] },
      global: { stubs: { DataTable: DataTableStub, EmptyState: true, Icon: true, Teleport: true } },
    })
    expect(wrapper.find('[data-testid="usage-model-metadata"]').exists()).toBe(false)
  })
})

describe('admin UsageTable tooltip', () => {
  it('shows the two OpenAI cache-write buckets without Anthropic lifetime labels', async () => {
    const row = { ...baseImageRow, image_count: 0, billing_mode: 'token', cache_creation_tokens: 2399, cache_creation_30m_tokens: 9, cache_creation_12h_tokens: 2390 }
    const wrapper = mount(UsageTable, {
      props: { data: [row], loading: false, columns: [] },
      global: { stubs: { DataTable: DataTableStub, EmptyState: true, Icon: true, Teleport: true } },
    })
    try {
      await wrapper.find('.group.relative').trigger('mouseenter')
      await nextTick()
      const text = wrapper.get('.fixed').text()
      expect(text).toContain('30m')
      expect(text).toContain('12h')
      expect(text).toContain('2,390')
      expect(text).not.toContain('5m')
      expect(text).not.toMatch(/\b1h\b/)
    } finally {
      wrapper.unmount()
    }
  })

  it.each([
    ['fast', 'Fast'],
    ['priority', 'Fast'],
    ['default', 'Standard'],
    ['standard', 'Standard'],
    ['flex', 'Flex'],
    ['ultrafast', 'Ultra Fast'],
    ['provider-tier', 'provider-tier'],
    [null, 'Standard'],
    [undefined, 'Standard'],
  ])('shows upstream-compatible service tier %s beside the rate', async (serviceTier, label) => {
    const row = { ...baseImageRow, image_count: 0, billing_mode: 'token', service_tier: serviceTier }
    const wrapper = mount(UsageTable, {
      props: { data: [row], loading: false, columns: [] },
      global: { stubs: { DataTable: DataTableStub, EmptyState: true, Icon: true, Teleport: true } },
    })
    try {
      await wrapper.get('[data-testid="cost-details-trigger"]').trigger('mouseenter')
      await nextTick()
      const line = wrapper.get('[data-testid="billing-service-tier"]')
      expect(line.text()).toContain('Service tier')
      expect(line.text()).toContain(label)
    } finally {
      wrapper.unmount()
    }
  })

  it.each([
    ['5m', 10, 0, 'R-5m', 'Billed as 5m'],
    ['1h', 0, 10, 'R-1H', 'Billed as 1h'],
  ] as const)('labels the %s cache TTL override target', async (_ttl, cache5m, cache1h, badge, billingLabel) => {
    const row = {
      ...baseImageRow,
      image_count: 0,
      billing_mode: 'token',
      cache_creation_tokens: 10,
      cache_creation_5m_tokens: cache5m,
      cache_creation_1h_tokens: cache1h,
      cache_ttl_overridden: true,
    }
    const wrapper = mount(UsageTable, {
      props: { data: [row], loading: false, columns: [] },
      global: { stubs: { DataTable: DataTableStub, EmptyState: true, Icon: true, Teleport: true } },
    })
    try {
      await wrapper.find('.group.relative').trigger('mouseenter')
      await nextTick()
      const text = wrapper.get('.fixed').text()
      expect(text).toContain(`TTL Override ${badge}`)
      expect(text).toContain(billingLabel)
    } finally {
      wrapper.unmount()
    }
  })
  it('shows output TPS in the latency cell using total duration', () => {
    const row = { ...baseImageRow, image_count: 0, billing_mode: 'token', output_tokens: 1000, duration_ms: 20_000, first_token_ms: 10_000 }
    const wrapper = mount(UsageTable, {
      props: {
        data: [row, { ...row, request_id: 'no-duration', duration_ms: null }, { ...row, request_id: 'image', image_count: 1 }],
        loading: false,
        columns: [{ key: 'latency', label: 'Latency' }],
      },
      global: { stubs: { DataTable: DataTableStub, EmptyState: true, Icon: true, Teleport: true } },
    })
    // An image count alone does not invalidate billed non-media output tokens.
    expect(wrapper.findAll('[data-testid="latency-tps"]').map(cell => cell.text())).toEqual(['50 tok/s', '-', '50 tok/s'])
    expect(wrapper.text()).toContain('TPS')
  })

  beforeEach(() => {
    locale = 'en'
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      top: 20,
      left: 20,
      right: 120,
      bottom: 40,
      width: 100,
      height: 20,
      toJSON: () => ({}),
    } as DOMRect)
  })

	it('shows an incomplete usage badge only for explicitly incomplete records', () => {
		const wrapper = mount(UsageTable, {
			props: {
				data: [
					{ ...baseImageRow, request_id: 'req-incomplete', is_complete: false },
					{ ...baseImageRow, request_id: 'req-complete', is_complete: true },
				],
				loading: false,
				columns: [{ key: 'model', label: 'Model' }],
			},
			global: { stubs: { DataTable: DataTableStub, Icon: true } },
		})

		expect(wrapper.findAll('[data-testid="usage-incomplete-badge"]')).toHaveLength(1)
		expect(wrapper.get('[data-testid="usage-incomplete-badge"]').text()).toBe('Incomplete')
	})

	it('distinguishes a client disconnect from a generic incomplete record', () => {
		const wrapper = mount(UsageTable, {
			props: {
				data: [{
					...baseImageRow,
					request_id: 'req-client-disconnected',
					is_complete: false,
					completion_status: 'client_disconnected',
					usage_source: 'partial',
				}],
				loading: false,
				columns: [{ key: 'model', label: 'Model' }],
			},
			global: { stubs: { DataTable: DataTableStub, Icon: true } },
		})

		const badge = wrapper.get('[data-testid="usage-incomplete-badge"]')
		expect(badge.text()).toBe('Client disconnected')
		expect(badge.attributes('title')).toBeUndefined()
	})

  it('shows the original session ID and marks missing values with a dash', () => {
    const wrapper = mount(UsageTable, {
      props: {
        data: [
          { ...baseImageRow, request_id: 'req-session-present', session_id: '=audit-session-001' },
          { ...baseImageRow, request_id: 'req-session-absent', session_id: null },
        ],
        loading: false,
        columns: [{ key: 'session_id', label: 'Session ID' }],
      },
      global: {
        stubs: {
          DataTable: DataTableStub,
          EmptyState: true,
          Icon: true,
          Teleport: true,
        },
      },
    })

    const sessionID = wrapper.get('[data-testid="usage-session-id"]')
    expect(sessionID.text()).toBe('=audit-session-001')
    expect(sessionID.attributes('title')).toBe('=audit-session-001')
    expect(wrapper.text()).toContain('-')
  })

  it('uses independent first-byte values while preserving token and modality details', async () => {
    const rows = [
      {
        ...baseImageRow,
        request_id: 'req-latency-token',
        first_byte_ms: 25,
        first_token_ms: 120,
        first_output_ms: 40,
        first_output_kind: 'image',
        duration_ms: 500,
      },
      {
        ...baseImageRow,
        request_id: 'req-latency-image',
        first_token_ms: null,
        first_output_ms: 75,
        first_output_kind: 'image',
        duration_ms: 600,
      },
      {
        ...baseImageRow,
        request_id: 'req-latency-audio',
        first_token_ms: null,
        first_output_ms: 80,
        first_output_kind: 'audio',
        duration_ms: 700,
      },
      {
        ...baseImageRow,
        request_id: 'req-latency-reasoning',
        first_byte_ms: 0,
        first_token_ms: 85,
        first_output_ms: 85,
        first_output_kind: 'reasoning',
        duration_ms: 750,
      },
      {
        ...baseImageRow,
        request_id: 'req-latency-tool',
        first_byte_ms: 65,
        first_token_ms: 88,
        first_output_ms: 88,
        first_output_kind: 'tool',
        duration_ms: 760,
      },
      {
        ...baseImageRow,
        request_id: 'req-latency-text-metadata',
        first_token_ms: 120,
        first_output_ms: 40,
        first_output_kind: 'text',
        duration_ms: 780,
      },
      {
        ...baseImageRow,
        request_id: 'req-latency-aggregate',
        first_token_ms: null,
        first_output_ms: 90,
        first_output_kind: 'text',
        duration_ms: 800,
      },
      {
        ...baseImageRow,
        request_id: 'req-latency-legacy',
        first_token_ms: 55,
        first_output_ms: null,
        first_output_kind: null,
        timing_version: 0,
        duration_ms: 900,
      },
      {
        ...baseImageRow,
        request_id: 'req-latency-plain-text',
        first_token_ms: 100,
        first_output_ms: 100,
        first_output_kind: 'text',
        duration_ms: 1_000,
      },
    ]

    const wrapper = mount(UsageTable, {
      props: { data: rows, loading: false, columns: [] },
      global: {
        stubs: {
          DataTable: DataTableStub,
          EmptyState: true,
          Icon: true,
          Teleport: true,
        },
      },
    })

    const text = wrapper.text()
    // docs/USAGE_TIMING.md: first byte is independent, zero is valid, historical token times never fill missing bytes.
    expect(text).toContain('First Byte 25ms')
    expect(text).toContain('First Byte 0ms')
    expect(text).toContain('First Byte 65ms')
    expect(text).not.toContain('First Event (Legacy)')
    expect(text).not.toContain('55ms')
    expect(text).not.toContain('First Image Data')
    expect(text).not.toContain('First Audio Data')
    expect(text).not.toContain('First Reasoning')
    expect(text).not.toContain('First Tool Output')

    const values = wrapper.findAll('[data-testid="first-latency-value"]')
    expect(values[0].text()).toBe('25ms')
    expect(values[0].classes()).toContain('text-emerald-600')
    expect(values[1].text()).toBe('-')
    expect(values[7].text()).toBe('-')

    const triggers = wrapper.findAll('[data-testid="latency-details-trigger"]')
    // The pure-text row also explains why its zero-output average is unavailable.
    expect(triggers).toHaveLength(9)

    await triggers[0].trigger('mouseenter')
    await nextTick()
    const tooltip = wrapper.get('[data-testid="latency-details-tooltip"]')
    expect(tooltip.text()).toContain('Latency Details')
    expect(tooltip.text()).toContain('First Output Kind')
    expect(tooltip.text()).toContain('First Image Data')
    expect(tooltip.text()).toContain('40ms')
    expect(tooltip.text()).toContain('First Token')
    expect(tooltip.text()).toContain('120ms')
    expect(tooltip.text()).toContain('First output and first token differ')
  })

  it('colors first-byte latency independently from slow token output and retains plain-text details', async () => {
    // docs/USAGE_TIMING.md: fast upstream bytes may precede slow strict tokens.
    const row = { ...baseImageRow, first_byte_ms: 1200, first_token_ms: 45000, last_token_ms: 50000, first_output_ms: 45000, first_output_kind: 'text', duration_ms: 55000 }
    const wrapper = mount(UsageTable, {
      props: { data: [row], loading: false, columns: [] },
      global: { stubs: { DataTable: DataTableStub, EmptyState: true, Icon: true, Teleport: true } },
    })
    expect(wrapper.get('[data-testid="first-latency-value"]').text()).toBe('1.20s')
    expect(wrapper.get('[data-testid="first-latency-value"]').classes()).toContain('text-emerald-600')
    expect(wrapper.get('[data-testid="latency-bar"]').classes()).toContain('from-emerald-500')
    expect(wrapper.get('[data-testid="latency-bar"]').classes()).not.toContain('from-orange-500')
    await wrapper.get('[data-testid="latency-details-trigger"]').trigger('mouseenter')
    const detail = wrapper.get('[data-testid="latency-details-tooltip"]')
    expect(detail.text()).toContain('First Byte')
    expect(detail.text()).toContain('First Token')
    expect(detail.text()).toContain('45.00s')
    expect(detail.text()).toContain('Last Token')
    expect(detail.text()).toContain('50.00s')
  })

  it('keeps very low positive TPS visible and excludes compaction-only results', () => {
    const row = { ...baseImageRow, request_type: 'stream', stream: true, first_output_kind: 'text', first_token_ms: 100, last_token_ms: 120000, duration_ms: 120500, output_tokens: 1 }
    const wrapper = mount(UsageTable, {
      props: {
        data: [row, { ...row, request_id: 'billed-compaction', first_output_kind: 'compaction', first_token_ms: null, last_token_ms: null, output_tokens: 100 }],
        loading: false,
        columns: [{ key: 'latency', label: 'Latency' }],
      },
      global: { stubs: { DataTable: DataTableStub, Pagination: true, EmptyState: true, Icon: true, Teleport: true } },
    })
    expect(wrapper.findAll('[data-testid="latency-tps"]').map(node => node.text())).toEqual(['0.0083 tok/s', '-'])
    wrapper.unmount()
  })

  it('explains incomplete averages in the main cell and detail tooltip', async () => {
    const row = { ...baseImageRow, request_type: 'stream', stream: true, first_output_kind: 'text', first_output_ms: 100, first_token_ms: 100, duration_ms: 1_000, output_tokens: 20, is_complete: false }
    const wrapper = mount(UsageTable, {
      props: { data: [row], loading: false, columns: [{ key: 'latency', label: 'Latency' }] },
      global: { stubs: { DataTable: DataTableStub, Pagination: true, EmptyState: true, Icon: true, Teleport: true } },
    })
    expect(wrapper.get('[data-testid="latency-tps"]').text()).toBe('20 tok/s')
    await wrapper.get('[data-testid="latency-details-trigger"]').trigger('mouseenter')
    expect(wrapper.get('[data-testid="latency-tps-note"]').text()).toBe(messages['usage.averageTpsIncomplete'])
    wrapper.unmount()
  })

  it('shows the same request-average TPS definition across transports and modalities', () => {
    const rows = [
      {
        ...baseImageRow,
        request_id: 'req-tps-stream',
        request_type: 'stream',
        stream: true,
        billing_mode: 'token',
        image_count: 0,
        output_tokens: 375,
        image_output_tokens: 0,
        first_token_ms: 721,
        last_token_ms: 10_860,
        first_output_ms: 721,
        first_output_kind: 'text',
        duration_ms: 10_860,
      },
      {
        ...baseImageRow,
        request_id: 'req-tps-websocket',
        request_type: 'ws_v2',
        stream: true,
        billing_mode: 'token',
        image_count: 0,
        output_tokens: 50,
        image_output_tokens: 0,
        first_token_ms: 1_000,
        last_token_ms: 2_000,
        first_output_ms: 1_000,
        first_output_kind: 'text',
        duration_ms: 2_000,
      },
      {
        ...baseImageRow,
        request_id: 'req-tps-mixed-image',
        request_type: 'stream',
        stream: true,
        billing_mode: 'token',
        image_count: 1,
        output_tokens: 105,
        image_output_tokens: 5,
        first_token_ms: 100,
        last_token_ms: 1_100,
        first_output_ms: 40,
        first_output_kind: 'image',
        duration_ms: 1_100,
      },
      {
        ...baseImageRow,
        request_id: 'req-tps-mixed-audio',
        request_type: 'stream',
        stream: true,
        billing_mode: 'token',
        image_count: 0,
        output_tokens: 150,
        audio_output_tokens: 50,
        first_token_ms: 100,
        last_token_ms: 1_100,
        first_output_ms: 20,
        first_output_kind: 'audio',
        duration_ms: 1_100,
      },
      {
        ...baseImageRow,
        request_id: 'req-tps-incomplete',
        request_type: 'stream',
        stream: true,
        output_tokens: 100,
        first_token_ms: 100,
        last_token_ms: 1_100,
        first_output_ms: 100,
        first_output_kind: 'text',
        is_complete: false,
        duration_ms: 1_100,
      },
      {
        ...baseImageRow,
        request_id: 'req-tps-unknown-completion',
        request_type: 'stream',
        stream: true,
        output_tokens: 100,
        first_token_ms: 100,
        last_token_ms: 1_100,
        first_output_ms: 100,
        first_output_kind: 'text',
        is_complete: null,
        duration_ms: 1_100,
      },
      {
        ...baseImageRow,
        request_id: 'req-tps-sync',
        request_type: 'sync',
        stream: false,
        output_tokens: 100,
        first_token_ms: 100,
        last_token_ms: 1_000,
        first_output_ms: 100,
        first_output_kind: 'text',
        duration_ms: 1_000,
      },
      {
        ...baseImageRow,
        request_id: 'req-tps-legacy',
        request_type: 'stream',
        stream: true,
        output_tokens: 100,
        first_token_ms: 100,
        last_token_ms: 1_000,
        first_output_ms: null,
        first_output_kind: null,
        timing_version: 0,
        duration_ms: 1_000,
      },
      {
        ...baseImageRow,
        request_id: 'req-tps-zero-window',
        request_type: 'stream',
        stream: true,
        output_tokens: 100,
        first_token_ms: 100,
        last_token_ms: 100,
        first_output_ms: 100,
        first_output_kind: 'text',
        duration_ms: 100,
      },
      {
        ...baseImageRow,
        request_id: 'req-tps-image-only',
        request_type: 'stream',
        stream: true,
        output_tokens: 5,
        image_output_tokens: 5,
        first_token_ms: 100,
        last_token_ms: 1_000,
        first_output_ms: 40,
        first_output_kind: 'image',
        duration_ms: 1_000,
      },
      {
        ...baseImageRow,
        request_id: 'req-tps-missing-last',
        request_type: 'stream',
        stream: true,
        output_tokens: 100,
        first_token_ms: 100,
        last_token_ms: null,
        first_output_ms: 100,
        first_output_kind: 'text',
        duration_ms: 1_100,
      },
      {
        // 100 output tokens / 250ms total duration = 400
        ...baseImageRow,
        request_id: 'req-tps-short-generation',
        request_type: 'stream',
        stream: true,
        output_tokens: 100,
        first_token_ms: 100,
        last_token_ms: 250,
        first_output_ms: 100,
        first_output_kind: 'text',
        duration_ms: 250,
      },
      {
        // 7 output tokens / 1100ms total duration = 6.4
        ...baseImageRow,
        request_id: 'req-tps-few-tokens',
        request_type: 'stream',
        stream: true,
        output_tokens: 7,
        image_output_tokens: 0,
        first_token_ms: 100,
        last_token_ms: 1_100,
        first_output_ms: 100,
        first_output_kind: 'text',
        duration_ms: 1_100,
      },
      {
        // 1000 tokens / 600ms total duration = 1666.7
        ...baseImageRow,
        request_id: 'req-tps-unrealistically-high',
        request_type: 'stream',
        stream: true,
        output_tokens: 1_000,
        image_output_tokens: 0,
        first_token_ms: 100,
        last_token_ms: 600,
        first_output_ms: 100,
        first_output_kind: 'text',
        duration_ms: 600,
      },
      {
        // 8 tokens / 10100ms total duration = 0.8
        ...baseImageRow,
        request_id: 'req-tps-below-one',
        request_type: 'stream',
        stream: true,
        output_tokens: 8,
        image_output_tokens: 0,
        first_token_ms: 100,
        last_token_ms: 10_100,
        first_output_ms: 100,
        first_output_kind: 'text',
        duration_ms: 10_100,
      },
      {
        // 8 tokens / 400ms total duration = 20
        ...baseImageRow,
        request_id: 'req-tps-min-gates-pass',
        request_type: 'stream',
        stream: true,
        output_tokens: 8,
        image_output_tokens: 0,
        first_token_ms: 100,
        last_token_ms: 400,
        first_output_ms: 100,
        first_output_kind: 'text',
        duration_ms: 400,
      },
      {
        // 150 * 1000 / 400 = 375
        ...baseImageRow,
        request_id: 'req-tps-mid-band',
        request_type: 'stream',
        stream: true,
        output_tokens: 150,
        image_output_tokens: 0,
        first_token_ms: 100,
        last_token_ms: 400,
        first_output_ms: 100,
        first_output_kind: 'text',
        duration_ms: 400,
      },
      {
        // 300 * 1000 / 400 = 750
        ...baseImageRow,
        request_id: 'req-tps-max-boundary',
        request_type: 'stream',
        stream: true,
        output_tokens: 300,
        image_output_tokens: 0,
        first_token_ms: 100,
        last_token_ms: 400,
        first_output_ms: 100,
        first_output_kind: 'text',
        duration_ms: 400,
      },
    ]

    const wrapper = mount(UsageTable, {
      props: { data: rows, loading: false, columns: [] },
      global: {
        stubs: {
          DataTable: DataTableStub,
          EmptyState: true,
          Icon: true,
          Teleport: true,
        },
      },
    })

    const tpsNodes = wrapper.findAll('[data-testid="latency-tps"]')
    expect(tpsNodes.map((node) => node.text())).toEqual([
      '34.5 tok/s',
      '25 tok/s',
      '90.9 tok/s',
      '90.9 tok/s',
      '90.9 tok/s',
      '90.9 tok/s',
      '100 tok/s',
      '100 tok/s',
      '1000 tok/s',
      '-',
      '90.9 tok/s',
      '400 tok/s',
      '6.4 tok/s',
      '1667 tok/s',
      '0.8 tok/s',
      '20 tok/s',
      '375 tok/s',
      '750 tok/s',
    ])
    // Approved UI contract: TPS has no formula/native tooltip obscuring latency details.
    expect(tpsNodes.every(node => node.attributes('title') == null)).toBe(true)
    expect(wrapper.find('[title*="tokens per second"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('First Byte -Total10.86sTPS34.5 tok/s')
    expect(wrapper.text()).toContain('First Byte -Total1.10sTPS90.9 tok/s')
    expect(wrapper.text()).not.toContain('First Image Data')
    expect(wrapper.text()).not.toContain('First Audio Data')
  })

  it('renders missing duration and media first output with neutral latency styles', () => {
    const wrapper = mount(UsageTable, {
      props: {
        data: [{
          ...baseImageRow,
          request_id: 'req-latency-null-duration',
          first_token_ms: null,
          first_output_ms: 75,
          first_output_kind: 'image',
          duration_ms: null,
        }],
        loading: false,
        columns: [],
      },
      global: {
        stubs: {
          DataTable: DataTableStub,
          EmptyState: true,
          Icon: true,
          Teleport: true,
        },
      },
    })

    expect(wrapper.get('[data-testid="first-latency-value"]').text()).toBe('-')
    // docs/UI_INTERACTION.md: missing timing remains neutral with readable glass-surface text.
    expect(wrapper.get('[data-testid="first-latency-value"]').classes()).toContain('surface-muted')
    expect(wrapper.get('[data-testid="latency-bar"]').classes()).toContain('bg-gray-300')
    expect(wrapper.get('[data-testid="latency-duration"]').classes()).toContain('surface-muted')
    expect(wrapper.get('[data-testid="latency-duration"]').text()).toBe('-')
    expect(wrapper.find('[data-testid="latency-details-trigger"]').exists()).toBe(true)
  })

  it.each([
    ['en', 'Long context', 'Long-context pricing was applied. Input and output rates depend on the pricing tier, not a uniform multiplier.'],
    ['zh', '长上下文', '已应用长上下文计费。输入和输出费率取决于定价档位，并非统一倍率。'],
  ] as const)('marks only applied long-context billing with localized text in %s', (language, label, tooltip) => {
    locale = language
    const wrapper = mount(UsageTable, {
      props: {
        data: [
          {
            ...baseImageRow,
            request_id: 'req-long-context-enabled',
            long_context_billing_applied: true,
          },
          {
            ...baseImageRow,
            request_id: 'req-long-context-disabled',
            long_context_billing_applied: false,
          },
          {
            ...baseImageRow,
            request_id: 'req-long-context-absent',
          },
        ],
        loading: false,
        columns: [],
      },
      global: {
        stubs: {
          DataTable: DataTableStub,
          EmptyState: true,
          Icon: true,
          Teleport: true,
        },
      },
    })

    expect(wrapper.findAll('[data-testid="long-context-billing-marker"]')).toHaveLength(1)
    const marker = wrapper.get('[data-request-id="req-long-context-enabled"] [data-testid="long-context-billing-marker"]')
    expect(marker.text()).toBe(label)
    expect(marker.attributes('title')).toBe(tooltip)
    expect(wrapper.find('[data-request-id="req-long-context-disabled"] [data-testid="long-context-billing-marker"]').exists()).toBe(false)
    expect(wrapper.find('[data-request-id="req-long-context-absent"] [data-testid="long-context-billing-marker"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('x2')
  })

  it('keeps the request type badge and adds a separate badge only for native compaction rows', () => {
    const DataTableStreamStub = {
      props: ['data'],
      template: `
        <div>
          <div v-for="row in data" :key="row.request_id">
            <slot name="cell-stream" :row="row" />
          </div>
        </div>
      `,
    }
    const wrapper = mount(UsageTable, {
      props: {
        data: [
          {
            ...baseImageRow,
            request_id: 'req-compaction-stream',
            request_type: 'stream',
            stream: true,
            native_compaction_v2: true,
          },
          {
            ...baseImageRow,
            request_id: 'req-historical-sync',
            request_type: 'sync',
            stream: false,
            native_compaction_v2: false,
          },
        ],
        loading: false,
        columns: [],
      },
      global: {
        stubs: {
          DataTable: DataTableStreamStub,
          EmptyState: true,
          Icon: true,
          Teleport: true,
        },
      },
    })

    const requestBadges = wrapper.findAll('[data-testid="request-type-badge"]')
    expect(requestBadges).toHaveLength(2)
    expect(requestBadges[0].text()).toBe('Stream')
    expect(requestBadges[1].text()).toBe('Sync')
    expect(wrapper.findAll('[data-testid="native-compaction-badge"]')).toHaveLength(1)
    expect(wrapper.get('[data-testid="native-compaction-badge"]').text()).toBe('Compaction')
  })

  it.each([
    [0, '0.0x'],
    [0.5, '0.50x'],
    [undefined, '1.00x'],
  ])('shows the stored user rate %s in cost details', async (rate, expected) => {
    const wrapper = mount(UsageTable, {
      props: { data: [{ ...baseImageRow, rate_multiplier: rate }], loading: false, columns: [] },
      global: { stubs: { DataTable: DataTableStub, EmptyState: true, Icon: true, Teleport: true } },
    })
    await wrapper.get('[data-testid="cost-details-trigger"]').trigger('mouseenter')
    const rateLabel = wrapper.get('.fixed').findAll('span').find(span => span.text() === 'Rate')!
    expect(rateLabel.element.parentElement?.textContent).toContain(expected)
    wrapper.unmount()
  })

  it('shows the upstream-compatible service tier above the rate while retaining billing details', async () => {
    const row = {
      request_id: 'req-admin-1',
      actual_cost: 0.092883,
      total_cost: 0.092883,
      account_rate_multiplier: 1,
      rate_multiplier: 1,
      service_tier: 'priority',
      input_cost: 0.020285,
      output_cost: 0.00303,
      cache_creation_cost: 0,
      cache_read_cost: 0.069568,
      input_tokens: 4057,
      output_tokens: 101,
    }

    const wrapper = mount(UsageTable, {
      props: {
        data: [row],
        loading: false,
        columns: [],
      },
      global: {
        stubs: {
          DataTable: DataTableStub,
          EmptyState: true,
          Icon: true,
          Teleport: true,
        },
      },
    })

    const costTrigger = wrapper.get('[data-testid="cost-details-trigger"]')
    await costTrigger.trigger('mouseenter')
    await nextTick()

    const text = wrapper.text()
    expect(text).toContain('Service tier')
    expect(text).toContain('Fast')
    expect(text).toContain('Rate')
    expect(text).toContain('1.00x')
    expect(text).toContain('Account rate')
    expect(text).toContain('User billed')
    expect(text).toContain('Account billed')
    expect(text).toContain('$0.092883')
    expect(text).toContain('$5.0000 / 1M tokens')
    expect(text).toContain('$30.0000 / 1M tokens')
    expect(text).toContain('$0.069568')
  })

  it.each(['token', 'image', 'per_request'])('keeps eight decimal places in %s cost details', async (billingMode) => {
    const row = {
      ...baseImageRow,
      billing_mode: billingMode,
      image_count: billingMode === 'image' ? 2 : 0,
      input_cost: 0.00000001,
      image_input_cost: 0.00000002,
      output_cost: 0.00000003,
      image_output_cost: 0.00000004,
      cache_creation_cost: 0.00000005,
      cache_read_cost: 0.00000006,
      total_cost: 0.00000022,
      actual_cost: 0.00000042,
      account_stats_cost: 0.00000012,
      account_rate_multiplier: 1.5,
    }
    const wrapper = mount(UsageTable, {
      props: { data: [row], loading: false, columns: [] },
      global: { stubs: { DataTable: DataTableStub, EmptyState: true, Icon: true, Teleport: true } },
    })
    await wrapper.get('[data-testid="cost-details-trigger"]').trigger('mouseenter')
    await nextTick()
    const amounts = wrapper.get('.fixed').findAll('span').map(span => span.text())
    expect(amounts).toEqual(expect.arrayContaining([
      '$0.00000001', '$0.00000002', '$0.00000003', '$0.00000004',
      '$0.00000005', '$0.00000006', '$0.00000022', '$0.00000042', '$0.00000018',
    ]))
    if (billingMode === 'image') expect(amounts).toContain('$0.00000011')
    wrapper.unmount()
  })

  it('uses eight decimal places for missing cost values', async () => {
    const wrapper = mount(UsageTable, {
      props: {
        data: [{ ...baseImageRow, billing_mode: 'per_request', image_count: 0, total_cost: undefined, actual_cost: undefined }],
        loading: false,
        columns: [],
      },
      global: { stubs: { DataTable: DataTableStub, EmptyState: true, Icon: true, Teleport: true } },
    })
    await wrapper.get('[data-testid="cost-details-trigger"]').trigger('mouseenter')
    await nextTick()
    const amounts = wrapper.get('.fixed').findAll('span').map(span => span.text()).filter(text => text.startsWith('$'))
    expect(amounts).toEqual(['$0.00000000', '$0.00000000', '$0.00000000', '$0.00000000'])
    wrapper.unmount()
  })

  it('shows requested and upstream models separately for admin rows', () => {
    const row = {
      request_id: 'req-admin-model-1',
      model: 'claude-sonnet-4',
      upstream_model: 'claude-sonnet-4-20250514',
      actual_cost: 0,
      total_cost: 0,
      account_rate_multiplier: 1,
      rate_multiplier: 1,
      input_cost: 0,
      output_cost: 0,
      cache_creation_cost: 0,
      cache_read_cost: 0,
      input_tokens: 0,
      output_tokens: 0,
    }

    const wrapper = mount(UsageTable, {
      props: {
        data: [row],
        loading: false,
        columns: [],
      },
      global: {
        stubs: {
          DataTable: DataTableStub,
          EmptyState: true,
          Icon: true,
          Teleport: true,
        },
      },
    })

    const text = wrapper.text()
    expect(text).toContain('claude-sonnet-4')
    expect(text).toContain('claude-sonnet-4-20250514')
  })

  // Requirement: the reasoning effort lives under the model name in the model
  // column, matching the user-side layout. The forwarded effort is appended only
  // when it was actually mapped to a different value.
  const mountEffortRow = (row: Record<string, unknown>) =>
    mount(UsageTable, {
      props: {
        data: [{ request_id: 'req-effort', model: 'gpt-5.4', ...row }],
        loading: false,
        columns: [],
        modelMetadata: true,
      },
      global: {
        stubs: {
          DataTable: DataTableStub,
          EmptyState: true,
          Icon: true,
          Teleport: true,
        },
      },
    })

  it('shows requested and forwarded reasoning effort separately when they differ', () => {
    const metadata = mountEffortRow({
      reasoning_effort: 'max',
      upstream_reasoning_effort: 'xhigh',
    }).get('[data-testid="usage-model-metadata"]')

    expect(metadata.text()).toContain('Max')
    expect(metadata.text()).toContain('XHigh')
    expect(metadata.text()).toContain('↳')
  })

  it('shows a single reasoning effort when requested matches forwarded', () => {
    const metadata = mountEffortRow({
      reasoning_effort: 'max',
      upstream_reasoning_effort: 'max',
    }).get('[data-testid="usage-model-metadata"]')

    expect(metadata.text()).toContain('Max')
    expect(metadata.text()).not.toContain('XHigh')
    expect(metadata.text()).not.toContain('↳')
  })

  it('hides mapped reasoning effort for user rows that only have the requested value', () => {
    const wrapper = mountEffortRow({ reasoning_effort: 'max' })
    const metadata = wrapper.get('[data-testid="usage-model-metadata"]')

    expect(metadata.text()).toContain('Max')
    expect(metadata.text()).not.toContain('XHigh')
    expect(metadata.text()).not.toContain('↳')
  })

  it('keeps reasoning effort out of the model column until metadata is enabled', () => {
    const wrapper = mount(UsageTable, {
      props: {
        data: [{ request_id: 'req-effort-off', model: 'gpt-5.4', reasoning_effort: 'max' }],
        loading: false,
        columns: [],
      },
      global: {
        stubs: { DataTable: DataTableStub, EmptyState: true, Icon: true, Teleport: true },
      },
    })

    expect(wrapper.find('[data-testid="usage-model-metadata"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Max')
  })

	it.each([
		{
			name: 'possible version variant',
			responseModel: 'gpt-5.5-2026-08-01',
			expectedBadge: 'Possible version variant',
		},
		{
			name: 'different upstream model',
			responseModel: 'gpt-5.4',
			expectedBadge: 'Different model',
		},
	])('shows a compact upstream response audit marker for $name', ({ responseModel, expectedBadge }) => {
		const wrapper = mount(UsageTable, {
			props: {
				data: [{
					request_id: `req-${responseModel}`,
					model: 'gpt-5.6-sol',
					upstream_model: 'gpt-5.5',
					model_mapping_chain: 'gpt-5.6-sol→gpt-5.5',
					upstream_response_model: responseModel,
					upstream_model_mismatch: true,
				}],
				loading: false,
				columns: [],
			},
			global: {
				stubs: {
					DataTable: DataTableStub,
					EmptyState: true,
					Icon: true,
					Teleport: true,
				},
			},
		})

		const text = wrapper.text()
		expect(text).toContain('gpt-5.6-sol')
		expect(text).toContain('gpt-5.5')
		expect(text).toContain(responseModel)
		expect(text).toContain(expectedBadge)
	})

	it.each([
		{ sent: 'gemini-4-carbon-high', responseModel: 'gemini-4-carbon', expectedBadge: 'Possible version variant' },
		{ sent: 'gemini-4-neon-xhigh', responseModel: 'gemini-4-neon', expectedBadge: 'Possible version variant' },
		{ sent: 'gemini-4-neon-high', responseModel: 'gemini-4-neon-low', expectedBadge: 'Different model' },
		{ sent: 'gemini-4-carbon-high', responseModel: 'gemini-4-neon', expectedBadge: 'Different model' },
		{ sent: 'gemini-4-neon', responseModel: 'gemini-4-neon-high', expectedBadge: 'Different model' },
	])('classifies legacy Gemini tier audit rows $sent -> $responseModel', ({ sent, responseModel, expectedBadge }) => {
		const wrapper = mount(UsageTable, {
			props: {
				data: [{
					request_id: `req-${sent}-${responseModel}`,
					model: sent,
					upstream_model: sent,
					upstream_response_model: responseModel,
					upstream_model_mismatch: true,
				}],
				loading: false,
				columns: [],
			},
			global: {
				stubs: {
					DataTable: DataTableStub,
					EmptyState: true,
					Icon: true,
					Teleport: true,
				},
			},
		})

		const text = wrapper.text()
		expect(text).toContain(responseModel)
		expect(text).toContain(expectedBadge)
	})

  it.each([
    {
      name: 'defaulted row',
      row: {
        ...baseImageRow,
        request_id: 'req-admin-default-image',
        image_size: '2K',
        image_input_size: 'auto',
        image_output_size: null,
        image_size_source: 'default',
      },
      expected: ['2K', 'Default billing tier', 'auto', 'unknown'],
    },
    {
      name: 'output-sourced row',
      row: {
        ...baseImageRow,
        request_id: 'req-admin-output-image',
        image_size: '4K',
        image_input_size: '1024x1024',
        image_output_size: '3840x2160',
        image_size_source: 'output',
        image_size_breakdown: { '4K': 1 },
      },
      expected: ['4K', 'Upstream output', '1024x1024', '3840x2160', '4K x 1'],
    },
    {
      name: 'input-sourced row',
      row: {
        ...baseImageRow,
        request_id: 'req-admin-input-image',
        image_size: '1K',
        image_input_size: '1024x1024',
        image_output_size: null,
        image_size_source: 'input',
      },
      expected: ['1K', 'Request input', '1024x1024', 'unknown'],
    },
    {
      name: 'legacy unstandardized row',
      row: {
        ...baseImageRow,
        request_id: 'req-admin-legacy-unstandardized-image',
        image_size: '512x512',
        image_input_size: null,
        image_output_size: null,
        image_size_source: null,
      },
      expected: ['legacy unstandardized: 512x512', 'Legacy record', 'unknown'],
    },
  ])('shows image usage metadata for $name', async ({ row, expected }) => {
    const wrapper = mount(UsageTable, {
      props: {
        data: [row],
        loading: false,
        columns: [],
      },
      global: {
        stubs: {
          DataTable: DataTableStub,
          EmptyState: true,
          Icon: true,
          Teleport: true,
        },
      },
    })

    await wrapper.find('.group.relative').trigger('mouseenter')
    await nextTick()

    const text = wrapper.text()
    expect(text).toContain('Image count')
    expect(text).toContain('Billing size')
    expect(text).toContain('Size source')
    expect(text).toContain('Input size')
    expect(text).toContain('Output size')
    expect(text).toContain('Per-image price')
    expect(text).toContain('Image total price')
    for (const value of expected) {
      expect(text).toContain(value)
    }
  })

  it('displays historical image rows with missing billing_mode as image usage without a 2K fallback', async () => {
    const wrapper = mount(UsageTable, {
      props: {
        data: [
          {
            ...baseImageRow,
            request_id: 'req-admin-legacy-missing-image',
            billing_mode: null,
            image_size: null,
            image_input_size: null,
            image_output_size: null,
            image_size_source: null,
            image_size_breakdown: null,
          },
        ],
        loading: false,
        columns: [],
      },
      global: {
        stubs: {
          DataTable: DataTableStub,
          EmptyState: true,
          Icon: true,
          Teleport: true,
        },
      },
    })

    await wrapper.find('.group.relative').trigger('mouseenter')
    await nextTick()

    const text = wrapper.text()
    expect(text).toContain('Image')
    expect(text).toContain('Image count')
    expect(text).toContain('Per-image price')
    expect(text).toContain('not recorded')
    expect(text).not.toContain('(2K)')
  })
})

describe('admin UsageTable request ID column', () => {
  beforeEach(() => {
    appStoreMocks.showSuccess.mockReset()
    appStoreMocks.showError.mockReset()
  })

  it('renders and copies the request ID', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    const wrapper = mount(UsageTable, {
      props: {
        data: [{ ...baseImageRow, request_id: 'req-admin-visible-id' }],
        loading: false,
        columns: [{ key: 'request_id', label: 'Request ID' }],
      },
      global: {
        stubs: {
          DataTable: DataTableStub,
          EmptyState: true,
          Icon: true,
          Teleport: true,
        },
      },
    })

    expect(wrapper.text()).toContain('req-admin-visible-id')
    await wrapper.get('button[title="Copy to clipboard"]').trigger('click')

    expect(writeText).toHaveBeenCalledWith('req-admin-visible-id')
    expect(appStoreMocks.showSuccess).toHaveBeenCalledWith('Request ID copied')
  })

  it('renders and copies the user agent', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const UserAgentTableStub = {
      props: ['data'],
      template: `
        <div>
          <div v-for="row in data" :key="row.request_id">
            <slot name="cell-user_agent" :row="row" />
          </div>
        </div>
      `,
    }

    const wrapper = mount(UsageTable, {
      props: {
        data: [{ ...baseImageRow, user_agent: 'Mozilla/5.0 TestAgent' }],
        loading: false,
        columns: [{ key: 'user_agent', label: 'User-Agent' }],
      },
      global: {
        stubs: {
          DataTable: UserAgentTableStub,
          EmptyState: true,
          Icon: true,
          Teleport: true,
        },
      },
    })

    expect(wrapper.text()).toContain('Mozilla/5.0 TestAgent')
    await wrapper.get('button[title="Copy to clipboard"]').trigger('click')

    expect(writeText).toHaveBeenCalledWith('Mozilla/5.0 TestAgent')
    expect(appStoreMocks.showSuccess).toHaveBeenCalledWith('User-Agent copied')
  })
})

describe('admin UsageTable IP geolocation cells', () => {
  const DataTableStubWithIp = {
    props: ['data'],
    template: `
      <div>
        <div v-for="row in data" :key="row.request_id">
          <slot name="cell-ip_address" :row="row" />
        </div>
      </div>
    `,
  }

  beforeEach(() => {
    ipGeoMocks.getEntry.mockReset()
    ipGeoMocks.fetchOne.mockReset()
    ipGeoMocks.getEntry.mockReturnValue({ status: 'idle' })
  })

  it('renders IpGeoCell content for ip_address cells', () => {
    ipGeoMocks.getEntry.mockReturnValue({ status: 'success', label: 'CN · Guangdong · Shenzhen', detail: {} })
    const wrapper = mount(UsageTable, {
      props: {
        data: [{ request_id: 'r1', ip_address: '121.35.47.43' }],
        loading: false,
        columns: [{ key: 'ip_address', label: 'IP' }],
      },
      global: { stubs: { DataTable: DataTableStubWithIp, EmptyState: true, Teleport: true } },
    })
    expect(wrapper.text()).toContain('121.35.47.43')
    expect(wrapper.text()).toContain('CN · Guangdong · Shenzhen')
  })
})

// A DataTable stub that also renders cell-user, so the deleted badge can be asserted.
const DataTableStubWithUser = {
  props: ['data'],
  template: `
    <div>
      <div v-for="row in data" :key="row.request_id">
        <slot name="cell-user" :row="row" />
        <slot name="cell-model" :row="row" :value="row.model" />
        <slot name="cell-billing_mode" :row="row" />
        <slot name="cell-tokens" :row="row" />
        <slot name="cell-cost" :row="row" />
      </div>
    </div>
  `,
}

describe('admin UsageTable deleted-user badge', () => {
  it('renders deleted badge for a soft-deleted user row', () => {
    const row = {
      request_id: 'req-deleted-user-1',
      model: 'claude-3',
      user_id: 2,
      user: { id: 2, email: 'd@test.com', deleted_at: '2026-05-28T00:00:00Z' },
      actual_cost: 0,
      total_cost: 0,
      input_cost: 0,
      output_cost: 0,
      rate_multiplier: 1,
      input_tokens: 1,
      output_tokens: 1,
    }

    const wrapper = mount(UsageTable, {
      props: {
        data: [row],
        loading: false,
        columns: [{ key: 'user', label: 'User' }],
      },
      global: {
        stubs: {
          DataTable: DataTableStubWithUser,
          EmptyState: true,
          Icon: true,
          Teleport: true,
        },
      },
    })

    expect(wrapper.text()).toContain('Deleted')
    expect(wrapper.text()).toContain('d@test.com')
  })

  it('does NOT render deleted badge for an active user row', () => {
    const row = {
      request_id: 'req-active-user-1',
      model: 'claude-3',
      user_id: 3,
      user: { id: 3, email: 'active@test.com', deleted_at: null },
      actual_cost: 0,
      total_cost: 0,
      input_cost: 0,
      output_cost: 0,
      rate_multiplier: 1,
      input_tokens: 1,
      output_tokens: 1,
    }

    const wrapper = mount(UsageTable, {
      props: {
        data: [row],
        loading: false,
        columns: [{ key: 'user', label: 'User' }],
      },
      global: {
        stubs: {
          DataTable: DataTableStubWithUser,
          EmptyState: true,
          Icon: true,
          Teleport: true,
        },
      },
    })

    expect(wrapper.text()).not.toContain('Deleted')
    expect(wrapper.text()).toContain('active@test.com')
  })
})

// User requirement: tier diagnostics are an opt-in administrator column only.
describe('service tier column', () => {
  // Both administrator diagnostics must survive their integration: tier
  // declarations remain independent from body-first-byte and strict token time.
  it('shows tier snapshots and independent first-byte/token timing in the same row', async () => {
    const wrapper = mount(UsageTable, {
      props: {
        data: [{ ...baseImageRow, requested_service_tier: 'priority', response_service_tier: 'default', first_byte_ms: 81, first_token_ms: 1482, last_token_ms: 1734, first_output_kind: 'text', timing_version: 1 }],
        showServiceTier: true, columns: [{ key: 'service_tier', label: '服务档位' }, { key: 'latency', label: 'Latency' }],
      },
      global: { stubs: { DataTable: DataTableStub, EmptyState: true, Icon: true, Teleport: true } },
    })
    expect(wrapper.get('[data-testid="service-tier-cell"]').text()).toContain('请求 Fast')
    expect(wrapper.get('[data-testid="service-tier-cell"]').text()).toContain('响应 default')
    expect(wrapper.get('[data-testid="first-latency-value"]').text()).toBe('81ms')
    await wrapper.get('[data-testid="latency-details-trigger"]').trigger('mouseenter')
    const detail = wrapper.get('[data-testid="latency-details-tooltip"]')
    expect(detail.get('[data-testid="detail-first-byte"]').text()).toBe('81ms')
    expect(detail.text()).toContain('First Token')
    expect(detail.text()).toContain('1.48s')
    expect(detail.text()).toContain('1.73s')
    wrapper.unmount()
  })
  it.each([
    ['priority', 'default', '请求 Fast', '响应 default'],
    ['fast', 'priority', '请求 Fast', '响应 priority'],
    [null, null, '请求 未记录', '响应 未记录'],
    ['', '', '请求 未指定', '响应 未返回'],
  ])('renders separate lines for %s / %s', (requested, response, requestText, responseText) => {
    const wrapper = mount(UsageTable, {
      props: {
        data: [{ ...baseImageRow, requested_service_tier: requested, response_service_tier: response }],
        showServiceTier: true, columns: [{ key: 'service_tier', label: '服务档位' }],
      },
      global: { stubs: { DataTable: DataTableStub, EmptyState: true, Icon: true, Teleport: true } },
    })
    const lines = wrapper.get('[data-testid="service-tier-cell"]').findAll('div').map(line => line.text())
    expect(lines).toEqual([requestText, responseText])
    wrapper.unmount()
  })

  it('does not expose tiers unless explicitly enabled by the admin view', async () => {
    const wrapper = mount(UsageTable, {
      props: {
        data: [{ ...baseImageRow, service_tier: 'priority', requested_service_tier: 'priority', response_service_tier: 'provider-tier' }],
        columns: [{ key: 'service_tier', label: '服务档位' }], showAccountBilling: false,
      },
      global: { stubs: { DataTable: DataTableStub, EmptyState: true, Icon: true, Teleport: true } },
    })
    await wrapper.get('[data-testid="cost-details-trigger"]').trigger('mouseenter')
    expect(wrapper.find('[data-testid="service-tier-cell"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="billing-service-tier"]').text()).toContain('Fast')
    expect(wrapper.text()).not.toContain('provider-tier')
    wrapper.unmount()
  })
})


describe('outbound dispatch evidence', () => {
  const table = { props: ['data'], template: `<div><template v-for="row in data" :key="row.id"><slot name="cell-outbound" :row="row" /></template></div>` }
  const mountCell = (row: Record<string, unknown>) => mount(UsageTable, {
    props: { data: [{ ...baseImageRow, ...row }], columns: [], loading: false },
    global: { stubs: { DataTable: table, EmptyState: true, Icon: true } },
  })

  it('shows native declarations and outbound tier independently', () => {
    const wrapper = mountCell({
      user_agent: 'codex-tui/0.177.4',
      outbound_transport: 'native',
      outbound_metadata: {
        transport: 'native', evidence: 'gateway_send', user_agent: 'native-agent',
        originator: 'codex_cli_rs', client_version: '0.177.4', tier_known: true, service_tier: 'priority',
      },
    })
    const text = wrapper.get('[data-testid="outbound-cell"]').text()
    expect(text).toContain('入站: codex-tui/0.177.4')
    expect(text).toContain('出站(原生): native-agent')
    expect(text).toContain('客户端标识: codex_cli_rs')
    expect(text).toContain('客户端版本: 0.177.4')
    expect(text).toContain('出站 tier: priority')
    wrapper.unmount()
  })

  it('shows CLI bridge declarations and CLI version', () => {
    const wrapper = mountCell({
      outbound_transport: 'codex_cli_bridge',
      outbound_metadata: {
        transport: 'codex_cli_bridge', evidence: 'gateway_send', cli_version: '0.177.4',
        user_agent: 'codex-tui/0.177.4', originator: 'codex_cli_rs', client_version: '0.177.4',
        tier_known: true, service_tier: 'priority',
      },
    })
    const text = wrapper.get('[data-testid="outbound-cell"]').text()
    expect(text).toContain('出站(CLI 桥): codex-tui/0.177.4')
    expect(text).toContain('CLI 版本: 0.177.4')
    expect(text).toContain('出站 tier: priority')
    wrapper.unmount()
  })

  it('shows CLI task process evidence without wire identity', () => {
    const wrapper = mountCell({
      outbound_transport: 'codex_cli_task',
      outbound_metadata: { transport: 'codex_cli_task', evidence: 'cli_process', cli_version: '0.177.4', tier_known: false },
    })
    const text = wrapper.get('[data-testid="outbound-cell"]').text()
    expect(text).toContain('CLI 任务（仅进程证据，无 Wire UA）')
    expect(text).toContain('CLI 版本: 0.177.4')
    expect(text).not.toContain('UA 未记录')
    wrapper.unmount()
  })

  it('keeps the send label when the user agent is missing and reports tier states', () => {
    const wrapper = mountCell({
      outbound_transport: 'native',
      outbound_metadata: { transport: 'native', evidence: 'gateway_send', tier_known: false },
    })
    const text = wrapper.get('[data-testid="outbound-cell"]').text()
    expect(text).toContain('入站: —')
    expect(text).toContain('出站(原生): UA 未记录')
    expect(text).toContain('出站 tier: 未知')
    wrapper.unmount()

    const undeclared = mountCell({
      outbound_transport: 'native',
      outbound_metadata: { transport: 'native', evidence: 'gateway_send', user_agent: 'agent', tier_known: true },
    })
    expect(undeclared.get('[data-testid="outbound-cell"]').text()).toContain('出站 tier: 未声明')
    undeclared.unmount()
  })

  it('uses one message for unknown, null or omitted metadata', () => {
    for (const row of [
      { outbound_transport: 'unknown', outbound_metadata: null },
      { outbound_transport: 'unknown' },
      {},
    ]) {
      const wrapper = mountCell(row)
      const text = wrapper.get('[data-testid="outbound-cell"]').text()
      expect(text).toContain('未记录出站证据')
      expect(text).not.toContain('出站(原生)')
      expect(text).not.toContain('N/A')
      wrapper.unmount()
    }
  })
})
