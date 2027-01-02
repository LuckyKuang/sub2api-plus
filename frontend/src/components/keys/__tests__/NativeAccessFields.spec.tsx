import { createRef, useState } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import NativeAccessFields from '../NativeAccessFields'

const api = vi.hoisted(() => ({ get: vi.fn() }))
const copyToClipboard = vi.hoisted(() => vi.fn())
vi.mock('@/api/client', () => ({ apiClient: api }))
vi.mock('@/hooks/useClipboard', () => ({ useClipboard: () => ({ copied: false, copyToClipboard }) }))
vi.mock('i18next', () => ({
  default: {
    t: (key: string) => key,
    resolvedLanguage: 'en',
    language: 'en',
    on: vi.fn(),
    off: vi.fn(),
  },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const conversionEndpoints = ['/v1/responses', '/v1/messages']
const models = [
  { name: 'gpt-6.1-sol', platform: 'openai', endpoints: ['/v1/responses'], conversion_endpoints: conversionEndpoints },
  { name: 'claude-opus-5-5', platform: 'anthropic', endpoints: ['/v1/messages'], conversion_endpoints: conversionEndpoints },
]
const catalog = (overrides: Record<string, unknown> = {}) => ({
  data: { endpoints: conversionEndpoints, conversion_endpoints: conversionEndpoints, models, ...overrides },
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

interface HarnessProps {
  initialEnabled?: boolean
  initialClient?: string
  initialEndpoint?: string
  groupId?: number | null
  aggregateKeyId?: number
  editable?: boolean
  baseUrl?: string
  apiKey?: string
  className?: string
}
function Harness({ initialEnabled = false, initialClient = '', initialEndpoint = '', groupId = 1, aggregateKeyId, editable = true, baseUrl = 'https://example.test', apiKey = 'test-key', className }: HarnessProps) {
  const [enabled, setEnabled] = useState(initialEnabled)
  const [client, setClient] = useState(initialClient)
  const [endpoint, setEndpoint] = useState(initialEndpoint)
  return <>
    <NativeAccessFields
      conversionEnabled={enabled}
      groupId={groupId}
      aggregateKeyId={aggregateKeyId}
      client={client}
      endpoint={endpoint}
      baseUrl={baseUrl}
      apiKey={apiKey}
      editable={editable}
      className={className}
      onUpdateConversionEnabled={setEnabled}
      onUpdateClient={setClient}
      onUpdateEndpoint={setEndpoint}
    />
    <output data-testid="state">{JSON.stringify({ enabled, client, endpoint })}</output>
  </>
}
const state = () => JSON.parse(screen.getByTestId('state').textContent!) as { enabled: boolean; client: string; endpoint: string }
function choose(combobox: HTMLElement, label: string) {
  fireEvent.click(combobox)
  fireEvent.click(screen.getByRole('option', { name: label }))
}

beforeEach(() => {
  api.get.mockReset()
  api.get.mockResolvedValue(catalog())
  copyToClipboard.mockReset()
})

describe('NativeAccessFields', () => {
  it('loads the aggregate key catalog without conversion controls and exposes group headers', async () => {
    api.get.mockResolvedValueOnce({ data: {
      endpoints: ['/v1/responses'],
      conversion_endpoints: ['/v1/responses'],
      models: [
        { name: 'gpt-6.1-sol', platform: 'openai', endpoints: ['/v1/responses'], conversion_endpoints: ['/v1/responses'], group_ids: [7, 12] },
        { name: 'empty-model', platform: 'custom', endpoints: [], conversion_endpoints: [] },
      ],
    } })
    render(<NativeAccessFields aggregateKeyId={44} groupId={1} client="" endpoint="" editable={false} baseUrl="https://example.test/" apiKey="test-key" />)

    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/keys/44/native-access', expect.objectContaining({ signal: expect.any(AbortSignal) })))
    expect(screen.queryByTestId('composite-conversion-toggle')).not.toBeInTheDocument()
    expect(screen.queryAllByRole('combobox')).toHaveLength(0)
    const details = screen.getByText('nativeAccess.allModels').closest('details')!
    expect(details).toHaveAttribute('open')
    expect(details).toHaveTextContent('gpt-6.1-sol')
    expect(details).toHaveTextContent('openai')
    expect(details).toHaveTextContent('https://example.test/v1/responses')
    expect(details).toHaveTextContent('empty-model')
    expect(details).toHaveTextContent('nativeAccess.noModels')
    expect(screen.getByTestId('aggregate-native-groups')).toHaveTextContent('X-Composite-Group-ID: 7')
    expect(screen.getByTestId('aggregate-native-groups')).toHaveTextContent('X-Composite-Group-ID: 12')

    fireEvent.click(screen.getByRole('button', { name: 'nativeAccess.copyKey' }))
    expect(copyToClipboard).toHaveBeenCalledExactlyOnceWith('test-key')
  })

  it('shows native mode by default and lists every available model without selecting conversion controls', async () => {
    render(<Harness className="native-row" editable={false} />)

    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/groups/1/native-access', expect.objectContaining({ signal: expect.any(AbortSignal) })))
    expect(screen.getByTestId('composite-native-mode')).toHaveTextContent('nativeAccess.nativeMode')
    expect(screen.queryByTestId('composite-conversion-toggle')).not.toBeInTheDocument()
    expect(screen.queryAllByRole('combobox')).toHaveLength(0)
    const details = screen.getByText('nativeAccess.allModels').closest('details')!
    expect(details).toHaveAttribute('open')
    expect(details).toHaveTextContent('https://example.test/v1/responses')
    expect(details).toHaveTextContent('https://example.test/v1/messages')
    expect(screen.getByTestId('native-access')).toHaveClass('native-row')
    expect(screen.queryByTestId('aggregate-native-groups')).not.toBeInTheDocument()
  })

  it('keeps previously saved display preferences native until explicitly enabled', async () => {
    render(<Harness initialEnabled={false} initialClient="codex" initialEndpoint="/v1/responses" />)
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/groups/1/native-access', expect.objectContaining({ signal: expect.any(AbortSignal) })))
    expect(screen.getByTestId('composite-conversion-toggle')).not.toBeChecked()
    expect(screen.queryAllByRole('combobox')).toHaveLength(0)
    expect(screen.getByTestId('composite-native-mode')).toHaveTextContent('nativeAccess.nativeMode')
    expect(state()).toEqual({ enabled: false, client: 'codex', endpoint: '/v1/responses' })
    expect(screen.getAllByText('gpt-6.1-sol').length).toBeGreaterThan(0)
  })

  it('does not request capabilities without a group or aggregate key URL', async () => {
    render(<NativeAccessFields groupId={null} client="" endpoint="" editable={false} />)

    await act(async () => {})
    expect(api.get).not.toHaveBeenCalled()
    expect(screen.queryByText('common.loading')).not.toBeInTheDocument()
  })

  it.each([
    ['rejected request', () => Promise.reject(new Error('network down'))],
    ['malformed payload', () => Promise.resolve({ data: { models: null, conversion_endpoints: null } })],
  ])('reports a safe load failure for a %s', async (_label, respond) => {
    api.get.mockImplementationOnce(respond)
    render(<Harness initialEnabled />)

    expect(await screen.findByRole('alert')).toHaveTextContent('nativeAccess.loadFailed')
    expect(screen.queryByText('nativeAccess.allModels')).not.toBeInTheDocument()
  })

  it('disables endpoint selection while loading and ignores loading-state actions', async () => {
    const pending = deferred<ReturnType<typeof catalog>>()
    api.get.mockReturnValueOnce(pending.promise)
    render(<Harness initialEnabled initialClient="codex" initialEndpoint="/v1/responses" />)

    expect(screen.getByText('common.loading')).toBeVisible()
    const endpointTrigger = screen.getAllByRole('combobox')[1]!
    expect(endpointTrigger).toHaveAttribute('aria-disabled', 'true')

    await act(async () => pending.resolve(catalog()))
    expect(screen.queryByText('common.loading')).not.toBeInTheDocument()
    expect(endpointTrigger).not.toHaveAttribute('aria-disabled', 'true')
    expect(screen.getAllByText('gpt-6.1-sol').length).toBeGreaterThan(0)
  })

  it('enables conversion, selects a compatible endpoint and clears both selections when disabled', async () => {
    render(<Harness groupId={1} />)
    await waitFor(() => expect(api.get).toHaveBeenCalled())

    fireEvent.click(screen.getByTestId('composite-conversion-toggle'))
    expect(state()).toEqual({ enabled: true, client: 'custom', endpoint: '/v1/responses' })
    expect(screen.getByText('nativeAccess.conversionHint')).toBeVisible()
    expect(screen.getAllByText('https://example.test/v1/responses').length).toBeGreaterThan(0)
    expect(screen.getByText('https://example.test/v1')).toBeVisible()
    expect(screen.getAllByText(/gpt-6\.1-sol/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/claude-opus-5-5/).length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('button', { name: 'nativeAccess.copyBase' }))
    fireEvent.click(screen.getByRole('button', { name: 'nativeAccess.copyKey' }))
    fireEvent.click(screen.getByRole('button', { name: 'nativeAccess.copyExample' }))
    expect(copyToClipboard.mock.calls).toEqual([
      ['https://example.test/v1'],
      ['test-key'],
      [expect.stringContaining('curl \'https://example.test/v1/responses\'')],
    ])

    const combos = screen.getAllByRole('combobox')
    choose(combos[0]!, 'Claude Code')
    expect(state()).toEqual({ enabled: true, client: 'claude', endpoint: '/v1/messages' })
    expect(screen.getByText(/"ANTHROPIC_BASE_URL": "https:\/\/example\.test"/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'nativeAccess.copyBase' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'nativeAccess.copyBase' }))
    expect(copyToClipboard).toHaveBeenLastCalledWith('https://example.test')

    fireEvent.click(screen.getByTestId('composite-conversion-toggle'))
    expect(state()).toEqual({ enabled: false, client: '', endpoint: '' })
    expect(screen.getByTestId('composite-native-mode')).toBeVisible()
  })

  it('keeps saved conversion preferences and disables clients without supported endpoints', async () => {
    api.get.mockResolvedValueOnce({ data: {
      endpoints: ['/v1/responses'],
      conversion_endpoints: ['/v1/responses'],
      models: [{ name: 'gpt-6.1-sol', platform: 'openai', endpoints: ['/v1/responses'], conversion_endpoints: ['/v1/responses'] }],
    } })
    render(<Harness initialEnabled initialClient="custom" initialEndpoint="/v1/responses" />)
    await waitFor(() => expect(screen.getAllByText('gpt-6.1-sol').length).toBeGreaterThan(0))
    expect(state()).toEqual({ enabled: true, client: 'custom', endpoint: '/v1/responses' })

    fireEvent.click(screen.getAllByRole('combobox')[0]!)
    expect(screen.getByRole('option', { name: 'Codex' })).not.toHaveAttribute('aria-disabled')
    expect(screen.getByRole('option', { name: 'Claude Code' })).toHaveAttribute('aria-disabled', 'true')
  })

  it('renders the Codex example for a saved Codex configuration and strips a trailing v1 base', async () => {
    render(<Harness initialEnabled initialClient="codex" initialEndpoint="/v1/responses" baseUrl="https://example.test/v1/" apiKey="test-key" />)

    await waitFor(() => expect(screen.getAllByText('gpt-6.1-sol').length).toBeGreaterThan(0))
    const example = screen.getByText(/# config\.toml/)
    expect(example).toHaveTextContent('"gpt-6.1-sol"')
    expect(example).toHaveTextContent('base_url = "https://example.test/v1"')
    expect(example).toHaveTextContent('COMPOSITE_API_KEY=test-key')
    expect(screen.getAllByText('https://example.test/v1/responses').length).toBeGreaterThan(0)
  })

  it.each([
    ['/v1/responses', "Authorization: Bearer te'\"'\"'st", '"input":"Hello"'],
    ['/v1/chat/completions', "Authorization: Bearer te'\"'\"'st", '"messages":[{"role":"user","content":"Hello"}]'],
    ['/v1/messages', "x-api-key: te'\"'\"'st", '"max_tokens":1024'],
  ])('renders the curl example for %s with safe header quoting', async (endpoint, header, body) => {
    render(<Harness initialEnabled initialClient="custom" initialEndpoint={endpoint} baseUrl="https://example.test/v1" apiKey="te'st" />)

    await waitFor(() => expect(screen.getByText(/^curl /)).toBeVisible())
    const example = screen.getByText(/^curl /)
    expect(example).toHaveTextContent(`curl 'https://example.test${endpoint}'`)
    expect(example).toHaveTextContent(header)
    expect(example).toHaveTextContent(body)
    if (endpoint === '/v1/messages') expect(example).toHaveTextContent("anthropic-version: 2023-06-01")
  })

  it('uses the API-key placeholder and model fallback for a Claude example without credentials', async () => {
    render(<Harness initialEnabled initialClient="claude" initialEndpoint="/v1/messages" baseUrl="https://example.test/v1" apiKey="" />)

    await waitFor(() => expect(screen.getByText(/"ANTHROPIC_AUTH_TOKEN"/)).toBeVisible())
    const example = screen.getByText(/"ANTHROPIC_AUTH_TOKEN"/)
    expect(example).toHaveTextContent('"ANTHROPIC_AUTH_TOKEN": "YOUR_API_KEY"')
    expect(example).toHaveTextContent('"ANTHROPIC_BASE_URL": "https://example.test"')
    expect(example).toHaveTextContent('"ANTHROPIC_MODEL": "gpt-6.1-sol"')
    expect(screen.queryByRole('button', { name: 'nativeAccess.copyKey' })).not.toBeInTheDocument()
    expect(screen.getAllByText('https://example.test/v1/messages').length).toBeGreaterThan(0)
  })

  it('validates only configured conversions and reports the missing-conversion boundary', async () => {
    const ref = createRef<{ validate: () => boolean }>()
    api.get.mockResolvedValue({ data: { endpoints: [], conversion_endpoints: [], models: [] } })
    const nativeView = render(<NativeAccessFields ref={ref} groupId={1} client="" endpoint="" conversionEnabled={false} editable />)
    await act(async () => {})
    expect(ref.current!.validate()).toBe(true)
    nativeView.unmount()

    const invalidRef = createRef<{ validate: () => boolean }>()
    render(<NativeAccessFields ref={invalidRef} groupId={1} client="custom" endpoint="" conversionEnabled editable />)
    await act(async () => {})
    act(() => { expect(invalidRef.current!.validate()).toBe(false) })
    expect(screen.getByRole('alert')).toHaveTextContent('nativeAccess.noConversion')
  })

  it('aborts stale capability loads when the URL changes and on unmount', async () => {
    const first = deferred<ReturnType<typeof catalog>>()
    const second = deferred<ReturnType<typeof catalog>>()
    api.get.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const props = { client: '', endpoint: '', conversionEnabled: false, editable: true }
    const view = render(<NativeAccessFields groupId={1} {...props} />)
    const firstSignal = api.get.mock.calls[0]![1]!.signal as AbortSignal

    view.rerender(<NativeAccessFields groupId={2} {...props} />)
    await act(async () => {})
    const secondSignal = api.get.mock.calls[1]![1]!.signal as AbortSignal
    expect(firstSignal.aborted).toBe(true)
    expect(secondSignal.aborted).toBe(false)

    await act(async () => first.resolve(catalog({ models: [{ name: 'stale-model', platform: 'openai', endpoints: ['/v1/responses'], conversion_endpoints: conversionEndpoints }] })))
    expect(screen.queryByText(/stale-model/)).not.toBeInTheDocument()

    await act(async () => second.resolve(catalog({ models: [{ name: 'fresh-model', platform: 'openai', endpoints: ['/v1/responses'], conversion_endpoints: conversionEndpoints }] })))
    expect(screen.getByText(/fresh-model/)).toBeVisible()

    view.unmount()
    await waitFor(() => expect(secondSignal.aborted).toBe(true))
  })
})
