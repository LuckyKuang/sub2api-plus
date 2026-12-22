import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProxiesPage from '../ProxiesPage'

const api = vi.hoisted(() => ({ list: vi.fn(), getAllWithCount: vi.fn(), batchCreate: vi.fn() }))
const toast = vi.hoisted(() => {
  const success = vi.fn()
  const error = vi.fn()
  const info = vi.fn()
  return { success, error, info, showSuccess: success, showError: error, showInfo: info }
})
vi.mock('@/api/admin', () => ({ adminAPI: { proxies: api } }))
vi.mock('@/stores/app', () => ({
  useAppStore: Object.assign((selector?: (state: typeof toast) => unknown) => selector ? selector(toast) : toast, { getState: () => toast }),
}))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('i18next', () => ({ default: { t: (key: string) => key, resolvedLanguage: 'en', language: 'en' } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

beforeEach(() => {
  vi.clearAllMocks()
  api.list.mockResolvedValue({ items: [], total: 0, pages: 0 })
  api.getAllWithCount.mockResolvedValue([])
  api.batchCreate.mockResolvedValue({ created: 1, skipped: 0 })
})

async function openBatchImport() {
  const user = userEvent.setup()
  render(<ProxiesPage />)
  await screen.findByText('admin.proxies.noProxiesYet')
  fireEvent.click(screen.getAllByRole('button', { name: 'admin.proxies.createProxy' })[0]!)
  const dialog = await screen.findByRole('dialog', { name: 'admin.proxies.createProxy' })
  fireEvent.click(screen.getByRole('tab', { name: 'admin.proxies.batchAdd' }))
  return { dialog, input: screen.getByPlaceholderText('admin.proxies.batchInputPlaceholder') as HTMLTextAreaElement, user }
}

describe('proxy batch URL parsing (IPv6 support)', () => {
  // Exercise parsing through the visible import form, not the private parser or
  // its implementation regex. Invalid input must never become a write.
  it.each([
    ['socks5://[2001:db8::1]:1080', true],
    ['socks5h://[2001:db8::1]:1080', true],
    ['http://[::1]:8080', true],
    ['socks5://user:pass@[2001:db8::1]:1080', true],
    ['socks5://proxy.example.com:1080', true],
    ['http://192.168.1.1:8080', true],
    ['socks5://user:pass@proxy.example.com:1080', true],
    ['socks5://2001:db8::1:1080', false],
    ['ftp://example.com:21', false],
    ['socks5://example.com:port', false],
  ])('%s => %s', async (line, valid) => {
    const { input, user } = await openBatchImport()
    await user.click(input)
    await user.paste(line)
    fireEvent.input(input)
    expect(input).toHaveValue(line)
    if (valid) {
      expect(await screen.findByText('admin.proxies.parsedCount')).toBeVisible()
      expect(screen.queryByText('admin.proxies.invalidCount')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'admin.proxies.importProxies' })).toBeEnabled()
    } else {
      expect(await screen.findByText('admin.proxies.invalidCount')).toBeVisible()
      expect(screen.getByRole('button', { name: 'admin.proxies.importProxies' })).toBeDisabled()
    }
    expect(api.batchCreate).not.toHaveBeenCalled()
  })

  it('submits an unbracketed IPv6 host with trimmed credentials and numeric port', async () => {
    const { input, user } = await openBatchImport()
    await user.click(input)
    await user.paste('socks5:// user : pass @[2001:db8::1]:1080')
    fireEvent.input(input)
    expect(await screen.findByText('admin.proxies.parsedCount')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'admin.proxies.importProxies' }))
    await waitFor(() => expect(api.batchCreate).toHaveBeenCalledWith([
      { protocol: 'socks5', host: '2001:db8::1', port: 1080, username: 'user', password: 'pass' },
    ]))
  })

  it.each(['0', '65536'])('rejects out-of-range port %s', async port => {
    const { input, user } = await openBatchImport()
    await user.click(input)
    await user.paste(`http://[::1]:${port}`)
    fireEvent.input(input)
    expect(await screen.findByText('admin.proxies.invalidCount')).toBeVisible()
    expect(screen.getByRole('button', { name: 'admin.proxies.importProxies' })).toBeDisabled()
    expect(api.batchCreate).not.toHaveBeenCalled()
  })

  it('counts duplicate URLs once and does not submit them twice', async () => {
    const { input, user } = await openBatchImport()
    await user.click(input)
    await user.paste('socks5://[2001:db8::1]:1080\nsocks5://[2001:db8::1]:1080')
    fireEvent.input(input)
    expect(await screen.findByText('admin.proxies.duplicateCount')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'admin.proxies.importProxies' }))
    await waitFor(() => expect(api.batchCreate).toHaveBeenCalledTimes(1))
    expect(api.batchCreate.mock.calls[0][0]).toEqual([
      { protocol: 'socks5', host: '2001:db8::1', port: 1080, username: '', password: '' },
    ])
  })
})
