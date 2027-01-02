/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { cls } from '@/utils/classNames'
import type { GroupPlatform } from '@/types'
import {
  compareQualityResults,
  createQualityPlan,
  deleteQualityPlan,
  getQualityRun,
  listQualityGroupOptions,
  listQualityPlans,
  listQualityRuns,
  runQualityPlan,
  updateQualityPlan,
  type QualityPlan,
  type QualityPlanPayload,
  type QualityQuestion,
  type QualityResult,
  type QualityRun,
  type QualitySettings,
} from '@/api/admin/qualityInspection'
import { Icon } from '@/components/common/Icon'
import { Link as RouterLink } from 'react-router-dom'
import EmptyStateAdapter from '@/components/common/EmptyStateAdapter'
import PlatformIcon from '@/components/common/PlatformIcon'
import { ActionMenu } from '@/components/common/ActionMenu'
import { Pagination } from '@/components/common/Pagination'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Select } from '@/components/common/Select'
import { Toggle } from '@/components/common/Toggle'
import { ConfirmDialog } from '@/components/common/overlay'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'
import QualityArtifactPreview from './QualityArtifactPreview'

const effortOptions = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map((value) => ({ value, label: value }))

function getResourceDict(i18n: any, key: string): Record<string, string> {
  const lang = i18n?.resolvedLanguage || i18n?.language || 'zh'
  const resource = i18n?.getResource?.(lang, 'translation', key)
    ?? i18n?.getResource?.('zh', 'translation', key)
    ?? i18n?.getResource?.('en', 'translation', key)
  return resource && typeof resource === 'object' ? resource as Record<string, string> : {}
}

