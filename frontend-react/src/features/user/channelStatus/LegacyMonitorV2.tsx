import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { getChannelMonitorRefreshIntervalSeconds, isChannelMonitorThroughputHidden, isChannelMonitorUserRankingHidden } from '@/utils/featureFlags'
import { getDimensions, getSnapshot, getMatrix, getModels, getErrors, getUsers, type MonitorFilter, type MonitorRange, type MonitorModelRow, type MonitorUserRow, type MonitorErrorRow } from '@/api/channelMonitorV2'
import { Badge, Button } from '@/components/common/primitives'
import { Popover } from '@/components/common/overlay'
import { FeatureSelect, QueryError, SectionCard, TableEmpty, TableLoading, formatDate } from '@/features/user/components/UserUI'
import { usePolling, userQueryKey } from '@/features/user/hooks/useUserData'
import { PulseMatrix, type HealthMode, type MatrixViewState } from '@/features/user/components/PulseMatrix'

const ranges: MonitorRange[] = ['90m', '24h', '7d', '30d']
const groupModes = ['platform', 'platform_group', 'platform_model', 'platform_group_model'] as const
type GroupMode = typeof groupModes[number]
function csv(value: string | null) { return value ? value.split(',').filter(Boolean) : [] }
function monitorStorageKey(dimensionKey: string) { return `channel-monitor-v2-viewport:${JSON.stringify(userQueryKey('monitor-v2-viewport', dimensionKey))}` }
function readMatrixView(dimensionKey: string): MatrixViewState | undefined {
  try { const value = JSON.parse(localStorage.getItem(monitorStorageKey(dimensionKey)) || '') as MatrixViewState; return value?.domainKey === dimensionKey ? value : undefined } catch { return undefined }
}
const ms = (value?: number | null) => value == null ? '-' : value >= 1000 ? `${(value / 1000).toFixed(1)}s` : `${Math.round(value)}ms`
const percent = (value?: number | null) => value == null ? '-' : `${(value * 100).toFixed(2)}%`
function latencyDetail(metric: { avg_ms?: number | null; p50_ms?: number | null; p90_ms?: number | null; p95_ms?: number | null }) { return [metric.avg_ms != null ? `AVG ${ms(metric.avg_ms)}` : '', metric.p50_ms != null ? `P50 ${ms(metric.p50_ms)}` : '', metric.p90_ms != null ? `P90 ${ms(metric.p90_ms)}` : metric.p95_ms != null ? `P95 ${ms(metric.p95_ms)}` : ''].filter(Boolean).join(' · ') || '-' }

