import { useTranslation } from 'react-i18next'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import channelsAPI, { type AccountStatsPricingRule, type Channel, type CreateChannelRequest, type UpdateChannelRequest } from '@/api/admin/channels'
import groupsAPI from '@/api/admin/groups'
import { Dialog, ConfirmDialog } from '@/components/common/overlay'
import { Toggle } from '@/components/common/Toggle'
import { Icon } from '@/components/common/Icon'
import { DataTable as RecordDataTable } from '@/components/common/DataTable'
import { Pagination as RecordPagination } from '@/components/common/Pagination'
import { Button, EmptyState, Input, Switch } from '@/components/common/primitives'
import type { Column } from './AdminUI'
import { Select } from '@/components/common/Select'
import { PlatformIcon } from '@/components/common/PlatformIcon'
import { GROUP_PLATFORM_OPTIONS } from '@/constants/platforms'
import { platformTextClass, platformBadgeLightClass, platformLabel } from '@/utils/platformColors'
import { ChannelPricingEditor, FeaturesConfigEditor, emptyPricing, normalizeChannelPricing, validateChannelPricing } from './ChannelPricingEditor'
import { RemoteAccountPicker } from './RemoteAccountPicker'
import { IdListField, SectionTitle } from './formControls'
import { useAdminListCache, useAdminMutation, useAdminQuery, usePageState } from './hooks'
import { supportRequestGeneration } from '@/utils/adminSupportContext'
import './channelsPage.css'

const emptyChannel: Channel = {
  id: 0, name: '', description: '', status: 'active', billing_model_source: 'channel_mapped', restrict_models: false,
  group_ids: [], model_pricing: [], model_mapping: {}, apply_pricing_to_account_stats: false,
  account_stats_pricing_rules: [], features_config: {}, created_at: '', updated_at: '',
}

