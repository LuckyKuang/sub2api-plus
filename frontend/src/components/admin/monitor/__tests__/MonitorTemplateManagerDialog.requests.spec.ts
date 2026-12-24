import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, shallowMount } from '@vue/test-utils'

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key }),
}))
enableAutoUnmount(afterEach)

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

import MonitorTemplateManagerDialog from '../MonitorTemplateManagerDialog.vue'
const { list, create, update, del, showError, showSuccess } = vi.hoisted(() => ({
  list: vi.fn(), create: vi.fn(), update: vi.fn(), del: vi.fn(), showError: vi.fn(), showSuccess: vi.fn(),
}))
vi.mock('@/api/admin', () => ({
  adminAPI: {
    channelMonitorTemplate: {
      list,
      create,
      update,
      del,
    },
  },
}))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError, showSuccess }) }))
const response = (name: string) => ({ items: [{ id: 1, name, provider: 'anthropic', body_override_mode: 'off' }] })
function mountDialog() {
  return shallowMount(MonitorTemplateManagerDialog, {
    props: { show: true },
    global: {
      stubs: {
        BaseDialog: {
          props: ['show', 'title', 'width'],
          emits: ['close'],
          template: '<div><slot /><slot name="footer" /></div>',
        },
        ConfirmDialog: {
          props: ['show', 'message'],
          emits: ['confirm', 'cancel'],
          template: '<div v-if="show" data-test="confirm-dialog"><span>{{ message }}</span><button data-test="confirm" @click="$emit(\'confirm\')">yes</button><button data-test="cancel" @click="$emit(\'cancel\')">no</button></div>',
        },
        MonitorTemplateApplyPickerDialog: {
          props: ['show', 'templateId', 'templateName'],
          emits: ['close', 'applied'],
          template: '<div v-if="show" data-test="apply-picker"><button data-test="applied" @click="$emit(\'applied\', 2)">apply</button></div>',
        },
        MonitorAdvancedRequestConfig: true,
      },
    },
  })
}
describe('monitor template list requests', () => {
  beforeEach(() => { vi.resetAllMocks() })
  it.each(['resolve', 'reject'] as const)('ignores an old dialog request that %ss', async outcome => {
    const old = deferred<ReturnType<typeof response>>()
    list.mockReturnValueOnce(old.promise).mockResolvedValueOnce(response('current-template'))
    const wrapper = mountDialog()
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    await flushPromises()
    if (outcome === 'resolve') old.resolve(response('old-template'))
    else old.reject(new Error('obsolete error'))
    await flushPromises()
    expect(wrapper.text()).toContain('current-template')
    expect(wrapper.text()).not.toContain('old-template')
    expect(showError).not.toHaveBeenCalled()
  })
  it('keeps the reopened dialog loading until its own request completes', async () => {
    const old = deferred<ReturnType<typeof response>>()
    const current = deferred<ReturnType<typeof response>>()
    list.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
    const wrapper = mountDialog()
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    old.resolve(response('old-template'))
    await flushPromises()
    expect(wrapper.text()).toContain('common.loading')
    current.resolve(response('current-template'))
    await flushPromises()
    expect(wrapper.text()).toContain('current-template')
  })
  it('does not report an error after closing the dialog', async () => {
    const request = deferred<ReturnType<typeof response>>()
    list.mockReturnValueOnce(request.promise)
    const wrapper = mountDialog()
    await wrapper.setProps({ show: false })
    request.reject(new Error('closed dialog'))
    await flushPromises()
    expect(showError).not.toHaveBeenCalled()
  })
})

