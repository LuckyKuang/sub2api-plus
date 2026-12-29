import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { initI18n, setLocale } from '@/i18n'
import { MemoryRouter } from 'react-router-dom'
import { renderWithQuery } from '@/features/admin-advanced/testUtils'
import * as api from '@/api/admin/qualityInspection'
import type { QualityPlan, QualityResult, QualityRun } from '@/api/admin/qualityInspection'
import QualityInspectionView from '../QualityInspectionView'

vi.mock('@/api/admin/qualityInspection')
const setups = vi.hoisted(() => [] as Record<string, any>[])
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return {
    ...actual,
    useSetup: (setup: Parameters<typeof actual.useSetup>[0], props: unknown) => {
      const state = actual.useSetup(setup, props)
      setups.push(state)
      return state
    },
  }
})

const question = { id: 'numeric', version: 'bank-2', title: 'Calculation', kind: 'number' as const, prompt: '17 * 19', instructions: '', expected: '323', choices: [] as string[], unit: '', rounds: 1, enabled: true }
function plan(id: number): QualityPlan {
  return {
    id, name: `Plan ${id}`, group_id: 1, group_name: 'Group one', platform: 'openai', model: 'gpt-5.1-codex',
    endpoint: 'any', effort: 'medium', enabled: true, schedule_enabled: false, interval_minutes: 60, pause_start: '22:00',
    pause_end: '09:00', timezone: 'Asia/Shanghai', max_accounts: 1, max_saved_rounds: 20, quarantine_enabled: false,
    quarantine_cooldown_minutes: 60, quarantine_fail_rounds: 2, revision: 1, questions: [{ ...question }], estimated_requests: 1, updated_at: '',
  }
}
function run(id: number): QualityRun {
  return { id, plan_id: 1, trigger: 'manual', status: 'completed', model: 'gpt-5.1-codex', effort: 'medium', request_count: 1, message: '', stats: { verdict: 'pass' }, resolved_platform: 'openai', resolved_upstream_model: '', resolved_endpoint: '', resolved_source: '', started_at: null, finished_at: null }
}
const response = () => ({ plans: [plan(1)], questions: [question], settings: { enabled: true, quarantine_enabled: false, quarantine_cooldown_minutes: 60, max_requests_per_round: 30, stability_rounds: 5 } })
const state = () => setups.filter(candidate => typeof candidate.savePlan === 'function').at(-1)!

beforeAll(async () => { await initI18n() })
beforeEach(async () => {
  await setLocale('en')
  vi.resetAllMocks()
  setups.length = 0
  vi.mocked(api.listQualityPlans).mockResolvedValue(response())
  vi.mocked(api.listQualityGroupOptions).mockResolvedValue([{ id: 1, name: 'Group one', platform: 'openai' }])
  vi.mocked(api.listQualityRuns).mockResolvedValue([])
  vi.mocked(api.getQualityRun).mockResolvedValue({ run: run(1), results: [] })
  vi.mocked(api.createQualityPlan).mockResolvedValue(plan(2))
  vi.mocked(api.updateQualityPlan).mockResolvedValue(plan(1))
  vi.mocked(api.deleteQualityPlan).mockResolvedValue({} as never)
  vi.mocked(api.runQualityPlan).mockResolvedValue(run(1))
  vi.mocked(api.getQualityArtifactUrl).mockResolvedValue({ url: 'https://artifact.example/current' })
  vi.mocked(api.compareQualityResults).mockResolvedValue([])
})

function renderView() {
  return renderWithQuery(<MemoryRouter><QualityInspectionView /></MemoryRouter>)
}
async function mount() {
  renderView()
  await screen.findByText('Plan 1')
}
async function action(label: string, more = 'More') {
  fireEvent.click(screen.getByRole('button', { name: more }))
  fireEvent.click(await screen.findByText(label))
  return within(await screen.findByRole('dialog'))
}

