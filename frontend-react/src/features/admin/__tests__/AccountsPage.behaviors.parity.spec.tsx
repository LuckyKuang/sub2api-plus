import type { ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AccountsPage from '../AccountsPage'
import { setAdminSupportContext } from '@/utils/adminSupportContext'
import { proxyExpiryBadgeClass, proxyExpiryLabelKey } from '@/utils/proxyExpiry'

const accountsAPI = vi.hoisted(() => ({
  list: vi.fn(), listWithEtag: vi.fn(), getUsage: vi.fn(), getBatchUsage: vi.fn(), getBatchTodayStats: vi.fn(), getById: vi.fn(),
  create: vi.fn(), update: vi.fn(), delete: vi.fn(), duplicate: vi.fn(), testAccount: vi.fn(),
  refreshCredentials: vi.fn(), clearError: vi.fn(), toggleStatus: vi.fn(), setSchedulable: vi.fn(),
  batchDelete: vi.fn(), batchClearError: vi.fn(), batchRefresh: vi.fn(), bulkUpdate: vi.fn(),
  checkMixedChannelRisk: vi.fn(), importData: vi.fn(), getExportRequirements: vi.fn(), exportData: vi.fn(),
  getAvailableModels: vi.fn(), setPrivacy: vi.fn(), createSparkShadow: vi.fn(), resetAccountQuota: vi.fn(),
  recoverState: vi.fn(), getTempUnschedulableStatus: vi.fn(),
}))
const groupsAPI = vi.hoisted(() => ({ getAllIncludingInactive: vi.fn() }))
const proxiesAPI = vi.hoisted(() => ({ getAll: vi.fn() }))
const tlsAPI = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('@/api/admin/accounts', () => ({ default: accountsAPI, update: accountsAPI.update }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/proxies', () => ({ default: proxiesAPI }))
vi.mock('@/api/admin/tlsFingerprintProfile', () => ({ default: tlsAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en', t: (key: string) => key }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 }, isSimpleMode: false }) } }))
const appState = vi.hoisted(() => ({ showSuccess: vi.fn(), showError: vi.fn(), showToast: vi.fn(), showInfo: vi.fn(), showWarning: vi.fn() }))
vi.mock('@/stores/app', () => ({
  useAppStore: Object.assign(
    (selector?: (state: typeof appState) => unknown) => selector ? selector(appState) : appState,
    { getState: () => appState, subscribe: () => () => undefined },
  ),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

vi.mock('@/components/account/CreateAccountModal', () => ({ default: (props: { show: boolean; onClose: () => void }) => props.show ? <div data-testid="create-account-modal"><button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/account/EditAccountModal', () => ({ default: (props: { show: boolean; account: { name: string } | null; onClose: () => void }) => props.show ? <div data-testid="edit-account-modal">{props.account?.name}<button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/account/AccountTestModal', () => ({ default: (props: { show: boolean; account: { name: string } | null; onClose: () => void }) => props.show ? <div data-testid="account-test-modal">{props.account?.name}<button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/account/AccountStatsModal', () => ({ default: (props: { show: boolean; account: { name: string } | null; onClose: () => void }) => props.show ? <div data-testid="account-stats-modal">{props.account?.name}<button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/account/UsageAlertPanel', () => ({ default: (props: { show: boolean; accountId: number | null; onClose: () => void }) => props.show ? <div data-testid="usage-alert-modal">{props.accountId}<button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/account/ReAuthAccountModal', () => ({ default: (props: { show: boolean; account: { name: string } | null; onClose: () => void }) => props.show ? <div data-testid="reauth-modal">{props.account?.name}<button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/account/SyncFromCrsModal', () => ({ default: (props: { show: boolean; onClose: () => void }) => props.show ? <div data-testid="sync-crs-modal"><button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/account/ImportDataModal', () => ({ default: (props: { show: boolean; onClose: () => void }) => props.show ? <div data-testid="import-data-modal"><button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/ErrorPassthroughRulesModal', () => ({ default: (props: { show: boolean; onClose: () => void }) => props.show ? <div data-testid="error-rules-modal"><button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/admin/TLSFingerprintProfilesModal', () => ({ default: (props: { show: boolean; onClose: () => void }) => props.show ? <div data-testid="tls-modal"><button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/account/BulkEditAccountModal', () => ({
  default: (props: { show: boolean; target?: { mode: string; previewCount?: number; selectedPlatforms?: string[]; selectedTypes?: string[] } | null; accountIds: number[]; selectedPlatforms?: string[]; selectedTypes?: string[]; onClose: () => void }) =>
    props.show ? <div data-testid="bulk-edit-modal"
      data-target={JSON.stringify(props.target ?? null)}
      data-ids={JSON.stringify(props.accountIds)}
      data-platforms={JSON.stringify(props.selectedPlatforms ?? [])}
      data-types={JSON.stringify(props.selectedTypes ?? [])}>
      <button onClick={props.onClose}>close</button>
    </div> : null,
}))
vi.mock('@/components/account/TempUnschedStatusModal', () => ({ default: (props: { show: boolean; onClose: () => void }) => props.show ? <div data-testid="temp-unsched-modal"><button onClick={props.onClose}>close</button></div> : null }))
vi.mock('../CodexImportDialog', () => ({ default: (props: { open: boolean; onClose: () => void }) => props.open ? <div data-testid="codex-import-modal"><button onClick={props.onClose}>close</button></div> : null }))
vi.mock('../ScheduledTestsPanel', () => ({ default: (props: { show: boolean; accountId: number | null; onClose: () => void }) => props.show ? <div data-testid="schedule-modal">{props.accountId}<button onClick={props.onClose}>close</button></div> : null }))

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{children}</QueryClientProvider>
}
const row = { id: 1, name: 'Primary', platform: 'openai', type: 'apikey', status: 'active', schedulable: true, priority: 0, rate_multiplier: 1.5, group_ids: [], notes: 'Keep me', created_at: '2026-01-01', updated_at: '2026-01-01', concurrency: 1 }

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  setAdminSupportContext(null)
  accountsAPI.list.mockResolvedValue({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 })
  accountsAPI.listWithEtag.mockResolvedValue({ notModified: true, etag: null, data: null })
  accountsAPI.getUsage.mockResolvedValue({})
  accountsAPI.getBatchUsage.mockResolvedValue({ usage: {}, errors: {} })
  accountsAPI.getBatchTodayStats.mockResolvedValue({ stats: {} })
  accountsAPI.getById.mockResolvedValue(row)
  accountsAPI.duplicate.mockResolvedValue({ ...row, id: 2 })
  accountsAPI.delete.mockResolvedValue(undefined)
  accountsAPI.refreshCredentials.mockResolvedValue(undefined)
  accountsAPI.recoverState.mockResolvedValue(row)
  accountsAPI.resetAccountQuota.mockResolvedValue(row)
  accountsAPI.createSparkShadow.mockResolvedValue(row)
  accountsAPI.setPrivacy.mockResolvedValue({ ...row, platform: 'openai', extra: { privacy_mode: 'training_off' } })
  accountsAPI.getAvailableModels.mockResolvedValue([{ id: 'model-a', display_name: 'Model A' }, { id: 'model-b', display_name: '' }])
  accountsAPI.batchClearError.mockResolvedValue({ total: 1, success: 1, failed: 0 })
  accountsAPI.batchRefresh.mockResolvedValue({ total: 1, success: 1, failed: 0 })
  accountsAPI.batchDelete.mockResolvedValue({ total: 1, success: 1, failed: 0 })
  accountsAPI.checkMixedChannelRisk.mockResolvedValue({ has_risk: false })
  accountsAPI.importData.mockResolvedValue({ imported: 1 })
  accountsAPI.getExportRequirements.mockResolvedValue({ step_up_required: true })
  accountsAPI.exportData.mockResolvedValue({ exported: 1 })
  accountsAPI.setSchedulable.mockResolvedValue({ schedulable: false })
  groupsAPI.getAllIncludingInactive.mockResolvedValue([])
  proxiesAPI.getAll.mockResolvedValue([])
  tlsAPI.list.mockResolvedValue([])
})

describe('admin AccountsView behavior coverage', () => {
  it('handles visible selection, swipe context getters, bulk-edit metadata, filter matching, and tools dropdown styles', async () => {
    const user = userEvent.setup()
    const rows = [
      { ...row, id: 1, name: 'One', platform: 'openai', type: 'oauth' },
      { ...row, id: 2, name: 'Two', platform: 'anthropic', type: 'apikey' },
      { ...row, id: 3, name: 'Three', platform: 'openai', type: 'oauth' },
    ]
    accountsAPI.list.mockResolvedValue({ items: rows, total: 3, page: 1, page_size: 20, pages: 1 })
    groupsAPI.getAllIncludingInactive.mockResolvedValue([{ id: 7, name: 'codex', status: 'active', platform: 'openai' }])
    render(<AccountsPage />, { wrapper })
    await screen.findByText('One')

    const headerCheckbox = document.querySelector<HTMLInputElement>('thead input[type="checkbox"]')!
    fireEvent.click(headerCheckbox)
    await waitFor(() => expect(screen.getByText('admin.accounts.bulkActions.selected')).toBeInTheDocument())
    expect(document.querySelectorAll('tbody input[type="checkbox"]:checked')).toHaveLength(3)
    fireEvent.click(headerCheckbox)
    await waitFor(() => expect(document.querySelectorAll('tbody input[type="checkbox"]:checked')).toHaveLength(0))
    expect(screen.queryByText('admin.accounts.bulkActions.selected')).toBeNull()
    const rowBoxes = document.querySelectorAll<HTMLInputElement>('tbody input[type="checkbox"]')
    fireEvent.click(rowBoxes[0]!)
    fireEvent.click(rowBoxes[1]!)
    await waitFor(() => expect(document.querySelectorAll('tbody input[type="checkbox"]:checked')).toHaveLength(2))
    await user.click(screen.getByRole('button', { name: 'admin.accounts.bulkActions.edit' }))
    const selectedModal = await screen.findByTestId('bulk-edit-modal')
    const selectedTarget = JSON.parse(selectedModal.dataset.target!)
    expect(selectedTarget).toMatchObject({ mode: 'selected' })
    expect(JSON.parse(selectedModal.dataset.ids!)).toEqual([1, 2])
    expect(JSON.parse(selectedModal.dataset.platforms!)).toEqual(['openai', 'anthropic'])
    expect(JSON.parse(selectedModal.dataset.types!)).toEqual(['oauth', 'apikey'])
    fireEvent.click(within(selectedModal).getByRole('button', { name: 'close' }))
    await waitFor(() => expect(screen.queryByTestId('bulk-edit-modal')).toBeNull())

    accountsAPI.list.mockClear()
    accountsAPI.list.mockResolvedValue({ items: rows, total: 3, page: 1, page_size: 100, pages: 1 })
    await user.click(screen.getByRole('button', { name: 'admin.accounts.bulkEdit.submit' }))
    const filteredModal = await screen.findByTestId('bulk-edit-modal')
    expect(JSON.parse(filteredModal.dataset.target!)).toMatchObject({ mode: 'filtered', previewCount: 3 })
    expect(JSON.parse(filteredModal.dataset.platforms!)).toEqual(['openai', 'anthropic'])
    expect(JSON.parse(filteredModal.dataset.types!)).toEqual(['oauth', 'apikey'])
    fireEvent.click(within(filteredModal).getByRole('button', { name: 'close' }))

    const combos = () => Array.from(document.querySelectorAll<HTMLElement>('.filter-bar [role="combobox"]'))
    await user.click(combos()[0]!)
    await user.click(await screen.findByRole('option', { name: 'OpenAI' }))
    await waitFor(() => expect(accountsAPI.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ platform: 'openai' }), expect.anything()))
    await user.click(combos()[1]!)
    await user.click(await screen.findByRole('option', { name: 'admin.accounts.oauthType' }))
    await waitFor(() => expect(accountsAPI.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ type: 'oauth' }), expect.anything()))
    await user.click(combos()[3]!)
    await user.click(await screen.findByRole('option', { name: 'admin.accounts.privacyUnset' }))
    await waitFor(() => expect(accountsAPI.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ privacy_mode: '__unset__' }), expect.anything()))
    await user.click(combos()[4]!)
    await user.click(await screen.findByRole('option', { name: 'admin.accounts.ungroupedGroup' }))
    await waitFor(() => expect(accountsAPI.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ group: 'ungrouped' }), expect.anything()))

    const toolsButton = screen.getByTitle('admin.accounts.moreActions')
    fireEvent.click(toolsButton)
    const menu = document.querySelector<HTMLElement>('.account-tools-menu-item')!.closest('.absolute') as HTMLElement
    expect(menu.className).toContain('w-[320px]')
    expect(menu.className).toContain('surface-panel')
    expect(within(menu).getByText('admin.accounts.toolActions')).toBeInTheDocument()
    const menuButtons = Array.from(menu.querySelectorAll<HTMLButtonElement>('.account-tools-menu-item'))
    fireEvent.click(menuButtons[0]!)
    expect(await screen.findByTestId('sync-crs-modal')).toBeInTheDocument()
    fireEvent.click(within(screen.getByTestId('sync-crs-modal')).getByRole('button', { name: 'close' }))
    fireEvent.click(toolsButton)
    const reopened = document.querySelector<HTMLElement>('.account-tools-menu-item')!.closest('.absolute') as HTMLElement
    fireEvent.click(reopened.querySelectorAll<HTMLButtonElement>('.account-tools-menu-item')[1]!)
    expect(await screen.findByTestId('import-data-modal')).toBeInTheDocument()
  })

  it('tracks modern and legacy desktop viewport media-query listeners', async () => {
    const modernListeners = new Map<string, Array<(event: MediaQueryListEvent) => void>>()
    const modernAdd = vi.fn((query: string, listener: (event: MediaQueryListEvent) => void) => {
      modernListeners.set(query, [...(modernListeners.get(query) ?? []), listener])
    })
    const modernRemove = vi.fn()
    const modernMatchMedia = vi.fn((query: string) => ({
      matches: false, media: query, addEventListener: (type: string, listener: (event: MediaQueryListEvent) => void) => { if (type === 'change') modernAdd(query, listener) }, removeEventListener: modernRemove,
    }))
    vi.stubGlobal('matchMedia', modernMatchMedia)
    try {
      const modern = render(<AccountsPage />, { wrapper })
      await screen.findByText('Primary')
      expect(modernAdd.mock.calls.some(([query]) => query.includes('width <') || query.includes('min-width'))).toBe(true)
      const mobileQuery = Array.from(modernListeners.keys()).find(query => query.includes('width <'))!
      act(() => { modernListeners.get(mobileQuery)!.forEach(listener => listener({ matches: true } as MediaQueryListEvent)) })
      expect(modern.container.querySelector('.record-cards')).not.toBeNull()
      act(() => { modernListeners.get(mobileQuery)!.forEach(listener => listener({ matches: false } as MediaQueryListEvent)) })
      expect(modern.container.querySelector('table')).not.toBeNull()
      modern.unmount()
      expect(modernRemove).toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }

    const legacyListeners = new Map<string, Array<(event: MediaQueryListEvent) => void>>()
    const addListener = vi.fn((query: string, listener: (event: MediaQueryListEvent) => void) => {
      legacyListeners.set(query, [...(legacyListeners.get(query) ?? []), listener])
    })
    const removeListener = vi.fn()
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: false, media: query, addListener: (listener: (event: MediaQueryListEvent) => void) => addListener(query, listener), removeListener,
      addEventListener: undefined, removeEventListener: undefined,
    })))
    try {
      const legacy = render(<AccountsPage />, { wrapper })
      await screen.findByText('Primary')
      expect(addListener).toHaveBeenCalled()
      const query = Array.from(legacyListeners.keys()).find(item => item.includes('width <'))!
      act(() => { legacyListeners.get(query)!.forEach(listener => listener({ matches: true } as MediaQueryListEvent)) })
      expect(legacy.container.querySelector('.record-cards')).not.toBeNull()
      legacy.unmount()
      expect(removeListener).toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('renders every account template slot and invokes its inline handlers', async () => {
    const user = userEvent.setup()
    const richRow = {
      ...row, id: 42, name: 'Rich account', notes: 'note value', platform: 'openai', type: 'api_key', status: 'active', schedulable: true,
      extra: { base_url: 'https://chatgpt.com', privacy_mode: 'training_off' },
      credentials: { subscription_expires_at: '2030-01-01T00:00:00Z' },
      proxy: { id: 3, name: 'proxy-a', country_code: 'US', expires_at: '2030-01-01T00:00:00Z' },
      proxy_fallback_origin_id: 8, proxy_fallback_origin_name: 'origin-a', rate_multiplier: 2,
      last_used_at: 1700000000, created_at: '2026-01-01T00:00:00Z', expires_at: '2020-01-01T00:00:00Z',
      auto_pause_on_expired: true, scheduler_score: { group_name: 'g', group_score: 90, base_score: 80, sticky_score: 70 },
      groups: [{ id: 7, name: 'codex', platform: 'openai' }], group_ids: [7],
    }
    accountsAPI.list.mockResolvedValue({ items: [richRow], total: 1, page: 1, page_size: 20, pages: 1 })
    accountsAPI.getById.mockResolvedValue(richRow)
    groupsAPI.getAllIncludingInactive.mockResolvedValue([{ id: 7, name: 'codex', status: 'active', platform: 'openai' }])
    proxiesAPI.getAll.mockResolvedValue([{ id: 3, name: 'proxy-a', country_code: 'US', expires_at: '2030-01-01T00:00:00Z' }])
    accountsAPI.getAvailableModels.mockResolvedValue([{ id: 'model-a', display_name: 'Model A' }])
    localStorage.setItem('account-hidden-columns', '[]')
    localStorage.setItem('account-hidden-columns-version', 'scheduler-score-hidden-by-default')
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Rich account')
    expect(screen.getByText('#42')).toBeInTheDocument()
    expect(screen.getByText('proxy-a')).toBeInTheDocument()
    expect(screen.getByText('note value')).toBeInTheDocument()
    expect(screen.getByText('codex')).toBeInTheDocument()

    const createButton = screen.getByRole('button', { name: 'admin.accounts.createAccount' })
    await user.click(createButton)
    expect(await screen.findByTestId('create-account-modal')).toBeInTheDocument()
    await user.click(within(screen.getByTestId('create-account-modal')).getByRole('button', { name: 'close' }))

    const autoButton = screen.getByTitle('admin.accounts.autoRefresh')
    await user.click(autoButton)
    await user.click(screen.getByText('admin.accounts.enableAutoRefresh'))
    await waitFor(() => expect(JSON.parse(localStorage.getItem('account-auto-refresh') || '{}')).toMatchObject({ enabled: true }))
    await user.click(screen.getByText('admin.accounts.refreshInterval5s'))
    await waitFor(() => expect(JSON.parse(localStorage.getItem('account-auto-refresh') || '{}')).toMatchObject({ enabled: true, interval_seconds: 5 }))
    await user.click(document.body)

    const toolsButton = screen.getByTitle('admin.accounts.moreActions')
    await user.click(toolsButton)
    const menu = document.querySelector<HTMLElement>('.account-tools-menu-item')!.closest('.absolute') as HTMLElement
    await user.click(within(menu).getByText('admin.accounts.columns.priority'))
    await waitFor(() => expect(JSON.parse(localStorage.getItem('account-hidden-columns') || '[]')).toContain('priority'))
    await user.click(within(menu).getByText('admin.errorPassthrough.title'))
    expect(await screen.findByTestId('error-rules-modal')).toBeInTheDocument()
    await user.click(within(screen.getByTestId('error-rules-modal')).getByRole('button', { name: 'close' }))

    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    expect(await screen.findByTestId('edit-account-modal')).toHaveTextContent('Rich account')
    await user.click(within(screen.getByTestId('edit-account-modal')).getByRole('button', { name: 'close' }))

    const schedulableSwitch = document.querySelector<HTMLElement>('tbody [role="switch"]')!
    await user.click(schedulableSwitch)
    await waitFor(() => expect(accountsAPI.setSchedulable).toHaveBeenCalledWith(42, false))

    await user.click(screen.getByRole('button', { name: 'common.delete' }))
    const deleteDialog = await screen.findByRole('dialog', { name: 'admin.accounts.deleteAccount' })
    await user.click(within(deleteDialog).getByRole('button', { name: 'common.cancel' }))
    expect(accountsAPI.delete).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'common.more' }))
    const actionMenu = await waitFor(() => document.querySelector<HTMLElement>('.action-menu-content')!)
    expect(actionMenu).toBeInTheDocument()
  })

  it('covers auto-refresh labels, column toggles, antigravity tiers, expiry badges, and proxy badges', async () => {
    const user = userEvent.setup()
    const now = Date.now()
    const futureExpires = 1900000000
    const soonProxyAt = new Date(now + 2 * 86400000).toISOString()
    localStorage.setItem('account-hidden-columns', JSON.stringify(['today_stats', 'usage', 'scheduler_score']))
    localStorage.setItem('account-hidden-columns-version', 'scheduler-score-hidden-by-default')
    const rows = [
      { ...row, id: 101, name: 'Tier Free', platform: 'antigravity', type: 'oauth', extra: { load_code_assist: { paidTier: { id: 'free-tier' } } }, expires_at: null, auto_pause_on_expired: false },
      { ...row, id: 102, name: 'Tier Pro', platform: 'antigravity', type: 'oauth', extra: { load_code_assist: { paidTier: { id: 'g1-pro-tier' } } }, expires_at: 0, auto_pause_on_expired: false },
      { ...row, id: 103, name: 'Tier Ultra', platform: 'antigravity', type: 'oauth', extra: { load_code_assist: { paidTier: { id: 'g1-ultra-tier' } } }, expires_at: Math.floor(now / 1000) + 3600, auto_pause_on_expired: false },
      { ...row, id: 104, name: 'Tier None', platform: 'antigravity', type: 'oauth', extra: {}, expires_at: Math.floor(now / 1000) - 10, auto_pause_on_expired: false },
      { ...row, id: 105, name: 'Expires Future', platform: 'openai', type: 'oauth', extra: {}, expires_at: futureExpires, auto_pause_on_expired: true },
      { ...row, id: 106, name: 'Proxy Row', platform: 'openai', type: 'apikey', extra: {}, expires_at: null, auto_pause_on_expired: false, proxy_id: 9, proxy: { id: 9, name: 'proxy-soon', country_code: 'US', expires_at: soonProxyAt, status: 'active' } },
    ]
    accountsAPI.list.mockResolvedValue({ items: rows, total: rows.length, page: 1, page_size: 20, pages: 1 })
    render(<AccountsPage />, { wrapper })
    await screen.findByText('Tier Free')
    expect(accountsAPI.getBatchTodayStats).not.toHaveBeenCalled()
    const record = (name: string) => screen.getByText(name).closest('tr') as HTMLElement

    expect(within(record('Tier Free')).getByText('admin.accounts.tier.free').className).toContain('surface-inset')
    expect(within(record('Tier Pro')).getByText('admin.accounts.tier.pro').className).toContain('blue')
    expect(within(record('Tier Ultra')).getByText('admin.accounts.tier.ultra').className).toContain('purple')
    expect(within(record('Tier None')).queryByText(/admin\.accounts\.tier\./)).toBeNull()

    const expiresCell = (name: string) => record(name).querySelector<HTMLElement>('td[data-field="expires_at"]')!
    expect(expiresCell('Tier Free').textContent?.trim()).toBe('-')
    expect(expiresCell('Tier Pro').textContent?.trim()).toBe('-')
    expect(expiresCell('Expires Future').textContent).toContain('2030')
    expect(within(expiresCell('Expires Future')).queryByText('admin.accounts.expired')).toBeNull()
    expect(within(expiresCell('Expires Future')).getByText('admin.accounts.autoPauseOnExpired')).toBeInTheDocument()
    expect(within(expiresCell('Tier None')).getByText('admin.accounts.expired')).toBeInTheDocument()
    expect(within(expiresCell('Tier Ultra')).queryByText('admin.accounts.expired')).toBeNull()

    const proxyCell = record('Proxy Row').querySelector<HTMLElement>('td[data-field="proxy"]')!
    expect(proxyCell.textContent).toContain('proxy-soon')
    expect(proxyCell.textContent).toContain('(US)')
    expect(within(proxyCell).getByText('admin.proxies.expiringInDays').className).toContain('badge badge-danger')
    expect(proxyExpiryBadgeClass(soonProxyAt, 'active')).toBe('badge badge-danger')
    expect(proxyExpiryLabelKey(soonProxyAt, 'active')).toEqual({ key: 'admin.proxies.expiringInDays', params: { days: 2 } })

    await user.click(screen.getByTitle('admin.accounts.moreActions'))
    const menu = await waitFor(() => document.querySelector<HTMLElement>('.account-tools-menu-item')!.closest('.absolute') as HTMLElement)
    const menuTexts = Array.from(menu.querySelectorAll('button')).map(button => button.textContent?.trim() ?? '')
    expect(menuTexts).toEqual(expect.arrayContaining([
      'admin.accounts.columns.id', 'admin.accounts.columns.todayStats', 'admin.accounts.columns.schedulerScore',
    ]))
    expect(menuTexts).not.toContain('admin.accounts.columns.name')
    expect(menuTexts).not.toContain('admin.accounts.columns.actions')
    expect(menuTexts).not.toContain('admin.accounts.columns.select')

    await user.click(within(menu).getByText('admin.accounts.columns.todayStats'))
    await waitFor(() => expect(accountsAPI.getBatchTodayStats).toHaveBeenCalledWith(rows.map(item => item.id)))
    expect(JSON.parse(localStorage.getItem('account-hidden-columns') || '[]')).not.toContain('today_stats')
    await user.click(within(menu).getByText('admin.accounts.columns.schedulerScore'))
    await waitFor(() => expect(accountsAPI.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ include_scheduler_score: '1' }), expect.anything()))
    expect(JSON.parse(localStorage.getItem('account-hidden-columns') || '[]')).not.toContain('scheduler_score')
    expect(JSON.parse(localStorage.getItem('account-hidden-columns') || '[]')).toContain('usage')

    await user.click(screen.getByTitle('admin.accounts.autoRefresh'))
    for (const key of ['admin.accounts.refreshInterval5s', 'admin.accounts.refreshInterval10s', 'admin.accounts.refreshInterval15s', 'admin.accounts.refreshInterval30s']) {
      expect(screen.getByText(key)).toBeInTheDocument()
    }
    for (const [key, seconds] of [['5s', 5], ['10s', 10], ['15s', 15], ['30s', 30]] as const) {
      await user.click(screen.getByText(`admin.accounts.refreshInterval${key}`))
      expect(JSON.parse(localStorage.getItem('account-auto-refresh') || '{}')).toEqual({ enabled: false, interval_seconds: seconds })
    }
    await user.click(screen.getByText('admin.accounts.enableAutoRefresh'))
    expect(JSON.parse(localStorage.getItem('account-auto-refresh') || '{}')).toEqual({ enabled: true, interval_seconds: 30 })
  })
})
