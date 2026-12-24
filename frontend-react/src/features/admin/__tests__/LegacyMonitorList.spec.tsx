import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import LegacyMonitorList from '../LegacyMonitorList'
import { renderUser } from '@/features/user/__tests__/helpers'
import { useAppStore } from '@/stores/app'

const mocks = vi.hoisted(() => ({ list: vi.fn(), update: vi.fn(), run: vi.fn(), duplicate: vi.fn(), remove: vi.fn() }))
vi.mock('@/api/admin/channelMonitor', () => ({ default: {
  list: mocks.list, update: mocks.update, runNow: mocks.run, duplicate: mocks.duplicate, del: mocks.remove,
} }))
vi.mock('@/utils/featureFlags', async original => ({ ...await original<typeof import('@/utils/featureFlags')>(), isChannelMonitorActiveProbeEnabled: () => true }))
vi.mock('@/components/admin/monitor/MonitorPrimaryModelCell', () => ({ default: ({ row }: any) => <span>{row.primary_model}</span> }))
vi.mock('@/components/admin/monitor/MonitorActionsCell', () => ({ default: ({ row, onRun, onDuplicate, onEdit, onDelete, systemTime }: any) => <div>
  <span data-testid={`system-time-${row.id}`}>{systemTime}</span>
  <button onClick={() => onRun(row)}>Run {row.name}</button>
  <button onClick={() => onDuplicate(row)}>Duplicate {row.name}</button>
  <button onClick={() => onEdit(row)}>Edit {row.name}</button>
  <button onClick={() => onDelete(row)}>Delete {row.name}</button>
</div> }))
vi.mock('@/components/admin/monitor/MonitorRunResultDialog', () => ({ default: ({ show, results }: any) => show ? <div data-testid="run-results">{results.length}</div> : null }))
vi.mock('@/components/admin/monitor/MonitorFormDialog', () => ({ default: ({ show, monitor }: any) => show ? <div data-testid="monitor-form">{monitor?.name || 'new'}</div> : null }))
vi.mock('@/components/admin/monitor/MonitorTemplateManagerDialog', () => ({ default: ({ show }: any) => show ? <div data-testid="template-manager" /> : null }))

const monitor = {
  id: 1, name: 'Primary', provider: 'openai', check_mode: 'active', primary_model: 'gpt-5',
  enabled: true, api_key_decrypt_failed: false, primary_first_text_ms: 10, primary_first_byte_ms: 20, primary_latency_ms: 30,
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.list.mockResolvedValue({ items: [monitor], total: 1 })
  mocks.update.mockResolvedValue(monitor)
  mocks.run.mockResolvedValue({ results: [{ success: true }] })
  mocks.duplicate.mockResolvedValue({ id: 2, name: 'Primary copy' })
  mocks.remove.mockResolvedValue(undefined)
  useAppStore.getState().clearAllToasts()
})

async function renderList() {
  return renderUser(<LegacyMonitorList />)
}

