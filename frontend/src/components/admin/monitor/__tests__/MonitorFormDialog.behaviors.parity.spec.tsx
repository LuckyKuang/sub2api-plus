import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

vi.mock('@/api/admin', () => ({ adminAPI: { channelMonitor: { create: api.create, update: api.update }, channelMonitorTemplate: { list: api.templates }, accounts: { list: api.accounts, getById: api.account } } }))
vi.mock('@/api/keys', () => ({ keysAPI: { list: api.keys } }))
vi.mock('@/api/groups', () => ({ userGroupsAPI: { getUserGroupRates: api.rates } }))
vi.mock('@/stores/app', () => {
  const snapshot = () => ({ cachedPublicSettings: appState.publicSettings, showError: notices.showError, showSuccess: notices.showSuccess })
  const useAppStore = (selector: (value: ReturnType<typeof snapshot>) => unknown) => selector(snapshot())
  Object.assign(useAppStore, { getState: snapshot })
  return { useAppStore }
})
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ i18n: { language: 'en' }, t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }),
}))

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

const endpointInput = () => screen.getByTestId('monitor-endpoint') as HTMLInputElement
const modelInput = () => screen.getByTestId('monitor-primary-model') as HTMLInputElement
const nameInput = () => screen.getByPlaceholderText('admin.channelMonitor.form.namePlaceholder')
const intervalInput = () => screen.getByText('admin.channelMonitor.form.intervalSeconds').parentElement!.querySelector<HTMLInputElement>('input[type="number"]')!
const jitterInput = () => screen.getByText('admin.channelMonitor.form.jitterSeconds').parentElement!.querySelector<HTMLInputElement>('input[type="number"]')!
const detailsEl = () => screen.getByText('admin.channelMonitor.advanced.section').closest('details')!
const templateTrigger = () => within(detailsEl()).getAllByRole('combobox')[0]!
const chooseOption = async (trigger: Element, name: string | RegExp) => {
  await click(trigger)
  await click(await screen.findByRole('option', { name }))
}
const templateLabels = async () => {
  const trigger = templateTrigger()
  await click(trigger)
  const labels = screen.getAllByRole('option').map(option => (option.textContent ?? '').replace('✓', ''))
  await click(trigger)
  return labels
}
const chooseTemplate = async (name: string | RegExp) => {
  await chooseOption(templateTrigger(), name)
  await flush()
}
const chooseAccount = async (name: string | RegExp) => {
  const trigger = within(screen.getByTestId('monitor-linked-account')).getByRole('combobox')
  await chooseOption(trigger, name)
}
const setTimePicker = async (label: string, value: string) => {
  await click(screen.getByRole('button', { name: label }))
  const panel = await screen.findByRole('dialog', { name: 'Select time' })
  const [hours, minutes] = value.split(':')
  fireEvent.change(within(panel).getByRole('spinbutton', { name: 'Hours' }), { target: { value: hours } })
  fireEvent.change(within(panel).getByRole('spinbutton', { name: 'Minutes' }), { target: { value: minutes } })
  await click(within(panel).getByRole('button', { name: 'Apply' }))
}

