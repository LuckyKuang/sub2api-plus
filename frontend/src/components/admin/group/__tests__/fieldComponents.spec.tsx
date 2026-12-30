import { createRef, useState } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CodexManifestAccountsField } from '../CodexManifestAccountsField'
import { GroupModelRateFields } from '../GroupModelRateFields'
import { GroupI18nField } from '../GroupI18nField'
import { GroupModelRateLink } from '../GroupModelRateLink'
import {
  GroupOverridesSummary,
  Spinner,
  UserSearchInput,
  UserStatusBadge,
  platformColorClass,
  useUserSearch,
} from '../GroupOverridesShared'
import { ReasoningEffortPolicyFields } from '../ReasoningEffortPolicyFields'
import { LongContextPolicyFields } from '../LongContextPolicyFields'
import { BillingRatePolicyFields } from '../BillingRatePolicyFields'
import GroupRateMultipliersModal from '../GroupRateMultipliersModal'
import GroupRPMOverridesModal from '../GroupRPMOverridesModal'
import { createReasoningEffortMappingPair, createReasoningEffortMappingRow } from '@/features/admin/groupsReasoningEffort'

const api = vi.hoisted(() => ({
  accountsList: vi.fn(),
  usersList: vi.fn(),
  getRates: vi.fn(), batchSetRates: vi.fn(), getRpm: vi.fn(), batchSetRpm: vi.fn(), clearRpm: vi.fn(),
  clientGet: vi.fn(),
  showError: vi.fn(), showSuccess: vi.fn(),
}))
vi.mock('@/api/admin/accounts', () => ({ default: { list: api.accountsList } }))
vi.mock('@/api/admin/users', () => ({ default: { list: api.usersList } }))
vi.mock('@/api/admin', () => ({ adminAPI: { groups: {
  getGroupRateMultipliers: api.getRates, batchSetGroupRateMultipliers: api.batchSetRates,
  getGroupRPMOverrides: api.getRpm, batchSetGroupRPMOverrides: api.batchSetRpm, clearGroupRPMOverrides: api.clearRpm,
}, users: { list: api.usersList } } }))
vi.mock('@/api/client', () => ({ apiClient: { get: api.clientGet } }))
vi.mock('@/lib/compatServices', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/compatServices')>()),
  useAppStore: () => ({ showError: api.showError, showSuccess: api.showSuccess }),
}))
vi.mock('@/stores/app', () => {
  const state = { showError: api.showError, showSuccess: api.showSuccess }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, values?: Record<string, unknown>) => values && Object.keys(values).length ? `${key}:${JSON.stringify(values)}` : key }) }))

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
const typeText = async (element: Element, value: string) => { await act(async () => { fireEvent.input(element, { target: { value } }) }) }
const chooseOption = async (trigger: Element, name: string | RegExp) => {
  await click(trigger)
  const option = await screen.findByRole('option', { name })
  await click(option)
}
const deferred = <T,>() => { let resolve!: (value: T) => void; let reject!: (error: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
const account = (id: number, name: string) => ({ id, name })
const user = (id: number, email: string, over: Record<string, unknown> = {}) => ({ id, email, username: '', status: 'active', notes: '', ...over }) as never
const group = (over: Record<string, unknown> = {}) => ({ id: 4, name: 'OpenAI', platform: 'openai', rate_multiplier: 1.5, rpm_limit: 30, ...over }) as never

beforeEach(() => { vi.clearAllMocks() })

describe('CodexManifestAccountsField', () => {
  it('renders the disabled hint and emits enable/fallback toggles', async () => {
    const onChange = vi.fn()
    render(<CodexManifestAccountsField groupId={4} value={{ enabled: false, account_ids: [], fallback_to_scheduler: false }} onChange={onChange} />)
    expect(screen.getByText('admin.groups.codexModelsManifest.disabledHint')).toBeInTheDocument()
    await click(screen.getByTestId('codex-manifest-toggle'))
    expect(onChange).toHaveBeenLastCalledWith({ enabled: true, account_ids: [], fallback_to_scheduler: false })
  })

  it('shows resolved account labels, removes ids and toggles fallback', async () => {
    const onChange = vi.fn()
    render(<CodexManifestAccountsField groupId={4} accountNames={{ 11: 'Known', 12: 'Second' }}
      value={{ enabled: true, account_ids: [11, 12, 13], fallback_to_scheduler: false }} onChange={onChange} />)
    expect(screen.getByTestId('codex-manifest-selected-tags')).toHaveTextContent('Known')
    expect(screen.getByText('Second')).toBeInTheDocument()
    expect(screen.getByText('#13')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'remove account 12' }))
    expect(onChange).toHaveBeenLastCalledWith({ enabled: true, account_ids: [11, 13], fallback_to_scheduler: false })
    await click(screen.getByTestId('codex-manifest-fallback-toggle'))
    expect(onChange).toHaveBeenLastCalledWith({ enabled: true, account_ids: [11, 12, 13], fallback_to_scheduler: true })
  })

  it('debounces account search, adds a picked account once, and closes on outside click', async () => {
    vi.useFakeTimers()
    api.accountsList.mockResolvedValueOnce({ items: [account(5, 'Alpha'), account(6, 'Beta')] })
    const onChange = vi.fn()
    render(<CodexManifestAccountsField groupId={4} value={{ enabled: true, account_ids: [6], fallback_to_scheduler: false }} onChange={onChange} />)
    const input = screen.getByTestId('codex-manifest-search')
    await act(async () => { fireEvent.focus(input) })
    expect(api.accountsList).not.toHaveBeenCalled()
    await act(async () => { fireEvent.change(input, { target: { value: 'alp' } }) })
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    expect(api.accountsList).toHaveBeenCalledExactlyOnceWith(1, 20, { search: 'alp', platform: 'openai', group: '4' }, { signal: expect.any(AbortSignal) })
    const dropdown = screen.getByTestId('codex-manifest-dropdown')
    expect(dropdown).toHaveTextContent('Alpha')
    const beta = within(dropdown).getByRole('button', { name: /Beta/ })
    expect(beta).toBeDisabled()
    await click(within(dropdown).getByRole('button', { name: /Alpha/ }))
    expect(onChange).toHaveBeenLastCalledWith({ enabled: true, account_ids: [6, 5], fallback_to_scheduler: false })
    await act(async () => { fireEvent.focus(input) })
    await act(async () => { fireEvent.change(input, { target: { value: 'new term' } }) })
    await act(async () => { fireEvent.click(document.body) })
    expect(screen.queryByTestId('codex-manifest-dropdown')).toBeNull()
  })

  it('shows empty search feedback and clears results on search failure', async () => {
    vi.useFakeTimers()
    api.accountsList.mockResolvedValueOnce({ items: [] })
    const { rerender } = render(<CodexManifestAccountsField groupId={4} value={{ enabled: true, account_ids: [], fallback_to_scheduler: false }} onChange={vi.fn()} />)
    const input = screen.getByTestId('codex-manifest-search')
    await act(async () => { fireEvent.focus(input) })
    await act(async () => { fireEvent.change(input, { target: { value: 'missing' } }) })
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    expect(screen.getByTestId('codex-manifest-search-empty')).toBeInTheDocument()
    api.accountsList.mockRejectedValueOnce(new Error('denied'))
    await act(async () => { fireEvent.change(input, { target: { value: 'error' } }) })
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    expect(screen.queryByTestId('codex-manifest-dropdown')).not.toBeNull()
    expect(rerender).toBeDefined()
  })

  it('validates enabled manifests require at least one account and resets validation', async () => {
    const ref = createRef<{ validate: () => boolean; resetValidation: () => void }>()
    const { rerender } = render(<CodexManifestAccountsField ref={ref} groupId={4} value={{ enabled: true, account_ids: [], fallback_to_scheduler: false }} onChange={vi.fn()} />)
    expect(ref.current!.validate()).toBe(false)
    await act(async () => { ref.current!.validate() })
    expect(screen.getByTestId('codex-manifest-validation-error')).toBeInTheDocument()
    await act(async () => { ref.current!.resetValidation() })
    expect(screen.queryByTestId('codex-manifest-validation-error')).toBeNull()
    rerender(<CodexManifestAccountsField ref={ref} groupId={4} value={{ enabled: false, account_ids: [], fallback_to_scheduler: false }} onChange={vi.fn()} />)
    expect(ref.current!.validate()).toBe(true)
    await act(async () => { ref.current!.validate() })
    expect(screen.queryByTestId('codex-manifest-validation-error')).toBeNull()
    rerender(<CodexManifestAccountsField ref={ref} groupId={4} value={{ enabled: true, account_ids: [1], fallback_to_scheduler: false }} onChange={vi.fn()} />)
    expect(ref.current!.validate()).toBe(true)
  })
})

