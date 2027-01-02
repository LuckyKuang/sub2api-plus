import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import TLSFingerprintProfilesModal from '../TLSFingerprintProfilesModal'
import ErrorPassthroughRulesModal from '../ErrorPassthroughRulesModal'

const api = vi.hoisted(() => ({
  tlsList: vi.fn(), tlsCreate: vi.fn(), tlsUpdate: vi.fn(), tlsDelete: vi.fn(),
  ruleList: vi.fn(), ruleCreate: vi.fn(), ruleUpdate: vi.fn(), ruleDelete: vi.fn(), ruleToggle: vi.fn(),
  showError: vi.fn(), showSuccess: vi.fn(),
}))
vi.mock('@/api/admin', () => ({ adminAPI: {
  tlsFingerprintProfiles: { list: api.tlsList, create: api.tlsCreate, update: api.tlsUpdate, delete: api.tlsDelete },
  errorPassthrough: { list: api.ruleList, create: api.ruleCreate, update: api.ruleUpdate, delete: api.ruleDelete, toggleEnabled: api.ruleToggle },
} }))
vi.mock('@/stores/app', () => {
  const state = { showError: api.showError, showSuccess: api.showSuccess }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
const reopen = async (rerender: (ui: React.ReactElement) => void, ui: (show: boolean) => React.ReactElement) => {
  rerender(ui(false))
  await act(async () => {})
  rerender(ui(true))
  await act(async () => {})
}
const checkboxWithText = (text: string) => {
  const el = screen.getByText(text)
  const input = el.parentElement?.querySelector<HTMLInputElement>('input[type="checkbox"]')
  if (!input) throw new Error(`checkbox for ${text} not found`)
  return input
}

const profile = (over: Record<string, unknown> = {}) => ({
  id: 1, name: 'Chrome', description: 'Chrome fingerprint', enable_grease: true,
  cipher_suites: [0x1301, 4866], curves: [29, 23], point_formats: [0], signature_algorithms: [0x0403],
  alpn_protocols: ['h2', 'http/1.1', 'http/1.0', 'spdy/3'], supported_versions: [0x0304], key_share_groups: [29], psk_modes: [1],
  extensions: [0x0000], created_at: '', updated_at: '', ...over,
})
const rule = (over: Record<string, unknown> = {}) => ({
  id: 3, name: 'Rate limit', enabled: true, priority: 5, error_codes: [429, 529, 503, 502], keywords: ['too long keyword', 'second', 'third'],
  match_mode: 'any', platforms: ['openai', 'anthropic', 'gemini'], passthrough_code: false, response_code: 422,
  passthrough_body: false, custom_message: 'custom text', skip_monitoring: true, description: 'desc',
  created_at: '', updated_at: '', ...over,
})

beforeEach(() => { vi.clearAllMocks() })

describe('TLSFingerprintProfilesModal', () => {
  it('loads profiles on open, renders fields, and reports load failures', async () => {
    api.tlsList.mockResolvedValueOnce([profile(), profile({ id: 2, name: 'Firefox', description: null, enable_grease: false, alpn_protocols: [] })])
    api.tlsList.mockRejectedValueOnce(new Error('boom'))
    const { rerender } = render(<TLSFingerprintProfilesModal show={false} />)
    expect(api.tlsList).not.toHaveBeenCalled()
    rerender(<TLSFingerprintProfilesModal show />)
    expect(await screen.findByText('Chrome')).toBeInTheDocument()
    expect(screen.getByText('Chrome fingerprint')).toBeInTheDocument()
    expect(screen.getByText('+1')).toBeInTheDocument()
    expect(screen.getByText('Firefox')).toBeInTheDocument()
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2)
    await reopen(rerender, show => <TLSFingerprintProfilesModal show={show} />)
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('admin.tlsFingerprintProfiles.loadFailed'))
    expect(screen.getByText('Chrome')).toBeInTheDocument()
    rerender(<TLSFingerprintProfilesModal show={false} />)
    api.tlsList.mockResolvedValueOnce([])
    await reopen(rerender, show => <TLSFingerprintProfilesModal show={show} />)
    await waitFor(() => expect(screen.getByText('admin.tlsFingerprintProfiles.noProfiles')).toBeInTheDocument())
  })

  it('creates, edits and deletes TLS profiles with parsed arrays and error handling', async () => {
    api.tlsList.mockResolvedValue([profile()])
    api.tlsCreate.mockResolvedValueOnce(profile({ id: 9 })).mockRejectedValueOnce({ response: { data: { detail: 'name exists' } } })
    api.tlsUpdate.mockResolvedValueOnce(profile()).mockRejectedValueOnce({ response: { data: { detail: 'update denied' } } })
    api.tlsDelete.mockResolvedValueOnce({ message: 'ok' }).mockRejectedValueOnce({ response: { data: { detail: 'delete denied' } } })
    const { rerender } = render(<TLSFingerprintProfilesModal show={false} />)
    rerender(<TLSFingerprintProfilesModal show />)
    expect(await screen.findByText('Chrome')).toBeInTheDocument()

    // Create validation: missing name.
    await click(screen.getByRole('button', { name: /admin.tlsFingerprintProfiles.createProfile/ }))
    await click(screen.getByRole('button', { name: 'common.create' }))
    expect(api.showError).toHaveBeenCalledWith('admin.tlsFingerprintProfiles.form.name common.required')
    expect(api.tlsCreate).not.toHaveBeenCalled()

    // Parse YAML input and verify fields are populated and submitted in normalized form.
    const yaml = 'cipher_suites: [4865, 4866]\nalpn_protocols: ["h2", "http/1.1"]\nname: "YAML profile"\nenable_grease: true\ncurves: [29, 23]\nunknown: [1]'
    const yamlArea = screen.getByPlaceholderText('admin.tlsFingerprintProfiles.form.pasteYamlPlaceholder')
    await change(yamlArea, yaml)
    await click(screen.getByRole('button', { name: 'admin.tlsFingerprintProfiles.form.parseYaml' }))
    expect(api.showSuccess).toHaveBeenCalledWith('admin.tlsFingerprintProfiles.form.yamlParsed')
    await change(yamlArea, 'nothing: here')
    await click(screen.getByRole('button', { name: 'admin.tlsFingerprintProfiles.form.parseYaml' }))
    expect(api.showError).toHaveBeenLastCalledWith('admin.tlsFingerprintProfiles.form.yamlParseFailed')

    const modal = screen.getByRole('dialog', { name: 'admin.tlsFingerprintProfiles.createProfile' })
    const name = within(modal).getByPlaceholderText('admin.tlsFingerprintProfiles.form.namePlaceholder')
    await change(name, '  New profile  ')
    await change(within(modal).getByPlaceholderText('admin.tlsFingerprintProfiles.form.descriptionPlaceholder'), '  desc  ')
    await click(within(modal).getByRole('switch'))
    // Edit raw array inputs (hex, plain decimal, strings, invalid values).
    const areas = within(modal).getAllByRole('textbox').filter(el => el.tagName === 'TEXTAREA')
    // order: yaml, cipher_suites, curves, signature_algorithms, supported_versions, key_share_groups, extensions, point_formats, psk_modes, alpn_protocols
    await change(areas[1]!, '0x1301, 0X1302, 999999, bad, ')
    await change(areas[2]!, '29, 23')
    await change(areas[3]!, '0x0403')
    await change(areas[4]!, '0x0304, 0x0303')
    await change(areas[5]!, '29')
    await change(areas[6]!, '0x0000')
    await change(areas[7]!, '0, 1')
    await change(areas[8]!, '1')
    await change(areas[9]!, 'h2, http/1.1, ')
    await click(within(modal).getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(api.tlsCreate).toHaveBeenCalledWith({
      name: 'New profile', description: 'desc', enable_grease: false,
      cipher_suites: [4865, 4866, 999999], curves: [29, 23], point_formats: [0, 1], signature_algorithms: [1027],
      alpn_protocols: ['h2', 'http/1.1'], supported_versions: [772, 771], key_share_groups: [29], psk_modes: [1], extensions: [0],
    }))
    expect(api.showSuccess).toHaveBeenCalledWith('admin.tlsFingerprintProfiles.createSuccess')

    // Create failure keeps the form open and reports the server detail.
    await click(screen.getByRole('button', { name: /admin.tlsFingerprintProfiles.createProfile/ }))
    const modal2 = screen.getByRole('dialog', { name: 'admin.tlsFingerprintProfiles.createProfile' })
    await change(within(modal2).getByPlaceholderText('admin.tlsFingerprintProfiles.form.namePlaceholder'), 'Existing')
    await click(within(modal2).getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('name exists'))
    expect(within(modal2).getByDisplayValue('Existing')).toBeInTheDocument()
    await click(within(modal2).getByRole('button', { name: 'common.cancel' }))

    // Edit pre-fills formatted values and succeeds; failure reports detail.
    await click(screen.getAllByTitle('common.edit')[0]!)
    const editModal = screen.getByRole('dialog', { name: 'admin.tlsFingerprintProfiles.editProfile' })
    expect(within(editModal).getByDisplayValue('Chrome')).toBeInTheDocument()
    expect(within(editModal).getByDisplayValue('0x1301, 0x1302')).toBeInTheDocument()
    await change(within(editModal).getByDisplayValue('Chrome'), 'Chrome 2')
    await click(within(editModal).getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(api.tlsUpdate).toHaveBeenCalledWith(1, expect.objectContaining({ name: 'Chrome 2', cipher_suites: [4865, 4866] })))
    expect(api.showSuccess).toHaveBeenCalledWith('admin.tlsFingerprintProfiles.updateSuccess')

    await click(screen.getAllByTitle('common.edit')[0]!)
    const editFail = screen.getByRole('dialog', { name: 'admin.tlsFingerprintProfiles.editProfile' })
    await click(within(editFail).getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('update denied'))
    await click(within(editFail).getByRole('button', { name: 'common.cancel' }))

    // Delete: cancel does nothing, confirm deletes, failure reports detail.
    await click(screen.getAllByTitle('common.delete')[0]!)
    await click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(api.tlsDelete).not.toHaveBeenCalled()
    await click(screen.getAllByTitle('common.delete')[0]!)
    await click(screen.getAllByRole('button', { name: 'common.delete' }).at(-1)!)
    await waitFor(() => expect(api.tlsDelete).toHaveBeenCalledWith(1))
    expect(api.showSuccess).toHaveBeenCalledWith('admin.tlsFingerprintProfiles.deleteSuccess')
    await click(screen.getAllByTitle('common.delete')[0]!)
    await click(screen.getAllByRole('button', { name: 'common.delete' }).at(-1)!)
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('delete denied'))
  })
})

