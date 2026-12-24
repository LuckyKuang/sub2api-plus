const appStoreMocks = vi.hoisted(() => ({
  showSuccess: vi.fn(),
  showError: vi.fn(),
}))

vi.mock('@/stores', () => ({ useAppStore: () => appStoreMocks }))

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import OpsErrorLogTable from '../OpsErrorLogTable.vue'
import zhLocale from '@/i18n/locales/zh'
import enLocale from '@/i18n/locales/en'
import type { OpsErrorLog } from '@/api/admin/ops'

vi.mock('vue-i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-i18n')>()
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key }),
  }
})

const TooltipStub = { template: '<div><slot /></div>' }
const PaginationStub = { template: '<div class="pagination-stub" />' }

function mountTable(row: Partial<OpsErrorLog>) {
  const base = {
    id: 1,
    created_at: '2026-06-05T23:59:50Z',
    phase: 'upstream',
    type: '',
    error_owner: 'provider',
    error_source: 'upstream_http',
    severity: 'error',
    status_code: 529,
    platform: 'anthropic',
    model: 'claude-opus-4-8',
    resolved: false,
    client_request_id: '',
    request_id: 'req-1',
    message: 'boom',
    user_email: '',
    account_name: '',
    group_name: '',
    ...row,
  } as OpsErrorLog

  return mount(OpsErrorLogTable, {
    props: { rows: [base], total: 1, loading: false, page: 1, pageSize: 20 },
    global: { stubs: { 'el-tooltip': TooltipStub, Pagination: PaginationStub } },
  })
}

describe('OpsErrorLogTable user/api-key/account columns', () => {
  // 回归:上游错误行(phase=upstream, owner=provider)以前在单一「用户」列里只显示账号、
  // 丢失用户;现在用户/API Key/账号各占独立列,三者同时可见。
  it('renders user, api key and account in separate columns for an upstream row', () => {
    const wrapper = mountTable({
      user_id: 2,
      user_email: 'alice@test.com',
      api_key_id: 5,
      api_key_name: 'my-key',
      account_id: 9,
      account_name: 'acct-A',
    })

    const text = wrapper.text()
    expect(text).toContain('alice@test.com') // 用户列(上游行也显示用户)
    expect(text).toContain('my-key') // API Key 列
    expect(text).toContain('acct-A') // 账号列
  })

  it('shows the deleted badge for a soft-deleted api key', () => {
    const wrapper = mountTable({
      api_key_id: 5,
      api_key_name: 'old-key',
      api_key_deleted: true,
    })

    expect(wrapper.text()).toContain('old-key')
    expect(wrapper.text()).toContain('admin.ops.errorLog.keyDeletedBadge')
  })
})

describe('OpsErrorLogTable column order', () => {
  it('keeps key/group context and a keyboard detail entry in the compact seven-column list', async () => {
    const wrapper = mountTable({ user_id: 2, user_email: 'user@example.test', api_key_name: 'inspection-key', account_id: 9, account_name: 'account-A', group_name: 'inspection-group' })
    await wrapper.setProps({ compact: true, activeRowKey: 1, visibleColumnKeys: ['created_at', 'user', 'account', 'model', 'category', 'status', 'message'] })
    expect(wrapper.findAll('thead th')).toHaveLength(7)
    expect(wrapper.findAll('thead th')[0].text()).toBe('admin.ops.errorLog.time')
    expect(wrapper.text()).toContain('inspection-key')
    expect(wrapper.text()).toContain('inspection-group')
    expect(wrapper.get('tbody tr[data-index]').classes()).toContain('table-row-selected')
    await wrapper.get('button[aria-label="inspection.view"]').trigger('click')
    expect(wrapper.emitted('openErrorDetail')).toEqual([[1]])
    wrapper.unmount()
  })

  it('puts time and response content first for ops without changing time sorting', async () => {
    const wrapper = mountTable({})
    await wrapper.setProps({ summaryFirst: true })

    const headers = wrapper.findAll('thead th')
    expect(headers.slice(0, 3).map((header) => header.text())).toEqual([
      'admin.ops.errorLog.time',
      'admin.ops.errorLog.message',
      'admin.ops.errorLog.user',
    ])
    expect(wrapper.findAll('tbody td')[1].text()).toBe('boom')

    await headers[0].trigger('click')
    expect(wrapper.emitted('sort')).toEqual([['created_at', 'asc']])
    wrapper.unmount()
  })

  it('preserves the usage column order and visibility by default', async () => {
    const wrapper = mountTable({})
    await wrapper.setProps({ visibleColumnKeys: ['created_at', 'user', 'message'] })

    expect(wrapper.findAll('thead th').map((header) => header.text())).toEqual([
      'admin.ops.errorLog.user',
      'admin.ops.errorLog.message',
      'admin.ops.errorLog.time',
    ])
    wrapper.unmount()
  })
})

