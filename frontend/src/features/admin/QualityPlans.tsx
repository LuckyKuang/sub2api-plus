import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { QualityPlan } from '@/api/admin/qualityInspection'
import { ActionMenu } from '@/components/common/ActionMenu'
import { Icon } from '@/components/common/Icon'
import { PlatformIcon } from '@/components/common/PlatformIcon'
import { Pagination } from '@/components/common/Pagination'
import { EmptyState } from '@/components/common/primitives'

interface Props {
  plans: QualityPlan[]
  selectedId: number | null
  loading: boolean
  enabled: boolean
  busy: boolean
  readOnly: boolean
  error?: string
  onRefresh(): void
  onEdit(plan: QualityPlan | null): void
  onHistory(plan: QualityPlan): void
  onRun(plan: QualityPlan): void
  onRemove(plan: QualityPlan): void
}

export function QualityHeader({ loading, enabled, onRefresh, onEdit, readOnly }: Props) {
  const { t } = useTranslation()
  return <header className="workspace-fixed card p-5 sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="flex items-center gap-2.5 text-xl font-semibold tracking-tight text-gray-900 dark:text-white">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-500/15 text-primary-600 dark:text-primary-400"><Icon name="shield" /></span>
          <span className="truncate">{t('admin.qualityInspection.title')}</span>
        </h1>
        <p className="mt-1.5 text-sm surface-muted">{t('admin.qualityInspection.subtitle')}</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <button type="button" className="btn btn-secondary" disabled={loading} onClick={onRefresh}>
          <Icon name="refresh" className={loading ? 'animate-spin' : ''} /><span>{t('admin.qualityInspection.refresh')}</span>
        </button>
        <NewPlan disabled={!enabled || loading || readOnly} onClick={() => onEdit(null)} />
      </div>
    </div>
    {!loading && !enabled && <div className="surface-subcard mt-4 flex flex-wrap items-center justify-between gap-3 border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-sm text-amber-800 dark:text-amber-200" role="status">
      <div className="flex min-w-0 items-start gap-2">
        <Icon name="exclamationTriangle" className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
        <span>{t('admin.qualityInspection.disabledHint', { defaultValue: 'Quality inspection is disabled in settings.' })}</span>
      </div>
      <a href="/admin/settings" className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-amber-800 hover:underline dark:text-amber-200">
        <span>{t('admin.qualityInspection.settingsLink')}</span><Icon name="arrowRight" size="xs" />
      </a>
    </div>}
    <div className="surface-subcard mt-3 flex items-start gap-2 px-3.5 py-2.5 text-xs surface-muted">
      <Icon name="infoCircle" className="mt-0.5 shrink-0 opacity-80" /><p className="leading-relaxed">{t('admin.qualityInspection.limitations')}</p>
    </div>
  </header>
}

function NewPlan({ disabled, onClick }: { disabled: boolean; onClick(): void }) {
  const { t } = useTranslation()
  return <button type="button" className="btn btn-primary" disabled={disabled} onClick={onClick}>
    <Icon name="plus" /><span>{t('admin.qualityInspection.newPlan', { defaultValue: 'Create plan' })}</span>
  </button>
}

