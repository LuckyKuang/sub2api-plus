import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import ErrorPassthroughRulesModal from '../ErrorPassthroughRulesModal.vue'

const mocks = vi.hoisted(() => ({ list: vi.fn(), toggleEnabled: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), showError: vi.fn(), showSuccess: vi.fn() }))
vi.mock('@/api/admin', () => ({ adminAPI: { errorPassthrough: mocks } }))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError: mocks.showError, showSuccess: mocks.showSuccess }) }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
enableAutoUnmount(afterEach)
afterEach(() => vi.restoreAllMocks())
beforeEach(() => vi.resetAllMocks())

function rule(enabled: boolean) {
  return { id: 7, name: 'Rule', enabled, priority: 1, error_codes: [429], keywords: [],
    platforms: [], match_mode: 'any', passthrough_code: true, passthrough_body: true, skip_monitoring: false }
}

async function openRules(enabled = true, options: { rules?: unknown[] } = {}) {
  mocks.list.mockResolvedValue(options.rules ?? [rule(enabled)])
  const wrapper = mount(ErrorPassthroughRulesModal, {
    props: { show: false },
    global: { stubs: {
      BaseDialog: { props: ['show', 'title'], template: '<div v-if="show"><slot /><slot name="footer" /></div>' },
      ConfirmDialog: { props: ['show', 'message'], emits: ['confirm', 'cancel'], template: '<div v-if="show" data-test="confirm-dialog"><span>{{ message }}</span><button data-test="confirm" @click="$emit(\'confirm\')">yes</button><button data-test="cancel" @click="$emit(\'cancel\')">no</button></div>' },
      Icon: true
    } }
  })
  await wrapper.setProps({ show: true })
  await flushPromises()
  return wrapper
}

describe('error passthrough enabled state', () => {
  it.each([true, false])('keeps the server state after two pending clicks (enabled=%s)', async (enabled) => {
    const finishes: Array<(value: unknown) => void> = []
    mocks.toggleEnabled.mockImplementation(() => new Promise(resolve => { finishes.push(resolve) }))
    const wrapper = await openRules(enabled)
    const toggle = wrapper.get('tbody button.relative')
    await toggle.trigger('click')
    await toggle.trigger('click')
    expect(mocks.toggleEnabled.mock.calls).toEqual([[7, !enabled], [7, !enabled]])
    for (const finish of finishes) {
      finish(rule(!enabled))
      await flushPromises()
      expect(toggle.classes().includes('bg-primary-600')).toBe(!enabled)
    }
  })

  it('allows sequential toggles in both directions', async () => {
    mocks.toggleEnabled.mockImplementation((_id: number, enabled: boolean) => Promise.resolve(rule(enabled)))
    const wrapper = await openRules()
    const toggle = wrapper.get('tbody button.relative')
    await toggle.trigger('click')
    await flushPromises()
    expect(toggle.classes()).not.toContain('bg-primary-600')
    await toggle.trigger('click')
    await flushPromises()
    expect(toggle.classes()).toContain('bg-primary-600')
    expect(mocks.toggleEnabled.mock.calls).toEqual([[7, false], [7, true]])
  })

  it('keeps the original state when saving fails', async () => {
    expectConsoleDiagnostic('error', 'Error toggling rule:')
    mocks.toggleEnabled.mockRejectedValue(new Error('offline'))
    const wrapper = await openRules()
    const toggle = wrapper.get('tbody button.relative')
    await toggle.trigger('click')
    await flushPromises()
    expect(toggle.classes()).toContain('bg-primary-600')
    expect(mocks.showError).toHaveBeenCalledWith('admin.errorPassthrough.failedToToggle')
  })
})

