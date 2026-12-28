import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import BackupPage from '../BackupPage'
import { renderWithQuery } from '../testUtils'

const api = vi.hoisted(() => ({ getS3Config: vi.fn(), updateS3Config: vi.fn(), testS3Connection: vi.fn(), getSchedule: vi.fn(), updateSchedule: vi.fn(), listBackups: vi.fn(), getBackup: vi.fn(), createBackup: vi.fn(), getDownloadURL: vi.fn(), restoreBackup: vi.fn(), deleteBackup: vi.fn() }))
vi.mock('@/api/admin/backup', () => ({ backupAPI: api }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, values?: Record<string, unknown>) => values?.index === undefined ? key : `${key}:${values.index}` }) }))
vi.mock('../stepUp', async importOriginal => ({ ...(await importOriginal<typeof import('../stepUp')>()), useStepUp: () => ({ run: (action: () => unknown) => action(), dialog: null }) }))
const record = { id: 'b1', status: 'completed' as const, file_name: 'backup.sql.gz', size_bytes: 2048, triggered_by: 'manual', started_at: '2026-01-01T00:00:00Z' }

describe('BackupPage requirements', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.getS3Config.mockResolvedValue({ endpoint: '', region: 'auto', bucket: '', access_key_id: '', prefix: 'backups/', append_date_path: true, force_path_style: false })
    api.getSchedule.mockResolvedValue({ enabled: false, cron_expr: '0 2 * * *', retain_days: 14, retain_count: 10 })
    api.listBackups.mockResolvedValue({ items: [] })
    api.getDownloadURL.mockResolvedValue({ url: 'https://example.test/backup.sql.gz' })
  })
  // Success/boundary: a multipart response lists every chunk; no automatic navigation occurs.
  it('lists all chunk URLs instead of navigating to a missing single URL', async () => {
    api.listBackups.mockResolvedValue({ items: [{ ...record, parts: [{ index: 1, size_bytes: 5 }, { index: 2, size_bytes: 6 }] }] })
    api.getDownloadURL.mockResolvedValue({ parts: [{ index: 1, size_bytes: 5, url: 'https://example.test/1' }, { index: 2, size_bytes: 6, url: 'https://example.test/2' }] })
    renderWithQuery(<BackupPage />)
    fireEvent.click(await screen.findByText('admin.backup.actions.download'))
    expect(await screen.findByText('admin.backup.actions.partLabel:1')).toBeInTheDocument()
    expect(screen.getByText('admin.backup.actions.partLabel:2')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'admin.backup.actions.download' })).toHaveAttribute('href', 'https://example.test/1')
  })
  // Success: legacy single-file downloads keep working.
  it('downloads a legacy single-file backup', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    api.listBackups.mockResolvedValue({ items: [record] })
    renderWithQuery(<BackupPage />)
    fireEvent.click(await screen.findByText('admin.backup.actions.download'))
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1))
  })
  // Boundary/side effect: a running record exposes neither delete nor download/restore.
  it('hides forbidden actions for running backups', async () => {
    api.listBackups.mockResolvedValue({ items: [{ ...record, status: 'running' }] })
    renderWithQuery(<BackupPage />)
    expect(await screen.findByText(record.file_name)).toBeInTheDocument()
    expect(screen.queryByText('admin.backup.actions.download')).not.toBeInTheDocument()
    expect(screen.queryByText('common.delete')).not.toBeInTheDocument()
  })
  // Side effect: resolving the initial list after unmount must not start polling.
  it('does not resume polling after unmount during initial loading', async () => {
    let resolve!: (value: { items: unknown[] }) => void
    api.listBackups.mockReturnValue(new Promise(done => { resolve = done }))
    const view = renderWithQuery(<BackupPage />)
    view.unmount()
    resolve({ items: [{ ...record, status: 'running' }] })
    await Promise.resolve()
    expect(api.getBackup).not.toHaveBeenCalled()
  })
  // Success: the S3 save payload retains the backup-owned date-path switch.
  it('saves the S3 date-path toggle without unrelated settings', async () => {
    renderWithQuery(<BackupPage />)
    const toggle = await screen.findByRole('switch', { name: 'admin.backup.s3.appendDatePath' })
    fireEvent.click(toggle)
    fireEvent.click(screen.getByTestId('save-backup-s3'))
    await waitFor(() => expect(api.updateS3Config).toHaveBeenCalledWith(expect.objectContaining({ append_date_path: false })))
  })
  // Success/side effect: the complete R2 walkthrough is read-only and cancellable.
  it('shows the full R2 guide without changing storage configuration', async () => {
    renderWithQuery(<BackupPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Cloudflare R2' }))
    expect(screen.getByText(/admin.backup.r2Guide.step1.title/)).toBeInTheDocument()
    expect(screen.getByText('admin.backup.r2Guide.step2.warning')).toBeInTheDocument()
    expect(screen.getByText(/admin.backup.r2Guide.step3.accountId/)).toBeInTheDocument()
    expect(screen.getByText('admin.backup.r2Guide.freeTier')).toBeInTheDocument()
    fireEvent.click(screen.getByText('common.close'))
    expect(screen.queryByText('admin.backup.r2Guide.title')).not.toBeInTheDocument()
    expect(api.updateS3Config).not.toHaveBeenCalled()
  })
})
