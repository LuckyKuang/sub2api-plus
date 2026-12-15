import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

import type { ChannelMonitor } from '@/api/admin/channelMonitor'
import MonitorActionsCell from '@/components/admin/monitor/MonitorActionsCell.vue'

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}))

function makeMonitor(overrides: Partial<ChannelMonitor> = {}): ChannelMonitor {
  return {
    id: 42,
    name: 'primary',
    provider: 'openai',
    api_mode: 'chat_completions',
    endpoint: 'https://api.example.com',
    api_key_masked: 'sk-t***',
    primary_model: 'gpt-4o-mini',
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

const mountOptions = { global: { stubs: { Teleport: true } } }

async function openMenu(wrapper: ReturnType<typeof mount>) {
  await wrapper.get('[aria-haspopup="menu"]').trigger('click')
}

function menuItem(wrapper: ReturnType<typeof mount>, label: string) {
  const item = wrapper.findAll('[role="menuitem"]').find(candidate => candidate.text() === label)
  if (!item) throw new Error(`menu item not found: ${label}`)
  return item
}

// docs/CHANNEL_MONITOR.md: manual probes require the runtime probe gate,
// while a monitor's enabled flag governs scheduled checks, not manual checks.
describe('MonitorActionsCell run action', () => {
  // docs/CHANNEL_MONITOR.md — opening permits a manual run, closing forbids it.
  it.each([
    ['08:00-18:00', '07:59', false],
    ['08:00-18:00', '08:00', true],
    ['08:00-18:00', '18:00', false],
    ['22:00-06:00', '00:00', true],
    ['22:00-06:00', '06:00', false],
    ['', '18:00', true],
  ] as const)('checks %s at %s in system time', async (daily_window, systemTime, allowed) => {
    const row = makeMonitor({ daily_window })
    const wrapper = mount(MonitorActionsCell, {
      props: { row, systemTime, probesEnabled: true, running: false, duplicating: false },
    })
    const button = wrapper.get('[data-testid="monitor-run"]')
    expect(button.attributes('title')).toBe(allowed ? 'admin.channelMonitor.runNow' : 'admin.channelMonitor.outsideWindow')
    await button.trigger('click')
    expect(wrapper.emitted('run')).toEqual(allowed ? [[row]] : undefined)
  })

  it('explains a disabled probe gate and allows a click after it is enabled', async () => {
    const row = makeMonitor()
    const wrapper = mount(MonitorActionsCell, {
      props: { row, running: false, probesEnabled: false, duplicating: false },
    })
    const button = wrapper.get('[data-testid="monitor-run"]')
    expect(button.attributes('disabled')).toBeDefined()
    expect(button.attributes('title')).toBe('admin.channelMonitor.probesDisabledHint')
    expect(button.element.parentElement?.getAttribute('title')).toBe('admin.channelMonitor.probesDisabledHint')
    await button.trigger('click')
    expect(wrapper.emitted('run')).toBeUndefined()

    await wrapper.setProps({ probesEnabled: true })
    expect(button.attributes('disabled')).toBeUndefined()
    expect(button.attributes('title')).toBe('admin.channelMonitor.runNow')
    await button.trigger('click')
    expect(wrapper.emitted('run')).toEqual([[row]])
  })

  it('shows progress and prevents another check while running', async () => {
    const wrapper = mount(MonitorActionsCell, {
      props: { row: makeMonitor(), running: true, probesEnabled: true, duplicating: false },
    })
    const button = wrapper.get('[data-testid="monitor-run"]')
    expect(button.attributes('disabled')).toBeDefined()
    expect(button.text()).toBe('admin.channelMonitor.running')
    await button.trigger('click')
    expect(wrapper.emitted('run')).toBeUndefined()
  })

  it('allows a manual check when automatic scheduling is disabled', async () => {
    const row = makeMonitor({ enabled: false })
    const wrapper = mount(MonitorActionsCell, {
      props: { row, running: false, probesEnabled: true, duplicating: false },
    })
    await wrapper.get('[data-testid="monitor-run"]').trigger('click')
    expect(wrapper.emitted('run')).toEqual([[row]])
  })
})

describe('MonitorActionsCell duplicate action', () => {
  it('emits the selected monitor when duplicate is clicked', async () => {
    const row = makeMonitor()
    const wrapper = mount(MonitorActionsCell, {
      props: { row, running: false, duplicating: false },
      ...mountOptions,
    })

    await openMenu(wrapper)
    await menuItem(wrapper, 'admin.channelMonitor.duplicate').trigger('click')

    expect(wrapper.emitted('duplicate')).toEqual([[row]])
  })

  it('disables the action while the same monitor is being duplicated', async () => {
    const wrapper = mount(MonitorActionsCell, {
      props: { row: makeMonitor(), running: false, duplicating: true },
      ...mountOptions,
    })
    await openMenu(wrapper)
    const button = menuItem(wrapper, 'admin.channelMonitor.duplicating')

    expect(button.attributes('disabled')).toBeDefined()
    expect(button.attributes('title')).toBe('admin.channelMonitor.duplicating')
    await button.trigger('click')
    expect(wrapper.emitted('duplicate')).toBeUndefined()
  })

  it('disables the action when the stored API key cannot be decrypted', async () => {
    const wrapper = mount(MonitorActionsCell, {
      props: {
        row: makeMonitor({ api_key_decrypt_failed: true }),
        running: false,
        duplicating: false,
      },
      ...mountOptions,
    })
    await openMenu(wrapper)
    const button = menuItem(wrapper, 'admin.channelMonitor.duplicate')

    expect(button.attributes('disabled')).toBeDefined()
    expect(button.attributes('title')).toBe('admin.channelMonitor.duplicateKeyUnavailable')
    await button.trigger('click')
    expect(wrapper.emitted('duplicate')).toBeUndefined()
  })
})
