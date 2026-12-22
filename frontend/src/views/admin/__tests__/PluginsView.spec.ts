import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import PluginsView from '../PluginsView.vue'
import BaseDialog from '@/components/common/BaseDialog.vue'
import CheckboxDropdown from '@/components/common/CheckboxDropdown.vue'
import Select from '@/components/common/Select.vue'
import type { PluginUISession } from '@/api/admin'

enableAutoUnmount(cleanup => afterEach(async () => {
  cleanup()
  await vi.waitFor(() => expect(document.querySelector('[id^="checkbox-dropdown-"]')).toBeNull())
}))

const {
  listPlugins,
  uploadPlugin,
  enablePlugin,
  savePluginConfig,
  getPluginConfig,
  getAllGroups,
  createUISession,
  stepUpRun,
  disablePlugin,
  removePlugin,
  testPlugin,
  statusPlugin,
  showError,
  showSuccess,
  showInfo,
  isStepUpBlocked,
  isStepUpCancelled,
  stepUpBlockReason,
} = vi.hoisted(() => ({
  listPlugins: vi.fn(),
  uploadPlugin: vi.fn(),
  enablePlugin: vi.fn(),
  savePluginConfig: vi.fn(),
  getPluginConfig: vi.fn(),
  getAllGroups: vi.fn(),
  createUISession: vi.fn(),
  stepUpRun: vi.fn((action: () => Promise<unknown>) => action()),
  disablePlugin: vi.fn(),
  removePlugin: vi.fn(),
  testPlugin: vi.fn(),
  statusPlugin: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
  showInfo: vi.fn(),
  isStepUpBlocked: vi.fn(() => false),
  isStepUpCancelled: vi.fn(() => false),
  stepUpBlockReason: vi.fn(() => ''),
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    groups: { getAllIncludingInactive: getAllGroups },
    plugins: {
      list: listPlugins,
      upload: uploadPlugin,
      enable: enablePlugin,
      disable: disablePlugin,
      remove: removePlugin,
      getConfig: getPluginConfig,
      saveConfig: savePluginConfig,
      test: testPlugin,
      status: statusPlugin,
      createUISession,
    },
  },
}))

vi.mock('@/stores', () => ({
  useAppStore: () => ({
    showError,
    showSuccess,
    showInfo,
  }),
}))

vi.mock('@/composables/useStepUp', () => ({
  useStepUp: () => ({ run: stepUpRun }),
  isStepUpBlocked,
  isStepUpCancelled,
  stepUpBlockReason,
}))

vi.mock('vue-i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-i18n')>()),
  useI18n: () => ({ t: (key: string) => key }),
}))

const plugin = {
  id: 7,
  plugin_key: 'local.test.transport',
  name: 'Test Transport',
  version: '1.0.0',
  description: '',
  author: 'test',
  manifest: {
    schema_version: 1,
    id: 'local.test.transport',
    name: 'Test Transport',
    version: '1.0.0',
    requires: {
      sub2api: '>=0.1.0',
      plugin_protocol: 1,
      transport_api: 1,
      ui_bridge: 1,
    },
    capabilities: [],
    ui: { entrypoint: 'ui/index.html' },
  },
  binary_sha256: 'a'.repeat(64),
  signature_status: 'trusted' as const,
  state: 'disabled' as const,
  last_error: '',
  installed_at: '2026-08-22T00:00:00Z',
  updated_at: '2026-08-22T00:00:00Z',
  bindings: [
    {
      id: 1,
      plugin_id: 7,
      capability: 'openai.oauth.outbound_transport.v1',
      platform: 'openai',
      account_type: 'oauth',
      enabled: false,
      rollout_percent: 100,
    },
  ],
  compatibility: {
    compatible: true,
    tested: true,
    status: 'compatible' as const,
    message: '',
    current_sub2api_version: '0.1.0',
    required_sub2api_version: '>=0.1.0',
    recommended_sub2api_version: '0.1.0',
    plugin_protocol: 1,
    transport_api: 1,
    ui_bridge: 1,
  },
  runtime_healthy: false,
  runtime_message: '',
}

const requestPlugin = {
  ...plugin,
  id: 9,
  plugin_key: 'local.coding-assistant',
  name: '编码小助手',
  manifest: {
    ...plugin.manifest,
    schema_version: 2,
    capabilities: [
      { id: 'request.instructions.prepend.v1', platform: 'stepfun', account_type: 'oauth' },
      { id: 'request.instructions.prepend.v1', platform: 'deepseek', account_type: 'apikey' },
    ],
    ui: { entrypoint: '' },
  },
  bindings: [],
}

