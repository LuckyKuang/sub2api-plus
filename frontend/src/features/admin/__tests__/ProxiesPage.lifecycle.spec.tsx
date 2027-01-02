import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProxiesPage from '../ProxiesPage'

const api = vi.hoisted(() => ({
  list: vi.fn(), getAllWithCount: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(),
  batchDelete: vi.fn(), getProxyAccounts: vi.fn(), batchCreate: vi.fn(), exportData: vi.fn(),
  testProxy: vi.fn(), checkProxyQuality: vi.fn(),
  showSuccess: vi.fn(), showError: vi.fn(), showInfo: vi.fn(),
}))
vi.mock('@/api/admin', () => ({ adminAPI: { proxies: api } }))
vi.mock('@/stores/app', () => ({
  useAppStore: Object.assign((selector?: (state: typeof api) => unknown) => selector ? selector(api) : api, { getState: () => api }),
}))
vi.mock('@/hooks/useClipboard', () => ({
  useClipboard: () => ({
    copied: false,
    copyToClipboard: async (text: string, successMessage?: string) => {
      await navigator.clipboard.writeText(text)
      api.showSuccess(successMessage)
      return true
    },
  }),
}))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('i18next', () => ({ default: { t: (key: string) => key, resolvedLanguage: 'en', language: 'en' } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const proxy = (over: Record<string, unknown> = {}) => ({
  id: 5, name: 'Proxy A', protocol: 'http', host: 'proxy.example', port: 8080, username: '', password: '',
  status: 'active', account_count: 0, created_at: '2026-01-01T00:00:00Z', ...over,
})
const click = async (el: Element) => { await act(async () => { fireEvent.click(el) }) }
const change = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }) }) }

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.setItem('table-page-size', '10')
  api.list.mockResolvedValue({ items: [proxy()], total: 1, pages: 1 })
  api.getAllWithCount.mockResolvedValue([proxy()])
  api.create.mockResolvedValue(proxy({ id: 6 }))
  api.delete.mockResolvedValue({})
  api.batchDelete.mockResolvedValue({ deleted_ids: [5], skipped: [] })
  api.getProxyAccounts.mockResolvedValue([{ id: 1, name: 'Account', platform: 'openai' }])
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('ProxiesPage create, delete and accounts flows', () => {
  it('validates and creates a proxy through the standard form', async () => {
    render(<ProxiesPage />)
    await screen.findByText('Proxy A')
    await click(screen.getAllByRole('button', { name: 'admin.proxies.createProxy' })[0]!)
    const dialog = screen.getByRole('dialog', { name: 'admin.proxies.createProxy' })
    const form = document.getElementById('create-proxy-form') as HTMLFormElement
    fireEvent.submit(form)
    expect(api.showError).toHaveBeenCalledWith('admin.proxies.nameRequired')
    const name = within(dialog).getByPlaceholderText('admin.proxies.enterProxyName')
    await change(name, '  New proxy  ')
    fireEvent.submit(form)
    expect(api.showError).toHaveBeenCalledWith('admin.proxies.hostRequired')
    const host = within(dialog).getByPlaceholderText('admin.proxies.form.hostPlaceholder')
    await change(host, '  new.example  ')
    const port = within(dialog).getByPlaceholderText('admin.proxies.form.portPlaceholder')
    await change(port, '0')
    fireEvent.submit(form)
    expect(api.showError).toHaveBeenCalledWith('admin.proxies.portInvalid')
    await change(port, '3128')
    const authInputs = within(dialog).getAllByPlaceholderText('admin.proxies.optionalAuth')
    await change(authInputs[0]!, 'user')
    const password = authInputs[1]!
    await change(password, 'secret')
    await click(within(dialog).getByRole('button', { name: '' }))
    expect(password).toHaveAttribute('type', 'text')
    fireEvent.submit(form)
    await waitFor(() => expect(api.create).toHaveBeenCalledWith(expect.objectContaining({
      name: 'New proxy', protocol: 'http', host: 'new.example', port: 3128, username: 'user', password: 'secret',
      expires_at: null, fallback_mode: 'none', backup_proxy_id: null, egress_timezone: '', egress_country: '',
    })))
    expect(api.showSuccess).toHaveBeenCalledWith('admin.proxies.proxyCreated')
    expect(screen.queryByRole('dialog', { name: 'admin.proxies.createProxy' })).toBeNull()
    expect(api.list.mock.calls.length).toBeGreaterThan(1)
    await click(screen.getAllByRole('button', { name: 'admin.proxies.createProxy' })[0]!)
    api.create.mockRejectedValueOnce({ response: { data: { detail: 'create denied' } } })
    const dialog2 = screen.getByRole('dialog', { name: 'admin.proxies.createProxy' })
    await change(within(dialog2).getByPlaceholderText('admin.proxies.enterProxyName'), 'Fail proxy')
    await change(within(dialog2).getByPlaceholderText('admin.proxies.form.hostPlaceholder'), 'fail.example')
    await change(within(dialog2).getByPlaceholderText('admin.proxies.form.portPlaceholder'), '8080')
    fireEvent.submit(document.getElementById('create-proxy-form')!)
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('create denied'))
    expect(screen.getByRole('dialog', { name: 'admin.proxies.createProxy' })).toBeInTheDocument()
  })

  it('blocks deleting a proxy in use and deletes unused proxies after confirmation', async () => {
    api.list.mockResolvedValue({ items: [proxy({ account_count: 2 }), proxy({ id: 6, name: 'Proxy B' })], total: 2, pages: 1 })
    render(<ProxiesPage />)
    await screen.findByText('Proxy B')
    const rowA = () => screen.getByText('Proxy A').closest('tr')!
    const rowB = () => screen.getByText('Proxy B').closest('tr')!
    await click(within(rowA()).getByRole('button', { name: 'common.more' }))
    await click(await screen.findByRole('menuitem', { name: /common.delete/ }))
    expect(api.showError).toHaveBeenCalledWith('admin.proxies.deleteBlockedInUse')
    expect(screen.queryByRole('dialog', { name: 'admin.proxies.deleteProxy' })).toBeNull()
    await click(within(rowB()).getByRole('button', { name: 'common.more' }))
    await click(await screen.findByRole('menuitem', { name: /common.delete/ }))
    const dialog = screen.getByRole('dialog', { name: 'admin.proxies.deleteProxy' })
    expect(dialog).toBeInTheDocument()
    await click(within(dialog).getByRole('button', { name: 'common.cancel' }))
    expect(api.delete).not.toHaveBeenCalled()
    await click(within(rowB()).getByRole('button', { name: 'common.more' }))
    await click(await screen.findByRole('menuitem', { name: /common.delete/ }))
    await click(within(screen.getByRole('dialog', { name: 'admin.proxies.deleteProxy' })).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith(6))
    expect(api.showSuccess).toHaveBeenCalledWith('admin.proxies.proxyDeleted')
    api.delete.mockRejectedValueOnce({ response: { data: { detail: 'delete denied' } } })
    await click(within(rowB()).getByRole('button', { name: 'common.more' }))
    await click(await screen.findByRole('menuitem', { name: /common.delete/ }))
    await click(within(screen.getByRole('dialog', { name: 'admin.proxies.deleteProxy' })).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('delete denied'))
  })

  it('opens the accounts modal for in-use proxies and reports account load failures', async () => {
    api.list.mockResolvedValue({ items: [proxy({ account_count: 2 })], total: 1, pages: 1 })
    api.getProxyAccounts.mockRejectedValueOnce({ response: { data: { detail: 'accounts unavailable' } } })
    render(<ProxiesPage />)
    await screen.findByText('Proxy A')
    await click(screen.getAllByText(/admin.groups.accountsCount/)[0]!)
    await waitFor(() => expect(api.getProxyAccounts).toHaveBeenCalledWith(5))
    expect(api.showError).toHaveBeenCalledWith('accounts unavailable')
    expect(api.getProxyAccounts).toHaveBeenCalledTimes(1)
  })

  it('batch deletes selected proxies and reports skipped/info outcomes and failures', async () => {
    api.list.mockResolvedValue({ items: [proxy()], total: 1, pages: 1 })
    api.batchDelete.mockResolvedValueOnce({ deleted_ids: [], skipped: [5] }).mockRejectedValueOnce({ response: { data: { detail: 'batch denied' } } })
    render(<ProxiesPage />)
    await screen.findByText('Proxy A')
    const selectAll = within(document.querySelector<HTMLElement>('thead')!).getByRole('checkbox')
    await click(selectAll)
    await click(screen.getByRole('button', { name: 'admin.proxies.batchDeleteAction' }))
    const dialog = screen.getByRole('dialog', { name: 'admin.proxies.batchDelete' })
    await click(within(dialog).getByRole('button', { name: /common.cancel/ }))
    expect(api.batchDelete).not.toHaveBeenCalled()
    await click(screen.getByRole('button', { name: 'admin.proxies.batchDeleteAction' }))
    await click(within(screen.getByRole('dialog', { name: 'admin.proxies.batchDelete' })).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(api.batchDelete).toHaveBeenCalledWith([5]))
    expect(api.showInfo).toHaveBeenCalledWith('admin.proxies.batchDeleteSkipped')
    // Skipped proxies stay selected, so the retry keeps the same selection.
    await click(screen.getByRole('button', { name: 'admin.proxies.batchDeleteAction' }))
    await click(within(screen.getByRole('dialog', { name: 'admin.proxies.batchDelete' })).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('batch denied'))
  })
})

