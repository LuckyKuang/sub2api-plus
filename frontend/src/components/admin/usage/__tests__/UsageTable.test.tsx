import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminUsageLog } from '@/types'
import { UsageTable, type UsageColumn } from '../UsageTable'

const geoMocks = vi.hoisted(() => ({ getEntry: vi.fn(), fetchOne: vi.fn() }))
vi.mock('@/utils/ipGeoLookup', () => geoMocks)

let locale: 'en' | 'zh' = 'en'
const localized: Record<'en' | 'zh', Record<string, string>> = {
  en: {
    'admin.usage.longContext': 'Long context',
    'admin.usage.longContextPricingTooltip': 'Long-context pricing was applied. Input and output rates depend on the pricing tier, not a uniform multiplier.',
  },
  zh: {
    'admin.usage.longContext': '长上下文',
    'admin.usage.longContextPricingTooltip': '已应用长上下文计费。输入和输出费率取决于定价档位，并非统一倍率。',
  },
}
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => localized[locale][key] ?? key }) }))

const baseRow = {
  id: 1, request_id: 'req-1', user_id: 42, user: { id: 42, email: 'user@test.com', deleted_at: null },
  model: 'gpt-5', timing_version: 1, is_complete: true, stream: false, request_type: 'sync',
  input_tokens: 0, output_tokens: 0, image_input_tokens: 0, image_output_tokens: 0, audio_output_tokens: 0,
  cache_read_tokens: 0, cache_creation_tokens: 0, cache_creation_30m_tokens: 0, cache_creation_12h_tokens: 0,
  cache_creation_5m_tokens: 0, cache_creation_1h_tokens: 0, cache_ttl_overridden: false,
  input_cost: 0, output_cost: 0, image_input_cost: 0, image_output_cost: 0, cache_read_cost: 0, cache_creation_cost: 0,
  actual_cost: 0, total_cost: 0, rate_multiplier: 1, account_rate_multiplier: 1,
  billing_mode: 'token', image_count: 0, image_size: null, image_input_size: null, image_output_size: null,
  image_size_source: null, image_size_breakdown: null, service_tier: null,
  first_byte_ms: null, first_token_ms: null, last_token_ms: null, first_output_ms: null, first_output_kind: null, duration_ms: null,
} as unknown as AdminUsageLog

const columns = (...keys: string[]): UsageColumn[] => keys.map(key => ({ key, label: key, sortable: key === 'model' || key === 'created_at' }))

function row(overrides: Record<string, unknown> = {}, id = 1): AdminUsageLog {
  return { ...baseRow, id, request_id: `req-${id}`, ...overrides } as AdminUsageLog
}

function renderTable(data: AdminUsageLog[], cols = columns('model'), props: Partial<Parameters<typeof UsageTable>[0]> = {}) {
  return render(<UsageTable data={data} columns={cols} {...props} />)
}

function cell(id: number, key: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(`[data-row-id="${id}"] [data-field="${key}"]`)
  if (!element) throw new Error(`Missing ${key} cell for row ${id}`)
  return element
}

function openCostTooltip(index = 0) {
  fireEvent.mouseEnter(screen.getAllByTestId('cost-details-trigger')[index])
  const tooltip = screen.getByText('usage.costDetails').closest('.whitespace-nowrap')
  if (!(tooltip instanceof HTMLElement)) throw new Error('Missing cost tooltip')
  return tooltip
}

function openTokenTooltip() {
  fireEvent.mouseEnter(screen.getByTestId('token-details-trigger'))
  return screen.getByText('usage.tokenDetails').closest('.whitespace-nowrap') as HTMLElement
}

beforeEach(() => {
  locale = 'en'
  geoMocks.getEntry.mockReturnValue({ status: 'success', label: 'CN · Guangdong · Shenzhen', detail: {} })
  geoMocks.fetchOne.mockResolvedValue(undefined)
})
afterEach(() => { vi.unstubAllGlobals() })

describe('UsageTable empty state', () => {
  it('shows the shared no-data title and the usage-specific guidance together', () => {
    render(<UsageTable data={[]} columns={[{ key: 'user', label: 'User' }]} />)
    expect(screen.getByRole('heading', { name: 'common.noData' })).toBeInTheDocument()
    expect(screen.getByText('usage.noRecords')).toBeInTheDocument()
  })
})

