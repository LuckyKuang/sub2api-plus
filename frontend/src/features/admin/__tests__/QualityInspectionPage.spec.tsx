import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import QualityInspectionPage from '@/features/admin/QualityInspectionPage'
import { renderWithQuery } from '@/features/admin-advanced/testUtils'

const api = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), run: vi.fn(), runs: vi.fn(), runDetail: vi.fn(), artifactURL: vi.fn(), compare: vi.fn(), groupOptions: vi.fn() }))
vi.mock('@/api/admin/qualityInspection', () => ({
  listQualityPlans: api.list, createQualityPlan: api.create, updateQualityPlan: api.update, deleteQualityPlan: api.delete,
  runQualityPlan: api.run, listQualityRuns: api.runs, getQualityRun: api.runDetail,
  getQualityArtifactUrl: api.artifactURL, compareQualityResults: api.compare, listQualityGroupOptions: api.groupOptions,
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue || key }) }))

async function more() {
  fireEvent.click(await screen.findByRole('button', { name: 'More' }))
}
const plan = { id: 1, name: 'Smoke', group_id: 2, group_name: 'Default', model: 'gpt', endpoint: '', effort: '', enabled: false, schedule_enabled: false, interval_minutes: 60, revision: 1, questions: [] }

describe('QualityInspectionPage requirements', () => {
  beforeEach(() => {
    vi.clearAllMocks(); api.list.mockResolvedValue({ plans: [plan], settings: {}, questions: [] }); api.groupOptions.mockResolvedValue([{ id: 2, name: 'Default', platform: 'openai' }]); api.run.mockResolvedValue({ id: 9, status: 'running', message: 'started' }); api.runs.mockResolvedValue([]); api.runDetail.mockResolvedValue({ run: { id: 9, status: 'running' }, results: [] })
  })
  // Success/side effect: run requires confirmation, then explicitly confirms upstream execution.
  it('runs a plan only after confirmation and displays the latest history result', async () => {
    api.list.mockResolvedValue({ plans: [{ ...plan, enabled: true }], settings: { enabled: true }, questions: [] })
    api.runs.mockResolvedValue([{ id: 9, trigger: 'manual', status: 'running', request_count: 1, message: 'started' }])
    renderWithQuery(<QualityInspectionPage />)
    await more()
    fireEvent.click(await screen.findByText('Run now'))
    expect(api.run).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Run inspection' }))
    await waitFor(() => expect(api.run).toHaveBeenCalledWith(1, true))
    await waitFor(() => expect(api.runs).toHaveBeenCalledExactlyOnceWith(1))
    await waitFor(() => expect(api.runDetail).toHaveBeenCalledExactlyOnceWith(9))
    expect(within(screen.getByTestId('quality-results')).getByText('started')).toBeVisible()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  // legacy permits either status to open confirmation. The initial click cannot
  // delete, and the action stays locked throughout the confirmed request.
  it('requires confirmation before deleting an enabled plan and forbids a second submission', async () => {
    api.list.mockResolvedValue({ plans: [{ ...plan, enabled: true }], settings: {}, questions: [] })
    renderWithQuery(<QualityInspectionPage />)
    expect(await screen.findByText('Smoke')).toBeInTheDocument()
    let finish!: () => void
    api.delete.mockReturnValue(new Promise<void>(resolve => { finish = resolve }))
    await more()
    fireEvent.click(await screen.findByText('Delete'))
    const confirm = within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm' })
    expect(api.delete).not.toHaveBeenCalled()
    fireEvent.click(confirm)
    await waitFor(() => expect(confirm).toBeDisabled())
    fireEvent.click(confirm)
    expect(api.delete).toHaveBeenCalledExactlyOnceWith(1)
    finish()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
  // Success: structured question edits reach the payload; blank prompts block save.
  it('edits questions without JSON and rejects an enabled blank prompt', async () => {
    api.list.mockResolvedValue({ plans: [{ ...plan, enabled: true, questions: [{ id: 'q1', kind: 'text', title: 'Question', prompt: 'Original', rounds: 1, enabled: true }] }], settings: { enabled: true }, questions: [] })
    renderWithQuery(<QualityInspectionPage />)
    fireEvent.click(await screen.findByText('Edit'))
    fireEvent.change(screen.getByLabelText('Prompt'), { target: { value: 'Changed prompt' } })
    expect(screen.queryByLabelText('admin.qualityInspection.questionsJSON')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('quality-plan-save'))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(1, expect.objectContaining({ questions: [expect.objectContaining({ prompt: 'Changed prompt' })] })))
  })
  // Boundary: blank enabled question prompts are invalid and cannot trigger a write.
  it('blocks saving when an enabled question has no prompt', async () => {
    api.list.mockResolvedValue({ plans: [{ ...plan, questions: [{ id: 'q1', kind: 'text', title: 'Question', prompt: '', rounds: 1, enabled: true }] }], settings: { enabled: true }, questions: [] })
    renderWithQuery(<QualityInspectionPage />)
    fireEvent.click(await screen.findByText('Edit'))
    expect(screen.getByTestId('quality-plan-save')).toBeDisabled()
    expect(api.update).not.toHaveBeenCalled()
  })
  // Success: choice answers come from the question's options, never free text.
  it('selects a choice answer from its options instead of free text', async () => {
    api.list.mockResolvedValue({ plans: [{ ...plan, enabled: true, questions: [{ id: 'logic-choice', kind: 'choice', title: 'Logic', prompt: 'Pick one', expected: '3', choices: ['1', '2', '3'], rounds: 1, enabled: true }] }], settings: { enabled: true }, questions: [] })
    renderWithQuery(<QualityInspectionPage />)
    fireEvent.click(await screen.findByText('Edit'))
    fireEvent.click(screen.getByRole('button', { name: 'Expected answer' }))
    fireEvent.click(await screen.findByRole('button', { name: '2' }))
    fireEvent.click(screen.getByTestId('quality-plan-save'))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(1, expect.objectContaining({
      questions: [expect.objectContaining({ id: 'logic-choice', expected: '2' })],
    })))
  })
  // Security/success: generated artifacts are isolated from the admin origin.
  it('renders artifacts in a script-only sandbox without same-origin access', async () => {
    api.runs.mockResolvedValue([{ id: 9, status: 'completed', message: '' }])
    api.runDetail.mockResolvedValue({ run: { id: 9, status: 'completed' }, results: [{ id: 10, question_id: 'q1', answer: 'ok', response: 'raw', status: 'pass', has_artifact: true }] })
    api.artifactURL.mockResolvedValue({ url: 'https://artifact.test/result' })
    renderWithQuery(<QualityInspectionPage />)
    fireEvent.click(await screen.findByText('History'))
    await waitFor(() => expect(api.runDetail).toHaveBeenCalledExactlyOnceWith(9))
    fireEvent.click(await screen.findByText('View artifact'))
    await waitFor(() => expect(screen.getByTitle('Artifact preview')).toHaveAttribute('sandbox', 'allow-scripts'))
    expect(screen.getByTitle('Artifact preview')).toHaveAttribute('src', 'https://artifact.test/result')
  })
  // Boundary: delete requires confirmation and cancellation has no side effect.
  it('cancels deletion without writing', async () => {
    renderWithQuery(<QualityInspectionPage />)
    await more()
    fireEvent.click(await screen.findByText('Delete'))
    expect(api.delete).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(api.delete).not.toHaveBeenCalled()
  })
})
