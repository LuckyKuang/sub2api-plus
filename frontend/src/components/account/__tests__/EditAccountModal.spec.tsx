import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'
import { BUILTIN_PLATFORM_CATALOG, resetPlatformCatalog, setPlatformCatalog } from '@/constants/platformCatalog'
import { account, change, click, controller, deferred, modal, mocks, queryTestId, queryText, rerenderModal, submit, testId, text, toggleCheckbox } from './EditAccountModal.testUtils'


// These cases assert persisted values and forbidden side effects, not child
// control styling. Each expected value comes from the provider save contract.
describe('EditAccountModal provider configuration', () => {
  it.each(['oauth', 'apikey'] as const)('edits and clears StepFun %s mappings while preserving credentials', async type => {
    const value = account({ platform: 'stepfun', type, credentials: { api_key: 'step-key', oauth_region: 'global', region: 'global', account_mode: 'coding', api_protocol: 'chat_completions', base_url: 'https://api.stepfun.ai/step_plan/v1', model_mapping: { 'step-3.7': 'step-3.7' } } })
    modal(value)
    const selector = testId('model-whitelist-selector')
    expect(JSON.parse(selector.dataset.values!)).toEqual(['step-3.7'])
    await click(selector.querySelector<HTMLButtonElement>('[data-testid="rewrite-to-snapshot"]')!)
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials).toMatchObject({ oauth_region: 'global', model_mapping: { 'gpt-5.2-2025-12-11': 'gpt-5.2-2025-12-11' } })
    await click(testId('clear-whitelist'))
    await submit()
    expect(mocks.update.mock.calls.at(-1)![1].credentials.model_mapping).toBeUndefined()
  })

  it('preserves StepFun international endpoint and carries it into Step Plan', async () => {
    const value = account({ platform: 'stepfun', credentials: { api_key: 'step-key', region: 'global', account_mode: 'payg', api_protocol: 'chat_completions', base_url: 'https://api.stepfun.ai/v1' } })
    modal(value)
    expect(queryText('admin.accounts.cnProviders.apiProtocol.adaptive')).toBeNull()
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials).toMatchObject(value.credentials)
    await click(text('admin.accounts.cnProviders.accountMode.coding'))
    await submit()
    expect(mocks.update.mock.calls[1][1].credentials).toMatchObject({ region: 'global', account_mode: 'coding', api_protocol: 'chat_completions', base_url: 'https://api.stepfun.ai/step_plan/v1' })
  })

  it.each(['oauth', 'apikey'] as const)('preserves non-identity OpenAI mappings and rehydrates on reopen for %s', async type => {
    const value = account({ type, credentials: { api_key: 'sk-test', base_url: 'https://api.openai.com', model_mapping: { 'gpt-5.2': 'gpt-5.2', 'gpt-latest': 'deepseek-chat' } } })
    const view = modal(value)
    expect(JSON.parse(testId('model-whitelist-selector').dataset.mappings!)).toEqual([{ from: 'gpt-latest', to: 'deepseek-chat' }])
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.model_mapping).toEqual(value.credentials.model_mapping)
    await rerenderModal(view, value, false)
    await rerenderModal(view, { ...value })
    expect(JSON.parse(testId('model-whitelist-selector').dataset.mappings!)).toEqual([{ from: 'gpt-latest', to: 'deepseek-chat' }])
  })

  it.each(['zen', undefined])('preserves OpenCode %s mode and adaptive endpoints', async mode => {
    const endpoints = { chat_completions: 'https://opencode.ai/zen/v1', anthropic: 'https://opencode.ai/zen', responses: 'https://opencode.ai/zen/v1' }
    modal(account({ platform: 'opencode_go', credentials: { api_key: 'sk', account_mode: mode, api_protocol: 'adaptive', base_url: endpoints.chat_completions, api_base_urls: endpoints, protocol_rules: [{ pattern: 'gpt-*', protocol: 'responses' }] } }))
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials).toMatchObject({ account_mode: mode ?? 'go', api_protocol: 'adaptive', base_url: endpoints.chat_completions, api_base_urls: endpoints, protocol_rules: [{ pattern: 'gpt-*', protocol: 'responses' }] })
  })

  it.each([
    ['ollama_cloud', 'ollama_credits', 300, true],
    ['ollama_cloud', 'ollama_legacy', undefined, false],
  ] as const)('handles Ollama %s %s monthly credit', async (platform, account_mode, input, visible) => {
    modal(account({ platform, credentials: { api_key: 'sk', account_mode, api_protocol: 'chat_completions', base_url: 'https://ollama.com/v1', monthly_credit_usd: 60 } }))
    const field = queryTestId('edit-ollama-monthly-credit-usd')
    expect(Boolean(field)).toBe(visible)
    if (field) change(field, String(input))
    await submit()
    const credentials = mocks.update.mock.calls[0][1].credentials
    expect(credentials.account_mode).toBe(account_mode)
    expect(credentials.monthly_credit_usd).toBe(input)
  })

  it('loads Ollama legacy whitelist and defaults adaptive endpoints', async () => {
    modal(account({ platform: 'ollama_cloud', credentials: { api_key: 'sk', account_mode: 'ollama_legacy' }, extra: { allowed_models: ['qwen3.5:397b', 'gpt-oss:120b'] } }))
    expect(testId('model-whitelist-selector').dataset.values).toBe('["qwen3.5:397b","gpt-oss:120b"]')
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials).toMatchObject({ account_mode: 'ollama_legacy', api_protocol: 'adaptive', base_url: 'https://ollama.com/v1', model_mapping: { 'qwen3.5:397b': 'qwen3.5:397b', 'gpt-oss:120b': 'gpt-oss:120b' }, api_base_urls: { chat_completions: 'https://ollama.com/v1', responses: 'https://ollama.com/v1', anthropic: 'https://ollama.com' } })
    expect(mocks.update.mock.calls[0][1].extra.allowed_models).toBeUndefined()
  })

  it('loads extra.allowed_models whitelist for typesafe accounts', async () => {
    modal(account({ platform: 'typesafe', type: 'apikey', credentials: { api_key: 'ts-secret', base_url: 'https://api.typesafe.ai' }, extra: { allowed_models: ['jev-1.16.0', 'clef-2'] } }))
    expect(JSON.parse(testId('model-whitelist-selector').dataset.values!)).toEqual(['jev-1.16.0', 'clef-2'])
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials).toMatchObject({
      base_url: 'https://api.typesafe.ai',
      model_mapping: { 'jev-1.16.0': 'jev-1.16.0', 'clef-2': 'clef-2' }
    })
    expect(mocks.update.mock.calls[0][1].extra?.allowed_models).toBeUndefined()
  })

  it('keeps a custom Ollama endpoint and clears scheduling override in credits mode', async () => {
    modal(account({ platform: 'ollama_cloud', credentials: { api_key: 'sk', account_mode: 'ollama_legacy', api_protocol: 'chat_completions', base_url: 'https://relay.internal/v1', account_scheduling_threshold: 85 } }))
    await click(text('admin.accounts.ollamaCloud.accountMode.credits'))
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials).toMatchObject({ account_mode: 'ollama_credits', api_protocol: 'chat_completions', base_url: 'https://relay.internal/v1', monthly_credit_usd: 60, account_scheduling_threshold: null })
  })

  it.each([
    ['kimi', 'https://api.moonshot.cn/v1', { chat_completions: 'https://api.moonshot.cn/v1', anthropic: 'https://api.moonshot.cn/anthropic', responses: 'https://api.moonshot.cn/v1' }],
    ['zhipu', 'https://open.bigmodel.cn/api/coding/paas/v4', { chat_completions: 'https://open.bigmodel.cn/api/coding/paas/v4', anthropic: 'https://open.bigmodel.cn/api/anthropic' }],
  ] as const)('preserves adaptive %s endpoints', async (platform, base_url, api_base_urls) => {
    modal(account({ platform, credentials: { api_key: 'sk', account_mode: platform === 'zhipu' ? 'coding' : 'payg', api_protocol: 'adaptive', base_url, api_base_urls } }))
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials).toMatchObject({ api_protocol: 'adaptive', base_url, api_base_urls })
  })

  it.each(['chat_completions', undefined])('preserves a custom fixed CN relay for protocol %s', async protocol => {
    modal(account({ platform: 'zhipu', credentials: { api_key: 'sk', account_mode: 'payg', api_protocol: protocol, base_url: 'https://relay.example/v1' } }))
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials).toMatchObject({ account_mode: 'payg', api_protocol: 'chat_completions', base_url: 'https://relay.example/v1' })
    expect(mocks.update.mock.calls[0][1].credentials).not.toHaveProperty('api_base_urls')
  })

  it('uses legacy base_url for a blank adaptive slot', async () => {
    modal(account({ platform: 'zhipu', credentials: { api_key: 'sk', account_mode: 'payg', api_protocol: 'adaptive', base_url: 'https://relay.example/v1', api_base_urls: { chat_completions: '   ' } } }))
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.api_base_urls).toEqual({ chat_completions: 'https://relay.example/v1', anthropic: 'https://open.bigmodel.cn/api/anthropic' })
  })

  it.each([
    ['zhipu', 'chat_completions', 'https://relay.example/v1', 'https://relay.example/v1'],
    ['zhipu', 'anthropic', 'https://relay.example/anthropic', 'https://open.bigmodel.cn/api/paas/v4'],
    ['deepseek', 'responses', 'https://relay.example/responses', 'https://api.deepseek.com'],
  ] as const)('carries fixed %s %s relay into its Adaptive slot', async (platform, protocol, relay, base) => {
    modal(account({ platform, credentials: { api_key: 'sk', account_mode: 'payg', api_protocol: protocol, base_url: relay } }))
    await click(text('admin.accounts.cnProviders.apiProtocol.adaptive'))
    await submit()
    const credentials = mocks.update.mock.calls[0][1].credentials
    expect(credentials.api_protocol).toBe('adaptive')
    expect(credentials.base_url).toBe(base)
    expect(credentials.api_base_urls[protocol]).toBe(relay)
  })

  it.each([
    [{ base_url: 'https://generativelanguage.googleapis.com' }, false],
    [{ base_url: 'https://upstream.example.com', explicit_cache_upstream: true, explicit_cache_upstream_max_ttl_seconds: 1800 }, true],
  ] as const)('renders Gemini explicit-cache controls only for custom upstreams', async (credentials, visible) => {
    modal(account({ platform: 'gemini', credentials: { api_key: 'sk', ...credentials } }))
    expect(Boolean(queryTestId('explicit-cache-upstream-section'))).toBe(visible)
  })

  it('saves Gemini explicit-cache TTL and removes both fields when disabled', async () => {
    modal(account({ platform: 'gemini', credentials: { api_key: 'sk', base_url: 'https://upstream.example.com', explicit_cache_upstream: true, explicit_cache_upstream_max_ttl_seconds: 1800 } }))
    change(testId('explicit-cache-upstream-max-ttl'), '3600')
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials).toMatchObject({ explicit_cache_upstream: true, explicit_cache_upstream_max_ttl_seconds: 3600 })
    await click(testId('explicit-cache-upstream-toggle'))
    await submit()
    expect(mocks.update.mock.calls[1][1].credentials).not.toHaveProperty('explicit_cache_upstream')
    expect(mocks.update.mock.calls[1][1].credentials).not.toHaveProperty('explicit_cache_upstream_max_ttl_seconds')
  })

  it.each([
    ['gemini', 'service_account', false], ['openai', 'oauth', true], ['openai', 'setup-token', true], ['openai', 'apikey', true],
    ['anthropic', 'oauth', true], ['anthropic', 'setup-token', true], ['anthropic', 'apikey', false], ['gemini', 'oauth', false],
  ] as const)('TLS visibility for %s %s is %s', (platform, type, visible) => {
    modal(account({ platform, type, credentials: { access_token: 'token' } }))
    expect(Boolean(queryTestId('edit-tls-fingerprint'))).toBe(visible)
  })

  it('reflects an explicit TLS opt-out', () => {
    modal(account({ type: 'oauth', credentials: { access_token: 'token' }, extra: { enable_tls_fingerprint: false } }))
    expect(testId('edit-tls-fingerprint-toggle')).toHaveAttribute('aria-checked', 'false')
  })
})

describe('EditAccountModal credential preservation and validation', () => {
  it('ignores duplicate submits while the credential-owner preflight is pending', async () => {
    const value = account()
    const pending = deferred<typeof value>()
    mocks.get.mockReturnValueOnce(pending.promise)
    modal(value)
    const form = document.getElementById('edit-account-form')!
    fireEvent.submit(form)
    fireEvent.submit(form)
    expect(mocks.get).toHaveBeenCalledTimes(1)
    await act(async () => { pending.resolve(value) })
    await vi.waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1))
  })

  it('ignores duplicate submits while the account update is pending', async () => {
    const value = account()
    const pending = deferred<typeof value>()
    mocks.update.mockReturnValueOnce(pending.promise)
    modal(value)
    const form = document.getElementById('edit-account-form')!
    fireEvent.submit(form)
    await vi.waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1))
    fireEvent.submit(form)
    expect(mocks.update).toHaveBeenCalledTimes(1)
    await act(async () => { pending.resolve(value) })
    expect(mocks.update).toHaveBeenCalledTimes(1)
  })

  it.each([
    [[{ name: 'Bad Header', value: 'x' }], 'admin.accounts.headerOverride.invalidName'],
    [[{ name: 'X-Test', value: 'one' }, { name: 'x-test', value: 'two' }], 'admin.accounts.headerOverride.duplicateName'],
  ] as const)('rejects invalid or duplicate header overrides before writing: %j', async (rows, errorKey) => {
    modal(account())
    const state = controller()
    await act(async () => {
      state.update({ headerOverrideEnabled: true })
      state.update({ headerOverrideRows: rows.map(row => ({ ...row })) })
    })
    await submit()
    expect(mocks.error).toHaveBeenCalledWith(errorKey)
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it.each(['redacted', 'legacy', 'missing'] as const)('handles %s API-key existence', async state => {
    const credentials: any = { base_url: 'https://api.openai.com' }
    if (state === 'legacy') credentials.api_key = 'sk-test'
    const value = account({ credentials, credentials_status: state === 'redacted' ? { has_api_key: true } : undefined })
    modal(value)
    await submit()
    if (state === 'missing') {
      expect(mocks.update).not.toHaveBeenCalled()
      expect(mocks.error).toHaveBeenCalledWith('admin.accounts.apiKeyIsRequired')
    } else {
      expect(mocks.update).toHaveBeenCalledTimes(1)
      if (state === 'redacted') expect(mocks.update.mock.calls[0][1].credentials).not.toHaveProperty('api_key')
      else expect(mocks.update.mock.calls[0][1].credentials.api_key).toBe('sk-test')
    }
  })

  it.each(['redacted', 'legacy', 'missing'] as const)('handles %s Vertex SA existence', async state => {
    const credentials: any = { project_id: 'demo', client_email: 'sa@example.com', location: 'us-central1' }
    if (state === 'legacy') credentials.service_account_json = '{"type":"service_account"}'
    modal(account({ platform: 'gemini', type: 'service_account', credentials, credentials_status: state === 'redacted' ? { has_service_account_json: true } : undefined, extra: { quota_limit: 200, quota_daily_limit: 20, quota_used: 35.5 } }))
    expect(testId('quota-limit-card')).toBeInTheDocument()
    await submit()
    if (state === 'missing') expect(mocks.update).not.toHaveBeenCalled()
    else {
      expect(mocks.update).toHaveBeenCalledTimes(1)
      expect(mocks.update.mock.calls[0][1].extra).toMatchObject({ quota_limit: 200, quota_daily_limit: 20 })
      expect(mocks.update.mock.calls[0][1].extra.quota_weekly_limit).toBeUndefined()
    }
  })

  it('keeps a redacted Vertex API key and removes cleared project', async () => {
    modal(account({ platform: 'gemini', type: 'service_account', credentials: { auth_mode: 'apikey', project_id: 'demo', location: 'us-central1' }, credentials_status: { has_api_key: true } }))
    change(testId('edit-vertex-api-key-project-id-input'), '')
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials).toMatchObject({ auth_mode: 'apikey', location: 'us-central1', tier_id: 'vertex' })
    expect(mocks.update.mock.calls[0][1].credentials).not.toHaveProperty('api_key')
    expect(mocks.update.mock.calls[0][1].credentials).not.toHaveProperty('project_id')
  })

  it('rotates and trims a Vertex API key', async () => {
    modal(account({ platform: 'gemini', type: 'service_account', credentials: { auth_mode: 'apikey', location: 'global' }, credentials_status: { has_api_key: true } }))
    change(testId('edit-vertex-api-key-input'), ' rotated-key ')
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.api_key).toBe('rotated-key')
  })

  it('blocks Vertex API key save without an existing or replacement key', async () => {
    modal(account({ platform: 'gemini', type: 'service_account', credentials: { auth_mode: 'apikey', location: 'global' } }))
    await submit()
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.error).toHaveBeenCalledWith('admin.accounts.vertexApiKeyRequired')
  })

  it.each(['configured-project', ''])('saves Antigravity project fallback %s', async project => {
    modal(account({ platform: 'antigravity', type: 'oauth', credentials: { antigravity_project_id: 'configured-project', model_mapping: { flash: 'flash' } } }))
    change(testId('antigravity-project-id-input'), project)
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.antigravity_project_id).toBe(project || undefined)
  })

  it('submits a rotated API key and does not mutate props on failure', async () => {
    const value = account()
    mocks.update.mockRejectedValueOnce(new Error('update failed'))
    modal(value)
    change(document.querySelector('input[type="password"]')!, ' replacement ')
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.api_key).toBe('replacement')
    expect(value.credentials.api_key).toBe('sk-test')
    expect(mocks.success).not.toHaveBeenCalled()
  })
})