/** Available when the deployment switches the user monitor mode to v2; functional fallback until the v2 feature components are fully ported. */
export default function LegacyMonitorV2() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const [range, setRange] = useState<MonitorRange>(() => ranges.includes(params.get('range') as MonitorRange) ? params.get('range') as MonitorRange : '90m')
  const [platforms, setPlatforms] = useState<string[]>(() => csv(params.get('platform')))
  const [groupIds, setGroupIds] = useState<number[]>(() => csv(params.get('group')).map(Number).filter(id => Number.isInteger(id) && id > 0))
  const [models, setModels] = useState<string[]>(() => csv(params.get('model')))
  const [groupBy, setGroupBy] = useState<GroupMode>(() => groupModes.includes(params.get('group_by') as GroupMode) ? params.get('group_by') as GroupMode : 'platform_group')
  const [healthMode, setHealthMode] = useState<HealthMode>(() => ['overall', 'success', 'ttft', 'cache'].includes(params.get('health_mode') || '') ? params.get('health_mode') as HealthMode : 'overall')
  const [trendView, setTrendView] = useState<'pulse' | 'line'>(() => params.get('trend_view') === 'line' ? 'line' : 'pulse')
  const [tab, setTab] = useState<'overview' | 'models' | 'errors' | 'users'>(() => ['models', 'errors', 'users'].includes(params.get('tab') || '') ? params.get('tab') as 'models' | 'errors' | 'users' : 'overview')
  const [expandedErrors, setExpandedErrors] = useState<Set<string>>(new Set())
  const [matrixPayload, setMatrixPayload] = useState<{ data: NonNullable<Awaited<ReturnType<typeof getMatrix>>>; filter: MonitorFilter; groupBy: GroupMode } | null>(null)
  const [matrixDimensionKey, setMatrixDimensionKey] = useState('')
  const [matrixView, setMatrixView] = useState<MatrixViewState | undefined>()
  const queryText = params.toString()
  useEffect(() => {
    const next = new URLSearchParams(queryText)
    setRange(ranges.includes(next.get('range') as MonitorRange) ? next.get('range') as MonitorRange : '90m')
    setPlatforms(csv(next.get('platform'))); setGroupIds(csv(next.get('group')).map(Number).filter(id => Number.isInteger(id) && id > 0)); setModels(csv(next.get('model')))
    setGroupBy(groupModes.includes(next.get('group_by') as GroupMode) ? next.get('group_by') as GroupMode : 'platform_group')
    setHealthMode(['overall', 'success', 'ttft', 'cache'].includes(next.get('health_mode') || '') ? next.get('health_mode') as HealthMode : 'overall')
    setTrendView(next.get('trend_view') === 'line' ? 'line' : 'pulse')
    const nextTab = next.get('tab'); setTab(nextTab === 'models' || nextTab === 'errors' || (nextTab === 'users' && !isChannelMonitorUserRankingHidden()) ? nextTab : 'overview')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryText])
  useEffect(() => {
    const next = new URLSearchParams()
    next.set('range', range); if (platforms.length) next.set('platform', platforms.join(',')); if (groupIds.length) next.set('group', groupIds.join(',')); if (models.length) next.set('model', models.join(','))
    next.set('group_by', groupBy); next.set('health_mode', healthMode); if (trendView === 'line') next.set('trend_view', 'line'); if (tab !== 'overview') next.set('tab', tab)
    if (next.toString() !== queryText) setParams(next, { replace: true })
  }, [range, platforms, groupIds, models, groupBy, healthMode, trendView, tab, queryText, setParams])
  const filter: MonitorFilter = { range, platforms, groupIds, models }
  const dimensions = useQuery({ queryKey: userQueryKey('monitor-v2-dimensions', range), queryFn: ({ signal }) => getDimensions({ range, platforms: [], groupIds: [], models: [] }, false, signal) })
  const snapshot = useQuery({ queryKey: userQueryKey('monitor-v2-snapshot', filter), queryFn: ({ signal }) => getSnapshot(filter, false, signal) })
  const matrix = useQuery({ queryKey: userQueryKey('monitor-v2-matrix', filter, groupBy), queryFn: ({ signal }) => getMatrix(filter, groupBy, false, signal), enabled: tab === 'overview' })
  const modelRows = useQuery({ queryKey: userQueryKey('monitor-v2-models', filter), queryFn: ({ signal }) => getModels(filter, false, signal), enabled: tab === 'models' })
  const errors = useQuery({ queryKey: userQueryKey('monitor-v2-errors', filter), queryFn: ({ signal }) => getErrors(filter, false, signal), enabled: tab === 'errors' })
  const users = useQuery({ queryKey: userQueryKey('monitor-v2-users', filter), queryFn: ({ signal }) => getUsers(filter, false, signal), enabled: tab === 'users' })
  useEffect(() => {
    if (!matrix.data || !matrix.isSuccess) return
    const dimensionKey = JSON.stringify([filter.range, [...filter.platforms].sort(), [...filter.groupIds].sort((a, b) => a - b), [...filter.models].sort(), groupBy])
    setMatrixPayload({ data: matrix.data, filter, groupBy }); setMatrixDimensionKey(dimensionKey)
    setMatrixView(readMatrixView(dimensionKey))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matrix.data, matrix.isSuccess])
  const saveMatrixView = useCallback((state: MatrixViewState) => {
    setMatrixView(state)
    try { localStorage.setItem(monitorStorageKey(state.domainKey), JSON.stringify(state)) } catch { /* storage is optional */ }
  }, [])
  usePolling(true, () => void snapshot.refetch(), getChannelMonitorRefreshIntervalSeconds() * 1000)
  usePolling(tab === 'overview', () => void matrix.refetch(), getChannelMonitorRefreshIntervalSeconds() * 1000)
  const hideThroughput = isChannelMonitorThroughputHidden()
  const rows = (matrixPayload?.data.items ?? []).filter(row => !['platform_group', 'platform_group_model'].includes(matrixPayload?.data.group_by || '') || (row.group_id != null && row.group_id > 0))
  const bootstrap = snapshot.data?.coverage.bootstrap
  const bootstrapPercent = Math.max(0, Math.min(100, Math.round(bootstrap?.progress_percent || 0)))
  const groupOptions = (dimensions.data?.groups ?? []).filter(item => !platforms.length || !item.platform || platforms.includes(item.platform))
  const modelOptions = (dimensions.data?.models ?? []).filter(item => !platforms.length || !item.platform || platforms.includes(item.platform))
  const setPlatformFilter = (next: string[]) => {
    setPlatforms(next)
    if (next.length && dimensions.data) {
      const allowedGroups = new Set((dimensions.data.groups ?? []).filter(item => !item.platform || next.includes(item.platform)).map(item => item.id)); setGroupIds(current => current.filter(id => allowedGroups.has(id)))
      const allowedModels = new Set((dimensions.data.models ?? []).filter(item => !item.platform || next.includes(item.platform)).map(item => item.value)); setModels(current => current.filter(model => allowedModels.has(model)))
    }
  }
  return <div className="workspace-page space-y-4">
    <SectionCard title={t('channelMonitorV2.title')} description={<span>{snapshot.data?.coverage.data_through ? t('channelMonitorV2.updatedTo', { time: formatDate(snapshot.data.coverage.data_through) }) : t('common.loading')}{snapshot.data && !snapshot.data.coverage.coverage_complete && <Badge tone="warning" className="ml-2">{t('channelMonitorV2.partialCoverage')}</Badge>}</span>} actions={<Button variant="secondary" loading={snapshot.isFetching} onClick={() => void snapshot.refetch()}>{t('common.refresh')}</Button>}>
      {bootstrap?.active && <div role="status" className="mb-3 rounded-lg bg-blue-500/10 p-3"><p className="text-sm font-medium">{t('channelMonitorV2.bootstrap.title')}</p><p className="text-xs surface-muted">{t('channelMonitorV2.bootstrap.description')}</p><div className="mt-2 h-1.5 rounded-full surface-inset"><div className="h-full rounded-full bg-blue-500" style={{ width: `${bootstrapPercent}%` }} /></div></div>}
      <div className="filter-bar"><div className="filter-field"><FeatureSelect label={t('channelMonitorV2.timeRange')} value={range} onChange={value => setRange(value as MonitorRange)} options={(['90m', '24h', '7d', '30d'] as const).map(value => ({ value, label: t(`channelMonitorV2.ranges.${value}`) }))} /></div><MultiFilter label={t('channelMonitorV2.filters.platform')} options={(dimensions.data?.platforms ?? []).map(item => ({ value: item.value, label: item.label }))} selected={platforms} onChange={setPlatformFilter} /><MultiFilter label={t('channelMonitorV2.filters.group')} options={groupOptions.map(item => ({ value: item.id, label: item.platform ? `${item.platform} / ${item.name}` : item.name }))} selected={groupIds} onChange={setGroupIds} /><MultiFilter label={t('channelMonitorV2.filters.model')} options={modelOptions.map(item => ({ value: item.value, label: item.platform && !item.label.includes(item.platform) ? `${item.platform} / ${item.label}` : item.label }))} selected={models} onChange={setModels} /><div className="filter-actions"><Button variant="secondary" onClick={() => { setPlatforms([]); setGroupIds([]); setModels([]) }}>{t('channelMonitorV2.clearFilters')}</Button></div></div>
    </SectionCard>
    <div role="tablist" className="flex flex-wrap gap-1">{([['overview', 'channelMonitorV2.summaryAria'], ['models', 'channelMonitorV2.tabs.models'], ['errors', 'channelMonitorV2.tabs.errors'], ...(!isChannelMonitorUserRankingHidden() ? [['users', 'channelMonitorV2.tabs.users'] as const] : [])] as const).map(([key, label]) => <Button key={key} role="tab" aria-selected={tab === key} variant={tab === key ? 'primary' : 'ghost'} onClick={() => setTab(key)}>{t(label)}</Button>)}</div>
    {tab === 'overview' && <>
      {snapshot.data && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5" aria-label={t('channelMonitorV2.summaryAria')}>
        <Metric label={t('channelMonitorV2.metrics.successRate')} value={percent(1 - snapshot.data.metrics.error_rate)} detail={t('channelMonitorV2.metrics.errorRateValue', { value: percent(snapshot.data.metrics.error_rate) })} />
        <Metric label={t('channelMonitorV2.metrics.ttftP50')} value={ms(snapshot.data.metrics.ttft.p50_ms)} detail={latencyDetail(snapshot.data.metrics.ttft)} />
        {!hideThroughput && <Metric label={t('channelMonitorV2.metrics.tps')} value={(snapshot.data.metrics.tpm / 60).toLocaleString(undefined, { maximumFractionDigits: 1 })} detail={t('channelMonitorV2.metrics.tpsDetail')} />}
        <Metric label={t('channelMonitorV2.metrics.cacheRate')} value={percent(snapshot.data.metrics.cache_rate)} detail={t('channelMonitorV2.metrics.cacheDetail')} />
        {!hideThroughput && <Metric label={t('channelMonitorV2.metrics.rpm')} value={snapshot.data.metrics.rpm.toLocaleString(undefined, { maximumFractionDigits: 1 })} detail={t('channelMonitorV2.metrics.rpmDetail')} />}
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex gap-1"><Button size="sm" variant={trendView === 'pulse' ? 'primary' : 'ghost'} onClick={() => setTrendView('pulse')}>{t('channelMonitorV2.trendView.pulse')}</Button><Button size="sm" variant={trendView === 'line' ? 'primary' : 'ghost'} onClick={() => setTrendView('line')}>{t('channelMonitorV2.trendView.line')}</Button></div><FeatureSelect label={t('channelMonitorV2.groupBy.label')} value={groupBy} onChange={value => setGroupBy(value as GroupMode)} options={['platform', 'platform_group', 'platform_model', 'platform_group_model'].map(value => ({ value, label: t(`channelMonitorV2.groupBy.${value === 'platform_group' ? 'platformGroup' : value === 'platform_model' ? 'platformModel' : value === 'platform_group_model' ? 'platformGroupModel' : 'platform'}`) }))} /></div>
      {trendView === 'pulse' && healthMode !== 'overall' && <div className="flex gap-1">{(['overall', 'success', 'ttft', 'cache'] as const).map(value => <Button key={value} size="sm" variant={healthMode === value ? 'primary' : 'ghost'} onClick={() => setHealthMode(value)}>{t(`channelMonitorV2.healthMode.${value}`)}</Button>)}</div>}
      {trendView === 'line' ? <TrendChart points={snapshot.data?.trend ?? []} /> : matrixPayload ? <PulseMatrix rows={rows} coverage={matrixPayload.data.coverage} mode={healthMode} hideThroughput={hideThroughput} dimensionKey={matrixDimensionKey} viewState={matrixView} onViewState={saveMatrixView} /> : matrix.isPending ? <TableLoading /> : matrix.isError ? <QueryError error={matrix.error} onRetry={() => void matrix.refetch()} /> : <TableEmpty />}
    </>}
    {tab === 'models' && (modelRows.isPending ? <TableLoading /> : modelRows.isError ? <QueryError error={modelRows.error} /> : <ModelRows rows={modelRows.data?.items ?? []} hideThroughput={hideThroughput} />)}
    {tab === 'errors' && (errors.isPending ? <TableLoading /> : errors.isError ? <QueryError error={errors.error} /> : <ErrorRows rows={errors.data?.items ?? []} expanded={expandedErrors} onToggle={category => setExpandedErrors(current => { const next = new Set(current); if (next.has(category)) next.delete(category); else next.add(category); return next })} />)}
    {tab === 'users' && (users.isPending ? <TableLoading /> : users.isError ? <QueryError error={users.error} /> : <UserRows rows={users.data?.items ?? []} hideThroughput={hideThroughput} />)}
  </div>
}

