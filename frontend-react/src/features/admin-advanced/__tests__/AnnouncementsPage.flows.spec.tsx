import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AnnouncementsPage from '../AnnouncementsPage'
import { renderWithQuery } from '../testUtils'
import { useAppStore } from '@/stores/app'

const api = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), readStatus: vi.fn(), all: vi.fn(), getAll: vi.fn() }))
vi.mock('../api', async importOriginal => ({ ...(await importOriginal<typeof import('../api')>()), announcementsAPI: api, groupsAPI: { all: api.all, getAll: api.getAll } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, values?: Record<string, unknown>) => values && Object.keys(values).length ? `${key}:${JSON.stringify(values)}` : key }) }))

const announcement = (over: Record<string, unknown> = {}) => ({
  id: 1, title: 'Maintenance', content: 'Body', status: 'active', notify_mode: 'popup',
  created_at: '2026-01-01T00:00:00Z', starts_at: '2026-01-01T00:00:00Z', ends_at: null,
  targeting: { any_of: [] }, ...over,
})
const page = (items = [announcement()], extra: Record<string, unknown> = {}) => ({ items, total: items.length, page: 1, page_size: 20, pages: 1, ...extra })
const deferred = <T,>() => { let resolve!: (value: T) => void; let reject!: (error: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
const click = async (el: Element) => { await act(async () => { fireEvent.click(el) }) }
const change = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }) }) }
const chooseOption = async (trigger: Element, name: string | RegExp) => {
  await click(trigger)
  await click(await screen.findByRole('option', { name }))
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  api.list.mockResolvedValue(page())
  api.getAll.mockResolvedValue([])
  api.create.mockResolvedValue(announcement())
  api.update.mockResolvedValue(announcement())
  api.delete.mockResolvedValue({})
})

describe('AnnouncementsPage filters, pagination and failures', () => {
  it('loads with default sorting, applies status/search filters and changes pages', async () => {
    api.list.mockResolvedValue(page([announcement()], { total: 45, pages: 3 }))
    renderWithQuery(<AnnouncementsPage />)
    expect(await screen.findByText('Maintenance')).toBeInTheDocument()
    expect(api.list).toHaveBeenCalledWith(1, expect.any(Number), { status: undefined, search: undefined, sort_by: 'created_at', sort_order: 'desc' }, expect.any(AbortSignal))
    expect(screen.getByText('admin.announcements.targetingSummaryAll')).toBeInTheDocument()
    expect(screen.getByText('admin.announcements.statusLabels.active')).toBeInTheDocument()
    expect(screen.getByText('admin.announcements.notifyModeLabels.popup')).toBeInTheDocument()
    expect(screen.getByText('admin.announcements.timeNever')).toBeInTheDocument()

    const search = screen.getByPlaceholderText('admin.announcements.searchAnnouncements')
    await change(search, 'maint')
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 320)) })
    expect(api.list).toHaveBeenLastCalledWith(1, expect.any(Number), expect.objectContaining({ search: 'maint' }), expect.any(AbortSignal))

    const statusSelect = screen.getAllByRole('combobox')[0]!
    await chooseOption(statusSelect, 'admin.announcements.statusLabels.draft')
    expect(api.list).toHaveBeenLastCalledWith(1, expect.any(Number), expect.objectContaining({ status: 'draft' }), expect.any(AbortSignal))

    // Pagination: page 2 request and header pagination total updates.
    await click(screen.getAllByRole('button', { name: /pagination\.goToPage.*"page":2/ })[0]!)
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith(2, expect.any(Number), expect.objectContaining({ status: 'draft' }), expect.any(AbortSignal)))
  })

  it('ignores stale list responses after a newer request starts', async () => {
    const first = deferred<ReturnType<typeof page>>()
    const second = deferred<ReturnType<typeof page>>()
    api.list.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    renderWithQuery(<AnnouncementsPage />)
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(1))
    const statusSelect = screen.getAllByRole('combobox')[0]!
    await chooseOption(statusSelect, 'admin.announcements.statusLabels.archived')
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2))
    await act(async () => second.resolve(page([announcement({ id: 2, title: 'Fresh' })])))
    expect(await screen.findByText('Fresh')).toBeInTheDocument()
    await act(async () => first.resolve(page([announcement({ id: 3, title: 'Stale' })])))
    expect(screen.queryByText('Stale')).toBeNull()
    expect(screen.getByText('Fresh')).toBeInTheDocument()
  })

  it('surfaces server load errors and retries through the refresh button', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    api.list.mockRejectedValueOnce({ response: { data: { detail: 'list denied' } } })
    renderWithQuery(<AnnouncementsPage />)
    await waitFor(() => expect(error).toHaveBeenCalledWith('list denied'))
    api.list.mockResolvedValue(page())
    await click(screen.getByTitle('common.refresh'))
    expect(await screen.findByText('Maintenance')).toBeInTheDocument()
  })
})

