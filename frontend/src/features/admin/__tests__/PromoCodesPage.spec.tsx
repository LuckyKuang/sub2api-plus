import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BasePaginationResponse, PromoCode, PromoCodeUsage } from '@/types'
import PromoCodesPage from '../PromoCodesPage'

const mocks = vi.hoisted(() => ({
  list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), getUsages: vi.fn(),
  showError: vi.fn(), showSuccess: vi.fn(),
}))
vi.mock('@/api/admin/promo', () => ({ default: mocks }))
vi.mock('@/stores/app', () => ({
  useAppStore: Object.assign((selector?: (state: typeof mocks) => unknown) => selector ? selector(mocks) : mocks, { getState: () => mocks }),
}))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('i18next', () => ({ default: { t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key, resolvedLanguage: 'en', language: 'en' } }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string; id?: number; page?: number }) => (options?.defaultValue ?? key).replace('{page}', String(options?.page ?? '')).replace('{id}', String(options?.id ?? '')),
    i18n: { language: 'en' },
  }),
}))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function page<T>(items: T[], total = items.length): BasePaginationResponse<T> {
  return { items, total, page: 1, page_size: 20, pages: Math.ceil(total / 20) }
}

const code = (overrides: Partial<PromoCode> = {}): PromoCode => ({
  id: 7, code: 'WELCOME', bonus_amount: 12.5, max_uses: 10, used_count: 2,
  status: 'active', expires_at: null, notes: 'Original notes', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  ...overrides,
})

const usage = (overrides: Partial<PromoCodeUsage> = {}): PromoCodeUsage => ({
  id: 1, promo_code_id: 7, user_id: 42, bonus_amount: 5, used_at: '2026-02-03T04:05:00Z',
  user: { id: 42, email: 'winner@example.com' } as PromoCodeUsage['user'],
  ...overrides,
})

function row(id: number) {
  const element = document.querySelector<HTMLElement>(`[data-row-id="${id}"]`)
  expect(element).not.toBeNull()
  return within(element!)
}

function mainPager() {
  return within(document.querySelector<HTMLElement>('.pagination-pages')!)
}

async function renderPage() {
  const view = render(<PromoCodesPage />)
  await waitFor(() => expect(mocks.list).toHaveBeenCalledOnce())
  return view
}

async function goToPageTwo() {
  await waitFor(() => expect(mainPager().getByRole('button', { name: 'Go to page 2' })).toBeVisible())
  await userEvent.setup().click(mainPager().getByRole('button', { name: 'Go to page 2' }))
  await waitFor(() => expect(mocks.list.mock.lastCall?.[0]).toBe(2))
}

async function choose(combobox: HTMLElement, option: string) {
  const user = userEvent.setup()
  await user.click(combobox)
  await user.click(within(screen.getByRole('listbox', { name: combobox.getAttribute('aria-label') ?? '' })).getByRole('option', { name: option, exact: true }))
}

async function openCreate() {
  await userEvent.setup().click(screen.getByRole('button', { name: 'admin.promo.createCode' }))
  return screen.getByRole('dialog', { name: 'admin.promo.createCode' })
}

async function openEdit(item = code()) {
  await userEvent.setup().click(row(item.id).getByTitle('common.edit'))
  return screen.getByRole('dialog', { name: 'admin.promo.editCode' })
}

function form(dialog: HTMLElement, id: 'create-promo-form' | 'edit-promo-form') {
  return dialog.querySelector<HTMLFormElement>(`#${id}`)!
}

function amountInputs(dialog: HTMLElement) {
  return within(dialog).getAllByRole('spinbutton') as HTMLInputElement[]
}

