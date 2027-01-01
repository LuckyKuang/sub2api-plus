import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import adminPaymentAPI, { type AdminPaymentConfig } from '@/api/admin/payment'
import groupsAPI from '@/api/admin/groups'
import { extractI18nErrorMessage } from '@/utils/apiError'
import type { SubscriptionPlan } from '@/types/payment'
import type { AdminGroup } from '@/types'
import { useAppStore } from '@/stores/app'
import { DataTable, type DataColumn } from '@/components/common/DataTable'
import { ConfirmDialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import { GroupBadge } from '@/components/common/GroupBadge'
import { Toggle } from '@/components/common/Toggle'
import { currencySymbol } from '@/features/payment/paymentUtils'
import { planValidityLabel } from '@/components/payment/validity'
import { platformTextClass } from '@/utils/platformColors'
import { PlanEditDialog } from './PlanEditDialog'
import { PageHead } from '@/components/layout/PageHead'

export { subscriptionCnyPreview } from './PlanEditDialog'

const planCurrencySymbol = (currency?: string) => currencySymbol(currency || 'USD')

export default function PaymentPlansPage() {
  const { t } = useTranslation()
  const showError = useAppStore(state => state.showError)
  const showSuccess = useAppStore(state => state.showSuccess)
  const [groups, setGroups] = useState<AdminGroup[]>([])
  const [paymentConfig, setPaymentConfig] = useState<AdminPaymentConfig | null>(null)
  const [plansLoading, setPlansLoading] = useState(false)
  const [plans, setPlans] = useState<SubscriptionPlan[]>([])
  const [showPlanDialog, setShowPlanDialog] = useState(false)
  const [showDeletePlanDialog, setShowDeletePlanDialog] = useState(false)
  const [editingPlan, setEditingPlan] = useState<SubscriptionPlan | null>(null)
  const [deletingPlanId, setDeletingPlanId] = useState<number | null>(null)

  const getGroup = (id: number) => groups.find(group => group.id === id)
  const isGroupMissing = (id: number) => id > 0 && !groups.find(group => group.id === id)
  const getPlanNameClass = (groupId: number) => { const group = getGroup(groupId); return group ? platformTextClass(group.platform) : 'text-gray-900 dark:text-white' }

  const loadPlans = useCallback(async () => {
    setPlansLoading(true)
    try {
      const res = await adminPaymentAPI.getPlans()
      // Backend returns features as newline-separated string; parse to array
      setPlans((res.data || []).map((p: Omit<SubscriptionPlan, 'features'> & { features: string | string[] }) => ({
        ...p,
        features: typeof p.features === 'string' ? p.features.split('\n').map((f: string) => f.trim()).filter(Boolean) : (p.features || []),
      })))
    } catch (err: unknown) { showError(extractI18nErrorMessage(err, t, 'payment.errors', t('common.error'))) }
    finally { setPlansLoading(false) }
  }, [showError, t])

  useEffect(() => {
    void (async () => { try { setGroups(await groupsAPI.getAll()) } catch { /* ignore */ } })()
    void (async () => { try { setPaymentConfig((await adminPaymentAPI.getConfig()).data) } catch { /* preview only */ } })()
    void loadPlans()
    // legacy loads once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const openPlanEdit = (plan: SubscriptionPlan | null) => { setEditingPlan(plan); setShowPlanDialog(true) }

  /** Quick toggle for_sale from the list */
  const toggleForSale = async (plan: SubscriptionPlan) => {
    try {
      await adminPaymentAPI.updatePlan(plan.id, { for_sale: !plan.for_sale })
      setPlans(current => current.map(row => row.id === plan.id ? { ...row, for_sale: !plan.for_sale } : row))
    } catch (err: unknown) { showError(extractI18nErrorMessage(err, t, 'payment.errors', t('common.error'))) }
  }

  /** Quick toggle recommended from the list */
  const toggleRecommended = async (plan: SubscriptionPlan) => {
    try {
      await adminPaymentAPI.updatePlan(plan.id, { recommended: !plan.recommended })
      setPlans(current => current.map(row => row.id === plan.id ? { ...row, recommended: !plan.recommended } : row))
    } catch (err: unknown) { showError(extractI18nErrorMessage(err, t, 'payment.errors', t('common.error'))) }
  }

  const confirmDeletePlan = (plan: SubscriptionPlan) => { setDeletingPlanId(plan.id); setShowDeletePlanDialog(true) }
  const handleDeletePlan = async () => {
    if (!deletingPlanId) return
    try { await adminPaymentAPI.deletePlan(deletingPlanId); showSuccess(t('common.deleted')); setShowDeletePlanDialog(false); void loadPlans() }
    catch (err: unknown) { showError(extractI18nErrorMessage(err, t, 'payment.errors', t('common.error'))) }
  }

  const planColumns = useMemo<DataColumn<SubscriptionPlan>[]>(() => [
    { key: 'id', label: 'ID' },
    { key: 'name', label: t('payment.admin.planName'), render: row => <span className={`text-sm font-medium ${getPlanNameClass(row.group_id)}`}>{row.name}</span> },
    { key: 'group_id', label: t('payment.admin.group'), render: row => isGroupMissing(row.group_id)
      ? <span className="text-sm"><span className="surface-muted">#{row.group_id}</span><span className="ml-1 badge badge-danger">{t('payment.admin.groupMissing')}</span></span>
      : getGroup(row.group_id) ? <GroupBadge name={getGroup(row.group_id)!.name} platform={getGroup(row.group_id)!.platform} rateMultiplier={getGroup(row.group_id)!.rate_multiplier} />
      : <span className="text-sm surface-muted">-</span> },
    { key: 'price', label: t('payment.admin.price'), render: row => <div className="text-sm">
      <span className="font-medium text-gray-900 dark:text-white">{planCurrencySymbol(row.currency)}{(row.price ?? 0).toFixed(2)}</span>
      {row.currency && <span className="ml-1 text-xs surface-muted">{row.currency}</span>}
      {row.original_price ? <span className="ml-1 text-xs line-through surface-muted">{planCurrencySymbol(row.currency)}{row.original_price.toFixed(2)}</span> : null}
    </div> },
    { key: 'validity_days', label: t('payment.admin.validity'), render: row => <span className="text-sm">{planValidityLabel(row, t)}</span> },
    { key: 'for_sale', label: t('payment.admin.forSale'), render: row => <Toggle aria-label={t('payment.admin.forSale') + ' ' + row.name} modelValue={!!row.for_sale} onChange={() => void toggleForSale(row)} /> },
    { key: 'recommended', label: t('payment.admin.recommended'), render: row => <Toggle aria-label={t('payment.admin.recommended') + ' ' + row.name} modelValue={!!row.recommended} onChange={() => void toggleRecommended(row)} /> },
    { key: 'sort_order', label: t('payment.admin.sortOrder') },
    { key: 'actions', label: t('common.actions'), render: row => <div className="table-actions">
      <button onClick={() => openPlanEdit(row)} className="table-action"><Icon name="edit" size="sm" /><span className="text-xs">{t('common.edit')}</span></button>
      <button onClick={() => confirmDeletePlan(row)} className="table-action table-action-danger"><Icon name="trash" size="sm" /><span className="text-xs">{t('common.delete')}</span></button>
    </div> },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [t, groups])

  return <>
    <div className="workspace-page">
      <PageHead title={t('nav.paymentPlans')} />
      <div className="card card-compact workspace-fixed flex flex-wrap items-center justify-end gap-2 px-4 py-3" data-test="plans-toolbar">
        <button onClick={() => void loadPlans()} disabled={plansLoading} className="btn btn-secondary" title={t('common.refresh')} aria-label={t('common.refresh')}>
          <Icon name="refresh" size="md" className={plansLoading ? 'animate-spin' : ''} />
        </button>
        <button onClick={() => openPlanEdit(null)} className="btn btn-primary">{t('payment.admin.createPlan')}</button>
      </div>
      <div className="card workspace-table-card workspace-shell" data-test="plans-panel">
        <DataTable dataTest="plans-data-scroll" className="workspace-table-viewport" columns={planColumns} data={plans} loading={plansLoading} rowKey="id" />
      </div>
    </div>
    <PlanEditDialog show={showPlanDialog} plan={editingPlan} groups={groups} paymentConfig={paymentConfig} onClose={() => setShowPlanDialog(false)} onSaved={() => void loadPlans()} />
    <ConfirmDialog open={showDeletePlanDialog} title={t('payment.admin.deletePlan')} message={t('payment.admin.deletePlanConfirm')} confirmText={t('common.delete')} cancelText={t('common.cancel')} danger
      onConfirm={() => void handleDeletePlan()} onClose={() => setShowDeletePlanDialog(false)} />
  </>
}
