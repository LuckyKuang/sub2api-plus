import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChannelMonitor } from '@/api/admin/channelMonitor'
import {
  DEFAULT_GROK_ENDPOINT,
  DEFAULT_GROK_MODEL,
  DEFAULT_INTERVAL_SECONDS,
  DEFAULT_KIMI_ENDPOINT,
  DEFAULT_ZHIPU_ENDPOINT,
} from '@/constants/channelMonitor'
import MonitorFormDialog from '../MonitorFormDialog'

const api = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), templates: vi.fn(), accounts: vi.fn(), account: vi.fn(), keys: vi.fn(), rates: vi.fn() }))
const notices = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn() }))
const appState = vi.hoisted(() => ({ publicSettings: null as Record<string, unknown> | null }))
const setups = vi.hoisted(() => [] as Record<string, any>[])

vi.mock('@/api/admin', () => ({ adminAPI: { channelMonitor: { create: api.create, update: api.update }, channelMonitorTemplate: { list: api.templates }, accounts: { list: api.accounts, getById: api.account } } }))
vi.mock('@/api/keys', () => ({ keysAPI: { list: api.keys } }))
vi.mock('@/api/groups', () => ({ userGroupsAPI: { getUserGroupRates: api.rates } }))
vi.mock('@/stores/app', () => {
  const snapshot = () => ({ cachedPublicSettings: appState.publicSettings, showError: notices.showError, showSuccess: notices.showSuccess })
  const useAppStore = (selector: (value: ReturnType<typeof snapshot>) => unknown) => selector(snapshot())
  Object.assign(useAppStore, { getState: snapshot })
  return { useAppStore }
})
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return {
    ...actual,
    useSetup: (setup: Parameters<typeof actual.useSetup>[0], props: unknown) => {
      const state = actual.useSetup(setup, props)
      setups.push(state)
      return state
    },
    useI18n: () => ({
      t: (key: string, values?: Record<string, unknown>) => values && Object.keys(values).length ? `${key}:${JSON.stringify(values)}` : key,
      te: () => false,
      locale: { value: 'en' },
    }),
  }
})
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ i18n: { language: 'en' }, t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }),
}))

const state = () => setups.filter(candidate => typeof candidate.handleSubmit === 'function').at(-1)!
const childState = (key: string) => setups.filter(candidate => typeof candidate[key] === 'function').at(-1)!
const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
const submit = async () => { await act(async () => { fireEvent.submit(document.querySelector<HTMLFormElement>('#channel-monitor-form')!) }) }
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }

function makeMonitor(overrides: Partial<ChannelMonitor> = {}): ChannelMonitor {
  return {
    id: 42, name: 'primary', provider: 'anthropic', api_mode: 'chat_completions', endpoint: 'https://api.example.com',
    api_key_masked: 'sk-t***', primary_model: 'claude-sonnet-4-5', extra_models: [], group_name: '', enabled: true,
    interval_seconds: 60, jitter_seconds: 0, last_checked_at: null, created_by: 1, created_at: '', updated_at: '',
    primary_status: '', primary_latency_ms: null, availability_7d: 0, extra_models_status: [], template_id: null,
    extra_headers: {}, body_override_mode: 'off', body_override: null, check_mode: 'probe', account_id: null,
    ...overrides,
  }
}

function renderDialog(monitor: ChannelMonitor | null = null, props: Record<string, unknown> = {}) {
  return render(<MonitorFormDialog show monitor={monitor} {...props} />)
}

beforeEach(() => {
  vi.resetAllMocks()
  setups.length = 0
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  appState.publicSettings = null
  api.templates.mockResolvedValue({ items: [] })
  api.accounts.mockResolvedValue({ items: [] })
  api.keys.mockResolvedValue({ items: [] })
  api.rates.mockResolvedValue({})
  api.create.mockResolvedValue({})
  api.update.mockResolvedValue({})
})