export function QualityPlans({ plans, selectedId, loading, enabled, busy, readOnly, error, onEdit, onHistory, onRun, onRemove }: Props) {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const current = Math.max(1, Math.min(page, Math.ceil(plans.length / 10)))
  return <>
    {error && <div role="alert" className="card flex items-start gap-2.5 border-red-500/35 bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300">
      <Icon name="exclamationCircle" className="mt-0.5 shrink-0" /><span className="min-w-0 break-words">{error}</span>
    </div>}
    <div className="card min-w-0 overflow-hidden">
      {!plans.length && loading ? <div role="status" className="flex flex-col items-center justify-center gap-2 py-14 text-sm surface-muted">
        <Icon name="refresh" size="md" className="animate-spin opacity-70" /><span>{t('admin.qualityInspection.loading')}</span>
      </div> : !plans.length ? <EmptyState icon={<Icon name="shield" size="lg" className="empty-state-icon" />}
        title={t('admin.qualityInspection.empty')} description={t('admin.qualityInspection.emptyHint')}
        action={<NewPlan disabled={!enabled || loading || readOnly} onClick={() => onEdit(null)} />} /> : <>
        <div className="record-table-scroll overflow-x-auto">
          <table className="record-table w-full text-sm [&_th]:px-4 [&_th]:py-3 [&_td]:px-4 [&_td]:py-3">
            <thead><tr>{['plan', 'group', 'model', 'status', 'estimate', 'actions'].map(key =>
              <th key={key} className={'text-xs font-medium uppercase tracking-wider ' + (key === 'actions' ? 'text-right' : 'text-left')}>
                {t('admin.qualityInspection.' + key)}
              </th>)}</tr></thead>
            <tbody>{plans.slice((current - 1) * 10, current * 10).map(plan =>
              <tr key={plan.id} className={selectedId === plan.id ? 'table-row-selected' : ''}>
                <td><div className="font-medium text-gray-900 dark:text-white">{plan.name}</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs surface-muted">
                    <Icon name="clock" size="xs" className="opacity-75" />
                    {plan.schedule_enabled ? <span className="tabular-nums">{t('admin.qualityInspection.intervalUnit', { minutes: plan.interval_minutes })}</span> : <span>{t('admin.qualityInspection.manualOnly')}</span>}
                  </div>
                </td>
                <td><div className="flex items-center gap-2">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[var(--surface-edge)] bg-[var(--surface-soft)] surface-muted">
                    <PlatformIcon platform={plan.platform} />
                  </span>
                  <div className="min-w-0"><div className="truncate font-medium text-gray-900 dark:text-white">{plan.group_name}</div>
                    <div className="text-xs surface-muted">{plan.platform}</div></div>
                </div></td>
                <td><div className="flex flex-wrap items-center gap-1.5">
                  <code className="rounded border border-[var(--surface-edge)] bg-[var(--surface-soft)] px-1.5 py-0.5 font-mono text-xs text-gray-900 dark:text-white">{plan.model}</code>
                  <span className="badge badge-gray text-[11px]">{plan.effort}</span>
                </div></td>
                <td><div className="flex flex-wrap items-center gap-1.5">
                  <span className={'badge ' + (plan.enabled ? 'badge-success' : 'badge-gray')}>{t(plan.enabled ? 'admin.qualityInspection.enabled' : 'admin.qualityInspection.paused')}</span>
                  {plan.schedule_enabled && <span className="badge badge-primary text-[11px]">{t('admin.qualityInspection.schedule')}</span>}
                </div></td>
                <td><div className="font-medium tabular-nums text-gray-900 dark:text-white">{plan.estimated_requests}
                  <span className="ml-0.5 text-xs font-normal surface-muted">{t('admin.qualityInspection.requests')}</span></div>
                  <div className="mt-0.5 text-xs tabular-nums surface-muted">{t('admin.qualityInspection.accountsUnit', { count: plan.max_accounts })}</div>
                </td>
                <td className="text-right"><div className="flex items-center justify-end gap-1 whitespace-nowrap">
                  <button type="button" className="table-action" disabled={readOnly} onClick={() => onEdit(plan)}>
                    <Icon name="edit" /><span>{t('admin.qualityInspection.edit', { defaultValue: 'Edit' })}</span>
                  </button>
                  <button type="button" className={'table-action' + (selectedId === plan.id ? ' table-action-active' : '')} onClick={() => onHistory(plan)}>
                    <Icon name="clock" /><span>{t('admin.qualityInspection.history', { defaultValue: 'History' })}</span>
                  </button>
                  <ActionMenu label={t('common.more', { defaultValue: 'More' })} assistanceReadonly={readOnly} items={[
                    { key: 'run', label: t('admin.qualityInspection.run', { defaultValue: 'Run now' }), icon: <Icon name="play" />, mutates: true, disabled: !plan.enabled || busy },
                    { key: 'delete', label: t('admin.qualityInspection.remove', { defaultValue: 'Delete' }), icon: <Icon name="trash" />, tone: 'danger', mutates: true, disabled: busy },
                  ]} onSelect={key => { if (key === 'run') onRun(plan); else if (key === 'delete') onRemove(plan) }} />
                </div></td>
              </tr>)}</tbody>
          </table>
        </div>
        <div className="px-4 pb-3 sm:px-5">
          <Pagination page={current} pageSize={10} total={plans.length} disabled={loading} embedded showPageSizeSelector={false} onPageChange={setPage} />
        </div>
      </>}
    </div>
  </>
}