describe('EditAccountModal OpenAI invariants', () => {
  it.each([
    [{ openai_passthrough: false, openai_oauth_passthrough: true }, false],
    [{ openai_passthrough: true, openai_oauth_passthrough: false }, true],
    [{ openai_oauth_passthrough: true }, true],
    [{ openai_passthrough: 'invalid', openai_oauth_passthrough: true }, true],
    [{ openai_passthrough: false }, false],
    [{ openai_oauth_passthrough: 'true' }, false],
    [{}, false],
  ] as const)('applies passthrough precedence for %j', async (extra, enabled) => {
    modal(account({ extra }))
    await submit()
    const saved = mocks.update.mock.calls[0][1].extra
    expect(saved.openai_passthrough === true).toBe(enabled)
    expect(saved).not.toHaveProperty('openai_oauth_passthrough')
  })

  it('uses backend passthrough precedence and clears legacy fields for oauth', async () => {
    for (const [extra, enabled] of [
      [{ openai_passthrough: false, openai_oauth_passthrough: true }, false],
      [{ openai_passthrough: true, openai_oauth_passthrough: false }, true],
      [{ openai_oauth_passthrough: true }, true],
      [{ openai_passthrough: 'invalid', openai_oauth_passthrough: true }, true],
      [{ openai_passthrough: false }, false],
      [{ openai_oauth_passthrough: 'true' }, false],
      [{}, false],
    ] as const) {
      mocks.update.mockClear()
      const view = modal(account({ type: 'oauth', credentials: { access_token: 'token' }, extra: { ...extra } }))
      await submit()
      const saved = mocks.update.mock.calls[0][1].extra
      expect(saved.openai_passthrough === true).toBe(enabled)
      expect(saved).not.toHaveProperty('openai_oauth_passthrough')
      view.unmount()
    }
  })

  it.each(['apikey', 'oauth'] as const)('opts passthrough %s into filtering without changing groups', async type => {
    modal(account({ type, group_ids: [17], extra: { openai_passthrough: true } }))
    expect(queryTestId('model-whitelist-selector')).toBeNull()
    await click(testId('edit-openai-passthrough-model-filter'))
    await click(testId('model-whitelist-selector').querySelector<HTMLButtonElement>('[data-testid="rewrite-to-snapshot"]')!)
    await submit()
    expect(mocks.update.mock.calls[0][1].extra).toMatchObject({ openai_passthrough: true, openai_passthrough_model_filter: true })
    expect(mocks.update.mock.calls[0][1].credentials.model_mapping).toEqual({ 'gpt-5.2-2025-12-11': 'gpt-5.2-2025-12-11' })
    expect(mocks.update.mock.calls[0][1].group_ids).toEqual([17])
  })

  it('removes a saved model filter when passthrough is disabled but preserves mapping', async () => {
    const mapping = { 'gpt-5.2': 'gpt-5.2' }
    modal(account({ credentials: { api_key: 'sk', model_mapping: mapping }, extra: { openai_passthrough: true, openai_passthrough_model_filter: true } }))
    expect(testId('edit-openai-passthrough-model-filter')).toBeChecked()
    await click(testId('edit-openai-passthrough-toggle'))
    await submit()
    expect(mocks.update.mock.calls[0][1].extra).not.toHaveProperty('openai_passthrough_model_filter')
    expect(mocks.update.mock.calls[0][1].credentials.model_mapping).toEqual(mapping)
  })

  it('preserves mappings while editing the whitelist', async () => {
    modal(account({ credentials: { api_key: 'sk', model_mapping: { 'gpt-5.2': 'gpt-5.2', 'gpt-latest': 'gpt-5.2' } } }))
    await click(testId('model-whitelist-selector').querySelector<HTMLButtonElement>('[data-testid="rewrite-to-snapshot"]')!)
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.model_mapping).toEqual({ 'gpt-5.2-2025-12-11': 'gpt-5.2-2025-12-11', 'gpt-latest': 'gpt-5.2' })
  })

  it('submits compact mode and compact-only mapping', async () => {
    modal(account({ credentials: { api_key: 'sk', compact_model_mapping: { 'gpt-5.4': 'gpt-5.4-openai-compact' } }, extra: { openai_compact_mode: 'force_on' } }))
    await submit()
    expect(mocks.update.mock.calls[0][1].extra.openai_compact_mode).toBe('force_on')
    expect(mocks.update.mock.calls[0][1].credentials.compact_model_mapping).toEqual({ 'gpt-5.4': 'gpt-5.4-openai-compact' })
  })

  it.each([true, false, 'false', undefined])('normalizes long-context billing %s to a boolean', async value => {
    modal(account({ extra: { openai_long_context_billing_enabled: value } }))
    expect(testId('openai-long-context-billing-toggle')).toHaveAttribute('aria-checked', String(value === true))
    await submit()
    expect(mocks.update.mock.calls[0][1].extra.openai_long_context_billing_enabled).toBe(value === true)
  })

  it.each([true, false])('toggles namespace flatten from %s', async initial => {
    modal(account({ type: 'oauth', extra: { openai_responses_flatten_namespaces: initial } }))
    await click(testId('edit-openai-flatten-namespaces-toggle'))
    await submit()
    expect(mocks.update.mock.calls[0][1].extra.openai_responses_flatten_namespaces).toBe(initial ? undefined : true)
  })

  it('hides namespace flatten for API-key accounts', () => {
    modal(account())
    expect(queryTestId('edit-openai-flatten-namespaces-toggle')).toBeNull()
  })

  it.each([{}, { codex_fingerprint_mode: 'invalid' }])('normalizes missing/invalid fingerprint to device', async extra => {
    modal(account({ type: 'oauth', extra }))
    expect(testId('edit-codex-fingerprint-mode-select')).toHaveValue('device')
    await submit()
    expect(mocks.update.mock.calls[0][1].extra.codex_fingerprint_mode).toBe('device')
  })

  it.each(['off', 'session'])('persists explicit fingerprint %s', async mode => {
    modal(account({ type: 'oauth' }))
    change(testId('edit-codex-fingerprint-mode-select'), mode)
    await submit()
    expect(mocks.update.mock.calls[0][1].extra.codex_fingerprint_mode).toBe(mode)
  })

  it.each([undefined, 'X-Oneapi-Request-Id'])('writes upstream request id only when configured: %s', async value => {
    modal(account({ extra: value ? { upstream_request_id_header: value } : {} }))
    const input = queryTestId('upstream-request-id-header') as HTMLInputElement | null
    if (input) change(input, ' X-Oneapi-Request-Id ')
    await submit()
    expect(mocks.update.mock.calls[0][1].extra.upstream_request_id_header).toBe('X-Oneapi-Request-Id')
  })

  it('removes upstream request id when cleared', async () => {
    modal(account({ extra: { upstream_request_id_header: 'X-Request-ID' } }))
    change(testId('upstream-request-id-header'), '')
    await submit()
    expect(mocks.update.mock.calls[0][1].extra).not.toHaveProperty('upstream_request_id_header')
  })

  it.each([false, true])('toggles images_url_to_b64_json from %s', async initial => {
    modal(account({ extra: { images_url_to_b64_json: initial } }))
    await click(testId('openai-images-url-to-b64-json-toggle'))
    await submit()
    expect(mocks.update.mock.calls[0][1].extra.images_url_to_b64_json).toBe(initial ? undefined : true)
  })

  it('re-enables image routing without resetting saved size tiers', async () => {
    modal(account({ extra: { openai_image_generation_enabled: false, openai_image_size_tiers: ['4K'] } }))
    expect(testId('openai-image-generation-toggle')).toHaveAttribute('aria-checked', 'false')
    await click(testId('openai-image-generation-toggle'))
    expect(testId('openai-image-size-tier-4K')).toBeChecked()
    await submit()
    expect(mocks.update.mock.calls[0][1].extra).not.toHaveProperty('openai_image_generation_enabled')
    expect(mocks.update.mock.calls[0][1].extra.openai_image_size_tiers).toEqual(['4K'])
  })

  it('saves restricted image tiers', async () => {
    modal(account())
    await click(testId('openai-image-size-tier-1K'))
    await click(testId('openai-image-size-tier-2K'))
    await submit()
    expect(mocks.update.mock.calls[0][1].extra.openai_image_size_tiers).toEqual(['4K'])
  })

  it('removes image size tiers when every tier is selected again', async () => {
    modal(account({ extra: { openai_image_size_tiers: ['1K', '2K'] } }))
    await click(testId('openai-image-size-tier-4K'))
    await submit()
    expect(mocks.update.mock.calls[0][1].extra).not.toHaveProperty('openai_image_size_tiers')
  })

  it.each(['force_chat_completions', 'force_responses', 'auto'] as const)('submits Responses override %s', async mode => {
    modal(account({ extra: { openai_responses_mode: mode, openai_responses_supported: false } }))
    change(testId('openai-responses-mode-select'), mode)
    await submit()
    expect(mocks.update.mock.calls[0][1].extra.openai_responses_mode).toBe(mode === 'auto' ? undefined : mode)
    expect(mocks.update.mock.calls[0][1].extra.openai_responses_supported).toBe(false)
  })

  it('disables Responses protocol for embeddings-only accounts', async () => {
    modal(account({ credentials: { api_key: 'sk', openai_capabilities: ['embeddings'] }, extra: { openai_responses_mode: 'force_responses', openai_responses_supported: true } }))
    expect(testId('openai-responses-mode-select')).toBeDisabled()
    expect(testId('openai-responses-mode-not-applicable')).toBeInTheDocument()
    await submit()
    expect(mocks.update.mock.calls[0][1].extra).not.toHaveProperty('openai_responses_mode')
  })

  it('preserves Seedance on an untouched save', async () => {
    modal(account({ credentials: { api_key: 'sk', openai_capabilities: ['chat_completions', 'seedance'] } }))
    expect(testId('openai-endpoint-capability-seedance')).toBeChecked()
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.openai_capabilities).toEqual(['chat_completions', 'seedance'])
  })

  it('prevents removing the final endpoint capability', async () => {
    modal(account())
    await click(testId('openai-endpoint-capability-embeddings'))
    await click(testId('openai-endpoint-capability-chat_completions'))
    expect(testId('openai-endpoint-capability-chat_completions')).toBeChecked()
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.openai_capabilities).toEqual(['chat_completions'])
  })

  it.each([
    ['enabled', { codex_image_generation_bridge: false, codex_image_generation_bridge_enabled: true }, true, undefined],
    ['disabled', {}, false, undefined],
    ['block', { codex_image_generation_bridge: true }, undefined, 'strip'],
    ['inherit', { codex_image_generation_explicit_tool_policy: 'strip' }, undefined, undefined],
  ] as const)('persists Codex image tool %s without stale keys', async (mode, extra, bridge, policy) => {
    modal(account({ extra }))
    await click(testId(`codex-image-tool-${mode}`))
    await submit()
    const saved = mocks.update.mock.calls[0][1].extra
    expect(saved.codex_image_generation_bridge).toBe(bridge)
    expect(saved.codex_image_generation_explicit_tool_policy).toBe(policy)
    expect(saved).not.toHaveProperty('codex_image_generation_bridge_enabled')
  })

  it('saves setup-token OAuth WebSocket mode', async () => {
    modal(account({ type: 'setup-token' }))
    change(testId('edit-openai-ws-mode-select'), 'http_bridge')
    await submit()
    expect(mocks.update.mock.calls[0][1].extra).toMatchObject({ openai_oauth_responses_websockets_v2_mode: 'http_bridge', openai_oauth_responses_websockets_v2_enabled: true })
  })

  it('only submits model credentials for a Spark shadow account', async () => {
    const credentials = { model_mapping: { spark: 'spark' }, compact_model_mapping: { spark: 'spark-compact' } }
    modal(account({ type: 'oauth', parent_account_id: 7, oauth_credential_owner: 'c'.repeat(64), credentials, extra: { openai_long_context_billing_enabled: true } }))
    expect(queryTestId('openai-long-context-billing-toggle')).toBeNull()
    expect(queryTestId('edit-codex-fingerprint-mode-select')).toBeNull()
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials).toEqual(credentials)
    expect(mocks.update.mock.calls[0][1].extra).not.toHaveProperty('openai_long_context_billing_enabled')
    expect(mocks.update.mock.calls[0][1].extra).not.toHaveProperty('codex_fingerprint_mode')
  })

  it.each([true, false])('toggles service-tier downgrade exemption from %s', async initial => {
    modal(account({ credentials: { api_key: 'sk', base_url: 'https://relay.example/v1' }, extra: { openai_ignore_default_service_tier_downgrade: initial } }))
    await vi.waitFor(() => expect(document.querySelector('input[placeholder="https://api.openai.com"]')).toHaveValue('https://relay.example/v1'))
    await new Promise(resolve => setTimeout(resolve, 0))
    await click(testId('openai-ignore-default-service-tier-downgrade-toggle'))
    expect(testId('openai-ignore-default-service-tier-downgrade-toggle')).toHaveAttribute('aria-checked', String(!initial))
    await submit()
    expect(mocks.update.mock.calls[0][1].extra.openai_ignore_default_service_tier_downgrade).toBe(initial ? undefined : true)
  })

  it('clears service-tier exemption when returning to the official URL and resyncs on account switch', async () => {
    const enabled = account({ id: 101, credentials: { api_key: 'sk', base_url: 'https://relay.example/v1' }, extra: { openai_ignore_default_service_tier_downgrade: true } })
    const view = modal(enabled)
    await vi.waitFor(() => expect(document.querySelector('input[placeholder="https://api.openai.com"]')).toHaveValue('https://relay.example/v1'))
    const baseInput = document.querySelector('input[placeholder="https://api.openai.com"]')!
    change(baseInput, 'https://api.openai.com/v1')
    expect(baseInput).toHaveValue('https://api.openai.com/v1')
    expect(testId('openai-ignore-default-service-tier-downgrade-toggle')).toBeDisabled()
    expect(testId('openai-ignore-default-service-tier-downgrade-toggle')).toHaveAttribute('aria-checked', 'false')
    await submit()
    expect(mocks.update.mock.calls[0][1].extra).not.toHaveProperty('openai_ignore_default_service_tier_downgrade')
    await rerenderModal(view, account({ id: 102, credentials: { api_key: 'sk', base_url: 'https://api.openai.com' } }))
    expect(testId('openai-ignore-default-service-tier-downgrade-toggle')).toHaveAttribute('aria-checked', 'false')
  })

  it('hides the service-tier exemption on OAuth', () => {
    modal(account({ type: 'oauth' }))
    expect(queryTestId('openai-ignore-default-service-tier-downgrade-toggle')).toBeNull()
  })
})