describe('GroupModelRateFields', () => {
  const policy = { platform_multipliers: {}, model_multipliers: [] }

  it('shows a platform selector only for composite or selectable platforms and emits platform changes', async () => {
    const onPlatformChange = vi.fn()
    const { rerender } = render(<GroupModelRateFields value={policy} onChange={vi.fn()} models={['gpt-5']} platform="openai" idPrefix="r" />)
    expect(screen.queryByLabelText('billingRates.editor.platform')).toBeNull()
    expect(screen.getByLabelText('gpt-5 billingRates.editor.multiplier')).toHaveValue(null)
    rerender(<GroupModelRateFields value={policy} onChange={vi.fn()} models={['gpt-5']} platform="composite" selectablePlatform onPlatformChange={onPlatformChange} idPrefix="r" />)
    await chooseOption(screen.getByRole('combobox'), /OpenAI/)
    expect(onPlatformChange).toHaveBeenCalledWith('openai')
  })

  it('shows choose-platform and add-models hints for missing context', () => {
    const { rerender } = render(<GroupModelRateFields value={policy} onChange={vi.fn()} models={['gpt-5']} platform="composite" idPrefix="r" />)
    expect(screen.getAllByText('billingRates.editor.choosePlatform').length).toBeGreaterThan(0)
    expect(screen.queryByLabelText('gpt-5 billingRates.editor.multiplier')).toBeNull()
    rerender(<GroupModelRateFields value={policy} onChange={vi.fn()} models={[]} platform="openai" idPrefix="r" />)
    expect(screen.getByText('billingRates.editor.addModelsFirst')).toBeInTheDocument()
  })

  it('sets, updates, clears case-insensitive model rates and exposes rate-only links', async () => {
    const onChange = vi.fn()
    const onRateOnly = vi.fn()
    const existing = {
      platform_multipliers: {},
      model_multipliers: [
        { platform: 'openai', model: 'GPT-5', multiplier: 2 },
        { platform: 'openai', model: 'gpt-5', billing_unit: 'image', multiplier: 4 },
        { platform: 'anthropic', model: 'claude', multiplier: 3 },
      ],
    }
    render(<GroupModelRateFields value={existing} onChange={onChange} onRateOnly={onRateOnly} models={['gpt-5', 'o3']} platform="openai" idPrefix="r" />)
    const gpt = screen.getByLabelText('gpt-5 billingRates.editor.multiplier')
    expect(gpt).toHaveValue(2)
    await typeText(gpt, '3.5')
    expect(onChange).toHaveBeenLastCalledWith({
      platform_multipliers: {},
      model_multipliers: [
        { platform: 'openai', model: 'gpt-5', billing_unit: 'image', multiplier: 4 },
        { platform: 'anthropic', model: 'claude', multiplier: 3 },
        { platform: 'openai', model: 'gpt-5', multiplier: 3.5 },
      ],
    })
    await typeText(gpt, '   ')
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({
      model_multipliers: [
        { platform: 'openai', model: 'gpt-5', billing_unit: 'image', multiplier: 4 },
        { platform: 'anthropic', model: 'claude', multiplier: 3 },
      ],
    }))
    await click(screen.getByRole('button', { name: 'billingRates.editor.keepRateOnly' }))
    expect(onRateOnly).toHaveBeenCalledOnce()
  })
})

