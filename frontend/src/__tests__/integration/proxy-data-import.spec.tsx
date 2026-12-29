import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProxyImportDataModal from '@/components/admin/proxy/ImportDataModal'
import { useAppStore } from '@/stores/app'

const notices = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
const api = vi.hoisted(() => ({ proxyImport: vi.fn() }))

vi.mock('@/api/admin', () => ({
  adminAPI: { proxies: { importData: api.proxyImport } },
}))
vi.mock('i18next', () => ({ default: { t: (key: string, values?: Record<string, unknown>) =>
  values ? `${key}:${JSON.stringify(values)}` : key } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, values?: Record<string, unknown>) =>
  values ? `${key}:${JSON.stringify(values)}` : key }) }))

function file(content: string) {
  const value = new File([content], 'data.json', { type: 'application/json' })
  Object.defineProperty(value, 'text', { value: async () => content })
  return value
}

const partialResult = {
  proxy_created: 1,
  proxy_reused: 0,
  proxy_failed: 1,
  account_created: 0,
  account_failed: 0,
  errors: [{ kind: 'proxy', name: 'invalid proxy', message: 'invalid port' }],
}

function open() {
  const imported = vi.fn()
  const close = vi.fn()
  const view = render(<ProxyImportDataModal show onImported={imported} onClose={close} />)
  return { ...view, imported, close }
}

async function choose(value = file('{}')) {
  await act(async () => {
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, {
      target: { files: [value] },
    })
  })
}

async function submit() {
  fireEvent.submit(document.getElementById('import-proxy-data-form')!)
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
}

async function closeModal() {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'common.cancel' })) })
}

beforeEach(() => {
  vi.resetAllMocks()
  useAppStore.setState({ showError: notices.error, showSuccess: notices.success })
})

// Legacy source: frontend/src/__tests__/integration/proxy-data-import.spec.ts.
// Partial creation/reuse refreshes once on close, never before; a failed retry
// cannot erase that pending refresh, while a successful retry refreshes now.
describe('proxy import refresh boundaries', () => {
  it.each([
    { name: 'created', proxy_created: 1, proxy_reused: 0,
      notice: 'admin.proxies.dataImportCompletedWithErrors:{"proxy_created":1,"proxy_reused":0,"proxy_failed":1}' },
    { name: 'reused', proxy_created: 0, proxy_reused: 1,
      notice: 'admin.proxies.dataImportCompletedWithErrors:{"proxy_created":0,"proxy_reused":1,"proxy_failed":1}' },
  ])('refreshes $name proxies once on close and resets on reopen', async counts => {
    api.proxyImport.mockResolvedValue({ ...partialResult, ...counts })
    const { imported, close, rerender } = open()
    await choose()
    await submit()

    expect(api.proxyImport).toHaveBeenCalledExactlyOnceWith({ data: {} })
    expect(notices.error).toHaveBeenCalledWith(counts.notice)
    expect(screen.getByText('proxy invalid proxy — invalid port')).toBeVisible()
    expect(imported).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()

    await closeModal()
    expect(imported).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
    await closeModal()
    expect(imported).toHaveBeenCalledOnce()

    await act(async () => {
      rerender(<ProxyImportDataModal show={false} onImported={imported} onClose={close} />)
    })
    await act(async () => {
      rerender(<ProxyImportDataModal show onImported={imported} onClose={close} />)
    })
    expect(screen.queryByText('proxy invalid proxy — invalid port')).not.toBeInTheDocument()
    await closeModal()
    expect(imported).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledTimes(3)
  })

  it('keeps a pending refresh when a later import entirely fails', async () => {
    api.proxyImport.mockResolvedValueOnce(partialResult)
      .mockResolvedValueOnce({ ...partialResult, proxy_created: 0, proxy_reused: 0, proxy_failed: 2 })
    const { imported, close } = open()
    await choose()
    await submit()
    await submit()

    expect(api.proxyImport).toHaveBeenNthCalledWith(1, { data: {} })
    expect(api.proxyImport).toHaveBeenNthCalledWith(2, { data: {} })
    expect(api.proxyImport).toHaveBeenCalledTimes(2)
    expect(imported).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
    await closeModal()
    expect(imported).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
  })

  it('closes without refreshing when all imported proxies fail', async () => {
    api.proxyImport.mockResolvedValue({ ...partialResult, proxy_created: 0, proxy_reused: 0 })
    const { imported, close } = open()
    await choose()
    await submit()

    expect(api.proxyImport).toHaveBeenCalledExactlyOnceWith({ data: {} })
    expect(screen.getByText('proxy invalid proxy — invalid port')).toBeVisible()
    expect(imported).not.toHaveBeenCalled()
    await closeModal()
    expect(imported).not.toHaveBeenCalled()
    expect(close).toHaveBeenCalledOnce()
  })

  it('refreshes immediately after a successful retry without refreshing twice on close', async () => {
    api.proxyImport.mockResolvedValueOnce(partialResult)
      .mockResolvedValueOnce({ ...partialResult, proxy_failed: 0, errors: [] })
    const { imported, close } = open()
    await choose()
    await submit()
    await submit()

    expect(api.proxyImport).toHaveBeenCalledTimes(2)
    expect(api.proxyImport).toHaveBeenNthCalledWith(2, { data: {} })
    expect(notices.success).toHaveBeenCalledWith('admin.proxies.dataImportSuccess:{"proxy_created":1,"proxy_reused":0,"proxy_failed":0}')
    expect(screen.queryByText('proxy invalid proxy — invalid port')).not.toBeInTheDocument()
    expect(imported).toHaveBeenCalledOnce()
    expect(close).not.toHaveBeenCalled()
    await closeModal()
    expect(imported).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
  })
})

// Validation failures must stop before the import request and leave refresh
// notifications untouched, including the invalid-JSON parse boundary.
describe('proxy import validation boundaries', () => {
  it('reports a missing file without importing or notifying the parent', async () => {
    const { imported, close } = open()
    await submit()
    expect(notices.error).toHaveBeenCalledWith('admin.proxies.dataImportSelectFile')
    expect(api.proxyImport).not.toHaveBeenCalled()
    expect(imported).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
  })

  it('reports invalid JSON without importing or notifying the parent', async () => {
    const { imported, close } = open()
    await choose(file('invalid json'))
    await submit()
    expect(notices.error).toHaveBeenCalledWith('admin.proxies.dataImportParseFailed')
    expect(api.proxyImport).not.toHaveBeenCalled()
    expect(imported).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
  })
})
