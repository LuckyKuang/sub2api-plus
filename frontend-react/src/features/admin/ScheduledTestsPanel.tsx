/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/admin/account/ScheduledTestsPanel.vue
import { useSetup, ref, reactive, watch, onBeforeUnmount, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { adminAPI } from '@/api/admin'
import { useAppStore } from '@/lib/vueCompatServices'
import { formatDateTime } from '@/utils/format'
import type { ScheduledTestPlan, ScheduledTestResult } from '@/types'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import { Select, type SelectOption } from '@/components/common/Select'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { Input } from '@/components/common/primitives'
import { Toggle } from '@/components/common/Toggle'
import { ConfirmDialog } from '@/components/common/overlay'

interface Props {
  show: boolean
  accountId: number | null
  modelOptions: SelectOption[]

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function ScheduledTestsPanel(props: Props) {
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()
    const appStore = useAppStore()

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    // State
    const loading = ref(false)
    const creating = ref(false)
    const loadingResults = ref(false)
    const plans = ref<ScheduledTestPlan[]>([])
    const results = ref<ScheduledTestResult[]>([])
    const expandedPlanId = ref<number | null>(null)
    let resultsRequestId = 0
    let plansRequestId = 0
    watch(expandedPlanId, () => {
      resultsRequestId++
      results.value = []
      loadingResults.value = false
    }, { flush: 'sync' })
    onBeforeUnmount(() => { resultsRequestId++ })
    const expandedResultIds = reactive(new Set<number>())
    const showAddForm = ref(false)
    const showDeleteConfirm = ref(false)
    const deletingPlan = ref<ScheduledTestPlan | null>(null)
    const editingPlanId = ref<number | null>(null)
    const updating = ref(false)
    const editForm = reactive({
      model_id: '' as string,
      cron_expression: '' as string,
      max_results: '100' as string,
      enabled: true,
      auto_recover: false
    })

    const newPlan = reactive({
      model_id: '' as string,
      cron_expression: '' as string,
      max_results: '100' as string,
      enabled: true,
      auto_recover: false
    })

    const resetNewPlan = () => {
      newPlan.model_id = ''
      newPlan.cron_expression = ''
      newPlan.max_results = '100'
      newPlan.enabled = true
      newPlan.auto_recover = false
    }

    // Load plans when dialog opens
    watch(
      [() => props.show, () => props.accountId],
      async ([visible, accountId], [wasVisible, previousAccountId]) => {
        plansRequestId++
        if (visible && accountId) {
          plans.value = []
          if (!wasVisible || previousAccountId !== accountId) {
            expandedPlanId.value = null
            results.value = []
            expandedResultIds.clear()
            showAddForm.value = false
            showDeleteConfirm.value = false
          }
          await loadPlans()
        } else {
          plans.value = []
          loading.value = false
          results.value = []
          expandedPlanId.value = null
          expandedResultIds.clear()
          showAddForm.value = false
          showDeleteConfirm.value = false
        }
      }
    )

    const loadPlans = async () => {
      const accountId = props.accountId
      if (!accountId) return
      const request = ++plansRequestId
      loading.value = true
      try {
        const result = await adminAPI.scheduledTests.listByAccount(accountId)
        if (request === plansRequestId && props.show && props.accountId === accountId) plans.value = result
      } catch (error: any) {
        if (request !== plansRequestId || !props.show || props.accountId !== accountId) return
        appStore.showError(error?.message || 'Failed to load plans')
      } finally {
        if (request === plansRequestId) loading.value = false
      }
    }

    const handleCreate = async () => {
      if (!props.accountId || !newPlan.model_id || !newPlan.cron_expression) return
      creating.value = true
      try {
        const maxResults = Number(newPlan.max_results) || 100
        await adminAPI.scheduledTests.create({
          account_id: props.accountId,
          model_id: newPlan.model_id,
          cron_expression: newPlan.cron_expression,
          enabled: newPlan.enabled,
          max_results: maxResults,
          auto_recover: newPlan.auto_recover
        })
        appStore.showSuccess(t('admin.scheduledTests.createSuccess'))
        showAddForm.value = false
        resetNewPlan()
        await loadPlans()
      } catch (error: any) {
        appStore.showError(error?.message || 'Failed to create plan')
      } finally {
        creating.value = false
      }
    }

    const handleToggleEnabled = async (plan: ScheduledTestPlan, enabled: boolean) => {
      try {
        const updated = await adminAPI.scheduledTests.update(plan.id, { enabled })
        const index = plans.value.findIndex((p) => p.id === plan.id)
        if (index !== -1) {
          plans.value[index] = updated
        }
        appStore.showSuccess(t('admin.scheduledTests.updateSuccess'))
      } catch (error: any) {
        appStore.showError(error?.message || 'Failed to update plan')
      }
    }

    const startEdit = (plan: ScheduledTestPlan) => {
      editingPlanId.value = plan.id
      editForm.model_id = plan.model_id
      editForm.cron_expression = plan.cron_expression
      editForm.max_results = String(plan.max_results)
      editForm.enabled = plan.enabled
      editForm.auto_recover = plan.auto_recover
    }

    const cancelEdit = () => {
      editingPlanId.value = null
    }

    const handleEdit = async () => {
      if (!editingPlanId.value || !editForm.model_id || !editForm.cron_expression) return
      updating.value = true
      try {
        const updated = await adminAPI.scheduledTests.update(editingPlanId.value, {
          model_id: editForm.model_id,
          cron_expression: editForm.cron_expression,
          max_results: Number(editForm.max_results) || 100,
          enabled: editForm.enabled,
          auto_recover: editForm.auto_recover
        })
        const index = plans.value.findIndex((p) => p.id === editingPlanId.value)
        if (index !== -1) {
          plans.value[index] = updated
        }
        appStore.showSuccess(t('admin.scheduledTests.updateSuccess'))
        editingPlanId.value = null
      } catch (error: any) {
        appStore.showError(error?.message || 'Failed to update plan')
      } finally {
        updating.value = false
      }
    }

    const confirmDeletePlan = (plan: ScheduledTestPlan) => {
      deletingPlan.value = plan
      showDeleteConfirm.value = true
    }

    const handleDelete = async () => {
      if (!deletingPlan.value) return
      try {
        await adminAPI.scheduledTests.delete(deletingPlan.value.id)
        appStore.showSuccess(t('admin.scheduledTests.deleteSuccess'))
        plans.value = plans.value.filter((p) => p.id !== deletingPlan.value!.id)
        if (expandedPlanId.value === deletingPlan.value.id) {
          expandedPlanId.value = null
          results.value = []
        }
      } catch (error: any) {
        appStore.showError(error?.message || 'Failed to delete plan')
      } finally {
        showDeleteConfirm.value = false
        deletingPlan.value = null
      }
    }

    const toggleExpand = async (planId: number) => {
      if (expandedPlanId.value === planId) {
        expandedPlanId.value = null
        results.value = []
        expandedResultIds.clear()
        return
      }

      expandedPlanId.value = planId
      expandedResultIds.clear()
      loadingResults.value = true
      const requestId = resultsRequestId
      try {
        const data = await adminAPI.scheduledTests.listResults(planId, 20)
        if (requestId !== resultsRequestId) return
        results.value = data
      } catch (error: any) {
        if (requestId !== resultsRequestId) return
        appStore.showError(error?.message || 'Failed to load results')
        results.value = []
      } finally {
        if (requestId === resultsRequestId) loadingResults.value = false
      }
    }

    const toggleResultDetail = (resultId: number) => {
      if (expandedResultIds.has(resultId)) {
        expandedResultIds.delete(resultId)
      } else {
        expandedResultIds.add(resultId)
      }
    }

    return { t, emit, newPlan, resetNewPlan, handleCreate, toggleExpand, handleToggleEnabled, startEdit, confirmDeletePlan, editForm, cancelEdit, handleEdit, toggleResultDetail, expandedResultIds, handleDelete, showAddForm, creating, loading, plans, expandedPlanId, updating, editingPlanId, loadingResults, results, showDeleteConfirm }
  }, props)
  const { t, emit, newPlan, resetNewPlan, handleCreate, toggleExpand, handleToggleEnabled, startEdit, confirmDeletePlan, editForm, cancelEdit, handleEdit, toggleResultDetail, expandedResultIds, handleDelete, showAddForm, creating, loading, plans, expandedPlanId, updating, editingPlanId, loadingResults, results, showDeleteConfirm } = $s
  return (
    <>
      <BaseDialog open={props.show} title={t('admin.scheduledTests.title')} width="wide" onClose={($event: any) => emit('close')}>
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm surface-muted">{t('admin.scheduledTests.title')}</p>
                  <button className="btn btn-primary flex items-center gap-1.5 text-sm"
                    onClick={($event: any) => showAddForm.value = !showAddForm.value}><Icon name="plus" size="sm" strokeWidth={2} />{" "}{t('admin.scheduledTests.addPlan')}</button>
                </div>
                {showAddForm.value ? <div className="rounded-lg border border-primary-200 bg-primary-50/50 p-4 dark:border-primary-800 dark:bg-primary-900/20">
                    <div className="mb-3 text-sm font-medium surface-muted">{t('admin.scheduledTests.addPlan')}</div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium surface-muted">{t('admin.scheduledTests.model')}</label>
                        <Select options={props.modelOptions}
                          placeholder={t('admin.scheduledTests.model')}
                          searchable={props.modelOptions.length > 5}
                          value={newPlan.model_id}
                          onChange={(v: any) => { newPlan.model_id = v }} />
                      </div>
                      <div>
                        <label className="mb-1 flex items-center gap-1 text-xs font-medium surface-muted">
                          {t('admin.scheduledTests.cronExpression')}
                          {" "}
                          <HelpTooltip triggerContent={<Fragment><span className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full border border-gray-400/70 text-[10px] font-semibold text-gray-400 transition-colors hover:border-primary-500 hover:text-primary-600 dark:border-gray-500 dark:text-gray-500 dark:hover:border-primary-400 dark:hover:text-primary-400">{" ? "}</span></Fragment>}>
                            <div className="space-y-1.5">
                              <p className="font-medium">{t('admin.scheduledTests.cronTooltipTitle')}</p>
                              <p>{t('admin.scheduledTests.cronTooltipMeaning')}</p>
                              <p>{t('admin.scheduledTests.cronTooltipExampleEvery30Min')}</p>
                              <p>{t('admin.scheduledTests.cronTooltipExampleHourly')}</p>
                              <p>{t('admin.scheduledTests.cronTooltipExampleDaily')}</p>
                              <p>{t('admin.scheduledTests.cronTooltipExampleWeekly')}</p>
                              <p>{t('admin.scheduledTests.cronTooltipRange')}</p>
                            </div>
                          </HelpTooltip>
                        </label>
                        <Input placeholder={'*/30 * * * *'}
                          hint={t('admin.scheduledTests.cronHelp')}
                          value={newPlan.cron_expression}
                          onChange={(v: any) => { newPlan.cron_expression = v }} />
                      </div>
                      <div>
                        <label className="mb-1 flex items-center gap-1 text-xs font-medium surface-muted">
                          {t('admin.scheduledTests.maxResults')}
                          {" "}
                          <HelpTooltip triggerContent={<Fragment><span className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full border border-gray-400/70 text-[10px] font-semibold text-gray-400 transition-colors hover:border-primary-500 hover:text-primary-600 dark:border-gray-500 dark:text-gray-500 dark:hover:border-primary-400 dark:hover:text-primary-400">{" ? "}</span></Fragment>}>
                            <div className="space-y-1.5">
                              <p className="font-medium">{t('admin.scheduledTests.maxResultsTooltipTitle')}</p>
                              <p>{t('admin.scheduledTests.maxResultsTooltipMeaning')}</p>
                              <p>{t('admin.scheduledTests.maxResultsTooltipBody')}</p>
                              <p>{t('admin.scheduledTests.maxResultsTooltipExample')}</p>
                              <p>{t('admin.scheduledTests.maxResultsTooltipRange')}</p>
                            </div>
                          </HelpTooltip>
                        </label>
                        <Input type="number" placeholder="100" value={newPlan.max_results} onChange={(v: any) => { newPlan.max_results = v }} />
                      </div>
                      <div className="flex items-end">
                        <label className="flex items-center gap-2 text-sm surface-muted">
                          <Toggle modelValue={newPlan.enabled} onChange={(v: any) => { newPlan.enabled = v }} />
                          {" "}
                          {t('admin.scheduledTests.enabled')}
                        </label>
                      </div>
                      <div className="flex items-end">
                        <div>
                          <label className="flex items-center gap-2 text-sm surface-muted">
                            <Toggle modelValue={newPlan.auto_recover} onChange={(v: any) => { newPlan.auto_recover = v }} />
                            {" "}
                            {t('admin.scheduledTests.autoRecover')}
                          </label>
                          <p className="mt-0.5 text-xs surface-muted">{t('admin.scheduledTests.autoRecoverHelp')}</p>
                        </div>
                      </div>
                    </div>
                    <div className="mt-3 flex justify-end gap-2">
                      <button className="rounded-lg px-3 py-1.5 text-sm font-medium transition-colors hover:surface-hover dark:hover:bg-dark-500 surface-control surface-muted"
                        onClick={($event: any) => { showAddForm.value = false; resetNewPlan() }}>{t('common.cancel')}</button>
                      <button className="flex items-center gap-1.5 rounded-lg bg-primary-500 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-primary-600 disabled:cursor-not-allowed disabled:opacity-50"
                        onClick={handleCreate}
                        disabled={!newPlan.model_id || !newPlan.cron_expression || creating.value}>
                        {creating.value ? <Icon className="animate-spin" name="refresh" size="sm" strokeWidth={2} /> : null}
                        {t('common.save')}
                      </button>
                    </div>
                  </div> : null}
                {loading.value ? <div className="flex items-center justify-center py-8">
                    <Icon className="animate-spin text-gray-400" name="refresh" size="md" strokeWidth={2} />
                    <span className="ml-2 text-sm surface-muted">{t('common.loading')}...</span>
                  </div> : plans.value.length === 0 ? <div className="rounded-lg border border-dashed border-[var(--surface-edge)] py-10 text-center">
                    <Icon className="mx-auto mb-2 text-gray-400" name="calendar" size="lg" strokeWidth={1.5} />
                    <p className="text-sm surface-muted">{t('admin.scheduledTests.noPlans')}</p>
                  </div> : <div className="space-y-3">
                    {vFor(plans.value, (plan) => (<div className="rounded-lg border border-[var(--surface-edge)] surface-inset transition-all" key={plan.id}>
                        <div className="flex cursor-pointer items-center justify-between px-4 py-3" onClick={($event: any) => toggleExpand(plan.id)}>
                          <div className="flex flex-1 items-center gap-4">
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-gray-900 dark:text-gray-100">{plan.model_id}</div>
                              <div className="mt-0.5 font-mono text-xs surface-muted">{plan.cron_expression}</div>
                            </div>
                            <div className="flex items-center gap-1.5" onClick={($event: any) => { $event.stopPropagation() }}>
                              <Toggle modelValue={plan.enabled} onUpdateModelValue={(val: boolean) => handleToggleEnabled(plan, val)} />
                              <span className="text-xs surface-muted">{plan.enabled ? t('admin.scheduledTests.enabled') : ''}</span>
                            </div>
                            {plan.auto_recover ? <span className="inline-flex items-center rounded-md bg-emerald-100/[0.15] px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400">{t('admin.scheduledTests.autoRecover')}</span> : null}
                          </div>
                          <div className="flex items-center gap-3">
                            {plan.last_run_at ? <div className="hidden text-right text-xs sm:block surface-muted">
                                <div>{t('admin.scheduledTests.lastRun')}</div>
                                <div>{formatDateTime(plan.last_run_at)}</div>
                              </div> : null}
                            {plan.next_run_at ? <div className="hidden text-right text-xs sm:block surface-muted">
                                <div>{t('admin.scheduledTests.nextRun')}</div>
                                <div>{formatDateTime(plan.next_run_at)}</div>
                              </div> : null}
                            <div className="flex items-center gap-1" onClick={($event: any) => { $event.stopPropagation() }}>
                              <button className="rounded-lg p-1.5 transition-colors hover:bg-blue-50/25 hover:text-blue-500 dark:hover:bg-blue-900/20 surface-control surface-muted"
                                onClick={($event: any) => startEdit(plan)}
                                title={t('admin.scheduledTests.editPlan')}><Icon name="edit" size="sm" strokeWidth={2} /></button>
                              <button className="rounded-lg p-1.5 transition-colors hover:bg-red-50/25 hover:text-red-500 dark:hover:bg-red-900/20 surface-control surface-muted"
                                onClick={($event: any) => confirmDeletePlan(plan)}
                                title={t('admin.scheduledTests.deletePlan')}><Icon name="trash" size="sm" strokeWidth={2} /></button>
                            </div>
                            <Icon className={cls([
                        'text-gray-400 transition-transform duration-200',
                        expandedPlanId.value === plan.id ? 'rotate-180' : ''
                      ])}
                              name="chevronDown"
                              size="sm" />
                          </div>
                        </div>
                        {editingPlanId.value === plan.id ? <div className="border-t border-blue-100 bg-blue-50/50 px-4 py-3 dark:border-blue-900 dark:bg-blue-900/10"
                            onClick={($event: any) => { $event.stopPropagation() }}>
                            <div className="mb-2 text-xs font-medium surface-muted">{t('admin.scheduledTests.editPlan')}</div>
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <div>
                                <label className="mb-1 block text-xs font-medium surface-muted">{t('admin.scheduledTests.model')}</label>
                                <Select options={props.modelOptions}
                                  placeholder={t('admin.scheduledTests.model')}
                                  searchable={props.modelOptions.length > 5}
                                  value={editForm.model_id}
                                  onChange={(v: any) => { editForm.model_id = v }} />
                              </div>
                              <div>
                                <label className="mb-1 flex items-center gap-1 text-xs font-medium surface-muted">
                                  {t('admin.scheduledTests.cronExpression')}
                                  {" "}
                                  <HelpTooltip triggerContent={<Fragment><span className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full border border-gray-400/70 text-[10px] font-semibold text-gray-400 transition-colors hover:border-primary-500 hover:text-primary-600 dark:border-gray-500 dark:text-gray-500 dark:hover:border-primary-400 dark:hover:text-primary-400">{" ? "}</span></Fragment>}>
                                    <div className="space-y-1.5">
                                      <p className="font-medium">{t('admin.scheduledTests.cronTooltipTitle')}</p>
                                      <p>{t('admin.scheduledTests.cronTooltipMeaning')}</p>
                                      <p>{t('admin.scheduledTests.cronTooltipExampleEvery30Min')}</p>
                                      <p>{t('admin.scheduledTests.cronTooltipExampleHourly')}</p>
                                      <p>{t('admin.scheduledTests.cronTooltipExampleDaily')}</p>
                                      <p>{t('admin.scheduledTests.cronTooltipExampleWeekly')}</p>
                                      <p>{t('admin.scheduledTests.cronTooltipRange')}</p>
                                    </div>
                                  </HelpTooltip>
                                </label>
                                <Input placeholder={'*/30 * * * *'}
                                  hint={t('admin.scheduledTests.cronHelp')}
                                  value={editForm.cron_expression}
                                  onChange={(v: any) => { editForm.cron_expression = v }} />
                              </div>
                              <div>
                                <label className="mb-1 flex items-center gap-1 text-xs font-medium surface-muted">
                                  {t('admin.scheduledTests.maxResults')}
                                  {" "}
                                  <HelpTooltip triggerContent={<Fragment><span className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full border border-gray-400/70 text-[10px] font-semibold text-gray-400 transition-colors hover:border-primary-500 hover:text-primary-600 dark:border-gray-500 dark:text-gray-500 dark:hover:border-primary-400 dark:hover:text-primary-400">{" ? "}</span></Fragment>}>
                                    <div className="space-y-1.5">
                                      <p className="font-medium">{t('admin.scheduledTests.maxResultsTooltipTitle')}</p>
                                      <p>{t('admin.scheduledTests.maxResultsTooltipMeaning')}</p>
                                      <p>{t('admin.scheduledTests.maxResultsTooltipBody')}</p>
                                      <p>{t('admin.scheduledTests.maxResultsTooltipExample')}</p>
                                      <p>{t('admin.scheduledTests.maxResultsTooltipRange')}</p>
                                    </div>
                                  </HelpTooltip>
                                </label>
                                <Input type="number" placeholder="100" value={editForm.max_results} onChange={(v: any) => { editForm.max_results = v }} />
                              </div>
                              <div className="flex items-end">
                                <label className="flex items-center gap-2 text-sm surface-muted">
                                  <Toggle modelValue={editForm.enabled} onChange={(v: any) => { editForm.enabled = v }} />
                                  {" "}
                                  {t('admin.scheduledTests.enabled')}
                                </label>
                              </div>
                              <div className="flex items-end">
                                <div>
                                  <label className="flex items-center gap-2 text-sm surface-muted">
                                    <Toggle modelValue={editForm.auto_recover} onChange={(v: any) => { editForm.auto_recover = v }} />
                                    {" "}
                                    {t('admin.scheduledTests.autoRecover')}
                                  </label>
                                  <p className="mt-0.5 text-xs surface-muted">{t('admin.scheduledTests.autoRecoverHelp')}</p>
                                </div>
                              </div>
                            </div>
                            <div className="mt-3 flex justify-end gap-2">
                              <button className="rounded-lg px-3 py-1.5 text-sm font-medium transition-colors hover:surface-hover dark:hover:bg-dark-500 surface-control surface-muted"
                                onClick={cancelEdit}>{t('common.cancel')}</button>
                              <button className="flex items-center gap-1.5 rounded-lg bg-primary-500 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-primary-600 disabled:cursor-not-allowed disabled:opacity-50"
                                onClick={handleEdit}
                                disabled={!editForm.model_id || !editForm.cron_expression || updating.value}>
                                {updating.value ? <Icon className="animate-spin" name="refresh" size="sm" strokeWidth={2} /> : null}
                                {t('common.save')}
                              </button>
                            </div>
                          </div> : null}
                        {expandedPlanId.value === plan.id ? <div className="border-t border-[var(--surface-edge)] px-4 py-3">
                            <div className="mb-2 text-xs font-medium surface-muted">{t('admin.scheduledTests.results')}</div>
                            {loadingResults.value ? <div className="flex items-center justify-center py-4">
                                <Icon className="animate-spin text-gray-400" name="refresh" size="sm" strokeWidth={2} />
                                <span className="ml-2 text-xs surface-muted">{t('common.loading')}...</span>
                              </div> : results.value.length === 0 ? <div className="py-4 text-center text-xs surface-muted">{t('admin.scheduledTests.noResults')}</div> : <div className="max-h-64 space-y-2 overflow-y-auto">
                                {vFor(results.value, (result) => (<div className="rounded-lg border border-[var(--surface-edge)] surface-inset p-3" key={result.id}>
                                    <div className="flex items-center justify-between">
                                      <div className="flex items-center gap-2">
                                        <span className={cls([
                              'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium',
                              result.status === 'success'
                                ? 'bg-green-100/[0.15] text-green-700 dark:bg-green-500/20 dark:text-green-400'
                                : result.status === 'running'
                                  ? 'bg-blue-100/[0.15] text-blue-700 dark:bg-blue-500/20 dark:text-blue-400'
                                  : 'bg-red-100/[0.15] text-red-700 dark:bg-red-500/20 dark:text-red-400'
                            ])}>
                                          {result.status === 'success'
                                ? t('admin.scheduledTests.success')
                                : result.status === 'running'
                                  ? t('admin.scheduledTests.running')
                                  : t('admin.scheduledTests.failed')}
                                        </span>
                                        {result.latency_ms > 0 ? <span className="text-xs surface-muted">{result.latency_ms}{"ms "}</span> : null}
                                      </div>
                                      <span className="text-xs surface-muted">{formatDateTime(result.started_at)}</span>
                                    </div>
                                    {result.error_message ? <div className="mt-2">
                                        <div className="cursor-pointer text-xs font-medium text-red-600 dark:text-red-400"
                                          onClick={($event: any) => toggleResultDetail(result.id)}>
                                          {t('admin.scheduledTests.errorMessage')}
                                          {" "}
                                          <Icon className={cls([
                              'inline transition-transform duration-200',
                              expandedResultIds.has(result.id) ? 'rotate-180' : ''
                            ])}
                                            name="chevronDown"
                                            size="sm" />
                                        </div>
                                        {expandedResultIds.has(result.id) ? <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap rounded bg-red-50/[0.15] p-2 text-xs text-red-700 dark:bg-red-900/20 dark:text-red-300">{result.error_message}</pre> : null}
                                      </div> : result.response_text ? <div className="mt-2">
                                        <div className="cursor-pointer text-xs font-medium surface-muted" onClick={($event: any) => toggleResultDetail(result.id)}>
                                          {t('admin.scheduledTests.responseText')}
                                          {" "}
                                          <Icon className={cls([
                              'inline transition-transform duration-200',
                              expandedResultIds.has(result.id) ? 'rotate-180' : ''
                            ])}
                                            name="chevronDown"
                                            size="sm" />
                                        </div>
                                        {expandedResultIds.has(result.id) ? <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap rounded surface-inset p-2 text-xs surface-muted">{result.response_text}</pre> : null}
                                      </div> : null}
                                  </div>))}
                              </div>}
                          </div> : null}
                      </div>))}
                  </div>}
              </div>
              <ConfirmDialog open={showDeleteConfirm.value}
                title={t('admin.scheduledTests.deletePlan')}
                message={t('admin.scheduledTests.confirmDelete')}
                confirmText={t('common.delete')}
                cancelText={t('common.cancel')}
                danger={true}
                onConfirm={handleDelete}
                onClose={($event: any) => showDeleteConfirm.value = false} />
            </BaseDialog>
    </>
  )
}
