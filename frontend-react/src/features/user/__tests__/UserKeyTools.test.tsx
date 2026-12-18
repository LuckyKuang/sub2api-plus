import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRef, useState, type Ref } from 'react'
import { adminSupportContext } from '@/utils/adminSupportContext'
import type { ApiKey } from '@/types'
import { IpGeoCell, KeyTestModal, NativeAccessFields, type NativeAccessFieldsHandle } from '../components/UserKeyTools'
import { deferred, renderUser, testKey } from './helpers'

const mocks = vi.hoisted(() => ({ native: vi.fn(), geoEntry: vi.fn(), geoFetch: vi.fn() }))
vi.mock('@/api/keyTest', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/keyTest')>(),
  fetchNativeAccess: mocks.native,
}))
vi.mock('@/utils/ipGeoLookup', () => ({ getEntry: mocks.geoEntry, fetchOne: mocks.geoFetch }))

// Requirement: native access capabilities choose aggregate-key scope over group
// scope, never fetch without a path, validate conversion only when enabled and
// copy only explicit values. Key tests block read-only/disabled/expired/quota/
// ungrouped/dedicated/conversion keys before any network request, issue one
// request per start, ignore late/aborted responses, and surface exact failures.
const capabilities = {
  models: [
    { name: 'gpt-test', platform: 'openai', endpoints: ['/v1/chat/completions'], conversion_endpoints: ['/v1/responses', '/v1/messages'], group_ids: [9, 10] },
    { name: 'image-only', platform: 'openai', endpoints: [], conversion_endpoints: ['/v1/responses'] },
  ],
  endpoints: ['/v1/responses'],
  conversion_endpoints: ['/v1/responses', '/v1/messages'],
}

const textCapabilities = {
  models: [
    { name: 'gpt-test', platform: 'openai', endpoints: ['/v1/chat/completions'], conversion_endpoints: ['/v1/responses', '/v1/chat/completions'] },
    { name: 'gpt-image-1', platform: 'openai', endpoints: ['/v1/images/generations'], conversion_endpoints: ['/v1/responses'] },
  ],
  endpoints: ['/v1/responses', '/v1/chat/completions'],
  conversion_endpoints: ['/v1/responses', '/v1/chat/completions'],
}

const testModalKey = {
  ...testKey,
  id: 1,
  name: 'Primary',
  key: 'sk-test-secret',
  status: 'active',
  group_id: 2,
  group: { id: 2, name: 'Standard', platform: 'openai' },
  quota: 20,
  quota_used: 5,
} as unknown as ApiKey

let writeText: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.clearAllMocks()
  adminSupportContext.value = null
  mocks.native.mockResolvedValue(capabilities)
  mocks.geoEntry.mockReturnValue({ status: 'idle' })
  mocks.geoFetch.mockResolvedValue(undefined)
  writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  vi.stubGlobal('fetch', vi.fn())
})
afterEach(() => { adminSupportContext.value = null })

function nativeProps(overrides: Record<string, unknown> = {}) {
  return {
    groupId: 3 as number | null,
    conversionEnabled: false,
    client: 'codex',
    endpoint: '',
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'sk-secret',
    onConversionEnabledChange: vi.fn(),
    onClientChange: vi.fn(),
    onEndpointChange: vi.fn(),
    ...overrides,
  }
}

function NativeHarness({ initial, apiRef, onUpdate }: { initial: ReturnType<typeof nativeProps>; apiRef?: Ref<NativeAccessFieldsHandle>; onUpdate: (next: (value: ReturnType<typeof nativeProps>) => void) => void }) {
  const [props, setProps] = useState(initial)
  onUpdate(setProps)
  return <NativeAccessFields {...props} ref={apiRef} />
}

