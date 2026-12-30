import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import i18next from 'i18next'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '@/types'
import AccountTestModal from '../AccountTestModal'

const { getAvailableModels, copyToClipboard } = vi.hoisted(() => ({
  getAvailableModels: vi.fn(),
  copyToClipboard: vi.fn(),
}))

vi.mock('@/api/admin', () => ({
  adminAPI: { accounts: { getAvailableModels } },
}))

vi.mock('@/hooks/useClipboard', () => ({
  useClipboard: () => ({ copied: false, copyToClipboard }),
}))

vi.mock('react-i18next', async () => {
  const { default: i18n } = await import('i18next')
  return { useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => i18n.t(key, params) }) }
})

const imagePrompt = 'Generate a cute orange cat astronaut sticker on a clean pastel background.'

function account(overrides: Partial<Account> = {}): Account {
  return {
    id: 42,
    name: 'Gemini Image Test',
    platform: 'gemini',
    type: 'apikey',
    status: 'active',
    ...overrides,
  } as Account
}

function encoderStream(chunks: string[], signal?: AbortSignal) {
  const encoded = chunks.map((chunk) => new TextEncoder().encode(chunk))
  const cancel = vi.fn(async () => undefined)
  let index = 0
  const reader = {
    read: vi.fn(async () => {
      if (signal?.aborted) throw new DOMException('Stream aborted', 'AbortError')
      return index < encoded.length
        ? { done: false, value: encoded[index++] }
        : { done: true, value: undefined }
    }),
    cancel,
    releaseLock: vi.fn(),
  }
  return {
    ok: true,
    body: { getReader: () => reader },
    cancel,
  } as unknown as Response
}

function sse(...events: object[]) {
  return encoderStream(events.map((event) => `data: ${JSON.stringify(event)}\n\n`))
}

function pendingStream() {
  let signal: AbortSignal | undefined
  const cancel = vi.fn(async () => undefined)
  const response = {
    ok: true,
    body: {
      getReader: () => ({
        read: () => new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(new DOMException('Stream aborted', 'AbortError')), { once: true })
        }),
        cancel,
        releaseLock: vi.fn(),
      }),
    },
  } as unknown as Response
  return {
    response,
    cancel,
    fetch: vi.fn((_url: unknown, init: RequestInit) => {
      signal = init.signal as AbortSignal
      return Promise.resolve(response)
    }),
    aborted: () => signal?.aborted === true,
  }
}

async function openModal(value: Account = account()) {
  const view = render(<AccountTestModal show={false} account={value} />)
  view.rerender(<AccountTestModal show account={value} />)
  await waitFor(() => expect(getAvailableModels).toHaveBeenCalledExactlyOnceWith(value.id))
  await waitFor(() => expect(screen.getAllByRole('combobox')[0]).not.toHaveAttribute('aria-disabled', 'true'))
  return view
}

function startButton() {
  return screen.getByRole('button', { name: 'admin.accounts.startTest' })
}

async function chooseOption(label: string | RegExp, comboboxIndex = 0) {
  fireEvent.click(screen.getAllByRole('combobox')[comboboxIndex]!)
  fireEvent.click(screen.getByRole('option', { name: label }))
}

function requestBody(index = 0) {
  return JSON.parse(vi.mocked(fetch).mock.calls[index]![1]!.body as string)
}

beforeAll(async () => {
  await i18next.init({
    lng: 'en',
    fallbackLng: 'en',
    resources: { en: { translation: { 'admin.accounts.imagePromptDefault': imagePrompt } } },
  })
})