describe('UsageTable endpoints and model evidence', () => {
  it.each([true, false])('shows request domain and historical fallback with upstream visibility %s', showUpstreamEndpoint => {
    renderTable([
      row({ inbound_domain: 'a.demo.com', inbound_endpoint: ' /v1/images ', upstream_endpoint: ' /upstream ' }),
      row({ request_id: 'historical', inbound_endpoint: '/v1/images' }, 2),
    ], columns('endpoint'), { showUpstreamEndpoint })
    expect(cell(1, 'endpoint')).toHaveTextContent('usage.ingress:a.demo.com')
    expect(cell(1, 'endpoint')).toHaveTextContent('usage.inbound:/v1/images')
    expect(cell(1, 'endpoint').textContent?.includes('usage.upstream:/upstream')).toBe(showUpstreamEndpoint)
    expect(cell(2, 'endpoint')).toHaveTextContent('—')
    expect(cell(2, 'endpoint')).toHaveTextContent('/v1/images')
    expect(cell(2, 'endpoint')).not.toHaveTextContent('a.demo.com')
  })

  it.each([
    ['openai', true, true], ['openai', false, false], ['openai', null, false], ['openai', undefined, false],
    ['anthropic', true, false], [undefined, true, false],
  ])('shows Fast only for an enabled OpenAI request (%s/%s)', (effective_platform, request_fast_enabled, visible) => {
    renderTable([row({ model: 'requested-model', reasoning_effort: 'high', effective_platform, request_fast_enabled })], columns('model', 'cost'), { modelMetadata: true, showAccountBilling: false })
    expect(screen.getByTestId('usage-model-metadata')).toHaveTextContent('High')
    expect(screen.queryByTestId('usage-fast-badge') !== null).toBe(visible)
    if (visible) expect(screen.getByTestId('usage-fast-badge')).toHaveTextContent('usage.fastStateLabel')
    expect(cell(1, 'model')).toHaveTextContent('requested-model')
    expect(screen.queryByTestId('service-tier-cell')).not.toBeInTheDocument()
    expect(cell(1, 'cost')).toHaveTextContent('$0.00')
  })

  it('keeps model mapping chains, forwarded reasoning and incomplete diagnostics together', () => {
    renderTable([row({ model: 'requested-model', model_mapping_chain: 'requested-model→mapped-model', reasoning_effort: 'max', upstream_reasoning_effort: 'xhigh', is_complete: false })], columns('model'), { modelMetadata: true })
    expect(cell(1, 'model')).toHaveTextContent('requested-model')
    expect(cell(1, 'model')).toHaveTextContent('↳mapped-model')
    expect(screen.getByTestId('usage-model-metadata')).toHaveTextContent('Max ↳ XHigh')
    expect(screen.getByTestId('usage-incomplete-badge')).toHaveTextContent('usage.incomplete')
  })

  it('omits model metadata by default', () => {
    renderTable([row({ request_fast_enabled: true, reasoning_effort: 'max' })])
    expect(screen.queryByTestId('usage-model-metadata')).not.toBeInTheDocument()
    expect(cell(1, 'model')).not.toHaveTextContent('Max')
  })

  it('shows requested and upstream models separately for admin rows', () => {
    renderTable([row({ model: 'claude-sonnet-4', upstream_model: 'claude-sonnet-4-20250514' })])
    expect(cell(1, 'model')).toHaveTextContent('claude-sonnet-4')
    expect(cell(1, 'model')).toHaveTextContent('↳claude-sonnet-4-20250514')
  })

  it.each([
    ['max', 'xhigh', 'Max ↳ XHigh'],
    ['max', 'max', 'Max'],
    ['max', undefined, 'Max'],
    ['none', undefined, '-'],
  ])('renders requested/forwarded reasoning %s/%s without inventing a mapping', (reasoning_effort, upstream_reasoning_effort, expected) => {
    renderTable([row({ reasoning_effort, upstream_reasoning_effort })], columns('model'), { modelMetadata: true })
    expect(screen.getByTestId('usage-model-metadata').textContent).toBe(expected)
  })

  it.each([
    ['gpt-5.5-2026-08-01', 'usage.modelVariant'],
    ['gpt-5.4', 'usage.modelMismatch'],
  ])('audits upstream response model %s as %s', (upstream_response_model, badge) => {
    renderTable([row({ model: 'gpt-5.6-sol', upstream_model: 'gpt-5.5', model_mapping_chain: 'gpt-5.6-sol→gpt-5.5', upstream_response_model, upstream_model_mismatch: true })])
    expect(cell(1, 'model')).toHaveTextContent('gpt-5.6-sol')
    expect(cell(1, 'model')).toHaveTextContent('gpt-5.5')
    expect(cell(1, 'model')).toHaveTextContent(upstream_response_model)
    expect(cell(1, 'model')).toHaveTextContent(badge)
  })

  it.each([
    ['gemini-3-pro-preview-high', 'models/gemini-3-pro-preview', 'usage.modelVariant'],
    ['gemini-3-pro-preview-low', 'gemini-3-pro-preview', 'usage.modelVariant'],
    ['gemini-3-pro-preview-high', 'gemini-3-pro-preview-low', 'usage.modelMismatch'],
    ['gemini-3-pro-preview', 'gemini-3-pro-preview-high', 'usage.modelMismatch'],
    ['claude-sonnet-4-high', 'claude-sonnet-4', 'usage.modelMismatch'],
    ['gemini-4-carbon-high', 'gemini-4-carbon', 'usage.modelVariant'],
    ['gemini-4-neon-xhigh', 'gemini-4-neon', 'usage.modelVariant'],
    ['gemini-4-neon-high', 'gemini-4-neon-low', 'usage.modelMismatch'],
    ['gemini-4-carbon-high', 'gemini-4-neon', 'usage.modelMismatch'],
    ['gemini-4-neon', 'gemini-4-neon-high', 'usage.modelMismatch'],
  ])('classifies Gemini thinking-tier response evidence %s -> %s as %s', (upstream_model, upstream_response_model, badge) => {
    renderTable([row({ model: 'requested-model', upstream_model, upstream_response_model, upstream_model_mismatch: true })])
    expect(cell(1, 'model')).toHaveTextContent(upstream_response_model)
    expect(cell(1, 'model')).toHaveTextContent(badge)
  })

  it.each(['completed', 'unknown', undefined])('does not mark completion status %s as incomplete', completion_status => {
    renderTable([row({ completion_status, is_complete: true })])
    expect(screen.queryByTestId('usage-incomplete-badge')).not.toBeInTheDocument()
  })

  it('marks only explicitly incomplete records', () => {
    renderTable([row({ is_complete: false }), row({ is_complete: true }, 2)])
    expect(screen.getAllByTestId('usage-incomplete-badge')).toHaveLength(1)
    expect(screen.getByTestId('usage-incomplete-badge')).toHaveTextContent('usage.incomplete')
  })

  it('distinguishes a client disconnect from generic incomplete and adds no native tooltip', () => {
    renderTable([row({ is_complete: false, completion_status: 'client_disconnected', usage_source: 'partial' })])
    expect(screen.getByTestId('usage-incomplete-badge')).toHaveTextContent('usage.clientDisconnected')
    expect(screen.getByTestId('usage-incomplete-badge')).not.toHaveAttribute('title')
  })
})

