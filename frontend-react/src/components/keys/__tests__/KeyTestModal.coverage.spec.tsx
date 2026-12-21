import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import type { ApiKey } from '@/types'
import KeyTestModal from '../KeyTestModal'
import { deferred, renderUser, testKey } from '@/features/user/__tests__/helpers'
import en from '@/i18n/locales/en'

const mocks = vi.hoisted(() => ({ native: vi.fn() }))
vi.mock('@/api/keyTest', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/keyTest')>(),
  fetchNativeAccess: mocks.native,
}))

const modalKey = {
  ...testKey,
  id: 1, name: 'Primary', key: 'sk-test-secret', status: 'active', group_id: 2,
  group: { id: 2, name: 'Standard', platform: 'openai' }, quota: 20, quota_used: 5,
} as unknown as ApiKey

const capabilities = {
  models: [
    { name: 'response-model', platform: 'openai', endpoints: ['/v1/responses'], conversion_endpoints: [] },
    { name: 'messages-model', platform: 'anthropic', endpoints: ['/v1/messages'], conversion_endpoints: [] },
    { name: 'gemini-model', platform: 'gemini', endpoints: ['/v1beta'], conversion_endpoints: [] },
    { name: 'chat-model', platform: 'openai', endpoints: ['/v1/chat/completions'], conversion_endpoints: [] },
    { name: 'image-model', platform: 'openai', endpoints: ['/v1/images/generations'], conversion_endpoints: [] },
  ],
  endpoints: ['/v1/responses', '/v1/messages', '/v1beta', '/v1/chat/completions', '/v1/images/generations'],
  conversion_endpoints: [],
}

const response = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(body === undefined ? undefined : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.native.mockResolvedValue(capabilities)
  vi.stubGlobal('fetch', vi.fn())
})

describe('KeyTestModal coverage', () => {
  it('renders an empty dialog without an API key and disables starting', async () => {
    const onClose = vi.fn()
    await renderUser(<KeyTestModal show apiKey={null} onClose={onClose} />)
    expect(screen.queryByTestId('key-test-summary')).not.toBeInTheDocument()
    expect(screen.getByTestId('key-test-start')).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(mocks.native).not.toHaveBeenCalled()
  })

  it('labels every candidate protocol and sends the selected protocol endpoint', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(response({ output_text: 'response ok' }))
    await renderUser(<KeyTestModal show apiKey={modalKey} baseUrl="https://api.example.com" onClose={vi.fn()} />)
    const endpoint = await screen.findByTestId('key-test-endpoint')
    expect(endpoint).toBeInTheDocument()
    for (const model of ['messages-model', 'gemini-model', 'chat-model', 'image-model']) {
      fireEvent.click(screen.getByRole('combobox'))
      fireEvent.click(await screen.findByRole('option', { name: model }))
    }
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(await screen.findByRole('option', { name: 'response-model' }))
    expect(screen.getByTestId('key-test-endpoint')).toHaveTextContent('/v1/responses')
    expect(screen.getByTestId('key-test-endpoint')).toHaveTextContent('Responses')
    fireEvent.click(screen.getByTestId('key-test-start'))
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1))
    expect(vi.mocked(fetch).mock.calls[0]![0]).toBe('https://api.example.com/v1/responses')
    expect(await screen.findByTestId('key-test-result')).toHaveTextContent('Test passed')
    const detail = screen.getByTestId('key-test-success-detail')
    expect(detail).toHaveTextContent('response-model')
    expect(detail).toHaveTextContent('ms')
  })

  it('keeps remaining images when one fails, ignores duplicate errors and falls back to noImage for unknown envelopes', async () => {
    mocks.native.mockResolvedValue({ ...capabilities, models: [{ name: 'gpt-image-1', platform: 'openai', endpoints: ['/v1/images/generations'], conversion_endpoints: [] }] })
    vi.mocked(fetch).mockResolvedValueOnce(response({ data: [{ b64_json: 'AAAA' }, { b64_json: 'BBBB' }] }))
    await renderUser(<KeyTestModal show apiKey={modalKey} baseUrl="https://api.example.com" onClose={vi.fn()} />)
    await screen.findByTestId('key-test-endpoint')
    fireEvent.click(screen.getByTestId('key-test-start'))
    const images = await screen.findAllByTestId('key-test-output-image')
    expect(images).toHaveLength(2)
    fireEvent.error(images[0]!)
    expect(screen.getAllByTestId('key-test-output-image')).toHaveLength(1)
    expect(screen.getByTestId('key-test-result')).toHaveTextContent('Test passed')
    fireEvent.error(images[0]!)
    expect(screen.getAllByTestId('key-test-output-image')).toHaveLength(1)
    fireEvent.error(screen.getByTestId('key-test-output-image'))
    expect(await screen.findByTestId('key-test-failure-reason')).toHaveTextContent('No valid generated image was returned.')

    vi.mocked(fetch).mockResolvedValueOnce(response({ type: 'error', error: { message: 'mystery upstream' } }))
    fireEvent.click(screen.getByTestId('key-test-start'))
    expect(await screen.findByTestId('key-test-failure-reason')).toHaveTextContent('No valid generated image was returned.')
  })

  it('accepts a null error envelope, handles empty bodies and reads both request id headers', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(response({ error: null, choices: [{ message: { content: 'ok despite null error' } }] }, 200, { 'X-Request-ID': 'req-upper' }))
    await renderUser(<KeyTestModal show apiKey={{ ...modalKey, group: { id: 2, name: 'Chat', platform: 'openai' } }} baseUrl="https://api.example.com" onClose={vi.fn()} />)
    await screen.findByTestId('key-test-endpoint')
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(await screen.findByRole('option', { name: 'chat-model' }))
    fireEvent.click(screen.getByTestId('key-test-start'))
    expect(await screen.findByTestId('key-test-output-text')).toHaveTextContent('ok despite null error')

    vi.mocked(fetch).mockResolvedValueOnce(new Response('', { status: 502, headers: { 'X-Request-ID': 'req-upper' } }))
    fireEvent.click(screen.getByTestId('key-test-start'))
    expect(await screen.findByTestId('key-test-request-id')).toHaveTextContent('req-upper')
    expect(screen.getByTestId('key-test-failure-reason')).toHaveTextContent('upstream')
  })

  it('aborts an in-flight request when the key becomes blocked without showing a failure', async () => {
    vi.mocked(fetch).mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    }))
    function Harness() {
      const [key, setKey] = useState<ApiKey>(modalKey)
      return <>
        <button type="button" onClick={() => setKey({ ...key, status: 'disabled' })}>disable key</button>
        <KeyTestModal show apiKey={key} baseUrl="https://api.example.com" onClose={vi.fn()} />
      </>
    }
    await renderUser(<Harness />)
    await screen.findByTestId('key-test-endpoint')
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(await screen.findByRole('option', { name: 'chat-model' }))
    fireEvent.click(screen.getByTestId('key-test-start'))
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: 'disable key' }))
    expect(await screen.findByTestId('key-test-blocked')).toBeInTheDocument()
    await act(async () => { await Promise.resolve() })
    expect(screen.queryByTestId('key-test-result')).not.toBeInTheDocument()

    const pending = deferred<typeof capabilities>()
    mocks.native.mockReturnValueOnce(pending.promise)
    const view = await renderUser(<KeyTestModal show apiKey={{ ...modalKey, id: 2 }} baseUrl="https://api.example.com" onClose={vi.fn()} />)
    expect(screen.getByTestId('key-test-loading')).toBeInTheDocument()
    view.unmount()
  })
})

