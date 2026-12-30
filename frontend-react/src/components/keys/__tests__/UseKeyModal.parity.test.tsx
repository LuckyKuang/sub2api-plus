import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import UseKeyModal from '../UseKeyModal'

const mocks = vi.hoisted(() => ({
  copy: vi.fn(),
  fetchManifest: vi.fn(),
  nativeGet: vi.fn(),
}))

vi.mock('file-saver', () => ({ saveAs: vi.fn() }))
vi.mock('@/api/codex', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/codex')>(),
  fetchCodexModelsManifest: mocks.fetchManifest,
}))
vi.mock('@/lib/vueCompatServices', () => ({ useClipboard: () => ({ copyToClipboard: mocks.copy }) }))
vi.mock('@/api/client', () => ({ apiClient: { get: mocks.nativeGet } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('i18next', () => ({
  default: {
    t: (key: string) => key,
    resolvedLanguage: 'en',
    language: 'en',
    exists: () => true,
    getResource: () => undefined,
    on: vi.fn(),
    off: vi.fn(),
  },
}))

const flush = () => act(async () => {})
const click = async (element: HTMLElement) => { fireEvent.click(element); await flush() }

function renderModal(props: Record<string, unknown> = {}) {
  return render(<UseKeyModal show apiKey="sk-test" baseUrl="https://example.com/v1" platform="openai" {...props} />)
}
function files() {
  return Array.from(document.querySelectorAll('pre code')).map((node) => ({
    path: node.closest('.surface-subcard')?.querySelector('span')?.textContent ?? '',
    content: node.textContent ?? '',
  }))
}
function tab(name: string) {
  return screen.getByRole('tab', { name })
}
function clientTabs() {
  return within(screen.getByRole('tablist', { name: 'Client' })).getAllByRole('tab')
}
function discoveryFeature(config: string, enabled: boolean) {
  let section = ''
  const declarations: string[] = []
  for (const raw of config.split('\n')) {
    const line = raw.trim()
    if (line.startsWith('[')) section = line
    if (/^api_key_model_discovery\s*=/.test(line)) {
      expect(line).toBe('api_key_model_discovery = true')
      declarations.push(section)
    }
  }
  expect(declarations).toEqual(enabled ? ['[features]'] : [])
}
async function openCatalogMode() {
  const mode = document.querySelector<HTMLElement>('[data-testid="codex-model-catalog-mode"]')!
  await click(mode.querySelector<HTMLElement>('[role="combobox"]')!)
  return mode
}
async function chooseCatalogMode(label: string) {
  const mode = await openCatalogMode()
  await click(await screen.findByRole('option', { name: label }))
  return mode
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.copy.mockResolvedValue(true)
  mocks.fetchManifest.mockResolvedValue({ content: '{"models":[]}', modelCount: 0, responseBytes: 13 })
})

describe('UseKeyModal routed discovery and Claude setup', () => {
  it.each(['anthropic', 'kimi', 'zhipu', 'stepfun', 'opencode_go'])('enables authenticated discovery only in remote mode for %s / codex CLI', async platform => {
    renderModal({ platform, apiKey: `sk-${platform}-test` })
    const clientTab = clientTabs().find(item => item.textContent?.trim() === 'keys.useKeyModal.cliTabs.codexCli')!
    expect(clientTab).toBeDefined()
    await click(clientTab)
    expect(within(screen.getByRole('tablist', { name: 'Client' })).getAllByRole('tab').filter(item => item.getAttribute('aria-selected') === 'true').map(item => item.textContent?.trim())).toEqual(['keys.useKeyModal.cliTabs.codexCli'])
    expect(screen.getByRole('tablist', { name: 'Client' }).parentElement).not.toHaveClass('border-b')
    expect(clientTab).not.toHaveClass('border-b-2')
    for (const shell of ['macOS / Linux', 'Windows']) {
      await click(tab(shell))
      expect(within(screen.getByRole('tablist', { name: 'Tabs' })).getAllByRole('tab').filter(item => item.getAttribute('aria-selected') === 'true').map(item => item.textContent?.trim())).toEqual([shell])
      for (const selection of ['remote', 'file', 'remote']) {
        await chooseCatalogMode(`keys.useKeyModal.codexModelCatalog.${selection === 'remote' ? 'remote' : 'local'}`)
        const config = files().map(file => file.content).find(text => text.includes('[model_providers.'))!
        expect(config).toBeDefined()
        discoveryFeature(config, selection === 'remote')
        expect(config).toContain('base_url = "https://example.com/v1"')
        if (selection === 'remote') {
          expect(config).toContain('model_catalog_url = "https://example.com/v1/models"')
          expect(config).not.toContain('model_catalog_json')
        } else {
          expect(config).toContain('model_catalog_json = "~/.codex/codex-models.json"')
          expect(config).not.toContain('model_catalog_url')
        }
      }
    }
  })

  it('omits the attribution override from every standard Claude Code setup form', async () => {
    renderModal({ platform: 'anthropic', apiKey: 'sk-anthropic-test' })
    for (const [shell, trafficSetting] of [
      ['macOS / Linux', 'export CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1'],
      ['Windows CMD', 'set CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1'],
      ['PowerShell', '$env:CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1'],
    ]) {
      await click(tab(shell))
      const blocks = files().map(file => file.content)
      const allCode = blocks.join('\n')
      const settings = JSON.parse(blocks.find(content => content.includes('"$schema"'))!)
      expect(allCode).not.toContain('CLAUDE_CODE_ATTRIBUTION_HEADER')
      expect(allCode).toContain(trafficSetting)
      expect(settings.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC).toBe('1')
      expect(settings.env).not.toHaveProperty('CLAUDE_CODE_ATTRIBUTION_HEADER')
    }
  })

  it('normalizes OpenAI Codex and Claude base URLs independently', async () => {
    renderModal({ platform: 'openai', baseUrl: 'https://example.com/v1/', allowMessagesDispatch: true })
    const codexConfig = files().map(file => file.content).find(content => content.includes('model_provider = "OpenAI"'))
    expect(codexConfig).toContain('base_url = "https://example.com/v1"')
    const claudeTab = screen.getByRole('tab', { name: 'keys.useKeyModal.cliTabs.claudeCode' })
    await click(claudeTab)
    const claudeConfig = files().map(file => file.content).find(content => content.startsWith('export ANTHROPIC_BASE_URL'))
    expect(claudeConfig).toContain('ANTHROPIC_BASE_URL="https://example.com"')
  })

  it('preserves API Key Mode when switching to OpenAI Codex WebSocket config', async () => {
    renderModal({ platform: 'openai' })
    await click(screen.getByTestId('codex-auth-mode-api-key'))
    await click(screen.getByRole('tab', { name: 'keys.useKeyModal.cliTabs.codexCliWs' }))
    const blocks = files().map(file => file.content)
    const configToml = blocks.find(content => content.includes('supports_websockets = true'))
    expect(configToml).toContain('model_catalog_url = "https://example.com/v1/models"')
    expect(configToml).not.toContain('model_catalog_json')
    expect(screen.getByTestId('codex-auth-mode-api-key')).toHaveAttribute('aria-checked', 'true')
    expect(configToml).toBeDefined()
    expect(configToml).toContain('requires_openai_auth = false')
    expect(configToml!.split('[model_providers.')[0]).toContain('web_search = "live"')
    expect(configToml).toContain('experimental_bearer_token = "sk-test"')
    expect(configToml).toContain('http_headers = { "x-openai-actor-authorization" = "local-image-extension" }')
    expect(configToml).not.toContain('env_key')
    expect(configToml!.split('[features]\n')[1]).toContain('image_generation = true')
    expect(configToml).toContain('supports_websockets = true')
    expect(configToml).toContain('[features]\napi_key_model_discovery = true\nimage_generation = true\nresponses_websockets_v2 = true\ngoals = true')
    expect(blocks).not.toContain('{\n  "OPENAI_API_KEY": "sk-test"\n}')
    expect(document.body.textContent).not.toContain('auth.json')
  })
})

describe('UseKeyModal routed Codex catalog configuration', () => {
  it.each(['anthropic', 'kimi', 'zhipu', 'stepfun', 'opencode_go'])('offers Codex catalog configuration for the %s routed group', async platform => {
    renderModal({ platform, apiKey: `sk-${platform}-test` })
    await click(screen.getByRole('tab', { name: 'keys.useKeyModal.cliTabs.codexCli' }))
    expect(screen.getByTestId('codex-model-catalog')).toBeInTheDocument()
    const config = files().map(file => file.content).find(content => content.includes('[model_providers.sub2api]'))!
    expect(config).toContain('model_catalog_url = "https://example.com/v1/models"')
    expect(config).not.toContain('model_catalog_json')
    expect(config).toContain('base_url = "https://example.com/v1"')
    expect(config).toContain('wire_api = "responses"')
  })
})

describe('UseKeyModal OpenCode configs', () => {
  it('renders GPT-5.4 mini entry in OpenCode config', async () => {
    renderModal({ platform: 'openai' })
    const opencodeTab = screen.getByRole('tab', { name: 'keys.useKeyModal.cliTabs.opencode' })
    await click(opencodeTab)
    const code = document.querySelector('pre code')!
    expect(code.textContent).toContain('"name": "GPT-5.4 Mini"')
    expect(code.textContent).not.toContain('"name": "GPT-5.4 Nano"')
  })

  it('renders GPT-5.6 alias and max variants in OpenCode config', async () => {
    renderModal({ platform: 'openai' })
    await click(screen.getByRole('tab', { name: 'keys.useKeyModal.cliTabs.opencode' }))
    const parsed = JSON.parse(document.querySelector('pre code')!.textContent!)
    const models = parsed.provider.openai.models
    for (const model of ['gpt-5.6', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6-sol', 'gpt-6-luna']) {
      expect(models[model]).toBeDefined()
      expect(models[model].variants).toHaveProperty('max')
      expect(models[model].variants).toHaveProperty('xhigh')
    }
    expect(models['gpt-5.6'].name).toBe('GPT-5.6 (Sol)')
    for (const model of ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.2-astra']) {
      expect(models[model].variants).not.toHaveProperty('none')
      expect(models[model].variants).not.toHaveProperty('minimal')
      expect(models[model].variants).not.toHaveProperty('ultra')
      expect(models[model].variants).not.toHaveProperty('persistent')
      expect(models[model].limit).toEqual({ context: 1050000, output: 128000 })
    }
    expect(models['gpt-6.1-sol'].variants).not.toHaveProperty('none')
    expect(models['gpt-6.1-terra']).toEqual({
      name: 'GPT-6.1 Terra',
      limit: { context: 500000 },
      options: { store: false },
      variants: { low: {}, medium: {}, high: {}, xhigh: {}, max: {} },
    })
    expect(models['gpt-6-sol'].variants).toHaveProperty('none')
    expect(models['gpt-6-luna'].limit).toEqual({ context: 1050000, output: 128000 })
    expect(models).not.toHaveProperty('gpt-6')
    expect(models['gpt-6-astra']).toEqual({
      name: 'GPT-6 Astra',
      limit: { context: 872000, output: 128000 },
      options: { store: false },
      variants: { low: {}, medium: {}, high: {}, xhigh: {}, max: {} },
    })
  })

  it('exports Claude 5.5 and 5.6 models on the Anthropic provider with adaptive defaults', async () => {
    renderModal({ platform: 'anthropic' })
    await click(screen.getByRole('tab', { name: 'keys.useKeyModal.cliTabs.opencode' }))
    const models = JSON.parse(document.querySelector('pre code')!.textContent!).provider.anthropic.models
    for (const id of ['claude-opus-5-6', 'claude-sonnet-5-6']) {
      expect(models[id].limit).toEqual({ context: 1000000, output: 128000 })
      expect(models[id].options).toEqual({ thinking: { type: 'adaptive' }, effort: 'medium' })
      expect(Object.keys(models[id].variants)).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
    }
    expect(models['claude-opus-5-5'].limit).toEqual({ context: 1000000, output: 128000 })
    expect(models['claude-opus-5-5'].options).toEqual({ thinking: { type: 'adaptive' }, effort: 'medium' })
    expect(models['claude-opus-5-5'].variants.xhigh.effort).toBe('xhigh')
    expect(models['claude-opus-5-5'].variants).not.toHaveProperty('none')
    expect(models['claude-sonnet-5-5'].limit).toEqual({ context: 1000000, output: 128000 })
    expect(models['claude-sonnet-5-5'].options).toEqual({ thinking: { type: 'adaptive' }, effort: 'high' })
    expect(models['claude-sonnet-5-5'].variants.xhigh.effort).toBe('xhigh')
    expect(models['claude-sonnet-5-5'].variants).not.toHaveProperty('none')
  })

  it.each([
    ['claude-fable-5-2', 'Claude Fable 5.2'],
    ['claude-mythos-5-2', 'Claude Mythos 5.2'],
  ])('exports %s on Anthropic with adaptive thinking and all supported effort levels', async (model, name) => {
    renderModal({ platform: 'anthropic' })
    await click(screen.getByRole('tab', { name: 'keys.useKeyModal.cliTabs.opencode' }))
    const config = JSON.parse(document.querySelector('pre code')!.textContent!).provider.anthropic.models[model]
    expect(config.name).toBe(name)
    expect(config.limit).toEqual({ context: 1000000, output: 128000 })
    expect(config.modalities).toEqual({ input: ['text', 'image', 'pdf'], output: ['text'] })
    expect(config.options).toEqual({ thinking: { type: 'adaptive' }, effort: 'high' })
    expect(config.variants).toEqual({
      low: { effort: 'low' },
      medium: { effort: 'medium' },
      high: { effort: 'high' },
      xhigh: { effort: 'xhigh' },
      max: { effort: 'max' },
    })
  })

  it('renders Claude Fable 5 OpenCode config with adaptive thinking', async () => {
    renderModal({ platform: 'antigravity' })
    await click(screen.getByRole('tab', { name: 'keys.useKeyModal.cliTabs.opencode' }))
    const claudeConfig = files().map(file => file.content).find(content => content.includes('"antigravity-claude"'))!
    expect(claudeConfig).toBeDefined()
    const parsed = JSON.parse(claudeConfig)
    expect(parsed.provider['antigravity-claude'].models).not.toHaveProperty('claude-fable-5-2')
    expect(parsed.provider['antigravity-claude'].models).not.toHaveProperty('claude-mythos-5-2')
    const fable51 = parsed.provider['antigravity-claude'].models['claude-fable-5-1']
    const fable = parsed.provider['antigravity-claude'].models['claude-fable-5']
    expect(fable51.name).toBe('Claude Fable 5.1')
    expect(fable51.limit).toEqual({ context: 1048576, output: 128000 })
    expect(fable51.options.thinking).toEqual({ type: 'adaptive' })
    expect(fable51.options.thinking).not.toHaveProperty('budgetTokens')
    expect(fable.name).toBe('Claude Fable 5')
    expect(fable.limit).toEqual({ context: 1048576, output: 128000 })
    expect(fable.options.thinking).toEqual({ type: 'adaptive' })
    expect(fable.options.thinking).not.toHaveProperty('budgetTokens')
  })
})

describe('UseKeyModal Composite endpoint and catalog boundaries', () => {
  it('shows every converted model and keeps a saved Composite endpoint read-only', async () => {
    const endpoints = ['/v1/responses', '/v1/messages']
    mocks.nativeGet.mockResolvedValue({ data: { endpoints, conversion_endpoints: endpoints, models: [
      { name: 'gpt-6.1-sol', platform: 'openai', endpoints: ['/v1/responses'], conversion_endpoints: endpoints },
      { name: 'claude-opus-5-5', platform: 'anthropic', endpoints: ['/v1/messages'], conversion_endpoints: endpoints },
    ] } })
    renderModal({ platform: 'composite', apiKey: 'sk-composite-test', groupId: 99, conversionEnabled: true, defaultClient: 'codex', defaultEndpoint: '/v1/responses' })
    await waitFor(() => expect(mocks.nativeGet).toHaveBeenCalledWith('/groups/99/native-access', expect.objectContaining({ signal: expect.any(AbortSignal) })))
    await waitFor(() => expect(document.querySelector('ul')?.textContent).toContain('gpt-6.1-sol'))
    expect(document.querySelector('pre')!.textContent).toContain('base_url = "https://example.com/v1"')
    expect(document.querySelector('pre')!.textContent).toContain('wire_api = "responses"')
    expect(document.querySelector('ul')!.textContent).toContain('claude-opus-5-5')
    expect(document.querySelector('[data-testid="composite-conversion-toggle"]')).toBeNull()
    const triggers = Array.from(document.querySelectorAll('[data-testid="native-access"] .select-trigger'))
    expect(triggers.length).toBeGreaterThan(0)
    expect(triggers.every(trigger => trigger.getAttribute('aria-disabled') === 'true')).toBe(true)
  })

  it.each([1024 * 1024 - 1, 1024 * 1024])('uses file mode only when the manifest exceeds the remote byte limit (%s bytes)', async responseBytes => {
    mocks.fetchManifest.mockResolvedValue({ content: JSON.stringify({ models: [{ slug: 'gpt-5.5' }] }), modelCount: 1, responseBytes })
    renderModal({ platform: 'openai' })
    await click(screen.getByTestId('codex-model-catalog-fetch'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'keys.useKeyModal.codexModelCatalog.download' })).toBeInTheDocument())
    const mode = document.querySelector<HTMLElement>('[data-testid="codex-model-catalog-mode"]')!
    expect(mode.textContent).toContain('keys.useKeyModal.codexModelCatalog.remote')
    await click(mode.querySelector<HTMLElement>('[role="combobox"]')!)
    const remoteOption = await screen.findByRole('option', { name: 'keys.useKeyModal.codexModelCatalog.remote' })
    expect(remoteOption).not.toHaveAttribute('aria-disabled', 'true')
    const config = files().map(file => file.content).find(content => content.includes('model_provider = "OpenAI"'))!
    expect(config).toContain('model_catalog_url = "https://example.com/v1/models"')
    expect(config).not.toContain('model_catalog_json')
  })

  it('generates only config keys supported by current Codex clients', async () => {
    const first = renderModal({ platform: 'openai' })
    for (const transport of ['keys.useKeyModal.cliTabs.codexCli', 'keys.useKeyModal.cliTabs.codexCliWs']) {
      await click(screen.getByRole('tab', { name: transport }))
      const configToml = files().map(file => file.content).find(content => content.includes('model_provider = "OpenAI"'))!
      expect(configToml).not.toContain('disable_response_storage')
      expect(configToml).not.toContain('windows_wsl_setup_acknowledged')
      expect(configToml).not.toMatch(/^network_access = "enabled"$/m)
      expect(configToml).toContain('[sandbox_workspace_write]\nnetwork_access = true')
    }
    first.unmount()
    const view = renderModal({ platform: 'deepseek' })
    await click(screen.getByRole('tab', { name: 'keys.useKeyModal.cliTabs.codexCli' }))
    const routedConfig = files().map(file => file.content).find(content => content.includes('[model_providers.sub2api]'))!
    expect(routedConfig).not.toContain('disable_response_storage')
    expect(routedConfig).not.toContain('windows_wsl_setup_acknowledged')
    expect(routedConfig).not.toMatch(/^network_access = "enabled"$/m)
    view.unmount()
  })
})
