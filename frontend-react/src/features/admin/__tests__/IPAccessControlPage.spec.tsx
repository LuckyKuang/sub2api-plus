import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import IPAccessControlPage from '../IPAccessControlPage'
import type {
  IPAccessControlSettings,
  IPAccessRule,
  IPLoginFailureState,
  TrustedProxyStatus,
} from '@/api/admin/ipAccessControl'

const api = vi.hoisted(() => ({
  getSettings: vi.fn(),
  getTrustedProxyStatus: vi.fn(),
  updateSettings: vi.fn(),
  listFailureStates: vi.fn(),
  listRules: vi.fn(),
  createRule: vi.fn(),
  releaseRuleAndReset: vi.fn(),
  resetFailureState: vi.fn(),
  blockFailureState: vi.fn(),
}))
const toast = vi.hoisted(() => vi.fn())
const appState = vi.hoisted(() => ({ featureEnabled: true }))

vi.mock('@/api/admin/ipAccessControl', () => ({ default: api }))
vi.mock('@/stores/app', () => ({
  useAppStore: (selector: (state: {
    showToast: typeof toast
    cachedPublicSettings: { global_ip_access_control_enabled: boolean }
  }) => unknown) => selector({
    showToast: toast,
    cachedPublicSettings: { global_ip_access_control_enabled: appState.featureEnabled },
  }),
}))
vi.mock('@/utils/apiError', () => ({
  extractApiErrorMessage: (_error: unknown, fallback: string) => fallback,
}))
vi.mock('@/features/admin-advanced/stepUp', () => ({
  useStepUp: () => ({ run: <T,>(action: () => Promise<T>) => action(), dialog: null }),
  isStepUpBlocked: () => false,
  isStepUpCancelled: () => false,
  stepUpMarker: () => '',
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))

const defaultSettings: IPAccessControlSettings = {
  enforcement_enabled: true,
  login_failure_auto_block_enabled: true,
  login_failure_threshold: 8,
  login_failure_window_minutes: 15,
  login_failure_block_minutes: 60,
}

const defaultProxyStatus: TrustedProxyStatus = {
  configuration_state: 'configured',
  trusted_proxies: ['10.0.0.0/8'],
  client_ip: '203.0.113.8',
  direct_peer_ip: '10.1.2.3',
  direct_peer_trusted: true,
  trusted_proxy_applied: true,
  forwarded_headers: ['X-Forwarded-For'],
  identity_source: 'trusted_forwarded',
  safe_for_enforcement: true,
  legacy_forwarded_mode: false,
  emergency_allowlist_configured: false,
  emergency_allowlist_count: 0,
  automatic_blocking_ready: true,
  manual_blocking_ready: true,
}

function page<T>(items: T[], total = items.length, pageNumber = 1, pageSize = 20) {
  return { items, total, page: pageNumber, page_size: pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) }
}

function makeRule(overrides: Partial<IPAccessRule> = {}): IPAccessRule {
  return {
    id: 1,
    ip_or_cidr: '203.0.113.8',
    rule_kind: 'manual_block',
    status: 'active',
    reason: '',
    failure_count: 0,
    hit_count: 0,
    created_at: '2026-08-17T00:00:00Z',
    updated_at: '2026-08-17T00:00:00Z',
    ...overrides,
  }
}

function makeFailure(overrides: Partial<IPLoginFailureState> = {}): IPLoginFailureState {
  return {
    normalized_ip: '203.0.113.8',
    failure_count: 1,
    failure_threshold: 2,
    window_started_at: '2026-08-17T00:00:00Z',
    last_failed_at: '2026-08-17T00:01:00Z',
    window_expires_at: '2026-08-17T00:15:00Z',
    active_block_rule: false,
    runtime_enforcement_enabled: true,
    suppressed_by_allow_rule: false,
    emergency_allowlisted: false,
    effectively_blocked: false,
    as_of: '2026-08-17T00:01:00Z',
    ...overrides,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

async function mountPage() {
  const user = userEvent.setup()
  render(<MemoryRouter><IPAccessControlPage /></MemoryRouter>)
  await screen.findByRole('button', { name: 'common.save' })
  await waitFor(() => expect(screen.queryByText('common.loading')).not.toBeInTheDocument())
  return user
}

function panel(testId: string) {
  return screen.getByTestId(testId)
}

function ruleRow(ipOrCidr: string) {
  return within(panel('ip-panel-rules')).getByText(ipOrCidr).closest('tr') as HTMLElement
}

function failureRow(ip: string) {
  return within(panel('ip-panel-failures')).getByText(ip).closest('tr') as HTMLElement
}

function desktopPagination(testId: string) {
  const root = panel(testId)
  return root.querySelector('.pagination-desktop') as HTMLElement
}

async function openCreateDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('tab', { name: 'workspace.rules' }))
  await user.click(screen.getByRole('button', { name: 'admin.ipAccessControl.rules.add' }))
  return screen.findByRole('dialog', { name: 'admin.ipAccessControl.rules.addTitle' })
}

beforeEach(() => {
  vi.clearAllMocks()
  for (const mock of Object.values(api)) mock.mockReset()
  toast.mockReset()
  appState.featureEnabled = true
  api.getSettings.mockResolvedValue({ ...defaultSettings })
  api.getTrustedProxyStatus.mockResolvedValue({ ...defaultProxyStatus })
  api.updateSettings.mockImplementation(async (payload: IPAccessControlSettings) => ({ ...payload }))
  api.listFailureStates.mockResolvedValue(page<IPLoginFailureState>([]))
  api.listRules.mockResolvedValue(page<IPAccessRule>([]))
  api.createRule.mockResolvedValue(makeRule())
  api.releaseRuleAndReset.mockResolvedValue(makeRule({ status: 'released' }))
  api.resetFailureState.mockImplementation(async (ip: string) => ({ ip }))
  api.blockFailureState.mockResolvedValue({
    rule: makeRule({ id: 42 }),
    already_blocked: false,
    effectively_blocked: true,
    suppressed_by_allow_rule: false,
    as_of: '2026-08-17T00:01:00Z',
  })
})

