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

// The Vue workflow uses the loaded bank once, never infers opt-in from the
// global switch and confirms billable/destructive actions. Empty or failed
// history is harmless. Pagination and stale replies cannot mix plan results.
describe('quality inspection admin workflow', () => {
  it('localizes controls and explains the implemented feature limits', async () => {
    await mount()
    expect(screen.getByRole('heading', { name: 'Model quality inspection' })).toBeVisible()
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
    expect(api.runQualityPlan).toHaveBeenCalledExactlyOnceWith(1, true)
    expect(api.getQualityRun).not.toHaveBeenCalled()
  })
})
