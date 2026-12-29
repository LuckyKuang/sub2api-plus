import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TLSFingerprintProfilesModal from '../TLSFingerprintProfilesModal'
import ErrorPassthroughRulesModal from '../ErrorPassthroughRulesModal'

const api = vi.hoisted(() => ({
  tlsList: vi.fn(), tlsCreate: vi.fn(), tlsUpdate: vi.fn(), tlsDelete: vi.fn(),
  ruleList: vi.fn(), ruleCreate: vi.fn(), ruleUpdate: vi.fn(), ruleDelete: vi.fn(), ruleToggle: vi.fn(),
  showError: vi.fn(), showSuccess: vi.fn(),
}))
vi.mock('@/api/admin', () => ({ adminAPI: {
  tlsFingerprintProfiles: { list: api.tlsList, create: api.tlsCreate, update: api.tlsUpdate, delete: api.tlsDelete },
  errorPassthrough: { list: api.ruleList, create: api.ruleCreate, update: api.ruleUpdate, delete: api.ruleDelete, toggleEnabled: api.ruleToggle },
} }))
vi.mock('@/lib/compatServices', () => ({ useAppStore: () => ({ showError: api.showError, showSuccess: api.showSuccess }) }))
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return { ...actual, useI18n: () => ({ t: (key: string) => key, te: () => false, locale: { value: 'en' } }) }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
const profile = {
  id: 5, name: 'Browser TLS', description: null, enable_grease: true,
  cipher_suites: [4865, 4866], curves: [29, 23], point_formats: [0],
  signature_algorithms: [1027, 2052], alpn_protocols: ['h2', 'http/1.1'],
  supported_versions: [772, 771], key_share_groups: [29], psk_modes: [1], extensions: [0, 5],
}
const rule = (enabled: boolean) => ({
  id: 7, name: 'Rule', enabled, priority: 1, error_codes: [429], keywords: [],
  platforms: [], match_mode: 'any', passthrough_code: true, passthrough_body: true, skip_monitoring: false,
  response_code: null, custom_message: null, description: null,
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  api.tlsList.mockResolvedValue([profile])
  api.ruleList.mockResolvedValue([rule(true)])
})
afterEach(() => { vi.restoreAllMocks() })

describe('TLSFingerprintProfilesModal parity', () => {
  async function openTls() {
    const view = render(<TLSFingerprintProfilesModal show={false} />)
    view.rerender(<TLSFingerprintProfilesModal show />)
    await waitFor(() => expect(api.tlsList).toHaveBeenCalled())
    await screen.findByText('Browser TLS')
    return view
  }

  it('edits by profile id and retains the draft after a rejected update', async () => {
    await openTls()
    await click(screen.getAllByTitle('common.edit')[0]!)
    const edit = screen.getByRole('dialog', { name: 'admin.tlsFingerprintProfiles.editProfile' })
    const name = within(edit).getByPlaceholderText('admin.tlsFingerprintProfiles.form.namePlaceholder') as HTMLInputElement
    const areas = within(edit).getAllByRole('textbox').filter(el => el.tagName === 'TEXTAREA')
    expect(name.value).toBe('Browser TLS')
    expect((areas[1] as HTMLTextAreaElement).value).toBe('0x1301, 0x1302')
    await change(name, 'Renamed TLS')
    api.tlsUpdate.mockRejectedValueOnce({ response: { data: { detail: 'update denied' } } })
    await click(within(edit).getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(api.tlsUpdate).toHaveBeenCalledWith(5, expect.objectContaining({ name: 'Renamed TLS' })))
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('update denied'))
    expect((within(edit).getByPlaceholderText('admin.tlsFingerprintProfiles.form.namePlaceholder') as HTMLInputElement).value).toBe('Renamed TLS')
    expect(api.tlsCreate).not.toHaveBeenCalled()
  })

  it('does not delete on cancellation and keeps the confirmation after a rejected delete', async () => {
    await openTls()
    await click(screen.getAllByTitle('common.delete')[0]!)
    let confirm = screen.getByRole('dialog', { name: 'admin.tlsFingerprintProfiles.deleteProfile' })
    await click(within(confirm).getByRole('button', { name: 'common.cancel' }))
    expect(api.tlsDelete).not.toHaveBeenCalled()

    await click(screen.getAllByTitle('common.delete')[0]!)
    confirm = screen.getByRole('dialog', { name: 'admin.tlsFingerprintProfiles.deleteProfile' })
    api.tlsDelete.mockRejectedValueOnce({ response: { data: { detail: 'delete denied' } } })
    await click(within(confirm).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(api.tlsDelete).toHaveBeenCalledWith(5))
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('delete denied'))
    expect(screen.getByRole('dialog', { name: 'admin.tlsFingerprintProfiles.deleteProfile' })).toBeInTheDocument()

    api.tlsDelete.mockResolvedValueOnce(undefined)
    const listCalls = api.tlsList.mock.calls.length
    await click(within(screen.getByRole('dialog', { name: 'admin.tlsFingerprintProfiles.deleteProfile' })).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(api.tlsList.mock.calls.length).toBe(listCalls + 1))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'admin.tlsFingerprintProfiles.deleteProfile' })).not.toBeInTheDocument())
    expect(api.showSuccess).toHaveBeenCalledWith('admin.tlsFingerprintProfiles.deleteSuccess')
  })

  it('ignores a previous list response after the profiles dialog is reopened', async () => {
    const old = deferred<unknown>()
    api.tlsList.mockReturnValueOnce(old.promise).mockResolvedValueOnce([{ ...profile, id: 6, name: 'Current TLS' }])
    const view = render(<TLSFingerprintProfilesModal show={false} />)
    view.rerender(<TLSFingerprintProfilesModal show />)
    await waitFor(() => expect(api.tlsList).toHaveBeenCalledTimes(1))
    view.rerender(<TLSFingerprintProfilesModal show={false} />)
    await act(async () => {})
    view.rerender(<TLSFingerprintProfilesModal show />)
    await waitFor(() => expect(api.tlsList).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('Current TLS')).toBeInTheDocument()
    await act(async () => { old.resolve([{ ...profile, name: 'Old TLS' }]) })
    await act(async () => {})
    expect(screen.getByText('Current TLS')).toBeInTheDocument()
    expect(screen.queryByText('Old TLS')).not.toBeInTheDocument()
  })

  it('reports a failed initial load without allowing a delete of stale rows', async () => {
    api.tlsList.mockRejectedValueOnce(new Error('offline'))
    const view = render(<TLSFingerprintProfilesModal show={false} />)
    view.rerender(<TLSFingerprintProfilesModal show />)
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('admin.tlsFingerprintProfiles.loadFailed'))
    expect(screen.queryByText('Browser TLS')).not.toBeInTheDocument()
    expect(screen.queryAllByTitle('common.delete')).toHaveLength(0)
    expect(api.tlsDelete).not.toHaveBeenCalled()
  })
})

