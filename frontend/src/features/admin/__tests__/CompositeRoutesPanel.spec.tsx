import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CompositeRoutesPanel } from '../CompositeRoutesPanel'
import { renderUser } from '@/features/user/__tests__/helpers'

const mocks = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), preview: vi.fn() }))
vi.mock('@/api/admin/groups', () => ({ default: {
  listCompositeRoutes: mocks.list,
  createCompositeRoute: mocks.create,
  updateCompositeRoute: mocks.update,
  deleteCompositeRoute: mocks.remove,
  previewCompositeRoute: mocks.preview,
} }))

const route = {
  id: 4, public_model: 'public-model', match_type: 'exact', target_platform: 'anthropic',
  upstream_model: 'upstream-model', endpoint: 'messages', priority: 10, enabled: true, notes: 'Primary',
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.list.mockResolvedValue([route])
  mocks.create.mockResolvedValue({ ...route, id: 5 })
  mocks.update.mockResolvedValue(route)
  mocks.remove.mockResolvedValue(undefined)
  mocks.preview.mockResolvedValue({ matched: true, route })
})

async function renderPanel(groupId: number | null = 1) {
  return renderUser(<CompositeRoutesPanel groupId={groupId} />)
}

describe('CompositeRoutesPanel requirements', () => {
  it('loads routes for the selected group and renders an empty state only after success', async () => {
    await renderPanel()
    expect(await screen.findByText('public-model')).toBeInTheDocument()
    expect(screen.getByText('anthropic:upstream-model')).toBeInTheDocument()
    expect(screen.getByText('messages')).toBeInTheDocument()
    expect(mocks.list).toHaveBeenCalledWith(1)
    expect(screen.queryByText('No composite routes configured.')).not.toBeInTheDocument()
  })

  it('does not load without a group and disables creation', async () => {
    await renderPanel(null)
    expect(screen.getByRole('button', { name: 'Add route' })).toBeDisabled()
    expect(mocks.list).not.toHaveBeenCalled()
  })

  it('creates a trimmed route and omits a blank upstream model', async () => {
    const u = userEvent.setup()
    await renderPanel()
    await u.click(await screen.findByRole('button', { name: 'Add route' }))
    fireEvent.change(screen.getByLabelText('Public model'), { target: { value: '  alias  ' } })
    fireEvent.change(screen.getByLabelText('Upstream model'), { target: { value: '   ' } })
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: '  note  ' } })
    await u.click(screen.getByRole('button', { name: 'Save route' }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith(1, expect.objectContaining({
      public_model: 'alias', upstream_model: undefined, notes: 'note', match_type: 'exact', target_platform: 'anthropic', endpoint: 'any', priority: 0, enabled: true,
    })))
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Add composite route' })).not.toBeInTheDocument())
  })

  it('edits an existing route and deletes it only after confirmation', async () => {
    const u = userEvent.setup()
    await renderPanel()
    await u.click(await screen.findByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByLabelText('Public model'), { target: { value: 'renamed' } })
    await u.click(screen.getByRole('button', { name: 'Save route' }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(1, 4, expect.objectContaining({ public_model: 'renamed' })))
    await u.click(screen.getByRole('button', { name: 'Delete' }))
    const confirmation = await screen.findByRole('dialog', { name: 'Delete composite route' })
    expect(mocks.remove).not.toHaveBeenCalled()
    await u.click(within(confirmation).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith(1, 4))
  })

  it('previews a trimmed model and exposes the routing decision', async () => {
    const u = userEvent.setup()
    await renderPanel()
    fireEvent.change(screen.getByLabelText('Preview model'), { target: { value: '  public-model  ' } })
    await u.click(screen.getByRole('button', { name: 'Preview' }))
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledWith(1, { model: 'public-model', endpoint: 'any' }))
    expect(await screen.findByText(/"matched": true/)).toBeInTheDocument()
  })

  it('reports list and preview failures without claiming a decision', async () => {
    mocks.list.mockRejectedValue(new Error('routes offline'))
    const first = await renderPanel()
    expect(await screen.findByRole('alert')).toHaveTextContent('routes offline')
    expect(screen.queryByText('No composite routes configured.')).not.toBeInTheDocument()
    first.unmount()

    mocks.list.mockResolvedValue([route])
    mocks.preview.mockRejectedValue(new Error('preview offline'))
    await renderPanel()
    await screen.findByText('public-model')
    fireEvent.change(screen.getByLabelText('Preview model'), { target: { value: 'model' } })
    await userEvent.click(screen.getByRole('button', { name: 'Preview' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('preview offline')
    expect(screen.queryByText(/"matched": true/)).not.toBeInTheDocument()
  })
})
