import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuthStore } from '@/stores/auth'
import type { AdminGroup, GroupPlatform } from '@/types'
import { GroupBadge } from './GroupBadge'
import { Icon } from './Icon'
import { cx } from './primitives'

/** Port of Vue components/common/GroupSelector.vue. */
export function GroupSelector({ value, groups, onChange, platform, mixedScheduling = false, searchable = 'auto', className }: {
  value: number[]
  groups: Array<Pick<AdminGroup, 'id' | 'name' | 'platform' | 'subscription_type' | 'rate_multiplier' | 'description'> & { account_count?: number }>
  onChange?: (value: number[]) => void
  platform?: GroupPlatform
  mixedScheduling?: boolean
  searchable?: boolean | 'auto'
  className?: string
}) {
  const { t } = useTranslation()
  const isSimpleMode = useAuthStore(state => state.isSimpleMode)
  const [searchText, setSearchText] = useState('')
  const isSearchable = searchable === 'auto' ? groups.length > 5 : searchable

  const filteredGroups = useMemo(() => {
    let result = isSimpleMode ? groups.filter(group => group.platform !== 'composite') : groups
    if (platform) {
      if (platform === 'antigravity' && mixedScheduling) {
        result = result.filter(group => group.platform === 'antigravity' || group.platform === 'anthropic' || group.platform === 'gemini' || group.platform === 'composite')
      } else {
        result = result.filter(group => group.platform === platform || group.platform === 'composite')
      }
    }
    if (isSearchable && searchText) {
      const query = searchText.toLowerCase()
      result = result.filter(group => group.name.toLowerCase().includes(query) || group.description?.toLowerCase().includes(query))
    }
    return result
  }, [groups, isSimpleMode, platform, mixedScheduling, isSearchable, searchText])

  useEffect(() => {
    if (!isSimpleMode) return
    const visible = new Set(groups.filter(group => group.platform !== 'composite').map(group => group.id))
    const cleaned = value.filter(id => visible.has(id))
    if (cleaned.length !== value.length) onChange?.(cleaned)
  }, [isSimpleMode, groups, value, onChange])

  const handleChange = (groupId: number, checked: boolean) => {
    onChange?.(checked ? [...value, groupId] : value.filter(id => id !== groupId))
  }

  return <div className={className}>
    <label className="input-label">
      {t('admin.users.groups')}
      <span className="font-normal surface-muted">{t('common.selectedCount', { count: value.length })}</span>
    </label>
    {isSearchable && <div className="flex items-center gap-2 rounded-t-lg border border-b-0 border-[var(--surface-edge)] surface-inset px-3 py-2">
      <Icon name="search" size="sm" className="shrink-0 text-gray-400" />
      <input value={searchText} onChange={event => setSearchText(event.target.value)} type="text" placeholder={t('common.searchPlaceholder')}
        className="flex-1 bg-transparent text-sm text-gray-900 placeholder:text-gray-400 focus:outline-hidden dark:text-gray-100 dark:placeholder:text-dark-400" />
    </div>}
    <div className={cx('grid max-h-32 grid-cols-2 gap-1 overflow-y-auto p-2',
      isSearchable ? 'rounded-b-lg border border-t-0 border-[var(--surface-edge)] surface-inset' : 'rounded-lg border border-[var(--surface-edge)] surface-inset')}>
      {filteredGroups.map(group => <label key={group.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 transition-colors hover:surface-hover"
        title={group.rate_multiplier == null ? group.name : t('admin.groups.rateAndAccounts', { rate: group.rate_multiplier, count: group.account_count || 0 })}>
        <input type="checkbox" checked={value.includes(group.id)} onChange={event => handleChange(group.id, event.target.checked)}
          className="h-3.5 w-3.5 shrink-0 rounded border-[var(--surface-edge)] text-primary-500 focus:ring-primary-500" />
        <GroupBadge name={group.name} platform={group.platform} subscriptionType={group.subscription_type || undefined}
          rateMultiplier={group.rate_multiplier == null ? undefined : group.rate_multiplier} className="min-w-0 flex-1" />
        <span className="shrink-0 text-xs surface-muted">{group.account_count || 0}</span>
      </label>)}
      {filteredGroups.length === 0 && <div className="col-span-2 py-2 text-center text-sm surface-muted">
        {t('common.noGroupsAvailable')}
      </div>}
    </div>
  </div>
}

export default GroupSelector
