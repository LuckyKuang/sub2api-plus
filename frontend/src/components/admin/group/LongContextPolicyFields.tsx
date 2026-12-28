import { forwardRef, useCallback, useEffect, useImperativeHandle, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { apiClient } from '@/api/client'
import { Select } from '@/components/common/Select'
import { listPlatforms } from '@/constants/platformCatalog'
import { cloneBillingRatePolicy } from '@/utils/billingRate'
import type { BillingRatePolicy, LongContextModelRule } from '@/types/billingRate'

export interface LongContextPolicyFieldsHandle { validate: () => boolean }

const meters = ['input', 'output', 'cache_write', 'cache_write_1h', 'cache_read'] as const
const toNumber = (raw: string) => raw === '' ? Number.NaN : Number(raw)
const validThreshold = (value: number) => Number.isInteger(value) && value >= 0 && value <= 1e9
const validPrice = (value?: number) => value === undefined || (Number.isFinite(value) && value >= 0 && value <= 999999.9999)

/** Port of components/admin/group/LongContextPolicyFields.vue. */
export const LongContextPolicyFields = forwardRef<LongContextPolicyFieldsHandle, {
  value: BillingRatePolicy
  onChange: (value: BillingRatePolicy) => void
  platform: string
}>(function LongContextPolicyFields({ value, onChange, platform }, ref) {
  const { t } = useTranslation()
  const [showValidation, setShowValidation] = useState(false)
  const [defaults, setDefaults] = useState<Record<string, { model: string; threshold: number }[]>>({})
  const [defaultsLoaded, setDefaultsLoaded] = useState(false)
  const [defaultsError, setDefaultsError] = useState(false)

  const loadDefaults = useCallback(async () => {
    setDefaultsError(false)
    try {
      const { data } = await apiClient.get<typeof defaults>('/admin/channels/long-context-defaults')
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid defaults response')
      setDefaults(data)
      setDefaultsLoaded(true)
    } catch { setDefaultsError(true) }
  }, [])
  useEffect(() => { void loadDefaults() }, [loadDefaults])

  function defaultThresholds(id: string) {
    if (!defaultsLoaded) return t(defaultsError ? 'longContext.defaultsUnknown' : 'common.loading')
    const values = [...new Set((defaults[id] ?? []).map(item => item.threshold))].sort((a, b) => a - b)
    return (values.length ? values : [0]).join(' / ')
  }

  const platforms = listPlatforms().filter(item => platform === 'composite' || item.id === platform)
  const platformOptions = platforms.map(item => ({ value: item.id, label: item.display_name }))
  const rules = value.long_context_models ?? []
  const modeOptions = ['inherit', 'prices', 'multipliers'].map(mode => ({ value: mode, label: t(`longContext.${mode}`) }))

  function invalid() {
    if (Object.values(value.long_context_platforms ?? {}).some(threshold => !validThreshold(threshold))) return true
    const seen = new Set<string>()
    return rules.some(rule => {
      const key = `${rule.platform}\0${rule.model.toLowerCase()}`
      const duplicate = seen.has(key); seen.add(key)
      return duplicate || !listPlatforms().some(item => item.id === rule.platform) || !rule.model || /[\s*]/.test(rule.model) || !validThreshold(rule.threshold) || meters.some(meter => !validPrice(rule[meter])) || ((rule.mode === 'prices' || rule.mode === 'multipliers') && (rule.input === undefined || rule.output === undefined))
    })
  }
  const isInvalid = invalid()
  useImperativeHandle(ref, () => ({ validate: () => { setShowValidation(true); return !isInvalid } }), [isInvalid])

  function setPlatform(id: string, raw: string) {
    const policy = cloneBillingRatePolicy(value)
    policy.long_context_platforms ??= {}
    if (raw === '') delete policy.long_context_platforms[id]
    else policy.long_context_platforms[id] = toNumber(raw)
    onChange(policy)
  }
  function setRule(index: number, key: keyof LongContextModelRule, next: string | number | undefined) {
    const policy = cloneBillingRatePolicy(value)
    policy.long_context_models![index] = { ...policy.long_context_models![index]!, [key]: next }
    onChange(policy)
  }
  function addRule() {
    const policy = cloneBillingRatePolicy(value)
    ;(policy.long_context_models ??= []).push({ platform: platforms[0]?.id || '', model: '', threshold: 0, mode: 'inherit' })
    onChange(policy)
  }
  function removeRule(index: number) {
    const policy = cloneBillingRatePolicy(value)
    policy.long_context_models!.splice(index, 1)
    onChange(policy)
  }
  const display = (n: number | undefined) => n === undefined || Number.isNaN(n) ? '' : n

  return <section className="mt-3 space-y-3 rounded-lg border border-[var(--surface-edge)] p-4" data-testid="long-context-policy">
    <h4 className="text-sm font-medium">{t('longContext.title')}</h4>
    <p className="input-hint">{t('longContext.hint')}</p>
    <details open>
      <summary className="cursor-pointer text-sm">{t('longContext.platformDefaults')}</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {platforms.map(item => <label key={item.id} className="min-w-0" data-platform={item.id}>
          <span className="input-label">{item.display_name}</span>
          <input value={display(value.long_context_platforms?.[item.id])} type="number" min="0" max="1000000000" step="1" className="input"
            aria-label={`${item.display_name} ${t('longContext.threshold')}`} placeholder={defaultThresholds(item.id)} onChange={event => setPlatform(item.id, event.target.value)} />
          <span className="mt-1 block text-xs surface-muted">{t('longContext.presetValues', { values: defaultThresholds(item.id) })}</span>
        </label>)}
      </div>
    </details>
    {defaultsError && <p role="alert" className="text-sm text-red-600">{t('longContext.defaultsFailed')} <button type="button" className="underline" onClick={() => void loadDefaults()}>{t('common.tryAgain')}</button></p>}
    <div className="flex items-center justify-between gap-2"><span className="text-sm">{t('longContext.modelOverrides')}</span><button type="button" className="btn btn-secondary btn-sm" disabled={rules.length >= 256} onClick={addRule}>{t('common.add')}</button></div>
    {rules.map((rule, index) => <div key={index} className="space-y-3 rounded-lg surface-inset p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label><span className="input-label">{t('billingRates.editor.platform')}</span><Select value={rule.platform} options={platformOptions} onChange={next => setRule(index, 'platform', String(next ?? ''))} /></label>
        <label><span className="input-label">{t('billingRates.editor.model')}</span>
          <input value={rule.model} className="input" maxLength={256} required placeholder={platform === 'composite' ? t('longContext.publicModelPlaceholder') : ''} onChange={event => setRule(index, 'model', event.target.value)} />
          {platform === 'composite' && <span className="mt-1 block text-xs surface-muted">{t('longContext.publicModelHint')}</span>}
        </label>
        <label><span className="input-label">{t('longContext.threshold')}</span><input value={display(rule.threshold)} className="input" type="number" min="0" max="1000000000" step="1" required onChange={event => setRule(index, 'threshold', toNumber(event.target.value))} /></label>
        <label><span className="input-label">{t('longContext.mode')}</span><Select value={rule.mode || 'inherit'} options={modeOptions} onChange={next => setRule(index, 'mode', String(next ?? ''))} /></label>
      </div>
      {(rule.mode === 'prices' || rule.mode === 'multipliers') && <div className="grid gap-3 sm:grid-cols-2">
        {meters.map(meter => <label key={meter}><span className="input-label">{t(`longContext.${meter}`)} · {t(rule.mode === 'prices' ? 'longContext.priceUnit' : 'longContext.factorUnit')}</span>
          <input value={display(rule[meter])} className="input" type="number" min="0" max="999999.9999" step="any" required={meter === 'input' || meter === 'output'} placeholder={t('longContext.inherit')}
            onChange={event => setRule(index, meter, event.target.value === '' ? undefined : toNumber(event.target.value))} /></label>)}
      </div>}
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => removeRule(index)}>{t('common.delete')}</button>
    </div>)}
    {showValidation && isInvalid && <p role="alert" className="text-sm text-red-600">{t('longContext.invalid')}</p>}
  </section>
})
