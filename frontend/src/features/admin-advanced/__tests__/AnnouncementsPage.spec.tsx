import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import AnnouncementsPage from '../AnnouncementsPage'
import { renderWithQuery } from '../testUtils'

const api = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), readStatus: vi.fn(), all: vi.fn() }))
vi.mock('../api', async importOriginal => ({ ...(await importOriginal<typeof import('../api')>()), announcementsAPI: api, groupsAPI: { all: api.all, getAll: api.all } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, values?: Record<string, unknown>) => values?.groups === undefined ? key : `${key}:${values.groups}` }) }))
const announcement = { id: 1, title: 'Maintenance', content: 'Notice', status: 'active', notify_mode: 'popup', created_at: '2026-01-01T00:00:00Z', starts_at: '2026-01-01T00:00:00Z', targeting: { any_of: [] } }

describe('AnnouncementsPage requirements', () => {
  beforeEach(() => {
    vi.clearAllMocks(); api.list.mockResolvedValue({ items: [announcement], total: 1, page: 1, page_size: 20, pages: 1 }); api.all.mockResolvedValue([])
    api.readStatus.mockResolvedValue({ items: [{ user_id: 4, username: 'user', email: 'u@example.test', balance: 1, eligible: true, read_at: null }], total: 1, page: 1, page_size: 20, pages: 1 })
  })
  // Success/failure: read state distinguishes unread from read and never mutates state while viewing.
  async function openReadStatus() {
    fireEvent.click(await screen.findByRole('button', { name: 'common.more' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: /admin.announcements.readStatus/ }))
  }
  it('shows unread/read state without issuing a write', async () => {
    renderWithQuery(<AnnouncementsPage />)
    await screen.findByText('Maintenance')
    await openReadStatus()
    expect(await screen.findByText('admin.announcements.unread')).toBeInTheDocument()
    expect(api.readStatus).toHaveBeenCalledWith(1, 1, 20, expect.objectContaining({ sort_by: 'email' }), expect.any(AbortSignal))
    expect(api.update).not.toHaveBeenCalled(); expect(api.create).not.toHaveBeenCalled()
  })
  // Side effect: closing and reopening resets the read-status search and returns to page one.
  it('resets read-status search and pagination on reopen', async () => {
    renderWithQuery(<AnnouncementsPage />)
    await screen.findByText('Maintenance')
    await openReadStatus()
    const search = await screen.findByPlaceholderText('admin.announcements.searchUsers')
    fireEvent.change(search, { target: { value: 'old query' } })
    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }))
    await waitFor(() => expect(screen.queryByPlaceholderText('admin.announcements.searchUsers')).toBeNull())
    await openReadStatus()
    await waitFor(() => expect(screen.getByPlaceholderText('admin.announcements.searchUsers')).toHaveValue(''))
  })
  // Success/boundary: update payload distinguishes unchanged, set, and explicit clear (0) timestamps.
  it('sends zero when clearing an existing start time', async () => {
    renderWithQuery(<AnnouncementsPage />)
    await screen.findByText('Maintenance')
    fireEvent.click(screen.getByTitle('common.edit'))
    const start = screen.getByRole('button', { name: 'admin.announcements.form.startsAt' })
    fireEvent.click(start)
    fireEvent.click(await screen.findByRole('button', { name: 'common.clear' }))
    fireEvent.click(screen.getByTestId('announcement-save'))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(1, { starts_at: 0 }))
  })
})
