import { useState } from 'react'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OpsSettingsDialog from '../OpsSettingsDialog'
import type { EmailNotificationConfig, OpsAdvancedSettings, OpsAlertRuntimeSettings, OpsMetricThresholds } from '@/api/admin/ops'
import { deferred, renderUser } from '@/features/user/__tests__/helpers'
import { useAppStore } from '@/stores/app'

const mocks = vi.hoisted(() => ({
  runtime: vi.fn(), email: vi.fn(), advanced: vi.fn(), thresholds: vi.fn(),
  saveRuntime: vi.fn(), saveEmail: vi.fn(), saveAdvanced: vi.fn(), saveThresholds: vi.fn(),
}))
vi.mock('@/api/admin/ops', () => {
  const opsAPI = {
    getAlertRuntimeSettings: mocks.runtime, getEmailNotificationConfig: mocks.email,
    getAdvancedSettings: mocks.advanced, getMetricThresholds: mocks.thresholds,
    updateAlertRuntimeSettings: mocks.saveRuntime, updateEmailNotificationConfig: mocks.saveEmail,
    updateAdvancedSettings: mocks.saveAdvanced, updateMetricThresholds: mocks.saveThresholds,
  }
  return { default: opsAPI, opsAPI }
})

const runtime: OpsAlertRuntimeSettings = {
  evaluation_interval_seconds: 60, distributed_lock: { enabled: true, key: 'ops', ttl_seconds: 30 },
  silencing: { enabled: false, global_until_rfc3339: '', global_reason: '' }, thresholds: {},
}
const email: EmailNotificationConfig = {
  alert: { enabled: true, recipients: ['alert@example.com'], min_severity: 'warning', rate_limit_per_hour: 10, batching_window_seconds: 30, include_resolved_alerts: true },
  report: { enabled: true, recipients: ['report@example.com'], daily_summary_enabled: true, daily_summary_schedule: '0 9 * * *', weekly_summary_enabled: false, weekly_summary_schedule: '0 9 * * 1', error_digest_enabled: false, error_digest_schedule: '0 2 * * *', error_digest_min_count: 5, account_health_enabled: false, account_health_schedule: '0 3 * * *', account_health_error_rate_threshold: 10 },
}
const advanced: OpsAdvancedSettings = {
  data_retention: { cleanup_enabled: true, cleanup_schedule: '0 3 * * *', error_log_retention_days: 30, minute_metrics_retention_days: 7, hourly_metrics_retention_days: 90 },
  aggregation: { aggregation_enabled: true }, openai_account_quota_auto_pause: { default_threshold_5h: 0, default_threshold_7d: 0 },
  ignore_count_tokens_errors: false, ignore_context_canceled: false, ignore_no_available_accounts: false,
  ignore_invalid_api_key_errors: false, ignore_insufficient_balance_errors: false, display_openai_token_stats: true,
  display_alert_events: true, auto_refresh_enabled: false, auto_refresh_interval_seconds: 30,
}
const thresholds: OpsMetricThresholds = {
  sla_percent_min: 99.5, ttft_p99_ms_max: 500, request_error_rate_percent_max: 5, upstream_error_rate_percent_max: 5,
}

function Harness({ onSaved = vi.fn(), onClose = vi.fn() }: { onSaved?: () => void; onClose?: () => void }) {
  const [show, setShow] = useState(false)
  return <>
    <button onClick={() => setShow(true)}>open settings</button>
    <OpsSettingsDialog show={show} onSaved={onSaved} onClose={() => { setShow(false); onClose() }} />
  </>
}
function SilentHarness() {
  const [show, setShow] = useState(false)
  return <>
    <button onClick={() => setShow(true)}>open silent settings</button>
    <OpsSettingsDialog show={show} />
  </>
}

const click = (element: Element) => fireEvent.click(element)
const change = (element: Element, value: string) => fireEvent.change(element, { target: { value } })
const choose = async (trigger: Element, name: string | RegExp) => {
  click(trigger)
  click(await screen.findByRole('option', { name }))
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  mocks.runtime.mockResolvedValue(structuredClone(runtime))
  mocks.email.mockResolvedValue(structuredClone(email))
  mocks.advanced.mockResolvedValue(structuredClone(advanced))
  mocks.thresholds.mockResolvedValue(structuredClone(thresholds))
  mocks.saveRuntime.mockResolvedValue(structuredClone(runtime))
  mocks.saveEmail.mockResolvedValue(structuredClone(email))
  mocks.saveAdvanced.mockResolvedValue(structuredClone(advanced))
  mocks.saveThresholds.mockResolvedValue(structuredClone(thresholds))
})