async function renderNative(initial: ReturnType<typeof nativeProps>, apiRef?: Ref<NativeAccessFieldsHandle>) {
  let update!: (next: ReturnType<typeof nativeProps>) => void
  const view = await renderUser(<NativeHarness initial={initial} apiRef={apiRef} onUpdate={setter => { update = setter }} />)
  return {
    view,
    update: async (next: ReturnType<typeof nativeProps>) => { await act(async () => { update(next) }) },
  }
}

describe('IpGeoCell', () => {
  it('fetches on demand and refreshes a resolved location, opening the external lookup', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    mocks.geoEntry.mockReturnValueOnce({ status: 'idle' })
    const first = await renderUser(<IpGeoCell ip="8.8.8.8" />)
    const button = screen.getByRole('button', { name: 'Fetch region' })
    mocks.geoEntry.mockReturnValue({ status: 'loading' })
    fireEvent.click(button)
    expect(mocks.geoFetch).toHaveBeenCalledWith('8.8.8.8', false)
    await waitFor(() => expect(mocks.geoEntry).toHaveBeenCalledTimes(2))
    expect(screen.getByText('Fetching...')).toBeInTheDocument()

    const entry = {
      status: 'success',
      label: 'US · California · Mountain View',
      detail: { organization: 'Google', timezone: 'America/Los_Angeles', accuracy: 5, latitude: '1', longitude: '2' },
    }
    mocks.geoEntry.mockReturnValue(entry)
    first.rerender(<IpGeoCell ip="8.8.8.8" />)
    const label = screen.getByRole('button', { name: 'US · California · Mountain View' })
    expect(label).toHaveAttribute('title', 'ISP: Google\nTimezone: America/Los_Angeles\nAccuracy: 5km\nCoordinates: 1, 2')
    fireEvent.click(label)
    expect(open).toHaveBeenCalledWith('https://www.iplocation.net/ip-lookup?query=8.8.8.8', '_blank', 'noopener,noreferrer')
    fireEvent.click(screen.getByTitle('Refresh region info'))
    expect(mocks.geoFetch).toHaveBeenLastCalledWith('8.8.8.8', true)
  })

  it('shows failure, private and partial detail states without requesting private addresses', async () => {
    mocks.geoEntry.mockReturnValueOnce({ status: 'error' }).mockReturnValueOnce({ status: 'private' }).mockReturnValueOnce({ status: 'success', label: 'Only country', detail: { countryCode: 'US' } })
    const first = await renderUser(<IpGeoCell ip="8.8.8.8" />)
    const failed = screen.getByRole('button', { name: 'Failed' })
    expect(failed.className).toContain('text-red-600')
    fireEvent.click(failed)
    expect(mocks.geoFetch).toHaveBeenCalledWith('8.8.8.8', false)

    mocks.geoEntry.mockReturnValue({ status: 'private' })
    first.rerender(<IpGeoCell ip="192.168.1.1" />)
    expect(screen.getByText('Private address')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()

    mocks.geoEntry.mockReturnValue({ status: 'success', label: 'Only country', detail: { countryCode: 'US' } })
    first.rerender(<IpGeoCell ip="1.1.1.1" />)
    expect(screen.getByRole('button', { name: 'Only country' })).toHaveAttribute('title', '')
  })
})