async function pickLocalDateTime(dialog: HTMLElement, value: string) {
  const user = userEvent.setup()
  await user.click(within(dialog).getByRole('button', { name: 'admin.promo.expiresAt' }))
  const picker = screen.getByRole('dialog', { name: 'Select date and time' })
  const target = new Date(value)
  for (let count = 0; count < 120; count += 1) {
    const label = picker.querySelector('[aria-live="polite"]')!.textContent!
    const [monthName, year] = label.split(' ')
    const monthIndex = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].indexOf(monthName!)
    const current = new Date(Number(year), monthIndex, 1)
    const delta = (target.getFullYear() - current.getFullYear()) * 12 + target.getMonth() - current.getMonth()
    if (delta === 0) break
    await user.click(within(picker).getByRole('button', { name: delta < 0 ? 'dates.previousMonth' : 'Next month' }))
  }
  const dayLabel = new Intl.DateTimeFormat('en', { year: 'numeric', month: 'long', day: 'numeric' }).format(target)
  await user.click(within(picker).getByRole('gridcell', { name: dayLabel }))
  const [hours, minutes] = value.split('T')[1]!.split(':')
  fireEvent.change(within(picker).getByRole('spinbutton', { name: 'Hours' }), { target: { value: hours } })
  fireEvent.change(within(picker).getByRole('spinbutton', { name: 'Minutes' }), { target: { value: minutes } })
  await user.click(within(picker).getByRole('button', { name: 'Apply' }))
}

async function openRowMenu(item = code()) {
  await userEvent.setup().click(row(item.id).getByRole('button', { name: 'common.more' }))
  return screen.getByRole('menu', { name: 'common.more' })
}

beforeEach(() => {
  vi.clearAllMocks()
  Object.values(mocks).forEach(mock => mock.mockReset())
  localStorage.setItem('table-page-size', '10')
  mocks.list.mockResolvedValue(page([]))
  mocks.create.mockResolvedValue(code({ code: 'GENERATED' }))
  mocks.update.mockResolvedValue(code())
  mocks.delete.mockResolvedValue({ message: 'deleted' })
  mocks.getUsages.mockResolvedValue(page([]))
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } })
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true })
})

afterEach(() => { vi.useRealTimers() })

describe('promo code list reads and request isolation', () => {
  it('loads the persisted page size with default sorting and renders code details', async () => {
    mocks.list.mockResolvedValue(page([code()]))
    await renderPage()
    expect(mocks.list).toHaveBeenCalledWith(1, 10, { status: undefined, search: undefined, sort_by: 'created_at', sort_order: 'desc' }, { signal: expect.any(AbortSignal) })
    expect(await screen.findByText('WELCOME')).toBeVisible()
    expect(screen.getByText('$12.50')).toBeVisible()
    expect(row(7).getByText('2 / 10')).toBeVisible()
    expect(row(7).getByText('admin.promo.neverExpires')).toBeVisible()
  })

  it('shows the empty state and keeps creation available', async () => {
    await renderPage()
    expect(screen.getByRole('heading', { name: 'empty.noData' })).toBeVisible()
    expect(document.querySelector('.pagination-container')).not.toBeInTheDocument()
    await openCreate()
  })

  it('reports a read failure without rows and retries the identical query', async () => {
    mocks.list.mockRejectedValueOnce(new Error('offline'))
    await renderPage()
    await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith('admin.promo.failedToLoad'))
    expect(screen.getByRole('heading', { name: 'empty.noData' })).toBeVisible()
    expect(mocks.list).toHaveBeenCalledTimes(1)
    await userEvent.setup().click(screen.getByTitle('common.refresh'))
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2))
    expect(mocks.list.mock.lastCall?.slice(0, 3)).toEqual(mocks.list.mock.calls[0]!.slice(0, 3))
  })

  it('disables refresh while loading and re-enables it after settlement', async () => {
    const pending = deferred<BasePaginationResponse<PromoCode>>()
    mocks.list.mockReturnValueOnce(pending.promise)
    render(<PromoCodesPage />)
    await waitFor(() => expect(screen.getByTitle('common.refresh')).toBeDisabled())
    await act(async () => pending.resolve(page([])))
    await waitFor(() => expect(screen.getByTitle('common.refresh')).toBeEnabled())
  })

  it('aborts a superseded list request and ignores its late response and failure', async () => {
    const first = deferred<BasePaginationResponse<PromoCode>>()
    const second = deferred<BasePaginationResponse<PromoCode>>()
    mocks.list.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    render(<PromoCodesPage />)
    await waitFor(() => expect(mocks.list).toHaveBeenCalledOnce())
    const signal = mocks.list.mock.calls[0]![3].signal as AbortSignal
    await choose(screen.getByRole('combobox', { name: 'Select an option' }), 'admin.promo.statusActive')
    expect(signal.aborted).toBe(true)
    await act(async () => second.resolve(page([code({ code: 'CURRENT' })])))
    expect(await screen.findByText('CURRENT')).toBeVisible()
    await act(async () => first.reject(new Error('stale failure')))
    expect(screen.getByText('CURRENT')).toBeVisible()
    expect(mocks.showError).not.toHaveBeenCalled()
    expect(screen.getByTitle('common.refresh')).toBeEnabled()
  })
})

