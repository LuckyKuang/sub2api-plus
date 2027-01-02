import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import adminPaymentAPI, { type AdminPaymentConfig } from '@/api/admin/payment'
import { extractApiErrorMessage } from '@/utils/apiError'
import type { SubscriptionPlan } from '@/types/payment'
import type { AdminGroup } from '@/types'
import { useAppStore } from '@/stores/app'
import { Dialog } from '@/components/common/overlay'
import { Select } from '@/components/common/Select'
import { Icon } from '@/components/common/Icon'
import { GroupBadge } from '@/components/common/GroupBadge'
import { Toggle } from '@/components/common/Toggle'
import { platformTextClass } from '@/utils/platformColors'
import { formatPaymentAmount } from '@/features/payment/paymentUtils'

const roundCnyAmount = (value: number) => Math.round(value * 100) / 100
const ceilCnyAmount = (value: number) => Math.ceil(value * 100) / 100

export function subscriptionCnyPreview(price: number, config?: Partial<AdminPaymentConfig> | null) {
  const rate = Number(config?.subscription_usd_to_cny_rate)
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(rate) || rate <= 0) return null
  const amount = roundCnyAmount(price * rate)
  const feeRate = Number(config?.recharge_fee_rate) || 0
  const fee = feeRate > 0 ? ceilCnyAmount((amount * feeRate) / 100) : 0
  return { amount: amount.toFixed(2), feeRate, total: roundCnyAmount(amount + fee).toFixed(2) }
}

type NumberInput = number | ''
interface PlanForm {
  name: string; group_id: number | null; description: string; price: NumberInput; original_price: NumberInput; currency: string
  validity_days: NumberInput; validity_unit: string; sort_order: NumberInput; for_sale: boolean; recommended: boolean
}
const emptyForm = (): PlanForm => ({ name: '', group_id: null, description: '', price: 0, original_price: 0, currency: '', validity_days: 30, validity_unit: 'days', sort_order: 0, for_sale: true, recommended: false })
const numberValue = (value: string): NumberInput => value === '' ? '' : Number(value)

