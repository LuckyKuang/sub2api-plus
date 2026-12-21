import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import RegistrationEmailBlacklistEditor from '../RegistrationEmailBlacklistEditor'

const mocks = vi.hoisted(() => ({
  getBlacklist: vi.fn(),
  updateBlacklist: vi.fn(),
  findUsers: vi.fn(),
  batchDisable: vi.fn(),
  showSuccess: vi.fn(),
  showError: vi.fn(),
  showInfo: vi.fn(),
}))

vi.mock('@/api', () => ({
  adminAPI: {
    settings: {
      getRegistrationEmailBlacklist: mocks.getBlacklist,
      updateRegistrationEmailBlacklist: mocks.updateBlacklist,
    },
    users: {
      findBlacklistedEmailUsers: mocks.findUsers,
      batchDisable: mocks.batchDisable,
    },
  },
}))
vi.mock('@/lib/vueCompatServices', () => ({
  useAppStore: () => ({ showSuccess: mocks.showSuccess, showError: mocks.showError, showInfo: mocks.showInfo }),
}))
vi.mock('@/lib/vueCompat', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/vueCompat')>()
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key,
      te: () => false,
      locale: { value: 'en' },
    }),
  }
})

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
const buttonWithText = (text: string) => screen.getAllByRole('button').find(button => button.textContent === text)!

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getBlacklist.mockResolvedValue({ emails: ['old@gmail.com'], max: 20000 })
  mocks.findUsers.mockResolvedValue({ items: [], total: 0 })
  mocks.batchDisable.mockResolvedValue({ affected: 0 })
})