beforeEach(() => {
  vi.resetAllMocks()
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

    await click(screen.getByTestId('monitor-provider-kimi'))
    expect(endpointInput().value).toBe(DEFAULT_KIMI_ENDPOINT)
    await click(screen.getByTestId('monitor-provider-zhipu'))
    expect(endpointInput().value).toBe(DEFAULT_ZHIPU_ENDPOINT)
    await click(screen.getByTestId('monitor-provider-zhipu'))
    expect(endpointInput().value).toBe(DEFAULT_ZHIPU_ENDPOINT)
    await click(screen.getByTestId('monitor-provider-anthropic'))
    expect(endpointInput().value).toBe('')
    await click(screen.getByTestId('monitor-provider-grok'))
    expect(endpointInput().value).toBe(DEFAULT_GROK_ENDPOINT)
    expect(modelInput().value).toBe(DEFAULT_GROK_MODEL)
    await click(screen.getByTestId('monitor-provider-anthropic'))
    expect(endpointInput().value).toBe('')
    expect(modelInput().value).toBe('')

    await click(screen.getByTestId('monitor-provider-antigravity'))
    expect(screen.getByTestId('monitor-check-mode-quota')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('monitor-check-mode-probe')).toHaveAttribute('aria-pressed', 'false')
    await click(screen.getByTestId('monitor-provider-openai'))
    expect(screen.getByTestId('monitor-check-mode-probe')).toHaveAttribute('aria-pressed', 'true')
    await click(screen.getByTestId('monitor-provider-openai'))
    expect(screen.getByTestId('monitor-provider-openai')).toHaveAttribute('aria-pressed', 'true')

    await click(screen.getByTestId('monitor-provider-grok'))
    await change(endpointInput(), 'https://custom.example.com')
    await change(modelInput(), 'custom-model')
    await click(screen.getByTestId('monitor-provider-anthropic'))
    expect(endpointInput().value).toBe('https://custom.example.com')
    expect(modelInput().value).toBe('custom-model')

    await click(screen.getByTestId('monitor-check-mode-quota'))
    expect(screen.getByTestId('monitor-check-mode-quota')).toHaveAttribute('aria-pressed', 'true')
    await click(screen.getByTestId('monitor-check-mode-probe'))
    expect(screen.getByTestId('monitor-check-mode-probe')).toHaveAttribute('aria-pressed', 'true')

    // Leaving antigravity restores probe mode and clears the quota placeholder model.
    const second = renderDialog(makeMonitor({ provider: 'antigravity', check_mode: 'quota', endpoint: '', primary_model: 'quota' }))
    await flush()
    await click(screen.getByTestId('monitor-provider-openai'))
    expect(screen.getByTestId('monitor-check-mode-probe')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('monitor-primary-model')).toHaveValue('')
    second.unmount()
  })

  it('disables probe modes for antigravity and ignores disabled selections', async () => {
    renderDialog(makeMonitor({ provider: 'antigravity', check_mode: 'quota', endpoint: '', primary_model: 'quota' }))
    await flush()
    const probeButton = screen.getByTestId('monitor-check-mode-probe')
    expect(probeButton).toBeDisabled()
    await click(probeButton)
    expect(screen.getByTestId('monitor-check-mode-quota')).toHaveAttribute('aria-pressed', 'true')
  })

  it('uses configured default interval and falls back for legacy zero values', async () => {
    appState.publicSettings = { channel_monitor_default_interval_seconds: 120 }
    const first = renderDialog()
    await flush()
    expect(intervalInput().value).toBe('120')
    first.unmount()

    appState.publicSettings = { channel_monitor_default_interval_seconds: 0 }
    const second = renderDialog()
    await flush()
    expect(intervalInput().value).toBe(String(DEFAULT_INTERVAL_SECONDS))
    second.unmount()

    const edited = renderDialog(makeMonitor({ interval_seconds: 0 }))
    await flush()
    expect(intervalInput().value).toBe(String(DEFAULT_INTERVAL_SECONDS))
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
    expect(screen.getByTestId('monitor-check-mode-probe')).toHaveAttribute('aria-pressed', 'true')
    expect(templateTrigger()).toHaveTextContent('admin.channelMonitor.templateField.none')
    expect(intervalInput().value).toBe(String(DEFAULT_INTERVAL_SECONDS))
    expect(screen.getByPlaceholderText('admin.channelMonitor.form.groupNamePlaceholder')).toHaveValue('')
    expect(screen.getByText('monitorCommon.streamProbe').closest('label')!.querySelector('input[type="checkbox"]')).not.toBeChecked()

    const toggles = screen.getAllByRole('switch')
    await click(toggles.at(-1)!)
    expect(toggles.at(-1)).toHaveAttribute('aria-checked', 'true')
    await submit()
    await flush()
    expect(api.update).toHaveBeenCalledWith(42, expect.objectContaining({
      api_mode: 'chat_completions', check_mode: 'probe', extra_models: [], group_name: '',
      extra_headers: {}, stream_probe: false, body_override_mode: 'off', body_override: null,
      account_id: 0, enabled: true, clear_template: true,
    }))
    expect(api.update.mock.calls[0]![1]).not.toHaveProperty('template_id')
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
    expect(await templateLabels()).toEqual(['admin.channelMonitor.templateField.none', 'Anthropic T'])

    await click(screen.getByTestId('monitor-provider-openai'))
    await flush()
    const openaiLabels = await templateLabels()
    expect(openaiLabels.some(label => label.includes('OpenAI C'))).toBe(true)
    expect(openaiLabels.some(label => label.includes('OpenAI Missing'))).toBe(true)
    const responsesButton = screen.getAllByRole('button').find(button => button.textContent?.includes('apiModeResponses'))!
    await click(responsesButton)
    await flush()
    const responsesLabels = await templateLabels()
    expect(responsesLabels.some(label => label.includes('OpenAI R'))).toBe(true)
    expect(responsesLabels.some(label => label.includes('OpenAI C'))).toBe(false)

    await chooseTemplate(/OpenAI R/)
    expect(templateTrigger()).toHaveTextContent('OpenAI R · admin.channelMonitor.form.apiModeResponses')
    expect(screen.getByText('monitorCommon.streamProbe').closest('label')!.querySelector('input[type="checkbox"]')).toBeChecked()
    await change(nameInput(), 'tpl monitor')
    await change(modelInput(), 'gpt-4o-mini')
    await submit()
    await flush()
    expect(api.create).toHaveBeenCalledWith(expect.objectContaining({
      template_id: 2, api_mode: 'responses', extra_headers: { 'x-a': '1' }, stream_probe: true,
      body_override_mode: 'merge', body_override: { a: 1 },
    }))

    api.create.mockClear()
    await click(screen.getByTestId('monitor-provider-gemini'))
    await flush()
    expect(screen.queryByText('admin.channelMonitor.form.apiMode')).not.toBeInTheDocument()
    expect(await templateLabels()).toEqual(['admin.channelMonitor.templateField.none', 'Gemini T'])
    await chooseTemplate('Gemini T')
    expect(templateTrigger()).toHaveTextContent('Gemini T')
    expect(within(detailsEl()).queryByDisplayValue('x-a')).not.toBeInTheDocument()
    await submit()
    await flush()
    expect(api.create).toHaveBeenLastCalledWith(expect.objectContaining({ template_id: 4, extra_headers: {} }))

    await chooseTemplate('admin.channelMonitor.templateField.none')
    expect(templateTrigger()).toHaveTextContent('admin.channelMonitor.templateField.none')
    await submit()
    await flush()
    expect(api.create).toHaveBeenLastCalledWith(expect.objectContaining({ template_id: null }))
  })

  it('surfaces template load failures without blocking the form', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    api.templates.mockRejectedValueOnce(new Error('templates unavailable'))
    renderDialog()
    await flush()
    expect(warn).toHaveBeenCalled()
    expect(await templateLabels()).toEqual(['admin.channelMonitor.templateField.none'])
    expect(screen.getByTestId('monitor-provider-anthropic')).toHaveAttribute('aria-pressed', 'true')
  })

  it('forwards advanced config events and clears snapshots when provider or API mode changes', async () => {
    renderDialog()
    await flush()
    const nameField = screen.getByPlaceholderText('admin.channelMonitor.advanced.headerNamePlaceholder')
    const valueField = screen.getByPlaceholderText('admin.channelMonitor.advanced.headerValuePlaceholder')
    await act(async () => {
      fireEvent.change(nameField, { target: { value: 'authorization' } })
      fireEvent.change(valueField, { target: { value: 'x' } })
      fireEvent.blur(valueField)
      await Promise.resolve()
    })

    await click(screen.getByRole('button', { name: 'admin.channelMonitor.advanced.bodyModeReplace' }))
    await flush()
    const bodyTextarea = document.querySelector('textarea')!
    await act(async () => {
      fireEvent.change(bodyTextarea, { target: { value: '{"model":"m"}' } })
      fireEvent.blur(bodyTextarea)
      await Promise.resolve()
    })

    const modelInputEl = screen.getByPlaceholderText('admin.channelMonitor.form.extraModelsPlaceholder')
    for (const extra of ['m1', 'm2']) {
      await act(async () => {
        fireEvent.change(modelInputEl, { target: { value: extra } })
        fireEvent.keyDown(modelInputEl, { key: 'Enter' })
        await Promise.resolve()
      })
    }
    await change(nameInput(), 'adv monitor')
    await change(modelInput(), 'm')
    await submit()
    await flush()
    expect(api.create).toHaveBeenLastCalledWith(expect.objectContaining({
      extra_headers: { authorization: 'x' }, body_override_mode: 'replace', body_override: { model: 'm' }, extra_models: ['m1', 'm2'],
    }))

    await click(screen.getByTestId('monitor-provider-openai'))
    await flush()
    await submit()
    await flush()
    expect(api.create).toHaveBeenLastCalledWith(expect.objectContaining({
      extra_headers: {}, body_override_mode: 'off', body_override: null, stream_probe: false, extra_models: ['m1', 'm2'],
    }))

    const responsesButton = screen.getAllByRole('button').find(button => button.textContent?.includes('apiModeResponses'))!
    await click(responsesButton)
    await flush()
    const streamProbeInput = () => screen.getByText('monitorCommon.streamProbe').closest('label')!.querySelector('input[type="checkbox"]')!
    await click(streamProbeInput())
    await flush()
    expect(streamProbeInput()).toBeChecked()
    const chatButton = screen.getAllByRole('button').find(button => button.textContent?.includes('apiModeChatCompletions'))!
    await click(chatButton)
    await flush()
    expect(streamProbeInput()).not.toBeChecked()

    await click(streamProbeInput())
    await flush()
    expect(streamProbeInput()).toBeChecked()
    await click(screen.getByTestId('monitor-check-mode-quota'))
    await flush()
    await click(screen.getByTestId('monitor-check-mode-probe'))
    await flush()
    expect(streamProbeInput()).not.toBeChecked()
  })
})