function Metric({ label, value, detail }: { label: string; value: ReactNode; detail?: string }) {
  return <div className="surface-subcard rounded-lg p-3"><p className="text-xs surface-muted">{label}</p><p className="mt-1 truncate text-lg font-semibold tabular-nums" title={String(value)}>{value}</p>{detail && <p className="mt-1 text-xs surface-muted">{detail}</p>}</div>
}

function TrendChart({ points }: { points: Awaited<ReturnType<typeof getSnapshot>>['trend'] }) {
  const { t } = useTranslation()
  if (!points.length) return <TableEmpty />
  const width = 900; const height = 220; const max = Math.max(1, ...points.map(point => point.metrics.request_count))
  const coords = points.map((point, index) => `${40 + index * (width - 70) / Math.max(1, points.length - 1)},${height - 30 - point.metrics.request_count / max * (height - 60)}`).join(' ')
  return <SectionCard title={t('channelMonitorV2.trendView.line')}><div className="overflow-x-auto"><svg viewBox={`0 0 ${width} ${height}`} className="min-w-[640px]" role="img" aria-label={t('dashboard.tokenUsageTrend')}><line x1="40" y1={height - 30} x2={width - 30} y2={height - 30} stroke="var(--surface-edge)" /><polyline points={coords} fill="none" stroke="rgb(var(--console-accent-500))" strokeWidth="2" />{points.map((point, index) => { const x = 40 + index * (width - 70) / Math.max(1, points.length - 1); const y = height - 30 - point.metrics.request_count / max * (height - 60); return <circle key={point.bucket_start} cx={x} cy={y} r="3" fill="rgb(var(--console-accent-500))"><title>{`${formatDate(point.bucket_start)} · ${point.metrics.request_count}`}</title></circle> })}</svg></div></SectionCard>
}

