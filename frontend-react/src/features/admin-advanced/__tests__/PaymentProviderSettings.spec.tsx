import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import PaymentProviderSettings from '../settings/PaymentProviderSettings'
import { renderWithQuery } from '../testUtils'

const request = vi.hoisted(() => vi.fn())
const get = vi.hoisted(() => vi.fn())
vi.mock('@/api/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/api/client')>()), apiClient: { request, get } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const provider = { id: 1, provider_key: 'alipay', name: 'Official', config: { appId: 'app', privateKey: 'secret', future: 'retained' }, supported_types: ['alipay'], enabled: true, payment_mode: '', refund_enabled: true, allow_user_refund: false, limits: '', sort_order: 0 }

describe('payment provider requirements', () => {
  beforeEach(() => { vi.clearAllMocks(); get.mockResolvedValue({ data: [provider] }); request.mockImplementation(async () => ({ data: provider })) })
  // Success/side effect: opening the editor does not write; saving uses provider ownership only.
  it('renders schema-driven credentials and saves to the provider endpoint', async () => {
    renderWithQuery(<PaymentProviderSettings enabledTypes={['alipay']} />)
    fireEvent.click(await screen.findByText('common.edit'))
    expect(request).not.toHaveBeenCalled()
    const appId = screen.getByLabelText('App ID')
    fireEvent.change(appId, { target: { value: 'changed' } })
    fireEvent.click(screen.getByText('common.save'))
    await waitFor(() => expect(request).toHaveBeenCalledWith(expect.objectContaining({ url: '/admin/payment/providers/1', method: 'put', data: expect.objectContaining({ config: expect.objectContaining({ appId: 'changed', future: 'retained' }) }) })))
    expect(request).not.toHaveBeenCalledWith(expect.objectContaining({ url: '/admin/settings' }))
  })
  // Boundary/success: provider key is immutable after creation.
  it('locks the provider key when editing', async () => {
    renderWithQuery(<PaymentProviderSettings />)
    fireEvent.click(await screen.findByText('common.edit'))
    expect(screen.getByRole('combobox', { name: 'admin.settings.payment.providerKey' })).toHaveAttribute('aria-disabled', 'true')
  })
  // Boundary/side effect: delete is confirmed and cancel does not write.
  it('cancels provider deletion without a request', async () => {
    renderWithQuery(<PaymentProviderSettings />)
    fireEvent.click(await screen.findByText('common.delete'))
    expect(request).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('common.cancel'))
    expect(request).not.toHaveBeenCalled()
  })
})