describe('promo code search, filter, pagination and sort payloads', () => {
  it('debounces rapid search input, sends only the latest term and returns to page one', async () => {
    mocks.list.mockResolvedValue(page([], 100))
    await renderPage()
    await goToPageTwo()
    const calls = mocks.list.mock.calls.length
    vi.useFakeTimers()
    try {
      const search = screen.getByPlaceholderText('admin.promo.searchCodes')
      fireEvent.input(search, { target: { value: 'old' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(200) })
      fireEvent.input(search, { target: { value: '  latest  ' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(299) })
      expect(mocks.list).toHaveBeenCalledTimes(calls)
      await act(async () => { await vi.advanceTimersByTimeAsync(1) })
      expect(mocks.list).toHaveBeenCalledTimes(calls + 1)
      expect(mocks.list.mock.lastCall).toEqual([1, 10, { status: undefined, search: '  latest  ', sort_by: 'created_at', sort_order: 'desc' }, { signal: expect.any(AbortSignal) }])
      expect(mainPager().getByRole('button', { name: 'Go to page 1' })).toHaveAttribute('aria-current', 'page')
    } finally { vi.useRealTimers() }
  })

  it('isolates a stale search response from the newer search result', async () => {
    await renderPage()
    const first = deferred<BasePaginationResponse<PromoCode>>()
    const second = deferred<BasePaginationResponse<PromoCode>>()
    mocks.list.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    vi.useFakeTimers()
    try {
      const search = screen.getByPlaceholderText('admin.promo.searchCodes')
      fireEvent.input(search, { target: { value: 'first' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(300) })
      fireEvent.input(search, { target: { value: 'second' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(300) })
      await act(async () => second.resolve(page([code({ code: 'SECOND' })])))
      expect(screen.getByText('SECOND')).toBeVisible()
      await act(async () => first.resolve(page([code({ code: 'FIRST' })])))
      expect(screen.queryByText('FIRST')).not.toBeInTheDocument()
      expect(screen.getByText('SECOND')).toBeVisible()
    } finally { vi.useRealTimers() }
  })

  it.each(['active', ''])('resets to page one when status changes to "%s" and retains search and sort', async status => {
    mocks.list.mockResolvedValue(page([], 100))
    await renderPage()
    await goToPageTwo()
    await userEvent.setup().click(screen.getByRole('columnheader', { name: 'admin.promo.columns.bonusAmount' }))
    await waitFor(() => expect(mocks.list.mock.lastCall?.[2]).toMatchObject({ sort_by: 'bonus_amount', sort_order: 'asc' }))
    await goToPageTwo()
    await choose(screen.getByRole('combobox', { name: 'Select an option' }), status ? 'admin.promo.statusActive' : 'admin.promo.allStatus')
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith(1, 10, { status: status || undefined, search: undefined, sort_by: 'bonus_amount', sort_order: 'asc' }, { signal: expect.any(AbortSignal) }))
    expect(mainPager().getByRole('button', { name: 'Go to page 1' })).toHaveAttribute('aria-current', 'page')
  })

  it('keeps filters, search and sort when moving to page two and when refreshing', async () => {
    mocks.list.mockResolvedValue(page([], 100))
    await renderPage()
    await choose(screen.getByRole('combobox', { name: 'Select an option' }), 'admin.promo.statusDisabled')
    await waitFor(() => expect(mocks.list.mock.lastCall?.[2].status).toBe('disabled'))
    await goToPageTwo()
    const query = mocks.list.mock.lastCall!
    await userEvent.setup().click(screen.getByTitle('common.refresh'))
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(4))
    expect(mocks.list.mock.lastCall?.slice(0, 3)).toEqual(query.slice(0, 3))
    expect(mainPager().getByRole('button', { name: 'Go to page 2' })).toHaveAttribute('aria-current', 'page')
  })

  it('persists page size and returns to page one without losing filters', async () => {
    mocks.list.mockResolvedValue(page([], 100))
    await renderPage()
    await choose(screen.getByRole('combobox', { name: 'Select an option' }), 'admin.promo.statusActive')
    await goToPageTwo()
    await choose(screen.getByRole('combobox', { name: 'Rows per page' }), '50')
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith(1, 50, { status: 'active', search: undefined, sort_by: 'created_at', sort_order: 'desc' }, { signal: expect.any(AbortSignal) }))
    expect(localStorage.getItem('table-page-size')).toBe('50')
  })

  it('emits ascending then descending server sort and resets the page both times', async () => {
    mocks.list.mockResolvedValue(page([], 100))
    await renderPage()
    await goToPageTwo()
    const header = screen.getByRole('columnheader', { name: 'admin.promo.columns.expiresAt' })
    await userEvent.setup().click(header)
    await waitFor(() => expect(mocks.list.mock.lastCall?.[2]).toMatchObject({ sort_by: 'expires_at', sort_order: 'asc' }))
    expect(mocks.list.mock.lastCall?.[0]).toBe(1)
    await goToPageTwo()
    await userEvent.setup().click(header)
    await waitFor(() => expect(mocks.list.mock.lastCall?.[2]).toMatchObject({ sort_by: 'expires_at', sort_order: 'desc' }))
    expect(mocks.list.mock.lastCall?.[0]).toBe(1)
  })
})

describe('promo code status and clipboard actions', () => {
  it.each([
    ['active', code(), 'admin.promo.statusActive', 'badge-success'],
    ['disabled', code({ status: 'disabled' }), 'admin.promo.statusDisabled', 'badge-gray'],
    ['expired', code({ expires_at: '2020-01-01T00:00:00Z' }), 'admin.promo.statusExpired', 'badge-danger'],
    ['exhausted', code({ used_count: 10 }), 'admin.promo.statusMaxUsed', 'badge-gray'],
    ['unlimited', code({ max_uses: 0, used_count: 100 }), 'admin.promo.statusActive', 'badge-success'],
  ])('renders %s status with the correct label and badge', async (_name, item, label, badge) => {
    mocks.list.mockResolvedValue(page([item]))
    await renderPage()
    expect(await screen.findByText(label)).toHaveClass(badge)
  })

  it('gives expiry precedence over exhaustion when both apply', async () => {
    mocks.list.mockResolvedValue(page([code({ expires_at: '2020-01-01T00:00:00Z', used_count: 10 })]))
    await renderPage()
    expect(await screen.findByText('admin.promo.statusExpired')).toBeVisible()
    expect(screen.queryByText('admin.promo.statusMaxUsed')).not.toBeInTheDocument()
  })

  it('copies the exact code and shows copied feedback', async () => {
    mocks.list.mockResolvedValue(page([code({ code: 'A+B/C' })]))
    await renderPage()
    fireEvent.click(await screen.findByTitle('keys.copyToClipboard'))
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith('A+B/C'))
    expect(mocks.showSuccess).toHaveBeenCalledWith('admin.promo.copied')
    expect(await screen.findByTitle('admin.promo.copied')).toBeVisible()
  })

  it('copies an encoded registration link using the current origin', async () => {
    mocks.list.mockResolvedValue(page([code({ code: 'A+B/C' })]))
    await renderPage()
    fireEvent.click(await screen.findByTitle('admin.promo.copyRegisterLink'))
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(`${window.location.origin}/register?promo=A%2BB%2FC`))
    expect(mocks.showSuccess).toHaveBeenCalledWith('admin.promo.registerLinkCopied')
  })
})