function ModelRows({ rows, hideThroughput }: { rows: MonitorModelRow[]; hideThroughput: boolean }) {
  const { t } = useTranslation()
  return <div className="overflow-x-auto"><table className="record-table w-full min-w-[720px] text-left text-sm"><thead><tr className="surface-muted"><th className="p-2">{t('channelMonitorV2.table.platformModel')}</th><th className="p-2">{t('channelMonitorV2.metrics.successRate')}</th><th className="p-2">{t('channelMonitorV2.metrics.ttftP50')}</th><th className="p-2">{t('channelMonitorV2.metrics.cacheRate')}</th>{!hideThroughput && <><th className="p-2">TPM</th><th className="p-2">RPM</th></>}</tr></thead><tbody>{rows.map((row, index) => <tr key={`${row.platform}-${row.model}-${index}`} className="border-t border-[var(--surface-edge)]"><td className="p-2"><span className="block text-xs surface-muted">{row.platform}</span><span className="font-medium">{row.model === '__other__' ? t('channelMonitorV2.otherModels') : row.model}</span></td><td className="p-2">{percent(1 - row.metrics.error_rate)}<span className="block text-xs surface-muted">{percent(row.metrics.error_rate)}</span></td><td className="p-2">{ms(row.metrics.ttft.p50_ms)}<span className="block text-xs surface-muted">{latencyDetail(row.metrics.ttft)}</span></td><td className="p-2">{percent(row.metrics.cache_rate)}</td>{!hideThroughput && <><td className="p-2">{row.metrics.tpm}</td><td className="p-2">{row.metrics.rpm}</td></>}</tr>)}</tbody></table></div>
}