describe('EditAccountModal auto-reset credit boundaries', () => {
  const oauth = (extra: any = {}) => account({ type: 'oauth', credentials: { access_token: 'token' }, extra })

  it.each([account(), account({ type: 'setup-token' }), account({ type: 'oauth', parent_account_id: 1 })])('hides auto-reset outside OAuth parent accounts', value => {
    modal(value)
    expect(queryTestId('auto-reset-credit-settings')).toBeNull()
  })

  it('defaults to 100/100 and both conditions selected', () => {
    modal(oauth())
    expect(testId('auto-reset-credit-5h-threshold')).toHaveValue(100)
    expect(testId('auto-reset-credit-7d-threshold')).toHaveValue(100)
    expect(testId('auto-reset-credit-5h-condition')).toBeChecked()
    expect(testId('auto-reset-credit-7d-condition')).toBeChecked()
    expect(testId('auto-reset-credit-5h-threshold')).toBeDisabled()
  })

  it('saves independent thresholds and strips runtime state', async () => {
    modal(oauth({ codex_auto_reset_credit_state: { status: 'success' } }))
    await click(testId('auto-reset-credit-enabled'))
    change(testId('auto-reset-credit-5h-threshold'), '75.5')
    change(testId('auto-reset-credit-7d-threshold'), '92')
    await submit()
    expect(mocks.update.mock.calls[0][1].extra).toMatchObject({ auto_reset_credit_enabled: true, auto_reset_credit_5h_disabled: false, auto_reset_credit_7d_disabled: false, auto_reset_credit_5h_threshold: 0.755, auto_reset_credit_7d_threshold: 0.92 })
    expect(mocks.update.mock.calls[0][1].extra).not.toHaveProperty('codex_auto_reset_credit_state')
  })

  it.each(['none', 'invalid'])('rejects %s conditions/thresholds without a write', async state => {
    modal(oauth())
    await click(testId('auto-reset-credit-enabled'))
    if (state === 'none') { await click(testId('auto-reset-credit-5h-condition')); await click(testId('auto-reset-credit-7d-condition')) }
    else change(testId('auto-reset-credit-5h-threshold'), '0')
    await submit()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it.each([true, false])('ignores disabled invalid threshold when history exists: %s', async history => {
    modal(oauth(history ? { auto_reset_credit_5h_threshold: 0.85, auto_reset_credit_7d_threshold: 0.95 } : {}))
    await click(testId('auto-reset-credit-enabled'))
    change(testId('auto-reset-credit-5h-threshold'), '0')
    await click(testId('auto-reset-credit-5h-condition'))
    await submit()
    const extra = mocks.update.mock.calls[0][1].extra
    expect(extra.auto_reset_credit_5h_disabled).toBe(true)
    expect(extra.auto_reset_credit_5h_threshold).toBe(history ? 0.85 : undefined)
  })

  it('allows all conditions off when the master switch is off and resyncs on account switch', async () => {
    const view = modal(oauth())
    await click(testId('auto-reset-credit-enabled'))
    await click(testId('auto-reset-credit-5h-condition'))
    await click(testId('auto-reset-credit-7d-condition'))
    await click(testId('auto-reset-credit-enabled'))
    await submit()
    expect(mocks.update.mock.calls[0][1].extra).toMatchObject({ auto_reset_credit_enabled: false, auto_reset_credit_5h_disabled: true, auto_reset_credit_7d_disabled: true })
    await rerenderModal(view, account({ type: 'oauth', id: 88 }))
    await vi.waitFor(() => {
      expect(testId('auto-reset-credit-5h-condition')).toBeChecked()
      expect(testId('auto-reset-credit-7d-condition')).toBeChecked()
    })
  })

  it.each([account(), account({ type: 'oauth', parent_account_id: 1, oauth_credential_owner: 'c'.repeat(64) })])('strips dirty auto-reset fields outside eligible accounts', async value => {
    modal({ ...value, extra: { auto_reset_credit_enabled: true, auto_reset_credit_5h_disabled: true, auto_reset_credit_7d_disabled: true, auto_reset_credit_5h_threshold: 0.8, auto_reset_credit_7d_threshold: 0.9, codex_auto_reset_credit_state: {} } })
    await submit()
    const extra = mocks.update.mock.calls[0][1].extra
    for (const key of ['auto_reset_credit_enabled', 'auto_reset_credit_5h_disabled', 'auto_reset_credit_7d_disabled', 'auto_reset_credit_5h_threshold', 'auto_reset_credit_7d_threshold', 'codex_auto_reset_credit_state']) expect(extra).not.toHaveProperty(key)
  })
})

describe('EditAccountModal remaining provider boundaries', () => {
  it.each([['payment.oneMonth', '2028-03-29T12:34'], ['payment.oneYear', '2029-02-28T12:34']])('sets %s from now rather than the saved expiry', async (label, expected) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2028-02-29T12:34:00'))
    modal(account({ expires_at: new Date('2030-06-15T09:00:00').getTime() / 1000 }))
    await click(text(label))
    expect(testId('expiry')).toHaveValue(expected)
    expect(mocks.update).not.toHaveBeenCalled()
    await submit()
    expect(mocks.update.mock.calls[0][1].expires_at).toBe(new Date(expected).getTime() / 1000)
    vi.useRealTimers()
  })

  it('clears a selected expiry preset before saving', async () => {
    modal(account())
    await click(text('payment.oneYear'))
    expect(testId('expiry')).not.toHaveValue('')
    change(testId('expiry'), '')
    await submit()
    expect(mocks.update.mock.calls[0][1].expires_at).toBe(0)
  })

  it('removes an assigned inactive group and supports undoing before save', async () => {
    const active = { id: 1, name: 'Active group', platform: 'openai', status: 'active' }
    const inactive = { id: 2, name: 'Paused group', platform: 'openai', status: 'inactive' }
    const value = account({ group_ids: [1, 2], groups: [{ ...active, name: 'Outdated' }, inactive, inactive, { ...inactive, id: 3, name: 'Unassigned' }] as any })
    modal(value, [active, inactive] as any)
    const selector = document.querySelector<HTMLElement>('[data-tour="account-form-groups"]')!
    expect(selector).toHaveTextContent('Active group')
    expect(selector).not.toHaveTextContent('Outdated')
    expect(selector).not.toHaveTextContent('Unassigned')
    const paused = selector.querySelector<HTMLInputElement>('input[value="2"]')!
    await toggleCheckbox(paused)
    expect(paused).not.toBeChecked()
    await toggleCheckbox(paused)
    expect(paused).toBeChecked()
    await toggleCheckbox(paused)
    await submit()
    expect(mocks.update.mock.calls[0][1].group_ids).toEqual([1])
    expect(value.group_ids).toEqual([1, 2])
  })

  it('preserves generic provider endpoints and rules', async () => {
    setPlatformCatalog({ platforms: [...BUILTIN_PLATFORM_CATALOG.platforms, { id: 'acme_router', display_name: 'Acme', gateway: 'openai', cn_provider: false, multi_protocol: { default_mode: 'standard', routing: 'by_model', modes: [{ mode: 'standard', base_urls: { chat_completions: 'https://api.acme.example/v1', anthropic: 'https://api.acme.example' }, protocol_rules: [{ pattern: 'claude-*', protocol: 'anthropic' }] }] } }], composite_precedence: [...BUILTIN_PLATFORM_CATALOG.composite_precedence, 'acme_router'] })
    try {
      const endpoints = { chat_completions: 'https://relay.example/v1', anthropic: 'https://relay.example' }
      modal(account({ platform: 'acme_router', credentials: { api_key: 'sk', account_mode: 'standard', api_protocol: 'adaptive', base_url: endpoints.chat_completions, api_base_urls: endpoints, protocol_rules: [{ pattern: 'custom-*', protocol: 'anthropic' }] } }))
      await submit()
      expect(mocks.update.mock.calls[0][1].credentials).toMatchObject({ account_mode: 'standard', api_protocol: 'adaptive', api_base_urls: endpoints, protocol_rules: [{ pattern: 'custom-*', protocol: 'anthropic' }] })
      expect(mocks.update.mock.calls[0][1].credentials.api_base_urls).not.toHaveProperty('responses')
    } finally { resetPlatformCatalog() }
  })

  it('offers generic provider modes and keeps custom endpoints when switching', async () => {
    setPlatformCatalog({ platforms: [...BUILTIN_PLATFORM_CATALOG.platforms, { id: 'acme_router', display_name: 'Acme', gateway: 'openai', cn_provider: false, multi_protocol: { default_mode: 'standard', routing: 'by_model', modes: [{ mode: 'standard', base_urls: { chat_completions: 'https://api.acme.example/v1' } }, { mode: 'team', base_urls: { chat_completions: 'https://team.acme.example/v1', anthropic: 'https://team.acme.example' } }] } }], composite_precedence: [...BUILTIN_PLATFORM_CATALOG.composite_precedence, 'acme_router'] })
    try {
      const endpoints = { chat_completions: 'https://relay.example/v1', anthropic: 'https://relay.example' }
      modal(account({ platform: 'acme_router', credentials: { api_key: 'sk', account_mode: 'standard', api_protocol: 'adaptive', base_url: endpoints.chat_completions, api_base_urls: endpoints, protocol_rules: [{ pattern: 'custom-*', protocol: 'anthropic' }] } }))
      const buttons = testId('edit-generic-account-mode').querySelectorAll('button')
      expect(Array.from(buttons).map(b => b.textContent)).toEqual(['standard', 'team'])
      await vi.waitFor(() => expect(buttons[0].className).toContain('border-primary-500'))
      await click(buttons[1])
      await submit()
      expect(mocks.update.mock.calls[0][1].credentials).toMatchObject({ account_mode: 'team', api_base_urls: endpoints, protocol_rules: [{ pattern: 'custom-*', protocol: 'anthropic' }] })
    } finally { resetPlatformCatalog() }
  })

  it('defaults legacy temp-unschedulable rules to backend scopes and preserves them', async () => {
    modal(account({ credentials: { api_key: 'sk', temp_unschedulable_enabled: true, temp_unschedulable_rules: [{ error_code: 401, keywords: ['unauthorized'], duration_minutes: 10 }, { error_code: 503, keywords: ['unavailable'], duration_minutes: 30 }] } }))
    const radios = Array.from(document.querySelectorAll<HTMLElement>('[data-testid^="temp-unsched-scope-"]'))
    expect(radios.filter(r => r.getAttribute('aria-checked') === 'true').map(r => r.dataset.testid)).toEqual(expect.arrayContaining(['temp-unsched-scope-account', 'temp-unsched-scope-model']))
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.temp_unschedulable_rules.map((r: any) => r.scope)).toEqual(['account', 'model'])
  })

  it('respects explicit temp-unschedulable scopes and saves the selected card', async () => {
    modal(account({ credentials: { api_key: 'sk', temp_unschedulable_enabled: true, temp_unschedulable_rules: [{ error_code: 401, keywords: ['unauthorized'], duration_minutes: 10, scope: 'model' }, { error_code: 503, keywords: ['unavailable'], duration_minutes: 30, scope: ' Account ' }] } }))
    const radios = document.querySelectorAll<HTMLElement>('[data-testid^="temp-unsched-scope-"]')
    await vi.waitFor(() => {
      expect(radios[0]).toHaveAttribute('aria-checked', 'true')
      expect(radios[1]).toHaveAttribute('aria-checked', 'false')
      expect(radios[3]).toHaveAttribute('aria-checked', 'true')
    })
    await click(radios[2])
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.temp_unschedulable_rules.map((r: any) => r.scope)).toEqual(['model', 'model'])
  })

  it('defaults a newly added temp-unschedulable rule to model scope', async () => {
    modal(account({ credentials: { api_key: 'sk', temp_unschedulable_enabled: true, temp_unschedulable_rules: [] } }))
    await click(text('admin.accounts.tempUnschedulable.addRule'))
    expect(testId('temp-unsched-scope-model')).toHaveAttribute('aria-checked', 'true')
  })

  it('saves OpenAI quota auto-pause thresholds as fractions', async () => {
    modal(account({ extra: { auto_pause_5h_threshold: 0.9, auto_pause_7d_threshold: 0.8 } }))
    change(testId('auto-pause-5h-threshold'), '95')
    change(testId('auto-pause-7d-threshold'), '96')
    await submit()
    expect(mocks.update.mock.calls[0][1].extra).toMatchObject({ auto_pause_5h_threshold: 0.95, auto_pause_7d_threshold: 0.96 })
  })

  it('persists the per-account auto-pause disable flag', async () => {
    modal(account())
    await click(testId('auto-pause-5h-disabled'))
    await submit()
    expect(mocks.update.mock.calls[0][1].extra.auto_pause_5h_disabled).toBe(true)
    expect(mocks.update.mock.calls[0][1].extra.auto_pause_7d_disabled).toBeUndefined()
  })

  it('saves only the selected 7d auto-reset condition', async () => {
    modal(account({ type: 'oauth', extra: {} }))
    await click(testId('auto-reset-credit-enabled'))
    await click(testId('auto-reset-credit-5h-condition'))
    expect(testId('auto-reset-credit-5h-threshold')).toBeDisabled()
    await submit()
    expect(mocks.update.mock.calls[0][1].extra).toMatchObject({ auto_reset_credit_enabled: true, auto_reset_credit_5h_disabled: true, auto_reset_credit_7d_disabled: false, auto_reset_credit_7d_threshold: 1 })
  })
})

// These cases lock provider persistence, forbidden writes, and lifecycle
// boundaries independently of child control styling.
describe('EditAccountModal second wave: credentials and provider settings', () => {
  async function toggleLabel(key: string) {
    const label = text(key)
    const container = label.closest('div.flex.items-center.justify-between') ?? label.parentElement!.parentElement!
    const toggle = container.querySelector<HTMLElement>('[role="switch"]')
    expect(toggle, `switch for ${key}`).not.toBeNull()
    await click(toggle!)
  }
  async function chooseOption(label: string, value: string) {
    await vi.waitFor(() => {
      const select = Array.from(document.querySelectorAll('select')).find(item => Array.from(item.options).some(option => option.textContent === label))
      expect(select, `select containing ${label}`).toBeDefined()
      if (select) change(select, value)
    })
  }

  it.each([
    [{ anthropic_passthrough: true, anthropic_apikey_auth_scheme: 'authorization_bearer', web_search_emulation: true }, { anthropic_passthrough: true, anthropic_apikey_auth_scheme: 'authorization_bearer', web_search_emulation: 'enabled' }],
    [{ anthropic_passthrough: false, anthropic_apikey_auth_scheme: 'invalid', web_search_emulation: 'invalid' }, {}],
  ] as const)('normalizes stored Anthropic settings and removes stale extras: %j', async (extra, expected) => {
    modal(account({ platform: 'anthropic', extra: { ...extra, keep: 'value' } }))
    await submit()
    expect(mocks.update.mock.calls[0][1].extra).toEqual({ ...expected, keep: 'value' })
  })

  it('persists Anthropic bearer and web-search settings and clears them on opt-out', async () => {
    modal(account({ platform: 'anthropic' }))
    await chooseOption('admin.accounts.anthropic.apiKeyAuthSchemeBearer', 'authorization_bearer')
    await chooseOption('admin.accounts.anthropic.webSearchDisabled', 'disabled')
    await toggleLabel('admin.accounts.anthropic.apiKeyPassthrough')
    await submit()
    expect(mocks.update.mock.calls[0][1].extra).toMatchObject({ anthropic_passthrough: true, anthropic_apikey_auth_scheme: 'authorization_bearer', web_search_emulation: 'disabled' })
    await chooseOption('admin.accounts.anthropic.apiKeyAuthSchemeXApiKey', 'x_api_key')
    await chooseOption('admin.accounts.anthropic.webSearchDefault', 'default')
    await toggleLabel('admin.accounts.anthropic.apiKeyPassthrough')
    await submit()
    expect(mocks.update.mock.calls[1][1].extra).not.toHaveProperty('anthropic_passthrough')
    expect(mocks.update.mock.calls[1][1].extra).not.toHaveProperty('anthropic_apikey_auth_scheme')
    expect(mocks.update.mock.calls[1][1].extra).not.toHaveProperty('web_search_emulation')
  })

  it('preserves redacted Bedrock SigV4 secrets while updating region and session token', async () => {
    const credentials = { auth_mode: 'sigv4', aws_region: 'us-east-1', aws_access_key_id: 'AKIA-SAVED', aws_force_global: 'true' }
    const value = account({ platform: 'anthropic', type: 'bedrock', credentials, credentials_status: { has_aws_secret_access_key: true } })
    modal(value)
    change(screen.getByPlaceholderText('us-east-1'), 'eu-west-1')
    change(screen.getAllByPlaceholderText('admin.accounts.bedrockSecretKeyLeaveEmpty')[1]!, ' session-token ')
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials).toEqual({ ...credentials, aws_region: 'eu-west-1', aws_session_token: 'session-token' })
    expect(value.credentials).toEqual(credentials)
  })

  it('rotates a redacted Bedrock API key with trimmed input', async () => {
    modal(account({ platform: 'anthropic', type: 'bedrock', credentials: { auth_mode: 'apikey', aws_region: 'us-east-1' }, credentials_status: { has_api_key: true } }))
    change(screen.getByPlaceholderText('admin.accounts.bedrockApiKeyLeaveEmpty'), ' replacement ')
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.api_key).toBe('replacement')
  })

  it('clears Bedrock force-global and pool settings when disabled', async () => {
    modal(account({ platform: 'anthropic', type: 'bedrock', credentials: { auth_mode: 'apikey', aws_region: 'us-east-1', aws_force_global: 'true', pool_mode: true, pool_mode_retry_count: 5, pool_mode_retry_status_codes: [503] } }))
    const forceGlobal = text('admin.accounts.bedrockForceGlobal').closest('label')!.querySelector('input')!
    expect(forceGlobal).toBeChecked()
    await click(forceGlobal)
    await toggleLabel('admin.accounts.poolMode')
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials).not.toHaveProperty('aws_force_global')
    expect(mocks.update.mock.calls[0][1].credentials).not.toHaveProperty('pool_mode')
    expect(mocks.update.mock.calls[0][1].credentials).not.toHaveProperty('pool_mode_retry_count')
    expect(mocks.update.mock.calls[0][1].credentials).not.toHaveProperty('pool_mode_retry_status_codes')
  })

  it.each([
    [{ project_id: '', client_email: 'sa@example.test', location: 'global' }, 'admin.accounts.vertexSaJsonMissingProjectId'],
    [{ project_id: 'p', client_email: '', location: 'global' }, 'admin.accounts.vertexSaJsonMissingClientEmail'],
  ] as const)('rejects incomplete Vertex SA metadata without writing: %j', async (credentials, errorKey) => {
    modal(account({ platform: 'gemini', type: 'service_account', credentials: { ...credentials, service_account_json: '{}' }, credentials_status: { has_service_account_json: true } }))
    await submit()
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.error).toHaveBeenCalledWith(errorKey)
  })

  it('uses the default Vertex location when the stored location is blank', async () => {
    modal(account({ platform: 'gemini', type: 'service_account', credentials: { project_id: 'p', client_email: 'sa@example.test', location: '', service_account_json: '{}' }, credentials_status: { has_service_account_json: true } }))
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.location).toBe('us-central1')
  })

  it('normalizes pool retry counts and status codes and removes them when disabled', async () => {
    modal(account({ credentials: { api_key: 'sk', pool_mode: true, pool_mode_retry_count: 2, pool_mode_retry_status_codes: [503] } }))
    change(document.querySelector('input[max="10"]')!, '99')
    change(screen.getByPlaceholderText('401, 403, 429'), '503,401,401,99,600,1.5,x')
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials).toMatchObject({ pool_mode: true, pool_mode_retry_count: 10, pool_mode_retry_status_codes: [401, 503] })
    await toggleLabel('admin.accounts.poolMode'); await submit()
    expect(mocks.update.mock.calls[1][1].credentials).not.toHaveProperty('pool_mode')
    expect(mocks.update.mock.calls[1][1].credentials).not.toHaveProperty('pool_mode_retry_status_codes')
  })

  it('removes custom error codes when the feature is disabled', async () => {
    modal(account({ credentials: { api_key: 'sk', custom_error_codes_enabled: true, custom_error_codes: [401, 503] } }))
    await toggleLabel('admin.accounts.customErrorCodes'); await submit()
    expect(mocks.update.mock.calls[0][1].credentials).not.toHaveProperty('custom_error_codes_enabled')
    expect(mocks.update.mock.calls[0][1].credentials).not.toHaveProperty('custom_error_codes')
  })

  it('rejects enabled temporary-unschedulable rules with no valid entries', async () => {
    modal(account({ credentials: { api_key: 'sk', temp_unschedulable_enabled: true, temp_unschedulable_rules: [{ error_code: 99, keywords: ['bad'], duration_minutes: 10 }] } }))
    await submit()
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.error).toHaveBeenCalledWith('admin.accounts.tempUnschedulable.rulesInvalid')
  })

  it('saves normalized temporary rules and removes them when disabled', async () => {
    modal(account({ credentials: { api_key: 'sk' } }))
    await toggleLabel('admin.accounts.tempUnschedulable.title')
    await click(screen.getByRole('button', { name: /admin.accounts.tempUnschedulable.presets.rateLimitLabel/ }))
    change(screen.getByPlaceholderText('admin.accounts.tempUnschedulable.keywordsPlaceholder'), ' rate limit, too many requests; ')
    change(screen.getByPlaceholderText('admin.accounts.tempUnschedulable.descriptionPlaceholder'), ' retry ')
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.temp_unschedulable_rules).toEqual([{ error_code: 429, keywords: ['rate limit', 'too many requests'], duration_minutes: 10, description: 'retry', scope: 'model' }])
    await toggleLabel('admin.accounts.tempUnschedulable.title'); await submit()
    expect(mocks.update.mock.calls[1][1].credentials).not.toHaveProperty('temp_unschedulable_enabled')
    expect(mocks.update.mock.calls[1][1].credentials).not.toHaveProperty('temp_unschedulable_rules')
  })

  it.each([
    ['0', 100], ['101', 100], ['84.9', 84], ['', 100],
  ] as const)('normalizes scheduling threshold %s', async (input, expected) => {
    modal(account({ platform: 'kimi', credentials: { api_key: 'sk' } }))
    await click(testId('account-scheduling-threshold-override-enabled'))
    change(testId('account-scheduling-threshold-override-value'), input)
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.account_scheduling_threshold).toBe(expected)
  })

  it('preserves Antigravity legacy whitelist as mappings and toggles scheduling extras', async () => {
    const value = account({ platform: 'antigravity', type: 'oauth', credentials: { access_token: 'token', model_whitelist: ['gemini-pro', ' gemini-flash '] }, extra: { mixed_scheduling: true, allow_overages: true, keep: 1 } })
    modal(value)
    await click(text('admin.accounts.mixedScheduling').closest('label')!.querySelector('input')!)
    await click(text('admin.accounts.allowOverages').closest('label')!.querySelector('input')!)
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.model_mapping).toEqual({ 'gemini-pro': 'gemini-pro', 'gemini-flash': 'gemini-flash' })
    expect(mocks.update.mock.calls[0][1].credentials).not.toHaveProperty('model_whitelist')
    expect(mocks.update.mock.calls[0][1].extra).toEqual({ keep: 1 })
  })

  it('persists general scheduling edits and resets the draft on close/reopen', async () => {
    const value = account({ concurrency: 4, priority: 3, rate_multiplier: 1.5, proxy_id: null, load_factor: null })
    const view = modal(value)
    change(document.querySelector('input[aria-label="proxy"]')!, '9')
    change(document.querySelector('input[value="4"]')!, '11')
    change(document.querySelector('[data-tour="account-form-priority"]')!, '8')
    change(testId('account-rate-multiplier'), '2.25')
    await submit()
    expect(mocks.update.mock.calls[0][1]).toMatchObject({ proxy_id: 9, concurrency: 11, priority: 8, rate_multiplier: 2.25, load_factor: 0 })
    await rerenderModal(view, value, false); await rerenderModal(view, value)
    expect(document.querySelector('input[aria-label="proxy"]')).toHaveValue('')
    expect(document.querySelector('[data-tour="account-form-priority"]')).toHaveValue(3)
    expect(testId('account-rate-multiplier')).toHaveValue(1.5)
    expect(mocks.update).toHaveBeenCalledTimes(1)
  })

  it('rejects a stale credential owner before any update', async () => {
    mocks.get.mockResolvedValueOnce(account({ proxy_id: 99 }))
    modal(account())
    await submit()
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.error).toHaveBeenCalledWith('Account credentials or owner changed. Reopen the account before retrying.')
  })

  it('drops a late update result after switching accounts without success or draft replacement', async () => {
    const pending = deferred<Account>()
    mocks.update.mockReturnValueOnce(pending.promise)
    const view = modal(account())
    await submit()
    await rerenderModal(view, account({ id: 42, name: 'Other' }))
    await act(async () => pending.resolve(account()))
    expect(mocks.success).not.toHaveBeenCalled()
    expect(document.querySelector('[data-tour="edit-account-form-name"]')).toHaveValue('Other')
  })
})

