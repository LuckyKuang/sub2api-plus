import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AccountImportDataModal from '@/components/admin/account/ImportDataModal'
import ProxyImportDataModal from '@/components/admin/proxy/ImportDataModal'
import { useAppStore } from '@/stores/app'

const notices = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn() }))
const api = vi.hoisted(() => ({ accountImport: vi.fn(), proxyImport: vi.fn() }))
vi.mock('@/api/admin', () => ({ adminAPI: {
  accounts: { importData: api.accountImport }, proxies: { importData: api.proxyImport },
} }))
vi.mock('i18next', () => ({ default: { t: (key: string, values?: Record<string, unknown>) =>
  values ? `${key}:${JSON.stringify(values)}` : key } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, values?: Record<string, unknown>) =>
  values ? `${key}:${JSON.stringify(values)}` : key }) }))

function file(name: string, content: string, type = 'application/json') {
  const value = new File([content], name, { type })
  Object.defineProperty(value, 'text', { value: async () => content })
  return value
}
function payload(accounts: { name: string }[] = [{ name: 'a' }], proxies: object[] = []) {
  return { exported_at: '2026-07-05T00:00:00Z', proxies, accounts }
}
const result = (extra: object = {}) => ({ proxy_created: 0, proxy_reused: 0, proxy_failed: 0,
  account_created: 1, account_failed: 0, ...extra })

beforeEach(() => {
  vi.resetAllMocks()
  useAppStore.setState({ showError: notices.error, showSuccess: notices.success, showWarning: notices.warning })
  api.accountImport.mockResolvedValue(result())
  api.proxyImport.mockResolvedValue({ proxy_created: 1, proxy_reused: 0, proxy_failed: 1,
    account_created: 0, account_failed: 0, errors: [{ kind: 'proxy', name: 'invalid proxy', message: 'invalid port' }] })
})

// The dialog is the trust boundary for file selection, parsing and merge. These
// checks cover rejection without writes, preserving a valid selection, multi-file
// merging and the exact partial-success refresh contract on close/reopen.
describe('account import validation and refresh boundaries', () => {
  function open() {
    const imported = vi.fn()
    const close = vi.fn()
    render(<AccountImportDataModal show onImported={imported} onClose={close} />)
    return { imported, close }
  }
  async function choose(files: File[]) {
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, { target: { files } })
  }
  async function submit() {
    fireEvent.submit(document.getElementById('import-data-form')!)
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  }

  it.each([
    ['no file', async () => {}, 'admin.accounts.dataImportSelectFile'],
    ['invalid JSON', async () => choose([file('data.json', 'invalid json')]), 'admin.accounts.dataImportParseFailedFile:{"name":"data.json"}'],
    ['unrecognized JSON', async () => choose([file('random.json', '{"name":"test"}')]), 'admin.accounts.dataImportInvalidFile:{"name":"random.json"}'],
  ] as const)('%s reports a specific error without writing', async (_name, setup, error) => {
    const { imported, close } = open()
    expect(document.getElementById('import-data-form')).not.toBeNull()
    await setup()
    await submit()
    expect(notices.error).toHaveBeenCalledWith(error)
    expect(api.accountImport).not.toHaveBeenCalled()
    expect(imported).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
  })

  it('keeps an existing JSON selection when an invalid file is chosen', async () => {
    open()
    await choose([file('valid.json', JSON.stringify(payload()))])
    await choose([file('notes.txt', 'hello', 'text/plain')])
    expect(notices.error).toHaveBeenCalledWith('admin.accounts.dataImportSelectFile')
    await submit()
    expect(api.accountImport).toHaveBeenCalledExactlyOnceWith({
      data: expect.objectContaining({ accounts: [{ name: 'a' }] }), skip_default_group_bind: true,
    })
  })

  it('merges selected JSON files in selection order before one import', async () => {
    const { imported } = open()
    api.accountImport.mockResolvedValue(result({ account_created: 2 }))
    await choose([
      file('first.json', JSON.stringify(payload())),
      file('second.json', JSON.stringify({ ...payload([{ name: 'b' }], [{ proxy_key: 'p' }]), exported_at: '2026-07-05T00:00:01Z' })),
    ])
    await submit()
    expect(api.accountImport).toHaveBeenCalledExactlyOnceWith({
      data: expect.objectContaining({ proxies: [{ proxy_key: 'p' }], accounts: [{ name: 'a' }, { name: 'b' }] }),
      skip_default_group_bind: true,
    })
    expect(notices.success).toHaveBeenCalledOnce()
    expect(imported).toHaveBeenCalledOnce()
  })

  it('notifies the parent on close after partial creation, but not before or after reopening', async () => {
    const { imported, close } = open()
    api.accountImport.mockResolvedValue(result({ account_failed: 1 }))
    await choose([file('mixed.json', JSON.stringify(payload([{ name: 'a' }, { name: 'b' }])))])
    await submit()
    expect(notices.error).toHaveBeenCalledWith('admin.accounts.dataImportCompletedWithErrors:{"account_created":1,"account_failed":1,"proxy_created":0,"proxy_reused":0,"proxy_failed":0}')
    expect(imported).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(imported).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(imported).toHaveBeenCalledOnce()
  })
})