describe('ErrorPassthroughRulesModal', () => {
  it('loads rules, renders truncated summaries and toggles enabled state with failure detail', async () => {
    api.ruleList.mockResolvedValue([rule()])
    api.ruleToggle.mockResolvedValueOnce({ ...rule(), enabled: false }).mockRejectedValueOnce({ response: { data: { detail: 'toggle denied' } } })
    const { rerender } = render(<ErrorPassthroughRulesModal show={false} />)
    expect(api.ruleList).not.toHaveBeenCalled()
    rerender(<ErrorPassthroughRulesModal show />)
    expect(await screen.findByText('Rate limit')).toBeInTheDocument()
    expect(screen.getAllByText('+1')).toHaveLength(2)
    expect(screen.getByRole('dialog').textContent).toContain('too long k...')
    expect(screen.getByText('+2')).toBeInTheDocument()
    expect(screen.getByText('admin.errorPassthrough.code: 422')).toBeInTheDocument()
    expect(screen.getByText('admin.errorPassthrough.body: admin.errorPassthrough.custom')).toBeInTheDocument()
    expect(screen.getByText('admin.errorPassthrough.skipMonitoring')).toBeInTheDocument()
    expect(screen.getByText('admin.errorPassthrough.matchMode.any')).toBeInTheDocument()
    const toggle = screen.getByRole('switch')
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    await click(toggle)
    await waitFor(() => expect(api.ruleToggle).toHaveBeenCalledWith(3, false))
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    await click(toggle)
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('toggle denied'))
    expect(toggle).toHaveAttribute('aria-checked', 'false')
  })

  it('renders all-platforms summary, empty list and load failure', async () => {
    api.ruleList.mockResolvedValueOnce([])
    const { rerender } = render(<ErrorPassthroughRulesModal show={false} />)
    rerender(<ErrorPassthroughRulesModal show />)
    await waitFor(() => expect(api.ruleList).toHaveBeenCalled())
    expect(screen.getByText('admin.errorPassthrough.noRules')).toBeInTheDocument()
    api.ruleList.mockResolvedValueOnce([rule({ platforms: [], error_codes: [], keywords: [], passthrough_code: true, passthrough_body: true, skip_monitoring: false, response_code: null, description: null })])
    await reopen(rerender, show => <ErrorPassthroughRulesModal show={show} />)
    expect(await screen.findByText('admin.errorPassthrough.allPlatforms')).toBeInTheDocument()
    api.ruleList.mockRejectedValueOnce(new Error('offline'))
    await reopen(rerender, show => <ErrorPassthroughRulesModal show={show} />)
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('admin.errorPassthrough.failedToLoad'))
  })

  it('validates and creates a rule with parsed codes, keywords, platforms and response overrides', async () => {
    api.ruleList.mockResolvedValue([])
    api.ruleCreate.mockResolvedValueOnce(rule()).mockRejectedValueOnce({ response: { data: { detail: 'duplicate rule' } } })
    const { rerender } = render(<ErrorPassthroughRulesModal show={false} />)
    rerender(<ErrorPassthroughRulesModal show />)
    await waitFor(() => expect(api.ruleList).toHaveBeenCalled())
    await click(screen.getByRole('button', { name: /admin.errorPassthrough.createRule/ }))
    const create = screen.getByRole('dialog', { name: 'admin.errorPassthrough.createRule' })
    await click(within(create).getByRole('button', { name: 'common.create' }))
    expect(api.showError).toHaveBeenCalledWith('admin.errorPassthrough.nameRequired')
    const nameInput = within(create).getByPlaceholderText('admin.errorPassthrough.form.namePlaceholder')
    await change(nameInput, '  New rule  ')
    await click(within(create).getByRole('button', { name: 'common.create' }))
    expect(api.showError).toHaveBeenCalledWith('admin.errorPassthrough.conditionsRequired')

    await change(within(create).getByPlaceholderText('admin.errorPassthrough.form.errorCodesPlaceholder'), '400, abc 502 -1')
    await change(within(create).getByPlaceholderText('admin.errorPassthrough.form.keywordsPlaceholder'), '  first  \n\nsecond ')
    await change(within(create).getByPlaceholderText('admin.errorPassthrough.form.descriptionPlaceholder'), '  description  ')
    const priority = within(create).getAllByRole('spinbutton')[0]!
    await change(priority, '7')
    // Match mode all and a platform checkbox.
    await click(within(create).getByRole('radio', { name: /matchMode\.all/ }))
    await click(within(create).getByRole('checkbox', { name: /OpenAI/ }))
    // Disable code/body passthrough to reveal response overrides.
    const checkboxes = within(create).getAllByRole('checkbox')
    // platform checkboxes precede response checkboxes; find labels by text.
    await click(within(create).getByLabelText('admin.errorPassthrough.form.passthroughCode'))
    const responseCode = within(create).getByPlaceholderText(/422|admin.errorPassthrough.form.responseCode/)
    await change(responseCode, '429')
    await click(within(create).getByLabelText('admin.errorPassthrough.form.passthroughBody'))
    await change(within(create).getByPlaceholderText('admin.errorPassthrough.form.customMessagePlaceholder'), 'stop')
    await click(checkboxWithText('admin.errorPassthrough.form.skipMonitoring'))
    await click(checkboxWithText('admin.errorPassthrough.form.enabled'))
    expect(checkboxes.length).toBeGreaterThan(0)
    await click(within(create).getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(api.ruleCreate).toHaveBeenCalledWith({
      name: 'New rule', enabled: false, priority: 7, error_codes: [400, 502], keywords: ['first', 'second'],
      match_mode: 'all', platforms: ['openai'], passthrough_code: false, response_code: 429,
      passthrough_body: false, custom_message: 'stop', skip_monitoring: true, description: 'description',
    }))
    expect(api.showSuccess).toHaveBeenCalledWith('admin.errorPassthrough.ruleCreated')

    await click(screen.getByRole('button', { name: /admin.errorPassthrough.createRule/ }))
    const create2 = screen.getByRole('dialog', { name: 'admin.errorPassthrough.createRule' })
    await change(within(create2).getByPlaceholderText('admin.errorPassthrough.form.namePlaceholder'), 'Fail rule')
    await change(within(create2).getByPlaceholderText('admin.errorPassthrough.form.errorCodesPlaceholder'), '500')
    await click(within(create2).getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('duplicate rule'))
  })

  it('edits and deletes rules with confirm and failure handling', async () => {
    api.ruleList.mockResolvedValue([rule()])
    api.ruleUpdate.mockResolvedValueOnce(rule()).mockRejectedValueOnce({ response: { data: { detail: 'update denied' } } })
    api.ruleDelete.mockResolvedValueOnce({ message: 'ok' }).mockRejectedValueOnce({ response: { data: { detail: 'delete denied' } } })
    const { rerender } = render(<ErrorPassthroughRulesModal show={false} />)
    rerender(<ErrorPassthroughRulesModal show />)
    expect(await screen.findByText('Rate limit')).toBeInTheDocument()

    await click(screen.getAllByTitle('common.edit')[0]!)
    const edit = screen.getByRole('dialog', { name: 'admin.errorPassthrough.editRule' })
    expect(within(edit).getByDisplayValue('Rate limit')).toBeInTheDocument()
    expect(within(edit).getByDisplayValue('429, 529, 503, 502')).toBeInTheDocument()
    expect(within(edit).getByPlaceholderText('admin.errorPassthrough.form.keywordsPlaceholder')).toHaveValue('too long keyword\nsecond\nthird')
    await click(within(edit).getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(api.ruleUpdate).toHaveBeenCalledWith(3, expect.objectContaining({ name: 'Rate limit', error_codes: [429, 529, 503, 502] })))
    expect(api.showSuccess).toHaveBeenCalledWith('admin.errorPassthrough.ruleUpdated')

    await click(screen.getAllByTitle('common.edit')[0]!)
    const editFail = screen.getByRole('dialog', { name: 'admin.errorPassthrough.editRule' })
    await click(within(editFail).getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('update denied'))
    await click(within(editFail).getByRole('button', { name: 'common.cancel' }))

    await click(screen.getAllByTitle('common.delete')[0]!)
    await click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(api.ruleDelete).not.toHaveBeenCalled()
    await click(screen.getAllByTitle('common.delete')[0]!)
    await click(screen.getAllByRole('button', { name: 'common.delete' }).at(-1)!)
    await waitFor(() => expect(api.ruleDelete).toHaveBeenCalledWith(3))
    expect(api.showSuccess).toHaveBeenCalledWith('admin.errorPassthrough.ruleDeleted')
    await click(screen.getAllByTitle('common.delete')[0]!)
    await click(screen.getAllByRole('button', { name: 'common.delete' }).at(-1)!)
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('delete denied'))
  })
})

