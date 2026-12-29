import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChannelMonitor } from '@/api/admin/channelMonitor'
import MonitorFormDialog from '../MonitorFormDialog'
import { DEFAULT_GROK_ENDPOINT, DEFAULT_GROK_MODEL, PROVIDERS } from '@/constants/channelMonitor'

const api = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), templates: vi.fn(), accounts: vi.fn(), account: vi.fn(), keys: vi.fn(), rates: vi.fn() }))
const notices = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn() }))
const state = vi.hoisted(() => ({ publicSettings: null as Record<string, unknown> | null }))
vi.mock('@/api/admin', () => ({ adminAPI: { channelMonitor: { create: api.create, update: api.update }, channelMonitorTemplate: { list: api.templates }, accounts: { list: api.accounts, getById: api.account } } }))
vi.mock('@/api/keys', () => ({ keysAPI: { list: api.keys } }))
vi.mock('@/api/groups', () => ({ userGroupsAPI: { getUserGroupRates: api.rates } }))
vi.mock('@/stores/app', () => {
  const snapshot = () => ({ cachedPublicSettings: state.publicSettings, showError: notices.showError, showSuccess: notices.showSuccess })
  const useAppStore = (selector: (value: ReturnType<typeof snapshot>) => unknown) => selector(snapshot())
  Object.assign(useAppStore, { getState: snapshot })
  return { useAppStore }
})
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string, values?: Record<string, unknown>) => values && Object.keys(values).length ? `${key}:${JSON.stringify(values)}` : key,
      te: () => false,
      locale: { value: 'en' },
    }),
  }
})
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }),
}))

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
const submit = async () => { await act(async () => { fireEvent.submit(document.querySelector<HTMLFormElement>('#channel-monitor-form')!) }) }
const intervalInput = () => screen.getByText('admin.channelMonitor.form.intervalSeconds').parentElement!.querySelector<HTMLInputElement>('input[type="number"]')!
const jitterInput = () => screen.getByText('admin.channelMonitor.form.jitterSeconds').parentElement!.querySelector<HTMLInputElement>('input[type="number"]')!
const nameInput = () => screen.getByPlaceholderText('admin.channelMonitor.form.namePlaceholder')

const template = (overrides: Record<string, unknown> = {}) => ({
  id: 1, name: 'Template One', provider: 'openai', api_mode: 'chat_completions', extra_headers: { 'X-Template': '1' },
  stream_probe: true, body_override_mode: 'merge', body_override: { temperature: 0.5 }, ...overrides,
})
const monitor = (overrides: Partial<ChannelMonitor> = {}): ChannelMonitor => ({
  id: 42, name: 'primary', provider: 'anthropic', api_mode: 'chat_completions', endpoint: 'https://api.example.com',
  api_key_masked: 'sk-t***', primary_model: 'claude', extra_models: [], group_name: '', enabled: true, interval_seconds: 60,
  jitter_seconds: 0, created_by: 1, created_at: '', updated_at: '', availability_7d: 0, extra_models_status: [], template_id: null,
  extra_headers: {}, body_override_mode: 'off', body_override: null, check_mode: 'probe', account_id: null, ...overrides,
})
const key = (id: number, overrides: Record<string, unknown> = {}) => ({
  id, name: `Key ${id}`, key: `sk-key-${id}`, status: 'active', expires_at: null,
  group: { id: 8, name: 'Anthropic group', platform: 'anthropic', subscription_type: 'standard', rate_multiplier: 1 }, ...overrides,
})

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  state.publicSettings = null
  api.templates.mockResolvedValue({ items: [] })
  api.accounts.mockResolvedValue({ items: [] })
  api.keys.mockResolvedValue({ items: [key(1), key(2, { status: 'inactive' }), key(3, { expires_at: '2000-01-01T00:00:00Z' }), key(4, { group: { id: 9, name: 'OpenAI group', platform: 'openai' } })] })
  api.rates.mockResolvedValue({ 8: 0.5 })
  api.create.mockResolvedValue({})
  api.update.mockResolvedValue({})
})

