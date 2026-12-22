import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import UserApiKeysModal from '../UserApiKeysModal.vue'

const { adminAPI, showError, showSuccess } = vi.hoisted(() => ({
  adminAPI: {
    users: { getUserApiKeys: vi.fn(), update: vi.fn() },
    groups: { getAll: vi.fn() },
    apiKeys: { updateApiKeyGroup: vi.fn() },
  },
  showError: vi.fn(),
  showSuccess: vi.fn(),
}))
vi.mock('@/api/admin', () => ({ adminAPI }))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError, showSuccess }) }))
vi.mock('vue-i18n', async importOriginal => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key }),
}))
enableAutoUnmount(afterEach)

const user = (id: number) => ({ id, email: `user${id}@example.com`, username: `user${id}` })
const group = (id: number, name: string) => ({ id, name, platform: 'anthropic', subscription_type: 'standard', rate_multiplier: 1 })
const key = (id: number, groupId: number | null, name = `Key ${id}`) => ({
  id, name, status: 'active', group_id: groupId,
  group: groupId === null ? null : group(groupId, `Group ${groupId}`),
  created_at: '2026-01-01T00:00:00Z',
  key: 'sk-must-never-be-rendered',
})
const baseDialog = { props: ['show'], template: '<section v-if="show"><slot /></section>' }
const namedStub = (prop: string) => ({ props: [prop], template: `<span>{{ ${prop} }}</span>` })
async function openModal(target = user(1)) {
  adminAPI.users.getUserApiKeys.mockResolvedValue({ items: [key(11, 1)] })
  adminAPI.groups.getAll.mockResolvedValue([group(1, 'Group 1'), group(2, 'Group 2')])
  const wrapper = mount(UserApiKeysModal, {
    attachTo: document.body,
    props: { show: false, user: null },
    global: { stubs: { BaseDialog: baseDialog, GroupBadge: namedStub('name'), GroupOptionItem: namedStub('name') } },
  })
  await wrapper.setProps({ user: target })
  await wrapper.setProps({ show: true })
  await flushPromises()
  return wrapper
}
function teleportedButton(text: string) {
  const found = [...document.querySelectorAll('button')].filter(button => button.textContent?.trim() === text).at(-1)
  expect(found, `missing teleported button ${text}`).toBeDefined()
  return found!
}
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

