import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UserApiKeysModal from '../UserApiKeysModal'

const adminAPI = vi.hoisted(() => ({
  users: { getUserApiKeys: vi.fn(), update: vi.fn() },
  groups: { getAll: vi.fn() },
  apiKeys: { updateApiKeyGroup: vi.fn() },
}))
const notices = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn() }))
vi.mock('@/api/admin', () => ({ adminAPI }))
vi.mock('@/lib/compatServices', () => ({ useAppStore: () => notices }))
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return {
    ...actual,
    useI18n: () => ({ t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key, te: () => false, locale: { value: 'en' } }),
  }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const user = (id: number) => ({ id, email: `user${id}@example.com`, username: `user${id}` })
const group = (id: number, name: string) => ({ id, name, platform: 'anthropic', subscription_type: 'standard', rate_multiplier: 1 })
const key = (id: number, groupId: number | null, name = `Key ${id}`) => ({
  id, name, status: 'active', group_id: groupId,
  group: groupId === null ? null : group(groupId, `Group ${groupId}`),
  created_at: '2026-01-01T00:00:00Z', key: 'sk-must-never-be-rendered',
})
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const dialog = () => screen.getByRole('dialog')
const groupButton = (text: string) => within(dialog()).getAllByRole('button').find(button => button.textContent?.includes(text))!
const dropdownButton = (text: string) => [...document.querySelectorAll('button')].filter(button => button.textContent?.includes(text)).at(-1)!

