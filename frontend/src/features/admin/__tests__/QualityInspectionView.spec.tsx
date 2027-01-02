import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { initI18n, setLocale } from '@/i18n'
import { MemoryRouter } from 'react-router-dom'
import { renderWithQuery } from '@/features/admin-advanced/testUtils'
import * as api from '@/api/admin/qualityInspection'
import type { QualityPlan, QualityRun } from '@/api/admin/qualityInspection'
import QualityInspectionView from '../QualityInspectionView'

vi.mock('@/api/admin/qualityInspection')
const question = { id: 'numeric', version: 'bank-2', title: 'Calculation', kind: 'number' as const, prompt: '17 * 19', instructions: '', expected: '323', choices: [], unit: '', rounds: 1, enabled: true }
function plan(id: number): QualityPlan {
  return {
    id, name: 'Plan ' + id, group_id: 1, group_name: 'Group one', platform: 'openai', model: 'gpt-5.1-codex',
    endpoint: 'any', effort: 'medium', enabled: true, schedule_enabled: false, interval_minutes: 60, pause_start: '22:00',
    pause_end: '09:00', timezone: 'Asia/Shanghai', max_accounts: 1, max_saved_rounds: 20, quarantine_enabled: false,
    quarantine_cooldown_minutes: 60, quarantine_fail_rounds: 2, revision: 1, questions: [question], estimated_requests: 1, updated_at: '',
  }
}
function run(id: number): QualityRun {
  return { id, plan_id: 1, trigger: 'manual', status: 'completed', model: 'gpt-5.1-codex', effort: 'medium', request_count: 1, message: '', stats: { verdict: 'pass' }, resolved_platform: 'openai', resolved_upstream_model: '', resolved_endpoint: '', resolved_source: '', started_at: null, finished_at: null }
}
const response = { plans: [plan(1)], questions: [question], settings: { enabled: true, quarantine_enabled: true, quarantine_cooldown_minutes: 90, max_requests_per_round: 30, stability_rounds: 5 } }
beforeAll(async () => { await initI18n() })
beforeEach(async () => {
  await setLocale('en')
  vi.resetAllMocks()
  vi.mocked(api.listQualityPlans).mockResolvedValue(response)
  vi.mocked(api.listQualityGroupOptions).mockResolvedValue([{ id: 1, name: 'Group one', platform: 'openai' }])
  vi.mocked(api.listQualityRuns).mockResolvedValue([])
  vi.mocked(api.createQualityPlan).mockResolvedValue(plan(2))
  vi.mocked(api.runQualityPlan).mockResolvedValue(run(1))
  vi.mocked(api.getQualityRun).mockResolvedValue({ run: run(1), results: [] })
})

async function mount() {
  renderWithQuery(<MemoryRouter><QualityInspectionView /></MemoryRouter>)
  await screen.findByText('Plan 1')
}
async function action(label: string, more = 'More') {
  fireEvent.click(screen.getByRole('button', { name: more }))
  fireEvent.click(await screen.findByText(label))
  return within(await screen.findByRole('dialog'))
}