// Requirement: admin key listings are summaries (never secrets), group changes
// target one key, and a reopened/user-switched dialog owns only its own responses.
describe('UserApiKeysModal group assignment boundaries', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('loads summaries for the selected user without rendering key secrets', async () => {
    const wrapper = await openModal()
    expect(adminAPI.users.getUserApiKeys).toHaveBeenCalledWith(1)
    expect(wrapper.text()).toContain('Key 11')
    expect(wrapper.text()).toContain('user1@example.com')
    expect(wrapper.text()).not.toContain('sk-must-never-be-rendered')
  })

  it('updates only the chosen key, reports automatic access grants, and ignores a duplicate selection', async () => {
    const wrapper = await openModal()
    await wrapper.get('button').trigger('click')
    teleportedButton('Group 1').click()
    await flushPromises()
    expect(adminAPI.apiKeys.updateApiKeyGroup).not.toHaveBeenCalled()

    await wrapper.get('button').trigger('click')
    const pending = deferred<{ api_key: ReturnType<typeof key>; auto_granted_group_access: boolean; granted_group_name?: string }>()
    adminAPI.apiKeys.updateApiKeyGroup.mockReturnValueOnce(pending.promise)
    teleportedButton('Group 2').click()
    await flushPromises()
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
    pending.resolve({ api_key: key(11, 2), auto_granted_group_access: true, granted_group_name: 'Group 2' })
    await flushPromises()
    expect(adminAPI.apiKeys.updateApiKeyGroup).toHaveBeenCalledTimes(1)
    expect(adminAPI.apiKeys.updateApiKeyGroup).toHaveBeenCalledWith(11, 2)
    expect(wrapper.text()).toContain('Group 2')
    expect(wrapper.text()).not.toContain('sk-must-never-be-rendered')
    expect(showSuccess).toHaveBeenCalledWith('admin.users.groupChangedWithGrant:{"group":"Group 2"}')
    expect(wrapper.get('button').attributes('disabled')).toBeUndefined()
  })

  it('keeps the prior group after a rejected assignment and supports Escape/outside cancellation without writes', async () => {
    const wrapper = await openModal()
    await wrapper.get('button').trigger('click')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(document.body.textContent).not.toContain('Group 2')
    expect(adminAPI.apiKeys.updateApiKeyGroup).not.toHaveBeenCalled()

    await wrapper.get('button').trigger('click')
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(document.body.textContent).not.toContain('Group 2')
    expect(adminAPI.apiKeys.updateApiKeyGroup).not.toHaveBeenCalled()

    await wrapper.get('button').trigger('click')
    adminAPI.apiKeys.updateApiKeyGroup.mockRejectedValueOnce(new Error('assignment denied'))
    teleportedButton('Group 2').click()
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('assignment denied')
    expect(wrapper.text()).toContain('Group 1')
    expect(wrapper.text()).not.toContain('Group 2')
    expect(wrapper.get('button').attributes('disabled')).toBeUndefined()
  })

  it('unbinds a group with null and does not write when an unbound key selects None', async () => {
    const wrapper = await openModal()
    adminAPI.users.getUserApiKeys.mockResolvedValue({ items: [key(12, null)] })
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    await flushPromises()
    await wrapper.get('button').trigger('click')
    teleportedButton('admin.users.none').click()
    await flushPromises()
    expect(adminAPI.apiKeys.updateApiKeyGroup).not.toHaveBeenCalled()

    adminAPI.users.getUserApiKeys.mockResolvedValue({ items: [key(11, 1)] })
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    await flushPromises()
    await wrapper.get('button').trigger('click')
    adminAPI.apiKeys.updateApiKeyGroup.mockResolvedValueOnce({ api_key: key(11, null), auto_granted_group_access: false })
    teleportedButton('admin.users.none').click()
    await flushPromises()
    expect(adminAPI.apiKeys.updateApiKeyGroup).toHaveBeenCalledWith(11, null)
    expect(wrapper.text()).toContain('admin.users.none')
  })

  it.each(['resolve', 'reject'] as const)('ignores the previous user request when it %ss after a user switch', async outcome => {
    const old = deferred<{ items: ReturnType<typeof key>[] }>()
    adminAPI.users.getUserApiKeys.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ items: [key(22, 2, 'Current key')] })
    adminAPI.groups.getAll.mockResolvedValue([group(2, 'Group 2')])
    const wrapper = await openModal()
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ user: user(2) })
    await wrapper.setProps({ show: true })
    await flushPromises()
    if (outcome === 'resolve') old.resolve({ items: [key(11, 1, 'Old user key')] })
    else old.reject(new Error('old user failure'))
    await flushPromises()
    expect(wrapper.text()).toContain('Current key')
    expect(wrapper.text()).not.toContain('Old user key')
    expect(showError).not.toHaveBeenCalled()
  })

  it('does not let an obsolete assignment clear a newer pending update for the same key', async () => {
    const wrapper = await openModal()
    const old = deferred<{ api_key: ReturnType<typeof key>; auto_granted_group_access: boolean }>()
    const current = deferred<{ api_key: ReturnType<typeof key>; auto_granted_group_access: boolean }>()
    adminAPI.apiKeys.updateApiKeyGroup.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)

    await wrapper.get('button').trigger('click')
    teleportedButton('Group 2').click()
    await flushPromises()
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    await flushPromises()
    await wrapper.get('button').trigger('click')
    teleportedButton('Group 2').click()
    await flushPromises()

    old.resolve({ api_key: key(11, 2), auto_granted_group_access: false })
    await flushPromises()
    expect(showSuccess).not.toHaveBeenCalled()
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('Group 1')

    current.resolve({ api_key: key(11, 2), auto_granted_group_access: false })
    await flushPromises()
    expect(showSuccess).toHaveBeenCalledWith('admin.users.groupChangedSuccess')
    expect(wrapper.get('button').attributes('disabled')).toBeUndefined()
    expect(wrapper.text()).toContain('Group 2')
  })

  it('keeps the reopened dialog loading until its own key request settles', async () => {
    const old = deferred<{ items: ReturnType<typeof key>[] }>()
    const current = deferred<{ items: ReturnType<typeof key>[] }>()
    adminAPI.users.getUserApiKeys.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
    adminAPI.groups.getAll.mockResolvedValue([group(2, 'Group 2')])
    const wrapper = await openModal()
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    old.resolve({ items: [key(11, 1, 'Old key')] })
    await flushPromises()
    expect(wrapper.text()).not.toContain('Old key')
    expect(wrapper.text()).not.toContain('Current key')
    current.resolve({ items: [key(22, 2, 'Current key')] })
    await flushPromises()
    expect(wrapper.text()).toContain('Current key')
  })
})
