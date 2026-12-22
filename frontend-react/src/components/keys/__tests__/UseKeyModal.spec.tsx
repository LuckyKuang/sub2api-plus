import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { saveAs } from 'file-saver'
import { useState } from 'react'
import UseKeyModal from '../UseKeyModal'
import { fetchCodexModelsManifest } from '@/api/codex'
import { deferred, renderUser } from '@/features/user/__tests__/helpers'

const mocks = vi.hoisted(() => ({ copy: vi.fn() }))
vi.mock('file-saver', () => ({ saveAs: vi.fn() }))
vi.mock('@/api/codex', async importOriginal => ({ ...await importOriginal<typeof import('@/api/codex')>(), fetchCodexModelsManifest: vi.fn() }))
vi.mock('@/lib/vueCompatServices', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/vueCompatServices')>(),
  useClipboard: () => ({ copyToClipboard: mocks.copy }),
}))

function props(overrides: Record<string, unknown> = {}) {
  return { show: true, apiKey: 'sk-secret', baseUrl: 'https://api.example.com', platform: 'openai' as const, ...overrides }
}
const manifest = { content: '{"models":[]}', modelCount: 0, responseBytes: 13 }

function Harness({ initial = props() }: { initial?: ReturnType<typeof props> }) {
  const [state, setState] = useState(initial)
  return <>
    <button onClick={() => setState(value => ({ ...value, show: false }))}>hide modal</button>
    <button onClick={() => setState(value => ({ ...value, show: true }))}>show modal</button>
    <button onClick={() => setState(value => ({ ...value, apiKey: 'sk-secret' }))}>set key</button>
    <button onClick={() => setState(value => ({ ...value, baseUrl: 'https://other.example.com' }))}>change credentials</button>
    <UseKeyModal {...state} />
  </>
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.copy.mockResolvedValue(true)
  vi.mocked(fetchCodexModelsManifest).mockResolvedValue(manifest)
})

describe('UseKeyModal copy and model catalog boundaries', () => {
  it('copies API-key configuration without an auth.json secret file, switches OS paths and reports failed copies', async () => {
    await renderUser(<UseKeyModal {...props()} />)
    expect(await screen.findByTestId('codex-model-catalog')).toBeInTheDocument()
    const config = screen.getByText('~/.codex/config.toml').closest('.surface-subcard') as HTMLElement
    expect(config.querySelector('pre')).toHaveTextContent('experimental_bearer_token = "sk-secret"')
    expect(config.querySelector('pre')).toHaveTextContent('requires_openai_auth = false')
    expect(screen.queryByText('~/.codex/auth.json')).not.toBeInTheDocument()
    vi.useFakeTimers()
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Copy' })[0]) })
    expect(mocks.copy).toHaveBeenCalledTimes(1)
    expect(mocks.copy.mock.calls[0][0]).toContain('experimental_bearer_token = "sk-secret"')
    expect(mocks.copy.mock.calls[0][0]).toContain('requires_openai_auth = false')
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(2000) })
    expect(screen.queryByRole('button', { name: 'Copied' })).not.toBeInTheDocument()
    vi.useRealTimers()
    fireEvent.click(screen.getByRole('tab', { name: 'Windows' }))
    expect(screen.getByText('%userprofile%\\.codex/config.toml')).toBeInTheDocument()
    mocks.copy.mockResolvedValueOnce(false)
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Copy' })[0]) })
    expect(mocks.copy).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('button', { name: 'Copied' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Copy' })).toHaveLength(1)
  })

  it('keeps legacy bearer-token configuration opt-in and resets auth mode when reopened', async () => {
    const u = userEvent.setup()
    await renderUser(<Harness />)
    await screen.findByTestId('codex-model-catalog')
    await u.click(screen.getByTestId('codex-auth-mode-legacy'))
    const config = screen.getByText('~/.codex/config.toml').closest('.surface-subcard') as HTMLElement
    expect(config.querySelector('pre')).toHaveTextContent('requires_openai_auth = true')
    expect(config.querySelector('pre')).not.toHaveTextContent('sk-secret')
    expect(screen.getByText('~/.codex/auth.json').closest('.surface-subcard')?.querySelector('pre')).toHaveTextContent('sk-secret')
    await u.click(screen.getByRole('button', { name: 'hide modal' }))
    await u.click(screen.getByRole('button', { name: 'show modal' }))
    await waitFor(() => expect(screen.getByTestId('codex-auth-mode-api-key')).toHaveAttribute('aria-checked', 'true'))
    expect(screen.getByTestId('codex-auth-mode-legacy')).toHaveAttribute('aria-checked', 'false')
  })

  it('aborts stale catalog requests when credentials change and never downloads stale content', async () => {
    const first = deferred<typeof manifest>()
    const second = deferred<typeof manifest>()
    vi.mocked(fetchCodexModelsManifest).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const u = userEvent.setup()
    await renderUser(<Harness />)
    await screen.findByTestId('codex-model-catalog-fetch')
    await u.click(screen.getByTestId('codex-model-catalog-fetch'))
    const firstSignal = vi.mocked(fetchCodexModelsManifest).mock.calls[0][2] as AbortSignal
    await u.click(screen.getByRole('button', { name: 'change credentials' }))
    await waitFor(() => expect(firstSignal.aborted).toBe(true))
    await u.click(screen.getByTestId('codex-model-catalog-fetch'))
    expect(fetchCodexModelsManifest).toHaveBeenLastCalledWith('https://other.example.com', 'sk-secret', expect.any(AbortSignal))
    await act(async () => second.resolve({ ...manifest, content: '{"models":[{"slug":"new"}]}', modelCount: 1 }))
    expect(await screen.findByText('1 models ready to download')).toBeInTheDocument()
    await act(async () => first.resolve(manifest))
    expect(saveAs).not.toHaveBeenCalled()
    await u.click(screen.getByRole('button', { name: 'Download catalog' }))
    expect(saveAs).toHaveBeenCalledTimes(1)
    expect(saveAs).toHaveBeenCalledWith(expect.any(Blob), 'codex-models.json')
    const blob = vi.mocked(saveAs).mock.calls[0][0] as Blob
    expect(blob.type).toBe('application/json;charset=utf-8')
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsText(blob)
    })
    expect(text).toBe('{"models":[{"slug":"new"}]}')
  })

  it('disables fetch without a key and exposes retry after a catalog failure', async () => {
    vi.mocked(fetchCodexModelsManifest).mockRejectedValueOnce(new Error('catalog forbidden'))
    const u = userEvent.setup()
    await renderUser(<Harness initial={props({ apiKey: '' })} />)
    expect(await screen.findByTestId('codex-model-catalog-fetch')).toBeDisabled()
    expect(fetchCodexModelsManifest).not.toHaveBeenCalled()
    await u.click(screen.getByRole('button', { name: 'set key' }))
    await u.click(screen.getByTestId('codex-model-catalog-fetch'))
    expect(await screen.findByText('The catalog could not be fetched with this API key.')).toBeInTheDocument()
    expect(screen.getByTestId('codex-model-catalog-fetch')).toHaveTextContent('Retry')
    expect(saveAs).not.toHaveBeenCalled()
  })
})