describe('AnnouncementsPage mutations', () => {
  it('creates an announcement with selected status and notify mode and reloads the list', async () => {
    const success = vi.spyOn(useAppStore.getState(), 'showSuccess')
    renderWithQuery(<AnnouncementsPage />)
    await screen.findByText('Maintenance')
    await click(screen.getByRole('button', { name: /admin.announcements.createAnnouncement/ }))
    const dialog = screen.getByRole('dialog', { name: 'admin.announcements.createAnnouncement' })
    const inputs = dialog.querySelectorAll('input[type="text"]')
    await change(inputs[0]!, 'New notice')
    await change(dialog.querySelector('textarea')!, 'New body')
    const selects = dialog.querySelectorAll('.select-trigger')
    await chooseOption(selects[0]!, 'admin.announcements.statusLabels.active')
    await chooseOption(selects[1]!, 'admin.announcements.notifyModeLabels.popup')
    await click(screen.getByTestId('announcement-save'))
    await waitFor(() => expect(api.create).toHaveBeenCalledWith({
      title: 'New notice', content: 'New body', status: 'active', notify_mode: 'popup', targeting: { any_of: [] },
      starts_at: undefined, ends_at: undefined,
    }))
    expect(success).toHaveBeenCalledWith('common.success')
    expect(api.list).toHaveBeenCalledTimes(2)
  })

  it('reports create failures without closing the dialog and allows a retry', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    api.create.mockRejectedValueOnce({ response: { data: { detail: 'create denied' } } })
    renderWithQuery(<AnnouncementsPage />)
    await screen.findByText('Maintenance')
    await click(screen.getByRole('button', { name: /admin.announcements.createAnnouncement/ }))
    const dialog = screen.getByRole('dialog', { name: 'admin.announcements.createAnnouncement' })
    await change(dialog.querySelectorAll('input[type="text"]')[0]!, 'Retry notice')
    await change(dialog.querySelector('textarea')!, 'Body')
    await click(screen.getByTestId('announcement-save'))
    await waitFor(() => expect(error).toHaveBeenCalledWith('create denied'))
    expect(screen.getByRole('dialog', { name: 'admin.announcements.createAnnouncement' })).toBeInTheDocument()
    api.create.mockResolvedValueOnce(announcement())
    await click(screen.getByTestId('announcement-save'))
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('dialog', { name: 'admin.announcements.createAnnouncement' })).toBeNull()
  })

  it('sends only changed fields when editing and handles update failure', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    api.update.mockRejectedValueOnce({ response: { data: { detail: 'update denied' } } })
    renderWithQuery(<AnnouncementsPage />)
    await screen.findByText('Maintenance')
    await click(screen.getByTitle('common.edit'))
    const dialog = screen.getByRole('dialog', { name: 'admin.announcements.editAnnouncement' })
    const title = dialog.querySelectorAll('input[type="text"]')[0]!
    expect(title).toHaveValue('Maintenance')
    await change(title, 'Maintenance updated')
    await click(screen.getByTestId('announcement-save'))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(1, { title: 'Maintenance updated' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith('update denied'))
    expect(screen.getByRole('dialog', { name: 'admin.announcements.editAnnouncement' })).toBeInTheDocument()
  })

  it('confirms, cancels and deletes announcements with error reporting', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const success = vi.spyOn(useAppStore.getState(), 'showSuccess')
    renderWithQuery(<AnnouncementsPage />)
    await screen.findByText('Maintenance')
    await click(screen.getByRole('button', { name: 'common.more' }))
    await click(await screen.findByRole('menuitem', { name: /common.delete/ }))
    expect(screen.getByText('admin.announcements.deleteConfirm')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(api.delete).not.toHaveBeenCalled()
    await click(screen.getByRole('button', { name: 'common.more' }))
    await click(await screen.findByRole('menuitem', { name: /common.delete/ }))
    await click(screen.getAllByRole('button', { name: 'common.delete' }).at(-1)!)
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith(1))
    expect(success).toHaveBeenCalledWith('common.success')
    api.delete.mockRejectedValueOnce({ response: { data: { detail: 'delete denied' } } })
    await click(screen.getByRole('button', { name: 'common.more' }))
    await click(await screen.findByRole('menuitem', { name: /common.delete/ }))
    await click(screen.getAllByRole('button', { name: 'common.delete' }).at(-1)!)
    await waitFor(() => expect(error).toHaveBeenCalledWith('delete denied'))
  })
})