describe('EditAccountModal account rendering and parsing parity', () => {
  const setup = () => controller()
  it.each([
    ['openai', 'apikey'], ['openai', 'oauth'], ['openai', 'setup-token'],
    ['anthropic', 'oauth'], ['anthropic', 'setup-token'], ['gemini', 'oauth'],
    ['gemini', 'service_account'], ['gemini', 'apikey'], ['antigravity', 'oauth'],
    ['grok', 'oauth'], ['grok', 'apikey'], ['bedrock', 'bedrock'], ['bedrock', 'apikey'],
  ])('renders the %s %s editor without writing on open', async (platform, type) => {
    const value = account({ platform, type, credentials: { base_url: 'https://api.openai.com' } })
    modal(value)
    expect(document.querySelector('form#edit-account-form')).not.toBeNull()
    expect(document.querySelector<HTMLInputElement>('form#edit-account-form input[type="text"]')).toHaveValue(value.name)
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.risk).not.toHaveBeenCalled()
  })

  it('switches credential modes locally without submitting or losing the account name', async () => {
    modal(account({ id: 20, platform: 'gemini', type: 'service_account', credentials: { project_id: 'p', client_email: 'e', location: 'global' } }))
    const state = setup()
    await act(async () => { state.update({ editVertexApiKey: 'local-only' })})
    expect(state.stateRef.current.form.name).toBe('Account')
    expect(state.stateRef.current.editVertexApiKey).toBe('local-only')
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('normalizes stored retry statuses and Grok model mappings', () => {
    modal(account()); const state = setup()
    expect(state.parsePoolModeRetryStatusCodes('')).toEqual([])
    expect(state.parsePoolModeRetryStatusCodes('503,401,401,99,600,1.5,x')).toEqual([401, 503])
    expect(state.formatPoolModeRetryStatusCodes(null)).toBe('')
    expect(state.formatPoolModeRetryStatusCodes(['503', 401, 401, 99, 600, 1.5])).toBe('401, 503')
    expect(state.normalizedGrokMapping(null)).toEqual({})
    expect(state.normalizedGrokMapping({ ' a ': ' b ', blank: '', c: 3 })).toEqual({ a: 'b' })
    expect(state.sameGrokMapping({ a: 'b' }, { a: 'b' })).toBe(true)
    expect(state.sameGrokMapping({ a: 'b' }, { a: 'c' })).toBe(false)
    expect(state.sameGrokMapping({ a: 'b' }, {})).toBe(false)
  })

  it('does not sync an in-flight catalogue twice and reports metadata warnings', async () => {
    const value = account({ id: 5, platform: 'grok', type: 'oauth', credentials: { access_token: 'token', model_mapping: { friendly: 'grok-4.7' } } })
    const pending = deferred<{ models: string[]; discovery_source: string; warnings: { code: string }[] }>()
    mocks.sync.mockReturnValueOnce(pending.promise)
    mocks.get.mockResolvedValue({ ...value, grok_model_diagnostics: { models: ['grok-new'] } })
    modal(value); const state = setup()
    const first = state.syncGrokDiagnostics()
    const duplicate = state.syncGrokDiagnostics()
    expect(mocks.sync).toHaveBeenCalledOnce()
    await act(async () => pending.resolve({ models: ['new-id'], discovery_source: 'configured_fallback', warnings: [{ code: 'upstream_model_metadata_partial' }] }))
    await Promise.all([first, duplicate])
    expect(mocks.warning).toHaveBeenCalledWith('admin.accounts.syncUpstreamModelsMetadataPartial')
    expect(state.stateRef.current.grokDiagnostics.models).toEqual(['grok-new'])
    expect(controller().isGrokCatalogSyncing).toBe(false)
    expect(mocks.update).not.toHaveBeenCalled()
  })
})


describe('EditAccountModal helper and provider boundary coverage', () => {
  const setup = () => controller()

  it('reads capability maps, status keys, base URL hints and endpoint toggle guards', async () => {
    const view = modal(account({ platform: 'openai', type: 'apikey', credentials: { api_key: 'sk', openai_capabilities: { chat_completions: true, embeddings: false } } }))
    const state = setup()
    expect(state.stateRef.current.openAIEndpointCapabilities).toEqual(['chat_completions'])
    await act(async () => { state.update({ openAIEndpointCapabilities: ['chat_completions'] }) })
    await act(async () => { controller().toggleOpenAIEndpointCapability('chat_completions', { target: { checked: false } } as never) })
    expect(state.stateRef.current.openAIEndpointCapabilities).toEqual(['chat_completions'])
    await act(async () => {
      state.update({ openAIEndpointCapabilities: ['chat_completions', 'embeddings'] })
      state.update({ openAIResponsesMode: 'force_responses' })
    })
    await act(async () => { controller().toggleOpenAIEndpointCapability('chat_completions', { target: { checked: false } } as never) })
    expect(state.stateRef.current.openAIResponsesMode).toBe('auto')
    await act(async () => { state.update({ openAIEndpointCapabilities: ['chat_completions'] }) })
    await act(async () => { controller().toggleOpenAIEndpointCapability('embeddings', { target: { checked: true } } as never) })
    expect(state.stateRef.current.openAIEndpointCapabilities).toEqual(['chat_completions', 'embeddings'])
    view.unmount()

    const compact = modal(account({ platform: 'openai', extra: { openai_compact_mode: 'force_off', openai_responses_supported: false } }))
    expect(controller().openAICompactStatusKey).toBe('admin.accounts.openai.compactUnsupported')
    expect(controller().openAIResponsesStatusKey).toBe('admin.accounts.openai.responsesStatusAutoUnsupported')
    compact.unmount()

    const supported = modal(account({ platform: 'openai', extra: { openai_compact_supported: true, openai_responses_supported: true } }))
    expect(controller().openAICompactStatusKey).toBe('admin.accounts.openai.compactSupported')
    expect(controller().openAIResponsesStatusKey).toBe('admin.accounts.openai.responsesStatusAutoSupported')
    supported.unmount()

    const anthropic = modal(account({ platform: 'anthropic', type: 'apikey', credentials: { api_key: 'sk' } }))
    expect(controller().openAICompactStatusKey).toBe('')
    expect(controller().baseUrlHint).toBe('admin.accounts.baseUrlHint')
    anthropic.unmount()

    for (const [platform, key] of [
      ['gemini', 'admin.accounts.gemini.baseUrlHint'],
      ['grok', ''],
      ['typesafe', 'admin.accounts.baseUrlHint'],
      ['kimi', 'admin.accounts.baseUrlHint'],
    ] as const) {
      const current = modal(account({ platform, type: 'apikey', credentials: { api_key: 'sk' } }))
      expect(controller().baseUrlHint).toBe(key)
      current.unmount()
    }
  })

  it('covers mapping, error-code and temporary-rule helpers', () => {
    const view = modal(account())
    const state = setup()
    state.addPresetMapping('a', 'b')
    state.addPresetMapping('a', 'c')
    expect(state.stateRef.current.modelMappings).toEqual([{ from: 'a', to: 'b' }])
    state.addModelMapping()
    state.removeModelMapping(1)
    state.addOpenAICompactModelMapping()
    state.removeOpenAICompactModelMapping(0)
    state.addAntigravityModelMapping()
    state.addAntigravityPresetMapping('x', 'y')
    state.addAntigravityPresetMapping('x', 'z')
    state.removeAntigravityModelMapping(0)
    expect(state.stateRef.current.antigravityModelMappings).toEqual([{ from: 'x', to: 'y' }])

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    try {
      state.update({ selectedErrorCodes: [] })
      state.toggleErrorCode(529)
      state.update({ customErrorCodeInput: 429 })
      state.addCustomErrorCode()
      state.update({ customErrorCodeInput: 529 })
      state.addCustomErrorCode()
      expect(state.stateRef.current.selectedErrorCodes).toEqual([])
      confirm.mockReturnValue(true)
      state.toggleErrorCode(529)
      state.update({ customErrorCodeInput: 600 })
      state.addCustomErrorCode()
      state.update({ customErrorCodeInput: 429 })
      state.addCustomErrorCode()
      state.update({ customErrorCodeInput: 429 })
      state.addCustomErrorCode()
      state.removeErrorCode(999)
      state.removeErrorCode(429)
      expect(mocks.error).toHaveBeenCalledWith('admin.accounts.invalidErrorCode')
      expect(state.stateRef.current.selectedErrorCodes).toEqual([529])
    } finally { confirm.mockRestore() }

    state.addTempUnschedRule()
    state.addTempUnschedRule({ error_code: 529, keywords: 'overloaded', duration_minutes: 30, description: 'd', scope: 'model' })
    state.moveTempUnschedRule(0, -1)
    state.moveTempUnschedRule(1, 1)
    state.removeTempUnschedRule(1)
    expect(state.stateRef.current.tempUnschedRules).toHaveLength(1)
    view.unmount()
  })

  it('syncs Antigravity upstream models with empty, complete, duplicate, warning and failure outcomes', async () => {
    const view = modal(account({ id: 5, platform: 'antigravity', type: 'oauth', credentials: { access_token: 'token' } }))
    const state = setup()
    state.update({ isSyncingAntigravityUpstream: true })
    await state.syncAntigravityUpstreamModels()
    expect(mocks.sync).not.toHaveBeenCalled()
    state.update({ isSyncingAntigravityUpstream: false })

    mocks.sync.mockResolvedValueOnce({ models: [] })
    await state.syncAntigravityUpstreamModels()
    expect(mocks.success).not.toHaveBeenCalled()

    mocks.sync.mockResolvedValueOnce({ models: [' m1 ', 'm1'] })
    await state.syncAntigravityUpstreamModels()
    expect(mocks.success).toHaveBeenCalledWith('admin.accounts.syncUpstreamModelsSuccess')
    expect(state.stateRef.current.antigravityModelMappings).toEqual([{ from: 'm1', to: 'm1' }])

    mocks.sync.mockResolvedValueOnce({ models: ['m2'], warnings: [{ code: 'upstream_model_metadata_incomplete' }] })
    await state.syncAntigravityUpstreamModels()
    expect(mocks.warning).toHaveBeenCalledWith('admin.accounts.syncUpstreamModelsMetadataIncomplete')
    expect(state.stateRef.current.antigravityModelMappings).toEqual([{ from: 'm1', to: 'm1' }, { from: 'm2', to: 'm2' }])

    mocks.sync.mockResolvedValueOnce({ models: ['m1'] })
    await state.syncAntigravityUpstreamModels()
    expect(mocks.success).toHaveBeenCalledTimes(1)

    mocks.sync.mockRejectedValueOnce({ response: { data: { message: 'boom' } }, message: 'boom' })
    await state.syncAntigravityUpstreamModels()
    expect(mocks.error).toHaveBeenCalledWith('admin.accounts.syncUpstreamModelsError')
    expect(state.stateRef.current.isSyncingAntigravityUpstream).toBe(false)
    view.unmount()
  })

  it('syncs Antigravity upstream models and manages temp-rule presets through rendered controls', async () => {
    const view = modal(account({ id: 3, platform: 'antigravity', type: 'oauth', credentials: { access_token: 'token' }, extra: {} }))
    const state = setup()
    mocks.sync.mockResolvedValueOnce({ models: ['new-model'] })
    const syncButton = screen.getAllByRole('button').find(button => button.textContent?.includes('admin.accounts.syncUpstreamModels'))!
    await click(syncButton)
    await vi.waitFor(() => expect(mocks.sync).toHaveBeenCalledWith(3))
    expect(state.stateRef.current.antigravityModelMappings).toContainEqual({ from: 'new-model', to: 'new-model' })
    expect(mocks.success).toHaveBeenCalledWith('admin.accounts.syncUpstreamModelsSuccess')

    mocks.sync.mockResolvedValueOnce({ models: [] })
    await click(syncButton)
    await vi.waitFor(() => expect(mocks.sync).toHaveBeenCalledTimes(2))
    expect(mocks.success).toHaveBeenCalledTimes(1)

    await act(async () => { state.update({ tempUnschedEnabled: true })})
    const preset = screen.getAllByRole('button').find(button => button.textContent?.includes('admin.accounts.tempUnschedulable.presets.overloadLabel'))!
    await click(preset)
    await click(preset)
    expect(state.stateRef.current.tempUnschedRules).toHaveLength(2)
    expect(state.stateRef.current.tempUnschedRules[0]).toMatchObject({ error_code: 529, scope: 'model' })
    await act(async () => { state.moveTempUnschedRule(1, 99); state.moveTempUnschedRule(0, -99) })
    expect(state.stateRef.current.tempUnschedRules).toHaveLength(2)
    view.unmount()
  })

  it('updates CN and OpenCode endpoints on mode, protocol and preset changes', async () => {
    const openCode = modal(account({ platform: 'opencode_go', type: 'apikey', credentials: { api_key: 'sk', account_mode: 'zen', api_protocol: 'adaptive', base_url: 'https://opencode.ai/zen/v1' } }))
    const openCodeState = setup()
    await act(async () => { await Promise.resolve() })
    await act(async () => { openCodeState.update({ editOpenCodeAccountMode: 'go' })})
    expect(openCodeState.stateRef.current.editBaseUrl).toBe('https://opencode.ai/zen/go/v1')
    await act(async () => { openCodeState.update({ editApiProtocol: 'chat_completions' })})
    await act(async () => { openCodeState.update({ editOpenCodeAccountMode: 'zen' })})
    expect(openCodeState.stateRef.current.editBaseUrl).toBe('https://opencode.ai/zen/v1')
    openCode.unmount()

    const cn = modal(account({ platform: 'zhipu', type: 'apikey', credentials: { api_key: 'sk', account_mode: 'payg', api_protocol: 'adaptive', base_url: 'https://open.bigmodel.cn/api/paas/v4' } }))
    const cnState = setup()
    await act(async () => { await Promise.resolve() })
    await act(async () => { cnState.update({ editApiProtocol: 'chat_completions' })})
    await act(async () => { cnState.update({ editApiProtocol: 'adaptive' })})
    await act(async () => { cnState.update({ editAccountMode: 'coding' })})
    await act(async () => { cnState.update({ editOpenCodeAccountMode: 'go' })})
    await act(async () => { cnState.onCnPresetSelect({ mode: 'coding', protocol: 'adaptive', url: 'https://relay.example/v1' }) })
    expect(cnState.stateRef.current.editAccountMode).toBe('coding')
    expect(cnState.stateRef.current.editApiProtocol).toBe('adaptive')
    expect(cnState.stateRef.current.editBaseUrl).toBe('https://relay.example/v1')
    cn.unmount()
  })
})

describe('EditAccountModal remaining quota, flag and mixed-channel flows', () => {
  const setup = () => controller()

  it('persists and clears Anthropic OAuth quota, TLS, cache and custom relay controls', async () => {
    modal(account({ platform: 'anthropic', type: 'oauth', credentials: { access_token: 'token' }, extra: {} }))
    const state = setup()
    await act(async () => {
      state.update({ windowCostEnabled: true }); state.update({ windowCostLimit: 20 }); state.update({ windowCostStickyReserve: null })
      state.update({ sessionLimitEnabled: true }); state.update({ maxSessions: 3 }); state.update({ sessionIdleTimeout: null })
      state.update({ rpmLimitEnabled: true }); state.update({ baseRpm: 0 }); state.update({ rpmStrategy: 'sticky_exempt' }); state.update({ rpmStickyBuffer: 0 })
      state.update({ userMsgQueueMode: 'serialize' })
      state.update({ tlsFingerprintEnabled: true }); state.update({ tlsFingerprintProfileId: 9 })
      state.update({ sessionIdMaskingEnabled: true })
      state.update({ cacheTTLOverrideEnabled: true }); state.update({ cacheTTLOverrideTarget: '1h' })
      state.update({ customBaseUrlEnabled: true }); state.update({ customBaseUrl: ' https://relay.example ' })
    })
    await submit()
    const extra = mocks.update.mock.calls[0][1].extra
    expect(extra).toMatchObject({
      window_cost_limit: 20, window_cost_sticky_reserve: 10,
      max_sessions: 3, session_idle_timeout_minutes: 5,
      base_rpm: 15, rpm_strategy: 'sticky_exempt',
      user_msg_queue_mode: 'serialize',
      enable_tls_fingerprint: true, tls_fingerprint_profile_id: 9,
      session_id_masking_enabled: true,
      cache_ttl_override_enabled: true, cache_ttl_override_target: '1h',
      custom_base_url_enabled: true, custom_base_url: 'https://relay.example',
    })
    expect(extra).not.toHaveProperty('rpm_sticky_buffer')

    await act(async () => {
      state.update({ windowCostEnabled: false })
      state.update({ sessionLimitEnabled: false })
      state.update({ rpmLimitEnabled: false })
      state.update({ userMsgQueueMode: '' })
      state.update({ tlsFingerprintEnabled: false })
      state.update({ tlsFingerprintProfileId: null })
      state.update({ sessionIdMaskingEnabled: false })
      state.update({ cacheTTLOverrideEnabled: false })
      state.update({ customBaseUrlEnabled: true })
      state.update({ customBaseUrl: '   ' })
      state.update({ rpmStickyBuffer: 5 })
    })
    await submit()
    const cleared = mocks.update.mock.calls[1][1].extra
    for (const key of [
      'window_cost_limit', 'window_cost_sticky_reserve', 'max_sessions', 'session_idle_timeout_minutes',
      'base_rpm', 'rpm_strategy', 'rpm_sticky_buffer', 'user_msg_queue_mode', 'enable_tls_fingerprint',
      'tls_fingerprint_profile_id', 'session_id_masking_enabled', 'cache_ttl_override_enabled',
      'cache_ttl_override_target', 'custom_base_url_enabled', 'custom_base_url',
    ]) {
      expect(cleared).not.toHaveProperty(key)
    }
  })

  it('persists OpenAI OAuth session, CLI, fingerprint, image and auto-pause flags', async () => {
    modal(account({ platform: 'openai', type: 'oauth', credentials: { access_token: 'token' }, extra: { codex_cli_only: true, codex_image_generation_bridge: true, auto_pause_5h_threshold: 0.5 } }))
    const state = setup()
    await act(async () => {
      state.update({ openaiPassthroughEnabled: true })
      state.update({ openaiPassthroughModelFilterEnabled: true })
      state.update({ openaiOAuthSessionSharingEnabled: true })
      state.update({ openaiFlattenNamespacesEnabled: true })
      state.update({ codexCLIOnlyEnabled: false })
      state.update({ codexCLITaskOnlyEnabled: true })
      state.update({ codexImageToolMode: 'block' })
      state.update({ codexFingerprintMode: 'full' })
      state.update({ codexEnvironmentTimezone: ' Asia/Shanghai ' })
      state.update({ codexEgressCountry: ' us ' })
      state.update({ autoPauseOnExpired: true })
      state.update({ autoPause5hDisabled: true })
      state.update({ autoPause7dDisabled: true })
      state.update({ autoPause5hThreshold: 85 })
      state.update({ autoPause7dThreshold: 0 })
      state.update({ openAILongContextBillingEnabled: true })
    })
    await submit()
    const extra = mocks.update.mock.calls[0][1].extra
    expect(extra).toMatchObject({
      openai_passthrough: true,
      openai_passthrough_model_filter: true,
      openai_oauth_session_policy: { enabled: true, allowed_group_ids: [] },
      openai_responses_flatten_namespaces: true,
      codex_cli_only: false,
      codex_cli_task_only: true,
      codex_image_generation_explicit_tool_policy: 'strip',
      codex_fingerprint_mode: 'full',
      codex_environment_timezone: 'Asia/Shanghai',
      egress_country: 'US',
      auto_pause_5h_disabled: true,
      auto_pause_7d_disabled: true,
      auto_pause_5h_threshold: 0.85,
      openai_long_context_billing_enabled: true,
    })
    expect(extra).not.toHaveProperty('codex_image_generation_bridge')
    expect(extra).not.toHaveProperty('auto_pause_7d_threshold')
  })

  it('persists API-key quota reset cycles and OpenAI API-key extras', async () => {
    modal(account({ platform: 'openai', type: 'apikey', credentials: { api_key: 'sk', base_url: 'https://api.openai.com' }, extra: {} }))
    const state = setup()
    await act(async () => {
      state.update({ editQuotaLimit: 100 })
      state.update({ editQuotaDailyLimit: 50 })
      state.update({ editQuotaWeeklyLimit: 20 })
      state.update({ editDailyResetMode: 'fixed' })
      state.update({ editDailyResetHour: null })
      state.update({ editWeeklyResetMode: 'fixed' })
      state.update({ editWeeklyResetDay: null })
      state.update({ editWeeklyResetHour: null })
      state.update({ editResetTimezone: '' })
      state.update({ openAICompactMode: 'force_on' })
      state.update({ openAIResponsesMode: 'force_responses' })
      state.update({ openAIImagesUrlToB64JsonEnabled: true })
      state.update({ openAIImageGenerationEnabled: false })
      state.update({ webSearchEmulationMode: 'disabled' })
      state.update({ autoPauseOnExpired: true })
      state.update({ interceptWarmupRequests: true })
    })
    await submit()
    const saved = mocks.update.mock.calls[0][1]
    expect(saved.extra).toMatchObject({
      quota_limit: 100, quota_daily_limit: 50, quota_weekly_limit: 20,
      quota_daily_reset_mode: 'fixed', quota_daily_reset_hour: 0,
      quota_weekly_reset_mode: 'fixed', quota_weekly_reset_day: 1, quota_weekly_reset_hour: 0,
      quota_reset_timezone: 'UTC',
      openai_compact_mode: 'force_on',
      openai_responses_mode: 'force_responses',
      images_url_to_b64_json: true,
      web_search_emulation: 'disabled',
      openai_image_generation_enabled: false,
    })
    expect(saved.credentials).toMatchObject({ intercept_warmup_requests: true })
  })

  it('validates status and requires mixed-channel confirmation or cancellation before updating', async () => {
    modal(account({ platform: 'antigravity', type: 'oauth', credentials: { access_token: 'token' }, extra: {} }))
    const state = setup()
    await act(async () => { state.updateForm({ status: 'bogus' })})
    await submit()
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.pleaseSelectStatus')
    expect(mocks.update).not.toHaveBeenCalled()

    await act(async () => { state.updateForm({ status: 'active' })})
    mocks.risk.mockRejectedValueOnce(new Error('risk unavailable'))
    await submit()
    expect(mocks.error).toHaveBeenLastCalledWith('risk unavailable')
    expect(mocks.update).not.toHaveBeenCalled()

    mocks.risk.mockResolvedValueOnce({ has_risk: true, message: 'risk message', details: { group_name: 'G', current_platform: 'anthropic', other_platform: 'antigravity' } })
    await submit()
    expect(mocks.update).not.toHaveBeenCalled()
    expect(state.stateRef.current.showMixedChannelWarning).toBe(true)
    expect(controller().mixedChannelWarningMessageText).toContain('admin.accounts.mixedChannelWarning')
    await act(async () => { state.handleMixedChannelCancel() })
    expect(state.stateRef.current.showMixedChannelWarning).toBe(false)

    mocks.risk.mockResolvedValueOnce({ has_risk: true })
    await submit()
    expect(controller().mixedChannelWarningMessageText).toContain('admin.accounts.failedToUpdate')
    await act(async () => { await state.handleMixedChannelConfirm() })
    await vi.waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1))
    expect(mocks.update.mock.calls[0][1].confirm_mixed_channel_risk).toBe(true)

    mocks.update.mockClear()
    mocks.risk.mockResolvedValue({ has_risk: false })
    mocks.update.mockRejectedValueOnce({ status: 409, error: 'mixed_channel_warning', message: 'conflict risk' })
    await submit()
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(state.stateRef.current.showMixedChannelWarning).toBe(true)
    expect(controller().mixedChannelWarningMessageText).toContain('conflict risk')
    await act(async () => { await state.handleMixedChannelConfirm() })
    await vi.waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(2))
    expect(mocks.update.mock.calls[1][1].confirm_mixed_channel_risk).toBe(true)
  })

  it('handles CN OAuth completion success, failure and stale account ids', async () => {
    modal(account({ id: 7, platform: 'zhipu', type: 'apikey', credentials: { api_key: 'sk' } }))
    const state = setup()
    mocks.get.mockResolvedValueOnce(account({ id: 7, name: 'CN Updated', platform: 'zhipu', type: 'apikey', credentials: { api_key: 'sk' } }))
    await act(async () => { await state.handleCNOAuthCompleted(7) })
    expect(mocks.success).toHaveBeenCalledWith('admin.accounts.accountUpdated')

    mocks.success.mockClear(); mocks.error.mockClear()
    mocks.get.mockRejectedValueOnce(new Error('load failed'))
    await act(async () => { await state.handleCNOAuthCompleted(7) })
    expect(mocks.error).toHaveBeenCalledWith('admin.accounts.oauth.domestic.reload')

    mocks.error.mockClear(); mocks.get.mockClear()
    await act(async () => { await state.handleCNOAuthCompleted(999) })
    expect(mocks.get).not.toHaveBeenCalled()
    expect(mocks.error).not.toHaveBeenCalled()
  })

  it('edits model mappings and custom error codes through rendered controls', async () => {
    const bedrockView = modal(account({
      platform: 'anthropic', type: 'bedrock',
      credentials: { auth_mode: 'sigv4', aws_region: 'us-east-1', aws_access_key_id: 'AKIA', base_url: 'https://bedrock.us-east-1.amazonaws.com' },
      credentials_status: { has_aws_secret_access_key: true }, extra: {},
    }))
    const bedrockState = setup()
    await click(text('admin.accounts.modelMapping'))
    expect(bedrockState.stateRef.current.modelRestrictionMode).toBe('mapping')
    await click(screen.getByRole('button', { name: /admin\.accounts\.addMapping/ }))
    const fromInputs = screen.getAllByPlaceholderText('admin.accounts.fromModel')
    const toInputs = screen.getAllByPlaceholderText('admin.accounts.toModel')
    change(fromInputs.at(-1)!, 'claude-old')
    change(toInputs.at(-1)!, 'claude-new')
    await click(screen.getByRole('button', { name: /Fable 5\.2/ }))
    expect(bedrockState.stateRef.current.modelMappings).toEqual(expect.arrayContaining([
      { from: 'claude-old', to: 'claude-new' },
      { from: 'claude-fable-5-2', to: 'anthropic.claude-fable-5-2' },
    ]))
    const mappingRows = screen.getAllByPlaceholderText('admin.accounts.fromModel').map(input => input.parentElement!)
    await click(mappingRows.at(-1)!.querySelector('button')!)
    expect(bedrockState.stateRef.current.modelMappings).toEqual([{ from: 'claude-old', to: 'claude-new' }])
    await click(text('admin.accounts.modelWhitelist'))
    expect(bedrockState.stateRef.current.modelRestrictionMode).toBe('whitelist')
    await click(text('admin.accounts.modelMapping'))
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.model_mapping).toEqual({ 'claude-old': 'claude-new' })
    bedrockView.unmount()

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    try {
      const apiKeyView = modal(account({ platform: 'openai', type: 'apikey', credentials: { api_key: 'sk', base_url: 'https://api.openai.com' }, extra: {} }))
      const apiKeyState = setup()
      const customToggle = text('admin.accounts.customErrorCodes').closest('div.flex.items-center.justify-between')!.querySelector<HTMLElement>('[role="switch"]')!
      await click(customToggle)
      expect(apiKeyState.stateRef.current.customErrorCodesEnabled).toBe(true)
      const rateLimitButton = screen.getAllByRole('button').find(button => button.textContent?.startsWith('429'))!
      await click(rateLimitButton)
      expect(apiKeyState.stateRef.current.selectedErrorCodes).toEqual([429])
      const customInput = screen.getByPlaceholderText('admin.accounts.enterErrorCode')
      change(customInput, '503')
      await act(async () => { fireEvent.keyUp(customInput, { key: 'Enter' }) })
      expect(apiKeyState.stateRef.current.selectedErrorCodes).toEqual(expect.arrayContaining([429, 503]))
      const selectedBadge = screen.getAllByText('429').find(node => node.closest('span')?.querySelector('button'))
      await click(selectedBadge!.closest('span')!.querySelector('button')!)
      expect(apiKeyState.stateRef.current.selectedErrorCodes).toEqual([503])
      await submit()
      expect(mocks.update.mock.calls[1][1].credentials).toMatchObject({ custom_error_codes_enabled: true, custom_error_codes: [503] })
      apiKeyView.unmount()
    } finally {
      confirm.mockRestore()
    }
  })
})

