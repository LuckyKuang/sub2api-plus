/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Ported 1:1 from frontend/src/views/admin/QualityInspectionView.vue
import { useSetup, ref, computed, watch, onMounted, useI18n, cls, vFor, toNumber, chkChecked, chkNext } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { supportReadonly as vSupportReadonly } from '@/directives/supportReadonly'
import type { GroupPlatform } from '@/types'
import {
  compareQualityResults,
  createQualityPlan,
  deleteQualityPlan,
  getQualityArtifactUrl,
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
import VueEmptyState from '@/components/common/VueEmptyState'
import PlatformIcon from '@/components/common/PlatformIcon'
import { ActionMenu } from '@/components/common/ActionMenu'
import { Pagination } from '@/components/common/Pagination'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Select } from '@/components/common/Select'
import { Toggle } from '@/components/common/Toggle'
import { ConfirmDialog } from '@/components/common/overlay'

export default function QualityInspectionView(props: any) {
  const $s = useSetup((props: any) => {


    const { t, tm } = useI18n()
    const copy = computed(() => tm('admin.qualityInspection') as Record<string, string>)

    const builtinQuestions = ref<QualityQuestion[]>([])
    const planPage = ref(1)
    const runPage = ref(1)
    const resultPage = ref(1)
    const historyLoading = ref(false)
    const resultsLoading = ref(false)
    const busy = ref(false)
    const confirmation = ref<{ kind: 'run' | 'delete'; plan: QualityPlan } | null>(null)
    const confirmationMessage = computed(() => {
      const action = confirmation.value
      if (!action) return ''
      return action.kind === 'delete'
        ? t('admin.qualityInspection.deleteConfirm', { name: action.plan.name })
        : t('admin.qualityInspection.runConfirm', {
            group: action.plan.group_name,
            model: action.plan.model,
            count: action.plan.estimated_requests,
          })
    })
    const loading = ref(false)
    const saving = ref(false)
    const error = ref('')
    const plans = ref<QualityPlan[]>([])
    const settings = ref<QualitySettings | null>(null)
    const groups = ref<{ id: number; name: string; platform: string }[]>([])
    const draft = ref<(QualityPlanPayload & { id?: number }) | null>(null)
    const activePlan = ref<QualityPlan | null>(null)
    const runs = ref<QualityRun[]>([])
    const activeRun = ref<QualityRun | null>(null)
    const results = ref<QualityResult[]>([])
    const artifact = ref<string | null>(null)
    const compareIds = ref<number[]>([])
    const compareResults = ref<QualityResult[]>([])
    const compareUrls = ref<Record<number, string>>({})

    const groupOptions = computed(() =>
      groups.value.map((group) => ({ value: group.id, label: `${group.name} · ${group.platform}` })),
    )
    const effortOptions = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map((value) => ({ value, label: value }))
    const endpointOptions = computed(() =>
      ['any', 'messages', 'responses', 'chat_completions', 'gemini'].map((value) => ({
        value,
        label: value === 'any' ? copy.value.anyEndpoint : value,
      })),
    )
    const pagedPlans = computed(() => plans.value.slice((planPage.value - 1) * 10, planPage.value * 10))
    const pagedRuns = computed(() => runs.value.slice((runPage.value - 1) * 10, runPage.value * 10))
    const pagedResults = computed(() => results.value.slice((resultPage.value - 1) * 20, resultPage.value * 20))
    const enabledQuestionCount = computed(() => draft.value?.questions.filter((q) => q.enabled).length ?? 0)
    const estimated = computed(() => {
      const plan = draft.value
      if (!plan) return 0
      const accounts = Math.max(1, Number(plan.max_accounts) || 1)
      const rounds = plan.questions.filter((q) => q.enabled).reduce((sum, q) => sum + Math.max(1, Number(q.rounds) || 1), 0)
      return accounts * rounds
    })
    const exceedsMaxRequests = computed(() => {
      const limit = settings.value?.max_requests_per_round ?? 0
      return limit > 0 && estimated.value > limit
    })

    function showExpectedField(question: QualityQuestion): boolean {
      return question.expected !== '' || ['number', 'choice', 'json'].includes(question.kind)
    }

    function kindLabel(kind: string): string {
      return (tm('admin.qualityInspection.kinds') as Record<string, string>)?.[kind] ?? kind
    }

    function kindBadgeClass(kind: string): string {
      if (kind === 'number' || kind === 'choice') return 'badge-primary'
      if (kind === 'json') return 'badge-purple'
      if (kind === 'drawing') return 'badge-warning'
      return 'badge-gray'
    }

    async function reload() {
      loading.value = true
      error.value = ''
      try {
        const [data, groupRows] = await Promise.all([listQualityPlans(), listQualityGroupOptions()])
        plans.value = data.plans ?? []
        builtinQuestions.value = data.questions ?? []
        planPage.value = Math.min(planPage.value, Math.max(1, Math.ceil(plans.value.length / 10)))
        settings.value = data.settings
        groups.value = groupRows
        if (activePlan.value) {
          const current = plans.value.find((plan) => plan.id === activePlan.value?.id)
          if (current) await loadRuns(current)
          else closeHistory()
        }
      } catch (err) {
        error.value = err instanceof Error ? err.message : copy.value.loadFailed
      } finally {
        loading.value = false
      }
    }

    function startCreate() {
      error.value = ''
      draft.value = {
        group_id: groups.value[0]?.id ?? 0,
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
        questions: builtinQuestions.value.map((question) => ({
          ...question,
          choices: [...(question.choices ?? [])],
          enabled: true,
        })),
      }
    }

    function startEdit(plan: QualityPlan) {
      error.value = ''
      draft.value = {
        ...plan,
        questions: plan.questions.map((question) => ({ ...question, choices: [...(question.choices ?? [])] })),
      }
    }

    async function savePlan() {
      const plan = draft.value
      if (!plan) return
      saving.value = true
      error.value = ''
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
        }
        if (plan.id) {
          await updateQualityPlan(plan.id, payload)
        } else {
          await createQualityPlan(payload)
        }
        draft.value = null
        await reload()
      } catch (err) {
        error.value = err instanceof Error ? err.message : copy.value.saveFailed
      } finally {
        saving.value = false
      }
    }

    function closeDraft() {
      if (!saving.value) draft.value = null
    }

    function onPlanAction(plan: QualityPlan, key: string) {
      if (key === 'run' || key === 'delete') confirmation.value = { kind: key, plan }
    }

    async function confirmPlanAction() {
      const action = confirmation.value
      if (!action || busy.value) return
      busy.value = true
      error.value = ''
      try {
        if (action.kind === 'delete') {
          await deleteQualityPlan(action.plan.id)
          if (activePlan.value?.id === action.plan.id) closeHistory()
          await reload()
        } else {
          await runQualityPlan(action.plan.id, true)
          await loadRuns(action.plan)
        }
        confirmation.value = null
      } catch (err) {
        error.value =
          err instanceof Error ? err.message : action.kind === 'delete' ? copy.value.deleteFailed : copy.value.runFailed
        confirmation.value = null
      } finally {
        busy.value = false
      }
    }

    let historyRequest = 0
    let resultRequest = 0
    let artifactRequest = 0
    let compareRequest = 0
    function closeHistory() {
      historyRequest++
      resultRequest++
      artifactRequest++
      compareRequest++
      activePlan.value = null
      activeRun.value = null
      runs.value = []
      results.value = []
      artifact.value = null
      compareIds.value = []
      compareResults.value = []
      compareUrls.value = {}
    }

    async function loadRuns(plan: QualityPlan) {
      const request = ++historyRequest
      resultRequest++
      artifactRequest++
      compareRequest++
      historyLoading.value = true
      runPage.value = 1
      runs.value = []
      activePlan.value = plan
      activeRun.value = null
      results.value = []
      compareIds.value = []
      compareResults.value = []
      artifact.value = null
      try {
        const data = await listQualityRuns(plan.id)
        if (request !== historyRequest) return
        runs.value = data
        if (runs.value.length) await openRun(runs.value[0])
      } catch (err) {
        if (request === historyRequest) error.value = err instanceof Error ? err.message : copy.value.historyFailed
      } finally {
        if (request === historyRequest) historyLoading.value = false
      }
    }

    async function openRun(run: QualityRun) {
      const request = ++resultRequest
      artifactRequest++
      artifact.value = null
      results.value = []
      resultPage.value = 1
      resultsLoading.value = true
      activeRun.value = run
      try {
        const data = await getQualityRun(run.id)
        if (request === resultRequest) results.value = data.results ?? []
      } catch (err) {
        if (request === resultRequest) error.value = err instanceof Error ? err.message : copy.value.roundFailed
      } finally {
        if (request === resultRequest) resultsLoading.value = false
      }
    }

    async function preview(result: QualityResult) {
      const request = ++artifactRequest
      try {
        const data = await getQualityArtifactUrl(result.id)
        if (request === artifactRequest) artifact.value = data.url
      } catch (err) {
        if (request === artifactRequest) error.value = err instanceof Error ? err.message : copy.value.artifactFailed
      }
    }

    function toggleCompare(result: QualityResult) {
      const index = compareIds.value.indexOf(result.id)
      if (index >= 0) {
        compareIds.value.splice(index, 1)
      } else {
        if (compareIds.value.length >= 4) return
        compareIds.value.push(result.id)
      }
    }

    async function runCompare() {
      if (compareIds.value.length < 2) return
      const request = ++compareRequest
      try {
        const compared = await compareQualityResults([...compareIds.value])
        if (request !== compareRequest) return
        compareResults.value = compared
        const urls: Record<number, string> = {}
        await Promise.all(
          compareResults.value
            .filter((item) => item.has_artifact)
            .map(async (item) => {
              try {
                urls[item.id] = (await getQualityArtifactUrl(item.id)).url
              } catch {
                /* 作品不可用时回退到正文 */
              }
            }),
        )
        if (request === compareRequest) compareUrls.value = urls
      } catch (err) {
        if (request === compareRequest) error.value = err instanceof Error ? err.message : copy.value.compareFailed
      }
    }

    function statusLabel(status: string): string {
      return (tm('admin.qualityInspection.statuses') as Record<string, string>)[status] ?? status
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
      return ['manual', 'timer', 'recheck'].includes(trigger) ? copy.value[trigger] : trigger
    }

    watch(
      () => [...compareIds.value],
      () => {
        compareRequest++
        compareResults.value = []
        compareUrls.value = {}
      },
      { flush: 'sync' },
    )
    onMounted(reload)

    return { reload, startCreate, t, startEdit, loadRuns, onPlanAction, closeDraft, savePlan, effortOptions, kindBadgeClass, kindLabel, showExpectedField, confirmPlanAction, runCompare, closeHistory, openRun, statusClass, statusLabel, formatTime, triggerLabel, toggleCompare, preview, copy, loading, settings, error, plans, pagedPlans, activePlan, busy, planPage, draft, exceedsMaxRequests, estimated, saving, groupOptions, endpointOptions, enabledQuestionCount, confirmation, confirmationMessage, compareIds, pagedRuns, activeRun, historyLoading, runs, runPage, pagedResults, resultsLoading, results, resultPage, artifact, compareResults, compareUrls }
  }, props)
  const { reload, startCreate, t, startEdit, loadRuns, onPlanAction, closeDraft, savePlan, effortOptions, kindBadgeClass, kindLabel, showExpectedField, confirmPlanAction, runCompare, closeHistory, openRun, statusClass, statusLabel, formatTime, triggerLabel, toggleCompare, preview, copy, loading, settings, error, plans, pagedPlans, activePlan, busy, planPage, draft, exceedsMaxRequests, estimated, saving, groupOptions, endpointOptions, enabledQuestionCount, confirmation, confirmationMessage, compareIds, pagedRuns, activeRun, historyLoading, runs, runPage, pagedResults, resultsLoading, results, resultPage, artifact, compareResults, compareUrls } = $s
  return (
    <>
      <div className={cls("workspace-page min-w-0", props.className)} data-testid="quality-inspection">
              <header className="workspace-fixed card p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h1 className="flex items-center gap-2.5 text-xl font-semibold tracking-tight text-gray-900 dark:text-white">
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-500/15 text-primary-600 dark:text-primary-400"><Icon name="shield" size="sm" /></span>
                      <span className="truncate">{copy.value.title}</span>
                    </h1>
                    <p className="mt-1.5 text-sm surface-muted">{copy.value.subtitle}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button className="btn btn-secondary" type="button" disabled={loading.value} onClick={reload}>
                      <Icon className={cls({ 'animate-spin': loading.value })} name="refresh" size="sm" />
                      <span>{copy.value.refresh}</span>
                    </button>
                    <button className="btn btn-primary" type="button" disabled={loading.value || !settings.value?.enabled} onClick={startCreate}><Icon name="plus" size="sm" /><span>{copy.value.newPlan}</span></button>
                  </div>
                </div>
                {!loading.value && !settings.value?.enabled ? <div className="surface-subcard mt-4 flex flex-wrap items-center justify-between gap-3 border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-sm text-amber-800 dark:text-amber-200"
                    role="status">
                    <div className="flex min-w-0 items-start gap-2">
                      <Icon className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" name="exclamationTriangle" size="sm" />
                      <span>{copy.value.disabledHint}</span>
                    </div>
                    <RouterLink className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-amber-800 hover:underline dark:text-amber-200"
                      to="/admin/settings"><span>{copy.value.settingsLink}</span><Icon name="arrowRight" size="xs" /></RouterLink>
                  </div> : null}
                <div className="surface-subcard mt-3 flex items-start gap-2 px-3.5 py-2.5 text-xs surface-muted">
                  <Icon className="mt-0.5 shrink-0 opacity-80" name="infoCircle" size="sm" />
                  <p className="leading-relaxed">{copy.value.limitations}</p>
                </div>
              </header>
              <div className="workspace-scroll">
                {error.value ? <div className="card flex items-start gap-2.5 border-red-500/35 bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300"
                    role="alert">
                    <Icon className="mt-0.5 shrink-0" name="exclamationCircle" size="sm" />
                    <span className="min-w-0 break-words">{error.value}</span>
                  </div> : null}
                <div className="card min-w-0 overflow-hidden">
                  {loading.value && !plans.value.length ? <div className="flex flex-col items-center justify-center gap-2 py-14 text-sm surface-muted">
                      <Icon className="animate-spin opacity-70" name="refresh" size="md" />
                      <span>{copy.value.loading}</span>
                    </div> : !plans.value.length ? <VueEmptyState title={copy.value.empty}
                      description={copy.value.emptyHint}
                      icon={<Fragment><Icon className="empty-state-icon" name="shield" size="lg" /></Fragment>}
                      action={<Fragment><button className="btn btn-primary" type="button" disabled={loading.value || !settings.value?.enabled} onClick={startCreate}><Icon name="plus" size="sm" /><span>{copy.value.newPlan}</span></button></Fragment>} /> : <Fragment><div className="record-table-scroll overflow-x-auto">
                        <table className={"record-table w-full text-sm [&_th]:px-4 [&_th]:py-3 [&_td]:px-4 [&_td]:py-3"}>
                          <thead>
                            <tr>
                              <th className="text-left text-xs font-medium uppercase tracking-wider">{copy.value.plan}</th>
                              <th className="text-left text-xs font-medium uppercase tracking-wider">{copy.value.group}</th>
                              <th className="text-left text-xs font-medium uppercase tracking-wider">{copy.value.model}</th>
                              <th className="text-left text-xs font-medium uppercase tracking-wider">{copy.value.status}</th>
                              <th className="text-left text-xs font-medium uppercase tracking-wider">{copy.value.estimate}</th>
                              <th className="text-right text-xs font-medium uppercase tracking-wider">{copy.value.actions}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {vFor(pagedPlans.value, (plan) => (<tr className={cls({ 'table-row-selected': activePlan.value?.id === plan.id })} key={plan.id}>
                                <td>
                                  <div className="font-medium text-gray-900 dark:text-white">{plan.name}</div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs surface-muted">
                                    <Icon className="opacity-75" name="clock" size="xs" />
                                    {plan.schedule_enabled ? <span className="tabular-nums">{t('admin.qualityInspection.intervalUnit', { minutes: plan.interval_minutes })}</span> : <span>{copy.value.manualOnly}</span>}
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
                                    <span className={cls(['badge', plan.enabled ? 'badge-success' : 'badge-gray'])}>{plan.enabled ? copy.value.enabled : copy.value.paused}</span>
                                    {plan.schedule_enabled ? <span className="badge badge-primary text-[11px]">{copy.value.schedule}</span> : null}
                                  </div>
                                </td>
                                <td>
                                  <div className="font-medium tabular-nums text-gray-900 dark:text-white">
                                    {plan.estimated_requests}
                                    {" "}
                                    <span className="ml-0.5 text-xs font-normal surface-muted">{copy.value.requests}</span>
                                  </div>
                                  <div className="mt-0.5 text-xs tabular-nums surface-muted">{t('admin.qualityInspection.accountsUnit', { count: plan.max_accounts })}</div>
                                </td>
                                <td className="text-right">
                                  <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                                    <button className="table-action" type="button" onClick={($event: any) => startEdit(plan)}><Icon name="edit" size="sm" /><span>{copy.value.edit}</span></button>
                                    <button className={cls("table-action", { 'table-action-active': activePlan.value?.id === plan.id })}
                                      type="button"
                                      onClick={($event: any) => loadRuns(plan)}><Icon name="clock" size="sm" /><span>{copy.value.history}</span></button>
                                    <ActionMenu items={[
                                  { key: 'run', label: copy.value.run, icon: 'play', mutates: true, disabled: !plan.enabled || busy.value },
                                  { key: 'delete', label: copy.value.remove, icon: 'trash', mutates: true, tone: 'danger', disabled: busy.value },
                                ]}
                                      onSelect={($event: any) => onPlanAction(plan, $event)} />
                                  </div>
                                </td>
                              </tr>))}
                          </tbody>
                        </table>
                      </div><div className="px-4 pb-3 sm:px-5">
                        <Pagination page={planPage.value}
                          pageSize={10}
                          total={plans.value.length}
                          disabled={loading.value}
                          showPageSizeSelector={false}
                          embedded
                          onPageChange={($event: any) => planPage.value = $event} />
                      </div></Fragment>}
                </div>
                <BaseDialog open={Boolean(draft.value)}
                  title={draft.value?.id ? copy.value.editPlan : copy.value.newPlan}
                  width="extra-wide"
                  onClose={closeDraft}
                  footer={<Fragment><div className="flex w-full flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="surface-muted">{copy.value.estimateHint}</span>
                        <span className={cls(['badge tabular-nums', exceedsMaxRequests.value ? 'badge-warning' : 'badge-primary'])}>{estimated.value}{" "}{copy.value.requests}</span>
                        {exceedsMaxRequests.value ? <span className="text-amber-600 dark:text-amber-400">
                            {t('admin.qualityInspection.maxRequestsExceeded', { limit: settings.value?.max_requests_per_round })}
                          </span> : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button className="btn btn-secondary" type="button" disabled={saving.value} onClick={closeDraft}>{copy.value.cancel}</button>
                        <button className="btn btn-primary"
                          type="button"
                          disabled={saving.value || !draft.value?.group_id || !draft.value?.model || !draft.value?.questions.some(q => q.enabled)}
                          onClick={savePlan}>{saving.value ? copy.value.saving : copy.value.save}</button>
                      </div>
                    </div></Fragment>}>
                  {draft.value ? <div className="space-y-5">
                      {error.value ? <div className="surface-subcard flex items-start gap-2 border-red-500/40 bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400"
                          role="alert">
                          <Icon className="mt-0.5 shrink-0" name="exclamationCircle" size="sm" />
                          <span>{error.value}</span>
                        </div> : null}
                      <section className="surface-subcard space-y-4 p-4">
                        <h3 className="text-xs font-semibold uppercase tracking-wider surface-muted">{copy.value.sectionTarget}</h3>
                        <div className="grid gap-4 md:grid-cols-2">
                          <label className="block">
                            <span className="input-label">{copy.value.name}</span>
                            <input className="input"
                              name="plan-name"
                              maxLength="120"
                              placeholder={copy.value.namePlaceholder}
                              value={draft.value.name ?? ''}
                              onChange={($event: any) => { draft.value.name = $event.target.value }} />
                          </label>
                          <label className="block">
                            <span className="input-label">{copy.value.group}</span>
                            <Select options={groupOptions.value}
                              disabled={Boolean(draft.value.id)}
                              value={draft.value.group_id}
                              onChange={(v: any) => { draft.value.group_id = v }} />
                          </label>
                        </div>
                        <div className="grid gap-4 md:grid-cols-3">
                          <label className="block">
                            <span className="input-label">{copy.value.model}</span>
                            <input className="input font-mono text-sm"
                              name="plan-model"
                              placeholder={copy.value.modelPlaceholder}
                              value={draft.value.model ?? ''}
                              onChange={($event: any) => { draft.value.model = $event.target.value }} />
                          </label>
                          <label className="block">
                            <span className="input-label">{copy.value.effort}</span>
                            <Select options={effortOptions} searchable={false} value={draft.value.effort} onChange={(v: any) => { draft.value.effort = v }} />
                          </label>
                          <label className="block">
                            <span className="input-label">{copy.value.endpoint}</span>
                            <Select options={endpointOptions.value}
                              searchable={false}
                              value={draft.value.endpoint}
                              onChange={(v: any) => { draft.value.endpoint = v }} />
                          </label>
                        </div>
                        <p className="text-xs surface-muted">{copy.value.endpointHint}</p>
                      </section>
                      <section className="surface-subcard space-y-4 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <h3 className="text-xs font-semibold uppercase tracking-wider surface-muted">{copy.value.sectionSchedule}</h3>
                          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                            <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-900 dark:text-white">
                              <Toggle modelValue={draft.value.enabled} onChange={(v: any) => { draft.value.enabled = v }} />
                              <span>{copy.value.enabled}</span>
                            </label>
                            <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-900 dark:text-white">
                              <Toggle modelValue={draft.value.schedule_enabled} onChange={(v: any) => { draft.value.schedule_enabled = v }} />
                              <span>{copy.value.schedule}</span>
                            </label>
                            <label className={cls("flex items-center gap-2 text-sm text-gray-900 dark:text-white", settings.value?.quarantine_enabled ? 'cursor-pointer' : 'cursor-not-allowed opacity-50')}>
                              <Toggle disabled={!settings.value?.quarantine_enabled}
                                modelValue={draft.value.quarantine_enabled}
                                onChange={(v: any) => { draft.value.quarantine_enabled = v }} />
                              <span>{copy.value.quarantine}</span>
                            </label>
                          </div>
                        </div>
                        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                          <label className="block">
                            <span className="input-label">{copy.value.accounts}</span>
                            <input className="input tabular-nums"
                              type="number"
                              min="1"
                              max="5"
                              value={draft.value.max_accounts ?? ''}
                              onChange={($event: any) => { draft.value.max_accounts = toNumber($event.target.value) }} />
                          </label>
                          <label className="block">
                            <span className="input-label">{copy.value.maxRounds}</span>
                            <input className="input tabular-nums"
                              type="number"
                              min="1"
                              max="200"
                              value={draft.value.max_saved_rounds ?? ''}
                              onChange={($event: any) => { draft.value.max_saved_rounds = toNumber($event.target.value) }} />
                          </label>
                          <label className="block">
                            <span className="input-label">{copy.value.interval}</span>
                            <input className="input tabular-nums"
                              type="number"
                              min="30"
                              max="1440"
                              value={draft.value.interval_minutes ?? ''}
                              onChange={($event: any) => { draft.value.interval_minutes = toNumber($event.target.value) }} />
                          </label>
                          <label className="block">
                            <span className="input-label">{copy.value.pauseStart}</span>
                            <input className="input tabular-nums"
                              type="time"
                              value={draft.value.pause_start ?? ''}
                              onChange={($event: any) => { draft.value.pause_start = $event.target.value }} />
                          </label>
                          <label className="block">
                            <span className="input-label">{copy.value.pauseEnd}</span>
                            <input className="input tabular-nums"
                              type="time"
                              value={draft.value.pause_end ?? ''}
                              onChange={($event: any) => { draft.value.pause_end = $event.target.value }} />
                          </label>
                          <label className="block">
                            <span className="input-label">{copy.value.timezone}</span>
                            <input className="input"
                              placeholder="Asia/Shanghai"
                              value={draft.value.timezone ?? ''}
                              onChange={($event: any) => { draft.value.timezone = $event.target.value }} />
                          </label>
                        </div>
                        <div className={cls("grid gap-4 border-t border-[var(--surface-edge)] pt-4 sm:grid-cols-2", { 'opacity-60': !settings.value?.quarantine_enabled || !draft.value.quarantine_enabled })}>
                          <label className="block">
                            <span className="input-label">{copy.value.cooldown}</span>
                            <input className="input tabular-nums"
                              type="number"
                              min="5"
                              max="10080"
                              value={draft.value.quarantine_cooldown_minutes ?? ''}
                              onChange={($event: any) => { draft.value.quarantine_cooldown_minutes = toNumber($event.target.value) }} />
                          </label>
                          <label className="block">
                            <span className="input-label">{copy.value.failRounds}</span>
                            <input className="input tabular-nums"
                              type="number"
                              min="1"
                              max="5"
                              value={draft.value.quarantine_fail_rounds ?? ''}
                              onChange={($event: any) => { draft.value.quarantine_fail_rounds = toNumber($event.target.value) }} />
                          </label>
                        </div>
                      </section>
                      <section className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-medium text-gray-900 dark:text-white">{copy.value.questions}</h3>
                          <span className="badge badge-gray tabular-nums">
                            {t('admin.qualityInspection.enabledCount', { active: enabledQuestionCount.value, total: draft.value.questions.length })}
                          </span>
                        </div>
                        <div className="space-y-3">
                          {vFor(draft.value.questions, (question) => (<div className={cls("surface-subcard p-3.5 transition-opacity", { 'opacity-60': !question.enabled })} key={question.id}>
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-gray-900 dark:text-white">
                                  <input className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500 dark:border-dark-600"
                                    type="checkbox"
                                    checked={chkChecked(question.enabled, undefined, undefined)}
                                    onChange={($event: any) => {
                                      const enabled = chkNext(question.enabled, undefined, $event.target.checked, undefined, undefined) as boolean
                                      draft.value = {
                                        ...draft.value,
                                        questions: draft.value.questions.map((item) => item.id === question.id ? { ...item, enabled } : item),
                                      }
                                    }} />
                                  <span>{question.title || question.id}</span>
                                  <span className={cls(['badge text-[11px]', kindBadgeClass(question.kind)])}>{kindLabel(question.kind)}</span>
                                </label>
                                <label className="flex items-center gap-2 text-xs surface-muted">
                                  <span className="whitespace-nowrap">{copy.value.rounds}</span>
                                  <input className="input w-20 tabular-nums"
                                    type="number"
                                    min="1"
                                    max="3"
                                    value={question.rounds ?? ''}
                                    onChange={($event: any) => { question.rounds = toNumber($event.target.value) }} />
                                </label>
                              </div>
                              <div className={cls("mt-3 grid gap-3", showExpectedField(question) ? 'md:grid-cols-[minmax(0,1fr)_220px]' : '')}>
                                <label className="block min-w-0">
                                  <span className="input-label text-xs">{copy.value.prompt}</span>
                                  <textarea className="input w-full resize-y text-sm"
                                    rows="2"
                                    placeholder={copy.value.prompt}
                                    value={question.prompt ?? ''}
                                    onChange={($event: any) => { question.prompt = $event.target.value }}></textarea>
                                </label>
                                {showExpectedField(question) ? <label className="block min-w-0">
                                    <span className="input-label text-xs">{copy.value.expected}</span>
                                    <input className="input font-mono text-sm"
                                      value={question.expected ?? ''}
                                      onChange={($event: any) => { question.expected = $event.target.value }} />
                                  </label> : null}
                              </div>
                            </div>))}
                        </div>
                      </section>
                    </div> : null}
                </BaseDialog>
                <ConfirmDialog open={Boolean(confirmation.value)}
                  title={confirmation.value?.kind === 'delete' ? copy.value.deleteTitle : copy.value.runTitle}
                  message={confirmationMessage.value}
                  danger={confirmation.value?.kind === 'delete'}
                  loading={busy.value}
                  onConfirm={confirmPlanAction}
                  onClose={($event: any) => confirmation.value = null} />
                {activePlan.value ? <section className="card min-w-0 space-y-4 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--surface-edge)] bg-[var(--surface-soft)] surface-muted"><PlatformIcon platform={(activePlan.value.platform as GroupPlatform)} size="sm" /></span>
                        <div className="min-w-0">
                          <h2 className="truncate text-base font-semibold text-gray-900 dark:text-white">{copy.value.history}{" · "}{activePlan.value.name}</h2>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs surface-muted">
                            <span>{activePlan.value.group_name}</span>
                            <span>·</span>
                            <code className="font-mono">{activePlan.value.model}</code>
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button className="btn btn-secondary" type="button" disabled={compareIds.value.length < 2} onClick={runCompare}>
                          <Icon name="chart" size="sm" />
                          <span>{copy.value.compare}{" ("}{compareIds.value.length})</span>
                        </button>
                        <button className="btn btn-secondary" type="button" onClick={closeHistory}><Icon name="x" size="sm" /><span>{copy.value.close}</span></button>
                      </div>
                    </div>
                    <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
                      <div className="min-w-0 space-y-2" data-testid="quality-rounds">
                        {vFor(pagedRuns.value, (run) => (<button className={cls("surface-subcard-interactive w-full p-3 text-left text-sm", activeRun.value?.id === run.id ? 'border-primary-500 bg-primary-500/10 ring-1 ring-primary-500/30' : '')}
                            type="button"
                            onClick={($event: any) => openRun(run)}
                            key={run.id}>
                            <div className="flex items-center justify-between gap-2">
                              <span className={cls(['badge', statusClass(String(run.stats?.verdict ?? run.status))])}>{statusLabel(String(run.stats?.verdict ?? run.status))}</span>
                              <span className="text-xs tabular-nums surface-muted">{formatTime(run.started_at)}</span>
                            </div>
                            <div className="mt-2 flex items-center justify-between gap-2 text-xs surface-muted">
                              <span>{triggerLabel(run.trigger)}</span>
                              <span className="tabular-nums">{run.request_count}{" "}{copy.value.requests}</span>
                            </div>
                          </button>))}
                        {historyLoading.value ? <div className="surface-subcard flex items-center justify-center gap-2 p-6 text-sm surface-muted">
                            <Icon className="animate-spin" name="refresh" size="sm" />
                            <span>{copy.value.loading}</span>
                          </div> : !runs.value.length ? <VueEmptyState size="sm" title={copy.value.noRuns} /> : null}
                        {runs.value.length ? <Pagination page={runPage.value}
                            pageSize={10}
                            total={runs.value.length}
                            disabled={historyLoading.value}
                            showPageSizeSelector={false}
                            embedded
                            onPageChange={($event: any) => runPage.value = $event} /> : null}
                      </div>
                      {activeRun.value ? <div className="min-w-0 space-y-3" data-testid="quality-results">
                          <div className="surface-subcard flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              <PlatformIcon platform={((activeRun.value.resolved_platform || activePlan.value.platform) as GroupPlatform)} size="sm" />
                              <span className="font-medium text-gray-900 dark:text-white">{activeRun.value.resolved_platform || '—'}</span>
                              <span className="surface-muted">/</span>
                              <code className="rounded border border-[var(--surface-edge)] bg-[var(--surface-soft)] px-1.5 py-0.5 font-mono text-gray-900 dark:text-white">{activeRun.value.resolved_upstream_model || activeRun.value.model}</code>
                            </div>
                            <span className="surface-muted">{activeRun.value.message || statusLabel(activeRun.value.status)}</span>
                          </div>
                          <div className="record-table-scroll overflow-x-auto">
                            <table className={"record-table record-table-compact w-full text-sm [&_th]:px-4 [&_th]:py-3 [&_td]:px-4 [&_td]:py-3"}>
                              <thead>
                                <tr>
                                  <th className="text-left text-xs font-medium uppercase tracking-wider">{copy.value.question}</th>
                                  <th className="text-left text-xs font-medium uppercase tracking-wider">{copy.value.verdict}</th>
                                  <th className="text-left text-xs font-medium uppercase tracking-wider">{copy.value.answer}</th>
                                  <th className="text-left text-xs font-medium uppercase tracking-wider">{copy.value.duration}</th>
                                  <th className="text-left text-xs font-medium uppercase tracking-wider">{copy.value.compare}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {vFor(pagedResults.value, (result) => (<tr key={result.id}>
                                    <td>
                                      <div className="font-medium text-gray-900 dark:text-white">{result.question_id}</div>
                                      <span className={cls(['badge mt-1 text-[11px]', kindBadgeClass(result.kind)])}>{kindLabel(result.kind)}</span>
                                    </td>
                                    <td>
                                      <span className={cls(['badge', statusClass(result.status)])}>{statusLabel(result.status)}</span>
                                    </td>
                                    <td className="max-w-sm break-words text-xs">
                                      {result.answer ? <span className="font-medium text-gray-900 dark:text-white">{result.answer}</span> : result.error_code ? <span className="font-mono text-red-600 dark:text-red-400">{result.error_code}</span> : <span className="surface-muted">—</span>}
                                      <div className="mt-1 surface-muted">{copy.value.expected}{": "}{result.expected || '—'}</div>
                                      {result.response ? <details className="mt-2">
                                          <summary className="cursor-pointer font-medium text-primary-600 hover:underline dark:text-primary-400">{copy.value.rawResponse}</summary>
                                          <pre className="surface-subcard mt-1.5 max-h-60 overflow-auto whitespace-pre-wrap break-words p-2.5 font-mono text-[11px]">{result.response}</pre>
                                        </details> : null}
                                    </td>
                                    <td className="whitespace-nowrap text-xs tabular-nums">{result.duration_ms != null ? `${result.duration_ms} ms` : '—'}</td>
                                    <td>
                                      <label className="flex items-center gap-2 text-xs">
                                        <input className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500 dark:border-dark-600"
                                          type="checkbox"
                                          aria-label={`${copy.value.compare} ${result.question_id}`}
                                          disabled={compareIds.value.length >= 4 && !compareIds.value.includes(result.id)}
                                          checked={compareIds.value.includes(result.id)}
                                          onChange={($event: any) => toggleCompare(result)} />
                                        {result.has_artifact ? <button className="table-action" type="button" onClick={($event: any) => preview(result)}><Icon name="eye" size="sm" /><span>{copy.value.viewArtifact}</span></button> : null}
                                      </label>
                                    </td>
                                  </tr>))}
                                {resultsLoading.value || !results.value.length ? <tr>
                                    <td className="py-6 text-center surface-muted" colSpan="5">{resultsLoading.value ? copy.value.loading : copy.value.noResults}</td>
                                  </tr> : null}
                              </tbody>
                            </table>
                          </div>
                          <div className="px-2">
                            <Pagination page={resultPage.value}
                              pageSize={20}
                              total={results.value.length}
                              disabled={resultsLoading.value}
                              showPageSizeSelector={false}
                              embedded
                              onPageChange={($event: any) => resultPage.value = $event} />
                          </div>
                        </div> : null}
                    </div>
                    {artifact.value ? <div className="surface-subcard overflow-hidden">
                        <div className="flex items-center justify-between border-b border-[var(--surface-edge)] px-3.5 py-2.5">
                          <h3 className="flex items-center gap-2 text-sm font-medium text-gray-900 dark:text-white"><Icon className="surface-muted" name="eye" size="sm" /><span>{copy.value.artifact}</span></h3>
                          <button className="table-action" type="button" onClick={($event: any) => artifact.value = null}><Icon name="x" size="sm" /><span>{copy.value.close}</span></button>
                        </div>
                        <iframe className="h-[420px] w-full bg-white" title={copy.value.artifact} src={artifact.value} sandbox="allow-scripts"></iframe>
                      </div> : null}
                    {compareResults.value.length ? <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-medium text-gray-900 dark:text-white">{copy.value.compareResult}</h3>
                        </div>
                        <div className="grid gap-3 md:grid-cols-2">
                          {vFor(compareResults.value, (item) => (<div className="surface-subcard overflow-hidden" key={item.id}>
                              <div className="flex items-center justify-between border-b border-[var(--surface-edge)] px-3 py-2 text-xs">
                                <span className="font-medium text-gray-900 dark:text-white">
                                  {item.question_id}
                                  {" "}
                                  <span className="ml-1 font-normal surface-muted">{"· "}{item.bank_version}</span>
                                </span>
                                <span className={cls(['badge', statusClass(item.status)])}>{statusLabel(item.status)}</span>
                              </div>
                              {compareUrls.value[item.id] ? <iframe className="h-[300px] w-full bg-white"
                                  title={`${copy.value.artifact} ${item.question_id}`}
                                  src={compareUrls.value[item.id]}
                                  sandbox="allow-scripts"></iframe> : <pre className="max-h-[300px] overflow-auto whitespace-pre-wrap p-3 font-mono text-xs">{item.response.slice(0, 2000)}</pre>}
                            </div>))}
                        </div>
                      </div> : null}
                  </section> : null}
              </div>
            </div>
    </>
  )
}
