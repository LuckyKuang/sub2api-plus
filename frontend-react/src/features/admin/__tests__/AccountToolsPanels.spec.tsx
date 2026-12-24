import type { ReactNode } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ErrorPassthroughRulesPanel from '../ErrorPassthroughRulesPanel'
import ScheduledTestsPanel from '../ScheduledTestsPanel'

const errorAPI = vi.hoisted(() => ({ list: vi.fn(), getById: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), toggleEnabled: vi.fn() }))
const scheduledAPI = vi.hoisted(() => ({ listByAccount: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), listResults: vi.fn() }))
vi.mock('@/api/admin/errorPassthrough', () => ({ default: errorAPI }))
vi.mock('@/api/admin/scheduledTests', () => ({ default: scheduledAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
const authState = vi.hoisted(() => ({
  user: { id: 99, role: 'admin' },
  token: 'test-token',
  isAuthenticated: true,
  isAdmin: true,
  isSimpleMode: false,
  runMode: 'standard'
}))
const appState = vi.hoisted(() => ({
  showSuccess: vi.fn(),
  showError: vi.fn(),
  showInfo: vi.fn(),
  showWarning: vi.fn(),
  showToast: vi.fn()
}))
vi.mock('@/stores/auth', () => ({
  useAuthStore: Object.assign(
    (selector?: (state: typeof authState) => unknown) => selector ? selector(authState) : authState,
    { getState: () => authState, subscribe: () => () => undefined }
  )
}))
vi.mock('@/stores/app', () => ({
  useAppStore: Object.assign(
    (selector?: (state: typeof appState) => unknown) => selector ? selector(appState) : appState,
    { getState: () => appState, subscribe: () => () => undefined }
  )
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{children}</QueryClientProvider>
}
const plan = (id: number, account_id: number) => ({ id, account_id, model_id: 'gpt-5', cron_expression: '*/30 * * * *', enabled: true, max_results: 100, auto_recover: false, last_run_at: null, next_run_at: null, created_at: '2026-01-01', updated_at: '2026-01-01' })

beforeEach(() => {
  vi.clearAllMocks()
  errorAPI.list.mockResolvedValue([])
  errorAPI.create.mockResolvedValue({ id: 1 })
  scheduledAPI.listByAccount.mockImplementation(async (accountId: number) => [plan(accountId, accountId)])
  scheduledAPI.listResults.mockResolvedValue([])
})

describe('account tool parity panels', () => {
  it('validates error conditions and custom response codes before creating a rule', async () => {
    const user = userEvent.setup()
    render(<ErrorPassthroughRulesPanel open onClose={() => undefined} />, { wrapper })
    await user.click(screen.getByRole('button', { name: 'Create rule' }))
    await user.type(screen.getByLabelText(/Name/), 'Rate limit')
    await user.click(screen.getByRole('button', { name: 'Save rule' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/at least one error code or keyword/i)
    await user.type(screen.getByLabelText('Keywords'), 'rate limit')
    await user.click(screen.getByRole('switch', { name: 'Passthrough status code' }))
    await user.type(screen.getByLabelText('Custom response code'), '700')
    await user.click(screen.getByRole('button', { name: 'Save rule' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/between 100 and 599/i)
    expect(errorAPI.create).not.toHaveBeenCalled()
    await user.clear(screen.getByLabelText('Custom response code'))
    await user.type(screen.getByLabelText('Custom response code'), '429')
    await user.click(screen.getByRole('button', { name: 'Save rule' }))
    await waitFor(() => expect(errorAPI.create).toHaveBeenCalled())
    expect(errorAPI.create.mock.calls[0][0]).toMatchObject({ name: 'Rate limit', keywords: ['rate limit'], passthrough_code: false, response_code: 429, passthrough_body: true, custom_message: null })
  })

  it('drops late scheduled-test plans after the selected account changes', async () => {
    let resolveFirst!: (value: ReturnType<typeof plan>[]) => void
    scheduledAPI.listByAccount
      .mockReturnValueOnce(new Promise(resolve => { resolveFirst = resolve }))
      .mockResolvedValueOnce([{ ...plan(2, 2), model_id: 'current-model' }])
    const view = render(<ScheduledTestsPanel show={false} onClose={() => undefined} accountId={1} modelOptions={[{ value: 'gpt-5', label: 'gpt-5' }]} />, { wrapper })
    view.rerender(<ScheduledTestsPanel show onClose={() => undefined} accountId={1} modelOptions={[{ value: 'gpt-5', label: 'gpt-5' }]} />)
    await waitFor(() => expect(scheduledAPI.listByAccount).toHaveBeenCalledWith(1))
    view.rerender(<ScheduledTestsPanel show onClose={() => undefined} accountId={2} modelOptions={[{ value: 'gpt-5', label: 'gpt-5' }]} />)
    expect(await screen.findByText('current-model')).toBeVisible()
    await act(async () => {
      resolveFirst([{ ...plan(1, 1), model_id: 'stale-model' }])
      await Promise.resolve()
    })
    expect(screen.queryByText('stale-model')).not.toBeInTheDocument()
    expect(screen.getByText('current-model')).toBeVisible()
  })

  it('drops late scheduled-test results after the selected account changes', async () => {
    let resolveResults!: (value: Array<{ id: number; response_text: string }>) => void
    scheduledAPI.listResults.mockReturnValue(new Promise(resolve => { resolveResults = resolve }))
    const user = userEvent.setup()
    const view = render(<ScheduledTestsPanel show={false} onClose={() => undefined} accountId={1} modelOptions={[{ value: 'gpt-5', label: 'gpt-5' }]} />, { wrapper })
    view.rerender(<ScheduledTestsPanel show onClose={() => undefined} accountId={1} modelOptions={[{ value: 'gpt-5', label: 'gpt-5' }]} />)
    await user.click(await screen.findByText('gpt-5'))
    expect(await screen.findByText('admin.scheduledTests.results')).toBeVisible()
    expect(scheduledAPI.listResults).toHaveBeenCalledWith(1, 20)
    view.rerender(<ScheduledTestsPanel show onClose={() => undefined} accountId={2} modelOptions={[{ value: 'gpt-5', label: 'gpt-5' }]} />)
    await act(async () => { resolveResults([{ id: 1, response_text: 'stale-response' }]); await Promise.resolve() })
    await waitFor(() => expect(screen.queryByText('stale-response')).not.toBeInTheDocument())
  })
})