function promptInput() {
  return document.getElementById('key-test-prompt') as HTMLTextAreaElement
}

function KeySwitcher() {
  const [key, setKey] = useState<ApiKey>(modalKey)
  const [show, setShow] = useState(true)
  return <>
    <button type="button" onClick={() => setShow(false)}>hide test</button>
    <button type="button" onClick={() => setKey({ ...modalKey, id: 8, name: 'other-key', group_id: 2, group: { id: 2, name: 'Anthropic', platform: 'anthropic' } })}>switch key</button>
    <KeyTestModal show={show} apiKey={key} baseUrl="https://api.example.com" onClose={vi.fn()} />
  </>
}

describe('KeyTestModal behavioral requirements', () => {
  it('closes on Escape through the shared dialog behavior', async () => {
    const onClose = vi.fn()
    await renderUser(<KeyTestModal show apiKey={modalKey} baseUrl="https://api.example.com" onClose={onClose} />)
    await screen.findByTestId('key-test-endpoint')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  })

  it('sends hi by default and displays the returned text', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(response({ output_text: 'Hello! How can I help?' }))
    await renderUser(<KeyTestModal show apiKey={modalKey} baseUrl="https://api.example.com" onClose={vi.fn()} />)
    await screen.findByTestId('key-test-endpoint')
    expect(promptInput().value).toBe('hi')
    fireEvent.click(screen.getByTestId('key-test-start'))
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1))
    const [, request] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit]
    expect(JSON.parse(String(request.body)).input).toBe('hi')
    expect(await screen.findByTestId('key-test-output-text')).toHaveTextContent('Hello! How can I help?')
  })

  it('updates untouched default prompts when switching between text and image models', async () => {
    await renderUser(<KeyTestModal show apiKey={modalKey} baseUrl="https://api.example.com" onClose={vi.fn()} />)
    await screen.findByTestId('key-test-endpoint')
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(await screen.findByRole('option', { name: /image-model/ }))
    await waitFor(() => expect(promptInput().value).toBe(en.admin.accounts.imagePromptDefault))
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(await screen.findByRole('option', { name: /response-model/ }))
    await waitFor(() => expect(promptInput().value).toBe('hi'))
  })

  it.each(['', '  \n\t  '])('disables testing for a blank prompt %j', async prompt => {
    await renderUser(<KeyTestModal show apiKey={modalKey} baseUrl="https://api.example.com" onClose={vi.fn()} />)
    await screen.findByTestId('key-test-endpoint')
    fireEvent.input(promptInput(), { target: { value: prompt } })
    expect(screen.getByTestId('key-test-start')).toBeDisabled()
    fireEvent.click(screen.getByTestId('key-test-start'))
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([
    { name: 'no image data', body: { data: [] } },
    { name: 'text only', body: { output_text: 'I generated an image.' } },
  ])('rejects an image response with $name', async ({ body }) => {
    vi.mocked(fetch).mockResolvedValueOnce(response(body))
    await renderUser(<KeyTestModal show apiKey={modalKey} baseUrl="https://api.example.com" onClose={vi.fn()} />)
    await screen.findByTestId('key-test-endpoint')
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(await screen.findByRole('option', { name: /image-model/ }))
    fireEvent.click(screen.getByTestId('key-test-start'))
    expect(await screen.findByTestId('key-test-result')).toHaveTextContent('Test failed')
    expect(screen.getByTestId('key-test-failure-reason')).toHaveTextContent('No valid generated image was returned.')
    expect(screen.queryByTestId('key-test-output-image')).not.toBeInTheDocument()
  })

  it('runs one Responses request with the row key and shows model plus latency', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(response({
      output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'OK' }] }],
    }))
    await renderUser(<KeyTestModal show apiKey={modalKey} baseUrl="https://api.example.com" onClose={vi.fn()} />)
    await screen.findByTestId('key-test-endpoint')
    fireEvent.click(screen.getByTestId('key-test-start'))
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1))
    const [url, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://api.example.com/v1/responses')
    expect(url).not.toContain('sk-test-secret')
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit' })
    expect(init.headers).toEqual({
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: 'Bearer sk-test-secret',
    })
    expect(JSON.parse(String(init.body))).toMatchObject({ model: 'response-model', input: 'hi', stream: false })
    expect(screen.getByTestId('key-test-result')).toHaveTextContent('Test passed')
    const detail = screen.getByTestId('key-test-success-detail')
    expect(detail).toHaveTextContent('response-model')
    expect(detail).toHaveTextContent('ms')
  })

  it('aborts image generation immediately when closing and ignores its late response', async () => {
    vi.mocked(fetch).mockImplementationOnce((_url, init) => {
      return new Promise((resolve) => {
        const signal = init?.signal as AbortSignal | undefined
        if (signal) signal.addEventListener('abort', () => resolve(response({ data: [{ url: 'https://images.example.com/cat.png' }] })))
      })
    })
    await renderUser(<KeySwitcher />)
    await screen.findByTestId('key-test-endpoint')
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(await screen.findByRole('option', { name: /image-model/ }))
    fireEvent.click(screen.getByTestId('key-test-start'))
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1))
    const signal = (vi.mocked(fetch).mock.calls[0]![1] as RequestInit).signal!
    expect(signal.aborted).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'hide test' }))
    await waitFor(() => expect(signal.aborted).toBe(true))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(screen.queryByTestId('key-test-result')).not.toBeInTheDocument()
    expect(screen.queryByTestId('key-test-output-image')).not.toBeInTheDocument()
  })

  it('discards a late response after the dialog closes', async () => {
    let resolveFetch!: (value: Response) => void
    vi.mocked(fetch).mockReturnValueOnce(new Promise(resolve => { resolveFetch = resolve }))
    await renderUser(<KeySwitcher />)
    await screen.findByTestId('key-test-endpoint')
    fireEvent.click(screen.getByTestId('key-test-start'))
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: 'hide test' }))
    resolveFetch(response({ output_text: 'OK' }))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(screen.queryByTestId('key-test-result')).not.toBeInTheDocument()
    expect(document.body.textContent).not.toContain('Test passed')
  })

  it('discards the previous row result when the dialog switches rows', async () => {
    let resolveFirst!: (value: Response) => void
    vi.mocked(fetch).mockReturnValueOnce(new Promise(resolve => { resolveFirst = resolve }))
    await renderUser(<KeySwitcher />)
    await screen.findByTestId('key-test-endpoint')
    fireEvent.click(screen.getByTestId('key-test-start'))
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: 'switch key' }))
    await waitFor(() => expect(mocks.native).toHaveBeenLastCalledWith('/groups/2/native-access', expect.any(AbortSignal)))
    await screen.findByTestId('key-test-endpoint')
    resolveFirst(response({ output_text: 'OK' }))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(screen.queryByTestId('key-test-result')).not.toBeInTheDocument()
    expect(screen.getByTestId('key-test-summary')).toHaveTextContent('other-key')
  })

  it('clears the previous conclusion when the model changes', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(response({ output_text: 'OK' }))
    await renderUser(<KeyTestModal show apiKey={modalKey} baseUrl="https://api.example.com" onClose={vi.fn()} />)
    await screen.findByTestId('key-test-endpoint')
    fireEvent.click(screen.getByTestId('key-test-start'))
    await screen.findByTestId('key-test-result')
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(await screen.findByRole('option', { name: /messages-model/ }))
    await waitFor(() => expect(screen.queryByTestId('key-test-result')).not.toBeInTheDocument())
  })
})
