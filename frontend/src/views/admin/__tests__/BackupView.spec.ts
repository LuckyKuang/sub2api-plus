import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

import BackupView from '../BackupView.vue'

const {
  getS3Config,
  updateS3Config,
  getSchedule,
  listBackups,
  getBackup,
  getDownloadURL,
  testS3Connection,
  updateSchedule,
  createBackup,
  restoreBackup,
  deleteBackup,
  showError,
  showSuccess,
  showWarning,
  stepUpRun,
  isStepUpBlocked,
  isStepUpCancelled,
  stepUpBlockReason,
} = vi.hoisted(() => ({
  getS3Config: vi.fn(),
  updateS3Config: vi.fn(),
  getSchedule: vi.fn(),
  listBackups: vi.fn(),
  getBackup: vi.fn(),
  getDownloadURL: vi.fn(),
  testS3Connection: vi.fn(),
  updateSchedule: vi.fn(),
  createBackup: vi.fn(),
  restoreBackup: vi.fn(),
  deleteBackup: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
  showWarning: vi.fn(),
  stepUpRun: vi.fn((fn: () => unknown) => fn()),
  isStepUpBlocked: vi.fn(() => false),
  isStepUpCancelled: vi.fn(() => false),
  stepUpBlockReason: vi.fn(() => ''),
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
      getBackup,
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
  useStepUp: () => ({ run: stepUpRun }),
  isStepUpBlocked,
  isStepUpCancelled,
  stepUpBlockReason,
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

const mountedWrappers: Array<ReturnType<typeof mount>> = []

function mountBackupView() {
  const wrapper = mount(BackupView, {
    global: {
      stubs: {
        TotpStepUpDialog: true,
      },
    },
  })
  mountedWrappers.push(wrapper)
  return wrapper
}

describe('admin BackupView 分卷备份', () => {
  beforeEach(() => {
    getS3Config.mockReset().mockResolvedValue({})
    updateS3Config.mockReset().mockResolvedValue({})
    getSchedule.mockReset().mockResolvedValue({ enabled: false, cron_expr: '', retain_days: 14, retain_count: 10 })
    getBackup.mockReset()
    getDownloadURL.mockReset()
    testS3Connection.mockReset().mockResolvedValue({ ok: true, message: 'reachable' })
    updateSchedule.mockReset().mockResolvedValue({})
    createBackup.mockReset()
    restoreBackup.mockReset()
    deleteBackup.mockReset()
    showError.mockReset()
    showSuccess.mockReset()
    showWarning.mockReset()
    stepUpRun.mockReset().mockImplementation((fn: () => unknown) => fn())
    isStepUpBlocked.mockReset().mockReturnValue(false)
    isStepUpCancelled.mockReset().mockReturnValue(false)
    stepUpBlockReason.mockReset().mockReturnValue('')
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  })

  afterEach(() => {
    while (mountedWrappers.length) mountedWrappers.pop()!.unmount()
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

  it('saves the schedule and keeps the form available after a failure', async () => {
    listBackups.mockResolvedValue({ items: [] })
    const wrapper = mountBackupView()
    await flushPromises()
    const vm = wrapper.vm as any
    Object.assign(vm.scheduleForm, {
      enabled: true,
      cron_expr: '0 3 * * *',
      retain_days: 7,
      retain_count: 5
    })
    const scheduleCard = wrapper.findAll('h3').find(h => h.text() === 'admin.backup.schedule.title')!
      .element.closest('.card')!
    const saveButton = scheduleCard.querySelector('button')!

    saveButton.click()
    await flushPromises()
    expect(updateSchedule).toHaveBeenCalledWith({
      enabled: true,
      cron_expr: '0 3 * * *',
      retain_days: 7,
      retain_count: 5
    })
    expect(showSuccess).toHaveBeenCalledWith('admin.backup.schedule.saved')
    expect(vm.savingSchedule).toBe(false)

    updateSchedule.mockRejectedValueOnce(new Error('cron rejected'))
    saveButton.click()
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('cron rejected')
    expect(vm.savingSchedule).toBe(false)
  })

  it('falls back to default schedule values and reports load failures', async () => {
    listBackups.mockResolvedValue({ items: [] })
    getSchedule.mockRejectedValueOnce(new Error('schedule unavailable'))
    const wrapper = mountBackupView()
    await flushPromises()
    const vm = wrapper.vm as any
    expect(showError).toHaveBeenCalledWith('schedule unavailable')
    expect(vm.scheduleForm).toMatchObject({ enabled: false, cron_expr: '0 2 * * *', retain_days: 14, retain_count: 10 })
  })

  it('reports connection test failures and network errors', async () => {
    listBackups.mockResolvedValue({ items: [] })
    const wrapper = mountBackupView()
    await flushPromises()
    const testButton = wrapper.findAll('button').find(button => button.text() === 'admin.backup.s3.testConnection')!

    testS3Connection.mockResolvedValueOnce({ ok: false, message: 'invalid credentials' })
    await testButton.trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('invalid credentials')

    testS3Connection.mockRejectedValueOnce(new Error('network failed'))
    await testButton.trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('network failed')

    testS3Connection.mockRejectedValueOnce({})
    await testButton.trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('errors.networkError')
  })

  it('reports a missing download URL and ignores cancelled or blocked step-up actions', async () => {
    listBackups.mockResolvedValue({ items: [baseRecord('completed')] })
    const wrapper = mountBackupView()
    await flushPromises()
    const download = () => wrapper.findAll('button').find(button => button.text().includes('admin.backup.actions.download'))!
    const restore = () => wrapper.findAll('button').find(button => button.text().includes('admin.backup.actions.restore'))!

    getDownloadURL.mockResolvedValueOnce({})
    await download().trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('admin.backup.actions.downloadFailed')

    showError.mockClear()
    isStepUpCancelled.mockReturnValue(true)
    stepUpRun.mockRejectedValueOnce(new Error('cancelled'))
    await download().trigger('click')
    await flushPromises()
    expect(showError).not.toHaveBeenCalled()
    expect(showSuccess).not.toHaveBeenCalled()

    isStepUpCancelled.mockReturnValue(false)
    isStepUpBlocked.mockReturnValue(true)
    stepUpBlockReason.mockReturnValue('STEP_UP_ADMIN_API_KEY_FORBIDDEN')
    stepUpRun.mockRejectedValueOnce(new Error('blocked'))
    await download().trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('stepUp.adminApiKeyForbidden')

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue('secret')
    isStepUpCancelled.mockReturnValue(true)
    stepUpRun.mockRejectedValueOnce(new Error('cancelled'))
    await restore().trigger('click')
    await flushPromises()
    expect((wrapper.vm as any).restoringId).toBe('')
    expect(showSuccess).not.toHaveBeenCalled()
    confirm.mockRestore()
    prompt.mockRestore()
  })

  it('handles create failures without leaving creation locked and cancels step-up quietly', async () => {
    listBackups.mockResolvedValue({ items: [] })
    const wrapper = mountBackupView()
    await flushPromises()
    const create = () => wrapper.findAll('button').find(button => button.text() === 'admin.backup.operations.createBackup')!

    createBackup.mockRejectedValueOnce(new Error('disk full'))
    await create().trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('disk full')
    expect((wrapper.vm as any).creatingBackup).toBe(false)

    isStepUpCancelled.mockReturnValue(true)
    stepUpRun.mockRejectedValueOnce(new Error('cancelled'))
    await create().trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledTimes(1)
    expect((wrapper.vm as any).creatingBackup).toBe(false)

    isStepUpCancelled.mockReturnValue(false)
    isStepUpBlocked.mockReturnValue(true)
    stepUpBlockReason.mockReturnValue('STEP_UP_TOTP_NOT_ENABLED')
    stepUpRun.mockRejectedValueOnce(new Error('blocked'))
    await create().trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('stepUp.notEnabled')
    expect((wrapper.vm as any).creatingBackup).toBe(false)
  })

  it('stops polling while hidden and resumes running backup polling with retry on transient errors', async () => {
    vi.useFakeTimers()
    const originalHidden = Object.getOwnPropertyDescriptor(document, 'hidden')
    try {
      listBackups.mockResolvedValueOnce({ items: [] })
      listBackups.mockResolvedValue({
        items: [{ ...baseRecord('b1'), status: 'running' }]
      })
      createBackup.mockResolvedValueOnce({ ...baseRecord('b1'), status: 'running' })
      getBackup
        .mockRejectedValueOnce(new Error('transient'))
        .mockResolvedValueOnce({ ...baseRecord('b1'), status: 'completed' })
      const wrapper = mountBackupView()
      await flushPromises()
      await wrapper.findAll('button').find(button => button.text() === 'admin.backup.operations.createBackup')!.trigger('click')
      await flushPromises()

      Object.defineProperty(document, 'hidden', { configurable: true, value: true })
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(2000)
      expect(getBackup).not.toHaveBeenCalled()

      Object.defineProperty(document, 'hidden', { configurable: true, value: false })
      document.dispatchEvent(new Event('visibilitychange'))
      await flushPromises()

      await vi.advanceTimersByTimeAsync(2000)
      await flushPromises()
      expect(getBackup).toHaveBeenCalledWith('b1')
      expect(showError).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(2000)
      await flushPromises()
      expect(showSuccess).toHaveBeenCalledWith('admin.backup.operations.backupCreated')
      expect((wrapper.vm as any).creatingBackup).toBe(false)
    } finally {
      vi.useRealTimers()
      if (originalHidden) Object.defineProperty(document, 'hidden', originalHidden)
      else delete (document as any).hidden
    }
  })

  it('resumes a running restore poll when the tab becomes visible and reports completion', async () => {
    vi.useFakeTimers()
    const originalHidden = Object.getOwnPropertyDescriptor(document, 'hidden')
    try {
      listBackups.mockResolvedValueOnce({ items: [] })
      listBackups.mockResolvedValue({
        items: [{ ...baseRecord('r1'), status: 'completed', restore_status: 'running' }]
      })
      getBackup.mockResolvedValueOnce({ ...baseRecord('r1'), status: 'completed', restore_status: 'completed' })
      const wrapper = mountBackupView()
      await flushPromises()

      Object.defineProperty(document, 'hidden', { configurable: true, value: false })
      document.dispatchEvent(new Event('visibilitychange'))
      await flushPromises()
      expect((wrapper.vm as any).restoringId).toBe('r1')

      await vi.advanceTimersByTimeAsync(2000)
      await flushPromises()
      expect(getBackup).toHaveBeenCalledWith('r1')
      expect(showSuccess).toHaveBeenCalledWith('admin.backup.actions.restoreSuccess')
      expect((wrapper.vm as any).restoringId).toBe('')
    } finally {
      vi.useRealTimers()
      if (originalHidden) Object.defineProperty(document, 'hidden', originalHidden)
      else delete (document as any).hidden
    }
  })

  it('renders size, expiry, trigger and status formatting for records', async () => {
    listBackups.mockResolvedValue({
      items: [
        { ...baseRecord('big'), size_bytes: 1024 * 1024 * 1.5, expires_at: 'not-a-date', triggered_by: 'scheduled' },
        { ...baseRecord('zero'), size_bytes: 0, started_at: '' },
        { ...baseRecord('failed'), status: 'failed', size_bytes: 1536 }
      ]
    })
    const wrapper = mountBackupView()
    await flushPromises()
    const text = wrapper.text()
    expect(text).toContain('1.5 MB')
    expect(text).toContain('not-a-date')
    expect(text).toContain('admin.backup.trigger.scheduled')
    expect(text).toContain('-')
    expect(text).toContain('1.5 KB')
    expect(text).toContain('admin.backup.status.failed')
  })

  it('opens and closes the setup guides and clears split download state on close', async () => {
    listBackups.mockResolvedValue({
      items: [baseRecord('split', [{ index: 1 }, { index: 2 }])]
    })
    getDownloadURL.mockResolvedValue({
      parts: [{ index: 1, size_bytes: 512, url: 'https://example.test/p1' }]
    })
    const wrapper = mountBackupView()
    await flushPromises()

    await wrapper.findAll('button').find(button => button.text() === 'Cloudflare R2')!.trigger('click')
    expect(document.body.textContent).toContain('admin.backup.r2Guide.title')
    Array.from(document.body.querySelectorAll<HTMLButtonElement>('.surface-panel button'))
      .find(button => button.textContent?.trim() === 'common.close')!
      .click()
    await wrapper.vm.$nextTick()
    expect((wrapper.vm as any).showR2Guide).toBe(false)
    await vi.waitFor(() => expect(document.body.textContent).not.toContain('admin.backup.r2Guide.title'))

    await wrapper.findAll('button').find(button => button.text() === 'admin.backup.s3.secretGuideLink')!.trigger('click')
    expect(document.body.textContent).toContain('admin.backup.encryptionKeyGuide.title')
    Array.from(document.body.querySelectorAll<HTMLButtonElement>('.surface-panel button'))
      .find(button => button.textContent?.trim() === 'common.close')!
      .click()
    await wrapper.vm.$nextTick()
    expect((wrapper.vm as any).showEncryptionKeyGuide).toBe(false)
    await vi.waitFor(() => expect(document.body.textContent).not.toContain('admin.backup.encryptionKeyGuide.title'))

    const download = wrapper.findAll('button').find(button => button.text().includes('admin.backup.actions.download'))!
    await download.trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('admin.backup.actions.partLabel:1')
    const close = Array.from(document.body.querySelectorAll<HTMLButtonElement>('.surface-panel button'))
      .find(button => button.textContent?.trim() === 'common.close')!
    close.click()
    await wrapper.vm.$nextTick()
    expect((wrapper.vm as any).downloadPartsModalOpen).toBe(false)
    expect((wrapper.vm as any).downloadParts).toEqual([])
    await vi.waitFor(() => expect(document.body.textContent).not.toContain('admin.backup.actions.partLabel:1'))
  })
})