async function openModal(target = user(1), initial = key(11, 1)) {
  adminAPI.users.getUserApiKeys.mockResolvedValue({ items: [initial] })
  adminAPI.groups.getAll.mockResolvedValue([group(1, 'Group 1'), group(2, 'Group 2')])
  const view = render(<UserApiKeysModal show={false} user={null} />)
  view.rerender(<UserApiKeysModal show={false} user={target} />)
  await act(async () => {})
  view.rerender(<UserApiKeysModal show user={target} />)
  await waitFor(() => expect(adminAPI.users.getUserApiKeys).toHaveBeenCalledWith(target.id))
  await waitFor(() => expect(screen.getByText(initial.name)).toBeInTheDocument())
  return view
}
async function reopen(view: ReturnType<typeof render>, target = user(1)) {
  view.rerender(<UserApiKeysModal show={false} user={target} />)
  await act(async () => {})
  view.rerender(<UserApiKeysModal show user={target} />)
  await act(async () => {})
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('UserApiKeysModal group assignment boundaries', () => {
  it('loads summaries for the selected user without rendering key secrets', async () => {
    await openModal()
    expect(adminAPI.users.getUserApiKeys).toHaveBeenCalledWith(1)
    const text = document.body.textContent ?? ''
    expect(text).toContain('Key 11')
    expect(text).toContain('user1@example.com')
    expect(text).not.toContain('sk-must-never-be-rendered')
  })

  it('updates only the chosen key, reports automatic access grants, and ignores a duplicate selection', async () => {
    await openModal()
    await click(groupButton('Group 1'))
    await click(dropdownButton('Group 1'))
    expect(adminAPI.apiKeys.updateApiKeyGroup).not.toHaveBeenCalled()

    await click(groupButton('Group 1'))
    const pending = deferred<{ api_key: ReturnType<typeof key>; auto_granted_group_access: boolean; granted_group_name?: string }>()
    adminAPI.apiKeys.updateApiKeyGroup.mockReturnValueOnce(pending.promise)
    await click(dropdownButton('Group 2'))
    await waitFor(() => expect(groupButton('Group 1')).toBeDisabled())
    await act(async () => { pending.resolve({ api_key: key(11, 2), auto_granted_group_access: true, granted_group_name: 'Group 2' }) })
    await waitFor(() => expect(adminAPI.apiKeys.updateApiKeyGroup).toHaveBeenCalledWith(11, 2))
    await waitFor(() => expect(dialog().textContent).toContain('Group 2'))
    expect(dialog().textContent).not.toContain('sk-must-never-be-rendered')
    expect(notices.showSuccess).toHaveBeenCalledWith('admin.users.groupChangedWithGrant:{"group":"Group 2"}')
    await waitFor(() => expect(groupButton('Group 2')).toBeEnabled())
  })

  it('keeps the prior group after a rejected assignment and supports Escape and outside cancellation without writes', async () => {
    await openModal()
    await click(groupButton('Group 1'))
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(document.body.textContent).not.toContain('Group 2')
    expect(adminAPI.apiKeys.updateApiKeyGroup).not.toHaveBeenCalled()

    await click(groupButton('Group 1'))
    await act(async () => { document.body.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(document.body.textContent).not.toContain('Group 2')
    expect(adminAPI.apiKeys.updateApiKeyGroup).not.toHaveBeenCalled()

    await click(groupButton('Group 1'))
    adminAPI.apiKeys.updateApiKeyGroup.mockRejectedValueOnce(new Error('assignment denied'))
    await click(dropdownButton('Group 2'))
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('assignment denied'))
    expect(dialog().textContent).toContain('Group 1')
    expect(dialog().textContent).not.toContain('Group 2')
    await waitFor(() => expect(groupButton('Group 1')).toBeEnabled())
  })

  it('unbinds a group with null and does not write when an unbound key selects None', async () => {
    const view = await openModal()
    adminAPI.users.getUserApiKeys.mockResolvedValue({ items: [key(12, null)] })
    await reopen(view)
    await waitFor(() => expect(screen.getByText('Key 12')).toBeInTheDocument())
    await click(groupButton('admin.users.none'))
    await click(dropdownButton('admin.users.none'))
    expect(adminAPI.apiKeys.updateApiKeyGroup).not.toHaveBeenCalled()

    adminAPI.users.getUserApiKeys.mockResolvedValue({ items: [key(11, 1)] })
    await reopen(view)
    await waitFor(() => expect(screen.getByText('Key 11')).toBeInTheDocument())
    await click(groupButton('Group 1'))
    adminAPI.apiKeys.updateApiKeyGroup.mockResolvedValueOnce({ api_key: key(11, null), auto_granted_group_access: false })
    await click(dropdownButton('admin.users.none'))
    await waitFor(() => expect(adminAPI.apiKeys.updateApiKeyGroup).toHaveBeenCalledWith(11, null))
    await waitFor(() => expect(dialog().textContent).toContain('admin.users.none'))
  })

  it.each(['resolve', 'reject'] as const)('ignores the previous user request when it %ss after a user switch', async outcome => {
    const old = deferred<{ items: ReturnType<typeof key>[] }>()
    adminAPI.users.getUserApiKeys.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ items: [key(22, 2, 'Current key')] })
    adminAPI.groups.getAll.mockResolvedValue([group(2, 'Group 2')])
    const view = render(<UserApiKeysModal show={false} user={null} />)
    view.rerender(<UserApiKeysModal show={false} user={user(1)} />)
    await act(async () => {})
    view.rerender(<UserApiKeysModal show user={user(1)} />)
    await act(async () => {})
    view.rerender(<UserApiKeysModal show={false} user={user(1)} />)
    view.rerender(<UserApiKeysModal show={false} user={user(2)} />)
    await act(async () => {})
    view.rerender(<UserApiKeysModal show user={user(2)} />)
    await waitFor(() => expect(screen.getByText('Current key')).toBeInTheDocument())
    await act(async () => {
      if (outcome === 'resolve') old.resolve({ items: [key(11, 1, 'Old user key')] })
      else old.reject(new Error('old user failure'))
    })
    await act(async () => {})
    expect(dialog().textContent).toContain('Current key')
    expect(dialog().textContent).not.toContain('Old user key')
    expect(notices.showError).not.toHaveBeenCalled()
  })

  it('does not let an obsolete assignment clear a newer pending update for the same key', async () => {
    const view = await openModal()
    const old = deferred<{ api_key: ReturnType<typeof key>; auto_granted_group_access: boolean }>()
    const current = deferred<{ api_key: ReturnType<typeof key>; auto_granted_group_access: boolean }>()
    adminAPI.apiKeys.updateApiKeyGroup.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)

    await click(groupButton('Group 1'))
    await click(dropdownButton('Group 2'))
    await waitFor(() => expect(groupButton('Group 1')).toBeDisabled())
    await reopen(view)
    await waitFor(() => expect(groupButton('Group 1')).toBeEnabled())
    await click(groupButton('Group 1'))
    await waitFor(() => expect([...document.querySelectorAll('button')].some(button => button.textContent?.includes('Group 2'))).toBe(true))
    await click(dropdownButton('Group 2'))
    await waitFor(() => expect(groupButton('Group 1')).toBeDisabled())

    await act(async () => { old.resolve({ api_key: key(11, 2), auto_granted_group_access: false }) })
    await act(async () => {})
    expect(notices.showSuccess).not.toHaveBeenCalled()
    expect(groupButton('Group 1')).toBeDisabled()
    expect(dialog().textContent).toContain('Group 1')

    await act(async () => { current.resolve({ api_key: key(11, 2), auto_granted_group_access: false }) })
    await waitFor(() => expect(notices.showSuccess).toHaveBeenCalledWith('admin.users.groupChangedSuccess'))
    await waitFor(() => expect(groupButton('Group 2')).toBeEnabled())
    expect(dialog().textContent).toContain('Group 2')
  })

  it('keeps the reopened dialog loading until its own key request settles', async () => {
    const old = deferred<{ items: ReturnType<typeof key>[] }>()
    const current = deferred<{ items: ReturnType<typeof key>[] }>()
    adminAPI.users.getUserApiKeys.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
    adminAPI.groups.getAll.mockResolvedValue([group(2, 'Group 2')])
    const view = render(<UserApiKeysModal show={false} user={null} />)
    view.rerender(<UserApiKeysModal show={false} user={user(1)} />)
    await act(async () => {})
    view.rerender(<UserApiKeysModal show user={user(1)} />)
    await act(async () => {})
    await reopen(view)
    await act(async () => { old.resolve({ items: [key(11, 1, 'Old key')] }) })
    await act(async () => {})
    expect(dialog().textContent).not.toContain('Old key')
    expect(dialog().textContent).not.toContain('Current key')
    await act(async () => { current.resolve({ items: [key(22, 2, 'Current key')] }) })
    await waitFor(() => expect(dialog().textContent).toContain('Current key'))
  })
})
