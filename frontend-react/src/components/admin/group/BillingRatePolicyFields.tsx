import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Select } from '@/components/common/Select'
import { listPlatforms } from '@/constants/platformCatalog'
import type { BillingModelMultiplier, BillingRatePolicy } from '@/types/billingRate'
import { billingRatePolicyError, billingRateUnits, cloneBillingRatePolicy } from '@/utils/billingRate'

export interface BillingRatePolicyFieldsHandle { validate: () => boolean }

let rowKeyCounter = 0
const newRowKey = () => ++rowKeyCounter

/** Port of components/admin/group/BillingRatePolicyFields.vue. */
export const BillingRatePolicyFields = forwardRef<BillingRatePolicyFieldsHandle, {
  value: BillingRatePolicy
  onChange: (value: BillingRatePolicy) => void
  platform: string
  idPrefix: string
  showPlatforms?: boolean
  showModels?: boolean
  cardModelKeys?: string[]
}>(function BillingRatePolicyFields({ value, onChange, platform, idPrefix, showPlatforms = true, showModels = true, cardModelKeys = [] }, ref) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(() => cloneBillingRatePolicy(value))
  const [rowKeys, setRowKeys] = useState(() => draft.model_multipliers.map(newRowKey))
  const [freshRows, setFreshRows] = useState<Set<number>>(() => new Set())
  const [showValidation, setShowValidation] = useState(false)
  const lastEmitted = useRef<BillingRatePolicy | undefined>(undefined)
  const state = useRef({ draft, rowKeys, freshRows })
  state.current = { draft, rowKeys, freshRows }

  // Re-sync from the parent unless the incoming value is the one we just published.
  useEffect(() => {
    if (value === lastEmitted.current) return
    const { draft: previousDraft, rowKeys: previousKeys, freshRows: previousFresh } = state.current
    const previous = previousDraft.model_multipliers
    const used = new Set<number>()
    const next = cloneBillingRatePolicy(value)
    const nextKeys = next.model_multipliers.map(row => {
      const index = previous.findIndex((old, position) => !used.has(position) && old.platform === row.platform && old.model === row.model && (old.billing_unit ?? '') === (row.billing_unit ?? '') && Object.is(old.multiplier, row.multiplier))
      if (index < 0) return newRowKey()
      used.add(index)
      return previousKeys[index]!
    })
    setRowKeys(nextKeys)
    setFreshRows(new Set(nextKeys.filter(key => previousFresh.has(key))))
    setDraft(next)
    setShowValidation(false)
  }, [value])

  const platforms = listPlatforms().filter(item => platform === 'composite' || item.id === platform)
  const platformOptions = platforms.map(item => ({ value: item.id, label: item.display_name }))
  const unitOptions = billingRateUnits.map(unit => ({ value: unit as string, label: t(`billingRates.units.${unit || 'all'}`) }))
  const error = billingRatePolicyError(draft)
  const visibleModels = draft.model_multipliers.map((row, index) => ({ row, index }))
    .filter(({ row, index }) => freshRows.has(rowKeys[index]!) || !!row.billing_unit || !cardModelKeys.includes(`${row.platform}:${row.model.toLowerCase()}`))
  const hasPlatform = (id: string) => Object.prototype.hasOwnProperty.call(draft.platform_multipliers, id)

  function publish(next: BillingRatePolicy) {
    // Keep an editable shared draft even while incomplete. Submission validates the whole policy.
    setDraft(next)
    const emitted = cloneBillingRatePolicy(next)
    lastEmitted.current = emitted
    onChange(emitted)
  }
  const edit = (mutate: (policy: BillingRatePolicy) => void) => {
    const next = cloneBillingRatePolicy(state.current.draft)
    mutate(next)
    publish(next)
  }
  const inputNumber = (raw: string) => raw.trim() === '' ? Number.NaN : Number(raw)

  useImperativeHandle(ref, () => ({ validate: () => { setShowValidation(true); return !billingRatePolicyError(state.current.draft) } }), [])

  return <section className="space-y-4 rounded-lg border border-[var(--surface-edge)] p-4">
    <div>
      <h3 className="text-sm font-semibold">{t('billingRates.editor.title')}</h3>
      <p className="input-hint">{t('billingRates.editor.hint')}</p>
    </div>
    {showPlatforms && <details>
      <summary className="cursor-pointer text-sm font-medium">{t('billingRates.editor.platforms')}</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {platforms.map(item => <div key={item.id} data-platform={item.id} className="flex min-w-0 items-center gap-3">
          <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
            <input type="checkbox" className="checkbox" checked={hasPlatform(item.id)} onChange={event => edit(policy => {
              if (event.target.checked) policy.platform_multipliers[item.id] = 1
              else delete policy.platform_multipliers[item.id]
            })} />
            <span className="break-words">{item.display_name}</span>
          </label>
          {hasPlatform(item.id)
            ? <input id={`${idPrefix}-${item.id}-rate`} value={Number.isNaN(draft.platform_multipliers[item.id]) ? '' : draft.platform_multipliers[item.id]} type="number" min="0" max="999999.9999" step="0.0001" required className="input w-28"
              aria-label={`${item.display_name} ${t('billingRates.editor.multiplier')}`} onChange={event => edit(policy => { policy.platform_multipliers[item.id] = inputNumber(event.target.value) })} />
            : <span className="text-xs surface-muted">{t('billingRates.editor.inherit')}</span>}
        </div>)}
      </div>
    </details>}
    {showModels && <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-medium">{t('billingRates.editor.models')}</h4>
        <button type="button" className="btn btn-secondary btn-sm" disabled={draft.model_multipliers.length >= 256} onClick={() => {
          const key = newRowKey()
          setRowKeys(keys => [...keys, key])
          setFreshRows(rows => new Set(rows).add(key))
          state.current.rowKeys = [...state.current.rowKeys, key]
          edit(policy => { policy.model_multipliers.push({ platform: platforms[0]?.id ?? '', model: '', multiplier: 1 }) })
        }}>{t('billingRates.editor.addModel')}</button>
      </div>
      {visibleModels.map(({ row, index }) => {
        const setModel = (key: keyof BillingModelMultiplier, next: string | number) => edit(policy => { policy.model_multipliers[index] = { ...policy.model_multipliers[index]!, [key]: next } })
        return <div key={rowKeys[index]} className="grid gap-3 rounded-lg surface-inset p-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`${idPrefix}-model-${index}-platform`} className="input-label">{t('billingRates.editor.platform')}</label>
            <Select id={`${idPrefix}-model-${index}-platform`} value={row.platform} options={platformOptions} searchable onChange={next => setModel('platform', String(next ?? ''))} />
          </div>
          <div>
            <label htmlFor={`${idPrefix}-model-${index}-name`} className="input-label">{t('billingRates.editor.model')}</label>
            <input id={`${idPrefix}-model-${index}-name`} value={row.model} className="input" type="text" required maxLength={256} placeholder={t('billingRates.editor.modelPlaceholder')} onChange={event => setModel('model', event.target.value)} />
          </div>
          <div>
            <label htmlFor={`${idPrefix}-model-${index}-unit`} className="input-label">{t('billingRates.editor.unit')}</label>
            <Select id={`${idPrefix}-model-${index}-unit`} value={row.billing_unit ?? ''} options={unitOptions} searchable onChange={next => setModel('billing_unit', String(next ?? ''))} />
          </div>
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <label htmlFor={`${idPrefix}-model-${index}-rate`} className="input-label">{t('billingRates.editor.multiplier')}</label>
              <input id={`${idPrefix}-model-${index}-rate`} value={Number.isNaN(row.multiplier) ? '' : row.multiplier} className="input" type="number" min="0" max="999999.9999" step="0.0001" required onChange={event => setModel('multiplier', inputNumber(event.target.value))} />
            </div>
            <button type="button" className="btn btn-secondary" aria-label={t('billingRates.editor.remove')} onClick={() => {
              setFreshRows(rows => { const next = new Set(rows); next.delete(rowKeys[index]!); return next })
              setRowKeys(keys => keys.filter((_, position) => position !== index))
              state.current.rowKeys = state.current.rowKeys.filter((_, position) => position !== index)
              edit(policy => { policy.model_multipliers.splice(index, 1) })
            }}>×</button>
          </div>
        </div>
      })}
    </div>}
    {showValidation && error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{t(`billingRates.editor.errors.${error}`)}</p>}
  </section>
})
