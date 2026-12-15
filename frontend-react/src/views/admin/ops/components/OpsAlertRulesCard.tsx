/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Ported 1:1 from frontend/src/views/admin/ops/components/OpsAlertRulesCard.vue
import { useSetup, ref, computed, onMounted, useI18n, cls, vFor, toNumber, chkChecked, chkNext } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useMediaQuery } from '@/lib/vueCompatServices'
import { useAppStore } from '@/lib/vueCompatServices'
import { adminAPI } from '@/api'
import { opsAPI } from '@/api/admin/ops'
import type { AlertRule, MetricType, Operator } from '../types'
import type { OpsSeverity } from '@/api/admin/ops'
import { formatDateTime } from '../utils/opsFormatters'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Select } from '@/components/common/Select'
import { ConfirmDialog } from '@/components/common/overlay'

type MetricGroup = 'system' | 'group' | 'account'

interface MetricDefinition {
  type: MetricType
  group: MetricGroup
  label: string
  description: string
  recommendedOperator: Operator
  recommendedThreshold: number
  unit?: string
}

export default function OpsAlertRulesCard(props: any) {
  const $s = useSetup((props: any) => {


    const { t } = useI18n()
    const appStore = useAppStore()

    // 与 DataTable 一致：< 768px 切换为卡片视图，避免宽表在移动端被截断。
    const isDesktopViewport = useMediaQuery('(min-width: 768px)')

    const loading = ref(false)
    const rules = ref<AlertRule[]>([])

    async function load() {
      loading.value = true
      try {
        rules.value = await opsAPI.listAlertRules()
      } catch (err: any) {
        console.error('[OpsAlertRulesCard] Failed to load rules', err)
        appStore.showError(err?.response?.data?.detail || t('admin.ops.alertRules.loadFailed'))
        rules.value = []
      } finally {
        loading.value = false
      }
    }

    onMounted(() => {
      load()
      loadGroups()
    })

    const sortedRules = computed(() => {
      return [...rules.value].sort((a, b) => (b.id || 0) - (a.id || 0))
    })

    const showEditor = ref(false)
    const saving = ref(false)
    const editingId = ref<number | null>(null)
    const draft = ref<AlertRule | null>(null)

    const groupMetricTypes = new Set<MetricType>([
      'group_available_accounts',
      'group_available_ratio',
      'group_rate_limit_ratio'
    ])

    function parsePositiveInt(value: unknown): number | null {
      if (value == null) return null
      if (typeof value === 'boolean') return null
      const n = typeof value === 'number' ? value : Number.parseInt(String(value), 10)
      return Number.isFinite(n) && n > 0 ? n : null
    }

    const groupOptionsBase = ref<SelectOption[]>([])

    async function loadGroups() {
      try {
        const list = await adminAPI.groups.getAll()
        groupOptionsBase.value = list.map((g) => ({ value: g.id, label: g.name }))
      } catch (err) {
        console.error('[OpsAlertRulesCard] Failed to load groups', err)
        groupOptionsBase.value = []
      }
    }

    const isGroupMetricSelected = computed(() => {
      const metricType = draft.value?.metric_type
      return metricType ? groupMetricTypes.has(metricType) : false
    })

    const draftGroupId = computed<number | null>({
      get() {
        return parsePositiveInt(draft.value?.filters?.group_id)
      },
      set(value) {
        if (!draft.value) return
        if (value == null) {
          if (!draft.value.filters) return
          delete draft.value.filters.group_id
          if (Object.keys(draft.value.filters).length === 0) {
            delete draft.value.filters
          }
          return
        }
        if (!draft.value.filters) draft.value.filters = {}
        draft.value.filters.group_id = value
      }
    })

    const groupOptions = computed<SelectOption[]>(() => {
      if (isGroupMetricSelected.value) return groupOptionsBase.value
      return [{ value: null, label: t('admin.ops.alertRules.form.allGroups') }, ...groupOptionsBase.value]
    })

    const metricDefinitions = computed(() => {
      return [
        // System-level metrics
        {
          type: 'success_rate',
          group: 'system',
          label: t('admin.ops.alertRules.metrics.successRate'),
          description: t('admin.ops.alertRules.metricDescriptions.successRate'),
          recommendedOperator: '<',
          recommendedThreshold: 99,
          unit: '%'
        },
        {
          type: 'error_rate',
          group: 'system',
          label: t('admin.ops.alertRules.metrics.errorRate'),
          description: t('admin.ops.alertRules.metricDescriptions.errorRate'),
          recommendedOperator: '>',
          recommendedThreshold: 1,
          unit: '%'
        },
        {
          type: 'upstream_error_rate',
          group: 'system',
          label: t('admin.ops.alertRules.metrics.upstreamErrorRate'),
          description: t('admin.ops.alertRules.metricDescriptions.upstreamErrorRate'),
          recommendedOperator: '>',
          recommendedThreshold: 1,
          unit: '%'
        },
        {
          type: 'cpu_usage_percent',
          group: 'system',
          label: t('admin.ops.alertRules.metrics.cpu'),
          description: t('admin.ops.alertRules.metricDescriptions.cpu'),
          recommendedOperator: '>',
          recommendedThreshold: 80,
          unit: '%'
        },
        {
          type: 'memory_usage_percent',
          group: 'system',
          label: t('admin.ops.alertRules.metrics.memory'),
          description: t('admin.ops.alertRules.metricDescriptions.memory'),
          recommendedOperator: '>',
          recommendedThreshold: 80,
          unit: '%'
        },
        {
          type: 'concurrency_queue_depth',
          group: 'system',
          label: t('admin.ops.alertRules.metrics.queueDepth'),
          description: t('admin.ops.alertRules.metricDescriptions.queueDepth'),
          recommendedOperator: '>',
          recommendedThreshold: 10
        },

        // Group-level metrics (requires group_id filter)
        {
          type: 'group_available_accounts',
          group: 'group',
          label: t('admin.ops.alertRules.metrics.groupAvailableAccounts'),
          description: t('admin.ops.alertRules.metricDescriptions.groupAvailableAccounts'),
          recommendedOperator: '<',
          recommendedThreshold: 1
        },
        {
          type: 'group_available_ratio',
          group: 'group',
          label: t('admin.ops.alertRules.metrics.groupAvailableRatio'),
          description: t('admin.ops.alertRules.metricDescriptions.groupAvailableRatio'),
          recommendedOperator: '<',
          recommendedThreshold: 50,
          unit: '%'
        },
        {
          type: 'group_rate_limit_ratio',
          group: 'group',
          label: t('admin.ops.alertRules.metrics.groupRateLimitRatio'),
          description: t('admin.ops.alertRules.metricDescriptions.groupRateLimitRatio'),
          recommendedOperator: '>',
          recommendedThreshold: 10,
          unit: '%'
        },

        // Account-level metrics
        {
          type: 'account_rate_limited_count',
          group: 'account',
          label: t('admin.ops.alertRules.metrics.accountRateLimitedCount'),
          description: t('admin.ops.alertRules.metricDescriptions.accountRateLimitedCount'),
          recommendedOperator: '>',
          recommendedThreshold: 0
        },
        {
          type: 'account_error_count',
          group: 'account',
          label: t('admin.ops.alertRules.metrics.accountErrorCount'),
          description: t('admin.ops.alertRules.metricDescriptions.accountErrorCount'),
          recommendedOperator: '>',
          recommendedThreshold: 0
        },
        {
          type: 'account_error_ratio',
          group: 'account',
          label: t('admin.ops.alertRules.metrics.accountErrorRatio'),
          description: t('admin.ops.alertRules.metricDescriptions.accountErrorRatio'),
          recommendedOperator: '>',
          recommendedThreshold: 5,
          unit: '%'
        },
        {
          type: 'account_temp_unscheduled_count',
          group: 'account',
          label: t('admin.ops.alertRules.metrics.accountTempUnscheduledCount'),
          description: t('admin.ops.alertRules.metricDescriptions.accountTempUnscheduledCount'),
          recommendedOperator: '>',
          recommendedThreshold: 0
        },
        {
          type: 'overload_account_count',
          group: 'account',
          label: t('admin.ops.alertRules.metrics.overloadAccountCount'),
          description: t('admin.ops.alertRules.metricDescriptions.overloadAccountCount'),
          recommendedOperator: '>',
          recommendedThreshold: 0
        }
      ] satisfies MetricDefinition[]
    })

    const selectedMetricDefinition = computed(() => {
      const metricType = draft.value?.metric_type
      if (!metricType) return null
      return metricDefinitions.value.find((m) => m.type === metricType) ?? null
    })

    const metricOptions = computed(() => {
      const buildGroup = (group: MetricGroup): SelectOption[] => {
        const items = metricDefinitions.value.filter((m) => m.group === group)
        if (items.length === 0) return []
        const headerValue = `__group__${group}`
        return [
          {
            value: headerValue,
            label: t(`admin.ops.alertRules.metricGroups.${group}`),
            disabled: true,
            kind: 'group'
          },
          ...items.map((m) => ({ value: m.type, label: m.label }))
        ]
      }

      return [...buildGroup('system'), ...buildGroup('group'), ...buildGroup('account')]
    })

    const operatorOptions = computed(() => {
      const ops: Operator[] = ['>', '>=', '<', '<=', '==', '!=']
      return ops.map((o) => ({ value: o, label: o }))
    })

    const severityOptions = computed(() => {
      const sev: OpsSeverity[] = ['P0', 'P1', 'P2', 'P3']
      return sev.map((s) => ({ value: s, label: s }))
    })

    const windowOptions = computed(() => {
      const windows = [1, 5, 60]
      return windows.map((m) => ({ value: m, label: `${m}m` }))
    })

    function newRuleDraft(): AlertRule {
      return {
        name: '',
        description: '',
        enabled: true,
        metric_type: 'error_rate',
        operator: '>',
        threshold: 1,
        window_minutes: 1,
        sustained_minutes: 2,
        severity: 'P1',
        cooldown_minutes: 10,
        notify_email: true
      }
    }

    function openCreate() {
      editingId.value = null
      draft.value = newRuleDraft()
      showEditor.value = true
    }

    function openEdit(rule: AlertRule) {
      editingId.value = rule.id ?? null
      draft.value = JSON.parse(JSON.stringify(rule))
      showEditor.value = true
    }

    const editorValidation = computed(() => {
      const errors: string[] = []
      const r = draft.value
      if (!r) return { valid: true, errors }
      if (!r.name || !r.name.trim()) errors.push(t('admin.ops.alertRules.validation.nameRequired'))
      if (!r.metric_type) errors.push(t('admin.ops.alertRules.validation.metricRequired'))
      if (groupMetricTypes.has(r.metric_type) && !parsePositiveInt(r.filters?.group_id)) {
        errors.push(t('admin.ops.alertRules.validation.groupIdRequired'))
      }
      if (!r.operator) errors.push(t('admin.ops.alertRules.validation.operatorRequired'))
      if (!(typeof r.threshold === 'number' && Number.isFinite(r.threshold)))
        errors.push(t('admin.ops.alertRules.validation.thresholdRequired'))
      if (!(typeof r.window_minutes === 'number' && Number.isFinite(r.window_minutes) && [1, 5, 60].includes(r.window_minutes))) {
        errors.push(t('admin.ops.alertRules.validation.windowRange'))
      }
      if (!(typeof r.sustained_minutes === 'number' && Number.isInteger(r.sustained_minutes) && r.sustained_minutes >= 1 && r.sustained_minutes <= 1440)) {
        errors.push(t('admin.ops.alertRules.validation.sustainedRange'))
      }
      if (!(typeof r.cooldown_minutes === 'number' && Number.isInteger(r.cooldown_minutes) && r.cooldown_minutes >= 0 && r.cooldown_minutes <= 1440)) {
        errors.push(t('admin.ops.alertRules.validation.cooldownRange'))
      }
      return { valid: errors.length === 0, errors }
    })

    async function save() {
      if (!draft.value) return
      if (!editorValidation.value.valid) {
        appStore.showError(editorValidation.value.errors[0] || t('admin.ops.alertRules.validation.invalid'))
        return
      }
      saving.value = true
      try {
        if (editingId.value) {
          await opsAPI.updateAlertRule(editingId.value, draft.value)
        } else {
          await opsAPI.createAlertRule(draft.value)
        }
        showEditor.value = false
        draft.value = null
        editingId.value = null
        await load()
        appStore.showSuccess(t('admin.ops.alertRules.saveSuccess'))
      } catch (err: any) {
        console.error('[OpsAlertRulesCard] Failed to save rule', err)
        appStore.showError(err?.response?.data?.detail || t('admin.ops.alertRules.saveFailed'))
      } finally {
        saving.value = false
      }
    }

    const showDeleteConfirm = ref(false)
    const pendingDelete = ref<AlertRule | null>(null)

    function requestDelete(rule: AlertRule) {
      pendingDelete.value = rule
      showDeleteConfirm.value = true
    }

    async function confirmDelete() {
      if (!pendingDelete.value?.id) return
      try {
        await opsAPI.deleteAlertRule(pendingDelete.value.id)
        showDeleteConfirm.value = false
        pendingDelete.value = null
        await load()
        appStore.showSuccess(t('admin.ops.alertRules.deleteSuccess'))
      } catch (err: any) {
        console.error('[OpsAlertRulesCard] Failed to delete rule', err)
        appStore.showError(err?.response?.data?.detail || t('admin.ops.alertRules.deleteFailed'))
      }
    }

    function cancelDelete() {
      showDeleteConfirm.value = false
      pendingDelete.value = null
    }

    return { t, openCreate, load, openEdit, requestDelete, isDesktopViewport, save, confirmDelete, cancelDelete, loading, sortedRules, showEditor, editingId, saving, editorValidation, draft, metricOptions, selectedMetricDefinition, operatorOptions, isGroupMetricSelected, groupOptions, draftGroupId, severityOptions, windowOptions, showDeleteConfirm }
  }, props)
  const { t, openCreate, load, openEdit, requestDelete, isDesktopViewport, save, confirmDelete, cancelDelete, loading, sortedRules, showEditor, editingId, saving, editorValidation, draft, metricOptions, selectedMetricDefinition, operatorOptions, isGroupMetricSelected, groupOptions, draftGroupId, severityOptions, windowOptions, showDeleteConfirm } = $s
  return (
    <>
      <div className={cls("glass-surface p-6", props.className)}>
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3 sm:gap-4">
                <div>
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t('admin.ops.alertRules.title')}</h3>
                  <p className="mt-1 text-xs surface-muted">{t('admin.ops.alertRules.description')}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button className="btn btn-sm btn-primary" disabled={loading.value} onClick={openCreate}>{t('admin.ops.alertRules.create')}</button>
                  <button className="flex items-center gap-1.5 rounded-lg border border-[var(--surface-edge)] px-3 py-1.5 text-xs font-bold transition-colors hover:surface-hover disabled:cursor-not-allowed disabled:opacity-50 surface-control surface-muted"
                    disabled={loading.value}
                    onClick={load}>
                    <svg className={cls("h-3.5 w-3.5", { 'animate-spin': loading.value })} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2"
                        d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path>
                    </svg>
                    {" "}
                    {t('common.refresh')}
                  </button>
                </div>
              </div>
              {loading.value ? <div className="py-10 text-center text-sm surface-muted">{t('admin.ops.alertRules.loading')}</div> : sortedRules.value.length === 0 ? <div className="rounded-lg border border-dashed border-[var(--surface-edge)] p-8 text-center text-sm surface-muted">{t('admin.ops.alertRules.empty')}</div> : <div className="max-h-[520px] overflow-hidden rounded-lg border border-[var(--surface-edge)]">
                  <div className="record-table-scroll max-h-[520px] overflow-y-auto">
                    {!isDesktopViewport ? <div className="divide-y divide-[var(--surface-edge)]">
                        {vFor(sortedRules.value, (row) => (<div className="space-y-2 p-4" key={row.id}>
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-gray-900 dark:text-white">{row.name}</div>
                                {row.description ? <div className="mt-0.5 line-clamp-2 text-[11px] surface-muted">{row.description}</div> : null}
                              </div>
                              <span className="shrink-0 text-xs font-bold surface-muted">{row.severity}</span>
                            </div>
                            <div className="text-xs surface-muted">
                              <span className="font-mono">{row.metric_type}</span>
                              <span className="mx-1 surface-muted">{row.operator}</span>
                              <span className="font-mono tabular-nums">{row.threshold}</span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs surface-muted">{row.enabled ? t('common.enabled') : t('common.disabled')}</span>
                              <div className="flex items-center gap-2">
                                <button className="btn btn-sm btn-secondary" onClick={($event: any) => openEdit(row)}>{t('common.edit')}</button>
                                <button className="btn btn-sm btn-danger" onClick={($event: any) => requestDelete(row)}>{t('common.delete')}</button>
                              </div>
                            </div>
                            {row.updated_at ? <div className="text-[10px] tabular-nums surface-muted">{formatDateTime(row.updated_at)}</div> : null}
                          </div>))}
                      </div> : <table className="record-table min-w-full divide-y divide-[var(--surface-edge)]">
                        <thead className="sticky top-0 z-10">
                          <tr>
                            <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.alertRules.table.name')}</th>
                            <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.alertRules.table.metric')}</th>
                            <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.alertRules.table.severity')}</th>
                            <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.alertRules.table.enabled')}</th>
                            <th className="px-4 py-3 text-right text-[11px] font-bold uppercase tracking-wider surface-muted">{t('admin.ops.alertRules.table.actions')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--surface-edge)]">
                          {vFor(sortedRules.value, (row) => (<tr className="hover:surface-hover" key={row.id}>
                              <td className="px-4 py-3">
                                <div className="text-xs font-bold text-gray-900 dark:text-white">{row.name}</div>
                                {row.description ? <div className="mt-0.5 line-clamp-2 text-[11px] surface-muted">{row.description}</div> : null}
                                {row.updated_at ? <div className="mt-1 text-[10px] tabular-nums surface-muted">{formatDateTime(row.updated_at)}</div> : null}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3 text-xs surface-muted">
                                <span className="font-mono">{row.metric_type}</span>
                                <span className="mx-1 surface-muted">{row.operator}</span>
                                <span className="font-mono tabular-nums">{row.threshold}</span>
                              </td>
                              <td className="whitespace-nowrap px-4 py-3 text-xs font-bold surface-muted">{row.severity}</td>
                              <td className="whitespace-nowrap px-4 py-3 text-xs surface-muted">{row.enabled ? t('common.enabled') : t('common.disabled')}</td>
                              <td className="whitespace-nowrap px-4 py-3 text-right text-xs">
                                <button className="btn btn-sm btn-secondary" onClick={($event: any) => openEdit(row)}>{t('common.edit')}</button>
                                <button className="ml-2 btn btn-sm btn-danger" onClick={($event: any) => requestDelete(row)}>{t('common.delete')}</button>
                              </td>
                            </tr>))}
                        </tbody>
                      </table>}
                  </div>
                </div>}
              <BaseDialog open={showEditor.value}
                title={editingId.value ? t('admin.ops.alertRules.editTitle') : t('admin.ops.alertRules.createTitle')}
                width="wide"
                onClose={($event: any) => showEditor.value = false}
                footer={<Fragment><div className="flex items-center justify-end gap-2">
                    <button className="btn btn-secondary" disabled={saving.value} onClick={($event: any) => showEditor.value = false}>{t('common.cancel')}</button>
                    <button className="btn btn-primary" disabled={saving.value} onClick={save}>{saving.value ? t('common.saving') : t('common.save')}</button>
                  </div></Fragment>}>
                {draft.value ? (<div className="space-y-4">
                  {!editorValidation.value.valid ? <div className="rounded-lg border border-red-200/70 bg-red-50/[0.15] p-4 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-900/30 dark:text-red-300">
                      <div className="font-bold">{t('admin.ops.alertRules.validation.title')}</div>
                      <ul className="mt-1 list-disc pl-5">{vFor(editorValidation.value.errors, (e) => (<li key={e}>{e}</li>))}</ul>
                    </div> : null}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="md:col-span-2">
                      <label className="input-label">{t('admin.ops.alertRules.form.name')}</label>
                      <input className="input"
                        type="text"
                        value={draft.value!.name ?? ''}
                        onChange={($event: any) => { draft.value!.name = $event.target.value }} />
                    </div>
                    <div className="md:col-span-2">
                      <label className="input-label">{t('admin.ops.alertRules.form.description')}</label>
                      <input className="input"
                        type="text"
                        value={draft.value!.description ?? ''}
                        onChange={($event: any) => { draft.value!.description = $event.target.value }} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.ops.alertRules.form.metric')}</label>
                      <Select options={metricOptions.value} value={draft.value!.metric_type} onChange={(v: any) => { draft.value!.metric_type = v }} />
                      {selectedMetricDefinition.value ? <div className="mt-1 space-y-0.5 text-xs surface-muted">
                          <p>{selectedMetricDefinition.value.description}</p>
                          <p>
                            {t('admin.ops.alertRules.hints.recommended', {
                          operator: selectedMetricDefinition.value.recommendedOperator,
                          threshold: selectedMetricDefinition.value.recommendedThreshold,
                          unit: selectedMetricDefinition.value.unit || ''
                        })}
                          </p>
                        </div> : null}
                    </div>
                    <div>
                      <label className="input-label">{t('admin.ops.alertRules.form.operator')}</label>
                      <Select options={operatorOptions.value} value={draft.value!.operator} onChange={(v: any) => { draft.value!.operator = v }} />
                    </div>
                    <div className="md:col-span-2">
                      <label className="input-label">
                        {t('admin.ops.alertRules.form.groupId')}
                        {" "}
                        {isGroupMetricSelected.value ? <span className="ml-1 text-red-500">*</span> : null}
                      </label>
                      <Select options={groupOptions.value}
                        searchable
                        placeholder={t('admin.ops.alertRules.form.groupPlaceholder')}
                        error={isGroupMetricSelected.value && !draftGroupId.value}
                        value={draftGroupId.value}
                        onChange={(v: any) => { draftGroupId.value = v }} />
                      <p className="mt-1 text-xs surface-muted">
                        {isGroupMetricSelected.value ? t('admin.ops.alertRules.hints.groupRequired') : t('admin.ops.alertRules.hints.groupOptional')}
                      </p>
                    </div>
                    <div>
                      <label className="input-label">{t('admin.ops.alertRules.form.threshold')}</label>
                      <input className="input"
                        type="number"
                        value={draft.value!.threshold ?? ''}
                        onChange={($event: any) => { draft.value!.threshold = toNumber($event.target.value) }} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.ops.alertRules.form.severity')}</label>
                      <Select options={severityOptions.value} value={draft.value!.severity} onChange={(v: any) => { draft.value!.severity = v }} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.ops.alertRules.form.window')}</label>
                      <Select options={windowOptions.value}
                        value={draft.value!.window_minutes}
                        onChange={(v: any) => { draft.value!.window_minutes = v }} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.ops.alertRules.form.sustained')}</label>
                      <input className="input"
                        type="number"
                        min="1"
                        max="1440"
                        value={draft.value!.sustained_minutes ?? ''}
                        onChange={($event: any) => { draft.value!.sustained_minutes = toNumber($event.target.value) }} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.ops.alertRules.form.cooldown')}</label>
                      <input className="input"
                        type="number"
                        min="0"
                        max="1440"
                        value={draft.value!.cooldown_minutes ?? ''}
                        onChange={($event: any) => { draft.value!.cooldown_minutes = toNumber($event.target.value) }} />
                    </div>
                    <div className="surface-subcard flex items-center justify-between px-4 py-3 md:col-span-2">
                      <span className="text-xs font-bold surface-muted">{t('admin.ops.alertRules.form.enabled')}</span>
                      <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        type="checkbox"
                        checked={chkChecked(draft.value!.enabled, undefined, undefined)}
                        onChange={($event: any) => { draft.value!.enabled = chkNext(draft.value!.enabled, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    <div className="surface-subcard flex items-center justify-between px-4 py-3 md:col-span-2">
                      <span className="text-xs font-bold surface-muted">{t('admin.ops.alertRules.form.notifyEmail')}</span>
                      <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        type="checkbox"
                        checked={chkChecked(draft.value!.notify_email, undefined, undefined)}
                        onChange={($event: any) => { draft.value!.notify_email = chkNext(draft.value!.notify_email, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                  </div>
                </div>) : null}
              </BaseDialog>
              <ConfirmDialog open={showDeleteConfirm.value}
                title={t('admin.ops.alertRules.deleteConfirmTitle')}
                message={t('admin.ops.alertRules.deleteConfirmMessage')}
                confirmText={t('common.delete')}
                cancelText={t('common.cancel')}
                onConfirm={confirmDelete}
                onClose={cancelDelete} />
            </div>
    </>
  )
}
