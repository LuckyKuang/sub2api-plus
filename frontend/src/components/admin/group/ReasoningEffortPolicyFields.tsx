import { forwardRef, useImperativeHandle, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'
import type { GroupPlatform } from '@/types'
import {
  createReasoningEffortMappingPair,
  createReasoningEffortMappingRow,
  normalizeReasoningEffortMatchType,
  reasoningEffortMappingDeny,
  reasoningEffortOptionsForPlatform,
  reasoningEffortOverLimitDeny,
  reasoningEffortOverLimitDowngrade,
  reasoningEffortSourceOptionsForPlatform,
  reasoningEffortTargetOptionsForPlatform,
  validateReasoningEffortMappings,
  type ReasoningEffortMappingErrorCode,
  type ReasoningEffortMappingRow,
} from '@/features/admin/groupsReasoningEffort'

export interface ReasoningEffortPolicyFieldsHandle { validate: () => boolean; resetValidation: () => void }

const asString = (value: string | number | boolean | null | undefined): string => value == null ? '' : String(value)
const iconButtonClass = 'flex h-11 w-11 items-center justify-center self-end rounded-lg transition-colors hover:bg-red-50/25 hover:text-red-500 focus:outline-hidden focus:ring-2 focus:ring-red-500/30 dark:hover:bg-red-900/20 dark:hover:text-red-400 surface-control surface-muted'
const gridClass = 'grid grid-cols-1 items-start gap-3 md:grid-cols-[minmax(0,1fr)_1.25rem_minmax(0,1fr)_2.75rem]'
const errorClass = 'mt-1 text-xs text-red-600 dark:text-red-400'

/** Port of components/admin/group/ReasoningEffortPolicyFields.vue. */
export const ReasoningEffortPolicyFields = forwardRef<ReasoningEffortPolicyFieldsHandle, {
  idPrefix: string
  platform: GroupPlatform
  maxEffort: string
  overLimit: string
  mappings: ReasoningEffortMappingRow[]
  onMaxEffortChange: (value: string) => void
  onOverLimitChange: (value: string) => void
  onMappingsChange: (value: ReasoningEffortMappingRow[]) => void
}>(function ReasoningEffortPolicyFields({ idPrefix, platform, maxEffort, overLimit, mappings, onMaxEffortChange, onOverLimitChange, onMappingsChange }, ref) {
  const { t } = useTranslation()
  const [showValidation, setShowValidation] = useState(false)
  const reasoningEffortOptions = reasoningEffortOptionsForPlatform(platform)
  const sourceOptions = reasoningEffortSourceOptionsForPlatform(platform)
  const targetOptions = reasoningEffortTargetOptionsForPlatform(platform).map(option =>
    option.value === reasoningEffortMappingDeny ? { ...option, label: t('admin.groups.form.reasoningEffortToDeny') } : option)
  const matchTypeOptions = [
    { value: 'exact', label: t('admin.groups.form.reasoningEffortMatchExact') },
    { value: 'prefix', label: t('admin.groups.form.reasoningEffortMatchPrefix') },
    { value: 'suffix', label: t('admin.groups.form.reasoningEffortMatchSuffix') },
  ]
  const overLimitOptions = [
    { value: reasoningEffortOverLimitDowngrade, label: t('admin.groups.form.maxReasoningEffortOverLimitDowngrade') },
    { value: reasoningEffortOverLimitDeny, label: t('admin.groups.form.maxReasoningEffortOverLimitDeny') },
  ]
  const errors = validateReasoningEffortMappings(mappings, platform)
  const errorsFor = (id: string) => errors[id] ?? {}
  const errorText = (code: ReasoningEffortMappingErrorCode | undefined) => code ? t(`admin.groups.form.${code}`) : ''

  useImperativeHandle(ref, () => ({
    validate: () => { setShowValidation(true); return Object.keys(errors).length === 0 },
    resetValidation: () => setShowValidation(false),
  }), [errors])

  const updateGroup = (id: string, field: 'match_type' | 'model', value: string) => {
    const next = field === 'match_type' ? normalizeReasoningEffortMatchType(value) : value
    onMappingsChange(mappings.map(group => group.id === id ? { ...group, [field]: next } : group))
  }
  const updatePair = (groupId: string, pairId: string, field: 'from' | 'to', value: string) =>
    onMappingsChange(mappings.map(group => group.id === groupId ? { ...group, pairs: group.pairs.map(pair => pair.id === pairId ? { ...pair, [field]: value } : pair) } : group))
  const removePair = (groupId: string, pairId: string) => onMappingsChange(mappings.flatMap(group => {
    if (group.id !== groupId) return [group]
    const pairs = group.pairs.filter(pair => pair.id !== pairId)
    return pairs.length > 0 ? [{ ...group, pairs }] : []
  }))

  return <div className="space-y-4">
    <div>
      <label htmlFor={`${idPrefix}-max-effort`} className="input-label">{t('admin.groups.form.maxReasoningEffort')}</label>
      <Select id={`${idPrefix}-max-effort`} value={maxEffort} options={reasoningEffortOptions} placeholder={t('admin.groups.form.maxReasoningEffortUnlimited')}
        ariaLabel={t('admin.groups.form.maxReasoningEffort')} searchable={false} clearable onChange={next => onMaxEffortChange(asString(next))} />
      <p className="input-hint">{t('admin.groups.form.maxReasoningEffortHint')}</p>
    </div>
    <div>
      <label htmlFor={`${idPrefix}-over-limit`} className="input-label">{t('admin.groups.form.maxReasoningEffortOverLimit')}</label>
      <Select id={`${idPrefix}-over-limit`} value={overLimit} options={overLimitOptions} ariaLabel={t('admin.groups.form.maxReasoningEffortOverLimit')}
        searchable={false} disabled={!maxEffort} onChange={next => onOverLimitChange(asString(next) || reasoningEffortOverLimitDowngrade)} />
      <p className="input-hint">{t('admin.groups.form.maxReasoningEffortOverLimitHint')}</p>
    </div>
    <div className="border-t border-[var(--surface-edge)] pt-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <label className="input-label mb-0">{t('admin.groups.form.reasoningEffortMappings')}</label>
          <p className="input-hint mb-0">{t('admin.groups.form.reasoningEffortMappingsHint')}</p>
        </div>
        <button type="button" className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-primary-600 transition-colors hover:bg-primary-50/25 hover:text-primary-700 focus:outline-hidden focus:ring-2 focus:ring-primary-500/30 dark:text-primary-400 dark:hover:bg-primary-900/20 dark:hover:text-primary-300 surface-control"
          onClick={() => onMappingsChange([...mappings, createReasoningEffortMappingRow()])}>
          <Icon name="plus" size="sm" />{t('admin.groups.form.addReasoningEffortMapping')}
        </button>
      </div>
      {mappings.length > 0 && <div className="space-y-2">
        {mappings.map(group => <div key={group.id} className="space-y-3 rounded-lg border border-[var(--surface-edge)] surface-inset p-3">
          <div className={gridClass}>
            <div>
              <label htmlFor={`${idPrefix}-${group.id}-match-type`} className="input-label">{t('admin.groups.form.reasoningEffortMatchType')}</label>
              <Select id={`${idPrefix}-${group.id}-match-type`} value={group.match_type} options={matchTypeOptions} placeholder={t('admin.groups.form.reasoningEffortMatchTypePlaceholder')}
                error={showValidation && !!errorsFor(group.id).match_type} ariaLabel={t('admin.groups.form.reasoningEffortMatchType')} searchable={false} clearable
                onChange={next => updateGroup(group.id, 'match_type', asString(next))} />
              {showValidation && errorsFor(group.id).match_type && <p className={errorClass} role="alert">{errorText(errorsFor(group.id).match_type)}</p>}
            </div>
            <div className="hidden md:block" aria-hidden="true" />
            <div>
              <label htmlFor={`${idPrefix}-${group.id}-model`} className="input-label">{t('admin.groups.form.reasoningEffortModel')}</label>
              <input id={`${idPrefix}-${group.id}-model`} value={group.model} type="text" maxLength={200} autoComplete="off" className="input"
                placeholder={t('admin.groups.form.reasoningEffortModelPlaceholder')} aria-label={t('admin.groups.form.reasoningEffortModel')} onChange={event => updateGroup(group.id, 'model', event.target.value)} />
            </div>
            <button type="button" className={iconButtonClass} title={t('admin.groups.form.removeReasoningEffortMapping')} aria-label={t('admin.groups.form.removeReasoningEffortMapping')}
              onClick={() => onMappingsChange(mappings.filter(item => item.id !== group.id))}><Icon name="trash" size="sm" /></button>
          </div>
          {showValidation && errorsFor(group.id).duplicateScope && <p className="text-xs text-red-600 dark:text-red-400" role="alert">{errorText(errorsFor(group.id).duplicateScope)}</p>}
          {group.pairs.map(pair => <div key={pair.id} className={gridClass}>
            <div>
              <label htmlFor={`${idPrefix}-${pair.id}-from`} className="input-label">{t('admin.groups.form.reasoningEffortFrom')}</label>
              <Select id={`${idPrefix}-${pair.id}-from`} value={pair.from} options={sourceOptions} placeholder={t('admin.groups.form.reasoningEffortFromPlaceholder')}
                error={showValidation && !!errorsFor(pair.id).from} ariaLabel={t('admin.groups.form.reasoningEffortFrom')} searchable={false} clearable onChange={next => updatePair(group.id, pair.id, 'from', asString(next))} />
              {showValidation && errorsFor(pair.id).from && <p className={errorClass} role="alert">{errorText(errorsFor(pair.id).from)}</p>}
            </div>
            <div className="hidden h-11 items-center justify-center self-end md:flex surface-muted"><Icon name="arrowRight" size="sm" /></div>
            <div>
              <label htmlFor={`${idPrefix}-${pair.id}-to`} className="input-label">{t('admin.groups.form.reasoningEffortTo')}</label>
              <Select id={`${idPrefix}-${pair.id}-to`} value={pair.to} options={targetOptions} placeholder={t('admin.groups.form.reasoningEffortToPlaceholder')}
                error={showValidation && !!errorsFor(pair.id).to} ariaLabel={t('admin.groups.form.reasoningEffortTo')} searchable={false} clearable onChange={next => updatePair(group.id, pair.id, 'to', asString(next))} />
              {showValidation && errorsFor(pair.id).to && <p className={errorClass} role="alert">{errorText(errorsFor(pair.id).to)}</p>}
            </div>
            <button type="button" className={iconButtonClass} title={t('admin.groups.form.removeReasoningEffortPair')} aria-label={t('admin.groups.form.removeReasoningEffortPair')}
              onClick={() => removePair(group.id, pair.id)}><Icon name="trash" size="sm" /></button>
          </div>)}
          <button type="button" className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-primary-600 transition-colors hover:text-primary-700 focus:outline-hidden focus:ring-2 focus:ring-primary-500/30 dark:text-primary-400 dark:hover:text-primary-300 surface-control"
            onClick={() => onMappingsChange(mappings.map(item => item.id === group.id ? { ...item, pairs: [...item.pairs, createReasoningEffortMappingPair()] } : item))}>
            <Icon name="plus" size="sm" />{t('admin.groups.form.addReasoningEffortPair')}
          </button>
        </div>)}
      </div>}
    </div>
  </div>
})