describe('ProxiesPage export, batch import, copy and probe branches', () => {
  it('copies full and host-only formats, exports filtered data, and reports export failures', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    api.list.mockResolvedValue({ items: [proxy({ username: 'user name', password: 'p@ss' })], total: 1, pages: 1 })
    api.exportData.mockResolvedValueOnce({ proxies: [proxy()] }).mockRejectedValueOnce(new Error('export denied'))
    const linkClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    render(<ProxiesPage />)
    await screen.findByText('Proxy A')
    await click(screen.getByTitle('admin.proxies.copyProxyUrl'))
    expect(writeText).toHaveBeenCalledWith('http://user%20name:p%40ss@proxy.example:8080')
    expect(api.showSuccess).toHaveBeenCalledWith('admin.proxies.urlCopied')
    fireEvent.contextMenu(screen.getByTitle('admin.proxies.copyProxyUrl'))
    const formats = screen.getAllByRole('button').filter((button) => button.textContent?.includes('proxy.example:8080'))
    await click(formats.at(-1)!)
    expect(writeText).toHaveBeenLastCalledWith('proxy.example:8080')

    await click(screen.getByRole('button', { name: 'admin.proxies.dataExport' }))
    let dialog = screen.getByRole('dialog', { name: 'admin.proxies.dataExport' })
    await click(within(dialog).getByRole('button', { name: 'admin.proxies.dataExportConfirm' }))
    await waitFor(() => expect(api.exportData).toHaveBeenCalledWith({ filters: expect.objectContaining({ protocol: undefined, status: undefined, search: undefined }) }))
    expect(api.showSuccess).toHaveBeenCalledWith('admin.proxies.dataExported')
    expect(linkClick).toHaveBeenCalled()

    await click(screen.getByRole('button', { name: 'admin.proxies.dataExport' }))
    dialog = screen.getByRole('dialog', { name: 'admin.proxies.dataExport' })
    await click(within(dialog).getByRole('button', { name: 'admin.proxies.dataExportConfirm' }))
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('export denied'))
    linkClick.mockRestore()
  })

  it('parses batch proxy lines, imports valid proxies and reports skipped/failed imports', async () => {
    const user = userEvent.setup()
    api.batchCreate.mockResolvedValueOnce({ created: 2, skipped: 1 }).mockResolvedValueOnce({ created: 0, skipped: 2 }).mockRejectedValueOnce({ response: { data: { detail: 'import denied' } } })
    render(<ProxiesPage />)
    await screen.findByText('Proxy A')
    await user.click(screen.getAllByRole('button', { name: 'admin.proxies.createProxy' })[0]!)
    await screen.findByRole('dialog', { name: 'admin.proxies.createProxy' })
    await user.click(screen.getByRole('tab', { name: 'admin.proxies.batchAdd' }))
    const input = screen.getByPlaceholderText('admin.proxies.batchInputPlaceholder')
    await user.click(input)
    await user.paste(['http://a.example:8080', 'https://u:p@b.example:8443', 'bad line', 'http://a.example:8080'].join('\n'))
    fireEvent.input(input)
    expect(await screen.findByText('admin.proxies.parsedCount')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'admin.proxies.importProxies' }))
    await waitFor(() => expect(api.batchCreate).toHaveBeenCalledWith([expect.objectContaining({ host: 'a.example', port: 8080 }), expect.objectContaining({ host: 'b.example', username: 'u', password: 'p', port: 8443 })]))
    expect(api.showSuccess).toHaveBeenCalledWith('admin.proxies.batchImportSuccess')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'admin.proxies.createProxy' })).toBeNull())

    await user.click(screen.getAllByRole('button', { name: 'admin.proxies.createProxy' })[0]!)
    await user.click(screen.getByRole('tab', { name: 'admin.proxies.batchAdd' }))
    const input2 = screen.getByPlaceholderText('admin.proxies.batchInputPlaceholder')
    await user.click(input2)
    await user.paste('http://c.example:3128')
    fireEvent.input(input2)
    expect(await screen.findByText('admin.proxies.parsedCount')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'admin.proxies.importProxies' }))
    await waitFor(() => expect(api.showInfo).toHaveBeenCalledWith('admin.proxies.batchImportAllSkipped'))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'admin.proxies.createProxy' })).toBeNull())

    await user.click(screen.getAllByRole('button', { name: 'admin.proxies.createProxy' })[0]!)
    await user.click(screen.getByRole('tab', { name: 'admin.proxies.batchAdd' }))
    const input3 = screen.getByPlaceholderText('admin.proxies.batchInputPlaceholder')
    await user.click(input3)
    await user.paste('http://d.example:3128')
    fireEvent.input(input3)
    expect(await screen.findByText('admin.proxies.parsedCount')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'admin.proxies.importProxies' }))
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('import denied'))
    expect(screen.getByRole('dialog', { name: 'admin.proxies.createProxy' })).toBeInTheDocument()
  })

  it('runs connectivity and quality probes with report statuses and batch summaries', async () => {
    api.list.mockResolvedValue({ items: [proxy(), proxy({ id: 6, name: 'Proxy B', host: 'proxy2.example' })], total: 2, pages: 1 })
    api.testProxy.mockResolvedValue({ success: true, latency_ms: undefined, message: 'ok' })
    api.checkProxyQuality.mockImplementation(async (id: number) => ({
      success: true, message: 'checked', country: 'US', country_code: 'US', latency_ms: 23, base_latency_ms: 25,
      score: 88, grade: 'B', summary: 'quality summary', checked_at: 100,
      challenge_count: id === 5 ? 1 : 0, failed_count: 0, warn_count: id === 6 ? 1 : 0,
      exit_ip: '1.2.3.4',
      items: [
        { target: 'base_connectivity', status: 'pass', latency_ms: 25, http_status: 204, message: 'ok', cf_ray: 'ray-1' },
        { target: 'chat_completions', status: 'warn', latency_ms: 40, http_status: 200, message: 'slow' },
      ],
    }))
    render(<ProxiesPage />)
    await screen.findByText('Proxy A')
    await click(within(screen.getByText('Proxy A').closest('tr')!).getByRole('button', { name: 'admin.proxies.testConnection' }))
    await waitFor(() => expect(api.showSuccess).toHaveBeenCalledWith('admin.proxies.proxyWorking'))
    await click(within(screen.getByText('Proxy A').closest('tr')!).getByRole('button', { name: 'common.more' }))
    await click(await screen.findByRole('menuitem', { name: 'admin.proxies.qualityCheck' }))
    const report = await screen.findByRole('dialog', { name: 'admin.proxies.qualityReportTitle' })
    expect(within(report).getByText('quality summary')).toBeInTheDocument()
    expect(within(report).getByText('admin.proxies.qualityStatusPass')).toBeInTheDocument()
    expect(within(report).getByText('admin.proxies.qualityStatusWarn')).toBeInTheDocument()
    expect(within(report).getByText(/cf-ray: ray-1/)).toBeInTheDocument()
    await click(within(report).getByRole('button', { name: 'common.close' }))

    await click(within(document.querySelector<HTMLElement>('thead')!).getByRole('checkbox'))
    await click(screen.getAllByRole('button', { name: 'admin.proxies.testConnection' })[0]!)
    await waitFor(() => expect(api.testProxy).toHaveBeenCalledTimes(3))
    await click(screen.getAllByRole('button', { name: 'admin.proxies.batchQualityCheck' })[0]!)
    await waitFor(() => expect(api.showSuccess).toHaveBeenCalledWith('admin.proxies.batchQualityDone'))
    expect(screen.getByText('Proxy B')).toBeInTheDocument()
  })

  it('persists expiry presets, backup proxy and egress settings when creating a proxy', async () => {
    api.list.mockResolvedValue({ items: [proxy()], total: 1, pages: 1 })
    api.getAllWithCount.mockResolvedValue([proxy()])
    render(<ProxiesPage />)
    await screen.findByText('Proxy A')
    await click(screen.getAllByRole('button', { name: 'admin.proxies.createProxy' })[0]!)
    const dialog = screen.getByRole('dialog', { name: 'admin.proxies.createProxy' })
    await change(within(dialog).getByPlaceholderText('admin.proxies.enterProxyName'), 'Backup proxy')
    await change(within(dialog).getByPlaceholderText('admin.proxies.form.hostPlaceholder'), 'new.example')
    await change(within(dialog).getByPlaceholderText('admin.proxies.form.portPlaceholder'), '3128')
    const presets = within(dialog).getAllByRole('button', { name: 'admin.proxies.nDays' })
    await click(presets[1]!)
    const expiryDays = within(dialog).getByPlaceholderText('admin.proxies.expiryDaysPlaceholder')
    expect(expiryDays).toHaveValue(30)
    await change(expiryDays, '5')
    expect(expiryDays).toHaveValue(5)

    let combos = within(dialog).getAllByRole('combobox')
    await click(combos[1]!)
    await click(await screen.findByRole('option', { name: 'admin.proxies.fallbackProxy' }))
    combos = within(dialog).getAllByRole('combobox')
    await click(combos[2]!)
    await click(await screen.findByRole('option', { name: /Proxy A \(proxy\.example:8080\)/ }))
    await click(within(dialog).getAllByRole('combobox')[3]!)
    const tzOptions = Array.from(document.querySelectorAll('.select-option'))
    await click(tzOptions.find(option => option.textContent?.includes(') UTC'))!)
    await click(within(dialog).getAllByRole('combobox')[4]!)
    const countryOptions = Array.from(document.querySelectorAll('.select-option'))
    await click(countryOptions.find(option => option.textContent?.includes('China'))!)
    fireEvent.submit(document.getElementById('create-proxy-form')!)
    await waitFor(() => expect(api.create).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Backup proxy', host: 'new.example', port: 3128,
      expires_at: expect.any(Number),
      fallback_mode: 'proxy', backup_proxy_id: 5, egress_timezone: 'UTC', egress_country: 'CN',
    })))
  })

  it('changes page size, closes the accounts modal and edits expiry/backup settings', async () => {
    api.list.mockResolvedValue({ items: [
      proxy({ id: 5, account_count: 2, fallback_mode: 'proxy', backup_proxy_id: 6, expires_at: '2030-01-01T00:00:00Z' }),
      proxy({ id: 6, name: 'Proxy B', host: 'proxy2.example' }),
    ], total: 45, pages: 5 })
    api.getAllWithCount.mockResolvedValue([proxy({ id: 5 }), proxy({ id: 6, name: 'Proxy B', host: 'proxy2.example' })])
    api.update.mockResolvedValue(proxy())
    render(<ProxiesPage />)
    await screen.findByText('Proxy A')
    await click(screen.getByRole('combobox', { name: 'pagination.perPage' }))
    await click(await screen.findByRole('option', { name: '50' }))
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith(1, 50, expect.any(Object), expect.anything()))

    await click(screen.getAllByText(/admin.groups.accountsCount/)[0]!)
    await waitFor(() => expect(api.getProxyAccounts).toHaveBeenCalledWith(5))
    const accountsDialog = await screen.findByRole('dialog', { name: 'admin.proxies.accountsTitle' })
    expect(within(accountsDialog).getByText('Account')).toBeInTheDocument()
    await click(within(accountsDialog).getByRole('button', { name: 'common.close' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'admin.proxies.accountsTitle' })).not.toBeInTheDocument())

    const row = screen.getByText('Proxy A').closest('tr')!
    await click(within(row).getByRole('button', { name: 'common.edit' }))
    const dialog = screen.getByRole('dialog', { name: 'admin.proxies.editProxy' })
    const combos = within(dialog).getAllByRole('combobox')
    await click(combos[combos.length - 3]!)
    const backupOptions = await screen.findAllByRole('option')
    expect(backupOptions.some(option => option.textContent?.includes('Proxy A'))).toBe(false)
    await click(backupOptions.find(option => option.textContent?.includes('Proxy B'))!)
    const presets = within(dialog).getAllByRole('button', { name: 'admin.proxies.nDays' })
    await click(presets[0]!)
    const expiryDays = within(dialog).getByPlaceholderText('admin.proxies.expiryDaysPlaceholder')
    expect(expiryDays).toHaveValue(7)
    await change(expiryDays, '15')
    expect(expiryDays).toHaveValue(15)
    fireEvent.submit(document.getElementById('edit-proxy-form')!)
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(5, expect.objectContaining({
      fallback_mode: 'proxy', backup_proxy_id: 6, expires_at: expect.any(Number),
    })))
  })

  // Partial deletion: skipped proxies stay selected and only acknowledged IDs leave the list.
  it('keeps skipped proxies selected and removes only acknowledged deletions', async () => {
    api.list.mockResolvedValueOnce({ items: [
      proxy({ id: 9, name: 'deleted proxy', host: 'one.example' }),
      proxy({ id: 10, name: 'in-use proxy', host: 'two.example', account_count: 1 }),
    ], total: 2, pages: 1 }).mockResolvedValue({ items: [proxy({ id: 10, name: 'in-use proxy', host: 'two.example', account_count: 1 })], total: 1, pages: 1 })
    api.batchDelete.mockResolvedValueOnce({ deleted_ids: [9], skipped: [{ id: 10, reason: 'in_use' }] })
    render(<ProxiesPage />)
    await screen.findByText('deleted proxy')
    await click(screen.getByText('deleted proxy').closest('tr')!.querySelector('input[type="checkbox"]')!)
    await click(screen.getByText('in-use proxy').closest('tr')!.querySelector('input[type="checkbox"]')!)
    await click(screen.getByRole('button', { name: 'admin.proxies.batchDeleteAction' }))
    await click(within(screen.getByRole('dialog', { name: 'admin.proxies.batchDelete' })).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(api.batchDelete).toHaveBeenCalledWith([9, 10]))
    await waitFor(() => expect(api.showSuccess).toHaveBeenCalledWith('admin.proxies.batchDeleteDone'))
    expect(await screen.findByText('in-use proxy')).toBeInTheDocument()
    expect(screen.queryByText('deleted proxy')).not.toBeInTheDocument()
    expect(within(screen.getByText('in-use proxy').closest('tr')!).getByRole('checkbox')).toBeChecked()
  })

  // Duplicate/failure: only one batch delete can be pending; failure retains selection and dialog.
  it('blocks duplicate batch deletion and preserves selection when the request fails', async () => {
    const toast = api.showError
    let rejectBatch!: (error: unknown) => void
    api.batchDelete.mockReturnValueOnce(new Promise((_, reject) => { rejectBatch = reject }))
    render(<ProxiesPage />)
    await screen.findByText('Proxy A')
    const row = screen.getByText('Proxy A').closest('tr')!
    await click(row.querySelector('input[type="checkbox"]')!)
    await click(screen.getByRole('button', { name: 'admin.proxies.batchDeleteAction' }))
    const dialog = screen.getByRole('dialog', { name: 'admin.proxies.batchDelete' })
    const confirm = within(dialog).getByRole('button', { name: 'common.delete' })
    await click(confirm)
    await click(confirm)
    expect(api.batchDelete).toHaveBeenCalledOnce()
    await act(async () => { rejectBatch({ response: { data: { detail: 'delete denied' } } }); await Promise.resolve() })
    expect(toast).toHaveBeenCalledWith('delete denied')
    expect(api.showSuccess).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'admin.proxies.batchDelete' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'admin.proxies.batchDeleteAction' })).toBeEnabled()
    expect(api.list).toHaveBeenCalledTimes(1)
  })

  // Export: selected IDs are exported once and failures restore the dialog state.
  it('exports selected proxies once and reports failures without duplicate requests', async () => {
    let rejectExport!: (error: unknown) => void
    api.exportData.mockReturnValueOnce(new Promise((_, reject) => { rejectExport = reject }))
    const linkClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    render(<ProxiesPage />)
    await screen.findByText('Proxy A')
    const row = screen.getByText('Proxy A').closest('tr')!
    await click(row.querySelector('input[type="checkbox"]')!)
    const bulkBar = document.querySelector<HTMLElement>('[data-test="proxies-bulk-actions"]')!
    expect(bulkBar).toHaveTextContent('admin.proxies.bulkSelected')
    await click(within(bulkBar).getByRole('button', { name: 'common.clearSelection' }))
    expect(document.querySelector('[data-test="proxies-bulk-actions"]')).toBeNull()
    await click(row.querySelector('input[type="checkbox"]')!)
    await click(screen.getByRole('button', { name: 'admin.proxies.dataExportSelected' }))
    const dialog = screen.getByRole('dialog', { name: 'admin.proxies.dataExport' })
    const confirm = within(dialog).getByRole('button', { name: 'admin.proxies.dataExportConfirm' })
    await click(confirm)
    await click(confirm)
    expect(api.exportData).toHaveBeenCalledOnce()
    expect(api.exportData).toHaveBeenCalledWith({ ids: [5] })
    await act(async () => { rejectExport(new Error('export failed')); await Promise.resolve() })
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('export failed'))
    expect(linkClick).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog', { name: 'admin.proxies.dataExport' })).toBeNull()
    linkClick.mockRestore()
  })

  // Copy/credentials: encoded URL variants, every context format and credential reveal stay scoped to the row.
  it('copies encoded URLs for auth, password-only and unauthenticated proxies and exposes every context format', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    api.list.mockResolvedValue({ items: [
      proxy({ id: 1, name: 'User only', username: 'only-user', password: '' }),
      proxy({ id: 2, name: 'Pass only', username: '', password: 'only-pass' }),
      proxy({ id: 3, name: 'No auth', username: '', password: '' }),
      proxy({ id: 4, name: 'Both', username: 'user name', password: 'p@ss' }),
    ], total: 4, pages: 1 })
    render(<ProxiesPage />)
    await screen.findByText('Both')
    const copyInRow = (name: string) => screen.getByText(name).closest('tr')!.querySelector<HTMLElement>('button[title="admin.proxies.copyProxyUrl"]')!
    await click(copyInRow('User only'))
    expect(writeText).toHaveBeenLastCalledWith('http://only-user@proxy.example:8080')
    await click(copyInRow('Pass only'))
    expect(writeText).toHaveBeenLastCalledWith('http://:only-pass@proxy.example:8080')
    await click(copyInRow('No auth'))
    expect(writeText).toHaveBeenLastCalledWith('http://proxy.example:8080')

    fireEvent.contextMenu(copyInRow('Both'))
    const formatTexts = screen.getAllByRole('button').map(button => button.textContent?.trim()).filter(text => text?.includes('proxy.example:8080'))
    expect(formatTexts).toEqual(expect.arrayContaining([
      'http://user%20name:p%40ss@proxy.example:8080',
      'user%20name:p%40ss@proxy.example:8080',
      'proxy.example:8080',
    ]))
    const withoutProtocol = screen.getAllByRole('button').find(button => button.textContent?.trim() === 'user%20name:p%40ss@proxy.example:8080')!
    await click(withoutProtocol)
    expect(writeText).toHaveBeenLastCalledWith('user%20name:p%40ss@proxy.example:8080')
    expect(screen.queryByRole('button', { name: 'user%20name:p%40ss@proxy.example:8080' })).not.toBeInTheDocument()
    fireEvent.contextMenu(copyInRow('Both'))
    expect(screen.getByRole('button', { name: 'user%20name:p%40ss@proxy.example:8080' })).toBeInTheDocument()
    fireEvent.contextMenu(copyInRow('Both'))
    expect(screen.queryByRole('button', { name: 'user%20name:p%40ss@proxy.example:8080' })).not.toBeInTheDocument()

    const authCell = screen.getByText('Both').closest('tr')!.querySelector<HTMLElement>('[data-field="auth"]')!
    expect(within(authCell).getByText('••••••')).toBeInTheDocument()
    expect(within(authCell).queryByText('p@ss')).not.toBeInTheDocument()
    await click(within(authCell).getByRole('button'))
    expect(within(authCell).getByText('p@ss')).toBeInTheDocument()
  })
})