// 防回归:组件用 admin.ops.errorLog.* 命名空间。若 i18n 键写错命名空间(如误放到
// errorDetail),真实 vue-i18n 会回退返回 key 本身 → 界面显示原始路径字符串。
// 这里用真实 locale 校验键确实可解析(返回译文而非 key)。
// 防回归:组件用 admin.ops.errorLog.* 命名空间。若键写错命名空间(如误放到
// errorDetail),界面会显示原始路径字符串而非译文。vitest 的 vue-i18n 为 runtime-only
// (无消息编译器,t() 对任何键都回退返回 key),故直接校验 locale 对象的命名空间含这些键。
describe('OpsErrorLogTable i18n keys exist in the errorLog namespace', () => {
  const locales: Record<string, any> = { zh: zhLocale, en: enLocale }
  for (const [name, msgs] of Object.entries(locales)) {
    it(`has apiKey & keyDeletedBadge for ${name}`, () => {
      const errorLog = msgs?.admin?.ops?.errorLog
      expect(errorLog?.apiKey).toBeTruthy()
      expect(errorLog?.keyDeletedBadge).toBeTruthy()
    })
  }
})

describe('OpsErrorLogTable user-agent copy', () => {
  beforeEach(() => {
    appStoreMocks.showSuccess.mockReset()
    appStoreMocks.showError.mockReset()
  })

  it('copies the full user agent without opening the row', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    const wrapper = mountTable({
      user_agent: 'Mozilla/5.0 TestAgent',
    })

    expect(wrapper.text()).toContain('Mozilla/5.0 TestAgent')
    await wrapper.get('button[title="keys.copyToClipboard"]').trigger('click')

    expect(writeText).toHaveBeenCalledWith('Mozilla/5.0 TestAgent')
    expect(appStoreMocks.showSuccess).toHaveBeenCalledWith('admin.usage.userAgentCopied')
    expect(wrapper.emitted('openErrorDetail')).toBeUndefined()
  })
})