describe('EditAccountModal additional branch coverage', () => {
  const setup = () => controller()

  it('covers provider URL defaults, Zhipu team credentials, status fallbacks and assigned groups', async () => {
    for (const [platform, expected] of [
      ['gemini', 'https://generativelanguage.googleapis.com'],
      ['grok', 'https://api.x.ai/v1'],
      ['typesafe', 'https://api.typesafe.ai'],
      ['kimi', 'https://api.moonshot.cn/v1'],
    ] as const) {
      const view = modal(account({
        platform,
        type: 'apikey',
        credentials: { api_key: 'sk', base_url: '' },
        rate_multiplier: undefined as any,
        status: 'bogus' as any,
      }))
      const state = setup()
      expect(state.stateRef.current.form.rate_multiplier).toBe(1)
      expect(state.stateRef.current.form.status).toBe('active')
      await submit()
      expect(mocks.update).toHaveBeenLastCalledWith(1, expect.objectContaining({
        credentials: expect.objectContaining({ base_url: expected }),
      }))
      view.unmount()
    }

    const errorStatus = modal(account({ status: 'error' }))
    expect(controller().statusOptions).toContainEqual({ value: 'error', label: 'admin.accounts.status.error' })
    errorStatus.unmount()

    const grouped = modal(
      account({ group_ids: [9], groups: [{ id: 9, name: 'Assigned missing', platform: 'openai', status: 'active' } as any] }),
      [{ id: 1, name: 'Active', platform: 'openai', status: 'active' } as any],
    )
    expect(controller().selectableGroups.map((group: any) => group.id).sort()).toEqual([1, 9])
    expect(setup().handleOllamaCloudUsageUpdated({ mode: 'auto', eligible: false, reason: 'x' } as any)).toBeUndefined()
    grouped.unmount()

    mocks.update.mockClear()
    const zhipuView = modal(account({
      platform: 'zhipu',
      type: 'apikey',
      credentials: {
        api_key: 'sk',
        account_mode: 'coding',
        api_protocol: 'chat_completions',
        base_url: 'https://open.bigmodel.cn/api/coding/paas/v4',
        zhipu_organization: 'org',
        zhipu_project: 'proj',
      },
    }))
    const zhipu = setup()
    expect(zhipu.stateRef.current.editZhipuOrganization).toBe('org')
    expect(zhipu.stateRef.current.editZhipuProject).toBe('proj')
    await submit()
    expect(mocks.update.mock.calls.at(-1)![1].credentials).toMatchObject({ zhipu_organization: 'org', zhipu_project: 'proj' })
    await act(async () => { zhipu.update({ editZhipuProject: '  ' })})
    await submit()
    expect(mocks.update.mock.calls.at(-1)![1].credentials).toMatchObject({ zhipu_organization: 'org' })
    expect(mocks.update.mock.calls.at(-1)![1].credentials).not.toHaveProperty('zhipu_project')
    await act(async () => {
      zhipu.update({ editZhipuOrganization: '' })
      zhipu.update({ editZhipuProject: 'ignored' })
    })
    await submit()
    expect(mocks.update.mock.calls.at(-1)![1].credentials).not.toHaveProperty('zhipu_organization')
    expect(mocks.update.mock.calls.at(-1)![1].credentials).not.toHaveProperty('zhipu_project')
    zhipuView.unmount()
  })

  it('loads quota DTO defaults, parses temporary rules and clears scheduling thresholds', async () => {
    const view = modal(account({
      platform: 'anthropic',
      type: 'oauth',
      credentials: {
        access_token: 'token',
        temp_unschedulable_enabled: true,
        temp_unschedulable_rules: [
          { error_code: 529, keywords: ' a, b ', duration_minutes: 10, description: 12, scope: 'weird' },
          { error_code: 503, keywords: [' x ', 3, ''], duration_minutes: 0, description: 'ok', scope: 'account' },
          { error_code: 401, keywords: ['unauth'], duration_minutes: 20, description: '', scope: ' Account ' },
        ],
        account_scheduling_threshold: 85,
      },
      window_cost_limit: 20,
      max_sessions: 3,
      base_rpm: 60,
      session_id_masking_enabled: true,
      cache_ttl_override_enabled: true,
      custom_base_url_enabled: true,
      extra: {},
    } as any))
    const state = setup()
    expect(state.stateRef.current.windowCostEnabled).toBe(true)
    expect(state.stateRef.current.windowCostStickyReserve).toBe(10)
    expect(state.stateRef.current.sessionLimitEnabled).toBe(true)
    expect(state.stateRef.current.sessionIdleTimeout).toBe(5)
    expect(state.stateRef.current.rpmLimitEnabled).toBe(true)
    expect(state.stateRef.current.rpmStrategy).toBe('tiered')
    expect(state.stateRef.current.sessionIdMaskingEnabled).toBe(true)
    expect(state.stateRef.current.cacheTTLOverrideEnabled).toBe(true)
    expect(state.stateRef.current.cacheTTLOverrideTarget).toBe('5m')
    expect(state.stateRef.current.customBaseUrlEnabled).toBe(true)
    expect(state.stateRef.current.customBaseUrl).toBe('')
    expect(state.stateRef.current.accountSchedulingThresholdOverrideEnabled).toBe(true)
    expect(state.stateRef.current.accountSchedulingThresholdOverrideValue).toBe(85)
    expect(state.stateRef.current.tempUnschedEnabled).toBe(true)
    expect(state.stateRef.current.tempUnschedRules).toHaveLength(3)
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.temp_unschedulable_rules).toEqual([
      expect.objectContaining({ error_code: 529, keywords: ['a', 'b'], duration_minutes: 10 }),
      expect.objectContaining({ error_code: 401, keywords: ['unauth'], duration_minutes: 20, scope: 'account' }),
    ])
    expect(mocks.update.mock.calls[0][1].extra).toMatchObject({
      window_cost_limit: 20,
      max_sessions: 3,
      base_rpm: 60,
      session_id_masking_enabled: true,
      cache_ttl_override_enabled: true,
    })
    expect(mocks.update.mock.calls[0][1].extra).not.toHaveProperty('custom_base_url_enabled')
    expect(mocks.update.mock.calls[0][1].extra).not.toHaveProperty('custom_base_url')
    await act(async () => { state.update({ accountSchedulingThresholdOverrideValue: 150 })})
    await submit()
    expect(mocks.update.mock.calls.at(-1)![1].credentials.account_scheduling_threshold).toBe(100)
    await act(async () => { state.update({ accountSchedulingThresholdOverrideEnabled: false })})
    await submit()
    expect(mocks.update.mock.calls.at(-1)![1].credentials.account_scheduling_threshold).toBeNull()
    view.unmount()

    const invalidThreshold = modal(account({
      platform: 'anthropic',
      type: 'apikey',
      credentials: { api_key: 'sk', account_scheduling_threshold: 150 },
    }))
    expect(setup().stateRef.current.accountSchedulingThresholdOverrideEnabled).toBe(false)
    expect(setup().stateRef.current.accountSchedulingThresholdOverrideValue).toBe(100)
    invalidThreshold.unmount()

    mocks.update.mockClear()
    const invalidRules = modal(account({
      credentials: {
        api_key: 'sk',
        temp_unschedulable_enabled: true,
        temp_unschedulable_rules: [
          { error_code: 529, keywords: '', duration_minutes: 30, description: '' },
          { error_code: 529, keywords: 'ok', duration_minutes: 0, description: '' },
        ],
      },
    }))
    await submit()
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.tempUnschedulable.rulesInvalid')
    expect(mocks.update).not.toHaveBeenCalled()
    invalidRules.unmount()
  })

  it('edits upstream accounts, rotates Bedrock secrets and validates Vertex and Grok eligibility boundaries', async () => {
    const upstream = modal(account({
      type: 'upstream',
      platform: 'openai',
      credentials: { base_url: 'https://old.example', api_key: 'old-key' },
    }))
    const upstreamState = setup()
    expect(upstreamState.stateRef.current.editBaseUrl).toBe('https://old.example')
    await act(async () => {
      upstreamState.update({ editBaseUrl: ' https://new.example ' })
      upstreamState.update({ editApiKey: ' new-key ' })
    })
    await submit()
    expect(mocks.update.mock.calls.at(-1)![1].credentials).toMatchObject({ base_url: 'https://new.example', api_key: 'new-key' })
    upstream.unmount()

    mocks.update.mockClear()
    const bedrock = modal(account({
      platform: 'anthropic',
      type: 'bedrock',
      credentials: { auth_mode: 'sigv4', aws_region: 'us-east-1', aws_access_key_id: 'AKIA', base_url: 'https://bedrock.us-east-1.amazonaws.com' },
      credentials_status: { has_aws_secret_access_key: true },
      extra: {},
    } as any))
    const bedrockState = setup()
    await act(async () => {
      bedrockState.update({ editBedrockSecretAccessKey: ' new-secret ' })
      bedrockState.update({ editBedrockSessionToken: ' session ' })
      bedrockState.update({ poolModeEnabled: true })
      bedrockState.update({ poolModeRetryCount: 2 })
      bedrockState.update({ poolModeRetryStatusCodesInput: '401, 429, bad' })
    })
    await submit()
    expect(mocks.update.mock.calls.at(-1)![1].credentials).toMatchObject({
      aws_access_key_id: 'AKIA',
      aws_secret_access_key: 'new-secret',
      aws_session_token: 'session',
      pool_mode: true,
      pool_mode_retry_count: 2,
      pool_mode_retry_status_codes: [401, 429],
    })
    bedrock.unmount()

    mocks.error.mockClear(); mocks.update.mockClear()
    const vertex = modal(account({
      platform: 'gemini',
      type: 'service_account',
      credentials: { project_id: 'p', client_email: 'e', location: 'us-central1', service_account_json: '{}' },
    } as any))
    await act(async () => { setup().stateRef.current.editVertexLocation = '' })
    await submit()
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.vertexLocationRequired')
    expect(mocks.update).not.toHaveBeenCalled()
    vertex.unmount()

    mocks.error.mockClear(); mocks.update.mockClear()
    const vertexKey = modal(account({
      platform: 'gemini',
      type: 'service_account',
      credentials: { auth_mode: 'apikey', api_key: 'key', project_id: 'p', location: 'us-central1' },
    } as any))
    const vertexKeyState = setup()
    await act(async () => {
      vertexKeyState.update({ editVertexLocation: '' })
      vertexKeyState.update({ editVertexProjectId: 'p' })
    })
    await submit()
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.vertexLocationRequired')
    await act(async () => { vertexKeyState.update({ editVertexProjectId: '' })})
    await submit()
    expect(mocks.update.mock.calls.at(-1)![1].credentials).toMatchObject({ location: 'global' })
    expect(mocks.update.mock.calls.at(-1)![1].credentials).not.toHaveProperty('project_id')
    vertexKey.unmount()

    mocks.update.mockClear()
    const mixed = modal(account({
      platform: 'antigravity',
      type: 'oauth',
      credentials: { access_token: 'token' },
      extra: { mixed_scheduling: true, allow_overages: true },
    }))
    expect(setup().stateRef.current.mixedScheduling).toBe(true)
    expect(setup().stateRef.current.allowOverages).toBe(true)
    await act(async () => {
      setup().stateRef.current.mixedScheduling = false
      setup().stateRef.current.allowOverages = false
    })
    await submit()
    expect(mocks.update.mock.calls.at(-1)![1].extra).not.toHaveProperty('mixed_scheduling')
    expect(mocks.update.mock.calls.at(-1)![1].extra).not.toHaveProperty('allow_overages')
    mixed.unmount()

    mocks.eligibilityGet.mockRejectedValueOnce({})
    const grok = modal(account({ platform: 'grok', type: 'oauth', credentials: { access_token: 'token' } }))
    await vi.waitFor(() => expect(setup().stateRef.current.grokMediaEligibilityError).toBe('admin.accounts.grokMediaEligibility.loadFailed'))
    grok.unmount()
    mocks.eligibilityGet.mockRejectedValueOnce(new Error('eligibility offline'))
    const grok2 = modal(account({ platform: 'grok', type: 'oauth', credentials: { access_token: 'token' } }))
    await vi.waitFor(() => expect(setup().stateRef.current.grokMediaEligibilityError).toBe('eligibility offline'))
    grok2.unmount()
  })

  it('requires confirmation for 429 and 529 custom error codes and validates Antigravity mappings', async () => {
    const view = modal(account())
    const state = setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    try {
      await act(async () => {
        state.toggleErrorCode(429)
        state.toggleErrorCode(529)
        state.update({ customErrorCodeInput: 429 })
        state.addCustomErrorCode()
        state.update({ customErrorCodeInput: 529 })
        state.addCustomErrorCode()
      })
      expect(state.stateRef.current.selectedErrorCodes).toEqual([])
      confirm.mockReturnValue(true)
      await act(async () => { state.toggleErrorCode(429) })
      expect(state.stateRef.current.selectedErrorCodes).toEqual([429])
      await act(async () => { state.toggleErrorCode(429) })
      expect(state.stateRef.current.selectedErrorCodes).toEqual([])
      await act(async () => {
        state.update({ customErrorCodeInput: 600 })
        state.addCustomErrorCode()
      })
      expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.invalidErrorCode')
    } finally {
      confirm.mockRestore()
    }
    view.unmount()

    const antigravity = modal(account({
      platform: 'antigravity',
      type: 'oauth',
      credentials: { access_token: 'token', model_mapping: { 'claude-*': 'claude-x' } },
    }))
    const agState = setup()
    expect(agState.stateRef.current.antigravityModelMappings).toEqual([{ from: 'claude-*', to: 'claude-x' }])
    const fromInput = screen.getByDisplayValue('claude-*')
    const row = fromInput.closest('.space-y-1')!
    change(fromInput, 'bad*mid')
    const toInput = row.querySelectorAll('input')[1]!
    change(toInput, 'claude-x*')
    expect(await screen.findByText('admin.accounts.wildcardOnlyAtEnd')).toBeVisible()
    expect(screen.getByText('admin.accounts.targetNoWildcard')).toBeVisible()
    await click(row.querySelector('button')!)
    expect(agState.stateRef.current.antigravityModelMappings).toEqual([])
    await click(screen.getByRole('button', { name: /admin\.accounts\.addMapping/ }))
    expect(agState.stateRef.current.antigravityModelMappings).toEqual([{ from: '', to: '' }])
    await submit()
    expect(mocks.update.mock.calls.at(-1)![1].credentials).not.toHaveProperty('model_mapping')
    antigravity.unmount()
  })
})

