import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import BulkEditAccountDialog, { buildBulkUpdatePayload, emptyBulkDraft, type BulkTarget } from '../BulkEditAccountDialog'
import { setAdminSupportContext } from '@/utils/adminSupportContext'

const api = vi.hoisted(() => ({ bulkUpdate: vi.fn(), checkMixedChannelRisk: vi.fn() }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/api/admin/accounts', () => ({ default: api }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: typeof toast }) => unknown) => selector({ showToast: toast }), { getState: () => ({ showToast: toast }) }) }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const target: BulkTarget = { mode: 'selected', count: 2, ids: [1, 2], platforms: ['openai'] }
function dialog(overrides: Partial<Parameters<typeof BulkEditAccountDialog>[0]> = {}) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>
    <BulkEditAccountDialog open onClose={vi.fn()} onSaved={vi.fn()} target={target} groups={[]} proxies={[]} {...overrides} />
  </QueryClientProvider>
}

beforeEach(() => {
  vi.clearAllMocks()
  setAdminSupportContext(null)
  api.bulkUpdate.mockResolvedValue({ success: 2, failed: 0, results: [] })
  api.checkMixedChannelRisk.mockResolvedValue({ has_risk: false })
})

describe('BulkEditAccountDialog payload coverage', () => {
  it('maps every enabled section and openai-only toggle with backend sentinels', () => {
    const draft = {
      ...emptyBulkDraft(),
      proxy: true, proxyId: null, concurrency: true, concurrencyValue: 4, loadFactor: true, loadFactorValue: 0.5,
      priority: true, priorityValue: 3, rate: true, rateValue: 2, status: true, statusValue: 'inactive' as const,
      groups: true, groupIds: [2, 3], baseUrl: true, baseUrlValue: '  https://api.example/v1  ',
      modelRestriction: true, restrictionMode: 'mapping' as const, mappings: { a: 'b' },
      customErrors: true, errorCodes: [400, 500], warmup: true, warmupValue: true,
      headerOverride: true, headerOverrideValue: true, headerOverrides: { 'X-A': '1' },
      openaiPassthrough: true, openaiPassthroughValue: false, passthroughFilter: true, passthroughFilterValue: false,
      flatten: true, flattenValue: true, longContext: true, longContextValue: true, ignoreTier: true, ignoreTierValue: true,
      imageTiers: true, imageTiersValue: ['1K', '4K'], capabilities: true, capabilitiesValue: ['chat_completions', 'embeddings', 'seedance'],
      responsesMode: true, responsesModeValue: 'force_responses', oauthWs: true, oauthWsMode: 'ctx_pool',
      apiKeyWs: true, apiKeyWsMode: 'off', codexOnly: true, codexOnlyValue: true, fingerprint: true, fingerprintValue: 'session',
      compact: true, compactValue: 'force_on', compactMapping: true, compactMappings: { c: 'd' },
      rpm: true, rpmValue: 50, rpmStrategy: 'sticky_exempt', rpmBuffer: 5, umq: true, umqMode: 'throttle',
    }
    expect(buildBulkUpdatePayload(draft, { ...target, platforms: ['openai'] })).toEqual({
      account_ids: [1, 2],
      proxy_id: 0, concurrency: 4, load_factor: 0.5, priority: 3, rate_multiplier: 2, status: 'inactive', group_ids: [2, 3],
      credentials: {
        base_url: 'https://api.example/v1',
        model_mapping: { a: 'b' }, custom_error_codes_enabled: true, custom_error_codes: [400, 500],
        intercept_warmup_requests: true, header_override_enabled: true, header_overrides: { 'X-A': '1' },
        openai_capabilities: ['chat_completions', 'embeddings', 'seedance'], compact_model_mapping: { c: 'd' },
      },
      extra: {
        openai_passthrough: false, openai_oauth_passthrough: false, openai_passthrough_model_filter: false,
        openai_responses_flatten_namespaces: true, openai_long_context_billing_enabled: true,
        openai_ignore_default_service_tier_downgrade: true, openai_image_size_tiers: ['1K', '4K'],
        openai_responses_mode: 'force_responses', openai_oauth_responses_websockets_v2_mode: 'ctx_pool',
        openai_oauth_responses_websockets_v2_enabled: true, openai_apikey_responses_websockets_v2_mode: 'off',
        openai_apikey_responses_websockets_v2_enabled: false, codex_cli_only: true, codex_fingerprint_mode: 'session',
        openai_compact_mode: 'force_on', base_rpm: 50, rpm_strategy: 'sticky_exempt', rpm_sticky_buffer: 5,
        user_msg_queue_mode: 'throttle', user_msg_queue_enabled: false,
      },
    })
  })

  it('uses null/empty sentinels for default image tiers, capabilities, responses mode and disabled headers', () => {
    const draft = {
      ...emptyBulkDraft(),
      baseUrl: true, baseUrlValue: 'https://api.example',
      modelRestriction: true, restrictionMode: 'whitelist' as const, allowedModels: ['gpt-5'],
      headerOverride: true, headerOverrideValue: false, headerOverrides: { ignored: '1' },
      imageTiers: true, capabilities: true, responsesMode: true,
      oauthWs: true, oauthWsMode: 'off', apiKeyWs: true, apiKeyWsMode: 'passthrough',
      rpm: true, rpmValue: 0, rpmBuffer: 0, umq: true, umqMode: 'serialize',
    }
    expect(buildBulkUpdatePayload(draft, { ...target, platforms: ['openai'] })).toEqual({
      account_ids: [1, 2],
      credentials: {
        base_url: 'https://api.example', model_mapping: { 'gpt-5': 'gpt-5' },
        header_override_enabled: false, header_overrides: {}, openai_capabilities: null,
      },
      extra: {
        openai_image_size_tiers: [], openai_responses_mode: null,
        openai_oauth_responses_websockets_v2_mode: 'off', openai_oauth_responses_websockets_v2_enabled: false,
        openai_apikey_responses_websockets_v2_mode: 'passthrough', openai_apikey_responses_websockets_v2_enabled: true,
        base_rpm: 0, rpm_strategy: 'tiered', rpm_sticky_buffer: 0, user_msg_queue_mode: 'serialize', user_msg_queue_enabled: false,
      },
    })
  })

  it('adds ollama API base URLs from a trimmed base URL', () => {
    const result = buildBulkUpdatePayload(
      { ...emptyBulkDraft(), baseUrl: true, baseUrlValue: 'https://ollama.example/v1' },
      { ...target, platforms: ['ollama_cloud'] },
    )
    expect(result).toEqual({
      account_ids: [1, 2],
      credentials: {
        base_url: 'https://ollama.example/v1',
        api_base_urls: { chat_completions: 'https://ollama.example/v1', responses: 'https://ollama.example/v1', anthropic: 'https://ollama.example' },
      },
    })
  })

  it('suppresses model mapping during openai passthrough filtering and omits openai fields for other platforms', () => {
    const passthrough = {
      ...emptyBulkDraft(),
      modelRestriction: true, allowedModels: ['gpt-5'],
      openaiPassthrough: true, openaiPassthroughValue: true, passthroughFilter: true, passthroughFilterValue: false,
      flatten: true, codexOnly: true, fingerprint: true, compact: true,
    }
    expect(buildBulkUpdatePayload(passthrough, { ...target, platforms: ['anthropic'] })).toEqual({
      account_ids: [1, 2],
      credentials: { model_mapping: { 'gpt-5': 'gpt-5' } },
    })
    const filtered = buildBulkUpdatePayload(passthrough, { mode: 'filtered', count: 3, filters: { platform: 'openai' }, platforms: ['openai'] }, true)
    expect(filtered).toEqual({
      filters: { platform: 'openai' },
      extra: {
        openai_passthrough: true, openai_passthrough_model_filter: false,
        openai_responses_flatten_namespaces: false, codex_cli_only: false, codex_fingerprint_mode: 'device', openai_compact_mode: 'auto',
      },
      confirm_mixed_channel_risk: true,
    })
  })
})

describe('BulkEditAccountDialog UI coverage', () => {
  it('renders every section control, submits edited values and reports result/failures', async () => {
    const user = userEvent.setup()
    api.bulkUpdate.mockResolvedValueOnce({ success: 0, failed: 2, results: [] })
    const onSaved = vi.fn()
    render(dialog({ groups: [{ id: 3, name: 'Team', platform: 'openai' }], proxies: [{ id: 7, name: 'Proxy A' }], onSaved }))
    const switches = [
      'Enable Proxy', 'Enable Concurrency', 'Enable Load factor', 'Enable Priority', 'Enable Rate multiplier',
      'Enable Status', 'Enable Groups', 'Enable Base URL', 'Enable Model restriction', 'Enable Custom error codes',
      'Enable Intercept warmup requests', 'Enable Header overrides', 'Enable OpenAI passthrough', 'Enable Passthrough model filter',
      'Enable Flatten response namespaces', 'Enable Long-context billing', 'Enable Ignore default service-tier downgrade',
      'Enable Image size tiers', 'Enable Endpoint capabilities', 'Enable Responses mode', 'Enable OAuth WebSocket mode',
      'Enable API-key WebSocket mode', 'Enable Codex CLI only', 'Enable Codex fingerprint mode', 'Enable Compact mode',
      'Enable Compact model mapping', 'Enable RPM limit', 'Enable User message queue mode',
    ]
    for (const name of switches) await user.click(screen.getByRole('switch', { name }))
    const inputs = screen.getAllByRole('spinbutton')
    fireEvent.change(inputs[0]!, { target: { value: '5' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Base URL' }), { target: { value: 'https://bulk.example' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Allowed models' }), { target: { value: 'gpt-5\ngpt-4' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Custom error codes' }), { target: { value: '400, 500' } })
    await user.click(screen.getByRole('checkbox', { name: 'Team' }))
    await user.click(screen.getByRole('checkbox', { name: '1K' }))
    await user.click(screen.getByRole('checkbox', { name: 'seedance' }))
    await user.click(screen.getByRole('switch', { name: 'Intercept warmup requests' }))
    await user.click(screen.getByRole('switch', { name: 'Header overrides enabled' }))
    await user.click(screen.getByRole('switch', { name: 'OpenAI passthrough enabled' }))
    const headerFieldset = screen.getByText('Header overrides', { selector: 'legend' }).closest('fieldset')!
    await user.click(within(headerFieldset).getByRole('button', { name: 'Add mapping' }))
    fireEvent.change(within(headerFieldset).getByRole('textbox', { name: 'Header 1' }), { target: { value: 'X-Bulk' } })
    fireEvent.change(within(headerFieldset).getByRole('textbox', { name: 'Value 1' }), { target: { value: '1' } })
    await user.click(screen.getByRole('button', { name: 'Apply to 2 selected accounts' }))
    await waitFor(() => expect(api.bulkUpdate).toHaveBeenCalledTimes(1))
    const payload = api.bulkUpdate.mock.calls[0][0]
    expect(payload).toMatchObject({
      account_ids: [1, 2], concurrency: 5, group_ids: [3], credentials: {
        base_url: 'https://bulk.example',
        custom_error_codes_enabled: true, custom_error_codes: [400, 500],
        intercept_warmup_requests: true, header_override_enabled: true, header_overrides: { 'X-Bulk': '1' },
        openai_capabilities: ['chat_completions', 'embeddings', 'seedance'],
      },
      extra: { openai_passthrough: true, openai_image_size_tiers: ['2K', '4K'] },
    })
    expect(payload.credentials).not.toHaveProperty('model_mapping')
    expect(await screen.findByText(/"failed": 2/)).toBeInTheDocument()
    expect(onSaved).not.toHaveBeenCalled()

    api.bulkUpdate.mockRejectedValueOnce({ status: 500 })
    await user.click(screen.getByRole('button', { name: 'Apply to 2 selected accounts' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Bulk update failed')

    api.bulkUpdate.mockRejectedValueOnce({ status: 409, error: 'mixed_channel_warning', message: 'confirm first' })
    await user.click(screen.getByRole('button', { name: 'Apply to 2 selected accounts' }))
    expect(await screen.findByRole('dialog', { name: 'Confirm mixed-channel group binding' })).toBeInTheDocument()
  })

  it('uses fallback mixed-channel messages and blocks closing while a save is pending', async () => {
    const user = userEvent.setup()
    let resolveSave!: (value: unknown) => void
    api.bulkUpdate.mockReturnValueOnce(new Promise(resolve => { resolveSave = resolve }))
    const onClose = vi.fn()
    const view = render(dialog({ onClose }))
    await user.click(screen.getByRole('button', { name: 'Apply to 2 selected accounts' }))
    expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled()
    await act(async () => resolveSave({ success: 1, failed: 0, results: [] }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('success', expect.anything()))
    view.unmount()

    api.checkMixedChannelRisk.mockRejectedValueOnce('offline')
    const first = render(dialog({ groups: [{ id: 3, name: 'Team', platform: 'openai' }] }))
    await user.click(screen.getByRole('switch', { name: 'Enable Groups' }))
    await user.click(screen.getByRole('checkbox', { name: 'Team' }))
    await user.click(screen.getByRole('button', { name: 'Apply to 2 selected accounts' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not validate mixed-channel group risk')
    first.unmount()

    api.checkMixedChannelRisk.mockResolvedValueOnce({ has_risk: true })
    render(dialog({ groups: [{ id: 3, name: 'Team', platform: 'openai' }] }))
    await user.click(screen.getByRole('switch', { name: 'Enable Groups' }))
    await user.click(screen.getByRole('checkbox', { name: 'Team' }))
    await user.click(screen.getByRole('button', { name: 'Apply to 2 selected accounts' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Mixed-channel group binding requires confirmation.')
  })
})
