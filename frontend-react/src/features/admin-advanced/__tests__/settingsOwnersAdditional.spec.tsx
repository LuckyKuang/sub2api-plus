import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import GatewayIngressTimeouts from '../settings/GatewayIngressTimeouts'
import AgreementSettings from '../settings/AgreementSettings'
import APIKeyManager, { parseAPIKeys, type APIKeyStatus, type KeyManagerValue } from '../settings/APIKeyManager'
import { SystemVersionPanel } from '../SystemVersionPanel'
import { renderUser } from '@/features/user/__tests__/helpers'
import { renderWithLocale } from '@/features/auth/__tests__/helpers'
import { useAppStore } from '@/stores/app'

const mocks = vi.hoisted(() => ({ check: vi.fn(), versions: vi.fn(), update: vi.fn(), rollback: vi.fn(), restart: vi.fn(), testKeys: vi.fn() }))
vi.mock('../api', () => ({ systemAPI: { checkUpdates: mocks.check, rollbackVersions: mocks.versions, update: mocks.update, rollback: mocks.rollback, restart: mocks.restart }, riskAPI: { testKeys: mocks.testKeys } }))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.check.mockResolvedValue({ current_version: 'v1.0.0', latest_version: 'v1.1.0', has_update: true, build_type: 'release', release_info: { html_url: 'https://example.test/release' } })
  mocks.versions.mockResolvedValue({ versions: [{ version: 'v1.0.0' }, { version: 'v0.9.0' }] })
  mocks.update.mockResolvedValue({ need_restart: true })
  mocks.rollback.mockResolvedValue({ need_restart: false })
  mocks.testKeys.mockResolvedValue({ items: [] })
  useAppStore.getState().clearAllToasts()
})

describe('GatewayIngressTimeouts', () => {
  it('adds, edits and removes immutable domain rules', async () => {
    const edit = vi.fn()
    await renderWithLocale(<GatewayIngressTimeouts draft={{ gateway_ingress_timeouts: [{ domain: 'a.example.test', timeout_seconds: 120 }] } as never} edit={edit} disabled={false} />)
    fireEvent.change(screen.getByLabelText('Ingress domain'), { target: { value: 'b.example.test' } })
    expect(edit).toHaveBeenLastCalledWith({ gateway_ingress_timeouts: [{ domain: 'b.example.test', timeout_seconds: 120 }] })
    fireEvent.change(screen.getByLabelText('Timeout (seconds)'), { target: { value: '30' } })
    expect(edit).toHaveBeenLastCalledWith({ gateway_ingress_timeouts: [{ domain: 'a.example.test', timeout_seconds: 30 }] })
    fireEvent.click(screen.getByRole('button', { name: 'Add domain' }))
    expect(edit).toHaveBeenLastCalledWith({ gateway_ingress_timeouts: [{ domain: 'a.example.test', timeout_seconds: 120 }, { domain: '', timeout_seconds: 120 }] })
    fireEvent.click(screen.getByRole('button', { name: 'Remove a.example.test' }))
    expect(edit).toHaveBeenLastCalledWith({ gateway_ingress_timeouts: [] })
  })

  it('renders NaN timeout as empty and disables every control in read-only mode', async () => {
    const edit = vi.fn()
    await renderWithLocale(<GatewayIngressTimeouts draft={{ gateway_ingress_timeouts: [{ domain: 'a.example.test', timeout_seconds: Number.NaN }] } as never} edit={edit} disabled />)
    expect(screen.getByLabelText('Timeout (seconds)')).toHaveValue(null)
    expect(screen.getByLabelText('Ingress domain')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Add domain' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Remove a.example.test' })).toBeDisabled()
    expect(edit).not.toHaveBeenCalled()
  })
})

