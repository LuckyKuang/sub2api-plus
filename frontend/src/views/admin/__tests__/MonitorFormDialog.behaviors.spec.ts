import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, nextTick } from 'vue'

import MonitorFormDialog from '@/components/admin/monitor/MonitorFormDialog.vue'
import {
  DEFAULT_GROK_ENDPOINT,
  DEFAULT_GROK_MODEL,
  DEFAULT_KIMI_ENDPOINT,
  DEFAULT_ZHIPU_ENDPOINT,
  DEFAULT_INTERVAL_SECONDS,
} from '@/constants/channelMonitor'
import type { ChannelMonitor } from '@/api/admin/channelMonitor'

const mocks = vi.hoisted(() => ({
  listTemplates: vi.fn(),
  accountsList: vi.fn(),
  accountsGetById: vi.fn(),
  monitorCreate: vi.fn(),
  monitorUpdate: vi.fn(),
  keysList: vi.fn(),
  getUserGroupRates: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
  appStore: {
    cachedPublicSettings: null as Record<string, unknown> | null,
    showError: vi.fn(),
    showSuccess: vi.fn(),
  },
}))

vi.mock('@/utils/featureFlags', () => ({
  isChannelMonitorV1Mode: () => true,
  isChannelMonitorV2Mode: () => false,
  getChannelMonitorMode: () => 'v1' as const,
}))

vi.mock('@/features/channel-monitor-v2/MonitorSettingsPanel.vue', () => ({
  default: { name: 'MonitorSettingsPanel', template: '<div />' },
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    channelMonitor: {
      create: mocks.monitorCreate,
      update: mocks.monitorUpdate,
    },
    channelMonitorTemplate: {
      list: mocks.listTemplates,
    },
    accounts: {
      list: (...args: unknown[]) => mocks.accountsList(...args),
      getById: (...args: unknown[]) => mocks.accountsGetById(...args),
    },
  },
}))

vi.mock('@/api/keys', () => ({
  keysAPI: { list: (...args: unknown[]) => mocks.keysList(...args) },
}))

vi.mock('@/api/groups', () => ({
  userGroupsAPI: { getUserGroupRates: (...args: unknown[]) => mocks.getUserGroupRates(...args) },
}))

vi.mock('@/stores/app', () => ({
  useAppStore: () => mocks.appStore,
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key }),
  }
})

const BaseDialogStub = defineComponent({
  props: { show: { type: Boolean, default: false }, title: { type: String, default: '' } },
  emits: ['close'],
  template: '<div v-if="show" :data-title="title"><slot /><slot name="footer" /></div>',
})

const SelectStub = defineComponent({
  name: 'MockSelect',
  props: ['modelValue', 'options', 'placeholder', 'remote', 'loading', 'disabled'],
  emits: ['update:modelValue', 'search', 'change'],
  template: '<div class="select-stub" />',
})

const ToggleStub = defineComponent({
  name: 'Toggle',
  props: ['modelValue'],
  emits: ['update:modelValue'],
  template: '<div class="toggle-stub" />',
})

const KeyPickerStub = defineComponent({
  name: 'MonitorKeyPickerDialog',
  props: ['show', 'loading', 'keys', 'provider', 'userGroupRates'],
  emits: ['close', 'pick'],
  template: '<div class="key-picker" />',
})

const AdvancedStub = defineComponent({
  name: 'MonitorAdvancedRequestConfig',
  props: ['provider', 'apiMode', 'extraHeaders', 'streamProbe', 'bodyOverrideMode', 'bodyOverride'],
  emits: ['update:streamProbe', 'update:extraHeaders', 'update:bodyOverrideMode', 'update:bodyOverride'],
  template: '<div class="advanced-config" />',
})

const ModelTagStub = defineComponent({
  name: 'ModelTagInput',
  props: ['models', 'platform', 'placeholder'],
  emits: ['update:models'],
  template: '<div class="model-tags" />',
})

const ProviderIconStub = defineComponent({
  name: 'ProviderIcon',
  props: ['provider', 'size'],
  template: '<span class="provider-icon" />',
})