export function PlanEditDialog({ show, plan, groups, paymentConfig, onClose, onSaved }: {
  show: boolean; plan: SubscriptionPlan | null; groups: AdminGroup[]; paymentConfig?: AdminPaymentConfig | null
  onClose: () => void; onSaved: () => void
}) {
  const { t } = useTranslation()
  const showError = useAppStore(state => state.showError)
  const showSuccess = useAppStore(state => state.showSuccess)
  const [saving, setSaving] = useState(false)
  const [planForm, setPlanForm] = useState<PlanForm>(emptyForm)
  const [planFeaturesText, setPlanFeaturesText] = useState('')
  const patch = (value: Partial<PlanForm>) => setPlanForm(current => ({ ...current, ...value }))

  // Reset form when dialog opens
  useEffect(() => {
    if (!show) return
    if (plan) {
      setPlanForm({ name: plan.name, group_id: plan.group_id, description: plan.description, price: plan.price, original_price: plan.original_price || 0, currency: plan.currency || '', validity_days: plan.validity_days, validity_unit: plan.validity_unit || 'days', sort_order: plan.sort_order || 0, for_sale: plan.for_sale, recommended: !!plan.recommended })
      setPlanFeaturesText((plan.features || []).join('\n'))
    } else {
      setPlanForm(emptyForm())
      setPlanFeaturesText('')
    }
    // legacy resets on the `show` transition only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show])

  const validityUnitOptions = useMemo(() => [
    { value: 'days', label: t('payment.admin.days') },
    { value: 'weeks', label: t('payment.admin.weeks') },
    { value: 'months', label: t('payment.admin.months') },
  ], [t])
  const groupOptions = useMemo(() => groups.filter(group => group.subscription_type === 'subscription')
    .map(group => ({ value: group.id, label: `${group.name} — ${group.platform} (${group.rate_multiplier}x)`, platform: group.platform })), [groups])
  const selectedGroupInfo = planForm.group_id ? groups.find(group => group.id === planForm.group_id) || null : null

  const preview = subscriptionCnyPreview(Number(planForm.price), paymentConfig)

  /** Build request payload with snake_case keys matching backend JSON tags */
  const buildPlanPayload = () => ({
    name: planForm.name,
    group_id: planForm.group_id,
    description: planForm.description,
    price: planForm.price,
    original_price: planForm.original_price || 0,
    currency: planForm.currency.trim().toUpperCase(),
    validity_days: planForm.validity_days,
    validity_unit: planForm.validity_unit,
    sort_order: planForm.sort_order,
    for_sale: planForm.for_sale,
    recommended: planForm.recommended,
    features: planFeaturesText.split('\n').map(line => line.trim()).filter(Boolean).join('\n'),
  })

  const handleSavePlan = async (event: FormEvent) => {
    event.preventDefault()
    if (!planForm.group_id) { showError(t('payment.admin.groupRequired')); return }
    if (!planForm.price || Number(planForm.price) <= 0) { showError(t('payment.admin.priceRequired')); return }
    if (!planForm.validity_days || Number(planForm.validity_days) < 1) { showError(t('payment.admin.validityRequired')); return }
    setSaving(true)
    try {
      const data = buildPlanPayload()
      if (plan) await adminPaymentAPI.updatePlan(plan.id, data)
      else await adminPaymentAPI.createPlan(data)
      showSuccess(t('common.saved'))
      onClose()
      onSaved()
    } catch (err: unknown) { showError(extractApiErrorMessage(err, t('common.error'))) }
    finally { setSaving(false) }
  }

  const limit = (value: number | null | undefined) => value != null ? '$' + value : t('payment.admin.unlimited')
  return <Dialog open={show} title={plan ? t('payment.admin.editPlan') : t('payment.admin.createPlan')} width="wide" onClose={onClose}
    footer={<div className="flex justify-end gap-3">
      <button type="button" onClick={onClose} className="btn btn-secondary">{t('common.cancel')}</button>
      <button type="submit" form="plan-form" disabled={saving} className="btn btn-primary">{saving ? t('common.saving') : t('common.save')}</button>
    </div>}>
    <form id="plan-form" onSubmit={event => void handleSavePlan(event)} className="space-y-4">
      <div className="modal-section">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="input-label" htmlFor="plan-name">{t('payment.admin.planName')} <span className="text-red-500">*</span></label>
          <input id="plan-name" value={planForm.name} onChange={event => patch({ name: event.target.value })} type="text" className="input" required />
        </div>
        <div>
          <label className="input-label">{t('payment.admin.group')} <span className="text-red-500">*</span></label>
          <Select ariaLabel={t('payment.admin.group')} value={planForm.group_id} options={groupOptions} placeholder={t('payment.admin.selectGroup')} className="w-full"
            onChange={value => patch({ group_id: typeof value === 'number' ? value : value === null ? null : Number(value) })}
            renderSelected={option => option?.platform
              ? <span className={platformTextClass(String(option.platform))}>{option.label}</span>
              : <span>{option?.label || t('payment.admin.selectGroup')}</span>}
            renderOption={(option, selected) => <>
              <span className={`flex-1 truncate text-left ${option.platform ? platformTextClass(String(option.platform)) : ''}`}>{option.label}</span>
              {selected && <Icon name="check" size="sm" className="text-primary-500" strokeWidth={2} />}
            </>} />
        </div>
      </div>

      {selectedGroupInfo && <div className="surface-subcard p-3">
        <div className="mb-2 flex items-center gap-2">
          <GroupBadge name={selectedGroupInfo.name} platform={selectedGroupInfo.platform} rateMultiplier={selectedGroupInfo.rate_multiplier} />
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div><span className="surface-muted">{t('payment.admin.dailyLimit')}:</span> <span className="ml-1 font-medium surface-muted">{limit(selectedGroupInfo.daily_limit_usd)}</span></div>
          <div><span className="surface-muted">{t('payment.admin.weeklyLimit')}:</span> <span className="ml-1 font-medium surface-muted">{limit(selectedGroupInfo.weekly_limit_usd)}</span></div>
          <div><span className="surface-muted">{t('payment.admin.monthlyLimit')}:</span> <span className="ml-1 font-medium surface-muted">{limit(selectedGroupInfo.monthly_limit_usd)}</span></div>
          <div><span className="surface-muted">{t('payment.admin.fiveHourLimit')}:</span> <span className="ml-1 font-medium surface-muted">{limit(selectedGroupInfo.five_hour_limit_usd)}</span></div>
        </div>
      </div>}

      <div><label className="input-label" htmlFor="plan-description">{t('payment.admin.planDescription')} <span className="text-red-500">*</span></label>
        <textarea id="plan-description" value={planForm.description} onChange={event => patch({ description: event.target.value })} rows={2} className="input" required /></div>
      </div>
      <div className="modal-section">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="input-label" htmlFor="plan-price">{t('payment.admin.price')} <span className="text-red-500">*</span></label>
          <input id="plan-price" value={planForm.price} onChange={event => patch({ price: numberValue(event.target.value) })} type="number" step="0.01" min="0.01" className="input" required />
          {preview && <p className="mt-1 text-xs font-medium text-primary-600 dark:text-primary-400">
            {t('payment.admin.subscriptionCnyPayPreview', { amount: formatPaymentAmount(Number(preview.amount), 'CNY') })}
            {preview.feeRate > 0 && <span>
              {' '}{t('payment.admin.subscriptionCnyPayPreviewWithFee', { feeRate: preview.feeRate, total: formatPaymentAmount(Number(preview.total), 'CNY') })}
            </span>}
          </p>}
        </div>
        <div><label className="input-label" htmlFor="plan-original_price">{t('payment.admin.originalPrice')}</label>
          <input id="plan-original_price" value={planForm.original_price} onChange={event => patch({ original_price: numberValue(event.target.value) })} type="number" step="0.01" min="0" className="input" /></div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div><label className="input-label" htmlFor="plan-validity_days">{t('payment.admin.validity')} <span className="text-red-500">*</span></label>
          <input id="plan-validity_days" value={planForm.validity_days} onChange={event => patch({ validity_days: numberValue(event.target.value) })} type="number" min="1" className="input" required /></div>
        <div><label className="input-label">{t('payment.admin.validityUnit')} <span className="text-red-500">*</span></label>
          <Select ariaLabel={t('payment.admin.validityUnit')} value={planForm.validity_unit} options={validityUnitOptions} onChange={value => patch({ validity_unit: String(value ?? '') })} /></div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div><label className="input-label" htmlFor="plan-sort_order">{t('payment.admin.sortOrder')}</label>
          <input id="plan-sort_order" value={planForm.sort_order} onChange={event => patch({ sort_order: numberValue(event.target.value) })} type="number" min="0" className="input" /></div>
        <div>
          <label className="input-label" htmlFor="plan-currency">{t('payment.admin.currency')}</label>
          <input id="plan-currency" value={planForm.currency} onChange={event => patch({ currency: event.target.value })} type="text" maxLength={3} className="input uppercase" placeholder={t('payment.admin.currencyPlaceholder')} />
          <p className="mt-1 text-xs surface-muted">{t('payment.admin.currencyHint')}</p>
        </div>
      </div>
      </div>
      <div className="modal-section">
      <div>
        <label className="input-label" htmlFor="plan-features">{t('payment.admin.features')}</label>
        <textarea id="plan-features" value={planFeaturesText} onChange={event => setPlanFeaturesText(event.target.value)} rows={3} className="input" placeholder={t('payment.admin.featuresPlaceholder')} />
        <p className="mt-1 text-xs surface-muted">{t('payment.admin.featuresHint')}</p>
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex items-center gap-3">
          <label className="text-sm surface-muted">{t('payment.admin.forSale')}</label>
          <Toggle aria-label={t('payment.admin.forSale')} modelValue={planForm.for_sale} onChange={value => patch({ for_sale: value })} />
        </div>
        <div className="flex items-center gap-3">
          <label className="text-sm surface-muted">{t('payment.admin.recommended')}</label>
          <Toggle aria-label={t('payment.admin.recommended')} modelValue={planForm.recommended} onChange={value => patch({ recommended: value })} />
        </div>
      </div>
      <p className="text-xs surface-muted">{t('payment.admin.recommendedHint')}</p>
      </div>
    </form>
  </Dialog>
}