export default function ChannelsPage() {
  const { t } = useTranslation()
  const pagination = usePageState()
  const [search, setSearch] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [status, setStatus] = useState('')
  const [sort, setSort] = useState<{ key: string; order: 'asc' | 'desc' }>({ key: 'created_at', order: 'desc' })
  const [editing, setEditing] = useState<Channel | null>(null)
  const [draft, setDraft] = useState<Channel | null>(null)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState<Channel | null>(null)
  const [activeTab, setActiveTab] = useState<string>('basic')
  const [enabledPlatforms, setEnabledPlatforms] = useState<string[]>([])
  const editorRequest = useRef(0)
  const queryKey = ['admin-channels', pagination.page, pagination.pageSize, appliedSearch, status, sort] as const
  const channels = useAdminQuery(queryKey, signal => channelsAPI.list(pagination.page, pagination.pageSize, { search: appliedSearch || undefined, status: status || undefined, sort_by: sort.key, sort_order: sort.order }, { signal }))
  const groups = useAdminQuery(['admin-channel-groups'], groupsAPI.getAllIncludingInactive)
  useEffect(() => () => { editorRequest.current += 1 }, [])
  useEffect(() => { if (!draft) editorRequest.current += 1 }, [draft])
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = search.trim()
      if (next !== appliedSearch) { setAppliedSearch(next); pagination.setPage(1) }
    }, 300)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  const { replace, rollback, refresh } = useAdminListCache(queryKey)
  const save = useAdminMutation({ mutate: (payload: CreateChannelRequest | UpdateChannelRequest) => editing ? channelsAPI.update(editing.id, payload) : channelsAPI.create(payload as CreateChannelRequest), successMessage: t('adminConsole.channelSaved', { defaultValue: 'Channel saved' }), onSuccess: () => { setDraft(null); setEditing(null); void refresh() } })
  const remove = useAdminMutation({ mutate: (channel: Channel) => channelsAPI.remove(channel.id), successMessage: t('admin.channels.deleteSuccess', { defaultValue: 'Channel deleted' }), onSuccess: () => { setDeleting(null); void refresh() } })
  const toggle = useAdminMutation({ mutate: (channel: Channel) => channelsAPI.update(channel.id, { status: channel.status === 'active' ? 'disabled' : 'active' }), successMessage: t('adminConsole.channelStatusUpdated', { defaultValue: 'Channel status updated' }), onSuccess: () => void refresh(), onError: rollback })
  const updateDraft = (patch: Partial<Channel>) => setDraft(current => current ? { ...current, ...patch } : current)
  const openEditor = (channel: Channel | null) => {
    const request = ++editorRequest.current
    const generation = supportRequestGeneration()
    setError('')
    if (channel) channelsAPI.getById(channel.id).then(full => { if (request === editorRequest.current && generation === supportRequestGeneration()) { setEditing(full); setDraft(structuredClone(full)); setEnabledPlatforms(Array.from(new Set([...(full.model_pricing ?? []).map(entry => entry.platform).filter(Boolean), ...(full.group_ids ?? []).flatMap(id => { const g = (groups.data ?? []).find(item => item.id === id); return g ? [g.platform] : [] })]))) } }).catch(err => { if (request === editorRequest.current && generation === supportRequestGeneration()) setError(err instanceof Error ? err.message : 'Could not load channel') })
    else { setEditing(null); setDraft(structuredClone(emptyChannel)); setEnabledPlatforms([]) }
    setActiveTab('basic')
  }
  const submit = () => {
    if (!draft) return
    if (!draft.name.trim()) { setError('Name is required'); return }
    if (!draft.group_ids.length) { setError('Select at least one group'); return }
    const pricingError = validateChannelPricing(draft.model_pricing)
    if (pricingError) { setError(pricingError); return }
    const statsPricingError = draft.account_stats_pricing_rules.map(rule => validateChannelPricing(rule.pricing)).find(Boolean)
    if (statsPricingError) { setError(statsPricingError); return }
    setError('')
    const payload: CreateChannelRequest & Pick<UpdateChannelRequest, 'status'> = {
      name: draft.name.trim(), description: draft.description, status: draft.status, group_ids: draft.group_ids,
      model_pricing: normalizeChannelPricing(draft.model_pricing), model_mapping: draft.model_mapping, billing_model_source: draft.billing_model_source,
      restrict_models: draft.restrict_models, features_config: draft.features_config,
      apply_pricing_to_account_stats: draft.apply_pricing_to_account_stats, account_stats_pricing_rules: draft.account_stats_pricing_rules.map(rule => ({ ...rule, pricing: normalizeChannelPricing(rule.pricing) })),
    }
    save.mutate(payload)
  }
  const changeStatus = (channel: Channel) => {
    if (toggle.readOnly || toggle.isPending || !channels.data) return
    const nextStatus = channel.status === 'active' ? 'disabled' : 'active'
    replace<typeof channels.data>({ ...channels.data, items: channels.data.items.map(row => row.id === channel.id ? { ...row, status: nextStatus } : row) })
    toggle.mutate(channel)
  }
  const formatListDate = (value: string): string => value ? new Date(value).toLocaleDateString() : '-'
  const columns: Column<Channel>[] = [
    { key: 'name', header: t('admin.channels.columns.name', 'Name'), sortable: true, render: row => <span className="font-medium text-gray-900 dark:text-white">{row.name}</span> },
    { key: 'description', header: t('admin.channels.columns.description', 'Description'), render: row => <span className="text-sm surface-muted">{row.description || '-'}</span> },
    { key: 'status', header: t('admin.channels.columns.status', 'Status'), sortable: true, render: row => <Toggle modelValue={row.status === 'active'} onChange={() => changeStatus(row)} /> },
    { key: 'group_count', header: t('admin.channels.columns.groups', 'Groups'), render: row => <span className="inline-flex items-center rounded surface-inset px-2 py-0.5 text-xs font-medium text-gray-800 dark:text-gray-300">{(row.group_ids || []).length} {t('admin.channels.groupsUnit', 'groups')}</span> },
    { key: 'pricing_count', header: t('admin.channels.columns.pricing', 'Pricing'), render: row => <span className="inline-flex items-center rounded surface-inset px-2 py-0.5 text-xs font-medium text-gray-800 dark:text-gray-300">{(row.model_pricing || []).length} {t('admin.channels.pricingUnit', 'pricing rules')}</span> },
    { key: 'created_at', header: t('admin.channels.columns.createdAt', 'Created'), sortable: true, render: row => <span className="text-sm surface-muted">{formatListDate(row.created_at)}</span> },
    { key: 'actions', header: t('admin.channels.columns.actions', 'Actions'), render: row => <div className="table-actions">
      <button onClick={() => openEditor(row)} className="table-action"><Icon name="edit" size="sm" /><span className="text-xs">{t('common.edit', 'Edit')}</span></button>
      <button onClick={() => setDeleting(row)} className="table-action table-action-danger"><Icon name="trash" size="sm" /><span className="text-xs">{t('common.delete', 'Delete')}</span></button>
    </div> },
  ]
  const tableColumns = columns
    .filter(column => column.key !== 'actions' || true)
    .map(column => ({
      key: column.key,
      label: column.header as ReactNode,
      sortable: column.sortable,
      render: (row: Channel) => column.render(row),
    }))
  const statusFilterOptions = [
    { value: '', label: t('admin.channels.allStatus', 'All Status') },
    { value: 'active', label: t('admin.channels.statusActive', 'Active') },
    { value: 'disabled', label: t('admin.channels.statusDisabled', 'Disabled') },
  ]
  const statusEditOptions = [
    { value: 'active', label: t('admin.channels.statusActive', 'Active') },
    { value: 'disabled', label: t('admin.channels.statusDisabled', 'Disabled') },
  ]
  const billingModelSourceOptions = [
    { value: 'channel_mapped', label: t('admin.channels.form.billingModelSourceChannelMapped', 'Bill by channel-mapped model') },
    { value: 'requested', label: t('admin.channels.form.billingModelSourceRequested', 'Bill by requested model') },
    { value: 'upstream', label: t('admin.channels.form.billingModelSourceUpstream', 'Bill by final upstream model') },
    { value: 'response_model', label: t('admin.channels.form.billingModelSourceResponse', 'Bill by upstream response model') },
  ]
  const platformOrder = ['composite', ...GROUP_PLATFORM_OPTIONS.map(option => String(option.value)).filter(value => value !== 'composite')]
  const platformLabelOf = (p: string) => t('admin.groups.platforms.' + p, platformLabel(p))
  const togglePlatform = (p: string) => {
    setEnabledPlatforms(current => current.includes(p) ? current.filter(item => item !== p) : [...current, p])
    if (activeTab === p) setActiveTab('basic')
  }
  const platformGroups = (p: string) => (groups.data ?? []).filter(group => group.platform === p)
  const platformPricing = (p: string) => (draft?.model_pricing ?? []).filter(entry => entry.platform === p)
  const updatePlatformPricing = (p: string, next: typeof draft extends null ? never : any[]) => {
    if (!draft) return
    const others = draft.model_pricing.filter(entry => entry.platform !== p)
    updateDraft({ model_pricing: [...others, ...next.map((entry: any) => ({ ...entry, platform: p }))] })
  }
  return <div className="table-page-layout workspace-page">
    <div className="layout-section-fixed workspace-fixed">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
        <div className="filter-bar flex-1">
          <div className="filter-field filter-field--search relative">
            <Icon name="search" size="md" className="absolute left-3 top-1/2 -translate-y-1/2 surface-muted" />
            <input value={search} type="text" placeholder={t('admin.channels.searchChannels', 'Search channels...')}
              className="input pl-10" onChange={event => setSearch(event.target.value)} />
          </div>
          <div className="filter-field">
            <Select value={status} options={statusFilterOptions} placeholder={t('admin.channels.allStatus', 'All Status')} ariaLabel={t('admin.channels.allStatus', 'All Status')}
              onChange={value => { setStatus(String(value)); pagination.setPage(1) }} />
          </div>
        </div>
        <div className="flex w-full flex-shrink-0 flex-wrap items-center justify-end gap-3 lg:w-auto">
          <button onClick={() => void channels.refetch()} disabled={channels.isFetching} className="btn btn-secondary" title={t('common.refresh', 'Refresh')}>
            <Icon name="refresh" size="md" className={channels.isFetching ? 'animate-spin' : ''} />
          </button>
          <button onClick={() => openEditor(null)} className="btn btn-primary">
            <Icon name="plus" size="md" className="mr-2" />
            {t('admin.channels.createChannel', 'Create Channel')}
          </button>
        </div>
      </div>
    </div>
    <div className="layout-section-scrollable workspace-scroll">
      <div className="card table-scroll-container workspace-shell workspace-table-card">
        <RecordDataTable<Channel>
          columns={tableColumns}
          data={channels.data?.items ?? []}
          loading={channels.isLoading}
          rowKey="id"
          serverSideSort
          defaultSortKey="created_at"
          defaultSortOrder="desc"
          onSortChange={(key, order) => { setSort({ key, order }); pagination.setPage(1) }}
          emptyState={<EmptyState title={t('admin.channels.noChannelsYet', 'No Channels Yet')} description={t('admin.channels.createFirstChannel', 'Create your first channel to manage model pricing')} action={<Button onClick={() => openEditor(null)}>{t('admin.channels.createChannel', 'Create Channel')}</Button>} />}
        />
        {channels.error && <p role="alert" className="p-3 text-red-600">{(channels.error as Error).message}</p>}
      </div>
    </div>
    {(channels.data?.total ?? 0) > 0 ? <div className="layout-section-fixed table-page-pagination workspace-fixed">
      <RecordPagination total={channels.data?.total ?? 0} page={pagination.page} pageSize={pagination.pageSize}
        onPageChange={next => pagination.setPagination(next, pagination.pageSize)}
        onPageSizeChange={size => pagination.setPagination(1, size)} />
    </div> : null}
    <Dialog open={!!draft} onClose={() => { if (!save.isPending) { setDraft(null); setEditing(null) } }}
      title={editing ? t('admin.channels.editChannel', 'Edit Channel') : t('admin.channels.createChannel', 'Create Channel')} width="extra-wide"
      footer={<div className="flex justify-end gap-3">
        <button onClick={() => { if (!save.isPending) { setDraft(null); setEditing(null) } }} type="button" className="btn btn-secondary">{t('common.cancel', 'Cancel')}</button>
        <button type="submit" form="channel-form" disabled={save.isPending} className="btn btn-primary">{save.isPending ? t('common.submitting', 'Submitting...') : editing ? t('common.update', 'Update') : t('common.create', 'Create')}</button>
      </div>}>
      {draft && <div className="channel-dialog-body">
        <div className="card-tabs flex-shrink-0" role="tablist" aria-label={t('admin.channels.form.basicSettings')}>
          <button type="button" role="tab" onClick={() => setActiveTab('basic')} className="card-tab" aria-selected={activeTab === 'basic'}>{t('admin.channels.form.basicSettings')}</button>
          {enabledPlatforms.map(platform => <button key={platform} type="button" role="tab" onClick={() => setActiveTab(platform)} className="card-tab group" aria-selected={activeTab === platform}>
            <PlatformIcon platform={platform} size="xs" /><span className={platformTextClass(platform)}>{platformLabelOf(platform)}</span>
          </button>)}
        </div>
        <form id="channel-form" onSubmit={event => { event.preventDefault(); submit() }} className="flex-1 overflow-y-auto pt-4">
          <div style={{ display: activeTab === 'basic' ? undefined : 'none' }} className="space-y-5">
            <div>
              <label className="input-label">{t('admin.channels.form.name', 'Name')} <span className="text-red-500">*</span></label>
              <input value={draft.name} type="text" required className="input" placeholder={t('admin.channels.form.namePlaceholder', 'Enter channel name')} onChange={event => updateDraft({ name: event.target.value })} />
            </div>
            <div>
              <label className="input-label">{t('admin.channels.form.description', 'Description')}</label>
              <textarea value={draft.description} rows={2} className="input" placeholder={t('admin.channels.form.descriptionPlaceholder', 'Optional description')} onChange={event => updateDraft({ description: event.target.value })} />
            </div>
            {editing ? <div>
              <label className="input-label">{t('admin.channels.form.status', 'Status')}</label>
              <Select value={draft.status} options={statusEditOptions} onChange={value => updateDraft({ status: String(value) as Channel['status'] })} />
            </div> : null}
            <div>
              <label className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" checked={draft.restrict_models} className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500" onChange={event => updateDraft({ restrict_models: event.target.checked })} />
                <span className="input-label mb-0">{t('admin.channels.form.restrictModels', 'Restrict Models')}</span>
              </label>
              <p className="ml-6 mt-1 text-xs surface-muted">{t('admin.channels.form.restrictModelsHint', 'Require channel, system, or platform fallback pricing. Group and account rules still control model access.')}</p>
            </div>
            <div>
              <label className="input-label">{t('admin.channels.form.billingModelSource', 'Billing Basis')}</label>
              <Select value={draft.billing_model_source} options={billingModelSourceOptions} onChange={value => updateDraft({ billing_model_source: String(value) as Channel['billing_model_source'] })} />
              <p className="mt-1 text-xs surface-muted">{t('admin.channels.form.billingModelSourceHint', 'Controls which model name is used for pricing lookup')}</p>
            </div>
            <div className="space-y-3">
              <label className="input-label mb-0">{t('admin.channels.form.platformConfig')}</label>
              <div className="flex flex-wrap gap-2">
                {platformOrder.map(p => <label key={p} className={'inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm transition-colors ' + (enabledPlatforms.includes(p) ? 'border-primary-300 bg-primary-50/[0.15] dark:border-primary-700 dark:bg-primary-900/20' : 'border-[var(--surface-edge)] hover:surface-hover dark:hover:surface-hover')}>
                  <input type="checkbox" checked={enabledPlatforms.includes(p)} className="h-3.5 w-3.5 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500" onChange={() => togglePlatform(p)} />
                  <PlatformIcon platform={p} size="xs" />
                  <span className={platformTextClass(p)}>{platformLabelOf(p)}</span>
                </label>)}
              </div>
            </div>
            <div className="border-t border-[var(--surface-edge)] pt-4">
              <div className="flex items-center justify-between">
                <div>
                  <label className="text-sm font-medium surface-muted">{t('admin.channels.form.applyPricingToAccountStats')}</label>
                  <p className="mt-0.5 text-xs surface-muted">{t('admin.channels.form.applyPricingToAccountStatsDesc')}</p>
                </div>
                <Switch label={t('admin.channels.form.applyPricingToAccountStats')} checked={draft.apply_pricing_to_account_stats} onChange={apply_pricing_to_account_stats => updateDraft({ apply_pricing_to_account_stats })} />
              </div>
            </div>
          </div>
          {enabledPlatforms.map(platform => <div key={platform} style={{ display: activeTab === platform ? undefined : 'none' }} className="space-y-4">
            {platform === 'composite' ? <p className="input-hint">{t('nativeAccess.channelHint')}</p> : null}
            <div>
              <label className="input-label text-xs">
                {t('admin.channels.form.groups', 'Associated Groups')} <span className="text-red-500">*</span>
                {draft.group_ids.filter(id => platformGroups(platform).some(group => group.id === id)).length > 0 ? <span className="ml-1 font-normal surface-muted">({draft.group_ids.filter(id => platformGroups(platform).some(group => group.id === id)).length})</span> : null}
              </label>
              <div className="max-h-40 overflow-auto rounded-lg border border-[var(--surface-edge)] p-2 surface-inset">
                {platformGroups(platform).length === 0 ? <div className="py-2 text-center text-xs surface-muted">{t('admin.channels.form.noGroupsAvailable', 'No groups available')}</div>
                  : <div className="flex flex-wrap gap-1">
                    {platformGroups(platform).map(group => <label key={group.id} className={'inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--surface-edge)] px-2 py-1 text-xs transition-colors hover:surface-hover ' + (draft.group_ids.includes(group.id) ? 'border-primary-300 bg-primary-50/[0.15] dark:border-primary-700 dark:bg-primary-900/20' : '')}>
                      <input type="checkbox" checked={draft.group_ids.includes(group.id)} className="h-3 w-3 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        onChange={event => updateDraft({ group_ids: event.target.checked ? [...draft.group_ids, group.id] : draft.group_ids.filter(id => id !== group.id) })} />
                      <span className={'font-medium ' + platformTextClass(group.platform)}>{group.name}</span>
                      <span className={'rounded-md px-1 py-0 text-[10px] ' + (platformBadgeLightClass(group.platform))}>{group.rate_multiplier}x</span>
                      <span className="text-[10px] surface-muted">{group.account_count || 0}</span>
                    </label>)}
                  </div>}
              </div>
            </div>
            {platform !== 'composite' ? <>
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="input-label mb-0 text-xs">{t('admin.channels.form.modelMapping', 'Model Mapping')}</label>
                  <button type="button" onClick={() => updateDraft({ model_mapping: { ...draft.model_mapping, [platform]: { ...(draft.model_mapping[platform] ?? {}), '': '' } } })} className="text-xs text-primary-600 hover:text-primary-700 surface-control">+ {t('common.add', 'Add')}</button>
                </div>
                {Object.keys(draft.model_mapping[platform] ?? {}).length === 0 ? <div className="rounded border border-dashed border-[var(--surface-edge)] p-2 text-center text-xs surface-muted">{t('admin.channels.form.noMappingRules', 'No mapping rules. Click "Add" to create one.')}</div>
                  : <div className="space-y-1">{Object.entries(draft.model_mapping[platform] ?? {}).map(([src, dst]) => <div key={src} className="flex items-center gap-2">
                    <input defaultValue={src} type="text" className={'input flex-1 text-xs ' + platformTextClass(platform)} placeholder={t('admin.channels.form.mappingSource', 'Source model')} onBlur={event => { const next = { ...(draft.model_mapping[platform] ?? {}) }; const val = event.target.value; delete next[src]; next[val] = dst; updateDraft({ model_mapping: { ...draft.model_mapping, [platform]: next } }) }} />
                    <span className="text-xs surface-muted">→</span>
                    <input value={dst} type="text" className={'input flex-1 text-xs ' + platformTextClass(platform)} placeholder={t('admin.channels.form.mappingTarget', 'Target model')} onChange={event => updateDraft({ model_mapping: { ...draft.model_mapping, [platform]: { ...(draft.model_mapping[platform] ?? {}), [src]: event.target.value } } })} />
                    <button type="button" onClick={() => { const next = { ...(draft.model_mapping[platform] ?? {}) }; delete next[src]; updateDraft({ model_mapping: { ...draft.model_mapping, [platform]: next } }) }} className="rounded p-0.5 hover:text-red-500 surface-control surface-muted"><Icon name="trash" size="sm" /></button>
                  </div>)}</div>}
              </div>
              <ChannelPricingEditor value={platformPricing(platform)} platform={platform} onChange={next => updatePlatformPricing(platform, next)} />
              <section className="space-y-3">
                <SectionTitle title={t('adminConsole.accountStatisticsPricing', { defaultValue: 'Account statistics pricing' })} description="Independent rules applied to account statistics; channel prices remain unchanged." />
                <div className="flex items-center gap-2"><Switch label={t('adminConsole.applyPricingToAccountStatistics', { defaultValue: 'Apply pricing to account statistics' })} checked={draft.apply_pricing_to_account_stats} onChange={apply_pricing_to_account_stats => updateDraft({ apply_pricing_to_account_stats })} />{t('adminConsole.applyPricingToAccountStatistics', { defaultValue: 'Apply pricing to account statistics' })}</div>
                {draft.account_stats_pricing_rules.map((rule, index) => <AccountStatsRuleEditor key={rule.id ?? `rule-${index}`} rule={rule} onChange={next => updateDraft({ account_stats_pricing_rules: draft.account_stats_pricing_rules.map((entry, position) => position === index ? next : entry) })} onRemove={() => updateDraft({ account_stats_pricing_rules: draft.account_stats_pricing_rules.filter((_, position) => position !== index) })} />)}
                <Button variant="secondary" size="sm" onClick={() => updateDraft({ account_stats_pricing_rules: [...draft.account_stats_pricing_rules, { name: '', group_ids: [], account_ids: [], pricing: [emptyPricing(platform)] }] })}>{t('adminConsole.addAccountStatisticsRule', { defaultValue: 'Add account statistics rule' })}</Button>
              </section>
              <FeaturesConfigEditor value={draft.features_config} platforms={enabledPlatforms} onChange={features_config => updateDraft({ features_config })} />
            </> : null}
          </div>)}
          {error && <p role="alert" className="mt-3 text-red-600">{error}</p>}
        </form>
      </div>}
    </Dialog>
    <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} title={t('adminConsole.deleteChannel', { defaultValue: 'Delete channel' })} message={`Delete ${deleting?.name ?? 'channel'}?`} danger confirmText="Delete" loading={remove.isPending} onConfirm={() => deleting && remove.mutate(deleting)} />
  </div>
}

