import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import BulkEditAccountModal from '../BulkEditAccountModal'

const api = vi.hoisted(() => ({ bulkUpdate: vi.fn(), checkMixedChannelRisk: vi.fn() }))
const notices = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn(), showInfo: vi.fn() }))
vi.mock('i18next', () => ({ default: { t: (key: string) => key, resolvedLanguage: 'en', language: 'en' } }))
vi.mock('@/api/admin', () => ({ adminAPI: { accounts: api } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: object) => unknown) => selector(notices), { getState: () => notices }) }))
vi.mock('@/api/admin/accounts', () => ({ default: { getAntigravityDefaultModelMapping: vi.fn() } }))

const modal = (platforms: string[] = ['openai'], types: string[] = ['oauth'], extra: Record<string, unknown> = {}) => <BulkEditAccountModal show accountIds={[1, 2]} selectedPlatforms={platforms as never} selectedTypes={types as never} proxies={[]} groups={[]} {...extra} />
const byId = (id: string) => document.querySelector<HTMLElement>(`#${id}`)!
const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!
const flush = async () => { await act(async () => {}) }
async function check(id: string) { await act(async () => { fireEvent.click(byId(id)) }) }
async function choose(testid: string, label: string) {
  const user = userEvent.setup()
  await user.click(within(document.querySelector<HTMLElement>(`[data-testid="${testid}"]`)!).getByRole('combobox'))
  await user.click(screen.getByRole('option', { name: label }))
}
async function submit() { await act(async () => { fireEvent.submit(document.querySelector<HTMLFormElement>('#bulk-edit-account-form')!) }) }
beforeEach(() => { vi.clearAllMocks(); api.bulkUpdate.mockResolvedValue({ success: 2, failed: 0, results: [] }); api.checkMixedChannelRisk.mockResolvedValue({ has_risk: false }) })
describe('BulkEditAccountModal payload boundaries', () => {
  it('submits an explicitly enabled empty model restriction as an empty mapping', async () => {
    render(modal(['anthropic'], ['apikey']))
    await check('bulk-edit-model-restriction-enabled')
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], { credentials: { model_mapping: {} } })
  })
  it.each(['https://api.x.ai/v1', 'https://relay.example.com/v1'])('allows Grok OAuth endpoint %s', async baseUrl => {
    render(modal(['grok'], ['oauth']))
    await check('bulk-edit-base-url-enabled')
    await act(async () => { fireEvent.change(byId('bulk-edit-base-url'), { target: { value: baseUrl } }) })
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], { credentials: { base_url: baseUrl } })
  })
  it('offers five Grok presets only for all-Grok targets and applies the regional preset', async () => {
    const view = render(modal(['grok'], ['oauth']))
    const presets = document.querySelectorAll('[data-testid="grok-base-url-preset"]')
    expect(presets).toHaveLength(5)
    await act(async () => { fireEvent.click(presets[2]) })
    expect(byId('bulk-edit-base-url-enabled')).toBeChecked()
    expect(byId('bulk-edit-base-url')).toHaveValue('https://us-east-1.api.x.ai/v1')
    view.unmount()
    render(modal(['grok', 'anthropic'], ['apikey']))
    expect(document.querySelectorAll('[data-testid="grok-base-url-preset"]')).toHaveLength(0)
  })
  it.each(['kimi', 'zhipu', 'deepseek', 'minimax'])('shows header overrides for %s API keys but not OAuth', async platform => {
    const view = render(modal([platform], ['apikey']))
    expect(byId('bulk-edit-header-override-enabled')).not.toBeNull()
    view.unmount()
    render(modal([platform], ['oauth']))
    expect(byId('bulk-edit-header-override-enabled')).toBeNull()
  })
  it('keeps existing model filtering when only OpenAI passthrough is enabled', async () => {
    render(modal())
    await check('bulk-edit-openai-passthrough-enabled')
    await act(async () => { fireEvent.click(byId('bulk-edit-openai-passthrough-toggle')!) })
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], { extra: { openai_passthrough: true } })
  })
  it('persists explicit false when passthrough is only disabled', async () => {
    render(modal())
    await check('bulk-edit-openai-passthrough-enabled')
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], { extra: { openai_passthrough: false, openai_oauth_passthrough: false } })
  })
  it('exposes namespace flattening and WS mode only for strict OAuth targets', async () => {
    const view = render(modal())
    expect(byId('bulk-edit-openai-flatten-namespaces-enabled')).not.toBeNull()
    expect(byId('bulk-edit-openai-ws-mode-enabled')).not.toBeNull()
    view.unmount()
    render(modal(['openai'], ['oauth', 'apikey']))
    expect(byId('bulk-edit-openai-flatten-namespaces-enabled')).toBeNull()
    expect(byId('bulk-edit-openai-ws-mode-enabled')).toBeNull()
  })
  it('submits OAuth WS mode and enabled state together', async () => {
    render(modal())
    await check('bulk-edit-openai-ws-mode-enabled')
    await choose('bulk-edit-openai-ws-mode-select', 'admin.accounts.openai.wsModeHttpBridge')
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledWith([1, 2], { extra: { openai_oauth_responses_websockets_v2_mode: 'http_bridge', openai_oauth_responses_websockets_v2_enabled: true } })
  })
  it('submits API-key WS mode independently', async () => {
    render(modal(['openai'], ['apikey']))
    expect(byId('bulk-edit-openai-ws-mode-enabled')).toBeNull()
    await check('bulk-edit-openai-apikey-ws-mode-enabled')
    await choose('bulk-edit-openai-apikey-ws-mode-select', 'admin.accounts.openai.wsModeCtxPool')
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledWith([1, 2], { extra: { openai_apikey_responses_websockets_v2_mode: 'ctx_pool', openai_apikey_responses_websockets_v2_enabled: true } })
  })
  it.each(['device', 'off', 'session'])('persists explicit Codex fingerprint mode %s', async mode => {
    render(modal())
    await choose('bulk-codex-fingerprint-mode-select', `admin.accounts.openai.codexFingerprint${mode === 'device' ? 'Device' : mode === 'off' ? 'Off' : 'Session'}`)
    await check('bulk-edit-openai-codex-fingerprint-mode-enabled')
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledWith([1, 2], { extra: { codex_fingerprint_mode: mode } })
  })
  it('does not write fingerprint mode unless its modification checkbox is enabled', async () => {
    render(modal())
    await check('bulk-edit-openai-codex-cli-only-enabled')
    await act(async () => { fireEvent.click(byId('bulk-edit-openai-codex-cli-only-toggle')!) })
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], { extra: { codex_cli_only: true } })
  })
  it('submits long-context booleans and an empty image-tier list as unbounded', async () => {
    render(modal(['openai'], ['apikey']))
    await check('bulk-edit-openai-long-context-billing-enabled')
    await act(async () => { fireEvent.click(document.querySelector<HTMLElement>('[data-testid="bulk-edit-openai-long-context-billing-toggle"]')!) })
    await check('bulk-edit-openai-image-size-tiers-enabled')
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledWith([1, 2], { extra: { openai_long_context_billing_enabled: true, openai_image_size_tiers: [] } })
  })
  it('shows long-context controls for every supported OpenAI type and hides them for mixed platforms', () => {
    for (const selectedTypes of [['oauth'], ['setup-token'], ['apikey'], ['oauth', 'setup-token', 'apikey']]) {
      const view = render(modal(['openai'], selectedTypes))
      expect(byId('bulk-edit-openai-long-context-billing-enabled')).not.toBeNull()
      view.unmount()
    }
    render(modal(['openai', 'anthropic'], ['apikey']))
    expect(byId('bulk-edit-openai-long-context-billing-enabled')).toBeNull()
    expect(byId('bulk-edit-openai-endpoint-capabilities-enabled')).toBeNull()
    expect(byId('bulk-edit-openai-responses-mode-enabled')).toBeNull()
  })
  it('defaults unchanged endpoint capabilities to null', async () => {
    render(modal(['openai'], ['apikey']))
    await check('bulk-edit-openai-endpoint-capabilities-enabled')
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledWith([1, 2], { credentials: { openai_capabilities: null } })
  })
  it('keeps at least one endpoint capability selected', async () => {
    render(modal(['openai'], ['apikey']))
    await check('bulk-edit-openai-endpoint-capabilities-enabled')
    await act(async () => { fireEvent.click(document.querySelector<HTMLElement>('[data-testid="bulk-edit-openai-endpoint-capability-chat_completions"]')!) })
    await act(async () => { fireEvent.click(document.querySelector<HTMLElement>('[data-testid="bulk-edit-openai-endpoint-capability-embeddings"]')!) })
    expect(document.querySelector<HTMLElement>('[data-testid="bulk-edit-openai-endpoint-capability-embeddings"]')).toBeChecked()
  })
  it('links endpoint capability changes to Responses auto mode', async () => {
    render(modal(['openai'], ['apikey']))
    await check('bulk-edit-openai-endpoint-capabilities-enabled')
    await check('bulk-edit-openai-responses-mode-enabled')
    await choose('bulk-edit-openai-responses-mode-select', 'admin.accounts.openai.responsesModeForceChatCompletions')
    await act(async () => { fireEvent.click(document.querySelector<HTMLElement>('[data-testid="bulk-edit-openai-endpoint-capability-chat_completions"]')!) })
    expect(document.querySelector<HTMLElement>('[data-testid="bulk-edit-openai-responses-mode-select"]')).toHaveTextContent('admin.accounts.openai.responsesModeAuto')
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledWith([1, 2], { credentials: { openai_capabilities: ['embeddings'] }, extra: { openai_responses_mode: null } })
  })
  it('uses filters instead of IDs for a filtered target and reports inherited counts', async () => {
    api.bulkUpdate.mockResolvedValueOnce({ success: 2, failed: 0, long_context_inherited_count: 1, results: [] })
    render(modal([], [], { target: { mode: 'filtered', filters: { platform: 'openai', type: 'oauth', status: 'active' }, previewCount: 20, selectedPlatforms: ['openai'], selectedTypes: ['oauth'] } }))
    await check('bulk-edit-openai-long-context-billing-enabled')
    await act(async () => { fireEvent.click(document.querySelector<HTMLElement>('[data-testid="bulk-edit-openai-long-context-billing-toggle"]')!) })
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledWith({ filters: { platform: 'openai', type: 'oauth', status: 'active' }, extra: { openai_long_context_billing_enabled: true } })
    expect(notices.showSuccess).toHaveBeenCalledWith('admin.accounts.bulkEdit.successWithInherited')
  })
  it('keeps the dialog open on a parent-required error and omits hidden settings after target changes', async () => {
    api.bulkUpdate.mockRejectedValueOnce({ status: 400, reason: 'OPENAI_LONG_CONTEXT_PARENT_REQUIRED', message: 'select parent' })
    const close = vi.fn()
    const view = render(modal(['openai'], ['oauth'], { onClose: close }))
    await check('bulk-edit-openai-long-context-billing-enabled')
    await submit()
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('admin.accounts.bulkEdit.longContextParentRequired'))
    expect(close).not.toHaveBeenCalled()
    view.rerender(modal(['anthropic'], ['apikey'], { onClose: close }))
    await check('bulk-edit-status-enabled')
    await submit()
    expect(api.bulkUpdate).toHaveBeenLastCalledWith([1, 2], { status: 'active' })
  })
})