describe('IPAccessControlPage', () => {
  it('loads both lists and renders empty states with read-only trusted proxy status', async () => {
    await mountPage()

    expect(api.getSettings).toHaveBeenCalledOnce()
    expect(api.getTrustedProxyStatus).toHaveBeenCalledOnce()
    expect(api.listFailureStates).toHaveBeenCalledWith({ page: 1, page_size: 20, query: undefined })
    expect(api.listRules).toHaveBeenCalledWith({ page: 1, page_size: 20, query: undefined, status: 'active' })
    expect(within(panel('ip-panel-failures')).getByText('admin.ipAccessControl.failureStates.empty')).toBeInTheDocument()
    expect(within(panel('ip-panel-rules')).getByText('admin.ipAccessControl.rules.empty')).toBeInTheDocument()

    const proxies = panel('ip-panel-proxies')
    expect(within(proxies).getByText('10.0.0.0/8')).toBeVisible()
    expect(within(proxies).getByText('203.0.113.8')).toBeVisible()
    expect(within(proxies).getByText('X-Forwarded-For')).toBeVisible()
    expect(within(proxies).queryByRole('textbox')).not.toBeInTheDocument()
    expect(within(proxies).queryByRole('switch')).not.toBeInTheDocument()
  })

  it('reports initial read failures without replacing empty data with invented rows', async () => {
    api.getSettings.mockRejectedValueOnce(new Error('settings unavailable'))
    api.getTrustedProxyStatus.mockRejectedValueOnce(new Error('proxy unavailable'))
    api.listFailureStates.mockRejectedValueOnce(new Error('failures unavailable'))
    api.listRules.mockRejectedValueOnce(new Error('rules unavailable'))

    await mountPage()

    await waitFor(() => expect(toast).toHaveBeenCalledTimes(4))
    expect(toast.mock.calls).toEqual(Array.from({ length: 4 }, () => ['error', 'common.error']))
    expect(within(panel('ip-panel-failures')).getByText('admin.ipAccessControl.failureStates.unavailable')).toBeInTheDocument()
    expect(within(panel('ip-panel-failures')).getByText('admin.ipAccessControl.failureStates.empty')).toBeInTheDocument()
    expect(within(panel('ip-panel-rules')).getByText('admin.ipAccessControl.rules.empty')).toBeInTheDocument()
    expect(screen.queryByLabelText('admin.ipAccessControl.protection.threshold')).not.toBeInTheDocument()
    expect(within(panel('ip-panel-failures')).queryByText('admin.ipAccessControl.failureStates.lastUpdated')).not.toBeInTheDocument()
  })

  it('preserves unsaved settings and independent searches while switching tabs', async () => {
    const user = await mountPage()
    const threshold = screen.getByLabelText('admin.ipAccessControl.protection.threshold')
    fireEvent.change(threshold, { target: { value: '12' } })
    api.listFailureStates.mockClear()
    api.listRules.mockClear()

    await user.click(screen.getByRole('tab', { name: 'workspace.loginFailures' }))
    const failureSearch = within(panel('ip-panel-failures')).getByPlaceholderText('admin.ipAccessControl.failureStates.searchPlaceholder')
    fireEvent.change(failureSearch, { target: { value: '203.0.113.8' } })

    await user.click(screen.getByRole('tab', { name: 'workspace.rules' }))
    const ruleSearch = within(panel('ip-panel-rules')).getByPlaceholderText('admin.ipAccessControl.rules.searchPlaceholder')
    fireEvent.change(ruleSearch, { target: { value: '198.51.100.0/24' } })

    await user.click(screen.getByRole('tab', { name: 'workspace.loginFailures' }))
    expect(failureSearch).toHaveValue('203.0.113.8')
    await user.click(screen.getByRole('tab', { name: 'workspace.rules' }))
    expect(ruleSearch).toHaveValue('198.51.100.0/24')
    await user.click(screen.getByRole('tab', { name: 'workspace.protectionAndProxy' }))
    expect(threshold).toHaveValue(12)

    expect(api.listFailureStates).not.toHaveBeenCalled()
    expect(api.listRules).not.toHaveBeenCalled()
    expect(api.updateSettings).not.toHaveBeenCalled()
  })

  it.each([
    { action: 'viewRule', state: { active_block_rule: true, block_rule_ip_or_cidr: '203.0.113.0/24' }, query: '203.0.113.0/24' },
    { action: 'handleAllow', state: { suppressed_by_allow_rule: true }, query: undefined },
  ])('opens active rules with the correct query for $action', async ({ action, state, query }) => {
    api.listFailureStates.mockResolvedValue(page([makeFailure(state)]))
    const user = await mountPage()
    await user.click(screen.getByRole('tab', { name: 'workspace.loginFailures' }))
    api.listRules.mockClear()

    await user.click(within(failureRow('203.0.113.8')).getByRole('button', { name: `admin.ipAccessControl.failureStates.${action}` }))

    await waitFor(() => expect(api.listRules).toHaveBeenCalledOnce())
    expect(api.listRules).toHaveBeenCalledWith({ page: 1, page_size: 20, query, status: 'active' })
    expect(screen.getByRole('tab', { name: 'workspace.rules' })).toHaveAttribute('aria-selected', 'true')
    expect(within(panel('ip-panel-rules')).getByPlaceholderText('admin.ipAccessControl.rules.searchPlaceholder')).toHaveValue(query ?? '')
    expect(api.createRule).not.toHaveBeenCalled()
    expect(api.blockFailureState).not.toHaveBeenCalled()
  })

  it('keeps rule paging outside the table viewport and resets the page when page size changes', async () => {
    api.listRules.mockImplementation(async (query: { page: number; page_size: number }) => page<IPAccessRule>([], 200, query.page, query.page_size))
    const user = await mountPage()
    await user.click(screen.getByRole('tab', { name: 'workspace.rules' }))

    const rules = panel('ip-panel-rules')
    const pagination = within(rules).getByTestId('ip-rules-pagination')
    expect(pagination.parentElement).toBe(rules)
    expect(rules.querySelector('.workspace-table-viewport')?.contains(pagination)).toBe(false)
    expect(within(rules).getByText('admin.ipAccessControl.rules.description')).toBeVisible()
    expect(within(rules).getByText('admin.ipAccessControl.rules.hitCountHint')).toBeVisible()
    api.listRules.mockClear()

    const desktop = desktopPagination('ip-rules-pagination')
    await user.click(within(desktop).getByRole('button', { name: 'pagination.nextPage' }))
    await waitFor(() => expect(api.listRules).toHaveBeenCalledWith({ page: 2, page_size: 20, query: undefined, status: 'active' }))
    expect(pagination.querySelector('[aria-current="page"]')).toHaveTextContent('2')

    await user.click(within(desktop).getByRole('combobox', { name: 'pagination.perPage' }))
    await user.click(await screen.findByRole('option', { name: '50' }))
    await waitFor(() => expect(api.listRules).toHaveBeenLastCalledWith({ page: 1, page_size: 50, query: undefined, status: 'active' }))
    expect(pagination.querySelector('[aria-current="page"]')).toHaveTextContent('1')
    expect(api.updateSettings).not.toHaveBeenCalled()
  })

  it('uses the one-year maximum for failure window and block duration', async () => {
    await mountPage()
    expect(screen.getByLabelText('admin.ipAccessControl.protection.window')).toHaveAttribute('max', '525600')
    expect(screen.getByLabelText('admin.ipAccessControl.protection.duration')).toHaveAttribute('max', '525600')
  })

  it('saves the settings payload and refreshes failure status', async () => {
    const user = await mountPage()
    fireEvent.change(screen.getByLabelText('admin.ipAccessControl.protection.threshold'), { target: { value: '12' } })
    api.listFailureStates.mockClear()

    await user.click(screen.getByRole('button', { name: 'common.save' }))

    await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ ...defaultSettings, login_failure_threshold: 12 }))
    await waitFor(() => expect(api.listFailureStates).toHaveBeenCalledOnce())
    expect(api.listFailureStates).toHaveBeenCalledWith({ page: 1, page_size: 20, query: undefined })
    expect(toast).toHaveBeenCalledWith('success', 'common.saved')
  })

  it('rolls settings back to server values when saving fails', async () => {
    const user = await mountPage()
    const switches = within(panel('ip-card-protection')).getAllByRole('switch')
    await user.click(switches[0]!)
    api.updateSettings.mockRejectedValueOnce(new Error('save failed'))
    api.listFailureStates.mockClear()

    await user.click(screen.getByRole('button', { name: 'common.save' }))

    await waitFor(() => expect(api.getSettings).toHaveBeenCalledTimes(2))
    expect(api.getTrustedProxyStatus).toHaveBeenCalledTimes(2)
    expect(api.updateSettings).toHaveBeenCalledWith({
      ...defaultSettings,
      enforcement_enabled: false,
      login_failure_auto_block_enabled: false,
    })
    expect(switches[0]).toHaveAttribute('aria-checked', 'true')
    expect(switches[1]).toHaveAttribute('aria-checked', 'true')
    expect(api.listFailureStates).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith('error', 'common.error')
  })

  it.each(['203.0.113.8', '203.0.113.0/24', '2001:db8::1', '2001:db8::/32'])(
    'trims surrounding whitespace and submits valid IP/CIDR %s',
    async (value) => {
      const user = await mountPage()
      const dialog = await openCreateDialog(user)
      const input = within(dialog).getByLabelText('admin.ipAccessControl.rules.ip')
      fireEvent.change(input, { target: { value: `  ${value}  ` } })
      expect(input).toHaveValue(value)

      await user.click(within(dialog).getByRole('button', { name: 'common.create' }))

      await waitFor(() => expect(api.createRule).toHaveBeenCalledWith({
        ip_or_cidr: value,
        rule_kind: 'manual_block',
        reason: undefined,
        expires_at: undefined,
      }))
    },
  )

  it('disables rule creation for a whitespace-only IP/CIDR', async () => {
    const user = await mountPage()
    const dialog = await openCreateDialog(user)
    const input = within(dialog).getByLabelText('admin.ipAccessControl.rules.ip')
    fireEvent.change(input, { target: { value: '   ' } })

    expect(input).toHaveValue('')
    const create = within(dialog).getByRole('button', { name: 'common.create' })
    expect(create).toBeDisabled()
    await user.click(create)
    expect(api.createRule).not.toHaveBeenCalled()
  })

  it('creates a manual rule with a trimmed reason and refreshes rules and failure states', async () => {
    const user = await mountPage()
    const dialog = await openCreateDialog(user)
    fireEvent.change(within(dialog).getByLabelText('admin.ipAccessControl.rules.ip'), { target: { value: '203.0.113.8' } })
    fireEvent.change(within(dialog).getByLabelText('admin.ipAccessControl.rules.reason'), { target: { value: '  incident 42  ' } })
    api.listRules.mockClear()
    api.listFailureStates.mockClear()

    await user.click(within(dialog).getByRole('button', { name: 'common.create' }))

    await waitFor(() => expect(api.createRule).toHaveBeenCalledWith({
      ip_or_cidr: '203.0.113.8',
      rule_kind: 'manual_block',
      reason: 'incident 42',
      expires_at: undefined,
    }))
    await waitFor(() => expect(api.listRules).toHaveBeenCalledOnce())
    await waitFor(() => expect(api.listFailureStates).toHaveBeenCalledOnce())
    expect(screen.queryByRole('dialog', { name: 'admin.ipAccessControl.rules.addTitle' })).not.toBeInTheDocument()
    expect(toast).toHaveBeenCalledWith('success', 'common.saved')
  })

  it('keeps the create form open and skips refreshes when the API rejects a rule', async () => {
    api.createRule.mockRejectedValueOnce(new Error('invalid IP or CIDR'))
    const user = await mountPage()
    const dialog = await openCreateDialog(user)
    const input = within(dialog).getByLabelText('admin.ipAccessControl.rules.ip')
    fireEvent.change(input, { target: { value: 'not-an-ip' } })
    fireEvent.change(within(dialog).getByLabelText('admin.ipAccessControl.rules.reason'), { target: { value: 'keep this draft' } })
    api.listRules.mockClear()
    api.listFailureStates.mockClear()

    await user.click(within(dialog).getByRole('button', { name: 'common.create' }))

    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', 'common.error'))
    expect(screen.getByRole('dialog', { name: 'admin.ipAccessControl.rules.addTitle' })).toBeVisible()
    expect(input).toHaveValue('not-an-ip')
    expect(within(dialog).getByLabelText('admin.ipAccessControl.rules.reason')).toHaveValue('keep this draft')
    expect(api.listRules).not.toHaveBeenCalled()
    expect(api.listFailureStates).not.toHaveBeenCalled()
  })

  it('submits a pending rule creation only once', async () => {
    const pending = deferred<IPAccessRule>()
    api.createRule.mockReturnValueOnce(pending.promise)
    const user = await mountPage()
    const dialog = await openCreateDialog(user)
    fireEvent.change(within(dialog).getByLabelText('admin.ipAccessControl.rules.ip'), { target: { value: '203.0.113.8' } })
    const create = within(dialog).getByRole('button', { name: 'common.create' })

    await user.click(create)
    await waitFor(() => expect(api.createRule).toHaveBeenCalledOnce())
    expect(create).toBeDisabled()
    expect(create).toHaveTextContent('common.saving')
    await user.click(create)
    expect(api.createRule).toHaveBeenCalledOnce()

    await act(async () => pending.resolve(makeRule()))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'admin.ipAccessControl.rules.addTitle' })).not.toBeInTheDocument())
  })

  it('defaults to an allow rule and disables manual blocking when proxy identity is not ready', async () => {
    api.getTrustedProxyStatus.mockResolvedValue({
      ...defaultProxyStatus,
      automatic_blocking_ready: false,
      manual_blocking_ready: false,
    })
    const user = await mountPage()
    const dialog = await openCreateDialog(user)
    const kind = within(dialog).getByRole('combobox')
    expect(kind).toHaveTextContent('admin.ipAccessControl.rules.allow')
    expect(within(dialog).getByText('admin.ipAccessControl.rules.manualBlockUnavailable')).toBeVisible()

    await user.click(kind)
    expect(await screen.findByRole('option', { name: 'admin.ipAccessControl.rules.manualBlock' })).toHaveAttribute('aria-disabled', 'true')
    await user.click(await screen.findByRole('option', { name: 'admin.ipAccessControl.rules.allow' }))
    fireEvent.change(within(dialog).getByLabelText('admin.ipAccessControl.rules.ip'), { target: { value: '203.0.113.8' } })
    await user.click(within(dialog).getByRole('button', { name: 'common.create' }))

    await waitFor(() => expect(api.createRule).toHaveBeenCalledWith({
      ip_or_cidr: '203.0.113.8',
      rule_kind: 'allow',
      reason: undefined,
      expires_at: undefined,
    }))
  })

  it.each([
    { kind: 'manual_block' as const, action: 'admin.ipAccessControl.rules.releaseReset', title: 'admin.ipAccessControl.rules.releaseTitle' },
    { kind: 'allow' as const, action: 'admin.ipAccessControl.rules.removeAllow', title: 'admin.ipAccessControl.rules.removeAllowTitle' },
  ])('releases $kind rules only after confirmation and refreshes both lists', async ({ kind, action, title }) => {
    api.listRules.mockResolvedValue(page([makeRule({ rule_kind: kind })]))
    const user = await mountPage()
    await user.click(screen.getByRole('tab', { name: 'workspace.rules' }))
    api.listRules.mockClear()
    api.listFailureStates.mockClear()

    await user.click(within(ruleRow('203.0.113.8')).getByRole('button', { name: action }))
    const dialog = await screen.findByRole('dialog', { name: title })
    expect(api.releaseRuleAndReset).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: action }))

    await waitFor(() => expect(api.releaseRuleAndReset).toHaveBeenCalledWith(1))
    await waitFor(() => expect(api.listRules).toHaveBeenCalledOnce())
    await waitFor(() => expect(api.listFailureStates).toHaveBeenCalledOnce())
    expect(screen.queryByRole('dialog', { name: title })).not.toBeInTheDocument()
    expect(toast).toHaveBeenCalledWith('success', 'common.saved')
  })

  it('keeps release confirmation open and skips refreshes when release fails', async () => {
    api.listRules.mockResolvedValue(page([makeRule()]))
    api.releaseRuleAndReset.mockRejectedValueOnce(new Error('release failed'))
    const user = await mountPage()
    await user.click(screen.getByRole('tab', { name: 'workspace.rules' }))
    api.listRules.mockClear()
    api.listFailureStates.mockClear()

    await user.click(within(ruleRow('203.0.113.8')).getByRole('button', { name: 'admin.ipAccessControl.rules.releaseReset' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.ipAccessControl.rules.releaseTitle' })
    await user.click(within(dialog).getByRole('button', { name: 'admin.ipAccessControl.rules.releaseReset' }))

    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', 'common.error'))
    expect(api.releaseRuleAndReset).toHaveBeenCalledWith(1)
    expect(dialog).toBeVisible()
    expect(api.listRules).not.toHaveBeenCalled()
    expect(api.listFailureStates).not.toHaveBeenCalled()
  })

  it('submits a pending release only once', async () => {
    const pending = deferred<IPAccessRule>()
    api.listRules.mockResolvedValue(page([makeRule()]))
    api.releaseRuleAndReset.mockReturnValueOnce(pending.promise)
    const user = await mountPage()
    await user.click(screen.getByRole('tab', { name: 'workspace.rules' }))
    await user.click(within(ruleRow('203.0.113.8')).getByRole('button', { name: 'admin.ipAccessControl.rules.releaseReset' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.ipAccessControl.rules.releaseTitle' })
    const confirm = within(dialog).getByRole('button', { name: 'admin.ipAccessControl.rules.releaseReset' })

    await user.click(confirm)
    await waitFor(() => expect(api.releaseRuleAndReset).toHaveBeenCalledOnce())
    await user.click(confirm)
    expect(api.releaseRuleAndReset).toHaveBeenCalledOnce()

    await act(async () => pending.resolve(makeRule({ status: 'released' })))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'admin.ipAccessControl.rules.releaseTitle' })).not.toBeInTheDocument())
    expect(api.releaseRuleAndReset).toHaveBeenCalledOnce()
  })

  it('returns to the last valid failure page when data shrinks', async () => {
    api.listFailureStates
      .mockResolvedValueOnce(page<IPLoginFailureState>([], 21))
      .mockResolvedValueOnce(page<IPLoginFailureState>([], 1, 2))
      .mockResolvedValueOnce(page([makeFailure()], 1))
    const user = await mountPage()
    await user.click(screen.getByRole('tab', { name: 'workspace.loginFailures' }))
    api.listFailureStates.mockClear()

    await user.click(within(desktopPagination('ip-failures-pagination')).getByRole('button', { name: 'pagination.nextPage' }))

    await waitFor(() => expect(api.listFailureStates).toHaveBeenCalledTimes(2))
    expect(api.listFailureStates).toHaveBeenNthCalledWith(1, { page: 2, page_size: 20, query: undefined })
    expect(api.listFailureStates).toHaveBeenNthCalledWith(2, { page: 1, page_size: 20, query: undefined })
    expect(within(failureRow('203.0.113.8')).getByText('1 / 2')).toBeVisible()
    expect(panel('ip-failures-pagination').querySelector('[aria-current="page"]')).toHaveTextContent('1')
  })

  it('distinguishes missing timestamps from permanent expiry', async () => {
    api.listRules.mockResolvedValue(page([
      makeRule({ id: 1, ip_or_cidr: '203.0.113.8', expires_at: '2026-08-18T12:00:00Z', last_seen_at: null as unknown as string }),
      makeRule({ id: 2, ip_or_cidr: '203.0.113.9' }),
    ]))
    api.listFailureStates.mockResolvedValue(page([makeFailure({
      window_started_at: '',
      last_failed_at: '',
      window_expires_at: '',
    })]))
    const user = await mountPage()
    await user.click(screen.getByRole('tab', { name: 'workspace.rules' }))

    const expiring = ruleRow('203.0.113.8')
    expect(within(expiring).queryByText('admin.ipAccessControl.rules.never')).not.toBeInTheDocument()
    expect(within(expiring).getByText('admin.ipAccessControl.rules.lastSeenNever')).toBeVisible()
    const permanent = ruleRow('203.0.113.9')
    expect(within(permanent).getByText('admin.ipAccessControl.rules.never')).toBeVisible()
    expect(within(permanent).getByText('admin.ipAccessControl.rules.lastSeenNever')).toBeVisible()

    await user.click(screen.getByRole('tab', { name: 'workspace.loginFailures' }))
    expect(within(failureRow('203.0.113.8')).getAllByText('—')).toHaveLength(3)
  })

  it('shows the trusted-proxy deployment guide including Cloudflare and Nginx steps', async () => {
    const user = await mountPage()
    await user.click(screen.getByRole('button', { name: 'admin.ipAccessControl.trustedProxy.guideLink' }))

    expect(await screen.findByText('admin.ipAccessControl.deployGuide.proxyCloudflareHint')).toBeVisible()
    expect(screen.getByText('admin.ipAccessControl.deployGuide.proxyCloudflareHttp')).toBeVisible()
    expect(screen.getByText('admin.ipAccessControl.deployGuide.proxyHeaderHint')).toBeVisible()
    expect(screen.getByText('admin.ipAccessControl.deployGuide.proxyNginx')).toBeVisible()
    expect(screen.getByText('admin.ipAccessControl.deployGuide.proxyVerify')).toBeVisible()
    expect(screen.getByText('admin.ipAccessControl.deployGuide.proxyTunnelHint')).toBeVisible()
  })

  it('maps layered failure states to distinct operator labels', async () => {
    const base = makeFailure()
    api.listFailureStates.mockResolvedValue(page([
      { ...base, normalized_ip: '203.0.113.1', active_block_rule: true, effectively_blocked: true },
      { ...base, normalized_ip: '203.0.113.2', suppressed_by_allow_rule: true },
      { ...base, normalized_ip: '203.0.113.3', emergency_allowlisted: true },
      { ...base, normalized_ip: '203.0.113.4', active_block_rule: true, runtime_enforcement_enabled: false },
      { ...base, normalized_ip: '203.0.113.5' },
    ]))
    const user = await mountPage()
    await user.click(screen.getByRole('tab', { name: 'workspace.loginFailures' }))

    expect(within(failureRow('203.0.113.1')).getByText('admin.ipAccessControl.failureStates.blocked')).toBeVisible()
    expect(within(failureRow('203.0.113.2')).getByText('admin.ipAccessControl.failureStates.suppressedByAllow')).toBeVisible()
    expect(within(failureRow('203.0.113.3')).getByText('admin.ipAccessControl.failureStates.emergencyAllowlisted')).toBeVisible()
    expect(within(failureRow('203.0.113.4')).getByText('admin.ipAccessControl.failureStates.ruleNotEnforced')).toBeVisible()
    expect(within(failureRow('203.0.113.5')).getByText('admin.ipAccessControl.failureStates.observing')).toBeVisible()
  })

  it('submits the manual-block action once and refreshes both lists', async () => {
    api.listFailureStates.mockResolvedValue(page([makeFailure()]))
    const pending = deferred<Awaited<ReturnType<typeof api.blockFailureState>>>()
    api.blockFailureState.mockReturnValueOnce(pending.promise)
    const user = await mountPage()
    await user.click(screen.getByRole('tab', { name: 'workspace.loginFailures' }))
    api.getSettings.mockClear()
    api.listFailureStates.mockClear()
    api.listRules.mockClear()

    await user.click(within(failureRow('203.0.113.8')).getByRole('button', { name: 'admin.ipAccessControl.failureStates.manualBlock' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.ipAccessControl.failureStates.manualBlockTitle' })
    expect(api.getSettings).not.toHaveBeenCalled()
    const confirm = within(dialog).getByRole('button', { name: 'admin.ipAccessControl.failureStates.manualBlock' })
    await user.click(confirm)
    await waitFor(() => expect(api.blockFailureState).toHaveBeenCalledOnce())
    expect(api.blockFailureState).toHaveBeenCalledWith({ ip: '203.0.113.8' })
    expect(confirm).toBeDisabled()
    expect(confirm).toHaveTextContent('admin.ipAccessControl.failureStates.blocking')
    await user.click(confirm)
    expect(api.blockFailureState).toHaveBeenCalledOnce()

    await act(async () => pending.resolve({
      rule: makeRule({ id: 42 }),
      already_blocked: false,
      effectively_blocked: true,
      suppressed_by_allow_rule: false,
      as_of: '2026-08-17T00:01:00Z',
    }))
    await waitFor(() => expect(api.listFailureStates).toHaveBeenCalledOnce())
    await waitFor(() => expect(api.listRules).toHaveBeenCalledOnce())
    expect(toast).toHaveBeenCalledWith('success', 'admin.ipAccessControl.failureStates.manualBlockSuccess')
  })

  it('uses safe alternate actions and disables manual blocking for unenforced or stale data', async () => {
    const base = makeFailure()
    api.listFailureStates.mockResolvedValue(page([
      { ...base, normalized_ip: '203.0.113.1', active_block_rule: true, block_rule_ip_or_cidr: '203.0.113.0/24', effectively_blocked: true },
      { ...base, normalized_ip: '203.0.113.2', suppressed_by_allow_rule: true },
      { ...base, normalized_ip: '203.0.113.3', runtime_enforcement_enabled: false },
      { ...base, normalized_ip: '203.0.113.4', emergency_allowlisted: true },
      { ...base, normalized_ip: '203.0.113.5' },
    ]))
    const user = await mountPage()
    await user.click(screen.getByRole('tab', { name: 'workspace.loginFailures' }))

    expect(within(failureRow('203.0.113.1')).getByRole('button', { name: 'admin.ipAccessControl.failureStates.viewRule' })).toBeVisible()
    expect(within(failureRow('203.0.113.2')).getByRole('button', { name: 'admin.ipAccessControl.failureStates.handleAllow' })).toBeVisible()
    expect(within(failureRow('203.0.113.4')).getByRole('button', { name: 'admin.ipAccessControl.failureStates.emergencyAllowActive' })).toBeDisabled()
    const unenforced = within(failureRow('203.0.113.3')).getByRole('button', { name: 'admin.ipAccessControl.failureStates.manualBlock' })
    expect(unenforced).toBeDisabled()
    expect(unenforced).toHaveAttribute('title', 'admin.ipAccessControl.failureStates.manualBlockDisabledEnforcement')
    const eligible = within(failureRow('203.0.113.5')).getByRole('button', { name: 'admin.ipAccessControl.failureStates.manualBlock' })
    expect(eligible).toBeEnabled()

    api.listFailureStates.mockRejectedValueOnce(new Error('stale'))
    await user.click(within(panel('ip-panel-failures')).getByRole('button', { name: 'admin.ipAccessControl.failureStates.refresh' }))
    await screen.findByText('admin.ipAccessControl.failureStates.unavailable')
    expect(eligible).toBeDisabled()
    expect(eligible).toHaveAttribute('title', 'admin.ipAccessControl.failureStates.manualBlockDisabledStale')
  })

  it('allows manual blocking when only settings loading failed and failure data is fresh', async () => {
    api.getSettings.mockRejectedValueOnce(new Error('settings unavailable'))
    api.listFailureStates.mockResolvedValue(page([makeFailure()]))
    const user = await mountPage()
    await user.click(screen.getByRole('tab', { name: 'workspace.loginFailures' }))

    const manual = within(failureRow('203.0.113.8')).getByRole('button', { name: 'admin.ipAccessControl.failureStates.manualBlock' })
    expect(manual).toBeEnabled()
    await user.click(manual)
    const dialog = await screen.findByRole('dialog', { name: 'admin.ipAccessControl.failureStates.manualBlockTitle' })
    await user.click(within(dialog).getByRole('button', { name: 'admin.ipAccessControl.failureStates.manualBlock' }))
    await waitFor(() => expect(api.blockFailureState).toHaveBeenCalledWith({ ip: '203.0.113.8' }))
  })

  it('does not submit a stale manual-block target after its row disappears', async () => {
    api.listFailureStates.mockResolvedValue(page([makeFailure()]))
    const user = await mountPage()
    await user.click(screen.getByRole('tab', { name: 'workspace.loginFailures' }))
    const refresh = within(panel('ip-panel-failures')).getByRole('button', { name: 'admin.ipAccessControl.failureStates.refresh' })
    await user.click(within(failureRow('203.0.113.8')).getByRole('button', { name: 'admin.ipAccessControl.failureStates.manualBlock' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.ipAccessControl.failureStates.manualBlockTitle' })

    // Model the row expiring while confirmation is open; the submit path must revalidate it.
    api.listFailureStates.mockResolvedValueOnce(page<IPLoginFailureState>([]))
    fireEvent.click(refresh)
    await waitFor(() => expect(within(panel('ip-panel-failures')).getByText('admin.ipAccessControl.failureStates.empty')).toBeVisible())
    await user.click(within(dialog).getByRole('button', { name: 'admin.ipAccessControl.failureStates.manualBlock' }))

    expect(api.blockFailureState).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog', { name: 'admin.ipAccessControl.failureStates.manualBlockTitle' })).not.toBeInTheDocument()
    expect(toast).toHaveBeenCalledWith('error', 'admin.ipAccessControl.failureStates.manualBlockDisabledStale')
  })

  it('refreshes failure states only after an explicit action', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const user = await mountPage()
      await user.click(screen.getByRole('tab', { name: 'workspace.loginFailures' }))
      api.listFailureStates.mockClear()
      await act(async () => {
        vi.advanceTimersByTime(60_000)
        document.dispatchEvent(new Event('visibilitychange'))
      })
      expect(api.listFailureStates).not.toHaveBeenCalled()

      const refresh = within(panel('ip-panel-failures')).getByRole('button', { name: 'admin.ipAccessControl.failureStates.refresh' })
      fireEvent.click(refresh)
      await waitFor(() => expect(api.listFailureStates).toHaveBeenCalledOnce())
      expect(api.listFailureStates).toHaveBeenCalledWith({ page: 1, page_size: 20, query: undefined })
      await waitFor(() => expect(refresh).toBeEnabled())
    } finally {
      vi.useRealTimers()
    }
  })

  it('marks displayed failure data stale when refresh fails', async () => {
    api.listFailureStates.mockResolvedValue(page([makeFailure()]))
    const user = await mountPage()
    await user.click(screen.getByRole('tab', { name: 'workspace.loginFailures' }))
    expect(within(panel('ip-panel-failures')).getByText('admin.ipAccessControl.failureStates.lastUpdated')).toBeVisible()

    api.listFailureStates.mockRejectedValueOnce(new Error('unavailable'))
    await user.click(within(panel('ip-panel-failures')).getByRole('button', { name: 'admin.ipAccessControl.failureStates.refresh' }))

    await screen.findByText('admin.ipAccessControl.failureStates.unavailable')
    expect(within(failureRow('203.0.113.8')).getByText('203.0.113.8')).toBeVisible()
    expect(within(failureRow('203.0.113.8')).getByRole('button', { name: 'admin.ipAccessControl.failureStates.manualBlock' })).toBeDisabled()
  })

  it('keeps the newest failure-state response when refreshes overlap', async () => {
    const user = await mountPage()
    await user.click(screen.getByRole('tab', { name: 'workspace.loginFailures' }))
    const older = deferred<ReturnType<typeof page<IPLoginFailureState>>>()
    api.listFailureStates.mockReset()
    api.listFailureStates
      .mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce(page([makeFailure({ normalized_ip: '203.0.113.20' })]))

    await user.click(within(panel('ip-panel-failures')).getByRole('button', { name: 'admin.ipAccessControl.failureStates.refresh' }))
    const search = within(panel('ip-panel-failures')).getByPlaceholderText('admin.ipAccessControl.failureStates.searchPlaceholder')
    fireEvent.change(search, { target: { value: '203.0.113.20' } })
    fireEvent.keyUp(search, { key: 'Enter' })
    await screen.findByText('203.0.113.20')

    await act(async () => older.resolve(page([makeFailure({ normalized_ip: '203.0.113.19' })])))
    expect(within(panel('ip-panel-failures')).getByText('203.0.113.20')).toBeVisible()
    expect(within(panel('ip-panel-failures')).queryByText('203.0.113.19')).not.toBeInTheDocument()
    expect(within(panel('ip-panel-failures')).getByRole('button', { name: 'admin.ipAccessControl.failureStates.refresh' })).toBeEnabled()
  })

  it('keeps the newest rule response when searches overlap', async () => {
    const user = await mountPage()
    await user.click(screen.getByRole('tab', { name: 'workspace.rules' }))
    const older = deferred<ReturnType<typeof page<IPAccessRule>>>()
    api.listRules.mockReset()
    api.listRules
      .mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce(page([makeRule({ ip_or_cidr: '203.0.113.20' })]))
    const search = within(panel('ip-panel-rules')).getByPlaceholderText('admin.ipAccessControl.rules.searchPlaceholder')

    fireEvent.change(search, { target: { value: '203.0.113.19' } })
    fireEvent.keyUp(search, { key: 'Enter' })
    fireEvent.change(search, { target: { value: '203.0.113.20' } })
    fireEvent.keyUp(search, { key: 'Enter' })
    await within(panel('ip-panel-rules')).findByText('203.0.113.20')

    expect(api.listRules).toHaveBeenNthCalledWith(1, { page: 1, page_size: 20, query: '203.0.113.19', status: 'active' })
    expect(api.listRules).toHaveBeenNthCalledWith(2, { page: 1, page_size: 20, query: '203.0.113.20', status: 'active' })
    await act(async () => older.resolve(page([makeRule({ ip_or_cidr: '203.0.113.19' })])))
    await waitFor(() => expect(within(panel('ip-panel-rules')).getByRole('button', { name: 'common.search' })).toBeEnabled())

    expect(within(panel('ip-panel-rules')).getByText('203.0.113.20')).toBeVisible()
    expect(within(panel('ip-panel-rules')).queryByText('203.0.113.19')).not.toBeInTheDocument()
    expect(search).toHaveValue('203.0.113.20')
  })

  it('keeps manual-block duration editable when automatic blocking is off', async () => {
    api.getSettings.mockResolvedValue({ ...defaultSettings, login_failure_auto_block_enabled: false })
    await mountPage()

    expect(screen.getByLabelText('admin.ipAccessControl.protection.duration')).toBeVisible()
    expect(screen.queryByLabelText('admin.ipAccessControl.protection.threshold')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('admin.ipAccessControl.protection.window')).not.toBeInTheDocument()
  })

  it('renders safely when an older server returns null proxy collection fields', async () => {
    api.getTrustedProxyStatus.mockResolvedValue({
      ...defaultProxyStatus,
      configuration_state: 'empty',
      trusted_proxies: null,
      forwarded_headers: null,
    } as unknown as TrustedProxyStatus)
    await mountPage()

    const proxies = panel('ip-panel-proxies')
    const forwardedHeaders = within(proxies).getByText('admin.ipAccessControl.trustedProxy.forwardedHeaders').closest('.surface-subcard') as HTMLElement
    expect(within(proxies).getByText('admin.ipAccessControl.trustedProxy.noneConfigured')).toBeVisible()
    expect(within(forwardedHeaders).getByText('admin.ipAccessControl.trustedProxy.none')).toBeVisible()
    expect(within(proxies).queryByText('10.0.0.0/8')).not.toBeInTheDocument()
    expect(within(proxies).queryByText('X-Forwarded-For')).not.toBeInTheDocument()
  })

  it('returns to the last valid rule page when data shrinks', async () => {
    api.listRules
      .mockResolvedValueOnce(page<IPAccessRule>([], 21))
      .mockResolvedValueOnce(page<IPAccessRule>([], 1, 2))
      .mockResolvedValueOnce(page([makeRule()], 1))
    const user = await mountPage()
    await user.click(screen.getByRole('tab', { name: 'workspace.rules' }))
    api.listRules.mockClear()

    await user.click(within(desktopPagination('ip-rules-pagination')).getByRole('button', { name: 'pagination.nextPage' }))

    await waitFor(() => expect(api.listRules).toHaveBeenCalledTimes(2))
    expect(api.listRules).toHaveBeenNthCalledWith(1, { page: 2, page_size: 20, query: undefined, status: 'active' })
    expect(api.listRules).toHaveBeenNthCalledWith(2, { page: 1, page_size: 20, query: undefined, status: 'active' })
    expect(within(ruleRow('203.0.113.8')).getByText('admin.ipAccessControl.rules.manualBlock')).toBeVisible()
    expect(panel('ip-rules-pagination').querySelector('[aria-current="page"]')).toHaveTextContent('1')
  })

  it('resets a failure counter only after confirmation and refreshes both lists', async () => {
    api.listFailureStates.mockResolvedValue(page([makeFailure()]))
    const user = await mountPage()
    await user.click(screen.getByRole('tab', { name: 'workspace.loginFailures' }))
    api.listFailureStates.mockClear()
    api.listRules.mockClear()

    await user.click(within(failureRow('203.0.113.8')).getByRole('button', { name: 'admin.ipAccessControl.failureStates.resetCounter' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.ipAccessControl.failureStates.resetTitle' })
    expect(api.resetFailureState).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: 'admin.ipAccessControl.failureStates.resetCounter' }))

    await waitFor(() => expect(api.resetFailureState).toHaveBeenCalledWith('203.0.113.8'))
    await waitFor(() => expect(api.listFailureStates).toHaveBeenCalledOnce())
    await waitFor(() => expect(api.listRules).toHaveBeenCalledOnce())
    expect(toast).toHaveBeenCalledWith('success', 'admin.ipAccessControl.failureStates.resetSuccess')
  })

  it('shows the master-switch warning without hiding recovery controls', async () => {
    appState.featureEnabled = false
    await mountPage()

    expect(screen.getByText('admin.ipAccessControl.protection.masterSwitchOff')).toBeVisible()
    expect(screen.getByRole('button', { name: 'common.save' })).toBeEnabled()
    expect(within(panel('ip-panel-rules')).getByRole('button', { name: 'admin.ipAccessControl.rules.add', hidden: true })).toBeEnabled()
  })
})