describe('MonitorFormDialog defaults, domains and payloads', () => {
  it('uses the configured default interval, bounds jitter and sends a quota payload without probe fields', async () => {
    state.publicSettings = { channel_monitor_default_interval_seconds: 120 }
    api.accounts.mockResolvedValue({ items: [{ id: 5, name: 'Bound account', platform: 'anthropic' }] })
    const onClose = vi.fn()
    const onSaved = vi.fn()
    render(<MonitorFormDialog show monitor={null} onClose={onClose} onSaved={onSaved} />)
    await waitFor(() => expect(api.templates).toHaveBeenCalled())
    expect(intervalInput()).toHaveValue(120)
    expect(jitterInput()).toHaveAttribute('max', '105')
    await change(intervalInput(), '30')
    expect(jitterInput()).toHaveAttribute('max', '15')
    await change(intervalInput(), '10')
    expect(jitterInput()).toHaveAttribute('max', '0')

    await click(screen.getByTestId('monitor-check-mode-quota'))
    await click(screen.getByTestId('monitor-linked-account').querySelector('.select-trigger')!)
    await click(await screen.findByRole('option', { name: 'Bound account (#5)' }))
    await change(nameInput(), '  quota monitor  ')
    await submit()
    await waitFor(() => expect(api.create).toHaveBeenCalledWith(expect.objectContaining({
      name: 'quota monitor', provider: 'anthropic', check_mode: 'quota', account_id: 5, endpoint: '', api_key: '',
      primary_model: 'quota', extra_models: [], template_id: null, interval_seconds: 10, jitter_seconds: 0, stream_probe: false,
    })))
    expect(notices.showSuccess).toHaveBeenCalledWith('admin.channelMonitor.createSuccess')
    expect(onSaved).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('falls back to the static interval when the configured value is zero and fills the current domain', async () => {
    state.publicSettings = { channel_monitor_default_interval_seconds: 0 }
    render(<MonitorFormDialog show monitor={null} />)
    await waitFor(() => expect(api.templates).toHaveBeenCalled())
    expect(intervalInput()).toHaveValue(60)
    await click(screen.getByRole('button', { name: 'admin.channelMonitor.form.useCurrentDomain' }))
    expect(screen.getByTestId('monitor-endpoint')).toHaveValue(window.location.origin)
  })

  it('switches provider defaults, clears keys, resets API modes and disables probe modes for antigravity', async () => {
    render(<MonitorFormDialog show monitor={null} />)
    await waitFor(() => expect(api.templates).toHaveBeenCalled())
    await click(screen.getByTestId('monitor-provider-openai'))
    expect(screen.getByText('admin.channelMonitor.form.apiMode')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: /apiModeResponses/ }))
    expect(screen.getByRole('button', { name: /apiModeResponses/ })).toHaveAttribute('aria-pressed', 'true')
    await click(screen.getByTestId('monitor-provider-gemini'))
    expect(screen.queryByText('admin.channelMonitor.form.apiMode')).not.toBeInTheDocument()
    await click(screen.getByTestId('monitor-provider-gemini'))
    expect(screen.getByTestId('monitor-provider-gemini')).toHaveAttribute('aria-pressed', 'true')

    await click(screen.getByTestId('monitor-provider-grok'))
    expect(screen.getByTestId('monitor-endpoint')).toHaveValue('https://api.x.ai')
    expect(screen.getByTestId('monitor-primary-model')).toHaveValue('grok-4.5')
    await click(screen.getByTestId('monitor-provider-kimi'))
    expect(screen.getByTestId('monitor-endpoint')).toHaveValue('https://api.moonshot.cn')
    expect(screen.getByTestId('monitor-primary-model')).toHaveValue('')
    await click(screen.getByTestId('monitor-provider-ollama_cloud'))
    expect(screen.getByTestId('monitor-endpoint')).toHaveValue('https://ollama.com')

    await click(screen.getByTestId('monitor-provider-antigravity'))
    expect(screen.getByTestId('monitor-check-mode-quota')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('monitor-check-mode-probe')).toBeDisabled()
    expect(screen.getByTestId('monitor-check-mode-quota_probe')).toBeDisabled()
    await click(screen.getByTestId('monitor-check-mode-probe'))
    expect(screen.getByTestId('monitor-check-mode-quota')).toHaveAttribute('aria-pressed', 'true')
    await click(screen.getByTestId('monitor-provider-anthropic'))
    expect(screen.getByTestId('monitor-check-mode-probe')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('monitor-primary-model')).toBeInTheDocument()
  })

  it('validates required fields and reports create failures without claiming success', async () => {
    render(<MonitorFormDialog show monitor={null} onClose={vi.fn()} onSaved={vi.fn()} />)
    await waitFor(() => expect(api.templates).toHaveBeenCalled())
    await submit()
    expect(notices.showError).toHaveBeenCalledWith('admin.channelMonitor.nameRequired')
    await change(nameInput(), 'monitor')
    await submit()
    expect(notices.showError).toHaveBeenCalledWith('admin.channelMonitor.primaryModelRequired')
    await change(screen.getByTestId('monitor-primary-model'), 'claude')
    api.create.mockRejectedValueOnce({ response: { data: { message: 'create denied' } } })
    await submit()
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('create denied'))
    expect(notices.showSuccess).not.toHaveBeenCalled()
  })

  it('keeps filled grok fields and updates only the api key on edit', async () => {
    api.keys.mockResolvedValueOnce({ items: [] })
    render(<MonitorFormDialog show monitor={monitor({ provider: 'grok', endpoint: 'https://custom.example', primary_model: 'custom-model', api_key_masked: 'sk-old***' })} />)
    await waitFor(() => expect(api.templates).toHaveBeenCalled())
    expect(screen.getByText('sk-old***')).toBeInTheDocument()
    await click(screen.getByTestId('monitor-provider-grok'))
    expect(screen.getByTestId('monitor-endpoint')).toHaveValue('https://custom.example')
    expect(screen.getByTestId('monitor-primary-model')).toHaveValue('custom-model')
    await click(screen.getByRole('button', { name: 'admin.channelMonitor.form.useMyKey' }))
    expect(screen.getByRole('dialog', { name: 'admin.channelMonitor.form.selectKeyTitle' })).toBeInTheDocument()
    expect(screen.getByText('admin.channelMonitor.form.noActiveKey')).toBeInTheDocument()
    await click(within(screen.getByRole('dialog', { name: 'admin.channelMonitor.form.selectKeyTitle' })).getByRole('button', { name: 'common.cancel' }))
    api.keys.mockRejectedValueOnce(new Error('keys down'))
    await click(screen.getByRole('button', { name: 'admin.channelMonitor.form.useMyKey' }))
    await waitFor(() => expect(notices.showError).toHaveBeenCalled())
  })

  it('offers Grok in the responsive provider grid and prefills its official defaults', async () => {
    render(<MonitorFormDialog show monitor={null} />)
    await waitFor(() => expect(api.templates).toHaveBeenCalled())
    const providerButtons = screen.getAllByTestId(/^monitor-provider-/)
    expect(providerButtons).toHaveLength(PROVIDERS.length)
    expect(providerButtons[0]!.parentElement?.className).toContain('grid-cols-2')
    expect(providerButtons[0]!.parentElement?.className).toContain('sm:grid-cols-4')
    const grokButton = screen.getByTestId('monitor-provider-grok')
    expect(grokButton.querySelector('svg')).not.toBeNull()
    expect(grokButton).toHaveTextContent('monitorCommon.providers.grok')
    await click(grokButton)
    expect(grokButton.className).toContain('zinc')
    expect(screen.getByTestId('monitor-endpoint')).toHaveValue(DEFAULT_GROK_ENDPOINT)
    expect(screen.getByTestId('monitor-primary-model')).toHaveValue(DEFAULT_GROK_MODEL)
    await click(screen.getByTestId('monitor-provider-anthropic'))
    expect(screen.getByTestId('monitor-endpoint')).toHaveValue('')
    expect(screen.getByTestId('monitor-primary-model')).toHaveValue('')
    await click(grokButton)
    await change(screen.getByTestId('monitor-endpoint'), 'https://gateway.example.com')
    await change(screen.getByTestId('monitor-primary-model'), 'grok-custom')
    await click(screen.getByTestId('monitor-provider-openai'))
    expect(screen.getByTestId('monitor-endpoint')).toHaveValue('https://gateway.example.com')
    expect(screen.getByTestId('monitor-primary-model')).toHaveValue('grok-custom')
  })

  it('prefills only empty Grok fields and preserves existing provider values', async () => {
    render(<MonitorFormDialog show monitor={null} />)
    await waitFor(() => expect(api.templates).toHaveBeenCalled())
    await change(screen.getByTestId('monitor-endpoint'), 'https://gateway.example.com')
    await click(screen.getByTestId('monitor-provider-grok'))
    expect(screen.getByTestId('monitor-endpoint')).toHaveValue('https://gateway.example.com')
    expect(screen.getByTestId('monitor-primary-model')).toHaveValue(DEFAULT_GROK_MODEL)
    await click(screen.getByTestId('monitor-provider-anthropic'))
    expect(screen.getByTestId('monitor-endpoint')).toHaveValue('https://gateway.example.com')
    expect(screen.getByTestId('monitor-primary-model')).toHaveValue('')
    await change(screen.getByTestId('monitor-endpoint'), '')
    await change(screen.getByTestId('monitor-primary-model'), 'grok-custom')
    await click(screen.getByTestId('monitor-provider-grok'))
    expect(screen.getByTestId('monitor-endpoint')).toHaveValue(DEFAULT_GROK_ENDPOINT)
    expect(screen.getByTestId('monitor-primary-model')).toHaveValue('grok-custom')
  })
})

