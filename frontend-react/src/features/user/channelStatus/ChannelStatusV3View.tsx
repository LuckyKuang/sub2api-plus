// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/views/user/ChannelStatusV3View.vue
import { useSetup, ref, computed, watch, onMounted, onBeforeUnmount, nextTick, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { getStatusSnapshot, type ServiceStatus, type StatusPlatform, type StatusRange, type StatusSnapshot } from '@/api/channelMonitorV3'
import { platformLabel, platformTextClass } from '@/utils/platformColors'
import { useAutoRefresh } from '@/lib/vueAutoRefresh'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'
import ProviderIcon from '@/components/user/monitor/ProviderIcon'
import './channelStatusV3.css'
import { Dialog as BaseDialog } from '@/components/common/overlay'

const __refCache = new WeakMap<object, (el: any) => void>()
function __refSetter(refObj: any) {
  let fn = __refCache.get(refObj)
  if (!fn) { fn = (el: any) => { refObj.value = el }; __refCache.set(refObj, fn) }
  return fn
}

export default function ChannelStatusV3View() {
  const $s = useSetup(() => {


    const { t, locale } = useI18n()
    const snapshot = ref<StatusSnapshot | null>(null)
    const loading = ref(false)
    const error = ref('')
    const tab = ref<'platforms' | 'events'>('platforms')
    const range = ref<StatusRange>('24h')
    const platform = ref('')
    const detailPlatform = ref('')
    const eventsTab = ref<HTMLButtonElement>()
    const ranges: StatusRange[] = ['24h', '7d', '30d']
    const legend: ServiceStatus[] = ['normal', 'degraded', 'partial', 'outage', 'unknown']
    const platforms = computed(() => (snapshot.value?.platforms || []).filter(item => !platform.value || item.platform === platform.value))
    const incidents = computed(() => (snapshot.value?.incidents || []).filter(item => !platform.value || item.platform === platform.value))
    const detail = computed(() => snapshot.value?.platforms.find(item => item.platform === detailPlatform.value))
    const detailModels = computed(() => {
      const models = new Map<string, StatusPlatform['models']>()
      for (const observation of detail.value?.models || []) {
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
    })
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
    async function openDetail(name: string) {
      detailPlatform.value = name
      await load()
    }
    const summary = computed(() => {
      const original = snapshot.value?.summary
      if (!platform.value || !original) return original!
      const status = platforms.value[0]?.status || 'unknown'
      return {
        status,
        normal: status === 'normal' ? 1 : 0,
        affected: ['partial', 'outage', 'degraded'].includes(status) ? 1 : 0,
        unknown: ['unknown', 'insufficient'].includes(status) ? 1 : 0,
        recovering: status === 'recovering' ? 1 : 0,
        active_events: incidents.value.filter(item => !item.resolved_at).length,
      }
    })
    const statusLabel = (status: ServiceStatus) => t(`channelMonitorV3.status.${status}`)
    const percent = (value: number | null) => value == null ? '—' : `${(value * 100).toFixed(2)}%`
    const latency = (value: number | null) => value == null ? '—' : `≈ ${(value / 1000).toFixed(2)} s`
    function time(value?: string | null) {
      return value ? new Intl.DateTimeFormat(locale.value, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(value)) : '—'
    }
    async function showEvents(filter = '') {
      if (filter) platform.value = filter
      detailPlatform.value = ''
      tab.value = 'events'
      await nextTick()
      eventsTab.value?.focus()
    }
    let controller: AbortController | undefined
    async function load() {
      controller?.abort()
      const request = new AbortController()
      controller = request
      loading.value = true
      try {
        const value = await getStatusSnapshot(range.value, request.signal)
        if (request.signal.aborted) return
        snapshot.value = value
        if (platform.value && !value.platforms.some(item => item.platform === platform.value)) platform.value = ''
        if (detailPlatform.value && !value.platforms.some(item => item.platform === detailPlatform.value)) detailPlatform.value = ''
        error.value = ''
      } catch {
        if (!request.signal.aborted) {
          snapshot.value = null
          error.value = t('channelMonitorV3.loadFailed')
        }
      } finally {
        if (controller === request) loading.value = false
      }
    }
    const autoRefresh = useAutoRefresh({ storageKey: 'service-status-v3-refresh', intervals: [15], defaultInterval: 15, onRefresh: load, shouldPause: () => document.hidden || loading.value })
    function onVisibilityChange() {
      if (!document.hidden) void load()
    }
    watch(range, load)
    onMounted(() => {
      void load()
      autoRefresh.setEnabled(true)
      document.addEventListener('visibilitychange', onVisibilityChange)
    })
    onBeforeUnmount(() => {
      controller?.abort()
      document.removeEventListener('visibilitychange', onVisibilityChange)
    })

    return { t, time, load, showEvents, ranges, openDetail, statusLabel, percent, latency, legend, snapshot, loading, error, summary, tab, eventsTab, platform, range, platforms, incidents, detail, detailPlatform, detailModels }
  })
  const { t, time, load, showEvents, ranges, openDetail, statusLabel, percent, latency, legend, snapshot, loading, error, summary, tab, eventsTab, platform, range, platforms, incidents, detail, detailPlatform, detailModels } = $s
  return (
    <>
      <div className="service-status workspace-page w-full">
              <header className="card workspace-fixed status-heading flex flex-wrap items-center justify-between gap-2.5">
                <div>
                  <h1 className="text-lg font-semibold text-gray-900 dark:text-white sm:text-xl">{t('channelMonitorV3.title')}</h1>
                  <p className="mt-0.5 text-xs surface-muted">{t('channelMonitorV3.subtitle')}</p>
                </div>
                <div className="flex items-center gap-2.5 text-xs surface-muted">
                  <span data-testid="current-through">{t('channelMonitorV3.observed')}{" "}{time(snapshot.value?.current_through)}</span>
                  <button className="btn btn-secondary px-2.5" disabled={loading.value} aria-label={t('common.refresh')} onClick={load}><Icon className={cls(loading.value ? 'animate-spin' : '')} name="refresh" size="sm" /></button>
                </div>
              </header>
              {error.value ? <p className="rounded-xl border border-red-200 bg-red-50/[0.15] p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300"
                  role="alert">{error.value}</p> : null}
              {snapshot.value ? <Fragment><section className={cls("overview workspace-fixed flex gap-3 rounded-xl border p-3.5 sm:p-4", `status-${summary.value.status}`)}
                    aria-live="polite">
                    <span className="status-ink mt-0.5">
                      <Icon name={summary.value.status === 'normal' ? 'check' : 'exclamationTriangle'} size="md" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h2 className="text-sm font-semibold text-gray-900 dark:text-white sm:text-base">
                        {t(snapshot.value.monitoring_enabled ? `channelMonitorV3.overview.${summary.value.status}` : 'channelMonitorV3.monitoringDisabled')}
                      </h2>
                      <p className="mt-0.5 text-xs leading-relaxed surface-muted">
                        {t(snapshot.value.monitoring_enabled ? `channelMonitorV3.overviewDescription.${summary.value.status}` : 'channelMonitorV3.monitoringDisabledHint')}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs surface-muted">
                        <span className="status-ink font-medium">{t('channelMonitorV3.activeEvents', { count: summary.value.active_events })}</span>
                        <span>{t('channelMonitorV3.counts', summary.value)}</span>
                        <button className="status-ink inline-flex items-center gap-1 font-medium hover:underline"
                          data-testid="view-events"
                          onClick={($event: any) => showEvents()}>{t('channelMonitorV3.viewEvents')}<Icon name="chevronRight" size="xs" /></button>
                      </div>
                    </div>
                  </section><div className="card workspace-fixed status-toolbar flex flex-wrap items-center justify-between gap-2.5">
                    <div className="tabs" role="tablist" aria-label={t('channelMonitorV3.title')}>
                      <button className={cls("tab", tab.value === 'platforms' ? 'tab-active' : '')}
                        id="v3-platform-tab"
                        role="tab"
                        aria-selected={tab.value === 'platforms'}
                        aria-controls="v3-platform-panel"
                        onClick={($event: any) => tab.value = 'platforms'}>{t('channelMonitorV3.platforms')}</button>
                      <button className={cls("tab", tab.value === 'events' ? 'tab-active' : '')}
                        id="v3-events-tab"
                        role="tab"
                        aria-selected={tab.value === 'events'}
                        aria-controls="v3-events-panel"
                        onClick={($event: any) => tab.value = 'events'}
                        ref={__refSetter(eventsTab)}>
                        {t('channelMonitorV3.events')}
                        {" "}
                        <span className="ml-1 text-xs">{summary.value.active_events || ''}</span>
                      </button>
                    </div>
                    <div className="filter-bar">
                      <div className="filter-field">
                        <Select triggerClass="text-xs"
                          aria-label={t('channelMonitorV3.filter')}
                          searchable={false}
                          options={[{ value: '', label: t('channelMonitorV3.allPlatforms') }, ...snapshot.value.platforms.map(item => ({ value: item.platform, label: platformLabel(item.platform) }))]}
                          value={platform.value}
                          onChange={(v: any) => { platform.value = v }} />
                      </div>
                      <div className="segmented-control" role="group" aria-label={t('channelMonitorV3.range')}>
                        {vFor(ranges, (value) => (<button className="segmented-option"
                            type="button"
                            aria-pressed={range.value === value}
                            onClick={($event: any) => range.value = value}
                            key={value}>{t(`channelMonitorV3.ranges.${value}`)}</button>))}
                      </div>
                    </div>
                  </div>{tab.value === 'platforms' ? <section className="status-platform-panel" id="v3-platform-panel" role="tabpanel" aria-labelledby="v3-platform-tab">
                      <div className="status-card-grid grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" tabIndex="0">
                        {vFor(platforms.value, (item) => (<button className="platform-card glass-surface p-3.5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-primary-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 dark:hover:border-primary-500/40"
                            onClick={($event: any) => openDetail(item.platform)}
                            key={item.platform}>
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="flex h-8 w-8 items-center justify-center rounded-lg surface-inset surface-muted"><ProviderIcon provider={item.platform} size={18} /></span>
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
                              {vFor(item.timeline, (point) => (<span className={cls("history-bar flex-1", `status-${point.status}`)}
                                  title={`${time(point.at)} · ${statusLabel(point.status)}`}
                                  key={point.at}></span>))}
                            </div>
                            <div className="mt-1.5 flex justify-between text-[10px] surface-muted">
                              <span>{t(`channelMonitorV3.ranges.${range.value}`)}</span>
                              <span>{t('channelMonitorV3.now')}</span>
                            </div>
                            <div className="mt-3 flex items-center justify-between border-t border-[var(--surface-edge)] pt-2.5 text-xs surface-muted">
                              <span>{t('channelMonitorV3.lastRequest')}{" "}{time(item.last_request_at)}</span>
                              <Icon name="chevronRight" size="sm" />
                            </div>
                          </button>))}
                      </div>
                      {!platforms.value.length ? <p className="py-10 text-center text-sm surface-muted">
                          {t(snapshot.value.monitoring_enabled ? 'channelMonitorV3.emptyPlatforms' : 'channelMonitorV3.monitoringDisabled')}
                        </p> : null}
                    </section> : <section className="status-events-panel" id="v3-events-panel" role="tabpanel" aria-labelledby="v3-events-tab">
                      <div className="workspace-fixed flex justify-between text-xs surface-muted">
                        <span>{t('channelMonitorV3.events')}</span>
                        <span>{t('channelMonitorV3.recent30Days')}</span>
                      </div>
                      <div className="status-event-list workspace-scroll" tabIndex="0">
                        {vFor(incidents.value, (event) => (<details className="glass-surface" open={!event.resolved_at} key={event.id}>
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
                                {vFor(event.updates, (update, i) => (<li key={i}>
                                    <span className="font-medium text-gray-800 dark:text-gray-200">{t(`channelMonitorV3.phase.${update.phase}`)}</span>
                                    <span className="ml-2.5 surface-muted">{time(update.at)}</span>
                                    <p className="mt-0.5 surface-muted">{t(`channelMonitorV3.phaseDescription.${update.phase}`)}</p>
                                  </li>))}
                              </ol>
                            </div>
                          </details>))}
                        {!incidents.value.length ? <p className="py-10 text-center text-sm surface-muted">{t('channelMonitorV3.emptyEvents')}</p> : null}
                      </div>
                    </section>}<footer className="card workspace-fixed status-footer">
                    {tab.value === 'platforms' ? <div className="flex flex-wrap gap-3 text-[11px] surface-muted">
                        {vFor(legend, (status) => (<span className="inline-flex items-center gap-1.5" key={status}><span className={cls("legend-dot", `status-${status}`)}></span>{statusLabel(status)}</span>))}
                      </div> : null}
                    <p className="text-xs surface-muted">{t('channelMonitorV3.note')}</p>
                  </footer></Fragment> : loading.value ? <p className="py-10 text-center text-sm surface-muted">{t('common.loading')}</p> : null}
            </div>
      <BaseDialog open={!!detail.value}
              title={detail.value ? platformLabel(detail.value.platform) : ''}
              width="wide"
              onClose={($event: any) => detailPlatform.value = ''}
              footer={<Fragment><button className="btn btn-secondary" onClick={($event: any) => showEvents(detailPlatform.value)}>{t('channelMonitorV3.viewEvents')}</button></Fragment>}>
              {detail.value ? <Fragment><div className="mb-3 flex flex-wrap items-center gap-2.5 text-xs surface-muted">
                    <span className={cls("status-badge", `status-${detail.value.status}`)}>{statusLabel(detail.value.status)}</span>
                    {t('channelMonitorV3.lastRequest')}
                    {" "}
                    {time(detail.value.last_request_at)}
                  </div><p className="mb-3 text-sm surface-muted">{t(`channelMonitorV3.description.${detail.value.status}`)}</p><h3 className="mb-2 text-sm font-medium text-gray-900 dark:text-white">{t('channelMonitorV3.modelStatus')}</h3>{snapshot.value?.current_window_start && snapshot.value?.current_window_end ? <p className="mb-2 text-xs surface-muted" data-testid="current-window">
                      {t('channelMonitorV3.currentWindow')}
                      {" "}
                      {time(snapshot.value.current_window_start)}
                      {" – "}
                      {time(snapshot.value.current_window_end)}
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
                        {vFor(detailModels.value, (model) => (<tr className="border-t border-[var(--surface-edge)] surface-muted" key={model.model}>
                            <td className="py-2 pr-3">
                              {model.model}
                              <span className="mt-0.5 flex flex-wrap gap-x-2 surface-muted">
                                {vFor(model.sources, (source) => (<span key={source}>
                                    {t(source === 'probe' ? 'featureExtensions.probeSource' : 'featureExtensions.requestSource')}
                                  </span>))}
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
                          </tr>))}
                      </tbody>
                    </table>
                  </div>{!detailModels.value.length ? <p className="py-4 text-sm surface-muted">{t('channelMonitorV3.emptyModels')}</p> : null}</Fragment> : null}
            </BaseDialog>
    </>
  )
}