export default function QualityInspectionView(props: any) {
  const { t, i18n } = useTranslation()
  const copy = getResourceDict(i18n, 'admin.qualityInspection')
  const isMobile = useMediaQuery('(max-width: 767px)')

  const [builtinQuestions, setBuiltinQuestions] = useState<QualityQuestion[]>([])
  const [planPage, setPlanPage] = useState(1)
  const planPageRef = useRef(planPage)
  planPageRef.current = planPage
  const [runPage, setRunPage] = useState(1)
  const [resultPage, setResultPage] = useState(1)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [resultsLoading, setResultsLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [confirmation, setConfirmation] = useState<{ kind: 'run' | 'delete'; plan: QualityPlan } | null>(null)
  const confirmationMessage = (() => {
    const action = confirmation
    if (!action) return ''
    return action.kind === 'delete'
      ? t('admin.qualityInspection.deleteConfirm', { name: action.plan.name })
      : t('admin.qualityInspection.runConfirm', {
          group: action.plan.group_name,
          model: action.plan.model,
          count: action.plan.estimated_requests,
        })
  })()
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [error, setError] = useState('')
  const [plans, setPlans] = useState<QualityPlan[]>([])
  const [settings, setSettings] = useState<QualitySettings | null>(null)
  const [groups, setGroups] = useState<{ id: number; name: string; platform: string }[]>([])
  const [draft, setDraft] = useState<(QualityPlanPayload & { id?: number }) | null>(null)
  const draftRef = useRef<(QualityPlanPayload & { id?: number }) | null>(null)
  function applyDraft(value: (QualityPlanPayload & { id?: number }) | null) {
    draftRef.current = value
    setDraft(value)
  }
  function updateDraft(patch: Partial<QualityPlanPayload>) {
    const current = draftRef.current
    if (!current) return
    applyDraft({ ...current, ...patch })
  }
  function updateQuestion(questionId: string, patch: Partial<QualityQuestion>) {
    const current = draftRef.current
    if (!current) return
    applyDraft({
      ...current,
      questions: current.questions.map((item) => item.id === questionId ? { ...item, ...patch } : item),
    })
  }
  const [activePlan, setActivePlan] = useState<QualityPlan | null>(null)
  const activePlanRef = useRef<QualityPlan | null>(null)
  function applyActivePlan(plan: QualityPlan | null) {
    activePlanRef.current = plan
    setActivePlan(plan)
  }
  const [runs, setRuns] = useState<QualityRun[]>([])
  const [activeRun, setActiveRun] = useState<QualityRun | null>(null)
  const [results, setResults] = useState<QualityResult[]>([])
  const [previewItems, setPreviewItems] = useState<QualityResult[]>([])
  const [focusedId, setFocusedId] = useState<number | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [compareIds, setCompareIds] = useState<number[]>([])
  const compareIdsRef = useRef(compareIds)
  compareIdsRef.current = compareIds

  const groupOptions = groups.map((group) => ({ value: group.id, label: `${group.name} · ${group.platform}` }))
  const endpointOptions = ['any', 'messages', 'responses', 'chat_completions', 'gemini'].map((value) => ({
    value,
    label: value === 'any' ? copy.anyEndpoint : value,
  }))
  const pagedPlans = plans.slice((planPage - 1) * 10, planPage * 10)
  const pagedRuns = runs.slice((runPage - 1) * 10, runPage * 10)
  const pagedResults = results.slice((resultPage - 1) * 20, resultPage * 20)
  const enabledQuestionCount = draft?.questions.filter((q) => q.enabled).length ?? 0
  const estimated = (() => {
    const plan = draft
    if (!plan) return 0
    const accounts = Math.max(1, Number(plan.max_accounts) || 1)
    const rounds = plan.questions.filter((q) => q.enabled).reduce((sum, q) => sum + Math.max(1, Number(q.rounds) || 1), 0)
    return accounts * rounds
  })()
  const exceedsMaxRequests = (() => {
    const limit = settings?.max_requests_per_round ?? 0
    return limit > 0 && estimated > limit
  })()

  function showExpectedField(question: QualityQuestion): boolean {
    return question.expected !== '' || ['number', 'choice', 'json'].includes(question.kind)
  }

  function choiceOptions(question: QualityQuestion) {
    return (question.choices ?? []).map((choice) => ({ value: choice, label: choice }))
  }

  function kindLabel(kind: string): string {
    return (getResourceDict(i18n, 'admin.qualityInspection.kinds'))[kind] ?? kind
  }

  function kindBadgeClass(kind: string): string {
    if (kind === 'number' || kind === 'choice') return 'badge-primary'
    if (kind === 'json') return 'badge-purple'
    if (kind === 'drawing') return 'badge-warning'
    return 'badge-gray'
  }

  async function reload() {
    setLoading(true)
    setError('')
    try {
      const [data, groupRows] = await Promise.all([listQualityPlans(), listQualityGroupOptions()])
      const nextPlans = data.plans ?? []
      setPlans(nextPlans)
      setBuiltinQuestions(data.questions ?? [])
      setPlanPage(Math.min(planPageRef.current, Math.max(1, Math.ceil(nextPlans.length / 10))))
      setSettings(data.settings)
      setGroups(groupRows)
      if (activePlanRef.current) {
        const current = nextPlans.find((plan) => plan.id === activePlanRef.current?.id)
        if (current) await loadRuns(current)
        else closeHistory()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.loadFailed)
    } finally {
      setLoading(false)
    }
  }

  function startCreate() {
    setError('')
    applyDraft({
      group_id: groups[0]?.id ?? 0,
      name: '',
      model: '',
      endpoint: 'any',
      effort: 'medium',
      enabled: true,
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
      questions: builtinQuestions.map((question) => ({
        ...question,
        choices: [...(question.choices ?? [])],
        enabled: true,
      })),
    })
  }

  function startEdit(plan: QualityPlan) {
    setError('')
    applyDraft({
      ...plan,
      questions: plan.questions.map((question) => ({ ...question, choices: [...(question.choices ?? [])] })),
    })
  }

  async function savePlan() {
    const plan = draftRef.current
    if (!plan) return
    savingRef.current = true
    setSaving(true)
    setError('')
    try {
      const payload = {
        ...Object.fromEntries(
          Object.entries(plan).filter(
            ([key]) => !['id', 'group_name', 'estimated_requests', 'created_at', 'updated_at'].includes(key),
          ),
        ),
        group_id: Number(plan.group_id),
        name: plan.name ?? '',
        model: plan.model ?? '',
        endpoint: plan.endpoint ?? 'any',
        effort: plan.effort ?? 'medium',
        enabled: Boolean(plan.enabled),
        schedule_enabled: Boolean(plan.schedule_enabled),
        interval_minutes: Number(plan.interval_minutes) || 60,
        pause_start: plan.pause_start ?? '22:00',
        pause_end: plan.pause_end ?? '09:00',
        timezone: plan.timezone ?? 'Asia/Shanghai',
        max_accounts: Number(plan.max_accounts) || 1,
        max_saved_rounds: Number(plan.max_saved_rounds) || 20,
        quarantine_enabled: Boolean(plan.quarantine_enabled),
        quarantine_cooldown_minutes: Number(plan.quarantine_cooldown_minutes) || 60,
        quarantine_fail_rounds: Number(plan.quarantine_fail_rounds) || 2,
        revision: Number(plan.revision) || 0,
        questions: plan.questions,
      } as QualityPlanPayload
      if (plan.id) {
        await updateQualityPlan(plan.id, payload)
      } else {
        await createQualityPlan(payload)
      }
      applyDraft(null)
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.saveFailed)
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  function closeDraft() {
    if (!savingRef.current) applyDraft(null)
  }

  function onPlanAction(plan: QualityPlan, key: string) {
    if (key === 'run' || key === 'delete') setConfirmation({ kind: key, plan })
  }

  async function confirmPlanAction() {
    const action = confirmation
    if (!action || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      if (action.kind === 'delete') {
        await deleteQualityPlan(action.plan.id)
        if (activePlanRef.current?.id === action.plan.id) closeHistory()
        await reload()
      } else {
        await runQualityPlan(action.plan.id, true)
        await loadRuns(action.plan)
      }
      setConfirmation(null)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : action.kind === 'delete' ? copy.deleteFailed : copy.runFailed
      )
      setConfirmation(null)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const historyRequest = useRef(0)
  const resultRequest = useRef(0)
  const compareRequest = useRef(0)
  function closeHistory() {
    historyRequest.current++
    resultRequest.current++
    compareRequest.current++
    closePreview()
    applyActivePlan(null)
    setActiveRun(null)
    setRuns([])
    setResults([])
    setCompareIds([])
  }

  async function loadRuns(plan: QualityPlan) {
    const request = ++historyRequest.current
    resultRequest.current++
    compareRequest.current++
    closePreview()
    setHistoryLoading(true)
    setRunPage(1)
    setRuns([])
    applyActivePlan(plan)
    setActiveRun(null)
    setResults([])
    setCompareIds([])
    try {
      const data = await listQualityRuns(plan.id)
      if (request !== historyRequest.current) return
      setRuns(data)
      if (data.length) await openRun(data[0])
    } catch (err) {
      if (request === historyRequest.current) setError(err instanceof Error ? err.message : copy.historyFailed)
    } finally {
      if (request === historyRequest.current) setHistoryLoading(false)
    }
  }

  async function openRun(run: QualityRun) {
    const request = ++resultRequest.current
    closePreview()
    setResults([])
    setResultPage(1)
    setResultsLoading(true)
    setActiveRun(run)
    try {
      const data = await getQualityRun(run.id)
      if (request === resultRequest.current) setResults(data.results ?? [])
    } catch (err) {
      if (request === resultRequest.current) setError(err instanceof Error ? err.message : copy.roundFailed)
    } finally {
      if (request === resultRequest.current) setResultsLoading(false)
    }
  }

  function closePreview() {
    compareRequest.current++
    setPreviewItems([])
    setFocusedId(null)
    setFullscreen(false)
  }

  function preview(result: QualityResult) {
    closePreview()
    setPreviewItems([result])
  }

  function previewRunLabel(item: QualityResult) {
    const run = runs.find(run => run.id === item.run_id)
    if (!run) return ''
    return [run.resolved_platform, run.resolved_upstream_model || run.model, run.effort].filter(Boolean).join(' · ')
  }

  function toggleCompare(result: QualityResult) {
    compareRequest.current++
    setCompareIds(current => {
      const index = current.indexOf(result.id)
      if (index >= 0) return current.filter((_, i) => i !== index)
      if (current.length >= 4) return current
      return [...current, result.id]
    })
  }

  async function runCompare() {
    const ids = compareIdsRef.current
    if (ids.length < 2) return
    const request = ++compareRequest.current
    try {
      const compared = await compareQualityResults([...ids])
      if (request !== compareRequest.current) return
      setPreviewItems(compared)
    } catch (err) {
      if (request === compareRequest.current) setError(err instanceof Error ? err.message : copy.compareFailed)
    }
  }

  function statusLabel(status: string): string {
    return getResourceDict(i18n, 'admin.qualityInspection.statuses')[status] ?? status
  }

  function statusClass(status: string): string {
    if (status === 'pass' || status === 'completed') return 'badge-success'
    if (status === 'fail') return 'badge-danger'
    if (status === 'quota' || status === 'error') return 'badge-warning'
    return 'badge-gray'
  }

  function formatTime(value: string | null): string {
    if (!value) return '—'
    return new Date(value).toLocaleString()
  }

  function triggerLabel(trigger: string) {
    return ['manual', 'timer', 'recheck'].includes(trigger) ? copy[trigger] : trigger
  }

  useEffect(() => {
    void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      <div className={cls("workspace-page min-w-0", props.className)} data-testid="quality-inspection">
              <header className="workspace-fixed card page-head-card tone-indigo">
                <div className="page-head-actions shrink-0">
                  <button className="btn btn-secondary" type="button" disabled={loading} onClick={reload}>
                    <Icon className={cls({ 'animate-spin': loading })} name="refresh" size="sm" />
                    <span>{copy.refresh}</span>
                  </button>
                  <button className="btn btn-primary" type="button" disabled={loading || !settings?.enabled} onClick={startCreate}><Icon name="plus" size="sm" /><span>{copy.newPlan}</span></button>
                </div>
                {!loading && !settings?.enabled ? <div className="surface-subcard flex w-full flex-wrap items-center justify-between gap-3 border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-sm text-amber-800 dark:text-amber-200"
                    role="status">
                    <div className="flex min-w-0 items-start gap-2">
                      <Icon className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" name="exclamationTriangle" size="sm" />
                      <span>{copy.disabledHint}</span>
                    </div>
                    <RouterLink className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-amber-800 hover:underline dark:text-amber-200"
                      to="/admin/settings"><span>{copy.settingsLink}</span><Icon name="arrowRight" size="xs" /></RouterLink>
                  </div> : null}
                <div className="surface-subcard flex w-full items-start gap-2 px-3.5 py-2.5 text-xs surface-muted">
                  <Icon className="mt-0.5 shrink-0 opacity-80" name="infoCircle" size="sm" />
                  <p className="leading-relaxed">{copy.limitations}</p>
                </div>
              </header>
              <div className="workspace-scroll">
                {error ? <div className="card flex items-start gap-2.5 border-red-500/35 bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300"
                    role="alert">
                    <Icon className="mt-0.5 shrink-0" name="exclamationCircle" size="sm" />
                    <span className="min-w-0 break-words">{error}</span>
                  </div> : null}
                <div className="card min-w-0 overflow-hidden">
                  {loading && !plans.length ? <div className="flex flex-col items-center justify-center gap-2 py-14 text-sm surface-muted">
                      <Icon className="animate-spin opacity-70" name="refresh" size="md" />
                      <span>{copy.loading}</span>
                    </div> : !plans.length ? <EmptyStateAdapter title={copy.empty}
                      description={copy.emptyHint}
                      icon={<Fragment><Icon className="empty-state-icon" name="shield" size="lg" /></Fragment>}
                      action={<Fragment><button className="btn btn-primary" type="button" disabled={loading || !settings?.enabled} onClick={startCreate}><Icon name="plus" size="sm" /><span>{copy.newPlan}</span></button></Fragment>} /> : <Fragment>{isMobile ? <div className="record-cards space-y-3 px-4 pt-4" data-testid="quality-plans-mobile">
                        {pagedPlans.map((plan) => (<div className={cls('surface-card rounded-xl p-3.5', activePlan?.id === plan.id && 'table-row-selected')} key={plan.id}>
                            <div className="record-card-fields space-y-3">
                              <div className="record-card-primary flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="break-words font-medium text-gray-900 dark:text-white">{plan.name}</div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs surface-muted">
                                    <Icon className="opacity-75" name="clock" size="xs" />
                                    {plan.schedule_enabled ? <span className="tabular-nums">{t('admin.qualityInspection.intervalUnit', { minutes: plan.interval_minutes })}</span> : <span>{copy.manualOnly}</span>}
                                  </div>
                                </div>
                                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                                  <span className={cls(['badge', plan.enabled ? 'badge-success' : 'badge-gray'])}>{plan.enabled ? copy.enabled : copy.paused}</span>
                                  {plan.schedule_enabled ? <span className="badge badge-primary text-[11px]">{copy.schedule}</span> : null}
                                </div>
                              </div>
                              <div className="flex items-start justify-between gap-4">
                                <span className="text-xs font-medium surface-muted">{copy.group}</span>
                                <div className="flex min-w-0 items-center gap-2 text-right">
                                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[var(--surface-edge)] bg-[var(--surface-soft)] surface-muted"><PlatformIcon platform={(plan.platform as GroupPlatform)} size="sm" /></span>
                                  <div className="min-w-0">
                                    <div className="break-words text-sm font-medium text-gray-900 dark:text-white">{plan.group_name}</div>
                                    <div className="text-xs surface-muted">{plan.platform}</div>
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-start justify-between gap-4">
                                <span className="text-xs font-medium surface-muted">{copy.model}</span>
                                <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
                                  <code className="rounded border border-[var(--surface-edge)] bg-[var(--surface-soft)] px-1.5 py-0.5 font-mono text-xs text-gray-900 dark:text-white">{plan.model}</code>
                                  <span className="badge badge-gray text-[11px]">{plan.effort}</span>
                                </div>
                              </div>
                              <div className="flex items-start justify-between gap-4">
                                <span className="text-xs font-medium surface-muted">{copy.estimate}</span>
                                <div className="text-right">
                                  <div className="text-sm font-medium tabular-nums text-gray-900 dark:text-white">
                                    <NumberFlowValue value={plan.estimated_requests ?? 0} locales="en-US" />
                                    {" "}
                                    <span className="text-xs font-normal surface-muted">{copy.requests}</span>
                                  </div>
                                  <div className="mt-0.5 text-xs tabular-nums surface-muted">{t('admin.qualityInspection.accountsUnit', { count: plan.max_accounts })}</div>
                                </div>
                              </div>
                              <div className="record-card-actions flex flex-wrap items-center justify-end gap-1 border-t border-[var(--surface-edge)] pt-3">
                                <button className="table-action" type="button" onClick={() => startEdit(plan)}><Icon name="edit" size="sm" /><span>{copy.edit}</span></button>
                                <button className={cls("table-action", { 'table-action-active': activePlan?.id === plan.id })}
                                  type="button"
                                  onClick={() => loadRuns(plan)}><Icon name="clock" size="sm" /><span>{copy.history}</span></button>
                                <ActionMenu items={[
                                  { key: 'run', label: copy.run, icon: 'play', mutates: true, disabled: !plan.enabled || busy },
                                  { key: 'delete', label: copy.remove, icon: 'trash', mutates: true, tone: 'danger', disabled: busy },
                                ]}
                                  onSelect={($event: any) => onPlanAction(plan, $event)} />
                              </div>
                            </div>
                          </div>))}
                      </div> : <div className="record-table-scroll overflow-x-auto">
                        <table className={"record-table w-full text-sm [&_th]:px-4 [&_th]:py-3 [&_td]:px-4 [&_td]:py-3"}>
                          <thead>
                            <tr>
                              <th className="text-left text-xs font-medium uppercase tracking-wider">{copy.plan}</th>
                              <th className="text-left text-xs font-medium uppercase tracking-wider">{copy.group}</th>
                              <th className="text-left text-xs font-medium uppercase tracking-wider">{copy.model}</th>
                              <th className="text-left text-xs font-medium uppercase tracking-wider">{copy.status}</th>
                              <th className="text-left text-xs font-medium uppercase tracking-wider">{copy.estimate}</th>
                              <th className="text-right text-xs font-medium uppercase tracking-wider">{copy.actions}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pagedPlans.map((plan) => (<tr className={cls({ 'table-row-selected': activePlan?.id === plan.id })} key={plan.id}>
                                <td>
                                  <div className="font-medium text-gray-900 dark:text-white">{plan.name}</div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs surface-muted">
                                    <Icon className="opacity-75" name="clock" size="xs" />
                                    {plan.schedule_enabled ? <span className="tabular-nums">{t('admin.qualityInspection.intervalUnit', { minutes: plan.interval_minutes })}</span> : <span>{copy.manualOnly}</span>}
                                  </div>
                                </td>
                                <td>
                                  <div className="flex items-center gap-2">
                                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[var(--surface-edge)] bg-[var(--surface-soft)] surface-muted"><PlatformIcon platform={(plan.platform as GroupPlatform)} size="sm" /></span>
                                    <div className="min-w-0">
                                      <div className="truncate font-medium text-gray-900 dark:text-white">{plan.group_name}</div>
                                      <div className="text-xs surface-muted">{plan.platform}</div>
                                    </div>
                                  </div>
                                </td>
                                <td>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <code className="rounded border border-[var(--surface-edge)] bg-[var(--surface-soft)] px-1.5 py-0.5 font-mono text-xs text-gray-900 dark:text-white">{plan.model}</code>
                                    <span className="badge badge-gray text-[11px]">{plan.effort}</span>
                                  </div>
                                </td>
                                <td>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className={cls(['badge', plan.enabled ? 'badge-success' : 'badge-gray'])}>{plan.enabled ? copy.enabled : copy.paused}</span>
                                    {plan.schedule_enabled ? <span className="badge badge-primary text-[11px]">{copy.schedule}</span> : null}
                                  </div>
                                </td>
                                <td>
                                  <div className="font-medium tabular-nums text-gray-900 dark:text-white">
                                    <NumberFlowValue value={plan.estimated_requests ?? 0} locales="en-US" />
                                    {" "}
                                    <span className="ml-0.5 text-xs font-normal surface-muted">{copy.requests}</span>
                                  </div>
                                  <div className="mt-0.5 text-xs tabular-nums surface-muted">{t('admin.qualityInspection.accountsUnit', { count: plan.max_accounts })}</div>
                                </td>
                                <td className="text-right">
                                  <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                                    <button className="table-action" type="button" onClick={() => startEdit(plan)}><Icon name="edit" size="sm" /><span>{copy.edit}</span></button>
                                    <button className={cls("table-action", { 'table-action-active': activePlan?.id === plan.id })}
                                      type="button"
                                      onClick={() => loadRuns(plan)}><Icon name="clock" size="sm" /><span>{copy.history}</span></button>
                                    <ActionMenu items={[
                                  { key: 'run', label: copy.run, icon: 'play', mutates: true, disabled: !plan.enabled || busy },
                                  { key: 'delete', label: copy.remove, icon: 'trash', mutates: true, tone: 'danger', disabled: busy },
                                ]}
                                      onSelect={($event: any) => onPlanAction(plan, $event)} />
                                  </div>
                                </td>
                              </tr>))}
                          </tbody>
                        </table>
                      </div>}<div className="px-4 pb-3 sm:px-5">
                        <Pagination page={planPage}
                          pageSize={10}
                          total={plans.length}
                          disabled={loading}
                          showPageSizeSelector={false}
                          embedded
                          onPageChange={($event: any) => setPlanPage($event)} />
                      </div></Fragment>}
                </div>
                <BaseDialog open={Boolean(draft)}
                  title={draft?.id ? copy.editPlan : copy.newPlan}
                  width="extra-wide"
                  onClose={closeDraft}
                  footer={<Fragment><div className="flex w-full flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="surface-muted">{copy.estimateHint}</span>
                        <span className={cls(['badge tabular-nums', exceedsMaxRequests ? 'badge-warning' : 'badge-primary'])}><NumberFlowValue value={estimated} suffix={copy.requests ? ' ' + copy.requests : ''} locales="en-US" /></span>
                        {exceedsMaxRequests ? <span className="text-amber-600 dark:text-amber-400">
                            {t('admin.qualityInspection.maxRequestsExceeded', { limit: settings?.max_requests_per_round })}
                          </span> : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button className="btn btn-secondary" type="button" disabled={saving} onClick={closeDraft}>{copy.cancel}</button>
                        <button className="btn btn-primary"
                          type="button"
                          disabled={saving || !draft?.group_id || !draft?.model || !draft?.questions.some(q => q.enabled)}
                          onClick={savePlan}>{saving ? copy.saving : copy.save}</button>
                      </div>
                    </div></Fragment>}>
                  {draft ? <div className="space-y-5">
                      {error ? <div className="surface-subcard flex items-start gap-2 border-red-500/40 bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400"
                          role="alert">
                          <Icon className="mt-0.5 shrink-0" name="exclamationCircle" size="sm" />
                          <span>{error}</span>
                        </div> : null}
                      <section className="modal-section">
                        <h3 className="text-xs font-semibold uppercase tracking-wider surface-muted">{copy.sectionTarget}</h3>
                        <div className="grid gap-4 md:grid-cols-2">
                          <label className="block">
                            <span className="input-label">{copy.name}</span>
                            <input className="input"
                              name="plan-name"
                              maxLength={120}
                              placeholder={copy.namePlaceholder}
                              value={draft.name ?? ''}
                              onChange={($event: any) => updateDraft({ name: $event.target.value })} />
                          </label>
                          <label className="block">
                            <span className="input-label">{copy.group}</span>
                            <Select options={groupOptions}
                              disabled={Boolean(draft.id)}
                              value={draft.group_id}
                              onChange={(v: any) => updateDraft({ group_id: v })} />
                          </label>
                        </div>
                        <div className="grid gap-4 md:grid-cols-3">
                          <label className="block">
                            <span className="input-label">{copy.model}</span>
                            <input className="input font-mono text-sm"
                              name="plan-model"
                              placeholder={copy.modelPlaceholder}
                              value={draft.model ?? ''}
                              onChange={($event: any) => updateDraft({ model: $event.target.value })} />
                          </label>
                          <label className="block">
                            <span className="input-label">{copy.effort}</span>
                            <Select options={effortOptions} searchable={false} value={draft.effort} onChange={(v: any) => updateDraft({ effort: v })} />
                          </label>
                          <label className="block">
                            <span className="input-label">{copy.endpoint}</span>
                            <Select options={endpointOptions}
                              searchable={false}
                              value={draft.endpoint}
                              onChange={(v: any) => updateDraft({ endpoint: v })} />
                          </label>
                        </div>
                        <p className="text-xs surface-muted">{copy.endpointHint}</p>
                      </section>
                      <section className="modal-section">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <h3 className="text-xs font-semibold uppercase tracking-wider surface-muted">{copy.sectionSchedule}</h3>
                          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                            <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-900 dark:text-white">
                              <Toggle modelValue={draft.enabled} onChange={(v: any) => updateDraft({ enabled: v })} />
                              <span>{copy.enabled}</span>
                            </label>
                            <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-900 dark:text-white">
                              <Toggle modelValue={draft.schedule_enabled} onChange={(v: any) => updateDraft({ schedule_enabled: v })} />
                              <span>{copy.schedule}</span>
                            </label>
                            <label className={cls("flex items-center gap-2 text-sm text-gray-900 dark:text-white", settings?.quarantine_enabled ? 'cursor-pointer' : 'cursor-not-allowed opacity-50')}>
                              <Toggle disabled={!settings?.quarantine_enabled}
                                modelValue={draft.quarantine_enabled}
                                onChange={(v: any) => updateDraft({ quarantine_enabled: v })} />
                              <span>{copy.quarantine}</span>
                            </label>
                          </div>
                        </div>
                        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                          <label className="block">
                            <span className="input-label">{copy.accounts}</span>
                            <input className="input tabular-nums"
                              type="number"
                              min="1"
                              max="5"
                              value={draft.max_accounts ?? ''}
                              onChange={($event: any) => updateDraft({ max_accounts: Number($event.target.value) })} />
                          </label>
                          <label className="block">
                            <span className="input-label">{copy.maxRounds}</span>
                            <input className="input tabular-nums"
                              type="number"
                              min="1"
                              max="200"
                              value={draft.max_saved_rounds ?? ''}
                              onChange={($event: any) => updateDraft({ max_saved_rounds: Number($event.target.value) })} />
                          </label>
                          <label className="block">
                            <span className="input-label">{copy.interval}</span>
                            <input className="input tabular-nums"
                              type="number"
                              min="30"
                              max="1440"
                              value={draft.interval_minutes ?? ''}
                              onChange={($event: any) => updateDraft({ interval_minutes: Number($event.target.value) })} />
                          </label>
                          <label className="block">
                            <span className="input-label">{copy.pauseStart}</span>
                            <input className="input tabular-nums"
                              type="time"
                              value={draft.pause_start ?? ''}
                              onChange={($event: any) => updateDraft({ pause_start: $event.target.value })} />
                          </label>
                          <label className="block">
                            <span className="input-label">{copy.pauseEnd}</span>
                            <input className="input tabular-nums"
                              type="time"
                              value={draft.pause_end ?? ''}
                              onChange={($event: any) => updateDraft({ pause_end: $event.target.value })} />
                          </label>
                          <label className="block">
                            <span className="input-label">{copy.timezone}</span>
                            <input className="input"
                              placeholder="Asia/Shanghai"
                              value={draft.timezone ?? ''}
                              onChange={($event: any) => updateDraft({ timezone: $event.target.value })} />
                          </label>
                        </div>
                        <div className={cls("grid gap-4 border-t border-[var(--surface-edge)] pt-4 sm:grid-cols-2", { 'opacity-60': !settings?.quarantine_enabled || !draft.quarantine_enabled })}>
                          <label className="block">
                            <span className="input-label">{copy.cooldown}</span>
                            <input className="input tabular-nums"
                              type="number"
                              min="5"
                              max="10080"
                              value={draft.quarantine_cooldown_minutes ?? ''}
                              onChange={($event: any) => updateDraft({ quarantine_cooldown_minutes: Number($event.target.value) })} />
                          </label>
                          <label className="block">
                            <span className="input-label">{copy.failRounds}</span>
                            <input className="input tabular-nums"
                              type="number"
                              min="1"
                              max="5"
                              value={draft.quarantine_fail_rounds ?? ''}
                              onChange={($event: any) => updateDraft({ quarantine_fail_rounds: Number($event.target.value) })} />
                          </label>
                        </div>
                      </section>
                      <section className="modal-section">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-medium text-gray-900 dark:text-white">{copy.questions}</h3>
                          <span className="badge badge-gray tabular-nums">
                            {t('admin.qualityInspection.enabledCount', { active: enabledQuestionCount, total: draft.questions.length })}
                          </span>
                        </div>
                        <div className="space-y-3">
                          {draft.questions.map((question) => (<div className={cls("surface-subcard p-3.5 transition-opacity", { 'opacity-60': !question.enabled })} key={question.id}>
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-gray-900 dark:text-white">
                                  <input className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500 dark:border-dark-600"
                                    type="checkbox"
                                    checked={question.enabled}
                                    onChange={($event: any) => updateQuestion(question.id, { enabled: $event.target.checked })} />
                                  <span>{question.title || question.id}</span>
                                  <span className={cls(['badge text-[11px]', kindBadgeClass(question.kind)])}>{kindLabel(question.kind)}</span>
                                </label>
                                <label className="flex items-center gap-2 text-xs surface-muted">
                                  <span className="whitespace-nowrap">{copy.rounds}</span>
                                  <input className="input w-20 tabular-nums"
                                    type="number"
                                    min="1"
                                    max="3"
                                    value={question.rounds ?? ''}
                                    onChange={($event: any) => updateQuestion(question.id, { rounds: Number($event.target.value) })} />
                                </label>
                              </div>
                              <div className={cls("mt-3 grid gap-3", showExpectedField(question) ? 'md:grid-cols-[minmax(0,1fr)_220px]' : '')}>
                                <label className="block min-w-0">
                                  <span className="input-label text-xs">{copy.prompt}</span>
                                  <textarea className="input w-full resize-y text-sm"
                                    rows={2}
                                    placeholder={copy.prompt}
                                    value={question.prompt ?? ''}
                                    onChange={($event: any) => updateQuestion(question.id, { prompt: $event.target.value })}></textarea>
                                </label>
                                {showExpectedField(question) ? <label className="block min-w-0">
                                    <span className="input-label text-xs">{copy.expected}</span>
                                    {question.kind === 'choice' ? (
                                      <Select options={choiceOptions(question)}
                                        searchable={false}
                                        value={question.expected}
                                        placeholder={copy.expectedPlaceholder}
                                        ariaLabel={copy.expected}
                                        onChange={(v: any) => updateQuestion(question.id, { expected: String(v ?? '') })} />
                                    ) : (
                                      <input className="input font-mono text-sm"
                                        value={question.expected ?? ''}
                                        onChange={($event: any) => updateQuestion(question.id, { expected: $event.target.value })} />
                                    )}
                                  </label> : null}
                              </div>
                            </div>))}
                        </div>
                      </section>
                    </div> : null}
                </BaseDialog>
                <ConfirmDialog open={Boolean(confirmation)}
                  title={confirmation?.kind === 'delete' ? copy.deleteTitle : copy.runTitle}
                  message={confirmationMessage}
                  danger={confirmation?.kind === 'delete'}
                  loading={busy}
                  onConfirm={confirmPlanAction}
                  onClose={() => setConfirmation(null)} />
                {activePlan ? <section className="card min-w-0 space-y-4 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--surface-edge)] bg-[var(--surface-soft)] surface-muted"><PlatformIcon platform={(activePlan.platform as GroupPlatform)} size="sm" /></span>
                        <div className="min-w-0">
                          <h2 className="truncate text-base font-semibold text-gray-900 dark:text-white">{copy.history}{" · "}{activePlan.name}</h2>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs surface-muted">
                            <span>{activePlan.group_name}</span>
                            <span>·</span>
                            <code className="font-mono">{activePlan.model}</code>
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button className="btn btn-secondary" type="button" disabled={compareIds.length < 2} onClick={runCompare}>
                          <Icon name="chart" size="sm" />
                          <span>{copy.compare}{" ("}{compareIds.length})</span>
                        </button>
                        <button className="btn btn-secondary" type="button" onClick={closeHistory}><Icon name="x" size="sm" /><span>{copy.close}</span></button>
                      </div>
                    </div>
                    <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
                      <div className="min-w-0 space-y-2" data-testid="quality-rounds">
                        {pagedRuns.map((run) => (<button className={cls("surface-subcard-interactive w-full p-3 text-left text-sm", activeRun?.id === run.id ? 'border-primary-500 bg-primary-500/10 ring-1 ring-primary-500/30' : '')}
                            type="button"
                            onClick={() => openRun(run)}
                            key={run.id}>
                            <div className="flex items-center justify-between gap-2">
                              <span className={cls(['badge', statusClass(String(run.stats?.verdict ?? run.status))])}>{statusLabel(String(run.stats?.verdict ?? run.status))}</span>
                              <span className="text-xs tabular-nums surface-muted">{formatTime(run.started_at)}</span>
                            </div>
                            <div className="mt-2 flex items-center justify-between gap-2 text-xs surface-muted">
                              <span>{triggerLabel(run.trigger)}</span>
                              <span className="tabular-nums"><NumberFlowValue value={run.request_count} suffix={copy.requests ? ' ' + copy.requests : ''} locales="en-US" /></span>
                            </div>
                          </button>))}
                        {historyLoading ? <div className="surface-subcard flex items-center justify-center gap-2 p-6 text-sm surface-muted">
                            <Icon className="animate-spin" name="refresh" size="sm" />
                            <span>{copy.loading}</span>
                          </div> : !runs.length ? <EmptyStateAdapter size="sm" title={copy.noRuns} /> : null}
                        {runs.length ? <Pagination page={runPage}
                            pageSize={10}
                            total={runs.length}
                            disabled={historyLoading}
                            showPageSizeSelector={false}
                            embedded
                            onPageChange={($event: any) => setRunPage($event)} /> : null}
                      </div>
                      {activeRun ? <div className="min-w-0 space-y-3" data-testid="quality-results">
                          <div className="surface-subcard flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              <PlatformIcon platform={((activeRun.resolved_platform || activePlan.platform) as GroupPlatform)} size="sm" />
                              <span className="font-medium text-gray-900 dark:text-white">{activeRun.resolved_platform || '—'}</span>
                              <span className="surface-muted">/</span>
                              <code className="rounded border border-[var(--surface-edge)] bg-[var(--surface-soft)] px-1.5 py-0.5 font-mono text-gray-900 dark:text-white">{activeRun.resolved_upstream_model || activeRun.model}</code>
                            </div>
                            <span className="surface-muted">{activeRun.message || statusLabel(activeRun.status)}</span>
                          </div>
                          <div className="record-table-scroll overflow-x-auto">
                            <table className={"record-table record-table-cards record-table-compact w-full min-w-[620px] text-sm [&_th]:px-4 [&_th]:py-3 [&_td]:px-4 [&_td]:py-3"}>
                              <thead>
                                <tr>
                                  <th className="text-left text-xs font-medium uppercase tracking-wider">{copy.question}</th>
                                  <th className="text-left text-xs font-medium uppercase tracking-wider">{copy.verdict}</th>
                                  <th className="text-left text-xs font-medium uppercase tracking-wider">{copy.answer}</th>
                                  <th className="text-left text-xs font-medium uppercase tracking-wider">{copy.duration}</th>
                                  <th className="text-left text-xs font-medium uppercase tracking-wider">{copy.compare}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {pagedResults.map((result) => (<tr key={result.id}>
                                    <td data-label={copy.question} data-primary>
                                      <div className="font-medium text-gray-900 dark:text-white">{result.question_id}</div>
                                      <span className={cls(['badge mt-1 text-[11px]', kindBadgeClass(result.kind)])}>{kindLabel(result.kind)}</span>
                                    </td>
                                    <td data-label={copy.verdict}>
                                      <span className={cls(['badge', statusClass(result.status)])}>{statusLabel(result.status)}</span>
                                    </td>
                                    <td data-label={copy.answer} className="max-w-sm break-words text-xs">
                                      {result.answer ? <span className="font-medium text-gray-900 dark:text-white">{result.answer}</span> : result.error_code ? <span className="font-mono text-red-600 dark:text-red-400">{result.error_code}</span> : <span className="surface-muted">—</span>}
                                      <div className="mt-1 surface-muted">{copy.expected}{": "}{result.expected || '—'}</div>
                                      {result.response ? <details className="mt-2">
                                          <summary className="cursor-pointer font-medium text-primary-600 hover:underline dark:text-primary-400">{copy.rawResponse}</summary>
                                          <pre className="surface-subcard mt-1.5 max-h-60 overflow-auto whitespace-pre-wrap break-words p-2.5 font-mono text-[11px]">{result.response}</pre>
                                        </details> : null}
                                    </td>
                                    <td data-label={copy.duration} className="whitespace-nowrap text-xs tabular-nums">{result.duration_ms != null ? <NumberFlowValue value={result.duration_ms} suffix=" ms" locales="en-US" /> : '—'}</td>
                                    <td data-label={copy.compare}>
                                      <label className="flex items-center gap-2 text-xs">
                                        <input className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500 dark:border-dark-600"
                                          type="checkbox"
                                          aria-label={`${copy.compare} ${result.question_id}`}
                                          disabled={compareIds.length >= 4 && !compareIds.includes(result.id)}
                                          checked={compareIds.includes(result.id)}
                                          onChange={() => toggleCompare(result)} />
                                        {result.has_artifact ? <button className="table-action" type="button" onClick={() => preview(result)}><Icon name="eye" size="sm" /><span>{copy.viewArtifact}</span></button> : null}
                                      </label>
                                    </td>
                                  </tr>))}
                                {resultsLoading || !results.length ? <tr>
                                    <td className="py-6 text-center surface-muted" colSpan={5}>{resultsLoading ? copy.loading : copy.noResults}</td>
                                  </tr> : null}
                              </tbody>
                            </table>
                          </div>
                          <div className="px-2">
                            <Pagination page={resultPage}
                              pageSize={20}
                              total={results.length}
                              disabled={resultsLoading}
                              showPageSizeSelector={false}
                              embedded
                              onPageChange={($event: any) => setResultPage($event)} />
                          </div>
                        </div> : null}
                    </div>
                    <BaseDialog open={previewItems.length > 0}
                      title={previewItems.length > 1 ? copy.compareResult : copy.artifact}
                      width="full"
                      className={fullscreen
                        ? 'fixed! inset-0! z-[60]! h-[100dvh]! max-h-none! max-w-none! rounded-none!'
                        : 'max-w-full! h-[96dvh] sm:max-w-[min(86vw,1600px)]! sm:h-[90dvh]'}
                      headerActions={<button type="button" className="btn btn-secondary btn-sm" onClick={() => setFullscreen(v => !v)}>{fullscreen ? copy.exitFullscreen : copy.fullscreen}</button>}
                      onClose={closePreview}>
                      <div className={cls('quality-preview grid h-full min-h-0 gap-3 auto-rows-[minmax(15rem,1fr)]', previewItems.length > 1 && !focusedId ? 'md:grid-cols-2 max-md:auto-rows-[minmax(60dvh,1fr)]' : 'grid-cols-1')}>
                        {previewItems.map((item) => (<div key={item.id} className={cls('h-full', focusedId && focusedId !== item.id ? 'hidden' : 'min-h-0')}>
                          <QualityArtifactPreview result={item}
                            title={activePlan?.questions.find(q => q.id === item.question_id)?.title || item.question_id}
                            metadata={<>
                              <span className={cls(['badge', statusClass(item.status)])}>{statusLabel(item.status)}</span>
                              <span>{previewRunLabel(item)}</span>
                              {item.duration_ms != null ? <span><NumberFlowValue value={item.duration_ms} suffix=" ms" locales="en-US" /></span> : null}
                              {previewItems.length > 1 ? <span>{formatTime(item.created_at)} · {item.bank_version}</span> : null}
                            </>}
                            actions={previewItems.length > 1 ? <button type="button" className="table-action" onClick={() => setFocusedId(v => v ? null : item.id)}>{focusedId ? copy.backToCompare : copy.expandArtifact}</button> : undefined}
                            onClose={closePreview} />
                        </div>))}
                      </div>
                    </BaseDialog>
                  </section> : null}
              </div>
            </div>
    </>
  )
}