describe('EditAccountModal gap coverage: capability labels, guards, and mixed channels', () => {
  const setup = () => controller()

  it('covers TLS profile options, OpenAI status labels, mappings, and validation guards', async () => {
    mocks.webSearch.mockRejectedValueOnce(new Error('settings offline'))
    mocks.tlsList.mockResolvedValue([{ id: 11, name: 'Desktop' }])
    const view = modal(account())
    const state = setup()
    const confirm = vi.spyOn(window, 'confirm')
    try {
      await vi.waitFor(() => expect(controller().tlsFingerprintProfileOptions).toContainEqual({ value: 11, label: 'Desktop' }))
      expect(state.stateRef.current.webSearchGlobalEnabled).toBe(false)
      expect(controller().tlsFingerprintProfileOptions.map((option: any) => option.value)).toEqual([null, 11])
      expect(controller().tlsFingerprintProfileOptions[0].label).toBe('admin.accounts.quotaControl.tlsFingerprint.codexProfile')

      await rerenderModal(view, account({ platform: 'anthropic', type: 'oauth', credentials: { access_token: 'token' } }))
      expect(controller().tlsFingerprintProfileOptions.map((option: any) => option.value)).toEqual([null, -1, 11])
      expect(controller().tlsFingerprintProfileOptions[0].label).toBe('admin.accounts.quotaControl.tlsFingerprint.defaultProfile')

      await rerenderModal(view, account({ extra: { openai_compact_mode: 'force_on' } }))
      expect(controller().openAICompactStatusKey).toBe('admin.accounts.openai.compactSupported')
      await rerenderModal(view, account({ extra: { openai_compact_mode: 'force_off' } }))
      expect(controller().openAICompactStatusKey).toBe('admin.accounts.openai.compactUnsupported')
      await rerenderModal(view, account({ platform: 'anthropic', extra: {} }))
      expect(controller().openAICompactStatusKey).toBe('')
      await rerenderModal(view, account({ extra: { openai_compact_supported: true } }))
      expect(controller().openAICompactStatusKey).toBe('admin.accounts.openai.compactSupported')
      await rerenderModal(view, account({ extra: { openai_compact_supported: false } }))
      expect(controller().openAICompactStatusKey).toBe('admin.accounts.openai.compactUnsupported')
      await rerenderModal(view, account())

      await act(async () => { state.update({ openAIResponsesMode: 'force_responses' }) })
      expect(controller().openAIResponsesStatusKey).toBe('admin.accounts.openai.responsesStatusForcedResponses')
      await act(async () => { state.update({ openAIResponsesMode: 'force_chat_completions' }) })
      expect(controller().openAIResponsesStatusKey).toBe('admin.accounts.openai.responsesStatusForcedChatCompletions')
      await act(async () => { state.update({ openAIResponsesMode: 'auto' }) })
      await rerenderModal(view, account({ extra: { openai_responses_supported: true } }))
      expect(controller().openAIResponsesStatusKey).toBe('admin.accounts.openai.responsesStatusAutoSupported')
      expect(controller().openAIEndpointCapabilityOptions[0].label).toBe('admin.accounts.openai.capabilityResponsesAuto')
      await rerenderModal(view, account({ extra: { openai_responses_supported: false } }))
      expect(controller().openAIResponsesStatusKey).toBe('admin.accounts.openai.responsesStatusAutoUnsupported')
      expect(controller().openAIEndpointCapabilityOptions[0].label).toBe('admin.accounts.openai.capabilityChatCompletionsAuto')
      await rerenderModal(view, account())
      expect(controller().openAIResponsesStatusKey).toBe('admin.accounts.openai.responsesStatusAutoUnknown')
      expect(controller().openAIEndpointCapabilityOptions[0].label).toBe('admin.accounts.openai.capabilityTextAuto')

      await act(async () => {
        state.update({ antigravityModelMappings: [] })
        state.addAntigravityModelMapping()
      })
      await act(async () => { state.update({ antigravityModelMappings: [{ from: 'a-model', to: 'b-model' }] }) })
      state.addAntigravityPresetMapping('a-model', 'other')
      expect(state.stateRef.current.antigravityModelMappings).toEqual([{ from: 'a-model', to: 'b-model' }])
      state.addAntigravityPresetMapping('m-model', 'n-model')
      expect(state.stateRef.current.antigravityModelMappings).toHaveLength(2)
      state.removeAntigravityModelMapping(1)
      expect(state.stateRef.current.antigravityModelMappings).toEqual([{ from: 'a-model', to: 'b-model' }])

      await act(async () => {
        state.update({ openAICompactModelMappings: [] })
        state.addOpenAICompactModelMapping()
      })
      await act(async () => { state.update({ openAICompactModelMappings: [{ from: 'c-model', to: 'd-model' }] }) })
      state.removeOpenAICompactModelMapping(0)
      expect(state.stateRef.current.openAICompactModelMappings).toEqual([])

      confirm.mockReturnValue(false)
      state.update({ selectedErrorCodes: [] })
      state.toggleErrorCode(429)
      expect(state.stateRef.current.selectedErrorCodes).toEqual([])
      confirm.mockReturnValue(true)
      state.toggleErrorCode(429)
      state.toggleErrorCode(429)
      expect(state.stateRef.current.selectedErrorCodes).toEqual([])
      confirm.mockReturnValue(false)
      state.toggleErrorCode(529)
      expect(state.stateRef.current.selectedErrorCodes).toEqual([])
      state.update({ customErrorCodeInput: 529 })
      state.addCustomErrorCode()
      expect(state.stateRef.current.selectedErrorCodes).toEqual([])
      confirm.mockReturnValue(true)
      state.addCustomErrorCode()
      state.addCustomErrorCode()
      expect(state.stateRef.current.selectedErrorCodes).toEqual([529])
      state.removeErrorCode(999)
      expect(state.stateRef.current.selectedErrorCodes).toEqual([529])
      state.removeErrorCode(529)
      expect(state.stateRef.current.selectedErrorCodes).toEqual([])

      expect(state.buildTempUnschedRules([
        { error_code: 99, keywords: 'busy', duration_minutes: 30, description: '', scope: 'model' },
        { error_code: 529, keywords: ' , ; ', duration_minutes: 30, description: '', scope: 'model' },
        { error_code: 529, keywords: 'busy', duration_minutes: 0, description: '', scope: 'model' },
        { error_code: 529, keywords: 'busy', duration_minutes: 30.9, description: ' trimmed ', scope: 'model' },
      ] as any)).toEqual([{ error_code: 529, keywords: ['busy'], duration_minutes: 30, description: 'trimmed', scope: 'model' }])
      await act(async () => {
        state.update({ tempUnschedRules: [] })
        state.addTempUnschedRule({ error_code: 529, keywords: 'busy', duration_minutes: 10, description: '', scope: 'model' } as any)
        state.addTempUnschedRule()
      })
      expect(state.stateRef.current.tempUnschedRules).toHaveLength(2)
      expect(state.stateRef.current.tempUnschedRules[1]).toMatchObject({ error_code: null, scope: 'model' })
      state.moveTempUnschedRule(0, -1)
      state.moveTempUnschedRule(0, 5)
      state.removeTempUnschedRule(1)
      expect(state.stateRef.current.tempUnschedRules).toHaveLength(1)
    } finally {
      confirm.mockRestore()
      view.unmount()
    }
  })
})