describe('MonitorFormDialog provider defaults and modes', () => {
  it('selects providers, applies and clears default endpoints/models and forces antigravity quota', async () => {
    renderDialog()
    await flush()
    const formState = () => state().form

    await click(screen.getByTestId('monitor-provider-kimi'))
    expect(formState().endpoint).toBe(DEFAULT_KIMI_ENDPOINT)
    await click(screen.getByTestId('monitor-provider-zhipu'))
    expect(formState().endpoint).toBe(DEFAULT_ZHIPU_ENDPOINT)
    await click(screen.getByTestId('monitor-provider-zhipu'))
    expect(formState().endpoint).toBe(DEFAULT_ZHIPU_ENDPOINT)
    await click(screen.getByTestId('monitor-provider-anthropic'))
    expect(formState().endpoint).toBe('')
    await click(screen.getByTestId('monitor-provider-grok'))
    expect(formState().endpoint).toBe(DEFAULT_GROK_ENDPOINT)
    expect(formState().primary_model).toBe(DEFAULT_GROK_MODEL)
    await click(screen.getByTestId('monitor-provider-anthropic'))
    expect(formState().endpoint).toBe('')
    expect(formState().primary_model).toBe('')

    await click(screen.getByTestId('monitor-provider-antigravity'))
    expect(formState().check_mode).toBe('quota')
    expect(formState().check_mode).not.toBe('probe')
    act(() => { formState().primary_model = 'quota' })
    await click(screen.getByTestId('monitor-provider-openai'))
    expect(formState().check_mode).toBe('probe')
    expect(formState().primary_model).toBe('')
    await click(screen.getByTestId('monitor-provider-openai'))
    expect(formState().provider).toBe('openai')

    await click(screen.getByTestId('monitor-provider-grok'))
    act(() => {
      formState().endpoint = 'https://custom.example.com'
      formState().primary_model = 'custom-model'
    })
    await click(screen.getByTestId('monitor-provider-anthropic'))
    expect(formState().endpoint).toBe('https://custom.example.com')

    await click(screen.getByTestId('monitor-check-mode-quota'))
    expect(formState().check_mode).toBe('quota')
    await click(screen.getByTestId('monitor-check-mode-probe'))
    expect(formState().check_mode).toBe('probe')
    expect(formState().account_id).toBeNull()
  })

  it('disables probe modes for antigravity and ignores disabled selections', async () => {
    renderDialog(makeMonitor({ provider: 'antigravity', check_mode: 'quota', endpoint: '', primary_model: 'quota' }))
    await flush()
    const probeButton = screen.getByTestId('monitor-check-mode-probe')
    expect(probeButton).toBeDisabled()
    await click(probeButton)
    expect(state().form.check_mode).toBe('quota')
  })

  it('uses configured default interval and falls back for legacy zero values', async () => {
    appState.publicSettings = { channel_monitor_default_interval_seconds: 120 }
    const first = renderDialog()
    await flush()
    expect(state().form.interval_seconds).toBe(120)
    first.unmount()

    appState.publicSettings = { channel_monitor_default_interval_seconds: 0 }
    const second = renderDialog()
    await flush()
    expect(state().form.interval_seconds).toBe(DEFAULT_INTERVAL_SECONDS)
    second.unmount()

    const edited = renderDialog(makeMonitor({ interval_seconds: 0 }))
    await flush()
    expect(state().form.interval_seconds).toBe(DEFAULT_INTERVAL_SECONDS)
    edited.unmount()
  })

  it('loads monitors with missing optional fields using safe defaults', async () => {
    const monitor = makeMonitor({
      api_mode: undefined as never, check_mode: undefined as never, interval_seconds: 0,
      extra_models: undefined as never, group_name: undefined as never, template_id: undefined as never,
      extra_headers: undefined as never, stream_probe: undefined as never, body_override_mode: undefined as never,
      body_override: undefined as never, account_id: undefined as never, jitter_seconds: 0, enabled: false,
    })
    renderDialog(monitor)
    await flush()
    const form = state().form
    expect(form.api_mode).toBe('chat_completions')
    expect(form.check_mode).toBe('probe')
    expect(form.extra_models).toEqual([])
    expect(form.group_name).toBe('')
    expect(form.template_id).toBeNull()
    expect(form.extra_headers).toEqual({})
    expect(form.stream_probe).toBe(false)
    expect(form.body_override_mode).toBe('off')
    expect(form.body_override).toBeNull()
    expect(form.account_id).toBeNull()

    const toggles = screen.getAllByRole('switch')
    await click(toggles.at(-1)!)
    expect(state().form.enabled).toBe(true)
  })
})

