import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { authAPI } from '@/api/auth'
import { useAppStore } from '@/stores/app'
import KeysPage from '../KeysPage'
import { renderUser, testKey, testSettings } from './helpers'

const mocks = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn(), getById: vi.fn(), bulkUpdate: vi.fn(), remove: vi.fn(), usage: vi.fn(), groups: vi.fn(), rates: vi.fn(), native: vi.fn(), quotes: vi.fn(), settings: vi.fn() }))
vi.mock('@/api/keys', () => ({ keysAPI: { list: mocks.list, create: mocks.create, update: mocks.update, getById: mocks.getById, bulkUpdate: mocks.bulkUpdate, delete: mocks.remove, toggleStatus: mocks.update } }))
vi.mock('@/api/usage', () => ({ usageAPI: { getDashboardApiKeysUsage: mocks.usage } }))
vi.mock('@/api/groups', () => ({ default: { getAvailable: mocks.groups, getUserGroupRates: mocks.rates }, userGroupsAPI: { getAvailable: mocks.groups, getUserGroupRates: mocks.rates } }))
vi.mock('@/api/channels', async importOriginal => ({ ...await importOriginal<typeof import('@/api/channels')>(), getKeyQuotes: mocks.quotes }))
vi.mock('@/api/auth', async importOriginal => ({ ...await importOriginal<typeof import('@/api/auth')>(), getPublicSettings: mocks.settings }))
vi.mock('@/api/keyTest', async importOriginal => ({ ...await importOriginal<typeof import('@/api/keyTest')>(), fetchNativeAccess: mocks.native }))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.list.mockResolvedValue({ items: [testKey], total: 1, page: 1, page_size: 20, pages: 1 })
  mocks.create.mockResolvedValue({ ...testKey, id: 2, key: 'sk-new' })
  mocks.update.mockResolvedValue(testKey)
  mocks.getById.mockResolvedValue(testKey)
  mocks.bulkUpdate.mockResolvedValue({ succeededIds: [1], failures: [] })
  mocks.remove.mockResolvedValue({ message: 'deleted' })
  mocks.usage.mockResolvedValue({ stats: { 1: { api_key_id: 1, today_actual_cost: 1.25, total_actual_cost: 5 } } })
  mocks.groups.mockResolvedValue([{ id: 2, name: 'Standard', platform: 'openai', rate_multiplier: 1, subscription_type: 'standard' }])
  mocks.rates.mockResolvedValue({ 2: 0.8 })
  mocks.quotes.mockResolvedValue({ user_rate_status: 'ok', groups: [] })
  mocks.settings.mockResolvedValue(testSettings)
  mocks.native.mockResolvedValue({ endpoints: ['/v1/responses', '/v1/chat/completions'], conversion_endpoints: ['/v1/responses', '/v1/chat/completions'], models: [{ name: 'gpt-test', platform: 'openai', endpoints: ['/v1/chat/completions'], conversion_endpoints: ['/v1/responses', '/v1/chat/completions'] }] })
  vi.spyOn(authAPI, 'getPublicSettings').mockResolvedValue(testSettings)
  vi.stubGlobal('fetch', vi.fn())
})

async function openEdit(user = userEvent.setup()) {
  const row = (await screen.findByText('Primary')).closest('tr') as HTMLElement
  await user.click(within(row).getByRole('button', { name: 'More' }))
  await user.click(await screen.findByRole('menuitem', { name: 'Edit' }))
  return user
}

