import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key,
  }),
}))
enableAutoUnmount(afterEach)

import UsageAlertPanel from '../UsageAlertPanel.vue'
const { getUsageAlert, updateUsageAlert, testUsageAlert } = vi.hoisted(() => ({
  getUsageAlert: vi.fn(),
  updateUsageAlert: vi.fn(),
  testUsageAlert: vi.fn(),
}))
vi.mock('@/api/admin/accounts', () => ({ getUsageAlert, updateUsageAlert, testUsageAlert }))

const stubs = {
  BaseDialog: { props: ['show'], template: '<div v-if="show"><slot /></div>' },
  Select: {
    props: ['modelValue', 'options'],
    emits: ['update:modelValue'],
    template: '<select class="select-stub" :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="option in options" :key="String(option.value)" :value="option.value">{{ option.label }}</option></select>',
  },
  Toggle: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<button type="button" class="toggle-stub" :aria-checked="modelValue" @click="$emit(\'update:modelValue\', !modelValue)"></button>',
  },
  DateTimePicker: {
    props: ['modelValue', 'type'],
    emits: ['update:modelValue'],
    template: '<input class="datetime-stub" :type="type || \'text\'" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  HelpTooltip: { template: '<div><slot name="trigger" /><slot /></div>' },
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

const rule = (overrides: Record<string, unknown> = {}) => ({
  id: 'rule-1',
  enabled: true,
  channel: 'feishu',
  webhook_url: 'https://hook.example/feishu',
  cron_expression: '*/5 * * * *',
  force_probe: true,
  threshold_enabled: true,
  threshold_percent: 75,
  threshold_watch_cron: '*/10 * * * *',
  cooldown_seconds: 120,
  quiet_hours: ['22:00-23:30:15'],
  next_run_at: '2026-12-18T10:00:00Z',
  last_run_at: 'not-a-date',
  threshold_next_run_at: '2026-12-18T11:00:00Z',
  last_threshold_alert_at: '2026-12-18T08:00:00Z',
  last_error: 'e'.repeat(130),
  ...overrides,
})

async function mountPanel(props: { show?: boolean; accountId?: number | null } = {}) {
  const wrapper = mount(UsageAlertPanel, {
    props: { show: true, accountId: 7, ...props },
    global: { stubs },
  })
  await flushPromises()
  return wrapper
}

type View = Record<string, any>

describe('UsageAlertPanel usage alert rules', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    getUsageAlert.mockResolvedValue({ rules: [rule()] })
    updateUsageAlert.mockImplementation(async (_id: number, payload: { rules: unknown[] }) => payload)
    testUsageAlert.mockResolvedValue({ rules: [rule({ webhook_url: 'https://hook.example/updated' })] })
  })

  it('loads, normalizes and renders existing rules with their runtime timestamps and truncated errors', async () => {
    getUsageAlert.mockResolvedValueOnce({
      rules: [
        rule({ quiet_hours: ['22:00-23:30:15', 'bad', '12:00'] }),
        { id: '', enabled: false, channel: '', webhook_url: '', cron_expression: '', threshold_percent: 0, cooldown_seconds: 0, quiet_hours: [] },
      ],
    })
    const wrapper = await mountPanel()
    expect(getUsageAlert).toHaveBeenCalledWith(7)
    const vm = wrapper.vm as View
    expect(vm.rules).toHaveLength(2)
    expect(vm.rules[0]._key).toBe('rule-1')
    expect(vm.rules[0].quiet_hours_ranges).toEqual([
      { start: '22:00:00', end: '23:30:15' },
      { start: '18:00:00', end: '23:59:59' },
      { start: '12:00:00', end: '23:59:59' },
    ])
    expect(vm.rules[1]).toMatchObject({
      channel: 'wecom',
      webhook_url: '',
      cron_expression: '0 * * * *',
      threshold_percent: 80,
      threshold_watch_cron: '*/5 * * * *',
      cooldown_seconds: 3600,
      last_error: '',
      quiet_hours_ranges: [],
    })
    expect(vm.rules[1]._key).toMatch(/^local-/)
    const text = wrapper.text()
    expect(text).toContain('admin.usageAlert.ruleLabel')
    expect(text).toContain('admin.usageAlert.nextRun')
    expect(text).toContain('admin.usageAlert.lastRun')
    expect(text).toContain('not-a-date')
    expect(text).toContain('admin.usageAlert.thresholdNextRun')
    expect(text).toContain('admin.usageAlert.lastThresholdAlert')
    expect(text).toContain(`${'e'.repeat(120)}…`)
    expect(text).not.toContain('e'.repeat(121))
    expect(text).toContain('admin.usageAlert.quietHoursEmpty')
    expect(text).toContain('admin.usageAlert.webhookHintFeishu')
    expect(wrapper.find('input[placeholder="admin.usageAlert.webhookPlaceholderFeishu"]').exists()).toBe(true)
  })

  it('does not fetch until the dialog is shown for a real account and reloads when the account changes', async () => {
    const hidden = await mountPanel({ show: false, accountId: 7 })
    expect(getUsageAlert).not.toHaveBeenCalled()
    await hidden.setProps({ show: true })
    await flushPromises()
    expect(getUsageAlert).toHaveBeenCalledWith(7)
    await hidden.setProps({ accountId: 8 })
    await flushPromises()
    expect(getUsageAlert).toHaveBeenLastCalledWith(8)

    await mountPanel({ show: true, accountId: null })
    expect(getUsageAlert).toHaveBeenCalledTimes(2)
  })

  it.each([
    [{ reason: 'reason only' }, 'reason only'],
    [{ message: 'message wins', reason: 'reason loses' }, 'message wins'],
    [{}, 'common.error'],
  ])('surfaces load failure %j as %s and clears loading state', async (failure, expected) => {
    getUsageAlert.mockRejectedValueOnce(failure)
    const wrapper = await mountPanel()
    expect(wrapper.text()).toContain(expected)
    const vm = wrapper.vm as View
    expect(vm.loading).toBe(false)
    expect(vm.rules).toEqual([])
  })

  it('adds, caps, removes and updates rules and quiet-hour ranges through UI controls', async () => {
    getUsageAlert.mockResolvedValueOnce({ rules: [rule({ threshold_enabled: false, quiet_hours: [] })] })
    const wrapper = await mountPanel()
    const vm = wrapper.vm as View

    const addRuleButton = wrapper.findAll('button').find((b) => b.text() === 'admin.usageAlert.addRule')!
    for (let i = 0; i < 20; i += 1) await addRuleButton.trigger('click')
    expect(vm.rules).toHaveLength(20)
    expect(addRuleButton.attributes('disabled')).toBeDefined()
    await addRuleButton.trigger('click')
    expect(vm.rules).toHaveLength(20)

    vm.removeRule(19)
    expect(vm.rules).toHaveLength(19)
    vm.addQuietRange(0)
    vm.addQuietRange(0)
    expect(vm.rules[0].quiet_hours_ranges).toEqual([
      { start: '18:00:00', end: '23:59:59' },
      { start: '18:00:00', end: '23:59:59' },
    ])
    vm.removeQuietRange(0, 0)
    expect(vm.rules[0].quiet_hours_ranges).toHaveLength(1)
    vm.removeQuietRange(99, 0)
    vm.addQuietRange(99)
    vm.rules[0].quiet_hours_ranges = Array.from({ length: 10 }, () => ({ start: '18:00:00', end: '23:59:59' }))
    vm.addQuietRange(0)
    expect(vm.rules[0].quiet_hours_ranges).toHaveLength(10)

    await flushPromises()
    const quietAdd = wrapper.findAll('button').find((b) => b.text() === 'admin.usageAlert.quietHoursAdd')!
    expect(quietAdd.attributes('disabled')).toBeDefined()
  })

  it('uses channel-specific placeholders and hints and toggles help content', async () => {
    getUsageAlert.mockResolvedValueOnce({ rules: [rule({ channel: 'custom', quiet_hours: [] })] })
    const wrapper = await mountPanel()
    const vm = wrapper.vm as View
    expect(vm.webhookPlaceholder('wecom')).toBe('admin.usageAlert.webhookPlaceholderWecom')
    expect(vm.webhookPlaceholder('feishu')).toBe('admin.usageAlert.webhookPlaceholderFeishu')
    expect(vm.webhookPlaceholder('custom')).toBe('admin.usageAlert.webhookPlaceholderCustom')
    expect(vm.webhookHint('wecom')).toBe('admin.usageAlert.webhookHintWecom')
    expect(vm.webhookHint('feishu')).toBe('admin.usageAlert.webhookHintFeishu')
    expect(vm.webhookHint('custom')).toBe('admin.usageAlert.webhookHintCustom')
    expect(wrapper.text()).toContain('admin.usageAlert.webhookHintCustom')
    expect(wrapper.find('input[placeholder="admin.usageAlert.webhookPlaceholderCustom"]').exists()).toBe(true)
    expect(vm.truncateError('short')).toBe('short')
    expect(vm.formatTime('bad')).toBe('bad')
    expect(vm.formatTime('2026-12-18T10:00:00Z')).not.toBe('2026-12-18T10:00:00Z')

    const select = wrapper.get('select.select-stub')
    await select.setValue('wecom')
    expect(vm.rules[0].channel).toBe('wecom')
    expect(wrapper.text()).toContain('admin.usageAlert.webhookHintWecom')
    expect(wrapper.find('input[placeholder="admin.usageAlert.webhookPlaceholderWecom"]').exists()).toBe(true)
  })

  it('saves a normalized payload, applies the returned config and reports success', async () => {
    getUsageAlert.mockResolvedValueOnce({
      rules: [
        rule({
          id: 'rule-1',
          webhook_url: '  https://hook.example/trimmed  ',
          cron_expression: '   ',
          quiet_hours: ['08:00-09:30:15'],
        }),
        rule({
          id: '',
          channel: 'wecom',
          webhook_url: ' https://hook.example/second ',
          threshold_enabled: false,
          threshold_percent: 55,
          threshold_watch_cron: '  */3 * * * * ',
          cooldown_seconds: 99,
          quiet_hours: ['', '10:00'],
          enabled: false,
          force_probe: false,
        }),
      ],
    })
    updateUsageAlert.mockResolvedValueOnce({ rules: [rule({ id: 'saved-1', webhook_url: 'https://hook.example/saved' })] })
    const wrapper = await mountPanel()
    const vm = wrapper.vm as View
    vm.rules[0].quiet_hours_ranges.push({ start: '', end: '' })
    await vm.handleSave()
    expect(updateUsageAlert).toHaveBeenCalledWith(7, {
      rules: [
        expect.objectContaining({
          id: 'rule-1',
          enabled: true,
          channel: 'feishu',
          webhook_url: 'https://hook.example/trimmed',
          cron_expression: '0 * * * *',
          force_probe: true,
          threshold_enabled: true,
          threshold_percent: 75,
          threshold_watch_cron: '*/10 * * * *',
          cooldown_seconds: 120,
          quiet_hours: ['08:00:00-09:30:15'],
        }),
        expect.objectContaining({
          id: undefined,
          enabled: false,
          channel: 'wecom',
          webhook_url: 'https://hook.example/second',
          cron_expression: '*/5 * * * *',
          force_probe: false,
          threshold_enabled: false,
          threshold_percent: 0,
          threshold_watch_cron: '',
          cooldown_seconds: 0,
          quiet_hours: ['18:00:00-23:59:59', '10:00:00-23:59:59'],
        }),
      ],
    })
    expect(vm.rules).toHaveLength(1)
    expect(vm.rules[0].id).toBe('saved-1')
    expect(vm.successMessage).toBe('admin.usageAlert.saveSuccess')
    expect(vm.saving).toBe(false)
    expect(wrapper.text()).toContain('admin.usageAlert.saveSuccess')
  })

  it('guards duplicate saves and reports save errors with message, reason or fallback', async () => {
    const wrapper = await mountPanel()
    const vm = wrapper.vm as View

    updateUsageAlert.mockClear()
    vm.saving = true
    await vm.handleSave()
    expect(updateUsageAlert).not.toHaveBeenCalled()
    vm.saving = false

    const pending = deferred<{ rules: unknown[] }>()
    updateUsageAlert.mockReturnValueOnce(pending.promise)
    const first = vm.handleSave()
    await vm.handleSave()
    expect(updateUsageAlert).toHaveBeenCalledTimes(1)
    pending.resolve({ rules: [] })
    await first
    expect(vm.rules).toEqual([])

    for (const [failure, expected] of [
      [{ message: 'save message' }, 'save message'],
      [{ reason: 'save reason' }, 'save reason'],
      [{}, 'common.error'],
    ] as const) {
      updateUsageAlert.mockRejectedValueOnce(failure)
      await vm.handleSave()
      expect(vm.error).toBe(expected)
      expect(vm.saving).toBe(false)
      expect(wrapper.text()).toContain(expected)
    }

    await wrapper.setProps({ accountId: null })
    updateUsageAlert.mockClear()
    await vm.handleSave()
    expect(updateUsageAlert).not.toHaveBeenCalled()
  })

  it('tests a saved rule, replaces matching rule data, preserves the local key and rejects invalid or concurrent sends', async () => {
    const wrapper = await mountPanel()
    const vm = wrapper.vm as View

    expect(vm.canTest(vm.rules[0])).toBe(true)
    vm.rules[0].webhook_url = '   '
    expect(vm.canTest(vm.rules[0])).toBe(false)
    await vm.handleTest(0)
    expect(testUsageAlert).not.toHaveBeenCalled()
    await vm.handleTest(99)
    expect(testUsageAlert).not.toHaveBeenCalled()

    vm.rules[0].webhook_url = 'https://hook.example/test'
    const pending = deferred<{ rules: unknown[] }>()
    testUsageAlert.mockReturnValueOnce(pending.promise)
    const first = vm.handleTest(0)
    await vm.handleTest(0)
    expect(testUsageAlert).toHaveBeenCalledTimes(1)
    expect(testUsageAlert).toHaveBeenCalledWith(7, {
      rule_id: 'rule-1',
      rule: expect.objectContaining({ id: 'rule-1', webhook_url: 'https://hook.example/test' }),
    })
    pending.resolve({ rules: [rule({ id: 'rule-1', webhook_url: 'https://hook.example/updated' })] })
    await first
    expect(vm.rules[0].webhook_url).toBe('https://hook.example/updated')
    expect(vm.rules[0]._key).toBe('rule-1')
    expect(vm.testingIndex).toBeNull()
    expect(vm.successMessage).toBe('admin.usageAlert.testSuccess')

    vm.rules[0].id = ''
    testUsageAlert.mockResolvedValueOnce({ rules: [rule({ id: 'other', webhook_url: 'https://hook.example/other' })] })
    await vm.handleTest(0)
    expect(testUsageAlert).toHaveBeenLastCalledWith(7, {
      rule_id: '',
      rule: expect.objectContaining({ id: undefined }),
    })
    expect(vm.rules[0].webhook_url).toBe('https://hook.example/updated')

    testUsageAlert.mockRejectedValueOnce({ reason: 'test reason' })
    await vm.handleTest(0)
    expect(vm.error).toBe('test reason')
    expect(vm.testingIndex).toBeNull()

    await wrapper.setProps({ accountId: null })
    testUsageAlert.mockClear()
    await vm.handleTest(0)
    expect(testUsageAlert).not.toHaveBeenCalled()
  })

  it('drives add, delete, quiet-range and test buttons through the rendered dialog', async () => {
    getUsageAlert.mockResolvedValueOnce({ rules: [] })
    testUsageAlert.mockResolvedValueOnce({ rules: [] })
    const wrapper = await mountPanel()
    const textButton = (label: string) => wrapper.findAll('button').find((button) => button.text() === label)!

    await textButton('admin.usageAlert.addRule').trigger('click')
    expect(wrapper.text()).toContain('admin.usageAlert.ruleLabel:{"n":1}')
    expect(wrapper.find('select.select-stub').exists()).toBe(true)
    expect(wrapper.find('.datetime-stub').exists()).toBe(false)

    const webhook = wrapper.get('input[placeholder="admin.usageAlert.webhookPlaceholderWecom"]')
    await webhook.setValue('https://hook.example/wecom')
    const testButton = textButton('admin.usageAlert.testSend')
    expect(testButton.attributes('disabled')).toBeUndefined()
    await testButton.trigger('click')
    await flushPromises()
    expect(testUsageAlert).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('admin.usageAlert.testSuccess')

    await textButton('admin.usageAlert.quietHoursAdd').trigger('click')
    expect(wrapper.findAll('.datetime-stub')).toHaveLength(2)
    const deleteButtons = wrapper.findAll('button').filter((button) => button.text() === 'common.delete')
    expect(deleteButtons).toHaveLength(2)
    await deleteButtons[1].trigger('click')
    expect(wrapper.findAll('.datetime-stub')).toHaveLength(0)
    const ruleDelete = wrapper.findAll('button').filter((button) => button.text() === 'common.delete')[0]
    await ruleDelete.trigger('click')
    expect(wrapper.text()).toContain('admin.usageAlert.emptyRules')

    await wrapper.findAll('button').find((button) => button.text() === 'common.save')!.trigger('click')
    await flushPromises()
    expect(updateUsageAlert).toHaveBeenCalledWith(7, { rules: [] })
  })
})