describe('ErrorPassthroughRulesModal parity', () => {
  async function openRules(enabled = true, options: { rules?: unknown[] } = {}) {
    api.ruleList.mockResolvedValue(options.rules ?? [rule(enabled)])
    const onClose = vi.fn()
    const view = render(<ErrorPassthroughRulesModal show={false} onClose={onClose} />)
    view.rerender(<ErrorPassthroughRulesModal show onClose={onClose} />)
    await waitFor(() => expect(api.ruleList).toHaveBeenCalled())
    await act(async () => {})
    return { view, onClose }
  }

  it.each([true, false])('keeps the server state after two pending clicks (enabled=%s)', async enabled => {
    const finishes: Array<(value: unknown) => void> = []
    api.ruleToggle.mockImplementation(() => new Promise(resolve => { finishes.push(resolve) }))
    await openRules(enabled)
    const toggle = () => screen.getByRole('switch')
    await click(toggle())
    await click(toggle())
    expect(api.ruleToggle.mock.calls).toEqual([[7, !enabled], [7, !enabled]])
    for (const finish of finishes) {
      await act(async () => { finish(rule(!enabled)) })
      expect(toggle().classList.contains('bg-primary-600')).toBe(!enabled)
    }
  })

  it('allows sequential toggles in both directions', async () => {
    api.ruleToggle.mockImplementation((_id: number, enabled: boolean) => Promise.resolve(rule(enabled)))
    await openRules(true)
    const toggle = () => screen.getByRole('switch')
    await click(toggle())
    await waitFor(() => expect(api.ruleToggle).toHaveBeenCalledTimes(1))
    expect(toggle().classList.contains('bg-primary-600')).toBe(false)
    await click(toggle())
    await waitFor(() => expect(api.ruleToggle).toHaveBeenCalledTimes(2))
    expect(toggle().classList.contains('bg-primary-600')).toBe(true)
    expect(api.ruleToggle.mock.calls).toEqual([[7, false], [7, true]])
  })

  it('reports load failures and closes from the footer', async () => {
    const onClose = vi.fn()
    api.ruleList.mockRejectedValueOnce(new Error('offline'))
    const view = render(<ErrorPassthroughRulesModal show={false} onClose={onClose} />)
    view.rerender(<ErrorPassthroughRulesModal show onClose={onClose} />)
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('admin.errorPassthrough.failedToLoad'))
    await click(screen.getByRole('button', { name: 'common.close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('normalizes create payload defaults and keeps the form open on failure', async () => {
    await openRules(true)
    await click(screen.getByRole('button', { name: /admin.errorPassthrough.createRule/ }))
    const dialog = screen.getByRole('dialog', { name: 'admin.errorPassthrough.createRule' })
    await change(within(dialog).getByPlaceholderText('admin.errorPassthrough.form.namePlaceholder'), '  Minimal  ')
    await change(within(dialog).getByPlaceholderText('admin.errorPassthrough.form.descriptionPlaceholder'), '   ')
    await change(within(dialog).getByPlaceholderText('admin.errorPassthrough.form.errorCodesPlaceholder'), '429')
    api.ruleCreate.mockRejectedValueOnce({ response: { data: { detail: 'duplicate rule' } } })
    await click(within(dialog).getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(api.ruleCreate).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Minimal', response_code: null, custom_message: null, description: null,
      passthrough_code: true, passthrough_body: true,
    })))
    await waitFor(() => expect(api.showError).toHaveBeenLastCalledWith('duplicate rule'))
    expect(screen.getByRole('dialog', { name: 'admin.errorPassthrough.createRule' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'common.create' })).toBeEnabled()
  })
})
