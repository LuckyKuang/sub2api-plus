import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OpsErrorLog } from '@/api/admin/ops'
import OpsErrorLogTable from '../OpsErrorLogTable'

const notices = vi.hoisted(() => ({ showSuccess: vi.fn(), showError: vi.fn() }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: object) => unknown) => selector(notices), { getState: () => notices }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const base = { id: 1, created_at: '2026-06-05T23:59:50Z', phase: 'upstream', error_owner: 'provider', severity: 'error', status_code: 529, platform: 'anthropic', model: 'claude-opus', resolved: false, request_id: 'req-1', message: 'boom' } as OpsErrorLog
const props = { rows: [base], total: 1, loading: false, page: 1, pageSize: 20, hideIpGeoToolbar: true }

beforeEach(() => { notices.showSuccess.mockReset(); notices.showError.mockReset() })
describe('OpsErrorLogTable', () => {
  it('keeps user, API key, deleted badge and account in independent columns', () => {
    render(<OpsErrorLogTable {...props} rows={[{ ...base, user_id: 2, user_email: 'alice@test.com', api_key_id: 5, api_key_name: 'my-key', api_key_deleted: true, account_id: 9, account_name: 'acct-A' }]} />)
    expect(screen.getByText('alice@test.com')).toBeVisible()
    expect(screen.getByText('my-key')).toBeVisible()
    expect(screen.getByText('admin.ops.errorLog.keyDeletedBadge')).toBeVisible()
    expect(screen.getByText('acct-A')).toBeVisible()
  })
  it('preserves compact column order and keyboard detail entry without row click', () => {
    const open = vi.fn()
    render(<OpsErrorLogTable {...props} compact activeRowKey={1} visibleColumnKeys={['message', 'status', 'model', 'created_at', 'account', 'category', 'user']} rows={[{ ...base, user_id: 2, user_email: 'user@example.test', api_key_name: 'inspection-key', account_id: 9, account_name: 'account-A', group_name: 'inspection-group' }]} onOpenErrorDetail={open} />)
    const headers = screen.getAllByRole('columnheader')
    expect(headers).toHaveLength(7)
    expect(headers[0]).toHaveTextContent('admin.ops.errorLog.time')
    expect(screen.getByText('inspection-key')).toBeVisible()
    expect(screen.getByText('inspection-group')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'inspection.view' }))
    expect(open).toHaveBeenCalledExactlyOnceWith(1)
  })
  it('puts response content first in summary mode while retaining sort direction', () => {
    const sort = vi.fn()
    render(<OpsErrorLogTable {...props} summaryFirst onSort={sort} />)
    const headers = screen.getAllByRole('columnheader')
    expect(headers.slice(0, 3).map(header => header.textContent)).toEqual(['admin.ops.errorLog.time', 'admin.ops.errorLog.message', 'admin.ops.errorLog.user'])
    fireEvent.click(within(headers[0]).getByRole('button'))
    expect(sort).toHaveBeenCalledWith('created_at', 'asc')
  })
  it('extracts upstream models and nested JSON error messages', () => {
    render(<OpsErrorLogTable {...props} rows={[{ ...base, requested_model: 'alias', upstream_model: 'actual-model', message: '{"error":{"message":"upstream rejected request"}}' }]} />)
    expect(screen.getByText('actual-model')).toBeVisible()
    expect(screen.getByText('upstream rejected request')).toBeVisible()
    expect(screen.getByText('alias')).toBeVisible()
  })
  it('copies user agent without opening detail and reports clipboard failure', async () => {
    const open = vi.fn()
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    render(<OpsErrorLogTable {...props} rows={[{ ...base, user_agent: 'Mozilla/5.0 TestAgent' }]} onOpenErrorDetail={open} />)
    fireEvent.click(screen.getByTitle('keys.copyToClipboard'))
    expect(writeText).toHaveBeenCalledExactlyOnceWith('Mozilla/5.0 TestAgent')
    await waitFor(() => expect(notices.showSuccess).toHaveBeenCalledWith('admin.usage.userAgentCopied'))
    expect(open).not.toHaveBeenCalled()
    writeText.mockRejectedValueOnce(new Error('denied'))
    fireEvent.click(screen.getByTitle('keys.copied'))
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('common.copyFailed'))
    vi.unstubAllGlobals()
  })
})
