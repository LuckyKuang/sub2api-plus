import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ImageTaskSettings from '../ImageTaskSettings'
import { renderWithQuery } from '@/features/admin-advanced/testUtils'

const api = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn(), test: vi.fn(), success: vi.fn(), error: vi.fn(), refresh: vi.fn() }))
vi.mock('@/api/imageTasks', () => ({ getImageTaskSettings: api.get, updateImageTaskSettings: api.update, testImageTaskStorage: api.test }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: object) => unknown) => selector({ showSuccess: api.success, showError: api.error }), { getState: () => ({ showSuccess: api.success, showError: api.error }), subscribe: () => () => {} }) }))
vi.mock('@/lib/imageTaskModes', () => ({ useImageTaskModes: () => ({ refreshImageTaskModes: api.refresh }) }))
vi.mock('@/lib/stepUp', () => ({ useStepUp: () => ({ run: (fn: () => unknown) => fn(), dialog: null }), isStepUpBlocked: () => false, isStepUpCancelled: () => false, stepUpBlockReason: () => '' }))
vi.mock('@/components/auth/TotpStepUpDialog', () => ({ default: () => null }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const snapshot = () => ({
  ordinary_enabled: true, batch_enabled: false, storage_secret_configured: true,
  storage: { reuse_backup_s3: true, bucket: '', prefix: 'images/', append_date_path: false, public_base_url: '', presign_expiry_hours: 24, endpoint: '', region: 'auto', access_key_id: '', force_path_style: false },
})

describe('image task settings requirements', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.get.mockResolvedValue(snapshot())
    api.update.mockImplementation(async payload => ({ ...snapshot(), ...payload }))
  })

  // Success/forbidden side effect: switches persist independently; storage save is separate.
  it('persists each switch immediately and still saves the storage target', async () => {
    renderWithQuery(<ImageTaskSettings />)
    const ordinary = await screen.findByTestId('image-task-ordinary-toggle')
    const batch = screen.getByTestId('image-task-batch-toggle')
    expect(ordinary).toHaveAttribute('aria-checked', 'true')
    expect(batch).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(ordinary)
    fireEvent.click(batch)
    await waitFor(() => expect(api.update).toHaveBeenNthCalledWith(1, { ordinary_enabled: false }))
    await waitFor(() => expect(api.update).toHaveBeenNthCalledWith(2, { batch_enabled: true }))
    expect(ordinary).toHaveAttribute('aria-checked', 'false')
    expect(batch).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByTestId('save-image-task-settings'))
    await waitFor(() => expect(api.update).toHaveBeenLastCalledWith(expect.objectContaining({ ordinary_enabled: false, batch_enabled: true, storage: expect.objectContaining({ reuse_backup_s3: true }) })))
    expect(api.success).toHaveBeenCalledWith('admin.imageTasks.saved')
  })

  // Failure/boundary: only the rejected switch reverts; no success is reported.
  it('reverts only the rejected switch and explains the missing storage target', async () => {
    api.update.mockRejectedValueOnce({ code: 'IMAGE_STORAGE_INCOMPLETE', message: 'incomplete' })
    renderWithQuery(<ImageTaskSettings />)
    const ordinary = await screen.findByTestId('image-task-ordinary-toggle')
    fireEvent.click(ordinary)
    await waitFor(() => expect(api.error).toHaveBeenCalledWith('admin.imageTasks.switches.storageRequired'))
    expect(ordinary).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('image-task-batch-toggle')).toHaveAttribute('aria-checked', 'false')
    expect(api.success).not.toHaveBeenCalled()
  })

  // Concurrency: an older response snapshot must not overwrite the other switch.
  it('does not overwrite the other switch with an older response snapshot', async () => {
    renderWithQuery(<ImageTaskSettings />)
    await screen.findByTestId('image-task-ordinary-toggle')
    let resolveOrdinary!: (value: unknown) => void
    let resolveBatch!: (value: unknown) => void
    api.update.mockImplementationOnce(() => new Promise(resolve => { resolveOrdinary = resolve }))
    api.update.mockImplementationOnce(() => new Promise(resolve => { resolveBatch = resolve }))
    fireEvent.click(screen.getByTestId('image-task-ordinary-toggle'))
    fireEvent.click(screen.getByTestId('image-task-batch-toggle'))
    await act(async () => resolveBatch({ ...snapshot(), ordinary_enabled: false, batch_enabled: true }))
    await act(async () => resolveOrdinary({ ...snapshot(), ordinary_enabled: false, batch_enabled: false }))
    expect(screen.getByTestId('image-task-ordinary-toggle')).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByTestId('image-task-batch-toggle')).toHaveAttribute('aria-checked', 'true')
  })

  // Boundary/forbidden side effect: a switch write excludes storage and serializes the storage save.
  it('keeps storage saves and switch writes from overwriting each other', async () => {
    renderWithQuery(<ImageTaskSettings />)
    const ordinary = await screen.findByTestId('image-task-ordinary-toggle')
    await waitFor(() => expect(ordinary).toHaveAttribute('aria-checked', 'true'))
    let resolveUpdate!: (value: unknown) => void
    api.update.mockImplementationOnce(() => new Promise(resolve => { resolveUpdate = resolve }))
    fireEvent.click(ordinary)
    expect(api.update).toHaveBeenCalledWith({ ordinary_enabled: false })
    expect(screen.getByTestId('save-image-task-settings')).toBeDisabled()
    await act(async () => resolveUpdate({ ...snapshot(), ordinary_enabled: false }))
    await waitFor(() => expect(screen.getByTestId('save-image-task-settings')).toBeEnabled())
    api.update.mockImplementationOnce(() => new Promise(resolve => { resolveUpdate = resolve }))
    fireEvent.click(screen.getByTestId('save-image-task-settings'))
    expect(ordinary).toBeDisabled()
    expect(screen.getByTestId('image-task-batch-toggle')).toBeDisabled()
    await act(async () => resolveUpdate(snapshot()))
  })

  // Failure: a rejected storage save keeps the draft and never reports success.
  it('reports a rejected target change instead of pretending it saved', async () => {
    api.update.mockRejectedValue(new Error('existing image tasks still reference this storage target'))
    renderWithQuery(<ImageTaskSettings />)
    await screen.findByTestId('image-task-ordinary-toggle')
    fireEvent.click(screen.getByTestId('save-image-task-settings'))
    await waitFor(() => expect(api.error).toHaveBeenCalledWith('existing image tasks still reference this storage target'))
    expect(api.success).not.toHaveBeenCalled()
  })
})