function makeMonitor(overrides: Partial<ChannelMonitor> = {}): ChannelMonitor {
  return {
    id: 42,
    name: 'primary',
    provider: 'anthropic',
    api_mode: 'chat_completions',
    endpoint: 'https://api.example.com',
    api_key_masked: 'sk-t***',
    primary_model: 'claude-sonnet-4-5',
    extra_models: [],
    group_name: '',
    enabled: true,
    interval_seconds: 60,
    jitter_seconds: 0,
    last_checked_at: null,
    created_by: 1,
    created_at: '2026-07-16T00:00:00Z',
    updated_at: '2026-07-16T00:00:00Z',
    primary_status: '',
    primary_latency_ms: null,
    availability_7d: 0,
    extra_models_status: [],
    template_id: null,
    extra_headers: {},
    body_override_mode: 'off',
    body_override: null,
    check_mode: 'probe',
    account_id: null,
    ...overrides,
  }
}

let wrapper: VueWrapper | undefined

function mountDialog(monitor: ChannelMonitor | null = null) {
  wrapper = mount(MonitorFormDialog, {
    props: { show: true, monitor },
    global: {
      stubs: {
        BaseDialog: BaseDialogStub,
        Select: SelectStub,
        Toggle: ToggleStub,
        MonitorKeyPickerDialog: KeyPickerStub,
        MonitorAdvancedRequestConfig: AdvancedStub,
        ModelTagInput: ModelTagStub,
        ProviderIcon: ProviderIconStub,
      },
    },
  })
  return wrapper
}

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

beforeEach(() => {
  vi.clearAllMocks()
  mocks.listTemplates.mockResolvedValue({ items: [] })
  mocks.accountsList.mockResolvedValue({ items: [] })
  mocks.accountsGetById.mockReset()
  mocks.monitorCreate.mockResolvedValue({})
  mocks.monitorUpdate.mockResolvedValue({})
  mocks.keysList.mockResolvedValue({ items: [] })
  mocks.getUserGroupRates.mockResolvedValue({})
  mocks.appStore.cachedPublicSettings = null
  mocks.appStore.showError.mockReset()
  mocks.appStore.showSuccess.mockReset()
})

