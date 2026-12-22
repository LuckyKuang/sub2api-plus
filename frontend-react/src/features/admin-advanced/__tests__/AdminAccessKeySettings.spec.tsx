import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { apiClient } from '@/api/client'
import { useAppStore } from '@/stores/app'
import { renderUser } from '@/features/user/__tests__/helpers'
import { AdminAccessKeySettings } from '../settings/AdminAccessKeySettings'

vi.mock('../stepUp', () => ({
  useStepUp: () => ({ run: async (action: () => Promise<unknown>) => action(), dialog: null }),
  reportStepUpError: () => false,
  errorMessage: (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback,
}))

const policy = { rules: [{ permissions: ['accounts_read'], group_ids: [], all_groups: false, include_ungrouped: false, account_types: [], platforms: [] }], global_permissions: [] }
const key = {
  id: 'key/1', name: 'Automation', description: 'CI', enabled: true, expires_at: null,
  allowed_ips: ['127.0.0.1'], policy, revoked_at: null, key_prefix: 'sk-admin',
}

beforeEach(() => {
  vi.restoreAllMocks()
  useAppStore.getState().clearAllToasts()
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { items: [key], permissions: [] } })
  vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { key: 'sk-secret', item: { ...key, id: 'new-key' } } })
  vi.spyOn(apiClient, 'put').mockResolvedValue({ data: key })
  vi.spyOn(apiClient, 'delete').mockResolvedValue({ data: undefined })
})

async function renderKeys() {
  return renderUser(<AdminAccessKeySettings />, '/', client => {
    client.setQueryData(['admin-access-keys'], { items: [key], permissions: [] })
  })
}