describe('monitor template management actions', () => {
  const templates = () => ({
    items: [
      {
        id: 1,
        name: 'anthropic-template',
        provider: 'anthropic',
        api_mode: 'chat_completions',
        body_override_mode: 'merge',
        description: 'anthropic desc',
        extra_headers: { 'x-a': '1' },
        associated_monitors: 0,
      },
      {
        id: 2,
        name: 'openai-template',
        provider: 'openai',
        api_mode: 'responses',
        body_override_mode: 'replace',
        description: '',
        extra_headers: {},
        associated_monitors: 3,
      },
    ],
  })

  beforeEach(() => {
    vi.resetAllMocks()
    list.mockResolvedValue(templates())
    create.mockResolvedValue({})
    update.mockResolvedValue({})
    del.mockResolvedValue({})
  })

  it('filters templates by provider tab and applies templates through the picker', async () => {
    const wrapper = mountDialog()
    await flushPromises()

    expect(wrapper.text()).toContain('anthropic-template')
    expect(wrapper.text()).not.toContain('openai-template')
    const tabs = wrapper.findAll('[role="tab"]')
    const openaiTab = tabs.find(tab => tab.text().includes('monitorCommon.providers.openai'))!
    await openaiTab.trigger('click')
    expect(wrapper.text()).toContain('openai-template')
    expect(wrapper.text()).not.toContain('anthropic-template')
    expect(wrapper.text()).toContain('admin.channelMonitor.form.apiModeResponses')
    expect(wrapper.text()).toContain('admin.channelMonitor.template.associatedCount')

    const applyButton = wrapper.findAll('button').find(button => button.text().includes('admin.channelMonitor.template.applyButton'))!
    expect(applyButton.attributes('disabled')).toBeUndefined()
    await applyButton.trigger('click')
    expect(wrapper.get('[data-test="apply-picker"]').exists()).toBe(true)
    const callsBefore = list.mock.calls.length
    await wrapper.get('[data-test="applied"]').trigger('click')
    await flushPromises()
    expect(list.mock.calls.length).toBeGreaterThan(callsBefore)
    expect(wrapper.emitted('updated')).toBeTruthy()

    await tabs.find(tab => tab.text().includes('monitorCommon.providers.anthropic'))!.trigger('click')
    const disabledApply = wrapper.findAll('button').find(button => button.text().includes('admin.channelMonitor.template.applyButton'))!
    expect(disabledApply.attributes('disabled')).toBeDefined()
  })

  it('validates and creates a normalized OpenAI template with stream probe support', async () => {
    list.mockResolvedValue({ items: [] })
    const wrapper = mountDialog()
    await flushPromises()
    await wrapper.findAll('button').find(button => button.text().includes('admin.channelMonitor.template.createButton'))!.trigger('click')
    const vm = wrapper.vm as any
    await wrapper.findAll('button').find(button => button.text().includes('common.create'))!.trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('admin.channelMonitor.template.missingName')
    expect(create).not.toHaveBeenCalled()

    Object.assign(vm.form, {
      name: '  New Template  ',
      provider: 'openai',
      api_mode: 'responses',
      description: '  Desc  ',
      extra_headers: { 'x-test': 'yes' },
      stream_probe: true,
      body_override_mode: 'merge',
      body_override: { temperature: 0.5 },
    })
    await flushPromises()
    await wrapper.findAll('button').find(button => button.text().includes('common.create'))!.trigger('click')
    await flushPromises()

    expect(create).toHaveBeenCalledWith({
      name: 'New Template',
      provider: 'openai',
      api_mode: 'responses',
      description: 'Desc',
      extra_headers: { 'x-test': 'yes' },
      stream_probe: true,
      body_override_mode: 'merge',
      body_override: { temperature: 0.5 },
    })
    expect(showSuccess).toHaveBeenCalledWith('admin.channelMonitor.template.createSuccess')
    expect(wrapper.emitted('updated')).toBeTruthy()
    expect(vm.editing).toBeNull()
  })

  it('normalizes non-OpenAI providers to chat completions without stream probes', async () => {
    list.mockResolvedValue({ items: [] })
    const wrapper = mountDialog()
    await flushPromises()
    await wrapper.findAll('button').find(button => button.text().includes('admin.channelMonitor.template.createButton'))!.trigger('click')
    const vm = wrapper.vm as any
    Object.assign(vm.form, {
      name: 'Anthropic Template',
      provider: 'anthropic',
      api_mode: 'responses',
      stream_probe: true,
    })
    vm.form.provider = 'anthropic'
    // Force state after watcher to ensure the submit guard still normalizes it.
    vm.form.api_mode = 'responses'
    vm.form.stream_probe = true
    await wrapper.findAll('button').find(button => button.text().includes('common.create'))!.trigger('click')
    await flushPromises()

    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      provider: 'anthropic',
      api_mode: 'chat_completions',
      stream_probe: false,
    }))
  })

  it('keeps failed creates in the form and allows retry', async () => {
    list.mockResolvedValue({ items: [] })
    create.mockRejectedValueOnce(new Error('duplicate template'))
    const wrapper = mountDialog()
    await flushPromises()
    await wrapper.findAll('button').find(button => button.text().includes('admin.channelMonitor.template.createButton'))!.trigger('click')
    const vm = wrapper.vm as any
    vm.form.name = 'Retry Template'
    await wrapper.findAll('button').find(button => button.text().includes('common.create'))!.trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalled()
    expect(vm.editing).toBe('new')
    expect(vm.submitting).toBe(false)

    create.mockResolvedValueOnce({})
    await wrapper.findAll('button').find(button => button.text().includes('common.create'))!.trigger('click')
    await flushPromises()
    expect(create).toHaveBeenCalledTimes(2)
    expect(vm.editing).toBeNull()
  })

  it('edits existing templates with normalized response API mode and returns to list', async () => {
    const wrapper = mountDialog()
    await flushPromises()
    await wrapper.findAll('[role="tab"]').find(tab => tab.text().includes('monitorCommon.providers.openai'))!.trigger('click')
    const editButton = wrapper.findAll('button').find(button => button.text() === 'common.edit')!
    await editButton.trigger('click')
    const vm = wrapper.vm as any
    expect(vm.editing).toBe(2)
    expect(vm.form).toMatchObject({ id: 2, name: 'openai-template', api_mode: 'responses', body_override_mode: 'replace' })

    vm.form.name = '  Updated  '
    vm.form.description = '  Updated desc  '
    vm.form.stream_probe = true
    await wrapper.findAll('button').find(button => button.text().includes('common.update'))!.trigger('click')
    await flushPromises()
    expect(update).toHaveBeenCalledWith(2, {
      name: 'Updated',
      api_mode: 'responses',
      description: 'Updated desc',
      extra_headers: {},
      stream_probe: true,
      body_override_mode: 'replace',
      body_override: null,
    })
    expect(showSuccess).toHaveBeenCalledWith('admin.channelMonitor.template.updateSuccess')
    expect(vm.editing).toBeNull()

    await wrapper.findAll('button').find(button => button.text() === 'common.edit')!.trigger('click')
    expect(vm.editing).toBe(2)
    await wrapper.findAll('button').find(button => button.text().includes('common.back'))!.trigger('click')
    expect(vm.editing).toBeNull()
  })

  it('deletes templates after confirmation and reports failures without emitting updates', async () => {
    const wrapper = mountDialog()
    await flushPromises()
    const deleteButton = wrapper.findAll('button').find(button => button.text() === 'common.delete')!
    await deleteButton.trigger('click')
    expect(wrapper.get('[data-test="confirm-dialog"]').text()).toContain('admin.channelMonitor.template.deleteConfirm')
    await wrapper.get('[data-test="cancel"]').trigger('click')
    expect(wrapper.find('[data-test="confirm-dialog"]').exists()).toBe(false)
    expect(del).not.toHaveBeenCalled()

    await deleteButton.trigger('click')
    const callsBefore = list.mock.calls.length
    await wrapper.get('[data-test="confirm"]').trigger('click')
    await flushPromises()
    expect(del).toHaveBeenCalledWith(1)
    expect(showSuccess).toHaveBeenCalledWith('admin.channelMonitor.template.deleteSuccess')
    expect(list.mock.calls.length).toBeGreaterThan(callsBefore)
    expect(wrapper.emitted('updated')).toBeTruthy()

    await deleteButton.trigger('click')
    del.mockRejectedValueOnce(new Error('delete denied'))
    await wrapper.get('[data-test="confirm"]').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalled()
    expect(wrapper.find('[data-test="confirm-dialog"]').exists()).toBe(false)
  })
})