describe('BulkEditAccountModal provider and model-filter parity', () => {
  it('includes Antigravity image models and filters ordinary GPT models from whitelist candidates', async () => {
    const user = userEvent.setup()
    render(modal(['antigravity'], ['oauth']))
    await user.click(document.querySelector<HTMLElement>('.cursor-pointer')!)
    expect(screen.getByText('gemini-3.1-flash-image')).toBeVisible()
    expect(screen.getByText('gemini-2.5-flash-image')).toBeVisible()
    expect(screen.queryByText('gpt-5.3-codex')).toBeNull()
    expect(api.bulkUpdate).not.toHaveBeenCalled()
  })

  it('includes Antigravity image mapping presets and filters OpenAI presets', async () => {
    const user = userEvent.setup()
    render(modal(['antigravity'], ['oauth']))
    await user.click(screen.getByRole('button', { name: /admin.accounts.modelMapping/ }))
    expect(await screen.findByText(/3\.1-Flash-Image透传/)).toBeVisible()
    expect(screen.getByText(/3-Pro-Image→3\.1/)).toBeVisible()
    expect(screen.queryByText('GPT-5.3 Codex Spark')).toBeNull()
    expect(api.bulkUpdate).not.toHaveBeenCalled()
  })

  it('allows the official Grok endpoint for mixed OAuth and API-key targets', async () => {
    render(modal(['grok'], ['apikey', 'oauth']))
    await check('bulk-edit-base-url-enabled')
    await act(async () => { fireEvent.change(byId('bulk-edit-base-url'), { target: { value: 'https://api.x.ai/v1' } }) })
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], { credentials: { base_url: 'https://api.x.ai/v1' } })
  })

  it('hides Codex fingerprint mode for setup-token targets', () => {
    render(modal(['openai'], ['setup-token']))
    expect(byId('bulk-codex-fingerprint-mode-enabled')).toBeNull()
    expect(api.bulkUpdate).not.toHaveBeenCalled()
  })

  it('persists Seedance in a two-capability update', async () => {
    render(modal(['openai'], ['apikey']))
    await check('bulk-edit-openai-endpoint-capabilities-enabled')
    await act(async () => { fireEvent.click(document.querySelector<HTMLElement>('[data-testid="bulk-edit-openai-endpoint-capability-embeddings"]')!) })
    await act(async () => { fireEvent.click(document.querySelector<HTMLElement>('[data-testid="bulk-edit-openai-endpoint-capability-seedance"]')!) })
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], { credentials: { openai_capabilities: ['chat_completions', 'seedance'] } })
  })

  it('restores independent Responses editing after endpoint-capability modification is cleared', async () => {
    render(modal(['openai'], ['apikey']))
    await check('bulk-edit-openai-endpoint-capabilities-enabled')
    await act(async () => { fireEvent.click(document.querySelector<HTMLElement>('[data-testid="bulk-edit-openai-endpoint-capability-chat_completions"]')!) })
    await check('bulk-edit-openai-endpoint-capabilities-enabled')
    await check('bulk-edit-openai-responses-mode-enabled')
    expect(document.querySelector<HTMLElement>('[data-testid="bulk-edit-openai-responses-mode-select"]')?.querySelector('[role="combobox"]')).not.toBeDisabled()
    await choose('bulk-edit-openai-responses-mode-select', 'admin.accounts.openai.responsesModeForceResponses')
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], { extra: { openai_responses_mode: 'force_responses' } })
  })

  it('resets newly added setting enabled states and values after close', async () => {
    const view = render(modal(['openai'], ['apikey']))
    await check('bulk-edit-openai-long-context-billing-enabled')
    await act(async () => { fireEvent.click(document.querySelector<HTMLElement>('[data-testid="bulk-edit-openai-long-context-billing-toggle"]')!) })
    await check('bulk-edit-openai-endpoint-capabilities-enabled')
    await act(async () => { fireEvent.click(document.querySelector<HTMLElement>('[data-testid="bulk-edit-openai-endpoint-capability-chat_completions"]')!) })
    await check('bulk-edit-openai-responses-mode-enabled')
    view.rerender(modal(['openai'], ['apikey'], { show: false }))
    await flush()
    view.rerender(modal(['openai'], ['apikey']))
    expect(byId('bulk-edit-openai-long-context-billing-enabled')).not.toBeChecked()
    expect(document.querySelector<HTMLElement>('[data-testid="bulk-edit-openai-long-context-billing-toggle"]')).toHaveAttribute('aria-checked', 'false')
    expect(byId('bulk-edit-openai-endpoint-capabilities-enabled')).not.toBeChecked()
    expect(document.querySelector<HTMLElement>('[data-testid="bulk-edit-openai-endpoint-capability-chat_completions"]')).toBeChecked()
    expect(document.querySelector<HTMLElement>('[data-testid="bulk-edit-openai-responses-mode-select"]')).toHaveTextContent('admin.accounts.openai.responsesModeAuto')
    expect(api.bulkUpdate).not.toHaveBeenCalled()
  })

  it('reports partial success together with inherited counts', async () => {
    api.bulkUpdate.mockResolvedValueOnce({ success: 1, failed: 1, long_context_inherited_count: 1, results: [] })
    render(modal(['openai'], ['oauth']))
    await check('bulk-edit-openai-long-context-billing-enabled')
    await submit()
    expect(notices.showError).toHaveBeenCalledWith('admin.accounts.bulkEdit.partialSuccessWithInherited')
    expect(api.bulkUpdate).toHaveBeenCalledOnce()
  })

  it('submits Compact mode and its exclusive model mapping for filtered OpenAI targets', async () => {
    render(modal([], [], { accountIds: [], target: { mode: 'filtered', filters: { platform: 'openai' }, previewCount: 12, selectedPlatforms: ['openai'], selectedTypes: ['oauth', 'apikey'] } }))
    await check('bulk-edit-openai-compact-mode-enabled')
    await choose('bulk-edit-openai-compact-mode-select', 'admin.accounts.openai.compactModeForceOn')
    await check('bulk-edit-openai-compact-model-mapping-enabled')
    await act(async () => { fireEvent.click(byTestId('bulk-edit-openai-compact-model-mapping-add')) })
    const inputs = document.querySelectorAll<HTMLInputElement>('[data-testid="bulk-edit-openai-compact-model-mapping-input"]')
    await act(async () => { fireEvent.change(inputs[0], { target: { value: 'gpt-5.4' } }); fireEvent.change(inputs[1], { target: { value: 'gpt-5.4-openai-compact' } }) })
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith({ filters: { platform: 'openai' }, extra: { openai_compact_mode: 'force_on' }, credentials: { compact_model_mapping: { 'gpt-5.4': 'gpt-5.4-openai-compact' } } })
  })

  it('bulk-enables passthrough model filtering and submits an explicit whitelist', async () => {
    render(modal(['openai'], ['apikey']))
    await check('bulk-edit-openai-passthrough-enabled')
    await act(async () => { fireEvent.click(byId('bulk-edit-openai-passthrough-toggle')!) })
    await check('bulk-edit-openai-passthrough-model-filter-enabled')
    await act(async () => { fireEvent.click(byTestId('bulk-openai-passthrough-model-filter')) })
    await check('bulk-edit-model-restriction-enabled')
    const user = userEvent.setup()
    await user.click(document.querySelector<HTMLElement>('#bulk-edit-model-restriction-body .cursor-pointer')!)
    const rows = await screen.findAllByTestId('model-option')
    const row = rows.find(candidate => candidate.textContent?.includes('gpt-5.6-sol'))!
    await user.click(row.querySelector<HTMLElement>('[data-testid="select-model"]')!)
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledWith([1, 2], { extra: { openai_passthrough: true, openai_passthrough_model_filter: true }, credentials: { model_mapping: { 'gpt-5.6-sol': 'gpt-5.6-sol' } } })
  })

  it.each([['oauth', true], ['oauth', false], ['apikey', true], ['apikey', false]] as const)('sets model filtering to %s/%s without changing passthrough', async (type, enabled) => {
    render(modal(['openai'], [type]))
    expect(byTestId('bulk-openai-passthrough-model-filter')).toBeDisabled()
    await check('bulk-edit-openai-passthrough-model-filter-enabled')
    await act(async () => { fireEvent.click(byTestId('bulk-openai-passthrough-model-filter')) })
    if (!enabled) await act(async () => { fireEvent.click(byTestId('bulk-openai-passthrough-model-filter')) })
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], { extra: { openai_passthrough_model_filter: enabled } })
  })

  it('updates a whitelist while preserving existing passthrough filtering', async () => {
    render(modal(['openai'], ['oauth']))
    await check('bulk-edit-openai-passthrough-enabled')
    await act(async () => { fireEvent.click(byId('bulk-edit-openai-passthrough-toggle')!) })
    await check('bulk-edit-model-restriction-enabled')
    const user = userEvent.setup()
    await user.click(document.querySelector<HTMLElement>('#bulk-edit-model-restriction-body .cursor-pointer')!)
    const rows = await screen.findAllByTestId('model-option')
    const row = rows.find(candidate => candidate.textContent?.includes('gpt-5.6-sol'))!
    await user.click(row.querySelector<HTMLElement>('[data-testid="select-model"]')!)
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledWith([1, 2], { extra: { openai_passthrough: true }, credentials: { model_mapping: { 'gpt-5.6-sol': 'gpt-5.6-sol' } } })
    expect(document.body).not.toHaveTextContent('admin.accounts.openai.modelRestrictionDisabledByPassthrough')
  })

  it('independently disables model filtering for filtered results', async () => {
    render(modal([], [], { accountIds: [], target: { mode: 'filtered', filters: { platform: 'openai', status: 'active' }, previewCount: 12, selectedPlatforms: ['openai'], selectedTypes: ['oauth', 'apikey'] } }))
    await check('bulk-edit-openai-passthrough-model-filter-enabled')
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith({ filters: { platform: 'openai', status: 'active' }, extra: { openai_passthrough_model_filter: false } })
  })

  it('omits model filtering after its modification checkbox is cleared', async () => {
    render(modal(['openai'], ['apikey']))
    await check('bulk-edit-openai-passthrough-model-filter-enabled')
    await act(async () => { fireEvent.click(byTestId('bulk-openai-passthrough-model-filter')) })
    await check('bulk-edit-openai-passthrough-model-filter-enabled')
    await check('bulk-edit-status-enabled')
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], { status: 'active' })
  })

  it('resets model filtering and its modification checkbox when reopened', async () => {
    const view = render(modal(['openai'], ['apikey']))
    await check('bulk-edit-openai-passthrough-model-filter-enabled')
    await act(async () => { fireEvent.click(byTestId('bulk-openai-passthrough-model-filter')) })
    view.rerender(modal(['openai'], ['apikey'], { show: false }))
    await flush()
    view.rerender(modal(['openai'], ['apikey']))
    expect(byId('bulk-edit-openai-passthrough-model-filter-enabled')).not.toBeChecked()
    expect(byTestId('bulk-openai-passthrough-model-filter')).not.toBeChecked()
    await check('bulk-edit-status-enabled'); await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], { status: 'active' })
  })

  it('shows default-tier downgrade override only for strict OpenAI API-key targets and submits true', async () => {
    const first = render(modal(['openai'], ['oauth']))
    expect(byId('bulk-edit-openai-ignore-default-service-tier-downgrade-enabled')).toBeNull()
    first.unmount()
    const second = render(modal(['openai'], ['oauth', 'apikey']))
    expect(byId('bulk-edit-openai-ignore-default-service-tier-downgrade-enabled')).toBeNull()
    second.unmount()
    render(modal(['openai'], ['apikey']))
    await check('bulk-edit-openai-ignore-default-service-tier-downgrade-enabled')
    await act(async () => { fireEvent.click(byTestId('bulk-edit-openai-ignore-default-service-tier-downgrade-toggle')) })
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], { extra: { openai_ignore_default_service_tier_downgrade: true } })
  })

  it('resets filtered default-tier downgrade override on reopen and omits it after clearing modification', async () => {
    const props = { accountIds: [], target: { mode: 'filtered', filters: { platform: 'openai', type: 'apikey' }, previewCount: 5, selectedPlatforms: ['openai'], selectedTypes: ['apikey'] } }
    const view = render(modal([], [], props))
    await check('bulk-edit-openai-ignore-default-service-tier-downgrade-enabled')
    await act(async () => { fireEvent.click(byTestId('bulk-edit-openai-ignore-default-service-tier-downgrade-toggle')) })
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledWith({ filters: { platform: 'openai', type: 'apikey' }, extra: { openai_ignore_default_service_tier_downgrade: true } })
    view.rerender(modal([], [], { ...props, show: false })); await flush(); view.rerender(modal([], [], props))
    expect(byId('bulk-edit-openai-ignore-default-service-tier-downgrade-enabled')).not.toBeChecked()
    expect(byTestId('bulk-edit-openai-ignore-default-service-tier-downgrade-toggle')).toHaveAttribute('aria-checked', 'false')
    api.bulkUpdate.mockClear()
    await check('bulk-edit-openai-ignore-default-service-tier-downgrade-enabled')
    await act(async () => { fireEvent.click(byTestId('bulk-edit-openai-ignore-default-service-tier-downgrade-toggle')) })
    await check('bulk-edit-openai-ignore-default-service-tier-downgrade-enabled')
    await check('bulk-edit-status-enabled'); await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith({ filters: { platform: 'openai', type: 'apikey' }, status: 'active' })
  })
})