describe('NativeAccessFields capability loading and rendering', () => {
  it('does not request capabilities without an aggregate key or group and exposes native mode copy', async () => {
    await renderUser(<NativeAccessFields {...nativeProps({ groupId: null, apiKey: 'sk-secret' })} />)
    expect(screen.getByText('Composite access')).toBeInTheDocument()
    expect(screen.getByTestId('composite-native-mode')).toHaveTextContent('Native mode')
    expect(mocks.native).not.toHaveBeenCalled()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy API key' })) })
    expect(writeText).toHaveBeenCalledExactlyOnceWith('sk-secret')
  })

  it('prefers aggregate key capabilities, renders all model endpoints and aggregate group headers', async () => {
    await renderUser(<NativeAccessFields {...nativeProps({ groupId: 3, aggregateKeyId: 5, conversionEnabled: false })} />)
    expect(await screen.findByText('gpt-test')).toBeInTheDocument()
    expect(mocks.native).toHaveBeenCalledExactlyOnceWith('/keys/5/native-access', expect.any(AbortSignal))
    expect(screen.getByText('https://api.example.com/v1/chat/completions')).toBeInTheDocument()
    expect(screen.getByText('No model supports this client and endpoint combination.')).toBeInTheDocument()
    expect(screen.getByText('X-Composite-Group-ID: 9')).toBeInTheDocument()
    expect(screen.getByText('X-Composite-Group-ID: 10')).toBeInTheDocument()
    expect(screen.getByText('gpt-test')).toBeInTheDocument()
    expect(screen.getByTestId('aggregate-native-groups')).toBeInTheDocument()
  })

  it('uses group capabilities without aggregate group headers and reports a failed load', async () => {
    const first = await renderNative(nativeProps({ groupId: 3, aggregateKeyId: undefined }))
    await screen.findByText('gpt-test')
    expect(mocks.native).toHaveBeenCalledWith('/groups/3/native-access', expect.any(AbortSignal))
    expect(screen.queryByTestId('aggregate-native-groups')).not.toBeInTheDocument()

    mocks.native.mockRejectedValueOnce(new Error('forbidden'))
    await first.update(nativeProps({ groupId: 4, aggregateKeyId: undefined }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load access capabilities. Retry by selecting the group again.')
    expect(mocks.native).toHaveBeenLastCalledWith('/groups/4/native-access', expect.any(AbortSignal))
  })

  it('shows loading and a reset validation/error state when the group changes', async () => {
    const pending = deferred<typeof capabilities>()
    mocks.native.mockReturnValueOnce(pending.promise)
    const ref = createRef<NativeAccessFieldsHandle>()
    const view = await renderNative(nativeProps({ groupId: 3 }), ref)
    expect(screen.getByText('Loading...')).toBeInTheDocument()
    pending.resolve(capabilities)
    await screen.findByText('gpt-test')
    mocks.native.mockResolvedValueOnce(capabilities)
    await view.update(nativeProps({ groupId: 4, conversionEnabled: true, endpoint: '/v1/messages' }))
    await waitFor(() => expect(mocks.native).toHaveBeenCalledTimes(2))
    act(() => { expect(ref.current!.validate()).toBe(false) })
    expect(screen.getByRole('alert')).toHaveTextContent('No common converter is available for every model.')
    mocks.native.mockResolvedValueOnce(capabilities)
    await view.update(nativeProps({ groupId: 5, conversionEnabled: true, endpoint: '/v1/messages' }))
    await waitFor(() => expect(mocks.native).toHaveBeenCalledTimes(3))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('NativeAccessFields conversion configuration', () => {
  it('auto-selects the first supported endpoint only when editable and conversion is enabled', async () => {
    const props = nativeProps({ groupId: 3, conversionEnabled: true, client: 'codex', endpoint: '' })
    const view = await renderNative(props)
    await waitFor(() => expect(props.onEndpointChange).toHaveBeenCalledExactlyOnceWith('/v1/responses'))
    expect(props.onClientChange).toHaveBeenCalledWith('codex')

    const onChange = vi.fn()
    const onEndpoint = vi.fn()
    mocks.native.mockResolvedValueOnce(capabilities)
    await view.update(nativeProps({ groupId: 4, conversionEnabled: true, endpoint: '', editable: false, onClientChange: onChange, onEndpointChange: onEndpoint }))
    await waitFor(() => expect(mocks.native).toHaveBeenCalledTimes(2))
    expect(onChange).not.toHaveBeenCalled()
    expect(onEndpoint).not.toHaveBeenCalled()
    expect(screen.queryByTestId('composite-conversion-toggle')).not.toBeInTheDocument()
  })

  it('emits conversion toggles, selects compatible clients/endpoints and validates a complete conversion', async () => {
    const props = nativeProps({ groupId: 3, conversionEnabled: true, client: 'codex', endpoint: '/v1/responses' })
    const ref = createRef<NativeAccessFieldsHandle>()
    await renderUser(<NativeAccessFields {...props} ref={ref} />)
    await waitFor(() => expect(screen.getAllByText('gpt-test').length).toBeGreaterThan(0))
    const toggle = screen.getByTestId('composite-conversion-toggle')
    fireEvent.click(toggle)
    expect(props.onConversionEnabledChange).toHaveBeenCalledWith(false)
    expect(props.onClientChange).toHaveBeenCalledWith('')
    expect(props.onEndpointChange).toHaveBeenCalledWith('')

    const client = screen.getByRole('combobox', { name: 'Client' })
    fireEvent.click(client)
    fireEvent.click(await screen.findByRole('option', { name: 'Claude Code' }))
    expect(props.onClientChange).toHaveBeenCalledWith('claude')
    expect(props.onEndpointChange).toHaveBeenCalledWith('/v1/messages')

    const endpoint = screen.getByRole('combobox', { name: 'Unified endpoint' })
    fireEvent.click(endpoint)
    await screen.findByRole('option', { name: 'HTTP /v1/responses' })
    fireEvent.click(screen.getByRole('option', { name: 'HTTP /v1/responses' }))
    expect(props.onEndpointChange).toHaveBeenLastCalledWith('/v1/responses')
    act(() => { expect(ref.current!.validate()).toBe(true) })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('renders codex, claude, responses, messages and chat examples and copies each value', async () => {
    const props = nativeProps({ groupId: 3, conversionEnabled: true, client: 'codex', endpoint: '/v1/responses', apiKey: 'sk-secret' })
    const view = await renderNative(props)
    const waitModels = () => waitFor(() => expect(screen.getAllByText('gpt-test').length).toBeGreaterThan(0))
    await waitModels()
    const pre = () => view.view.container.querySelector('pre')!.textContent
    expect(pre()).toContain('# config.toml')
    expect(pre()).toContain('model = "gpt-test"')
    expect(pre()).toContain('base_url = "https://api.example.com/v1"')
    expect(pre()).toContain('COMPOSITE_API_KEY=sk-secret')
    expect(screen.getByText('https://api.example.com/v1')).toBeInTheDocument()
    expect(screen.getByText('https://api.example.com/v1/responses')).toBeInTheDocument()

    const buttons = screen.getAllByRole('button').filter(button => /Copy/.test(button.textContent ?? ''))
    expect(buttons).toHaveLength(3)
    await act(async () => { buttons.forEach(button => fireEvent.click(button)) })
    expect(writeText.mock.calls.map(call => call[0])).toEqual([
      'https://api.example.com/v1',
      'sk-secret',
      expect.stringContaining('# config.toml'),
    ])
    writeText.mockRejectedValueOnce(new Error('denied'))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy Base URL' })) })
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to copy')

    await view.update(nativeProps({ groupId: 4, conversionEnabled: true, client: 'claude', endpoint: '/v1/messages', baseUrl: 'https://api.example.com/v1/' }))
    await waitModels()
    expect(pre()).toContain('"ANTHROPIC_BASE_URL": "https://api.example.com"')
    expect(pre()).toContain('"ANTHROPIC_AUTH_TOKEN": "sk-secret"')
    expect(pre()).toContain('"ANTHROPIC_MODEL": "gpt-test"')
    expect(screen.getByText('https://api.example.com/v1/messages')).toBeInTheDocument()

    await view.update(nativeProps({ groupId: 5, conversionEnabled: true, client: 'custom', endpoint: '/v1/chat/completions', baseUrl: '' }))
    await waitModels()
    expect(pre()).toContain(`curl '${window.location.origin}/v1/chat/completions'`)
    expect(pre()).toContain("Authorization: Bearer sk-secret")
    expect(pre()).toContain('"messages"')

    await view.update(nativeProps({ groupId: 6, conversionEnabled: true, client: 'custom', endpoint: '/v1/messages', baseUrl: '' }))
    await waitModels()
    expect(pre()).toContain('x-api-key: sk-secret')
    expect(pre()).toContain('anthropic-version: 2023-06-01')
  })
})

function response(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(body === undefined ? undefined : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })
}

function KeyHarness({ initial = testModalKey, baseUrl = 'https://api.example.com', onClose = vi.fn() }: { initial?: ApiKey; baseUrl?: string; onClose?: () => void }) {
  const [key, setKey] = useState(initial)
  return <>
    <button onClick={() => setKey(value => ({ ...(value as ApiKey), status: 'disabled' } as ApiKey))}>disable key</button>
    <KeyTestModal apiKey={key} baseUrl={baseUrl} onClose={onClose} />
  </>
}

async function waitCandidates() {
  return screen.findByTestId('key-test-endpoint')
}

describe('KeyTestModal blockers and candidate state', () => {
  it.each([
    ['disabled status', { status: 'disabled' }, 'This key is disabled. Enable it before testing.'],
    ['inactive status', { status: 'inactive' }, 'This key is disabled. Enable it before testing.'],
    ['expired status', { status: 'expired' }, 'This key has expired.'],
    ['past expiry date', { expires_at: '2000-01-01T00:00:00Z' }, 'This key has expired.'],
    ['quota exhausted status', { status: 'quota_exhausted' }, 'This key’s quota is exhausted.'],
    ['used quota at limit', { quota: 10, quota_used: 10 }, 'This key’s quota is exhausted.'],
    ['ungrouped single key', { group_id: null, group: undefined }, 'This key is not bound to a group. Testing requires a group or aggregate scope.'],
    ['dedicated client group', { group: { id: 2, name: 'Dedicated', platform: 'anthropic', claude_code_only: true } }, 'This group requires a dedicated client, so the browser test is unavailable.'],
    ['unsupported conversion endpoint', { group: { id: 2, name: 'Composite', platform: 'composite' }, conversion_enabled: true, default_endpoint: '/v1/unknown' }, 'This key’s conversion endpoint is not supported by browser testing.'],
  ])('blocks %s before loading capabilities', async (_label, overrides, message) => {
    await renderUser(<KeyTestModal apiKey={{ ...testModalKey, ...overrides } as never} onClose={vi.fn()} />)
    expect(screen.getByTestId('key-test-blocked')).toHaveTextContent(message)
    expect(screen.getByTestId('key-test-start')).toBeDisabled()
    expect(mocks.native).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('blocks read-only assistance without sending a request', async () => {
    await renderUser(<KeyTestModal apiKey={testModalKey} onClose={vi.fn()} />)
    act(() => { adminSupportContext.value = { userId: 8, actorId: 76 } })
    expect(await screen.findByTestId('key-test-blocked')).toHaveTextContent('Read-only assistance cannot send a test request.')
    expect(screen.getByTestId('key-test-start')).toBeDisabled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('shows loading, retries a failed capability read and reports empty scopes', async () => {
    const pending = deferred<typeof textCapabilities>()
    mocks.native.mockReturnValueOnce(pending.promise)
    const first = await renderUser(<KeyTestModal apiKey={testModalKey} onClose={vi.fn()} />)
    expect(screen.getByTestId('key-test-loading')).toHaveTextContent('Loading available models…')
    expect(screen.getByTestId('key-test-start')).toBeDisabled()
    pending.resolve(textCapabilities)
    await waitCandidates()
    first.unmount()

    mocks.native.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(textCapabilities)
    const second = await renderUser(<KeyTestModal apiKey={testModalKey} onClose={vi.fn()} />)
    expect(await screen.findByTestId('key-test-load-error')).toHaveTextContent('Could not load available models. This does not mean the key is invalid. Try again later.')
    fireEvent.click(screen.getByTestId('key-test-retry'))
    await waitCandidates()
    second.unmount()

    mocks.native.mockResolvedValue({ ...textCapabilities, models: [] })
    const third = await renderUser(<KeyTestModal apiKey={testModalKey} onClose={vi.fn()} />)
    expect(await screen.findByTestId('key-test-no-capability')).toHaveTextContent('This key has no model that the browser can test.')
    third.unmount()

    const custom = { ...testModalKey, group_id: null, group: undefined, group_binding_mode: 'custom', aggregate_group_ids: [] }
    const fourth = await renderUser(<KeyTestModal apiKey={custom as never} onClose={vi.fn()} />)
    expect(await screen.findByTestId('key-test-no-capability')).toHaveTextContent('This aggregate key currently has no available models.')
    expect(screen.getByTestId('key-test-scope')).toHaveTextContent('Custom groups (0)')
    expect(mocks.native).toHaveBeenCalledWith('/keys/1/native-access', expect.any(AbortSignal))
    fourth.unmount()
  })

  it('shows the exact scope label and aggregate capabilities path for every scope mode', async () => {
    const all = { ...testModalKey, group_id: null, group: undefined, group_binding_mode: 'all' }
    const first = await renderUser(<KeyTestModal apiKey={all as never} onClose={vi.fn()} />)
    expect(screen.getByTestId('key-test-scope')).toHaveTextContent('All authorized pay-as-you-go groups')
    await waitCandidates()
    expect(mocks.native).toHaveBeenCalledWith('/keys/1/native-access', expect.any(AbortSignal))
    first.unmount()

    const custom = { ...testModalKey, group_id: null, group: undefined, group_binding_mode: 'custom', aggregate_group_ids: [2, 3] }
    mocks.native.mockResolvedValue(textCapabilities)
    const second = await renderUser(<KeyTestModal apiKey={custom as never} onClose={vi.fn()} />)
    expect(screen.getByTestId('key-test-scope')).toHaveTextContent('Custom groups (2)')
    await waitCandidates()
    second.unmount()

    const single = { ...testModalKey, group: { id: 2, name: 'Standard', platform: 'openai' } }
    mocks.native.mockResolvedValue(textCapabilities)
    const third = await renderUser(<KeyTestModal apiKey={single as never} onClose={vi.fn()} />)
    expect(screen.getByTestId('key-test-scope')).toHaveTextContent('Group: Standard')
    await waitCandidates()
    third.unmount()

    const unnamed = { ...testModalKey, group: undefined }
    mocks.native.mockResolvedValue(textCapabilities)
    await renderUser(<KeyTestModal apiKey={unnamed as never} onClose={vi.fn()} />)
    expect(screen.getByTestId('key-test-scope')).toHaveTextContent('Group: #2')
  })
})

describe('KeyTestModal requests, results and lifecycle', () => {
  it('sends one trimmed chat request, renders the response and ignores duplicate starts while pending', async () => {
    const pending = deferred<Response>()
    vi.mocked(fetch).mockReturnValue(pending.promise)
    await renderUser(<KeyTestModal apiKey={testModalKey} baseUrl="https://api.example.com" onClose={vi.fn()} />)
    await waitCandidates()
    const prompt = screen.getByTestId('key-test-prompt')
    fireEvent.change(prompt, { target: { value: '  hello  ' } })
    const start = screen.getByTestId('key-test-start')
    fireEvent.click(start); fireEvent.click(start)
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://api.example.com/v1/chat/completions')
    expect(init).toEqual(expect.objectContaining({ method: 'POST', credentials: 'omit', cache: 'no-store' }))
    expect(JSON.parse(String(init.body))).toEqual({
      model: 'gpt-test', messages: [{ role: 'user', content: 'hello' }], stream: false, max_tokens: 128,
    })
    expect(start).toBeDisabled()
    await act(async () => pending.resolve(response({ choices: [{ message: { content: 'hello back' } }] }, 200, { 'X-Request-ID': 'req-1' })))
    expect(await screen.findByTestId('key-test-result')).toHaveTextContent('Test passed')
    expect(screen.getByTestId('key-test-success-detail')).toHaveTextContent('Model gpt-test')
    expect(screen.getByTestId('key-test-output-text')).toHaveTextContent('hello back')
  })

  it('selects an image model, sends the image request and turns a failed image render into a failure', async () => {
    mocks.native.mockResolvedValue(textCapabilities)
    vi.mocked(fetch).mockResolvedValue(response({ data: [{ b64_json: 'AAAA' }] }))
    await renderUser(<KeyTestModal apiKey={testModalKey} baseUrl="https://api.example.com" onClose={vi.fn()} />)
    await waitCandidates()
    fireEvent.click(screen.getByRole('combobox', { name: 'Test model' }))
    fireEvent.click(await screen.findByRole('option', { name: /gpt-image-1/ }))
    expect(screen.getByTestId('key-test-endpoint')).toHaveTextContent('Images')
    expect(screen.getByTestId('key-test-prompt').closest('div')).toHaveTextContent('Describe the image you want to generate.')
    fireEvent.click(screen.getByTestId('key-test-start'))
    const [url, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://api.example.com/v1/images/generations')
    expect(JSON.parse(String(init.body))).toEqual({ model: 'gpt-image-1', prompt: 'hi', n: 1 })
    const image = await screen.findByTestId('key-test-output-image')
    expect(image).toHaveAttribute('src', 'data:image/png;base64,AAAA')
    fireEvent.error(image)
    expect(await screen.findByTestId('key-test-failure-reason')).toHaveTextContent('No valid generated image was returned.')
  })

  it.each([
    ['auth', 401, { error: { type: 'invalid_api_key' } }, 'The gateway rejected this key.'],
    ['access', 403, { error: { code: 'forbidden' } }, 'This key cannot access the selected model or group.'],
    ['quota', 402, { error: { code: 'insufficient_quota' } }, 'Balance or quota is insufficient.'],
    ['rate', 429, { error: { message: 'rate limit' } }, 'The request was rate limited.'],
    ['model', 404, { error: { code: 'model_not_found' } }, 'The selected model is unavailable for this key.'],
    ['upstream', 502, { error: { message: 'bad gateway' } }, 'The upstream service or gateway is temporarily unavailable.'],
    ['invalid request', 400, { error: { code: 'invalid_request' } }, 'The gateway rejected the test request.'],
    ['policy envelope', 200, { type: 'error', error: { code: 'content_policy_violation' }, request_id: 'req-policy' }, 'The gateway security audit rejected this test request.'],
    ['empty success', 200, { choices: [{ message: { content: '' } }] }, 'Unable to confirm a valid text response.'],
    ['malformed success', 200, 'not-json', 'Unable to confirm a valid text response.'],
  ])('reports the %s failure reason without claiming success', async (_label, status, body, expected) => {
    const hasPayloadId = !!body && typeof body === 'object' && !!(body as { request_id?: string }).request_id
    vi.mocked(fetch).mockResolvedValue(
      typeof body === 'string'
        ? new Response(body, { status, headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req-header' } })
        : response(body, status, hasPayloadId ? {} : { 'X-Request-Id': 'req-header' }),
    )
    await renderUser(<KeyTestModal apiKey={testModalKey} baseUrl="https://api.example.com" onClose={vi.fn()} />)
    await waitCandidates()
    fireEvent.click(screen.getByTestId('key-test-start'))
    expect(await screen.findByTestId('key-test-failure-reason')).toHaveTextContent(expected)
    expect(screen.queryByTestId('key-test-output-text')).not.toBeInTheDocument()
    if (body && typeof body === 'object' && (body as { request_id?: string }).request_id) {
      expect(screen.getByTestId('key-test-request-id')).toHaveTextContent('req-policy')
    } else {
      expect(screen.getByTestId('key-test-request-id')).toHaveTextContent('req-header')
    }
  })

  it('classifies a network rejection and a client timeout without a success result', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline')).mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    }))
    const first = await renderUser(<KeyTestModal apiKey={testModalKey} baseUrl="https://api.example.com" onClose={vi.fn()} />)
    await waitCandidates()
    fireEvent.click(screen.getByTestId('key-test-start'))
    expect(await screen.findByTestId('key-test-failure-reason')).toHaveTextContent('Unable to confirm: the network request failed')
    first.unmount()

    const second = await renderUser(<KeyTestModal apiKey={testModalKey} baseUrl="https://api.example.com" onClose={vi.fn()} />)
    await waitCandidates()
    vi.useFakeTimers()
    fireEvent.click(screen.getByTestId('key-test-start'))
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    vi.useRealTimers()
    expect(screen.getByTestId('key-test-failure-reason')).toHaveTextContent('Unable to confirm: the request timed out.')
    second.unmount()
  })

  it('clears a result when the model or prompt changes and closes the dialog', async () => {
    vi.mocked(fetch).mockResolvedValue(response({ choices: [{ message: { content: 'ok' } }] }))
    const onClose = vi.fn()
    await renderUser(<KeyTestModal apiKey={testModalKey} baseUrl="https://api.example.com" onClose={onClose} />)
    await waitCandidates()
    fireEvent.click(screen.getByTestId('key-test-start'))
    await screen.findByTestId('key-test-result')
    fireEvent.change(screen.getByTestId('key-test-prompt'), { target: { value: 'different' } })
    expect(screen.queryByTestId('key-test-result')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('aborts and ignores a late response when the key becomes blocked', async () => {
    const pending = deferred<Response>()
    vi.mocked(fetch).mockReturnValue(pending.promise)
    await renderUser(<KeyHarness />)
    await waitCandidates()
    fireEvent.click(screen.getByTestId('key-test-start'))
    const signal = (vi.mocked(fetch).mock.calls[0][1] as RequestInit).signal!
    expect(signal.aborted).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'disable key' }))
    await waitFor(() => expect(screen.getByTestId('key-test-blocked')).toBeInTheDocument())
    expect(signal.aborted).toBe(true)
    await act(async () => pending.resolve(response({ choices: [{ message: { content: 'late' } }] })))
    expect(screen.queryByTestId('key-test-result')).not.toBeInTheDocument()
    expect(screen.queryByTestId('key-test-output-text')).not.toBeInTheDocument()
  })

  it('uses the conversion endpoint and antigravity path prefix when building candidates and requests', async () => {
    const antigravity = { ...testModalKey, group: { id: 2, name: 'AG', platform: 'antigravity' } }
    mocks.native.mockResolvedValue({
      models: [{ name: 'gemini-test', platform: 'gemini', endpoints: ['/v1/chat/completions'], conversion_endpoints: ['/v1/chat/completions'] }],
      endpoints: ['/v1/chat/completions'], conversion_endpoints: ['/v1/chat/completions'],
    })
    vi.mocked(fetch).mockResolvedValue(response({ choices: [{ message: { content: 'ok' } }] }))
    await renderUser(<KeyTestModal apiKey={antigravity as never} baseUrl="https://api.example.com/v1" onClose={vi.fn()} />)
    await waitCandidates()
    expect(screen.getByTestId('key-test-endpoint')).toHaveTextContent('/antigravity/v1/chat/completions')
    fireEvent.click(screen.getByTestId('key-test-start'))
    await screen.findByTestId('key-test-result')
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe('https://api.example.com/antigravity/v1/chat/completions')
  })
})
