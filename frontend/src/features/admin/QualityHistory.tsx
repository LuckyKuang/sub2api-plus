import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import * as api from '@/api/admin/qualityInspection'
import type { QualityPlan, QualityRun, QualityResult } from '@/api/admin/qualityInspection'
import { Icon } from '@/components/common/Icon'
import { PlatformIcon } from '@/components/common/PlatformIcon'
import { Pagination } from '@/components/common/Pagination'
import { EmptyState } from '@/components/common/primitives'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'
import { useAdminQuery } from './hooks'

function Status({ value }: { value: string }) {
  const { t } = useTranslation()
  const tone = value === 'pass' || value === 'completed' ? 'success' : value === 'fail' ? 'danger' : value === 'quota' || value === 'error' ? 'warning' : 'gray'
  return <span className={'badge badge-' + tone}>{t('admin.qualityInspection.statuses.' + value, { defaultValue: value })}</span>
}

function Artifact({ id, onClose }: { id: number; onClose(): void }) {
  const { t } = useTranslation()
  const preview = useAdminQuery(['quality-artifact', id], () => api.getQualityArtifactUrl(id))
  if (preview.error) return <p role="alert">{preview.error.message}</p>
  if (!preview.data) return null
  const title = t('admin.qualityInspection.artifact', { defaultValue: 'Artifact preview' })
  return <div className="surface-subcard overflow-hidden">
    <div className="flex items-center justify-between border-b border-[var(--surface-edge)] px-3.5 py-2.5">
      <h3 className="flex items-center gap-2 text-sm font-medium"><Icon name="eye" size="sm" />{title}</h3>
      <button type="button" className="table-action" onClick={onClose}><Icon name="x" size="sm" />{t('admin.qualityInspection.close')}</button>
    </div>
    <iframe title={title} src={preview.data.url} className="h-[420px] w-full bg-white" sandbox="allow-scripts" />
  </div>
}

function ComparedResult({ item }: { item: QualityResult }) {
  const { t } = useTranslation()
  const artifact = useAdminQuery(['quality-artifact', item.id], () => api.getQualityArtifactUrl(item.id), item.has_artifact)
  return <div className="surface-subcard overflow-hidden">
    <div className="flex items-center justify-between border-b border-[var(--surface-edge)] px-3 py-2 text-xs">
      <span className="font-medium">{item.question_id}<span className="ml-1 font-normal surface-muted">· {item.bank_version}</span></span>
      <Status value={item.status} />
    </div>
    {item.has_artifact && artifact.data ?
      <iframe title={t('admin.qualityInspection.artifact') + ' ' + item.question_id} src={artifact.data.url} className="h-[300px] w-full bg-white" sandbox="allow-scripts" /> :
      <pre className="max-h-[300px] overflow-auto whitespace-pre-wrap p-3 font-mono text-xs">{item.response?.slice(0, 2000)}</pre>}
  </div>
}

function Results({ run, plan, ids, toggle }: { run: QualityRun; plan: QualityPlan; ids: number[]; toggle(id: number): void }) {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const [preview, setPreview] = useState<number>()
  const details = useAdminQuery(['admin-quality-run', run.id], () => api.getQualityRun(run.id))
  const results = details.data?.results ?? []
  const label = t('admin.qualityInspection.compare', { defaultValue: 'Compare' })
  return <div className="min-w-0 space-y-3" data-testid="quality-results">
    <div className="surface-subcard flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <PlatformIcon platform={run.resolved_platform || plan.platform} />
        <span className="font-medium">{run.resolved_platform || '—'}</span><span className="surface-muted">/</span>
        <code className="rounded border border-[var(--surface-edge)] bg-[var(--surface-soft)] px-1.5 py-0.5 font-mono">{run.resolved_upstream_model || run.model}</code>
      </div>
      <span className="surface-muted">{run.message || t('admin.qualityInspection.statuses.' + run.status, { defaultValue: run.status })}</span>
    </div>
    {details.error && <p role="alert">{details.error.message}</p>}
    <div className="record-table-scroll overflow-x-auto">
      <table className="record-table record-table-compact w-full text-sm [&_th]:px-4 [&_th]:py-3 [&_td]:px-4 [&_td]:py-3">
        <thead><tr>{['question', 'verdict', 'answer', 'duration', 'compare'].map(key =>
          <th key={key} className="text-left text-xs font-medium uppercase tracking-wider">{t('admin.qualityInspection.' + key)}</th>)}</tr></thead>
        <tbody>{results.slice((page - 1) * 20, page * 20).map(item => {
          const checked = ids.includes(item.id)
          const badge = ['number', 'choice'].includes(item.kind) ? 'primary' : item.kind === 'json' ? 'purple' : item.kind === 'drawing' ? 'warning' : 'gray'
          return <tr key={item.id}>
            <td><div className="font-medium">{item.question_id}</div><span className={'badge mt-1 text-[11px] badge-' + badge}>{t('admin.qualityInspection.kinds.' + item.kind, { defaultValue: item.kind })}</span></td>
            <td><Status value={item.status} /></td>
            <td className="max-w-sm break-words text-xs">
              {item.answer ? <span className="font-medium">{item.answer}</span> : item.error_code ? <code className="text-red-600">{item.error_code}</code> : '—'}
              <div className="mt-1 surface-muted">{t('admin.qualityInspection.expected')}: {item.expected || '—'}</div>
              {item.response && <details className="mt-2">
                <summary className="cursor-pointer font-medium text-primary-600 hover:underline dark:text-primary-400">{t('admin.qualityInspection.rawResponse')}</summary>
                <pre className="surface-subcard mt-1.5 max-h-60 overflow-auto whitespace-pre-wrap break-words p-2.5 font-mono text-[11px]">{item.response}</pre>
              </details>}
            </td>
            <td className="whitespace-nowrap text-xs tabular-nums">{item.duration_ms == null ? '—' : <NumberFlowValue value={item.duration_ms} suffix=" ms" locales="en-US" />}</td>
            <td><div className="flex items-center gap-2 text-xs">
              <input type="checkbox" aria-label={label + ' ' + item.question_id} checked={checked} disabled={!checked && ids.length >= 4}
                className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500 dark:border-dark-600" onChange={() => toggle(item.id)} />
              {item.has_artifact && <button type="button" className="table-action" onClick={() => setPreview(item.id)}>
                <Icon name="eye" size="sm" />{t('admin.qualityInspection.viewArtifact', { defaultValue: 'View artifact' })}
              </button>}
            </div></td>
          </tr>
        })}
          {!results.length && <tr><td colSpan={5} className="py-6 text-center surface-muted">{t(details.isLoading ? 'admin.qualityInspection.loading' : 'admin.qualityInspection.noResults')}</td></tr>}
        </tbody>
      </table>
    </div>
    <Pagination page={page} pageSize={20} total={results.length} disabled={details.isLoading} embedded showPageSizeSelector={false} onPageChange={setPage} />
    {preview != null && <Artifact id={preview} onClose={() => setPreview(undefined)} />}
  </div>
}

