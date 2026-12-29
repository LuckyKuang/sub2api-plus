import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import type { Account, OllamaCloudUsageState } from '@/types'
import { OllamaCloudUsageCell } from '../OllamaCloudUsageCell'
import OllamaCloudUsageSettings from '../OllamaCloudUsageSettings'

const api = vi.hoisted(() => ({ getOllamaCloudUsage: vi.fn(), saveOllamaCloudUsageSession: vi.fn(), deleteOllamaCloudUsageSession: vi.fn(), setOllamaCloudUsageAutoRefresh: vi.fn(), refreshOllamaCloudUsage: vi.fn() }))
const notices = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn() }))
const translate = vi.hoisted(() => vi.fn((key: string, options?: { retry_after_seconds?: string }) => key.endsWith('OLLAMA_CLOUD_USAGE_REFRESH_RATE_LIMITED') ? `retry in ${options?.retry_after_seconds} seconds` : key === 'admin.accounts.ollamaCloud.fiveHourShort' ? '5h' : key === 'admin.accounts.ollamaCloud.sevenDayShort' ? '7d' : key))
vi.mock('@/api/admin/accounts', () => ({ default: api }))
vi.mock('@/api/admin', () => ({ adminAPI: { accounts: api } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: object) => unknown) => selector(notices), { getState: () => notices }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: translate }) }))
vi.mock('@/lib/compatRuntime', async original => ({ ...await original<typeof import('@/lib/compatRuntime')>(), useI18n: () => ({ t: translate }) }))

function usage(overrides: Partial<OllamaCloudUsageState> = {}): OllamaCloudUsageState {
  return { account_id: 7, eligible: true, mode: 'ollama_legacy', configured: true, auto_refresh_enabled: false, encryption_key_configured: true,
    snapshot: { status: 'ok', fetched_at: '2026-07-22T12:00:00Z', data: { plan: 'max', five_hour: { used_percent: 5.6 }, seven_day: { used_percent: 14.2 }, balance: '$0', models: [{ model: 'gpt-oss:120b-cloud', window: 'five_hour', requests: 2 }, { model: 'gpt-oss:120b-cloud', window: 'seven_day', requests: 12 }] } }, ...overrides }
}
const account = (state = usage()) => ({ id: 7, name: 'ollama', platform: 'openai', type: 'apikey', ollama_cloud_usage: state }) as Account

