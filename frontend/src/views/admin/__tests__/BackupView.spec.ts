import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

import BackupView from '../BackupView.vue'

const {
  getS3Config,
  updateS3Config,
  getSchedule,
  listBackups,
  getDownloadURL,
  testS3Connection,
  updateSchedule,
  createBackup,
  restoreBackup,
  deleteBackup,
  showError,
  showSuccess,
  showWarning,
} = vi.hoisted(() => ({
  getS3Config: vi.fn(),
  updateS3Config: vi.fn(),
  getSchedule: vi.fn(),
  listBackups: vi.fn(),
  getDownloadURL: vi.fn(),
  testS3Connection: vi.fn(),
  updateSchedule: vi.fn(),
  createBackup: vi.fn(),
  restoreBackup: vi.fn(),
  deleteBackup: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
  showWarning: vi.fn(),
}))

vi.mock('@/api', () => ({
  adminAPI: {
    backup: {
      getS3Config,
      updateS3Config,
      testS3Connection,
      getSchedule,
      updateSchedule,
      createBackup,
      listBackups,
      getBackup: vi.fn(),
      deleteBackup,
      getDownloadURL,
      restoreBackup,
    },
  },
}))

vi.mock('@/stores', () => ({
  useAppStore: () => ({
    showError,
    showSuccess,
    showWarning,
  }),
}))

vi.mock('@/composables/useStepUp', () => ({
  useStepUp: () => ({ run: (fn: () => unknown) => fn() }),
  isStepUpBlocked: () => false,
  isStepUpCancelled: () => false,
  stepUpBlockReason: () => '',
}))

vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params?.index === undefined ? key : `${key}:${params.index}`,
  }),
}))

const baseRecord = (id: string, parts?: unknown[]) => ({
  id,
  status: 'completed',
  backup_type: 'postgres',
  file_name: `${id}.sql.gz`,
  s3_key: `backups/${id}.sql.gz`,
  parts,
  size_bytes: 10,
  triggered_by: 'manual',
  started_at: '2026-08-09T00:00:00Z',
})

function mountBackupView() {
  return mount(BackupView, {
    global: {
      stubs: {
        TotpStepUpDialog: true,
      },
    },
  })
}