export function QualityHistory({ plan, onClose }: { plan: QualityPlan; onClose(): void }) {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<number>()
  const [ids, setIds] = useState<number[]>([])
  const [compareIds, setCompareIds] = useState<number[]>([])
  const history = useAdminQuery(['admin-quality-runs', plan.id], () => api.listQualityRuns(plan.id))
  const runs = history.data ?? []
  const active = runs.find(run => run.id === selected) ?? runs[0]
  const compare = useAdminQuery(['quality-compare', plan.id, compareIds], () => api.compareQualityResults(compareIds), compareIds.length >= 2)
  const toggle = (id: number) => {
    setCompareIds([])
    setIds(current => current.includes(id) ? current.filter(value => value !== id) : current.length < 4 ? [...current, id] : current)
  }
  return <section className="card min-w-0" data-testid="quality-history">
    <div className="section-head items-center">
      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--surface-edge)] bg-[var(--surface-soft)] surface-muted"><PlatformIcon platform={plan.platform} /></span>
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold">{t('admin.qualityInspection.history', { defaultValue: 'History' })} · {plan.name}</h2>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs surface-muted">{plan.group_name} · <code>{plan.model}</code></div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button type="button" className="btn btn-secondary" disabled={ids.length < 2 || compare.isFetching} onClick={() => setCompareIds(ids)}>
          <Icon name="chart" size="sm" />{t('admin.qualityInspection.compare', { defaultValue: 'Compare' })} ({ids.length})
        </button>
        <button type="button" className="btn btn-secondary" onClick={onClose}><Icon name="x" size="sm" />{t('admin.qualityInspection.close')}</button>
      </div>
    </div>
    <div className="section-body space-y-4">
    {history.error && <p role="alert">{history.error.message}</p>}
    <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
      <div className="min-w-0 space-y-2" data-testid="quality-rounds">
        {runs.slice((page - 1) * 10, page * 10).map(run => <button type="button" key={run.id} aria-pressed={active?.id === run.id}
          className={'surface-subcard-interactive w-full p-3 text-left text-sm' + (active?.id === run.id ? ' border-primary-500 bg-primary-500/10 ring-1 ring-primary-500/30' : '')}
          onClick={() => setSelected(run.id)}>
          <span className="flex items-center justify-between gap-2">
            <Status value={String(run.stats?.verdict ?? run.status)} />
            <span className="text-xs tabular-nums surface-muted">{run.started_at ? new Date(run.started_at).toLocaleString() : '—'}</span>
          </span>
          <span className="mt-2 flex items-center justify-between gap-2 text-xs surface-muted">
            <span>{t('admin.qualityInspection.' + run.trigger, { defaultValue: run.trigger })}</span>
            <span className="tabular-nums"><NumberFlowValue value={run.request_count} suffix={' ' + t('admin.qualityInspection.requests', { defaultValue: 'requests' })} locales="en-US" /></span>
          </span>
        </button>)}
        {history.isLoading ? <p role="status">{t('admin.qualityInspection.loading')}</p> : !runs.length ?
          <EmptyState size="sm" title={t('admin.qualityInspection.noRuns')} /> :
          <Pagination page={page} pageSize={10} total={runs.length} disabled={history.isFetching} embedded showPageSizeSelector={false} onPageChange={setPage} />}
      </div>
      {active && <Results key={active.id} plan={plan} run={active} ids={ids} toggle={toggle} />}
    </div>
    {compare.error && <p role="alert">{compare.error.message}</p>}
    {compareIds.length >= 2 && !!compare.data?.length && <div className="space-y-3">
      <h3 className="text-sm font-medium">{t('admin.qualityInspection.compareResult')}</h3>
      <div className="grid gap-3 md:grid-cols-2">{compare.data.map(item => <ComparedResult key={item.id} item={item} />)}</div>
    </div>}
    </div>
  </section>
}
