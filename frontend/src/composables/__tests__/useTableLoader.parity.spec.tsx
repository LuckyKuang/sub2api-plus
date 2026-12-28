import type { ReactNode } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Pagination } from '@/components/common/Pagination'
import AccountsPage from '@/features/admin/AccountsPage'
import { setAdminSupportContext } from '@/utils/adminSupportContext'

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
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 }, isSimpleMode: false }) } }))
const appState = vi.hoisted(() => ({ showSuccess: vi.fn(), showError: vi.fn(), showToast: vi.fn(), showInfo: vi.fn(), showWarning: vi.fn() }))
vi.mock('@/stores/app', () => ({
  useAppStore: Object.assign(
    (selector?: (state: typeof appState) => unknown) => selector ? selector(appState) : appState,
    { getState: () => appState, subscribe: () => () => undefined },
  ),
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }),
}))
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
vi.mock('@/components/account/BulkEditAccountModal', () => ({ default: (props: { show: boolean; target?: { mode: string; previewCount?: number } | null; accountIds: number[]; onClose: () => void }) => props.show ? <div data-testid="bulk-edit-modal">{props.target?.mode}:{props.target?.previewCount ?? props.accountIds.length}<button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/components/account/TempUnschedStatusModal', () => ({ default: (props: { show: boolean; onClose: () => void }) => props.show ? <div data-testid="temp-unsched-modal"><button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/features/admin/CodexImportDialog', () => ({ default: (props: { open: boolean; onClose: () => void }) => props.open ? <div data-testid="codex-import-modal"><button onClick={props.onClose}>close</button></div> : null }))
vi.mock('@/features/admin/ScheduledTestsPanel', () => ({ default: (props: { show: boolean; accountId: number | null; onClose: () => void }) => props.show ? <div data-testid="schedule-modal">{props.accountId}<button onClick={props.onClose}>close</button></div> : null }))

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{children}</QueryClientProvider>
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  setAdminSupportContext(null)
  accountsAPI.list.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20, pages: 0 })
  accountsAPI.listWithEtag.mockResolvedValue({ notModified: true, etag: null, data: null })
  groupsAPI.getAllIncludingInactive.mockResolvedValue([])
  proxiesAPI.getAll.mockResolvedValue([])
  tlsAPI.list.mockResolvedValue([])
})

describe('useTableLoader', () => {
  describe('分页', () => {
    it('handlePageChange 限制页码范围', () => {
      const change = vi.fn()
      const view = render(<Pagination total={100} pageSize={20} page={2} onPageChange={change} showPageSizeSelector={false} showJump />)
      const input = screen.getByRole('spinbutton', { name: 'Jump to' })
      fireEvent.change(input, { target: { value: '999' } })
      fireEvent.click(screen.getByRole('button', { name: 'Go' }))
      expect(change).toHaveBeenLastCalledWith(5)
      fireEvent.change(input, { target: { value: '0' } })
      fireEvent.click(screen.getByRole('button', { name: 'Go' }))
      expect(change).toHaveBeenLastCalledWith(1)

      view.rerender(<Pagination total={100} pageSize={20} page={999} onPageChange={change} showPageSizeSelector={false} />)
      const desktop = within(document.querySelector<HTMLElement>('.pagination-desktop')!)
      expect(desktop.getByRole('button', { name: 'Go to page 5' })).toHaveAttribute('aria-current', 'page')
      expect(desktop.getByRole('button', { name: 'Next page' })).toBeDisabled()

      view.rerender(<Pagination total={100} pageSize={20} page={0} onPageChange={change} showPageSizeSelector={false} />)
      expect(desktop.getByRole('button', { name: 'Go to page 1' })).toHaveAttribute('aria-current', 'page')
      expect(desktop.getByRole('button', { name: 'Previous page' })).toBeDisabled()
    })
  })

  describe('错误处理', () => {
    it('非取消错误会被抛出', async () => {
      accountsAPI.list.mockRejectedValueOnce(new Error('Server error'))
      render(<AccountsPage />, { wrapper })
      expect(await screen.findByRole('alert')).toHaveTextContent('Server error')
      expect(accountsAPI.list).toHaveBeenCalledWith(1, expect.any(Number), expect.any(Object), expect.anything())
    })
  })
})
