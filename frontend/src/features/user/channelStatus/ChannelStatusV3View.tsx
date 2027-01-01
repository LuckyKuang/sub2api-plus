import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { getStatusSnapshot, type ServiceStatus, type StatusPlatform, type StatusRange, type StatusSnapshot } from '@/api/channelMonitorV3'
import { platformGradientClass, platformLabel, platformTextClass } from '@/utils/platformColors'
import { useAutoRefresh } from '@/hooks/useAutoRefresh'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'
import ProviderIcon from '@/components/user/monitor/ProviderIcon'
import './channelStatusV3.css'
import { Dialog as BaseDialog } from '@/components/common/overlay'

const ranges: StatusRange[] = ['24h', '7d', '30d']
const legend: ServiceStatus[] = ['normal', 'degraded', 'partial', 'outage', 'unknown']

export default function ChannelStatusV3View() {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage || i18n.language || 'zh'
  const [snapshot, setSnapshot] = useState<StatusSnapshot | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<'platforms' | 'events'>('platforms')
  const [range, setRangeState] = useState<StatusRange>('24h')
  const [platform, setPlatformState] = useState('')
  const [detailPlatform, setDetailPlatformState] = useState('')
  const [focusEventsTick, setFocusEventsTick] = useState(0)
  const eventsTab = useRef<HTMLButtonElement | null>(null)
  const controller = useRef<AbortController | undefined>(undefined)
  const rangeRef = useRef<StatusRange>('24h')
  const platformRef = useRef('')
  const detailPlatformRef = useRef('')

  const setRange = (value: StatusRange) => { rangeRef.current = value; setRangeState(value) }
  const setPlatform = (value: string) => { platformRef.current = value; setPlatformState(value) }
  const setDetailPlatform = (value: string) => { detailPlatformRef.current = value; setDetailPlatformState(value) }

  const platforms = (snapshot?.platforms || []).filter(item => !platform || item.platform === platform)
  const incidents = (snapshot?.incidents || []).filter(item => !platform || item.platform === platform)
  const detail = snapshot?.platforms.find(item => item.platform === detailPlatform)

  // Use the documented joint-observation rules for each model, without exposing
  // the internal request-group or probe-monitor scopes in the user interface.
  function modelStatus(observations: StatusPlatform['models']): ServiceStatus {
    const statuses = observations.map(item => item.status)
    const known = statuses.filter(status => status !== 'unknown' && status !== 'insufficient')
    if (!known.length) return statuses.includes('insufficient') ? 'insufficient' : 'unknown'
    if (known.every(status => status === 'outage')) return 'outage'
    if (known.some(status => status === 'outage' || status === 'partial')) return 'partial'
    if (known.includes('degraded')) return 'degraded'
    return known.includes('recovering') ? 'recovering' : 'normal'
  }
  function observationReason(observations: StatusPlatform['models']): string {
    if (observations.some(item => item.observation_reason === 'stale')) return 'stale'
    if (observations.some(item => item.observation_reason === 'observed' || !['unknown', 'insufficient'].includes(item.status))) return 'observed'
    return observations.some(item => item.status === 'insufficient') ? 'insufficient' : 'no_observations'
  }
  const detailModels = (() => {
    const models = new Map<string, StatusPlatform['models']>()
    for (const observation of detail?.models || []) {
      const observations = models.get(observation.model) || []
      observations.push(observation)
      models.set(observation.model, observations)
    }
    return Array.from(models, ([model, observations]) => ({
      model,
      status: modelStatus(observations),
      lastObserved: observations.map(item => item.last_observed_at).filter((value): value is string => !!value).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1),
      reason: observationReason(observations),
      phases: [...new Set(observations.map(item => item.incident_phase).filter((value): value is NonNullable<typeof value> => !!value))],
      sources: (['request', 'probe'] as const).filter(source => observations.some(item => (item.source_kind || 'request') === source)),
    })).sort((a, b) => a.model.localeCompare(b.model))
  })()

  const summary = (() => {
    const original = snapshot?.summary
    if (!platform || !original) return original
    const status = platforms[0]?.status || 'unknown'
    return {
      status,
      normal: status === 'normal' ? 1 : 0,
      affected: ['partial', 'outage', 'degraded'].includes(status) ? 1 : 0,
      unknown: ['unknown', 'insufficient'].includes(status) ? 1 : 0,
      recovering: status === 'recovering' ? 1 : 0,
      active_events: incidents.filter(item => !item.resolved_at).length,
    }
  })()

  const statusLabel = (status: ServiceStatus) => t(`channelMonitorV3.status.${status}`)
  const percent = (value: number | null) => value == null ? '—' : `${(value * 100).toFixed(2)}%`
  const latency = (value: number | null) => value == null ? '—' : `≈ ${(value / 1000).toFixed(2)} s`
  function time(value?: string | null) {
    return value ? new Intl.DateTimeFormat(locale, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(value)) : '—'
  }
  async function load() {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setLoading(true)
    try {
      const value = await getStatusSnapshot(rangeRef.current, request.signal)
      if (request.signal.aborted) return
      setSnapshot(value)
      if (platformRef.current && !value.platforms.some(item => item.platform === platformRef.current)) setPlatform('')
      if (detailPlatformRef.current && !value.platforms.some(item => item.platform === detailPlatformRef.current)) setDetailPlatform('')
      setError('')
    } catch {
      if (!request.signal.aborted) {
        setSnapshot(null)
        setError(t('channelMonitorV3.loadFailed'))
      }
    } finally {
      if (controller.current === request) setLoading(false)
    }
  }
  async function openDetail(name: string) {
    setDetailPlatform(name)
    await load()
  }
  async function showEvents(filter = '') {
    if (filter) setPlatform(filter)
    setDetailPlatform('')
    setTab('events')
    setFocusEventsTick(value => value + 1)
  }

  const autoRefresh = useAutoRefresh({ storageKey: 'service-status-v3-refresh', intervals: [15], defaultInterval: 15, onRefresh: load, shouldPause: () => document.hidden || loading })
  function onVisibilityChange() {
    if (!document.hidden) void load()
  }

  const initialRangeRef = useRef(true)
  useEffect(() => {
    if (initialRangeRef.current) { initialRangeRef.current = false; return }
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range])

  useEffect(() => {
    if (focusEventsTick === 0) return
    eventsTab.current?.focus()
  }, [focusEventsTick])

  useEffect(() => {
    void load()
    autoRefresh.setEnabled(true)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      controller.current?.abort()
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      <div className="service-status workspace-page w-full">
        <header className="card workspace-fixed page-head-card status-heading">
          <div className="page-head-actions text-xs surface-muted">
            <span data-testid="current-through">{t('channelMonitorV3.observed')}{" "}{time(snapshot?.current_through)}</span>
            <button className="btn btn-secondary px-2.5" disabled={loading} aria-label={t('common.refresh')} onClick={load}><Icon className={cls(loading ? 'animate-spin' : '')} name="refresh" size="sm" /></button>
          </div>
        </header>
        {error ? <p className="rounded-xl border border-red-200 bg-red-50/[0.15] p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300"
          role="alert">{error}</p> : null}
        {snapshot ? <Fragment><section className={cls("overview workspace-fixed flex gap-3 rounded-xl border p-3.5 sm:p-4", `status-${summary!.status}`)}
          aria-live="polite">
          <span className="status-ink mt-0.5">
            <Icon name={summary!.status === 'normal' ? 'check' : 'exclamationTriangle'} size="md" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white sm:text-base">
              {t(snapshot.monitoring_enabled ? `channelMonitorV3.overview.${summary!.status}` : 'channelMonitorV3.monitoringDisabled')}
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed surface-muted">
              {t(snapshot.monitoring_enabled ? `channelMonitorV3.overviewDescription.${summary!.status}` : 'channelMonitorV3.monitoringDisabledHint')}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs surface-muted">
              <span className="status-ink font-medium">{t('channelMonitorV3.activeEvents', { count: summary!.active_events })}</span>
              <span>{t('channelMonitorV3.counts', summary)}</span>
              <button className="status-ink inline-flex items-center gap-1 font-medium hover:underline"
                data-testid="view-events"
                onClick={() => showEvents()}>{t('channelMonitorV3.viewEvents')}<Icon name="chevronRight" size="xs" /></button>
            </div>
          </div>
        </section><div className="card card-compact workspace-fixed status-toolbar flex flex-wrap items-center justify-between gap-2.5">
          <div className="tabs" role="tablist" aria-label={t('channelMonitorV3.title')}>
            <button className={cls("tab", tab === 'platforms' ? 'tab-active' : '')}
              id="v3-platform-tab"
              role="tab"
              aria-selected={tab === 'platforms'}
              aria-controls="v3-platform-panel"
              onClick={() => setTab('platforms')}>{t('channelMonitorV3.platforms')}</button>
            <button className={cls("tab", tab === 'events' ? 'tab-active' : '')}
              id="v3-events-tab"
              role="tab"
              aria-selected={tab === 'events'}
              aria-controls="v3-events-panel"
              onClick={() => setTab('events')}
              ref={eventsTab}>
              {t('channelMonitorV3.events')}
              {" "}
              <span className="ml-1 text-xs">{summary!.active_events || ''}</span>
            </button>
          </div>
          <div className="filter-bar">
            <div className="filter-field">
              <span className="input-label">{t('common.platform')}</span>
              <Select triggerClass="text-xs"
                aria-label={t('channelMonitorV3.filter')}
                searchable={false}
                options={[{ value: '', label: t('channelMonitorV3.allPlatforms') }, ...snapshot.platforms.map(item => ({ value: item.platform, label: platformLabel(item.platform) }))]}
                value={platform}
                onChange={v => { setPlatform(String(v)) }} />
            </div>
            <div className="filter-field">
              <span className="input-label">{t('channelMonitorV3.range')}</span>
              <div className="filter-field-static segmented-control" role="group" aria-label={t('channelMonitorV3.range')}>
                {ranges.map(value => (
                  <button className="segmented-option"
                    type="button"
                    aria-pressed={range === value}
                    onClick={() => setRange(value)}
                    key={value}>{t(`channelMonitorV3.ranges.${value}`)}</button>
                ))}
              </div>
            </div>
          </div>
        </div>{tab === 'platforms' ? <section className="status-platform-panel" id="v3-platform-panel" role="tabpanel" aria-labelledby="v3-platform-tab">
          <div className="status-card-grid grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" tabIndex={0}>
            {platforms.map(item => (
              <button className="platform-card glass-surface card-enter p-3.5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-primary-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 dark:hover:border-primary-500/40"
                onClick={() => openDetail(item.platform)}
                key={item.platform}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className={cls("flex h-8 w-8 items-center justify-center rounded-lg bg-linear-to-br text-white shadow-sm", platformGradientClass(item.platform))}><ProviderIcon provider={item.platform} size={18} /></span>
                    <h3 className={cls("text-sm font-semibold", platformTextClass(item.platform))}>{platformLabel(item.platform)}</h3>
                  </div>
                  <span className={cls("status-badge", `status-${item.status}`)}>{statusLabel(item.status)}</span>
                </div>
                <p className="mt-2.5 min-h-8 text-xs leading-4 surface-muted">{t(`channelMonitorV3.description.${item.status}`)}</p>
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  <div className="surface-subcard px-2.5 py-2">
                    <p className="text-[11px] surface-muted">{t('channelMonitorV3.successRate')}</p>
                    <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-gray-900 dark:text-white">{percent(item.success_rate)}</p>
                  </div>
                  <div className="surface-subcard px-2.5 py-2">
                    <p className="text-[11px] surface-muted">{t('channelMonitorV3.ttft')}</p>
                    <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-gray-900 dark:text-white">{latency(item.ttft_p50_ms)}</p>
                  </div>
                </div>
                <div className="mt-3 flex h-5 items-end gap-0.5" aria-label={t('channelMonitorV3.history')}>
                  {item.timeline.map(point => (
                    <span className={cls("history-bar flex-1", `status-${point.status}`)}
                      title={`${time(point.at)} · ${statusLabel(point.status)}`}
                      key={point.at}></span>
                  ))}
                </div>
                <div className="mt-1.5 flex justify-between text-[10px] surface-muted">
                  <span>{t(`channelMonitorV3.ranges.${range}`)}</span>
                  <span>{t('channelMonitorV3.now')}</span>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-[var(--surface-edge)] pt-2.5 text-xs surface-muted">
                  <span>{t('channelMonitorV3.lastRequest')}{" "}{time(item.last_request_at)}</span>
                  <Icon name="chevronRight" size="sm" />
                </div>
              </button>
            ))}
          </div>
          {!platforms.length ? <div className="card state-card text-sm surface-muted">
            {t(snapshot.monitoring_enabled ? 'channelMonitorV3.emptyPlatforms' : 'channelMonitorV3.monitoringDisabled')}
          </div> : null}
        </section> : <section className="status-events-panel" id="v3-events-panel" role="tabpanel" aria-labelledby="v3-events-tab">
          <div className="workspace-fixed flex justify-between text-xs surface-muted">
            <span>{t('channelMonitorV3.events')}</span>
            <span>{t('channelMonitorV3.recent30Days')}</span>
          </div>
          <div className="status-event-list workspace-scroll" tabIndex={0}>
            {incidents.map(event => (
              <details className="glass-surface card-enter" open={!event.resolved_at} key={event.id}>
                <summary className="cursor-pointer p-3.5">
                  <span className="font-medium text-gray-900 dark:text-white">
                    {t(`channelMonitorV3.eventTitle.${event.severity}`, { platform: platformLabel(event.platform) })}
                  </span>
                  <span className={cls("status-badge ml-2.5", `status-${event.resolved_at ? 'normal' : event.severity}`)}>{t(`channelMonitorV3.phase.${event.phase}`)}</span>
                  <span className="mt-1.5 block text-xs surface-muted">{time(event.started_at)}{" · "}{t('channelMonitorV3.autoDetected')}</span>
                </summary>
                <div className="space-y-3 border-t border-[var(--surface-edge)] px-3.5 py-3 text-xs">
                  <p className="leading-5 surface-muted">{t(`channelMonitorV3.phaseDescription.${event.phase}`)}</p>
                  <p className="surface-muted">
                    {t(event.source_kind === 'probe' ? 'featureExtensions.probeSource' : 'featureExtensions.requestSource')}
                    {" · "}
                    {event.model}
                  </p>
                  <ol className="space-y-2 border-l border-[var(--surface-edge)] pl-3">
                    {event.updates.map((update, i) => (
                      <li key={i}>
                        <span className="font-medium text-gray-800 dark:text-gray-200">{t(`channelMonitorV3.phase.${update.phase}`)}</span>
                        <span className="ml-2.5 surface-muted">{time(update.at)}</span>
                        <p className="mt-0.5 surface-muted">{t(`channelMonitorV3.phaseDescription.${update.phase}`)}</p>
                      </li>
                    ))}
                  </ol>
                </div>
              </details>
            ))}
            {!incidents.length ? <div className="card state-card text-sm surface-muted">{t('channelMonitorV3.emptyEvents')}</div> : null}
          </div>
        </section>}<footer className="card workspace-fixed status-footer">
          {tab === 'platforms' ? <div className="flex flex-wrap gap-3 text-[11px] surface-muted">
            {legend.map(status => <span className="inline-flex items-center gap-1.5" key={status}><span className={cls("legend-dot", `status-${status}`)}></span>{statusLabel(status)}</span>)}
          </div> : null}
          <p className="text-xs surface-muted">{t('channelMonitorV3.note')}</p>
        </footer></Fragment> : loading ? <p className="py-10 text-center text-sm surface-muted">{t('common.loading')}</p> : null}
      </div>
      <BaseDialog open={!!detail}
        title={detail ? platformLabel(detail.platform) : ''}
        width="wide"
        onClose={() => setDetailPlatform('')}
        footer={<><button className="btn btn-secondary" onClick={() => showEvents(detailPlatform)}>{t('channelMonitorV3.viewEvents')}</button></>}>
        {detail ? <><div className="mb-3 flex flex-wrap items-center gap-2.5 text-xs surface-muted">
          <span className={cls("status-badge", `status-${detail.status}`)}>{statusLabel(detail.status)}</span>
          {t('channelMonitorV3.lastRequest')}
          {" "}
          {time(detail.last_request_at)}
        </div><p className="mb-3 text-sm surface-muted">{t(`channelMonitorV3.description.${detail.status}`)}</p><h3 className="mb-2 text-sm font-medium text-gray-900 dark:text-white">{t('channelMonitorV3.modelStatus')}</h3>{snapshot?.current_window_start && snapshot?.current_window_end ? <p className="mb-2 text-xs surface-muted" data-testid="current-window">
          {t('channelMonitorV3.currentWindow')}
          {" "}
          {time(snapshot.current_window_start)}
          {" – "}
          {time(snapshot.current_window_end)}
        </p> : null}<p className="mb-2.5 text-xs surface-muted">{t('channelMonitorV3.currentNote')}</p><div className="record-table-scroll overflow-x-auto">
          <table className="record-table w-full text-left text-xs">
            <thead className="surface-muted">
              <tr>
                <th className="pb-2">{t('channelMonitorV3.model')}</th>
                <th className="pb-2">{t('channelMonitorV3.recentStatus')}</th>
                <th className="pb-2">{t('channelMonitorV3.lastRequest')}</th>
                <th className="pb-2">{t('channelMonitorV3.eventProgress')}</th>
              </tr>
            </thead>
            <tbody>
              {detailModels.map(model => (
                <tr className="border-t border-[var(--surface-edge)] surface-muted" key={model.model}>
                  <td className="py-2 pr-3">
                    {model.model}
                    <span className="mt-0.5 flex flex-wrap gap-x-2 surface-muted">
                      {model.sources.map(source => (
                        <span key={source}>
                          {t(source === 'probe' ? 'featureExtensions.probeSource' : 'featureExtensions.requestSource')}
                        </span>
                      ))}
                    </span>
                  </td>
                  <td className="py-2">
                    <span className={cls("status-badge", `status-${model.status}`)}>{statusLabel(model.status)}</span>
                    {model.reason !== 'observed' ? <span className="mt-0.5 block text-xs surface-muted">{t(`channelMonitorV3.observation.${model.reason}`)}</span> : null}
                  </td>
                  <td className="py-2 text-xs">{time(model.lastObserved)}</td>
                  <td className="py-2 text-xs">
                    {model.phases.length ? model.phases.map(phase => t(`channelMonitorV3.phase.${phase}`)).join(' · ') : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>{!detailModels.length ? <p className="py-4 text-sm surface-muted">{t('channelMonitorV3.emptyModels')}</p> : null}</> : null}
      </BaseDialog>
    </>
  )
}
