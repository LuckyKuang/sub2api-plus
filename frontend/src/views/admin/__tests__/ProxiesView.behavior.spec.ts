import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, shallowMount } from '@vue/test-utils'

import ProxiesView from '../ProxiesView.vue'

const {
  list,
  getAllWithCount,
  create,
  batchCreate,
  update,
  remove,
  batchDelete,
  testProxy,
  checkProxyQuality,
  getProxyAccounts,
  exportData,
  copyToClipboard,
  showSuccess,
  showError,
  showInfo
} = vi.hoisted(() => ({
  list: vi.fn(),
  getAllWithCount: vi.fn(),
  create: vi.fn(),
  batchCreate: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  batchDelete: vi.fn(),
  testProxy: vi.fn(),
  checkProxyQuality: vi.fn(),
  getProxyAccounts: vi.fn(),
  exportData: vi.fn(),
  copyToClipboard: vi.fn(),
  showSuccess: vi.fn(),
  showError: vi.fn(),
  showInfo: vi.fn()
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    proxies: {
      list,
      getAllWithCount,
      create,
      batchCreate,
      update,
      delete: remove,
      batchDelete,
      testProxy,
      checkProxyQuality,
      getProxyAccounts,
      exportData
    }
  }
}))

vi.mock('@/stores/app', () => ({
  useAppStore: () => ({ showSuccess, showError, showInfo })
}))

vi.mock('@/composables/useClipboard', () => ({
  useClipboard: () => ({ copyToClipboard })
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string, params?: Record<string, unknown>) =>
        params ? `${key}:${JSON.stringify(params)}` : key,
      locale: { value: 'en' }
    })
  }
})

const DataTableStub = {
  props: ['data'],
  template: `
    <div>
      <slot name="header-select" />
      <div v-for="row in data" :key="row.id" :data-test="'row-' + row.id">
        <div data-test="cell-select"><slot name="cell-select" :row="row" :value="row.id" /></div>
        <div data-test="cell-address"><slot name="cell-address" :row="row" /></div>
        <div data-test="cell-auth"><slot name="cell-auth" :row="row" /></div>
        <div data-test="cell-account_count"><slot name="cell-account_count" :row="row" :value="row.account_count" /></div>
        <div data-test="cell-actions"><slot name="cell-actions" :row="row" /></div>
      </div>
    </div>
  `
}

const ConfirmDialogStub = {
  props: ['show', 'title', 'message', 'confirmText', 'cancelText', 'danger'],
  emits: ['confirm', 'cancel'],
  template: `
    <div v-if="show" data-test="confirm-dialog">
      <span data-test="confirm-message">{{ message }}</span>
      <button data-test="confirm-ok" @click="$emit('confirm')">ok</button>
      <button data-test="confirm-cancel" @click="$emit('cancel')">cancel</button>
    </div>
  `
}

const mountView = () => shallowMount(ProxiesView, {
  global: {
    stubs: {
      AppLayout: { template: '<div><slot /></div>' },
      TablePageLayout: {
        template: '<div><slot name="filters" /><slot name="table" /><slot name="pagination" /></div>'
      },
      DataTable: DataTableStub,
      BaseDialog: {
        props: ['show', 'title'],
        emits: ['close'],
        template: '<section v-if="show" :data-dialog="title"><slot /><slot name="footer" /></section>'
      },
      ConfirmDialog: ConfirmDialogStub,
      Icon: true,
      PlatformTypeBadge: true,
      ActionMenu: true,
      Select: true,
      DateTimePicker: true,
      ImportDataModal: true
    }
  }
})

const proxy = (overrides: Record<string, unknown> = {}) => ({
  id: 9,
  name: 'proxy-one',
  protocol: 'http',
  host: 'proxy.example',
  port: 8080,
  username: 'old-user',
  password: 'old-pass',
  status: 'active',
  account_count: 0,
  ...overrides
})

const findButton = (wrapper: ReturnType<typeof mountView>, text: string) =>
  wrapper.findAll('button').find(button => button.text().includes(text))!

let wrapper: ReturnType<typeof mountView>