describe('promo code create', () => {
  it('omits blank optional values from the serialized exact payload, resets and reloads', async () => {
    await renderPage()
    const dialog = await openCreate()
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce())
    expect(JSON.parse(JSON.stringify(mocks.create.mock.calls[0]![0]))).toEqual({ bonus_amount: 1, max_uses: 0 })
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    expect(mocks.showSuccess).toHaveBeenCalledWith('admin.promo.codeCreated')
    expect(mocks.list).toHaveBeenCalledTimes(2)
    await openCreate()
    expect(screen.getByPlaceholderText('admin.promo.codePlaceholder')).toHaveValue('')
    expect(amountInputs(screen.getByRole('dialog', { name: 'admin.promo.createCode' })).map(input => input.value)).toEqual(['1', '0'])
  })

  it('sends the exact custom payload with local datetime converted to Unix seconds', async () => {
    await renderPage()
    const dialog = await openCreate()
    fireEvent.change(screen.getByPlaceholderText('admin.promo.codePlaceholder'), { target: { value: 'SAVE20' } })
    fireEvent.change(amountInputs(dialog)[0]!, { target: { value: '19.99' } })
    fireEvent.change(amountInputs(dialog)[1]!, { target: { value: '3' } })
    fireEvent.change(screen.getByPlaceholderText('admin.promo.notesPlaceholder'), { target: { value: 'Campaign notes' } })
    await pickLocalDateTime(dialog, '2031-05-06T14:30')
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce())
    expect(mocks.create.mock.calls[0]![0]).toEqual({
      code: 'SAVE20', bonus_amount: 19.99, max_uses: 3,
      expires_at: Math.floor(new Date('2031-05-06T14:30').getTime() / 1000), notes: 'Campaign notes',
    })
  })

  it('blocks negative required amounts and retains the draft without submitting', async () => {
    await renderPage()
    const dialog = await openCreate()
    const [bonus] = amountInputs(dialog)
    fireEvent.change(bonus!, { target: { value: '-1' } })
    fireEvent.change(screen.getByPlaceholderText('admin.promo.codePlaceholder'), { target: { value: 'DRAFT' } })
    expect(bonus).toBeInvalid()
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'common.create' }))
    expect(mocks.create).not.toHaveBeenCalled()
    expect(screen.getByPlaceholderText('admin.promo.codePlaceholder')).toHaveValue('DRAFT')
    expect(dialog).toBeVisible()
  })

  it('retains the draft after failure, reports server detail and allows retry', async () => {
    mocks.create.mockRejectedValueOnce({ response: { data: { detail: 'Code already exists' } } })
    await renderPage()
    const dialog = await openCreate()
    fireEvent.change(screen.getByPlaceholderText('admin.promo.codePlaceholder'), { target: { value: 'RETRY' } })
    fireEvent.change(amountInputs(dialog)[0]!, { target: { value: '8' } })
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith('Code already exists'))
    expect(screen.getByPlaceholderText('admin.promo.codePlaceholder')).toHaveValue('RETRY')
    expect(amountInputs(dialog)[0]).toHaveValue(8)
    expect(dialog).toBeVisible()
    expect(mocks.list).toHaveBeenCalledOnce()
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2))
  })

  it('guards synchronous duplicate form submissions while creation is pending', async () => {
    const pending = deferred<PromoCode>()
    mocks.create.mockReturnValueOnce(pending.promise)
    await renderPage()
    const dialog = await openCreate()
    const createForm = form(dialog, 'create-promo-form')
    fireEvent.submit(createForm)
    fireEvent.submit(createForm)
    expect(mocks.create).toHaveBeenCalledOnce()
    expect(within(dialog).getByRole('button', { name: 'common.creating' })).toBeDisabled()
    await act(async () => pending.resolve(code()))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
  })
})