beforeEach(() => { Object.values(api).forEach(mock => mock.mockReset()); notices.showError.mockReset(); notices.showSuccess.mockReset() })
describe('Ollama Cloud usage cell', () => {
  it('renders legacy windows without pool and keeps detail fields out of the compact cell', () => {
    render(<OllamaCloudUsageCell account={account()} />)
    expect(screen.getByTestId('ollama-cloud-five-hour')).toHaveTextContent('5h')
    expect(screen.getByTestId('ollama-cloud-seven-day')).toHaveTextContent('7d')
    expect(screen.queryByTestId('ollama-cloud-monthly-pool')).toBeNull()
    expect(screen.queryByTestId('ollama-cloud-snapshot-time')).toBeNull()
    expect(screen.queryByText('max')).toBeNull()
    expect(screen.getByTestId('ollama-cloud-balance')).toHaveTextContent('admin.accounts.ollamaCloud.balance: $0')
  })
  it.each([
    ['$12.00', true, '80%'], ['$9.50 / $20.00', false, null], ['-$1.50', true, '100%'], ['USD 1,234.50', true, '0%'],
  ])('parses credits balance %s conservatively', (balance, hasPool, utilization) => {
    render(<OllamaCloudUsageCell account={account(usage({ mode: 'ollama_credits', monthly_credit_usd: 60, snapshot: { status: 'ok', data: { balance } } }))} />)
    expect(screen.queryByTestId('ollama-cloud-five-hour')).toBeNull()
    if (hasPool) expect(screen.getByTestId('ollama-cloud-monthly-pool')).toHaveTextContent(utilization!)
    else expect(screen.queryByTestId('ollama-cloud-monthly-pool')).toBeNull()
    expect(screen.getByTestId('ollama-cloud-balance')).toHaveTextContent(balance)
  })
  it('refreshes through the account endpoint, emits state and retains old data on failure', async () => {
    const updated = vi.fn()
    const view = render(<OllamaCloudUsageCell account={account()} onUpdated={updated} />)
    const next = usage({ snapshot: { status: 'ok', data: { five_hour: { used_percent: 43 } } } })
    api.refreshOllamaCloudUsage.mockResolvedValueOnce(next)
    fireEvent.click(screen.getByTestId('ollama-cloud-usage-query'))
    await screen.findByText('43%')
    expect(api.refreshOllamaCloudUsage).toHaveBeenCalledExactlyOnceWith(7)
    expect(updated).toHaveBeenCalledExactlyOnceWith(next)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    api.refreshOllamaCloudUsage.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByTestId('ollama-cloud-usage-query'))
    await act(async () => {})
    expect(error).toHaveBeenCalledOnce()
    expect(screen.getByText('43%')).toBeVisible()
    expect(screen.getByTestId('ollama-cloud-usage-query')).toBeEnabled()
    view.unmount()
  })
  it('explains ineligibility, hides unconfigured actions and reacts to a new account snapshot', () => {
    const view = render(<OllamaCloudUsageCell account={account(usage({ configured: false }))} />)
    expect(screen.queryByTestId('ollama-cloud-usage-query')).toBeNull()
    view.rerender(<OllamaCloudUsageCell account={account(usage({ eligible: false, eligible_reason: 'unsupported_base_url', snapshot: undefined }))} />)
    expect(screen.getByTestId('ollama-cloud-usage-ineligible')).toHaveTextContent('unsupported_base_url')
    view.rerender(<OllamaCloudUsageCell account={account(usage({ snapshot: { status: 'ok', data: { five_hour: { used_percent: 43 } } } }))} />)
    expect(screen.getByText('43%')).toBeVisible()
    view.unmount()
    const empty = render(<OllamaCloudUsageCell account={account(null as unknown as OllamaCloudUsageState)} />)
    expect(empty.container.textContent).toBe('-')
  })
})
describe('Ollama Cloud usage settings', () => {
  it('saves and clears the session without an unnecessary initial GET or secret echo', async () => {
    const user = userEvent.setup()
    const updated = vi.fn()
    api.saveOllamaCloudUsageSession.mockResolvedValueOnce(usage({ configured: true }))
    render(<OllamaCloudUsageSettings account={account()} onUpdated={updated} />)
    const input = screen.getByLabelText('admin.accounts.ollamaCloud.sessionLabel')
    await user.type(input, 'wos-session=browser-secret')
    await user.click(screen.getByTestId('ollama-cloud-session-save'))
    await waitFor(() => expect(input).toHaveValue(''))
    expect(api.getOllamaCloudUsage).not.toHaveBeenCalled()
    expect(api.saveOllamaCloudUsageSession).toHaveBeenCalledExactlyOnceWith(7, 'wos-session=browser-secret')
    expect(document.body).not.toHaveTextContent('browser-secret')
    expect(updated).toHaveBeenCalledOnce()
  })
  it('fails closed without encryption, loads absent state and reports load failure', async () => {
    const view = render(<OllamaCloudUsageSettings account={account(usage({ encryption_key_configured: false }))} />)
    expect(screen.getByTestId('ollama-cloud-session-save')).toBeDisabled()
    expect(screen.getByText('admin.accounts.ollamaCloud.encryptionKeyRequired')).toBeVisible()
    view.unmount()
    api.getOllamaCloudUsage.mockRejectedValueOnce(new Error('offline'))
    render(<OllamaCloudUsageSettings account={account(null as unknown as OllamaCloudUsageState)} />)
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith(expect.stringContaining('offline')))
  })
  it('updates auto refresh, refreshes details and maps rate-limit failures', async () => {
    const user = userEvent.setup()
    api.setOllamaCloudUsageAutoRefresh.mockResolvedValueOnce(usage({ auto_refresh_enabled: true }))
    api.refreshOllamaCloudUsage.mockResolvedValueOnce(usage({ snapshot: { status: 'ok', data: { plan: 'pro' } } }))
    render(<OllamaCloudUsageSettings account={account()} />)
    await user.click(screen.getByTestId('ollama-cloud-auto-refresh'))
    await waitFor(() => expect(api.setOllamaCloudUsageAutoRefresh).toHaveBeenCalledExactlyOnceWith(7, true))
    expect(screen.getByTestId('ollama-cloud-usage-details')).toHaveTextContent(/gpt-oss:120b-cloud: 2/)
    await user.click(screen.getByTestId('ollama-cloud-refresh'))
    await screen.findByText('pro')
    expect(api.refreshOllamaCloudUsage).toHaveBeenCalledExactlyOnceWith(7)
    api.refreshOllamaCloudUsage.mockRejectedValueOnce({ status: 429, reason: 'OLLAMA_CLOUD_USAGE_REFRESH_RATE_LIMITED', metadata: { retry_after_seconds: '18' } })
    await user.click(screen.getByTestId('ollama-cloud-refresh'))
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('retry in 18 seconds'))
  })
  it('confirms session deletion and keeps the editor open when deletion fails', async () => {
    const user = userEvent.setup()
    api.deleteOllamaCloudUsageSession.mockRejectedValueOnce(new Error('cannot delete'))
    render(<OllamaCloudUsageSettings account={account()} />)
    await user.click(screen.getByTestId('ollama-cloud-session-delete'))
    expect(api.deleteOllamaCloudUsageSession).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(api.deleteOllamaCloudUsageSession).toHaveBeenCalledExactlyOnceWith(7))
    expect(notices.showError).toHaveBeenCalledWith(expect.stringContaining('cannot delete'))
    expect(screen.getByTestId('ollama-cloud-usage-settings')).toBeVisible()
  })
})
