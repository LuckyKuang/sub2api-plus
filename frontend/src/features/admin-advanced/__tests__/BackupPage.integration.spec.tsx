import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClientProvider } from '@tanstack/react-query'
import BackupPage from '../BackupPage'
import { createQueryClient, renderWithQuery } from '../testUtils'

const apiClient = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }))
vi.mock('@/api/client', () => ({ apiClient }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, values?: Record<string, unknown>) =>
    values?.index === undefined ? key : `${key}:${values.index}` }),
}))

// Exercise the actual backup client and step-up controller. Single and split
// downloads have different effects. Failed reads, cancelled step-up, running
// rows and navigation cannot dispatch writes or resume polling. Draft-only
// changes must survive failed saves and late refreshes.
describe('admin BackupView 分卷备份', () => {
  const base = '/admin/backups'
  const storage = { region: 'auto', bucket: 'sample', access_key_id: '', prefix: 'backups/', force_path_style: false,
    append_date_path: true, endpoint: '' }
  const record = { id: 'sample', status: 'completed', file_name: 'sample.sql.gz', size_bytes: 1024, triggered_by: 'manual' }
  const { get, put, post } = apiClient
  let records: unknown
  let download: unknown

  beforeEach(() => {
    vi.resetAllMocks()
    records = { items: [] }
    download = {}
    get.mockImplementation(async (url: string) => {
      if (url === base) return { data: await records }
      if (url === base + '/s3-config') return { data: { ...storage, secret_access_key: 'ignored', unrelated: 9 } }
      if (url === base + '/schedule') return { data: { enabled: false } }
      if (url === base + '/sample/download-url') return { data: download }
      throw new Error('unexpected read')
    })
    put.mockResolvedValue({ data: {} })
  })
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })

  it('备份配置只保存备份自己的日期路径开关', async () => {
    renderWithQuery(<BackupPage />)
    const toggle = await screen.findByTestId('backup-s3-date-path-toggle')
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByLabelText('admin.backup.s3.secretAccessKey')).toHaveValue('')
    fireEvent.click(toggle)
    fireEvent.click(screen.getByTestId('save-backup-s3'))
    await waitFor(() => expect(put).toHaveBeenCalledExactlyOnceWith(base + '/s3-config', {
      ...storage, secret_access_key: '', append_date_path: false,
    }))
    await waitFor(() => expect(get.mock.calls.filter(([url]) => url === base + '/s3-config')).toHaveLength(2))
    expect(post).not.toHaveBeenCalled()
  })

  it.each(['backup', 'restore'])('does not resume %s polling after navigation during initial loading', async operation => {
    vi.useFakeTimers()
    let finish!: (value: unknown) => void
    records = new Promise(resolve => { finish = resolve })
    const client = createQueryClient()
    const view = render(<QueryClientProvider client={client}><BackupPage /></QueryClientProvider>)
    expect(get).toHaveBeenCalledWith(base)
    view.unmount()
    await act(async () => {
      finish({ items: [{ ...record, ...(operation === 'backup' ? { status: 'running' } : { restore_status: 'running' }) }] })
      await vi.advanceTimersByTimeAsync(6000)
    })
    expect(get).not.toHaveBeenCalledWith(base + '/sample')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('显示分卷数并在下载时列出每个分卷链接', async () => {
    const parts = [1, 2, 3].map(index => ({ index, size_bytes: 5, url: 'https://example.test/part-' + index }))
    records = { items: [{ ...record, parts }] }
    download = { parts }
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    renderWithQuery(<BackupPage />)
    expect(await screen.findByRole('cell', { name: '3' })).toBeVisible()
    fireEvent.click(screen.getByText('admin.backup.actions.download'))
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByText('admin.backup.actions.partLabel:1')).toBeVisible()
    expect(dialog.getByText('admin.backup.actions.partLabel:3')).toBeVisible()
    expect(dialog.getAllByRole('link').map(link => link.getAttribute('href'))).toEqual([
      'https://example.test/part-1', 'https://example.test/part-2', 'https://example.test/part-3',
    ])
    expect(click).not.toHaveBeenCalled()
  })

  it('旧单文件记录仍使用单个下载地址', async () => {
    records = { items: [record] }
    download = { url: 'https://example.test/legacy.sql.gz' }
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    renderWithQuery(<BackupPage />)
    fireEvent.click(await screen.findByText('admin.backup.actions.download'))
    await waitFor(() => expect(click).toHaveBeenCalledOnce())
    expect(get).toHaveBeenCalledWith(base + '/sample/download-url')
    expect(click.mock.contexts[0]).toHaveAttribute('href', 'https://example.test/legacy.sql.gz')
    expect(screen.queryByText('admin.backup.actions.downloadParts')).toBeNull()
  })

  it('运行中的备份不显示删除入口', async () => {
    records = { items: [{ ...record, status: 'running', progress: 'uploading' }] }
    renderWithQuery(<BackupPage />)
    const row = await screen.findByRole('row', { name: /admin.backup.progress.uploading/ })
    expect(within(row).getAllByRole('cell')[4]).toHaveTextContent('-')
    expect(within(row).queryByRole('button')).toBeNull()
    expect(apiClient.delete).not.toHaveBeenCalled()
  })

  it('tests a connection once while pending and can retry a failure without saving', async () => {
    let finish!: () => void
    post.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ data: { ok: false } }) }))
      .mockResolvedValueOnce({ data: { ok: true } })
    renderWithQuery(<BackupPage />)
    const probe = await screen.findByText('admin.backup.s3.testConnection')
    fireEvent.click(probe)
    await waitFor(() => expect(probe).toBeDisabled())
    fireEvent.click(probe)
    expect(post).toHaveBeenCalledExactlyOnceWith(base + '/s3-config/test', { ...storage, secret_access_key: '' })
    await act(async () => finish())
    await waitFor(() => expect(probe).toBeEnabled())
    fireEvent.click(probe)
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2))
    expect(put).not.toHaveBeenCalled()
  })

  it('keeps edits made while a save is pending and does not retry cancelled step-up', async () => {
    let finish!: () => void
    put.mockRejectedValueOnce({ code: 'STEP_UP_REQUIRED' })
      .mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ data: {} }) }))
    renderWithQuery(<BackupPage />)
    const bucket = await screen.findByLabelText('admin.backup.s3.bucket')
    fireEvent.change(bucket, { target: { value: 'draft' } })
    const save = screen.getByTestId('save-backup-s3')
    fireEvent.click(save)
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.click(dialog.getByText('common.cancel'))
    await waitFor(() => expect(save).toBeEnabled())
    expect(put).toHaveBeenCalledOnce()
    expect(bucket).toHaveValue('draft')
    fireEvent.click(save)
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2))
    fireEvent.change(bucket, { target: { value: 'next draft' } })
    await act(async () => finish())
    await waitFor(() => expect(save).toBeEnabled())
    expect(bucket).toHaveValue('next draft')
    expect(post).not.toHaveBeenCalled()
  })
})
