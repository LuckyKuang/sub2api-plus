import { useTranslation } from 'react-i18next'
import { Select } from '@/components/common/Select'
import { SearchInput } from '@/components/common/SearchInput'
import { CONCRETE_PLATFORM_OPTIONS } from '@/constants/platforms'
import type { AdminGroup } from '@/types'

export type AccountFilters = { platform: string; type: string; status: string; privacy_mode: string; group: string }

export function AccountTableFilters({ searchQuery, filters, groups, onSearchQueryChange, onFiltersChange, onChange }: {
  searchQuery: string
  filters: AccountFilters
  groups?: AdminGroup[]
  onSearchQueryChange: (value: string) => void
  onFiltersChange: (filters: Partial<AccountFilters>) => void
  /** legacy `@change`: fired after a filter value or the debounced search changed. */
  onChange: (next?: Partial<AccountFilters>) => void
}) {
  const { t } = useTranslation()
  const pOpts = [{ value: '', label: t('admin.accounts.allPlatforms') }, ...CONCRETE_PLATFORM_OPTIONS]
  const tOpts = [{ value: '', label: t('admin.accounts.allTypes') }, { value: 'oauth', label: t('admin.accounts.oauthType') }, { value: 'setup-token', label: t('admin.accounts.setupToken') }, { value: 'apikey', label: t('admin.accounts.apiKey') }, { value: 'bedrock', label: 'AWS Bedrock' }]
  const sOpts = [{ value: '', label: t('admin.accounts.allStatus') }, { value: 'active', label: t('admin.accounts.status.active') }, { value: 'inactive', label: t('admin.accounts.status.inactive') }, { value: 'error', label: t('admin.accounts.status.error') }, { value: 'rate_limited', label: t('admin.accounts.status.rateLimited') }, { value: 'temp_unschedulable', label: t('admin.accounts.status.tempUnschedulable') }, { value: 'unschedulable', label: t('admin.accounts.status.unschedulable') }]
  const privacyOpts = [{ value: '', label: t('admin.accounts.allPrivacyModes') }, { value: '__unset__', label: t('admin.accounts.privacyUnset') }, { value: 'training_off', label: 'Privacy' }, { value: 'training_set_cf_blocked', label: 'CF' }, { value: 'training_set_failed', label: 'Fail' }]
  const gOpts = [{ value: '', label: t('admin.accounts.allGroups') }, { value: 'ungrouped', label: t('admin.accounts.ungroupedGroup') }, ...(groups || []).map(g => ({ value: String(g.id), label: g.name }))]
  const field = (key: keyof AccountFilters, label: string, options: { value: string; label: string }[]) =>
    <div className="filter-field"><span className="input-label">{label}</span><Select value={filters[key]} options={options}
      onChange={value => { const next = { [key]: value ?? '' } as Partial<AccountFilters>; onFiltersChange(next); onChange(next) }} /></div>
  return <div className="filter-bar filter-bar--inline">
    <div className="filter-field filter-field--search">
      <span className="input-label">{t('common.search')}</span>
      <SearchInput modelValue={searchQuery} placeholder={t('admin.accounts.searchAccounts')} onChange={onSearchQueryChange} onSearch={() => onChange()} />
    </div>
    {field('platform', t('common.platform'), pOpts)}
    {field('type', t('admin.accounts.columns.type'), tOpts)}
    {field('status', t('common.status'), sOpts)}
    {field('privacy_mode', t('common.privacyMode'), privacyOpts)}
    {field('group', t('admin.accounts.columns.groups'), gOpts)}
  </div>
}
export default AccountTableFilters
