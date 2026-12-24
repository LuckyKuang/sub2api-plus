import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { chooseSelect } from '@/__tests__/helpers/select'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { createPinia } from 'pinia'
import en from '@/i18n/locales/en'
import zh from '@/i18n/locales/zh'
import QualityInspectionView from '../QualityInspectionView.vue'
import * as api from '@/api/admin/qualityInspection'
import type { QualityPlan, QualityRun } from '@/api/admin/qualityInspection'

vi.mock('@/api/admin/qualityInspection')
vi.mock('@/components/layout/AppLayout.vue', () => ({ default: { template: '<main><slot /></main>' } }))
const dialog = { props: ['show', 'title'], template: '<section v-if="show" role="dialog"><h2>{{ title }}</h2><slot name="header-actions" /><button @click="$emit(\'close\')">Close modal</button><slot /><slot name="footer" /></section>' }
const question = { id: 'numeric', title: 'Calculation', kind: 'number' as const, prompt: '17 * 19', instructions: '', expected: '323', choices: [], unit: '', rounds: 1, enabled: true }
const plan = (id: number): QualityPlan => ({ id, name: `Plan ${id}`, group_id: 1, group_name: 'Group one', platform: 'openai', model: 'gpt-5.1-codex', endpoint: 'any', effort: 'medium', enabled: true, schedule_enabled: false, interval_minutes: 60, pause_start: '22:00', pause_end: '09:00', timezone: 'Asia/Shanghai', max_accounts: 1, max_saved_rounds: 20, quarantine_enabled: false, quarantine_cooldown_minutes: 60, quarantine_fail_rounds: 2, revision: 1, questions: [{ ...question }], estimated_requests: 1, updated_at: '' })
const run = (id: number): QualityRun => ({ id, plan_id: 1, trigger: 'manual', status: 'completed', model: 'gpt-5.1-codex', effort: 'medium', request_count: 1, message: '', stats: { verdict: 'pass' }, resolved_platform: 'openai', resolved_upstream_model: '', resolved_endpoint: '', resolved_source: '', started_at: null, finished_at: null })
let wrapper: VueWrapper
function render(locale = 'en') {
  wrapper = mount(QualityInspectionView, { attachTo: document.body, global: { plugins: [createPinia(), createI18n({ legacy: false, locale, messages: { en, zh }, warnHtmlMessage: false })], stubs: { BaseDialog: dialog, RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } } })
  return wrapper
}
function button(text: string) { return wrapper.findAll('button').find(b => b.text() === text)! }
async function action(key: string) {
  wrapper.findComponent({ name: 'ActionMenu' }).vm.$emit('select', key)
  await flushPromises()
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(api.listQualityPlans).mockResolvedValue({ plans: [plan(1)], questions: [question], settings: { enabled: true, quarantine_enabled: false, quarantine_cooldown_minutes: 60, max_requests_per_round: 30, stability_rounds: 5 } })
  vi.mocked(api.listQualityGroupOptions).mockResolvedValue([{ id: 1, name: 'Group one', platform: 'openai' }])
  vi.mocked(api.listQualityRuns).mockResolvedValue([])
  vi.mocked(api.getQualityRun).mockResolvedValue({ run: run(1), results: [] })
  vi.mocked(api.getQualityArtifactUrl).mockResolvedValue({ url: 'https://artifact.example/current' })
  vi.mocked(api.compareQualityResults).mockResolvedValue([])
})
afterEach(() => { wrapper?.unmount(); document.body.innerHTML = '' })

