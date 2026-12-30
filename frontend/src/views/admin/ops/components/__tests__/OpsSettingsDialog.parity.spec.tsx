import { useState } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import OpsSettingsDialog from '../OpsSettingsDialog'

const mocks = vi.hoisted(() => ({
  runtime: vi.fn(), email: vi.fn(), advanced: vi.fn(), thresholds: vi.fn(),
  saveRuntime: vi.fn(), saveEmail: vi.fn(), saveAdvanced: vi.fn(), saveThresholds: vi.fn(),
}))
const notices = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn() }))
vi.mock('@/api/admin/ops', () => {
  const opsAPI = {
    getAlertRuntimeSettings: mocks.runtime,
    getEmailNotificationConfig: mocks.email,
    getAdvancedSettings: mocks.advanced,
    getMetricThresholds: mocks.thresholds,
    updateAlertRuntimeSettings: mocks.saveRuntime,
    updateEmailNotificationConfig: mocks.saveEmail,
    updateAdvancedSettings: mocks.saveAdvanced,
    updateMetricThresholds: mocks.saveThresholds,
  }
  return { default: opsAPI, opsAPI }
})
vi.mock('@/stores/app', () => {
  const state = { showError: notices.showError, showSuccess: notices.showSuccess }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))

function settingsFixture(overrides: Record<string, unknown> = {}) {
  return {
    runtime: { evaluation_interval_seconds: 30 },
    email: {
      alert: { enabled: true, recipients: ['alert@example.com'], min_severity: 'warning' },
      report: {
        enabled: true,
        recipients: ['report@example.com'],
        daily_summary_enabled: true,
        daily_summary_schedule: '0 9 * * *',
        weekly_summary_enabled: true,
        weekly_summary_schedule: '0 9 * * 1',
      },
    },
    advanced: {
      openai_account_quota_auto_pause: { default_threshold_5h: 0.255, default_threshold_7d: 0 },
      data_retention: {
        cleanup_enabled: true,
        cleanup_schedule: '0 2 * * *',
        error_log_retention_days: 7,
        minute_metrics_retention_days: 7,
        hourly_metrics_retention_days: 7,
      },
      aggregation: { aggregation_enabled: true },
      ignore_count_tokens_errors: false,
      ignore_context_canceled: false,
      ignore_no_available_accounts: false,
      ignore_insufficient_balance_errors: false,
      auto_refresh_enabled: true,
      auto_refresh_interval_seconds: 30,
      display_alert_events: true,
      display_openai_token_stats: false,
    },
    thresholds: { sla_percent_min: 99, ttft_p99_ms_max: 400, request_error_rate_percent_max: 4, upstream_error_rate_percent_max: 3 },
    ...overrides,
  }
}

function applyFixture(fixture: Record<string, any> = settingsFixture()) {
  mocks.runtime.mockResolvedValue(structuredClone(fixture.runtime))
  mocks.email.mockResolvedValue(structuredClone(fixture.email))
  mocks.advanced.mockResolvedValue(structuredClone(fixture.advanced))
  mocks.thresholds.mockResolvedValue(structuredClone(fixture.thresholds))
  mocks.saveRuntime.mockResolvedValue({})
  mocks.saveEmail.mockResolvedValue({})
  mocks.saveAdvanced.mockResolvedValue({})
  mocks.saveThresholds.mockResolvedValue({})
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(res => { resolve = res })
  return { promise, resolve }
}

function Harness({ onClose = vi.fn(), onSaved = vi.fn() }: { onClose?: () => void; onSaved?: () => void }) {
  const [show, setShow] = useState(false)
  return <>
    <button onClick={() => setShow(true)}>open settings</button>
    <OpsSettingsDialog show={show} onSaved={onSaved} onClose={onClose} />
  </>
}

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }

