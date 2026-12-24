import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import MonitorTemplateApplyPickerDialog from '../MonitorTemplateApplyPickerDialog.vue'

const { adminAPI, showError, showSuccess } = vi.hoisted(() => ({
  adminAPI: { channelMonitorTemplate: { listAssociatedMonitors: vi.fn(), apply: vi.fn() } },
  showError: vi.fn(),
  showSuccess: vi.fn(),
}))
vi.mock('@/api/admin', () => ({ adminAPI }))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError, showSuccess }) }))
vi.mock('@/utils/apiError', () => ({ extractApiErrorMessage: (error: Error) => error.message }))
vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key }),
}))
enableAutoUnmount(afterEach)

const baseDialog = { props: ['show'], template: '<section v-if="show"><slot /><slot name="footer" /></section>' }
const monitors = [
  { id: 1, name: 'Primary', provider: 'openai', api_mode: 'chat', enabled: true },
  { id: 2, name: 'Disabled backup', provider: 'anthropic', enabled: false },
]
function mountDialog() {
  return mount(MonitorTemplateApplyPickerDialog, {
    props: { show: true, templateId: 7, templateName: 'Template' },
    global: { stubs: { BaseDialog: baseDialog } },
  })
}
function button(wrapper: VueWrapper, text: string) {
  const found = wrapper.findAll('button').find(item => item.text().includes(text))
  expect(found, `missing button ${text}; rendered: ${wrapper.findAll('button').map(item => item.text()).join(' | ')}`).toBeDefined()
  return found!
}
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

// Requirement: applying a template requires an explicit non-empty monitor
// selection; cancellation/failure writes nothing and stale dialogs emit nothing.
describe('MonitorTemplateApplyPickerDialog selection and request ownership', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    adminAPI.channelMonitorTemplate.listAssociatedMonitors.mockResolvedValue({ items: monitors })
  })
  afterEach(() => vi.restoreAllMocks())

  it('loads associated monitors with all selected and displays disabled providers', async () => {
    const wrapper = mountDialog()
    await flushPromises()
    expect(adminAPI.channelMonitorTemplate.listAssociatedMonitors).toHaveBeenCalledWith(7)
    expect(wrapper.findAll('input[type="checkbox"]').map(input => (input.element as HTMLInputElement).checked)).toEqual([true, true])
    expect(wrapper.text()).toContain('Disabled backup')
    expect(wrapper.text()).toContain('openai')
    expect(button(wrapper, 'applyPickerConfirm').text()).toContain('"n":2')
  })

  it('requires an explicit selection, applies only chosen IDs once, and emits the affected count', async () => {
    const wrapper = mountDialog()
    await flushPromises()
    await button(wrapper, 'selectNone').trigger('click')
    expect(button(wrapper, 'applyPickerConfirm').attributes('disabled')).toBeDefined()
    await button(wrapper, 'applyPickerConfirm').trigger('click')
    expect(adminAPI.channelMonitorTemplate.apply).not.toHaveBeenCalled()

    await wrapper.findAll('li')[1].trigger('click')
    const pending = deferred<{ affected: number }>()
    adminAPI.channelMonitorTemplate.apply.mockReturnValueOnce(pending.promise)
    const applyButton = button(wrapper, 'applyPickerConfirm')
    await applyButton.trigger('click')
    expect(applyButton.attributes('disabled')).toBeDefined()
    expect(applyButton.text()).toBe('common.submitting')
    await applyButton.trigger('click')
    expect(adminAPI.channelMonitorTemplate.apply).toHaveBeenCalledTimes(1)
    expect(adminAPI.channelMonitorTemplate.apply).toHaveBeenCalledWith(7, [2])
    pending.resolve({ affected: 1 })
    await flushPromises()
    expect(wrapper.emitted('applied')).toEqual([[1]])
    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(showSuccess).toHaveBeenCalledWith('admin.channelMonitor.template.applySuccess:{"n":1}')
  })

  it('keeps the selection and dialog open after a rejected apply so it can be retried', async () => {
    const wrapper = mountDialog()
    await flushPromises()
    await button(wrapper, 'selectNone').trigger('click')
    await wrapper.findAll('li')[0].trigger('click')
    adminAPI.channelMonitorTemplate.apply.mockRejectedValueOnce(new Error('apply denied'))
    await button(wrapper, 'applyPickerConfirm').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('apply denied')
    expect(wrapper.emitted('applied')).toBeUndefined()
    expect(wrapper.emitted('close')).toBeUndefined()
    expect((wrapper.findAll('input[type="checkbox"]')[0].element as HTMLInputElement).checked).toBe(true)
    expect(button(wrapper, 'applyPickerConfirm').attributes('disabled')).toBeUndefined()
  })

  it('cancels without applying and reports a load failure without enabling an empty apply', async () => {
    const wrapper = mountDialog()
    await flushPromises()
    await button(wrapper, 'common.cancel').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(adminAPI.channelMonitorTemplate.apply).not.toHaveBeenCalled()

    adminAPI.channelMonitorTemplate.listAssociatedMonitors.mockRejectedValueOnce(new Error('list denied'))
    await wrapper.setProps({ templateId: 8 })
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('list denied')
    expect(wrapper.text()).toContain('admin.channelMonitor.template.applyPickerEmpty')
    expect(button(wrapper, 'applyPickerConfirm').attributes('disabled')).toBeDefined()
    expect(adminAPI.channelMonitorTemplate.apply).not.toHaveBeenCalled()
  })

  it.each(['resolve', 'reject'] as const)('ignores an old associated-monitor request that %ss after switching templates', async outcome => {
    const old = deferred<{ items: typeof monitors }>()
    adminAPI.channelMonitorTemplate.listAssociatedMonitors.mockReturnValueOnce(old.promise).mockResolvedValueOnce({
      items: [{ id: 3, name: 'Current monitor', provider: 'openai', api_mode: 'responses', enabled: true }],
    })
    const wrapper = mountDialog()
    await wrapper.setProps({ templateId: 8, templateName: 'Current' })
    await flushPromises()
    if (outcome === 'resolve') old.resolve({ items: monitors })
    else old.reject(new Error('old list failed'))
    await flushPromises()
    expect(wrapper.text()).toContain('Current monitor')
    expect(wrapper.text()).not.toContain('Primary')
    expect(showError).not.toHaveBeenCalled()
  })

  it('does not emit success or close a reopened dialog when an older apply resolves', async () => {
    const old = deferred<{ affected: number }>()
    adminAPI.channelMonitorTemplate.apply.mockReturnValueOnce(old.promise)
    const wrapper = mountDialog()
    await flushPromises()
    await button(wrapper, 'applyPickerConfirm').trigger('click')
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    await flushPromises()
    old.resolve({ affected: 2 })
    await flushPromises()
    expect(wrapper.emitted('applied')).toBeUndefined()
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(showSuccess).not.toHaveBeenCalled()
    expect(button(wrapper, 'applyPickerConfirm').attributes('disabled')).toBeUndefined()
  })
})
