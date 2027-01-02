import { act, fireEvent, render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SyncFromCrsModal from '../SyncFromCrsModal'

const mocks = vi.hoisted(() => ({
  preview: vi.fn(),
  sync: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
}))
vi.mock('@/api/admin', () => ({
  adminAPI: { accounts: { previewFromCrs: mocks.preview, syncFromCrs: mocks.sync } },
}))
vi.mock('@/stores/app', () => {
  const state = { showError: mocks.showError, showSuccess: mocks.showSuccess }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const preview = {
  existing_accounts: [{ crs_account_id: 'old', platform: 'openai', type: 'oauth', name: 'Existing' }],
  new_accounts: [
    { crs_account_id: 'a', platform: 'anthropic', type: 'oauth', name: 'New A' },
    { crs_account_id: 'b', platform: 'gemini', type: 'apikey', name: 'New B' },
  ],
}
function footer(text: string) {
  const found = Array.from(document.querySelectorAll('button')).find(button => button.textContent === text)
  if (!found) throw new Error(`missing button ${text}`)
  return found
}
function change(id: string, value: string) {
  fireEvent.change(document.getElementById(id)!, { target: { value } })
}
function submitForm() {
  fireEvent.submit(document.getElementById('sync-from-crs-form')!)
}
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

beforeEach(() => {
  mocks.preview.mockReset(); mocks.sync.mockReset(); mocks.showError.mockReset(); mocks.showSuccess.mockReset()
})

describe('SyncFromCrsModal', () => {
  it('guards preview and sync writes, supports back/cancel, and resets secrets on reopen', async () => {
    const onSynced = vi.fn(), onClose = vi.fn()
    const view = render(<SyncFromCrsModal show={false} onSynced={onSynced} onClose={onClose} />)
    view.rerender(<SyncFromCrsModal show onSynced={onSynced} onClose={onClose} />)
    await act(async () => {})

    submitForm()
    expect(mocks.showError).toHaveBeenCalledWith('admin.accounts.syncMissingFields')
    expect(mocks.preview).not.toHaveBeenCalled()
    change('crs-base-url', ' https://crs.example ')
    change('crs-username', ' admin ')
    change('crs-password', ' secret ')

    const pendingPreview = deferred<typeof preview>()
    mocks.preview.mockReturnValueOnce(pendingPreview.promise)
    submitForm()
    expect(footer('common.cancel')).toBeDisabled()
    fireEvent.click(footer('common.cancel'))
    expect(mocks.preview).toHaveBeenCalledWith({ base_url: 'https://crs.example', username: 'admin', password: ' secret ' })
    await act(async () => pendingPreview.resolve(preview))
    expect(document.body).toHaveTextContent('Existing')
    expect(document.body).toHaveTextContent('New A')
    const checkboxes = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))
    expect(checkboxes().filter(input => input.checked)).toHaveLength(2)
    expect(footer('admin.accounts.syncNow')).toBeEnabled()

    fireEvent.click(footer('admin.accounts.crsBack'))
    expect((document.getElementById('crs-password') as HTMLInputElement).value).toBe(' secret ')
    mocks.preview.mockRejectedValueOnce({ message: 'preview refused' })
    submitForm()
    await act(async () => {})
    expect(mocks.showError).toHaveBeenCalledWith('preview refused')

    mocks.preview.mockResolvedValueOnce(preview)
    submitForm()
    await act(async () => {})
    fireEvent.click(checkboxes().at(-1)!)
    expect(footer('admin.accounts.syncNow')).toBeEnabled()
    fireEvent.click(footer('admin.accounts.crsSelectNone'))
    expect(footer('admin.accounts.syncNow')).toBeDisabled()
    fireEvent.click(footer('admin.accounts.crsSelectAll'))
    fireEvent.click(checkboxes().at(-1)!)

    const pendingSync = deferred<unknown>()
    mocks.sync.mockReturnValueOnce(pendingSync.promise)
    const syncButton = footer('admin.accounts.syncNow')
    fireEvent.click(syncButton)
    fireEvent.click(syncButton)
    expect(mocks.sync).toHaveBeenCalledTimes(1)
    expect(mocks.sync).toHaveBeenCalledWith({
      base_url: 'https://crs.example', username: 'admin', password: ' secret ', sync_proxies: true, selected_account_ids: ['a'],
    })
    expect(footer('admin.accounts.crsBack')).toBeDisabled()
    fireEvent.click(footer('admin.accounts.crsBack'))
    await act(async () => pendingSync.resolve({
      created: 1, updated: 0, failed: 1,
      items: [
        { kind: 'account', crs_account_id: 'a', action: 'created' },
        { kind: 'account', crs_account_id: 'old', action: 'failed', error: 'write refused' },
        { kind: 'account', crs_account_id: 'b', action: 'skipped', error: 'not selected' },
      ],
    }))
    expect(document.body).toHaveTextContent('write refused')
    expect(document.body).not.toHaveTextContent('not selected')
    expect(mocks.showError).toHaveBeenCalledWith('admin.accounts.syncCompletedWithErrors')
    expect(onSynced).toHaveBeenCalledTimes(1)
    fireEvent.click(footer('common.close'))
    expect(onClose).toHaveBeenCalledTimes(1)
    // Re-open resets secrets and selections.
    view.rerender(<SyncFromCrsModal show={false} onSynced={onSynced} onClose={onClose} />)
    await act(async () => {})
    view.rerender(<SyncFromCrsModal show onSynced={onSynced} onClose={onClose} />)
    await act(async () => {})
    expect((document.getElementById('crs-password') as HTMLInputElement).value).toBe('')
    expect((document.getElementById('crs-username') as HTMLInputElement).value).toBe('')
    expect((document.getElementById('crs-base-url') as HTMLInputElement).value).toBe('')
    expect(checkboxes()[0].checked).toBe(true)
    view.unmount()
  })

  it('allows updating existing accounts when preview has no new accounts and reports sync failure', async () => {
    const view = render(<SyncFromCrsModal show />)
    await act(async () => {})
    change('crs-base-url', 'https://crs.example')
    change('crs-username', 'admin')
    change('crs-password', 'secret')
    mocks.preview.mockResolvedValueOnce({ existing_accounts: preview.existing_accounts, new_accounts: [] })
    submitForm()
    await act(async () => {})
    expect(document.body).toHaveTextContent('admin.accounts.crsNoNewAccounts')
    expect(document.body).toHaveTextContent('admin.accounts.crsWillUpdate')
    expect(footer('admin.accounts.syncNow')).toBeEnabled()
    const onSynced = vi.fn(), onClose = vi.fn()
    view.rerender(<SyncFromCrsModal show onSynced={onSynced} onClose={onClose} />)
    mocks.sync.mockRejectedValueOnce({})
    fireEvent.click(footer('admin.accounts.syncNow'))
    await act(async () => {})
    expect(mocks.sync).toHaveBeenCalledWith({
      base_url: 'https://crs.example', username: 'admin', password: 'secret', sync_proxies: true, selected_account_ids: [],
    })
    expect(mocks.showError).toHaveBeenCalledWith('admin.accounts.syncFailed')
    expect(onSynced).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(footer('admin.accounts.syncNow')).toBeEnabled()
    view.unmount()
  })
})