describe('UsageTable token, image and cost formatting', () => {
  it('shows both OpenAI cache-write lifetime buckets without Anthropic lifetime labels', () => {
    renderTable([row({ cache_creation_tokens: 2399, cache_creation_30m_tokens: 9, cache_creation_12h_tokens: 2390 })], columns('tokens'))
    const tooltip = openTokenTooltip()
    expect(tooltip).toHaveTextContent('30m')
    expect(tooltip).toHaveTextContent('12h')
    expect(tooltip).toHaveTextContent('2,399')
    expect(tooltip).not.toHaveTextContent('5m')
    expect(tooltip).not.toHaveTextContent(/\b1h\b/)
  })

  it.each([
    ['5m', 10, 0, 'R-5m', 'usage.cacheTtlOverridden5m'],
    ['1h', 0, 10, 'R-1H', 'usage.cacheTtlOverridden1h'],
  ] as const)('labels the %s cache TTL override target', (_ttl, cache5m, cache1h, badge, billingLabel) => {
    renderTable([row({
      cache_creation_tokens: 10,
      cache_creation_5m_tokens: cache5m,
      cache_creation_1h_tokens: cache1h,
      cache_ttl_overridden: true,
    })], columns('tokens'))
    const tooltip = openTokenTooltip()
    expect(tooltip).toHaveTextContent('usage.cacheTtlOverriddenLabel')
    expect(tooltip).toHaveTextContent(badge)
    expect(tooltip).toHaveTextContent(billingLabel)
  })

  it('shows text/image token buckets, cache abbreviations, shares and total independently', () => {
    renderTable([row({ input_tokens: 1000, image_input_tokens: 200, output_tokens: 105, image_output_tokens: 5, audio_output_tokens: 50, cache_read_tokens: 2500, cache_creation_tokens: 1000 })], columns('tokens'))
    const tokens = cell(1, 'tokens')
    expect(tokens).toHaveTextContent('800')
    expect(tokens).toHaveTextContent('200')
    expect(tokens).toHaveTextContent('50')
    expect(within(tokens).getByText('5')).toBeInTheDocument()
    expect(tokens).toHaveTextContent('2.5K')
    expect(tokens).toHaveTextContent('1.0K')
    expect(openTokenTooltip()).toHaveTextContent('usage.totalTokens4,605')
  })

  it('keeps zero-valued token buckets visible and omits absent cache buckets', () => {
    renderTable([row({ input_tokens: 0, output_tokens: 0 })], columns('tokens'))
    expect(cell(1, 'tokens').textContent).toBe('00')
    expect(openTokenTooltip()).toHaveTextContent('usage.totalTokens0')
    expect(openTokenTooltip()).not.toHaveTextContent('admin.usage.cacheReadTokens')
  })

  it.each([
    ['2K', 'auto', null, 'default', null, ['2K', 'usage.imageSizeSourceDefault', 'auto', 'usage.imageSizeUnknown']],
    ['4K', '1024x1024', '3840x2160', 'output', { '4K': 1 }, ['4K', 'usage.imageSizeSourceOutput', '1024x1024', '3840x2160', '4K x 1']],
    ['1K', '1024x1024', null, 'input', null, ['1K', 'usage.imageSizeSourceInput', '1024x1024', 'usage.imageSizeUnknown']],
    ['512x512', null, null, null, null, ['usage.imageSizeLegacyUnstandardized: 512x512', 'usage.imageSizeSourceLegacy', 'usage.imageSizeUnknown']],
  ])('shows image usage metadata for %s/%s', (image_size, image_input_size, image_output_size, image_size_source, image_size_breakdown, expected) => {
    renderTable([row({ billing_mode: 'image', image_count: 2, image_size, image_input_size, image_output_size, image_size_source, image_size_breakdown })], columns('tokens', 'cost'))
    expect(cell(1, 'tokens')).toHaveTextContent('2usage.imageUnit')
    const tooltip = openCostTooltip()
    for (const key of ['usage.imageCount', 'usage.imageBillingSize', 'usage.imageSizeSource', 'usage.imageInputSize', 'usage.imageOutputSize', 'usage.imageUnitPrice', 'usage.imageTotalPrice']) expect(tooltip).toHaveTextContent(key)
    for (const value of expected) expect(tooltip).toHaveTextContent(value)
  })

  it('shows historical image rows without inventing a 2K fallback', () => {
    renderTable([row({ billing_mode: null, image_count: 2, image_size: null })], columns('tokens', 'cost'))
    expect(cell(1, 'tokens')).toHaveTextContent('usage.imageSizeNotRecorded')
    expect(openCostTooltip()).toHaveTextContent('usage.imageSizeNotRecorded')
    expect(cell(1, 'tokens')).not.toHaveTextContent('(2K)')
  })

  it.each(['token', 'image', 'per_request'])('keeps eight decimal places in %s cost details', billing_mode => {
    renderTable([row({ billing_mode, image_count: billing_mode === 'image' ? 2 : 0,
      input_cost: 0.00000001, image_input_cost: 0.00000002, output_cost: 0.00000003, image_output_cost: 0.00000004,
      cache_creation_cost: 0.00000005, cache_read_cost: 0.00000006, total_cost: 0.00000022,
      actual_cost: 0.00000042, account_stats_cost: 0.00000012, account_rate_multiplier: 1.5,
    })], columns('cost'))
    const tooltip = openCostTooltip()
    for (const amount of ['$0.00000001', '$0.00000002', '$0.00000003', '$0.00000004', '$0.00000005', '$0.00000006', '$0.00000022', '$0.00000042', '$0.00000018']) expect(tooltip).toHaveTextContent(amount)
    if (billing_mode === 'image') expect(tooltip).toHaveTextContent('$0.00000011')
  })

  it('uses eight decimal places for missing cost values', () => {
    renderTable([row({ billing_mode: 'per_request', total_cost: undefined, actual_cost: undefined })], columns('cost'))
    const amounts = within(openCostTooltip()).getAllByText(/^\$/).map(node => node.textContent)
    expect(amounts).toEqual(['$0.00000000', '$0.00000000', '$0.00000000', '$0.00000000'])
  })

  it('shows token unit prices per million and account billing math', () => {
    renderTable([row({ input_tokens: 4057, output_tokens: 101, input_cost: 0.020285, output_cost: 0.00303, cache_read_cost: 0.069568, total_cost: 0.092883, actual_cost: 0.092883, service_tier: 'priority' })], columns('cost'))
    const tooltip = openCostTooltip()
    for (const text of ['usage.inputTokenPrice', '$5.0000', 'usage.outputTokenPrice', '$30.0000', 'usage.perMillionTokens', '$0.069568', 'usage.accountMultiplier', 'usage.accountBilled', '$0.09288300']) expect(tooltip).toHaveTextContent(text)
  })

  it('falls back to total cost for account billing and contains invalid math as zero', () => {
    renderTable([
      row({ total_cost: 0.2, account_stats_cost: null, account_rate_multiplier: 1.5 }),
      row({ total_cost: 0.2, account_stats_cost: 0.1, account_rate_multiplier: Number.NaN }, 2),
    ], columns('cost'))
    expect(cell(1, 'cost')).toHaveTextContent('A $0.300000')
    expect(cell(2, 'cost')).toHaveTextContent('A $0.000000')
  })

  it('omits account billing lines when disabled', () => {
    renderTable([row({ account_rate_multiplier: 2, account_stats_cost: 0.5 })], columns('cost'), { showAccountBilling: false })
    const tooltip = openCostTooltip()
    expect(tooltip).not.toHaveTextContent('usage.accountMultiplier')
    expect(tooltip).not.toHaveTextContent('usage.accountBilled')
    expect(cell(1, 'cost')).not.toHaveTextContent('A $')
  })

  it.each([[0, '0.0x'], [0.5, '0.50x'], [undefined, '1.00x']])('shows stored user rate %s as %s', (rate_multiplier, expected) => {
    renderTable([row({ rate_multiplier })], columns('cost'))
    const label = within(openCostTooltip()).getByText('usage.rate')
    expect(label.parentElement).toHaveTextContent(expected)
  })

  it.each([
    ['fast', 'usage.serviceTierPriority'], ['priority', 'usage.serviceTierPriority'], ['default', 'usage.serviceTierStandard'],
    ['standard', 'usage.serviceTierStandard'], ['flex', 'usage.serviceTierFlex'], ['ultrafast', 'usage.serviceTierUltrafast'],
    ['provider-tier', 'provider-tier'], [null, 'usage.serviceTierStandard'], [undefined, 'usage.serviceTierStandard'],
  ])('shows upstream-compatible service tier %s', (service_tier, label) => {
    renderTable([row({ service_tier })], columns('cost'))
    openCostTooltip()
    expect(screen.getByTestId('billing-service-tier')).toHaveTextContent(label)
  })

  it.each([['en', 'Long context'], ['zh', '长上下文']] as const)('marks only applied long-context billing with localized text in %s', (language, label) => {
    locale = language
    renderTable([row({ long_context_billing_applied: true }), row({ long_context_billing_applied: false }, 2), row({}, 3)], columns('cost'))
    expect(screen.getAllByTestId('long-context-billing-marker')).toHaveLength(1)
    expect(screen.getByTestId('long-context-billing-marker')).toHaveTextContent(label)
    expect(screen.getByTestId('long-context-billing-marker')).toHaveAttribute('title', localized[language]['admin.usage.longContextPricingTooltip'])
    expect(screen.queryByText('x2')).not.toBeInTheDocument()
  })

  it('does not round a tiny non-zero billed amount down to free', () => {
    renderTable([row({ actual_cost: 0.00000042 })], columns('cost'))
    expect(cell(1, 'cost')).toHaveTextContent('$4.20e-7')
  })
})