describe('promo code edit', () => {
  it('prefills the selected code and sends an exact update with expires_at zero when cleared', async () => {
    const expires = new Date(2032, 0, 2, 3, 4)
    mocks.list.mockResolvedValue(page([code({ expires_at: expires.toISOString() })]))
    await renderPage()
    const dialog = await openEdit(code({ expires_at: expires.toISOString() }))
    expect(screen.getByDisplayValue('WELCOME')).toBeVisible()
    expect(amountInputs(dialog).map(input => input.value)).toEqual(['12.5', '10'])
    expect(within(dialog).getByRole('button', { name: 'admin.promo.expiresAt' })).toHaveTextContent('2032-01-02 03:04')
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'admin.promo.expiresAt' }))
    await userEvent.setup().click(screen.getByRole('button', { name: 'Clear' }))
    fireEvent.change(amountInputs(dialog)[0]!, { target: { value: '20' } })
    await choose(within(dialog).getByRole('combobox'), 'admin.promo.statusDisabled')
    const notes = dialog.querySelector<HTMLTextAreaElement>('textarea')!
    fireEvent.change(notes, { target: { value: 'Updated notes' } })
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(7, {
      code: 'WELCOME', bonus_amount: 20, max_uses: 10, status: 'disabled', expires_at: 0, notes: 'Updated notes',
    }))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    expect(mocks.showSuccess).toHaveBeenCalledWith('admin.promo.codeUpdated')
    expect(mocks.list).toHaveBeenCalledTimes(2)
  })

  it('retains edits after failure and re-enables saving for retry', async () => {
    mocks.update.mockRejectedValueOnce(new Error('offline'))
    mocks.list.mockResolvedValue(page([code()]))
    await renderPage()
    const dialog = await openEdit()
    fireEvent.change(screen.getByDisplayValue('WELCOME'), { target: { value: 'EDITED' } })
    fireEvent.change(amountInputs(dialog)[0]!, { target: { value: '30' } })
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith('admin.promo.failedToUpdate'))
    expect(screen.getByDisplayValue('EDITED')).toBeVisible()
    expect(amountInputs(dialog)[0]).toHaveValue(30)
    expect(dialog).toBeVisible()
    expect(mocks.list).toHaveBeenCalledOnce()
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(2))
  })

  it('guards synchronous duplicate update submissions while saving', async () => {
    const pending = deferred<PromoCode>()
    mocks.update.mockReturnValueOnce(pending.promise)
    mocks.list.mockResolvedValue(page([code()]))
    await renderPage()
    const dialog = await openEdit()
    const editForm = form(dialog, 'edit-promo-form')
    fireEvent.submit(editForm)
    fireEvent.submit(editForm)
    expect(mocks.update).toHaveBeenCalledOnce()
    expect(within(dialog).getByRole('button', { name: 'common.saving' })).toBeDisabled()
    await act(async () => pending.resolve(code()))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
  })
})