describe('MonitorFormDialog templates and advanced request config', () => {
  it('filters and applies templates by provider and API mode', async () => {
    api.templates.mockResolvedValue({
      items: [
        { id: 1, name: 'Anthropic T', provider: 'anthropic', api_mode: 'chat_completions' },
        { id: 2, name: 'OpenAI R', provider: 'openai', api_mode: 'responses', extra_headers: { 'x-a': '1' }, stream_probe: true, body_override_mode: 'merge', body_override: { a: 1 } },
        { id: 3, name: 'OpenAI C', provider: 'openai', api_mode: 'chat_completions' },
        { id: 4, name: 'Gemini T', provider: 'gemini' },
        { id: 5, name: 'OpenAI Missing', provider: 'openai', api_mode: null },
      ],
    })
    renderDialog()
    await flush()
    const labels = () => state().templateOptions.value.map((option: { label: string }) => option.label)
    expect(labels()).toEqual(['admin.channelMonitor.templateField.none', 'Anthropic T'])

    await click(screen.getByTestId('monitor-provider-openai'))
    await flush()
    expect(labels().some((label: string) => label.includes('OpenAI C'))).toBe(true)
    expect(labels().some((label: string) => label.includes('OpenAI Missing'))).toBe(true)
    const responsesButton = screen.getAllByRole('button').find(button => button.textContent?.includes('apiModeResponses'))!
    await click(responsesButton)
    await flush()
    expect(labels().some((label: string) => label.includes('OpenAI R'))).toBe(true)
    expect(labels().some((label: string) => label.includes('OpenAI C'))).toBe(false)

    const selectTemplate = async (value: string) => {
      await act(async () => { state().templateSelectValue.value = value; await Promise.resolve() })
    }
    await selectTemplate('2')
    expect(state().form.template_id).toBe(2)
    expect(state().form.api_mode).toBe('responses')
    expect(state().form.extra_headers).toEqual({ 'x-a': '1' })
    expect(state().form.stream_probe).toBe(true)
    expect(state().form.body_override_mode).toBe('merge')
    expect(state().form.body_override).toEqual({ a: 1 })

    await selectTemplate('4')
    expect(state().form.template_id).toBe(4)
    expect(state().form.extra_headers).toEqual({})

    await selectTemplate('not-a-number')
    expect(state().form.template_id).toBe(4)
    await selectTemplate('')
    expect(state().form.template_id).toBeNull()

    await click(screen.getByTestId('monitor-provider-gemini'))
    await flush()
    expect(labels()).toEqual(['admin.channelMonitor.templateField.none', 'Gemini T'])
    expect(state().form.api_mode).toBe('chat_completions')
  })

  it('surfaces template load failures without blocking the form', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    api.templates.mockRejectedValueOnce(new Error('templates unavailable'))
    renderDialog()
    await flush()
    expect(warn).toHaveBeenCalled()
    expect(state().templateOptions.value).toEqual([{ value: '', label: 'admin.channelMonitor.templateField.none' }])
    expect(state().form.provider).toBe('anthropic')
  })

  it('forwards advanced config events and clears snapshots when provider or API mode changes', async () => {
    renderDialog()
    await flush()
    const nameInput = screen.getByPlaceholderText('admin.channelMonitor.advanced.headerNamePlaceholder')
    const valueInput = screen.getByPlaceholderText('admin.channelMonitor.advanced.headerValuePlaceholder')
    await act(async () => {
      fireEvent.change(nameInput, { target: { value: 'authorization' } })
      fireEvent.change(valueInput, { target: { value: 'x' } })
      fireEvent.blur(valueInput)
      await Promise.resolve()
    })
    expect(state().form.extra_headers).toEqual({ authorization: 'x' })

    await click(screen.getByRole('button', { name: 'admin.channelMonitor.advanced.bodyModeReplace' }))
    await flush()
    expect(state().form.body_override_mode).toBe('replace')
    const bodyTextarea = document.querySelector('textarea')!
    await act(async () => {
      fireEvent.change(bodyTextarea, { target: { value: '{"model":"m"}' } })
      fireEvent.blur(bodyTextarea)
      await Promise.resolve()
    })
    expect(state().form.body_override).toEqual({ model: 'm' })

    const modelInput = screen.getByPlaceholderText('admin.channelMonitor.form.extraModelsPlaceholder')
    await act(async () => {
      fireEvent.change(modelInput, { target: { value: 'm1' } })
      fireEvent.keyDown(modelInput, { key: 'Enter' })
      await Promise.resolve()
    })
    await act(async () => {
      fireEvent.change(modelInput, { target: { value: 'm2' } })
      fireEvent.keyDown(modelInput, { key: 'Enter' })
      await Promise.resolve()
    })
    expect(state().form.extra_models).toEqual(['m1', 'm2'])

    await click(screen.getByTestId('monitor-provider-openai'))
    await flush()
    expect(state().form.extra_headers).toEqual({})
    expect(state().form.body_override_mode).toBe('off')
    expect(state().form.body_override).toBeNull()
    expect(state().form.stream_probe).toBe(false)

    const responsesButton = screen.getAllByRole('button').find(button => button.textContent?.includes('apiModeResponses'))!
    await click(responsesButton)
    await flush()
    const streamProbeInput = screen.getByText('monitorCommon.streamProbe').closest('label')!.querySelector('input[type="checkbox"]')!
    await click(streamProbeInput)
    await flush()
    expect(state().form.stream_probe).toBe(true)
    const chatButton = screen.getAllByRole('button').find(button => button.textContent?.includes('apiModeChatCompletions'))!
    await click(chatButton)
    await flush()
    expect(state().form.stream_probe).toBe(false)

    await click(screen.getByTestId('monitor-check-mode-quota'))
    await flush()
    expect(state().form.stream_probe).toBe(false)
  })
})

