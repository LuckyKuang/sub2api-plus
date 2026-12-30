/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useAppStore } from '@/stores/app'
import { adminAPI } from '@/api'
import { opsAPI } from '@/api/admin/ops'
import type { AlertRule, MetricType, Operator } from '../types'
import type { OpsSeverity } from '@/api/admin/ops'
import { formatDateTime } from '../utils/opsFormatters'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Select, type SelectOption } from '@/components/common/Select'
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

export default function OpsAlertRulesCard(props: any) {
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t

  // 与 DataTable 一致：< 768px 切换为卡片视图，避免宽表在移动端被截断。
  const isDesktopViewport = useMediaQuery('(min-width: 768px)')

  const [loading, setLoading] = useState(false)
  const [rules, setRules] = useState<AlertRule[]>([])

  async function load() {
    setLoading(true)
    try {
      setRules(await opsAPI.listAlertRules())
    } catch (err: any) {
      console.error('[OpsAlertRulesCard] Failed to load rules', err)
      useAppStore.getState().showError(err?.response?.data?.detail || tRef.current('admin.ops.alertRules.loadFailed'))
      setRules([])
    } finally {
      setLoading(false)
    }
  }

  const [groupOptionsBase, setGroupOptionsBase] = useState<SelectOption[]>([])

  async function loadGroups() {
    try {
      const list = await adminAPI.groups.getAll()
      setGroupOptionsBase(list.map((g) => ({ value: g.id, label: g.name })))
    } catch (err) {
      console.error('[OpsAlertRulesCard] Failed to load groups', err)
      setGroupOptionsBase([])
    }
  }

  useEffect(() => {
    void load()
    void loadGroups()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const sortedRules = [...rules].sort((a, b) => (b.id || 0) - (a.id || 0))

  const [showEditor, setShowEditor] = useState(false)
  const [saving, setSaving] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [draft, setDraft] = useState<AlertRule | null>(null)

  function updateDraft(patch: Partial<AlertRule>) {
    setDraft(current => current ? { ...current, ...patch } : current)
  }

  const isGroupMetricSelected = (() => {
    const metricType = draft?.metric_type
    return metricType ? groupMetricTypes.has(metricType) : false
  })()

  const draftGroupId = parsePositiveInt(draft?.filters?.group_id)

  function setDraftGroupId(value: number | null) {
    setDraft(current => {
      if (!current) return current
      if (value == null) {
        if (!current.filters) return current
        const filters = { ...current.filters }
        delete filters.group_id
        if (Object.keys(filters).length === 0) {
          const next = { ...current }
          delete next.filters
          return next
        }
        return { ...current, filters }
      }
      return { ...current, filters: { ...(current.filters || {}), group_id: value } }
    })
  }

  const groupOptions: SelectOption[] = isGroupMetricSelected
    ? groupOptionsBase
    : [{ value: null, label: t('admin.ops.alertRules.form.allGroups') }, ...groupOptionsBase]

  const metricDefinitions: MetricDefinition[] = [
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
  ]

  const selectedMetricDefinition = (() => {
    const metricType = draft?.metric_type
    if (!metricType) return null
    return metricDefinitions.find((m) => m.type === metricType) ?? null
  })()

  const metricOptions: SelectOption[] = (() => {
    const buildGroup = (group: MetricGroup): SelectOption[] => {
      const items = metricDefinitions.filter((m) => m.group === group)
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
  })()

  const operatorOptions = (['>', '>=', '<', '<=', '==', '!='] as Operator[]).map((o) => ({ value: o, label: o }))

  const severityOptions = (['P0', 'P1', 'P2', 'P3'] as OpsSeverity[]).map((s) => ({ value: s, label: s }))

  const windowOptions = ([1, 5, 60] as number[]).map((m) => ({ value: m, label: `${m}m` }))

  function openCreate() {
    setEditingId(null)
    setDraft(newRuleDraft())
    setShowEditor(true)
  }

  function openEdit(rule: AlertRule) {
    setEditingId(rule.id ?? null)
    setDraft(JSON.parse(JSON.stringify(rule)))
    setShowEditor(true)
  }

  const editorValidation = (() => {
    const errors: string[] = []
    const r = draft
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
  })()

  async function save() {
    if (!draft) return
    if (!editorValidation.valid) {
      useAppStore.getState().showError(editorValidation.errors[0] || tRef.current('admin.ops.alertRules.validation.invalid'))
      return
    }
    setSaving(true)
    try {
      if (editingId) {
        await opsAPI.updateAlertRule(editingId, draft)
      } else {
        await opsAPI.createAlertRule(draft)
      }
      setShowEditor(false)
      setDraft(null)
      setEditingId(null)
      await load()
      useAppStore.getState().showSuccess(tRef.current('admin.ops.alertRules.saveSuccess'))
    } catch (err: any) {
      console.error('[OpsAlertRulesCard] Failed to save rule', err)
      useAppStore.getState().showError(err?.response?.data?.detail || tRef.current('admin.ops.alertRules.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<AlertRule | null>(null)

  function requestDelete(rule: AlertRule) {
    setPendingDelete(rule)
    setShowDeleteConfirm(true)
  }

  async function confirmDelete() {
    if (!pendingDelete?.id) return
    try {
      await opsAPI.deleteAlertRule(pendingDelete.id)
      setShowDeleteConfirm(false)
      setPendingDelete(null)
      await load()
      useAppStore.getState().showSuccess(tRef.current('admin.ops.alertRules.deleteSuccess'))
    } catch (err: any) {
      console.error('[OpsAlertRulesCard] Failed to delete rule', err)
      useAppStore.getState().showError(err?.response?.data?.detail || tRef.current('admin.ops.alertRules.deleteFailed'))
    }
  }

  function cancelDelete() {
    setShowDeleteConfirm(false)
    setPendingDelete(null)
  }

  return (
    <>
      <div className={cls("glass-surface p-6", props.className)}>
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3 sm:gap-4">
                <div>
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t('admin.ops.alertRules.title')}</h3>
                  <p className="mt-1 text-xs surface-muted">{t('admin.ops.alertRules.description')}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button className="btn btn-sm btn-primary" disabled={loading} onClick={openCreate}>{t('admin.ops.alertRules.create')}</button>
                  <button className="flex items-center gap-1.5 rounded-lg border border-[var(--surface-edge)] px-3 py-1.5 text-xs font-bold transition-colors hover:surface-hover disabled:cursor-not-allowed disabled:opacity-50 surface-control surface-muted"
                    disabled={loading}
                    onClick={load}>
                    <svg className={cls("h-3.5 w-3.5", { 'animate-spin': loading })} fill="none" viewBox="0 0 24 24" stroke="currentColor">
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
              {loading ? <div className="py-10 text-center text-sm surface-muted">{t('admin.ops.alertRules.loading')}</div> : sortedRules.length === 0 ? <div className="rounded-lg border border-dashed border-[var(--surface-edge)] p-8 text-center text-sm surface-muted">{t('admin.ops.alertRules.empty')}</div> : <div className="max-h-[520px] overflow-hidden rounded-lg border border-[var(--surface-edge)]">
                  <div className="record-table-scroll max-h-[520px] overflow-y-auto">
                    {!isDesktopViewport ? <div className="divide-y divide-[var(--surface-edge)]">
                        {sortedRules.map((row) => (<div className="space-y-2 p-4" key={row.id}>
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
                                <button className="btn btn-sm btn-secondary" onClick={() => openEdit(row)}>{t('common.edit')}</button>
                                <button className="btn btn-sm btn-danger" onClick={() => requestDelete(row)}>{t('common.delete')}</button>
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
                          {sortedRules.map((row) => (<tr className="hover:surface-hover" key={row.id}>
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
                                <button className="btn btn-sm btn-secondary" onClick={() => openEdit(row)}>{t('common.edit')}</button>
                                <button className="ml-2 btn btn-sm btn-danger" onClick={() => requestDelete(row)}>{t('common.delete')}</button>
                              </td>
                            </tr>))}
                        </tbody>
                      </table>}
                  </div>
                </div>}
              <BaseDialog open={showEditor}
                title={editingId ? t('admin.ops.alertRules.editTitle') : t('admin.ops.alertRules.createTitle')}
                width="wide"
                onClose={() => { setShowEditor(false) }}
                footer={<Fragment><div className="flex items-center justify-end gap-2">
                    <button className="btn btn-secondary" disabled={saving} onClick={() => { setShowEditor(false) }}>{t('common.cancel')}</button>
                    <button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? t('common.saving') : t('common.save')}</button>
                  </div></Fragment>}>
                {draft ? (<div className="space-y-4">
                  {!editorValidation.valid ? <div className="rounded-lg border border-red-200/70 bg-red-50/[0.15] p-4 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-900/30 dark:text-red-300">
                      <div className="font-bold">{t('admin.ops.alertRules.validation.title')}</div>
                      <ul className="mt-1 list-disc pl-5">{editorValidation.errors.map((e) => (<li key={e}>{e}</li>))}</ul>
                    </div> : null}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="md:col-span-2">
                      <label className="input-label">{t('admin.ops.alertRules.form.name')}</label>
                      <input className="input"
                        type="text"
                        value={draft.name ?? ''}
                        onChange={($event: any) => updateDraft({ name: $event.target.value })} />
                    </div>
                    <div className="md:col-span-2">
                      <label className="input-label">{t('admin.ops.alertRules.form.description')}</label>
                      <input className="input"
                        type="text"
                        value={draft.description ?? ''}
                        onChange={($event: any) => updateDraft({ description: $event.target.value })} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.ops.alertRules.form.metric')}</label>
                      <Select options={metricOptions} value={draft.metric_type} onChange={(v: any) => updateDraft({ metric_type: v })} />
                      {selectedMetricDefinition ? <div className="mt-1 space-y-0.5 text-xs surface-muted">
                          <p>{selectedMetricDefinition.description}</p>
                          <p>
                            {t('admin.ops.alertRules.hints.recommended', {
                          operator: selectedMetricDefinition.recommendedOperator,
                          threshold: selectedMetricDefinition.recommendedThreshold,
                          unit: selectedMetricDefinition.unit || ''
                        })}
                          </p>
                        </div> : null}
                    </div>
                    <div>
                      <label className="input-label">{t('admin.ops.alertRules.form.operator')}</label>
                      <Select options={operatorOptions} value={draft.operator} onChange={(v: any) => updateDraft({ operator: v })} />
                    </div>
                    <div className="md:col-span-2">
                      <label className="input-label">
                        {t('admin.ops.alertRules.form.groupId')}
                        {" "}
                        {isGroupMetricSelected ? <span className="ml-1 text-red-500">*</span> : null}
                      </label>
                      <Select options={groupOptions}
                        searchable
                        placeholder={t('admin.ops.alertRules.form.groupPlaceholder')}
                        error={isGroupMetricSelected && !draftGroupId}
                        value={draftGroupId}
                        onChange={(v: any) => { setDraftGroupId(v) }} />
                      <p className="mt-1 text-xs surface-muted">
                        {isGroupMetricSelected ? t('admin.ops.alertRules.hints.groupRequired') : t('admin.ops.alertRules.hints.groupOptional')}
                      </p>
                    </div>
                    <div>
                      <label className="input-label">{t('admin.ops.alertRules.form.threshold')}</label>
                      <input className="input"
                        type="number"
                        value={draft.threshold ?? ''}
                        onChange={($event: any) => updateDraft({ threshold: Number($event.target.value) })} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.ops.alertRules.form.severity')}</label>
                      <Select options={severityOptions} value={draft.severity} onChange={(v: any) => updateDraft({ severity: v })} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.ops.alertRules.form.window')}</label>
                      <Select options={windowOptions}
                        value={draft.window_minutes}
                        onChange={(v: any) => updateDraft({ window_minutes: v })} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.ops.alertRules.form.sustained')}</label>
                      <input className="input"
                        type="number"
                        min="1"
                        max="1440"
                        value={draft.sustained_minutes ?? ''}
                        onChange={($event: any) => updateDraft({ sustained_minutes: Number($event.target.value) })} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.ops.alertRules.form.cooldown')}</label>
                      <input className="input"
                        type="number"
                        min="0"
                        max="1440"
                        value={draft.cooldown_minutes ?? ''}
                        onChange={($event: any) => updateDraft({ cooldown_minutes: Number($event.target.value) })} />
                    </div>
                    <div className="surface-subcard flex items-center justify-between px-4 py-3 md:col-span-2">
                      <span className="text-xs font-bold surface-muted">{t('admin.ops.alertRules.form.enabled')}</span>
                      <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        type="checkbox"
                        checked={draft.enabled}
                        onChange={($event: any) => updateDraft({ enabled: $event.target.checked })} />
                    </div>
                    <div className="surface-subcard flex items-center justify-between px-4 py-3 md:col-span-2">
                      <span className="text-xs font-bold surface-muted">{t('admin.ops.alertRules.form.notifyEmail')}</span>
                      <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        type="checkbox"
                        checked={draft.notify_email}
                        onChange={($event: any) => updateDraft({ notify_email: $event.target.checked })} />
                    </div>
                  </div>
                </div>) : null}
              </BaseDialog>
              <ConfirmDialog open={showDeleteConfirm}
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
