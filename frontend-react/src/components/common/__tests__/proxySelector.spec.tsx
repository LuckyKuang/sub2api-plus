import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProxySelector from '../ProxySelector'
import type { Proxy } from '@/types'

const testProxy = vi.hoisted(() => vi.fn())
vi.mock('@/api/admin', () => ({ adminAPI: { proxies: { testProxy } } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const proxies = [1, 2].map(id => ({ id, name: `Proxy ${id}`, host: 'localhost', port: 8080, protocol: 'http' } as Proxy))
const open = async () => {
  render(<ProxySelector modelValue={null} proxies={proxies} />)
  fireEvent.click(screen.getByRole('button', { name: /noProxy/ }))
  await screen.findByPlaceholderText('admin.proxies.searchProxies')
}
const testButtons = () => screen.getAllByTitle('admin.proxies.testConnection')
const batch = () => screen.getByTitle('admin.proxies.batchTest')

beforeEach(() => { testProxy.mockReset() })

describe('proxy connection tests', () => {
  it('does not restart an individual test when a batch starts', async () => {
    let finish!: (value: object) => void
    testProxy.mockImplementation((id: number) => id === 1 ? new Promise(resolve => { finish = resolve }) : Promise.resolve({ success: true, country: 'GB' }))
    await open()
    fireEvent.click(testButtons()[0]!)
    fireEvent.click(batch())
    await waitFor(() => expect(testProxy).toHaveBeenCalledTimes(2))
    expect(testProxy.mock.calls.map(([id]) => id)).toEqual([1, 2])
    expect(testButtons()[0]).toBeDisabled()
    await act(async () => { finish({ success: true, country: 'US' }) })
    expect(screen.getByText('US')).toBeInTheDocument()
    expect(testButtons()[0]).toBeEnabled()
  })

  it('shows per-proxy outcomes and allows another batch after failure', async () => {
    testProxy.mockImplementation((id: number) => id === 1 ? Promise.reject(new Error('offline')) : Promise.resolve({ success: true, country: 'GB' }))
    await open()
    fireEvent.click(batch())
    await waitFor(() => expect(screen.getByText('admin.proxies.testFailed')).toBeInTheDocument())
    expect(screen.getByText('GB')).toBeInTheDocument()
    expect(batch()).toBeEnabled()
    fireEvent.click(batch())
    await waitFor(() => expect(testProxy).toHaveBeenCalledTimes(4))
  })

  it('filters by name or host/IP case-insensitively and trims whitespace', async () => {
    render(<ProxySelector modelValue={null} proxies={[
      { id: 1, name: 'Tokyo Node', host: '198.51.100.10', port: 8080, protocol: 'http' } as Proxy,
      { id: 2, name: 'US West', host: 'Proxy.Example.COM', port: 1080, protocol: 'socks5' } as Proxy,
    ]} />)
    fireEvent.click(screen.getByRole('button', { name: /noProxy/ }))
    await screen.findByPlaceholderText('admin.proxies.searchProxies')
    const search = screen.getByPlaceholderText('admin.proxies.searchProxies')
    for (const [query, visible, hidden] of [['  100.10  ', 'Tokyo Node', 'US West'], ['  example.com  ', 'US West', 'Tokyo Node'], ['tokyo', 'Tokyo Node', 'US West']]) {
      fireEvent.change(search, { target: { value: query } })
      expect(screen.getByText(visible)).toBeInTheDocument()
      expect(screen.queryByText(hidden)).not.toBeInTheDocument()
    }
    fireEvent.change(search, { target: { value: '   ' } })
    expect(screen.getByText('Tokyo Node')).toBeInTheDocument()
    expect(screen.getByText('US West')).toBeInTheDocument()
  })
})

describe('proxy observations after route repair', () => {
  it('clears cached connectivity when the saved route changes', async () => {
    testProxy.mockResolvedValueOnce({ success: true, message: 'old', country: 'OLD' }).mockResolvedValueOnce({ success: true, message: 'new', country: 'NL' })
    const view = render(<ProxySelector modelValue={null} proxies={proxies} />)
    fireEvent.click(screen.getByRole('button', { name: /noProxy/ }))
    await screen.findByPlaceholderText('admin.proxies.searchProxies')
    fireEvent.click(testButtons()[0]!)
    await waitFor(() => expect(screen.getByText('OLD')).toBeInTheDocument())
    view.rerender(<ProxySelector modelValue={null} proxies={[{ ...proxies[0]!, host: 'repaired.example' }, proxies[1]!]} />)
    await waitFor(() => expect(screen.queryByText('OLD')).not.toBeInTheDocument())
    expect(screen.getByText(/repaired\.example/)).toBeInTheDocument()
    fireEvent.click(testButtons()[0]!)
    await waitFor(() => expect(screen.getByText('NL')).toBeInTheDocument())
  })

  it('ignores old success and keeps the replacement pending until its own response', async () => {
    let old!: (value: object) => void; let current!: (value: object) => void
    testProxy.mockImplementationOnce(() => new Promise(resolve => { old = resolve })).mockImplementationOnce(() => new Promise(resolve => { current = resolve }))
    const view = render(<ProxySelector modelValue={null} proxies={proxies} />)
    fireEvent.click(screen.getByRole('button', { name: /noProxy/ }))
    await screen.findByPlaceholderText('admin.proxies.searchProxies')
    fireEvent.click(testButtons()[0]!)
    view.rerender(<ProxySelector modelValue={null} proxies={[{ ...proxies[0]!, password: 'rotated', updated_at: '2026-10-25T10:00:00Z' }, proxies[1]!]} />)
    await waitFor(() => expect(testButtons()[0]).toBeEnabled())
    fireEvent.click(testButtons()[0]!)
    expect(testProxy).toHaveBeenCalledTimes(2)
    await act(async () => { old({ success: true, message: 'old', country: 'STALE' }) })
    expect(screen.queryByText('STALE')).not.toBeInTheDocument()
    expect(testButtons()[0]).toBeDisabled()
    await act(async () => { current({ success: true, message: 'new', country: 'NL' }) })
    expect(screen.getByText('NL')).toBeInTheDocument()
    expect(testButtons()[0]).toBeEnabled()
  })

  it('does not attach delayed failure to a deleted and recreated option', async () => {
    let fail!: (error: Error) => void
    testProxy.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject }))
    const first = proxies[0]!
    const view = render(<ProxySelector modelValue={null} proxies={proxies} />)
    fireEvent.click(screen.getByRole('button', { name: /noProxy/ }))
    await screen.findByPlaceholderText('admin.proxies.searchProxies')
    fireEvent.click(testButtons()[0]!)
    view.rerender(<ProxySelector modelValue={null} proxies={[]} />)
    view.rerender(<ProxySelector modelValue={null} proxies={[{ ...first, host: 'replacement.example' }]} />)
    await act(async () => { fail(new Error('old endpoint offline')) })
    expect(screen.queryByText('admin.proxies.testFailed')).not.toBeInTheDocument()
    expect(testButtons()[0]).toBeEnabled()
  })

  it('closes an open proxy picker when the account form becomes disabled', async () => {
    const view = render(<ProxySelector modelValue={null} proxies={proxies} />)
    fireEvent.click(screen.getByRole('button', { name: /noProxy/ }))
    await screen.findByPlaceholderText('admin.proxies.searchProxies')
    expect(screen.getByPlaceholderText('admin.proxies.searchProxies')).toBeInTheDocument()
    view.rerender(<ProxySelector disabled modelValue={null} proxies={proxies} />)
    await waitFor(() => expect(screen.queryByPlaceholderText('admin.proxies.searchProxies')).not.toBeInTheDocument())
  })
})
