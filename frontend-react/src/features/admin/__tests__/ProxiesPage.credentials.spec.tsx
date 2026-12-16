import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProxiesPage from '../ProxiesPage'

const api = vi.hoisted(() => ({ list: vi.fn(), getAllWithCount: vi.fn(), update: vi.fn() }))
const toast = vi.hoisted(() => ({ showSuccess: vi.fn(), showError: vi.fn(), showInfo: vi.fn() }))
vi.mock('@/api/admin', () => ({ adminAPI: { proxies: api } }))
vi.mock('@/stores/app', () => ({
  useAppStore: Object.assign((selector?: (state: typeof toast) => unknown) => selector ? selector(toast) : toast, { getState: () => toast }),
}))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('i18next', () => ({ default: { t: (key: string) => key, resolvedLanguage: 'en', language: 'en' } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const saved = { id: 9, name: 'proxy', protocol: 'http', host: 'proxy.example', port: 8080, username: 'old-user', password: 'old-password', status: 'active', updated_at: '2026-10-25T10:00:00Z' }

beforeEach(() => {
  vi.clearAllMocks()
  api.list.mockResolvedValue({ items: [{ ...saved }], total: 1, pages: 1 })
  api.getAllWithCount.mockResolvedValue([])
  api.update.mockResolvedValue({})
})

async function openEditor() {
  render(<ProxiesPage />)
  await screen.findByText('proxy')
  fireEvent.click(screen.getByRole('button', { name: 'common.edit' }))
  const dialog = await screen.findByRole('dialog', { name: 'admin.proxies.editProxy' })
  return { dialog, form: document.getElementById('edit-proxy-form') as HTMLFormElement }
}

async function submit() {
  fireEvent.submit(document.getElementById('edit-proxy-form')!)
  await waitFor(() => expect(api.update).toHaveBeenCalled())
  return api.update.mock.calls[0][1]
}

describe('proxy credential display and updates', () => {
  it('masks a stored password until the row reveal is explicitly toggled', async () => {
    render(<ProxiesPage />)
    await screen.findByText('proxy')
    const row = screen.getByText('proxy').closest('tr')!
    const authCell = row.querySelector<HTMLElement>('[data-field="auth"]')!
    expect(within(authCell).queryByText('old-password')).not.toBeInTheDocument()
    expect(within(authCell).getByText('••••••')).toBeInTheDocument()
    const reveal = within(authCell).getByRole('button')
    fireEvent.click(reveal)
    expect(within(authCell).getByText('old-password')).toBeInTheDocument()
    expect(within(authCell).queryByText('••••••')).not.toBeInTheDocument()
    fireEvent.click(reveal)
    expect(within(authCell).queryByText('old-password')).not.toBeInTheDocument()
    expect(within(authCell).getByText('••••••')).toBeInTheDocument()
  })

  it('shows no credential placeholder when neither username nor password exists', async () => {
    api.list.mockResolvedValue({ items: [{ ...saved, username: '', password: '' }], total: 1, pages: 1 })
    render(<ProxiesPage />)
    await screen.findByText('proxy')
    const row = screen.getByText('proxy').closest('tr')!
    const authCell = row.querySelector<HTMLElement>('[data-field="auth"]')!
    expect(within(authCell).getByText('-')).toBeInTheDocument()
    expect(within(authCell).queryByText('••••••')).not.toBeInTheDocument()
  })

  it('sends an explicit empty username when cleared', async () => {
    await openEditor()
    fireEvent.change(screen.getByDisplayValue('old-user'), { target: { value: '' } })
    const payload = await submit()
    expect(payload.username).toBe('')
    expect(payload).not.toHaveProperty('password')
  })

  it('sends an explicit empty password when the user clears the field', async () => {
    await openEditor()
    fireEvent.input(screen.getByPlaceholderText('admin.proxies.leaveEmptyToKeep'), { target: { value: '' } })
    expect((await submit()).password).toBe('')
  })

  it('omits an untouched password when saving other settings', async () => {
    await openEditor()
    const payload = await submit()
    expect(payload.username).toBe('old-user')
    expect(payload).not.toHaveProperty('password')
  })

  it('keeps trimming a replacement password', async () => {
    await openEditor()
    const password = screen.getByPlaceholderText('admin.proxies.leaveEmptyToKeep')
    fireEvent.input(password, { target: { value: ' new-password ' } })
    expect((await submit()).password).toBe('new-password')
  })

  it('keeps the editor and draft intact and rolls back the saved row when persistence fails', async () => {
    api.update.mockRejectedValueOnce(new Error('write failed'))
    const { dialog } = await openEditor()
    fireEvent.change(screen.getByDisplayValue('proxy.example'), { target: { value: 'replacement.example' } })
    fireEvent.submit(document.getElementById('edit-proxy-form')!)
    await waitFor(() => expect(toast.showError).toHaveBeenCalledWith('admin.proxies.failedToUpdate'))
    expect(dialog).toBeVisible()
    expect(screen.getByDisplayValue('replacement.example')).toBeInTheDocument()
    expect(screen.getByText('proxy.example:8080')).toBeInTheDocument()
    expect(screen.queryByText('replacement.example:8080')).not.toBeInTheDocument()
    expect(toast.showSuccess).not.toHaveBeenCalled()
    expect(api.list).toHaveBeenCalledTimes(1)
  })

  it('blocks repeated form submission while an update is pending', async () => {
    let finish!: (value: object) => void
    api.update.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const { dialog } = await openEditor()
    const button = within(dialog).getByRole('button', { name: 'common.update' })
    fireEvent.submit(document.getElementById('edit-proxy-form')!)
    expect(button).toBeDisabled()
    fireEvent.submit(document.getElementById('edit-proxy-form')!)
    expect(api.update).toHaveBeenCalledTimes(1)
    await act(async () => { finish({}); await Promise.resolve() })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('discards a cancelled credential draft and resets visibility on reopen', async () => {
    const { dialog } = await openEditor()
    const password = screen.getByPlaceholderText('admin.proxies.leaveEmptyToKeep')
    expect(password).toHaveAttribute('type', 'password')
    fireEvent.input(password, { target: { value: 'discard-me' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'common.cancel' }))
    expect(api.update).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'common.edit' }))
    expect(screen.getByPlaceholderText('admin.proxies.leaveEmptyToKeep')).toHaveValue('old-password')
    expect(screen.getByPlaceholderText('admin.proxies.leaveEmptyToKeep')).toHaveAttribute('type', 'password')
  })

  it.each([
    ['name', '', 'admin.proxies.nameRequired'],
    ['host', '   ', 'admin.proxies.hostRequired'],
    ['port', '0', 'admin.proxies.portInvalid'],
    ['port', '65536', 'admin.proxies.portInvalid'],
  ])('rejects invalid %s "%s" before writing', async (field, value, message) => {
    await openEditor()
    const input = field === 'name' ? screen.getByDisplayValue('proxy')
      : field === 'host' ? screen.getByDisplayValue('proxy.example')
        : screen.getByDisplayValue('8080')
    fireEvent.change(input, { target: { value } })
    fireEvent.submit(document.getElementById('edit-proxy-form')!)
    expect(toast.showError).toHaveBeenCalledWith(message)
    expect(api.update).not.toHaveBeenCalled()
  })
})
