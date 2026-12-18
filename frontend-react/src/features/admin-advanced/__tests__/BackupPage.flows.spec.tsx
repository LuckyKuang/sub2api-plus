import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import BackupPage from '../BackupPage'
import { renderWithQuery } from '../testUtils'
import { useAppStore } from '@/stores/app'

const api = vi.hoisted(() => ({
  getS3Config: vi.fn(), updateS3Config: vi.fn(), testS3Connection: vi.fn(), getSchedule: vi.fn(), updateSchedule: vi.fn(),
  listBackups: vi.fn(), getBackup: vi.fn(), createBackup: vi.fn(), getDownloadURL: vi.fn(), restoreBackup: vi.fn(), deleteBackup: vi.fn(),
}))
vi.mock('@/api/admin/backup', () => ({ backupAPI: api }))
const translate = (key: string, values?: Record<string, unknown>) => values?.index === undefined ? key : `${key}:${values.index}`
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: translate }) }))
vi.mock('../stepUp', async importOriginal => ({ ...(await importOriginal<typeof import('../stepUp')>()), useStepUp: () => ({ run: <T,>(action: () => Promise<T>) => action(), dialog: null }) }))

const record = (over: Record<string, unknown> = {}) => ({
  id: 'b1', status: 'completed' as const, file_name: 'backup.sql.gz', size_bytes: 2048, triggered_by: 'manual',
  started_at: '2026-01-01T00:00:00Z', expires_at: '2026-02-01T00:00:00Z', ...over,
})
const click = async (el: Element) => { await act(async () => { fireEvent.click(el) }) }
const change = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }) }) }

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  api.getS3Config.mockResolvedValue({ endpoint: '', region: 'auto', bucket: '', access_key_id: '', prefix: 'backups/', append_date_path: true, force_path_style: false })
  api.getSchedule.mockResolvedValue({ enabled: false, cron_expr: '0 2 * * *', retain_days: 14, retain_count: 10 })
  api.listBackups.mockResolvedValue({ items: [record()] })
  api.getBackup.mockResolvedValue(record())
  api.createBackup.mockResolvedValue(record({ id: 'b2', status: 'running' }))
  api.getDownloadURL.mockResolvedValue({ url: 'https://example.test/backup.sql.gz' })
  api.restoreBackup.mockResolvedValue(record({ restore_status: 'running' }))
  api.deleteBackup.mockResolvedValue({})
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