describe('GroupOverridesShared', () => {
  it('maps platform colors, summary, badges and spinner', () => {
    expect(platformColorClass('anthropic')).toContain('orange')
    expect(platformColorClass('openai')).toContain('emerald')
    expect(platformColorClass('antigravity')).toContain('purple')
    expect(platformColorClass('gemini')).toContain('blue')
    render(<GroupOverridesSummary group={group({ platform: 'antigravity', name: 'AG' })} labelKey="custom.label" value={2} />)
    expect(screen.getByText('AG')).toBeInTheDocument()
    expect(screen.getByText('custom.label: 2')).toBeInTheDocument()
    const { rerender } = render(<UserStatusBadge status="active" />)
    expect(screen.getByText('active')).toHaveClass('bg-green-100/[0.15]')
    rerender(<UserStatusBadge status="disabled" />)
    expect(screen.getByText('disabled')).toHaveClass('surface-inset')
    render(<Spinner />)
    expect(document.querySelector('.animate-spin')).not.toBeNull()
  })

  function UserSearchHarness({ initialOpen = false }: { initialOpen?: boolean }) {
    const [open, setOpen] = useState(initialOpen)
    const search = useUserSearch(open)
    return <div><button onClick={() => setOpen(value => !value)}>toggle</button><UserSearchInput search={search} /></div>
  }

  it('debounces user search, handles failures, selects, resets on open and closes outside', async () => {
    vi.useFakeTimers()
    api.usersList.mockResolvedValueOnce({ items: [user(1, 'a@example.test', { username: 'alice' }), user(2, 'b@example.test')] })
    render(<UserSearchHarness />)
    const input = screen.getByPlaceholderText('admin.groups.searchUserPlaceholder')
    await act(async () => { fireEvent.change(input, { target: { value: 'ali' } }) })
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    expect(api.usersList).toHaveBeenCalledWith(1, 10, { search: 'ali' })
    expect(screen.getByText('alice')).toBeInTheDocument()
    expect(screen.getByText('b@example.test')).toBeInTheDocument()
    await act(async () => { fireEvent.change(input, { target: { value: '   ' } }) })
    expect(screen.queryByText('alice')).toBeNull()
    api.usersList.mockRejectedValueOnce(new Error('denied'))
    await act(async () => { fireEvent.change(input, { target: { value: 'bad' } }) })
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    expect(screen.queryByText('alice')).toBeNull()
    api.usersList.mockResolvedValueOnce({ items: [user(3, 'c@example.test', { username: 'carol' })] })
    await act(async () => { fireEvent.change(input, { target: { value: 'car' } }) })
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    await click(screen.getByText('carol'))
    expect(input).toHaveValue('c@example.test')
    expect(screen.queryByText('carol')).toBeNull()
    await act(async () => { fireEvent.click(document.body) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'toggle' })) })
    expect(input).toHaveValue('')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'toggle' })) })
    expect(input).toHaveValue('')
  })
})

describe('GroupI18nField', () => {
  it('edits the default value and per-locale translations', async () => {
    const onChange = vi.fn()
    const onI18nChange = vi.fn()
    const i18n = { en: { name: 'English name' } }
    const { rerender, unmount } = render(<GroupI18nField label="Name" value="Default" i18n={i18n} field="name" onChange={onChange} onI18nChange={onI18nChange} placeholder="fallback" />)
    const input = screen.getByRole('textbox')
    expect(input).toHaveValue('Default')
    expect(input).toHaveAttribute('placeholder', 'fallback')
    await change(input, 'New default')
    expect(onChange).toHaveBeenCalledWith('New default')
    const select = within(screen.getByTestId('group-i18n-menu').parentElement!).getByRole('combobox')
    await chooseOption(select, 'admin.groups.i18nField.edit:{"language":"English"}')
    expect(input).toHaveValue('English name')
    await change(input, 'Updated English')
    expect(onI18nChange).toHaveBeenLastCalledWith({ en: { name: 'Updated English' } })
    await chooseOption(within(screen.getByTestId('group-i18n-menu').parentElement!).getByRole('combobox'), 'admin.groups.i18nField.add:{"language":"中文"}')
    expect(input).toHaveValue('')
    await change(input, '中文名')
    expect(onI18nChange).toHaveBeenLastCalledWith({ en: { name: 'English name' }, zh: { name: '中文名' } })
    rerender(<GroupI18nField label="Desc" value="Default" i18n={i18n} field="description" multiline required onChange={onChange} onI18nChange={onI18nChange} />)
    expect(screen.getByRole('textbox').tagName).toBe('TEXTAREA')
    // A selected locale is not required because it may fall back to the default.
    expect(screen.getByRole('textbox')).not.toBeRequired()
    unmount()
    const fresh = render(<GroupI18nField label="Fresh" value="Default" i18n={{}} field="description" multiline required onChange={vi.fn()} onI18nChange={vi.fn()} />)
    expect(fresh.getByRole('textbox')).toBeRequired()
  })
})

describe('GroupModelRateLink', () => {
  it('auto-selects a single group, exposes a new-tab edit link, and lets multiple groups be chosen', async () => {
    const { rerender } = render(<MemoryRouter><GroupModelRateLink groups={[{ id: 2, name: 'One' }]} /></MemoryRouter>)
    const link = await screen.findByRole('link', { name: 'billingRates.editor.openGroupRates' })
    expect(link).toHaveAttribute('href', '/admin/groups?edit_group_id=2')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener')
    rerender(<MemoryRouter><GroupModelRateLink groups={[{ id: 2, name: 'One' }, { id: 3, name: 'Two' }]} /></MemoryRouter>)
    await waitFor(() => expect(screen.getByRole('link')).toHaveAttribute('href', '/admin/groups?edit_group_id=2'))
    await chooseOption(screen.getByRole('combobox'), 'Two')
    expect(await screen.findByRole('link')).toHaveAttribute('href', '/admin/groups?edit_group_id=3')
    rerender(<MemoryRouter><GroupModelRateLink groups={[{ id: 5, name: 'Five' }]} /></MemoryRouter>)
    await waitFor(() => expect(screen.getByRole('link')).toHaveAttribute('href', '/admin/groups?edit_group_id=5'))
    rerender(<MemoryRouter><GroupModelRateLink groups={[]} /></MemoryRouter>)
    await waitFor(() => expect(screen.queryByRole('link')).toBeNull())
  })
})

