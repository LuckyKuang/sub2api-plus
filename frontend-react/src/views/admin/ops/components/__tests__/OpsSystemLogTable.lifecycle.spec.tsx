import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import OpsSystemLogTable from '../OpsSystemLogTable'
import { deferred, renderUser } from '@/features/user/__tests__/helpers'
import { useAppStore } from '@/stores/app'

const mocks = vi.hoisted(() => ({
  logs: vi.fn(), health: vi.fn(), config: vi.fn(), save: vi.fn(), reset: vi.fn(), cleanup: vi.fn(),
}))
vi.mock('@/api/admin/ops', () => {
  const opsAPI = {
    listSystemLogs: mocks.logs, getSystemLogSinkHealth: mocks.health,
    getRuntimeLogConfig: mocks.config, updateRuntimeLogConfig: mocks.save,
    resetRuntimeLogConfig: mocks.reset, cleanupSystemLogs: mocks.cleanup,
  }
  return { default: opsAPI, opsAPI }
})

const runtime = { level: 'info', persist_access_logs: false, enable_sampling: false, sampling_initial: 100, sampling_thereafter: 100, caller: true, stacktrace_level: 'error', retention_days: 30 }
const health = { queue_depth: 2, queue_capacity: 100, dropped_count: 0, write_failed_count: 0, written_count: 50, avg_write_delay_ms: 1 }
const row = {
  id: 'log-1', created_at: '2026-07-16T10:00:00Z', host: 'api-1', level: 'error', message: ' upstream failed ',
  request_id: 'req-1', client_request_id: 'client-1', user_id: 7, api_key_id: 3, account_id: 4, platform: 'openai', model: 'gpt-5',
  extra: { status_code: 502, latency_ms: 80, method: 'POST', path: '/v1/responses', client_ip: '203.0.113.1', protocol: 'http', errors: 'upstream', err: 'timeout', ignored: { secret: 'not rendered' } },
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.spyOn(window, 'confirm').mockReturnValue(false)
  mocks.logs.mockResolvedValue({ items: [row], total: 45 })
  mocks.health.mockResolvedValue(health)
  mocks.config.mockResolvedValue(runtime)
  mocks.save.mockResolvedValue({ ...runtime, level: 'warn', retention_days: 7 })
  mocks.reset.mockResolvedValue(runtime)
  mocks.cleanup.mockResolvedValue({ deleted: 3 })
})

describe('OpsSystemLogTable query and cleanup boundaries', () => {
  it('trims filters, omits invalid numeric IDs and renders structured details without arbitrary object values', async () => {
    const u = userEvent.setup()
    await renderUser(<OpsSystemLogTable platformFilter="gemini" />)
    expect(await screen.findByText(/upstream failed/)).toHaveTextContent('status=502 latency_ms=80 method=POST path=/v1/responses ip=203.0.113.1 proto=http')
    expect(screen.getByText(/upstream failed/)).toHaveTextContent('req=req-1 client_req=client-1 user=7 key=3 acc=4 platform=openai model=gpt-5 errors=upstream error=timeout')
    expect(screen.queryByText(/not rendered/)).not.toBeInTheDocument()
    expect(mocks.logs).toHaveBeenCalledWith(expect.objectContaining({ platform: 'gemini', page: 1, page_size: 20 }))
    await u.click(screen.getByTestId('ops-system-logs-advanced-toggle'))
    fireEvent.change(screen.getByRole('textbox', { name: 'Host' }), { target: { value: ' api-2 ' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'user_id' }), { target: { value: '-4' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'KEY ID' }), { target: { value: 'abc' } })
    await u.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => expect(mocks.logs).toHaveBeenLastCalledWith(expect.objectContaining({ host: 'api-2' })))
    const query = mocks.logs.mock.calls.at(-1)![0]
    expect(query).not.toHaveProperty('user_id')
    expect(query).not.toHaveProperty('api_key_id')
  })

  it('requires confirmation and reports forbidden cleanup without refreshing or claiming deletion', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    vi.mocked(window.confirm).mockReturnValueOnce(false).mockReturnValueOnce(true)
    mocks.cleanup.mockRejectedValueOnce({ response: { data: { code: 'OPS_SYSTEM_LOG_CLEANUP_FILTER_REQUIRED' } } })
    const u = userEvent.setup()
    await renderUser(<OpsSystemLogTable />)
    await screen.findByText(/upstream failed/)
    await u.click(screen.getByRole('button', { name: 'Clean current filters' }))
    expect(mocks.cleanup).not.toHaveBeenCalled()
    await u.click(screen.getByRole('button', { name: 'Clean current filters' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringContaining('filter')))
    expect(mocks.logs).toHaveBeenCalledTimes(1)
    expect(mocks.health).toHaveBeenCalledTimes(1)
  })

  it('refreshes logs and health only after a confirmed successful cleanup', async () => {
    const success = vi.spyOn(useAppStore.getState(), 'showSuccess')
    vi.mocked(window.confirm).mockReturnValue(true)
    const u = userEvent.setup()
    await renderUser(<OpsSystemLogTable />)
    await screen.findByText(/upstream failed/)
    await u.click(screen.getByRole('button', { name: 'Clean current filters' }))
    await waitFor(() => expect(success).toHaveBeenCalledWith(expect.stringContaining('3')))
    expect(mocks.logs).toHaveBeenCalledTimes(2)
    expect(mocks.health).toHaveBeenCalledTimes(2)
    expect(mocks.logs.mock.calls[1][0]).toMatchObject({ page: 1 })
  })

  it('retains rows when list refresh fails and surfaces sink errors without pretending the log list is empty', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const u = userEvent.setup()
    await renderUser(<OpsSystemLogTable />)
    await screen.findByText(/upstream failed/)
    mocks.logs.mockRejectedValueOnce(new Error('logs offline'))
    await u.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => expect(error).toHaveBeenCalled())
    expect(screen.getByText(/upstream failed/)).toBeInTheDocument()
  })
})