describe('admin ProxiesView behavior', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    list.mockResolvedValue({
      items: [proxy()],
      total: 1,
      pages: 1
    })
    getAllWithCount.mockResolvedValue([
      { id: 5, name: 'Backup', host: 'backup.example', port: 1080 }
    ])
    create.mockResolvedValue({})
    batchCreate.mockResolvedValue({ created: 2, skipped: 1 })
    update.mockResolvedValue({})
    remove.mockResolvedValue({})
    batchDelete.mockResolvedValue({ deleted_ids: [9], skipped: [] })
    testProxy.mockResolvedValue({ success: true, latency_ms: 12, message: 'ok' })
    checkProxyQuality.mockResolvedValue({
      score: 100,
      grade: 'A',
      summary: 'healthy',
      challenge_count: 0,
      failed_count: 0,
      warn_count: 0,
      items: [],
      checked_at: '2026-10-01T00:00:00Z'
    })
    getProxyAccounts.mockResolvedValue([])
    exportData.mockResolvedValue({ proxies: [] })
  })

  afterEach(() => {
    wrapper?.unmount()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('copies encoded proxy URLs, exposes context formats and toggles credential visibility', async () => {
    list.mockResolvedValue({
      items: [
        proxy({ id: 1, username: 'user name', password: 'p@ss' }),
        proxy({ id: 2, username: 'only-user', password: '' }),
        proxy({ id: 3, username: '', password: 'only-pass' }),
        proxy({ id: 4, username: '', password: '' })
      ],
      total: 4,
      pages: 1
    })
    wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any

    expect(vm.buildProxyUrl({ protocol: 'http', host: 'h', port: 80, username: '', password: '' })).toBe('http://h:80')
    expect(vm.buildProxyUrl({ protocol: 'http', host: 'h', port: 80, username: 'u', password: '' })).toBe('http://u@h:80')
    expect(vm.buildProxyUrl({ protocol: 'http', host: 'h', port: 80, username: '', password: 'p' })).toBe('http://:p@h:80')
    expect(vm.buildProxyUrl({ protocol: 'http', host: 'h', port: 80, username: 'u', password: 'p' })).toBe('http://u:p@h:80')
    expect(vm.getCopyFormats({ protocol: 'http', host: 'h', port: 80, username: '', password: '' })).toEqual([
      { label: 'http://h:80', value: 'http://h:80' },
      { label: 'h:80', value: 'h:80' }
    ])

    const row = wrapper.get('[data-test="row-1"]')
    const copyButton = row.get('button[title="admin.proxies.copyProxyUrl"]')
    await copyButton.trigger('click')
    expect(copyToClipboard).toHaveBeenCalledWith(
      'http://user%20name:p%40ss@proxy.example:8080',
      'admin.proxies.urlCopied'
    )
    expect(vm.copyMenuProxyId).toBeNull()

    await copyButton.trigger('contextmenu')
    expect(vm.copyMenuProxyId).toBe(1)
    const formatButtons = wrapper.get('[data-test="row-1"]').findAll('button')
      .filter(button => button.text().includes('proxy.example'))
    expect(formatButtons.some(button => button.text() === 'http://user%20name:p%40ss@proxy.example:8080')).toBe(true)
    expect(formatButtons.some(button => button.text() === 'user%20name:p%40ss@proxy.example:8080')).toBe(true)
    expect(formatButtons.some(button => button.text() === 'proxy.example:8080')).toBe(true)
    await formatButtons.find(button => button.text() === 'proxy.example:8080')!.trigger('click')
    expect(copyToClipboard).toHaveBeenLastCalledWith('proxy.example:8080', 'admin.proxies.urlCopied')
    expect(vm.copyMenuProxyId).toBeNull()

    await copyButton.trigger('contextmenu')
    vm.closeCopyMenu()
    expect(vm.copyMenuProxyId).toBeNull()
    vm.toggleCopyMenu(2)
    expect(vm.copyMenuProxyId).toBe(2)
    vm.toggleCopyMenu(2)
    expect(vm.copyMenuProxyId).toBeNull()

    const authCell = wrapper.get('[data-test="row-1"] [data-test="cell-auth"]')
    expect(authCell.text()).toContain('••••••')
    await authCell.get('button').trigger('click')
    expect(authCell.text()).toContain('p@ss')
  })

  it('validates, normalizes and submits proxy creation while handling API failures', async () => {
    list.mockResolvedValue({ items: [], total: 0, pages: 0 })
    wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any
    await findButton(wrapper, 'admin.proxies.createProxy').trigger('click')
    expect(wrapper.find('#create-proxy-form').exists()).toBe(true)

    const submitCreate = async () => {
      await wrapper.get('#create-proxy-form').trigger('submit')
      await flushPromises()
    }

    await submitCreate()
    expect(showError).toHaveBeenLastCalledWith('admin.proxies.nameRequired')
    expect(create).not.toHaveBeenCalled()

    vm.createForm.name = '  New Proxy  '
    await submitCreate()
    expect(showError).toHaveBeenLastCalledWith('admin.proxies.hostRequired')

    vm.createForm.host = '  new.example  '
    vm.createForm.port = 0
    await submitCreate()
    expect(showError).toHaveBeenLastCalledWith('admin.proxies.portInvalid')
    vm.createForm.port = 70000
    await submitCreate()
    expect(showError).toHaveBeenLastCalledWith('admin.proxies.portInvalid')
    expect(create).not.toHaveBeenCalled()

    Object.assign(vm.createForm, {
      port: 8080,
      username: '  user  ',
      password: '  pass  ',
      expires_at: '2026-12-31',
      fallback_mode: 'proxy',
      backup_proxy_id: 5,
      expiry_warn_days: 3,
      egress_timezone: '  UTC  ',
      egress_country: '  us  '
    })
    const callsBefore = list.mock.calls.length
    await submitCreate()

    expect(create).toHaveBeenCalledWith({
      name: 'New Proxy',
      protocol: 'http',
      host: 'new.example',
      port: 8080,
      username: 'user',
      password: 'pass',
      expires_at: Date.UTC(2026, 11, 31) / 1000,
      fallback_mode: 'proxy',
      backup_proxy_id: 5,
      expiry_warn_days: 3,
      egress_timezone: 'UTC',
      egress_country: 'US'
    })
    expect(showSuccess).toHaveBeenCalledWith('admin.proxies.proxyCreated')
    expect(vm.showCreateModal).toBe(false)
    expect(vm.createForm.name).toBe('')
    expect(list.mock.calls.length).toBeGreaterThan(callsBefore)

    await findButton(wrapper, 'admin.proxies.createProxy').trigger('click')
    Object.assign(vm.createForm, {
      name: 'No Auth',
      host: 'plain.example',
      port: 3128,
      username: '',
      password: '',
      expires_at: '',
      fallback_mode: 'none',
      backup_proxy_id: 5,
      egress_country: ''
    })
    create.mockRejectedValueOnce({ response: { data: { detail: 'duplicate proxy' } } })
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    await submitCreate()
    expect(create).toHaveBeenLastCalledWith(expect.objectContaining({
      username: null,
      password: null,
      expires_at: null,
      backup_proxy_id: null
    }))
    expect(showError).toHaveBeenLastCalledWith('duplicate proxy')
    expect(vm.showCreateModal).toBe(true)
    expect(vm.submitting).toBe(false)
    consoleError.mockRestore()
  })

  it('parses batch proxy URLs with deduplication and reports import outcomes', async () => {
    list.mockResolvedValue({ items: [], total: 0, pages: 0 })
    wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any
    await findButton(wrapper, 'admin.proxies.createProxy').trigger('click')
    await findButton(wrapper, 'admin.proxies.batchAdd').trigger('click')
    const textarea = wrapper.get('textarea')
    await textarea.setValue([
      'http://u:p@host.example:8080',
      'socks5://[2001:db8::1]:1080',
      'http://u:p@host.example:8080',
      'ftp://bad.example:21',
      'http://bad.example:70000',
      ''
    ].join('\n'))

    expect(vm.batchParseResult).toMatchObject({
      total: 5,
      valid: 2,
      invalid: 2,
      duplicate: 1
    })
    expect(vm.batchParseResult.proxies[0]).toEqual({
      protocol: 'http',
      host: 'host.example',
      port: 8080,
      username: 'u',
      password: 'p'
    })
    expect(vm.batchParseResult.proxies[1]).toEqual({
      protocol: 'socks5',
      host: '2001:db8::1',
      port: 1080,
      username: '',
      password: ''
    })

    const expectedProxies = vm.batchParseResult.proxies.map((item: Record<string, unknown>) => ({ ...item }))
    const importButton = () => wrapper.findAll('button').find(button => button.text().includes('admin.proxies.importProxies'))!
    await importButton().trigger('click')
    await flushPromises()
    expect(batchCreate).toHaveBeenCalledWith(expectedProxies)
    expect(showSuccess).toHaveBeenCalledWith('admin.proxies.batchImportSuccess:{"created":2,"skipped":1}')
    expect(vm.showCreateModal).toBe(false)

    await findButton(wrapper, 'admin.proxies.createProxy').trigger('click')
    await findButton(wrapper, 'admin.proxies.batchAdd').trigger('click')
    await wrapper.get('textarea').setValue('http://h:80')
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    batchCreate.mockResolvedValueOnce({ created: 0, skipped: 1 })
    await importButton().trigger('click')
    await flushPromises()
    expect(showInfo).toHaveBeenCalledWith('admin.proxies.batchImportAllSkipped:{"skipped":1}')
    expect(vm.showCreateModal).toBe(false)

    await findButton(wrapper, 'admin.proxies.createProxy').trigger('click')
    await findButton(wrapper, 'admin.proxies.batchAdd').trigger('click')
    await wrapper.get('textarea').setValue('http://h:80')
    batchCreate.mockRejectedValueOnce({ response: { data: { detail: 'import denied' } } })
    await importButton().trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('import denied')
    expect(vm.showCreateModal).toBe(true)
    expect(vm.submitting).toBe(false)

    batchCreate.mockReset()
    await wrapper.get('textarea').setValue('not-a-proxy')
    expect(importButton().attributes('disabled')).toBeDefined()
    consoleError.mockRestore()
  })

  it('validates edits, normalizes fallback fields and keeps the dialog open on failures', async () => {
    wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any
    await wrapper.get('[data-test="row-9"]').findAll('button').find(button => button.text() === 'common.edit')!.trigger('click')
    expect(wrapper.find('#edit-proxy-form').exists()).toBe(true)
    const submitEdit = async () => {
      await wrapper.get('#edit-proxy-form').trigger('submit')
      await flushPromises()
    }

    vm.editForm.name = '   '
    await submitEdit()
    expect(showError).toHaveBeenLastCalledWith('admin.proxies.nameRequired')
    vm.editForm.name = 'Edited'
    vm.editForm.host = '  '
    await submitEdit()
    expect(showError).toHaveBeenLastCalledWith('admin.proxies.hostRequired')
    vm.editForm.host = ' edited.example '
    vm.editForm.port = 70000
    await submitEdit()
    expect(showError).toHaveBeenLastCalledWith('admin.proxies.portInvalid')
    expect(update).not.toHaveBeenCalled()

    Object.assign(vm.editForm, {
      port: 9090,
      username: '  edited-user  ',
      status: 'inactive',
      expires_at: '2027-01-02',
      fallback_mode: 'proxy',
      backup_proxy_id: 5,
      expiry_warn_days: 9,
      egress_timezone: '  Asia/Shanghai  ',
      egress_country: '  de  '
    })
    const callsBefore = list.mock.calls.length
    await submitEdit()
    expect(update).toHaveBeenCalledWith(9, expect.objectContaining({
      name: 'Edited',
      host: 'edited.example',
      port: 9090,
      username: 'edited-user',
      status: 'inactive',
      expires_at: Date.UTC(2027, 0, 2) / 1000,
      fallback_mode: 'proxy',
      backup_proxy_id: 5,
      expiry_warn_days: 9,
      egress_timezone: 'Asia/Shanghai',
      egress_country: 'DE'
    }))
    expect(update.mock.calls[0][1]).not.toHaveProperty('password')
    expect(showSuccess).toHaveBeenCalledWith('admin.proxies.proxyUpdated')
    expect(vm.showEditModal).toBe(false)
    expect(list.mock.calls.length).toBeGreaterThan(callsBefore)

    await wrapper.get('[data-test="row-9"]').findAll('button').find(button => button.text() === 'common.edit')!.trigger('click')
    vm.editForm.fallback_mode = 'none'
    vm.editForm.backup_proxy_id = 5
    update.mockRejectedValueOnce({ response: { data: { detail: 'update denied' } } })
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    await submitEdit()
    expect(update).toHaveBeenLastCalledWith(9, expect.objectContaining({ backup_proxy_id: null }))
    expect(showError).toHaveBeenLastCalledWith('update denied')
    expect(vm.showEditModal).toBe(true)
    expect(vm.submitting).toBe(false)
    consoleError.mockRestore()
  })

  it('blocks deleting in-use proxies and handles single and batch delete outcomes', async () => {
    list.mockResolvedValue({
      items: [proxy({ id: 9, account_count: 1 }), proxy({ id: 10, account_count: 0 })],
      total: 2,
      pages: 1
    })
    wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any

    vm.handleDelete(proxy({ id: 9, account_count: 1 }))
    expect(showError).toHaveBeenLastCalledWith('admin.proxies.deleteBlockedInUse')
    expect(vm.showDeleteDialog).toBe(false)

    vm.toggleSelectRow(10, { target: { checked: true } } as unknown as Event)
    vm.handleDelete(proxy({ id: 10, account_count: 0 }))
    expect(vm.showDeleteDialog).toBe(true)
    await wrapper.vm.$nextTick()
    await wrapper.get('[data-test="confirm-ok"]').trigger('click')
    await flushPromises()
    expect(remove).toHaveBeenCalledWith(10)
    expect(showSuccess).toHaveBeenLastCalledWith('admin.proxies.proxyDeleted')
    expect(vm.showDeleteDialog).toBe(false)
    expect([...vm.selectedProxyIds]).toEqual([])

    vm.toggleSelectRow(9, { target: { checked: true } } as unknown as Event)
    vm.handleDelete(proxy({ id: 9, account_count: 0 }))
    remove.mockRejectedValueOnce({ response: { data: { detail: 'delete denied' } } })
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    await wrapper.vm.$nextTick()
    await wrapper.get('[data-test="confirm-ok"]').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('delete denied')
    expect(vm.showDeleteDialog).toBe(true)
    consoleError.mockRestore()
    vm.showDeleteDialog = false

    batchDelete.mockResolvedValueOnce({ deleted_ids: [], skipped: [{ id: 9, reason: 'in_use' }] })
    vm.openBatchDelete()
    expect(vm.showBatchDeleteDialog).toBe(true)
    await wrapper.vm.$nextTick()
    await wrapper.get('[data-test="confirm-ok"]').trigger('click')
    await flushPromises()
    expect(showInfo).toHaveBeenLastCalledWith('admin.proxies.batchDeleteSkipped:{"skipped":1}')
    expect([...vm.selectedProxyIds]).toEqual([9])
    expect(vm.showBatchDeleteDialog).toBe(false)
  })

  it('batch tests and batch-checks all pages when no rows are selected', async () => {
    const p1 = proxy({ id: 1 })
    const p2 = proxy({ id: 2 })
    list.mockImplementation(async (page: number, pageSize: number) => {
      if (pageSize === 200) {
        if (page === 2) return { items: [p2], total: 2, pages: 2 }
        return { items: [p1], total: 2, pages: 2 }
      }
      return { items: [p1], total: 1, pages: 1 }
    })
    wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any

    testProxy.mockResolvedValue({ success: true, latency_ms: 15 })
    await findButton(wrapper, 'admin.proxies.testConnection').trigger('click')
    await flushPromises()
    expect(testProxy.mock.calls.map(call => call[0]).sort()).toEqual([1, 2])
    expect(showSuccess).toHaveBeenLastCalledWith('admin.proxies.batchTestDone:{"count":2}')
    expect(vm.batchTesting).toBe(false)

    list.mockResolvedValue({ items: [], total: 0, pages: 0 })
    wrapper.unmount()
    wrapper = mountView()
    await flushPromises()
    const emptyVm = wrapper.vm as any
    await findButton(wrapper, 'admin.proxies.testConnection').trigger('click')
    await flushPromises()
    expect(showInfo).toHaveBeenLastCalledWith('admin.proxies.batchTestEmpty')
    expect(emptyVm.batchTesting).toBe(false)
  })

  it('batch quality checks selected proxies and counts every outcome including failures', async () => {
    list.mockResolvedValue({
      items: [1, 2, 3, 4, 5].map(id => proxy({ id, name: `proxy-${id}` })),
      total: 5,
      pages: 1
    })
    const quality = (overrides: Record<string, unknown>) => ({
      score: 90,
      grade: 'A',
      summary: 'result',
      challenge_count: 0,
      failed_count: 0,
      warn_count: 0,
      items: [],
      checked_at: '2026-10-01T00:00:00Z',
      ...overrides
    })
    checkProxyQuality.mockImplementation(async (id: number) => {
      if (id === 1) throw new Error('probe failed')
      if (id === 2) return quality({ challenge_count: 1 })
      if (id === 3) return quality({ failed_count: 1 })
      if (id === 4) return quality({ warn_count: 1 })
      return quality({})
    })
    wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any
    await wrapper.get('[data-test="row-1"] [data-test="cell-select"] input[type="checkbox"]').setValue(true)
    await wrapper.get('[data-test="row-2"] [data-test="cell-select"] input[type="checkbox"]').setValue(true)
    // select remaining via header select to cover bulk selection as well
    const headerSelect = wrapper.get('input[type="checkbox"]')
    await headerSelect.setValue(true)
    await flushPromises()
    expect(vm.selectedCount).toBe(5)

    await findButton(wrapper, 'admin.proxies.batchQualityCheck').trigger('click')
    await flushPromises()
    expect(checkProxyQuality).toHaveBeenCalledTimes(5)
    expect(showSuccess).toHaveBeenLastCalledWith(
      'admin.proxies.batchQualityDone:{"count":5,"healthy":1,"warn":1,"challenge":1,"failed":2}'
    )
    expect(vm.batchQualityChecking).toBe(false)
  })

  it('exports selected or filtered proxies once and reports failures', async () => {
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    URL.createObjectURL = vi.fn(() => 'blob:proxy-export')
    URL.revokeObjectURL = vi.fn()
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    try {
      wrapper = mountView()
      await flushPromises()
      const vm = wrapper.vm as any
      vm.toggleSelectRow(9, { target: { checked: true } } as unknown as Event)
      await wrapper.vm.$nextTick()
      await wrapper.findAll('button').find(button => button.text().includes('admin.proxies.dataExportSelected'))!.trigger('click')
      expect(vm.showExportDataDialog).toBe(true)
      await wrapper.get('[data-test="confirm-ok"]').trigger('click')
      await flushPromises()
      expect(exportData).toHaveBeenCalledWith({ ids: [9] })
      expect(clickSpy).toHaveBeenCalled()
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:proxy-export')
      expect(showSuccess).toHaveBeenLastCalledWith('admin.proxies.dataExported')
      expect(vm.showExportDataDialog).toBe(false)

      vm.selectedProxyIds.clear()
      vm.filters.protocol = 'socks5'
      vm.searchQuery = '  host  '
      await wrapper.vm.$nextTick()
      await wrapper.findAll('button').find(button => button.text() === 'admin.proxies.dataExport')!.trigger('click')
      await wrapper.get('[data-test="confirm-ok"]').trigger('click')
      await flushPromises()
      expect(exportData).toHaveBeenLastCalledWith({
        filters: { protocol: 'socks5', status: undefined, search: 'host', sort_by: 'id', sort_order: 'desc' }
      })

      let rejectExport!: (error: unknown) => void
      exportData.mockReturnValueOnce(new Promise((_, reject) => { rejectExport = reject }))
      vm.showExportDataDialog = true
      const first = vm.handleExportData()
      await vm.handleExportData()
      expect(exportData).toHaveBeenCalledTimes(3)
      rejectExport(new Error('export failed'))
      await first
      expect(showError).toHaveBeenLastCalledWith('export failed')
      expect(vm.exportingData).toBe(false)
      expect(vm.showExportDataDialog).toBe(false)
    } finally {
      URL.createObjectURL = originalCreate
      URL.revokeObjectURL = originalRevoke
      clickSpy.mockRestore()
    }
  })

  it('opens the proxy accounts modal and resets state after failures', async () => {
    list.mockResolvedValue({ items: [proxy({ account_count: 2 })], total: 1, pages: 1 })
    getProxyAccounts.mockResolvedValue([{ id: 1, name: 'acc' }])
    wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any
    await wrapper.get('[data-test="row-9"] [data-test="cell-account_count"]').findAll('button').find(button => button.text().includes('admin.groups.accountsCount'))!.trigger('click')
    await flushPromises()
    expect(getProxyAccounts).toHaveBeenCalledWith(9)
    expect(vm.showAccountsModal).toBe(true)
    expect(vm.proxyAccounts).toEqual([{ id: 1, name: 'acc' }])
    expect(vm.accountsLoading).toBe(false)
    vm.closeAccountsModal()
    expect(vm.showAccountsModal).toBe(false)
    expect(vm.proxyAccounts).toEqual([])

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    getProxyAccounts.mockRejectedValueOnce({ response: { data: { detail: 'accounts unavailable' } } })
    await vm.openAccountsModal(proxy({ id: 9, account_count: 2 }))
    expect(showError).toHaveBeenLastCalledWith('accounts unavailable')
    expect(vm.accountsLoading).toBe(false)
    consoleError.mockRestore()
  })
})