describe('MonitorFormDialog templates and advanced snapshots', () => {
  it('filters templates by provider and API mode, applies snapshots, clears them on mode switch and submits them', async () => {
    api.templates.mockResolvedValue({ items: [
      template({ id: 1, name: 'Chat template', provider: 'openai', api_mode: 'chat_completions' }),
      template({ id: 2, name: 'Responses template', provider: 'openai', api_mode: 'responses', extra_headers: { 'X-Response': '1' } }),
      template({ id: 3, name: 'Anthropic template', provider: 'anthropic', api_mode: 'chat_completions' }),
    ] })
    render(<MonitorFormDialog show monitor={null} />)
    await waitFor(() => expect(api.templates).toHaveBeenCalled())
    await click(screen.getByText('admin.channelMonitor.advanced.section'))
    const details = screen.getByText('admin.channelMonitor.advanced.section').closest('details')!
    const pickTemplate = async (name: string | RegExp) => {
      await click(within(details).getAllByRole('combobox')[0]!)
      await click(await screen.findByRole('option', { name }))
    }
    expect(within(details).getAllByRole('combobox')[0]).toHaveTextContent('admin.channelMonitor.templateField.none')
    await pickTemplate('Anthropic template')
    await click(screen.getByTestId('monitor-provider-openai'))
    await pickTemplate(/Chat template/)
    expect(within(details).getAllByRole('combobox')[0]).toHaveTextContent('Chat template · admin.channelMonitor.form.apiModeChatCompletions')
    expect(screen.getByRole('checkbox', { name: 'monitorCommon.streamProbe' })).toBeChecked()
    expect(within(details).getByDisplayValue('X-Template')).toBeInTheDocument()
    await change(nameInput(), 'template monitor')
    await change(screen.getByTestId('monitor-primary-model'), 'gpt-4o-mini')
    await submit()
    await waitFor(() => expect(api.create).toHaveBeenCalledWith(expect.objectContaining({
      template_id: 1, extra_headers: { 'X-Template': '1' }, stream_probe: true, body_override_mode: 'merge', body_override: { temperature: 0.5 },
    })))

    api.create.mockClear()
    await click(screen.getByRole('button', { name: /apiModeResponses/ }))
    expect(within(details).getAllByRole('combobox')[0]).toHaveTextContent('admin.channelMonitor.templateField.none')
    expect(screen.getByRole('checkbox', { name: 'monitorCommon.streamProbe' })).not.toBeChecked()
    await pickTemplate('Responses template · admin.channelMonitor.form.apiModeResponses')
    await submit()
    await waitFor(() => expect(api.create).toHaveBeenLastCalledWith(expect.objectContaining({ template_id: 2, extra_headers: { 'X-Response': '1' } })))

    api.create.mockClear()
    await click(screen.getByTestId('monitor-provider-anthropic'))
    await submit()
    await waitFor(() => expect(api.create).toHaveBeenLastCalledWith(expect.objectContaining({ template_id: null, extra_headers: {}, body_override_mode: 'off' })))
  })

  it('keeps the monitor form usable when template loading fails and caches loaded templates while open', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    api.templates.mockRejectedValueOnce(new Error('template offline')).mockResolvedValueOnce({ items: [template()] })
    const view = render(<MonitorFormDialog show monitor={null} />)
    await waitFor(() => expect(warn).toHaveBeenCalled())
    await change(nameInput(), 'still works')
    await change(screen.getByTestId('monitor-primary-model'), 'claude')
    await submit()
    await waitFor(() => expect(api.create).toHaveBeenCalled())
    view.rerender(<MonitorFormDialog show={false} monitor={null} />)
    await act(async () => {})
    view.rerender(<MonitorFormDialog show monitor={null} />)
    await waitFor(() => expect(api.templates).toHaveBeenCalledTimes(2))
    view.rerender(<MonitorFormDialog show={false} monitor={null} />)
    await act(async () => {})
    view.rerender(<MonitorFormDialog show monitor={null} />)
    await waitFor(() => expect(api.templates).toHaveBeenCalledTimes(2))
  })
})
