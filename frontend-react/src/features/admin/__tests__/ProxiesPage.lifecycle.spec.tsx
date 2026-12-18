import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProxiesPage from '../ProxiesPage'

const api = vi.hoisted(() => ({
  list: vi.fn(), getAllWithCount: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(),
  batchDelete: vi.fn(), getProxyAccounts: vi.fn(), batchCreate: vi.fn(), exportData: vi.fn(),
  showSuccess: vi.fn(), showError: vi.fn(), showInfo: vi.fn(),
}))
vi.mock('@/api/admin', () => ({ adminAPI: { proxies: api } }))
vi.mock('@/stores/app', () => ({
  useAppStore: Object.assign((selector?: (state: typeof api) => unknown) => selector ? selector(api) : api, { getState: () => api }),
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
    await click(screen.getByText(/admin.groups.accountsCount/))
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
    await click(within(screen.getByRole('dialog', { name: 'admin.proxies.batchDelete' })).getAllByRole('button').at(-1)!)
    await waitFor(() => expect(api.batchDelete).toHaveBeenCalledWith([5]))
    expect(api.showInfo).toHaveBeenCalledWith('admin.proxies.batchDeleteSkipped')
    api.list.mockResolvedValue({ items: [proxy()], total: 1, pages: 1 })
    await click(within(document.querySelector<HTMLElement>('thead')!).getByRole('checkbox'))
    await click(screen.getByRole('button', { name: 'admin.proxies.batchDeleteAction' }))
    await click(within(screen.getByRole('dialog', { name: 'admin.proxies.batchDelete' })).getAllByRole('button').at(-1)!)
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('batch denied'))
  })
})