describe('LegacyMonitorList requirements', () => {
  it('loads monitors and renders provider, model, timing and enabled state', async () => {
    await renderList()
    expect(await screen.findByText('Primary')).toBeInTheDocument()
    expect(screen.getByText('gpt-5')).toBeInTheDocument()
    expect(screen.getByText(/10 ms/)).toBeInTheDocument()
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true')
    expect(mocks.list).toHaveBeenCalledWith(expect.objectContaining({ page: 1, page_size: 20 }), expect.anything())
  })

  it('shows daily windows with the system timezone and supplies the zoned clock', async () => {
    mocks.list.mockResolvedValue({ items: [{ ...monitor, daily_window: '22:00-06:00' }], total: 1, timezone: 'Asia/Shanghai' })
    await renderList()
    expect(await screen.findByText('22:00-06:00 Asia/Shanghai')).toBeInTheDocument()
    expect(screen.getByTestId('system-time-1')).toHaveTextContent(/^\d{2}:\d{2}$/)
  })

  it('maps the outside-window run error to its dedicated message', async () => {
    mocks.run.mockRejectedValueOnce({ reason: 'CHANNEL_MONITOR_OUTSIDE_WINDOW', message: 'backend refusal' })
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    await renderList()
    await userEvent.click(await screen.findByRole('button', { name: 'Run Primary' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith('Outside the monitoring window'))
  })

  it('debounces search and resets to the first page', async () => {
    await renderList()
    await screen.findByText('Primary')
    fireEvent.change(screen.getByPlaceholderText('Search monitor name...'), { target: { value: '  exact  ' } })
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, search: 'exact' }), expect.anything()))
  })

  it('toggles enabled state and reports a failed update without changing the row', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const u = userEvent.setup()
    await renderList()
    const toggle = await screen.findByRole('switch')
    await u.click(toggle)
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(1, { enabled: false }))
    mocks.update.mockRejectedValueOnce(new Error('update denied'))
    await u.click(toggle)
    await waitFor(() => expect(error).toHaveBeenCalledWith('update denied'))
    expect(toggle).toHaveAttribute('aria-checked', 'true')
  })

  it('runs one probe at a time and displays results', async () => {
    let resolve!: (value: { results: Array<{ success: boolean }> }) => void
    mocks.run.mockReturnValue(new Promise(value => { resolve = value }))
    const u = userEvent.setup()
    await renderList()
    await u.click(await screen.findByRole('button', { name: 'Run Primary' }))
    await u.click(screen.getByRole('button', { name: 'Run Primary' }))
    expect(mocks.run).toHaveBeenCalledTimes(1)
    resolve({ results: [{ success: true }] })
    expect(await screen.findByTestId('run-results')).toHaveTextContent('1')
  })

  it('rejects duplication when the key cannot be decrypted and otherwise records the copy', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    mocks.list.mockResolvedValue({ items: [{ ...monitor, api_key_decrypt_failed: true }], total: 1 })
    const u = userEvent.setup()
    const first = await renderList()
    await u.click(await screen.findByRole('button', { name: 'Duplicate Primary' }))
    expect(error).toHaveBeenCalledWith(expect.stringContaining('decrypt'))
    expect(mocks.duplicate).not.toHaveBeenCalled()
    first.unmount()

    mocks.list.mockResolvedValue({ items: [monitor], total: 1 })
    await renderList()
    await u.click(await screen.findByRole('button', { name: 'Duplicate Primary' }))
    await waitFor(() => expect(mocks.duplicate).toHaveBeenCalledWith(1))
    expect(useAppStore.getState().toasts).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'success' })]))
  })

  it('keeps a successful duplicate successful when the follow-up refresh fails', async () => {
    mocks.list.mockResolvedValueOnce({ items: [monitor], total: 1 }).mockRejectedValueOnce(new Error('refresh failed'))
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const u = userEvent.setup()
    await renderList()
    await u.click(await screen.findByRole('button', { name: 'Duplicate Primary' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith('refresh failed'))
    expect(useAppStore.getState().toasts).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'success' })]))
    expect(error.mock.calls.map(call => String(call[0]))).not.toEqual(expect.arrayContaining([expect.stringMatching(/duplicate/i)]))
  })

  it('ignores repeated duplicate clicks while the request is in flight', async () => {
    let resolve!: (value: { id: number; name: string }) => void
    mocks.duplicate.mockReturnValue(new Promise(done => { resolve = done }))
    const u = userEvent.setup()
    await renderList()
    const button = await screen.findByRole('button', { name: 'Duplicate Primary' })
    await u.click(button)
    await u.click(button)
    expect(mocks.duplicate).toHaveBeenCalledTimes(1)
    resolve({ id: 2, name: 'Primary copy' })
    await waitFor(() => expect(useAppStore.getState().toasts).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'success' })])))
  })

  it('shows the API error when duplication fails', async () => {
    mocks.duplicate.mockRejectedValueOnce(new Error('duplicate failed'))
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const u = userEvent.setup()
    await renderList()
    await u.click(await screen.findByRole('button', { name: 'Duplicate Primary' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith('duplicate failed'))
  })

  it.each([
    ['quota', 'Quota', 'bg-blue-100', 'surface-inset'],
    ['quota_probe', 'Probe + Quota', 'bg-blue-100', 'surface-inset'],
    ['probe', 'Probe', 'surface-inset', 'bg-blue-100'],
  ] as const)('renders the %s check-mode badge next to the provider badge', async (mode, label, included, excluded) => {
    mocks.list.mockResolvedValue({ items: [{ ...monitor, check_mode: mode }], total: 1 })
    await renderList()
    await screen.findByText('Primary')
    expect(screen.getByText('OpenAI')).toBeInTheDocument()
    const badge = screen.getByText(label)
    expect(badge.className).toContain(included)
    expect(badge.className).not.toContain(excluded)
  })

  it('deletes only after confirmation and keeps the row after rejection', async () => {
    mocks.remove.mockRejectedValue(new Error('delete denied'))
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const u = userEvent.setup()
    await renderList()
    await u.click(await screen.findByRole('button', { name: 'Delete Primary' }))
    const confirmation = await screen.findByRole('dialog')
    expect(mocks.remove).not.toHaveBeenCalled()
    await u.click(within(confirmation).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith('delete denied'))
    expect(screen.getByText('Primary')).toBeInTheDocument()
    expect(confirmation).toBeInTheDocument()
  })

  it('opens create, edit and template manager surfaces', async () => {
    const u = userEvent.setup()
    await renderList()
    await screen.findByText('Primary')
    await u.click(screen.getByRole('button', { name: 'Create Monitor' }))
    expect(await screen.findByTestId('monitor-form')).toHaveTextContent('new')
    await u.click(screen.getByRole('button', { name: 'Edit Primary' }))
    expect(screen.getByTestId('monitor-form')).toHaveTextContent('Primary')
    await u.click(screen.getByTitle('Templates'))
    expect(screen.getByTestId('template-manager')).toBeInTheDocument()
  })

  it('reports probe failures without showing a result dialog', async () => {
    mocks.run.mockRejectedValue(new Error('probe offline'))
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    await renderList()
    await userEvent.click(await screen.findByRole('button', { name: 'Run Primary' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith('probe offline'))
    expect(screen.queryByTestId('run-results')).not.toBeInTheDocument()
  })
})