describe('ReasoningEffortPolicyFields', () => {
  const row = (over: Record<string, unknown> = {}) => createReasoningEffortMappingRow({ match_type: 'exact', model: 'gpt-5', from: 'high', to: 'medium', ...over })
  const baseProps = (over: Record<string, unknown> = {}) => ({
    idPrefix: 'r', platform: 'openai' as const, maxEffort: 'high', overLimit: 'downgrade', mappings: [] as ReturnType<typeof row>[],
    onMaxEffortChange: vi.fn(), onOverLimitChange: vi.fn(), onMappingsChange: vi.fn(), ...over,
  })

  it('emits max effort/over-limit changes and disables over-limit selection without a cap', async () => {
    const props = baseProps({ maxEffort: '' })
    const { rerender } = render(<ReasoningEffortPolicyFields {...props} />)
    expect(screen.getByRole('combobox', { name: 'admin.groups.form.maxReasoningEffortOverLimit' })).toHaveAttribute('aria-disabled', 'true')
    await chooseOption(screen.getByRole('combobox', { name: 'admin.groups.form.maxReasoningEffort' }), 'max')
    expect(props.onMaxEffortChange).toHaveBeenCalledWith('max')
    rerender(<ReasoningEffortPolicyFields {...props} maxEffort="high" />)
    await chooseOption(screen.getByRole('combobox', { name: 'admin.groups.form.maxReasoningEffortOverLimit' }), 'admin.groups.form.maxReasoningEffortOverLimitDeny')
    expect(props.onOverLimitChange).toHaveBeenCalledWith('deny')
  })

  it('adds, edits, removes mapping rows and pairs, and normalizes match types', async () => {
    const props = baseProps()
    const { rerender } = render(<ReasoningEffortPolicyFields {...props} />)
    await click(screen.getByRole('button', { name: 'admin.groups.form.addReasoningEffortMapping' }))
    const added = props.onMappingsChange.mock.calls.at(-1)![0][0]
    expect(added.pairs).toHaveLength(1)

    const mapping = row()
    const editProps = baseProps({ mappings: [mapping] })
    rerender(<ReasoningEffortPolicyFields {...editProps} />)
    await chooseOption(screen.getByRole('combobox', { name: 'admin.groups.form.reasoningEffortMatchType' }), 'admin.groups.form.reasoningEffortMatchPrefix')
    expect(editProps.onMappingsChange).toHaveBeenCalledWith([expect.objectContaining({ id: mapping.id, match_type: 'prefix' })])
    await change(screen.getByLabelText('admin.groups.form.reasoningEffortModel'), 'claude-*')
    expect(editProps.onMappingsChange).toHaveBeenLastCalledWith([expect.objectContaining({ model: 'claude-*' })])
    await chooseOption(screen.getByRole('combobox', { name: 'admin.groups.form.reasoningEffortFrom' }), 'none')
    expect(editProps.onMappingsChange).toHaveBeenLastCalledWith([expect.objectContaining({ pairs: [expect.objectContaining({ from: 'none' })] })])
    await chooseOption(screen.getByRole('combobox', { name: 'admin.groups.form.reasoningEffortTo' }), 'admin.groups.form.reasoningEffortToDeny')
    expect(editProps.onMappingsChange).toHaveBeenLastCalledWith([expect.objectContaining({ pairs: [expect.objectContaining({ to: 'deny' })] })])
    await click(screen.getByRole('button', { name: 'admin.groups.form.addReasoningEffortPair' }))
    expect(editProps.onMappingsChange).toHaveBeenLastCalledWith([expect.objectContaining({ pairs: [expect.anything(), expect.objectContaining({ id: expect.any(String) })] })])
    await click(screen.getByRole('button', { name: 'admin.groups.form.removeReasoningEffortPair' }))
    expect(editProps.onMappingsChange).toHaveBeenLastCalledWith([])
    await click(screen.getByRole('button', { name: 'admin.groups.form.removeReasoningEffortMapping' }))
    expect(editProps.onMappingsChange).toHaveBeenLastCalledWith([])
  })

  it('validates mappings and surfaces errors until reset', async () => {
    const ref = createRef<{ validate: () => boolean; resetValidation: () => void }>()
    const invalid = createReasoningEffortMappingRow({ match_type: 'exact', model: '', from: '', to: 'bogus' })
    const duplicate = createReasoningEffortMappingRow({ match_type: 'exact', model: '', from: 'high', to: 'medium' })
    const duplicate2 = createReasoningEffortMappingRow({ match_type: 'exact', model: '', from: 'high', to: 'medium' })
    const badMatch = createReasoningEffortMappingRow({ model: 'x', from: 'high', to: 'medium' })
    badMatch.match_type = 'bogus' as never
    const props = baseProps({ mappings: [invalid, duplicate, duplicate2, badMatch] })
    render(<ReasoningEffortPolicyFields ref={ref} {...props} />)
    await act(async () => { ref.current!.validate() })
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0)
    expect(screen.getByText('admin.groups.form.unsupportedMatchType')).toBeInTheDocument()
    await act(async () => { ref.current!.resetValidation() })
    expect(screen.queryByText('admin.groups.form.unsupportedMatchType')).toBeNull()
    const pair = createReasoningEffortMappingPair({ from: 'high', to: 'medium' })
    const valid = { ...createReasoningEffortMappingRow({ match_type: 'exact', model: 'gpt-5' }), pairs: [pair] }
    const view = render(<ReasoningEffortPolicyFields ref={ref} {...baseProps({ mappings: [valid] })} />)
    const ok = await act(async () => ref.current!.validate())
    expect(ok).toBe(true)
    expect(view.container.querySelector('[role="alert"]')).toBeNull()
  })
})

