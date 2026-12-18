/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/features/prompt-audit/components/RuntimeOverview.vue
import { useSetup, computed, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import type { PromptAuditRuntime } from '../types'

interface Props { runtime: PromptAuditRuntime | null; loading: boolean; error: string 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function RuntimeOverview(props: Props) {
  useTranslation()
  const $s = useSetup(function useSetupState(props: Props) {
    const { t, locale } = useI18n()

    function dependencyLabel(status: string): string {
      if (status === 'ok') return t('admin.promptAudit.runtime.dependencyStatus.ok')
      if (status === 'error') return t('admin.promptAudit.runtime.dependencyStatus.error')
      return status
    }

    const statusItems = computed(() => {
      const runtime = props.runtime
      if (!runtime) return []
      return [
        { label: t('admin.promptAudit.runtime.process'), value: t(`admin.promptAudit.status.${runtime.process_status}`), dot: statusDot(runtime.process_status) },
        { label: t('admin.promptAudit.runtime.mode'), value: t(`admin.promptAudit.mode.${runtime.effective_mode}`) },
        { label: t('admin.promptAudit.runtime.version'), value: `${runtime.active_config_version} / ${runtime.expected_config_version}` },
        { label: t('admin.promptAudit.runtime.workers'), value: `${runtime.worker_active} / ${runtime.worker_total}` },
        { label: t('admin.promptAudit.runtime.queue'), value: `${runtime.queue?.active ?? 0} / ${runtime.queue_capacity ?? 0}` },
        { label: t('admin.promptAudit.runtime.dependencies'), value: t('admin.promptAudit.runtime.dependencySummary', {
          database: dependencyLabel(runtime.database_status), redis: dependencyLabel(runtime.redis_status),
        }) },
      ]
    })

    const guardMetricItems = computed(() => {
      const metrics = props.runtime?.guard_metrics
      if (!metrics) return []
      return [
        { label: t('admin.promptAudit.metrics.total'), value: metrics.total },
        { label: t('admin.promptAudit.metrics.allowed'), value: metrics.allowed },
        { label: t('admin.promptAudit.metrics.flagged'), value: metrics.flagged },
        { label: t('admin.promptAudit.metrics.blocked'), value: metrics.blocked },
        { label: t('admin.promptAudit.metrics.unavailable'), value: metrics.unavailable },
        { label: t('admin.promptAudit.metrics.timeouts'), value: metrics.timeouts },
        { label: t('admin.promptAudit.metrics.failovers'), value: metrics.failovers },
        { label: 'P95', value: metrics.latency_p95_ms != null ? `${metrics.latency_p95_ms} ms` : '—' },
      ]
    })

    const extractionMetricItems = computed(() => {
      const runtime = props.runtime
      if (!runtime) return []
      return [
        { key: 'attempted', label: t('admin.promptAudit.metrics.extractionAttempted'), value: runtime.extraction_attempted, valueClass: 'text-gray-900 dark:text-white' },
        { key: 'succeeded', label: t('admin.promptAudit.metrics.extractionSucceeded'), value: runtime.extraction_succeeded, valueClass: 'text-emerald-700 dark:text-emerald-300' },
        { key: 'empty', label: t('admin.promptAudit.metrics.extractionEmpty'), value: runtime.extraction_empty, valueClass: 'text-gray-900 dark:text-white' },
        { key: 'failed', label: t('admin.promptAudit.metrics.extractionFailed'), value: runtime.extraction_failed, valueClass: runtime.extraction_failed > 0 ? 'text-red-700 dark:text-red-300' : 'text-gray-900 dark:text-white' },
      ]
    })

    function formatDate(value: string): string {
      return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(value))
    }

    function statusDot(status: string): string {
      if (status === 'running') return 'bg-emerald-500'
      if (status === 'disabled') return 'bg-gray-400'
      if (status === 'degraded') return 'bg-amber-500'
      return 'bg-red-500'
    }

    return { t, formatDate, statusItems, guardMetricItems, extractionMetricItems }
  }, props)
  const { t, formatDate, statusItems, guardMetricItems, extractionMetricItems } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <section className={cls("border-b border-[var(--surface-edge)] py-6", props.className)} aria-labelledby="prompt-runtime-title">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-gray-950 dark:text-white" id="prompt-runtime-title">{t('admin.promptAudit.runtime.title')}</h2>
                  <p className="mt-1 text-sm surface-muted">{t('admin.promptAudit.runtime.description')}</p>
                </div>
                <button className="btn btn-secondary btn-sm" type="button" disabled={props.loading} onClick={() => $emit('refresh')}>{t('admin.promptAudit.actions.refresh')}</button>
              </div>
              {props.error ? <div className="mt-5 rounded-lg bg-red-50/[0.15] px-4 py-3 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300"
                  role="alert">{props.error}</div> : props.loading && !props.runtime ? <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" aria-busy="true">
                  {vFor(6, (index: number) => (<div className="h-16 animate-pulse rounded-lg bg-gray-100 dark:bg-dark-800" key={index}></div>))}
                </div> : props.runtime ? <Fragment><dl className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                    {vFor(statusItems.value, (item) => (<div className="rounded-lg border border-[var(--surface-edge)] surface-inset px-3 py-3" key={item.label}>
                        <dt className="text-xs surface-muted">{item.label}</dt>
                        <dd className="mt-1.5 flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-white">
                          {item.dot ? <span className={cls("console-data-mark h-2 w-2 shrink-0 rounded-full", item.dot)}></span> : null}
                          <span className="min-w-0 truncate">{item.value}</span>
                        </dd>
                      </div>))}
                  </dl><div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(220px,0.6fr)]">
                    <div className="rounded-lg border border-[var(--surface-edge)] px-4 py-3">
                      <h3 className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.promptAudit.runtime.guardMetrics')}</h3>
                      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {vFor(guardMetricItems.value, (metric) => (<div className="rounded-lg surface-inset px-2.5 py-2" key={metric.label}>
                            <p className="text-[11px] surface-muted">{metric.label}</p>
                            <p className="mt-0.5 text-sm font-semibold tabular-nums text-gray-900 dark:text-white">{metric.value}</p>
                          </div>))}
                      </div>
                      <div className="mt-4 border-t border-[var(--surface-edge)] pt-3" data-test="extraction-metrics">
                        <h4 className="text-xs font-medium surface-muted">{t('admin.promptAudit.runtime.extractionMetrics')}</h4>
                        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                          {vFor(extractionMetricItems.value, (metric) => (<div data-test={`extraction-metric-${metric.key}`} key={metric.key}>
                              <dt className="text-[11px] surface-muted">{metric.label}</dt>
                              <dd className={cls("mt-0.5 text-sm font-semibold tabular-nums", metric.valueClass)}>{metric.value}</dd>
                            </div>))}
                        </dl>
                      </div>
                      <p className="mt-3 text-xs leading-5 surface-muted">
                        {t('admin.promptAudit.runtime.queueBreakdown', {
                    queued: props.runtime.queue?.queued ?? 0,
                    processing: props.runtime.queue?.processing ?? 0,
                    retry: props.runtime.queue?.retry ?? 0,
                    done: props.runtime.queue?.done ?? 0,
                    failed: props.runtime.queue?.failed ?? 0,
                  })}
                        {" "}
                        <span className="mx-1.5 text-gray-300 dark:text-dark-600">·</span>
                        {" "}
                        {t('admin.promptAudit.runtime.deliveryTotals', { enqueued: props.runtime.enqueued_total, dropped: props.runtime.dropped_total, processed: props.runtime.processed_total, failed: props.runtime.failed_total })}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[var(--surface-edge)] px-4 py-3">
                      <h3 className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.promptAudit.runtime.latest')}</h3>
                      <dl className="mt-3 space-y-3 text-sm">
                        <div>
                          <dt className="text-xs surface-muted">{t('admin.promptAudit.runtime.lastProcessed')}</dt>
                          <dd className="mt-1 surface-muted">
                            {props.runtime.last_processed_at ? formatDate(props.runtime.last_processed_at) : t('admin.promptAudit.common.never')}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs surface-muted">{t('admin.promptAudit.runtime.lastError')}</dt>
                          {props.runtime.last_error_code ? <dd className="mt-1 break-words text-red-600 dark:text-red-300">
                              {props.runtime.last_error_at ? <span className="block text-xs surface-muted">{formatDate(props.runtime.last_error_at)}</span> : null}
                              {props.runtime.last_error_code}
                              {props.runtime.last_error_message ? <span>{" · "}{props.runtime.last_error_message}</span> : null}
                            </dd> : <dd className="mt-1 surface-muted">{t('admin.promptAudit.common.never')}</dd>}
                        </div>
                      </dl>
                      {Object.keys(props.runtime.endpoints || {}).length ? <div className="mt-3 flex flex-wrap gap-2">
                          {vFor(props.runtime.endpoints, (probe, id) => (<span className={cls("rounded-md px-2 py-1 text-xs", probe.ok ? 'bg-emerald-50/[0.15] text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-red-50/[0.15] text-red-700 dark:bg-red-950/40 dark:text-red-300')}
                              key={id}>{id}{" · "}{probe.status}{" · "}{probe.latency_ms}{" ms "}</span>))}
                        </div> : null}
                    </div>
                  </div></Fragment> : null}
            </section>
    </>
  )
}
