import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AnnouncementReadStatusDialog from '../AnnouncementReadStatusDialog'

const { readStatus, showError } = vi.hoisted(() => ({ readStatus: vi.fn(), showError: vi.fn() }))
vi.mock('../api', async importOriginal => ({
  ...(await importOriginal<typeof import('../api')>()),
  announcementsAPI: { readStatus },
}))
vi.mock('@/stores/app', () => {
  const state = { showError, showSuccess: vi.fn(), showInfo: vi.fn(), showToast: vi.fn() }
  const useAppStore = (selector: (s: typeof state) => unknown) => selector(state)
  Object.assign(useAppStore, { getState: () => state })
  return { useAppStore }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

describe('AnnouncementReadStatusDialog', () => {
  beforeEach(() => {
    readStatus.mockReset()
    showError.mockReset()
  })

  it('closes by aborting active requests and clearing debounced reloads', async () => {
    let activeSignal: AbortSignal | undefined
    readStatus.mockImplementation(async (...args: unknown[]) => {
      activeSignal = (args[4] as { signal?: AbortSignal } | undefined)?.signal
      return new Promise(() => {})
    })
    const onClose = vi.fn()
    const { rerender } = render(<AnnouncementReadStatusDialog show={false} announcementId={1} onClose={onClose} />)
    rerender(<AnnouncementReadStatusDialog show announcementId={1} onClose={onClose} />)
    await waitFor(() => expect(readStatus).toHaveBeenCalledTimes(1))
    expect(activeSignal?.aborted).toBe(false)

    const search = screen.getByPlaceholderText('admin.announcements.searchUsers')
    fireEvent.change(search, { target: { value: 'alice' } })
    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }))

    await waitFor(() => expect(activeSignal?.aborted).toBe(true))
    expect(onClose).toHaveBeenCalledTimes(1)

    await new Promise(resolve => setTimeout(resolve, 350))
    expect(readStatus).toHaveBeenCalledTimes(1)
  })
})