describe('AgreementSettings', () => {
  const document = { id: 'terms', title: 'Terms', content_md: '# Terms' }

  it('edits mode and documents and prevents removing the last enabled document', async () => {
    const edit = vi.fn()
    const draft = { login_agreement_enabled: true, login_agreement_mode: 'modal', login_agreement_documents: [document] } as never
    const u = userEvent.setup()
    await renderWithLocale(<AgreementSettings draft={draft} edit={edit} />)
    await u.click(screen.getByRole('button', { name: 'Checkbox' }))
    expect(edit).toHaveBeenCalledWith({ login_agreement_mode: 'checkbox' })
    expect(screen.getByRole('button', { name: 'Remove Terms' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Document title'), { target: { value: 'Updated terms' } })
    expect(edit).toHaveBeenCalledWith({ login_agreement_documents: [{ ...document, title: 'Updated terms' }] })
    fireEvent.change(screen.getByLabelText('Route slug'), { target: { value: 'usage' } })
    expect(edit).toHaveBeenCalledWith({ login_agreement_documents: [{ ...document, id: 'usage' }] })
    fireEvent.change(screen.getByLabelText('Markdown content'), { target: { value: '# Updated' } })
    expect(edit).toHaveBeenCalledWith({ login_agreement_documents: [{ ...document, content_md: '# Updated' }] })
  })

  it('adds and removes documents when the agreement is disabled', async () => {
    const edit = vi.fn()
    const u = userEvent.setup()
    await renderWithLocale(<AgreementSettings draft={{ login_agreement_enabled: false, login_agreement_documents: [document] } as never} edit={edit} />)
    await u.click(screen.getByRole('button', { name: 'Add document' }))
    expect(edit).toHaveBeenCalledWith({ login_agreement_documents: [document, expect.objectContaining({ title: '', content_md: '' })] })
    await u.click(screen.getByRole('button', { name: 'Remove Terms' }))
    expect(edit).toHaveBeenCalledWith({ login_agreement_documents: [] })
  })
})

describe('APIKeyManager', () => {
  const statuses: APIKeyStatus[] = Array.from({ length: 4 }, (_, index) => ({ index, key_hash: `hash-${index}`, masked: `sk-...${index}`, status: index === 0 ? 'failed' : 'active', failure_count: index, success_count: 1, last_error: index === 0 ? 'rate limited' : undefined }))
  const initial: KeyManagerValue = { keys: ' one, two\none ', mode: 'append', clear: false, deletedHashes: [] }

  function Manager() {
    const [value, setValue] = useState(initial)
    return <APIKeyManager count={4} statuses={statuses} value={value} onChange={setValue} />
  }

  it('parses unique keys and switches append/replace/clear modes', async () => {
    expect(parseAPIKeys(initial.keys)).toEqual(['one', 'two'])
    const u = userEvent.setup()
    await renderWithLocale(<Manager />)
    expect(screen.getAllByText(/4 stored keys/)[0]).toBeInTheDocument()
    expect(screen.getAllByText(/2 keys in input/)[0]).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Replace' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Replace')
    await u.click(screen.getByRole('button', { name: 'Clear stored key' }))
    expect(screen.getByRole('status')).toHaveTextContent('Configured key will be cleared on save')
    expect(screen.queryByRole('textbox', { name: 'OpenAI API Keys' })).not.toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Keep stored key' }))
    expect(screen.getByRole('textbox', { name: 'OpenAI API Keys' })).toHaveValue(initial.keys)
  })

  it('tests input and stored keys, expands health rows and marks a key for deletion', async () => {
    mocks.testKeys.mockResolvedValue({ items: statuses })
    const u = userEvent.setup()
    await renderWithLocale(<Manager />)
    await u.click(screen.getByRole('button', { name: 'Test · 2 keys in input' }))
    await waitFor(() => expect(mocks.testKeys).toHaveBeenCalledWith({ api_keys: ['one', 'two'] }))
    await u.click(screen.getByRole('button', { name: 'Test · 4 stored keys' }))
    await waitFor(() => expect(mocks.testKeys).toHaveBeenCalledWith({}))
    expect(screen.getAllByText(/sk-\.\.\./)).toHaveLength(3)
    await u.click(screen.getByRole('button', { name: 'Expand' }))
    expect(screen.getAllByText(/sk-\.\.\./)).toHaveLength(4)
    await u.click(screen.getAllByLabelText('Delete this key')[0])
    expect(screen.getByText('1 keys pending deletion')).toBeInTheDocument()
    expect(screen.queryByText('sk-...0')).not.toBeInTheDocument()
  })

  it('reports key test failures without discarding the input', async () => {
    mocks.testKeys.mockRejectedValue(new Error('offline'))
    const u = userEvent.setup()
    await renderWithLocale(<Manager />)
    await u.click(screen.getByRole('button', { name: 'Test · 2 keys in input' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Network error')
    expect(screen.getByRole('textbox', { name: 'OpenAI API Keys' })).toHaveValue(initial.keys)
  })
})

describe('SystemVersionPanel', () => {
  it('loads versions, updates, and opens rollback choices with manual commands', async () => {
    const u = userEvent.setup()
    await renderUser(<SystemVersionPanel />)
    expect(await screen.findByText('v1.0.0')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View Release' })).toHaveAttribute('rel', 'noopener noreferrer')
    await u.click(screen.getByRole('button', { name: 'Update Now' }))
    expect(await screen.findByRole('button', { name: 'Restart Now' })).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Version Rollback' }))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(within(dialog).getByText('v0.9.0')).toBeInTheDocument())
    await u.click(within(dialog).getByLabelText('v0.9.0'))
    expect(within(dialog).getByDisplayValue(/image: ghcr.io/)).toBeInTheDocument()
    await u.click(within(dialog).getByRole('button', { name: 'Roll back to v0.9.0' }))
    await waitFor(() => expect(mocks.rollback).toHaveBeenCalledWith('v0.9.0'))
  })

  it('reports rollback-list failures without offering a rollback', async () => {
    mocks.versions.mockRejectedValue(new Error('versions offline'))
    const u = userEvent.setup()
    await renderUser(<SystemVersionPanel />)
    await screen.findByText('v1.0.0')
    await u.click(screen.getByRole('button', { name: 'Version Rollback' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('versions offline')
    expect(screen.queryByRole('button', { name: /Roll back to/ })).not.toBeInTheDocument()
  })
})