describe('AdminAccessKeySettings requirements', () => {
  it('lists keys and creates a scoped key with normalized IPs and a one-time secret', async () => {
    const u = userEvent.setup()
    await renderKeys()
    expect(await screen.findByText('Automation')).toBeInTheDocument()
    expect(screen.getByText('sk-admin · Enabled')).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Create administrator key' }))
    const dialog = await screen.findByRole('dialog')
    await u.type(within(dialog).getByLabelText('Name'), '  New key  ')
    await u.type(within(dialog).getByLabelText('Allowed IPs / CIDRs (one per line; empty allows any IP)'), ' 127.0.0.1, 10.0.0.0/8\n')
    await u.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(apiClient.post).toHaveBeenCalled())
    expect(apiClient.post).toHaveBeenCalledWith('/admin/settings/admin-api-keys', expect.objectContaining({
      name: 'New key', allowed_ips: ['127.0.0.1', '10.0.0.0/8'], enabled: true, confirm_full_access: false,
      policy: expect.objectContaining({ rules: expect.any(Array) }),
    }))
    expect(await screen.findByDisplayValue('sk-secret')).toBeInTheDocument()
    expect(screen.getByText('The full key is shown only once. Copy and save it before closing.')).toBeInTheDocument()
  })

  it('omits an unchanged expiration and sends an ISO value only for a changed expiration', async () => {
    const u = userEvent.setup()
    await renderKeys()
    await u.click(await screen.findByRole('button', { name: 'Edit' }))
    let dialog = await screen.findByRole('dialog')
    await u.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(apiClient.put).toHaveBeenCalled())
    expect(vi.mocked(apiClient.put).mock.calls[0][1]).not.toHaveProperty('expires_at')
    await u.click(screen.getByRole('button', { name: 'Edit' }))
    dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Expiration (local time; leave empty for no expiration)'), { target: { value: '2027-01-02T03:04' } })
    await u.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(apiClient.put).toHaveBeenCalledTimes(2))
    expect(vi.mocked(apiClient.put).mock.calls[1][1]).toHaveProperty('expires_at', new Date('2027-01-02T03:04').toISOString())
  })

  it('blocks malformed policy JSON and recovers after valid JSON is entered', async () => {
    const u = userEvent.setup()
    await renderKeys()
    await u.click(await screen.findByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog')
    const policyInput = within(dialog).getByLabelText('Permission policy')
    const save = within(dialog).getByRole('button', { name: 'Save' })
    fireEvent.change(policyInput, { target: { value: '{broken' } })
    expect(save).toBeDisabled()
    expect(policyInput).toHaveAttribute('aria-invalid', 'true')
    fireEvent.change(policyInput, { target: { value: JSON.stringify(policy) } })
    expect(save).toBeEnabled()
    await u.click(save)
    await waitFor(() => expect(apiClient.put).toHaveBeenCalledWith('/admin/settings/admin-api-keys/key%2F1', expect.objectContaining({ policy })))
  })

  it('requires the exact full-access phrase before enabling legacy full access', async () => {
    const u = userEvent.setup()
    await renderKeys()
    await u.click(await screen.findByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog')
    await u.click(within(dialog).getByLabelText('Full access (legacy administrator key compatibility)'))
    const confirmation = await screen.findByRole('dialog', { name: 'Confirm full access' })
    const confirm = within(confirmation).getByRole('button', { name: 'Confirm full access' })
    expect(confirm).toBeDisabled()
    await u.type(within(confirmation).getByLabelText('ENABLE FULL ACCESS'), 'enable full access')
    expect(confirm).toBeDisabled()
    await u.clear(within(confirmation).getByLabelText('ENABLE FULL ACCESS'))
    await u.type(within(confirmation).getByLabelText('ENABLE FULL ACCESS'), 'ENABLE FULL ACCESS')
    expect(confirm).toBeEnabled()
    await u.click(confirm)
    await waitFor(() => expect(within(dialog).getByLabelText('Full access (legacy administrator key compatibility)')).toBeChecked())
    await u.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(apiClient.put).toHaveBeenCalledWith('/admin/settings/admin-api-keys/key%2F1', expect.objectContaining({ confirm_full_access: true, policy: expect.objectContaining({ full_access: true }) })))
  })

  it('rotates a key, replaces the cached item, and displays the new secret', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ data: { key: 'sk-secret', item: { ...key, id: 'new-key', name: 'Rotated key', key_prefix: 'sk-new' } } })
    const u = userEvent.setup()
    await renderKeys()
    await u.click(await screen.findByRole('button', { name: 'Rotate' }))
    const confirmation = await screen.findByRole('dialog')
    await u.click(within(confirmation).getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/admin/settings/admin-api-keys/key%2F1/rotate'))
    expect(await screen.findByDisplayValue('sk-secret')).toBeInTheDocument()
    expect(screen.getByText('Rotated key')).toBeInTheDocument()
    expect(screen.getByText('sk-new · Enabled')).toBeInTheDocument()
  })

  it('revokes locally after the server accepts and only permits record deletion after revocation', async () => {
    const u = userEvent.setup()
    await renderKeys()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled()
    await u.click(screen.getByRole('button', { name: 'Permanently revoke' }))
    let confirmation = await screen.findByRole('dialog')
    await u.click(within(confirmation).getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(apiClient.delete).toHaveBeenCalledWith('/admin/settings/admin-api-keys/key%2F1'))
    expect(await screen.findByText('sk-admin · Revoked')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Rotate' })).toBeDisabled()
    await u.click(screen.getByRole('button', { name: 'Delete' }))
    confirmation = await screen.findByRole('dialog')
    await u.click(within(confirmation).getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(apiClient.delete).toHaveBeenCalledWith('/admin/settings/admin-api-keys/key%2F1/record'))
  })

  it('reports failed writes without showing a secret or claiming success', async () => {
    vi.mocked(apiClient.post).mockRejectedValue(new Error('write denied'))
    const toast = vi.spyOn(useAppStore.getState(), 'showToast')
    const u = userEvent.setup()
    await renderKeys()
    await u.click(await screen.findByRole('button', { name: 'Create administrator key' }))
    const dialog = await screen.findByRole('dialog')
    await u.type(within(dialog).getByLabelText('Name'), 'Rejected')
    await u.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', 'write denied'))
    expect(dialog).toBeInTheDocument()
    expect(screen.queryByDisplayValue('sk-secret')).not.toBeInTheDocument()
  })
})
