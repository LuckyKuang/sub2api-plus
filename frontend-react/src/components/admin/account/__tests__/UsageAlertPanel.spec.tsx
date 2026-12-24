import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import UsageAlertPanel from '../UsageAlertPanel'

const api = vi.hoisted(() => ({
  getUsageAlert: vi.fn(),
  updateUsageAlert: vi.fn(),
  testUsageAlert: vi.fn(),
}))

vi.mock('@/api/admin/accounts', () => ({
  getUsageAlert: api.getUsageAlert,
  updateUsageAlert: api.updateUsageAlert,
  testUsageAlert: api.testUsageAlert,
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('i18next', () => ({
  default: {
    t: (key: string) => key,
    resolvedLanguage: 'en',
    language: 'en',
    exists: () => true,
    getResource: () => undefined,
  },
}))
vi.mock('@/components/common/DateTimePicker', () => ({
  DateTimePicker: (props: { value?: string; 'aria-label'?: string; onChange?: (value: string) => void }) => (
    <input aria-label={props['aria-label']} value={props.value ?? ''} onChange={(event) => props.onChange?.(event.target.value)} />
  ),
}))

const savedRule = {
  id: 'rule-1',
  enabled: true,
  channel: 'feishu' as const,
  webhook_url: 'https://hooks.example/feishu',
  cron_expression: '0 * * * *',
  force_probe: true,
  threshold_enabled: true,
  threshold_percent: 70,
  threshold_watch_cron: '*/5 * * * *',
  cooldown_seconds: 600,
  quiet_hours: ['18:00-08:00', '09:30:00-10:00:00', 'broken', '-08:00'],
  next_run_at: '2026-12-17T10:00:00Z',
  last_run_at: '2026-12-17T09:00:00Z',
  threshold_next_run_at: '2026-12-17T10:05:00Z',
  last_threshold_alert_at: '2026-12-17T09:30:00Z',
  last_error: 'x'.repeat(150),
}

function config(overrides: Record<string, unknown> = {}) {
  return { rules: [savedRule], ...overrides }
}

function renderPanel(props: Record<string, unknown> = {}) {
  return render(<UsageAlertPanel show accountId={7} onClose={vi.fn()} {...props} />)
}

beforeEach(() => {
  vi.clearAllMocks()
  api.getUsageAlert.mockResolvedValue(config())
  api.updateUsageAlert.mockResolvedValue(config())
  api.testUsageAlert.mockResolvedValue(config())
})

describe('UsageAlertPanel configuration and rule editing', () => {
  // Success: existing configuration maps server defaults, quiet-hour clocks and status/error history.
  it('loads saved rules, normalizes quiet hours and shows all schedule and error details', async () => {
    renderPanel()
    expect(await screen.findByText('admin.usageAlert.ruleLabel')).toBeInTheDocument()
    expect(api.getUsageAlert).toHaveBeenCalledWith(7)
    expect(screen.getByText(/xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx…/)).toBeInTheDocument()
    expect(screen.getByText(/admin\.usageAlert\.nextRun/)).toBeInTheDocument()
    const webhook = screen.getByPlaceholderText('admin.usageAlert.webhookPlaceholderFeishu')
    expect(webhook).toHaveValue('https://hooks.example/feishu')
    expect(screen.getByDisplayValue('70')).toBeInTheDocument()
  })

  // Boundary + failure: missing rule fields fall back to defaults and failed loads use reason/message/fallback.
  it('applies defaults for minimal rules and surfaces each load error shape', async () => {
    api.getUsageAlert.mockResolvedValueOnce({ rules: [{ id: '', enabled: false, channel: '', webhook_url: '', cron_expression: '', force_probe: false, threshold_enabled: false, threshold_percent: 0, threshold_watch_cron: '', cooldown_seconds: 0, quiet_hours: null, next_run_at: '', last_run_at: '', threshold_next_run_at: '', last_threshold_alert_at: '', last_error: '' }] } as never)
    const view = renderPanel()
    expect(await screen.findByPlaceholderText('admin.usageAlert.webhookPlaceholderWecom')).toBeInTheDocument()
    expect(screen.queryByText('admin.usageAlert.thresholdPercent')).not.toBeInTheDocument()
    view.unmount()

    api.getUsageAlert.mockRejectedValueOnce({ reason: 'permission denied' })
    const second = renderPanel()
    expect(await screen.findByText('permission denied')).toBeInTheDocument()
    second.unmount()

    api.getUsageAlert.mockRejectedValueOnce({ message: 'server failed' })
    const third = renderPanel()
    expect(await screen.findByText('server failed')).toBeInTheDocument()
    third.unmount()

    api.getUsageAlert.mockRejectedValueOnce({})
    renderPanel()
    expect(await screen.findByText('common.error')).toBeInTheDocument()
  })

  // Boundary: no account or hidden panel performs no read; the loading state replaces rule editing.
  it('skips loading without an account, shows loading while pending and emits close', async () => {
    let resolveLoad: (value: unknown) => void = () => undefined
    api.getUsageAlert.mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))
    const onClose = vi.fn()
    const view = renderPanel({ onClose })
    expect(await screen.findByText('common.loading')).toBeInTheDocument()
    resolveLoad(config())
    await waitFor(() => expect(screen.queryByText('common.loading')).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    view.unmount()

    api.getUsageAlert.mockClear()
    renderPanel({ accountId: null })
    renderPanel({ show: false })
    expect(api.getUsageAlert).not.toHaveBeenCalled()
  })

  // Success: adding and removing rules updates the editable list; empty state is shown before the first rule.
  it('adds and removes rules and reaches the twenty-rule boundary', async () => {
    api.getUsageAlert.mockResolvedValueOnce({ rules: [] })
    const view = renderPanel()
    expect(await screen.findByText('admin.usageAlert.emptyRules')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'admin.usageAlert.addRule' }))
    expect(screen.queryByText('admin.usageAlert.emptyRules')).not.toBeInTheDocument()
    expect(screen.getByText('admin.usageAlert.ruleLabel')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'common.delete' }))
    expect(screen.getByText('admin.usageAlert.emptyRules')).toBeInTheDocument()
    view.unmount()

    api.getUsageAlert.mockResolvedValueOnce({ rules: Array.from({ length: 20 }, (_, index) => ({ ...savedRule, id: `r${index}`, quiet_hours: [], last_error: '' })) } as never)
    renderPanel()
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'common.delete' }).length).toBeGreaterThanOrEqual(20))
    expect(screen.getByRole('button', { name: 'admin.usageAlert.addRule' })).toBeDisabled()
  })

  // Boundary: channel choices change placeholder/hint, and empty webhook disables test sending.
  it('switches channel-specific hints and gates test sending on the webhook', async () => {
    api.getUsageAlert.mockResolvedValueOnce({ rules: [{ ...savedRule, webhook_url: '', quiet_hours: [] }] } as never)
    const u = userEvent.setup()
    renderPanel()
    await screen.findByText('admin.usageAlert.webhookHintFeishu')
    expect(screen.getByRole('button', { name: 'admin.usageAlert.testSend' })).toBeDisabled()
    await u.click(screen.getAllByRole('combobox')[0]!)
    await u.click(await screen.findByRole('option', { name: 'admin.usageAlert.channelCustom' }))
    expect(screen.getByPlaceholderText('admin.usageAlert.webhookPlaceholderCustom')).toBeInTheDocument()
    expect(screen.getByText('admin.usageAlert.webhookHintCustom')).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('admin.usageAlert.webhookPlaceholderCustom'), { target: { value: ' https://hooks.example/custom ' } })
    expect(screen.getByRole('button', { name: 'admin.usageAlert.testSend' })).toBeEnabled()
    await u.click(screen.getAllByRole('combobox')[0]!)
    await u.click(await screen.findByRole('option', { name: 'admin.usageAlert.channelFeishu' }))
    await u.click(screen.getAllByRole('combobox')[0]!)
    await u.click(await screen.findByRole('option', { name: 'admin.usageAlert.channelWecom' }))
    expect(screen.getByPlaceholderText('admin.usageAlert.webhookPlaceholderWecom')).toBeInTheDocument()
  })

  // Success: edits through toggles and inputs serialize into the PUT payload; threshold fields zero when disabled.
  it('saves normalized payload including threshold, quiet hours, force probe and cron fallback', async () => {
    api.getUsageAlert.mockResolvedValueOnce({ rules: [{ ...savedRule, threshold_enabled: true, quiet_hours: ['18:00-08:00'] }] } as never)
    api.updateUsageAlert.mockResolvedValueOnce({ rules: [{ ...savedRule, last_error: '' }] } as never)
    renderPanel()
    await screen.findByText('admin.usageAlert.ruleLabel')
    fireEvent.change(screen.getByPlaceholderText('admin.usageAlert.cronPlaceholder'), { target: { value: '  ' } })
    fireEvent.change(screen.getByDisplayValue('70'), { target: { value: 'abc' } })
    fireEvent.change(screen.getByDisplayValue('600'), { target: { value: '' } })
    fireEvent.change(screen.getByDisplayValue('*/5 * * * *'), { target: { value: '  ' } })
    fireEvent.click(screen.getAllByRole('switch')[2]!)
    fireEvent.change(screen.getByLabelText('admin.usageAlert.quietHoursStart'), { target: { value: 'bad' } })
    fireEvent.change(screen.getByLabelText('admin.usageAlert.quietHoursEnd'), { target: { value: '25:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'admin.usageAlert.quietHoursAdd' }))
    fireEvent.change(screen.getAllByLabelText('admin.usageAlert.quietHoursStart')[1]!, { target: { value: '15:00' } })
    fireEvent.change(screen.getAllByLabelText('admin.usageAlert.quietHoursEnd')[1]!, { target: { value: '16:00' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'common.delete' })[2]!)
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.updateUsageAlert).toHaveBeenCalledTimes(1))
    const payload = api.updateUsageAlert.mock.calls[0]![1]
    expect(payload.rules[0]).toMatchObject({
      id: 'rule-1',
      enabled: true,
      channel: 'feishu',
      webhook_url: 'https://hooks.example/feishu',
      cron_expression: '0 * * * *',
      force_probe: false,
      threshold_enabled: true,
      threshold_percent: 0,
      threshold_watch_cron: '',
      cooldown_seconds: 0,
      quiet_hours: [],
    })
    expect(api.updateUsageAlert).toHaveBeenCalledWith(7, expect.any(Object))
    expect(await screen.findByText('admin.usageAlert.saveSuccess')).toBeInTheDocument()

    fireEvent.click(screen.getAllByRole('switch')[1]!)
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.updateUsageAlert).toHaveBeenCalledTimes(2))
    expect(api.updateUsageAlert.mock.calls[1]![1].rules[0]).toMatchObject({
      threshold_enabled: false,
      threshold_percent: 0,
      threshold_watch_cron: '',
      cooldown_seconds: 0,
    })
  })

  // Boundary: payload trims empty cron, keeps enabled defaults and excludes blank quiet-hour endpoints.
  it('normalizes empty and partial quiet-hour endpoints before saving', async () => {
    api.getUsageAlert.mockResolvedValueOnce({ rules: [{ ...savedRule, id: '', cron_expression: '', quiet_hours: [], webhook_url: ' https://hooks.example/feishu ' }] } as never)
    renderPanel()
    await screen.findByText('admin.usageAlert.ruleLabel')
    fireEvent.click(screen.getByRole('button', { name: 'admin.usageAlert.quietHoursAdd' }))
    fireEvent.change(screen.getByLabelText('admin.usageAlert.quietHoursStart'), { target: { value: '09:00' } })
    fireEvent.change(screen.getByLabelText('admin.usageAlert.quietHoursEnd'), { target: { value: '10:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'admin.usageAlert.quietHoursAdd' }))
    fireEvent.change(screen.getAllByLabelText('admin.usageAlert.quietHoursStart')[1]!, { target: { value: '' } })
    fireEvent.change(screen.getAllByLabelText('admin.usageAlert.quietHoursEnd')[1]!, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.updateUsageAlert).toHaveBeenCalledTimes(1))
    const rule = api.updateUsageAlert.mock.calls[0]![1].rules[0]
    expect(rule.id).toBeUndefined()
    expect(rule.webhook_url).toBe('https://hooks.example/feishu')
    expect(rule.cron_expression).toBe('0 * * * *')
    expect(rule.quiet_hours).toEqual(['09:00:00-10:00:00'])
  })

  // Failure + boundary: save failures surface errors, and absent account or in-flight saves do not write.
  it('reports save failures and ignores saves without an account or while pending', async () => {
    api.getUsageAlert.mockResolvedValueOnce(config())
    let resolveSave: (value: unknown) => void = () => undefined
    api.updateUsageAlert.mockReturnValueOnce(new Promise((resolve) => { resolveSave = resolve }))
    const view = renderPanel()
    await screen.findByText('admin.usageAlert.ruleLabel')
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    expect(await screen.findByText('common.saving')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'common.saving' }))
    expect(api.updateUsageAlert).toHaveBeenCalledTimes(1)
    resolveSave(config())
    await waitFor(() => expect(screen.queryByText('common.saving')).not.toBeInTheDocument())
    view.unmount()

    api.getUsageAlert.mockResolvedValueOnce(config())
    api.updateUsageAlert.mockRejectedValueOnce({ message: 'quota policy rejected' })
    renderPanel()
    await screen.findByText('admin.usageAlert.ruleLabel')
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    expect(await screen.findByText('quota policy rejected')).toBeInTheDocument()
  })

  // Success: test action posts the saved id, replaces the returned rule while keeping key, and shows testing state.
  it('tests a saved rule, updates its returned state and preserves the local row key', async () => {
    let resolveTest: (value: unknown) => void = () => undefined
    api.testUsageAlert.mockReturnValueOnce(new Promise((resolve) => { resolveTest = resolve }))
    renderPanel()
    await screen.findByText('admin.usageAlert.ruleLabel')
    const testButton = screen.getByRole('button', { name: 'admin.usageAlert.testSend' })
    expect(testButton).toBeEnabled()
    fireEvent.click(testButton)
    expect(await screen.findByRole('button', { name: 'admin.usageAlert.testing' })).toBeDisabled()
    expect(api.testUsageAlert).toHaveBeenCalledWith(7, {
      rule_id: 'rule-1',
      rule: expect.objectContaining({ id: 'rule-1', webhook_url: 'https://hooks.example/feishu' }),
    })
    resolveTest({ rules: [{ ...savedRule, webhook_url: 'https://hooks.example/updated', last_error: '' }] })
    expect(await screen.findByText('admin.usageAlert.testSuccess')).toBeInTheDocument()
    expect(screen.getByDisplayValue('https://hooks.example/updated')).toBeInTheDocument()
  })

  // Boundary: unsaved rules test by empty id, unknown returned ids keep local state and failures surface.
  it('handles unsaved and unknown-id test responses plus failed tests', async () => {
    api.getUsageAlert.mockResolvedValueOnce({ rules: [{ ...savedRule, id: '', quiet_hours: [] }] } as never)
    api.testUsageAlert.mockResolvedValueOnce({ rules: [] } as never)
    const view = renderPanel()
    await screen.findByText('admin.usageAlert.ruleLabel')
    fireEvent.click(screen.getByRole('button', { name: 'admin.usageAlert.testSend' }))
    await waitFor(() => expect(api.testUsageAlert).toHaveBeenCalledTimes(1))
    expect(api.testUsageAlert.mock.calls[0]![1].rule_id).toBe('')
    expect(screen.getByDisplayValue('https://hooks.example/feishu')).toBeInTheDocument()
    view.unmount()

    api.getUsageAlert.mockResolvedValueOnce({ rules: [{ ...savedRule, id: 'known', quiet_hours: [] }] } as never)
    api.testUsageAlert.mockResolvedValueOnce({ rules: [{ ...savedRule, id: 'other' }] } as never)
    const second = renderPanel()
    await screen.findByText('admin.usageAlert.ruleLabel')
    fireEvent.click(screen.getByRole('button', { name: 'admin.usageAlert.testSend' }))
    expect(await screen.findByText('admin.usageAlert.testSuccess')).toBeInTheDocument()
    second.unmount()

    api.getUsageAlert.mockResolvedValueOnce({ rules: [{ ...savedRule, id: 'known', quiet_hours: [] }] } as never)
    api.testUsageAlert.mockRejectedValueOnce({ reason: 'webhook timeout' })
    renderPanel()
    await screen.findByText('admin.usageAlert.ruleLabel')
    fireEvent.click(screen.getByRole('button', { name: 'admin.usageAlert.testSend' }))
    expect(await screen.findByText('webhook timeout')).toBeInTheDocument()
  })

  // Boundary: quiet-hour range additions stop at ten and individual ranges can be removed.
  it('stops adding quiet-hour ranges at ten and removes ranges', async () => {
    api.getUsageAlert.mockResolvedValueOnce({ rules: [{ ...savedRule, quiet_hours: Array.from({ length: 10 }, () => '18:00-08:00') }] } as never)
    renderPanel()
    await screen.findByText('admin.usageAlert.ruleLabel')
    expect(screen.getByRole('button', { name: 'admin.usageAlert.quietHoursAdd' })).toBeDisabled()
    expect(screen.getAllByLabelText('admin.usageAlert.quietHoursStart')).toHaveLength(10)
    fireEvent.click(screen.getAllByRole('button', { name: 'common.delete' })[1]!)
    expect(screen.getAllByLabelText('admin.usageAlert.quietHoursStart')).toHaveLength(9)
    expect(screen.getByRole('button', { name: 'admin.usageAlert.quietHoursAdd' })).toBeEnabled()
  })
})