describe('MonitorFormDialog key picker, submission and validation', () => {
  it('fills the current domain and picks an active non-expired personal key', async () => {
    const firstView = renderDialog()
    await flush()
    const useDomain = screen.getAllByRole('button').find(button => button.textContent === 'admin.channelMonitor.form.useCurrentDomain')!
    await click(useDomain)
    expect(endpointInput().value).toBe(window.location.origin)

    const now = Date.now()
    const group = { id: 8, name: 'Anthropic group', platform: 'anthropic', subscription_type: 'standard', rate_multiplier: 1 }
    api.keys.mockResolvedValueOnce({
      items: [
        { id: 1, name: 'active', key: 'sk-active', status: 'active', expires_at: null, group },
        { id: 2, name: 'future', key: 'sk-future', status: 'active', expires_at: new Date(now + 100000).toISOString(), group },
        { id: 3, name: 'expired', key: 'sk-expired', status: 'active', expires_at: new Date(now - 100000).toISOString(), group },
        { id: 4, name: 'inactive', key: 'sk-inactive', status: 'inactive', expires_at: null, group },
      ],
    })
    api.rates.mockResolvedValueOnce({ 8: 1.5 })
    await click(screen.getAllByRole('button').find(button => button.textContent === 'admin.channelMonitor.form.useMyKey')!)
    await flush()
    const picker = await screen.findByRole('dialog', { name: 'admin.channelMonitor.form.selectKeyTitle' })
    expect(within(picker).getByText('active')).toBeInTheDocument()
    expect(within(picker).getByText('future')).toBeInTheDocument()
    expect(within(picker).queryByText('expired')).not.toBeInTheDocument()
    expect(within(picker).queryByText('inactive')).not.toBeInTheDocument()
    expect(api.keys).toHaveBeenCalledWith(1, 100, { status: 'active' })

    await click(screen.getAllByRole('button').find(button => button.textContent === 'admin.channelMonitor.form.useMyKey')!)
    await flush()
    expect(api.keys).toHaveBeenCalledTimes(1)
    await click(within(picker).getByText('active'))
    expect(document.querySelector<HTMLInputElement>('input[type="password"]')!.value).toBe('sk-active')
    expect(screen.queryByRole('dialog', { name: 'admin.channelMonitor.form.selectKeyTitle' })).not.toBeInTheDocument()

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

    await change(nameInput(), 'My monitor')
    await submit()
    expect(notices.showError).toHaveBeenLastCalledWith('admin.channelMonitor.primaryModelRequired')

    api.accounts.mockResolvedValue({ items: [{ id: 5, name: 'Bound account', platform: 'anthropic' }] })
    await click(screen.getByTestId('monitor-check-mode-quota'))
    await flush()
    await submit()
    expect(notices.showError).toHaveBeenLastCalledWith('admin.channelMonitor.linkedAccountRequired')

    await chooseAccount('Bound account (#5)')
    await flush()
    await change(intervalInput(), '90')
    await change(jitterInput(), '10')
    expect(jitterInput()).toHaveAttribute('max', '75')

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
    expect(screen.getByRole('button', { name: 'common.create' })).toBeEnabled()
  })

  it('builds update payloads with clear_template, account unbinding and optional api key', async () => {
    api.templates.mockResolvedValue({
      items: [{ id: 7, name: 'Template 7', provider: 'anthropic', api_mode: 'chat_completions', extra_headers: {}, stream_probe: false, body_override_mode: 'off', body_override: null }],
    })
    const onClose = vi.fn()
    renderDialog(makeMonitor({ template_id: null, api_key_masked: 'sk-t***', primary_model: 'claude-sonnet-4-5' }), { onClose })
    await flush()
    await submit()
    await flush()
    expect(api.update).toHaveBeenCalledWith(42, expect.objectContaining({ account_id: 0, clear_template: true }))
    const firstPayload = api.update.mock.calls[0]![1]
    expect(firstPayload.template_id).toBeUndefined()
    expect(firstPayload.api_key).toBeUndefined()

    await change(document.querySelector<HTMLInputElement>('input[type="password"]')!, 'sk-new')
    await chooseTemplate('Template 7')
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
    expect(screen.getByRole('switch', { name: 'admin.channelMonitor.form.dailyWindow' })).toHaveAttribute('aria-checked', 'true')
    const timeInputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="time"]'))
    expect(timeInputs.map(input => input.value)).toEqual(['22:00', '06:00'])
    expect(screen.getByText(/\(Asia\/Shanghai\)/)).toBeInTheDocument()

    await submit()
    await flush()
    expect(api.update).toHaveBeenCalledWith(42, expect.objectContaining({ daily_window: '22:00-06:00' }))

    await click(screen.getByRole('switch', { name: 'admin.channelMonitor.form.dailyWindow' }))
    await submit()
    await flush()
    expect(api.update).toHaveBeenLastCalledWith(42, expect.objectContaining({ daily_window: '' }))

    await click(screen.getByRole('switch', { name: 'admin.channelMonitor.form.dailyWindow' }))
    await setTimePicker('admin.channelMonitor.form.windowStart', '12:00')
    await setTimePicker('admin.channelMonitor.form.windowEnd', '12:00')
    await submit()
    expect(notices.showError).toHaveBeenLastCalledWith('admin.channelMonitor.form.invalidWindow')
    expect(api.update).toHaveBeenCalledTimes(2)
  })

  it('handles account selection, clearing and hydration failures', async () => {
    api.accounts.mockResolvedValue({ items: [{ id: 1, name: 'alpha', platform: 'anthropic' }] })
    api.account.mockResolvedValue({ id: 9, name: 'mismatch', platform: 'openai' })
    renderDialog(makeMonitor({ provider: 'anthropic', check_mode: 'quota', account_id: 9, endpoint: '', primary_model: 'quota' }))
    await flush()
    await waitFor(() => expect(screen.getByText('admin.channelMonitor.form.linkedAccountMissing')).toBeInTheDocument())
    const accountTrigger = () => within(screen.getByTestId('monitor-linked-account')).getByRole('combobox')
    expect(accountTrigger()).toHaveTextContent('admin.channelMonitor.form.linkedAccountPlaceholder')

    await chooseAccount('alpha (#1)')
    await flush()
    expect(accountTrigger()).toHaveTextContent('alpha (#1)')

    api.accounts.mockRejectedValueOnce(new Error('search failed'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await click(accountTrigger())
    const searchInput = document.querySelector<HTMLInputElement>('.select-search-input')!
    fireEvent.change(searchInput, { target: { value: 'query' } })
    await waitFor(() => expect(api.accounts).toHaveBeenLastCalledWith(1, 50, { platform: 'anthropic', search: 'query' }, { signal: expect.any(AbortSignal) }), { timeout: 2000 })
    await waitFor(() => expect(warn).toHaveBeenCalled())
    await click(accountTrigger())

    await click(screen.getByTestId('monitor-provider-openai'))
    await flush()
    expect(accountTrigger()).toHaveTextContent('admin.channelMonitor.form.linkedAccountPlaceholder')
    expect(screen.queryByText('admin.channelMonitor.form.linkedAccountMissing')).not.toBeInTheDocument()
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