describe('quality inspection edge states and interactions', () => {
  it('renders loading, disabled settings, empty plans and scheduled/paused rows', async () => {
    let resolvePlans!: (value: Awaited<ReturnType<typeof api.listQualityPlans>>) => void
    vi.mocked(api.listQualityPlans).mockReturnValueOnce(new Promise(resolve => { resolvePlans = resolve }))
    renderView()
    expect(await screen.findByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()

    await act(async () => {
      resolvePlans({
        plans: [], questions: [question],
        settings: { enabled: false, quarantine_enabled: false, quarantine_cooldown_minutes: 60, max_requests_per_round: 30, stability_rounds: 5 },
      })
    })
    expect(await screen.findByText(/does not change account scheduling/)).toBeInTheDocument()
    expect(document.querySelector('a[href="/admin/settings"]')).not.toBeNull()
    expect(screen.getAllByRole('button', { name: 'New plan' }).every(button => (button as HTMLButtonElement).disabled)).toBe(true)
    expect(screen.getByText('No inspection plans yet.')).toBeInTheDocument()

    vi.mocked(api.listQualityPlans).mockResolvedValueOnce({
      plans: [plan(1), { ...plan(2), name: 'Scheduled paused', enabled: false, schedule_enabled: true, interval_minutes: 90 }],
      questions: [question],
      settings: { enabled: true, quarantine_enabled: false, quarantine_cooldown_minutes: 60, max_requests_per_round: 30, stability_rounds: 5 },
    })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Refresh' })) })
    expect(await screen.findByText('Every 90m')).toBeInTheDocument()
    expect(screen.getAllByText('Manual only').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Scheduled runs').length).toBeGreaterThan(0)
    expect(screen.getByText('Paused')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New plan' })).toBeEnabled()
  })

  it('wires select and toggle v-model controls into the saved payload', async () => {
    vi.mocked(api.listQualityPlans).mockResolvedValue({ ...response(), settings: { ...response().settings, quarantine_enabled: true } })
    await mount()
    fireEvent.click(screen.getByText('New plan'))
    const modal = screen.getByRole('dialog')
    const comboboxes = within(modal).getAllByRole('combobox')
    expect(comboboxes).toHaveLength(3)
    fireEvent.click(comboboxes[0]!)
    fireEvent.click(await screen.findByRole('option', { name: 'Group one · openai' }))
    fireEvent.click(within(modal).getAllByRole('combobox')[1]!)
    fireEvent.click(await screen.findByRole('option', { name: 'high' }))
    fireEvent.click(within(modal).getAllByRole('combobox')[2]!)
    fireEvent.click(await screen.findByRole('option', { name: 'responses' }))

    const toggles = within(modal).getAllByRole('switch')
    expect(toggles).toHaveLength(3)
    fireEvent.click(toggles[1]!)
    fireEvent.click(toggles[2]!)
    expect(state().draft.value.schedule_enabled).toBe(true)
    expect(state().draft.value.quarantine_enabled).toBe(true)

    fireEvent.change(modal.querySelector('input[name="plan-name"]')!, { target: { value: 'Interactive plan' } })
    fireEvent.change(modal.querySelector('input[name="plan-model"]')!, { target: { value: 'gpt-5.1-codex' } })
    fireEvent.change(within(modal).getByLabelText('Accounts per round'), { target: { value: '2' } })
    fireEvent.change(within(modal).getByLabelText('Rounds to retain'), { target: { value: '30' } })
    fireEvent.change(within(modal).getByLabelText('Interval (minutes)'), { target: { value: '120' } })
    fireEvent.change(within(modal).getByLabelText('Cooldown (minutes)'), { target: { value: '10' } })
    fireEvent.change(within(modal).getByLabelText('Consecutive failed rounds'), { target: { value: '3' } })
    fireEvent.change(within(modal).getByLabelText('Pause starts'), { target: { value: '21:30' } })
    fireEvent.change(within(modal).getByLabelText('Pause ends'), { target: { value: '07:30' } })
    fireEvent.change(modal.querySelector('input[placeholder="Asia/Shanghai"]')!, { target: { value: 'UTC' } })
    const questionCheck = modal.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    fireEvent.click(questionCheck)
    fireEvent.click(questionCheck)
    fireEvent.change(within(modal).getAllByLabelText('Prompt')[0]!, { target: { value: 'prompt text' } })
    fireEvent.change(within(modal).getAllByLabelText('Expected answer')[0]!, { target: { value: '323' } })

    fireEvent.click(within(modal).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.createQualityPlan).toHaveBeenCalledWith(expect.objectContaining({
      group_id: 1, name: 'Interactive plan', model: 'gpt-5.1-codex', effort: 'high', endpoint: 'responses',
      schedule_enabled: true, quarantine_enabled: true, max_accounts: 2, max_saved_rounds: 30, interval_minutes: 120,
      quarantine_cooldown_minutes: 10, quarantine_fail_rounds: 3, pause_start: '21:30', pause_end: '07:30', timezone: 'UTC',
    })))
    expect(vi.mocked(api.createQualityPlan).mock.calls[0]![0].questions[0]).toEqual(expect.objectContaining({
      rounds: 1, prompt: 'prompt text', expected: '323', enabled: true,
    }))
  })

  it('renders history pagination, result variants, artifacts and compare fallbacks', async () => {
    const results = [
      { id: 1, question_id: 'q1', bank_version: 'v1', kind: 'number', status: 'pass', answer: '42', expected: '', response: 'raw-json', error_code: '', duration_ms: 12, has_artifact: true },
      { id: 2, question_id: 'q2', bank_version: 'v1', kind: 'other', status: 'fail', answer: '', expected: 'x', response: '', error_code: 'E_FAIL', duration_ms: null, has_artifact: false },
      { id: 3, question_id: 'q3', bank_version: 'v1', kind: 'drawing', status: 'quota', answer: '', expected: '', response: '', error_code: '', duration_ms: 0, has_artifact: false },
      { id: 4, question_id: 'q4', bank_version: 'v1', kind: 'json', status: 'completed', answer: 'a', expected: 'b', response: 'r', error_code: '', duration_ms: 5, has_artifact: true },
      { id: 5, question_id: 'q5', bank_version: 'v1', kind: 'choice', status: 'weird', answer: 'a', expected: '', response: '', error_code: '', duration_ms: 1, has_artifact: false },
      ...Array.from({ length: 16 }, (_, index) => ({
        id: 6 + index, question_id: `extra-${index}`, bank_version: 'v1', kind: 'number', status: 'pass',
        answer: 'ok', expected: 'ok', response: '', error_code: '', duration_ms: 1, has_artifact: false,
      })),
    ] as unknown as QualityResult[]
    const runs = Array.from({ length: 12 }, (_, index) => ({
      ...run(index + 1),
      trigger: index === 0 ? 'timer' : index === 1 ? 'recheck' : index === 2 ? 'custom' : 'manual',
      status: index === 0 ? 'error' : index === 1 ? 'fail' : 'completed',
      stats: index === 0 ? {} : { verdict: index === 1 ? 'fail' : 'pass' },
      resolved_platform: '', resolved_upstream_model: '', message: '',
      started_at: index === 0 ? null : '2026-01-01T00:00:00Z',
    })) as unknown as QualityRun[]
    vi.mocked(api.listQualityRuns).mockResolvedValue(runs)
    vi.mocked(api.getQualityRun).mockResolvedValue({ run: runs[0]!, results })
    vi.mocked(api.getQualityArtifactUrl).mockImplementation((id: number) => {
      if (id === 4) return Promise.reject('artifact failed')
      return Promise.resolve({ url: `https://artifact.example/${id}` })
    })

    await mount()
    fireEvent.click(screen.getByText('History'))
    expect((await screen.findAllByText('Scheduled')).length).toBeGreaterThan(0)
    expect(state().pagedRuns.value).toHaveLength(10)
    expect(screen.getAllByText('Recheck').length).toBeGreaterThan(0)
    expect(screen.getAllByText('custom').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Request error').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Incorrect answer').length).toBeGreaterThan(0)
    expect(screen.getAllByText('E_FAIL').length).toBeGreaterThan(0)
    expect(screen.getAllByText('12 ms').length).toBeGreaterThan(0)
    expect(screen.getAllByText('raw-json').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Expected answer: —').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Expected answer: b').length).toBeGreaterThan(0)
    expect(state().pagedResults.value).toHaveLength(20)

    const rounds = document.querySelector<HTMLElement>('[data-testid="quality-rounds"]')!
    const resultPanel = document.querySelector<HTMLElement>('[data-testid="quality-results"]')!
    await act(async () => { fireEvent.click(within(rounds).getAllByRole('button', { name: 'Go to page 2' })[0]!) })
    expect(state().pagedRuns.value).toHaveLength(2)
    await act(async () => { fireEvent.click(within(resultPanel).getAllByRole('button', { name: 'Go to page 2' })[0]!) })
    expect(state().pagedResults.value).toHaveLength(1)
    await act(async () => { fireEvent.click(within(resultPanel).getAllByRole('button', { name: 'Go to page 1' })[0]!) })
    expect(state().pagedResults.value).toHaveLength(20)

    const viewButtons = screen.getAllByRole('button', { name: 'View artifact' })
    expect(viewButtons.length).toBeGreaterThanOrEqual(2)
    await act(async () => { fireEvent.click(viewButtons[0]!) })
    expect(await screen.findByTitle('Artifact preview · q1')).toHaveAttribute('src', 'https://artifact.example/1')
    const artifactCard = screen.getByTitle('Artifact preview · q1').closest('.surface-subcard')!
    fireEvent.click(within(artifactCard as HTMLElement).getByRole('button', { name: 'Close' }))
    expect(state().previewItems.value).toEqual([])

    await act(async () => { fireEvent.click(viewButtons[1]!) })
    expect(await screen.findByRole('alert')).toHaveTextContent('Artifact unavailable')
    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }))

    const compareBoxes = screen.getAllByRole('checkbox', { name: /^Compare q/ })
    await act(async () => { fireEvent.click(compareBoxes[0]!) })
    await act(async () => { fireEvent.click(compareBoxes[3]!) })
    await act(async () => { fireEvent.click(compareBoxes[0]!) })
    await act(async () => { fireEvent.click(compareBoxes[0]!) })
    expect(state().compareIds.value).toEqual([4, 1])
    vi.mocked(api.compareQualityResults).mockResolvedValueOnce([results[0]!, results[3]!])
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Compare (2)' })) })
    await waitFor(() => expect(api.compareQualityResults).toHaveBeenCalledWith([4, 1]))
    expect(await screen.findByTitle('Artifact preview · q1')).toHaveAttribute('src', 'https://artifact.example/1')
    expect(screen.getAllByText('raw-json').length).toBeGreaterThan(0)
    expect(screen.getByText('Compare over time: different question versions are not directly comparable')).toBeInTheDocument()
    expect(screen.getAllByText('r').length).toBeGreaterThan(0)

    await act(async () => { state().compareIds.value = [1, 2] })
    vi.mocked(api.compareQualityResults).mockRejectedValueOnce('compare string error')
    await act(async () => { await state().runCompare() })
    expect(state().error.value).toBe(state().copy.value.compareFailed)
    await act(async () => { state().compareIds.value = [1] })
    vi.mocked(api.compareQualityResults).mockClear()
    await act(async () => { await state().runCompare() })
    expect(api.compareQualityResults).not.toHaveBeenCalled()
  })

  it('handles history loading, empty rounds, errors and deleted active plans', async () => {
    let resolveRuns!: (value: QualityRun[]) => void
    vi.mocked(api.listQualityRuns).mockReturnValueOnce(new Promise(resolve => { resolveRuns = resolve }))
    await mount()
    fireEvent.click(screen.getByText('History'))
    expect(state().historyLoading.value).toBe(true)
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    await act(async () => { resolveRuns([]) })
    expect(await screen.findByText('No inspection history yet.')).toBeInTheDocument()

    let resolveRound!: (value: Awaited<ReturnType<typeof api.getQualityRun>>) => void
    vi.mocked(api.listQualityRuns).mockResolvedValueOnce([run(1)])
    vi.mocked(api.getQualityRun).mockReturnValueOnce(new Promise(resolve => { resolveRound = resolve }))
    fireEvent.click(screen.getByText('History'))
    await waitFor(() => expect(state().resultsLoading.value).toBe(true))
    await act(async () => { resolveRound({ run: run(1), results: [] }) })
    expect(await screen.findByText('No results for this round yet.')).toBeInTheDocument()

    vi.mocked(api.listQualityRuns).mockRejectedValueOnce({ not: 'error' })
    fireEvent.click(screen.getByText('History'))
    await waitFor(() => expect(state().error.value).toBe(state().copy.value.historyFailed))

    vi.mocked(api.listQualityRuns).mockResolvedValueOnce([run(1)])
    fireEvent.click(screen.getByText('History'))
    await waitFor(() => expect(state().activePlan.value?.id).toBe(1))
    vi.mocked(api.listQualityPlans).mockResolvedValueOnce({ ...response(), plans: [] })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Refresh' })) })
    await waitFor(() => expect(state().activePlan.value).toBeNull())

    vi.mocked(api.getQualityRun).mockRejectedValueOnce({ not: 'error' })
    vi.mocked(api.listQualityRuns).mockResolvedValueOnce([run(1)])
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Refresh' })) })
    fireEvent.click(screen.getByText('History'))
    await waitFor(() => expect(state().error.value).toBe(state().copy.value.roundFailed))

    vi.mocked(api.listQualityPlans).mockRejectedValueOnce('plans string error')
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(state().error.value).toBe(state().copy.value.loadFailed))
  })

  it('covers save defaults, validation fallbacks and action error labels', async () => {
    await mount()
    await act(async () => { await state().savePlan() })
    expect(api.createQualityPlan).not.toHaveBeenCalled()

    fireEvent.click(screen.getByText('New plan'))
    await act(async () => {
      state().draft.value = { id: 0, group_id: '1', questions: [{ ...question, choices: undefined }] } as never
    })
    await act(async () => { await state().savePlan() })
    expect(api.createQualityPlan).toHaveBeenLastCalledWith(expect.objectContaining({
      group_id: 1, name: '', model: '', endpoint: 'any', effort: 'medium', enabled: false, schedule_enabled: false,
      interval_minutes: 60, pause_start: '22:00', pause_end: '09:00', timezone: 'Asia/Shanghai', max_accounts: 1,
      max_saved_rounds: 20, quarantine_enabled: false, quarantine_cooldown_minutes: 60, quarantine_fail_rounds: 2, revision: 0,
    }))

    vi.mocked(api.createQualityPlan).mockRejectedValueOnce('save string')
    fireEvent.click(screen.getByText('New plan'))
    await act(async () => {
      state().draft.value = { group_id: 1, questions: [{ ...question }] } as never
      await state().savePlan()
    })
    expect(state().error.value).toBe(state().copy.value.saveFailed)
    await act(async () => { state().closeDraft() })

    vi.mocked(api.listQualityGroupOptions).mockResolvedValueOnce([])
    vi.mocked(api.listQualityPlans).mockResolvedValueOnce({ ...response(), settings: { ...response().settings, quarantine_enabled: true } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Refresh' })) })
    await act(async () => { fireEvent.click(screen.getByText('New plan')) })
    expect(state().draft.value.group_id).toBe(0)
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()

    await act(async () => { state().draft.value = null })
    vi.mocked(api.listQualityPlans).mockResolvedValueOnce({
      plans: [{ ...plan(2), questions: [{ ...question, choices: undefined }] }],
      questions: [question], settings: { ...response().settings, quarantine_enabled: true },
    })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Refresh' })) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Edit' })) })
    expect(state().draft.value.questions[0].choices).toEqual([])
    await act(async () => { state().closeDraft() })

    vi.mocked(api.runQualityPlan).mockRejectedValueOnce('run string')
    let dialog = await action('Run one round')
    await act(async () => { fireEvent.click(dialog.getByText('Confirm')) })
    await waitFor(() => expect(state().error.value).toBe(state().copy.value.runFailed))

    vi.mocked(api.deleteQualityPlan).mockRejectedValueOnce('delete string')
    dialog = await action('Delete')
    await act(async () => { fireEvent.click(dialog.getByText('Confirm')) })
    await waitFor(() => expect(state().error.value).toBe(state().copy.value.deleteFailed))

    vi.mocked(api.deleteQualityPlan).mockResolvedValueOnce({} as never)
    dialog = await action('Delete')
    await act(async () => { fireEvent.click(dialog.getByText('Cancel')) })
    expect(state().confirmation.value).toBeNull()

    expect(state().statusClass('fail')).toBe('badge-danger')
    expect(state().statusClass('quota')).toBe('badge-warning')
    expect(state().statusClass('unknown')).toBe('badge-gray')
    expect(state().statusLabel('unknown-status')).toBe('unknown-status')
    expect(state().triggerLabel('other')).toBe('other')
    expect(state().kindLabel('unknown-kind')).toBe('unknown-kind')
    expect(state().formatTime(null)).toBe('—')
    expect(state().showExpectedField({ ...question, kind: 'number', expected: '' })).toBe(true)
  })

  it('wires dialog toggle/question round models and reloads active history plans', async () => {
    vi.mocked(api.listQualityRuns).mockResolvedValue([run(1), run(2)])
    await mount()
    fireEvent.click(screen.getByText('History'))
    await waitFor(() => expect(state().activePlan.value?.id).toBe(1))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Refresh' })) })
    await waitFor(() => expect(state().activePlan.value?.id).toBe(1))
    expect(vi.mocked(api.listQualityRuns).mock.calls.length).toBeGreaterThanOrEqual(2)

    fireEvent.click(screen.getByText('New plan'))
    const modal = screen.getByRole('dialog')
    const toggles = within(modal).getAllByRole('switch')
    expect(toggles).toHaveLength(3)
    fireEvent.click(toggles[0]!)
    fireEvent.click(toggles[1]!)
    expect(state().draft.value.enabled).toBe(false)
    expect(state().draft.value.schedule_enabled).toBe(true)
    const roundInput = modal.querySelector<HTMLInputElement>('input.w-20')!
    fireEvent.change(roundInput, { target: { value: '2' } })
    expect(state().draft.value.questions[0].rounds).toBe(2)
  })
})