describe('OpsSystemLogTable runtime configuration writes', () => {
  it('saves one pending request, adopts normalized server values and blocks reset while saving', async () => {
    const success = vi.spyOn(useAppStore.getState(), 'showSuccess')
    const pending = deferred<typeof runtime>()
    mocks.save.mockReturnValue(pending.promise)
    const u = userEvent.setup()
    await renderUser(<OpsSystemLogTable />)
    await screen.findByText(/upstream failed/)
    await u.click(screen.getByTestId('ops-system-logs-runtime-config-btn'))
    const dialog = screen.getByRole('dialog')
    await within(dialog).findByDisplayValue('30')
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: /Retention days/ }), { target: { value: '9' } })
    const save = within(dialog).getByRole('button', { name: 'Save and apply' })
    await u.dblClick(save)
    expect(mocks.save).toHaveBeenCalledTimes(1)
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ retention_days: 9 }))
    expect(within(dialog).getByRole('button', { name: 'Reset defaults' })).toBeDisabled()
    await act(async () => pending.resolve({ ...runtime, level: 'warn', retention_days: 7 }))
    await waitFor(() => expect(within(dialog).getByDisplayValue('7')).toBeInTheDocument())
    expect(success).toHaveBeenCalledWith('Runtime log configuration is active')
  })

  it('does not reset defaults without confirmation and reports a reset failure without changing the draft', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    vi.mocked(window.confirm).mockReturnValueOnce(false).mockReturnValueOnce(true)
    mocks.reset.mockRejectedValueOnce(new Error('reset forbidden'))
    const u = userEvent.setup()
    await renderUser(<OpsSystemLogTable />)
    await screen.findByText(/upstream failed/)
    await u.click(screen.getByTestId('ops-system-logs-runtime-config-btn'))
    const dialog = screen.getByRole('dialog')
    await within(dialog).findByDisplayValue('30')
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: /Retention days/ }), { target: { value: '9' } })
    await u.click(within(dialog).getByRole('button', { name: 'Reset defaults' }))
    expect(mocks.reset).not.toHaveBeenCalled()
    await u.click(within(dialog).getByRole('button', { name: 'Reset defaults' }))
    await waitFor(() => expect(error).toHaveBeenCalled())
    expect(within(dialog).getByDisplayValue('9')).toBeInTheDocument()
    expect(mocks.health).toHaveBeenCalledTimes(1)
  })
})