describe('UsageTable rows, badges and callbacks', () => {
  it('shows cache-write lifetime badges in the token cell without adding Anthropic labels', () => {
    renderTable([row({ cache_creation_tokens: 2399, cache_creation_1h_tokens: 9, cache_creation_12h_tokens: 2390, cache_creation_5m_tokens: 9 })], columns('tokens'))
    expect(cell(1, 'tokens')).toHaveTextContent('1h')
    expect(cell(1, 'tokens')).toHaveTextContent('12h')
    expect(cell(1, 'tokens')).not.toHaveTextContent('5m')
  })

  it.each([
    ['token', 2, 'admin.usage.billingModeToken'], ['per_request', 0, 'admin.usage.billingModePerRequest'],
    ['image', 2, 'admin.usage.billingModeImage'], ['video', 2, 'admin.usage.billingModeVideo'],
    [null, 2, 'admin.usage.billingModeImage'],
  ])('renders billing mode %s with image count %s as %s', (billing_mode, image_count, label) => {
    renderTable([row({ billing_mode, image_count })], columns('billing_mode'))
    expect(cell(1, 'billing_mode')).toHaveTextContent(label)
  })

  it.each([
    ['stream', true, 'usage.stream'], ['sync', false, 'usage.sync'], ['ws_v2', true, 'usage.ws'],
    ['live', false, 'usage.live'], ['cyber', false, 'usage.cyber'], [undefined, true, 'usage.stream'], [undefined, false, 'usage.sync'],
  ])('resolves request type %s/%s as %s', (request_type, stream, label) => {
    renderTable([row({ request_type, stream })], columns('stream'))
    expect(screen.getByTestId('request-type-badge')).toHaveTextContent(label)
  })

  it('adds a separate native-compaction badge without replacing the request type', () => {
    renderTable([row({ request_type: 'stream', stream: true, native_compaction_v2: true }), row({ request_type: 'sync', stream: false, native_compaction_v2: false }, 2)], columns('stream'))
    expect(screen.getAllByTestId('request-type-badge').map(node => node.textContent)).toEqual(['usage.stream', 'usage.sync'])
    expect(screen.getAllByTestId('native-compaction-badge')).toHaveLength(1)
    expect(screen.getByTestId('native-compaction-badge')).toHaveTextContent('usage.nativeCompactionV2')
  })

  it('shows the original session ID and a dash for missing values', () => {
    renderTable([row({ session_id: '=audit-session-001' }), row({ session_id: null }, 2)], columns('session_id'))
    expect(screen.getByTestId('usage-session-id')).toHaveTextContent('=audit-session-001')
    expect(screen.getByTestId('usage-session-id')).toHaveAttribute('title', '=audit-session-001')
    expect(cell(2, 'session_id')).toHaveTextContent('-')
  })

  it('renders and copies the request ID with success feedback', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    renderTable([row({ request_id: 'req-admin-visible-id' })], columns('request_id'))
    expect(cell(1, 'request_id')).toHaveTextContent('req-admin-visible-id')
    fireEvent.click(screen.getByTitle('keys.copyToClipboard'))
    expect(writeText).toHaveBeenCalledWith('req-admin-visible-id')
    expect(await screen.findByTitle('keys.copied')).toBeInTheDocument()
  })

  it('reports a failed request-ID copy without claiming success', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'))
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    renderTable([row({ request_id: 'req-copy-failure' })], columns('request_id'))
    fireEvent.click(screen.getByTitle('keys.copyToClipboard'))
    expect(await screen.findByText('common.copyFailed')).toBeInTheDocument()
    expect(screen.queryByTitle('keys.copied')).not.toBeInTheDocument()
  })

  it('renders and copies the user agent with success feedback', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    renderTable([row({ user_agent: 'Mozilla/5.0 TestAgent' })], columns('user_agent'))
    expect(cell(1, 'user_agent')).toHaveTextContent('Mozilla/5.0 TestAgent')
    fireEvent.click(screen.getByTitle('keys.copyToClipboard'))
    expect(writeText).toHaveBeenCalledWith('Mozilla/5.0 TestAgent')
    expect(await screen.findByTitle('keys.copied')).toBeInTheDocument()
  })

  it('renders a dash without a copy action for a missing request ID or user agent', () => {
    renderTable([row({ request_id: '', user_agent: null })], columns('request_id', 'user_agent'))
    expect(cell(1, 'request_id')).toHaveTextContent('-')
    expect(cell(1, 'user_agent')).toHaveTextContent('-')
    expect(screen.queryByTitle('keys.copyToClipboard')).not.toBeInTheDocument()
  })

  it('renders IP geolocation evidence alongside the address', () => {
    renderTable([row({ ip_address: '121.35.47.43' })], columns('ip_address'))
    expect(cell(1, 'ip_address')).toHaveTextContent('121.35.47.43')
    expect(cell(1, 'ip_address')).toHaveTextContent('CN · Guangdong · Shenzhen')
  })

  it.each([[true, 'admin.usage.userDeletedBadge'], [false, null]])('shows deleted badge only for deleted users (%s)', (deleted, badge) => {
    renderTable([row({ user: { id: 42, email: 'd@test.com', deleted_at: deleted ? '2026-05-28T00:00:00Z' : null } })], columns('user'))
    expect(cell(1, 'user')).toHaveTextContent('d@test.com')
    expect(cell(1, 'user').textContent?.includes(badge ?? 'not-a-badge')).toBe(deleted)
  })

  it('emits user ID and email on click and renders a dash when user data is absent', async () => {
    const onUserClick = vi.fn()
    renderTable([
      row({ api_key: { name: 'Key A' }, account: { name: 'Account A' }, group: { name: 'Group A' } }),
      row({ user: null, user_id: 2, api_key: null, account: null, group: null }, 2),
    ], columns('user', 'api_key', 'account', 'group'), { onUserClick })
    await userEvent.setup().click(screen.getByRole('button', { name: 'user@test.com' }))
    expect(onUserClick).toHaveBeenCalledWith(42, 'user@test.com')
    expect(cell(1, 'api_key')).toHaveTextContent('Key A')
    expect(cell(1, 'account')).toHaveTextContent('Account A')
    expect(cell(1, 'group')).toHaveTextContent('Group A')
    expect(cell(2, 'user')).toHaveTextContent('-#2')
    expect(cell(2, 'api_key')).toHaveTextContent('-')
    expect(cell(2, 'account')).toHaveTextContent('-')
    expect(cell(2, 'group')).toHaveTextContent('-')
  })

  it('never pins usage columns when API key visibility changes', async () => {
    const pinned = () => document.querySelectorAll('.sticky-col, [data-sticky]').length
    const view = renderTable([row()], columns('user', 'api_key', 'account', 'model'))
    expect(pinned()).toBe(0)
    view.rerender(<UsageTable data={[row()]} columns={columns('user', 'account', 'model')} />)
    expect(pinned()).toBe(0)
  })

  it.each([
    ['priority', 'default', 'admin.usage.serviceTierRequest Fast', 'admin.usage.serviceTierResponse default'],
    ['fast', 'priority', 'admin.usage.serviceTierRequest Fast', 'admin.usage.serviceTierResponse priority'],
    [null, null, 'admin.usage.serviceTierRequest admin.usage.serviceTierUnrecorded', 'admin.usage.serviceTierResponse admin.usage.serviceTierUnrecorded'],
    ['', '', 'admin.usage.serviceTierRequest admin.usage.serviceTierUnspecified', 'admin.usage.serviceTierResponse admin.usage.serviceTierNotReturned'],
  ])('renders separate requested/response tier lines for %s/%s', (requested_service_tier, response_service_tier, requestText, responseText) => {
    renderTable([row({ requested_service_tier, response_service_tier })], columns('service_tier'), { showServiceTier: true })
    expect(within(screen.getByTestId('service-tier-cell')).getAllByText(/./).map(node => node.textContent)).toEqual([requestText, responseText])
  })

  it('keeps tier snapshots and independent byte/token timing in the same row', () => {
    renderTable([row({ requested_service_tier: 'priority', response_service_tier: 'default', first_byte_ms: 81, first_token_ms: 1482, last_token_ms: 1734, first_output_kind: 'text' })], columns('service_tier', 'latency'), { showServiceTier: true })
    expect(screen.getByTestId('service-tier-cell')).toHaveTextContent('admin.usage.serviceTierRequest Fast')
    expect(screen.getByTestId('service-tier-cell')).toHaveTextContent('admin.usage.serviceTierResponse default')
    expect(screen.getByTestId('first-latency-value')).toHaveTextContent('81ms')
    fireEvent.mouseEnter(screen.getByTestId('latency-details-trigger'))
    const detail = screen.getByTestId('latency-details-tooltip')
    expect(within(detail).getByTestId('detail-first-byte')).toHaveTextContent('81ms')
    expect(detail).toHaveTextContent('1.48s')
    expect(detail).toHaveTextContent('1.73s')
  })

  it('does not expose snapshot tiers unless explicitly enabled', () => {
    renderTable([row({ service_tier: 'priority', requested_service_tier: 'priority', response_service_tier: 'provider-tier' })], columns('service_tier', 'cost'))
    expect(screen.queryByTestId('service-tier-cell')).not.toBeInTheDocument()
    openCostTooltip()
    expect(screen.getByTestId('billing-service-tier')).toHaveTextContent('usage.serviceTierPriority')
    expect(document.body).not.toHaveTextContent('provider-tier')
  })

  it.each(['native', 'codex_cli_bridge', 'codex_cli_task'])('labels %s outbound evidence and its declarations', outbound_transport => {
    const evidence = outbound_transport === 'codex_cli_task' ? 'cli_process' : 'gateway_send'
    renderTable([row({
      user_agent: 'codex-tui/0.177.4',
      outbound_transport,
      outbound_metadata: {
        transport: outbound_transport, evidence, cli_version: '0.177.4', user_agent: 'native-agent',
        originator: 'codex_cli_rs', client_version: '0.177.4', tier_known: true, service_tier: 'priority',
      },
    })], columns('outbound'))
    const outbound = screen.getByTestId('outbound-cell')
    expect(outbound).toHaveTextContent('admin.usage.inboundEvidence: codex-tui/0.177.4')
    if (outbound_transport === 'codex_cli_task') {
      expect(outbound).toHaveTextContent('admin.usage.outboundCLITaskEvidence')
      expect(outbound).toHaveTextContent('admin.usage.outboundCliVersion: 0.177.4')
      expect(outbound).not.toHaveTextContent('native-agent')
      return
    }
    expect(outbound).toHaveTextContent(`${outbound_transport === 'native' ? 'admin.usage.outboundNativeEvidence' : 'admin.usage.outboundBridgeEvidence'}: native-agent`)
    expect(outbound).toHaveTextContent('admin.usage.outboundOriginator: codex_cli_rs')
    expect(outbound).toHaveTextContent('admin.usage.outboundClientVersion: 0.177.4')
    expect(outbound).toHaveTextContent('admin.usage.outboundTier: priority')
    if (outbound_transport === 'codex_cli_bridge') expect(outbound).toHaveTextContent('admin.usage.outboundCliVersion: 0.177.4')
  })

  it('keeps the send label when the user agent is missing and reports tier states', () => {
    renderTable([row({ user_agent: null, outbound_transport: 'native', outbound_metadata: { transport: 'native', evidence: 'gateway_send', tier_known: false } })], columns('outbound'))
    const outbound = screen.getByTestId('outbound-cell')
    expect(outbound).toHaveTextContent('admin.usage.inboundEvidence: —')
    expect(outbound).toHaveTextContent('admin.usage.outboundNativeEvidence: admin.usage.outboundUserAgentMissing')
    expect(outbound).toHaveTextContent('admin.usage.outboundTier: admin.usage.outboundTierUnknown')
  })

  it('uses one message for unknown, null or omitted metadata', () => {
    renderTable([
      row({ outbound_transport: 'unknown', outbound_metadata: null }, 1),
      row({ outbound_transport: 'unknown' }, 2),
    ], columns('outbound'))
    const cells = screen.getAllByTestId('outbound-cell')
    for (const outbound of cells) {
      expect(outbound).toHaveTextContent('admin.usage.outboundNotRecorded')
      expect(outbound).not.toHaveTextContent('N/A')
    }
  })
})