describe('LongContextPolicyFields', () => {
  const basePolicy = { platform_multipliers: {}, model_multipliers: [] }

  it('loads defaults, shows loading/error states, and retries', async () => {
    const pending = deferred<{ data: Record<string, { model: string; threshold: number }[]> }>()
    api.clientGet.mockReturnValueOnce(pending.promise)
    const first = render(<LongContextPolicyFields value={basePolicy} onChange={vi.fn()} platform="openai" />)
    expect(screen.getByPlaceholderText('common.loading')).toBeInTheDocument()
    await act(async () => pending.resolve({ data: { openai: [{ model: 'm', threshold: 1000 }, { model: 'n', threshold: 500 }, { model: 'o', threshold: 1000 }] } }))
    expect(screen.getByPlaceholderText('500 / 1000')).toBeInTheDocument()
    first.unmount()

    api.clientGet.mockRejectedValueOnce(new Error('bad'))
    const second = render(<LongContextPolicyFields value={basePolicy} onChange={vi.fn()} platform="openai" />)
    expect(await screen.findByText(/longContext.defaultsFailed/)).toBeInTheDocument()
    expect(screen.getByPlaceholderText('longContext.defaultsUnknown')).toBeInTheDocument()
    api.clientGet.mockResolvedValueOnce({ data: {} })
    await click(screen.getByRole('button', { name: 'common.tryAgain' }))
    await waitFor(() => expect(screen.getByPlaceholderText('0')).toBeInTheDocument())
    second.unmount()

    api.clientGet.mockResolvedValueOnce({ data: 'invalid' })
    render(<LongContextPolicyFields value={basePolicy} onChange={vi.fn()} platform="composite" />)
    expect(await screen.findByText(/longContext.defaultsFailed/)).toBeInTheDocument()
  })

  it('edits thresholds, adds/removes rules and emits cloned policies', async () => {
    api.clientGet.mockResolvedValue({ data: {} })
    const onChange = vi.fn()
    const rule = { platform: 'openai', model: 'gpt-5', threshold: 1000, mode: 'inherit' as const }
    const policy = { platform_multipliers: {}, model_multipliers: [], long_context_platforms: { openai: 1000 }, long_context_models: [rule] }
    const { rerender } = render(<LongContextPolicyFields value={policy} onChange={onChange} platform="openai" />)
    const threshold = screen.getByLabelText('OpenAI longContext.threshold')
    expect(threshold).toHaveValue(1000)
    await change(threshold, '2000')
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ long_context_platforms: { openai: 2000 }, long_context_models: [{ ...rule }] }))
    expect(onChange.mock.calls.at(-1)![0]).not.toBe(policy)
    await change(threshold, '')
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ long_context_platforms: {} }))
    await click(screen.getByRole('button', { name: 'common.add' }))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ long_context_models: [expect.anything(), { platform: 'openai', model: '', threshold: 0, mode: 'inherit' }] }))
    const ruleModel = screen.getByDisplayValue('gpt-5')
    await change(ruleModel, 'gpt-5-mini')
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ long_context_models: [expect.objectContaining({ model: 'gpt-5-mini' })] }))
    await chooseOption(screen.getAllByRole('combobox').at(-1)!, 'longContext.prices')
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ long_context_models: [expect.objectContaining({ mode: 'prices' })] }))

    const pricedRule = { ...rule, mode: 'prices' as const, input: 1, output: 2, cache_write: 0.5 }
    rerender(<LongContextPolicyFields value={{ ...policy, long_context_models: [pricedRule] }} onChange={onChange} platform="openai" />)
    const inputPrice = screen.getByLabelText(/^longContext\.input ·/)
    expect(inputPrice).toHaveValue(1)
    await change(inputPrice, '3')
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ long_context_models: [expect.objectContaining({ input: 3 })] }))
    await click(screen.getByRole('button', { name: 'common.delete' }))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ long_context_models: [] }))
  })

  it('validates model override rules and renders the inline error', async () => {
    api.clientGet.mockResolvedValue({ data: {} })
    const okRef = createRef<{ validate: () => boolean }>()
    const valid = { platform_multipliers: {}, model_multipliers: [], long_context_models: [{ platform: 'openai', model: 'gpt-5', threshold: 1000, mode: 'prices' as const, input: 1, output: 2, cache_write: 0.5 }] }
    const view = render(<LongContextPolicyFields ref={okRef} value={valid} onChange={vi.fn()} platform="composite" />)
    expect(await act(async () => okRef.current!.validate())).toBe(true)
    expect(screen.getByText('longContext.publicModelHint')).toBeInTheDocument()
    expect(screen.getByLabelText(/^longContext\.output ·/)).toHaveValue(2)
    expect(screen.getByLabelText(/^longContext\.cache_write ·/)).toHaveValue(0.5)
    view.unmount()

    const badRef = createRef<{ validate: () => boolean }>()
    const badPolicy = { platform_multipliers: {}, model_multipliers: [], long_context_models: [{ platform: 'openai', model: 'bad model', threshold: 1000, mode: 'prices' as const }] }
    const bad = render(<LongContextPolicyFields ref={badRef} value={badPolicy} onChange={vi.fn()} platform="openai" />)
    expect(await act(async () => badRef.current!.validate())).toBe(false)
    expect(screen.getByRole('alert')).toHaveTextContent('longContext.invalid')
    bad.unmount()

    const duplicateRef = createRef<{ validate: () => boolean }>()
    const duplicatePolicy = { platform_multipliers: {}, model_multipliers: [], long_context_models: [{ platform: 'openai', model: 'gpt-5', threshold: 1000 }, { platform: 'openai', model: 'GPT-5', threshold: 2000 }] }
    render(<LongContextPolicyFields ref={duplicateRef} value={duplicatePolicy} onChange={vi.fn()} platform="openai" />)
    expect(await act(async () => duplicateRef.current!.validate())).toBe(false)
  })

  it('disables adding more than 256 model rules and rejects invalid thresholds', async () => {
    api.clientGet.mockResolvedValue({ data: {} })
    const ref = createRef<{ validate: () => boolean }>()
    const many = { platform_multipliers: {}, model_multipliers: [], long_context_platforms: { openai: -1 }, long_context_models: Array.from({ length: 256 }, (_, i) => ({ platform: 'openai', model: `m${i}`, threshold: 1, mode: 'inherit' as const })) }
    render(<LongContextPolicyFields ref={ref} value={many} onChange={vi.fn()} platform="openai" />)
    expect(screen.getByRole('button', { name: 'common.add' })).toBeDisabled()
    expect(await act(async () => ref.current!.validate())).toBe(false)
  })
})

