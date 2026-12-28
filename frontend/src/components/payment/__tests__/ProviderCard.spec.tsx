import { fireEvent, render, screen } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { initI18n } from '@/i18n'
import ProviderCard from '../ProviderCard'
import PaymentProviderList from '../PaymentProviderList'
import type { ProviderInstance } from '@/types/payment'

// Requirement: each provider row reflects its own enabled/refund flags and
// supported methods; actions emit only their own event; disabled providers
// explain why methods cannot be toggled; the list distinguishes loading,
// populated and empty states and maps custom method labels through i18n.
const provider: ProviderInstance = {
  id: 4,
  provider_key: 'easypay',
  name: 'EasyPay',
  config: {},
  supported_types: ['alipay'],
  enabled: true,
  payment_mode: 'qrcode',
  refund_enabled: true,
  allow_user_refund: true,
  limits: '',
  sort_order: 1,
}

const types = [
  { value: 'alipay', label: 'Alipay' },
  { value: 'wxpay', label: 'wxpay' },
]

beforeAll(async () => { await initI18n() })

describe('ProviderCard', () => {
  it('renders provider labels, modes, method selection and emits each toggle/action once', () => {
    const onToggleField = vi.fn()
    const onToggleType = vi.fn()
    const onEdit = vi.fn()
    const onDelete = vi.fn()
    render(
      <ProviderCard
        provider={provider}
        enabled
        availableTypes={types}
        onToggleField={onToggleField}
        onToggleType={onToggleType}
        onEdit={onEdit}
        onDelete={onDelete}
      />,
    )
    expect(screen.getAllByText('EasyPay')).toHaveLength(2)
    expect(screen.getByText(/QR Code/)).toBeInTheDocument()
    const alipay = screen.getByRole('button', { name: 'Alipay' })
    expect(alipay.className).toContain('bg-primary-500')
    const wxpay = screen.getByRole('button', { name: 'wxpay' })
    expect(wxpay).toBeInTheDocument()
    expect(wxpay.className).not.toContain('bg-primary-500')
    fireEvent.click(wxpay)
    expect(onToggleType).toHaveBeenCalledExactlyOnceWith('wxpay')

    const switches = screen.getAllByRole('switch')
    expect(switches).toHaveLength(3)
    expect(switches[0]).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(switches[0])
    fireEvent.click(switches[1])
    fireEvent.click(switches[2])
    expect(onToggleField.mock.calls).toEqual([['enabled'], ['refund_enabled'], ['allow_user_refund']])

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onEdit).toHaveBeenCalledTimes(1)
    expect(onDelete).toHaveBeenCalledTimes(1)
  })

  it('hides user refund and method toggles when disabled and renders fallback mode/key labels', () => {
    const onToggleType = vi.fn()
    render(
      <ProviderCard
        provider={{ ...provider, provider_key: 'custom_gateway', enabled: false, payment_mode: 'redirect', refund_enabled: false, supported_types: 'bad' as never }}
        enabled={false}
        availableTypes={types}
        onToggleType={onToggleType}
        className="custom-card"
      />,
    )
    expect(screen.getByText('custom_gateway')).toBeInTheDocument()
    expect(screen.getByText(/Redirect/)).toBeInTheDocument()
    expect(screen.getAllByRole('switch')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Alipay' })).not.toBeInTheDocument()
    const container = screen.getByTitle('type disabled — Enable at least one payment type above first')
    expect(container.className).toContain('custom-card')
    expect(container.className).toContain('opacity-50')
  })

  it('omits the mode separator when no payment mode is configured', () => {
    render(<ProviderCard provider={{ ...provider, payment_mode: '' }} enabled availableTypes={[]} />)
    expect(screen.queryByText(/·/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument()
  })
})

describe('PaymentProviderList', () => {
  const baseProps = {
    providers: [provider],
    loading: false,
    canCreate: true,
    enabledPaymentTypes: ['easypay'],
    allPaymentTypes: types,
    redirectLabel: 'Redirect',
  }

  it('renders provider rows with enabled method labels and emits refresh, create and row events', () => {
    const onRefresh = vi.fn()
    const onCreate = vi.fn()
    const onToggleField = vi.fn()
    const onToggleType = vi.fn()
    const onEdit = vi.fn()
    const onDelete = vi.fn()
    render(
      <PaymentProviderList
        {...baseProps}
        onRefresh={onRefresh}
        onCreate={onCreate}
        onToggleField={onToggleField}
        onToggleType={onToggleType}
        onEdit={onEdit}
        onDelete={onDelete}
      />,
    )
    expect(screen.getByRole('heading', { name: 'Provider Management' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add Provider' })).toBeEnabled()
    fireEvent.click(screen.getByTitle('Refresh'))
    expect(onRefresh).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getAllByRole('button', { name: 'Add Provider' })[0])
    expect(onCreate).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Alipay' }))
    expect(onToggleType).toHaveBeenCalledWith(provider, 'alipay')
    fireEvent.click(screen.getAllByRole('switch')[0])
    expect(onToggleField).toHaveBeenCalledWith(provider, 'enabled')
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    expect(onEdit).toHaveBeenCalledWith(provider)
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onDelete).toHaveBeenCalledWith(provider)
    expect(screen.getByRole('button', { name: 'WeChat Pay' })).toBeInTheDocument()
  })

  it('shows a loading spinner without rows and a creation hint when no providers exist', () => {
    const { rerender } = render(<PaymentProviderList {...baseProps} providers={[]} loading canCreate={false} />)
    expect(screen.getByTitle('Refresh')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Add Provider' })).toBeDisabled()
    expect(screen.queryByText('Enable at least one payment type above first')).not.toBeInTheDocument()

    rerender(<PaymentProviderList {...baseProps} providers={[]} loading={false} canCreate={false} />)
    expect(screen.getByText('Enable at least one payment type above first')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add Provider' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Add Provider' })[0]).toBeDisabled()
  })

  it('offers provider creation from an empty enabled state', () => {
    const onCreate = vi.fn()
    render(<PaymentProviderList {...baseProps} providers={[]} onCreate={onCreate} />)
    expect(screen.getByText('No provider instances configured')).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: 'Add Provider' })[0])
    expect(onCreate).toHaveBeenCalledTimes(1)
  })
})
