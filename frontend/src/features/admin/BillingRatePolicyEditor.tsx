import { useTranslation } from 'react-i18next'
import type { BillingModelMultiplier, BillingRatePolicy, LongContextModelRule } from '@/types/billingRate'
import { listPlatforms } from '@/constants/platformCatalog'
import { billingRatePolicyError, billingRateUnits, cloneBillingRatePolicy } from '@/utils/billingRate'
import { Button, Checkbox, Input } from '@/components/common/primitives'
import { ChoiceField, NumberField, NumberMapField, SectionTitle } from './formControls'
import { useAssistance } from './hooks'

const errorMessages = {
  invalidMultiplier: 'Multipliers must be between 0 and 999999.9999 with at most four decimal places.',
  invalidPlatform: 'Choose a supported platform.',
  invalidModel: 'Model patterns must be non-empty, contain no whitespace, and use at most one trailing wildcard.',
  invalidUnit: 'Choose a supported billing unit.',
  duplicateRule: 'Each platform, model pattern and billing unit may appear only once.',
  tooManyRules: 'A billing policy may contain at most 256 model rules.',
}

export function BillingRatePolicyEditor({ value, onChange, platform, title = 'Structured billing rate policy' }: {
  value?: BillingRatePolicy
  onChange: (value: BillingRatePolicy) => void
  platform?: string
  title?: string
}) {
  const { t } = useTranslation()
  const { readOnly } = useAssistance()
  const policy = cloneBillingRatePolicy(value)
  const update = (patch: Partial<BillingRatePolicy>) => onChange({ ...(value ?? {}), ...policy, ...patch } as BillingRatePolicy)
  const model = (index: number, patch: Partial<BillingModelMultiplier>) => update({ model_multipliers: policy.model_multipliers.map((row, position) => position === index ? { ...row, ...patch } : row) })
  const longContext = (index: number, patch: Partial<LongContextModelRule>) => update({ long_context_models: (policy.long_context_models ?? []).map((row, position) => position === index ? { ...row, ...patch } : row) })
  const error = billingRatePolicyError(policy)
  const platforms = listPlatforms().map(item => ({ value: item.id, label: item.display_name || item.id }))
  return <fieldset className="space-y-4 rounded-lg border border-[var(--surface-edge)] p-4">
    <legend className="input-label">{title}</legend>
    <p className="text-xs surface-muted">{t('adminConsole.theseRulesUseTheSameVersionedPolicy', { defaultValue: 'These rules use the same versioned policy sent to the backend. Unknown policy fields are preserved.' })}</p>
    <NumberMapField label={t('adminConsole.platformMultipliers', { defaultValue: 'Platform multipliers' })} value={policy.platform_multipliers} onChange={platform_multipliers => update({ platform_multipliers })} />
    <NumberMapField label={t('adminConsole.longContextPlatformThresholds', { defaultValue: 'Long-context platform thresholds' })} value={policy.long_context_platforms} onChange={long_context_platforms => update({ long_context_platforms })} />
    <div className="space-y-3">
      <SectionTitle title={t('adminConsole.modelMultipliers', { defaultValue: 'Model multipliers' })} description={t('adminConsole.modelMatchingSupportsOneTrailingWildcardLeave', { defaultValue: 'Model matching supports one trailing wildcard. Leave billing unit blank for the default unit.' })} />
      {policy.model_multipliers.map((row, index) => <div key={index} className="grid gap-2 rounded-lg surface-inset p-3 md:grid-cols-2 xl:grid-cols-5">
        <ChoiceField label={`Platform ${index + 1}`} value={row.platform} onChange={next => model(index, { platform: next })} options={platforms} disabled={readOnly} />
        <Input label={`Model ${index + 1}`} value={row.model} onChange={next => model(index, { model: next })} disabled={readOnly} />
        <NumberField label={`Multiplier ${index + 1}`} value={row.multiplier} min={0} max={999999.9999} step="0.0001" onChange={next => model(index, { multiplier: next ?? 0 })} disabled={readOnly} />
        <ChoiceField label={`Billing unit ${index + 1}`} value={row.billing_unit ?? ''} onChange={next => model(index, { billing_unit: next })} options={billingRateUnits.map(unit => ({ value: unit, label: unit || 'default' }))} disabled={readOnly} />
        <Button variant="ghost" size="sm" disabled={readOnly} onClick={() => update({ model_multipliers: policy.model_multipliers.filter((_, position) => position !== index) })}>{t('billingRates.editor.remove', { defaultValue: 'Remove model rule' })}</Button>
      </div>)}
      <Button variant="secondary" size="sm" disabled={readOnly} onClick={() => update({ model_multipliers: [...policy.model_multipliers, { platform: platform && platform !== 'composite' ? platform : platforms[0]?.value ?? 'anthropic', model: '', multiplier: 1 }] })}>{t('adminConsole.addModelMultiplier', { defaultValue: 'Add model multiplier' })}</Button>
    </div>
    <details className="rounded-lg surface-inset p-3">
      <summary className="cursor-pointer text-sm font-medium">{t('adminConsole.longContextModelRules', { defaultValue: 'Long-context model rules' })}</summary>
      <div className="mt-3 space-y-3">
        {(policy.long_context_models ?? []).map((row, index) => <div key={index} className="grid gap-2 md:grid-cols-3 xl:grid-cols-6">
          <ChoiceField label={`Long-context platform ${index + 1}`} value={row.platform} onChange={next => longContext(index, { platform: next })} options={platforms} disabled={readOnly} />
          <Input label={`Long-context model ${index + 1}`} value={row.model} onChange={next => longContext(index, { model: next })} disabled={readOnly} />
          <NumberField label={`Threshold ${index + 1}`} value={row.threshold} min={0} onChange={next => longContext(index, { threshold: next ?? 0 })} disabled={readOnly} />
          <ChoiceField label={`Mode ${index + 1}`} value={row.mode ?? 'inherit'} onChange={next => longContext(index, { mode: next as LongContextModelRule['mode'] })} options={[{ value: 'inherit', label: t('adminConsole.inherit', { defaultValue: 'Inherit' }) }, { value: 'prices', label: t('adminConsole.prices', { defaultValue: 'Prices' }) }, { value: 'multipliers', label: t('adminConsole.multipliers', { defaultValue: 'Multipliers' }) }]} disabled={readOnly} />
          <Checkbox label={`Enabled long-context rule ${index + 1}`} checked={(policy.long_context_platforms?.[row.platform] ?? 0) > 0} disabled={readOnly} onChange={checked => update({ long_context_platforms: { ...(policy.long_context_platforms ?? {}), [row.platform]: checked ? row.threshold : 0 } })} />
          <Button variant="ghost" size="sm" disabled={readOnly} onClick={() => update({ long_context_models: (policy.long_context_models ?? []).filter((_, position) => position !== index) })}>{t('common.remove', { defaultValue: 'Remove' })}</Button>
          {(['input', 'output', 'cache_write', 'cache_write_1h', 'cache_read'] as const).map(key => <NumberField key={key} label={`${key.replaceAll('_', ' ')} ${index + 1}`} value={row[key]} min={0} step="0.000000001" onChange={next => longContext(index, { [key]: next })} disabled={readOnly} />)}
        </div>)}
        <Button variant="secondary" size="sm" disabled={readOnly} onClick={() => update({ long_context_models: [...(policy.long_context_models ?? []), { platform: platform && platform !== 'composite' ? platform : platforms[0]?.value ?? 'anthropic', model: '', threshold: 0, mode: 'inherit' }] })}>{t('adminConsole.addLongContextRule', { defaultValue: 'Add long-context rule' })}</Button>
      </div>
    </details>
    {error && <p role="alert" className="text-sm text-red-600">{errorMessages[error]}</p>}
  </fieldset>
}