describe('EditAccountModal remaining settings and mixed-channel workflows', () => {
  const setup = () => controller()

  it('propagates Ollama Cloud usage updates to the parent account only when an account is loaded', async () => {
    const value = account({
      ollama_cloud_usage: {
        eligible: true,
        configured: false,
        encryption_key_configured: true,
        account_id: 1,
        mode: 'ollama_legacy',
        snapshot: null,
      } as any,
    })
    const updatedState = { ...(value as any).ollama_cloud_usage, configured: true }
    const onUpdated = vi.fn()
    const view = modal(value, [], onUpdated)
    const state = setup()
    try {
      await act(async () => { state.handleOllamaCloudUsageUpdated(updatedState as any) })
      expect(onUpdated).toHaveBeenCalledTimes(1)
      expect(onUpdated.mock.calls.at(-1)![0]).toMatchObject({ id: value.id, ollama_cloud_usage: updatedState })
    } finally {
      view.unmount()
    }

    onUpdated.mockClear()
    const emptyView = modal(null as any, [], onUpdated)
    try {
      expect(emptyView.container).toBeEmptyDOMElement()
      expect(onUpdated).not.toHaveBeenCalled()
    } finally {
      emptyView.unmount()
    }
  })
})

describe('EditAccountModal interactive provider forms', () => {
  async function exerciseEditForm(form: HTMLFormElement, label: string) {
    const seen = new Set<Element>()
    for (let pass = 0; pass < 3; pass += 1) {
      let changed = false
      for (const box of Array.from(form.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))) {
        if (seen.has(box) || box.disabled) continue
        seen.add(box)
        if (!box.checked) {
          await click(box)
          changed = true
        }
      }
      for (const radio of Array.from(form.querySelectorAll<HTMLInputElement>('input[type="radio"]'))) {
        if (radio.disabled) continue
        await click(radio)
        changed = true
      }
      for (const button of Array.from(form.querySelectorAll<HTMLButtonElement>('button[role="switch"]'))) {
        if (seen.has(button) || button.disabled) continue
        seen.add(button)
        if (button.getAttribute('aria-checked') !== 'true') {
          await click(button)
          changed = true
        }
      }
      for (const control of Array.from(form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select'))) {
        if (seen.has(control) || control.disabled || control.getAttribute('readonly') !== null) continue
        const tag = control.tagName.toLowerCase()
        if (tag === 'input') {
          const input = control as HTMLInputElement
          if (['checkbox', 'radio', 'file', 'color', 'hidden', 'submit', 'button'].includes(input.type)) continue
          seen.add(control)
          if (input.type === 'number') {
            const min = input.min !== '' ? Number(input.min) : Number.NEGATIVE_INFINITY
            const max = input.max !== '' ? Number(input.max) : Number.POSITIVE_INFINITY
            const step = input.step && input.step !== 'any' ? Number(input.step) : 1
            const current = input.value === '' ? Number.NaN : Number(input.value)
            let next = Number.isFinite(current) ? current + (Number.isFinite(step) ? step : 1) : 1
            if (Number.isFinite(min) && next < min) next = min
            if (Number.isFinite(max) && next > max) next = Number.isFinite(min) ? min : max
            if (next === current) next = current === 0 ? 1 : 0
            fireEvent.change(control, { target: { value: String(Number(next.toFixed(6))) } })
          } else if (input.type === 'password') {
            fireEvent.change(control, { target: { value: 'sk-edit-secret' } })
          } else if (input.type === 'datetime-local') {
            fireEvent.change(control, { target: { value: '2026-03-04T12:30' } })
          } else if (input.type === 'time') {
            fireEvent.change(control, { target: { value: '12:30' } })
          } else if (input.type === 'date') {
            fireEvent.change(control, { target: { value: '2026-03-04' } })
          } else {
            fireEvent.change(control, { target: { value: input.type === 'url' ? 'https://api.example.test/v1' : `updated-${label}` } })
          }
        } else if (tag === 'textarea') {
          seen.add(control)
          fireEvent.change(control, { target: { value: `notes-${label}` } })
        } else {
          const select = control as HTMLSelectElement
          const options = Array.from(select.options).filter((option) => !option.disabled)
          if (options.length === 0) continue
          seen.add(control)
          const choice = options.find((option) => option.value !== select.value) ?? options[0]
          fireEvent.change(select, { target: { value: choice.value } })
        }
        changed = true
        await act(async () => { await Promise.resolve() })
      }
      for (const selector of ['[data-testid="rewrite-to-snapshot"]', '[data-testid="clear-whitelist"]', '[data-testid="fill-whitelist"]', '[data-testid="add-custom-model"]', '[data-testid="emit-upstream-sync-finished"]', '[data-testid="header-overrides"] button', '[data-testid="select-pricing-groups"]', '[data-testid="model-whitelist-selector"]']) {
        const button = form.querySelector<HTMLButtonElement>(selector)
        if (button && !button.disabled) await click(button)
      }
      for (const button of Array.from(form.querySelectorAll<HTMLButtonElement>('button')).filter((item) => !item.disabled && (item.textContent || '').trim().startsWith('+')).slice(0, 20)) {
        await click(button)
      }
      if (!changed) break
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    }
  }

  it('edits provider, credential, and policy sections for every account shape without saving', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const cases: Array<{ label: string; value: any }> = [
      { label: 'openai-apikey', value: account() },
      { label: 'openai-oauth', value: account({ id: 7, name: 'OpenAI OAuth Parent', type: 'oauth', parent_account_id: null, credentials: { access_token: 'oauth-token' }, extra: {} }) },
      { label: 'openai-setup-token', value: account({ type: 'setup-token', extra: { openai_oauth_responses_websockets_v2_mode: 'ctx_pool', openai_oauth_responses_websockets_v2_enabled: true } }) },
      { label: 'vertex-sa', value: account({ id: 2, name: 'Vertex SA', platform: 'gemini', type: 'service_account', credentials: { service_account_json: '{"type":"service_account","client_email":"sa@example.iam.gserviceaccount.com","private_key":"-----BEGIN PRIVATE KEY-----\\nMIIE\\n-----END PRIVATE KEY-----\\n"}', project_id: 'demo-project', client_email: 'sa@example.iam.gserviceaccount.com', location: 'us-central1', tier_id: 'vertex' }, extra: {} }) },
      { label: 'antigravity-oauth', value: account({ id: 3, name: 'Antigravity OAuth', platform: 'antigravity', type: 'oauth', credentials: { antigravity_project_id: 'configured-project', model_mapping: { 'gemini-2.5-flash': 'gemini-2.5-flash' } }, extra: {} }) },
      { label: 'grok-oauth', value: account({ id: 5, name: 'Grok OAuth', platform: 'grok', type: 'oauth', credentials: { refresh_token: 'grok-rt', base_url: 'https://api.x.ai/v1', model_mapping: { 'grok-latest': 'grok-4.3' } }, extra: {} }) },
      { label: 'grok-apikey', value: account({ id: 6, name: 'Grok API Key', platform: 'grok', credentials: {}, credentials_status: { has_api_key: true }, concurrency: 2 }) },
      { label: 'anthropic-apikey', value: account({ id: 8, platform: 'anthropic', type: 'apikey', credentials: { api_key: 'sk-ant', base_url: 'https://api.anthropic.com' }, extra: {} }) },
      { label: 'anthropic-oauth', value: account({ id: 9, platform: 'anthropic', type: 'oauth', credentials: { access_token: 'token' }, extra: {} }) },
      { label: 'anthropic-bedrock', value: account({ id: 10, platform: 'anthropic', type: 'bedrock', credentials: { aws_region: 'us-east-1' }, extra: {} }) },
      { label: 'gemini-apikey', value: account({ id: 11, platform: 'gemini', type: 'apikey', credentials: { api_key: 'gemini-key', base_url: 'https://generativelanguage.googleapis.com' }, extra: {} }) },
      { label: 'opencode-zen', value: account({ id: 12, platform: 'opencode_go', type: 'apikey', credentials: { api_key: 'oc-key', account_mode: 'zen' }, extra: {} }) },
      { label: 'zhipu-coding', value: account({ id: 13, platform: 'zhipu', type: 'apikey', credentials: { api_key: 'zhipu-key', account_mode: 'coding', api_protocol: 'anthropic' }, extra: {} }) },
      { label: 'ollama-credits', value: account({ id: 14, platform: 'ollama_cloud', type: 'apikey', credentials: { api_key: 'ollama-key', account_mode: 'ollama_credits', monthly_credit_usd: 60 }, extra: {}, ollama_cloud_usage: { eligible: true } as any }) },
      { label: 'stepfun-plan', value: account({ id: 15, platform: 'stepfun', type: 'apikey', credentials: { api_key: 'step-key', account_mode: 'coding', api_protocol: 'adaptive' }, extra: {} }) },
    ]

    try {
    for (const { label, value } of cases) {
      mocks.update.mockClear()
      mocks.error.mockClear()
      const view = modal(value)
      try {
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
        if (!document.getElementById('edit-account-form')) continue
        await exerciseEditForm(document.getElementById('edit-account-form') as HTMLFormElement, label)
        for (const key of [
          'admin.accounts.opencodeGo.accountMode.zen',
          'admin.accounts.opencodeGo.accountMode.go',
          'admin.accounts.cnProviders.accountMode.payg',
          'admin.accounts.cnProviders.accountMode.coding',
          'admin.accounts.cnProviders.apiProtocol.adaptive',
          'admin.accounts.cnProviders.apiProtocol.anthropic',
          'admin.accounts.cnProviders.apiProtocol.responses',
          'admin.accounts.cnProviders.apiProtocol.chat_completions',
        ]) {
          const button = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((candidate) => candidate.textContent?.includes(key) && !candidate.disabled)
          if (button) {
            await click(button)
            const form = document.getElementById('edit-account-form')
            if (form) await exerciseEditForm(form as HTMLFormElement, label)
          }
        }
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
        expect(mocks.update).not.toHaveBeenCalled()
      } finally {
        view.unmount()
      }
    }
    } finally {
      confirm.mockRestore()
    }
  }, 60000)
})