describe('error passthrough rule mutations', () => {
  function fullRule() {
    return {
      id: 7, name: 'Rule', description: 'desc', enabled: true, priority: 2,
      error_codes: [429, 500, 502, 503], keywords: ['too long keyword text', 'second'],
      platforms: ['openai', 'anthropic', 'gemini'], match_mode: 'all',
      passthrough_code: false, response_code: 418, passthrough_body: false,
      custom_message: 'custom', skip_monitoring: true
    }
  }

  it('renders summarized rule conditions, platforms and response behavior', async () => {
    mocks.list.mockResolvedValue([fullRule()])
    const wrapper = mount(ErrorPassthroughRulesModal, {
      props: { show: false },
      global: { stubs: {
        BaseDialog: { props: ['show', 'title'], template: '<div v-if="show"><slot /><slot name="footer" /></div>' },
        ConfirmDialog: true, Icon: true
      } }
    })
    await wrapper.setProps({ show: true })
    await flushPromises()

    const text = wrapper.text()
    expect(text).toContain('+1')
    expect(text).toContain('too long k...')
    expect(text).toContain('admin.errorPassthrough.matchMode.all')
    expect(text).toContain('admin.errorPassthrough.code')
    expect(text).toContain('418')
    expect(text).toContain('admin.errorPassthrough.custom')
    expect(text).toContain('admin.errorPassthrough.skipMonitoring')
  })

  it('reports load failures and closes from the footer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.list.mockRejectedValueOnce(new Error('offline'))
    const wrapper = await openRules()
    expect(mocks.showError).toHaveBeenCalledWith('admin.errorPassthrough.failedToLoad')
    await wrapper.findAll('button').find(button => button.text().includes('common.close'))!.trigger('click')
    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('validates and submits a new rule with parsed conditions and passthrough overrides', async () => {
    const wrapper = await openRules()
    await wrapper.findAll('button').find(button => button.text().includes('admin.errorPassthrough.createRule'))!.trigger('click')
    const vm = wrapper.vm as any
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(mocks.showError).toHaveBeenLastCalledWith('admin.errorPassthrough.nameRequired')
    expect(mocks.create).not.toHaveBeenCalled()

    vm.form.name = '  Block 429  '
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(mocks.showError).toHaveBeenLastCalledWith('admin.errorPassthrough.conditionsRequired')

    Object.assign(vm.form, {
      priority: 5,
      description: '  important  ',
      match_mode: 'all',
      platforms: ['openai'],
      passthrough_code: false,
      response_code: 422,
      passthrough_body: false,
      custom_message: 'custom message',
      skip_monitoring: true,
      enabled: false
    })
    vm.errorCodesInput = '429, bad, 0 500'
    vm.keywordsInput = ' first keyword \n\nsecond keyword '
    mocks.create.mockResolvedValueOnce({})
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.create).toHaveBeenCalledWith({
      name: 'Block 429',
      enabled: false,
      priority: 5,
      error_codes: [429, 500],
      keywords: ['first keyword', 'second keyword'],
      match_mode: 'all',
      platforms: ['openai'],
      passthrough_code: false,
      response_code: 422,
      passthrough_body: false,
      custom_message: 'custom message',
      skip_monitoring: true,
      description: 'important'
    })
    expect(mocks.showSuccess).toHaveBeenCalledWith('admin.errorPassthrough.ruleCreated')
    expect(vm.showCreateModal).toBe(false)
    expect(vm.form.name).toBe('')
  })

  it('normalizes create payload defaults and keeps the form open on failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const wrapper = await openRules()
    await wrapper.findAll('button').find(button => button.text().includes('admin.errorPassthrough.createRule'))!.trigger('click')
    const vm = wrapper.vm as any
    vm.form.name = '  Minimal  '
    vm.form.description = '   '
    vm.errorCodesInput = '429'
    mocks.create.mockRejectedValueOnce({ response: { data: { detail: 'duplicate rule' } } })
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Minimal',
      response_code: null,
      custom_message: null,
      description: null,
      passthrough_code: true,
      passthrough_body: true
    }))
    expect(mocks.showError).toHaveBeenLastCalledWith('duplicate rule')
    expect(vm.showCreateModal).toBe(true)
    expect(vm.submitting).toBe(false)
  })

  it('prefills edit fields and submits an update with the original rule id', async () => {
    mocks.list.mockResolvedValue([fullRule()])
    const wrapper = await openRules(true, { rules: [fullRule()] })
    await wrapper.get('button[title="common.edit"]').trigger('click')
    const vm = wrapper.vm as any
    expect(vm.form.name).toBe('Rule')
    expect(vm.errorCodesInput).toBe('429, 500, 502, 503')
    expect(vm.keywordsInput).toBe('too long keyword text\nsecond')
    expect(vm.form.platforms).toEqual(['openai', 'anthropic', 'gemini'])

    vm.form.name = 'Renamed'
    vm.form.passthrough_code = true
    vm.form.passthrough_body = true
    mocks.update.mockResolvedValueOnce({})
    await wrapper.findAll('button').find(button => button.text().includes('common.update'))!.trigger('click')
    await flushPromises()

    expect(mocks.update).toHaveBeenCalledWith(7, expect.objectContaining({
      name: 'Renamed',
      response_code: null,
      custom_message: null,
      error_codes: [429, 500, 502, 503],
      keywords: ['too long keyword text', 'second']
    }))
    expect(mocks.showSuccess).toHaveBeenCalledWith('admin.errorPassthrough.ruleUpdated')
    expect(vm.showEditModal).toBe(false)

    await wrapper.get('button[title="common.edit"]').trigger('click')
    vm.form.name = 'Failed edit'
    mocks.update.mockRejectedValueOnce({ response: { data: { detail: 'save denied' } } })
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    await wrapper.findAll('button').find(button => button.text().includes('common.update'))!.trigger('click')
    await flushPromises()
    expect(mocks.showError).toHaveBeenLastCalledWith('save denied')
    expect(vm.showEditModal).toBe(true)
    expect(vm.submitting).toBe(false)
    consoleError.mockRestore()
  })

  it('confirms deletion, reloads rules and keeps the dialog open on failure', async () => {
    const wrapper = await openRules(true, { rules: [fullRule()] })
    await wrapper.get('button[title="common.delete"]').trigger('click')
    expect(wrapper.get('[data-test="confirm-dialog"]').text()).toContain('admin.errorPassthrough.deleteConfirm')
    await wrapper.get('[data-test="cancel"]').trigger('click')
    expect(wrapper.find('[data-test="confirm-dialog"]').exists()).toBe(false)
    expect(mocks.delete).not.toHaveBeenCalled()

    await wrapper.get('button[title="common.delete"]').trigger('click')
    mocks.delete.mockResolvedValueOnce({})
    const callsBefore = mocks.list.mock.calls.length
    await wrapper.get('[data-test="confirm"]').trigger('click')
    await flushPromises()
    expect(mocks.delete).toHaveBeenCalledWith(7)
    expect(mocks.showSuccess).toHaveBeenCalledWith('admin.errorPassthrough.ruleDeleted')
    expect(mocks.list.mock.calls.length).toBeGreaterThan(callsBefore)
    expect(wrapper.find('[data-test="confirm-dialog"]').exists()).toBe(false)

    await wrapper.get('button[title="common.delete"]').trigger('click')
    mocks.delete.mockRejectedValueOnce({ response: { data: { detail: 'delete denied' } } })
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    await wrapper.get('[data-test="confirm"]').trigger('click')
    await flushPromises()
    expect(mocks.showError).toHaveBeenLastCalledWith('delete denied')
    expect(wrapper.find('[data-test="confirm-dialog"]').exists()).toBe(true)
    consoleError.mockRestore()
  })
})
