import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { saveAs } from 'file-saver'
import UseKeyModal from '../UseKeyModal'

const mocks = vi.hoisted(() => ({
  copy: vi.fn(),
  fetchManifest: vi.fn(),
}))

vi.mock('file-saver', () => ({ saveAs: vi.fn() }))
vi.mock('@/api/codex', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/codex')>(),
  fetchCodexModelsManifest: mocks.fetchManifest,
}))
vi.mock('@/lib/vueCompatServices', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/vueCompatServices')>(),
  useClipboard: () => ({ copyToClipboard: mocks.copy }),
}))
vi.mock('@/components/keys/NativeAccessFields', () => ({
  default: (props: Record<string, any>) => <div data-testid="native-access-mock" data-endpoint={props.endpoint} data-client={props.client} data-conversion={String(props.conversionEnabled)} data-aggregate={props.aggregateKeyId} data-group={props.groupId}>
    <button type="button" onClick={() => props.onUpdateEndpoint('/v1/responses')}>update endpoint</button>
  </div>,
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('i18next', () => ({
  default: {
    t: (key: string) => key,
    resolvedLanguage: 'en',
    language: 'en',
    exists: () => true,
    getResource: () => undefined,
  },
}))

const flush = () => act(async () => {})
const click = async (element: HTMLElement) => { fireEvent.click(element); await flush() }

function renderModal(props: Record<string, unknown> = {}) {
  return render(<UseKeyModal show apiKey="sk-test" baseUrl="https://api.example.com" platform="openai" {...props} />)
}
function files() {
  return Array.from(document.querySelectorAll('pre code')).map((node) => ({ path: node.closest('.surface-subcard')?.querySelector('span')?.textContent ?? '', content: node.textContent ?? '' }))
}
function tab(name: string) {
  return screen.getByRole('tab', { name })
}
function clientTabs() {
  return within(screen.getByRole('tablist', { name: 'Client' })).getAllByRole('tab')
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.copy.mockResolvedValue(true)
})

describe('UseKeyModal platform configuration surfaces', () => {
  // Boundary: missing group or composite/aggregate keys show the correct alternative surface.
  it('shows the no-group warning, close event, and native access fields for composite or aggregate keys', async () => {
    const onClose = vi.fn()
    const first = render(<UseKeyModal show apiKey="sk" baseUrl="https://api" platform={null} onClose={onClose} />)
    expect(screen.getByText('keys.useKeyModal.noGroupTitle')).toBeInTheDocument()
    expect(screen.getByText('keys.useKeyModal.noGroupDescription')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'common.close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    first.unmount()

    const view = renderModal({ platform: 'composite', aggregateKeyId: 12, groupId: 34, conversionEnabled: true, defaultClient: 'codex', apiKey: 'aggregate-key' })
    expect(screen.getByText('keys.aggregateUsageHint')).toBeInTheDocument()
    const native = screen.getByTestId('native-access-mock')
    expect(native).toHaveAttribute('data-aggregate', '12')
    expect(native).toHaveAttribute('data-group', '34')
    expect(native).toHaveAttribute('data-client', 'codex')
    expect(native).toHaveAttribute('data-conversion', 'true')
    await click(screen.getByRole('button', { name: 'update endpoint' }))
    await waitFor(() => expect(screen.getByTestId('native-access-mock')).toHaveAttribute('data-endpoint', '/v1/responses'))
    view.unmount()
  })

  // Success: OpenAI exposes Codex/WS/Claude/OpenCode clients, transport hints, auth modes and shell files.
  it('switches OpenAI client and shell tabs with auth modes and generated files', async () => {
    renderModal({ platform: 'openai', allowMessagesDispatch: true, baseUrl: 'https://api.example.com/v1/' })
    expect(clientTabs().map((node) => node.textContent?.trim())).toEqual([
      'keys.useKeyModal.cliTabs.codexCli', 'keys.useKeyModal.cliTabs.codexCliWs', 'keys.useKeyModal.cliTabs.claudeCode', 'keys.useKeyModal.cliTabs.opencode',
    ])
    expect(screen.getByTestId('codex-transport-hint')).toHaveTextContent('keys.useKeyModal.openai.httpTransportHint')
    expect(files()[0]!.path).toBe('~/.codex/config.toml')
    expect(files()[0]!.content).toContain('model_catalog_url = "https://api.example.com/v1/models"')
    expect(files()[0]!.content).toContain('image_generation = true')
    await click(screen.getByTestId('codex-auth-mode-legacy'))
    expect(files().map((file) => file.path)).toContain('~/.codex/auth.json')
    expect(files()[0]!.content).toContain('requires_openai_auth = true')
    await click(screen.getByTestId('codex-auth-mode-api-key'))
    expect(files()[0]!.content).toContain('experimental_bearer_token = "sk-test"')

    await click(tab('Windows'))
    expect(files()[0]!.path).toBe('%userprofile%\\.codex/config.toml')
    expect(screen.getByText('keys.useKeyModal.openai.noteWindows')).toBeInTheDocument()
    await click(tab('keys.useKeyModal.cliTabs.codexCliWs'))
    expect(screen.getByTestId('codex-transport-hint')).toHaveTextContent('keys.useKeyModal.openai.wsTransportHint')
    expect(files()[0]!.content).toContain('supports_websockets = true')
    await click(tab('keys.useKeyModal.cliTabs.claudeCode'))
    expect(screen.getByText('keys.useKeyModal.description')).toBeInTheDocument()
    expect(screen.getByText('keys.useKeyModal.note')).toBeInTheDocument()
    expect(files()[1]!.path).toBe('~/.claude/settings.json')
    await click(tab('Windows CMD'))
    expect(files()[0]!.path).toBe('Command Prompt')
    expect(files()[0]!.content).toContain('set ANTHROPIC_BASE_URL=')
    expect(files()[1]!.path).toBe('%USERPROFILE%\\.claude\\settings.json')
    await click(tab('PowerShell'))
    expect(files()[0]!.path).toBe('PowerShell')
    expect(files()[0]!.content).toContain('$env:ANTHROPIC_AUTH_TOKEN="sk-test"')
    await click(tab('keys.useKeyModal.cliTabs.opencode'))
    expect(screen.queryByText('keys.useKeyModal.note')).not.toBeInTheDocument()
    const opencode = JSON.parse(files()[0]!.content)
    expect(opencode.provider.openai.options.baseURL).toBe('https://api.example.com/v1')
    expect(opencode.agent.build.options.store).toBe(false)
  })

  // Success: Claude-code-only restricts the platform to Claude and uses the base URL directly.
  it('restricts claudeCodeOnly groups to the Claude client', async () => {
    renderModal({ platform: 'openai', claudeCodeOnly: true, baseUrl: 'https://api.example.com' })
    expect(clientTabs().map((node) => node.textContent?.trim())).toEqual(['keys.useKeyModal.cliTabs.claudeCode'])
    expect(files()[0]!.path).toBe('Terminal')
    expect(files()[0]!.content).toContain('export ANTHROPIC_BASE_URL="https://api.example.com"')
    expect(screen.getByText('keys.useKeyModal.description')).toBeInTheDocument()
  })

  // Success: Gemini and Antigravity clients generate their own CLI, routed Codex and OpenCode configs.
  it('generates Gemini and Antigravity client files across shell and OpenCode modes', async () => {
    const view = renderModal({ platform: 'gemini', baseUrl: 'https://api.example.com/v1beta/' })
    expect(clientTabs().slice(0, 3).map((node) => node.textContent?.trim())).toEqual([
      'keys.useKeyModal.cliTabs.geminiCli', 'keys.useKeyModal.cliTabs.codexCli', 'keys.useKeyModal.cliTabs.opencode',
    ])
    expect(files()[0]!.path).toBe('Terminal')
    expect(files()[0]!.content).toContain('export GOOGLE_GEMINI_BASE_URL="https://api.example.com/v1beta/"')
    await click(tab('Windows CMD'))
    expect(files()[0]!.path).toBe('Command Prompt')
    expect(files()[0]!.content).toContain('set GEMINI_MODEL=gemini-2.0-flash')
    await click(tab('PowerShell'))
    expect(files()[0]!.path).toBe('PowerShell')
    expect(files()[0]!.content).toContain('$env:GEMINI_API_KEY="sk-test"')
    await click(tab('keys.useKeyModal.cliTabs.codexCli'))
    expect(screen.getByText('keys.useKeyModal.routedCodex.description')).toBeInTheDocument()
    expect(screen.getByText('keys.useKeyModal.routedCodex.note')).toBeInTheDocument()
    expect(files().map((file) => file.path)).toEqual(['Terminal', '~/.codex/config.toml'])
    expect(files()[1]!.content).toContain('Sub2API Plus Gemini')
    await click(tab('Windows'))
    expect(files()[0]!.path).toBe('PowerShell')
    expect(files()[1]!.path).toBe('%userprofile%\\.codex\\config.toml')
    await click(tab('keys.useKeyModal.cliTabs.opencode'))
    expect(JSON.parse(files()[0]!.content).provider.gemini.npm).toBe('@ai-sdk/google')
    view.unmount()

    const antigravity = renderModal({ platform: 'antigravity', baseUrl: 'https://api.example.com' })
    await click(tab('keys.useKeyModal.cliTabs.claudeCode'))
    expect(files()[0]!.path).toBe('Terminal')
    expect(files()[0]!.content).toContain('export ANTHROPIC_BASE_URL="https://api.example.com/antigravity"')
    expect(screen.getByText('keys.useKeyModal.antigravity.claudeNote')).toBeInTheDocument()
    await click(tab('keys.useKeyModal.cliTabs.geminiCli'))
    expect(files()[0]!.content).toContain('GOOGLE_GEMINI_BASE_URL="https://api.example.com/antigravity"')
    expect(screen.getByText('keys.useKeyModal.antigravity.geminiNote')).toBeInTheDocument()
    await click(tab('keys.useKeyModal.cliTabs.codexCli'))
    expect(files()[0]!.content).toContain('export SUB2API_API_KEY="sk-test"')
    expect(files()[1]!.content).toContain('Sub2API Plus Antigravity')
    await click(tab('keys.useKeyModal.cliTabs.opencode'))
    const opencodeFiles = files()
    expect(opencodeFiles).toHaveLength(2)
    expect(opencodeFiles[0]!.path).toBe('opencode.json (Claude)')
    expect(JSON.parse(opencodeFiles[0]!.content).provider['antigravity-claude'].npm).toBe('@ai-sdk/anthropic')
    expect(JSON.parse(opencodeFiles[1]!.content).provider['antigravity-gemini'].npm).toBe('@ai-sdk/google')
    antigravity.unmount()
  })

  // Success: Grok clients generate CLI, Claude, Codex and OpenCode files with OS-specific paths.
  it('generates Grok CLI, Claude, Codex and OpenCode files across shells', async () => {
    const view = renderModal({ platform: 'grok', baseUrl: 'https://api.example.com/' })
    expect(clientTabs().slice(0, 4).map((node) => node.textContent?.trim())).toEqual([
      'keys.useKeyModal.cliTabs.grokCli', 'keys.useKeyModal.cliTabs.claudeCode', 'keys.useKeyModal.cliTabs.codexCli', 'keys.useKeyModal.cliTabs.opencode',
    ])
    expect(files()[0]!.path).toBe('Terminal')
    expect(files()[0]!.content).toContain('export GROK_MODELS_BASE_URL="https://api.example.com/v1"')
    expect(files()[1]!.path).toBe('~/.grok/config.toml')
    await click(tab('Windows'))
    expect(files()[0]!.path).toBe('PowerShell')
    expect(files()[1]!.path).toBe('%userprofile%\\.grok\\config.toml')
    expect(screen.getByText('keys.useKeyModal.grok.noteWindows')).toBeInTheDocument()
    await click(tab('keys.useKeyModal.cliTabs.claudeCode'))
    expect(screen.getByText('keys.useKeyModal.grok.claudeDescription')).toBeInTheDocument()
    expect(screen.getByText('keys.useKeyModal.grok.claudeNote')).toBeInTheDocument()
    expect(files()[1]!.path).toBe('~/.claude/settings.json')
    await click(tab('Windows CMD'))
    expect(files()[0]!.path).toBe('Command Prompt')
    expect(files()[0]!.content).toContain('set ANTHROPIC_MODEL=grok-4.5')
    expect(files()[1]!.path).toBe('%USERPROFILE%\\.claude\\settings.json')
    await click(tab('PowerShell'))
    expect(files()[0]!.path).toBe('PowerShell')
    expect(files()[0]!.content).toContain('$env:ANTHROPIC_AUTH_TOKEN="sk-test"')
    await click(tab('keys.useKeyModal.cliTabs.codexCli'))
    expect(screen.getByText('keys.useKeyModal.grok.codexDescription')).toBeInTheDocument()
    expect(screen.getByText('keys.useKeyModal.grok.codexNote')).toBeInTheDocument()
    expect(files()[1]!.content).toContain('Sub2API Plus Grok')
    await click(tab('Windows'))
    expect(files()[0]!.path).toBe('PowerShell')
    expect(files()[1]!.path).toBe('%userprofile%\\.codex\\config.toml')
    expect(screen.getByText('keys.useKeyModal.grok.codexNoteWindows')).toBeInTheDocument()
    await click(tab('keys.useKeyModal.cliTabs.opencode'))
    expect(JSON.parse(files()[0]!.content).provider.grok.npm).toBe('@ai-sdk/openai-compatible')
    view.unmount()
  })

  // Success: DeepSeek, MiniMax, TypeSafe and generic platforms expose routed Codex and shell outputs.
  it('generates DeepSeek, MiniMax, TypeSafe and generic platform configurations', async () => {
    const deepseek = renderModal({ platform: 'deepseek' })
    expect(screen.getByText('keys.useKeyModal.deepseek.description')).toBeInTheDocument()
    expect(files()[0]!.content).toContain('export ANTHROPIC_BASE_URL="https://api.example.com"')
    await click(tab('keys.useKeyModal.cliTabs.codexCli'))
    expect(screen.getByText('keys.useKeyModal.deepseek.codexDescription')).toBeInTheDocument()
    expect(screen.getByText('keys.useKeyModal.deepseek.codexNote')).toBeInTheDocument()
    expect(files()[1]!.content).toContain('Sub2API Plus DeepSeek')
    await click(tab('keys.useKeyModal.cliTabs.opencode'))
    expect(JSON.parse(files()[0]!.content).provider.openai.options.baseURL).toBe('https://api.example.com/v1')
    deepseek.unmount()

    const minimax = renderModal({ platform: 'minimax' })
    expect(screen.getByText('keys.useKeyModal.minimax.description')).toBeInTheDocument()
    await click(tab('keys.useKeyModal.cliTabs.codexCli'))
    expect(screen.getByText('keys.useKeyModal.minimax.codexDescription')).toBeInTheDocument()
    expect(screen.getByText('keys.useKeyModal.minimax.codexNote')).toBeInTheDocument()
    expect(files()[1]!.content).toContain('Sub2API Plus MiniMax')
    minimax.unmount()

    const typesafe = renderModal({ platform: 'typesafe' })
    expect(clientTabs().map((node) => node.textContent?.trim())).toEqual(['keys.useKeyModal.cliTabs.systemOne'])
    expect(screen.getAllByRole('tab').map((node) => node.textContent?.trim())).toEqual(expect.arrayContaining(['macOS / Linux', 'Windows CMD', 'PowerShell']))
    expect(screen.getByText('keys.useKeyModal.typesafe.description')).toBeInTheDocument()
    expect(screen.getByText('keys.useKeyModal.typesafe.note')).toBeInTheDocument()
    expect(files()[0]!.path).toBe('Terminal')
    expect(files()[0]!.content).toContain('curl -X POST "https://api.example.com/v1/systemone"')
    await click(tab('Windows CMD'))
    expect(files()[0]!.path).toBe('Command Prompt')
    expect(files()[0]!.content).toContain('curl -X POST "https://api.example.com/v1/systemone" ^')
    await click(tab('PowerShell'))
    expect(files()[0]!.path).toBe('PowerShell')
    expect(files()[0]!.content).toContain('Invoke-RestMethod -Method Post')
    typesafe.unmount()

    const generic = renderModal({ platform: 'anthropic' })
    expect(screen.getByText('keys.useKeyModal.description')).toBeInTheDocument()
    expect(screen.getByText('keys.useKeyModal.note')).toBeInTheDocument()
    await click(tab('keys.useKeyModal.cliTabs.codexCli'))
    expect(screen.getByText('keys.useKeyModal.routedCodex.description')).toBeInTheDocument()
    expect(files()[1]!.content).toContain('Sub2API Plus Anthropic')
    await click(tab('keys.useKeyModal.cliTabs.opencode'))
    expect(JSON.parse(files()[0]!.content).provider.anthropic.npm).toBe('@ai-sdk/anthropic')
    generic.unmount()
  })

  // Success: copying a file updates the copied state and clipboard receives the active content.
  it('copies the active file content and emits the copied message', async () => {
    renderModal({ platform: 'anthropic', claudeCodeOnly: true })
    await click(screen.getAllByRole('button', { name: 'keys.useKeyModal.copy' })[0]!)
    expect(mocks.copy).toHaveBeenCalledWith(expect.stringContaining('ANTHROPIC_BASE_URL'), 'keys.copied')
    expect(screen.getAllByRole('button', { name: 'keys.useKeyModal.copied' })[0]).toBeInTheDocument()
  })
})

describe('UseKeyModal Codex model catalog', () => {
  // Success: fetching a manifest enables download, selection falls back to the first catalog model and supports local mode.
  it('loads a catalog, downloads it, and switches between remote and local catalog modes', async () => {
    mocks.fetchManifest.mockResolvedValueOnce({ content: '{"models":[{"slug":"catalog-model","default_reasoning_level":"high","supported_reasoning_levels":[{"effort":"high"}]}]}', modelCount: 1, responseBytes: 128 })
    renderModal({ platform: 'openai' })
    await click(screen.getByTestId('codex-model-catalog-fetch'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'keys.useKeyModal.codexModelCatalog.download' })).toBeInTheDocument())
    expect(screen.getByText('keys.useKeyModal.codexModelCatalog.modelsCount')).toBeInTheDocument()
    expect(files()[0]!.content).toContain('model = "catalog-model"')
    expect(files()[0]!.content).toContain('model_reasoning_effort = "high"')
    await click(screen.getByRole('button', { name: 'keys.useKeyModal.codexModelCatalog.download' }))
    expect(saveAs).toHaveBeenCalledTimes(1)
    expect(saveAs).toHaveBeenCalledWith(expect.any(Blob), 'codex-models.json')

    await click(screen.getByTestId('codex-model-catalog-mode').querySelector('[role="combobox"]')!)
    await click(await screen.findByRole('option', { name: 'keys.useKeyModal.codexModelCatalog.local' }))
    expect(files()[0]!.content).toContain('model_catalog_json = "~/.codex/codex-models.json"')
    expect(files()[0]!.content).not.toContain('model_catalog_url =')
    expect(screen.getByText('~/.codex/codex-models.json')).toBeInTheDocument()
    await click(tab('Windows'))
    expect(screen.getByText('%userprofile%\\.codex\\codex-models.json')).toBeInTheDocument()
    await click(screen.getByTestId('codex-model-catalog-mode').querySelector('[role="combobox"]')!)
    await click(await screen.findByRole('option', { name: 'keys.useKeyModal.codexModelCatalog.remote' }))
    expect(files()[0]!.content).toContain('model_catalog_url =')
  })

  // Boundary: oversized manifests force local mode and disable the remote option.
  it('forces local mode for oversized manifests and disables remote selection', async () => {
    mocks.fetchManifest.mockResolvedValueOnce({ content: '{"models":[]}', modelCount: 0, responseBytes: 2 * 1024 * 1024 })
    renderModal({ platform: 'openai', baseUrl: 'https://api.example.com/codex' })
    await click(screen.getByTestId('codex-model-catalog-fetch'))
    await waitFor(() => expect(screen.getByText('keys.useKeyModal.codexModelCatalog.oversized')).toBeInTheDocument())
    expect(files()[0]!.content).toContain('model_catalog_json = "~/.codex/codex-models.json"')
    expect(screen.getByText('~/.codex/codex-models.json')).toBeInTheDocument()
    await click(screen.getByTestId('codex-model-catalog-mode').querySelector('[role="combobox"]')!)
    expect(await screen.findByRole('option', { name: 'keys.useKeyModal.codexModelCatalog.remote' })).toHaveAttribute('aria-disabled', 'true')
  })

  // Failure + boundary: string errors show retry and empty manifest content cannot be downloaded.
  it('shows retry after non-object fetch failures and skips exporting empty manifests', async () => {
    mocks.fetchManifest.mockRejectedValueOnce('network down')
    const first = renderModal({ platform: 'openai' })
    await click(screen.getByTestId('codex-model-catalog-fetch'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'keys.useKeyModal.codexModelCatalog.retry' })).toBeInTheDocument())
    expect(screen.getByText('keys.useKeyModal.codexModelCatalog.errorDescription')).toBeInTheDocument()
    first.unmount()

    mocks.fetchManifest.mockResolvedValueOnce({ content: '', modelCount: 0, responseBytes: 0 })
    renderModal({ platform: 'openai' })
    await click(screen.getByTestId('codex-model-catalog-fetch'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'keys.useKeyModal.codexModelCatalog.download' })).toBeInTheDocument())
    saveAs.mockClear()
    await click(screen.getByRole('button', { name: 'keys.useKeyModal.codexModelCatalog.download' }))
    expect(saveAs).not.toHaveBeenCalled()
  })

  // Boundary: OpenAI WS and routed Codex clients share catalog mode and local path rules.
  it('applies remote and local catalog settings to WS and routed Codex configs', async () => {
    const first = renderModal({ platform: 'openai', allowMessagesDispatch: true })
    await click(tab('keys.useKeyModal.cliTabs.codexCliWs'))
    expect(files()[0]!.content).toContain('responses_websockets_v2 = true')
    expect(files()[0]!.content).toContain('model_catalog_url =')
    first.unmount()

    const second = renderModal({ platform: 'deepseek' })
    await click(tab('keys.useKeyModal.cliTabs.codexCli'))
    expect(files()[1]!.content).toContain('model = "deepseek-v4-pro"')
    expect(files()[1]!.content).toContain('api_key_model_discovery = true')
    await click(screen.getByTestId('codex-model-catalog-mode').querySelector('[role="combobox"]')!)
    await click(await screen.findByRole('option', { name: 'keys.useKeyModal.codexModelCatalog.local' }))
    expect(files()[1]!.content).toContain('model_catalog_json = "~/.codex/codex-models.json"')
    second.unmount()
  })
})