// CONTRIBUTING: shared console controls, localized labels, numbered pagination;
// MODEL_QUALITY_INSPECTION: billable manual runs require confirmation.
describe('quality inspection admin workflow', () => {
  it('localizes controls and explains the implemented feature limits', async () => {
    render(); await flushPromises()
    expect(wrapper.text()).toContain('Model quality inspection')
    expect(wrapper.text()).toContain('does not change account scheduling')
    expect(wrapper.text()).not.toContain('新建计划')
    expect(wrapper.find('select').exists()).toBe(false)
  })
  it('creates with the loaded question bank and preserves explicit plan fields', async () => {
    render(); await flushPromises(); await button('New plan').trigger('click')
    const dialog = wrapper.find('[role="dialog"]')
    await dialog.find('input[name="plan-name"]').setValue('Weekday inspection')
    await dialog.find('input[name="plan-model"]').setValue('gpt-5.1-codex')
    await button('Save').trigger('click'); await flushPromises()
    expect(api.createQualityPlan).toHaveBeenCalledWith(expect.objectContaining({ name: 'Weekday inspection', model: 'gpt-5.1-codex', group_id: 1, questions: [question], schedule_enabled: false }))
    expect(api.listQualityPlans).toHaveBeenCalledTimes(2) // initial + successful save, no duplicate bank load
  })
  it('does not issue a billable run when confirmation is cancelled', async () => {
    render(); await flushPromises(); await action('run')
    expect(wrapper.find('[role="dialog"]').text()).toContain('billable requests')
    expect(api.runQualityPlan).not.toHaveBeenCalled()
    await button('Cancel').trigger('click'); await flushPromises()
    expect(api.runQualityPlan).not.toHaveBeenCalled()
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
  })
  it('runs only after confirmation and reports its history', async () => {
    render(); await flushPromises(); await action('run')
    await button('Confirm').trigger('click'); await flushPromises()
    expect(api.runQualityPlan).toHaveBeenCalledExactlyOnceWith(1, true)
    expect(api.listQualityRuns).toHaveBeenCalledWith(1)
  })
  it('requires explicit confirmation before deleting a plan', async () => {
    render('zh'); await flushPromises(); await action('delete')
    expect(api.deleteQualityPlan).not.toHaveBeenCalled()
    expect(wrapper.find('[role="dialog"]').text()).toContain('Plan 1')
    await button('确认').trigger('click'); await flushPromises()
    expect(api.deleteQualityPlan).toHaveBeenCalledExactlyOnceWith(1)
  })
  it('paginates plans with numbered shared pagination', async () => {
    const data = await vi.mocked(api.listQualityPlans).getMockImplementation()!()
    vi.mocked(api.listQualityPlans).mockResolvedValue({ ...data, plans: Array.from({ length: 12 }, (_, i) => plan(i + 1)) })
    render(); await flushPromises()
    expect(wrapper.findAll('table tbody tr')).toHaveLength(10)
    wrapper.findComponent({ name: 'Pagination' }).vm.$emit('update:page', 2); await flushPromises()
    expect(wrapper.findAll('table tbody tr')).toHaveLength(2)
    expect(wrapper.find('table tbody').text()).toContain('Plan 11')
  })
  it('bounds comparison selection and ignores artifacts from a replaced round', async () => {
    const results = Array.from({ length: 5 }, (_, index) => ({
      id: index + 1, question_id: `question-${index + 1}`, kind: 'number', status: 'pass',
      answer: '323', expected: '323', response: '', error_code: '', duration_ms: 1, has_artifact: true,
    } as api.QualityResult))
    vi.mocked(api.listQualityRuns).mockResolvedValue([run(1), run(2)])
    vi.mocked(api.getQualityRun).mockResolvedValue({ run: run(1), results })
    let resolveStaleArtifact!: (value: { url: string }) => void
    vi.mocked(api.getQualityArtifactUrl)
      .mockResolvedValueOnce({ url: 'https://artifact.example/current' })
      .mockResolvedValueOnce({ url: 'https://artifact.example/current' })
      .mockReturnValueOnce(new Promise(resolve => { resolveStaleArtifact = resolve }))
    vi.mocked(api.compareQualityResults).mockResolvedValueOnce([results[0], results[1]])

    render(); await flushPromises(); await button('History').trigger('click'); await flushPromises()
    const checkboxes = wrapper.findAll('input[type="checkbox"]')
    for (const checkbox of checkboxes) await checkbox.setValue(true)
    expect(checkboxes[4].attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('Compare (4)')
    await wrapper.findAll('button').find(item => item.text().startsWith('Compare (4)'))!.trigger('click')
    await flushPromises()
    expect(api.compareQualityResults).toHaveBeenCalledWith([1, 2, 3, 4])
    expect(wrapper.text()).toContain('question-1')
    expect((wrapper.vm as any).previewItems).toHaveLength(2)
    expect(wrapper.find('iframe[src="https://artifact.example/current"]').exists()).toBe(true)

    await wrapper.findAll('button').find(item => item.text().trim() === 'Reload')!.trigger('click')
    await flushPromises()
    expect(api.getQualityArtifactUrl).toHaveBeenCalledTimes(3)
    await wrapper.findAll('button').find(item => item.text().includes('Manual'))!.trigger('click')
    await flushPromises()
    resolveStaleArtifact({ url: 'https://artifact.example/obsolete' }); await flushPromises()
    expect(wrapper.find('iframe[src="https://artifact.example/obsolete"]').exists()).toBe(false)
    expect((wrapper.vm as any).previewItems).toEqual([])
  })

  it('ignores an older round response after a new round is selected', async () => {
    vi.mocked(api.listQualityRuns).mockResolvedValue([run(1), run(2)])
    let resolveOld!: (value: Awaited<ReturnType<typeof api.getQualityRun>>) => void
    vi.mocked(api.getQualityRun).mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve }))
    render(); await flushPromises(); await button('History').trigger('click'); await flushPromises()
    const roundButtons = wrapper.findAll('button').filter(b => b.text().includes('Manual'))
    await roundButtons[1].trigger('click'); await flushPromises()
    resolveOld({ run: run(1), results: [{ id: 1, question_id: 'old-response', answer: 'stale' } as api.QualityResult] }); await flushPromises()
    expect(wrapper.text()).not.toContain('stale')
  })

  it('edits an existing plan with cloned questions, saves it, and surfaces save errors', async () => {
    vi.mocked(api.updateQualityPlan).mockResolvedValue({ plan: plan(1), questions: [question] } as any)
    render(); await flushPromises()
    const vm = wrapper.vm as any
    const originalChoices = vm.plans[0].questions[0].choices
    await button('Edit').trigger('click')
    const dialog = wrapper.find('[role="dialog"]')
    expect((dialog.find('input[name="plan-name"]').element as HTMLInputElement).value).toBe('Plan 1')
    vm.draft.questions[0].choices.push('extra-choice')
    expect(originalChoices).toEqual([])

    await dialog.find('input[name="plan-name"]').setValue('Edited plan')
    await dialog.find('input[name="plan-model"]').setValue('gpt-edited')
    vm.draft.max_accounts = 2
    vm.draft.interval_minutes = 90
    vm.draft.pause_start = '21:30'
    vm.draft.quarantine_enabled = true
    vm.draft.questions[0].enabled = false
    await flushPromises()
    expect(vm.enabledQuestionCount).toBe(0)
    expect(vm.estimated).toBe(0)
    expect(button('Save').attributes('disabled')).toBeDefined()
    vm.draft.questions[0].enabled = true
    await flushPromises()
    await dialog.find('textarea').setValue('updated prompt')
    await dialog.find('input[type="checkbox"]').setValue(false)
    await dialog.find('input[type="checkbox"]').setValue(true)
    await flushPromises()
    await button('Save').trigger('click')
    await flushPromises()
    expect(api.updateQualityPlan).toHaveBeenCalledWith(1, expect.objectContaining({
      group_id: 1,
      name: 'Edited plan',
      model: 'gpt-edited',
      max_accounts: 2,
      interval_minutes: 90,
      pause_start: '21:30',
      quarantine_enabled: true,
      questions: [expect.objectContaining({ id: 'numeric', prompt: 'updated prompt', enabled: true })],
    }))
    expect(api.listQualityPlans).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)

    vi.mocked(api.updateQualityPlan).mockRejectedValueOnce(new Error('save boom'))
    await button('Edit').trigger('click')
    await button('Save').trigger('click')
    await flushPromises()
    expect(wrapper.find('[role="dialog"]').text()).toContain('save boom')
    const cancelButton = wrapper.find('[role="dialog"]').findAll('button').find(item => item.text() === 'Cancel')!
    await cancelButton.trigger('click')
    await flushPromises()
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
  })

  it('offers choice answers as a dropdown and submits the selected option', async () => {
    const choiceQuestion = { ...question, id: 'logic-choice', title: 'Logic choice', kind: 'choice' as const, prompt: 'Pick one', expected: '3', choices: ['1', '2', '3'] }
    const data = await vi.mocked(api.listQualityPlans).getMockImplementation()!()
    vi.mocked(api.listQualityPlans).mockResolvedValue({ ...data, plans: [{ ...plan(1), questions: [choiceQuestion] }] })
    vi.mocked(api.updateQualityPlan).mockResolvedValue(plan(1))
    render(); await flushPromises()
    await button('Edit').trigger('click')
    const dialog = wrapper.find('[role="dialog"]')
    const trigger = dialog.find('[role="combobox"][aria-label="Expected answer"]')
    expect(trigger.exists()).toBe(true)
    expect(trigger.text()).toContain('3')
    expect(dialog.findAll('input').some(input => (input.element as HTMLInputElement).value === '3')).toBe(false)
    await chooseSelect(trigger, '2')
    expect((wrapper.vm as any).draft.questions[0].expected).toBe('2')
    await button('Save').trigger('click'); await flushPromises()
    expect(api.updateQualityPlan).toHaveBeenCalledWith(1, expect.objectContaining({
      questions: [expect.objectContaining({ id: 'logic-choice', expected: '2' })],
    }))
  })

  it('guards draft closing while saving and flags request estimates above the round limit', async () => {
    render(); await flushPromises(); await button('New plan').trigger('click')
    const vm = wrapper.vm as any

    vm.saving = true
    vm.closeDraft()
    expect(vm.draft).not.toBeNull()
    vm.saving = false
    await flushPromises()
    const cancel = wrapper.find('[role="dialog"]').findAll('button').find(item => item.text() === 'Cancel')!
    await cancel.trigger('click')
    await flushPromises()
    expect(vm.draft).toBeNull()

    await button('New plan').trigger('click')
    vm.draft.max_accounts = 5
    vm.draft.questions[0].rounds = 3
    vm.draft.questions.push(
      { ...question, id: 'choice', kind: 'choice', choices: ['a', 'b'] },
      { ...question, id: 'json', kind: 'json' },
      { ...question, id: 'drawing', kind: 'drawing', expected: '' },
    )
    vm.draft.questions.forEach((item: any) => { item.rounds = 3 })
    await flushPromises()
    expect(vm.estimated).toBe(60)
    expect(vm.exceedsMaxRequests).toBe(true)
    expect(wrapper.find('[role="dialog"]').text()).toMatch(/30/)
    expect(vm.kindBadgeClass('number')).toBe('badge-primary')
    expect(vm.kindBadgeClass('json')).toBe('badge-purple')
    expect(vm.kindBadgeClass('drawing')).toBe('badge-warning')
    expect(vm.kindBadgeClass('other')).toBe('badge-gray')
    expect(vm.showExpectedField({ ...question, kind: 'drawing', expected: '' })).toBe(false)
    expect(vm.showExpectedField({ ...question, kind: 'drawing', expected: 'x' })).toBe(true)
  })

  it('closes active history when its plan is deleted and reports load failures', async () => {
    render(); await flushPromises()
    vi.mocked(api.listQualityRuns).mockResolvedValue([run(1)])
    await button('History').trigger('click')
    await flushPromises()
    expect((wrapper.vm as any).activePlan?.id).toBe(1)

    await action('delete')
    await button('Confirm').trigger('click')
    await flushPromises()
    expect(api.deleteQualityPlan).toHaveBeenCalledWith(1)
    expect((wrapper.vm as any).activePlan).toBeNull()
    expect((wrapper.vm as any).runs).toEqual([])
    expect((wrapper.vm as any).results).toEqual([])

    vi.mocked(api.listQualityRuns).mockRejectedValueOnce(new Error('history boom'))
    await button('History').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('history boom')

    vi.mocked(api.listQualityPlans).mockRejectedValueOnce(new Error('plans boom'))
    wrapper.unmount()
    render(); await flushPromises()
    expect(wrapper.text()).toContain('plans boom')
  })
})