describe('KeysPage (1:1 legacy view)', () => {
  it('loads the key list with server sorting and keeps the key value masked', async () => {
    await renderUser(<KeysPage />)
    const row = (await screen.findByText('Primary')).closest('tr')!
    expect(mocks.list).toHaveBeenCalledWith(1, 20, expect.objectContaining({ sort_by: 'name', sort_order: 'asc' }), expect.anything())
    const headings = Array.from(row.closest('table')!.querySelectorAll('thead th'), th => th.textContent?.trim())
    expect(headings[1]).toMatch(/^Name/)
    expect(headings[2]).toBe('API Key')
    expect(row.cells[1]).toHaveTextContent('Primary')
    expect(row.cells[2]).not.toHaveTextContent(testKey.key)
    expect(row).toHaveTextContent('sk-tes...cret')
  })

  it('creates a key with the chosen group and refreshes the authorized list', async () => {
    const u = userEvent.setup()
    const { baseElement } = await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    await u.click(screen.getByRole('button', { name: 'Create API Key' }))
    const dialog = within(screen.getByRole('dialog'))
    const nameInput = baseElement.querySelector('[data-tour="key-form-name"]') as HTMLInputElement
    await u.type(nameInput, 'Created key')
    fireEvent.click(baseElement.querySelector('[data-tour="key-form-provider"] input[value="openai"]') as HTMLElement)
    await new Promise(resolve => setTimeout(resolve, 30))
    fireEvent.click(baseElement.querySelector('#key-form-group') as HTMLElement)
    const option = await screen.findByRole('option', { name: /Standard/ })
    fireEvent.click(option)
    await u.click(dialog.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    expect(mocks.create).toHaveBeenCalledWith(
      'Created key', 2, undefined, [], [], 0, undefined,
      { rate_limit_5h: 0, rate_limit_1d: 0, rate_limit_7d: 0 },
      { conversion_enabled: false, default_client: '', default_endpoint: '' },
      undefined,
    )
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2))
    expect(await screen.findByRole('dialog')).toHaveTextContent('sk-new')
  })

  it('keeps the create dialog open and shows the exact quota error without a created secret', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    mocks.create.mockRejectedValue({ message: 'Insufficient quota' })
    const u = userEvent.setup()
    const { baseElement } = await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    await u.click(screen.getByRole('button', { name: 'Create API Key' }))
    await u.type(baseElement.querySelector('[data-tour="key-form-name"]') as HTMLInputElement, 'Duplicate')
    fireEvent.click(baseElement.querySelector('[data-tour="key-form-provider"] input[value="openai"]') as HTMLElement)
    await new Promise(resolve => setTimeout(resolve, 30))
    fireEvent.click(baseElement.querySelector('#key-form-group') as HTMLElement)
    fireEvent.click(await screen.findByRole('option', { name: /Standard/ }))
    await u.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(error).toHaveBeenCalledWith('Insufficient quota')
    expect(screen.queryByText('sk-new')).not.toBeInTheDocument()
    expect(mocks.list).toHaveBeenCalledTimes(1)
  })

  it('does not submit an empty key name', async () => {
    const u = userEvent.setup()
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    await u.click(screen.getByRole('button', { name: 'Create API Key' }))
    await u.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Create' }))
    expect(mocks.create).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('disables create while pending and re-enables it after the secret is returned', async () => {
    let resolveCreate!: (value: unknown) => void
    mocks.create.mockReturnValue(new Promise(resolve => { resolveCreate = resolve }))
    const u = userEvent.setup()
    const { baseElement } = await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    await u.click(screen.getByRole('button', { name: 'Create API Key' }))
    await u.type(baseElement.querySelector('[data-tour="key-form-name"]') as HTMLInputElement, 'Pending key')
    fireEvent.click(baseElement.querySelector('[data-tour="key-form-provider"] input[value="openai"]') as HTMLElement)
    await new Promise(resolve => setTimeout(resolve, 30))
    fireEvent.click(baseElement.querySelector('#key-form-group') as HTMLElement)
    fireEvent.click(await screen.findByRole('option', { name: /Standard/ }))
    const create = within(screen.getByRole('dialog')).getByRole('button', { name: 'Create' })
    await u.click(create)
    expect(create).toBeDisabled()
    await act(async () => resolveCreate({ ...testKey, id: 2, key: 'sk-pending' }))
    expect(await screen.findByRole('dialog')).toHaveTextContent('sk-pending')
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' })).toBeEnabled()
  })

  it('requires a group before submitting', async () => {
    const u = userEvent.setup()
    const { baseElement } = await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    await u.click(screen.getByRole('button', { name: 'Create API Key' }))
    await u.type(baseElement.querySelector('[data-tour="key-form-name"]') as HTMLInputElement, 'No group')
    await u.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(mocks.create).not.toHaveBeenCalled())
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('searches after the debounce and reloads from the first page', async () => {
    const u = userEvent.setup()
    const { baseElement } = await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    const input = baseElement.querySelector('.keys-search-field input') as HTMLInputElement
    await u.type(input, 'new-filter')
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ search: 'new-filter' }), expect.anything()), { timeout: 2000 })
  })

  it('changes a key group through the inline selector', async () => {
    mocks.groups.mockResolvedValue([
      { id: 2, name: 'Standard', platform: 'openai', rate_multiplier: 1, subscription_type: 'standard' },
      { id: 3, name: 'Extra', platform: 'openai', rate_multiplier: 1.5, subscription_type: 'standard' },
    ])
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    fireEvent.click(screen.getByTitle('Click to change group'))
    await waitFor(() => expect(document.querySelector('[data-test="key-inline-group-selector"]')).toBeTruthy())
    const portal = document.querySelector('[data-test="key-inline-group-selector"]') as HTMLElement
    const option = Array.from(portal.querySelectorAll('button')).find(button => button.textContent?.includes('Extra'))!
    fireEvent.click(option)
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(1, { group_id: 3 }))
  })

  it('bulk edits the selected key through one bounded request', async () => {
    const u = userEvent.setup()
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    await u.click(screen.getByRole('checkbox', { name: 'Select key Primary' }))
    await u.click(screen.getByRole('button', { name: 'Bulk Edit' }))
    const dialog = within(screen.getByRole('dialog'))
    await u.click(dialog.getByRole('checkbox', { name: 'Status' }))
    await u.click(dialog.getByRole('button', { name: 'Apply to 1 keys' }))
    await waitFor(() => expect(mocks.bulkUpdate).toHaveBeenCalledWith([1], expect.objectContaining({ status: 'active' })))
  })

  it('edits IP restriction lists and clears them only after a confirmed save', async () => {
    mocks.list.mockResolvedValue({ items: [{ ...testKey, ip_whitelist: ['192.0.2.5'], ip_blacklist: ['198.51.100.8'] }], total: 1, page: 1, page_size: 20, pages: 1 })
    const u = userEvent.setup()
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    await u.click(screen.getByRole('button', { name: 'More' }))
    await u.click(await screen.findByRole('menuitem', { name: 'Edit' }))
    const dialog = screen.getByRole('dialog')
    const switches = within(dialog).getAllByRole('switch')
    expect(switches[0]).toHaveAttribute('aria-checked', 'true')
    const textareas = dialog.querySelectorAll('textarea')
    expect(textareas[0]).toHaveValue('192.0.2.5')
    expect(textareas[1]).toHaveValue('198.51.100.8')
    await u.click(switches[0])
    expect(dialog.querySelectorAll('textarea')).toHaveLength(0)
    expect(mocks.update).not.toHaveBeenCalled()
    await u.click(within(dialog).getByRole('button', { name: 'Update' }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(1, expect.objectContaining({ ip_whitelist: [], ip_blacklist: [] })))
  })

  it('opens a key test modal and sends exactly one selected-model request', async () => {
    const u = userEvent.setup()
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: 'hello from model' } }] }), { status: 200, headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'req-1' } }))
    // Endpoint latency probes also use fetch; count only model requests here.
    const modelRequests = () => vi.mocked(fetch).mock.calls.filter(call => !String(call[0]).endsWith('/health'))
    await renderUser(<KeysPage />)
    const row = (await screen.findByText('Primary')).closest('tr')!
    await screen.findByTestId('keys-endpoint-bar')
    await u.click(within(row).getByTestId('test-key-action'))
    expect(modelRequests()).toHaveLength(0)
    await screen.findByTestId('key-test-endpoint')
    await u.click(screen.getByTestId('key-test-start'))
    expect(await screen.findByTestId('key-test-result')).toHaveTextContent('Test passed')
    expect(screen.getByTestId('key-test-output-text')).toHaveTextContent('hello from model')
    expect(modelRequests()).toHaveLength(1)
    expect(modelRequests()[0]![0]).toBe('https://api.example.com/v1/chat/completions')
    expect(JSON.parse(String(modelRequests()[0]![1]?.body))).toEqual(expect.objectContaining({ model: 'gpt-test', stream: false }))
  })

  it('keeps the key and confirmation dialog visible when deletion is forbidden', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const success = vi.spyOn(useAppStore.getState(), 'showSuccess')
    mocks.remove.mockRejectedValueOnce({ message: 'You cannot delete this key' })
    const u = userEvent.setup()
    await renderUser(<KeysPage />)
    await screen.findByText('Primary')
    await u.click(screen.getByRole('button', { name: 'More' }))
    await u.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    const dialog = screen.getByRole('dialog')
    expect(mocks.remove).not.toHaveBeenCalled()
    await u.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith('You cannot delete this key'))
    expect(dialog).toBeInTheDocument()
    expect(screen.getByText('Primary')).toBeInTheDocument()
    expect(mocks.list).toHaveBeenCalledTimes(1)
    expect(success).not.toHaveBeenCalled()
  })

  it('preserves the current status and does not refresh after a forbidden status change', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    const success = vi.spyOn(useAppStore.getState(), 'showSuccess')
    mocks.update.mockRejectedValueOnce(new Error('forbidden'))
    const u = userEvent.setup()
    await renderUser(<KeysPage />)
    const row = (await screen.findByText('Primary')).closest('tr')!
    await u.click(within(row).getByRole('button', { name: 'More' }))
    await u.click(await screen.findByRole('menuitem', { name: 'Disable' }))
    await waitFor(() => expect(error).toHaveBeenCalled())
    expect(mocks.update).toHaveBeenCalledWith(1, 'inactive')
    expect(row).toHaveTextContent('Active')
    expect(mocks.list).toHaveBeenCalledTimes(1)
    expect(success).not.toHaveBeenCalled()
  })

  it('keeps the headers and create hint when the table is empty', async () => {
    mocks.list.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20, pages: 0 })
    await renderUser(<KeysPage />)
    await screen.findByText('No API keys yet')
    expect(screen.getByRole('columnheader', { name: 'Created' })).toBeInTheDocument()
    expect(screen.getByText('Create your first API key to get started with the API.')).toBeVisible()
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('reports list failure without loading usage or offering stale records', async () => {
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    mocks.list.mockRejectedValueOnce(new Error('offline'))
    await renderUser(<KeysPage />)
    await waitFor(() => expect(error).toHaveBeenCalledWith('Failed to load API keys'))
    expect(screen.queryByText('Primary')).not.toBeInTheDocument()
    expect(mocks.usage).not.toHaveBeenCalled()
    expect(mocks.create).not.toHaveBeenCalled()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  // Data preservation: unavailable stored groups must survive an unrelated edit.
  it('loads and preserves custom aggregate groups on an unrelated key edit', async () => {
    const custom = { ...testKey, group_id: null, group_binding_mode: 'custom', aggregate_group_ids: [] }
    mocks.list.mockResolvedValue({ items: [custom], total: 1, page: 1, page_size: 20, pages: 1 })
    mocks.getById.mockResolvedValue({ ...custom, aggregate_group_ids: [9, 10] })
    const u = userEvent.setup()
    await renderUser(<KeysPage />)
    await openEdit(u)
    const dialog = await screen.findByRole('dialog')
    const name = dialog.querySelector('input[data-tour="key-form-name"]') as HTMLInputElement
    await u.clear(name)
    await u.type(name, 'Renamed')
    await u.click(within(dialog).getByRole('button', { name: 'Update' }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1))
    const payload = mocks.update.mock.calls[0][1]
    expect(payload).toMatchObject({ name: 'Renamed', group_id: undefined })
    expect(payload).not.toHaveProperty('group_binding_mode')
    expect(payload).not.toHaveProperty('aggregate_group_ids')
    expect(mocks.getById).toHaveBeenCalledExactlyOnceWith(1)
  })

  // Success/boundary: confirmation resets used quota to exactly zero without rewriting the quota limit.
  it('resets used quota to zero only after confirmation', async () => {
    mocks.list.mockResolvedValue({ items: [{ ...testKey }], total: 1, page: 1, page_size: 20, pages: 1 })
    mocks.update.mockResolvedValueOnce({ ...testKey, quota_used: 0, status: 'active' })
    const u = userEvent.setup()
    await renderUser(<KeysPage />)
    await openEdit(u)
    await u.click(await screen.findByTitle('Reset used quota to 0'))
    expect(mocks.update).not.toHaveBeenCalled()
    await u.click(within(screen.getByRole('dialog', { name: 'Confirm Reset Quota' })).getByRole('button', { name: 'Reset' }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledExactlyOnceWith(1, { reset_quota: true }))
    expect(mocks.list).toHaveBeenCalledTimes(1)
  })

  // Failure: a rejected reset preserves the displayed consumption and permits an explicit retry.
  it('keeps used quota and the editor after a rejected reset', async () => {
    mocks.list.mockResolvedValue({ items: [{ ...testKey }], total: 1, page: 1, page_size: 20, pages: 1 })
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    mocks.update.mockRejectedValueOnce({ response: { data: { detail: 'Reset is not allowed' } } })
    const u = userEvent.setup()
    await renderUser(<KeysPage />)
    await openEdit(u)
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('$5.0000')
    await u.click(within(dialog).getByTitle('Reset used quota to 0'))
    await u.click(within(screen.getByRole('dialog', { name: 'Confirm Reset Quota' })).getByRole('button', { name: 'Reset' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith('Reset is not allowed'))
    expect(dialog).toHaveTextContent('$5.0000')
    expect(mocks.list).toHaveBeenCalledTimes(1)
  })
})