describe('admin modal description clearing', () => {
  it('clears a TLS profile description on edit', async () => {
    api.tlsList.mockResolvedValue([profile()])
    api.tlsUpdate.mockResolvedValueOnce(profile())
    const { rerender } = render(<TLSFingerprintProfilesModal show={false} />)
    rerender(<TLSFingerprintProfilesModal show />)
    await screen.findByText('Chrome')
    await click(screen.getAllByTitle('common.edit')[0]!)
    const modal = screen.getByRole('dialog', { name: 'admin.tlsFingerprintProfiles.editProfile' })
    await change(within(modal).getByPlaceholderText('admin.tlsFingerprintProfiles.form.descriptionPlaceholder'), '   ')
    await click(within(modal).getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(api.tlsUpdate).toHaveBeenCalledWith(1, expect.objectContaining({ description: '' })))
  })

  it('clears an error passthrough rule description on edit', async () => {
    api.ruleList.mockResolvedValue([rule()])
    api.ruleUpdate.mockResolvedValueOnce(rule())
    const { rerender } = render(<ErrorPassthroughRulesModal show={false} />)
    rerender(<ErrorPassthroughRulesModal show />)
    await screen.findByText('Rate limit')
    await click(screen.getAllByTitle('common.edit')[0]!)
    const modal = screen.getByRole('dialog', { name: 'admin.errorPassthrough.editRule' })
    await change(within(modal).getByPlaceholderText('admin.errorPassthrough.form.descriptionPlaceholder'), '   ')
    await click(within(modal).getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(api.ruleUpdate).toHaveBeenCalledWith(3, expect.objectContaining({ description: '' })))
  })
})
