import { useTranslation } from 'react-i18next'
import { Select } from '@/components/common/Select'
import { listPlatforms } from '@/constants/platformCatalog'
import type { BillingRatePolicy } from '@/types/billingRate'
import { cloneBillingRatePolicy } from '@/utils/billingRate'

type Row = BillingRatePolicy['model_multipliers'][number]

/** Port of components/admin/group/GroupModelRateFields.vue. */
export function GroupModelRateFields({ value, onChange, models, platform, selectablePlatform = false, idPrefix, onPlatformChange, onRateOnly }: {
  value: BillingRatePolicy
  onChange: (value: BillingRatePolicy) => void
  models: string[]
  platform: string
  selectablePlatform?: boolean
  idPrefix: string
  onPlatformChange?: (platform: string) => void
  onRateOnly?: () => void
}) {
  const { t } = useTranslation()
  const platformOptions = listPlatforms().map(item => ({ value: item.id, label: item.display_name }))
  const concretePlatform = platformOptions.some(item => item.value === platform) ? platform : ''
  const matches = (row: Row, model: string) => row.platform === concretePlatform && row.model.toLowerCase() === model.toLowerCase() && !row.billing_unit
  const modelRate = (model: string) => value.model_multipliers.find(row => matches(row, model))?.multiplier ?? ''
  const hasRates = value.model_multipliers.some(row => row.platform === concretePlatform && models.some(model => row.model.toLowerCase() === model.toLowerCase()))
  function setRate(model: string, raw: string) {
    const trimmed = raw.trim()
    const policy = cloneBillingRatePolicy(value)
    policy.model_multipliers = policy.model_multipliers.filter(row => !matches(row, model))
    if (trimmed !== '') policy.model_multipliers.push({ platform: concretePlatform, model, multiplier: Number(trimmed) })
    onChange(policy)
  }
  return <section className="space-y-3 rounded-lg surface-inset p-3" data-testid="group-model-selling-rates">
    <h4 className="text-xs font-semibold">{t('billingRates.editor.cardTitle')}</h4>
    <p className="text-xs surface-muted">{t('billingRates.editor.cardHint')}</p>
    {(platform === 'composite' || selectablePlatform) && <div className="space-y-1">
      <label htmlFor={`${idPrefix}-supplier`} className="input-label">{t('billingRates.editor.platform')}</label>
      <Select id={`${idPrefix}-supplier`} value={concretePlatform} options={platformOptions} placeholder={t('billingRates.editor.choosePlatform')} searchable onChange={next => onPlatformChange?.(String(next ?? ''))} />
    </div>}
    {!concretePlatform ? <p className="text-xs surface-muted">{t('billingRates.editor.choosePlatform')}</p>
      : !models.length ? <p className="text-xs surface-muted">{t('billingRates.editor.addModelsFirst')}</p> : null}
    {(concretePlatform ? models : []).map((model, index) => <div key={model} className="flex min-w-0 flex-wrap items-center gap-2">
      <label htmlFor={`${idPrefix}-${index}`} className="min-w-0 flex-1 break-words text-xs font-mono">{model}</label>
      <input id={`${idPrefix}-${index}`} value={modelRate(model)} type="number" min="0" max="999999.9999" step="0.0001" placeholder="1" className="input w-28"
        aria-label={`${model} ${t('billingRates.editor.multiplier')}`} onChange={event => setRate(model, event.target.value)} />
      <span className="text-xs surface-muted">{t('billingRates.editor.modelDefault')}</span>
    </div>)}
    {hasRates && <button type="button" className="btn btn-secondary btn-sm" onClick={() => onRateOnly?.()}>{t('billingRates.editor.keepRateOnly')}</button>}
  </section>
}
