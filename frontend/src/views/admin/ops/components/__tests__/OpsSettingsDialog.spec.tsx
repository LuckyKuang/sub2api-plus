import { useState } from 'react'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import OpsSettingsDialog from '../OpsSettingsDialog'
import type { EmailNotificationConfig, OpsAdvancedSettings, OpsAlertRuntimeSettings, OpsMetricThresholds } from '@/api/admin/ops'
import { deferred, renderUser } from '@/features/user/__tests__/helpers'
import { useAppStore } from '@/stores/app'

const mocks = vi.hoisted(() => ({ runtime: vi.fn(), email: vi.fn(), advanced: vi.fn(), thresholds: vi.fn(), saveRuntime: vi.fn(), saveEmail: vi.fn(), saveAdvanced: vi.fn(), saveThresholds: vi.fn() }))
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
  alert: { enabled: true, recipients: [], min_severity: 'warning', rate_limit_per_hour: 10, batching_window_seconds: 30, include_resolved_alerts: true },
  report: { enabled: true, recipients: ['reports@example.com'], daily_summary_enabled: true, daily_summary_schedule: '0 9 * * *', weekly_summary_enabled: false, weekly_summary_schedule: '0 9 * * 1', error_digest_enabled: false, error_digest_schedule: '0 2 * * *', error_digest_min_count: 5, account_health_enabled: false, account_health_schedule: '0 3 * * *', account_health_error_rate_threshold: 10 },
}
const advanced: OpsAdvancedSettings = {
  data_retention: { cleanup_enabled: true, cleanup_schedule: '0 3 * * *', error_log_retention_days: 30, minute_metrics_retention_days: 7, hourly_metrics_retention_days: 90 },
  aggregation: { aggregation_enabled: true }, openai_account_quota_auto_pause: { default_threshold_5h: 0, default_threshold_7d: 0 },
  ignore_count_tokens_errors: false, ignore_context_canceled: false, ignore_no_available_accounts: false,
  ignore_invalid_api_key_errors: false, ignore_insufficient_balance_errors: false, display_openai_token_stats: true,
  display_alert_events: true, auto_refresh_enabled: false, auto_refresh_interval_seconds: 30,
}
const thresholds: OpsMetricThresholds = { sla_percent_min: 99.5, ttft_p99_ms_max: 500, request_error_rate_percent_max: 5, upstream_error_rate_percent_max: 5 }

function Harness({ onSaved = vi.fn(), onClose = vi.fn() }: { onSaved?: () => void; onClose?: () => void }) {
  const [show, setShow] = useState(false)
  return <>
    <button onClick={() => setShow(true)}>open settings</button>
    <OpsSettingsDialog show={show} onSaved={onSaved} onClose={() => { setShow(false); onClose() }} />
  </>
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

describe('OpsSettingsDialog validation and save boundaries', () => {
  it('normalizes and deduplicates recipients, but rejects invalid addresses without saving', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const u = userEvent.setup()
    const onSaved = vi.fn()
    const onClose = vi.fn()
    await renderUser(<Harness onSaved={onSaved} onClose={onClose} />)
    await u.click(screen.getByRole('button', { name: 'open settings' }))
    await screen.findByDisplayValue('60')
    const inputs = screen.getAllByPlaceholderText('Enter email address')
    await u.type(inputs[0], 'not-an-email')
    await u.click(screen.getAllByRole('button', { name: 'Add' })[0])
    expect(error).toHaveBeenCalledWith('Please enter a valid email address')
    expect(mocks.saveEmail).not.toHaveBeenCalled()
    await u.clear(inputs[0])
    await u.type(inputs[0], ' OPS@Example.com ')
    await u.click(screen.getAllByRole('button', { name: 'Add' })[0])
    expect(screen.getByText('ops@example.com')).toBeInTheDocument()
    await u.type(inputs[0], 'ops@example.com')
    await u.click(screen.getAllByRole('button', { name: 'Add' })[0])
    expect(screen.getAllByText('ops@example.com')).toHaveLength(1)
    expect(mocks.saveRuntime).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('blocks invalid ranges and percentage quota thresholds before any settings write', async () => {
    const u = userEvent.setup()
    await renderUser(<Harness />)
    await u.click(screen.getByRole('button', { name: 'open settings' }))
    await screen.findByDisplayValue('60')
    fireEvent.change(screen.getAllByRole('spinbutton')[0], { target: { value: '0' } })
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(screen.getByText('Evaluation interval must be between 1 and 86400 seconds')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('ops-quota-auto-pause-5h'), { target: { value: '101' } })
    expect(screen.getByText('OpenAI quota auto-pause threshold must be between 0 and 100')).toBeInTheDocument()
    expect(mocks.saveRuntime).not.toHaveBeenCalled()
    expect(mocks.saveEmail).not.toHaveBeenCalled()
    expect(mocks.saveAdvanced).not.toHaveBeenCalled()
    expect(mocks.saveThresholds).not.toHaveBeenCalled()
  })

  it('disables enabled notifications with no recipients, saves each configuration once and closes only on success', async () => {
    const pending = deferred<EmailNotificationConfig>()
    mocks.saveEmail.mockReturnValue(pending.promise)
    const u = userEvent.setup()
    const onSaved = vi.fn()
    const onClose = vi.fn()
    await renderUser(<Harness onSaved={onSaved} onClose={onClose} />)
    await u.click(screen.getByRole('button', { name: 'open settings' }))
    const save = await screen.findByRole('button', { name: 'Save' })
    await waitFor(() => expect(save).toBeEnabled())
    await u.dblClick(save)
    expect(mocks.saveRuntime).toHaveBeenCalledTimes(1)
    expect(mocks.saveAdvanced).toHaveBeenCalledTimes(1)
    expect(mocks.saveThresholds).toHaveBeenCalledTimes(1)
    expect(mocks.saveEmail).toHaveBeenCalledTimes(1)
    expect(mocks.saveEmail).toHaveBeenCalledWith(expect.objectContaining({ alert: expect.objectContaining({ enabled: false, recipients: [] }) }))
    expect(onSaved).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    pending.resolve(email)
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('keeps the dialog open and reports a failed save without claiming success', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const success = vi.spyOn(useAppStore.getState(), 'showSuccess')
    mocks.saveAdvanced.mockRejectedValueOnce({ response: { data: { message: 'version conflict' } } })
    const u = userEvent.setup()
    const onSaved = vi.fn()
    const onClose = vi.fn()
    await renderUser(<Harness onSaved={onSaved} onClose={onClose} />)
    await u.click(screen.getByRole('button', { name: 'open settings' }))
    const save = await screen.findByRole('button', { name: 'Save' })
    await waitFor(() => expect(save).toBeEnabled())
    await u.click(save)
    await waitFor(() => expect(error).toHaveBeenCalledWith('version conflict'))
    expect(success).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('does not enable saving when loading any configuration fails', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    mocks.thresholds.mockRejectedValueOnce(new Error('thresholds offline'))
    const u = userEvent.setup()
    await renderUser(<Harness />)
    await u.click(screen.getByRole('button', { name: 'open settings' }))
    await waitFor(() => expect(error).toHaveBeenCalled())
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(mocks.saveRuntime).not.toHaveBeenCalled()
    expect(mocks.saveThresholds).not.toHaveBeenCalled()
  })
})