describe('admin BackupView 分卷备份', () => {
  beforeEach(() => {
    getS3Config.mockReset().mockResolvedValue({})
    updateS3Config.mockReset().mockResolvedValue({})
    getSchedule.mockReset().mockResolvedValue({ enabled: false, cron_expr: '', retain_days: 14, retain_count: 10 })
    getDownloadURL.mockReset()
    testS3Connection.mockReset().mockResolvedValue({ ok: true, message: 'reachable' })
    updateSchedule.mockReset().mockResolvedValue({})
    createBackup.mockReset()
    restoreBackup.mockReset()
    deleteBackup.mockReset()
    showError.mockReset()
    showSuccess.mockReset()
    showWarning.mockReset()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('备份配置只保存备份自己的日期路径开关', async () => {
    listBackups.mockResolvedValue({ items: [] })
    const wrapper = mountBackupView()
    await flushPromises()

    const backupToggle = wrapper.get('[data-testid="backup-s3-date-path-toggle"]')
    expect(backupToggle.attributes('aria-checked')).toBe('true')

    await backupToggle.trigger('click')
    expect(backupToggle.attributes('aria-checked')).toBe('false')
    await wrapper.findAll('button').find(button => button.text() === 'admin.backup.s3.testConnection')!.trigger('click')
    await flushPromises()
    expect(testS3Connection).toHaveBeenCalledWith(expect.objectContaining({ append_date_path: false }))
    expect(showSuccess).toHaveBeenCalledWith('reachable')
    await wrapper.get('[data-testid="save-backup-s3"]').trigger('click')
    await flushPromises()

    expect(updateS3Config).toHaveBeenCalledWith(expect.objectContaining({ append_date_path: false }))

    const endpoint = wrapper.findAll('input').find(input => input.attributes('placeholder')?.includes('r2.cloudflarestorage.com'))!
    await endpoint.setValue('https://draft.example')
    updateS3Config.mockRejectedValueOnce({ message: 'TOTP_ENCRYPTION_KEY is not configured' })
    await wrapper.get('[data-testid="save-backup-s3"]').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('TOTP_ENCRYPTION_KEY is not configured')
    expect(document.body.textContent).toContain('admin.backup.encryptionKeyGuide.title')
    expect((endpoint.element as HTMLInputElement).value).toBe('https://draft.example')
  })

  it('does not create a duplicate backup and keeps destructive actions cancellable', async () => {
    listBackups.mockResolvedValue({ items: [baseRecord('completed')] })
    createBackup.mockRejectedValueOnce({ response: { status: 409 } })
    const wrapper = mountBackupView()
    await flushPromises()
    const createButton = wrapper.findAll('button').find(button => button.text() === 'admin.backup.operations.createBackup')!
    const firstClick = createButton.trigger('click')
    const secondClick = createButton.trigger('click')
    await Promise.all([firstClick, secondClick])
    await flushPromises()
    expect(createBackup).toHaveBeenCalledOnce()
    expect(createBackup).toHaveBeenCalledWith({ expire_days: 14 })
    expect(showWarning).toHaveBeenCalledWith('admin.backup.operations.alreadyInProgress')
    expect(createButton.attributes('disabled')).toBeUndefined()

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const restoreButton = wrapper.findAll('button').find(button => button.text() === 'admin.backup.actions.restore')!
    await restoreButton.trigger('click')
    expect(restoreBackup).not.toHaveBeenCalled()
    await wrapper.findAll('button').find(button => button.text() === 'common.delete')!.trigger('click')
    expect(deleteBackup).not.toHaveBeenCalled()
    confirm.mockRestore()
  })

  it.each(['backup', 'restore'])('does not resume %s polling after navigation during initial loading', async (operation) => {
    vi.useFakeTimers()
    let finish!: (value: object) => void
    listBackups.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const wrapper = mountBackupView()
    try {
      await flushPromises()
      wrapper.unmount()
      finish({ items: [{ ...baseRecord('pending'),
        status: operation === 'backup' ? 'running' : 'completed',
        restore_status: operation === 'restore' ? 'running' : undefined,
      }] })
      await flushPromises()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      wrapper.unmount()
      vi.clearAllTimers()
      vi.useRealTimers()
    }
  })

  it('显示分卷数并在下载时列出每个分卷链接', async () => {
    listBackups.mockResolvedValue({
      items: [baseRecord('split', [{ index: 1 }, { index: 2 }, { index: 3 }])],
    })
    getDownloadURL.mockResolvedValue({
      parts: [
        { index: 1, size_bytes: 5, url: 'https://example.test/part-1' },
        { index: 2, size_bytes: 6, url: 'https://example.test/part-2' },
        { index: 3, size_bytes: 7, url: 'https://example.test/part-3' },
      ],
    })

    const wrapper = mountBackupView()
    await flushPromises()

    expect(wrapper.text()).toContain('3')
    const downloadButton = wrapper.findAll('button').find(button =>
      button.text().includes('admin.backup.actions.download'),
    )
    expect(downloadButton).toBeDefined()
    await downloadButton!.trigger('click')
    await flushPromises()

    expect(document.body.textContent).toContain('admin.backup.actions.partLabel:1')
    expect(document.body.textContent).toContain('admin.backup.actions.partLabel:3')
    expect(document.body.querySelector('a[href="https://example.test/part-2"]')).not.toBeNull()
  })

  it('旧单文件记录仍使用单个下载地址', async () => {
    listBackups.mockResolvedValue({ items: [baseRecord('legacy')] })
    getDownloadURL.mockResolvedValue({ url: 'https://example.test/legacy.sql.gz' })

    const wrapper = mountBackupView()
    await flushPromises()
    const downloadButton = wrapper.findAll('button').find(button =>
      button.text().includes('admin.backup.actions.download'),
    )
    await downloadButton!.trigger('click')
    await flushPromises()

    expect(getDownloadURL).toHaveBeenCalledWith('legacy')
    expect(document.body.textContent).not.toContain('admin.backup.actions.downloadParts')
  })

  it('requires restore confirmation and a password before issuing one non-duplicated request', async () => {
    listBackups.mockResolvedValue({ items: [baseRecord('completed')] })
    const wrapper = mountBackupView()
    const vm = wrapper.vm as any
    await flushPromises()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue('secret')
    await vm.restoreBackup('completed')
    expect(restoreBackup).not.toHaveBeenCalled()
    expect(prompt).not.toHaveBeenCalled()

    confirm.mockReturnValue(true)
    prompt.mockReturnValue('')
    await vm.restoreBackup('completed')
    expect(restoreBackup).not.toHaveBeenCalled()

    prompt.mockReturnValue('secret')
    let rejectRestore!: (error: Error) => void
    restoreBackup.mockReturnValueOnce(new Promise((_, reject) => { rejectRestore = reject }))
    const first = vm.restoreBackup('completed')
    await vm.restoreBackup('completed')
    expect(restoreBackup).toHaveBeenCalledOnce()
    expect(restoreBackup).toHaveBeenCalledWith('completed', 'secret')
    rejectRestore(new Error('restore unavailable'))
    await first

    expect(showError).toHaveBeenCalledWith('restore unavailable')
    expect(vm.restoringId).toBe('')
    expect(vm.backups[0].restore_status).toBeUndefined()
    confirm.mockRestore()
    prompt.mockRestore()
    wrapper.unmount()
  })

  it('运行中的备份不显示删除入口', async () => {
    listBackups.mockResolvedValue({
      items: [{ ...baseRecord('running'), status: 'running', progress: 'uploading' }],
    })

    const wrapper = mountBackupView()
    await flushPromises()

    expect(wrapper.find('tbody tr td:nth-child(5)').text()).toBe('-')
    expect(wrapper.findAll('button').some(button => button.text() === 'common.delete')).toBe(false)
  })
})