function ErrorRows({ rows, expanded, onToggle }: { rows: MonitorErrorRow[]; expanded: Set<string>; onToggle: (category: string) => void }) {
  const { t } = useTranslation()
  return <div className="space-y-2">{rows.map(row => <div key={row.category} className="surface-subcard rounded-lg p-3 text-sm"><button type="button" className="grid w-full grid-cols-[minmax(100px,200px)_1fr_auto_auto] items-center gap-3 text-left" aria-expanded={expanded.has(row.category)} onClick={() => onToggle(row.category)}><span className="truncate">{t(`channelMonitorV2.errorCategories.${row.category}`)}{row.ignored && <Badge className="ml-1">{t('channelMonitorV2.ignored')}</Badge>}</span><span className="h-2 rounded-full surface-inset"><span className="block h-full rounded-full bg-red-500" style={{ width: `${Math.max(2, row.rate * 100)}%` }} /></span><span className="text-xs tabular-nums">{percent(row.rate)}</span><span aria-hidden="true">{expanded.has(row.category) ? '−' : '+'}</span></button>{expanded.has(row.category) && <div className="mt-3 space-y-2 border-t border-[var(--surface-edge)] pt-3">{row.details?.length ? row.details.map((detail, index) => <div key={index} className="rounded-lg surface-inset p-2 text-xs"><p>{detail.platform || '-'} · {detail.model || '-'} · ×{detail.count}</p><p className="surface-muted">{detail.message || detail.error_type || t('channelMonitorV2.errorDetail.noMessage')}</p></div>) : <p className="text-xs surface-muted">{t('channelMonitorV2.errorDetail.empty')}</p>}</div>}</div>)}</div>
}