function AccountStatsRuleEditor({ rule, onChange, onRemove }: { rule: AccountStatsPricingRule; onChange: (rule: AccountStatsPricingRule) => void; onRemove: () => void }) {
  const { t } = useTranslation()
  return <fieldset className="space-y-4 rounded-lg border border-[var(--surface-edge)] p-4"><div className="flex items-center justify-between"><legend className="text-sm font-medium">{t('adminConsole.accountStatisticsRule', { defaultValue: 'Account statistics rule' })}</legend><Button variant="ghost" size="sm" onClick={onRemove}>{t('admin.accounts.opencodeGo.protocolRules.remove', { defaultValue: 'Remove rule' })}</Button></div><Input label={t('adminConsole.ruleName', { defaultValue: 'Rule name' })} value={rule.name} onChange={name => onChange({ ...rule, name })} /><IdListField label={t('adminConsole.groupIds', { defaultValue: 'Group IDs' })} value={rule.group_ids} onChange={group_ids => onChange({ ...rule, group_ids })} /><RemoteAccountPicker label={t('adminConsole.ruleAccounts', { defaultValue: 'Rule accounts' })} value={rule.account_ids} onChange={account_ids => onChange({ ...rule, account_ids })} hint="Search the complete remote account directory; selected IDs are resolved to names as they are chosen." /><ChannelPricingEditor value={rule.pricing} onChange={pricing => onChange({ ...rule, pricing })} /></fieldset>
}
