import { useTranslation } from 'react-i18next'
import type {
  AdminGroup,
  AnnouncementCondition,
  AnnouncementConditionGroup,
  AnnouncementConditionType,
  AnnouncementOperator,
  AnnouncementTargeting,
} from '@/types'
import { Select, type SelectOption } from '@/components/common/Select'
import { GroupSelector } from '@/components/common/GroupSelector'
import { Icon } from '@/components/common/Icon'

function defaultSubscriptionCondition(): AnnouncementCondition {
  return { type: 'subscription', operator: 'in' as AnnouncementOperator, group_ids: [] }
}
function defaultBalanceCondition(): AnnouncementCondition {
  return { type: 'balance', operator: 'gte', value: 0 }
}

/** Port of Vue components/admin/announcements/AnnouncementTargetingEditor.vue. */
export default function AnnouncementTargetingEditor({ value, groups, onChange }: {
  value: AnnouncementTargeting
  groups: AdminGroup[]
  onChange?: (value: AnnouncementTargeting) => void
}) {
  const { t } = useTranslation()
  const anyOf = value?.any_of ?? []
  const mode: 'all' | 'custom' = anyOf.length === 0 ? 'all' : 'custom'

  const conditionTypeOptions: SelectOption[] = [
    { value: 'subscription', label: t('admin.announcements.form.conditionSubscription') },
    { value: 'balance', label: t('admin.announcements.form.conditionBalance') },
  ]
  const balanceOperatorOptions: SelectOption[] = [
    { value: 'gt', label: t('admin.announcements.operators.gt') },
    { value: 'gte', label: t('admin.announcements.operators.gte') },
    { value: 'lt', label: t('admin.announcements.operators.lt') },
    { value: 'lte', label: t('admin.announcements.operators.lte') },
    { value: 'eq', label: t('admin.announcements.operators.eq') },
  ]

  const setMode = (next: 'all' | 'custom') => {
    if (next === 'all') {
      onChange?.({ any_of: [] })
      return
    }
    if (anyOf.length === 0) {
      onChange?.({ any_of: [{ all_of: [defaultSubscriptionCondition()] }] })
    }
  }

  const updateTargeting = (mutator: (draft: { any_of: AnnouncementConditionGroup[] }) => void) => {
    const draft: { any_of: AnnouncementConditionGroup[] } = JSON.parse(JSON.stringify(value ?? { any_of: [] }))
    if (!draft.any_of) draft.any_of = []
    mutator(draft)
    onChange?.(draft)
  }

  const addOrGroup = () => updateTargeting(draft => {
    if (draft.any_of.length >= 50) return
    draft.any_of.push({ all_of: [defaultSubscriptionCondition()] })
  })
  const removeOrGroup = (groupIndex: number) => updateTargeting(draft => { draft.any_of.splice(groupIndex, 1) })
  const addAndCondition = (groupIndex: number) => updateTargeting(draft => {
    const group = draft.any_of[groupIndex]
    if (!group) return
    if (!group.all_of) group.all_of = []
    if (group.all_of.length >= 50) return
    group.all_of.push(defaultSubscriptionCondition())
  })
  const removeAndCondition = (groupIndex: number, condIndex: number) => updateTargeting(draft => {
    const group = draft.any_of[groupIndex]
    if (!group?.all_of) return
    group.all_of.splice(condIndex, 1)
  })
  const setConditionType = (groupIndex: number, condIndex: number, nextType: AnnouncementConditionType) => updateTargeting(draft => {
    const group = draft.any_of[groupIndex]
    if (!group?.all_of) return
    group.all_of[condIndex] = nextType === 'subscription' ? defaultSubscriptionCondition() : defaultBalanceCondition()
  })
  const setOperator = (groupIndex: number, condIndex: number, op: AnnouncementOperator) => updateTargeting(draft => {
    const group = draft.any_of[groupIndex]
    if (!group?.all_of) return
    const cond = group.all_of[condIndex]
    if (!cond) return
    cond.operator = op
  })
  const setBalanceValue = (groupIndex: number, condIndex: number, raw: string) => {
    const n = raw === '' ? 0 : Number(raw)
    updateTargeting(draft => {
      const group = draft.any_of[groupIndex]
      if (!group?.all_of) return
      const cond = group.all_of[condIndex]
      if (!cond) return
      cond.value = Number.isFinite(n) ? n : 0
    })
  }
  const setGroupIds = (groupIndex: number, condIndex: number, groupIds: number[]) => updateTargeting(draft => {
    const group = draft.any_of[groupIndex]
    if (!group?.all_of) return
    const cond = group.all_of[condIndex]
    if (!cond) return
    cond.operator = 'in' as AnnouncementOperator
    cond.group_ids = groupIds.slice()
  })

  let validationError = ''
  if (mode === 'custom') {
    if (anyOf.length === 0) validationError = t('admin.announcements.form.addOrGroup')
    else if (anyOf.length > 50) validationError = 'any_of > 50'
    else {
      for (const group of anyOf) {
        const allOf = group?.all_of ?? []
        if (allOf.length === 0) { validationError = t('admin.announcements.form.addAndCondition'); break }
        if (allOf.length > 50) { validationError = 'all_of > 50'; break }
        for (const condition of allOf) {
          if (condition.type === 'subscription' && (!condition.group_ids || condition.group_ids.length === 0)) {
            validationError = t('admin.announcements.form.selectPackages')
            break
          }
        }
        if (validationError) break
      }
    }
  }

  return <div className="rounded-lg border border-[var(--surface-edge)] surface-inset p-4">
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div className="text-sm font-medium text-gray-900 dark:text-white">
          {t('admin.announcements.form.targetingMode')}
        </div>
        <div className="mt-1 text-xs surface-muted">
          {mode === 'all' ? t('admin.announcements.form.targetingAll') : t('admin.announcements.form.targetingCustom')}
        </div>
      </div>
      <div className="flex items-center gap-3">
        <label className="flex items-center gap-2 text-sm surface-muted">
          <input type="radio" name="announcement-targeting-mode" value="all" checked={mode === 'all'}
            onChange={() => setMode('all')} className="h-4 w-4" />
          {t('admin.announcements.form.targetingAll')}
        </label>
        <label className="flex items-center gap-2 text-sm surface-muted">
          <input type="radio" name="announcement-targeting-mode" value="custom" checked={mode === 'custom'}
            onChange={() => setMode('custom')} className="h-4 w-4" />
          {t('admin.announcements.form.targetingCustom')}
        </label>
      </div>
    </div>

    {mode === 'custom' && <div className="mt-4 space-y-4">
      <div className="flex items-center justify-between">
        <div className="text-sm font-medium text-gray-900 dark:text-white">
          OR
          <span className="ml-1 text-xs font-normal surface-muted">
            ({anyOf.length}/50)
          </span>
        </div>
        <button type="button" className="btn btn-secondary" disabled={anyOf.length >= 50} onClick={addOrGroup}>
          <Icon name="plus" size="sm" className="mr-1" />
          {t('admin.announcements.form.addOrGroup')}
        </button>
      </div>

      {anyOf.length === 0 && <div className="rounded-lg border border-dashed border-[var(--surface-edge)] p-4 text-sm surface-muted">
        {t('admin.announcements.form.targetingCustom')}: {t('admin.announcements.form.addOrGroup')}
      </div>}

      {anyOf.map((group, groupIndex) => <div key={groupIndex} className="glass-surface border p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-medium text-gray-900 dark:text-white">
              {t('admin.announcements.form.targetingCustom')} #{groupIndex + 1}
              <span className="ml-2 text-xs font-normal surface-muted">AND ({(group.all_of?.length || 0)}/50)</span>
            </div>
            <div className="mt-1 text-xs surface-muted">
              {t('admin.announcements.form.addAndCondition')}
            </div>
          </div>
          <button type="button" className="btn btn-secondary" onClick={() => removeOrGroup(groupIndex)}>
            <Icon name="trash" size="sm" className="mr-1" />
            {t('common.delete')}
          </button>
        </div>

        <div className="mt-4 space-y-3">
          {(group.all_of || []).map((cond, condIndex) => <div key={condIndex} className="rounded-lg border border-[var(--surface-edge)] surface-inset p-3">
            <div className="flex flex-col gap-3 md:flex-row md:items-end">
              <div className="w-full md:w-52">
                <label className="input-label">{t('admin.announcements.form.conditionType')}</label>
                <Select
                  value={cond.type}
                  options={conditionTypeOptions}
                  onChange={value => setConditionType(groupIndex, condIndex, String(value) as AnnouncementConditionType)}
                />
              </div>

              {cond.type === 'subscription'
                ? <div className="flex-1">
                  <label className="input-label">{t('admin.announcements.form.selectPackages')}</label>
                  <GroupSelector
                    value={cond.group_ids ?? []}
                    groups={groups}
                    onChange={groupIds => setGroupIds(groupIndex, condIndex, groupIds)}
                  />
                </div>
                : <div className="flex flex-1 flex-col gap-3 sm:flex-row">
                  <div className="w-full sm:w-44">
                    <label className="input-label">{t('admin.announcements.form.operator')}</label>
                    <Select
                      value={cond.operator}
                      options={balanceOperatorOptions}
                      onChange={value => setOperator(groupIndex, condIndex, String(value) as AnnouncementOperator)}
                    />
                  </div>
                  <div className="w-full sm:flex-1">
                    <label className="input-label">{t('admin.announcements.form.balanceValue')}</label>
                    <input
                      value={String(cond.value ?? '')}
                      type="number"
                      step="any"
                      className="input"
                      onChange={event => setBalanceValue(groupIndex, condIndex, event.target.value)}
                    />
                  </div>
                </div>}

              <div className="flex justify-end">
                <button type="button" className="btn btn-secondary" onClick={() => removeAndCondition(groupIndex, condIndex)}>
                  <Icon name="trash" size="sm" className="mr-1" />
                  {t('common.delete')}
                </button>
              </div>
            </div>
          </div>)}

          <div className="flex justify-end">
            <button type="button" className="btn btn-secondary" disabled={(group.all_of?.length || 0) >= 50} onClick={() => addAndCondition(groupIndex)}>
              <Icon name="plus" size="sm" className="mr-1" />
              {t('admin.announcements.form.addAndCondition')}
            </button>
          </div>
        </div>
      </div>)}

      {validationError && <div className="rounded-lg border border-red-200 bg-red-50/[0.15] p-3 text-sm text-red-700 dark:border-red-900/30 dark:bg-red-900/10 dark:text-red-300">
        {validationError}
      </div>}
    </div>}
  </div>
}

export { AnnouncementTargetingEditor }