beforeEach(() => {
  getAvailableModels.mockReset()
  getAvailableModels.mockResolvedValue([
    { id: 'gemini-2.0-flash', display_name: 'Gemini 2.0 Flash' },
    { id: 'gemini-2.5-flash-image', display_name: 'Gemini 2.5 Flash Image' },
    { id: 'gemini-3.1-flash-image', display_name: 'Gemini 3.1 Flash Image' },
  ])
  copyToClipboard.mockReset()
  localStorage.setItem('auth_token', 'test-token')
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sse(
    { type: 'test_start', model: 'gemini-3.1-flash-image' },
    { type: 'image', image_url: 'data:image/png;base64,QUJD', mime_type: 'image/png' },
    { type: 'test_complete', success: true },
  )))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AccountTestModal', () => {
  it('loads the Gemini image model, supplies the default prompt and renders the SSE image preview', async () => {
    await openModal()
    const prompt = screen.getByRole('textbox')
    expect(prompt).toHaveValue(imagePrompt)
    fireEvent.click(startButton())

    expect(await screen.findByAltText('admin.accounts.imagePreviewAlt')).toHaveAttribute('src', 'data:image/png;base64,QUJD')
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(vi.mocked(fetch).mock.calls[0]![0]).toMatch(/\/admin\/accounts\/42\/test$/)
    expect(requestBody()).toEqual({ model_id: 'gemini-3.1-flash-image', prompt: imagePrompt })
    const request = vi.mocked(fetch).mock.calls[0]![1]!
    expect(request.headers).toMatchObject({ Authorization: 'Bearer test-token', 'Content-Type': 'application/json' })
  })

  it('submits an edited Gemini image prompt', async () => {
    await openModal()
    fireEvent.input(screen.getByRole('textbox'), { target: { value: 'draw a tiny orange cat astronaut' } })
    fireEvent.click(startButton())
    await screen.findByAltText('admin.accounts.imagePreviewAlt')
    expect(requestBody()).toEqual({ model_id: 'gemini-3.1-flash-image', prompt: 'draw a tiny orange cat astronaut' })
  })

  it('defaults Grok text tests to a text model and submits explicit text mode', async () => {
    getAvailableModels.mockResolvedValue([
      { id: 'grok-4.3', display_name: 'Grok 4.3' },
      { id: 'grok-imagine', display_name: 'Grok Imagine' },
      { id: 'grok-imagine-video', display_name: 'Grok Video' },
    ])
    vi.mocked(fetch).mockResolvedValue(sse({ type: 'test_complete', success: true }))
    await openModal(account({ id: 13, platform: 'grok', type: 'oauth' }))
    expect(screen.getAllByRole('combobox')[1]).toHaveTextContent('Grok 4.3')
    fireEvent.click(startButton())
    await screen.findByText('admin.accounts.testCompleted')
    expect(requestBody()).toEqual({ model_id: 'grok-4.3', prompt: '', mode: 'text' })
  })

  it('filters Grok image and video models out of text mode', async () => {
    getAvailableModels.mockResolvedValue([
      { id: 'grok-4.3', display_name: 'Grok 4.3' },
      { id: 'grok-imagine', display_name: 'Grok Imagine' },
      { id: 'grok-imagine-video', display_name: 'Grok Video' },
    ])
    await openModal(account({ platform: 'grok', type: 'oauth' }))
    fireEvent.click(screen.getAllByRole('combobox')[1]!)
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Grok 4.3✓'])
  })

  it('submits OpenAI compact mode', async () => {
    getAvailableModels.mockResolvedValue([{ id: 'gpt-5.4', display_name: 'GPT-5.4' }])
    await openModal(account({ platform: 'openai', type: 'oauth' }))
    await chooseOption('admin.accounts.openai.testModeCompact', 1)
    fireEvent.click(startButton())
    await screen.findByText('admin.accounts.testCompleted')
    expect(requestBody()).toEqual({ model_id: 'gpt-5.4', prompt: '', mode: 'compact' })
  })

  it('prefers GPT-5.6 Sol over an Astra model at the top of the OpenAI catalog', async () => {
    getAvailableModels.mockResolvedValue([
      { id: 'gpt-6-astra', display_name: 'GPT-6 Astra' },
      { id: 'gpt-5.6-sol', display_name: 'GPT-5.6 Sol' },
    ])
    await openModal(account({ platform: 'openai', type: 'oauth' }))
    expect(screen.getAllByRole('combobox')[0]).toHaveTextContent('GPT-5.6 Sol')
  })

  const nativeProviders = [
    ['deepseek', 'deepseek-v4-pro'],
    ['kimi', 'kimi-for-coding'],
    ['minimax', 'MiniMax-M3'],
    ['stepfun', 'step-5'],
    ['zhipu', 'glm-5.3'],
  ] as const

  for (const [platform, model] of nativeProviders) {
    for (const type of ['oauth', 'apikey'] as const) {
      it(`uses the native ${platform} ${type} catalog and submits the selected model`, async () => {
        getAvailableModels.mockResolvedValue([
          { id: model, display_name: model },
          { id: 'custom-request-alias', display_name: 'Account custom model' },
        ])
        await openModal(account({ id: 73, platform, type }))
        fireEvent.click(screen.getAllByRole('combobox')[0]!)
        expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([`${model}✓`, 'Account custom model'])
        expect(screen.queryByText(/Claude/)).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('option', { name: 'Account custom model' }))
        fireEvent.click(startButton())
        await screen.findByText('admin.accounts.testCompleted')
        expect(vi.mocked(fetch).mock.calls[0]![0]).toMatch(/\/admin\/accounts\/73\/test$/)
        expect(requestBody()).toEqual({ model_id: 'custom-request-alias', prompt: '' })
      })
    }
  }

  it.each(['empty', 'error'])('clears stale models and disables start after a native catalog %s', async (scenario) => {
    getAvailableModels.mockResolvedValueOnce([{ id: 'claude-sonnet-custom', display_name: 'Previous account model' }])
    const view = render(<AccountTestModal show={false} account={account({ id: 74, platform: 'anthropic', type: 'oauth' })} />)
    view.rerender(<AccountTestModal show account={account({ id: 74, platform: 'anthropic', type: 'oauth' })} />)
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveTextContent('Previous account model'))
    view.rerender(<AccountTestModal show={false} account={account({ id: 74, platform: 'anthropic', type: 'oauth' })} />)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    if (scenario === 'empty') getAvailableModels.mockResolvedValueOnce([])
    else {
      getAvailableModels.mockRejectedValueOnce(new Error('Catalog unavailable'))
    }
    view.rerender(<AccountTestModal show account={account({ id: 75, platform: 'deepseek', type: 'oauth' })} />)
    await waitFor(() => expect(getAvailableModels).toHaveBeenLastCalledWith(75))
    await waitFor(() => expect(screen.queryByText('Previous account model')).not.toBeInTheDocument())
    if (scenario === 'error') expect(errorSpy).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('combobox'))
    expect(screen.queryAllByRole('option')).toHaveLength(0)
    expect(startButton()).toBeDisabled()
    fireEvent.click(startButton())
    expect(fetch).not.toHaveBeenCalled()
    errorSpy.mockRestore()
  })

  it('prevents duplicate starts while a request is connecting', async () => {
    await openModal()
    const pending = pendingStream()
    vi.mocked(fetch).mockImplementationOnce((url, init) => pending.fetch(url, init))
    const button = startButton()
    fireEvent.click(button)
    fireEvent.click(button)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(button).toBeDisabled()
  })

  it('aborts the active stream when the modal closes', async () => {
    const onClose = vi.fn()
    const pending = pendingStream()
    vi.mocked(fetch).mockImplementationOnce((url, init) => pending.fetch(url, init))
    const view = render(<AccountTestModal show={false} account={account()} onClose={onClose} />)
    view.rerender(<AccountTestModal show account={account()} onClose={onClose} />)
    await waitFor(() => expect(getAvailableModels).toHaveBeenCalled())
    await waitFor(() => expect(startButton()).toBeEnabled())
    fireEvent.click(startButton())
    fireEvent.click(screen.getByRole('button', { name: 'common.close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(pending.aborted()).toBe(true)
    await waitFor(() => expect(pending.cancel).toHaveBeenCalled())
  })

  it('aborts the active stream when unmounted', async () => {
    const pending = pendingStream()
    vi.mocked(fetch).mockImplementationOnce((url, init) => pending.fetch(url, init))
    const view = await openModal()
    fireEvent.click(startButton())
    view.unmount()
    await waitFor(() => expect(pending.aborted()).toBe(true))
    await waitFor(() => expect(pending.cancel).toHaveBeenCalled())
  })

  it('parses split SSE chunks and a final event without a trailing newline', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(encoderStream([
      'data: {"type":"content","text":"hel',
      'lo"}\n\ndata: {"type":"test_complete","success":true}',
    ]))
    await openModal()
    fireEvent.click(startButton())
    expect(await screen.findByText('admin.accounts.testCompleted')).toBeInTheDocument()
    expect(screen.getByText('hello')).toBeInTheDocument()
  })

  it('preserves partial content and surfaces a stream error event', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(sse(
      { type: 'content', text: 'partial answer' },
      { type: 'error', error: 'upstream failed' },
    ))
    await openModal()
    fireEvent.click(startButton())
    expect(await screen.findByText('upstream failed')).toBeInTheDocument()
    expect(screen.getByText('partial answer')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'admin.accounts.retry' })).toBeEnabled()
    fireEvent.click(screen.getByTitle('admin.accounts.copyOutput'))
    expect(copyToClipboard).toHaveBeenCalledWith(expect.stringContaining('partial answer'), 'admin.accounts.outputCopied')
  })

  it('renders Chat Completions path status from test SSE and clears state on reopen', async () => {
    getAvailableModels.mockResolvedValue([{ id: 'gpt-5.4', display_name: 'GPT-5.4' }])
    vi.mocked(fetch).mockResolvedValueOnce(sse(
      { type: 'test_start', model: 'gpt-5.4' },
      { type: 'content', text: 'streamed answer' },
      { type: 'image', image_url: 'data:image/png;base64,AA==', mime_type: 'image/png' },
      { type: 'status', text: 'Verified via /v1/chat/completions' },
      { type: 'test_complete', success: true },
    ))
    const view = await openModal(account({ platform: 'openai', type: 'oauth' }))
    fireEvent.click(startButton())
    await screen.findByText('admin.accounts.testCompleted')
    expect(screen.getByText('admin.accounts.usingModel')).toBeInTheDocument()
    expect(screen.getByText('streamed answer')).toBeInTheDocument()
    expect(screen.getByText('Verified via /v1/chat/completions')).toBeInTheDocument()
    expect(screen.getByText('admin.accounts.imageReceived')).toBeInTheDocument()
    expect(screen.getByAltText('admin.accounts.imagePreviewAlt')).toHaveAttribute('src', 'data:image/png;base64,AA==')
    view.rerender(<AccountTestModal show={false} account={account({ platform: 'openai', type: 'oauth' })} />)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    view.rerender(<AccountTestModal show account={account({ platform: 'openai', type: 'oauth' })} />)
    await waitFor(() => expect(getAvailableModels).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getAllByRole('combobox')[0]).not.toHaveAttribute('aria-disabled', 'true'))
    expect(screen.queryByText('streamed answer')).not.toBeInTheDocument()
    expect(screen.queryByAltText('admin.accounts.imagePreviewAlt')).not.toBeInTheDocument()
  })

  it('returns to idle when the test fetch aborts', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new DOMException('Aborted', 'AbortError'))
    await openModal()
    fireEvent.click(startButton())
    expect(await screen.findByText('admin.accounts.readyToTest')).toBeVisible()
    expect(screen.getByRole('button', { name: 'admin.accounts.startTest' })).toBeEnabled()
  })

  it('surfaces an unsuccessful test completion and keeps its partial content', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(sse(
      { type: 'content', text: 'partial answer' },
      { type: 'test_complete', success: false, error: 'model rejected request' },
    ))
    await openModal()
    fireEvent.click(startButton())
    expect(await screen.findByText('model rejected request')).toBeInTheDocument()
    expect(screen.getByText('partial answer')).toBeInTheDocument()
  })

  it('surfaces HTTP failures', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: false, status: 502 } as Response)
    await openModal()
    fireEvent.click(startButton())
    expect(await screen.findByText('HTTP error! status: 502')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'admin.accounts.retry' })).toBeEnabled()
  })

  it('copies the completed output', async () => {
    await openModal()
    fireEvent.click(startButton())
    await screen.findByText('admin.accounts.testCompleted')
    fireEvent.click(screen.getByTitle('admin.accounts.copyOutput'))
    expect(copyToClipboard).toHaveBeenCalledWith(expect.any(String), 'admin.accounts.outputCopied')
  })

  async function chooseGrokMode(mode: string) {
    fireEvent.click(screen.getAllByRole('combobox')[0]!)
    fireEvent.click(screen.getByRole('option', { name: `admin.accounts.grok.testMode${mode}` }))
    await act(async () => {})
  }
  function uploadFile(file: File) {
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
    Object.defineProperty(input, 'files', { configurable: true, value: [file] })
    fireEvent.change(input)
    return input
  }
  const grokModels = [
    { id: 'grok-4.3', display_name: 'Grok 4.3' },
    { id: 'grok-imagine', display_name: 'Grok Imagine' },
    { id: 'grok-imagine-edit', display_name: 'Grok Imagine Edit' },
    { id: 'grok-imagine-image-1', display_name: 'Grok Imagine Image 1' },
    { id: 'grok-imagine-video', display_name: 'Grok Imagine Video' },
    { id: 'grok-video-1', display_name: 'Grok Video 1' },
  ]
  function selectedModelOptionText() {
    return screen.getAllByRole('combobox')[1]!.textContent
  }

  it('filters Grok image and video catalogs and prefers grok-4.5 or exact grok in text mode', async () => {
    getAvailableModels.mockResolvedValue([
      { id: 'grok-4.3', display_name: 'Grok 4.3' },
      { id: 'grok-4.5-beta', display_name: 'Grok 4.5 Beta' },
      { id: 'grok', display_name: 'Grok' },
      ...grokModels.slice(1),
    ])
    await openModal(account({ platform: 'grok', type: 'oauth' }))
    await chooseGrokMode('Image')
    fireEvent.click(screen.getAllByRole('combobox')[1]!)
    expect(screen.getAllByRole('option').map(option => option.textContent?.replace('✓', ''))).toEqual([
      'Grok Imagine', 'Grok Imagine Edit', 'Grok Imagine Image 1',
    ])
    expect(screen.getAllByRole('option')[0]!.textContent).toContain('✓')
    fireEvent.click(screen.getAllByRole('combobox')[1]!)

    await chooseGrokMode('Video')
    fireEvent.click(screen.getAllByRole('combobox')[1]!)
    expect(screen.getAllByRole('option').map(option => option.textContent?.replace('✓', ''))).toEqual([
      'Grok Imagine Video', 'Grok Video 1',
    ])
    expect(selectedModelOptionText()).toContain('Grok Imagine Video')
    fireEvent.click(screen.getAllByRole('combobox')[1]!)

    await chooseGrokMode('Text')
    await waitFor(() => expect(selectedModelOptionText()).toContain('Grok 4.5 Beta'))
  })

  it('defaults Grok text mode to the exact grok model when grok-4.5 is absent', async () => {
    getAvailableModels.mockResolvedValue([
      { id: 'grok-4.3', display_name: 'Grok 4.3' },
      { id: 'grok', display_name: 'Grok' },
      { id: 'grok-imagine', display_name: 'Grok Imagine' },
    ])
    await openModal(account({ platform: 'grok', type: 'oauth' }))
    await chooseGrokMode('Image')
    await chooseGrokMode('Text')
    await waitFor(() => expect(selectedModelOptionText()).not.toContain('Grok 4.3'))
    expect(selectedModelOptionText()).toContain('Grok')
  })

  it('submits a Grok image test with a default prompt and uploaded image data', async () => {
    getAvailableModels.mockResolvedValue(grokModels)
    await openModal(account({ platform: 'grok', type: 'oauth' }))
    await chooseGrokMode('Image')
    expect(screen.getByText('admin.accounts.imagePromptLabel')).toBeVisible()
    expect(screen.getByText('admin.accounts.grok.imageUploadLabel')).toBeVisible()
    expect(screen.getByText('admin.accounts.grok.imageUploadHint')).toBeVisible()
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(imagePrompt))

    uploadFile(new File(['hello'], 'cat.png', { type: 'image/png' }))
    const preview = await screen.findByAltText('admin.accounts.grok.uploadPreviewAlt')
    expect(preview.getAttribute('src')).toMatch(/^data:image\/png;base64,/)

    fireEvent.click(startButton())
    await screen.findByText('admin.accounts.testCompleted')
    expect(requestBody()).toEqual({
      model_id: 'grok-imagine',
      prompt: imagePrompt,
      mode: 'image',
      image_data_url: preview.getAttribute('src'),
    })
  })

  it('submits a Grok video test using the first-frame upload and video prompt', async () => {
    getAvailableModels.mockResolvedValue(grokModels)
    await openModal(account({ platform: 'grok', type: 'oauth' }))
    await chooseGrokMode('Video')
    expect(screen.getByText('admin.accounts.videoPromptLabel')).toBeVisible()
    expect(screen.getByText('admin.accounts.grok.videoFirstFrameLabel')).toBeVisible()
    expect(screen.getByText('admin.accounts.grok.videoFirstFrameHint')).toBeVisible()
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('admin.accounts.videoPromptDefault'))
    expect(screen.queryByText('admin.accounts.grok.audioUploadLabel')).not.toBeInTheDocument()

    uploadFile(new File(['frame'], 'frame.webp', { type: 'image/webp' }))
    const preview = await screen.findByAltText('admin.accounts.grok.uploadPreviewAlt')
    fireEvent.click(startButton())
    await screen.findByText('admin.accounts.testCompleted')
    expect(requestBody()).toEqual({
      model_id: 'grok-imagine-video',
      prompt: 'admin.accounts.videoPromptDefault',
      mode: 'video',
      image_data_url: preview.getAttribute('src'),
    })
  })

  it.each([
    ['Search', 'admin.accounts.grok.searchTestMode', 'admin.accounts.grok.searchQueryLabel', 'admin.accounts.grok.searchQueryDefault', 'admin.accounts.grok.searchQueryPlaceholder', 'admin.accounts.grok.searchTestHint'],
    ['TTS', 'admin.accounts.grok.ttsTestMode', 'admin.accounts.grok.ttsTextLabel', 'admin.accounts.grok.ttsTextDefault', 'admin.accounts.grok.ttsTextPlaceholder', 'admin.accounts.grok.ttsTestHint'],
  ])('submits standalone Grok %s mode without a model selection', async (mode, summary, label, prompt, placeholder, hint) => {
    getAvailableModels.mockResolvedValue([])
    vi.mocked(fetch).mockResolvedValueOnce(sse({ type: 'test_complete', success: true }))
    await openModal(account({ platform: 'grok', type: 'oauth' }))
    await chooseGrokMode(mode)
    expect(screen.getAllByRole('combobox')).toHaveLength(1)
    expect(screen.getByText(label)).toBeVisible()
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(prompt))
    expect(screen.getByRole('textbox')).toHaveAttribute('placeholder', placeholder)
    expect(screen.getByText(hint)).toBeVisible()
    expect(screen.getByText(summary)).toBeVisible()
    fireEvent.click(startButton())
    await screen.findByText('admin.accounts.testCompleted')
    expect(requestBody()).toEqual({ model_id: '', prompt, mode: mode === 'Search' ? 'search' : 'tts' })
  })

  it('submits a Grok STT test with an uploaded audio file and no prompt', async () => {
    getAvailableModels.mockResolvedValue(grokModels)
    await openModal(account({ platform: 'grok', type: 'oauth' }))
    await chooseGrokMode('STT')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.getByText('admin.accounts.grok.sttTestHint')).toBeVisible()
    expect(screen.getByText('admin.accounts.grok.audioUploadLabel')).toBeVisible()
    expect(screen.getByText('admin.accounts.grok.sttTestMode')).toBeVisible()

    uploadFile(new File(['audio'], 'sample.mp3', { type: 'audio/mpeg' }))
    await screen.findByText(/common.selectedFile/)
    fireEvent.click(startButton())
    await screen.findByText('admin.accounts.testCompleted')
    expect(requestBody()).toEqual({
      model_id: '',
      prompt: '',
      mode: 'stt',
      audio_data_url: expect.stringMatching(/^data:audio\/mpeg;base64,/),
    })
  })

  it('submits a standalone Grok realtime test without model or prompt controls', async () => {
    getAvailableModels.mockResolvedValue(grokModels)
    await openModal(account({ platform: 'grok', type: 'oauth' }))
    await chooseGrokMode('Realtime')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.getByText('admin.accounts.grok.realtimeTestHint')).toBeVisible()
    expect(screen.getByText('admin.accounts.grok.realtimeTestMode')).toBeVisible()
    expect(screen.getAllByRole('combobox')).toHaveLength(1)
    fireEvent.click(startButton())
    await screen.findByText('admin.accounts.testCompleted')
    expect(requestBody()).toEqual({ model_id: '', prompt: '', mode: 'realtime' })
  })

  it('rejects an oversized image upload and reports a file read failure', async () => {
    getAvailableModels.mockResolvedValue(grokModels)
    await openModal(account({ platform: 'grok', type: 'oauth' }))
    await chooseGrokMode('Image')
    const oversized = new File(['x'], 'huge.png', { type: 'image/png' })
    Object.defineProperty(oversized, 'size', { value: 6 * 1024 * 1024 + 1 })
    uploadFile(oversized)
    expect(await screen.findByText('admin.accounts.grok.mediaTooLarge')).toBeInTheDocument()

    vi.stubGlobal('FileReader', class {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      result: string | null = null
      readAsDataURL() { this.onerror?.() }
    })
    uploadFile(new File(['x'], 'broken.png', { type: 'image/png' }))
    expect(await screen.findByText('admin.accounts.grok.fileReadFailed')).toBeInTheDocument()
    expect(screen.queryByAltText('admin.accounts.grok.uploadPreviewAlt')).not.toBeInTheDocument()
  })

  it('rejects an oversized audio upload and reports an audio read failure', async () => {
    getAvailableModels.mockResolvedValue(grokModels)
    await openModal(account({ platform: 'grok', type: 'oauth' }))
    await chooseGrokMode('STT')
    const oversized = new File(['x'], 'huge.mp3', { type: 'audio/mpeg' })
    Object.defineProperty(oversized, 'size', { value: 6 * 1024 * 1024 + 1 })
    uploadFile(oversized)
    expect(await screen.findByText('admin.accounts.grok.mediaTooLarge')).toBeInTheDocument()

    vi.stubGlobal('FileReader', class {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      result: string | null = null
      readAsDataURL() { this.onerror?.() }
    })
    uploadFile(new File(['x'], 'broken.mp3', { type: 'audio/mpeg' }))
    expect(await screen.findByText('admin.accounts.grok.fileReadFailed')).toBeInTheDocument()
  })

  it('renders audio, video, status and multiple image events with lightbox preview and safe fallbacks', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(sse(
      { type: 'test_start' },
      { type: 'audio', audio_url: 'data:audio/mpeg;base64,AAA' },
      { type: 'video', video_url: 'data:video/mp4;base64,BBB' },
      { type: 'status', text: 'queued-upstream' },
      { type: 'image', image_url: 'data:image/png;base64,ONE' },
      { type: 'image', image_url: 'data:image/png;base64,TWO', mime_type: 'image/jpeg' },
      { type: 'test_complete', success: true },
    ))
    await openModal()
    fireEvent.click(startButton())
    await screen.findByText('admin.accounts.testCompleted')

    expect(screen.getByText('queued-upstream')).toBeVisible()
    expect(document.querySelector('audio')).toHaveAttribute('src', 'data:audio/mpeg;base64,AAA')
    expect(document.querySelector('video')).toHaveAttribute('src', 'data:video/mp4;base64,BBB')
    expect(screen.getByText('audio/*')).toBeVisible()
    expect(screen.getByText('video/*')).toBeVisible()
    const images = screen.getAllByAltText('admin.accounts.imagePreviewAlt')
    expect(images).toHaveLength(2)
    expect(screen.getByText('image/*')).toBeVisible()
    expect(screen.getByText('image/jpeg')).toBeVisible()

    fireEvent.click(images[0]!)
    const lightbox = screen.getByAltText('admin.accounts.imageLightboxAlt')
    const overlay = lightbox.parentElement!
    fireEvent.click(lightbox)
    expect(screen.getByAltText('admin.accounts.imageLightboxAlt')).toBeVisible()
    fireEvent.click(overlay)
    expect(screen.queryByAltText('admin.accounts.imageLightboxAlt')).not.toBeInTheDocument()

    fireEvent.click(images[0]!)
    const reopened = screen.getByAltText('admin.accounts.imageLightboxAlt').parentElement!
    fireEvent.click(reopened.querySelector('button')!)
    expect(screen.queryByAltText('admin.accounts.imageLightboxAlt')).not.toBeInTheDocument()
  })

  it('handles unknown error events and non-Error fetch rejections without leaking internals', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(sse({ type: 'error' }))
    const view = await openModal()
    fireEvent.click(startButton())
    expect(await screen.findByText('common.unknownError')).toBeVisible()

    view.rerender(<AccountTestModal show={false} account={account()} />)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    view.rerender(<AccountTestModal show account={account()} />)
    await waitFor(() => expect(getAvailableModels).toHaveBeenCalled())
    await waitFor(() => expect(screen.getAllByRole('combobox')[0]).not.toHaveAttribute('aria-disabled', 'true'))
    vi.mocked(fetch).mockRejectedValueOnce('private-non-error')
    fireEvent.click(startButton())
    expect(await screen.findByText('common.unknownError')).toBeVisible()
    expect(document.body).not.toHaveTextContent('private-non-error')
  })

  it('marks an unsuccessful completion without an error message as a failed test', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(sse({ type: 'test_complete', success: false }))
    await openModal()
    fireEvent.click(startButton())
    expect(await screen.findByText('admin.accounts.testFailed')).toBeVisible()
  })

  it('reports a missing response body and ignores malformed SSE JSON events', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, body: null } as unknown as Response)
    const view = await openModal()
    fireEvent.click(startButton())
    expect(await screen.findByText('admin.accounts.grok.noResponseBody')).toBeVisible()

    view.rerender(<AccountTestModal show={false} account={account()} />)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    view.rerender(<AccountTestModal show account={account()} />)
    await waitFor(() => expect(screen.getAllByRole('combobox')[0]).not.toHaveAttribute('aria-disabled', 'true'))
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.mocked(fetch).mockResolvedValueOnce(encoderStream([
      'data: {not-json}\n\n',
      'data: {"type":"test_complete","success":true}\n\n',
    ]))
    fireEvent.click(startButton())
    expect(await screen.findByText('admin.accounts.testCompleted')).toBeVisible()
    expect(errorSpy).toHaveBeenCalledWith('Failed to parse SSE event:', expect.any(SyntaxError))
  })

  it('supports OpenAI image-model tests with the default image prompt', async () => {
    getAvailableModels.mockResolvedValue([{ id: 'gpt-image-1', display_name: 'GPT Image 1' }])
    await openModal(account({ platform: 'openai', type: 'oauth' }))
    expect(screen.getByText('admin.accounts.imagePromptLabel')).toBeVisible()
    expect(screen.getByRole('textbox')).toHaveValue(imagePrompt)
    vi.mocked(fetch).mockResolvedValueOnce(sse({ type: 'test_complete', success: true }))
    fireEvent.click(startButton())
    await screen.findByText('admin.accounts.testCompleted')
    expect(requestBody()).toEqual({ model_id: 'gpt-image-1', prompt: imagePrompt, mode: 'default' })
  })
})
