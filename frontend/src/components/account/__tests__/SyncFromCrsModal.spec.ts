import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SyncFromCrsModal from '../SyncFromCrsModal.vue'
import { adminAPI } from '@/api/admin'

const { showError, showSuccess } = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn() }))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError, showSuccess }) }))
vi.mock('@/api/admin', () => ({ adminAPI: { accounts: { previewFromCrs: vi.fn(), syncFromCrs: vi.fn() } } }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
const preview = {
  existing_accounts: [{ crs_account_id: 'old', platform: 'openai', type: 'oauth', name: 'Existing' }],
  new_accounts: [
    { crs_account_id: 'a', platform: 'anthropic', type: 'oauth', name: 'New A' },
    { crs_account_id: 'b', platform: 'gemini', type: 'apikey', name: 'New B' }
  ]
}
const footer = (wrapper: ReturnType<typeof mount>, text: string) => wrapper.findAll('button').find(button => button.text() === text)!

// Import credentials stay in the input step, preview auto-selects new accounts,
// and cancellation/retry must never turn an old selection into a write.
describe('SyncFromCrsModal', () => {
  beforeEach(() => {
    vi.mocked(adminAPI.accounts.previewFromCrs).mockReset()
    vi.mocked(adminAPI.accounts.syncFromCrs).mockReset()
    showError.mockReset()
    showSuccess.mockReset()
  })

  it('guards preview and sync writes, supports back/cancel, and resets secrets on reopen', async () => {
    const wrapper = mount(SyncFromCrsModal, {
      props: { show: false },
      global: { stubs: { BaseDialog: { props: ['show'], template: '<div v-if="show"><slot /><slot name="footer" /></div>' } } }
    })
    await wrapper.setProps({ show: true })
    await wrapper.get('#sync-from-crs-form').trigger('submit.prevent')
    expect(showError).toHaveBeenCalledWith('admin.accounts.syncMissingFields')
    expect(adminAPI.accounts.previewFromCrs).not.toHaveBeenCalled()
    await wrapper.get('#crs-base-url').setValue(' https://crs.example ')
    await wrapper.get('#crs-username').setValue(' admin ')
    await wrapper.get('#crs-password').setValue(' secret ')

    let finishPreview!: (value: typeof preview) => void
    vi.mocked(adminAPI.accounts.previewFromCrs).mockReturnValueOnce(new Promise(resolve => { finishPreview = resolve }))
    await wrapper.get('#sync-from-crs-form').trigger('submit.prevent')
    expect(footer(wrapper, 'common.cancel').attributes('disabled')).toBeDefined()
    footer(wrapper, 'common.cancel').trigger('click')
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(adminAPI.accounts.previewFromCrs).toHaveBeenCalledWith({ base_url: 'https://crs.example', username: 'admin', password: ' secret ' })
    finishPreview(preview)
    await flushPromises()
    expect(wrapper.text()).toContain('Existing')
    expect(wrapper.text()).toContain('New A')
    expect(wrapper.findAll('input[type="checkbox"]').filter(input => (input.element as HTMLInputElement).checked)).toHaveLength(2)
    expect(footer(wrapper, 'admin.accounts.syncNow').attributes('disabled')).toBeUndefined()

    await footer(wrapper, 'admin.accounts.crsBack').trigger('click')
    expect(wrapper.get('#crs-password').element.value).toBe(' secret ')
    vi.mocked(adminAPI.accounts.previewFromCrs).mockRejectedValueOnce({ message: 'preview refused' })
    await wrapper.get('#sync-from-crs-form').trigger('submit.prevent')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('preview refused')
    expect(wrapper.emitted('close')).toBeUndefined()
    vi.mocked(adminAPI.accounts.previewFromCrs).mockResolvedValueOnce(preview)
    await wrapper.get('#sync-from-crs-form').trigger('submit.prevent')
    await flushPromises()
    await wrapper.findAll('input[type="checkbox"]').at(-1)!.setValue(false)
    expect(footer(wrapper, 'admin.accounts.syncNow').attributes('disabled')).toBeUndefined()
    await wrapper.findAll('button').find(button => button.text() === 'admin.accounts.crsSelectNone')!.trigger('click')
    expect(footer(wrapper, 'admin.accounts.syncNow').attributes('disabled')).toBeDefined()
    await wrapper.findAll('button').find(button => button.text() === 'admin.accounts.crsSelectAll')!.trigger('click')
    await wrapper.findAll('input[type="checkbox"]').at(-1)!.setValue(false)

    let finishSync!: (value: unknown) => void
    vi.mocked(adminAPI.accounts.syncFromCrs).mockReturnValueOnce(new Promise(resolve => { finishSync = resolve }))
    footer(wrapper, 'admin.accounts.syncNow').trigger('click')
    await wrapper.vm.handleSync()
    expect(adminAPI.accounts.syncFromCrs).toHaveBeenCalledTimes(1)
    expect(adminAPI.accounts.syncFromCrs).toHaveBeenCalledWith({
      base_url: 'https://crs.example', username: 'admin', password: ' secret ', sync_proxies: true, selected_account_ids: ['a']
    })
    expect(footer(wrapper, 'admin.accounts.crsBack').attributes('disabled')).toBeDefined()
    await footer(wrapper, 'admin.accounts.crsBack').trigger('click')
    expect(wrapper.emitted('close')).toBeUndefined()
    finishSync({ created: 1, updated: 0, failed: 1, items: [
      { kind: 'account', crs_account_id: 'a', action: 'created' },
      { kind: 'account', crs_account_id: 'old', action: 'failed', error: 'write refused' },
      { kind: 'account', crs_account_id: 'b', action: 'skipped', error: 'not selected' }
    ] })
    await flushPromises()
    expect(wrapper.text()).toContain('write refused')
    expect(wrapper.text()).not.toContain('not selected')
    expect(showError).toHaveBeenCalledWith('admin.accounts.syncCompletedWithErrors')
    expect(wrapper.emitted('synced')).toHaveLength(1)
    footer(wrapper, 'common.close').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)

    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    expect(wrapper.get('#crs-password').element.value).toBe('')
    expect(wrapper.get('#crs-username').element.value).toBe('')
    expect(wrapper.get('#crs-base-url').element.value).toBe('')
    expect(wrapper.find('input[type="checkbox"]').element.checked).toBe(true)
    wrapper.unmount()
  })

  it('allows updating existing accounts when preview has no new accounts and reports sync failure', async () => {
    const wrapper = mount(SyncFromCrsModal, {
      props: { show: true },
      global: { stubs: { BaseDialog: { props: ['show'], template: '<div><slot /><slot name="footer" /></div>' } } }
    })
    await wrapper.get('#crs-base-url').setValue('https://crs.example')
    await wrapper.get('#crs-username').setValue('admin')
    await wrapper.get('#crs-password').setValue('secret')
    vi.mocked(adminAPI.accounts.previewFromCrs).mockResolvedValueOnce({ existing_accounts: preview.existing_accounts, new_accounts: [] })
    await wrapper.get('#sync-from-crs-form').trigger('submit.prevent')
    await flushPromises()
    expect(wrapper.text()).toContain('admin.accounts.crsNoNewAccounts')
    expect(wrapper.text()).toContain('admin.accounts.crsWillUpdate')
    expect(footer(wrapper, 'admin.accounts.syncNow').attributes('disabled')).toBeUndefined()
    vi.mocked(adminAPI.accounts.syncFromCrs).mockRejectedValueOnce({})
    footer(wrapper, 'admin.accounts.syncNow').trigger('click')
    await flushPromises()
    expect(adminAPI.accounts.syncFromCrs).toHaveBeenCalledWith({
      base_url: 'https://crs.example', username: 'admin', password: 'secret', sync_proxies: true, selected_account_ids: []
    })
    expect(showError).toHaveBeenCalledWith('admin.accounts.syncFailed')
    expect(wrapper.emitted('synced')).toBeUndefined()
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(footer(wrapper, 'admin.accounts.syncNow').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })
})