describe('promo code delete', () => {
  it('asks for confirmation and cancels without deleting', async () => {
    mocks.list.mockResolvedValue(page([code()]))
    await renderPage()
    await userEvent.setup().click(within(await openRowMenu()).getByRole('menuitem', { name: 'common.delete' }))
    const dialog = screen.getByRole('dialog', { name: 'admin.promo.deleteCode' })
    expect(within(dialog).getByText('admin.promo.deleteCodeConfirm')).toBeVisible()
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'common.cancel' }))
    expect(dialog).not.toBeInTheDocument()
    expect(mocks.delete).not.toHaveBeenCalled()
    expect(screen.getByText('WELCOME')).toBeVisible()
  })

  it('deletes the selected code, closes confirmation, reports success and reloads', async () => {
    mocks.list.mockResolvedValue(page([code()]))
    await renderPage()
    await userEvent.setup().click(within(await openRowMenu()).getByRole('menuitem', { name: 'common.delete' }))
    const dialog = screen.getByRole('dialog', { name: 'admin.promo.deleteCode' })
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(mocks.delete).toHaveBeenCalledWith(7))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    expect(mocks.showSuccess).toHaveBeenCalledWith('admin.promo.codeDeleted')
    expect(mocks.list).toHaveBeenCalledTimes(2)
  })

  it('retains confirmation and the selected code after failure so deletion can be retried', async () => {
    mocks.delete.mockRejectedValueOnce({ response: { data: { detail: 'Delete denied' } } })
    mocks.list.mockResolvedValue(page([code()]))
    await renderPage()
    await userEvent.setup().click(within(await openRowMenu()).getByRole('menuitem', { name: 'common.delete' }))
    const dialog = screen.getByRole('dialog', { name: 'admin.promo.deleteCode' })
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith('Delete denied'))
    expect(dialog).toBeVisible()
    expect(mocks.list).toHaveBeenCalledOnce()
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(mocks.delete).toHaveBeenCalledTimes(2))
  })

  it('guards synchronous duplicate confirmation while deletion is pending', async () => {
    const pending = deferred<{ message: string }>()
    mocks.delete.mockReturnValueOnce(pending.promise)
    mocks.list.mockResolvedValue(page([code()]))
    await renderPage()
    await userEvent.setup().click(within(await openRowMenu()).getByRole('menuitem', { name: 'common.delete' }))
    const dialog = screen.getByRole('dialog', { name: 'admin.promo.deleteCode' })
    const confirm = within(dialog).getByRole('button', { name: 'common.delete' })
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    expect(mocks.delete).toHaveBeenCalledOnce()
    expect(confirm).toBeDisabled()
    await act(async () => pending.resolve({ message: 'deleted' }))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
  })
})