describe('OpsSettingsDialog conditional rendering and mutations', () => {
  it('loads legacy defaults, edits every conditional section and saves normalized config', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const success = vi.spyOn(useAppStore.getState(), 'showSuccess')
    const legacyEmail = structuredClone(email)
    legacyEmail.alert = { ...legacyEmail.alert, enabled: false, recipients: [] }
    legacyEmail.report = { ...legacyEmail.report, recipients: ['reports@example.com'], daily_summary_enabled: false, weekly_summary_enabled: false }
    const legacyAdvanced = { ...structuredClone(advanced), data_retention: { ...advanced.data_retention, cleanup_enabled: false }, aggregation: { aggregation_enabled: false }, display_openai_token_stats: false, display_alert_events: true } as unknown as OpsAdvancedSettings
    delete (legacyAdvanced as unknown as Record<string, unknown>).openai_account_quota_auto_pause
    mocks.email.mockResolvedValue(legacyEmail)
    mocks.advanced.mockResolvedValue(legacyAdvanced)
    mocks.thresholds.mockResolvedValue({})

    const onSaved = vi.fn()
    const onClose = vi.fn()
    await renderUser(<Harness onSaved={onSaved} onClose={onClose} />)
    click(screen.getByText('open settings'))
    expect(await screen.findByText('Data Collection')).toBeInTheDocument()
    expect(screen.getAllByPlaceholderText('Enter email address')).toHaveLength(1)
    expect(screen.queryAllByRole('combobox')).toHaveLength(0)
    expect(screen.queryByPlaceholderText('0 2 * * *')).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('0 9 * * *')).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('0 9 * * 1')).not.toBeInTheDocument()
    expect(screen.getByTestId('ops-quota-auto-pause-5h')).toHaveValue(null)
    expect(screen.getByTestId('ops-quota-auto-pause-7d')).toHaveValue(null)
    expect(screen.getAllByRole('spinbutton').slice(0, 8).map(input => (input as HTMLInputElement).value)).toEqual(['60', '99.5', '500', '5', '5', '30', '7', '90'])

    // Alert recipients: blank is ignored, non-Enter is ignored, Enter adds, remove deletes.
    click(screen.getAllByRole('switch')[0]!)
    expect(screen.getAllByPlaceholderText('Enter email address')).toHaveLength(2)
    expect(screen.getAllByRole('combobox')).toHaveLength(1)
    click(screen.getAllByRole('button', { name: 'Add' })[0]!)
    const alertInput = screen.getAllByPlaceholderText('Enter email address')[0]!
    change(alertInput, 'ops@example.com')
    fireEvent.keyDown(alertInput, { key: 'a' })
    expect(screen.queryByText('ops@example.com')).not.toBeInTheDocument()
    fireEvent.keyDown(alertInput, { key: 'Enter' })
    expect(await screen.findByText('ops@example.com')).toBeInTheDocument()
    expect(alertInput).toHaveValue('')
    click(screen.getAllByRole('button', { name: '×' })[0]!)
    expect(screen.queryByText('ops@example.com')).not.toBeInTheDocument()
    await choose(screen.getAllByRole('combobox')[0]!, 'Critical')
    expect(screen.getAllByRole('combobox')[0]).toHaveTextContent('Critical')

    click(screen.getAllByRole('switch')[0]!)
    expect(screen.getAllByPlaceholderText('Enter email address')).toHaveLength(1)
    expect(screen.queryAllByRole('combobox')).toHaveLength(0)
    click(screen.getAllByRole('switch')[0]!)
    expect(screen.getAllByPlaceholderText('Enter email address')).toHaveLength(2)

    // Report recipients: invalid, duplicate, Enter addition and removal.
    const reportInput = () => screen.getAllByPlaceholderText('Enter email address')[1]!
    const reportAdd = () => screen.getAllByRole('button', { name: 'Add' }).at(-1)!
    click(reportAdd())
    change(reportInput(), 'not-an-email')
    click(reportAdd())
    expect(error).toHaveBeenCalledWith('Please enter a valid email address')
    error.mockClear()
    change(reportInput(), ' REPORTS@example.com ')
    click(reportAdd())
    expect(screen.getAllByText('reports@example.com')).toHaveLength(1)
    change(reportInput(), 'new@example.com')
    fireEvent.keyDown(reportInput(), { key: 'Tab' })
    expect(screen.queryByText('new@example.com')).not.toBeInTheDocument()
    fireEvent.keyDown(reportInput(), { key: 'Enter' })
    expect(await screen.findByText('new@example.com')).toBeInTheDocument()
    change(reportInput(), 'enter@example.com')
    click(reportAdd())
    expect(await screen.findByText('enter@example.com')).toBeInTheDocument()
    for (let i = 0; i < 4 && screen.queryAllByRole('button', { name: '×' }).length; i += 1) {
      click(screen.getAllByRole('button', { name: '×' }).at(-1)!)
    }
    expect(screen.queryByText('reports@example.com')).not.toBeInTheDocument()
    expect(screen.queryByText('new@example.com')).not.toBeInTheDocument()
    expect(screen.queryByText('enter@example.com')).not.toBeInTheDocument()

    // Report schedules and report enablement conditionals.
    click(screen.getAllByRole('switch')[2]!)
    change(screen.getByPlaceholderText('0 9 * * *'), '0 10 * * *')
    click(screen.getAllByRole('switch')[3]!)
    change(screen.getByPlaceholderText('0 9 * * 1'), '0 9 * * 2')
    click(screen.getAllByRole('switch')[2]!)
    expect(screen.queryByPlaceholderText('0 9 * * *')).not.toBeInTheDocument()
    click(screen.getAllByRole('switch')[1]!)
    expect(screen.getAllByPlaceholderText('Enter email address')).toHaveLength(1)
    expect(screen.queryByPlaceholderText('0 9 * * 1')).not.toBeInTheDocument()
    click(screen.getAllByRole('switch')[1]!)
    expect(screen.getAllByPlaceholderText('Enter email address')).toHaveLength(2)
    expect(screen.getByPlaceholderText('0 9 * * 1')).toHaveValue('0 9 * * 2')

    // Cleanup, retention, aggregation, error filtering, auto refresh and dashboard toggles.
    click(screen.getAllByRole('switch')[4]!)
    change(screen.getByPlaceholderText('0 2 * * *'), '0 4 * * *')
    click(screen.getAllByRole('switch')[5]!)
    for (const index of [6, 7, 8, 9]) click(screen.getAllByRole('switch')[index]!)
    click(screen.getAllByRole('switch')[10]!)
    expect(screen.getAllByRole('combobox')).toHaveLength(2)
    await choose(screen.getAllByRole('combobox')[1]!, '15 seconds')
    expect(screen.getAllByRole('combobox')[1]).toHaveTextContent('15 seconds')
    click(screen.getAllByRole('switch')[11]!)
    click(screen.getAllByRole('switch')[12]!)

    const spins = () => screen.getAllByRole('spinbutton')
    change(spins()[0]!, '86400')
    change(spins()[1]!, '100')
    change(spins()[2]!, '0')
    change(spins()[3]!, '0')
    change(spins()[4]!, '100')
    change(spins()[5]!, '90')
    change(spins()[6]!, '30')
    change(spins()[7]!, '180')
    change(screen.getByTestId('ops-quota-auto-pause-5h'), '0')
    expect(screen.getByTestId('ops-quota-auto-pause-5h')).toHaveValue(null)
    change(screen.getByTestId('ops-quota-auto-pause-5h'), '12.5')
    expect(screen.getByTestId('ops-quota-auto-pause-5h')).toHaveValue(12.5)
    change(screen.getByTestId('ops-quota-auto-pause-7d'), '5')
    expect(screen.getByTestId('ops-quota-auto-pause-7d')).toHaveValue(5)
    change(screen.getByTestId('ops-quota-auto-pause-7d'), '0')
    expect(screen.getByTestId('ops-quota-auto-pause-7d')).toHaveValue(null)

    click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(mocks.saveRuntime).toHaveBeenCalledTimes(1))
    expect(mocks.saveRuntime).toHaveBeenCalledWith(expect.objectContaining({ evaluation_interval_seconds: 86400 }))
    expect(mocks.saveEmail).toHaveBeenCalledWith(expect.objectContaining({
      alert: expect.objectContaining({ enabled: false, recipients: [], min_severity: 'critical' }),
      report: expect.objectContaining({
        enabled: false, recipients: [], daily_summary_enabled: false, daily_summary_schedule: '0 10 * * *',
        weekly_summary_enabled: true, weekly_summary_schedule: '0 9 * * 2',
      }),
    }))
    expect(mocks.saveAdvanced).toHaveBeenCalledWith(expect.objectContaining({
      data_retention: {
        cleanup_enabled: true, cleanup_schedule: '0 4 * * *', error_log_retention_days: 90,
        minute_metrics_retention_days: 30, hourly_metrics_retention_days: 180,
      },
      aggregation: { aggregation_enabled: true },
      openai_account_quota_auto_pause: { default_threshold_5h: 0.125, default_threshold_7d: 0 },
      ignore_count_tokens_errors: true, ignore_context_canceled: true, ignore_no_available_accounts: true,
      ignore_insufficient_balance_errors: true, auto_refresh_enabled: true, auto_refresh_interval_seconds: 15,
      display_alert_events: false, display_openai_token_stats: true,
    }))
    expect(mocks.saveThresholds).toHaveBeenCalledWith({
      sla_percent_min: 100, ttft_p99_ms_max: 0, request_error_rate_percent_max: 0, upstream_error_rate_percent_max: 100,
    })
    expect(success).toHaveBeenCalledWith('Ops monitoring settings saved successfully')
    expect(onSaved).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('OpsSettingsDialog validation boundaries', () => {
  it('reports every invalid range, clears errors at valid boundaries and blocks writes while invalid', async () => {
    const invalidAdvanced = structuredClone(advanced)
    invalidAdvanced.openai_account_quota_auto_pause = { default_threshold_5h: -0.1, default_threshold_7d: 0 }
    mocks.advanced.mockResolvedValue(invalidAdvanced)
    mocks.thresholds.mockResolvedValue({ sla_percent_min: null })
    await renderUser(<Harness />)
    click(screen.getByText('open settings'))
    await screen.findByText('Data Collection')
    expect(screen.getByText('OpenAI quota auto-pause threshold must be between 0 and 100')).toBeInTheDocument()
    expect(screen.getAllByRole('spinbutton').slice(1, 5).map(input => (input as HTMLInputElement).value)).toEqual(['99.5', '500', '5', '5'])

    const spins = () => screen.getAllByRole('spinbutton')
    const evalMessage = 'Evaluation interval must be between 1 and 86400 seconds'
    const slaMessage = 'SLA minimum percentage must be between 0 and 100'
    const ttftMessage = 'TTFT P99 maximum must be a number ≥ 0'
    const requestMessage = 'Request error rate maximum must be between 0 and 100'
    const upstreamMessage = 'Upstream error rate maximum must be between 0 and 100'
    const retentionMessage = 'Retention days must be between 0 and 365 (0 = wipe all on every cleanup)'
    const quotaMessage = 'OpenAI quota auto-pause threshold must be between 0 and 100'

    change(spins()[0]!, '86401')
    expect(screen.getByText(evalMessage)).toBeInTheDocument()
    change(spins()[1]!, '-1')
    expect(screen.getByText(slaMessage)).toBeInTheDocument()
    change(spins()[1]!, '101')
    expect(screen.getByText(slaMessage)).toBeInTheDocument()
    change(spins()[2]!, '-5')
    expect(screen.getByText(ttftMessage)).toBeInTheDocument()
    change(spins()[3]!, '-1')
    expect(screen.getByText(requestMessage)).toBeInTheDocument()
    change(spins()[3]!, '101')
    expect(screen.getByText(requestMessage)).toBeInTheDocument()
    change(spins()[4]!, '-1')
    expect(screen.getByText(upstreamMessage)).toBeInTheDocument()
    change(spins()[4]!, '101')
    expect(screen.getByText(upstreamMessage)).toBeInTheDocument()

    change(spins()[5]!, '-1')
    expect(screen.getAllByText(retentionMessage)).toHaveLength(1)
    change(spins()[5]!, '366')
    expect(screen.getAllByText(retentionMessage)).toHaveLength(1)
    change(spins()[6]!, '366')
    expect(screen.getAllByText(retentionMessage)).toHaveLength(2)
    change(spins()[7]!, '366')
    expect(screen.getAllByText(retentionMessage)).toHaveLength(3)

    change(screen.getByTestId('ops-quota-auto-pause-5h'), '12.5')
    expect(screen.queryByText(quotaMessage)).not.toBeInTheDocument()
    change(screen.getByTestId('ops-quota-auto-pause-7d'), '120')
    expect(screen.getByText(quotaMessage)).toBeInTheDocument()
    change(screen.getByTestId('ops-quota-auto-pause-7d'), '0')
    expect(screen.queryByText(quotaMessage)).not.toBeInTheDocument()
    change(screen.getByTestId('ops-quota-auto-pause-5h'), '101')
    expect(screen.getByText(quotaMessage)).toBeInTheDocument()
    change(screen.getByTestId('ops-quota-auto-pause-5h'), '100')
    expect(screen.queryByText(quotaMessage)).not.toBeInTheDocument()

    expect(screen.getByText('Please fix the following issues')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    for (const mock of [mocks.saveRuntime, mocks.saveEmail, mocks.saveAdvanced, mocks.saveThresholds]) expect(mock).not.toHaveBeenCalled()

    change(spins()[0]!, '86400')
    change(spins()[1]!, '100')
    change(spins()[2]!, '0')
    change(spins()[3]!, '0')
    change(spins()[4]!, '100')
    change(spins()[5]!, '0')
    change(spins()[6]!, '365')
    change(spins()[7]!, '0')
    expect(screen.queryByText('Please fix the following issues')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
  })
})

describe('OpsSettingsDialog load and save failures', () => {
  it('shows loading, reports detailed load failures and keeps saving disabled', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const pending = deferred<OpsAlertRuntimeSettings>()
    mocks.runtime.mockReturnValueOnce(pending.promise)
    await renderUser(<Harness />)
    click(screen.getByText('open settings'))
    await waitFor(() => expect(mocks.runtime).toHaveBeenCalled())
    expect(screen.getByText('Loading...')).toBeInTheDocument()
    pending.reject({ response: { data: { detail: 'detailed load failure' } } })
    await waitFor(() => expect(error).toHaveBeenCalledWith('detailed load failure'))
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(mocks.saveRuntime).not.toHaveBeenCalled()
    expect(mocks.saveEmail).not.toHaveBeenCalled()
    expect(mocks.saveAdvanced).not.toHaveBeenCalled()
    expect(mocks.saveThresholds).not.toHaveBeenCalled()
  })

  it('reports detail and fallback save failures without closing, then succeeds once', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const success = vi.spyOn(useAppStore.getState(), 'showSuccess')
    const onSaved = vi.fn()
    const onClose = vi.fn()
    mocks.saveAdvanced.mockRejectedValueOnce({ response: { data: { detail: 'detailed save failure' } } })
    await renderUser(<Harness onSaved={onSaved} onClose={onClose} />)
    click(screen.getByText('open settings'))
    const save = await screen.findByRole('button', { name: 'Save' })
    await waitFor(() => expect(save).toBeEnabled())
    click(save)
    await waitFor(() => expect(error).toHaveBeenCalledWith('detailed save failure'))
    expect(success).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    mocks.saveAdvanced.mockRejectedValueOnce({})
    click(save)
    await waitFor(() => expect(error).toHaveBeenCalledWith('Failed to save settings'))
    expect(success).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    click(save)
    await waitFor(() => expect(success).toHaveBeenCalledWith('Ops monitoring settings saved successfully'))
    expect(onSaved).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('allows cancelling, closing and saving when no listeners are attached', async () => {
    const success = vi.spyOn(useAppStore.getState(), 'showSuccess')
    await renderUser(<SilentHarness />)
    click(screen.getByText('open silent settings'))
    await screen.findByText('Data Collection')
    click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    click(screen.getByRole('button', { name: 'Close modal' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(mocks.saveThresholds).toHaveBeenCalledTimes(1))
    expect(success).toHaveBeenCalledWith('Ops monitoring settings saved successfully')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})