function UserRows({ rows, hideThroughput }: { rows: MonitorUserRow[]; hideThroughput: boolean }) {
  const { t } = useTranslation()
  return <div className="overflow-x-auto"><table className="record-table w-full text-left text-sm"><thead><tr className="surface-muted"><th className="p-2">#</th><th className="p-2">{t('common.user')}</th><th className="p-2">{t('channelMonitorV2.metrics.successRate')}</th><th className="p-2">{t('channelMonitorV2.metrics.ttftP50')}</th><th className="p-2">{t('channelMonitorV2.metrics.cacheRate')}</th>{!hideThroughput && <><th className="p-2">TPM</th><th className="p-2">RPM</th></>}</tr></thead><tbody>{rows.map(row => <tr key={row.user_id || row.display_label} className={`border-t border-[var(--surface-edge)] ${row.is_self ? 'bg-primary-500/10' : ''}`}><td className="p-2">{row.rank}</td><td className="p-2 font-medium">{row.display_label}{row.is_self && <Badge tone="primary" className="ml-2">{t('channelMonitorV2.currentUser')}</Badge>}</td><td className="p-2">{percent(1 - row.metrics.error_rate)}</td><td className="p-2">{ms(row.metrics.ttft.p50_ms)}</td><td className="p-2">{percent(row.metrics.cache_rate)}</td>{!hideThroughput && <><td className="p-2">{row.metrics.tpm}</td><td className="p-2">{row.metrics.rpm}</td></>}</tr>)}</tbody></table></div>
}

function MultiFilter<T extends string | number>({ label, options, selected, onChange }: { label: string; options: Array<{ value: T; label: string }>; selected: T[]; onChange: (values: T[]) => void }) {
  return <div className="filter-field"><Popover label={label} minWidth={220} maxWidth={420} trigger={props => <button {...props} type="button" className="input flex items-center justify-between gap-2"><span className="truncate">{label}{selected.length ? ` (${selected.length})` : ''}</span><span aria-hidden="true">▾</span></button>}><div className="max-h-72 space-y-1 overflow-y-auto p-1">{options.map(option => <label key={option.value} className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm hover:surface-hover"><input type="checkbox" checked={selected.includes(option.value)} onChange={() => onChange(selected.includes(option.value) ? selected.filter(value => value !== option.value) : [...selected, option.value])} />{option.label}</label>)}</div></Popover></div>
}