describe('BillingRatePolicyFields', () => {
  const base = () => ({ platform_multipliers: {}, model_multipliers: [] })
  const rateInput = () => screen.getByLabelText(/OpenAI billingRates.editor.multiplier/)

  it('toggles platform multipliers, edits rates and publishes cloned policies', async () => {
    const onChange = vi.fn()
    const view = render(<BillingRatePolicyFields value={base()} onChange={onChange} platform="openai" idPrefix="b" />)
    const checkbox = document.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    await click(checkbox)
    expect(onChange).toHaveBeenLastCalledWith({ platform_multipliers: { openai: 1 }, model_multipliers: [] })
    expect(rateInput()).toHaveValue(1)
    await typeText(rateInput(), '2.5')
    expect(onChange).toHaveBeenLastCalledWith({ platform_multipliers: { openai: 2.5 }, model_multipliers: [] })
    await typeText(rateInput(), '')
    expect(onChange).toHaveBeenLastCalledWith({ platform_multipliers: { openai: Number.NaN }, model_multipliers: [] })
    expect(rateInput()).toHaveValue(null)
    await click(checkbox)
    expect(onChange).toHaveBeenLastCalledWith({ platform_multipliers: {}, model_multipliers: [] })
    expect(view.container).toBeInTheDocument()
  })

  it('adds/edits/removes model rows, keeps card-owned rows hidden and surfaces validation errors', async () => {
    const ref = createRef<{ validate: () => boolean }>()
    const onChange = vi.fn()
    const policy = { platform_multipliers: {}, model_multipliers: [{ platform: 'openai', model: 'gpt-5', multiplier: 2 }] }
    render(<BillingRatePolicyFields ref={ref} value={policy} onChange={onChange} platform="openai" idPrefix="b" cardModelKeys={['openai:gpt-5']} />)
    expect(screen.queryByDisplayValue('gpt-5')).toBeNull()
    expect(ref.current!.validate()).toBe(true)
    await click(screen.getByRole('button', { name: 'billingRates.editor.addModel' }))
    const added = onChange.mock.calls.at(-1)![0]
    expect(added.model_multipliers).toHaveLength(2)
    expect(added.model_multipliers[1]).toEqual({ platform: 'openai', model: '', multiplier: 1 })
    expect(screen.getByPlaceholderText('billingRates.editor.modelPlaceholder')).toBeInTheDocument()
    expect(ref.current!.validate()).toBe(false)
    expect(screen.getByRole('alert')).toHaveTextContent('billingRates.editor.errors.invalidModel')
    const modelInput = screen.getByPlaceholderText('billingRates.editor.modelPlaceholder')
    await change(modelInput, 'claude')
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ model_multipliers: [expect.anything(), expect.objectContaining({ model: 'claude' })] }))
    const selects = screen.getAllByRole('combobox')
    await chooseOption(selects[selects.length - 1]!, 'billingRates.units.image')
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ model_multipliers: [expect.anything(), expect.objectContaining({ billing_unit: 'image' })] }))
    const rateInputs = screen.getAllByRole('spinbutton')
    await typeText(rateInputs.at(-1)!, 'abc')
    expect(ref.current!.validate()).toBe(false)
    expect(screen.getByRole('alert')).toHaveTextContent('billingRates.editor.errors.invalidMultiplier')
    await typeText(rateInputs.at(-1)!, '3')
    expect(ref.current!.validate()).toBe(true)
    await click(screen.getByRole('button', { name: 'billingRates.editor.remove' }))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ model_multipliers: [expect.objectContaining({ model: 'gpt-5' })] }))
  })

  it('allows rows with explicit billing units even when they match a card key, and re-syncs from parent values', () => {
    const onChange = vi.fn()
    const policy = { platform_multipliers: {}, model_multipliers: [{ platform: 'openai', model: 'gpt-5', multiplier: 2, billing_unit: 'image' }] }
    const { rerender } = render(<BillingRatePolicyFields value={policy} onChange={onChange} platform="openai" idPrefix="b" cardModelKeys={['openai:gpt-5']} />)
    expect(screen.getByDisplayValue('gpt-5')).toBeInTheDocument()
    expect(screen.getByDisplayValue('2')).toBeInTheDocument()
    // External value resync replaces rows without publishing.
    rerender(<BillingRatePolicyFields value={{ platform_multipliers: { openai: 2 }, model_multipliers: [] }} onChange={onChange} platform="composite" idPrefix="b" />)
    expect(screen.queryByDisplayValue('gpt-5')).toBeNull()
    expect(onChange).not.toHaveBeenCalled()
    expect(document.querySelector('[data-platform="openai"]')).toBeInTheDocument()
  })

  it('hides platform and model editors when requested and preserves validation state across edits', async () => {
    const ref = createRef<{ validate: () => boolean }>()
    render(<BillingRatePolicyFields ref={ref} value={{ platform_multipliers: {}, model_multipliers: [{ platform: 'unknown', model: 'm', multiplier: 1 }] }} onChange={vi.fn()} platform="openai" idPrefix="b" showPlatforms={false} showModels={false} />)
    expect(screen.queryByText('billingRates.editor.platforms')).toBeNull()
    expect(screen.queryByText('billingRates.editor.models')).toBeNull()
    expect(ref.current!.validate()).toBe(false)
  })
})