describe('OpsErrorLogTable rendering branches', () => {
  beforeEach(() => {
    appStoreMocks.showSuccess.mockReset()
    appStoreMocks.showError.mockReset()
    vi.useRealTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  function mountRows(rows: Partial<OpsErrorLog>[], props: Record<string, unknown> = {}) {
    const base = {
      id: 1,
      created_at: '2026-06-05T23:59:50Z',
      phase: 'upstream',
      type: '',
      error_owner: 'provider',
      error_source: 'upstream_http',
      severity: 'error',
      status_code: 529,
      platform: 'anthropic',
      model: 'claude-opus-4-8',
      resolved: false,
      client_request_id: '',
      request_id: 'req-1',
      message: 'boom',
      user_email: '',
      account_name: '',
      group_name: '',
    }
    return mount(OpsErrorLogTable, {
      props: {
        rows: rows.map((row, index) => ({ ...base, id: index + 1, ...row })) as OpsErrorLog[],
        total: rows.length,
        loading: false,
        page: 1,
        pageSize: 20,
        ...props,
      },
      global: {
        stubs: {
          'el-tooltip': TooltipStub,
          Pagination: PaginationStub,
          IpGeoBatchToolbar: true,
          IpGeoCell: true,
        },
      },
    })
  }

  it('renders empty placeholders for absent row fields', () => {
    const wrapper = mountRows([{
      phase: '',
      error_owner: '',
      platform: '',
      model: '',
      message: '',
      user_id: undefined,
      group_id: undefined,
      api_key_id: undefined,
      account_id: undefined,
      user_agent: '',
      client_ip: '',
      created_at: '',
      request_id: '',
      client_request_id: 'client-1',
    }])
    const text = wrapper.text()
    expect(text).toContain('admin.ops.errorLog.type')
    expect(wrapper.findAll('tbody td').some((cell) => cell.text() === '-')).toBe(true)
  })

  it('renders model mappings, group fallbacks, account names and compact api key fallbacks', () => {
    const wrapper = mountRows([
      {
        phase: 'request',
        error_owner: 'client',
        requested_model: 'claude-sonnet',
        upstream_model: 'claude-sonnet-upstream',
        group_id: 7,
        group_name: '',
        account_id: 5,
        account_name: '',
        api_key_id: 9,
        api_key_name: '',
        api_key_deleted: true,
        user_id: 3,
        user_email: 'u@test',
      },
      {
        phase: 'routing',
        error_owner: 'platform',
        requested_model: '',
        upstream_model: '',
        model: 'display-model',
        group_id: 8,
        group_name: 'group-8',
        account_id: 6,
        account_name: 'acct-6',
        api_key_id: 10,
        api_key_name: 'key-10',
        user_id: 4,
        user_email: 'v@test',
      },
      {
        phase: 'routing',
        error_owner: 'platform',
        requested_model: 'same',
        upstream_model: 'same',
        model: 'ignored-model',
      },
    ], { compact: true, visibleColumnKeys: ['created_at', 'user', 'model', 'group', 'account', 'api_key', 'type', 'status', 'message'] })

    const text = wrapper.text()
    expect(text).toContain('claude-sonnet')
    expect(text).toContain('claude-sonnet-upstream')
    expect(text).toContain('#7')
    expect(text).toContain('#5')
    expect(text).toContain('#9')
    expect(text).toContain('admin.ops.errorLog.keyDeletedBadge')
    expect(text).toContain('display-model')
    expect(text).toContain('group-8')
    expect(text).toContain('acct-6')
    expect(text).toContain('key-10')
    expect(wrapper.findAll('tbody tr')).toHaveLength(3)
  })

  it('renders compact fallbacks without api_key/group columns and emits user click', async () => {
    const wrapper = mountRows([{
      user_id: 3,
      user_email: 'u@test',
      api_key_id: 9,
      api_key_name: '',
      group_id: 7,
      group_name: '',
      account_id: 5,
      account_name: '',
    }], {
      compact: true,
      visibleColumnKeys: ['created_at', 'user', 'account', 'type', 'status', 'message'],
      userClickable: true,
    })

    expect(wrapper.text()).toContain('#9')
    expect(wrapper.text()).toContain('#7')
    const userButton = wrapper.get('button[title*="admin.usage.clickToViewBalance"]')
    await userButton.trigger('click')
    expect(wrapper.emitted('userClick')).toEqual([[3, 'u@test']])
  })

  it('renders compact user id fallback and account/group dash fallback when columns are hidden', () => {
    const wrapper = mountRows([{
      user_id: 3,
      user_email: '',
      api_key_id: undefined,
      api_key_name: '',
      group_id: undefined,
      account_id: 5,
      account_name: '',
    }], {
      compact: true,
      visibleColumnKeys: ['created_at', 'user', 'account', 'type', 'status', 'message'],
    })
    expect(wrapper.text()).toContain('#3')
    expect(wrapper.text()).toContain('—')
    expect(wrapper.text()).not.toContain('admin.usage.clickToViewBalance')
  })

  it.each([
    [1, 'admin.ops.errorLog.requestTypeSync'],
    [2, 'admin.ops.errorLog.requestTypeStream'],
    [3, 'admin.ops.errorLog.requestTypeWs'],
    [0, ''],
    [null, ''],
    [undefined, ''],
  ])('formats request type %s', (requestType, label) => {
    const wrapper = mountRows([{ request_type: requestType as never, severity: '' }])
    if (label) expect(wrapper.text()).toContain(label)
    else expect(wrapper.text()).not.toContain('requestType')
  })

  it.each([
    [{ phase: 'request', error_owner: 'client' }, 'admin.ops.errorLog.typeRequest'],
    [{ phase: 'auth', error_owner: 'client' }, 'admin.ops.errorLog.typeAuth'],
    [{ phase: 'account_auth', error_owner: 'provider' }, 'admin.ops.errorLog.typeAccountAuth'],
    [{ phase: 'routing', error_owner: 'platform' }, 'admin.ops.errorLog.typeRouting'],
    [{ phase: 'internal', error_owner: 'platform' }, 'admin.ops.errorLog.typeInternal'],
    [{ phase: 'custom_phase', error_owner: 'owner' }, 'custom_phase'],
    [{ phase: '', error_owner: '', model: '' }, 'common.unknown'],
  ])('renders type badge for %j', (row, expected) => {
    const wrapper = mountRows([row])
    expect(wrapper.text()).toContain(expected)
  })

  it('renders model mapping variants, endpoint variants and status severity', () => {
    const wrapper = mountRows([
      {
        phase: 'request',
        error_owner: 'client',
        requested_model: ' a ',
        upstream_model: '',
        upstream_endpoint: ' https://upstream ',
        inbound_endpoint: ' /v1/messages ',
        platform: '',
      },
      {
        phase: 'request',
        error_owner: 'client',
        requested_model: 'a',
        upstream_model: 'b',
        inbound_endpoint: '   ',
        upstream_endpoint: '',
        severity: '',
      },
      {
        phase: 'request',
        error_owner: 'client',
        requested_model: '',
        upstream_model: ' up ',
        model: 'fallback',
      },
    ])
    const text = wrapper.text()
    expect(text).toContain('/v1/messages')
    expect(text).toContain('https://upstream')
    expect(text).toContain('usage.inbound')
    expect(text).toContain('up')
    expect(wrapper.findAll('tbody tr')).toHaveLength(3)
  })

  it.each([
    ['{"error":{"message":"nested error"}}', 'nested error'],
    ['{"message":"plain message"}', 'plain message'],
    ['{"detail":"detail message"}', 'detail message'],
    ['{"a":1}', '{"a":1}'],
    ['{invalid', '{invalid'],
    ['context deadline exceeded', 'admin.ops.errorLog.commonErrors.contextDeadlineExceeded'],
    ['connection refused', 'admin.ops.errorLog.commonErrors.connectionRefused'],
    ['Rate Limit exceeded', 'admin.ops.errorLog.commonErrors.rateLimit'],
    ['x'.repeat(201), 'x'.repeat(200) + '...'],
  ])('formats smart message %s', (message, expected) => {
    const wrapper = mountRows([{ message }])
    expect(wrapper.text()).toContain(expected)
  })

  it('copies user agents, shows copied feedback and resets after timeout', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const wrapper = mountRows([{ user_agent: 'Agent/1' }])

    await wrapper.get('button[title="keys.copyToClipboard"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('button[title="keys.copied"]').exists()).toBe(true)
    vi.advanceTimersByTime(2000)
    await flushPromises()
    expect(wrapper.get('button[title="keys.copyToClipboard"]').exists()).toBe(true)
    vi.advanceTimersByTime(2000)
  })

  it('reports clipboard failures', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'))
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const wrapper = mountRows([{ user_agent: 'Agent/2' }])
    await wrapper.get('button[title="keys.copyToClipboard"]').trigger('click')
    await flushPromises()
    expect(appStoreMocks.showError).toHaveBeenCalledWith('common.copyFailed')
  })

  it('forwards sorting, detail clicks, workspace pagination and ip geo failures', async () => {
    const wrapper = mountRows([{ client_ip: '1.2.3.4' }], { workspace: true })
    await wrapper.get('tbody tr').trigger('click')
    expect(wrapper.emitted('openErrorDetail')).toEqual([[1]])
    await wrapper.get('button[title="admin.ops.errorLog.details"]').trigger('click')
    expect(wrapper.emitted('openErrorDetail')).toEqual([[1], [1]])
    const wrapper2 = mount(OpsErrorLogTable, {
      props: { rows: [], total: 0, loading: false, page: 1, pageSize: 20, workspace: true },
      global: {
        stubs: {
          Pagination: PaginationStub,
          IpGeoBatchToolbar: {
            emits: ['failed'],
            template: '<button class="geo-fail" @click="$emit(\'failed\')">geo</button>',
          },
        },
      },
    })
    await wrapper2.get('.geo-fail').trigger('click')
    expect(wrapper2.emitted('ipGeoBatchFailed')).toHaveLength(1)
    expect(wrapper.find('.pagination-stub').exists()).toBe(true)
  })
})