function mountView(options: { attachTo?: HTMLElement } = {}) {
  return mount(PluginsView, {
    attachTo: options.attachTo,
    global: {
      stubs: {
        AppLayout: { template: '<div><slot /></div>' },
        BaseDialog: { template: '<div><slot /></div>' },
        Icon: true,
        TotpStepUpDialog: true,
      },
    },
  })
}

describe('管理员插件页二次验证', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    stepUpRun.mockImplementation((action: () => Promise<unknown>) => action())
    listPlugins.mockResolvedValue([plugin])
    uploadPlugin.mockResolvedValue(plugin)
    enablePlugin.mockResolvedValue(plugin)
    disablePlugin.mockResolvedValue(plugin)
    removePlugin.mockResolvedValue(undefined)
    testPlugin.mockResolvedValue({ success: false, message: 'probe rejected', latency_ms: 1 })
    statusPlugin.mockResolvedValue({ healthy: true })
    showError.mockReset()
    showSuccess.mockReset()
    showInfo.mockReset()
    isStepUpBlocked.mockReset().mockReturnValue(false)
    isStepUpCancelled.mockReset().mockReturnValue(false)
    stepUpBlockReason.mockReset().mockReturnValue('')
    savePluginConfig.mockResolvedValue({ enabled: true })
    getAllGroups.mockResolvedValue([])
    createUISession.mockResolvedValue({
      url: '/api/v1/plugin-ui/token/index.html#bridge_token=bridge',
      bridge_token: 'bridge',
      ui_bridge_version: 1,
      expires_at: '2026-08-22T01:00:00Z',
    })
  })

  it('keeps upload and page guidance outside the scrollable plugin cards', async () => {
    const wrapper = mountView()
    await flushPromises()
    const scroll = wrapper.get('[data-test="plugin-list-scroll"]')
    expect(scroll.find('article').exists()).toBe(true)
    expect(scroll.text()).toContain('Test Transport')
    expect(scroll.text()).not.toContain('admin.plugins.uploadHint')
    expect(scroll.find('h2').exists()).toBe(false)
    expect(scroll.find('input[type="file"]').exists()).toBe(false)
    expect(scroll.findComponent(BaseDialog).exists()).toBe(false)
    expect(wrapper.get('section').classes()).toContain('workspace-fixed')
    expect(listPlugins).toHaveBeenCalledTimes(1)
  })

  it('启用插件通过 step-up 控制器执行', async () => {
    const wrapper = mountView()
    await flushPromises()

    const button = wrapper.findAll('button').find((item) => item.text().includes('admin.plugins.enable'))
    expect(button).toBeDefined()
    await button!.trigger('click')
    await flushPromises()

    expect(stepUpRun).toHaveBeenCalledTimes(1)
    expect(enablePlugin).toHaveBeenCalledWith(7, 100, false)
  })

  it('serializes plugin mutations and uploads without losing failure feedback', async () => {
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any
    let resolveEnable!: (value: unknown) => void
    enablePlugin.mockReturnValueOnce(new Promise(resolve => { resolveEnable = resolve }))
    const first = vm.enablePlugin(plugin)
    await vm.enablePlugin(plugin)
    await vm.testPlugin(plugin)
    expect(enablePlugin).toHaveBeenCalledOnce()
    expect(testPlugin).not.toHaveBeenCalled()

    resolveEnable(plugin)
    await first
    await flushPromises()
    expect(vm.busyID).toBeNull()

    const input = wrapper.get('input[type="file"]')
    Object.defineProperty(input.element, 'files', {
      configurable: true,
      value: [new File(['plugin'], 'transport.s2plugin', { type: 'application/zip' })],
    })
    let rejectUpload!: (error: Error) => void
    uploadPlugin.mockReturnValueOnce(new Promise((_, reject) => { rejectUpload = reject }))
    const uploadEvent = new Event('change')
    Object.defineProperty(uploadEvent, 'target', { value: input.element })
    const upload = vm.handleFileSelected(uploadEvent)
    await vm.handleFileSelected(uploadEvent)
    expect(uploadPlugin).toHaveBeenCalledOnce()
    rejectUpload(new Error('signature rejected'))
    await upload
    expect(showError).toHaveBeenCalledWith('signature rejected')
    expect(vm.uploading).toBe(false)
    expect(input.element).toHaveProperty('value', '')
  })

  it('keeps plugin mutations cancellable and restores controls after failures', async () => {
    listPlugins.mockResolvedValue([{ ...plugin, bindings: [{ ...plugin.bindings[0], enabled: true }] }])
    const wrapper = mountView()
    await flushPromises()
    const button = (key: string) => wrapper.findAll('button').find(item => item.text() === key)!
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await button('admin.plugins.disable').trigger('click')
    await button('admin.plugins.uninstall').trigger('click')
    expect(disablePlugin).not.toHaveBeenCalled()
    expect(removePlugin).not.toHaveBeenCalled()
    expect(stepUpRun).not.toHaveBeenCalled()
    confirm.mockReturnValue(true)
    disablePlugin.mockRejectedValueOnce(new Error('disable denied'))
    await button('admin.plugins.disable').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('disable denied')
    expect(button('admin.plugins.disable').attributes('disabled')).toBeUndefined()
    listPlugins.mockResolvedValue([plugin])
    await (wrapper.vm as any).loadPlugins()
    await flushPromises()
    removePlugin.mockRejectedValueOnce(new Error('remove denied'))
    await button('admin.plugins.uninstall').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('remove denied')
    expect(button('admin.plugins.uninstall').attributes('disabled')).toBeUndefined()
    await button('admin.plugins.test').trigger('click')
    await flushPromises()
    expect(testPlugin).toHaveBeenCalledWith(7)
    expect(showError).toHaveBeenLastCalledWith('probe rejected')
    expect(listPlugins).toHaveBeenCalledTimes(2)
    confirm.mockRestore()
  })

  it.each([7, 8])('keeps the latest session when reopening configuration for plugin %s', async (id) => {
    let resolveOld!: (session: PluginUISession) => void
    createUISession.mockReturnValueOnce(new Promise<PluginUISession>((resolve) => { resolveOld = resolve }))
    listPlugins.mockResolvedValue([plugin, { ...plugin, id: 8, name: 'Other Transport' }])
    const wrapper = mountView()
    await flushPromises()
    const buttons = wrapper.findAll('button').filter(item => item.text() === 'admin.plugins.configure')
    await buttons[0].trigger('click')
    wrapper.getComponent(BaseDialog).vm.$emit('close')
    await buttons[id === 7 ? 0 : 1].trigger('click')
    await flushPromises()
    const currentURL = wrapper.get('iframe').attributes('src')

    resolveOld({ url: '/obsolete-session', bridge_token: 'old', ui_bridge_version: 1, expires_at: '' })
    await flushPromises()
    expect(wrapper.get('iframe').attributes('src')).toBe(currentURL)
  })

  it('ignores an old session error while the reopened configuration is loading', async () => {
    let rejectOld!: (error: Error) => void
    let resolveCurrent!: (session: PluginUISession) => void
    createUISession
      .mockReturnValueOnce(new Promise((_, reject) => { rejectOld = reject }))
      .mockReturnValueOnce(new Promise<PluginUISession>((resolve) => { resolveCurrent = resolve }))
    const wrapper = mountView()
    await flushPromises()
    const button = wrapper.findAll('button').find(item => item.text() === 'admin.plugins.configure')!
    await button.trigger('click')
    wrapper.getComponent(BaseDialog).vm.$emit('close')
    await button.trigger('click')
    rejectOld(new Error('obsolete failure'))
    await flushPromises()

    expect(wrapper.text()).not.toContain('obsolete failure')
    expect(wrapper.text()).toContain('admin.plugins.loadingUI')
    resolveCurrent({ url: '/current-session', bridge_token: 'current', ui_bridge_version: 1, expires_at: '' })
    await flushPromises()
    await wrapper.get('iframe').trigger('load')
    expect(wrapper.get('iframe').attributes('src')).toBe('/current-session')
    expect(wrapper.text()).not.toContain('admin.plugins.loadingUI')
  })

  it('does not restore a session after the configuration dialog closes', async () => {
    let resolveSession!: (session: PluginUISession) => void
    createUISession.mockReturnValueOnce(new Promise<PluginUISession>((resolve) => { resolveSession = resolve }))
    const wrapper = mountView()
    await flushPromises()
    await wrapper.findAll('button').find(item => item.text() === 'admin.plugins.configure')!.trigger('click')
    wrapper.getComponent(BaseDialog).vm.$emit('close')
    resolveSession({ url: '/closed-session', bridge_token: 'old', ui_bridge_version: 1, expires_at: '' })
    await flushPromises()
    expect(wrapper.find('iframe').exists()).toBe(false)
  })

  it('上传插件通过 step-up 控制器执行', async () => {
    const wrapper = mountView()
    await flushPromises()
    const input = wrapper.get('input[type="file"]')
    Object.defineProperty(input.element, 'files', {
      configurable: true,
      value: [new File(['plugin'], 'transport.s2plugin', { type: 'application/zip' })],
    })

    await input.trigger('change')
    await flushPromises()

    expect(stepUpRun).toHaveBeenCalledTimes(1)
    expect(uploadPlugin).toHaveBeenCalledTimes(1)
  })

  it('saves multiline Markdown and separate platform prompts as configuration fields', async () => {
    listPlugins.mockResolvedValue([requestPlugin])
    const accountOverrides = [{ platform: 'stepfun', account_type: 'oauth', text: '' }]
    getPluginConfig.mockResolvedValue({
      default_text: 'Legacy default',
      platform_overrides: { stepfun: '保留此提示词。' },
      account_overrides: accountOverrides,
    })
    const wrapper = mountView()
    await flushPromises()
    await wrapper.findAll('button').find(item => item.text() === 'admin.plugins.configure')!.trigger('click')
    await flushPromises()
    expect(createUISession).not.toHaveBeenCalled()
    const prompt = wrapper.get<HTMLTextAreaElement>('[data-testid="plugin-role-prompt"]')
    expect(prompt.element.value).toBe('Legacy default')
    const markdown = '# 职责\n\n先给**结论**。\n\n```go\n\tfmt.Println("例子")\n```\n' + '保留每一行说明。\n'.repeat(1000)
    await wrapper.get('[data-testid="plugin-role-name"]').setValue('编码小助手')
    await wrapper.get('[data-testid="plugin-role-expertise"]').setValue('技术写作')
    await prompt.setValue(markdown)

    const platform = wrapper.findAllComponents(Select).find(control => control.props('id') === 'plugin-role-platform')!
    const scopedPrompt = () => wrapper.get<HTMLTextAreaElement>('[data-testid="plugin-role-scoped-prompt"]')
    expect(scopedPrompt().element.value).toBe('保留此提示词。')
    platform.vm.$emit('update:modelValue', 'deepseek')
    await flushPromises()
    expect(scopedPrompt().element.value).toBe('')
    await scopedPrompt().setValue('## DeepSeek\n\n- 给出一个最小代码示例。')
    platform.vm.$emit('update:modelValue', 'stepfun')
    await flushPromises()
    expect(scopedPrompt().element.value).toBe('保留此提示词。')

    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(stepUpRun).toHaveBeenCalledTimes(1)
    expect(savePluginConfig).toHaveBeenCalledWith(9, {
      name: '编码小助手',
      description: '技术写作',
      prompt: markdown,
      platform_overrides: { stepfun: '保留此提示词。', deepseek: '## DeepSeek\n\n- 给出一个最小代码示例。' },
      account_overrides: accountOverrides,
    })
  })

  it('selects a coding assistant group from the searchable list and saves its ID with the prompts', async () => {
    listPlugins.mockResolvedValue([requestPlugin])
    getAllGroups.mockResolvedValue([{ id: 7, name: 'Alpha' }, { id: 23, name: 'Beta' }])
    const config = { prompt: 'Common', platform_overrides: { stepfun: 'StepFun' } }
    getPluginConfig.mockResolvedValue(config)
    const wrapper = mountView()
    await flushPromises()
    await wrapper.findAll('button').find(item => item.text() === 'admin.plugins.configure')!.trigger('click')
    await flushPromises()
    const whitelist = wrapper.get('[data-testid="plugin-role-group-whitelist"]')
    expect(whitelist.text()).toContain('admin.plugins.roleGroupWhitelistEmpty')
    const trigger = whitelist.get('button')
    await trigger.trigger('click')
    const panel = document.getElementById(trigger.attributes('aria-controls'))!
    const search = panel.querySelector<HTMLInputElement>('input[type="search"]')!
    search.value = 'beta'
    search.dispatchEvent(new Event('input', { bubbles: true }))
    await flushPromises()
    const choices = panel.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
    expect(choices).toHaveLength(1)
    expect(choices[0].getAttribute('aria-label')).toBe('Beta')
    choices[0].click()
    await flushPromises()
    expect(whitelist.text()).toContain('admin.plugins.roleGroupWhitelistHint')

    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(savePluginConfig).toHaveBeenCalledWith(9, { ...config, group_ids: [23] })
  })

  it('loads and clears a saved coding assistant group without deleting the saved prompts', async () => {
    listPlugins.mockResolvedValue([requestPlugin])
    getAllGroups.mockResolvedValue([{ id: 7, name: 'Alpha' }])
    const config = { prompt: 'Common', platform_overrides: { stepfun: 'StepFun' }, group_ids: [7] }
    getPluginConfig.mockResolvedValue(config)
    const wrapper = mountView()
    await flushPromises()
    await wrapper.findAll('button').find(item => item.text() === 'admin.plugins.configure')!.trigger('click')
    await flushPromises()
    const picker = wrapper.getComponent(CheckboxDropdown)
    expect(picker.props('modelValue')).toEqual([7])
    const trigger = picker.get('button')
    expect(trigger.text()).toContain('Alpha')
    await trigger.trigger('click')
    const panel = document.getElementById(trigger.attributes('aria-controls'))!
    const option = panel.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    expect(option.value).toBe('7')
    expect(option.checked).toBe(true)
    option.click()
    await flushPromises()
    expect(wrapper.get('[data-testid="plugin-role-group-whitelist"]').text()).toContain('admin.plugins.roleGroupWhitelistEmpty')

    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(savePluginConfig).toHaveBeenCalledWith(9, { ...config, group_ids: [] })
  })

  it('lets a user remove an explicit empty account override and retain an untouched legacy prompt', async () => {
    listPlugins.mockResolvedValue([requestPlugin])
    getPluginConfig.mockResolvedValue({
      default_text: 'Legacy default',
      account_overrides: [{ platform: 'deepseek', account_type: 'apikey', text: '' }],
    })
    const wrapper = mountView()
    await flushPromises()
    await wrapper.findAll('button').find(item => item.text() === 'admin.plugins.configure')!.trigger('click')
    await flushPromises()
    const scope = wrapper.findAllComponents(Select).find(control => control.props('id') === 'plugin-role-scope')!
    scope.vm.$emit('update:modelValue', 'apikey')
    await flushPromises()
    const override = wrapper.get<HTMLInputElement>('input[type="checkbox"]')
    expect(override.element.checked).toBe(true)
    expect(wrapper.get<HTMLTextAreaElement>('[data-testid="plugin-role-scoped-prompt"]').element.value).toBe('')

    await override.setValue(false)
    expect(wrapper.find('[data-testid="plugin-role-scoped-prompt"]').exists()).toBe(false)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(savePluginConfig).toHaveBeenCalledWith(9, { default_text: 'Legacy default', account_overrides: [] })
  })

  it('shows configured platforms and opens their platform editor directly', async () => {
    listPlugins.mockResolvedValue([requestPlugin])
    getPluginConfig.mockResolvedValue({
      prompt: 'Default prompt',
      platform_overrides: { stepfun: 'StepFun prompt', deepseek: 'DeepSeek prompt', openai: ' \n\t' },
      account_overrides: [
        { platform: 'deepseek', account_type: 'apikey', text: 'DeepSeek API key prompt' },
        { platform: 'grok', account_type: 'apikey', text: 'Grok API key prompt' },
      ],
    })
    const wrapper = mountView()
    await flushPromises()
    await wrapper.findAll('button').find(item => item.text() === 'admin.plugins.configure')!.trigger('click')
    await flushPromises()
    const overview = wrapper.get('[data-testid="plugin-role-configured-platforms"]')
    const labels = () => overview.findAll('button').map(button => button.text())
    const scopedPrompt = () => wrapper.get<HTMLTextAreaElement>('[data-testid="plugin-role-scoped-prompt"]')
    expect(labels()).toHaveLength(2)
    expect(labels()).toContain('DeepSeek')
    expect(labels()).not.toContain('OpenAI')
    expect(labels()).not.toContain('Grok')

    await overview.findAll('button').find(button => button.text() === 'DeepSeek')!.trigger('click')
    expect(scopedPrompt().element.value).toBe('DeepSeek prompt')
    expect(overview.get('button[aria-pressed="true"]').text()).toBe('DeepSeek')

    await scopedPrompt().setValue('　 ')
    expect(labels()).not.toContain('DeepSeek')

    await overview.get('button').trigger('click')
    await scopedPrompt().setValue('')
    expect(labels()).toEqual([])
    expect(overview.text()).toContain('admin.plugins.roleNoConfiguredPlatforms')

    await scopedPrompt().setValue('# Updated StepFun prompt')
    expect(labels()).toHaveLength(1)
  })

  it('requires confirmation for untested plugins and clamps rollout percentages', async () => {
    const untested = { ...plugin, compatibility: { ...plugin.compatibility, tested: false, status: 'untested' as const } }
    listPlugins.mockResolvedValue([untested])
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any
    const enableButton = () => wrapper.findAll('button').find(item => item.text().includes('admin.plugins.enable'))!

    vm.setRollout(7, { target: { value: '0' } })
    expect(vm.rolloutValues[7]).toBe(1)
    vm.setRollout(7, { target: { value: '150' } })
    expect(vm.rolloutValues[7]).toBe(100)
    vm.setRollout(7, { target: { value: '1' } })

    await enableButton().trigger('click')
    expect(enablePlugin).not.toHaveBeenCalled()
    confirm.mockReturnValue(true)
    await enableButton().trigger('click')
    await flushPromises()
    expect(enablePlugin).toHaveBeenCalledWith(7, 1, true)
    confirm.mockRestore()
  })

  it.each([
    ['blocked', 'STEP_UP_ADMIN_API_KEY_FORBIDDEN', 'stepUp.adminApiKeyForbidden'],
    ['blocked', 'STEP_UP_TOTP_NOT_ENABLED', 'stepUp.notEnabled'],
    ['cancelled', '', ''],
  ])('handles %s step-up on mutations without reporting success', async (outcome, reason, message) => {
    if (outcome === 'blocked') {
      isStepUpBlocked.mockReturnValue(true)
      stepUpBlockReason.mockReturnValue(reason)
    } else {
      isStepUpCancelled.mockReturnValue(true)
    }
    stepUpRun.mockRejectedValueOnce(new Error('step-up stopped'))
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any

    await vm.enablePlugin(plugin)

    expect(enablePlugin).not.toHaveBeenCalled()
    expect(showSuccess).not.toHaveBeenCalled()
    if (message) expect(showError).toHaveBeenLastCalledWith(message)
    else expect(showError).not.toHaveBeenCalled()
    expect(vm.busyID).toBeNull()
  })

  it('rejects empty or non-package plugin uploads and ignores uploads while busy', async () => {
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any
    const input = wrapper.get('input[type="file"]')

    await vm.handleFileSelected({ target: { files: [], value: 'x' } })
    expect(showError).toHaveBeenLastCalledWith('admin.plugins.fileRequired')

    const textFile = new File(['hello'], 'notes.txt', { type: 'text/plain' })
    await vm.handleFileSelected({ target: { files: [textFile], value: 'notes.txt' } })
    expect(showError).toHaveBeenLastCalledWith('admin.plugins.fileRequired')
    expect(uploadPlugin).not.toHaveBeenCalled()

    let resolveUpload!: (value: unknown) => void
    uploadPlugin.mockReturnValueOnce(new Promise(resolve => { resolveUpload = resolve }))
    const file = new File(['plugin'], 'transport.s2plugin', { type: 'application/zip' })
    Object.defineProperty(input.element, 'files', { configurable: true, value: [file] })
    await input.trigger('change')
    expect(uploadPlugin).toHaveBeenCalledOnce()
    await vm.handleFileSelected({ target: { files: [file], value: '' } })
    expect(uploadPlugin).toHaveBeenCalledOnce()
    resolveUpload(plugin)
    await flushPromises()
    expect(vm.uploading).toBe(false)
  })

  it('ignores bridge messages from other origins, windows, tokens and unregistered or duplicate requests', async () => {
    getPluginConfig.mockResolvedValue({ prompt: 'ok' })
    const wrapper = mountView({ attachTo: document.body })
    await flushPromises()
    await wrapper.findAll('button').find(item => item.text() === 'admin.plugins.configure')!.trigger('click')
    await flushPromises()
    const iframe = wrapper.get('iframe').element as HTMLIFrameElement
    const frameWindow = iframe.contentWindow!
    const postMessage = vi.spyOn(frameWindow, 'postMessage')
    const send = (data: Record<string, unknown>, overrides: { origin?: string; source?: Window } = {}) => {
      window.dispatchEvent(new MessageEvent('message', {
        data,
        origin: overrides.origin ?? 'null',
        source: overrides.source ?? frameWindow,
      }))
    }
    const base = { source: 'sub2api-plugin-ui', bridge_token: 'bridge', type: 'config.load', request_id: 'r1' }

    send({ ...base, request_id: 'bad-origin' }, { origin: 'https://evil.test' })
    send({ ...base, request_id: 'bad-source' }, { source: window })
    send({ ...base, bridge_token: 'wrong', request_id: 'bad-token' })
    send({ ...base, request_id: '   ' })
    await flushPromises()
    expect(getPluginConfig).not.toHaveBeenCalled()
    expect(postMessage).not.toHaveBeenCalled()

    let resolveConfig!: (value: unknown) => void
    getPluginConfig.mockReturnValueOnce(new Promise(resolve => { resolveConfig = resolve }))
    send(base)
    send(base)
    await flushPromises()
    expect(getPluginConfig).toHaveBeenCalledTimes(1)
    resolveConfig({ prompt: 'loaded' })
    await flushPromises()
    expect(postMessage).toHaveBeenCalledTimes(1)
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({
      source: 'sub2api-plugin-host',
      bridge_token: 'bridge',
      type: 'config.load.result',
      request_id: 'r1',
      ok: true,
      config: { prompt: 'loaded' },
    }), '*')
    postMessage.mockRestore()
  })

  it('validates and executes bridge config save, test and status requests', async () => {
    const wrapper = mountView({ attachTo: document.body })
    await flushPromises()
    await wrapper.findAll('button').find(item => item.text() === 'admin.plugins.configure')!.trigger('click')
    await flushPromises()
    const iframe = wrapper.get('iframe').element as HTMLIFrameElement
    const frameWindow = iframe.contentWindow!
    const postMessage = vi.spyOn(frameWindow, 'postMessage')
    const send = (data: Record<string, unknown>) => {
      window.dispatchEvent(new MessageEvent('message', { data, origin: 'null', source: frameWindow }))
    }
    const base = { source: 'sub2api-plugin-ui', bridge_token: 'bridge' }

    send({ ...base, type: 'config.save', request_id: 'bad-save', config: [] })
    await flushPromises()
    expect(savePluginConfig).not.toHaveBeenCalled()
    expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({
      type: 'config.save.result',
      request_id: 'bad-save',
      ok: false,
      error: 'admin.plugins.bridgeRejected',
    }), '*')

    postMessage.mockClear()
    savePluginConfig.mockResolvedValueOnce({ saved: true })
    send({ ...base, type: 'config.save', request_id: 'save-1', config: { prompt: 'new' } })
    await flushPromises()
    expect(savePluginConfig).toHaveBeenCalledWith(7, { prompt: 'new' })
    expect(showSuccess).toHaveBeenCalledWith('common.saved')
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'config.save.result',
      request_id: 'save-1',
      ok: true,
      config: { saved: true },
    }), '*')

    postMessage.mockClear()
    testPlugin.mockResolvedValueOnce({ success: false, message: 'probe rejected' })
    send({ ...base, type: 'config.test', request_id: 'test-1' })
    await flushPromises()
    expect(testPlugin).toHaveBeenCalledWith(7)
    expect(showError).toHaveBeenLastCalledWith('probe rejected')
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'config.test.result',
      request_id: 'test-1',
      ok: false,
    }), '*')

    postMessage.mockClear()
    showSuccess.mockClear()
    testPlugin.mockResolvedValueOnce({ success: true, message: '' })
    send({ ...base, type: 'config.test', request_id: 'test-2' })
    await flushPromises()
    expect(showSuccess).not.toHaveBeenCalled()
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'config.test.result',
      request_id: 'test-2',
      ok: true,
    }), '*')

    postMessage.mockClear()
    statusPlugin.mockResolvedValueOnce({ healthy: false, message: 'degraded' })
    send({ ...base, type: 'plugin.status', request_id: 'status-1' })
    await flushPromises()
    expect(statusPlugin).toHaveBeenCalledWith(7)
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'plugin.status.result',
      request_id: 'status-1',
      ok: true,
      result: { healthy: false, message: 'degraded' },
    }), '*')
    expect(showError).not.toHaveBeenCalledWith('degraded')
    postMessage.mockRestore()
  })

  it('applies ready, resize and notification bridge messages within bounds', async () => {
    const wrapper = mountView({ attachTo: document.body })
    await flushPromises()
    await wrapper.findAll('button').find(item => item.text() === 'admin.plugins.configure')!.trigger('click')
    await flushPromises()
    const vm = wrapper.vm as any
    const iframe = wrapper.get('iframe').element as HTMLIFrameElement
    const frameWindow = iframe.contentWindow!
    const send = (data: Record<string, unknown>) => {
      window.dispatchEvent(new MessageEvent('message', {
        data: { source: 'sub2api-plugin-ui', bridge_token: 'bridge', ...data },
        origin: 'null',
        source: frameWindow,
      }))
    }

    expect(vm.uiLoading).toBe(true)
    send({ type: 'sub2api.plugin.ready' })
    await flushPromises()
    expect(vm.uiLoading).toBe(false)

    send({ type: 'ui.resize', height: 200 })
    expect(vm.iframeHeight).toBe(520)
    send({ type: 'ui.resize', height: 9000 })
    expect(vm.iframeHeight).toBe(960)
    send({ type: 'ui.resize', height: 'not-a-number' })
    expect(vm.iframeHeight).toBe(960)
    send({ type: 'ui.resize', height: 720.4 })
    expect(vm.iframeHeight).toBe(720)

    send({ type: 'ui.notify', level: 'error', message: 'x'.repeat(600) })
    expect(showError).toHaveBeenCalledWith('x'.repeat(500))
    send({ type: 'ui.notify', level: 'success', message: 'done' })
    expect(showSuccess).toHaveBeenCalledWith('done')
    send({ type: 'ui.notify', level: 'info', message: 'hello' })
    expect(showInfo).toHaveBeenCalledWith('hello')
    showInfo.mockClear()
    send({ type: 'ui.notify', level: 'info', message: '' })
    expect(showInfo).not.toHaveBeenCalled()
  })

  it('drops pending bridge responses after iframe navigation and ignores messages after close', async () => {
    const wrapper = mountView({ attachTo: document.body })
    await flushPromises()
    await wrapper.findAll('button').find(item => item.text() === 'admin.plugins.configure')!.trigger('click')
    await flushPromises()
    const iframeWrapper = wrapper.get('iframe')
    const frameWindow = (iframeWrapper.element as HTMLIFrameElement).contentWindow!
    const postMessage = vi.spyOn(frameWindow, 'postMessage')
    await iframeWrapper.trigger('load')
    expect((wrapper.vm as any).uiLoading).toBe(false)

    let resolveConfig!: (value: unknown) => void
    getPluginConfig.mockReturnValueOnce(new Promise(resolve => { resolveConfig = resolve }))
    window.dispatchEvent(new MessageEvent('message', {
      data: { source: 'sub2api-plugin-ui', bridge_token: 'bridge', type: 'config.load', request_id: 'late-1' },
      origin: 'null',
      source: frameWindow,
    }))
    await flushPromises()
    await iframeWrapper.trigger('load')
    resolveConfig({ prompt: 'obsolete' })
    await flushPromises()
    expect(getPluginConfig).toHaveBeenCalledTimes(1)
    expect(postMessage).not.toHaveBeenCalled()

    wrapper.getComponent(BaseDialog).vm.$emit('close')
    await flushPromises()
    getPluginConfig.mockClear()
    window.dispatchEvent(new MessageEvent('message', {
      data: { source: 'sub2api-plugin-ui', bridge_token: 'bridge', type: 'config.load', request_id: 'closed-1' },
      origin: 'null',
      source: frameWindow,
    }))
    await flushPromises()
    expect(getPluginConfig).not.toHaveBeenCalled()
    postMessage.mockRestore()
  })

  it('reports request config failures, stale saves and step-up errors without closing the dialog', async () => {
    listPlugins.mockResolvedValue([requestPlugin])
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any
    getPluginConfig.mockRejectedValueOnce({ message: 'config unavailable' })
    await wrapper.findAll('button').find(item => item.text() === 'admin.plugins.configure')!.trigger('click')
    await flushPromises()
    expect(vm.uiError).toBe('config unavailable')
    expect(vm.requestConfigLoaded).toBe(false)

    getPluginConfig.mockResolvedValueOnce({ prompt: 'base' })
    await vm.openConfiguration(requestPlugin)
    await flushPromises()
    expect(vm.requestConfigLoaded).toBe(true)

    let resolveStepUp!: () => void
    stepUpRun.mockImplementationOnce((action: () => Promise<unknown>) => new Promise((resolve, reject) => {
      resolveStepUp = () => { action().then(resolve, reject) }
    }))
    savePluginConfig.mockResolvedValueOnce({})
    const save = vm.saveRequestConfig()
    await flushPromises()
    expect(savePluginConfig).not.toHaveBeenCalled()
    await vm.openConfiguration(requestPlugin)
    resolveStepUp()
    await save
    await flushPromises()
    expect(savePluginConfig).not.toHaveBeenCalled()
    expect(showError).toHaveBeenLastCalledWith('admin.plugins.configSessionChanged')

    stepUpRun.mockImplementation((action: () => Promise<unknown>) => action())
    isStepUpBlocked.mockReturnValue(true)
    stepUpBlockReason.mockReturnValue('STEP_UP_TOTP_NOT_ENABLED')
    savePluginConfig.mockReset()
    savePluginConfig.mockRejectedValueOnce(new Error('blocked'))
    await vm.saveRequestConfig()
    expect(showError).toHaveBeenLastCalledWith('stepUp.notEnabled')
    expect(vm.configPlugin?.id).toBe(9)
  })

})