describe('MonitorFormDialog key picker, submission and validation', () => {
  it('fills the current domain and picks an active non-expired personal key', async () => {
    const firstView = renderDialog()
    await flush()
    const useDomain = screen.getAllByRole('button').find(button => button.textContent === 'admin.channelMonitor.form.useCurrentDomain')!
    await click(useDomain)
    expect(state().form.endpoint).toBe(window.location.origin)

    const now = Date.now()
    api.keys.mockResolvedValueOnce({
      items: [
        { id: 1, name: 'active', key: 'sk-active', status: 'active', expires_at: null },
        { id: 2, name: 'future', key: 'sk-future', status: 'active', expires_at: new Date(now + 100000).toISOString() },
        { id: 3, name: 'expired', key: 'sk-expired', status: 'active', expires_at: new Date(now - 100000).toISOString() },
        { id: 4, name: 'inactive', key: 'sk-inactive', status: 'inactive', expires_at: null },
      ],
    })
    api.rates.mockResolvedValueOnce({ 1: 1.5 })
    await click(screen.getAllByRole('button').find(button => button.textContent === 'admin.channelMonitor.form.useMyKey')!)
    await flush()
    expect(state().showKeyPicker.value).toBe(true)
    expect(state().myActiveKeys.value.map((key: { key: string }) => key.key)).toEqual(['sk-active', 'sk-future'])
    expect(state().userGroupRates.value).toEqual({ 1: 1.5 })
    expect(api.keys).toHaveBeenCalledWith(1, 100, { status: 'active' })

    await click(screen.getAllByRole('button').find(button => button.textContent === 'admin.channelMonitor.form.useMyKey')!)
    await flush()
    expect(api.keys).toHaveBeenCalledTimes(1)
    await act(async () => { state().pickMyKey({ key: 'sk-picked' } as never); await Promise.resolve() })
    expect(state().form.api_key).toBe('sk-picked')
    expect(state().showKeyPicker.value).toBe(false)

    firstView.unmount()
    renderDialog()
    await flush()
    api.keys.mockRejectedValueOnce(new Error('keys failed'))
    await click(screen.getAllByRole('button').find(button => button.textContent === 'admin.channelMonitor.form.useMyKey')!)
    await flush()
    await waitFor(() => expect(notices.showError).toHaveBeenCalled())
  })

  it('validates required fields, guards duplicate submit and reports create errors', async () => {
    const onSaved = vi.fn()
    const onClose = vi.fn()
    renderDialog(null, { onSaved, onClose })
    await flush()

    await submit()
    expect(notices.showError).toHaveBeenLastCalledWith('admin.channelMonitor.nameRequired')

    const nameInput = screen.getByPlaceholderText('admin.channelMonitor.form.namePlaceholder')
    await change(nameInput, 'My monitor')
    await submit()
    expect(notices.showError).toHaveBeenLastCalledWith('admin.channelMonitor.primaryModelRequired')

    await click(screen.getByTestId('monitor-check-mode-quota'))
    await flush()
    await submit()
    expect(notices.showError).toHaveBeenLastCalledWith('admin.channelMonitor.linkedAccountRequired')

    act(() => { state().form.account_id = 5 })
    const interval = screen.getByText('admin.channelMonitor.form.intervalSeconds').parentElement!.querySelector<HTMLInputElement>('input[type="number"]')!
    const jitter = screen.getByText('admin.channelMonitor.form.jitterSeconds').parentElement!.querySelector<HTMLInputElement>('input[type="number"]')!
    await change(interval, '90')
    await change(jitter, '10')
    expect(state().maxJitterSeconds.value).toBe(75)

    let resolveCreate!: () => void
    api.create.mockReturnValueOnce(new Promise<void>(resolve => { resolveCreate = resolve }))
    await submit()
    await submit()
    expect(api.create).toHaveBeenCalledTimes(1)
    expect(api.create).toHaveBeenCalledWith(expect.objectContaining({
      name: 'My monitor', check_mode: 'quota', account_id: 5, endpoint: '', api_key: '', primary_model: 'quota',
      extra_models: [], interval_seconds: 90, jitter_seconds: 10, template_id: null, stream_probe: false,
    }))
    await act(async () => { resolveCreate(); await Promise.resolve() })
    expect(notices.showSuccess).toHaveBeenCalledWith('admin.channelMonitor.createSuccess')
    expect(onSaved).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)

    api.create.mockRejectedValueOnce(new Error('boom'))
    await submit()
    await flush()
    expect(notices.showError).toHaveBeenCalled()
    expect(state().submitting.value).toBe(false)
  })

  it('builds update payloads with clear_template, account unbinding and optional api key', async () => {
    const onClose = vi.fn()
    renderDialog(makeMonitor({ template_id: null, api_key_masked: 'sk-t***', primary_model: 'claude-sonnet-4-5' }), { onClose })
    await flush()
    await act(async () => { state().form.api_key = ''; await Promise.resolve() })
    await submit()
    await flush()
    expect(api.update).toHaveBeenCalledWith(42, expect.objectContaining({ account_id: 0, clear_template: true }))
    const firstPayload = api.update.mock.calls[0]![1]
    expect(firstPayload.template_id).toBeUndefined()
    expect(firstPayload.api_key).toBeUndefined()

    await act(async () => {
      state().form.api_key = 'sk-new'
      state().form.template_id = 7
      await Promise.resolve()
    })
    await submit()
    await flush()
    const secondPayload = api.update.mock.calls[1]![1]
    expect(secondPayload.api_key).toBe('sk-new')
    expect(secondPayload.template_id).toBe(7)
    expect(secondPayload.clear_template).toBeUndefined()

    api.update.mockRejectedValueOnce(new Error('update failed'))
    await submit()
    await flush()
    expect(notices.showError).toHaveBeenCalled()

    const cancel = screen.getAllByRole('button').find(button => button.textContent === 'common.cancel')!
    await click(cancel)
    expect(onClose).toHaveBeenCalledTimes(3)
  })

  it('loads, saves and clears cross-midnight daily windows and rejects equal times', async () => {
    renderDialog(makeMonitor({ daily_window: '22:00-06:00' }), { timezone: 'Asia/Shanghai' })
    await flush()
    expect(state().windowEnabled.value).toBe(true)
    expect(state().windowStart.value).toBe('22:00')
    expect(state().windowEnd.value).toBe('06:00')
    expect(screen.getByText(/\(Asia\/Shanghai\)/)).toBeInTheDocument()
    expect(document.querySelectorAll('input[type="time"]')).toHaveLength(2)

    await submit()
    await flush()
    expect(api.update).toHaveBeenCalledWith(42, expect.objectContaining({ daily_window: '22:00-06:00' }))

    await click(screen.getByRole('switch', { name: 'admin.channelMonitor.form.dailyWindow' }))
    await submit()
    await flush()
    expect(api.update).toHaveBeenLastCalledWith(42, expect.objectContaining({ daily_window: '' }))

    await click(screen.getByRole('switch', { name: 'admin.channelMonitor.form.dailyWindow' }))
    act(() => {
      state().windowStart.value = '12:00'
      state().windowEnd.value = '12:00'
    })
    await submit()
    expect(notices.showError).toHaveBeenLastCalledWith('admin.channelMonitor.form.invalidWindow')
    expect(api.update).toHaveBeenCalledTimes(2)
  })

  it('handles account selection, clearing and hydration failures', async () => {
    api.accounts.mockResolvedValue({ items: [{ id: 1, name: 'alpha', platform: 'anthropic' }] })
    api.account.mockResolvedValue({ id: 9, name: 'mismatch', platform: 'openai' })
    renderDialog(makeMonitor({ provider: 'anthropic', check_mode: 'quota', account_id: 9, endpoint: '', primary_model: 'quota' }))
    await flush()
    await waitFor(() => expect(state().accountHydrationFailed.value).toBe(true))
    expect(state().form.account_id).toBeNull()
    expect(screen.getByText('admin.channelMonitor.form.linkedAccountMissing')).toBeInTheDocument()

    await act(async () => { state().accountSelectValue.value = '1'; await Promise.resolve() })
    expect(state().form.account_id).toBe(1)
    expect(state().accountOptions.value.some((option: { label: string }) => option.label.includes('alpha'))).toBe(true)
    await act(async () => { state().accountSelectValue.value = 'not-a-number'; await Promise.resolve() })
    expect(state().form.account_id).toBe(1)
    await act(async () => { state().accountSelectValue.value = ''; await Promise.resolve() })
    expect(state().form.account_id).toBeNull()
    expect(state().accountHydrationFailed.value).toBe(false)

    api.accounts.mockRejectedValueOnce(new Error('search failed'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await act(async () => { state().onAccountSearch('query'); await Promise.resolve(); await Promise.resolve() })
    expect(warn).toHaveBeenCalled()
    expect(state().accountsLoading.value).toBe(false)
  })

  it('aborts account loading when the dialog closes', async () => {
    let signalSeen: AbortSignal | undefined
    api.accounts.mockImplementation((_p: number, _s: number, _f: unknown, options: { signal: AbortSignal }) => {
      signalSeen = options.signal
      return new Promise(() => {})
    })
    const view = renderDialog(makeMonitor({ check_mode: 'quota', account_id: null, primary_model: 'quota', endpoint: '' }))
    await flush()
    await waitFor(() => expect(signalSeen).toBeDefined())
    view.rerender(<MonitorFormDialog show={false} monitor={makeMonitor({ check_mode: 'quota', account_id: null, primary_model: 'quota', endpoint: '' })} />)
    await waitFor(() => expect(signalSeen?.aborted).toBe(true))
  })
})