describe('admin ProxiesView helper and pagination coverage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    list.mockResolvedValue({ items: [proxy()], total: 1, pages: 1 })
    getAllWithCount.mockResolvedValue([proxy({ id: 5, name: 'Backup', host: 'backup.example', port: 1080 })])
    showError.mockReset()
  })
  afterEach(() => {
    wrapper?.unmount()
    vi.restoreAllMocks()
  })

  it('covers filtering, pagination, sorting, import callbacks, abort handling and record helpers', async () => {
    wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any

    expect(vm.isAbortError(null)).toBe(false)
    expect(vm.isAbortError({ name: 'AbortError' })).toBe(true)
    expect(vm.isAbortError({ code: 'ERR_CANCELED' })).toBe(true)
    expect(vm.isAbortError(new Error('other'))).toBe(false)

    list.mockClear()
    vm.pagination.page = 3
    vm.handlePageSizeChange(50)
    expect(vm.pagination.page).toBe(1)
    expect(vm.pagination.page_size).toBe(50)
    await flushPromises()
    expect(list).toHaveBeenCalled()
    list.mockClear()
    vm.handlePageChange(2)
    expect(vm.pagination.page).toBe(2)
    vm.handleSort('name', 'desc')
    expect(vm.sortState).toEqual({ sort_by: 'name', sort_order: 'desc' })
    expect(vm.pagination.page).toBe(1)
    await flushPromises()
    expect(list).toHaveBeenCalled()

    vm.showImportData = true
    list.mockClear()
    vm.handleDataImported()
    expect(vm.showImportData).toBe(false)
    await flushPromises()
    expect(list).toHaveBeenCalled()

    expect(vm.formatLocation({ country: 'US', city: 'NYC' })).toBe('US · NYC')
    expect(vm.formatLocation({ country: 'US' })).toBe('US')
    expect(vm.formatLocation({})).toBe('')
    expect(vm.flagUrl('US')).toBe('https://unpkg.com/flag-icons/flags/4x3/us.svg')
    expect(vm.qualityStatusClass('pass')).toBe('badge-success')
    expect(vm.qualityStatusClass('warn')).toBe('badge-warning')
    expect(vm.qualityStatusClass('challenge')).toBe('badge-danger')
    expect(vm.qualityStatusClass('unknown')).toBe('badge-danger')
    expect(vm.qualityStatusLabel('pass')).toBe('admin.proxies.qualityStatusPass')
    expect(vm.qualityStatusLabel('warn')).toBe('admin.proxies.qualityStatusWarn')
    expect(vm.qualityStatusLabel('challenge')).toBe('admin.proxies.qualityStatusChallenge')
    expect(vm.qualityStatusLabel('failed')).toBe('admin.proxies.qualityStatusFail')
    expect(vm.qualityOverallClass('healthy')).toBe('badge-success')
    expect(vm.qualityOverallClass('warn')).toBe('badge-warning')
    expect(vm.qualityOverallClass('challenge')).toBe('badge-danger')
    expect(vm.qualityOverallClass(undefined)).toBe('badge-danger')
    expect(vm.qualityOverallLabel('healthy')).toBe('admin.proxies.qualityStatusHealthy')
    expect(vm.qualityOverallLabel('warn')).toBe('admin.proxies.qualityStatusWarn')
    expect(vm.qualityOverallLabel('challenge')).toBe('admin.proxies.qualityStatusChallenge')
    expect(vm.qualityOverallLabel(undefined)).toBe('admin.proxies.qualityStatusFail')

    const future = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10)
    expect(vm.expiryLabel(proxy({ expires_at: future, status: 'active' }))).toContain('admin.proxies.')
    expect(vm.expiryBadgeClass(proxy({ expires_at: future, status: 'active' }))).toContain('badge')
    expect(vm.addDaysToBase('', null)).toBe('')
    expect(vm.addDaysToBase('', 0)).toBe('')
    expect(vm.addDaysToBase('2026-01-01', 7)).toBe('2026-01-08')
    expect(vm.daysFromBase('2026-01-01', '')).toBeNull()
    expect(vm.daysFromBase('2026-01-01', '2026-01-08')).toBe(7)
    vm.createForm.expires_at = ''
    vm.createExpiresDays = 30
    expect(vm.createForm.expires_at).not.toBe('')
    vm.createExpiresDays = null
    expect(vm.createForm.expires_at).toBe('')
    vm.editingProxy = { created_at: '2026-01-01T10:00:00Z' }
    vm.editForm.expires_at = ''
    vm.editExpiresDays = 30
    expect(vm.editForm.expires_at).toBe('2026-01-31')

    vm.showQualityReportDialog = true
    vm.qualityReportProxy = proxy()
    vm.qualityReport = { score: 100 }
    vm.closeQualityReportDialog()
    expect(vm.showQualityReportDialog).toBe(false)
    expect(vm.qualityReportProxy).toBeNull()
    expect(vm.qualityReport).toBeNull()

    await vm.loadBackupProxyOptions()
    expect(vm.backupProxyOptions(5)).toEqual([])
    expect(vm.backupProxyOptions()).toEqual([{ label: 'Backup (backup.example:1080)', value: 5 }])
    vm.applyQualityResult(999, { score: 100, grade: 'A', summary: 'ok', checked_at: 'now', items: [], challenge_count: 0, failed_count: 0, warn_count: 0 })
    vm.proxies = [proxy({ id: 9 })]
    vm.applyQualityResult(9, { score: 80, grade: 'B', summary: 'warn', checked_at: 'now', items: [], challenge_count: 0, failed_count: 0, warn_count: 1 } as never)
    expect(vm.proxies[0].quality_status).toBe('warn')

    showError.mockClear()
    list.mockRejectedValueOnce({ name: 'AbortError' })
    await vm.loadProxies()
    expect(showError).not.toHaveBeenCalled()
    list.mockRejectedValueOnce(new Error('proxy load failed'))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    await vm.loadProxies()
    expect(showError).toHaveBeenCalledWith('admin.proxies.failedToLoad')
    consoleError.mockRestore()
  })

  it('interacts with toolbar dialogs, create-form controls, checkbox stops, and import/export callbacks', async () => {
    list.mockResolvedValue({
      items: [
        proxy({ id: 1, username: 'user name', password: 'p@ss' }),
        proxy({ id: 2, username: '', password: '', account_count: 3 }),
      ],
      total: 2,
      pages: 1,
    })
    wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any

    const importButton = findButton(wrapper, 'admin.proxies.dataImport')
    await importButton.trigger('click')
    expect(vm.showImportData).toBe(true)
    const importModal = wrapper.findComponent({ name: 'ImportDataModal' })
    if (importModal.exists()) {
      importModal.vm.$emit('close')
      expect(vm.showImportData).toBe(false)
      await importButton.trigger('click')
      list.mockClear()
      importModal.vm.$emit('imported')
      await flushPromises()
      expect(vm.showImportData).toBe(false)
      expect(list).toHaveBeenCalled()
    }

    await findButton(wrapper, 'admin.proxies.dataExport').trigger('click')
    expect(vm.showExportDataDialog).toBe(true)
    await wrapper.get('[data-test="confirm-cancel"]').trigger('click')
    expect(vm.showExportDataDialog).toBe(false)

    await findButton(wrapper, 'admin.proxies.createProxy').trigger('click')
    await flushPromises()
    expect(vm.showCreateModal).toBe(true)
    const dialog = wrapper.get('[data-dialog="admin.proxies.createProxy"]')
    const tabs = dialog.findAll('button[role="tab"]')
    await tabs[1].trigger('click')
    expect(vm.createMode).toBe('batch')
    await tabs[0].trigger('click')
    expect(vm.createMode).toBe('standard')
    const form = dialog.get('#create-proxy-form')
    const textInputs = form.findAll('input[type="text"]')
    await textInputs[0].setValue('proxy form')
    await textInputs[1].setValue('proxy.example')
    const numberInputs = form.findAll('input[type="number"]')
    await numberInputs[0].setValue('8080')
    const passwordInput = form.get('input[type="password"]')
    const passwordToggle = passwordInput.element.parentElement!.querySelector('button')!
    passwordToggle.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()
    expect(vm.createPasswordVisible).toBe(true)
    expect(vm.createForm.username).toBe('')
    const preset = form.findAll('button').find(button => button.text().includes('admin.proxies.nDays'))!
    await preset.trigger('click')
    expect(vm.createForm.expires_at).not.toBe('')
    await form.trigger('submit.prevent')
    await flushPromises()
    expect(create).toHaveBeenCalled()
    expect(vm.showCreateModal).toBe(false)

    const headerCheckbox = wrapper.get('input[type="checkbox"]')
    await headerCheckbox.trigger('click')
    headerCheckbox.element.checked = true
    await headerCheckbox.trigger('change')
    await flushPromises()
    expect(vm.selectedCount).toBe(2)
    const rowCheckbox = wrapper.get('[data-test="row-1"] [data-test="cell-select"] input[type="checkbox"]')
    await rowCheckbox.trigger('click')
    rowCheckbox.element.checked = false
    await rowCheckbox.trigger('change')
    await flushPromises()
    expect(vm.selectedProxyIds.has(1)).toBe(false)

    const addressCell = wrapper.get('[data-test="cell-address"]')
    await addressCell.get('button').trigger('click')
    await flushPromises()
    expect(copyToClipboard).toHaveBeenCalled()
    await addressCell.get('button').trigger('contextmenu')
    await flushPromises()
    const menuButtons = addressCell.findAll('button')
    expect(menuButtons.length).toBeGreaterThan(1)
    await menuButtons[1].trigger('click')
    await flushPromises()
    expect(vm.copyMenuProxyId).toBeNull()

    const authCells = wrapper.findAll('[data-test="cell-auth"]')
    const toggleButton = authCells[0].get('button')
    await toggleButton.trigger('click')
    await flushPromises()
    expect(vm.visiblePasswordIds.has(1)).toBe(true)
    await toggleButton.trigger('click')
    await flushPromises()
    expect(vm.visiblePasswordIds.has(1)).toBe(false)

    const accountButton = wrapper.get('[data-test="row-2"] [data-test="cell-account_count"] button')
    await accountButton.trigger('click')
    await flushPromises()
    expect(getProxyAccounts).toHaveBeenCalledWith(2)

    vm.showDeleteDialog = true
    await flushPromises()
    await wrapper.findAll('[data-test="confirm-cancel"]')[0].trigger('click')
    expect(vm.showDeleteDialog).toBe(false)
    vm.showBatchDeleteDialog = true
    await flushPromises()
    const cancelButtons = wrapper.findAll('[data-test="confirm-cancel"]')
    await cancelButtons[cancelButtons.length - 1].trigger('click')
  })
})