describe('MonitorFormDialog provider defaults and modes', () => {
  it('selects providers, applies and clears default endpoints/models and forces antigravity quota', async () => {
    const w = mountDialog()
    await flushPromises()
    const vm = w.vm as any

    await w.get('[data-testid="monitor-provider-kimi"]').trigger('click')
    expect(vm.form.endpoint).toBe(DEFAULT_KIMI_ENDPOINT)
    await w.get('[data-testid="monitor-provider-zhipu"]').trigger('click')
    expect(vm.form.endpoint).toBe(DEFAULT_ZHIPU_ENDPOINT)
    await w.get('[data-testid="monitor-provider-zhipu"]').trigger('click')
    expect(vm.form.endpoint).toBe(DEFAULT_ZHIPU_ENDPOINT)
    await w.get('[data-testid="monitor-provider-anthropic"]').trigger('click')
    expect(vm.form.endpoint).toBe('')
    await w.get('[data-testid="monitor-provider-grok"]').trigger('click')
    expect(vm.form.endpoint).toBe(DEFAULT_GROK_ENDPOINT)
    expect(vm.form.primary_model).toBe(DEFAULT_GROK_MODEL)
    await w.get('[data-testid="monitor-provider-anthropic"]').trigger('click')
    expect(vm.form.endpoint).toBe('')
    expect(vm.form.primary_model).toBe('')

    await w.get('[data-testid="monitor-provider-antigravity"]').trigger('click')
    expect(vm.form.check_mode).toBe('quota')
    expect(vm.form.check_mode).not.toBe('probe')
    vm.form.primary_model = 'quota'
    await w.get('[data-testid="monitor-provider-openai"]').trigger('click')
    expect(vm.form.check_mode).toBe('probe')
    expect(vm.form.primary_model).toBe('')
    await w.get('[data-testid="monitor-provider-openai"]').trigger('click')
    expect(vm.form.provider).toBe('openai')

    await w.get('[data-testid="monitor-provider-grok"]').trigger('click')
    vm.form.endpoint = 'https://custom.example.com'
    vm.form.primary_model = 'custom-model'
    await w.get('[data-testid="monitor-provider-anthropic"]').trigger('click')
    expect(vm.form.endpoint).toBe('https://custom.example.com')

    await w.get('[data-testid="monitor-check-mode-quota"]').trigger('click')
    expect(vm.form.check_mode).toBe('quota')
    await w.get('[data-testid="monitor-check-mode-probe"]').trigger('click')
    expect(vm.form.check_mode).toBe('probe')
    expect(vm.form.account_id).toBeNull()
  })

  it('disables probe modes for antigravity and ignores disabled selections', async () => {
    const w = mountDialog(makeMonitor({ provider: 'antigravity', check_mode: 'quota', endpoint: '', primary_model: 'quota' }))
    await flushPromises()
    const probeButton = w.get('[data-testid="monitor-check-mode-probe"]')
    expect(probeButton.attributes('disabled')).toBeDefined()
    await probeButton.trigger('click')
    const vm = w.vm as any
    expect(vm.form.check_mode).toBe('quota')
  })

  it('uses configured default interval and falls back for legacy zero values', async () => {
    mocks.appStore.cachedPublicSettings = { channel_monitor_default_interval_seconds: 120 }
    const first = mountDialog()
    await flushPromises()
    expect((first.vm as any).form.interval_seconds).toBe(120)
    first.unmount()

    mocks.appStore.cachedPublicSettings = { channel_monitor_default_interval_seconds: 0 }
    const second = mountDialog()
    await flushPromises()
    expect((second.vm as any).form.interval_seconds).toBe(DEFAULT_INTERVAL_SECONDS)
    second.unmount()

    const edited = mountDialog(makeMonitor({ interval_seconds: 0 }))
    await flushPromises()
    expect((edited.vm as any).form.interval_seconds).toBe(DEFAULT_INTERVAL_SECONDS)
  })

  it('loads monitors with missing optional fields using safe defaults', async () => {
    const monitor = makeMonitor({
      api_mode: undefined as never,
      check_mode: undefined as never,
      interval_seconds: 0,
      extra_models: undefined as never,
      group_name: undefined as never,
      template_id: undefined as never,
      extra_headers: undefined as never,
      stream_probe: undefined as never,
      body_override_mode: undefined as never,
      body_override: undefined as never,
      account_id: undefined as never,
      jitter_seconds: 0,
      enabled: false,
    })
    const w = mountDialog(monitor)
    await flushPromises()
    const vm = w.vm as any
    expect(vm.form.api_mode).toBe('chat_completions')
    expect(vm.form.check_mode).toBe('probe')
    expect(vm.form.extra_models).toEqual([])
    expect(vm.form.group_name).toBe('')
    expect(vm.form.template_id).toBeNull()
    expect(vm.form.extra_headers).toEqual({})
    expect(vm.form.stream_probe).toBe(false)
    expect(vm.form.body_override_mode).toBe('off')
    expect(vm.form.body_override).toBeNull()
    expect(vm.form.account_id).toBeNull()

    const closeDialog = w.findAllComponents({ name: 'Toggle' }).at(-1)!
    closeDialog.vm.$emit('update:modelValue', true)
    await nextTick()
    expect(vm.form.enabled).toBe(true)
  })
})