describe('BackupPage operations', () => {
  it('creates a backup, polls until completion and refreshes the list', async () => {
    const toast = vi.spyOn(useAppStore.getState(), 'showToast')
    api.getBackup.mockResolvedValueOnce(record({ id: 'b2', status: 'completed' }))
    renderWithQuery(<BackupPage />)
    await screen.findByText('backup.sql.gz')
    const expireInput = screen.getByLabelText('admin.backup.operations.expireDays')
    await change(expireInput, '7')
    await click(screen.getByRole('button', { name: 'admin.backup.operations.createBackup' }))
    expect(api.createBackup).toHaveBeenCalledWith({ expire_days: 7 })
    expect(await screen.findByText('admin.backup.operations.backing')).toBeInTheDocument()
    expect(api.getBackup).not.toHaveBeenCalled()
    await waitFor(() => expect(api.getBackup).toHaveBeenCalledWith('b2'), { timeout: 3500 })
    await waitFor(() => expect(toast).toHaveBeenCalledWith('success', 'admin.backup.operations.backupCreated'))
    await waitFor(() => expect(api.listBackups.mock.calls.length).toBeGreaterThan(1))
  })

  it('reports create conflicts and failures without marking the operation complete', async () => {
    const toast = vi.spyOn(useAppStore.getState(), 'showToast')
    api.createBackup.mockRejectedValueOnce({ status: 409, message: 'already running' })
    renderWithQuery(<BackupPage />)
    await screen.findByText('backup.sql.gz')
    await click(screen.getByRole('button', { name: 'admin.backup.operations.createBackup' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('warning', 'already running'))
    expect(screen.getByRole('button', { name: 'admin.backup.operations.createBackup' })).toBeEnabled()
    api.createBackup.mockRejectedValueOnce({ message: 'disk full' })
    await click(screen.getByRole('button', { name: 'admin.backup.operations.createBackup' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', 'disk full'))
  })

  it('restores a completed backup only after password entry and reports restore failures', async () => {
    const toast = vi.spyOn(useAppStore.getState(), 'showToast')
    api.restoreBackup.mockRejectedValueOnce(new Error('wrong key'))
    renderWithQuery(<BackupPage />)
    await screen.findByText('backup.sql.gz')
    await click(screen.getByRole('button', { name: 'admin.backup.actions.restore' }))
    const dialog = screen.getByRole('dialog', { name: 'admin.backup.actions.restoreConfirm' })
    const restore = within(dialog).getByRole('button', { name: 'admin.backup.actions.restore' })
    expect(restore).toBeDisabled()
    await change(dialog.querySelector('input[type="password"]')!, 'secret')
    expect(restore).toBeEnabled()
    await click(restore)
    await waitFor(() => expect(api.restoreBackup).toHaveBeenCalledWith('b1', 'secret'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', 'wrong key'))
    expect(screen.queryByRole('dialog', { name: 'admin.backup.actions.restoreConfirm' })).toBeNull()

    await click(screen.getByRole('button', { name: 'admin.backup.actions.restore' }))
    const dialog2 = screen.getByRole('dialog', { name: 'admin.backup.actions.restoreConfirm' })
    await change(dialog2.querySelector('input[type="password"]')!, 'secret2')
    await click(within(dialog2).getByRole('button', { name: 'admin.backup.actions.restore' }))
    await waitFor(() => expect(api.restoreBackup).toHaveBeenLastCalledWith('b1', 'secret2'))
    expect(await screen.findByText('common.loading')).toBeInTheDocument()
  })

  it('deletes after confirmation and reports failures', async () => {
    const toast = vi.spyOn(useAppStore.getState(), 'showToast')
    vi.mocked(window.confirm).mockReturnValueOnce(false)
    renderWithQuery(<BackupPage />)
    await screen.findByText('backup.sql.gz')
    await click(screen.getByRole('button', { name: 'common.delete' }))
    expect(api.deleteBackup).not.toHaveBeenCalled()
    await click(screen.getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(api.deleteBackup).toHaveBeenCalledWith('b1'))
    expect(toast).toHaveBeenCalledWith('success', 'admin.backup.actions.deleted')
    api.deleteBackup.mockRejectedValueOnce(new Error('delete forbidden'))
    await click(screen.getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', 'delete forbidden'))
  })

  it('reports download failures and closes the multipart download dialog', async () => {
    const toast = vi.spyOn(useAppStore.getState(), 'showToast')
    api.getDownloadURL.mockResolvedValueOnce({ parts: [{ index: 1, size_bytes: 5, url: 'https://example.test/1' }] })
    renderWithQuery(<BackupPage />)
    await screen.findByText('backup.sql.gz')
    await click(screen.getByRole('button', { name: 'admin.backup.actions.download' }))
    expect(await screen.findByText('admin.backup.actions.partLabel:1')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'Close modal' }))
    expect(screen.queryByText('admin.backup.actions.partLabel:1')).toBeNull()
    api.getDownloadURL.mockResolvedValueOnce({ url: '' })
    await click(screen.getByRole('button', { name: 'admin.backup.actions.download' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', 'admin.backup.actions.downloadFailed'))
    api.getDownloadURL.mockRejectedValueOnce({ message: 'download denied' })
    await click(screen.getByRole('button', { name: 'admin.backup.actions.download' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', 'download denied'))
  })

  it('shows scheduled trigger, expiry and progress labels and keeps running rows without actions', async () => {
    api.listBackups.mockResolvedValue({ items: [
      record({ id: 'b3', status: 'running', progress: 'uploading', expires_at: null, triggered_by: 'scheduled' }),
      record({ id: 'b4', status: 'failed', started_at: null, file_name: 'failed.sql.gz' }),
    ] })
    renderWithQuery(<BackupPage />)
    expect(await screen.findByText('admin.backup.progress.uploading')).toBeInTheDocument()
    expect(screen.getByText('admin.backup.trigger.scheduled')).toBeInTheDocument()
    expect(screen.getByText('admin.backup.neverExpire')).toBeInTheDocument()
    expect(screen.getByText('admin.backup.trigger.manual')).toBeInTheDocument()
    // Running record shows neither download nor restore; failed record only offers delete.
    expect(screen.queryAllByRole('button', { name: 'admin.backup.actions.download' })).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'common.delete' })).toBeEnabled()
  })

  it('refreshes the list on visibility change when the page becomes visible', async () => {
    renderWithQuery(<BackupPage />)
    await screen.findByText('backup.sql.gz')
    const before = api.listBackups.mock.calls.length
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    await waitFor(() => expect(api.listBackups.mock.calls.length).toBeGreaterThan(before))
  })

  // Duplicate/cancellation: one backup request at a time; destructive confirmation cancels cleanly.
  it('does not create a duplicate backup and keeps destructive actions cancellable', async () => {
    let finish!: (value: unknown) => void
    api.createBackup.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    renderWithQuery(<BackupPage />)
    await screen.findByText('backup.sql.gz')
    const createButton = screen.getByRole('button', { name: 'admin.backup.operations.createBackup' })
    await act(async () => { fireEvent.click(createButton); fireEvent.click(createButton) })
    expect(api.createBackup).toHaveBeenCalledOnce()
    expect(api.createBackup).toHaveBeenCalledWith({ expire_days: 14 })
    expect(createButton).toBeDisabled()
    await act(async () => { finish(record({ id: 'b2', status: 'running' })); await Promise.resolve() })
    await waitFor(() => expect(screen.getByRole('button', { name: 'admin.backup.operations.backing' })).toBeDisabled())
    vi.mocked(window.confirm).mockReturnValue(false)
    const restore = screen.getByRole('button', { name: 'admin.backup.actions.restore' })
    await click(restore)
    const dialog = await screen.findByRole('dialog', { name: 'admin.backup.actions.restoreConfirm' })
    await click(within(dialog).getByRole('button', { name: 'common.cancel' }))
    expect(screen.queryByRole('dialog', { name: 'admin.backup.actions.restoreConfirm' })).toBeNull()
    expect(api.restoreBackup).not.toHaveBeenCalled()
    const deleteButton = screen.getByRole('button', { name: 'common.delete' })
    await click(deleteButton)
    expect(api.deleteBackup).not.toHaveBeenCalled()
  })

  // Success/failure: schedule saves round-trip and retain the draft after a failed save.
  it('saves the schedule and keeps the form available after a failure', async () => {
    const toast = vi.spyOn(useAppStore.getState(), 'showToast')
    api.updateSchedule.mockResolvedValueOnce({})
    renderWithQuery(<BackupPage />)
    await screen.findByText('backup.sql.gz')
    await change(document.querySelector('#backup-cron')!, '0 3 * * *')
    await change(document.querySelector('#backup-retain_days')!, '7')
    await change(document.querySelector('#backup-retain_count')!, '5')
    await click(screen.getByTestId('save-backup-schedule'))
    await waitFor(() => expect(api.updateSchedule).toHaveBeenCalledWith({ enabled: false, cron_expr: '0 3 * * *', retain_days: 7, retain_count: 5 }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('success', 'admin.backup.schedule.saved'))
    api.updateSchedule.mockRejectedValueOnce(new Error('cron rejected'))
    await click(screen.getByTestId('save-backup-schedule'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', 'cron rejected'))
    expect(document.querySelector('#backup-cron')).toHaveValue('0 3 * * *')
    expect(screen.getByTestId('save-backup-schedule')).toBeEnabled()
  })

  // Failure boundary: schedule load failure reports the error and falls back to defaults.
  it('falls back to default schedule values and reports load failures', async () => {
    const toast = vi.spyOn(useAppStore.getState(), 'showToast')
    api.getSchedule.mockRejectedValueOnce(new Error('schedule unavailable'))
    renderWithQuery(<BackupPage />)
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', 'schedule unavailable'))
    expect(document.querySelector('#backup-cron')).toHaveValue('0 2 * * *')
    expect(document.querySelector('#backup-retain_days')).toHaveValue(14)
    expect(document.querySelector('#backup-retain_count')).toHaveValue(10)
  })

  // Visibility/polling: hidden tabs pause polling, visibility resumes it and transient failures retry.
  it('stops polling while hidden and resumes running backup polling with retry on transient errors', async () => {
    vi.useFakeTimers()
    const originalHidden = Object.getOwnPropertyDescriptor(document, 'hidden')
    try {
      const toast = vi.spyOn(useAppStore.getState(), 'showToast')
      api.listBackups.mockResolvedValueOnce({ items: [] }).mockResolvedValue({ items: [record({ id: 'b1', status: 'running' })] })
      api.createBackup.mockResolvedValueOnce(record({ id: 'b1', status: 'running' }))
      api.getBackup.mockRejectedValueOnce(new Error('transient')).mockResolvedValueOnce(record({ id: 'b1', status: 'completed' }))
      renderWithQuery(<BackupPage />)
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
      await click(screen.getByRole('button', { name: 'admin.backup.operations.createBackup' }))
      Object.defineProperty(document, 'hidden', { configurable: true, value: true })
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
      await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
      expect(api.getBackup).not.toHaveBeenCalled()

      Object.defineProperty(document, 'hidden', { configurable: true, value: false })
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
      await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
      expect(api.getBackup).toHaveBeenCalledWith('b1')
      expect(toast).not.toHaveBeenCalledWith('error', 'transient')
      await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
      expect(toast).toHaveBeenCalledWith('success', 'admin.backup.operations.backupCreated')
    } finally {
      vi.useRealTimers()
      if (originalHidden) Object.defineProperty(document, 'hidden', originalHidden)
      else delete (document as never).hidden
    }
  })

  // Visibility/polling: a running restore resumes when the tab becomes visible and reports completion.
  it('resumes a running restore poll when the tab becomes visible and reports completion', async () => {
    vi.useFakeTimers()
    const originalHidden = Object.getOwnPropertyDescriptor(document, 'hidden')
    try {
      const toast = vi.spyOn(useAppStore.getState(), 'showToast')
      api.listBackups.mockResolvedValueOnce({ items: [] }).mockResolvedValue({ items: [record({ id: 'r1', status: 'completed', restore_status: 'running' })] })
      api.getBackup.mockResolvedValueOnce(record({ id: 'r1', status: 'completed', restore_status: 'completed' }))
      renderWithQuery(<BackupPage />)
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
      Object.defineProperty(document, 'hidden', { configurable: true, value: false })
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
      await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
      expect(api.getBackup).toHaveBeenCalledWith('r1')
      expect(toast).toHaveBeenCalledWith('success', 'admin.backup.actions.restoreSuccess')
    } finally {
      vi.useRealTimers()
      if (originalHidden) Object.defineProperty(document, 'hidden', originalHidden)
      else delete (document as never).hidden
    }
  })
})