describe('BulkEditAccountModal validation, scalar fields and confirmations', () => {
  it('rejects an empty selected target, empty update and invalid or blank base URL before writing', async () => {
    const empty = render(modal([], [], { accountIds: [] }))
    await submit()
    expect(notices.showError).toHaveBeenLastCalledWith('admin.accounts.bulkEdit.noSelection')
    expect(api.bulkUpdate).not.toHaveBeenCalled()
    empty.unmount()

    render(modal())
    await submit()
    expect(notices.showError).toHaveBeenLastCalledWith('admin.accounts.bulkEdit.noFieldsSelected')
    await check('bulk-edit-base-url-enabled')
    await act(async () => { fireEvent.change(byId('bulk-edit-base-url'), { target: { value: 'ftp://relay.example' } }) })
    await submit()
    expect(notices.showError).toHaveBeenLastCalledWith('admin.accounts.grokCustomBaseUrl.invalid')
    await act(async () => { fireEvent.change(byId('bulk-edit-base-url'), { target: { value: '   ' } }) })
    await submit()
    expect(notices.showError).toHaveBeenLastCalledWith('admin.accounts.bulkEdit.noFieldsSelected')
    expect(api.bulkUpdate).not.toHaveBeenCalled()
  })

  it('submits scalar fields, clearing proxy to zero and selecting groups', async () => {
    const user = userEvent.setup()
    const groups = [{ id: 7, name: 'Group 7', platform: 'openai', rate_multiplier: 1 }] as never
    render(modal(['openai'], ['apikey'], { groups }))
    await check('bulk-edit-proxy-enabled')
    await check('bulk-edit-concurrency-enabled')
    await check('bulk-edit-load-factor-enabled')
    await check('bulk-edit-priority-enabled')
    await check('bulk-edit-rate-multiplier-enabled')
    await check('bulk-edit-status-enabled')
    await check('bulk-edit-groups-enabled')
    await act(async () => {
      fireEvent.change(byId('bulk-edit-concurrency'), { target: { value: '4' } })
      fireEvent.input(byId('bulk-edit-concurrency'))
      fireEvent.change(byId('bulk-edit-load-factor'), { target: { value: '2' } })
      fireEvent.input(byId('bulk-edit-load-factor'))
      fireEvent.change(byId('bulk-edit-priority'), { target: { value: '5' } })
      fireEvent.change(byId('bulk-edit-rate-multiplier'), { target: { value: '1.5' } })
    })
    const statusTrigger = document.querySelector<HTMLElement>('#bulk-edit-status [role="combobox"]')!
    await user.click(statusTrigger)
    await user.click(screen.getByRole('option', { name: 'common.inactive' }))
    fireEvent.click(document.querySelector<HTMLInputElement>('#bulk-edit-groups input[type="checkbox"]')!)
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], {
      proxy_id: 0,
      concurrency: 4,
      load_factor: 2,
      priority: 5,
      rate_multiplier: 1.5,
      status: 'inactive',
      group_ids: [7],
    })
  })

  it('normalizes an invalid load factor to zero', async () => {
    render(modal())
    await check('bulk-edit-load-factor-enabled')
    await act(async () => { fireEvent.change(byId('bulk-edit-load-factor'), { target: { value: '0' } }) })
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], { load_factor: 0 })
  })

  it('trims base URLs and normalizes a blank load factor to zero', async () => {
    render(modal(['anthropic'], ['oauth']))
    await check('bulk-edit-base-url-enabled')
    await act(async () => { fireEvent.change(byId('bulk-edit-base-url'), { target: { value: '  https://gateway.example/v1  ' } }) })
    await check('bulk-edit-load-factor-enabled')
    await act(async () => { fireEvent.change(byId('bulk-edit-load-factor'), { target: { value: '' } }) })
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], {
      load_factor: 0,
      credentials: { base_url: 'https://gateway.example/v1' },
    })
  })

  it('derives Ollama base URL variants and rejects an empty mapping submission', async () => {
    render(modal(['ollama_cloud'], ['apikey']))
    await check('bulk-edit-base-url-enabled')
    await act(async () => { fireEvent.change(byId('bulk-edit-base-url'), { target: { value: 'https://ollama.example/v1/' } }) })
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], { credentials: {
      base_url: 'https://ollama.example/v1/',
      api_base_urls: { chat_completions: 'https://ollama.example/v1/', responses: 'https://ollama.example/v1/', anthropic: 'https://ollama.example' },
    } })
  })

  it('validates and removes custom error codes including 429/529 confirmation', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(modal())
    await check('bulk-edit-custom-error-codes-enabled')
    fireEvent.click(screen.getByRole('button', { name: '429 Rate Limit' }))
    expect(confirm).toHaveBeenCalledWith('admin.accounts.customErrorCodes429Warning')
    fireEvent.click(screen.getByRole('button', { name: '529 Overloaded' }))
    expect(confirm).toHaveBeenCalledWith('admin.accounts.customErrorCodes529Warning')

    const input = byId('bulk-edit-custom-error-code-input') as HTMLInputElement
    const add = input.nextElementSibling as HTMLButtonElement
    await act(async () => { fireEvent.change(input, { target: { value: '99' } }) })
    fireEvent.click(add)
    expect(notices.showError).toHaveBeenLastCalledWith('admin.accounts.invalidErrorCode')
    await act(async () => { fireEvent.change(input, { target: { value: '429' } }) })
    fireEvent.click(add)
    expect(notices.showInfo).not.toHaveBeenCalled()
    confirm.mockReturnValue(true)
    fireEvent.click(add)
    await act(async () => { fireEvent.change(input, { target: { value: '530' } }) })
    fireEvent.keyUp(input, { key: 'Enter' })
    fireEvent.click(screen.getByRole('button', { name: '401 Unauthorized' }))
    await act(async () => { fireEvent.change(input, { target: { value: '401' } }) })
    fireEvent.click(add)
    expect(notices.showInfo).toHaveBeenLastCalledWith('admin.accounts.errorCodeExists')
    fireEvent.click(screen.getByRole('button', { name: '529 Overloaded' }))
    const selected = Array.from(document.querySelectorAll<HTMLElement>('#bulk-edit-custom-error-codes-body span'))
      .find(span => span.textContent?.trim().startsWith('401'))!
    fireEvent.click(selected.querySelector('button')!)
    await submit()
    const payload = api.bulkUpdate.mock.calls[0]![1] as { credentials: { custom_error_codes_enabled: boolean; custom_error_codes: number[] } }
    expect(payload.credentials.custom_error_codes_enabled).toBe(true)
    expect(payload.credentials.custom_error_codes).toEqual(expect.arrayContaining([429, 529, 530]))
    expect(payload.credentials.custom_error_codes).toHaveLength(3)
  })

  it('supports mapping mode presets, duplicate notices, row removal and Ollama whitelist clearing', async () => {
    render(modal(['ollama_cloud'], ['apikey']))
    await check('bulk-edit-model-restriction-enabled')
    fireEvent.click(screen.getByRole('button', { name: /admin\.accounts\.modelMapping/ }))
    fireEvent.click(screen.getByRole('button', { name: /admin\.accounts\.addMapping/ }))
    const fromInputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[placeholder="admin.accounts.requestModel"]'))
    const toInputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[placeholder="admin.accounts.actualModel"]'))
    await act(async () => {
      fireEvent.change(fromInputs[0]!, { target: { value: 'req-model' } })
      fireEvent.change(toInputs[0]!, { target: { value: 'actual-model' } })
    })
    const presetButton = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent?.trim().startsWith('+'))!
    fireEvent.click(presetButton)
    fireEvent.click(presetButton)
    expect(notices.showInfo).toHaveBeenCalledWith(expect.stringContaining('admin.accounts.mappingExists'))
    const row = fromInputs[0]!.closest('.flex')!
    fireEvent.click(row.querySelector('button')!)
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledWith([1, 2], {
      credentials: { model_mapping: expect.not.objectContaining({ 'req-model': 'actual-model' }) },
      extra: { allowed_models: null },
    })
  })

  it('removes an OpenAI compact mapping row and submits an empty mapping', async () => {
    render(modal(['openai'], ['apikey']))
    await check('bulk-edit-openai-compact-model-mapping-enabled')
    await act(async () => { fireEvent.click(byTestId('bulk-edit-openai-compact-model-mapping-add')) })
    const inputs = document.querySelectorAll<HTMLInputElement>('[data-testid="bulk-edit-openai-compact-model-mapping-input"]')
    const row = inputs[0]!.closest('.flex')!
    fireEvent.click(row.querySelector('button')!)
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], { credentials: { compact_model_mapping: {} } })
  })

  it('submits flatten namespaces, warmup interception and image-size tier updates together', async () => {
    render(modal())
    await check('bulk-edit-openai-flatten-namespaces-enabled')
    const flattenToggle = document.querySelector<HTMLElement>('#bulk-edit-openai-flatten-namespaces-body [role="switch"]')!
    fireEvent.click(flattenToggle)
    await check('bulk-edit-intercept-warmup-enabled')
    const warmupToggle = document.querySelector<HTMLElement>('#bulk-edit-intercept-warmup-body [role="switch"]')!
    fireEvent.click(warmupToggle)
    await check('bulk-edit-openai-image-size-tiers-enabled')
    const tierInput = document.querySelector<HTMLInputElement>('[data-testid^="bulk-edit-openai-image-size-tier-"]')!
    fireEvent.click(tierInput)
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledWith([1, 2], {
      credentials: { intercept_warmup_requests: true },
      extra: expect.objectContaining({ openai_responses_flatten_namespaces: true, openai_image_size_tiers: expect.any(Array) }),
    })
  })

  it('blocks enabled header overrides without rows and persists the disabled clearing state', async () => {
    const empty = render(modal(['kimi'], ['apikey']))
    await check('bulk-edit-header-override-enabled')
    const headerToggle = document.querySelector<HTMLElement>('#bulk-edit-header-override-body [role="switch"]')!
    fireEvent.click(headerToggle)
    await submit()
    expect(notices.showError).toHaveBeenLastCalledWith('admin.accounts.headerOverride.bulkEmptyRows')
    expect(api.bulkUpdate).not.toHaveBeenCalled()
    empty.unmount()

    render(modal(['kimi'], ['apikey']))
    await check('bulk-edit-header-override-enabled')
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], { credentials: { header_override_enabled: false, header_overrides: {} } })
  })

  it('submits RPM strategy/buffer and clears or sets the user message queue mode', async () => {
    render(modal(['anthropic'], ['oauth']))
    await check('bulk-edit-rpm-limit-enabled')
    const rpmToggle = document.querySelector<HTMLElement>('#bulk-edit-rpm-limit-body [role="switch"]')!
    fireEvent.click(rpmToggle)
    const rpmInputs = document.querySelectorAll<HTMLInputElement>('#bulk-edit-rpm-limit-body input[type="number"]')
    await act(async () => {
      fireEvent.change(rpmInputs[0]!, { target: { value: '120' } })
      fireEvent.change(rpmInputs[1]!, { target: { value: '10' } })
    })
    fireEvent.click(screen.getByRole('button', { name: 'admin.accounts.quotaControl.rpmLimit.strategyStickyExempt' }))
    fireEvent.click(screen.getByRole('button', { name: 'admin.accounts.quotaControl.rpmLimit.strategyTiered' }))
    const throttle = screen.getByRole('button', { name: 'admin.accounts.quotaControl.rpmLimit.umqModeThrottle' })
    fireEvent.click(throttle)
    fireEvent.click(throttle)
    fireEvent.click(screen.getByRole('button', { name: 'admin.accounts.quotaControl.rpmLimit.umqModeOff' }))
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], { extra: {
      base_rpm: 120,
      rpm_strategy: 'tiered',
      rpm_sticky_buffer: 10,
      user_msg_queue_mode: '',
      user_msg_queue_enabled: false,
    } })
  })

  it('writes RPM reset sentinels when the RPM limit is disabled', async () => {
    render(modal(['anthropic'], ['oauth']))
    await check('bulk-edit-rpm-limit-enabled')
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], { extra: { base_rpm: 0, rpm_strategy: '', rpm_sticky_buffer: 0 } })
  })

  it('confirms a 409 mixed-channel warning and resubmits with the confirmation flag', async () => {
    api.bulkUpdate.mockRejectedValueOnce({ status: 409, error: 'mixed_channel_warning', message: 'mixed risk' }).mockResolvedValueOnce({ success: 2, failed: 0, results: [] })
    const close = vi.fn()
    render(modal(['openai'], ['apikey'], { onClose: close }))
    await check('bulk-edit-status-enabled')
    await submit()
    const confirmDialog = (await screen.findByText('mixed risk')).closest('[role="dialog"]')!
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'common.confirm' }))
    await waitFor(() => expect(api.bulkUpdate).toHaveBeenCalledTimes(2))
    expect(api.bulkUpdate).toHaveBeenLastCalledWith([1, 2], { status: 'active', confirm_mixed_channel_risk: true })
    expect(notices.showSuccess).toHaveBeenCalledWith('admin.accounts.bulkEdit.success')
    expect(close).toHaveBeenCalled()
  })

  it('cancels a 409 mixed-channel warning without another write and reports generic failures', async () => {
    api.bulkUpdate.mockRejectedValueOnce({ status: 409, error: 'mixed_channel_warning', message: 'mixed risk' })
    render(modal(['openai'], ['apikey']))
    await check('bulk-edit-status-enabled')
    await submit()
    const confirmDialog = (await screen.findByText('mixed risk')).closest('[role="dialog"]')!
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'common.cancel' }))
    expect(api.bulkUpdate).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('mixed risk')).not.toBeInTheDocument()

    api.bulkUpdate.mockRejectedValueOnce({ status: 500, message: 'server exploded' })
    await submit()
    expect(notices.showError).toHaveBeenLastCalledWith('server exploded')
    expect(api.bulkUpdate).toHaveBeenCalledTimes(2)
  })

  it('pre-checks mixed-channel risk for group changes and blocks on risk or request failure', async () => {
    const groups = [{ id: 9, name: 'Anthropic Group', platform: 'anthropic', rate_multiplier: 1 }] as never
    api.checkMixedChannelRisk.mockResolvedValueOnce({ has_risk: true, message: 'precheck risk' })
    api.bulkUpdate.mockResolvedValueOnce({ success: 2, failed: 0, results: [] })
    const view = render(modal(['anthropic'], ['oauth'], { groups }))
    await check('bulk-edit-groups-enabled')
    fireEvent.click(document.querySelector<HTMLInputElement>('#bulk-edit-groups input[type="checkbox"]')!)
    await submit()
    await waitFor(() => expect(api.checkMixedChannelRisk).toHaveBeenCalledWith({ platform: 'anthropic', group_ids: [9] }))
    expect(api.bulkUpdate).not.toHaveBeenCalled()
    const dialog = (await screen.findByText('precheck risk')).closest('[role="dialog"]')!
    fireEvent.click(within(dialog).getByRole('button', { name: 'common.confirm' }))
    await waitFor(() => expect(api.bulkUpdate).toHaveBeenCalledWith([1, 2], { group_ids: [9], confirm_mixed_channel_risk: true }))
    view.unmount()

    api.checkMixedChannelRisk.mockRejectedValueOnce({ message: 'precheck down' })
    render(modal(['anthropic'], ['oauth'], { groups }))
    await check('bulk-edit-groups-enabled')
    fireEvent.click(document.querySelector<HTMLInputElement>('#bulk-edit-groups input[type="checkbox"]')!)
    await submit()
    await waitFor(() => expect(notices.showError).toHaveBeenLastCalledWith('precheck down'))
    expect(api.bulkUpdate).toHaveBeenCalledTimes(1)
  })

  // legacy BulkEditAccountModal header override submission: invalid/blocked rows
  // are rejected before writing, valid rows are normalized, and disabling clears.
  it('validates and submits header override rows, including clearing via disable toggle', async () => {
    render(modal(['kimi'], ['apikey']))
    await check('bulk-edit-header-override-enabled')
    const headerToggle = () => document.querySelector<HTMLElement>('#bulk-edit-header-override-body [role="switch"]')!
    fireEvent.click(headerToggle())
    await submit()
    expect(notices.showError).toHaveBeenLastCalledWith('admin.accounts.headerOverride.bulkEmptyRows')
    expect(api.bulkUpdate).not.toHaveBeenCalled()

    const addRow = screen.getAllByRole('button').find(button => button.textContent?.includes('admin.accounts.headerOverride.addRow'))!
    fireEvent.click(addRow)
    const nameInput = screen.getByPlaceholderText('admin.accounts.headerOverride.namePlaceholder') as HTMLInputElement
    const valueInput = screen.getByPlaceholderText('admin.accounts.headerOverride.valuePlaceholder') as HTMLInputElement
    await act(async () => {
      fireEvent.change(nameInput, { target: { value: 'User-Agent' } })
      fireEvent.change(valueInput, { target: { value: 'bad' } })
    })
    await submit()
    expect(notices.showError).toHaveBeenLastCalledWith('admin.accounts.headerOverride.blockedName')
    expect(api.bulkUpdate).not.toHaveBeenCalled()

    await act(async () => {
      fireEvent.change(nameInput, { target: { value: 'X-Custom-Header' } })
      fireEvent.change(valueInput, { target: { value: 'allowed' } })
    })
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], {
      credentials: { header_override_enabled: true, header_overrides: { 'x-custom-header': 'allowed' } },
    })

    api.bulkUpdate.mockClear()
    fireEvent.click(headerToggle())
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], {
      credentials: { header_override_enabled: false, header_overrides: {} },
    })
  })

  // legacy BulkEditAccountModal model mapping rows and presets: adding a manual row,
  // removing it and deduplicating a preset must persist the preset mapping.
  it('adds, deduplicates, removes and submits model mapping rows and presets', async () => {
    render(modal(['antigravity'], ['apikey']))
    await check('bulk-edit-model-restriction-enabled')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /admin\.accounts\.modelMapping/ })) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /admin\.accounts\.addMapping/ })) })
    const fromInputs = document.querySelectorAll<HTMLInputElement>('input[placeholder="admin.accounts.requestModel"]')
    const toInputs = document.querySelectorAll<HTMLInputElement>('input[placeholder="admin.accounts.actualModel"]')
    await act(async () => {
      fireEvent.change(fromInputs[0]!, { target: { value: 'manual-from' } })
      fireEvent.change(toInputs[0]!, { target: { value: 'manual-to' } })
    })
    const row = fromInputs[0]!.closest('.flex')!
    fireEvent.click(row.querySelector('button')!)
    expect(document.querySelectorAll('input[placeholder="admin.accounts.requestModel"]')).toHaveLength(0)

    const preset = screen.getAllByRole('button').find(button => button.textContent?.includes('3.1-Flash-Image透传'))!
    fireEvent.click(preset)
    fireEvent.click(preset)
    expect(notices.showInfo).toHaveBeenCalledWith('admin.accounts.mappingExists')
    expect(document.querySelectorAll('input[placeholder="admin.accounts.requestModel"]')).toHaveLength(1)
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], {
      credentials: { model_mapping: { 'gemini-3.1-flash-image': 'gemini-3.1-flash-image' } },
    })
  })

  // legacy BulkEditAccountModal Ollama base URL mapping: base URL variants and the
  // allowed_models clear must ship together with an empty mapping restriction.
  it('maps Ollama Cloud base URLs and clears allowed_models when applying model restriction', async () => {
    render(modal(['ollama_cloud'], ['apikey']))
    await check('bulk-edit-base-url-enabled')
    await act(async () => { fireEvent.change(byId('bulk-edit-base-url'), { target: { value: 'https://ollama.example/v1' } }) })
    await check('bulk-edit-model-restriction-enabled')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /admin\.accounts\.modelMapping/ })) })
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], {
      extra: { allowed_models: null },
      credentials: {
        base_url: 'https://ollama.example/v1',
        api_base_urls: {
          chat_completions: 'https://ollama.example/v1',
          responses: 'https://ollama.example/v1',
          anthropic: 'https://ollama.example',
        },
        model_mapping: {},
      },
    })
  })

  // legacy BulkEditAccountModal RPM/UMQ boundary sequence: explicit sticky_exempt,
  // explicit reset sentinels, and user message queue throttle/clear payloads.
  it('persists RPM tier settings, resets them when disabled, and handles user message queue mode toggles', async () => {
    render(modal(['anthropic'], ['oauth']))
    await check('bulk-edit-rpm-limit-enabled')
    const toggle = () => document.querySelector<HTMLElement>('#bulk-edit-rpm-limit-body [role="switch"]')!
    fireEvent.click(toggle())
    const numberInputs = () => document.querySelectorAll<HTMLInputElement>('#bulk-edit-rpm-limit-body input[type="number"]')
    await act(async () => {
      fireEvent.change(numberInputs()[0]!, { target: { value: '120' } })
      fireEvent.change(numberInputs()[1]!, { target: { value: '30' } })
    })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'admin.accounts.quotaControl.rpmLimit.strategyStickyExempt' })) })
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], {
      extra: { base_rpm: 120, rpm_strategy: 'sticky_exempt', rpm_sticky_buffer: 30 },
    })

    api.bulkUpdate.mockClear()
    fireEvent.click(toggle())
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], {
      extra: { base_rpm: 0, rpm_strategy: '', rpm_sticky_buffer: 0 },
    })

    api.bulkUpdate.mockClear()
    await check('bulk-edit-rpm-limit-enabled')
    const throttle = screen.getByRole('button', { name: 'admin.accounts.quotaControl.rpmLimit.umqModeThrottle' })
    fireEvent.click(throttle)
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], {
      extra: { user_msg_queue_mode: 'throttle', user_msg_queue_enabled: false },
    })

    api.bulkUpdate.mockClear()
    fireEvent.click(throttle)
    fireEvent.click(screen.getByRole('button', { name: 'admin.accounts.quotaControl.rpmLimit.umqModeOff' }))
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledExactlyOnceWith([1, 2], {
      extra: { user_msg_queue_mode: '', user_msg_queue_enabled: false },
    })
  })

  // legacy BulkEditAccountModal generic failure reporting: a response with zero
  // successes and failures must surface the bulk-failed notice without closing.
  it('reports unsuccessful bulk update results', async () => {
    api.bulkUpdate.mockResolvedValueOnce({ success: 0, failed: 2, results: [] })
    const close = vi.fn()
    render(modal(['anthropic'], ['oauth'], { onClose: close }))
    await check('bulk-edit-status-enabled')
    await submit()
    expect(notices.showError).toHaveBeenLastCalledWith('admin.accounts.bulkEdit.failed')
    expect(close).not.toHaveBeenCalled()
  })

  it('allows clearing concurrency, priority, and rate multiplier with placeholder 1 and resolves defaults on submit', async () => {
    render(modal())
    await check('bulk-edit-concurrency-enabled')
    await check('bulk-edit-priority-enabled')
    await check('bulk-edit-rate-multiplier-enabled')
    const concurrencyInput = byId('bulk-edit-concurrency') as HTMLInputElement
    const priorityInput = byId('bulk-edit-priority') as HTMLInputElement
    const rateInput = byId('bulk-edit-rate-multiplier') as HTMLInputElement
    expect(concurrencyInput).toHaveAttribute('placeholder', '1')
    expect(priorityInput).toHaveAttribute('placeholder', '1')
    expect(rateInput).toHaveAttribute('placeholder', '1')

    for (const input of [concurrencyInput, priorityInput, rateInput]) {
      fireEvent.change(input, { target: { value: '5' } })
      fireEvent.change(input, { target: { value: '' } })
      fireEvent.blur(input)
      expect(input.value).toBe('')
    }
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledWith([1, 2], { concurrency: 1, priority: 1, rate_multiplier: 1 })

    api.bulkUpdate.mockClear()
    fireEvent.change(concurrencyInput, { target: { value: '4' } })
    fireEvent.change(priorityInput, { target: { value: '2' } })
    fireEvent.change(rateInput, { target: { value: '0' } })
    await submit()
    expect(api.bulkUpdate).toHaveBeenCalledWith([1, 2], { concurrency: 4, priority: 2, rate_multiplier: 0 })
  })
})