describe('MonitorFormDialog templates and advanced request config', () => {
  it('filters and applies templates by provider and API mode', async () => {
    mocks.listTemplates.mockResolvedValue({
      items: [
        { id: 1, name: 'Anthropic T', provider: 'anthropic', api_mode: 'chat_completions' },
        { id: 2, name: 'OpenAI R', provider: 'openai', api_mode: 'responses', extra_headers: { 'x-a': '1' }, stream_probe: true, body_override_mode: 'merge', body_override: { a: 1 } },
        { id: 3, name: 'OpenAI C', provider: 'openai', api_mode: 'chat_completions' },
        { id: 4, name: 'Gemini T', provider: 'gemini' },
        { id: 5, name: 'OpenAI Missing', provider: 'openai', api_mode: null },
      ],
    })
    const w = mountDialog()
    await flushPromises()
    const vm = w.vm as any
    const templateSelect = () => w.findAllComponents(SelectStub)[0]
    const labels = () => templateSelect().props('options').map((option: { label: string }) => option.label)
    expect(labels()).toEqual(['admin.channelMonitor.templateField.none', 'Anthropic T'])

    await w.get('[data-testid="monitor-provider-openai"]').trigger('click')
    await nextTick()
    expect(labels().some((label: string) => label.includes('OpenAI C'))).toBe(true)
    expect(labels().some((label: string) => label.includes('OpenAI Missing'))).toBe(true)
    const responsesButton = w.findAll('button').find((button) => button.text().includes('apiModeResponses'))!
    await responsesButton.trigger('click')
    await nextTick()
    expect(labels().some((label: string) => label.includes('OpenAI R'))).toBe(true)
    expect(labels().some((label: string) => label.includes('OpenAI C'))).toBe(false)

    templateSelect().vm.$emit('update:modelValue', '2')
    await nextTick()
    expect(vm.form.template_id).toBe(2)
    expect(vm.form.api_mode).toBe('responses')
    expect(vm.form.extra_headers).toEqual({ 'x-a': '1' })
    expect(vm.form.stream_probe).toBe(true)
    expect(vm.form.body_override_mode).toBe('merge')
    expect(vm.form.body_override).toEqual({ a: 1 })

    templateSelect().vm.$emit('update:modelValue', '4')
    await nextTick()
    expect(vm.form.template_id).toBe(4)
    expect(vm.form.extra_headers).toEqual({})

    templateSelect().vm.$emit('update:modelValue', 'not-a-number')
    await nextTick()
    expect(vm.form.template_id).toBe(4)
    templateSelect().vm.$emit('update:modelValue', '')
    await nextTick()
    expect(vm.form.template_id).toBeNull()

    await w.get('[data-testid="monitor-provider-gemini"]').trigger('click')
    await nextTick()
    expect(labels()).toEqual(['admin.channelMonitor.templateField.none', 'Gemini T'])
    expect(vm.form.api_mode).toBe('chat_completions')
  })

  it('surfaces template load failures without blocking the form', async () => {
    expectConsoleDiagnostic('warn', 'load monitor templates failed')
    mocks.listTemplates.mockRejectedValueOnce(new Error('templates unavailable'))
    const w = mountDialog()
    await flushPromises()
    expect((w.vm as any).templatesLoading).toBe(false)
  })

  it('forwards advanced config events and clears snapshots when provider or API mode changes', async () => {
    const w = mountDialog()
    await flushPromises()
    const vm = w.vm as any
    const advanced = w.findComponent({ name: 'MonitorAdvancedRequestConfig' })
    advanced.vm.$emit('update:extraHeaders', { authorization: 'x' })
    advanced.vm.$emit('update:bodyOverrideMode', 'override')
    advanced.vm.$emit('update:bodyOverride', { model: 'm' })
    advanced.vm.$emit('update:streamProbe', true)
    await nextTick()
    expect(vm.form.extra_headers).toEqual({ authorization: 'x' })
    expect(vm.form.body_override_mode).toBe('override')
    expect(vm.form.body_override).toEqual({ model: 'm' })
    expect(vm.form.stream_probe).toBe(true)

    const modelInput = w.findComponent({ name: 'ModelTagInput' })
    modelInput.vm.$emit('update:models', ['m1', 'm2'])
    await nextTick()
    expect(vm.form.extra_models).toEqual(['m1', 'm2'])

    await w.get('[data-testid="monitor-provider-openai"]').trigger('click')
    await nextTick()
    expect(vm.form.extra_headers).toEqual({})
    expect(vm.form.body_override_mode).toBe('off')
    expect(vm.form.body_override).toBeNull()
    expect(vm.form.stream_probe).toBe(false)

    const responsesButton = w.findAll('button').find((button) => button.text().includes('apiModeResponses'))!
    await responsesButton.trigger('click')
    await nextTick()
    advanced.vm.$emit('update:streamProbe', true)
    await nextTick()
    await w.findAll('button').find((button) => button.text().includes('apiModeChatCompletions'))!.trigger('click')
    await nextTick()
    expect(vm.form.stream_probe).toBe(false)

    await w.get('[data-testid="monitor-check-mode-quota"]').trigger('click')
    await nextTick()
    expect(vm.form.stream_probe).toBe(false)
  })
})

