import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import BulkEditKeysModal from '../BulkEditKeysModal'
import { group, offer, rateQuote } from '@/components/channels/__tests__/catalogFixtures'
import type { Group } from '@/types'

const { bulkUpdate, showSuccess, showError } = vi.hoisted(() => ({
  bulkUpdate: vi.fn(), showSuccess: vi.fn(), showError: vi.fn(),
}))
vi.mock('@/api', () => ({ keysAPI: { bulkUpdate } }))
vi.mock('@/stores/app', () => {
  const state = { showSuccess, showError }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('i18next', () => ({
  default: {
    t: (key: string, params?: unknown) => key + (params ? JSON.stringify(params) : ''),
    resolvedLanguage: 'en', language: 'en', on: vi.fn(), off: vi.fn(),
  },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/components/common/DateTimePicker', () => ({
  DateTimePicker: ({ value, onChange, ...props }: { value?: string; onChange?: (value: string) => void; [key: string]: unknown }) =>
    <input type="datetime-local" data-test="expiration-input" value={value ?? ''} onChange={event => onChange?.(event.target.value)} {...props} />,
}))

const baseProps = {
  show: true,
  selectedKeys: [{ id: 1, name: 'First' }, { id: 2, name: 'Second' }],
  groups: [{ id: 7, name: 'Available group' } as Group],
}

function renderModal(overrides: Record<string, unknown> = {}) {
  return render(<MemoryRouter><BulkEditKeysModal {...baseProps} {...overrides} /></MemoryRouter>)
}
const ready = () => act(async () => { await Promise.resolve() })

const form = () => document.querySelector<HTMLFormElement>('#bulk-edit-keys-form')!
const submit = () => document.querySelector<HTMLButtonElement>('[data-test="submit"]')!
const enable = (name: string) => fireEvent.click(document.querySelector(`[data-test="enable-${name}"]`)!)
function chooseSelect(testId: string, label: string) {
  fireEvent.click(document.querySelector(`[data-test="${testId}"]`)!)
  fireEvent.click(screen.getByRole('option', { name: new RegExp(label) }))
}

beforeEach(() => {
  vi.clearAllMocks()
  bulkUpdate.mockResolvedValue({ succeededIds: [1, 2], failures: [] })
})

describe('BulkEditKeysModal', () => {
  it('requires an explicit field choice and sends only that field', async () => {
    const onUpdated = vi.fn()
    const onClose = vi.fn()
    renderModal({ onUpdated, onClose })
    await ready()
    expect(submit()).toBeDisabled()
    fireEvent.submit(form())
    expect(bulkUpdate).not.toHaveBeenCalled()
    enable('status')
    chooseSelect('status-input', 'keys.disable')
    fireEvent.submit(form())
    await waitFor(() => expect(bulkUpdate).toHaveBeenCalledWith([1, 2], { status: 'inactive' }))
    expect(onUpdated).toHaveBeenCalledWith([1, 2])
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('preserves other fields when changing one window limit, including zero', async () => {
    renderModal()
    await ready()
    enable('rate_limit_1d')
    fireEvent.change(document.querySelector('[data-test="rate_limit_1d-input"]')!, { target: { value: '0' } })
    fireEvent.submit(form())
    await waitFor(() => expect(bulkUpdate).toHaveBeenCalledWith([1, 2], { rate_limit_1d: 0 }))
  })

  it.each(['', '-1', 'not-a-number'])('rejects an invalid selected quota: %s', async value => {
    renderModal()
    await ready()
    enable('quota')
    fireEvent.change(document.querySelector('[data-test="quota-input"]')!, { target: { value } })
    fireEvent.submit(form())
    expect(bulkUpdate).not.toHaveBeenCalled()
    expect(submit()).toBeDisabled()
  })

  it('requires an available group when changing group', async () => {
    renderModal()
    await ready()
    enable('group')
    fireEvent.submit(form())
    expect(bulkUpdate).not.toHaveBeenCalled()
    chooseSelect('group-input', 'Available group')
    fireEvent.submit(form())
    await waitFor(() => expect(bulkUpdate).toHaveBeenCalledWith([1, 2], { group_id: 7 }))
  })

  it('quotes the selected target group with supplier and unit rates before applying a bulk change', async () => {
    const onRetryQuotes = vi.fn()
    const quotedGroups = [group(7, [offer()], {
      platform: 'composite',
      rate_summary: {
        status: 'available', policy_version: 1, as_of: 'now', entries: [{
          platform: 'grok', billing_unit: 'image', default_quote: rateQuote(0.7), rate_min: 0.7, rate_max: 1.4,
          model_count: 2, has_model_exceptions: true,
        }],
      },
    })]
    const view = renderModal({ quotedGroups, onRetryQuotes })
    await ready()
    enable('group')
    chooseSelect('group-input', 'Available group')
    expect(document.querySelector('[data-rate-entry="grok:image"]')!.textContent).toContain('×0.7–×1.4')
    expect(bulkUpdate).not.toHaveBeenCalled()
    view.rerender(<MemoryRouter><BulkEditKeysModal {...baseProps} quotedGroups={quotedGroups} quotesFailed onRetryQuotes={onRetryQuotes} /></MemoryRouter>)
    await ready()
    expect(document.body.textContent).toContain('billingRates.unknown')
    const retry = Array.from(document.querySelectorAll('button')).find(button => button.textContent?.includes('billingRates.retry'))!
    fireEvent.click(retry)
    expect(onRetryQuotes).toHaveBeenCalledTimes(1)
    expect(bulkUpdate).not.toHaveBeenCalled()
  })

  it('clears only an explicitly selected IP list and expiration', async () => {
    renderModal()
    await ready()
    enable('ip_whitelist')
    enable('expiration')
    fireEvent.submit(form())
    expect(bulkUpdate).not.toHaveBeenCalled()
    fireEvent.click(document.querySelector('[data-test="never-expires"]')!)
    fireEvent.submit(form())
    await waitFor(() => expect(bulkUpdate).toHaveBeenCalledWith([1, 2], { ip_whitelist: [], expires_at: '' }))
  })

  it('normalizes IP lines and converts the chosen local date to ISO', async () => {
    renderModal()
    await ready()
    enable('ip_blacklist')
    fireEvent.change(document.querySelector('[data-test="ip_blacklist-input"]')!, { target: { value: ' 192.0.2.1 \n\n 198.51.100.0/24\n' } })
    enable('expiration')
    fireEvent.change(document.querySelector('[data-test="expiration-input"]')!, { target: { value: '2030-01-02T03:04' } })
    fireEvent.submit(form())
    await waitFor(() => expect(bulkUpdate).toHaveBeenCalledWith([1, 2], {
      ip_blacklist: ['192.0.2.1', '198.51.100.0/24'],
      expires_at: new Date('2030-01-02T03:04').toISOString(),
    }))
  })

  it('reports individual failures and retries only failed keys', async () => {
    bulkUpdate.mockResolvedValueOnce({
      succeededIds: [1],
      failures: [{ id: 2, error: { status: 403, message: 'Group access denied' } }],
    }).mockResolvedValueOnce({ succeededIds: [2], failures: [] })
    const onUpdated = vi.fn()
    const onClose = vi.fn()
    const view = renderModal({ onUpdated, onClose })
    await ready()
    enable('quota')
    fireEvent.change(document.querySelector('[data-test="quota-input"]')!, { target: { value: '25.50' } })
    fireEvent.submit(form())
    await waitFor(() => expect(document.body.textContent).toContain('#2 Second: Group access denied'))
    expect(onUpdated).toHaveBeenCalledWith([1])
    expect(onClose).not.toHaveBeenCalled()
    expect(showSuccess).not.toHaveBeenCalled()
    view.rerender(<MemoryRouter><BulkEditKeysModal {...baseProps} selectedKeys={[{ id: 2, name: 'Second' }, { id: 3, name: 'New selection' }]} onUpdated={onUpdated} onClose={onClose} /></MemoryRouter>)
    await ready()
    fireEvent.submit(form())
    await waitFor(() => expect(bulkUpdate).toHaveBeenLastCalledWith([2], { quota: 25.5 }))
    expect(onUpdated).toHaveBeenLastCalledWith([2])
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('prevents duplicate submissions and closing during an update', async () => {
    let finish!: (result: { succeededIds: number[]; failures: [] }) => void
    bulkUpdate.mockReturnValue(new Promise(resolve => { finish = resolve }))
    const onClose = vi.fn()
    renderModal({ onClose })
    await ready()
    enable('status')
    fireEvent.submit(form())
    fireEvent.submit(form())
    expect(bulkUpdate).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
    expect(document.querySelector('fieldset')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'common.cancel' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Close modal' })).not.toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => finish({ succeededIds: [1, 2], failures: [] }))
  })

  it('resets all field choices when reopened for a new selection', async () => {
    const view = renderModal()
    await ready()
    enable('quota')
    fireEvent.change(document.querySelector('[data-test="quota-input"]')!, { target: { value: '12' } })
    view.rerender(<MemoryRouter><BulkEditKeysModal {...baseProps} show={false} /></MemoryRouter>)
    await ready()
    view.rerender(<MemoryRouter><BulkEditKeysModal {...baseProps} show selectedKeys={[{ id: 3, name: 'Third' }]} /></MemoryRouter>)
    await ready()
    await waitFor(() => expect(submit()).toBeDisabled())
    expect(document.querySelector('[data-test="quota-input"]')).toBeNull()
    enable('status')
    fireEvent.submit(form())
    await waitFor(() => expect(bulkUpdate).toHaveBeenCalledWith([3], { status: 'active' }))
  })
})
