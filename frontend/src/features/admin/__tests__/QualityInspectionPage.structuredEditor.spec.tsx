import type { ReactNode } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { initI18n, setLocale } from '@/i18n'
import QualityInspectionView from '../QualityInspectionView'

const qualityAPI = vi.hoisted(() => ({ listQualityPlans: vi.fn(), listQualityGroupOptions: vi.fn(), updateQualityPlan: vi.fn(), createQualityPlan: vi.fn(), deleteQualityPlan: vi.fn(), listQualityRuns: vi.fn(), runQualityPlan: vi.fn(), compareQualityResults: vi.fn(), getQualityRun: vi.fn(), getQualityArtifactUrl: vi.fn() }))
vi.mock('@/api/admin/qualityInspection', () => qualityAPI)
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn>; showError: ReturnType<typeof vi.fn>; showSuccess: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: vi.fn(), showError: vi.fn(), showSuccess: vi.fn() }), { getState: () => ({ showToast: vi.fn(), showError: vi.fn(), showSuccess: vi.fn() }) }) }))

beforeAll(async () => { await initI18n() })

function wrapper({ children }: { children: ReactNode }) {
  return <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider></MemoryRouter>
}
const question = { id: 'q1', title: 'Question A', kind: 'number', prompt: 'Original prompt', instructions: '', expected: '4', choices: [], unit: '', rounds: 2, enabled: true, version: 'v1' }
const plan = { id: 1, group_id: 2, group_name: 'OpenAI', name: 'Quality plan', platform: 'openai', model: 'gpt-5', endpoint: 'any', effort: 'medium', enabled: true, schedule_enabled: true, interval_minutes: 60, pause_start: '22:00', pause_end: '09:00', timezone: 'UTC', max_accounts: 2, max_saved_rounds: 20, quarantine_enabled: true, quarantine_cooldown_minutes: 60, quarantine_fail_rounds: 2, revision: 7, questions: [question], estimated_requests: 4, updated_at: '2026-01-01', future_quality_contract: { nested: ['keep'] } }

beforeEach(async () => {
  await setLocale('en')
  vi.clearAllMocks()
  qualityAPI.listQualityPlans.mockResolvedValue({ plans: [plan], settings: { enabled: true, quarantine_enabled: true, quarantine_cooldown_minutes: 60, max_requests_per_round: 100, stability_rounds: 2 }, questions: [question] })
  qualityAPI.listQualityGroupOptions.mockResolvedValue([{ id: 2, name: 'OpenAI', platform: 'openai' }])
  qualityAPI.listQualityRuns.mockResolvedValue([])
  qualityAPI.updateQualityPlan.mockResolvedValue(plan)
  qualityAPI.createQualityPlan.mockResolvedValue(plan)
})