describe('UsageTable latency boundaries', () => {
  it.each([
    [25, '25ms', 'text-emerald-600'], [1200, '1.20s', 'text-emerald-600'], [5000, '5.00s', 'text-emerald-600'],
    [10_000, '10.00s', 'text-amber-600'], [30_000, '30.00s', 'text-orange-600'], [60_000, '60.00s', 'text-red-600'],
    [0, '0ms', 'text-emerald-600'], [999, '999ms', 'text-emerald-600'], [1000, '1.00s', 'text-emerald-600'],
    [59_999, '60.00s', 'text-orange-600'], [null, '-', 'surface-muted'],
  ])('formats first-byte %s as %s with %s health styling', (first_byte_ms, text, className) => {
    renderTable([row({ first_byte_ms })], columns('latency'))
    expect(screen.getByTestId('first-latency-value')).toHaveTextContent(text)
    expect(screen.getByTestId('first-latency-value')).toHaveClass(className)
  })

  it.each([
    [999, '999ms'], [1000, '1.00s'], [59_999, '60.00s'], [60_000, '1m 0s'], [3_600_000, '1h 0m'], [3_661_000, '1h 1m'], [null, '-'],
  ])('formats duration %s as %s', (duration_ms, text) => {
    renderTable([row({ duration_ms })], columns('latency'))
    expect(screen.getByTestId('latency-duration')).toHaveTextContent(text)
  })

  it('never borrows historical token timing for a missing first byte, but preserves zero', () => {
    renderTable([
      row({ first_byte_ms: null, first_token_ms: 55, timing_version: 0 }),
      row({ first_byte_ms: 0, first_token_ms: 85 }, 2),
      row({ first_byte_ms: 65, first_token_ms: 88 }, 3),
    ], columns('latency'))
    expect(screen.getAllByTestId('first-latency-value').map(node => node.textContent)).toEqual(['-', '0ms', '65ms'])
  })

  it('renders missing duration and media first output with neutral latency styles', () => {
    renderTable([row({ first_token_ms: null, first_output_ms: 75, first_output_kind: 'image', duration_ms: null })], columns('latency'))
    expect(screen.getByTestId('first-latency-value')).toHaveClass('surface-muted')
    expect(screen.getByTestId('latency-bar')).toHaveClass('bg-gray-300')
    expect(screen.getByTestId('latency-duration')).toHaveClass('surface-muted')
    expect(screen.getByTestId('latency-duration')).toHaveTextContent('-')
    expect(screen.getByTestId('latency-details-trigger')).toBeInTheDocument()
  })

  it('colors the latency bar with the solid severity tone and retains timing details', () => {
    renderTable([row({ first_byte_ms: 1200, first_token_ms: 45000, last_token_ms: 50000, first_output_ms: 45000, first_output_kind: 'text', duration_ms: 55000 })], columns('latency'))
    expect(screen.getByTestId('first-latency-value')).toHaveClass('text-emerald-600')
    expect(screen.getByTestId('latency-bar')).toHaveClass('bg-emerald-500')
    expect(screen.getByTestId('latency-bar')).not.toHaveClass('bg-orange-500')
    fireEvent.mouseEnter(screen.getByTestId('latency-details-trigger'))
    const detail = screen.getByTestId('latency-details-tooltip')
    expect(detail).toHaveTextContent('45.00s')
    expect(detail).toHaveTextContent('50.00s')
    expect(detail).toHaveTextContent('usage.latencyOutputKindText')
    expect(detail).toHaveTextContent('1.20s')
  })

  it('explains when first output and first token differ without hiding modality details', () => {
    renderTable([row({ first_byte_ms: 25, first_token_ms: 120, first_output_ms: 40, first_output_kind: 'image', duration_ms: 500 })], columns('latency'))
    fireEvent.mouseEnter(screen.getByTestId('latency-details-trigger'))
    const detail = screen.getByTestId('latency-details-tooltip')
    expect(detail).toHaveTextContent('usage.latencyFirstImage')
    expect(detail).toHaveTextContent('40ms')
    expect(detail).toHaveTextContent('120ms')
    expect(detail).toHaveTextContent('usage.latencyMixedModalityHint')
  })

  it('renders latency details tooltip variants and reacts to focus, click, keyboard and blur events', () => {
    renderTable([
      row({ first_byte_ms: 0, first_output_kind: 'image', first_output_ms: 80, first_token_ms: 120, last_token_ms: 200, duration_ms: 500, output_tokens: 50 }, 1),
      row({ first_byte_ms: null, first_output_kind: 'audio', first_output_ms: 70, first_token_ms: null, last_token_ms: null, duration_ms: 400, output_tokens: 0, image_output_tokens: 0 }, 2),
      row({ first_output_kind: 'reasoning', first_output_ms: 85, first_token_ms: 85, last_token_ms: 95, duration_ms: 300, output_tokens: 30 }, 3),
      row({ first_output_kind: 'tool', first_output_ms: null, first_token_ms: 80, last_token_ms: 90, duration_ms: 300, output_tokens: 30 }, 4),
      row({ first_output_kind: 'text', first_output_ms: 120, first_token_ms: 100, last_token_ms: 200, duration_ms: 300, output_tokens: 30 }, 5),
      row({ first_output_kind: 'compaction', first_output_ms: null, first_token_ms: null, last_token_ms: null, duration_ms: 300, output_tokens: 30, is_complete: false }, 6),
      row({ first_output_kind: 'custom', first_output_ms: 60, first_token_ms: 60, last_token_ms: 70, duration_ms: 300, output_tokens: 30, first_byte_ms: 20 }, 7),
    ], columns('latency'))
    const triggers = screen.getAllByTestId('latency-details-trigger')
    expect(triggers).toHaveLength(7)

    fireEvent.focus(triggers[0])
    const focusedText = screen.getByTestId('latency-details-tooltip').textContent ?? ''
    for (const expected of [
      'usage.latencyDetails', 'usage.latencyFirstOutputKind', 'usage.latencyFirstImage',
      'usage.latencyFirstToken', 'usage.latencyLastToken', 'usage.latencyDuration', 'usage.latencyMixedModalityHint',
    ]) expect(focusedText).toContain(expected)
    fireEvent.blur(triggers[0])
    expect(screen.queryByTestId('latency-details-tooltip')).not.toBeInTheDocument()

    fireEvent.click(triggers[1])
    const audioText = screen.getByTestId('latency-details-tooltip').textContent ?? ''
    expect(audioText).toContain('usage.latencyFirstByteUnavailable')
    expect(audioText).toContain('usage.latencyFirstAudio')
    expect(audioText).toContain('usage.timingUnavailableNoTokens')
    fireEvent.keyDown(triggers[1], { key: 'Escape' })
    expect(screen.queryByTestId('latency-details-tooltip')).not.toBeInTheDocument()

    for (const [index, expected] of [
      [2, 'usage.latencyFirstReasoning'], [3, 'usage.latencyFirstTool'], [4, 'usage.latencyMixedModalityHint'],
      [5, 'usage.latencyCompaction'], [6, 'custom'],
    ] as const) {
      fireEvent.click(triggers[index])
      expect(screen.getByTestId('latency-details-tooltip')).toHaveTextContent(expected)
      fireEvent.mouseLeave(triggers[index])
      expect(screen.queryByTestId('latency-details-tooltip')).not.toBeInTheDocument()
    }

    fireEvent.keyDown(triggers[2], { key: 'Enter' })
    expect(screen.getByTestId('latency-details-tooltip')).toBeInTheDocument()
    fireEvent.mouseLeave(triggers[2])
    expect(screen.queryByTestId('latency-details-tooltip')).not.toBeInTheDocument()

    fireEvent.click(triggers[5])
    expect(screen.getByTestId('latency-details-tooltip')).toHaveTextContent('usage.timingUnavailableCompaction')
    fireEvent.mouseLeave(triggers[5])
    expect(screen.queryByTestId('latency-details-tooltip')).not.toBeInTheDocument()
  })

  it.each([
    ['stream', true, 'token', 0, 375, 0, 0, 721, 10_860, 10_860, '34.5 tok/s'],
    ['ws_v2', true, 'token', 0, 50, 0, 0, 1000, 2000, 2000, '25 tok/s'],
    ['stream', true, 'token', 1, 105, 5, 0, 100, 1100, 1100, '90.9 tok/s'],
    ['stream', true, 'token', 0, 150, 0, 50, 100, 1100, 1100, '90.9 tok/s'],
    ['sync', false, 'token', 0, 100, 0, 0, 100, 1000, 1000, '100 tok/s'],
    ['stream', true, 'token', 0, 100, 0, 0, 100, 100, 100, '1000 tok/s'],
    ['stream', true, 'token', 0, 5, 5, 0, 100, 1000, 1000, '-'],
    ['stream', true, 'token', 0, 100, 0, 0, 100, null, 1100, '90.9 tok/s'],
    ['stream', true, 'token', 0, 100, 0, 0, 100, 250, 250, '400 tok/s'],
    ['stream', true, 'token', 0, 7, 0, 0, 100, 1100, 1100, '6.4 tok/s'],
    ['stream', true, 'token', 0, 1000, 0, 0, 100, 600, 600, '1667 tok/s'],
    ['stream', true, 'token', 0, 8, 0, 0, 100, 10_100, 10_100, '0.8 tok/s'],
    ['stream', true, 'token', 0, 8, 0, 0, 100, 400, 400, '20 tok/s'],
    ['stream', true, 'token', 0, 150, 0, 0, 100, 400, 400, '375 tok/s'],
    ['stream', true, 'token', 0, 300, 0, 0, 100, 400, 400, '750 tok/s'],
  ])('uses total-duration non-media TPS for %s/%s/%s image=%s output=%s', (request_type, stream, billing_mode, image_count, output_tokens, image_output_tokens, audio_output_tokens, first_token_ms, last_token_ms, duration_ms, expected) => {
    renderTable([row({ request_type, stream, billing_mode, image_count, output_tokens, image_output_tokens, audio_output_tokens, first_token_ms, last_token_ms, duration_ms, first_output_ms: first_token_ms, first_output_kind: 'text' })], columns('latency'))
    expect(screen.getByTestId('latency-tps')).toHaveTextContent(expected)
    expect(screen.getByTestId('latency-tps')).not.toHaveAttribute('title')
  })

  it('keeps very low positive TPS visible and excludes compaction-only results', () => {
    renderTable([
      row({ request_type: 'stream', stream: true, first_output_kind: 'text', first_token_ms: 100, last_token_ms: 120000, duration_ms: 120500, output_tokens: 1 }),
      row({ request_type: 'stream', stream: true, first_output_kind: 'compaction', first_token_ms: null, last_token_ms: null, duration_ms: 1000, output_tokens: 100 }, 2),
    ], columns('latency'))
    expect(screen.getAllByTestId('latency-tps').map(node => node.textContent)).toEqual(['0.0083 tok/s', '-'])
  })

  it('explains incomplete averages in the cell detail tooltip', () => {
    renderTable([row({ request_type: 'stream', stream: true, first_output_kind: 'text', first_output_ms: 100, first_token_ms: 100, duration_ms: 1000, output_tokens: 20, is_complete: false })], columns('latency'))
    expect(screen.getByTestId('latency-tps')).toHaveTextContent('20 tok/s')
    fireEvent.mouseEnter(screen.getByTestId('latency-details-trigger'))
    expect(screen.getByTestId('latency-tps-note')).toHaveTextContent('usage.averageTpsIncomplete')
  })

  it('does not calculate TPS for live sessions or invalid timing', () => {
    renderTable([
      row({ request_type: 'live', output_tokens: 100, duration_ms: 1000, first_token_ms: 100 }),
      row({ output_tokens: -1, duration_ms: 1000, first_token_ms: 100 }, 2),
      row({ output_tokens: 100, duration_ms: 0, first_token_ms: 100 }, 3),
    ], columns('latency'))
    expect(screen.getAllByTestId('latency-tps').map(node => node.textContent)).toEqual(['-', '-', '-'])
  })
})