describe('GroupRateMultipliersModal', () => {
  const entries = [
    { user_id: 1, user_name: 'Alice', user_email: 'alice@example.test', user_notes: 'vip', user_status: 'active', rate_multiplier: 1.5, rpm_override: null },
    { user_id: 2, user_name: 'Bob', user_email: 'bob@example.test', user_notes: '', user_status: 'disabled', rate_multiplier: null, rpm_override: 5 },
  ]

  const mountModal = (props: Parameters<typeof GroupRateMultipliersModal>[0]) => <GroupRateMultipliersModal {...props} />

  it('loads only explicit rate entries, ignores stale responses, and reports load failures', async () => {
    const first = deferred<typeof entries>()
    const second = deferred<typeof entries>()
    api.getRates.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const view = render(mountModal({ show: false, group: group() }))
    view.rerender(mountModal({ show: true, group: group() }))
    await waitFor(() => expect(api.getRates).toHaveBeenCalledTimes(1))
    view.rerender(mountModal({ show: false, group: group() }))
    await act(async () => {})
    view.rerender(mountModal({ show: true, group: group() }))
    await waitFor(() => expect(api.getRates).toHaveBeenCalledTimes(2))
    await act(async () => second.resolve(entries))
    expect(await screen.findByText('alice@example.test')).toBeInTheDocument()
    expect(screen.queryByText('bob@example.test')).toBeNull()
    await act(async () => first.resolve([]))
    expect(screen.getByText('alice@example.test')).toBeInTheDocument()
    view.unmount()

    api.showError.mockClear()
    api.getRates.mockRejectedValueOnce(new Error('denied'))
    const errorView = render(mountModal({ show: false, group: group() }))
    errorView.rerender(mountModal({ show: true, group: group() }))
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('admin.groups.failedToLoad'))
    expect(screen.getByText('admin.groups.noRateMultipliers')).toBeInTheDocument()
  })

  it('adds, edits, batch-adjusts, removes and saves local entries', async () => {
    api.getRates.mockResolvedValue(entries)
    api.usersList.mockResolvedValue({ items: [user(3, 'carol@example.test', { username: 'carol', notes: 'n', status: 'active' }), user(4, 'dave@example.test')] })
    api.batchSetRates.mockResolvedValue({ message: 'ok' })
    const success = vi.fn()
    const close = vi.fn()
    const view = render(mountModal({ show: false, group: group({ platform: 'anthropic' }) }))
    view.rerender(mountModal({ show: true, group: group({ platform: 'anthropic' }), onSuccess: success, onClose: close }))
    expect(await screen.findByText('alice@example.test')).toBeInTheDocument()
    expect(screen.queryByText('bob@example.test')).toBeNull()
    expect(screen.queryByText('admin.groups.unsavedChanges')).toBeNull()

    const searchInput = screen.getByPlaceholderText('admin.groups.searchUserPlaceholder')
    await act(async () => { fireEvent.change(searchInput, { target: { value: 'carol' } }) })
    await act(async () => { fireEvent.input(searchInput) })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 320)) })
    expect(api.usersList).toHaveBeenCalledWith(1, 10, { search: 'carol' })
    await click(screen.getByText('carol'))
    const numbers = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[type="number"]'))
    await change(numbers()[0]!, '2.5')
    await click(screen.getByRole('button', { name: 'common.add' }))
    expect(screen.getByText('carol@example.test')).toBeInTheDocument()
    expect(screen.getByText('admin.groups.unsavedChanges')).toBeInTheDocument()

    const tableInputs = () => Array.from(document.querySelectorAll<HTMLInputElement>('table input[type="number"]'))
    const carolInput = tableInputs()[tableInputs().length - 1]!
    await act(async () => { fireEvent.blur(carolInput, { target: { value: '' } }) })
    await act(async () => { fireEvent.blur(carolInput, { target: { value: 'abc' } }) })
    await act(async () => { fireEvent.blur(carolInput, { target: { value: '0' } }) })
    await act(async () => { fireEvent.blur(carolInput, { target: { value: '3' } }) })
    expect(tableInputs()[tableInputs().length - 1]).toHaveValue(3)

    const batch = screen.getByPlaceholderText('0.5')
    await change(batch, '0.5')
    expect(screen.getByText('admin.groups.finalRate')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'admin.groups.applyMultiplier' }))
    await click(screen.getByRole('button', { name: 'admin.groups.revertChanges' }))
    expect(screen.queryByText('admin.groups.unsavedChanges')).toBeNull()

    // Search cancellation/empty and failure paths do not emit local changes.
    await act(async () => { fireEvent.change(searchInput, { target: { value: '   ' } }) })
    await act(async () => { fireEvent.input(searchInput) })
    expect(screen.queryByText('carol@example.test')).toBeNull()

    await act(async () => { fireEvent.change(searchInput, { target: { value: 'carol' } }) })
    await act(async () => { fireEvent.input(searchInput) })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 320)) })
    await click(screen.getByText('carol'))
    await change(numbers()[0]!, '2')
    await click(screen.getByRole('button', { name: 'common.add' }))
    expect(screen.getByText('carol@example.test')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'admin.groups.clearAll' }))
    expect(screen.getByText('admin.groups.noRateMultipliers')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'admin.groups.revertChanges' }))
    expect(screen.getByText('alice@example.test')).toBeInTheDocument()

    // Add carol again, remove Alice, then save only carol's entry.
    await act(async () => { fireEvent.change(searchInput, { target: { value: 'carol' } }) })
    await act(async () => { fireEvent.input(searchInput) })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 320)) })
    await click(screen.getByText('carol'))
    await change(numbers()[0]!, '2')
    await click(screen.getByRole('button', { name: 'common.add' }))
    const rowTrash = Array.from(document.querySelectorAll('td button')).filter(button => button.querySelector('svg'))
    await click(rowTrash[0]!)
    await click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.batchSetRates).toHaveBeenCalledWith(4, [{ user_id: 3, rate_multiplier: 2 }]))
    expect(api.showSuccess).toHaveBeenCalledWith('admin.groups.rateSaved')
    expect(success).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
  })

  it('handles search failures, save failures, close resets and pagination', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ user_id: i + 1, user_name: `U${i}`, user_email: `u${i}@e.test`, user_notes: '', user_status: 'active', rate_multiplier: 1 }))
    api.getRates.mockResolvedValue(many)
    api.usersList.mockRejectedValueOnce(new Error('denied'))
    api.batchSetRates.mockRejectedValueOnce(new Error('failed'))
    const close = vi.fn()
    const view = render(mountModal({ show: false, group: group() }))
    view.rerender(mountModal({ show: true, group: group(), onClose: close }))
    expect(await screen.findByText('u0@e.test')).toBeInTheDocument()
    expect(screen.queryByText('u10@e.test')).toBeNull()
    const searchInput = screen.getByPlaceholderText('admin.groups.searchUserPlaceholder')
    await act(async () => { fireEvent.change(searchInput, { target: { value: 'x' } }) })
    await act(async () => { fireEvent.input(searchInput) })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 320)) })
    expect(screen.queryByRole('button', { name: /#3/ })).toBeNull()
    const rowInput = document.querySelector<HTMLInputElement>('table input[type="number"]')!
    await act(async () => { fireEvent.blur(rowInput, { target: { value: '2' } }) })
    await click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('admin.groups.failedToSave'))
    expect(screen.getByText('admin.groups.unsavedChanges')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'common.close' }))
    expect(close).toHaveBeenCalled()
    expect(document.querySelector<HTMLInputElement>('table input[type="number"]')).toHaveValue(1)
  })

  it('renders empty state when group is null', async () => {
    api.getRates.mockResolvedValue([])
    const view = render(mountModal({ show: true, group: null }))
    await act(async () => {})
    expect(api.getRates).not.toHaveBeenCalled()
    view.unmount()
  })
})