describe('structured quality plan editor', () => {
  it('preserves revision and question identity while submitting typed schedule and question changes', async () => {
    const user = userEvent.setup()
    render(<QualityInspectionView />, { wrapper })
    await screen.findByText('Quality plan')
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    const prompt = await screen.findByLabelText('Prompt')
    await waitFor(() => expect(prompt).toHaveValue('Original prompt'))
    await user.clear(prompt); await user.type(prompt, 'Updated prompt')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(qualityAPI.updateQualityPlan).toHaveBeenCalled())
    expect(qualityAPI.updateQualityPlan).toHaveBeenCalledWith(1, expect.objectContaining({ revision: 7, future_quality_contract: { nested: ['keep'] }, group_id: 2, endpoint: 'any', interval_minutes: 60, questions: [expect.objectContaining({ id: 'q1', version: 'v1', prompt: 'Updated prompt', expected: '4', rounds: 2, enabled: true })] }))
    expect(qualityAPI.updateQualityPlan.mock.calls[0][1]).not.toHaveProperty('group_name')
    expect(qualityAPI.updateQualityPlan.mock.calls[0][1]).not.toHaveProperty('estimated_requests')
  })

  it('rejects a plan with no enabled questions without writing', async () => {
    const user = userEvent.setup()
    render(<QualityInspectionView />, { wrapper })
    await screen.findByText('Quality plan')
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    const group = screen.getByText('Question A').closest('.surface-subcard') as HTMLElement
    await user.click(within(group).getByRole('checkbox'))
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(qualityAPI.updateQualityPlan).not.toHaveBeenCalled()
  })

  // legacy shows ten rounds and twenty results inline. Page boundaries must
  // preserve checked records and never compare unchecked or off-page rows.
  it('paginates runs and results and compares checkbox-selected records across result pages', async () => {
    const runs = Array.from({ length: 12 }, (_, index) => ({ id: index + 1, plan_id: 1, trigger: 'manual', status: 'completed', model: 'gpt-5', effort: 'medium', request_count: index + 11, message: '', stats: null, resolved_platform: 'openai', resolved_upstream_model: 'gpt-5', resolved_endpoint: 'responses', resolved_source: 'group', started_at: '2026-01-01', finished_at: '2026-01-01' }))
    const results = Array.from({ length: 22 }, (_, index) => ({ id: index + 1, run_id: 1, account_id: index + 1, question_id: 'q' + (index + 1), kind: 'number', status: 'pass', answer: String(index + 1), expected: '', response: '', has_artifact: false, artifact_truncated: false, first_token_ms: null, duration_ms: null, failure_class: '', error_code: '', bank_version: '', created_at: '2026-01-01' }))
    qualityAPI.listQualityRuns.mockResolvedValue(runs)
    qualityAPI.getQualityRun.mockResolvedValue({ run: runs[0], results })
    qualityAPI.compareQualityResults.mockResolvedValue([results[20], results[21]])
    const user = userEvent.setup()
    render(<QualityInspectionView />, { wrapper })
    await screen.findByText('Quality plan')
    await user.click(screen.getByRole('button', { name: 'History' }))
    const rounds = await screen.findByTestId('quality-rounds')
    const pages = (panel: HTMLElement) => within(panel.querySelector<HTMLElement>('.pagination-pages')!)
    await within(rounds).findByText('11 requests')
    await user.click(pages(rounds).getByText('2'))
    expect(within(rounds).getByText('22 requests')).toBeInTheDocument()
    expect(within(rounds).queryByText('11 requests')).not.toBeInTheDocument()
    await user.click(pages(rounds).getByRole('button', { name: 'Previous page' }))
    await user.click(within(rounds).getByText('11 requests'))
    const panel = await screen.findByTestId('quality-results')
    expect(within(panel).getByRole('checkbox', { name: 'Compare q1' })).toBeInTheDocument()
    expect(within(panel).queryByRole('checkbox', { name: 'Compare q21' })).not.toBeInTheDocument()
    await user.click(pages(panel).getByText('2'))
    await user.click(within(panel).getByRole('checkbox', { name: 'Compare q21' }))
    await user.click(within(panel).getByRole('checkbox', { name: 'Compare q22' }))
    await user.click(pages(panel).getByText('1'))
    await user.click(screen.getByRole('button', { name: 'Compare (2)' }))
    await waitFor(() => expect(qualityAPI.compareQualityResults).toHaveBeenCalledExactlyOnceWith([21, 22]))
  })

  it('does not offer plan creation while quality inspection is disabled', async () => {
    qualityAPI.listQualityPlans.mockResolvedValue({ plans: [], settings: { enabled: false, quarantine_enabled: false, quarantine_cooldown_minutes: 60, max_requests_per_round: 0, stability_rounds: 2 }, questions: [] })
    render(<QualityInspectionView />, { wrapper })
    const createButtons = await screen.findAllByRole('button', { name: 'New plan' })
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'New plan' })).toHaveLength(2))
    expect(createButtons[0]).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'New plan' })[1]).toBeDisabled()
    expect(await screen.findByText(/quality inspection is disabled/i)).toBeInTheDocument()
  })
})
