import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import TLSFingerprintProfilesModal from '../TLSFingerprintProfilesModal.vue'

const { adminAPI, showError, showSuccess } = vi.hoisted(() => ({
  adminAPI: {
    tlsFingerprintProfiles: { list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  },
  showError: vi.fn(),
  showSuccess: vi.fn(),
}))
vi.mock('@/api/admin', () => ({ adminAPI }))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError, showSuccess }) }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
enableAutoUnmount(afterEach)

const baseDialog = { props: ['show'], template: '<section v-if="show"><slot /><slot name="footer" /></section>' }
const confirmDialog = {
  props: ['show'],
  template: '<div v-if="show"><button class="confirm" @click="$emit(\'confirm\')">confirm</button><button class="cancel" @click="$emit(\'cancel\')">cancel</button></div>',
}
const profile = {
  id: 5, name: 'Browser TLS', description: null, enable_grease: true,
  cipher_suites: [4865, 4866], curves: [29, 23], point_formats: [0],
  signature_algorithms: [1027, 2052], alpn_protocols: ['h2', 'http/1.1'],
  supported_versions: [772, 771], key_share_groups: [29], psk_modes: [1], extensions: [0, 5],
}
async function mountModal() {
  const wrapper = mount(TLSFingerprintProfilesModal, {
    attachTo: document.body,
    props: { show: false },
    global: {
      stubs: {
        BaseDialog: baseDialog,
        ConfirmDialog: confirmDialog,
        Toggle: { template: '<button class="toggle" @click="$emit(\'update:modelValue\', !modelValue)" />', props: ['modelValue'] },
        Icon: { template: '<span />' },
      },
    },
  })
  await wrapper.setProps({ show: true })
  await flushPromises()
  return wrapper
}
function button(wrapper: VueWrapper, text: string) {
  const found = wrapper.findAll('button').find(item => item.text() === text)
  expect(found, `missing button ${text}`).toBeDefined()
  return found!
}
function titledButton(wrapper: VueWrapper, title: string) {
  const found = wrapper.findAll('button').find(item => item.attributes('title') === title)
  expect(found, `missing titled button ${title}`).toBeDefined()
  return found!
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(res => { resolve = res })
  return { promise, resolve }
}