async function openDialog(onClose = vi.fn()) {
  const view = render(<Harness onClose={onClose} />)
  await click(screen.getByText('open settings'))
  await screen.findByText('admin.ops.settings.dataCollection')
  return view
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  applyFixture()
})

  it('OpsSettingsDialog rendered settings and validation > uses partial threshold defaults when a backend payload omits individual thresholds', async () => {
    applyFixture(settingsFixture({ thresholds: { sla_percent_min: 0, ttft_p99_ms_max: undefined } }))
    await openDialog()
    const spinbuttons = screen.getAllByRole('spinbutton').slice(1, 5) as HTMLInputElement[]
    expect(spinbuttons.map(input => input.value)).toEqual(['0', '500', '5', '5'])
    await click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(mocks.saveThresholds).toHaveBeenCalledWith({
      sla_percent_min: 0,
      ttft_p99_ms_max: 500,
      request_error_rate_percent_max: 5,
      upstream_error_rate_percent_max: 5,
    }))
  })

  it('OpsSettingsDialog rendered settings and validation > computes quota percentages from stored fractions and writes percentage edits back', async () => {
    const view = await openDialog()
    const input5h = screen.getByTestId('ops-quota-auto-pause-5h') as HTMLInputElement
    const input7d = screen.getByTestId('ops-quota-auto-pause-7d') as HTMLInputElement
    expect(input5h.value).toBe('25.5')
    expect(input7d.value).toBe('')

    const save = () => screen.getByRole('button', { name: 'common.save' })
    const saveReady = () => waitFor(() => expect(save()).toBeEnabled())

    await change(input5h, '12.34')
    expect(input5h.value).toBe('12.3')
    mocks.saveAdvanced.mockClear()
    await click(save())
    await waitFor(() => expect(mocks.saveAdvanced).toHaveBeenCalledWith(expect.objectContaining({
      openai_account_quota_auto_pause: { default_threshold_5h: 0.1234, default_threshold_7d: 0 },
    })))
    await saveReady()

    await change(input5h, '0')
    expect(input5h.value).toBe('')
    await change(input7d, '99')
    expect(input7d.value).toBe('99')
    mocks.saveAdvanced.mockClear()
    await click(save())
    await waitFor(() => expect(mocks.saveAdvanced).toHaveBeenCalledWith(expect.objectContaining({
      openai_account_quota_auto_pause: { default_threshold_5h: 0, default_threshold_7d: 0.99 },
    })))
    await saveReady()

    await change(input7d, '0')
    expect(input7d.value).toBe('')
    await change(input5h, '45')
    expect(input5h.value).toBe('45')
    mocks.saveAdvanced.mockClear()
    await click(save())
    await waitFor(() => expect(mocks.saveAdvanced).toHaveBeenCalledWith(expect.objectContaining({
      openai_account_quota_auto_pause: { default_threshold_5h: 0.45, default_threshold_7d: 0 },
    })))
    await saveReady()

    view.unmount()
    const advancedCalls = mocks.advanced.mock.calls.length
    render(<OpsSettingsDialog show={false} />)
    expect(screen.queryByTestId('ops-quota-auto-pause-5h')).not.toBeInTheDocument()
    expect(screen.queryByTestId('ops-quota-auto-pause-7d')).not.toBeInTheDocument()
    expect(mocks.advanced).toHaveBeenCalledTimes(advancedCalls)
  })

  it('OpsSettingsDialog rendered settings and validation > hides and restores conditional alert, report and schedule controls', async () => {
    const onClose = vi.fn()
    await openDialog(onClose)
    const emailInputs = () => document.querySelectorAll('input[type="email"]')
    expect(emailInputs()).toHaveLength(2)
    expect(screen.getByPlaceholderText('0 9 * * *')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('0 9 * * 1')).toBeInTheDocument()

    let switches = screen.getAllByRole('switch')
    expect(switches.length).toBeGreaterThan(4)
    await click(switches[0]!)
    expect(emailInputs()).toHaveLength(1)
    await click(switches[0]!)
    expect(emailInputs()).toHaveLength(2)

    await click(switches[1]!)
    expect(emailInputs()).toHaveLength(1)
    expect(screen.queryByPlaceholderText('0 9 * * *')).not.toBeInTheDocument()
    await click(switches[1]!)
    expect(emailInputs()).toHaveLength(2)

    switches = screen.getAllByRole('switch')
    await click(switches[2]!)
    await click(switches[3]!)
    await click(switches[4]!)
    await click(switches[10]!)
    expect(screen.queryByPlaceholderText('0 9 * * *')).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('0 9 * * 1')).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('0 2 * * *')).not.toBeInTheDocument()
    expect(screen.getAllByRole('combobox')).toHaveLength(1)

    await click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('OpsSettingsDialog rendered settings and validation > shows the loading placeholder until settings settle', async () => {
    const pending = deferred<Record<string, unknown>>()
    mocks.thresholds.mockReturnValueOnce(pending.promise)
    render(<Harness />)
    await click(screen.getByText('open settings'))
    expect(await screen.findByText('common.loading')).toBeInTheDocument()
    await act(async () => { pending.resolve({ sla_percent_min: 99 }) })
    await waitFor(() => expect(screen.queryByText('common.loading')).not.toBeInTheDocument())
    expect(screen.getByText('admin.ops.settings.metricThresholds')).toBeInTheDocument()
  })