describe('RegistrationEmailBlacklistEditor', () => {
  it('saves the whole list after bulk add and confirms disabling matched users for newly added entries', async () => {
    mocks.updateBlacklist.mockResolvedValue({
      emails: ['new.one@gmail.com', 'new2@googlemail.com', 'old@gmail.com'],
      added: ['new.one@gmail.com', 'new2@googlemail.com'],
      max: 20000,
    })
    mocks.findUsers.mockResolvedValue({
      items: [{ id: 11, email: 'newone@gmail.com', username: 'n1' }],
      total: 1,
    })
    mocks.batchDisable.mockResolvedValue({ affected: 1 })

    render(<RegistrationEmailBlacklistEditor />)
    expect(await screen.findByTestId('email-blacklist-summary')).toHaveTextContent('"count":"1"')

    await click(screen.getByTestId('email-blacklist-edit'))
    await change(screen.getByTestId('email-blacklist-bulk-input'), 'New.One@gmail.com, new2@googlemail.com\nold@gmail.com\nnew.one@gmail.com\nnot-an-email')
    await click(screen.getByTestId('email-blacklist-bulk-add'))

    expect(screen.getByTestId('email-blacklist-add-result')).toHaveTextContent('"added":"2","duplicates":"2"')
    expect(screen.getByTestId('email-blacklist-invalid')).toHaveTextContent('not-an-email')
    expect(screen.getAllByTestId('email-blacklist-row')).toHaveLength(3)
    expect(screen.getByTestId('email-blacklist-bulk-input')).toHaveValue('not-an-email')

    await click(screen.getByTestId('email-blacklist-save'))
    await waitFor(() => expect(mocks.updateBlacklist).toHaveBeenCalledWith(['new.one@gmail.com', 'new2@googlemail.com', 'old@gmail.com']))
    expect(mocks.findUsers).toHaveBeenCalledWith(['new.one@gmail.com', 'new2@googlemail.com'])
    expect(screen.getByTestId('email-blacklist-matched-users')).toHaveTextContent('newone@gmail.com')

    await click(screen.getByTestId('email-blacklist-disable-confirm'))
    await waitFor(() => expect(mocks.batchDisable).toHaveBeenCalledWith([11]))
    expect(mocks.showSuccess).toHaveBeenLastCalledWith('admin.settings.registration.emailBlacklist.disabled:{"count":"1"}')
    expect(screen.queryByTestId('email-blacklist-matched-users')).not.toBeInTheDocument()
  })

  it('does not query users when nothing was added and does not open the dialog when nothing matches', async () => {
    mocks.updateBlacklist.mockResolvedValue({ emails: [], added: [], max: 20000 })

    render(<RegistrationEmailBlacklistEditor />)
    await screen.findByTestId('email-blacklist-summary')
    await click(screen.getByTestId('email-blacklist-edit'))
    await click(screen.getByTestId('email-blacklist-clear'))
    expect(screen.getByTestId('email-blacklist-pending')).toHaveTextContent('"removed":"1"')

    await click(screen.getByTestId('email-blacklist-save'))
    await waitFor(() => expect(mocks.updateBlacklist).toHaveBeenCalledWith([]))
    expect(mocks.findUsers).not.toHaveBeenCalled()
    expect(mocks.showInfo).not.toHaveBeenCalled()
  })

  it('manually checks registered users across the saved list and reports when none match', async () => {
    render(<RegistrationEmailBlacklistEditor />)
    await screen.findByTestId('email-blacklist-summary')
    await click(screen.getByTestId('email-blacklist-check'))
    await waitFor(() => expect(mocks.findUsers).toHaveBeenCalledWith(['old@gmail.com']))

    expect(mocks.showInfo).toHaveBeenCalledWith('admin.settings.registration.emailBlacklist.noActiveMatches')
    expect(screen.queryByTestId('email-blacklist-matched-users')).not.toBeInTheDocument()
  })

  it('disables save without changes and keeps the dialog open with an error when saving fails', async () => {
    mocks.updateBlacklist.mockRejectedValue({ message: 'invalid email address (1): broken' })

    render(<RegistrationEmailBlacklistEditor />)
    await screen.findByTestId('email-blacklist-summary')
    await click(screen.getByTestId('email-blacklist-edit'))
    expect(screen.getByTestId('email-blacklist-save')).toBeDisabled()

    await change(screen.getByTestId('email-blacklist-bulk-input'), 'fresh@gmail.com')
    await click(screen.getByTestId('email-blacklist-bulk-add'))
    await click(screen.getByTestId('email-blacklist-save'))
    await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith('invalid email address (1): broken'))
    expect(screen.getByTestId('email-blacklist-save')).toBeInTheDocument()
    expect(mocks.findUsers).not.toHaveBeenCalled()
  })

  it('confirms before closing with unsaved changes; discard drops the draft while continue keeps editing', async () => {
    render(<RegistrationEmailBlacklistEditor />)
    await screen.findByTestId('email-blacklist-summary')
    await click(screen.getByTestId('email-blacklist-edit'))
    await change(screen.getByTestId('email-blacklist-bulk-input'), 'draft@gmail.com')
    await click(screen.getByTestId('email-blacklist-bulk-add'))

    await click(buttonWithText('common.cancel'))
    expect(screen.getByText('admin.settings.registration.emailBlacklist.discardTitle')).toBeInTheDocument()

    await click(buttonWithText('admin.settings.registration.emailBlacklist.discardCancel'))
    expect(screen.getAllByTestId('email-blacklist-row')).toHaveLength(2)

    await click(buttonWithText('common.cancel'))
    await click(buttonWithText('admin.settings.registration.emailBlacklist.discardConfirm'))
    expect(screen.queryByTestId('email-blacklist-bulk-input')).not.toBeInTheDocument()
    expect(mocks.updateBlacklist).not.toHaveBeenCalled()
  })

  it('disables the editor while checking newly added entries and restores opening and closing afterwards', async () => {
    let resolveFind: (value: { items: never[]; total: number }) => void = () => {}
    mocks.findUsers.mockReturnValue(new Promise(resolve => { resolveFind = resolve }))
    mocks.updateBlacklist.mockResolvedValue({ emails: ['x@gmail.com', 'old@gmail.com'], added: ['x@gmail.com'], max: 20000 })

    render(<RegistrationEmailBlacklistEditor />)
    await screen.findByTestId('email-blacklist-summary')
    await click(screen.getByTestId('email-blacklist-edit'))
    await change(screen.getByTestId('email-blacklist-bulk-input'), 'x@gmail.com')
    await click(screen.getByTestId('email-blacklist-bulk-add'))
    await click(screen.getByTestId('email-blacklist-save'))
    await waitFor(() => expect(screen.getByTestId('email-blacklist-edit')).toBeDisabled())

    await act(async () => { resolveFind({ items: [], total: 0 }) })
    await waitFor(() => expect(screen.getByTestId('email-blacklist-edit')).toBeEnabled())

    await click(screen.getByTestId('email-blacklist-edit'))
    const cancel = buttonWithText('common.cancel')
    expect(cancel).toBeEnabled()
    await click(cancel)
    expect(screen.queryByTestId('email-blacklist-bulk-input')).not.toBeInTheDocument()
  })

  it('disables matched users in batches above the single-batch limit and sums the affected count', async () => {
    const users = Array.from({ length: 1001 }, (_, index) => ({ id: index + 1, email: `u${index}@gmail.com`, username: '' }))
    mocks.findUsers.mockResolvedValue({ items: users, total: users.length })
    mocks.batchDisable.mockImplementation(async (ids: number[]) => ({ affected: ids.length }))

    render(<RegistrationEmailBlacklistEditor />)
    await screen.findByTestId('email-blacklist-summary')
    await click(screen.getByTestId('email-blacklist-check'))
    await waitFor(() => expect(screen.getByTestId('email-blacklist-disable-confirm')).toBeInTheDocument(), { timeout: 15000 })
    await click(screen.getByTestId('email-blacklist-disable-confirm'))

    await waitFor(() => expect(mocks.batchDisable).toHaveBeenCalledTimes(2), { timeout: 15000 })
    expect(mocks.batchDisable.mock.calls[0]![0]).toHaveLength(1000)
    expect(mocks.batchDisable.mock.calls[1]![0]).toEqual([1001])
    expect(mocks.showSuccess).toHaveBeenLastCalledWith('admin.settings.registration.emailBlacklist.disabled:{"count":"1,001"}')
  }, 40000)

  it('keeps only unsubmitted users on mid-batch failure and retries from the checkpoint', async () => {
    const users = Array.from({ length: 1500 }, (_, index) => ({ id: index + 1, email: `u${index}@gmail.com`, username: '' }))
    mocks.findUsers.mockResolvedValue({ items: users, total: users.length })
    mocks.batchDisable
      .mockResolvedValueOnce({ affected: 1000 })
      .mockRejectedValueOnce({ message: 'timeout' })
      .mockResolvedValueOnce({ affected: 500 })

    render(<RegistrationEmailBlacklistEditor />)
    await screen.findByTestId('email-blacklist-summary')
    await click(screen.getByTestId('email-blacklist-check'))
    await waitFor(() => expect(screen.getByTestId('email-blacklist-disable-confirm')).toBeInTheDocument(), { timeout: 15000 })
    await click(screen.getByTestId('email-blacklist-disable-confirm'))

    await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith('timeout'), { timeout: 15000 })
    expect(within(screen.getByTestId('email-blacklist-matched-users')).getAllByRole('listitem')).toHaveLength(500)

    await click(screen.getByTestId('email-blacklist-disable-confirm'))
    await waitFor(() => expect(mocks.batchDisable.mock.calls[2]![0]).toEqual(users.slice(1000).map(user => user.id)), { timeout: 15000 })
    expect(screen.queryByTestId('email-blacklist-matched-users')).not.toBeInTheDocument()
  }, 40000)
})