describe('quality inspection edge states and interactions', () => {
  it('renders loading, disabled settings, empty plans and scheduled/paused rows', async () => {
    let resolvePlans!: (value: Awaited<ReturnType<typeof api.listQualityPlans>>) => void
    vi.mocked(api.listQualityPlans).mockReturnValueOnce(new Promise((resolve) => { resolvePlans = resolve }))
    render()
    await flushPromises()
    expect(wrapper.text()).toContain('Loading…')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)

    resolvePlans({
      plans: [],
      questions: [question],
      settings: {
        enabled: false,
        quarantine_enabled: false,
        quarantine_cooldown_minutes: 60,
        max_requests_per_round: 30,
        stability_rounds: 5,
      },
    })
    await flushPromises()
    expect(wrapper.text()).toContain('does not change account scheduling')
    expect(wrapper.get('a[href="/admin/settings"]').exists()).toBe(true)
    expect(button('New plan').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('No inspection plans yet.')

    vi.mocked(api.listQualityPlans).mockResolvedValueOnce({
      plans: [
        plan(1),
        { ...plan(2), name: 'Scheduled paused', enabled: false, schedule_enabled: true, interval_minutes: 90 },
      ],
      questions: [question],
      settings: {
        enabled: true,
        quarantine_enabled: false,
        quarantine_cooldown_minutes: 60,
        max_requests_per_round: 30,
        stability_rounds: 5,
      },
    })
    await button('Refresh').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Every 90m')
    expect(wrapper.text()).toContain('Manual only')
    expect(wrapper.text()).toContain('Scheduled')
    expect(wrapper.text()).toContain('Paused')
    expect(button('New plan').attributes('disabled')).toBeUndefined()
  })

  it('wires select and toggle v-model controls into the saved payload', async () => {
    render(); await flushPromises(); await button('New plan').trigger('click')
    const dialog = wrapper.find('[role="dialog"]')
    const selects = dialog.findAllComponents({ name: 'Select' })
    expect(selects.length).toBe(3)
    await selects[0].vm.$emit('update:modelValue', 1)
    await selects[1].vm.$emit('update:modelValue', 'high')
    await selects[2].vm.$emit('update:modelValue', 'responses')
    const toggles = dialog.findAllComponents({ name: 'Toggle' })
    expect(toggles.length).toBe(3)
    await toggles[1].vm.$emit('update:modelValue', true)
    await toggles[2].vm.$emit('update:modelValue', true)

    await dialog.find('input[name="plan-name"]').setValue('Interactive plan')
    await dialog.find('input[name="plan-model"]').setValue('gpt-5.1-codex')
    const numbers = dialog.findAll('input[type="number"]')
    await numbers[0].setValue('2')
    await numbers[1].setValue('30')
    await numbers[2].setValue('120')
    await numbers[3].setValue('10')
    await numbers[4].setValue('3')
    const times = dialog.findAll('input[type="time"]')
    await times[0].setValue('21:30')
    await times[1].setValue('07:30')
    await dialog.get('input[placeholder="Asia/Shanghai"]').setValue('UTC')
    const checkboxes = dialog.findAll('input[type="checkbox"]')
    await checkboxes[0].setValue(false)
    await checkboxes[0].setValue(true)
    await dialog.find('textarea').setValue('prompt text')
    const monoInputs = dialog.findAll('input.font-mono.text-sm')
    await monoInputs[monoInputs.length - 1].setValue('323')

    await button('Save').trigger('click')
    await flushPromises()
    expect(api.createQualityPlan).toHaveBeenCalledWith(expect.objectContaining({
      group_id: 1,
      name: 'Interactive plan',
      model: 'gpt-5.1-codex',
      effort: 'high',
      endpoint: 'responses',
      schedule_enabled: true,
      quarantine_enabled: true,
      max_accounts: 2,
      max_saved_rounds: 30,
      interval_minutes: 120,
      quarantine_cooldown_minutes: 10,
      quarantine_fail_rounds: 3,
      pause_start: '21:30',
      pause_end: '07:30',
      timezone: 'UTC',
    }))
    expect(api.createQualityPlan.mock.calls[0][0].questions[0]).toEqual(expect.objectContaining({
      rounds: 1,
      prompt: 'prompt text',
      expected: '323',
      enabled: true,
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
        id: 6 + index,
        question_id: `extra-${index}`,
        bank_version: 'v1',
        kind: 'number',
        status: 'pass',
        answer: 'ok',
        expected: 'ok',
        response: '',
        error_code: '',
        duration_ms: 1,
        has_artifact: false,
      })),
    ] as api.QualityResult[]
    const runs = Array.from({ length: 12 }, (_, index) => ({
      ...run(index + 1),
      trigger: index === 0 ? 'timer' : index === 1 ? 'recheck' : index === 2 ? 'custom' : 'manual',
      status: index === 0 ? 'error' : index === 1 ? 'fail' : 'completed',
      stats: index === 0 ? {} : { verdict: index === 1 ? 'fail' : 'pass' },
      resolved_platform: '',
      resolved_upstream_model: '',
      message: '',
      started_at: index === 0 ? null : '2026-01-01T00:00:00Z',
    })) as api.QualityRun[]
    vi.mocked(api.listQualityRuns).mockResolvedValue(runs)
    vi.mocked(api.getQualityRun).mockResolvedValue({ run: runs[0], results })
    vi.mocked(api.getQualityArtifactUrl).mockImplementation((id: number) => {
      if (id === 4) return Promise.reject('artifact failed')
      return Promise.resolve({ url: `https://artifact.example/${id}` })
    })

    render(); await flushPromises(); await button('History').trigger('click'); await flushPromises()
    const vm = wrapper.vm as any
    expect(vm.pagedRuns).toHaveLength(10)
    expect(wrapper.text()).toContain('Scheduled')
    expect(wrapper.text()).toContain('Recheck')
    expect(wrapper.text()).toContain('custom')
    expect(wrapper.text()).toContain('Request error')
    expect(wrapper.text()).toContain('Incorrect answer')
    expect(wrapper.text()).toContain('—')
    expect(wrapper.text()).toContain('E_FAIL')
    expect(wrapper.text()).toContain('12 ms')
    expect(wrapper.text()).toContain('raw-json')
    expect(wrapper.text()).toContain('Expected answer: —')
    expect(wrapper.text()).toContain('Expected answer: b')
    expect(vm.pagedResults).toHaveLength(20)

    wrapper.findAllComponents({ name: 'Pagination' })[1].vm.$emit('update:page', 2)
    await flushPromises()
    expect(vm.pagedRuns).toHaveLength(2)
    wrapper.findAllComponents({ name: 'Pagination' })[2].vm.$emit('update:page', 2)
    await flushPromises()
    expect(vm.pagedResults).toHaveLength(1)
    wrapper.findAllComponents({ name: 'Pagination' })[2].vm.$emit('update:page', 1)
    await flushPromises()

    const viewButtons = wrapper.findAll('button').filter((item) => item.text() === 'View artifact')
    expect(viewButtons.length).toBeGreaterThanOrEqual(2)
    await viewButtons[0].trigger('click')
    await flushPromises()
    expect(wrapper.get('iframe[src="https://artifact.example/1"]').exists()).toBe(true)
    await button('Close modal').trigger('click')
    expect(vm.previewItems).toEqual([])

    const remainingViewButtons = wrapper.findAll('button').filter((item) => item.text() === 'View artifact')
    await remainingViewButtons[1].trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Artifact unavailable')

    const compareChecks = wrapper.findAll('tbody input[type="checkbox"]')
    await compareChecks[0].setValue(true)
    await compareChecks[3].setValue(true)
    await compareChecks[0].setValue(false)
    await compareChecks[0].setValue(true)
    expect(vm.compareIds).toEqual([4, 1])
    vi.mocked(api.compareQualityResults).mockResolvedValueOnce([results[0], results[3]])
    await wrapper.findAll('button').find((item) => item.text().startsWith('Compare (2)'))!.trigger('click')
    await flushPromises()
    expect(wrapper.get('iframe[src="https://artifact.example/1"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('raw-json')
    await flushPromises()

    vm.compareIds = [1, 2]
    vi.mocked(api.compareQualityResults).mockRejectedValueOnce('compare string error')
    await vm.runCompare()
    expect(vm.error).toBe(vm.copy.compareFailed)
    vm.compareIds = [1]
    vi.mocked(api.compareQualityResults).mockClear()
    await vm.runCompare()
    expect(api.compareQualityResults).not.toHaveBeenCalled()
  })

  it('handles history loading, empty rounds, errors and deleted active plans', async () => {
    let resolveRuns!: (value: api.QualityRun[]) => void
    vi.mocked(api.listQualityRuns).mockReturnValueOnce(new Promise((resolve) => { resolveRuns = resolve }))
    render(); await flushPromises(); await button('History').trigger('click')
    expect((wrapper.vm as any).historyLoading).toBe(true)
    expect(wrapper.text()).toContain('Loading…')
    resolveRuns([])
    await flushPromises()
    expect(wrapper.text()).toContain('No inspection history yet.')

    let resolveRound!: (value: Awaited<ReturnType<typeof api.getQualityRun>>) => void
    vi.mocked(api.listQualityRuns).mockResolvedValueOnce([run(1)])
    vi.mocked(api.getQualityRun).mockReturnValueOnce(new Promise((resolve) => { resolveRound = resolve }))
    await button('History').trigger('click')
    await flushPromises()
    expect((wrapper.vm as any).resultsLoading).toBe(true)
    resolveRound({ run: run(1), results: [] })
    await flushPromises()
    expect(wrapper.text()).toContain('No results for this round yet.')

    vi.mocked(api.listQualityRuns).mockRejectedValueOnce({ not: 'error' })
    await button('History').trigger('click')
    await flushPromises()
    expect((wrapper.vm as any).error).toBe((wrapper.vm as any).copy.historyFailed)

    vi.mocked(api.listQualityRuns).mockResolvedValueOnce([run(1)])
    await button('History').trigger('click')
    await flushPromises()
    expect((wrapper.vm as any).activePlan?.id).toBe(1)
    const base = await vi.mocked(api.listQualityPlans).getMockImplementation()!()
    vi.mocked(api.listQualityPlans).mockResolvedValueOnce({ ...base, plans: [] })
    await button('Refresh').trigger('click')
    await flushPromises()
    expect((wrapper.vm as any).activePlan).toBeNull()

    vi.mocked(api.getQualityRun).mockRejectedValueOnce({ not: 'error' })
    vi.mocked(api.listQualityRuns).mockResolvedValueOnce([run(1)])
    await button('Refresh').trigger('click')
    await flushPromises()
    await button('History').trigger('click')
    await flushPromises()
    expect((wrapper.vm as any).error).toBe((wrapper.vm as any).copy.roundFailed)

    vi.mocked(api.listQualityPlans).mockRejectedValueOnce('plans string error')
    await button('Refresh').trigger('click')
    await flushPromises()
    expect((wrapper.vm as any).error).toBe((wrapper.vm as any).copy.loadFailed)
  })

  it('covers save defaults, validation fallbacks and action error labels', async () => {
    expectConsoleDiagnostic('warn', '[Vue warn]', { match: 'prefix', count: 7 })
    render(); await flushPromises()
    const vm = wrapper.vm as any
    await vm.savePlan()
    expect(api.createQualityPlan).not.toHaveBeenCalled()

    await button('New plan').trigger('click')
    vm.draft = {
      id: 0,
      group_id: '1',
      questions: [{ ...question, choices: undefined }],
    }
    await vm.savePlan()
    await flushPromises()
    expect(api.createQualityPlan).toHaveBeenLastCalledWith(expect.objectContaining({
      group_id: 1,
      name: '',
      model: '',
      endpoint: 'any',
      effort: 'medium',
      enabled: false,
      schedule_enabled: false,
      interval_minutes: 60,
      pause_start: '22:00',
      pause_end: '09:00',
      timezone: 'Asia/Shanghai',
      max_accounts: 1,
      max_saved_rounds: 20,
      quarantine_enabled: false,
      quarantine_cooldown_minutes: 60,
      quarantine_fail_rounds: 2,
      revision: 0,
    }))

    vi.mocked(api.createQualityPlan).mockRejectedValueOnce('save string')
    await button('New plan').trigger('click')
    vm.draft = { group_id: 1, questions: [{ ...question }] }
    await vm.savePlan()
    expect(vm.error).toBe(vm.copy.saveFailed)

    vi.mocked(api.listQualityGroupOptions).mockResolvedValueOnce([])
    vi.mocked(api.listQualityPlans).mockResolvedValueOnce({
      plans: [plan(1)],
      questions: [question],
      settings: { enabled: true, quarantine_enabled: true, quarantine_cooldown_minutes: 60, max_requests_per_round: 30, stability_rounds: 5 },
    })
    await button('Refresh').trigger('click')
    await flushPromises()
    await button('New plan').trigger('click')
    expect(vm.draft.group_id).toBe(0)
    expect(button('Save').attributes('disabled')).toBeDefined()

    vm.draft = null
    vi.mocked(api.listQualityPlans).mockResolvedValueOnce({
      plans: [{ ...plan(2), questions: [{ ...question, choices: undefined }] }],
      questions: [question],
      settings: { enabled: true, quarantine_enabled: true, quarantine_cooldown_minutes: 60, max_requests_per_round: 30, stability_rounds: 5 },
    })
    await button('Refresh').trigger('click')
    await flushPromises()
    await button('Edit').trigger('click')
    expect(vm.draft.questions[0].choices).toEqual([])
    await vm.closeDraft()

    vi.mocked(api.runQualityPlan).mockRejectedValueOnce('run string')
    await action('run')
    await button('Confirm').trigger('click')
    await flushPromises()
    expect(vm.error).toBe(vm.copy.runFailed)

    vi.mocked(api.deleteQualityPlan).mockRejectedValueOnce('delete string')
    await action('delete')
    await button('Confirm').trigger('click')
    await flushPromises()
    expect(vm.error).toBe(vm.copy.deleteFailed)

    vi.mocked(api.deleteQualityPlan).mockResolvedValueOnce({} as any)
    await action('delete')
    await button('Cancel').trigger('click')
    await flushPromises()
    expect(vm.confirmation).toBeNull()

    expect(vm.statusClass('fail')).toBe('badge-danger')
    expect(vm.statusClass('quota')).toBe('badge-warning')
    expect(vm.statusClass('unknown')).toBe('badge-gray')
    expect(vm.statusLabel('unknown-status')).toBe('unknown-status')
    expect(vm.triggerLabel('other')).toBe('other')
    expect(vm.kindLabel('unknown-kind')).toBe('unknown-kind')
    expect(vm.formatTime(null)).toBe('—')
    expect(vm.showExpectedField({ ...question, kind: 'number', expected: '' })).toBe(true)
  })

  it('wires dialog toggle/question round models and reloads active history plans', async () => {
    vi.mocked(api.listQualityRuns).mockResolvedValue([run(1), run(2)])
    render(); await flushPromises()
    await button('History').trigger('click')
    await flushPromises()
    expect((wrapper.vm as any).activePlan?.id).toBe(1)
    await button('Refresh').trigger('click')
    await flushPromises()
    expect((wrapper.vm as any).activePlan?.id).toBe(1)
    expect(api.listQualityRuns.mock.calls.length).toBeGreaterThanOrEqual(2)

    await button('New plan').trigger('click')
    const dialog = wrapper.find('[role="dialog"]')
    const toggles = dialog.findAllComponents({ name: 'Toggle' })
    expect(toggles.length).toBe(3)
    toggles[0].vm.$emit('update:modelValue', false)
    toggles[1].vm.$emit('update:modelValue', true)
    await flushPromises()
    expect((wrapper.vm as any).draft.enabled).toBe(false)
    expect((wrapper.vm as any).draft.schedule_enabled).toBe(true)
    const roundInput = dialog.get('input.w-20')
    await roundInput.setValue('2')
    await flushPromises()
    expect((wrapper.vm as any).draft.questions[0].rounds).toBe(2)
  })
})


describe('quality artwork preview', () => {
  const drawing = {
    id: 21, run_id: 1, question_id: 'drawing', kind: 'drawing', status: 'pass',
    has_artifact: true, duration_ms: 812, response: '<svg>raw answer</svg>',
  } as api.QualityResult
  const text = { ...drawing, id: 22, question_id: 'numeric', kind: 'number', has_artifact: false, response: 'text answer' }

  async function history() {
    vi.mocked(api.listQualityRuns).mockResolvedValue([run(1)])
    vi.mocked(api.getQualityRun).mockResolvedValue({ run: run(1), results: [drawing, text] })
    render()
    await flushPromises()
    await button('History').trigger('click')
    await flushPromises()
  }

  it('only accepts bounded dimensions and Escape from its sandbox, then removes the frame', async () => {
    vi.mocked(api.getQualityArtifactUrl).mockResolvedValue({ url: '/signed' })
    await history()
    await button('View artifact').trigger('click')
    await flushPromises()
    const modal = wrapper.get('[role="dialog"]')
    expect(modal.text()).toContain('gpt-5.1-codex · medium')
    expect(modal.text()).toContain('812 ms')
    const frame = modal.get('iframe')
    expect(frame.attributes('sandbox')).toBe('allow-scripts')
    expect(frame.attributes('src')).toBe('/signed')
    const source = (frame.element as HTMLIFrameElement).contentWindow
    const data = { type: 'quality-preview-size', width: 1920, height: 1080 }
    window.dispatchEvent(new MessageEvent('message', { origin: 'null', source: window, data }))
    window.dispatchEvent(new MessageEvent('message', { origin: 'https://other.invalid', source, data }))
    window.dispatchEvent(new MessageEvent('message', { origin: 'null', source, data: { ...data, height: Infinity } }))
    await flushPromises()
    expect(modal.find('[role="status"]').exists()).toBe(true)
    window.dispatchEvent(new MessageEvent('message', { origin: 'null', source, data }))
    await flushPromises()
    await button('100%').trigger('click')
    expect(frame.attributes('style')).toContain('width: 1920px')
    await button('Raw response').trigger('click')
    expect(modal.get('pre').text()).toBe(drawing.response)
    expect(modal.find('pre svg').exists()).toBe(false)
    await button('Show preview').trigger('click')
    window.dispatchEvent(new MessageEvent('message', { origin: 'null', source, data: { type: 'quality-preview-close' } }))
    await flushPromises()
    expect(wrapper.find('iframe').exists()).toBe(false)
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(api.runQualityPlan).not.toHaveBeenCalled()
  })

  it('keeps the answer on error and ignores a late signing response after close', async () => {
    let finish!: (value: { url: string }) => void
    vi.mocked(api.getQualityArtifactUrl).mockRejectedValueOnce(new Error('missing'))
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    await history()
    await button('View artifact').trigger('click')
    await flushPromises()
    const modal = wrapper.get('[role="dialog"]')
    expect(modal.get('[role="alert"]').text()).toBe('Artifact unavailable')
    expect(modal.get('pre').text()).toBe(drawing.response)
    await button('Reload').trigger('click')
    expect(api.getQualityArtifactUrl).toHaveBeenCalledTimes(2)
    expect(modal.find('[role="status"]').exists()).toBe(true)
    await button('Close modal').trigger('click')
    finish({ url: '/late' })
    await flushPromises()
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(wrapper.find('iframe').exists()).toBe(false)
  })

  it('falls back when the frame loads without a preview and retries with a fresh link', async () => {
    vi.mocked(api.getQualityArtifactUrl).mockResolvedValueOnce({ url: '/expired' }).mockResolvedValueOnce({ url: '/fresh' })
    await history()
    await button('View artifact').trigger('click')
    await flushPromises()
    vi.useFakeTimers()
    try {
      await wrapper.get('iframe').trigger('load')
      await vi.advanceTimersByTimeAsync(1500)
      expect(wrapper.find('iframe').exists()).toBe(false)
      expect(wrapper.get('[role="dialog"] pre').text()).toBe(drawing.response)
    } finally {
      vi.useRealTimers()
    }
    await button('Reload').trigger('click')
    await flushPromises()
    expect(wrapper.get('iframe').attributes('src')).toBe('/fresh')
  })

  it('compares text and drawings without reloading on expand or losing the selection on close', async () => {
    vi.mocked(api.compareQualityResults).mockResolvedValue([drawing, text])
    vi.mocked(api.getQualityArtifactUrl).mockResolvedValue({ url: '/signed' })
    await history()
    for (const box of wrapper.findAll('input[aria-label^="Compare "]')) await box.setValue(true)
    await button('Compare (2)').trigger('click')
    await flushPromises()
    expect(api.compareQualityResults).toHaveBeenCalledWith([21, 22])
    const cards = wrapper.findAll('[role="dialog"] article')
    expect(cards).toHaveLength(2)
    expect(cards[1].text()).toContain('text answer')
    await button('Expand').trigger('click')
    expect(cards[1].isVisible()).toBe(false)
    await button('Back to comparison').trigger('click')
    expect(cards[1].isVisible()).toBe(true)
    expect(api.getQualityArtifactUrl).toHaveBeenCalledExactlyOnceWith(21)
    await button('Close modal').trigger('click')
    expect(button('Compare (2)').exists()).toBe(true)
    expect(wrapper.find('iframe').exists()).toBe(false)
  })
})