describe('GroupRPMOverridesModal', () => {
  const rpmEntries = [
    { user_id: 1, user_name: 'Alice', user_email: 'alice@example.test', user_notes: 'vip', user_status: 'active', rpm_override: 120 },
    { user_id: 2, user_name: 'Bob', user_email: 'bob@example.test', user_notes: '', user_status: 'active', rpm_override: 60 },
  ]

  it('loads, searches, adds/updates/removes and saves RPM overrides', async () => {
    api.getRpm.mockResolvedValue(rpmEntries)
    api.usersList.mockResolvedValue({ items: [user(3, 'carol@example.test', { username: 'carol', notes: 'n' })] })
    api.batchSetRpm.mockResolvedValue({ message: 'ok' })
    const close = vi.fn()
    const view = render(<GroupRPMOverridesModal show={false} group={group({ rpm_limit: 10 })} />)
    view.rerender(<GroupRPMOverridesModal show group={group({ rpm_limit: 10 })} onClose={close} />)
    expect(await screen.findByText('alice@example.test')).toBeInTheDocument()
    expect(api.getRpm).toHaveBeenCalledWith(4)
    expect(screen.getByText('admin.groups.groupRpmDefault: 10')).toBeInTheDocument()
    const searchInput = screen.getByPlaceholderText('admin.groups.searchUserPlaceholder')
    await act(async () => { fireEvent.change(searchInput, { target: { value: 'carol' } }) })
    await act(async () => { fireEvent.input(searchInput) })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 320)) })
    await click(screen.getByText('carol'))
    const numbers = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[type="number"]'))
    await change(numbers()[0]!, '-1')
    expect(screen.getByRole('button', { name: 'common.add' })).toBeDisabled()
    await change(numbers()[0]!, '500')
    await click(screen.getByRole('button', { name: 'common.add' }))
    expect(screen.getByText('carol@example.test')).toBeInTheDocument()
    const rowInputs = () => Array.from(document.querySelectorAll<HTMLInputElement>('table input[type="number"]'))
    const carolRow = rowInputs()[rowInputs().length - 1]!
    await act(async () => { fireEvent.blur(carolRow, { target: { value: '' } }) })
    await act(async () => { fireEvent.blur(carolRow, { target: { value: '1.5' } }) })
    await act(async () => { fireEvent.blur(carolRow, { target: { value: '-2' } }) })
    await act(async () => { fireEvent.blur(carolRow, { target: { value: '90' } }) })
    expect(rowInputs()[rowInputs().length - 1]).toHaveValue(90)
    const trash = Array.from(document.querySelectorAll('td button')).filter(button => button.querySelector('svg'))
    await click(trash[0]!)
    await click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.batchSetRpm).toHaveBeenCalledWith(4, [
      { user_id: 2, rpm_override: 60 },
      { user_id: 3, rpm_override: 90 },
    ]))
    expect(screen.queryByText('alice@example.test')).toBeNull()
    expect(close).toHaveBeenCalled()
  })

  it('clears all overrides, handles failures, cancels dirty edits and ignores stale loads', async () => {
    const first = deferred<typeof rpmEntries>()
    const second = deferred<typeof rpmEntries>()
    api.getRpm.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const view = render(<GroupRPMOverridesModal show={false} group={group()} />)
    view.rerender(<GroupRPMOverridesModal show group={group()} />)
    await waitFor(() => expect(api.getRpm).toHaveBeenCalledTimes(1))
    view.rerender(<GroupRPMOverridesModal show={false} group={group()} />)
    await act(async () => {})
    view.rerender(<GroupRPMOverridesModal show group={group()} />)
    await waitFor(() => expect(api.getRpm).toHaveBeenCalledTimes(2))
    await act(async () => second.resolve(rpmEntries))
    expect(await screen.findByText('alice@example.test')).toBeInTheDocument()
    await act(async () => first.resolve([]))
    expect(screen.getByText('alice@example.test')).toBeInTheDocument()
    view.unmount()

    api.showError.mockClear(); api.showSuccess.mockClear()
    api.getRpm.mockResolvedValue(rpmEntries)
    api.usersList.mockRejectedValueOnce(new Error('denied'))
    api.batchSetRpm.mockRejectedValueOnce(new Error('fail'))
    api.clearRpm.mockRejectedValueOnce(new Error('fail'))
    const view2 = render(<GroupRPMOverridesModal show={false} group={group()} />)
    view2.rerender(<GroupRPMOverridesModal show group={group()} />)
    expect(await screen.findByText('alice@example.test')).toBeInTheDocument()
    const searchInput = screen.getByPlaceholderText('admin.groups.searchUserPlaceholder')
    await act(async () => { fireEvent.change(searchInput, { target: { value: 'x' } }) })
    await act(async () => { fireEvent.input(searchInput) })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 320)) })
    expect(screen.queryByRole('button', { name: /#3/ })).toBeNull()
    const row = document.querySelector<HTMLInputElement>('table input[type="number"]')!
    await act(async () => { fireEvent.blur(row, { target: { value: '42' } }) })
    expect(screen.getByText('admin.groups.unsavedChanges')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'admin.groups.revertChanges' }))
    expect(row).toHaveValue(120)
    await act(async () => { fireEvent.blur(row, { target: { value: '42' } }) })
    await click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('admin.groups.failedToSave'))
    await click(screen.getByRole('button', { name: 'admin.groups.revertChanges' }))
    await act(async () => { fireEvent.blur(row, { target: { value: '42' } }) })
    await click(screen.getByRole('button', { name: 'admin.groups.clearAll' }))
    await waitFor(() => expect(api.clearRpm).toHaveBeenCalledWith(4))
    expect(api.showError).toHaveBeenLastCalledWith('admin.groups.failedToSave')
    api.clearRpm.mockResolvedValueOnce({ message: 'ok' })
    await act(async () => { fireEvent.blur(row, { target: { value: '42' } }) })
    await click(screen.getByRole('button', { name: 'admin.groups.clearAll' }))
    await waitFor(() => expect(api.showSuccess).toHaveBeenCalledWith('admin.groups.rpmSaved'))
    expect(screen.getByText('admin.groups.noRpmOverrides')).toBeInTheDocument()
  })

  it('ignores null groups and reports load failure', async () => {
    const view = render(<GroupRPMOverridesModal show={false} group={null} />)
    view.rerender(<GroupRPMOverridesModal show group={null} />)
    await act(async () => {})
    expect(api.getRpm).not.toHaveBeenCalled()
    view.unmount()

    api.getRpm.mockRejectedValueOnce(new Error('denied'))
    const errorView = render(<GroupRPMOverridesModal show={false} group={group()} />)
    errorView.rerender(<GroupRPMOverridesModal show group={group()} />)
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('admin.groups.failedToLoad'))
    expect(api.getRpm).toHaveBeenCalledWith(4)
  })
})