// The legacy workflow uses the loaded bank once, never infers opt-in from the
// global switch and confirms billable/destructive actions. Empty or failed
// history is harmless. Pagination and stale replies cannot mix plan results.
describe('quality inspection admin workflow', () => {
  it('localizes controls and explains the implemented feature limits', async () => {
    await mount()
    // The page title lives in the top bar; the page body no longer repeats it as a heading.
    expect(screen.queryByRole('heading', { name: 'Model quality inspection' })).toBeNull()
    expect(screen.getByText(/does not change account scheduling/)).toBeVisible()
    expect(screen.queryByText('新建计划')).toBeNull()
    expect(document.querySelector('select')).toBeNull()
  })
  it('creates with the loaded question bank and preserves explicit plan fields', async () => {
    await mount()
    fireEvent.click(screen.getByText('New plan'))
    const modal = screen.getByRole('dialog')
    fireEvent.change(modal.querySelector('input[name="plan-name"]')!, { target: { value: 'Weekday inspection' } })
    fireEvent.change(modal.querySelector('input[name="plan-model"]')!, { target: { value: 'gpt-5.1-codex' } })
    fireEvent.click(within(modal).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.createQualityPlan).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      name: 'Weekday inspection', model: 'gpt-5.1-codex', group_id: 1, questions: [question], schedule_enabled: false,
      quarantine_enabled: false, quarantine_cooldown_minutes: 60, revision: 0,
    })))
    await waitFor(() => expect(api.listQualityPlans).toHaveBeenCalledTimes(2))
  })
  it('does not issue a billable run when confirmation is cancelled', async () => {
    await mount()
    const dialog = await action('Run one round')
    expect(dialog.getByText(/billable requests/)).toBeVisible()
    expect(api.runQualityPlan).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByText('Cancel'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.runQualityPlan).not.toHaveBeenCalled()
    expect(api.listQualityRuns).not.toHaveBeenCalled()
  })
  it('runs only after confirmation and reports its history', async () => {
    await mount()
    const dialog = await action('Run one round')
    expect(api.runQualityPlan).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByText('Confirm'))
    await waitFor(() => expect(api.runQualityPlan).toHaveBeenCalledExactlyOnceWith(1, true))
    await waitFor(() => expect(api.listQualityRuns).toHaveBeenCalledExactlyOnceWith(1))
    expect(await screen.findByText('No inspection history yet.')).toBeVisible()
    expect(api.getQualityRun).not.toHaveBeenCalled()
  })
  it('requires explicit confirmation before deleting a plan', async () => {
    await setLocale('zh')
    await mount()
    const dialog = await action('删除', '更多')
    expect(dialog.getByText(/Plan 1/)).toBeVisible()
    expect(api.deleteQualityPlan).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByText('确认'))
    await waitFor(() => expect(api.deleteQualityPlan).toHaveBeenCalledExactlyOnceWith(1))
  })
  it('paginates plans with numbered shared pagination', async () => {
    vi.mocked(api.listQualityPlans).mockResolvedValue({ ...response, plans: Array.from({ length: 12 }, (_, i) => plan(i + 1)) })
    await mount()
    expect(document.querySelectorAll('table tbody tr')).toHaveLength(10)
    fireEvent.click(within(document.querySelector<HTMLElement>('.pagination-pages')!).getByText('2'))
    expect(document.querySelectorAll('table tbody tr')).toHaveLength(2)
    expect(screen.getByText('Plan 11')).toBeVisible()
  })
  it('ignores an older round response after a new round is selected', async () => {
    vi.mocked(api.listQualityRuns).mockResolvedValue([run(1), run(2)])
    let finish!: (data: Awaited<ReturnType<typeof api.getQualityRun>>) => void
    vi.mocked(api.getQualityRun).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      .mockResolvedValueOnce({ run: run(2), results: [{ id: 2, question_id: 'second', answer: 'fresh' } as api.QualityResult] })
    await mount()
    fireEvent.click(screen.getByText('History'))
    await waitFor(() => expect(api.getQualityRun).toHaveBeenCalledExactlyOnceWith(1))
    fireEvent.click(screen.getAllByRole('button', { name: /Manual/ })[1])
    expect(await screen.findByText('fresh')).toBeVisible()
    await act(async () => finish({ run: run(1), results: [{ id: 1, question_id: 'first', answer: 'stale' } as api.QualityResult] }))
    expect(screen.queryByText('stale')).toBeNull()
    expect(screen.getByText('fresh')).toBeVisible()
  })
  it('shows history failures without loading results or repeating the run', async () => {
    vi.mocked(api.listQualityRuns).mockRejectedValue(new Error('History unavailable'))
    await mount()
    fireEvent.click((await action('Run one round')).getByText('Confirm'))
    expect(await screen.findByRole('alert')).toHaveTextContent('History unavailable')
    expect(api.runQualityPlan).toHaveBeenCalledWith(1, true)
    expect(api.getQualityRun).not.toHaveBeenCalled()
  })

  it('edits every plan field, updates question rows and warns when the estimate exceeds the round limit', async () => {
    vi.mocked(api.updateQualityPlan).mockResolvedValue(plan(1))
    const extraQuestions = [
      { ...question, id: 'json-q', kind: 'json' as const, title: 'JSON answer', expected: '' },
      { ...question, id: 'drawing-q', kind: 'drawing' as const, title: '', expected: '' },
    ]
    vi.mocked(api.listQualityPlans).mockResolvedValueOnce({ ...response, plans: [{ ...plan(1), questions: [question, ...extraQuestions] }] })
    await mount()
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const modal = screen.getByRole('dialog')
    const [groupSelect, effortSelect] = within(modal).getAllByRole('combobox')
    expect(groupSelect).toHaveAttribute('aria-disabled', 'true')
    fireEvent.change(modal.querySelector('input[name="plan-name"]')!, { target: { value: 'Edited plan' } })
    fireEvent.change(modal.querySelector('input[name="plan-model"]')!, { target: { value: 'gpt-5.1' } })
    fireEvent.click(effortSelect!)
    fireEvent.click(await screen.findByRole('option', { name: 'high' }))
    fireEvent.click(within(modal).getAllByRole('combobox')[2]!)
    fireEvent.click(await screen.findByRole('option', { name: 'responses' }))
    const toggles = within(modal).getAllByRole('switch')
    fireEvent.click(toggles[0]!)
    fireEvent.click(toggles[0]!)
    fireEvent.click(toggles[1]!)
    fireEvent.click(toggles[2]!)
    fireEvent.change(within(modal).getByLabelText('Accounts per round'), { target: { value: '5' } })
    fireEvent.change(within(modal).getByLabelText('Rounds to retain'), { target: { value: '5' } })
    fireEvent.change(within(modal).getByLabelText('Interval (minutes)'), { target: { value: '30' } })
    fireEvent.change(within(modal).getByLabelText('Pause starts'), { target: { value: '21:00' } })
    fireEvent.change(within(modal).getByLabelText('Pause ends'), { target: { value: '08:00' } })
    fireEvent.change(within(modal).getByLabelText('Time zone'), { target: { value: 'UTC' } })
    fireEvent.change(within(modal).getByLabelText('Cooldown (minutes)'), { target: { value: '15' } })
    fireEvent.change(within(modal).getByLabelText('Consecutive failed rounds'), { target: { value: '4' } })
    fireEvent.change(within(modal).getAllByLabelText('Requests')[0]!, { target: { value: '8' } })
    fireEvent.change(within(modal).getAllByLabelText('Prompt')[0]!, { target: { value: 'Updated prompt' } })
    fireEvent.change(within(modal).getAllByLabelText('Expected answer')[0]!, { target: { value: '456' } })
    const questionChecks = within(modal).getAllByRole('checkbox')
    expect(questionChecks).toHaveLength(3)
    fireEvent.click(questionChecks[1]!)
    expect(within(modal).getByText(/Exceeds per-round limit/)).toBeInTheDocument()
    expect(within(modal).getByText('Drawing')).toBeInTheDocument()
    expect(within(modal).getByText('drawing-q')).toBeInTheDocument()
    fireEvent.click(within(modal).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.updateQualityPlan).toHaveBeenCalledWith(1, expect.objectContaining({
      name: 'Edited plan', model: 'gpt-5.1', effort: 'high', endpoint: 'responses', enabled: true,
      schedule_enabled: true, quarantine_enabled: true, max_accounts: 5, max_saved_rounds: 5,
      interval_minutes: 30, pause_start: '21:00', pause_end: '08:00', timezone: 'UTC',
      quarantine_cooldown_minutes: 15, quarantine_fail_rounds: 4,
      questions: expect.arrayContaining([expect.objectContaining({ id: 'numeric', rounds: 8, prompt: 'Updated prompt', expected: '456' }), expect.objectContaining({ id: 'json-q', enabled: false })]),
    })))
  })

  it('offers choice answers as a dropdown and submits the selected option', async () => {
    const choiceQuestion = { ...question, id: 'logic-choice', title: 'Logic choice', kind: 'choice' as const, prompt: 'Pick one', expected: '3', choices: ['1', '2', '3'] }
    vi.mocked(api.listQualityPlans).mockResolvedValueOnce({ ...response, plans: [{ ...plan(1), questions: [choiceQuestion] }] })
    vi.mocked(api.updateQualityPlan).mockResolvedValue(plan(1))
    await mount()
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const modal = screen.getByRole('dialog')
    const expected = within(modal).getByRole('combobox', { name: 'Expected answer' })
    expect(expected).toHaveTextContent('3')
    expect(modal.querySelector('input[value="3"]')).toBeNull()
    fireEvent.click(expected)
    fireEvent.click(await screen.findByRole('option', { name: '2' }))
    fireEvent.click(within(modal).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.updateQualityPlan).toHaveBeenCalledWith(1, expect.objectContaining({
      questions: [expect.objectContaining({ id: 'logic-choice', expected: '2' })],
    })))
  })

  it('previews artifacts, compares selected results, falls back when artifact lookup fails and reports compare errors', async () => {
    const longResponse = 'x'.repeat(2100)
    const resultRows = [
      { id: 11, question_id: 'q1', bank_version: '2026.1', kind: 'number', status: 'pass', answer: 'A', expected: 'E', response: 'raw-response', error_code: '', duration_ms: 123, has_artifact: true },
      { id: 12, question_id: 'q2', bank_version: '2026.1', kind: 'json', status: 'error', answer: '', expected: '', response: longResponse, error_code: 'ERR', duration_ms: null, has_artifact: false },
    ] as unknown as api.QualityResult[]
    vi.mocked(api.listQualityRuns).mockResolvedValue([
      run(1), { ...run(2), trigger: 'timer', stats: { verdict: 'pass' } }, { ...run(3), trigger: 'recheck', stats: { verdict: 'fail' } }, { ...run(4), trigger: 'custom', stats: { verdict: 'quota' } },
    ])
    vi.mocked(api.getQualityRun).mockResolvedValue({ run: run(1), results: resultRows })
    vi.mocked(api.getQualityArtifactUrl).mockResolvedValue({ url: 'https://artifact.example/11' })
    vi.mocked(api.compareQualityResults).mockResolvedValue([
      { ...resultRows[0]!, id: 11, has_artifact: true },
      { ...resultRows[1]!, id: 12, has_artifact: false },
    ])
    await mount()
    fireEvent.click(screen.getByText('History'))
    expect(await screen.findByText('Scheduled')).toBeVisible()
    expect(screen.getByText('Recheck')).toBeVisible()
    expect(screen.getByText('custom')).toBeVisible()
    expect(screen.getByText('Quota exhausted')).toBeVisible()
    expect(await screen.findByText('A')).toBeVisible()
    expect(screen.getByText('ERR')).toBeVisible()
    expect(screen.getByText('123 ms')).toBeVisible()
    expect(screen.getByText('raw-response')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Compare (0)' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'View artifact' }))
    expect(await screen.findByTitle('Artifact preview · q1')).toHaveAttribute('src', 'https://artifact.example/11')
    const artifactCard = screen.getByTitle('Artifact preview · q1').closest('.surface-subcard')!
    fireEvent.click(within(artifactCard as HTMLElement).getByRole('button', { name: 'Close' }))
    expect(screen.queryByTitle('Artifact preview · q1')).toBeNull()

    vi.mocked(api.getQualityArtifactUrl).mockRejectedValueOnce('artifact unavailable')
    fireEvent.click(screen.getByRole('button', { name: 'View artifact' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Artifact unavailable')
    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }))
    vi.mocked(api.getQualityArtifactUrl).mockResolvedValue({ url: 'https://artifact.example/11' })

    const compareBoxes = screen.getAllByRole('checkbox', { name: /Compare q/ })
    await act(async () => { fireEvent.click(compareBoxes[0]!) })
    await act(async () => { fireEvent.click(compareBoxes[1]!) })
    expect(screen.getByRole('button', { name: 'Compare (2)' })).toBeEnabled()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Compare (2)' })) })
    await waitFor(() => expect(api.compareQualityResults).toHaveBeenCalledWith([11, 12]))
    expect(await screen.findByTitle('Artifact preview · q1')).toHaveAttribute('src', 'https://artifact.example/11')
    expect(screen.getByText('Compare over time: different question versions are not directly comparable')).toBeInTheDocument()
    expect(within(screen.getByRole('dialog')).getByText(longResponse)).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: 'Expand' })[0]!)
    expect(screen.getAllByRole('button', { name: 'Back to comparison' })).not.toHaveLength(0)
    fireEvent.click(screen.getAllByRole('button', { name: 'Back to comparison' })[0]!)
    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }))

    await act(async () => { fireEvent.click(compareBoxes[0]!) })
    expect(screen.getByRole('button', { name: 'Compare (1)' })).toBeDisabled()

    vi.mocked(api.compareQualityResults).mockRejectedValueOnce('compare failed hard')
    await act(async () => { fireEvent.click(compareBoxes[0]!) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Compare (2)' })) })
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to compare results')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Close' })) })
    expect(screen.queryByTestId('quality-results')).toBeNull()
  })

  it('validates artifact messages and supports fit, raw, reload, fullscreen and request cancellation', async () => {
    const result = { id: 21, question_id: 'q1', bank_version: 'v1', kind: 'json', status: 'pass', answer: '', expected: '', response: 'full-response', error_code: '', duration_ms: 5, has_artifact: true } as api.QualityResult
    vi.mocked(api.listQualityRuns).mockResolvedValue([run(1)])
    vi.mocked(api.getQualityRun).mockResolvedValue({ run: run(1), results: [result] })
    let resolveArtifact!: (value: { url: string }) => void
    vi.mocked(api.getQualityArtifactUrl).mockImplementationOnce(() => new Promise(resolve => { resolveArtifact = resolve }))
    await mount()
    fireEvent.click(screen.getByText('History'))
    fireEvent.click(await screen.findByRole('button', { name: 'View artifact' }))
    await waitFor(() => expect(api.getQualityArtifactUrl).toHaveBeenCalledTimes(1))
    const pendingSignal = vi.mocked(api.getQualityArtifactUrl).mock.calls[0]![1]?.signal
    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }))
    await waitFor(() => expect(pendingSignal?.aborted).toBe(true))
    await act(async () => { resolveArtifact({ url: 'https://artifact.example/stale' }) })
    expect(screen.queryByTitle('Artifact preview · q1')).toBeNull()

    vi.mocked(api.getQualityArtifactUrl).mockResolvedValue({ url: 'https://artifact.example/current' })
    fireEvent.click(screen.getByRole('button', { name: 'View artifact' }))
    const frame = await screen.findByTitle('Artifact preview · q1')
    const dialog = screen.getByRole('dialog')
    const send = (data: unknown, origin = 'null', source: MessageEventSource | null = frame.contentWindow) => {
      act(() => { window.dispatchEvent(new MessageEvent('message', { data, origin, source })) })
    }
    send({ type: 'quality-preview-size', width: 640, height: 480 }, 'https://artifact.example')
    send({ type: 'quality-preview-size', width: 640, height: 480 }, 'null', window)
    send({ type: 'quality-preview-size', width: 0, height: 480 })
    expect(within(dialog).getByText('Loading…')).toBeInTheDocument()
    send({ type: 'quality-preview-size', width: 640, height: 480 })
    expect(within(dialog).queryByText('Loading…')).toBeNull()
    expect(frame).toHaveStyle({ width: '640px', height: '480px' })
    // Unscaled previews stay plain iframes without a transform layer.
    expect(frame.style.transform).toBe('')

    fireEvent.click(within(dialog).getByRole('button', { name: '100%' }))
    expect(within(dialog).getByRole('button', { name: 'Fit to window' })).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Raw response' }))
    expect(within(dialog).getByText('full-response')).toBeInTheDocument()
    expect(within(dialog).queryByTitle('Artifact preview · q1')).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show preview' }))
    expect(within(dialog).getByTitle('Artifact preview · q1')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reload' }))
    await waitFor(() => expect(api.getQualityArtifactUrl).toHaveBeenCalledTimes(3))
    await waitFor(() => expect(within(dialog).getByTitle('Artifact preview · q1')).toHaveAttribute('src', 'https://artifact.example/current'))

    fireEvent.click(within(dialog).getByRole('button', { name: 'Full screen' }))
    expect(dialog.querySelector('.modal-content')?.className).toContain('h-[100dvh]!')
    send({ type: 'quality-preview-close' }, 'null', within(dialog).getByTitle('Artifact preview · q1').contentWindow)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('reports non-Error load failures and disables creation when inspection is off', async () => {
    vi.mocked(api.listQualityPlans).mockRejectedValueOnce('gateway down')
    renderWithQuery(<MemoryRouter><QualityInspectionView /></MemoryRouter>)
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to load inspection plans')

    vi.mocked(api.listQualityPlans).mockResolvedValue({ ...response, settings: { ...response.settings, enabled: false } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Refresh' })) })
    expect(await screen.findByText(/Model quality inspection is disabled/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New plan' })).toBeDisabled()
  })
})