// Requirement: generated YAML uses the documented flat profile fields; create,
// update and delete are separate writes and cancellation/failure preserves state.
describe('TLSFingerprintProfilesModal parsing and mutations', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    adminAPI.tlsFingerprintProfiles.list.mockResolvedValue([profile])
  })
  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('renders profile details with capped ALPN badges and reports an empty list', async () => {
    adminAPI.tlsFingerprintProfiles.list.mockResolvedValueOnce([{ ...profile, alpn_protocols: ['h2', 'http/1.1', 'h3', 'extra'] }])
    const wrapper = await mountModal()
    await flushPromises()
    expect(wrapper.text()).toContain('Browser TLS')
    expect(wrapper.text()).toContain('—')
    expect(wrapper.text()).toContain('+1')
    expect(wrapper.findAll('.badge').map(badge => badge.text())).toEqual(['h2', 'http/1.1', 'h3'])

    adminAPI.tlsFingerprintProfiles.list.mockResolvedValueOnce([])
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    await flushPromises()
    expect(wrapper.text()).toContain('admin.tlsFingerprintProfiles.noProfiles')
  })

  it('parses pasted YAML fields and creates a normalized numeric/string array payload', async () => {
    const wrapper = await mountModal()
    await flushPromises()
    await button(wrapper, 'admin.tlsFingerprintProfiles.createProfile').trigger('click')
    const textareas = wrapper.findAll('textarea')
    await textareas[0].setValue(`# generated profile
profile_key:
  name: "Imported TLS"
  enable_grease: true
  cipher_suites: [4865, 4866]
  curves: [29, 23]
  alpn_protocols: ["h2", "http/1.1"]
  unsupported: value
`)
    await button(wrapper, 'admin.tlsFingerprintProfiles.form.parseYaml').trigger('click')
    expect(showSuccess).toHaveBeenCalledWith('admin.tlsFingerprintProfiles.form.yamlParsed')
    expect((wrapper.get('input[placeholder="admin.tlsFingerprintProfiles.form.namePlaceholder"]').element as HTMLInputElement).value).toBe('Imported TLS')
    expect((textareas[1].element as HTMLTextAreaElement).value).toBe('4865, 4866')
    expect((textareas[2].element as HTMLTextAreaElement).value).toBe('29, 23')
    expect((textareas[9].element as HTMLTextAreaElement).value).toBe('h2, http/1.1')

    await textareas[1].setValue('0x1301, 4866, invalid,')
    await textareas[9].setValue(' h2, , http/1.1 ')
    adminAPI.tlsFingerprintProfiles.create.mockResolvedValueOnce(profile)
    await button(wrapper, 'common.create').trigger('click')
    await flushPromises()
    expect(adminAPI.tlsFingerprintProfiles.create).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Imported TLS', description: null, enable_grease: true,
      cipher_suites: [4865, 4866], curves: [29, 23], alpn_protocols: ['h2', 'http/1.1'],
    }))
    expect(adminAPI.tlsFingerprintProfiles.update).not.toHaveBeenCalled()
    expect(showSuccess).toHaveBeenCalledWith('admin.tlsFingerprintProfiles.createSuccess')
  })

  it('rejects YAML without a name and blank form names without writing', async () => {
    const wrapper = await mountModal()
    await flushPromises()
    await button(wrapper, 'admin.tlsFingerprintProfiles.createProfile').trigger('click')
    await wrapper.findAll('textarea')[0].setValue('cipher_suites: [4865]')
    await button(wrapper, 'admin.tlsFingerprintProfiles.form.parseYaml').trigger('click')
    expect(showError).toHaveBeenCalledWith('admin.tlsFingerprintProfiles.form.yamlParseFailed')
    await button(wrapper, 'common.create').trigger('click')
    expect(showError).toHaveBeenCalledWith('admin.tlsFingerprintProfiles.form.name common.required')
    expect(adminAPI.tlsFingerprintProfiles.create).not.toHaveBeenCalled()
  })

  it('edits by profile id and retains the draft after a rejected update', async () => {
    expectConsoleDiagnostic('error', 'Error saving TLS fingerprint profile:')
    const wrapper = await mountModal()
    await flushPromises()
    await titledButton(wrapper, 'common.edit').trigger('click')
    const textareas = wrapper.findAll('textarea')
    expect((wrapper.get('input[placeholder="admin.tlsFingerprintProfiles.form.namePlaceholder"]').element as HTMLInputElement).value).toBe('Browser TLS')
    expect((textareas[1].element as HTMLTextAreaElement).value).toBe('0x1301, 0x1302')
    await wrapper.get('input[placeholder="admin.tlsFingerprintProfiles.form.namePlaceholder"]').setValue('Renamed TLS')
    adminAPI.tlsFingerprintProfiles.update.mockRejectedValueOnce({ response: { data: { detail: 'update denied' } } })
    await button(wrapper, 'common.update').trigger('click')
    await flushPromises()
    expect(adminAPI.tlsFingerprintProfiles.update).toHaveBeenCalledWith(5, expect.objectContaining({ name: 'Renamed TLS' }))
    expect(showError).toHaveBeenCalledWith('update denied')
    expect((wrapper.get('input[placeholder="admin.tlsFingerprintProfiles.form.namePlaceholder"]').element as HTMLInputElement).value).toBe('Renamed TLS')
    expect(adminAPI.tlsFingerprintProfiles.create).not.toHaveBeenCalled()
  })

  it('does not delete on cancellation and keeps the confirmation after a rejected delete', async () => {
    expectConsoleDiagnostic('error', 'Error deleting TLS fingerprint profile:')
    const wrapper = await mountModal()
    await flushPromises()
    await titledButton(wrapper, 'common.delete').trigger('click')
    await wrapper.get('button.cancel').trigger('click')
    expect(adminAPI.tlsFingerprintProfiles.delete).not.toHaveBeenCalled()

    await titledButton(wrapper, 'common.delete').trigger('click')
    adminAPI.tlsFingerprintProfiles.delete.mockRejectedValueOnce({ response: { data: { detail: 'delete denied' } } })
    await wrapper.get('button.confirm').trigger('click')
    await flushPromises()
    expect(adminAPI.tlsFingerprintProfiles.delete).toHaveBeenCalledWith(5)
    expect(showError).toHaveBeenCalledWith('delete denied')
    expect(wrapper.find('button.confirm').exists()).toBe(true)

    adminAPI.tlsFingerprintProfiles.delete.mockResolvedValueOnce(undefined)
    await wrapper.get('button.confirm').trigger('click')
    await flushPromises()
    expect(wrapper.find('button.confirm').exists()).toBe(false)
    expect(adminAPI.tlsFingerprintProfiles.list).toHaveBeenCalledTimes(2)
    expect(showSuccess).toHaveBeenCalledWith('admin.tlsFingerprintProfiles.deleteSuccess')
  })

  it('ignores a previous list response after the profiles dialog is reopened', async () => {
    const old = deferred<typeof profile[]>()
    adminAPI.tlsFingerprintProfiles.list.mockReturnValueOnce(old.promise).mockResolvedValueOnce([{ ...profile, id: 6, name: 'Current TLS' }])
    const wrapper = await mountModal()
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    await flushPromises()
    old.resolve([{ ...profile, name: 'Old TLS' }])
    await flushPromises()
    expect(wrapper.text()).toContain('Current TLS')
    expect(wrapper.text()).not.toContain('Old TLS')
  })

  it('reports a failed initial load without allowing a delete of stale rows', async () => {
    expectConsoleDiagnostic('error', 'Error loading TLS fingerprint profiles:')
    adminAPI.tlsFingerprintProfiles.list.mockRejectedValueOnce(new Error('offline'))
    const wrapper = await mountModal()
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('admin.tlsFingerprintProfiles.loadFailed')
    expect(wrapper.text()).not.toContain('Browser TLS')
    expect(wrapper.findAll('button[title="common.delete"]')).toHaveLength(0)
    expect(adminAPI.tlsFingerprintProfiles.delete).not.toHaveBeenCalled()
  })
})
