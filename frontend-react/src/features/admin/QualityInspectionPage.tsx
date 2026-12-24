import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import * as qualityAPI from '@/api/admin/qualityInspection'
import type { QualityPlan, QualityPlanPayload, QualityQuestion } from '@/api/admin/qualityInspection'
import { Dialog, ConfirmDialog } from '@/components/common/overlay'
import { Button, Checkbox, Input, Textarea } from '@/components/common/primitives'
import { QualityHistory } from './QualityHistory'
import { QualityHeader, QualityPlans } from './QualityPlans'
import { ChoiceField, NumberField, SectionTitle } from './formControls'
import { adminQueryKey, useAdminMutation, useAdminQuery } from './hooks'

export default function QualityInspectionPage() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const query = useAdminQuery<Awaited<ReturnType<typeof qualityAPI.listQualityPlans>>>(['admin-quality'], qualityAPI.listQualityPlans)
  const groups = useAdminQuery<Awaited<ReturnType<typeof qualityAPI.listQualityGroupOptions>>>(['admin-quality-groups'], qualityAPI.listQualityGroupOptions)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [editor, setEditor] = useState<QualityPlanPayload | null>(null)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [unmanagedPlan, setUnmanagedPlan] = useState<Record<string, unknown>>({})
  const [runConfirmation, setRunConfirmation] = useState<QualityPlan | null>(null)
  const [deleteConfirmation, setDeleteConfirmation] = useState<QualityPlan | null>(null)
  const [historyVersion, setHistoryVersion] = useState(0)
  const selected = query.data?.plans.find(plan => plan.id === selectedId)
  const openHistory = (plan: QualityPlan) => {
    void queryClient.invalidateQueries({ queryKey: adminQueryKey(['admin-quality-runs', plan.id]) })
    setSelectedId(plan.id)
    setHistoryVersion(version => version + 1)
  }
  const refresh = () => queryClient.invalidateQueries({ queryKey: adminQueryKey(['admin-quality']) })
  const save = useAdminMutation({ mutate: (payload: QualityPlanPayload) => editingId ? qualityAPI.updateQualityPlan(editingId, payload) : qualityAPI.createQualityPlan(payload), successMessage: t('adminConsole.qualityQualityPlanSaved', { defaultValue: 'Quality plan saved' }), onSuccess: () => { setEditor(null); void refresh() } })
  const remove = useAdminMutation({ mutate: (id: number) => qualityAPI.deleteQualityPlan(id), successMessage: t('adminConsole.qualityQualityPlanDeleted', { defaultValue: 'Quality plan deleted' }), onSuccess: (_, id) => {
    setDeleteConfirmation(null)
    if (selectedId === id) setSelectedId(null)
    void refresh()
  }, onError: () => setDeleteConfirmation(null) })
  const execute = useAdminMutation({ mutate: (plan: QualityPlan) => qualityAPI.runQualityPlan(plan.id, true), successMessage: t('adminConsole.qualityQualityRunStarted', { defaultValue: 'Quality run started' }), onSuccess: (_, plan) => { setRunConfirmation(null); openHistory(plan) }, onError: () => setRunConfirmation(null) })
  const updateDraft = (patch: Partial<QualityPlanPayload>) => setEditor(current => current ? { ...current, ...patch } : current)
  const updateQuestion = (index: number, patch: Partial<QualityQuestion>) => setEditor(current => current ? { ...current, questions: current.questions.map((question, position) => position === index ? { ...question, ...patch } : question) } : current)
  const openEditor = (plan: QualityPlan | null) => {
    setEditingId(plan?.id ?? null)
    setError('')
    const payload: QualityPlanPayload = plan ? {
      group_id: plan.group_id, name: plan.name, model: plan.model, endpoint: plan.endpoint, effort: plan.effort,
      enabled: plan.enabled, schedule_enabled: plan.schedule_enabled, interval_minutes: plan.interval_minutes,
      pause_start: plan.pause_start, pause_end: plan.pause_end, timezone: plan.timezone, max_accounts: plan.max_accounts,
      max_saved_rounds: plan.max_saved_rounds, quarantine_enabled: plan.quarantine_enabled,
      quarantine_cooldown_minutes: plan.quarantine_cooldown_minutes, quarantine_fail_rounds: plan.quarantine_fail_rounds,
      revision: plan.revision, questions: plan.questions.map(question => ({ ...question, choices: [...(question.choices ?? [])] })),
    } : {
      group_id: groups.data?.[0]?.id ?? 0, name: '', model: '', endpoint: 'any', effort: 'medium', enabled: true,
      schedule_enabled: false, interval_minutes: 60, pause_start: '22:00', pause_end: '09:00', timezone: 'Asia/Shanghai',
      max_accounts: 1, max_saved_rounds: 20, quarantine_enabled: false,
      quarantine_cooldown_minutes: 60, quarantine_fail_rounds: 2,
      revision: 0, questions: (query.data?.questions ?? []).map(question => ({ ...question, choices: [...(question.choices ?? [])], enabled: true })),
    }
    const managed = new Set(['id', 'group_id', 'group_name', 'platform', 'name', 'model', 'endpoint', 'effort', 'enabled', 'schedule_enabled', 'interval_minutes', 'pause_start', 'pause_end', 'timezone', 'max_accounts', 'max_saved_rounds', 'quarantine_enabled', 'quarantine_cooldown_minutes', 'quarantine_fail_rounds', 'revision', 'questions', 'estimated_requests', 'updated_at'])
    setUnmanagedPlan(plan ? Object.fromEntries(Object.entries(plan).filter(([key]) => !managed.has(key))) : {})
    setEditor(payload)
  }
  const submit = () => {
    if (!editor || editor.questions.some(question => question.enabled && !question.prompt?.trim())) return
    if (!editor.name?.trim() || !editor.group_id || !editor.model?.trim() || !editor.questions?.some(question => question.enabled)) { setError('Name, group, model and at least one enabled question are required.'); return }
    setError('')
    save.mutate({ ...unmanagedPlan, ...editor, quarantine_enabled: query.data?.settings.quarantine_enabled === true && editor.quarantine_enabled })
  }
  const estimated = editor ? Math.max(1, editor.max_accounts) * editor.questions.filter(question => question.enabled).reduce((sum, question) => sum + Math.max(1, question.rounds), 0) : 0
  const exceedsMaxRequests = !!editor && (query.data?.settings.max_requests_per_round ?? 0) > 0 && estimated > (query.data?.settings.max_requests_per_round ?? 0)
  const planProps = {
    loading: query.isFetching, error: query.error?.message, enabled: !!query.data?.settings.enabled, plans: query.data?.plans ?? [],
    busy: execute.isPending || remove.isPending, readOnly: save.readOnly, selectedId,
    onRefresh: () => { void query.refetch(); void groups.refetch() },
    onEdit: openEditor, onRun: setRunConfirmation, onRemove: setDeleteConfirmation,
    onHistory: openHistory,
  }
  return <div className="workspace-page min-w-0" data-testid="quality-inspection">
    <QualityHeader {...planProps} />
    <div className="workspace-scroll">
      <QualityPlans {...planProps} />
      {selected && <QualityHistory key={historyVersion} plan={selected} onClose={() => setSelectedId(null)} />}
    <Dialog open={!!editor} onClose={() => { if (!save.isPending) setEditor(null) }} title={editingId ? t('admin.qualityInspection.editPlan', { defaultValue: 'Edit quality plan' }) : t('admin.qualityInspection.newPlan', { defaultValue: 'Create quality plan' })} width="extra-wide" footer={<><Button variant="secondary" disabled={save.isPending} onClick={() => setEditor(null)}>{t('common.cancel', { defaultValue: 'Cancel' })}</Button><Button data-testid="quality-plan-save" disabled={editor?.questions.some(question => question.enabled && !question.prompt?.trim())} loading={save.isPending} onClick={submit}>{t('admin.qualityInspection.save', { defaultValue: 'Save' })}</Button></>}>
      {editor && <div className="space-y-6">
        <section className="space-y-3"><SectionTitle title={t('admin.qualityInspection.sectionTarget', { defaultValue: 'Target' })} /><div className="grid gap-3 md:grid-cols-2"><Input name="plan-name" label={t('admin.qualityInspection.name', { defaultValue: 'Name' })} required value={editor.name} onChange={name => updateDraft({ name })} /><ChoiceField label={t('admin.qualityInspection.group', { defaultValue: 'Group' })} value={editor.group_id} onChange={value => updateDraft({ group_id: Number(value) })} options={groups.data?.map(group => ({ value: group.id, label: `${group.name} · ${group.platform}` })) ?? []} disabled={!!editingId} /></div><div className="grid gap-3 md:grid-cols-3"><Input name="plan-model" label={t('admin.qualityInspection.model', { defaultValue: 'Model' })} required value={editor.model} onChange={model => updateDraft({ model })} /><ChoiceField label={t('admin.qualityInspection.effort', { defaultValue: 'Effort' })} value={editor.effort} onChange={effort => updateDraft({ effort })} options={['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map(value => ({ value, label: value }))} /><ChoiceField label={t('admin.qualityInspection.endpoint', { defaultValue: 'Endpoint' })} value={editor.endpoint} onChange={endpoint => updateDraft({ endpoint })} options={['any', 'messages', 'responses', 'chat_completions', 'gemini'].map(value => ({ value, label: value }))} /></div></section>
        <section className="space-y-3"><SectionTitle title={t('admin.qualityInspection.sectionSchedule', { defaultValue: 'Schedule and quarantine' })} /><div className="flex flex-wrap items-center gap-5"><div className="flex items-center gap-2"><Checkbox label={t('admin.qualityInspection.enabled', { defaultValue: 'Enabled' })} checked={editor.enabled} onChange={enabled => updateDraft({ enabled })} />{t('admin.qualityInspection.enabled', { defaultValue: 'Enabled' })}</div><div className="flex items-center gap-2"><Checkbox label={t('admin.qualityInspection.schedule', { defaultValue: 'Scheduled' })} checked={editor.schedule_enabled} onChange={schedule_enabled => updateDraft({ schedule_enabled })} />{t('admin.qualityInspection.schedule', { defaultValue: 'Scheduled' })}</div><div className="flex items-center gap-2"><Checkbox label={t('admin.qualityInspection.quarantine', { defaultValue: 'Quarantine failing accounts' })} checked={editor.quarantine_enabled} disabled={!query.data?.settings.quarantine_enabled} onChange={quarantine_enabled => updateDraft({ quarantine_enabled })} />{t('admin.qualityInspection.quarantine', { defaultValue: 'Quarantine failing accounts' })}</div></div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><NumberField label={t('adminConsole.qualityMaxAccounts', { defaultValue: 'Max accounts' })} value={editor.max_accounts} min={1} max={5} onChange={max_accounts => updateDraft({ max_accounts: max_accounts ?? 1 })} /><NumberField label={t('adminConsole.qualityMaxSavedRounds', { defaultValue: 'Max saved rounds' })} value={editor.max_saved_rounds} min={1} max={200} onChange={max_saved_rounds => updateDraft({ max_saved_rounds: max_saved_rounds ?? 20 })} /><NumberField label={t('adminConsole.qualityIntervalMinutes', { defaultValue: 'Interval minutes' })} value={editor.interval_minutes} min={30} max={1440} onChange={interval_minutes => updateDraft({ interval_minutes: interval_minutes ?? 60 })} /><Input label={t('adminConsole.qualityPauseStart', { defaultValue: 'Pause start' })} type="time" value={editor.pause_start} onChange={pause_start => updateDraft({ pause_start })} /><Input label={t('adminConsole.qualityPauseEnd', { defaultValue: 'Pause end' })} type="time" value={editor.pause_end} onChange={pause_end => updateDraft({ pause_end })} /><Input label={t('adminConsole.qualityTimezone', { defaultValue: 'Timezone' })} value={editor.timezone} onChange={timezone => updateDraft({ timezone })} /><NumberField label={t('adminConsole.qualityQuarantineCooldownMinutes', { defaultValue: 'Quarantine cooldown minutes' })} value={editor.quarantine_cooldown_minutes} min={5} max={10080} onChange={quarantine_cooldown_minutes => updateDraft({ quarantine_cooldown_minutes: quarantine_cooldown_minutes ?? 60 })} /><NumberField label={t('adminConsole.qualityQuarantineFailRounds', { defaultValue: 'Quarantine fail rounds' })} value={editor.quarantine_fail_rounds} min={1} max={5} onChange={quarantine_fail_rounds => updateDraft({ quarantine_fail_rounds: quarantine_fail_rounds ?? 2 })} /></div><p className="text-xs surface-muted">{t('admin.qualityInspection.revision', { defaultValue: 'Revision' })}{editor.revision} protects this draft from overwriting a concurrent edit.</p></section>
        <section className="space-y-3"><SectionTitle title={t('admin.qualityInspection.questions', { defaultValue: 'Questions' })} description={`${editor.questions.filter(question => question.enabled).length} enabled · ${estimated} estimated requests${exceedsMaxRequests ? ` · exceeds configured maximum ${query.data?.settings.max_requests_per_round}` : ''}`} />{editor.questions.map((question, index) => <fieldset key={`${question.id}-${index}`} className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4"><legend className="text-sm font-medium">{question.title || question.id || `Question ${index + 1}`} <span className="surface-muted">({question.kind})</span></legend><div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><Checkbox label={t('admin.qualityInspection.enabled', { defaultValue: 'Enabled' })} checked={question.enabled} onChange={enabled => updateQuestion(index, { enabled })} /><NumberField label={t('adminConsole.qualityRounds', { defaultValue: 'Rounds' })} value={question.rounds} min={1} max={3} onChange={rounds => updateQuestion(index, { rounds: rounds ?? 1 })} /></div></div><Textarea label={t('adminConsole.qualityPrompt', { defaultValue: 'Prompt' })} value={question.prompt} onChange={prompt => updateQuestion(index, { prompt })} rows={3} />{(question.expected !== '' || ['number', 'choice', 'json'].includes(question.kind)) && (question.kind === 'choice' ? <ChoiceField label={t('adminConsole.qualityExpectedAnswer', { defaultValue: 'Expected answer' })} ariaLabel={t('adminConsole.qualityExpectedAnswer', { defaultValue: 'Expected answer' })} placeholder={t('admin.qualityInspection.expectedPlaceholder', { defaultValue: 'Select expected answer' })} value={question.expected} onChange={expected => updateQuestion(index, { expected })} options={(question.choices ?? []).map(choice => ({ value: choice, label: choice }))} /> : <Input label={t('adminConsole.qualityExpectedAnswer', { defaultValue: 'Expected answer' })} value={question.expected} onChange={expected => updateQuestion(index, { expected })} />)}</fieldset>)}</section>
        {error && <p role="alert" className="text-red-600">{error}</p>}
      </div>}
    </Dialog>
    <ConfirmDialog open={!!runConfirmation} onClose={() => setRunConfirmation(null)} title={t('admin.qualityInspection.runTitle')} message={t('admin.qualityInspection.runConfirm', { count: runConfirmation?.estimated_requests, model: runConfirmation?.model, group: runConfirmation?.group_name })} confirmText={t('common.confirm', { defaultValue: 'Run inspection' })} cancelText={t('common.cancel', { defaultValue: 'Cancel' })} loading={execute.isPending} onConfirm={() => runConfirmation && execute.mutate(runConfirmation)} />
    <ConfirmDialog open={!!deleteConfirmation} onClose={() => setDeleteConfirmation(null)} title={t('admin.qualityInspection.deleteTitle')} message={t('admin.qualityInspection.deleteConfirm', { name: deleteConfirmation?.name })} danger confirmText={t('common.confirm', { defaultValue: 'Confirm' })} cancelText={t('common.cancel', { defaultValue: 'Cancel' })} loading={remove.isPending} onConfirm={() => deleteConfirmation && remove.mutate(deleteConfirmation.id)} />
    </div>
  </div>
}