describe('UsageTable sorting and loading', () => {
  const sortableColumns = () => columns('model')

  it('sorts model names ascending then descending through observable header state', async () => {
    renderTable([row({ model: 'Beta' }), row({ model: 'Alpha' }, 2)], sortableColumns(), { defaultSortKey: 'model', defaultSortOrder: 'asc' })
    expect(document.querySelectorAll('tbody tr')).toHaveLength(2)
    expect(document.querySelector('tbody tr [data-field="model"]')).toHaveTextContent('Alpha')
    await userEvent.setup().click(screen.getByRole('button', { name: 'model' }))
    expect(document.querySelector('tbody tr [data-field="model"]')).toHaveTextContent('Beta')
    expect(screen.getByRole('columnheader', { name: 'model' })).toHaveAttribute('aria-sort', 'descending')
  })

  it('sorts numeric strings numerically and keeps empty values last in ascending order', () => {
    renderTable([row({ model: '10' }), row({ model: '2' }, 2), row({ model: '' }, 3)], sortableColumns(), { defaultSortKey: 'model', defaultSortOrder: 'asc' })
    expect(Array.from(document.querySelectorAll('tbody tr [data-field="model"]')).map(node => node.textContent)).toEqual(['2', '10', ''])
  })

  it('does not locally reorder server-sorted rows and emits each requested order', async () => {
    const onSort = vi.fn()
    renderTable([row({ model: 'Beta' }), row({ model: 'Alpha' }, 2)], columns('model', 'created_at'), { serverSideSort: true, defaultSortKey: 'created_at', defaultSortOrder: 'desc', onSort })
    expect(document.querySelector('tbody tr [data-field="model"]')).toHaveTextContent('Beta')
    await userEvent.setup().click(screen.getByRole('button', { name: 'created_at' }))
    expect(onSort).toHaveBeenLastCalledWith('created_at', 'asc')
    await userEvent.setup().click(screen.getByRole('button', { name: 'created_at' }))
    expect(onSort).toHaveBeenLastCalledWith('created_at', 'desc')
    await userEvent.setup().click(screen.getByRole('button', { name: 'model' }))
    expect(onSort).toHaveBeenLastCalledWith('model', 'asc')
    await userEvent.setup().click(screen.getByRole('button', { name: 'model' }))
    expect(onSort).toHaveBeenLastCalledWith('model', 'desc')
    expect(document.querySelector('tbody tr [data-field="model"]')).toHaveTextContent('Beta')
  })

  it('does not emit sorting for non-sortable columns', async () => {
    const onSort = vi.fn()
    renderTable([row()], columns('user'), { onSort })
    await userEvent.setup().click(screen.getByText('user', { selector: 'th span' }))
    expect(onSort).not.toHaveBeenCalled()
  })

  it('opens the details popover on tap and closes it on outside pointer input', () => {
    renderTable([row({ actual_cost: 0.1, total_cost: 0.2 }, 1)], columns('cost'))
    const trigger = screen.getAllByTestId('cost-details-trigger')[0]
    fireEvent.click(trigger)
    expect(screen.getByText('usage.costDetails')).toBeInTheDocument()
    fireEvent.pointerDown(document.body)
    expect(screen.queryByText('usage.costDetails')).not.toBeInTheDocument()
  })

  it('shows loading skeletons instead of the empty message while the first page loads', () => {
    renderTable([], columns('model'), { loading: true })
    expect(screen.queryByText('usage.noRecords')).not.toBeInTheDocument()
    expect(document.querySelectorAll('tbody tr')).toHaveLength(5)
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument()
  })
})
