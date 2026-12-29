import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BulkEditUserModal from '../BulkEditUserModal'

const mocks = vi.hoisted(() => ({ batchUpdateLimits: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() }))
vi.mock('@/api/admin', () => ({ adminAPI: { users: { batchUpdateLimits: mocks.batchUpdateLimits } } }))
vi.mock('@/lib/compatServices', () => ({ useAppStore: () => ({ showSuccess: mocks.showSuccess, showError: mocks.showError }) }))
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return {
    ...actual,
    useI18n: () => ({ t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key, te: () => false, locale: { value: 'en' } }),
  }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
const submit = async () => { await act(async () => { fireEvent.submit(document.querySelector('form')!) }) }
const byTest = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`)!
const mountModal = (props: Record<string, unknown> = {}) => render(<BulkEditUserModal show selectedIds={[4, 7]} {...(props as never)} />)

beforeEach(() => {
  vi.clearAllMocks()
  mocks.batchUpdateLimits.mockResolvedValue({ affected: 2 })
})
afterEach(() => { vi.restoreAllMocks() })

describe('BulkEditUserModal parity', () => {
  it.each([
    [{ message: 'Selected users are no longer available' }, 'Selected users are no longer available'],
    [{ response: { data: { message: 'Legacy message' } } }, 'Legacy message'],
    [{ response: { data: { detail: 'Legacy detail' } } }, 'Legacy detail'],
    [{}, 'admin.users.bulkLimits.failed'],
  ])('shows API error details and allows retry after failure', async (error, expected) => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const onSuccess = vi.fn()
    const onClose = vi.fn()
    mocks.batchUpdateLimits.mockRejectedValueOnce(error)
    mountModal({ onSuccess, onClose })
    await click(byTest('enable-concurrency'))
    await change(byTest('concurrency-input'), '5')
    await submit()
    await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith(expected))
    expect(onClose).not.toHaveBeenCalled()
    expect(onSuccess).not.toHaveBeenCalled()
    expect(byTest('submit')).toBeEnabled()
  })

  it('disables submission until at least one enabled field has a value', async () => {
    mountModal()
    expect(byTest('submit')).toBeDisabled()
    await click(byTest('enable-concurrency'))
    expect(byTest('submit')).toBeDisabled()
    await change(byTest('concurrency-input'), '5')
    expect(byTest('submit')).toBeEnabled()
  })

  it('disables submission when more than 500 users are selected', async () => {
    const view = mountModal()
    view.rerender(<BulkEditUserModal show selectedIds={Array.from({ length: 501 }, (_, index) => index + 1)} />)
    await act(async () => {})
    await click(byTest('enable-concurrency'))
    await change(byTest('concurrency-input'), '5')
    expect(document.body.textContent).toContain('admin.users.bulkLimits.selectionLimit')
    expect(byTest('submit')).toBeDisabled()
  })

  it('submits only the enabled RPM field and preserves zero as unlimited', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const onSuccess = vi.fn()
    mountModal({ onSuccess })
    await click(byTest('enable-rpm-limit'))
    await change(byTest('rpm-limit-input'), '0')
    expect(document.body.textContent).toContain('admin.users.bulkLimits.unlimited')
    await submit()
    await waitFor(() => expect(mocks.batchUpdateLimits).toHaveBeenCalledWith({ user_ids: [4, 7], all: false, rpm_limit: 0 }))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('admin.users.bulkLimits.rpmUnlimitedValue'))
    expect(onSuccess).toHaveBeenCalledWith(2)
  })

  it('omits disabled fields from the request', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    mountModal()
    await click(byTest('enable-concurrency'))
    await change(byTest('concurrency-input'), '9')
    await submit()
    await waitFor(() => expect(mocks.batchUpdateLimits).toHaveBeenCalledWith({ user_ids: [4, 7], all: false, concurrency: 9 }))
  })

  it('does not call the API when overwrite confirmation is cancelled', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    mountModal()
    await click(byTest('enable-concurrency'))
    await change(byTest('concurrency-input'), '9')
    await submit()
    expect(mocks.batchUpdateLimits).not.toHaveBeenCalled()
  })
})