describe('promo code usage dialog', () => {
  it('loads records with email, formatted time, bonus and deleted-user fallback', async () => {
    mocks.getUsages.mockResolvedValue(page([usage(), usage({ id: 2, user: undefined, user_id: 99, bonus_amount: 2.5 })]))
    mocks.list.mockResolvedValue(page([code()]))
    await renderPage()
    await userEvent.setup().click(within(await openRowMenu()).getByRole('menuitem', { name: 'admin.promo.viewUsages' }))
    const dialog = screen.getByRole('dialog', { name: 'admin.promo.usageRecords' })
    expect(mocks.getUsages).toHaveBeenCalledWith(7, 1, 20)
    expect(await within(dialog).findByText('winner@example.com')).toBeVisible()
    expect(within(dialog).getByText('admin.promo.userPrefix')).toBeVisible()
    expect(within(dialog).getByText('+$5.00')).toBeVisible()
    expect(within(dialog).getByText('+$2.50')).toBeVisible()
  })

  it('shows the empty state when the selected code has no usage', async () => {
    mocks.list.mockResolvedValue(page([code()]))
    await renderPage()
    await userEvent.setup().click(within(await openRowMenu()).getByRole('menuitem', { name: 'admin.promo.viewUsages' }))
    expect(await screen.findByText('admin.promo.noUsages')).toBeVisible()
  })

  it('reports a usage failure without inventing records and retries the same page', async () => {
    mocks.getUsages.mockRejectedValueOnce({ response: { data: { detail: 'Usage unavailable' } } })
    mocks.list.mockResolvedValue(page([code()]))
    await renderPage()
    await userEvent.setup().click(within(await openRowMenu()).getByRole('menuitem', { name: 'admin.promo.viewUsages' }))
    await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith('Usage unavailable'))
    expect(screen.getByText('admin.promo.noUsages')).toBeVisible()
    expect(screen.queryByText('winner@example.com')).not.toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'common.close' }))
    await userEvent.setup().click(within(await openRowMenu()).getByRole('menuitem', { name: 'admin.promo.viewUsages' }))
    await waitFor(() => expect(mocks.getUsages).toHaveBeenCalledTimes(2))
    expect(mocks.getUsages.mock.lastCall).toEqual([7, 1, 20])
  })

  it('paginates and changes page size with the selected code and resets to page one', async () => {
    mocks.getUsages.mockResolvedValue(page([usage()], 60))
    mocks.list.mockResolvedValue(page([code()]))
    await renderPage()
    await userEvent.setup().click(within(await openRowMenu()).getByRole('menuitem', { name: 'admin.promo.viewUsages' }))
    const dialog = screen.getByRole('dialog', { name: 'admin.promo.usageRecords' })
    const pager = dialog.querySelector<HTMLElement>('.pagination-pages')!
    await userEvent.setup().click(within(pager).getByRole('button', { name: 'Go to page 2' }))
    await waitFor(() => expect(mocks.getUsages).toHaveBeenLastCalledWith(7, 2, 20))
    await choose(within(dialog).getByRole('combobox', { name: 'Rows per page' }), '50')
    await waitFor(() => expect(mocks.getUsages).toHaveBeenLastCalledWith(7, 1, 50))
  })

  it('ignores a superseded usage page response even when it arrives last', async () => {
    const stale = deferred<BasePaginationResponse<PromoCodeUsage>>()
    mocks.getUsages.mockResolvedValueOnce(page([usage()], 60)).mockReturnValueOnce(stale.promise).mockResolvedValueOnce(page([usage({ user: { id: 42, email: 'new-page@example.com' } as PromoCodeUsage['user'] })]))
    mocks.list.mockResolvedValue(page([code()]))
    await renderPage()
    await userEvent.setup().click(within(await openRowMenu()).getByRole('menuitem', { name: 'admin.promo.viewUsages' }))
    let dialog = screen.getByRole('dialog', { name: 'admin.promo.usageRecords' })
    const pager = dialog.querySelector<HTMLElement>('.pagination-pages')!
    await userEvent.setup().click(within(pager).getByRole('button', { name: 'Go to page 2' }))
    await waitFor(() => expect(mocks.getUsages).toHaveBeenLastCalledWith(7, 2, 20))
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'common.close' }))
    await userEvent.setup().click(within(await openRowMenu()).getByRole('menuitem', { name: 'admin.promo.viewUsages' }))
    dialog = screen.getByRole('dialog', { name: 'admin.promo.usageRecords' })
    await waitFor(() => expect(mocks.getUsages).toHaveBeenLastCalledWith(7, 1, 20))
    await act(async () => stale.resolve(page([usage({ user: { id: 42, email: 'stale-page@example.com' } as PromoCodeUsage['user'] })])))
    expect(screen.queryByText('stale-page@example.com')).not.toBeInTheDocument()
    expect(within(dialog).getByText('new-page@example.com')).toBeVisible()
  })

  it('does not apply a closed dialog response after another code is opened', async () => {
    const first = deferred<BasePaginationResponse<PromoCodeUsage>>()
    mocks.getUsages.mockReturnValueOnce(first.promise).mockResolvedValueOnce(page([usage({ promo_code_id: 8, user: { id: 42, email: 'other@example.com' } as PromoCodeUsage['user'] })]))
    mocks.list.mockResolvedValue(page([code(), code({ id: 8, code: 'OTHER' })]))
    await renderPage()
    await userEvent.setup().click(within(await openRowMenu()).getByRole('menuitem', { name: 'admin.promo.viewUsages' }))
    await userEvent.setup().click(screen.getByRole('button', { name: 'common.close' }))
    await userEvent.setup().click(within(await openRowMenu(code({ id: 8, code: 'OTHER' }))).getByRole('menuitem', { name: 'admin.promo.viewUsages' }))
    await waitFor(() => expect(mocks.getUsages).toHaveBeenLastCalledWith(8, 1, 20))
    expect(await screen.findByText('other@example.com')).toBeVisible()
    await act(async () => first.resolve(page([usage({ user: { id: 42, email: 'closed-dialog@example.com' } as PromoCodeUsage['user'] })])))
    expect(screen.queryByText('closed-dialog@example.com')).not.toBeInTheDocument()
    expect(screen.getByText('other@example.com')).toBeVisible()
  })
})