describe('proxy import validation and refresh boundaries', () => {
  function open() {
    const imported = vi.fn()
    const close = vi.fn()
    const view = render(<ProxyImportDataModal show onImported={imported} onClose={close} />)
    return { ...view, imported, close }
  }
  async function choose(files: File[]) {
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, { target: { files } })
  }
  async function submit() {
    fireEvent.submit(document.getElementById('import-proxy-data-form')!)
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  }

  it('requires a selected file without writing', async () => {
    open()
    await submit()
    expect(notices.error).toHaveBeenCalledWith('admin.proxies.dataImportSelectFile')
    expect(api.proxyImport).not.toHaveBeenCalled()
  })

  it('reports invalid JSON without writing', async () => {
    open()
    await choose([file('data.json', 'invalid json')])
    await submit()
    expect(notices.error).toHaveBeenCalledWith('admin.proxies.dataImportParseFailed')
    expect(api.proxyImport).not.toHaveBeenCalled()
  })

  it.each([
    { name: 'created', proxy_created: 1, proxy_reused: 0 },
    { name: 'reused', proxy_created: 0, proxy_reused: 1 },
  ])('defers the single $name refresh to close and resets it on reopen', async counts => {
    api.proxyImport.mockResolvedValue({ proxy_created: 0, proxy_reused: 0, proxy_failed: 1,
      account_created: 0, account_failed: 0,
      errors: [{ kind: 'proxy', name: 'invalid proxy', message: 'invalid port' }], ...counts })
    const { imported, close } = open()
    await choose([file('data.json', '{}')])
    await submit()
    expect(notices.error).toHaveBeenCalledOnce()
    expect(screen.getByText('proxy invalid proxy — invalid port')).toBeVisible()
    expect(imported).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(imported).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(imported).toHaveBeenCalledOnce()
  })

  it('retains pending refresh when a later import has only failures', async () => {
    api.proxyImport.mockResolvedValueOnce({ proxy_created: 1, proxy_reused: 0, proxy_failed: 1, account_created: 0, account_failed: 0 })
      .mockResolvedValueOnce({ proxy_created: 0, proxy_reused: 0, proxy_failed: 2, account_created: 0, account_failed: 0 })
    const { imported } = open()
    await choose([file('data.json', '{}')])
    await submit()
    await submit()
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(imported).toHaveBeenCalledOnce()
  })

  it('does not refresh after an import where all proxies failed', async () => {
    api.proxyImport.mockResolvedValue({ proxy_created: 0, proxy_reused: 0, proxy_failed: 1, account_created: 0, account_failed: 0 })
    const { imported, close } = open()
    await choose([file('data.json', '{}')])
    await submit()
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(imported).not.toHaveBeenCalled()
    expect(close).toHaveBeenCalledOnce()
  })

  it('refreshes immediately after a successful retry and never twice on close', async () => {
    api.proxyImport.mockResolvedValueOnce({ proxy_created: 1, proxy_reused: 0, proxy_failed: 1, account_created: 0, account_failed: 0 })
      .mockResolvedValueOnce({ proxy_created: 1, proxy_reused: 0, proxy_failed: 0, account_created: 0, account_failed: 0 })
    const { imported } = open()
    await choose([file('data.json', '{}')])
    await submit()
    await submit()
    await waitFor(() => expect(notices.success).toHaveBeenCalledOnce())
    expect(imported).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(imported).toHaveBeenCalledOnce()
  })
})
