import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import MonitorActionsCell from '../MonitorActionsCell'
import MonitorPrimaryModelCell from '../MonitorPrimaryModelCell'
import MonitorRunResultDialog from '../MonitorRunResultDialog'
import MonitorKeyPickerDialog from '../MonitorKeyPickerDialog'
import MonitorTemplateApplyPickerDialog from '../MonitorTemplateApplyPickerDialog'
import MonitorTemplateManagerDialog from '../MonitorTemplateManagerDialog'

const api = vi.hoisted(() => ({
  list: vi.fn(), create: vi.fn(), update: vi.fn(), del: vi.fn(), apply: vi.fn(), associated: vi.fn(),
  showError: vi.fn(), showSuccess: vi.fn(),
}))
vi.mock('@/api/admin', () => ({ adminAPI: { channelMonitorTemplate: {
  list: api.list, create: api.create, update: api.update, del: api.del, apply: api.apply,
  listAssociatedMonitors: api.associated,
} } }))
vi.mock('@/lib/compatServices', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/compatServices')>()),
  useAppStore: () => ({ showError: api.showError, showSuccess: api.showSuccess }),
}))
vi.mock('@/stores/app', () => {
  const state = { showError: api.showError, showSuccess: api.showSuccess }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
const closeMenu = async () => { await act(async () => { fireEvent.pointerDown(document.body) }) }
const deferred = <T,>() => { let resolve!: (value: T) => void; let reject!: (error: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }

const row = (over: Record<string, unknown> = {}) => ({
  id: 1, name: 'monitor', provider: 'openai', api_mode: 'chat_completions', endpoint: 'https://e', api_key_masked: 'sk***',
  primary_model: 'gpt-4o', primary_status: 'operational', extra_models: [], extra_models_status: [], group_name: '',
  enabled: true, interval_seconds: 60, jitter_seconds: 0, last_checked_at: null, created_by: 1, created_at: '', updated_at: '',
  availability_7d: 100, primary_latency_ms: 10, template_id: null, extra_headers: {}, body_override_mode: 'off', body_override: null,
  check_mode: 'probe', account_id: null, ...over,
}) as never
const key = (id: number, over: Record<string, unknown> = {}) => ({
  id, name: `key-${id}`, key: `sk-secret-${id}-abcdef`, ...over,
}) as never
const template = (over: Record<string, unknown> = {}) => ({
  id: 1, name: 'Anthropic template', provider: 'anthropic', api_mode: 'chat_completions', description: 'desc',
  extra_headers: {}, body_override_mode: 'off', body_override: null, stream_probe: false, created_at: '', updated_at: '', associated_monitors: 0, ...over,
}) as never

beforeEach(() => { vi.clearAllMocks() })

describe('MonitorActionsCell', () => {
  it('emits run, edit, duplicate and delete from visible buttons and the more menu', async () => {
    const events = { run: vi.fn(), edit: vi.fn(), duplicate: vi.fn(), delete: vi.fn() }
    const monitor = row()
    render(<MonitorActionsCell row={monitor} running={false} duplicating={false} onRun={events.run} onEdit={events.edit} onDuplicate={events.duplicate} onDelete={events.delete} />)
    const run = screen.getByTestId('monitor-run')
    expect(run).toBeEnabled()
    expect(run).toHaveAttribute('title', 'admin.channelMonitor.runNow')
    await click(run)
    await click(screen.getByRole('button', { name: 'common.edit' }))
    await click(screen.getByRole('button', { name: 'common.more' }))
    const duplicate = await screen.findByRole('menuitem', { name: /admin.channelMonitor.duplicate/ })
    expect(duplicate).toBeEnabled()
    await click(duplicate)
    await click(screen.getByRole('button', { name: 'common.more' }))
    await click(await screen.findByRole('menuitem', { name: /common.delete/ }))
    expect(events.run).toHaveBeenCalledWith(monitor)
    expect(events.edit).toHaveBeenCalledWith(monitor)
    expect(events.duplicate).toHaveBeenCalledWith(monitor)
    expect(events.delete).toHaveBeenCalledWith(monitor)
  })

  it.each([
    ['08:00-18:00', '07:59', true],
    ['08:00-18:00', '08:00', false],
    ['08:00-18:00', '17:59', false],
    ['08:00-18:00', '18:00', true],
    ['22:00-06:00', '23:00', false],
    ['22:00-06:00', '05:59', false],
    ['22:00-06:00', '06:00', true],
    ['22:00-06:00', '12:00', true],
  ] as const)('applies the %s window at %s', (dailyWindow, systemTime, disabled) => {
    render(<MonitorActionsCell row={row({ daily_window: dailyWindow })} running={false} duplicating={false} systemTime={systemTime} />)
    const run = screen.getByTestId('monitor-run')
    expect(run.disabled).toBe(disabled)
    expect(run).toHaveAttribute('title', disabled ? 'admin.channelMonitor.outsideWindow' : 'admin.channelMonitor.runNow')
  })

  it('disables run while running or when probes are off and explains duplicate restrictions', async () => {
    const { rerender } = render(<MonitorActionsCell row={row()} running duplicating={false} />)
    const run = screen.getByTestId('monitor-run')
    expect(run).toBeDisabled()
    expect(run).toHaveAttribute('title', 'admin.channelMonitor.running')
    expect(screen.getByText('admin.channelMonitor.running')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'common.more' }))
    expect(await screen.findByRole('menuitem', { name: /admin.channelMonitor.duplicate/ })).toBeEnabled()
    await closeMenu()

    rerender(<MonitorActionsCell row={row()} running={false} probesEnabled={false} duplicating />)
    expect(screen.getByTestId('monitor-run')).toBeDisabled()
    expect(screen.getByTestId('monitor-run')).toHaveAttribute('title', 'admin.channelMonitor.probesDisabledHint')
    await click(screen.getByRole('button', { name: 'common.more' }))
    const duplicate = await screen.findByRole('menuitem', { name: /admin.channelMonitor.duplicating/ })
    expect(duplicate).toBeDisabled()
    expect(duplicate).toHaveAttribute('title', 'admin.channelMonitor.duplicating')
    await closeMenu()

    rerender(<MonitorActionsCell row={row({ api_key_decrypt_failed: true })} running={false} duplicating={false} />)
    await click(screen.getByRole('button', { name: 'common.more' }))
    const decryptFailed = await screen.findByRole('menuitem', { name: /admin.channelMonitor.duplicate/ })
    expect(decryptFailed).toBeDisabled()
    expect(decryptFailed).toHaveAttribute('title', 'admin.channelMonitor.duplicateKeyUnavailable')
  })
})

describe('MonitorPrimaryModelCell', () => {
  it('renders quota mode label, status badge, extra model tooltip details and quota snapshot', async () => {
    const monitor = row({
      primary_model: 'quota', primary_status: 'degraded', extra_models: ['gpt-4o', 'o3'],
      extra_models_status: [
        { model: 'gpt-4o', status: 'operational', first_text_ms: 80, first_byte_ms: 20, latency_ms: 300 },
        { model: 'o3', status: 'failed', first_text_ms: null, first_byte_ms: null, latency_ms: null },
      ],
      latest_quota: { source: 'usage', success: true, fetched_at: '2026-01-01', plan_level: 'pro', tiers: [{ window: 'daily', used_percent: 40 }], balances: [{ currency: 'USD', balance: 1.5 }] },
    })
    render(<MonitorPrimaryModelCell row={monitor} className="cell" />)
    expect(screen.getAllByText('monitorCommon.checkMode.quota').length).toBeGreaterThan(0)
    expect(screen.getAllByText('monitorCommon.status.degraded').length).toBeGreaterThan(0)
    const trigger = screen.getByRole('button', { name: 'common.info' })
    await act(async () => { fireEvent.focus(trigger) })
    const tooltip = screen.getByRole('tooltip')
    expect(tooltip).toBeVisible()
    expect(within(tooltip).getByText('monitorCommon.extraModelsHeader')).toBeInTheDocument()
    expect(within(tooltip).getByText('gpt-4o')).toBeInTheDocument()
    expect(within(tooltip).getByText('o3')).toBeInTheDocument()
    expect(within(tooltip).getByText('monitorCommon.status.failed')).toBeInTheDocument()
    expect(screen.getByTestId('monitor-quota-view')).toBeInTheDocument()
    expect(screen.getByText('pro')).toBeInTheDocument()
  })

  it('shows the empty extra-model hint and does not leak the quota placeholder for real models', async () => {
    const { rerender } = render(<MonitorPrimaryModelCell row={row()} />)
    const trigger = screen.getByRole('button', { name: 'common.info' })
    await act(async () => { fireEvent.focus(trigger) })
    expect(screen.getByRole('tooltip')).toHaveTextContent('monitorCommon.extraModelsEmpty')
    rerender(<MonitorPrimaryModelCell row={row({ primary_model: 'claude-sonnet', primary_status: '' })} />)
    expect(screen.getAllByText('claude-sonnet').length).toBeGreaterThan(0)
    expect(screen.getAllByText('monitorCommon.status.unknown').length).toBeGreaterThan(0)
  })
})

describe('MonitorRunResultDialog', () => {
  it('renders each run result with message, status, timings and quota and emits close', async () => {
    const close = vi.fn()
    const results = [
      { model: 'quota', status: 'operational', message: 'ok', first_text_ms: 50, first_byte_ms: 10, latency_ms: 100, quota: { source: 'usage', success: true, fetched_at: '', balance: 2, currency: 'USD' } },
      { model: 'gpt-4o', status: 'failed', message: '', first_text_ms: null, first_byte_ms: null, latency_ms: null },
    ] as never
    render(<MonitorRunResultDialog show results={results} onClose={close} />)
    expect(screen.getByText('admin.channelMonitor.runResultTitle')).toBeInTheDocument()
    expect(screen.getByText('monitorCommon.checkMode.quota')).toBeInTheDocument()
    expect(screen.getByText('ok')).toBeInTheDocument()
    expect(screen.getByText('monitorCommon.status.operational')).toBeInTheDocument()
    expect(screen.getByText('monitorCommon.status.failed')).toBeInTheDocument()
    expect(screen.getByTestId('monitor-quota-view')).toHaveTextContent('2.00 USD')
    await click(screen.getByRole('button', { name: 'common.close' }))
    expect(close).toHaveBeenCalledTimes(1)
    await click(screen.getByRole('button', { name: 'Close modal' }))
    expect(close).toHaveBeenCalledTimes(2)
  })
})

describe('MonitorKeyPickerDialog', () => {
  const keys = [
    key(1, { name: 'alpha', group: { id: 10, name: 'Group A', platform: 'openai', subscription_type: 'standard', rate_multiplier: 2 } }),
    key(2, { name: 'beta', group: { id: 11, name: 'Group B', platform: 'anthropic', subscription_type: 'subscription' } }),
    key(3, { name: 'gamma' }),
  ]

  it('filters keys by provider and search fields, displays badges and emits pick/close', async () => {
    const pick = vi.fn()
    const close = vi.fn()
    const { rerender } = render(<MonitorKeyPickerDialog show loading keys={keys} provider="openai" userGroupRates={{ 10: 1.5 }} onPick={pick} onClose={close} />)
    expect(screen.getByText('common.loading')).toBeInTheDocument()
    rerender(<MonitorKeyPickerDialog show loading={false} keys={keys} provider="openai" userGroupRates={{ 10: 1.5 }} onPick={pick} onClose={close} />)
    expect(screen.getByText('alpha')).toBeInTheDocument()
    expect(screen.queryByText('beta')).toBeNull()
    expect(screen.queryByText('gamma')).toBeNull()
    expect(screen.getByText('Group A')).toBeInTheDocument()
    expect(screen.getByText('2x')).toBeInTheDocument()
    expect(screen.getByText('1.5x')).toBeInTheDocument()
    expect(screen.queryByText(/sk-secret/)).toBeNull()
    const input = screen.getByPlaceholderText('keys.searchPlaceholder')
    await change(input, 'zzz')
    expect(screen.getByText('admin.channelMonitor.form.noActiveKey')).toBeInTheDocument()
    await change(input, 'group a')
    expect(screen.getByText('alpha')).toBeInTheDocument()
    await change(input, 'sk-secret-1-')
    expect(screen.getByText('alpha')).toBeInTheDocument()
    await change(input, 'alpha-other')
    expect(screen.queryByText('alpha')).toBeNull()
    expect(pick).not.toHaveBeenCalled()
    await change(input, 'ALPHA')
    await click(screen.getByText('alpha'))
    expect(pick).toHaveBeenCalledWith(keys[0])
    await click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(close).toHaveBeenCalledOnce()

    // Closing resets the search so reopening shows all matching provider keys.
    await change(input, 'zzz')
    rerender(<MonitorKeyPickerDialog show={false} loading={false} keys={keys} provider="openai" onPick={pick} onClose={close} />)
    await act(async () => {})
    rerender(<MonitorKeyPickerDialog show loading={false} keys={keys} provider="openai" onPick={pick} onClose={close} />)
    await act(async () => {})
    expect(screen.getByPlaceholderText('keys.searchPlaceholder')).toHaveValue('')
    expect(screen.getByText('alpha')).toBeInTheDocument()
  })

  it('handles keys without matching groups and empty provider keys', () => {
    const { rerender } = render(<MonitorKeyPickerDialog show loading={false} keys={[key(9)]} provider="openai" />)
    expect(screen.getByText('admin.channelMonitor.form.noActiveKey')).toBeInTheDocument()
    rerender(<MonitorKeyPickerDialog show loading={false} keys={[key(9, { group: { id: 1, name: 'OpenAI group', platform: 'openai' } })]} provider="openai" />)
    expect(screen.getByText('OpenAI group')).toBeInTheDocument()
    rerender(<MonitorKeyPickerDialog show loading={false} keys={[]} provider="openai" />)
    expect(screen.getByText('admin.channelMonitor.form.noActiveKey')).toBeInTheDocument()
  })
})

describe('MonitorTemplateApplyPickerDialog', () => {
  const monitors = [
    { id: 1, name: 'Primary', provider: 'openai', api_mode: 'responses', enabled: true },
    { id: 2, name: 'Disabled', provider: 'anthropic', api_mode: 'chat_completions', enabled: false },
  ] as never

  it('fetches associated monitors with default selection, toggles selections and applies', async () => {
    const pending = deferred<{ items: typeof monitors }>()
    api.associated.mockReturnValueOnce(pending.promise)
    const applied = vi.fn()
    const close = vi.fn()
    render(<MonitorTemplateApplyPickerDialog show templateId={7} templateName="Template" onApplied={applied} onClose={close} />)
    expect(api.associated).toHaveBeenCalledExactlyOnceWith(7)
    expect(screen.getByText('common.loading')).toBeInTheDocument()
    await act(async () => pending.resolve({ items: monitors }))
    expect(screen.getByText('Primary')).toBeInTheDocument()
    expect(screen.getByText('responses')).toBeInTheDocument()
    expect(screen.getByText('admin.channelMonitor.onlyDisabled')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'admin.channelMonitor.template.applyPickerConfirm' })).toBeEnabled()

    const checkboxes = screen.getAllByRole('checkbox')
    expect(checkboxes.every(box => (box as HTMLInputElement).checked)).toBe(true)
    await click(checkboxes[0]!)
    expect(screen.getByRole('button', { name: 'admin.channelMonitor.template.applyPickerConfirm' })).toBeEnabled()
    // Clicking the row toggles the checkbox only once because the input stops propagation.
    await click(screen.getByText('Disabled'))
    expect(screen.getByRole('button', { name: 'admin.channelMonitor.template.applyPickerConfirm' })).toBeDisabled()
    expect(checkboxes[1]).not.toBeChecked()
    await click(screen.getByRole('button', { name: 'admin.channelMonitor.template.selectNone' }))
    expect(screen.getByRole('button', { name: 'admin.channelMonitor.template.applyPickerConfirm' })).toBeDisabled()
    await click(screen.getByRole('button', { name: 'common.selectAll' }))
    expect(screen.getByRole('button', { name: 'admin.channelMonitor.template.applyPickerConfirm' })).toBeEnabled()
    // Toggling a checkbox directly does not double-toggle through the row handler.
    await click(checkboxes[1]!)
    expect(checkboxes[1]).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'admin.channelMonitor.template.applyPickerConfirm' })).toBeEnabled()
    await click(screen.getByRole('button', { name: 'common.selectAll' }))
    api.apply.mockResolvedValueOnce({ affected: 2 })
    await click(screen.getByRole('button', { name: 'admin.channelMonitor.template.applyPickerConfirm' }))
    await waitFor(() => expect(api.apply).toHaveBeenCalledWith(7, [1, 2]))
    expect(api.showSuccess).toHaveBeenCalledWith('admin.channelMonitor.template.applySuccess')
    expect(applied).toHaveBeenCalledWith(2)
    expect(close).toHaveBeenCalled()
  })

  it('reports fetch/apply failures, renders empty state and skips fetching without template', async () => {
    api.associated.mockRejectedValueOnce(new Error('denied'))
    const view = render(<MonitorTemplateApplyPickerDialog show templateId={7} templateName="Template" />)
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('denied'))
    expect(screen.getByText('admin.channelMonitor.template.applyPickerEmpty')).toBeInTheDocument()
    view.unmount()

    api.showError.mockClear()
    api.associated.mockResolvedValueOnce({ items: monitors })
    api.apply.mockRejectedValueOnce(new Error('apply failed'))
    render(<MonitorTemplateApplyPickerDialog show templateId={7} templateName="Template" />)
    expect(await screen.findByText('Primary')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'admin.channelMonitor.template.applyPickerConfirm' }))
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('apply failed'))
    expect(screen.getByText('Primary')).toBeInTheDocument()

    api.associated.mockClear()
    const noId = render(<MonitorTemplateApplyPickerDialog show templateId={null} templateName="Template" />)
    expect(api.associated).not.toHaveBeenCalled()
    noId.unmount()
  })
})