describe('MonitorFormDialog key picker, submission and validation', () => {
  it('fills the current domain and picks an active non-expired personal key', async () => {
    const w = mountDialog()
    await flushPromises()
    const vm = w.vm as any
    await w.findAll('button').find((button) => button.text() === 'admin.channelMonitor.form.useCurrentDomain')!.trigger('click')
    expect(vm.form.endpoint).toBe(window.location.origin)

    const now = Date.now()
    mocks.keysList.mockResolvedValueOnce({
      items: [
        { id: 1, name: 'active', key: 'sk-active', status: 'active', expires_at: null },
        { id: 2, name: 'future', key: 'sk-future', status: 'active', expires_at: new Date(now + 100000).toISOString() },
        { id: 3, name: 'expired', key: 'sk-expired', status: 'active', expires_at: new Date(now - 100000).toISOString() },
        { id: 4, name: 'inactive', key: 'sk-inactive', status: 'inactive', expires_at: null },
      ],
    })
    mocks.getUserGroupRates.mockResolvedValueOnce({ 1: 1.5 })
    await w.findAll('button').find((button) => button.text() === 'admin.channelMonitor.form.useMyKey')!.trigger('click')
    await flushPromises()
    const picker = w.findComponent({ name: 'MonitorKeyPickerDialog' })
    expect(picker.props('show')).toBe(true)
    expect(picker.props('keys').map((key: { key: string }) => key.key)).toEqual(['sk-active', 'sk-future'])
    expect(picker.props('userGroupRates')).toEqual({ 1: 1.5 })
    expect(mocks.keysList).toHaveBeenCalledWith(1, 100, { status: 'active' })

    picker.vm.$emit('pick', { key: 'sk-picked' })
    await nextTick()
    expect(vm.form.api_key).toBe('sk-picked')
    expect(picker.props('show')).toBe(false)

    await w.findAll('button').find((button) => button.text() === 'admin.channelMonitor.form.useMyKey')!.trigger('click')
    await flushPromises()
    expect(mocks.keysList).toHaveBeenCalledTimes(1)
    picker.vm.$emit('close')
    await nextTick()
    expect(picker.props('show')).toBe(false)

    mocks.keysList.mockRejectedValueOnce(new Error('keys failed'))
    const second = mountDialog()
    await flushPromises()
    await second.findAll('button').find((button) => button.text() === 'admin.channelMonitor.form.useMyKey')!.trigger('click')
    await flushPromises()
    expect(mocks.appStore.showError).toHaveBeenCalled()
  })

  it('validates required fields, guards duplicate submit and reports create errors', async () => {
    const w = mountDialog()
    await flushPromises()
    const vm = w.vm as any

    await w.get('#channel-monitor-form').trigger('submit')
    expect(mocks.appStore.showError).toHaveBeenLastCalledWith('admin.channelMonitor.nameRequired')

    await w.findAll('input[type="text"]')[0].setValue('My monitor')
    await w.get('#channel-monitor-form').trigger('submit')
    expect(mocks.appStore.showError).toHaveBeenLastCalledWith('admin.channelMonitor.primaryModelRequired')

    await w.get('[data-testid="monitor-check-mode-quota"]').trigger('click')
    await flushPromises()
    await w.get('#channel-monitor-form').trigger('submit')
    expect(mocks.appStore.showError).toHaveBeenLastCalledWith('admin.channelMonitor.linkedAccountRequired')

    vm.form.account_id = 5
    await w.get('input[type="number"]').setValue('90')
    await w.findAll('input[type="number"]')[1].setValue('10')
    await flushPromises()
    expect(vm.maxJitterSeconds).toBe(75)

    let resolveCreate!: () => void
    mocks.monitorCreate.mockReturnValueOnce(new Promise<void>((resolve) => { resolveCreate = resolve }))
    await w.get('#channel-monitor-form').trigger('submit')
    await w.get('#channel-monitor-form').trigger('submit')
    expect(mocks.monitorCreate).toHaveBeenCalledTimes(1)
    expect(mocks.monitorCreate).toHaveBeenCalledWith(expect.objectContaining({
      name: 'My monitor',
      check_mode: 'quota',
      account_id: 5,
      endpoint: '',
      api_key: '',
      primary_model: 'quota',
      extra_models: [],
      interval_seconds: 90,
      jitter_seconds: 10,
      template_id: null,
      stream_probe: false,
    }))
    resolveCreate()
    await flushPromises()
    expect(mocks.appStore.showSuccess).toHaveBeenCalledWith('admin.channelMonitor.createSuccess')
    expect(w.emitted('saved')).toHaveLength(1)
    expect(w.emitted('close')).toHaveLength(1)

    mocks.monitorCreate.mockRejectedValueOnce(new Error('boom'))
    await w.get('#channel-monitor-form').trigger('submit')
    await flushPromises()
    expect(mocks.appStore.showError).toHaveBeenCalled()
    expect(vm.submitting).toBe(false)
  })

  it('builds update payloads with clear_template, account unbinding and optional api key', async () => {
    const w = mountDialog(makeMonitor({
      template_id: null,
      api_key_masked: 'sk-t***',
      primary_model: 'claude-sonnet-4-5',
    }))
    await flushPromises()
    const vm = w.vm as any
    vm.form.api_key = ''
    await w.get('#channel-monitor-form').trigger('submit')
    await flushPromises()
    expect(mocks.monitorUpdate).toHaveBeenCalledWith(42, expect.objectContaining({
      account_id: 0,
      clear_template: true,
    }))
    const firstPayload = mocks.monitorUpdate.mock.calls[0][1]
    expect(firstPayload.template_id).toBeUndefined()
    expect(firstPayload.api_key).toBeUndefined()

    vm.form.api_key = 'sk-new'
    vm.form.template_id = 7
    await w.get('#channel-monitor-form').trigger('submit')
    await flushPromises()
    const secondPayload = mocks.monitorUpdate.mock.calls[1][1]
    expect(secondPayload.api_key).toBe('sk-new')
    expect(secondPayload.template_id).toBe(7)
    expect(secondPayload.clear_template).toBeUndefined()

    mocks.monitorUpdate.mockRejectedValueOnce(new Error('update failed'))
    await w.get('#channel-monitor-form').trigger('submit')
    await flushPromises()
    expect(mocks.appStore.showError).toHaveBeenCalled()

    const closeButton = w.findAll('button').find((button) => button.text() === 'common.cancel')!
    await closeButton.trigger('click')
    expect(w.emitted('close')).toHaveLength(3)
  })

  it('handles account selection, clearing and hydration failures', async () => {
    mocks.accountsList.mockResolvedValue({ items: [{ id: 1, name: 'alpha', platform: 'anthropic' }] })
    mocks.accountsGetById.mockResolvedValue({ id: 9, name: 'mismatch', platform: 'openai' })
    const w = mountDialog(makeMonitor({
      provider: 'anthropic',
      check_mode: 'quota',
      account_id: 9,
      endpoint: '',
      primary_model: 'quota',
    }))
    await flushPromises()
    const vm = w.vm as any
    expect(vm.form.account_id).toBeNull()
    expect(vm.accountHydrationFailed).toBe(true)
    expect(w.text()).toContain('admin.channelMonitor.form.linkedAccountMissing')

    vm.accountSelectValue = '1'
    await nextTick()
    expect(vm.form.account_id).toBe(1)
    expect(vm.accountOptions.some((option: { label: string }) => option.label.includes('alpha'))).toBe(true)
    vm.accountSelectValue = 'not-a-number'
    await nextTick()
    expect(vm.form.account_id).toBe(1)
    vm.accountSelectValue = ''
    await nextTick()
    expect(vm.form.account_id).toBeNull()
    expect(vm.accountHydrationFailed).toBe(false)

    mocks.accountsList.mockRejectedValueOnce(new Error('search failed'))
    expectConsoleDiagnostic('warn', 'load linked accounts failed')
    await vm.onAccountSearch('query')
    expect(vm.accountsLoading).toBe(false)
  })

  it('aborts account loading when the dialog closes', async () => {
    let signalSeen: AbortSignal | undefined
    mocks.accountsList.mockImplementation((_p: number, _s: number, _f: unknown, options: { signal: AbortSignal }) => {
      signalSeen = options.signal
      return new Promise(() => {})
    })
    const w = mountDialog(makeMonitor({ check_mode: 'quota', account_id: null, primary_model: 'quota', endpoint: '' }))
    await flushPromises()
    ;(w.vm as any).onAccountSearch('')
    await nextTick()
    await w.setProps({ show: false })
    expect(signalSeen?.aborted).toBe(true)
  })
})
