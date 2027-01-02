import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import OpsSystemLogTable from '../OpsSystemLogTable'

const api = vi.hoisted(() => ({
  listSystemLogs: vi.fn(),
  cleanupSystemLogs: vi.fn(),
  getSystemLogSinkHealth: vi.fn(),
  getRuntimeLogConfig: vi.fn(),
  updateRuntimeLogConfig: vi.fn(),
  resetRuntimeLogConfig: vi.fn(),
}))
const notices = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn() }))
vi.mock('@/api/admin/ops', () => {
  const opsAPI = {
    listSystemLogs: api.listSystemLogs,
    cleanupSystemLogs: api.cleanupSystemLogs,
    getSystemLogSinkHealth: api.getSystemLogSinkHealth,
    getRuntimeLogConfig: api.getRuntimeLogConfig,
    updateRuntimeLogConfig: api.updateRuntimeLogConfig,
    resetRuntimeLogConfig: api.resetRuntimeLogConfig,
  }
  return { default: opsAPI, opsAPI }
})
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => true }))
vi.mock('@/stores/app', () => {
  const state = { showError: notices.showError, showSuccess: notices.showSuccess }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('@/components/common/DateTimePicker', () => ({
  DateTimePicker: (props: { value?: string; onChange?: (value: string) => void; 'aria-label'?: string }) => (
    <input aria-label={props['aria-label']} value={props.value ?? ''} onChange={event => props.onChange?.(event.target.value)} />
  ),
}))
vi.mock('@/components/common/Pagination', () => ({
  Pagination: (props: { onPageChange?: (page: number) => void; onPageSizeChange?: (size: number) => void }) => (
    <div data-testid="pagination-stub">
      <button type="button" onClick={() => props.onPageChange?.(3)}>pagination-page-3</button>
      <button type="button" onClick={() => props.onPageSizeChange?.(50)}>pagination-size-50</button>
    </div>
  ),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))

const runtimeConfig = {
  level: 'info',
  persist_access_logs: false,
  enable_sampling: false,
  sampling_initial: 100,
  sampling_thereafter: 100,
  caller: true,
  stacktrace_level: 'error',
  retention_days: 30,
}
const sinkHealth = {
  queue_depth: 0,
  queue_capacity: 5000,
  dropped_count: 0,
  write_failed_count: 0,
  written_count: 1,
  avg_write_delay_ms: 0,
}

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const choose = async (trigger: Element, name: string | RegExp) => {
  await click(trigger)
  await click(await screen.findByRole('option', { name }))
}
const change = async (name: string, value: string) => {
  await act(async () => { fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } }) })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  api.listSystemLogs.mockResolvedValue({
    items: [{ id: 1, created_at: '2026-07-14T00:10:01Z', host: 'api-node-1', level: 'warn', component: 'app', message: 'request failed' }],
    total: 1,
    page: 1,
    page_size: 20,
  })
  api.cleanupSystemLogs.mockResolvedValue({ deleted: 1 })
  api.getSystemLogSinkHealth.mockResolvedValue(sinkHealth)
  api.getRuntimeLogConfig.mockResolvedValue(runtimeConfig)
  api.updateRuntimeLogConfig.mockResolvedValue(runtimeConfig)
  api.resetRuntimeLogConfig.mockResolvedValue(runtimeConfig)
})

  it('OpsSystemLogTable host support > builds every advanced filter, pages through logs, and resets filters to the platform default', async () => {
    const view = render(<OpsSystemLogTable platformFilter="anthropic" />)
    await waitFor(() => expect(api.listSystemLogs).toHaveBeenCalledWith(expect.objectContaining({ platform: 'anthropic' })))

    await click(screen.getByTestId('ops-system-logs-advanced-toggle'))
    await choose(screen.getAllByRole('combobox')[0]!, '30d')
    await choose(screen.getAllByRole('combobox')[1]!, 'warn')
    await change('admin.ops.systemLogs.startTime', '2026-07-14T00:00:00Z')
    await change('admin.ops.systemLogs.endTime', '2026-07-15T00:00:00Z')
    await change('admin.ops.systemLogs.host', ' api-node ')
    await change('admin.ops.systemLogs.component', ' gateway ')
    await change('request_id', ' req ')
    await change('client_request_id', ' creq ')
    await change('user_id', ' 42 ')
    await change('admin.ops.systemLogs.keyId', '7')
    await change('account_id', '8')
    await change('admin.ops.systemLogs.platform', ' openai ')
    await change('admin.ops.systemLogs.model', ' gpt-5 ')
    await change('admin.ops.systemLogs.keyword', ' timeout ')

    expect(screen.getByTestId('ops-system-logs-advanced-count')).toHaveTextContent('10')
    await click(screen.getByRole('button', { name: 'admin.ops.systemLogs.search' }))
    await waitFor(() => expect(api.listSystemLogs).toHaveBeenLastCalledWith({
      page: 1,
      page_size: 20,
      time_range: '30d',
      start_time: '2026-07-14T00:00:00.000Z',
      end_time: '2026-07-15T00:00:00.000Z',
      host: 'api-node',
      level: 'warn',
      component: 'gateway',
      request_id: 'req',
      client_request_id: 'creq',
      user_id: 42,
      api_key_id: 7,
      account_id: 8,
      platform: 'openai',
      model: 'gpt-5',
      q: 'timeout',
    }))

    await change('user_id', 'abc')
    await change('admin.ops.systemLogs.keyId', '0')
    await change('account_id', '-2')
    await change('admin.ops.systemLogs.startTime', 'bad-date')
    const countBefore = api.listSystemLogs.mock.calls.length
    await click(screen.getByRole('button', { name: 'admin.ops.systemLogs.search' }))
    await waitFor(() => expect(api.listSystemLogs.mock.calls.length).toBe(countBefore + 1))
    const invalidQuery = api.listSystemLogs.mock.calls.at(-1)![0]
    expect(invalidQuery.user_id).toBeUndefined()
    expect(invalidQuery.api_key_id).toBeUndefined()
    expect(invalidQuery.account_id).toBeUndefined()
    expect(invalidQuery.start_time).toBeUndefined()

    await click(screen.getByRole('button', { name: 'pagination-page-3' }))
    await waitFor(() => expect(api.listSystemLogs).toHaveBeenLastCalledWith(expect.objectContaining({ page: 3 })))
    await click(screen.getByRole('button', { name: 'pagination-size-50' }))
    await waitFor(() => expect(api.listSystemLogs).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, page_size: 50 })))

    api.listSystemLogs.mockClear()
    await click(screen.getByRole('button', { name: 'common.reset' }))
    await waitFor(() => expect(api.listSystemLogs).toHaveBeenLastCalledWith(expect.objectContaining({
      page: 1,
      page_size: 50,
      time_range: '1h',
      platform: 'anthropic',
    })))
    expect(screen.getByRole('textbox', { name: 'admin.ops.systemLogs.keyword' })).toHaveValue('')
    expect(screen.getByRole('textbox', { name: 'admin.ops.systemLogs.host' })).toHaveValue('')
    view.unmount()
  })

  it('OpsSystemLogTable host support > reacts to platform filter and refresh token changes', async () => {
    api.getSystemLogSinkHealth.mockResolvedValueOnce({ ...sinkHealth, last_error: 'boom', written_count: 3 })
    const view = render(<OpsSystemLogTable platformFilter="" />)
    const errorLine = await screen.findByText(/admin\.ops\.systemLogs\.latestWriteError/)
    expect(errorLine).toHaveTextContent('boom')
    await waitFor(() => expect(api.listSystemLogs).toHaveBeenCalled())

    view.rerender(<OpsSystemLogTable platformFilter="openai" />)
    await waitFor(() => expect(api.listSystemLogs).toHaveBeenLastCalledWith(expect.objectContaining({ platform: 'openai' })))
    await waitFor(() => expect(api.getSystemLogSinkHealth).toHaveBeenCalledTimes(1))

    api.listSystemLogs.mockClear()
    api.getSystemLogSinkHealth.mockClear()
    view.rerender(<OpsSystemLogTable platformFilter="openai" refreshToken={2} />)
    await waitFor(() => {
      expect(api.listSystemLogs).toHaveBeenCalledTimes(1)
      expect(api.getSystemLogSinkHealth).toHaveBeenCalledTimes(1)
    })
  })
