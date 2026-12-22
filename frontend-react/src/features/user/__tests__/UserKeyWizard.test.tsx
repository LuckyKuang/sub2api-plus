import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { UseKeyWizard } from '../components/UserKeyWizard'
import { deferred, renderUser, testKey } from './helpers'

const mocks = vi.hoisted(() => ({ manifest: vi.fn(), save: vi.fn() }))
vi.mock('@/api/codex', () => ({ buildCodexModelCatalogUrl: (base: string) => `${base || 'https://api.example.com'}/v1/models`, fetchCodexModelsManifest: mocks.manifest }))
vi.mock('file-saver', () => ({ saveAs: mocks.save }))

beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } }) })

describe('UseKeyWizard requirement scenarios', () => {
  it('renders Codex HTTP and WebSocket OS variants, auth files and live-search configuration', async () => {
    const u = userEvent.setup()
    await renderUser(<UseKeyWizard apiKey={testKey} baseUrl="https://api.example.com" onClose={() => undefined} />)
    expect(screen.getByText('~/.codex/config.toml')).toBeInTheDocument()
    expect(screen.getByText(/web_search = "live"/)).toHaveTextContent('requires_openai_auth = false')
    await u.click(screen.getByRole('tab', { name: 'Windows' }))
    expect(screen.getByText('%userprofile%\\.codex\\config.toml')).toBeInTheDocument()
    await u.click(screen.getByRole('tab', { name: 'Codex CLI (WebSocket)' }))
    await u.click(screen.getByRole('tab', { name: 'Windows' }))
    expect(screen.getByText(/supports_websockets = true/)).toHaveTextContent('responses_websockets_v2 = true')
    expect(screen.getByTestId('codex-transport-hint')).toHaveTextContent('WebSocket')
    await u.click(screen.getByRole('radio', { name: 'Compatibility mode' }))
    expect(screen.getByText((_, element) => element?.tagName === 'SPAN' && element.textContent === String.raw`%userprofile%\.codex\auth.json`)).toBeInTheDocument()
    expect(screen.getByText(/supports_websockets = true/)).toHaveTextContent('requires_openai_auth = true')
  })

  it('fetches a catalog once on demand, selects its model and downloads the exact manifest', async () => {
    mocks.manifest.mockResolvedValue({ content: JSON.stringify({ models: [{ slug: 'catalog-model', default_reasoning_level: 'high', supported_reasoning_levels: [{ effort: 'high' }] }] }), modelCount: 1, responseBytes: 120 })
    const u = userEvent.setup()
    await renderUser(<UseKeyWizard apiKey={testKey} baseUrl="https://api.example.com" onClose={() => undefined} />)
    expect(mocks.manifest).not.toHaveBeenCalled()
    await u.click(screen.getByTestId('codex-model-catalog-fetch'))
    expect(await screen.findByText('1 models ready to download')).toBeInTheDocument()
    expect(screen.getByText(/model = "catalog-model"/)).toHaveTextContent('model_reasoning_effort = "high"')
    await u.click(screen.getByRole('button', { name: 'Download catalog' }))
    expect(mocks.save).toHaveBeenCalledWith(expect.any(Blob), 'codex-models.json')
    expect(mocks.manifest).toHaveBeenCalledTimes(1)
  })

  it('reports catalog failures, retries explicitly, and forces local mode above the 1 MiB boundary', async () => {
    mocks.manifest.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ content: '{"models":[]}', modelCount: 0, responseBytes: 1024 * 1024 + 1 })
    const u = userEvent.setup()
    await renderUser(<UseKeyWizard apiKey={testKey} baseUrl="https://api.example.com" onClose={() => undefined} />)
    await u.click(screen.getByTestId('codex-model-catalog-fetch'))
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be fetched')
    expect(mocks.manifest).toHaveBeenCalledTimes(1)
    await u.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('0 models ready to download')).toBeInTheDocument()
    expect(screen.getByText(/exceeds the 1 MiB/)).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Catalog source' })).toHaveTextContent('Local file')
    expect(screen.getByText(/model_catalog_json = "~\/\.codex\/codex-models.json"/)).toBeInTheDocument()
  })

  it('aborts catalog work on close and ignores a late response', async () => {
    const pending = deferred<Awaited<ReturnType<typeof mocks.manifest>>>()
    mocks.manifest.mockReturnValue(pending.promise)
    const u = userEvent.setup()
    const view = await renderUser(<UseKeyWizard apiKey={testKey} baseUrl="https://api.example.com" onClose={() => undefined} />)
    await u.click(screen.getByTestId('codex-model-catalog-fetch'))
    expect(mocks.manifest.mock.calls[0][2]).toBeInstanceOf(AbortSignal)
    view.unmount()
    expect(mocks.manifest.mock.calls[0][2].aborted).toBe(true)
    pending.resolve({ content: '{"models":[]}', modelCount: 0, responseBytes: 1 })
    await waitFor(() => expect(screen.queryByTestId('codex-model-catalog')).not.toBeInTheDocument())
  })

  it('exposes Grok and System One client-specific files and shell variants', async () => {
    const u = userEvent.setup()
    const view = await renderUser(<UseKeyWizard apiKey={{ ...testKey, group: { ...testKey.group!, platform: 'grok' } }} baseUrl="https://api.example.com" onClose={() => undefined} />)
    expect(screen.getByText('~/.grok/config.toml')).toBeInTheDocument()
    expect(screen.getByText((_, element) => element?.tagName === 'CODE' && !!element.textContent?.includes('[endpoints]'))).toHaveTextContent('api_backend = "responses"')
    await u.click(screen.getByRole('tab', { name: 'Claude Code' }))
    expect(screen.getByText(/ANTHROPIC_DEFAULT_OPUS_MODEL="grok-4.5"/)).toBeInTheDocument()
    await u.click(screen.getByRole('tab', { name: 'Codex CLI' }))
    expect(screen.getByText('~/.codex/config.toml')).toBeInTheDocument()
    view.unmount()
    await renderUser(<UseKeyWizard apiKey={{ ...testKey, group: { ...testKey.group!, platform: 'typesafe' } }} baseUrl="https://api.example.com" onClose={() => undefined} />)
    expect(screen.getByRole('tab', { name: 'System One' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText(/\/v1\/systemone/)).toHaveTextContent(/"model":\s*"jev-latest"/)
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Windows CMD' }))
    expect(screen.getByText(/Authorization: Bearer/)).toHaveTextContent('^')
  })
})
