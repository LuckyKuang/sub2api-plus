import { describe, expect, it, vi } from 'vitest'
import { act } from '@testing-library/react'
import { account, change, click, deferred, modal, mocks, queryTestId, readySync, rerenderModal, submit, testId, text } from './EditAccountModal.testUtils'

const grok = (credentials: Record<string, unknown> = {}, extra: Record<string, unknown> = {}, type = 'oauth') => account({
  id: 5, platform: 'grok', type, credentials: { access_token: 'token', ...credentials }, extra,
})
const diagnostics = (model: string, endpoint = 'https://cli-chat-proxy.grok.com/v1/models') => ({
  state: 'fresh', endpoint, fetched_at: '2026-10-25T11:00:00.000Z', expires_at: '2099-01-01T00:00:00.000Z',
  models: [model], mappings: [{ requested: 'friendly', upstream: model, status: 'listed' }],
})
const mappingRows = () => Array.from(document.querySelectorAll<HTMLElement>('[data-testid="grok-model-mapping-row"]'))
const mappingInput = (row: HTMLElement, placeholder: string) => row.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`)!
const mode = (label: string) => text(`admin.accounts.${label}`)

// Catalog refreshes may update diagnostics, never the operator's draft or the
// saved account object. Sync results are notifications, not implicit saves.
describe('EditAccountModal Grok upstream configuration', () => {
  it('enables a custom OAuth upstream and persists it', async () => {
    const value = grok({ base_url: 'https://cli-chat-proxy.grok.com/v1' })
    modal(value)
    expect(testId('grok-custom-base-url-toggle')).toHaveAttribute('aria-checked', 'false')
    await click(testId('grok-custom-base-url-toggle'))
    change(testId('grok-custom-base-url-input'), 'https://my-relay.example.com')
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.base_url).toBe('https://my-relay.example.com')
  })

  it('accepts the official host as a manual endpoint switch', async () => {
    modal(grok({ base_url: 'https://cli-chat-proxy.grok.com/v1' }))
    await click(testId('grok-custom-base-url-toggle'))
    change(testId('grok-custom-base-url-input'), 'https://api.x.ai/v1')
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.base_url).toBe('https://api.x.ai/v1')
  })

  it('echoes a stored regional official endpoint with the toggle on', async () => {
    modal(grok({ base_url: 'https://us-west-2.api.x.ai/v1' }))
    expect(testId('grok-custom-base-url-toggle')).toHaveAttribute('aria-checked', 'true')
    expect(testId('grok-custom-base-url-input')).toHaveValue('https://us-west-2.api.x.ai/v1')
  })

  it('fills the endpoint from a preset chip', async () => {
    modal(grok({ base_url: 'https://cli-chat-proxy.grok.com/v1' }))
    await click(testId('grok-custom-base-url-toggle'))
    const presets = document.querySelectorAll<HTMLElement>('[data-testid="grok-base-url-preset"]')
    expect(presets).toHaveLength(2)
    await click(presets[1])
    expect(testId('grok-custom-base-url-input')).toHaveValue('https://api.x.ai/v1')
  })

  it('loads and preserves a custom endpoint on an untouched save', async () => {
    modal(grok({ base_url: 'https://my-relay.example.com' }))
    expect(testId('grok-custom-base-url-input')).toHaveValue('https://my-relay.example.com')
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.base_url).toBe('https://my-relay.example.com')
  })

  it.each(['', 'not-a-url'])('rejects invalid custom endpoint %j without a write', async value => {
    modal(grok())
    await click(testId('grok-custom-base-url-toggle'))
    change(testId('grok-custom-base-url-input'), value)
    await submit()
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.error).toHaveBeenCalledWith(value ? 'admin.accounts.grokCustomBaseUrl.invalid' : 'admin.accounts.grokCustomBaseUrl.required')
    expect(testId('grok-custom-base-url-input')).toHaveValue(value)
  })

  it('removes the custom endpoint when its toggle is turned off', async () => {
    modal(grok({ base_url: 'https://my-relay.example.com' }))
    await click(testId('grok-custom-base-url-toggle'))
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials).not.toHaveProperty('base_url')
  })

  it('keeps ordinary stored header overrides on an untouched save', async () => {
    modal(grok({ header_override_enabled: true, header_overrides: { 'x-route': 'primary', 'x-relay-region': 'eu' } }))
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials).toMatchObject({ header_override_enabled: true, header_overrides: { 'x-route': 'primary', 'x-relay-region': 'eu' } })
  })

  it.each(['x-xai-token-auth', 'X-OpenAI-Actor-Authorization', 'X-Stainless-Package-Version'])('rejects unchanged identity override %s before any write', async name => {
    modal(grok({ header_override_enabled: true, header_overrides: { [name]: 'foreign-auth', 'x-route': 'primary' } }))
    await submit()
    expect(mocks.error).toHaveBeenCalledWith('admin.accounts.headerOverride.blockedName')
    expect(mocks.update).not.toHaveBeenCalled()
    await click(testId('header-overrides').querySelector('button')!)
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.header_overrides).toEqual({ 'x-route': 'primary' })
  })

  it.each(['oauth', 'apikey'])('does not expose or recreate retired Grok tool-cache config for %s', async type => {
    const value = grok({}, { custom_setting: 'keep-me' }, type)
    if (type === 'apikey') value.credentials = { api_key: 'xai-test' }
    modal(value)
    expect(queryTestId('grok-client-tool-cache-toggle')).toBeNull()
    await submit()
    expect(mocks.update.mock.calls[0][1].extra).toEqual({ custom_setting: 'keep-me' })
    expect(value.extra).toEqual({ custom_setting: 'keep-me' })
  })

  it.each(['oauth', 'apikey'])('edits, deletes, presets and saves long Grok %s mapping ids', async type => {
    const longTarget = `grok-${'upstream'.repeat(12)}-target`
    const value = grok({ model_mapping: { friendly: 'grok-4.7', 'drop-me': 'grok-4.6' } }, {}, type)
    if (type === 'apikey') value.credentials = { ...value.credentials, api_key: 'xai-test' }
    modal(value)
    let rows = mappingRows()
    expect(rows).toHaveLength(2)
    await vi.waitFor(() => expect(mappingInput(rows[0], 'admin.accounts.actualModel')).toHaveValue('grok-4.7'))
    change(mappingInput(rows[0], 'admin.accounts.actualModel'), longTarget)
    expect(mappingInput(rows[0], 'admin.accounts.actualModel')).toHaveValue(longTarget)
    await click(rows[1].querySelector('button')!)
    rows = mappingRows()
    expect(rows).toHaveLength(1)
    await click(text('+ Grok Latest'))
    expect(mappingRows()).toHaveLength(2)
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.model_mapping).toEqual({ friendly: longTarget, 'grok-latest': 'grok-4.6' })
    expect(mocks.update.mock.calls[0][1].credentials).not.toHaveProperty('grok_model_diagnostics')
  })

  it('keeps duplicate mapping row identity while editing and deleting', async () => {
    modal(grok({ model_mapping: { friendly: 'grok-4.7' } }))
    await click(testId('grok-model-mapping-add'))
    await click(testId('grok-model-mapping-add'))
    let rows = mappingRows()
    const first = rows[1]
    const second = rows[2]
    for (const row of [first, second]) {
      change(mappingInput(row, 'admin.accounts.requestModel'), 'same-request')
      change(mappingInput(row, 'admin.accounts.actualModel'), 'same-target')
    }
    expect(mappingRows()[1]).toBe(first)
    expect(mappingRows()[2]).toBe(second)
    change(mappingInput(first, 'admin.accounts.actualModel'), 'only-first')
    expect(mappingInput(second, 'admin.accounts.actualModel')).toHaveValue('same-target')
    await click(first.querySelector('button')!)
    rows = mappingRows()
    expect(rows[1]).toBe(second)
    expect(mappingInput(rows[1], 'admin.accounts.requestModel')).toHaveValue('same-request')
  })

  it.each(['oauth', 'apikey'])('keeps one diagnostics panel and shared sync button across Grok %s modes', async type => {
    modal(grok({ model_mapping: { friendly: 'grok-4.7' } }, {}, type))
    await readySync()
    const panel = testId('grok-model-diagnostics')
    expect(testId('grok-model-mode-tabs').compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(panel.compareDocumentPosition(testId('grok-model-mapping-editor')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(document.querySelectorAll('[data-testid="grok-diagnostics-sync"]')).toHaveLength(1)
    expect(queryTestId('sync-upstream-models')).toBeNull()
    await click(mode('modelWhitelist'))
    expect(testId('grok-model-diagnostics')).toBeInTheDocument()
    expect(queryTestId('grok-model-mapping-editor')).toBeNull()
    expect(document.querySelectorAll('[data-testid="grok-diagnostics-sync"]')).toHaveLength(1)
  })

  it.each(['oauth', 'apikey'])('leaves non-Grok %s model controls unchanged', async type => {
    mocks.get.mockClear()
    modal(account({ platform: 'openai', type, credentials: { api_key: 'sk', model_mapping: { friendly: 'grok-4.7' } } }))
    for (const id of ['grok-model-settings', 'grok-model-mode-tabs', 'grok-model-mapping-editor', 'grok-model-mapping-row', 'grok-model-mapping-add', 'grok-model-diagnostics']) expect(queryTestId(id)).toBeNull()
    expect(testId('sync-upstream-models')).toBeInTheDocument()
    expect(mocks.get).not.toHaveBeenCalled()
  })

  it('uses the saved upstream catalogue beyond bundled presets', async () => {
    mocks.get.mockResolvedValue({ grok_model_diagnostics: diagnostics('grok-9.9-preview') })
    modal(grok())
    await vi.waitFor(() => expect(JSON.parse(testId('model-whitelist-selector').dataset.upstream!)).toContain('grok-9.9-preview'))
    expect(testId('model-whitelist-selector').dataset.upstream).toContain('grok-9.9-preview')
  })

  it('keeps an edited base URL and mapping draft when a saved sync finishes', async () => {
    const value = grok({ base_url: 'https://my-relay.example.com', model_mapping: { friendly: 'grok-4.7' } })
    mocks.get.mockResolvedValue({ ...value, grok_model_diagnostics: diagnostics('saved-model') })
    mocks.sync.mockResolvedValue({ models: ['extra-catalog-id'], discovery_source: 'upstream', warnings: [{ code: 'upstream_model_metadata_incomplete' }] })
    modal(value)
    await readySync()
    change(testId('grok-custom-base-url-input'), 'https://draft.example.com')
    change(mappingInput(mappingRows()[0], 'admin.accounts.actualModel'), 'grok-4.5')
    await click(testId('grok-diagnostics-sync'))
    await vi.waitFor(() => expect(mocks.warning).toHaveBeenCalledWith('admin.accounts.syncUpstreamModelsMetadataIncomplete'))
    expect(testId('grok-custom-base-url-input')).toHaveValue('https://draft.example.com')
    expect(mappingInput(mappingRows()[0], 'admin.accounts.actualModel')).toHaveValue('grok-4.5')
    expect(value.credentials.base_url).toBe('https://my-relay.example.com')
    expect(value).not.toHaveProperty('grok_model_diagnostics')
    expect(mocks.success).not.toHaveBeenCalled()
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.model_mapping).toEqual({ friendly: 'grok-4.5' })
    expect(JSON.stringify(mocks.update.mock.calls)).not.toContain('extra-catalog-id')
  })

  it.each([
    ['success', { models: ['new-id'], discovery_source: 'upstream' }, ['keep-local', 'new-id'], 1, 0],
    ['fallback', { models: ['composer'], discovery_source: 'configured_fallback' }, ['keep-local'], 0, 1],
    ['incomplete', { models: ['new-id'], discovery_source: 'upstream', warnings: [{ code: 'upstream_model_metadata_incomplete' }] }, ['keep-local', 'new-id'], 0, 1],
    ['partial', { models: ['new-id'], discovery_source: 'upstream', warnings: [{ code: 'upstream_model_metadata_partial' }] }, ['keep-local', 'new-id'], 1, 1],
  ] as const)('syncs a saved %s whitelist once with the expected notifications', async (outcome, result, models, successes, warnings) => {
    mocks.sync.mockResolvedValue(result)
    modal(grok({ model_mapping: { 'keep-local': 'keep-local' } }))
    await readySync()
    const gets = mocks.get.mock.calls.length
    await click(testId('grok-diagnostics-sync'))
    await vi.waitFor(() => expect(mocks.sync).toHaveBeenCalledTimes(1))
    await vi.waitFor(() => expect(JSON.parse(testId('model-whitelist-selector').dataset.values!)).toEqual(models))
    expect(mocks.get.mock.calls.length).toBe(gets + 1)
    await vi.waitFor(() => expect(mocks.success).toHaveBeenCalledTimes(successes))
    await vi.waitFor(() => expect(mocks.warning).toHaveBeenCalledTimes(warnings))
  })

  it.each(['oauth', 'apikey'])('refreshes once and retains diagnostics when a %s whitelist sync fails', async type => {
    mocks.get.mockResolvedValue({ grok_model_diagnostics: diagnostics('kept-model') })
    mocks.sync.mockRejectedValue(new Error('boom'))
    modal(grok({ model_mapping: { 'keep-local': 'keep-local' } }, {}, type))
    await readySync()
    const gets = mocks.get.mock.calls.length
    await click(testId('grok-diagnostics-sync'))
    await vi.waitFor(() => expect(mocks.error).toHaveBeenCalledTimes(1))
    expect(mocks.success).not.toHaveBeenCalled()
    expect(JSON.parse(testId('model-whitelist-selector').dataset.values!)).toEqual(['keep-local'])
    expect(mocks.get.mock.calls.length).toBe(gets + 1)
  })

  const refreshesMappingDiagnosticsOnce = async (result: { models: string[]; discovery_source: string; warnings?: { code: string }[] }, successes: number, warnings: number) => {
    mocks.get.mockResolvedValue({ grok_model_diagnostics: diagnostics('kept-model') })
    mocks.sync.mockResolvedValue(result)
    modal(grok({ model_mapping: { friendly: 'grok-4.7' } }))
    await readySync()
    const gets = mocks.get.mock.calls.length
    await click(testId('grok-diagnostics-sync'))
    await vi.waitFor(() => expect(mocks.get.mock.calls.length).toBe(gets + 1))
    await vi.waitFor(() => expect(mocks.success).toHaveBeenCalledTimes(successes))
    await vi.waitFor(() => expect(mocks.warning).toHaveBeenCalledTimes(warnings))
    expect(mappingInput(mappingRows()[0], 'admin.accounts.actualModel')).toHaveValue('grok-4.7')
  }
  it('refreshes mapping diagnostics once without live success', async () => {
    await refreshesMappingDiagnosticsOnce({ models: ['new-id'], discovery_source: 'upstream' }, 0, 0)
  })
  it('refreshes mapping diagnostics once with a partial metadata warning without live success', async () => {
    await refreshesMappingDiagnosticsOnce({ models: ['new-id'], discovery_source: 'upstream', warnings: [{ code: 'upstream_model_metadata_partial' }] }, 0, 1)
  })

  it('drops a late diagnostics response after switching accounts', async () => {
    const a = grok({ base_url: 'https://a.example.com' })
    const b = { ...grok({ base_url: 'https://b.example.com' }), id: 9 }
    const first = deferred<any>(); const second = deferred<any>()
    mocks.get.mockImplementation((id: number) => id === 5 ? first.promise : second.promise)
    const view = modal(a)
    await rerenderModal(view, b)
    first.resolve({ ...a, grok_model_diagnostics: diagnostics('late-a-model') })
    await click(testId('grok-diagnostics-details-toggle'))
    expect(document.body).not.toHaveTextContent('late-a-model')
    second.resolve({ ...b, grok_model_diagnostics: diagnostics('current-b-model') })
    await vi.waitFor(() => expect(document.body).toHaveTextContent('current-b-model'))
    expect(document.body).not.toHaveTextContent('late-a-model')
  })

  it('drops a response after the same account is closed and reopened', async () => {
    const value = grok()
    const first = deferred<any>(); const reopened = deferred<any>()
    mocks.get.mockImplementationOnce(() => first.promise).mockImplementationOnce(() => reopened.promise)
    const view = modal(value)
    await rerenderModal(view, value, false)
    await rerenderModal(view, value)
    first.resolve({ ...value, grok_model_diagnostics: diagnostics('closed-model') })
    await click(testId('grok-diagnostics-details-toggle'))
    expect(document.body).not.toHaveTextContent('closed-model')
    reopened.resolve({ ...value, grok_model_diagnostics: diagnostics('reopened-model') })
    await vi.waitFor(() => expect(document.body).toHaveTextContent('reopened-model'))
  })

  it('does not apply a diagnostics response after unmount', async () => {
    const value = grok(); const pending = deferred<any>()
    mocks.get.mockImplementationOnce(() => pending.promise)
    const view = modal(value)
    view.unmount()
    pending.resolve({ ...value, grok_model_diagnostics: diagnostics('unmounted-model') })
    mocks.get.mockResolvedValue({ ...value, grok_model_diagnostics: diagnostics('mounted-model') })
    modal(value)
    await click(testId('grok-diagnostics-details-toggle'))
    expect(document.body).toHaveTextContent('mounted-model')
    expect(document.body).not.toHaveTextContent('unmounted-model')
  })

  it('keeps previous diagnostics and shows a refresh failure', async () => {
    mocks.get.mockResolvedValueOnce({ grok_model_diagnostics: diagnostics('kept-model') }).mockRejectedValueOnce(new Error('offline'))
    modal(grok())
    await click(testId('grok-diagnostics-details-toggle'))
    expect(document.body).toHaveTextContent('kept-model')
    await click(testId('grok-diagnostics-sync'))
    await vi.waitFor(() => expect(testId('grok-diagnostics-refresh-failed')).toBeInTheDocument())
    expect(document.body).toHaveTextContent('kept-model')
  })

  it('does not toast or replace diagnostics when an older account sync resolves', async () => {
    const a = grok({ model_mapping: { friendly: 'a' } }); const b = { ...grok({ model_mapping: { friendly: 'b' } }), id: 9 }
    const pending = deferred<any>()
    mocks.get.mockImplementation(async (id: number) => ({ grok_model_diagnostics: diagnostics(id === 9 ? 'account-b-model' : 'account-a-model') }))
    mocks.sync.mockReturnValue(pending.promise)
    const view = modal(a)
    await readySync()
    await click(testId('grok-diagnostics-sync'))
    await rerenderModal(view, b)
    mocks.error.mockClear(); mocks.warning.mockClear(); mocks.success.mockClear()
    pending.resolve({ models: ['composer'], discovery_source: 'configured_fallback' })
    await click(testId('grok-diagnostics-details-toggle'))
    await vi.waitFor(() => expect(document.body).toHaveTextContent('account-b-model'))
    expect(mocks.error).not.toHaveBeenCalled(); expect(mocks.warning).not.toHaveBeenCalled(); expect(mocks.success).not.toHaveBeenCalled()
    expect(document.body).not.toHaveTextContent('account-a-model')
  })

  it('reports a mapping sync failure without dropping previous diagnostics or draft', async () => {
    mocks.get.mockResolvedValue({ grok_model_diagnostics: diagnostics('kept-after-error') })
    mocks.sync.mockRejectedValue(new Error('boom'))
    modal(grok({ model_mapping: { friendly: 'grok-4.7' } }))
    await readySync()
    await click(testId('grok-diagnostics-sync'))
    await vi.waitFor(() => expect(mocks.error).toHaveBeenCalledWith('admin.accounts.syncUpstreamModelsError'))
    await click(testId('grok-diagnostics-details-toggle'))
    expect(document.body).toHaveTextContent('kept-after-error')
    expect(mappingInput(mappingRows()[0], 'admin.accounts.actualModel')).toHaveValue('grok-4.7')
  })

  it('keeps details open and the focused draft on same-account refresh', async () => {
    const value = grok({ base_url: 'https://my-relay.example.com' })
    mocks.get.mockResolvedValue({ ...value, grok_model_diagnostics: diagnostics('kept-model') })
    modal(value)
    await click(testId('grok-diagnostics-details-toggle'))
    const input = testId('grok-custom-base-url-input')
    change(input, 'https://draft.example.com')
    input.focus()
    mocks.get.mockResolvedValue({ ...value, grok_model_diagnostics: diagnostics('refreshed-model') })
    await click(testId('grok-diagnostics-sync'))
    await vi.waitFor(() => expect(document.body).toHaveTextContent('refreshed-model'))
    expect(testId('grok-diagnostics-details-toggle')).toHaveAttribute('aria-expanded', 'true')
    expect(input).toHaveValue('https://draft.example.com')
    expect(input).toHaveFocus()
  })

  it('collapses details when switching accounts', async () => {
    const a = grok(); const b = { ...grok(), id: 9 }
    mocks.get.mockImplementation(async (id: number) => ({ grok_model_diagnostics: diagnostics(id === 9 ? 'account-b-model' : 'account-a-model') }))
    const view = modal(a)
    await click(testId('grok-diagnostics-details-toggle'))
    expect(testId('grok-diagnostics-details-toggle')).toHaveAttribute('aria-expanded', 'true')
    await rerenderModal(view, b)
    expect(testId('grok-diagnostics-details-toggle')).toHaveAttribute('aria-expanded', 'false')
    expect(queryTestId('grok-diagnostics-details')).toBeNull()
  })

  it('shows diagnostics for Grok API keys and skips non-Grok accounts', async () => {
    mocks.get.mockResolvedValue({ grok_model_diagnostics: diagnostics('apikey-model') })
    modal(grok({ api_key: 'xai-test', base_url: 'https://api.x.ai/v1' }, {}, 'apikey'))
    await click(testId('grok-diagnostics-details-toggle'))
    expect(document.body).toHaveTextContent('apikey-model')
    expect(mocks.get).toHaveBeenCalledWith(5)
  })

  it('persists an API-key base URL after a failed shared sync without diagnostics', async () => {
    mocks.sync.mockRejectedValue(new Error('boom'))
    modal(grok({ api_key: 'xai-test', base_url: 'https://api.x.ai/v1', model_mapping: { friendly: 'grok-4.7' } }, {}, 'apikey'))
    await readySync()
    change(document.querySelector('input[placeholder="https://api.x.ai/v1"]')!, 'https://draft-api.example.com')
    await click(testId('grok-diagnostics-sync'))
    await vi.waitFor(() => expect(mocks.error).toHaveBeenCalled())
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.base_url).toBe('https://draft-api.example.com')
    expect(mocks.update.mock.calls[0][1].credentials.model_mapping).toEqual({ friendly: 'grok-4.7' })
    expect(mocks.update.mock.calls[0][1].credentials).not.toHaveProperty('grok_model_diagnostics')
  })
})

describe('EditAccountModal Grok editor and sync overlap boundaries', () => {
  it.each(['oauth', 'apikey'])('keeps Grok %s whitelist fill, clear and custom models with saved mapping priority', async type => {
    const custom = `manual-${'m'.repeat(80)}`
    const value = grok({ model_mapping: { 'listed-model': 'listed-model', friendly: 'grok-4.7' } }, {}, type)
    if (type === 'apikey') value.credentials = { ...value.credentials, api_key: 'xai-test' }
    mocks.get.mockResolvedValue({ ...value, grok_model_diagnostics: diagnostics('grok-9.9-preview') })
    modal(value)
    await readySync()
    expect(queryTestId('grok-model-mapping-editor')).toBeNull()
    expect(JSON.parse(testId('model-whitelist-selector').dataset.values!)).toEqual(['listed-model'])
    await click(testId('fill-whitelist'))
    expect(JSON.parse(testId('model-whitelist-selector').dataset.values!)).toContain('grok-9.9-preview')
    await click(testId('clear-whitelist'))
    expect(JSON.parse(testId('model-whitelist-selector').dataset.values!)).toEqual([])
    change(testId('custom-model'), custom)
    await click(testId('add-custom-model'))
    expect(JSON.parse(testId('model-whitelist-selector').dataset.values!)).toEqual([custom])
    await click(mode('modelMapping'))
    change(mappingInput(mappingRows()[0], 'admin.accounts.actualModel'), 'grok-4.7-kept')
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.model_mapping).toEqual({ [custom]: custom, friendly: 'grok-4.7-kept' })
  })

  it.each(['success', 'failure'])('recovers saved-config sync after a same-account selector refresh overlaps %s', async outcome => {
    const value = grok({ model_mapping: { friendly: 'grok-4.7' } })
    const post = deferred<any>(); const selectorGet = deferred<any>()
    mocks.get.mockResolvedValueOnce({ grok_model_diagnostics: diagnostics('initial-model') }).mockImplementationOnce(() => selectorGet.promise).mockResolvedValue({ grok_model_diagnostics: diagnostics('after-sync-model') })
    mocks.sync.mockReturnValue(post.promise)
    modal(value)
    await readySync()
    await click(testId('grok-diagnostics-sync'))
    await click(mode('modelWhitelist'))
    await click(testId('emit-upstream-sync-finished'))
    if (outcome === 'success') post.resolve({ models: ['extra-id'], discovery_source: 'upstream' })
    else post.reject(new Error('boom'))
    await vi.waitFor(() => expect(mocks.get.mock.calls.length).toBe(3))
    selectorGet.resolve({ grok_model_diagnostics: diagnostics('selector-model') })
    await click(testId('grok-diagnostics-details-toggle'))
    await vi.waitFor(() => expect(document.body).toHaveTextContent('after-sync-model'))
    expect(document.body).not.toHaveTextContent('selector-model')
    await click(mode('modelMapping'))
    expect(mappingInput(mappingRows()[0], 'admin.accounts.actualModel')).toHaveValue('grok-4.7')
    expect(testId('grok-diagnostics-sync')).not.toBeDisabled()
    if (outcome === 'failure') expect(mocks.error).toHaveBeenCalledWith('admin.accounts.syncUpstreamModelsError')
  })

  it.each(['oauth', 'apikey'])('keeps the redesigned Grok %s editor accessible and scoped', async type => {
    modal(grok({ model_mapping: { friendly: 'grok-4.7' } }, {}, type))
    await readySync()
    const editor = testId('grok-model-mapping-editor')
    expect(editor).toHaveTextContent('admin.accounts.grokModelDiagnostics.requestColumn')
    expect(editor).toHaveTextContent('admin.accounts.grokModelDiagnostics.targetColumn')
    const from = mappingInput(editor, 'admin.accounts.requestModel')
    const to = mappingInput(editor, 'admin.accounts.actualModel')
    expect(from).toHaveAttribute('aria-label')
    expect(to).toHaveAttribute('aria-label')
    expect(from).not.toHaveAttribute('maxlength')
    expect(to).not.toHaveAttribute('maxlength')
    await click(testId('grok-model-mapping-add'))
    expect(mappingRows()).toHaveLength(2)
  })

  it('uses the official xAI base URL for an API-key account without base_url', async () => {
    modal(grok({ api_key: 'xai-test' }, {}, 'apikey'))
    const input = document.querySelector('input[placeholder="https://api.x.ai/v1"]')!
    expect(input).toHaveValue('https://api.x.ai/v1')
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.base_url).toBe('https://api.x.ai/v1')
  })
})

describe('EditAccountModal Grok saved-sync parity boundaries', () => {
  it.each(['oauth', 'apikey'] as const)('does not recreate retired cache configuration for %s', async type => {
    const value = grok({}, { custom_setting: 'keep-me' }, type)
    if (type === 'apikey') value.credentials = { api_key: 'xai-test' }
    modal(value)
    expect(queryTestId('grok-client-tool-cache-toggle')).toBeNull()
    await submit()
    expect(mocks.update.mock.calls[0][1].extra).toEqual({ custom_setting: 'keep-me' })
    expect(value.extra).toEqual({ custom_setting: 'keep-me' })
  })

  it('does not toast a selector error after close and reopen', async () => {
    const pending = deferred<never>()
    mocks.sync.mockReturnValueOnce(pending.promise)
    const value = grok({ model_mapping: { friendly: 'grok-4.7' } })
    const view = modal(value)
    await readySync()
    await click(testId('grok-diagnostics-sync'))
    await rerenderModal(view, value, false)
    await rerenderModal(view, value)
    const gets = mocks.get.mock.calls.length
    mocks.error.mockClear(); mocks.success.mockClear(); mocks.warning.mockClear()
    await act(async () => pending.reject(new Error('old account failure')))
    expect(mocks.error).not.toHaveBeenCalled()
    expect(mocks.success).not.toHaveBeenCalled()
    expect(mocks.warning).not.toHaveBeenCalled()
    expect(mocks.get).toHaveBeenCalledTimes(gets)
    expect(testId('grok-diagnostics-details-toggle')).toHaveAttribute('aria-expanded', 'false')
    expect(queryTestId('grok-diagnostics-details')).toBeNull()
    expect(testId('grok-diagnostics-sync')).not.toBeDisabled()
  })

  it.each(['oauth', 'apikey'] as const)('does not append catalog ids when a %s mapping sync finishes in whitelist', async type => {
    const value = grok({ base_url: 'https://my-relay.example.com', model_mapping: { friendly: 'grok-4.7' } }, {}, type)
    if (type === 'apikey') value.credentials = { ...value.credentials, api_key: 'xai-test' }
    const pending = deferred<{ models: string[]; discovery_source: string }>()
    mocks.sync.mockReturnValueOnce(pending.promise)
    modal(value)
    await readySync()
    const gets = mocks.get.mock.calls.length
    change(mappingInput(mappingRows()[0], 'admin.accounts.actualModel'), 'grok-4.5')
    await click(testId('grok-diagnostics-sync'))
    await click(testId('grok-diagnostics-sync'))
    expect(mocks.sync).toHaveBeenCalledOnce()
    await click(mode('modelWhitelist'))
    expect(testId('grok-diagnostics-sync')).toBeDisabled()
    await act(async () => pending.resolve({ models: ['new-catalog-id'], discovery_source: 'upstream' }))
    expect(JSON.parse(testId('model-whitelist-selector').dataset.values!)).toEqual([])
    await click(mode('modelMapping'))
    expect(mappingInput(mappingRows()[0], 'admin.accounts.actualModel')).toHaveValue('grok-4.5')
    expect(mocks.get).toHaveBeenCalledTimes(gets + 1)
    expect(mocks.success).not.toHaveBeenCalled()
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.model_mapping).toEqual({ friendly: 'grok-4.5' })
    expect(mocks.update.mock.calls[0][1].credentials).not.toHaveProperty('grok_model_diagnostics')
  })

  it.each(['oauth', 'apikey'] as const)('syncs a saved %s whitelist once for success', async type => {
    const value = grok({ model_mapping: { 'keep-local': 'keep-local' } }, {}, type)
    if (type === 'apikey') value.credentials = { ...value.credentials, api_key: 'xai-test' }
    mocks.sync.mockResolvedValueOnce({ models: ['new-id'], discovery_source: 'upstream' })
    modal(value); await readySync()
    const gets = mocks.get.mock.calls.length
    await click(testId('grok-diagnostics-sync'))
    await vi.waitFor(() => expect(mocks.sync).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(JSON.parse(testId('model-whitelist-selector').dataset.values!)).toEqual(['keep-local', 'new-id']))
    expect(mocks.get).toHaveBeenCalledTimes(gets + 1)
    expect(mocks.success).toHaveBeenCalledOnce()
    expect(mocks.warning).not.toHaveBeenCalled()
  })

  it.each(['oauth', 'apikey'] as const)('syncs a saved %s whitelist once for fallback', async type => {
    const value = grok({ model_mapping: { 'keep-local': 'keep-local' } }, {}, type)
    if (type === 'apikey') value.credentials = { ...value.credentials, api_key: 'xai-test' }
    mocks.sync.mockResolvedValueOnce({ models: ['composer'], discovery_source: 'configured_fallback' })
    modal(value); await readySync()
    const gets = mocks.get.mock.calls.length
    await click(testId('grok-diagnostics-sync'))
    await vi.waitFor(() => expect(mocks.sync).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(gets + 1))
    expect(JSON.parse(testId('model-whitelist-selector').dataset.values!)).toEqual(['keep-local'])
    expect(mocks.success).not.toHaveBeenCalled()
    expect(mocks.warning).toHaveBeenCalledExactlyOnceWith('admin.accounts.grokModelDiagnostics.configuredFallback')
  })

  it.each(['oauth', 'apikey'] as const)('syncs a saved %s whitelist once for incomplete metadata', async type => {
    const value = grok({ model_mapping: { 'keep-local': 'keep-local' } }, {}, type)
    if (type === 'apikey') value.credentials = { ...value.credentials, api_key: 'xai-test' }
    mocks.sync.mockResolvedValueOnce({ models: ['new-id'], discovery_source: 'upstream', warnings: [{ code: 'upstream_model_metadata_incomplete' }] })
    modal(value); await readySync()
    const gets = mocks.get.mock.calls.length
    await click(testId('grok-diagnostics-sync'))
    await vi.waitFor(() => expect(mocks.sync).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(gets + 1))
    expect(JSON.parse(testId('model-whitelist-selector').dataset.values!)).toEqual(['keep-local', 'new-id'])
    expect(mocks.success).not.toHaveBeenCalled()
    expect(mocks.warning).toHaveBeenCalledExactlyOnceWith('admin.accounts.syncUpstreamModelsMetadataIncomplete')
  })

  it.each(['oauth', 'apikey'] as const)('syncs a saved %s whitelist once for partial metadata', async type => {
    const value = grok({ model_mapping: { 'keep-local': 'keep-local' } }, {}, type)
    if (type === 'apikey') value.credentials = { ...value.credentials, api_key: 'xai-test' }
    mocks.sync.mockResolvedValueOnce({ models: ['new-id'], discovery_source: 'upstream', warnings: [{ code: 'upstream_model_metadata_partial' }] })
    modal(value); await readySync()
    const gets = mocks.get.mock.calls.length
    await click(testId('grok-diagnostics-sync'))
    await vi.waitFor(() => expect(mocks.sync).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(gets + 1))
    expect(JSON.parse(testId('model-whitelist-selector').dataset.values!)).toEqual(['keep-local', 'new-id'])
    expect(mocks.success).toHaveBeenCalledOnce()
    expect(mocks.warning).toHaveBeenCalledExactlyOnceWith('admin.accounts.syncUpstreamModelsMetadataPartial')
  })

  it('persists edited OAuth base URL and appended whitelist without diagnostics', async () => {
    const value = grok({ base_url: 'https://my-relay.example.com', model_mapping: { 'keep-local': 'keep-local' } })
    mocks.sync.mockResolvedValueOnce({ models: ['new-catalog-id'], discovery_source: 'upstream' })
    modal(value); await readySync()
    change(testId('grok-custom-base-url-input'), 'https://draft.example.com')
    await click(testId('grok-diagnostics-sync'))
    await vi.waitFor(() => expect(mocks.sync).toHaveBeenCalledOnce())
    expect(testId('grok-custom-base-url-input')).toHaveValue('https://draft.example.com')
    await submit()
    const payload = mocks.update.mock.calls[0][1]
    expect(payload.credentials.base_url).toBe('https://draft.example.com')
    expect(payload.credentials.model_mapping).toEqual({ 'keep-local': 'keep-local', 'new-catalog-id': 'new-catalog-id' })
    expect(payload.credentials).not.toHaveProperty('grok_model_diagnostics')
    expect(payload).not.toHaveProperty('grok_model_diagnostics')
  })

  it('does not toast when a whitelist sync fails after the editor unmounts', async () => {
    const pending = deferred<never>(); mocks.sync.mockReturnValueOnce(pending.promise)
    const view = modal(grok({ model_mapping: { 'keep-local': 'keep-local' } }))
    await readySync(); await click(testId('grok-diagnostics-sync')); view.unmount()
    await act(async () => pending.reject(new Error('old account failure')))
    expect(mocks.error).not.toHaveBeenCalled(); expect(mocks.success).not.toHaveBeenCalled(); expect(mocks.warning).not.toHaveBeenCalled()
  })
})