describe('MonitorTemplateManagerDialog', () => {
  const anthropicTemplate = template({ id: 1, name: 'Anthropic template', provider: 'anthropic', associated_monitors: 2 })
  const openaiTemplate = template({ id: 2, name: 'OpenAI template', provider: 'openai', api_mode: 'responses', body_override_mode: 'merge', extra_headers: { 'X-Test': '1' }, description: 'OpenAI desc' })

  function setupList() {
    api.list.mockResolvedValue({ items: [anthropicTemplate, openaiTemplate] })
  }

  it('loads templates grouped by provider, switches tabs, opens edit with prefilled values and updates', async () => {
    setupList()
    api.update.mockResolvedValueOnce({})
    const updated = vi.fn()
    const close = vi.fn()
    render(<MonitorTemplateManagerDialog show onUpdated={updated} onClose={close} />)
    expect(await screen.findByText('Anthropic template')).toBeInTheDocument()
    expect(screen.queryByText('OpenAI template')).toBeNull()
    expect(screen.getByRole('tab', { name: /monitorCommon.providers.anthropic/ })).toHaveTextContent('1')
    await click(screen.getByRole('tab', { name: /monitorCommon.providers.openai/ }))
    expect(screen.getByText('OpenAI template')).toBeInTheDocument()
    expect(screen.getByText('OpenAI desc')).toBeInTheDocument()
    expect(screen.getByText('admin.channelMonitor.template.headersSummary')).toBeInTheDocument()

    await click(screen.getByRole('button', { name: 'common.edit' }))
    const name = screen.getByPlaceholderText('admin.channelMonitor.template.form.namePlaceholder')
    expect(name).toHaveValue('OpenAI template')
    expect(screen.getByDisplayValue('OpenAI desc')).toBeInTheDocument()
    await change(name, '  Renamed template  ')
    await click(screen.getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(2, expect.objectContaining({
      name: 'Renamed template', api_mode: 'responses', description: 'OpenAI desc', extra_headers: { 'X-Test': '1' },
      stream_probe: false, body_override_mode: 'merge',
    })))
    expect(api.showSuccess).toHaveBeenCalledWith('admin.channelMonitor.template.updateSuccess')
    expect(updated).toHaveBeenCalled()
    expect(await screen.findByText('OpenAI template')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'common.close' }))
    expect(close).toHaveBeenCalled()
  })

  it('creates a template with validation, provider/API-mode resets and error reporting', async () => {
    setupList()
    api.create.mockResolvedValueOnce({})
    api.create.mockRejectedValueOnce(new Error('create failed'))
    render(<MonitorTemplateManagerDialog show />)
    expect(await screen.findByText('Anthropic template')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'admin.channelMonitor.template.createButton' }))
    await click(screen.getByRole('button', { name: 'common.create' }))
    expect(api.showError).toHaveBeenCalledWith('admin.channelMonitor.template.missingName')
    expect(api.create).not.toHaveBeenCalled()

    const name = screen.getByPlaceholderText('admin.channelMonitor.template.form.namePlaceholder')
    await change(name, '  New template  ')
    await change(screen.getByPlaceholderText('admin.channelMonitor.template.form.descriptionPlaceholder'), '  Description  ')
    // Switch provider to OpenAI and select the responses API mode.
    await click(screen.getByRole('button', { name: 'monitorCommon.providers.openai' }))
    expect(screen.getByText('admin.channelMonitor.form.apiMode')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: /admin.channelMonitor.form.apiModeResponsesHint/ }))
    // Switch to Anthropic resets API mode back to chat_completions.
    await click(screen.getByRole('button', { name: 'monitorCommon.providers.anthropic' }))
    expect(screen.queryByText('admin.channelMonitor.form.apiMode')).toBeNull()
    await click(screen.getByRole('button', { name: 'monitorCommon.providers.openai' }))
    await click(screen.getByRole('button', { name: /admin.channelMonitor.form.apiModeResponsesHint/ }))
    await click(screen.getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(api.create).toHaveBeenCalledWith(expect.objectContaining({
      name: 'New template', provider: 'openai', api_mode: 'responses', description: 'Description', extra_headers: {}, stream_probe: false,
    })))
    expect(api.showSuccess).toHaveBeenCalledWith('admin.channelMonitor.template.createSuccess')

    await click(screen.getByRole('button', { name: 'admin.channelMonitor.template.createButton' }))
    await change(screen.getByPlaceholderText('admin.channelMonitor.template.form.namePlaceholder'), 'Fail template')
    await click(screen.getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('create failed'))
    // Failed submit stays in the form so the user can retry.
    expect(screen.getByDisplayValue('Fail template')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'common.back' }))
    expect(screen.getByText('admin.channelMonitor.template.createButton')).toBeInTheDocument()
  })

  it('deletes templates after confirmation and reports failures', async () => {
    setupList()
    api.del.mockResolvedValueOnce({})
    api.del.mockRejectedValueOnce(new Error('delete failed'))
    const updated = vi.fn()
    render(<MonitorTemplateManagerDialog show onUpdated={updated} />)
    expect(await screen.findByText('Anthropic template')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'common.delete' }))
    expect(screen.getByText('admin.channelMonitor.template.deleteConfirm')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(api.del).not.toHaveBeenCalled()
    await click(screen.getByRole('button', { name: 'common.delete' }))
    await click(screen.getAllByRole('button', { name: 'common.delete' }).at(-1)!)
    await waitFor(() => expect(api.del).toHaveBeenCalledWith(1))
    expect(api.showSuccess).toHaveBeenCalledWith('admin.channelMonitor.template.deleteSuccess')
    expect(updated).toHaveBeenCalled()

    await click(screen.getByRole('button', { name: 'common.delete' }))
    await click(screen.getAllByRole('button', { name: 'common.delete' }).at(-1)!)
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('delete failed'))
  })

  it('disables apply without monitors, opens the apply picker, and refreshes after apply', async () => {
    setupList()
    api.associated.mockResolvedValue({ items: [{ id: 1, name: 'Primary', provider: 'anthropic', api_mode: 'chat_completions', enabled: true }] })
    api.apply.mockResolvedValue({ affected: 1 })
    const updated = vi.fn()
    render(<MonitorTemplateManagerDialog show onUpdated={updated} />)
    expect(await screen.findByText('Anthropic template')).toBeInTheDocument()
    const applyButtons = screen.getAllByRole('button', { name: /admin.channelMonitor.template.applyButton/ })
    expect(applyButtons[0]).toBeEnabled()
    // Switching to OpenAI tab shows its template, whose apply button is disabled with zero monitors.
    await click(screen.getByRole('tab', { name: /monitorCommon.providers.openai/ }))
    expect(screen.getByRole('button', { name: /admin.channelMonitor.template.applyButton/ })).toBeDisabled()
    await click(screen.getByRole('tab', { name: /monitorCommon.providers.anthropic/ }))
    await click(screen.getByRole('button', { name: /admin.channelMonitor.template.applyButton/ }))
    expect(await screen.findByText('Primary')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'admin.channelMonitor.template.applyPickerConfirm' }))
    await waitFor(() => expect(api.apply).toHaveBeenCalledWith(1, [1]))
    await waitFor(() => expect(updated).toHaveBeenCalled())
    expect(api.list.mock.calls.length).toBeGreaterThan(1)
  })

  it('reports list failures and resets editing when closed', async () => {
    api.list.mockRejectedValueOnce(new Error('list failed'))
    const view = render(<MonitorTemplateManagerDialog show />)
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('list failed'))
    view.rerender(<MonitorTemplateManagerDialog show={false} />)
    expect(screen.queryByText('admin.channelMonitor.template.managerTitle')).toBeNull()
  })
})
