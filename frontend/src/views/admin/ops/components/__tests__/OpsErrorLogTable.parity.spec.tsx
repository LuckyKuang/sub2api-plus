import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { OpsErrorLog } from '@/api/admin/ops'
import OpsErrorLogTable from '../OpsErrorLogTable'

const notices = vi.hoisted(() => ({ showSuccess: vi.fn(), showError: vi.fn() }))
const geo = vi.hoisted(() => ({ fetchBatch: vi.fn() }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: object) => unknown) => selector(notices), { getState: () => notices, subscribe: () => () => {} }) }))
vi.mock('@/utils/ipGeoLookup', async importOriginal => ({
  ...(await importOriginal<typeof import('@/utils/ipGeoLookup')>()),
  fetchBatch: geo.fetchBatch,
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))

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
} as OpsErrorLog

function renderTable(rows: Array<Record<string, unknown>>, props: Record<string, unknown> = {}) {
  const normalized = rows.map((row, index) => ({ ...base, id: index + 1, ...row })) as OpsErrorLog[]
  return render(<OpsErrorLogTable rows={normalized} total={rows.length} loading={false} page={1} pageSize={20} hideIpGeoToolbar {...props} />)
}

beforeEach(() => {
  notices.showSuccess.mockReset()
  notices.showError.mockReset()
  geo.fetchBatch.mockReset()
  geo.fetchBatch.mockResolvedValue(true)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

  it('OpsErrorLogTable rendering branches > renders empty placeholders for absent row fields', () => {
    const view = renderTable([{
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
    const headers = screen.getAllByRole('columnheader')
    expect(headers.some(header => header.textContent === 'admin.ops.errorLog.type')).toBe(true)
    const cells = Array.from(view.container.querySelectorAll('tbody td'))
    expect(cells.some(cell => cell.textContent === '-')).toBe(true)
  })

  it('OpsErrorLogTable rendering branches > renders model mappings, group fallbacks, account names and compact api key fallbacks', () => {
    const view = renderTable([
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

    const text = view.container.textContent || ''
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
    expect(view.container.querySelectorAll('tbody tr')).toHaveLength(3)
  })

  it('OpsErrorLogTable rendering branches > renders compact fallbacks without api_key/group columns and emits user click', () => {
    const onUserClick = vi.fn()
    const onOpenErrorDetail = vi.fn()
    const view = renderTable([{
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
      onUserClick,
      onOpenErrorDetail,
    })

    expect(view.container.textContent).toContain('#9')
    expect(view.container.textContent).toContain('#7')
    const userButton = view.container.querySelector('button[title*="admin.usage.clickToViewBalance"]')!
    expect(userButton).not.toBeNull()
    fireEvent.click(userButton)
    expect(onUserClick).toHaveBeenCalledWith(3, 'u@test')
    expect(onOpenErrorDetail).not.toHaveBeenCalled()
  })

  it('OpsErrorLogTable rendering branches > renders compact user id fallback and account/group dash fallback when columns are hidden', () => {
    const view = renderTable([{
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
    const text = view.container.textContent || ''
    expect(text).toContain('#3')
    expect(text).toContain('—')
    expect(text).not.toContain('admin.usage.clickToViewBalance')
  })

  const requestTypeCases: Array<[number | null | undefined, string]> = [
    [1, 'admin.ops.errorLog.requestTypeSync'],
    [2, 'admin.ops.errorLog.requestTypeStream'],
    [3, 'admin.ops.errorLog.requestTypeWs'],
    [0, ''],
    [null, ''],
    [undefined, ''],
  ]
  for (const [requestType, label] of requestTypeCases) {
    it(`OpsErrorLogTable rendering branches > formats request type ${requestType}`, () => {
      const view = renderTable([{ request_type: requestType as never, severity: '' }])
      if (label) expect(view.container.textContent).toContain(label)
      else expect(view.container.textContent).not.toContain('requestType')
    })
  }

  const typeBadgeCases: Array<[Record<string, unknown>, string]> = [
    [{ phase: 'request', error_owner: 'client' }, 'admin.ops.errorLog.typeRequest'],
    [{ phase: 'auth', error_owner: 'client' }, 'admin.ops.errorLog.typeAuth'],
    [{ phase: 'account_auth', error_owner: 'provider' }, 'admin.ops.errorLog.typeAccountAuth'],
    [{ phase: 'routing', error_owner: 'platform' }, 'admin.ops.errorLog.typeRouting'],
    [{ phase: 'internal', error_owner: 'platform' }, 'admin.ops.errorLog.typeInternal'],
    [{ phase: 'custom_phase', error_owner: 'owner' }, 'custom_phase'],
    [{ phase: '', error_owner: '', model: '' }, 'common.unknown'],
  ]
  for (const [row, expected] of typeBadgeCases) {
    it(`OpsErrorLogTable rendering branches > renders type badge for ${JSON.stringify(row)}`, () => {
      const view = renderTable([row])
      expect(view.container.textContent).toContain(expected)
    })
  }

  it('OpsErrorLogTable rendering branches > renders model mapping variants, endpoint variants and status severity', () => {
    const view = renderTable([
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
    const text = view.container.textContent || ''
    expect(text).toContain('/v1/messages')
    expect(text).toContain('https://upstream')
    expect(text).toContain('usage.inbound')
    expect(text).toContain('up')
    expect(text).toContain('↳')
    expect(view.container.querySelectorAll('tbody tr')).toHaveLength(3)
  })

  const smartMessageCases: Array<[string, string]> = [
    ['{"error":{"message":"nested error"}}', 'nested error'],
    ['{"message":"plain message"}', 'plain message'],
    ['{"detail":"detail message"}', 'detail message'],
    ['{"a":1}', '{"a":1}'],
    ['{invalid', '{invalid'],
    ['context deadline exceeded', 'admin.ops.errorLog.commonErrors.contextDeadlineExceeded'],
    ['connection refused', 'admin.ops.errorLog.commonErrors.connectionRefused'],
    ['Rate Limit exceeded', 'admin.ops.errorLog.commonErrors.rateLimit'],
    ['x'.repeat(201), 'x'.repeat(200) + '...'],
  ]
  for (const [message, expected] of smartMessageCases) {
    it(`OpsErrorLogTable rendering branches > formats smart message ${message}`, () => {
      const view = renderTable([{ message }])
      expect(view.container.textContent).toContain(expected)
    })
  }

  it('OpsErrorLogTable rendering branches > copies user agents, shows copied feedback and resets after timeout', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    renderTable([{ user_agent: 'Agent/1' }])

    await act(async () => {
      fireEvent.click(screen.getByTitle('keys.copyToClipboard'))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(screen.getByTitle('keys.copied')).toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(2000) })
    expect(screen.getByTitle('keys.copyToClipboard')).toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(2000) })
  })

  it('OpsErrorLogTable rendering branches > reports clipboard failures', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'))
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    renderTable([{ user_agent: 'Agent/2' }])
    await act(async () => {
      fireEvent.click(screen.getByTitle('keys.copyToClipboard'))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(notices.showError).toHaveBeenCalledWith('common.copyFailed')
  })

  it('OpsErrorLogTable rendering branches > forwards sorting, detail clicks, workspace pagination and ip geo failures', async () => {
    const open = vi.fn()
    const view = renderTable([{ client_ip: '1.2.3.4' }], { workspace: true, onOpenErrorDetail: open })
    fireEvent.click(view.container.querySelector('tbody tr')!)
    expect(open).toHaveBeenNthCalledWith(1, 1)
    fireEvent.click(view.container.querySelector('button[title="admin.ops.errorLog.details"]')!)
    expect(open).toHaveBeenNthCalledWith(2, 1)
    expect(open).toHaveBeenCalledTimes(2)
    expect(view.container.querySelector('.pagination-container')).not.toBeNull()

    geo.fetchBatch.mockResolvedValue(false)
    const onIpGeoBatchFailed = vi.fn()
    renderTable([{ client_ip: '1.2.3.4' }], { workspace: true, hideIpGeoToolbar: false, onIpGeoBatchFailed })
    const toolbarButton = screen.getByRole('button', { name: 'usage.ipGeo.batchFetch' })
    await act(async () => {
      fireEvent.click(toolbarButton)
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(onIpGeoBatchFailed).toHaveBeenCalledTimes(1)
  })