describe('EditAccountModal submit, validation, and quota-control boundaries', () => {
  const setup = () => controller()

  async function submitAccount(value: any, mutate?: (state: any) => void) {
    mocks.update.mockClear()
    const view = modal(value)
    const state = setup()
    try {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
      if (mutate) await act(async () => { mutate(state); await Promise.resolve() })
      await submit()
    } finally {
      view.unmount()
    }
    return state
  }

  it('validates and submits provider-specific credentials and extras', async () => {
    const zhipu = account({ id: 31, platform: 'zhipu', type: 'apikey', credentials: { api_key: 'zhipu-key', account_mode: 'coding', api_protocol: 'anthropic' }, extra: {} })
    await submitAccount(zhipu, (state) => { state.update({ editZhipuOrganization: 'org-1' }); state.update({ editZhipuProject: 'project-1' })})
    expect(mocks.update.mock.calls.at(-1)![1].credentials).toMatchObject({ zhipu_organization: 'org-1', zhipu_project: 'project-1' })
    await submitAccount(zhipu, (state) => { state.update({ editZhipuOrganization: 'org-only' }); state.update({ editZhipuProject: '' })})
    expect(mocks.update.mock.calls.at(-1)![1].credentials.zhipu_organization).toBe('org-only')
    expect(mocks.update.mock.calls.at(-1)![1].credentials).not.toHaveProperty('zhipu_project')
    await submitAccount(zhipu, (state) => { state.update({ editZhipuOrganization: '' }); state.update({ editZhipuProject: '' })})
    expect(mocks.update.mock.calls.at(-1)![1].credentials).not.toHaveProperty('zhipu_organization')

    const stepfun = account({ id: 32, platform: 'stepfun', type: 'apikey', credentials: { api_key: 'step-key', account_mode: 'coding', api_protocol: 'adaptive' }, extra: {} })
    await submitAccount(stepfun, (state) => { state.update({ editBaseUrl: 'https://api.stepfun.ai/v1' }); state.update({ stepFunUsageQuery: 'manual' })})
    expect(mocks.update.mock.calls.at(-1)![1].credentials).toMatchObject({ region: 'global' })
    expect(mocks.update.mock.calls.at(-1)![1].credentials).not.toHaveProperty('stepfun_usage_query')
    await submitAccount(stepfun, (state) => { state.update({ editBaseUrl: 'https://api.stepfun.com/step_plan/v1' }); state.update({ stepFunUsageQuery: 'manual' })})
    expect(mocks.update.mock.calls.at(-1)![1].credentials).toMatchObject({ region: 'cn', stepfun_usage_query: 'manual' })

    const ollama = account({ id: 33, platform: 'ollama_cloud', type: 'apikey', credentials: { api_key: 'ollama-key', account_mode: 'ollama_credits', monthly_credit_usd: 60 }, extra: {} })
    await submitAccount(ollama, (state) => { state.update({ editOllamaMonthlyCreditUsd: '' })})
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.ollamaCloud.accountMode.monthlyCreditUsdInvalid')
    expect(mocks.update).not.toHaveBeenCalled()
    await submitAccount(ollama, (state) => { state.update({ editOllamaMonthlyCreditUsd: '120' })})
    expect(mocks.update.mock.calls.at(-1)![1].credentials.monthly_credit_usd).toBe(120)

    const openaiKey = account()
    await submitAccount(openaiKey, (state) => {
      state.updateForm({ load_factor: 0 })
      state.update({ poolModeEnabled: true })
      state.update({ poolModeRetryStatusCodesInput: '' })
      state.update({ poolModeRetryCount: 2 })
      state.update({ customErrorCodesEnabled: true })
      state.update({ selectedErrorCodes: [429] })
      state.update({ headerOverrideEnabled: true })
      state.update({ headerOverrideRows: [{ name: 'X-Test', value: '1' }] })
      state.update({ tempUnschedEnabled: true })
      state.update({ tempUnschedRules: [{ error_code: 429, keywords: 'limit', duration_minutes: 5, description: 'rate', scope: 'model' } as any] })
      state.update({ interceptWarmupRequests: true })
    })
    expect(mocks.update.mock.calls.at(-1)![1]).toMatchObject({
      load_factor: 0,
      credentials: {
        pool_mode: true,
        pool_mode_retry_count: 2,
        custom_error_codes_enabled: true,
        custom_error_codes: [429],
        temp_unschedulable_rules: [{ error_code: 429, keywords: ['limit'], duration_minutes: 5, description: 'rate', scope: 'model' }],
        intercept_warmup_requests: true,
      },
    })
    expect(mocks.update.mock.calls.at(-1)![1].credentials).not.toHaveProperty('pool_mode_retry_status_codes')

    await submitAccount(openaiKey, (state) => {
      state.update({ poolModeEnabled: true })
      state.update({ poolModeRetryStatusCodesInput: '429, 500' })
      state.update({ headerOverrideEnabled: true })
      state.update({ headerOverrideRows: [{ name: '', value: '1' }] })
    })
    expect(mocks.error).toHaveBeenLastCalledWith(expect.stringContaining('admin.accounts.headerOverride.'))
    await submitAccount(openaiKey, (state) => { state.update({ tempUnschedEnabled: true }); state.update({ tempUnschedRules: [] })})
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.tempUnschedulable.rulesInvalid')

    const upstream = account({ id: 34, platform: 'antigravity', type: 'upstream', credentials: {}, extra: {} })
    await submitAccount(upstream, (state) => {
      state.update({ editBaseUrl: 'https://upstream.example.test' })
      state.update({ editApiKey: 'upstream-key' })
      state.update({ interceptWarmupRequests: true })
    })
    expect(mocks.update.mock.calls.at(-1)![1].credentials).toMatchObject({ base_url: 'https://upstream.example.test', api_key: 'upstream-key', intercept_warmup_requests: true })
    await submitAccount(upstream, (state) => { state.update({ editBaseUrl: 'https://upstream.example.test' }); state.update({ editApiKey: '' })})
    expect(mocks.update.mock.calls.at(-1)![1].credentials).not.toHaveProperty('api_key')

    const vertexKey = account({ platform: 'gemini', type: 'service_account', credentials: { api_key: 'masked', auth_mode: 'apikey', project_id: 'proj', location: 'us-central1' }, credentials_status: { has_api_key: true }, extra: {} } as any)
    await submitAccount(vertexKey, (state) => { state.update({ editVertexApiKey: '' }); state.update({ editVertexProjectId: 'proj-2' }); state.update({ editVertexLocation: '' })})
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.vertexLocationRequired')
    await submitAccount(vertexKey, (state) => { state.update({ editVertexApiKey: ' new-key ' }); state.update({ editVertexProjectId: 'proj-2' }); state.update({ editVertexLocation: 'global' })})
    expect(mocks.update.mock.calls.at(-1)![1].credentials).toMatchObject({ api_key: 'new-key', project_id: 'proj-2', location: 'global', tier_id: 'vertex' })
    await submitAccount(vertexKey, (state) => { state.update({ editVertexApiKey: 'new-key' }); state.update({ editVertexProjectId: '' }); state.update({ editVertexLocation: 'global' })})
    expect(mocks.update.mock.calls.at(-1)![1].credentials).not.toHaveProperty('project_id')

    const vertexSa = account({
      platform: 'gemini',
      type: 'service_account',
      credentials: {
        service_account_json: '{"type":"service_account","client_email":"sa@example.iam.gserviceaccount.com","private_key":"-----BEGIN PRIVATE KEY-----\\nMIIE\\n-----END PRIVATE KEY-----\\n"}',
        project_id: 'demo-project',
        client_email: 'sa@example.iam.gserviceaccount.com',
        location: 'us-central1',
        tier_id: 'vertex',
      },
      extra: {},
    } as any)
    await submitAccount(vertexSa, (state) => { state.update({ editVertexProjectId: '' })})
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.vertexSaJsonMissingProjectId')
    await submitAccount(vertexSa, (state) => { state.update({ editVertexProjectId: 'proj' }); state.update({ editVertexClientEmail: '' })})
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.vertexSaJsonMissingClientEmail')
    await submitAccount(vertexSa, (state) => { state.update({ editVertexProjectId: 'proj' }); state.update({ editVertexClientEmail: 'sa@example.test' }); state.update({ editVertexLocation: '' })})
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.vertexLocationRequired')
    const vertexSaMissing = account({ platform: 'gemini', type: 'service_account', credentials: { project_id: 'p', client_email: 'e' }, credentials_status: {}, extra: {} } as any)
    await submitAccount(vertexSaMissing, (state) => { state.update({ editVertexProjectId: 'proj' }); state.update({ editVertexClientEmail: 'sa@example.test' }); state.update({ editVertexLocation: 'us-central1' })})
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.vertexSaJsonRequired')
    await submitAccount(vertexSa)
    expect(mocks.update.mock.calls.at(-1)![1].credentials).toMatchObject({ project_id: 'demo-project', client_email: 'sa@example.iam.gserviceaccount.com', location: 'us-central1', tier_id: 'vertex' })

    const bedrock = account({ id: 35, platform: 'anthropic', type: 'bedrock', credentials: { aws_region: 'us-east-1', aws_access_key_id: 'old', aws_secret_access_key: 'secret' }, extra: {} })
    await submitAccount(bedrock, (state) => {
      state.update({ editBedrockRegion: 'eu-west-1' })
      state.update({ editBedrockForceGlobal: false })
      state.update({ editBedrockSecretAccessKey: '' })
      state.update({ editBedrockSessionToken: 'session-token' })
      state.update({ poolModeEnabled: false })
      state.update({ modelRestrictionMode: 'whitelist' })
      state.update({ allowedModels: [] })
    })
    expect(mocks.update.mock.calls.at(-1)![1].credentials).toMatchObject({ aws_region: 'eu-west-1', aws_session_token: 'session-token' })
    expect(mocks.update.mock.calls.at(-1)![1].credentials).not.toHaveProperty('aws_force_global')
    await submitAccount(account({ platform: 'anthropic', type: 'bedrock', credentials: { aws_region: 'us-east-1', auth_mode: 'apikey', api_key: 'masked-key' }, extra: {} } as any), (state) => {
      state.update({ editBedrockApiKeyValue: ' rotated-key ' })
      state.update({ editBedrockForceGlobal: true })
      state.update({ editBedrockRegion: 'us-west-2' })
      state.update({ poolModeEnabled: true })
      state.update({ poolModeRetryStatusCodesInput: '503' })
      state.update({ modelRestrictionMode: 'mapping' })
      state.update({ modelMappings: [{ from: 'b1', to: 'b2' }] })
    })
    expect(mocks.update.mock.calls.at(-1)![1].credentials).toMatchObject({ api_key: 'rotated-key', aws_force_global: 'true', aws_region: 'us-west-2', pool_mode: true, pool_mode_retry_status_codes: [503], model_mapping: { b1: 'b2' } })

    const grok = account({ name: 'Grok OAuth', platform: 'grok', type: 'oauth', credentials: { refresh_token: 'grok-rt', base_url: 'https://api.x.ai/v1', model_mapping: { 'grok-latest': 'grok-4.3' } }, extra: {} })
    await submitAccount(grok, (state) => { state.update({ grokOAuthCustomBaseUrlEnabled: true }); state.update({ grokOAuthBaseUrl: '' })})
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.grokCustomBaseUrl.required')
    await submitAccount(grok, (state) => { state.update({ grokOAuthCustomBaseUrlEnabled: true }); state.update({ grokOAuthBaseUrl: 'file:///bad' })})
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.grokCustomBaseUrl.invalid')
    await submitAccount(grok, (state) => {
      state.update({ grokOAuthCustomBaseUrlEnabled: true })
      state.update({ grokOAuthBaseUrl: 'https://grok.example.test' })
      state.update({ headerOverrideEnabled: true })
      state.update({ headerOverrideRows: [{ name: 'X-Grok', value: '1' }] })
    })
    expect(mocks.update.mock.calls.at(-1)![1].credentials).toMatchObject({ base_url: 'https://grok.example.test' })
    await submitAccount(grok, (state) => { state.update({ grokOAuthCustomBaseUrlEnabled: false })})
    expect(mocks.update.mock.calls.at(-1)![1].credentials).not.toHaveProperty('base_url')

    const antigravity = account({ platform: 'antigravity', type: 'oauth', credentials: { antigravity_project_id: 'configured-project', model_mapping: { 'gemini-2.5-flash': 'gemini-2.5-flash' } }, extra: {} })
    await submitAccount(antigravity, (state) => {
      state.update({ mixedScheduling: true })
      state.update({ allowOverages: true })
      state.update({ antigravityProjectId: 'proj-ag' })
      state.update({ antigravityModelMappings: [{ from: 'a1', to: 'a2' }] })
    })
    expect(mocks.update.mock.calls.at(-1)![1]).toMatchObject({ extra: { mixed_scheduling: true, allow_overages: true }, credentials: { antigravity_project_id: 'proj-ag', model_mapping: { a1: 'a2' } } })
    await submitAccount(antigravity, (state) => {
      state.update({ mixedScheduling: false })
      state.update({ allowOverages: false })
      state.update({ antigravityModelMappings: [] })
    })
    expect(mocks.update.mock.calls.at(-1)![1].extra).toEqual({})

    const anthropicKey = account({ id: 36, platform: 'anthropic', type: 'apikey', credentials: { api_key: 'sk-ant' }, extra: {} })
    await submitAccount(anthropicKey, (state) => {
      state.update({ anthropicPassthroughEnabled: true })
      state.update({ anthropicAPIKeyAuthScheme: 'authorization_bearer' })
      state.update({ webSearchEmulationMode: 'enabled' })
    })
    expect(mocks.update.mock.calls.at(-1)![1].extra).toMatchObject({ anthropic_passthrough: true, anthropic_apikey_auth_scheme: 'authorization_bearer', web_search_emulation: 'enabled' })
    await submitAccount(anthropicKey, (state) => {
      state.update({ anthropicPassthroughEnabled: false })
      state.update({ anthropicAPIKeyAuthScheme: 'x_api_key' })
      state.update({ webSearchEmulationMode: 'default' })
    })
    expect(mocks.update.mock.calls.at(-1)![1].extra).toEqual({})

    const oauthAccount = account({ id: 37, name: 'OpenAI OAuth Parent', type: 'oauth', parent_account_id: null, credentials: { access_token: 'oauth-token' }, extra: {} })
    await submitAccount(oauthAccount, (state) => {
      state.update({ openaiPassthroughEnabled: true })
      state.update({ openaiOAuthSessionSharingEnabled: true })
      state.update({ openaiPassthroughModelFilterEnabled: true })
      state.update({ openaiFlattenNamespacesEnabled: true })
    })
    expect(mocks.update.mock.calls.at(-1)![1].extra).toMatchObject({ openai_passthrough: true, openai_passthrough_model_filter: true, openai_responses_flatten_namespaces: true, openai_oauth_session_policy: { enabled: true } })
    await submitAccount(oauthAccount, (state) => {
      state.update({ openaiPassthroughEnabled: false })
      state.update({ openaiOAuthSessionSharingEnabled: false })
      state.update({ openaiPassthroughModelFilterEnabled: false })
      state.update({ openaiFlattenNamespacesEnabled: false })
    })
    expect(mocks.update.mock.calls.at(-1)![1].extra).not.toHaveProperty('openai_passthrough')
    await submitAccount(account(), (state) => { state.setOpenaiResponsesWebSocketV2Mode('http_bridge')})
    expect(mocks.update.mock.calls.at(-1)![1].extra).toMatchObject({ openai_apikey_responses_websockets_v2_mode: 'http_bridge' })

    await submitAccount(oauthAccount, (state) => { state.update({ editPlanType: 'pro' })})
    expect(mocks.update.mock.calls.at(-1)![1].credentials.plan_type).toBe('pro')
  }, 60000)
})

describe('EditAccountModal template control and CNOAuth boundaries', () => {
  const setup = () => controller()

  it('clicks remaining mapping, error-code, temp-rule, RPM, and compact controls and reloads CNOAuth completions', async () => {
    const value = account({ platform: 'openai', type: 'apikey' })
    const view = modal(value)
    const state = setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const clickText = async (label: string) => {
      const button = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((candidate) => candidate.textContent?.includes(label) && !candidate.disabled)
      if (button) {
        await click(button)
        await act(async () => { await Promise.resolve() })
      }
    }
    try {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
      await clickText('admin.accounts.modelMapping')
      await clickText('admin.accounts.addMapping')
      await act(async () => { state.update({ modelMappings: [{ from: 'm1', to: 'm2' }] })})
      await clickText('admin.accounts.modelWhitelist')
      await clickText('admin.accounts.modelMapping')
      const removeMapping = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.classList.contains('rounded-lg') && button.classList.contains('text-red-500'))
      if (removeMapping) await click(removeMapping)
      const presetAdds = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).filter((button) => (button.textContent || '').trim().startsWith('+'))
      for (const button of presetAdds.slice(0, 2)) await click(button)

      await act(async () => { state.update({ customErrorCodesEnabled: true })})
      await act(async () => { await Promise.resolve() })
      const errorCode = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent?.includes('429'))
      if (errorCode) await click(errorCode)
      const selectedRemove = Array.from(document.querySelectorAll('span')).find((span) => (span.textContent || '').trim().startsWith('429') && span.querySelector('button'))
      if (selectedRemove) await click(selectedRemove.querySelector('button')!)
      const customErrorInput = Array.from(document.querySelectorAll<HTMLInputElement>('input')).find((input) => input.getAttribute('placeholder') === 'admin.accounts.enterErrorCode')
      if (customErrorInput) {
        fireEvent.change(customErrorInput, { target: { value: '418' } })
        const addCode = customErrorInput.parentElement?.querySelector('button')
        if (addCode) await click(addCode)
      }

      await act(async () => { state.update({ tempUnschedEnabled: true })})
      await act(async () => { await Promise.resolve() })
      const tempAdd = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent?.includes('admin.accounts.tempUnschedulable.addRule'))
      if (tempAdd) await click(tempAdd)
      for (const id of ['temp-unsched-scope-model', 'temp-unsched-scope-account']) {
        const scopeButton = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
        if (scopeButton) await click(scopeButton)
      }
      const tempPresets = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).filter((button) => (button.textContent || '').trim().startsWith('+'))
      for (const button of tempPresets.slice(0, 2)) await click(button)
      const moveButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).filter((button) => button.classList.contains('p-1') && !button.disabled)
      for (const button of moveButtons.slice(0, 3)) await click(button)

      await act(async () => { state.update({ openAICompactModelMappings: [{ from: 'c1', to: 'c2' }] })})
      await act(async () => { await Promise.resolve() })
      const compactRemove = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.classList.contains('text-red-500') && button.querySelector('svg'))
      if (compactRemove) await click(compactRemove)
      await clickText('admin.accounts.addMapping')

      await act(async () => { state.update({ rpmLimitEnabled: true })})
      await act(async () => { await Promise.resolve() })
      const strategyTiered = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent?.includes('admin.accounts.quotaControl.rpmLimit.strategyTiered'))
      if (strategyTiered) await click(strategyTiered)
      const strategySticky = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent?.includes('admin.accounts.quotaControl.rpmLimit.strategyStickyExempt'))
      if (strategySticky) await click(strategySticky)
      const umqButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).filter((button) => button.textContent?.includes('admin.accounts.quotaControl.rpmLimit.umqMode'))
      for (const button of umqButtons.slice(0, 2)) await click(button)
      expect(mocks.update).not.toHaveBeenCalled()
    } finally {
      confirm.mockRestore()
      view.unmount()
    }

    const cnAccount = account({ id: 77, platform: 'kimi', type: 'oauth', credentials: { access_token: 'tk' } })
    const onUpdated = vi.fn()
    const cnView = modal(cnAccount, [], onUpdated)
    const cnVm = setup()
    try {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
      await act(async () => { await cnVm.handleCNOAuthCompleted(999) })
      expect(mocks.error).not.toHaveBeenCalled()
      await act(async () => { await cnVm.handleCNOAuthCompleted(77); await Promise.resolve() })
      expect(mocks.success).toHaveBeenLastCalledWith('admin.accounts.accountUpdated')
      expect(onUpdated).toHaveBeenCalledTimes(1)
      mocks.get.mockRejectedValueOnce(new Error('reload failed'))
      await act(async () => { await cnVm.handleCNOAuthCompleted(77); await Promise.resolve() })
      expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.oauth.domestic.reload')
    } finally {
      cnView.unmount()
    }
  }, 60000)
})
