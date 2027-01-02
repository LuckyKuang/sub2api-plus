import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'
import type { PromptAuditRuntime } from '../types'

interface Props { runtime: PromptAuditRuntime | null; loading: boolean; error: string
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function RuntimeOverview(props: Props) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage || i18n.language || 'zh'

  function dependencyLabel(status: string): string {
    if (status === 'ok') return t('admin.promptAudit.runtime.dependencyStatus.ok')
    if (status === 'error') return t('admin.promptAudit.runtime.dependencyStatus.error')
    return status
  }

  function statusDot(status: string): string {
    if (status === 'running') return 'bg-emerald-500'
    if (status === 'disabled') return 'bg-gray-400'
    if (status === 'degraded') return 'bg-amber-500'
    return 'bg-rose-500'
  }

  function statusTone(status: string): string {
    if (status === 'running') return 'tone-emerald'
    if (status === 'disabled') return 'tone-indigo'
    if (status === 'degraded') return 'tone-amber'
    return 'tone-rose'
  }

  const statusItems: Array<{ label: string; value: string; dot?: string; tone: string }> = (() => {
    const runtime = props.runtime
    if (!runtime) return []
    return [
      { label: t('admin.promptAudit.runtime.process'), value: t(`admin.promptAudit.status.${runtime.process_status}`), dot: statusDot(runtime.process_status), tone: statusTone(runtime.process_status) },
      { label: t('admin.promptAudit.runtime.mode'), value: t(`admin.promptAudit.mode.${runtime.effective_mode}`), tone: 'tone-indigo' },
      { label: t('admin.promptAudit.runtime.version'), value: `${runtime.active_config_version} / ${runtime.expected_config_version}`, tone: 'tone-cyan' },
      { label: t('admin.promptAudit.runtime.workers'), value: `${runtime.worker_active} / ${runtime.worker_total}`, tone: 'tone-emerald' },
      { label: t('admin.promptAudit.runtime.queue'), value: `${runtime.queue?.active ?? 0} / ${runtime.queue_capacity ?? 0}`, tone: 'tone-amber' },
      { label: t('admin.promptAudit.runtime.dependencies'), value: t('admin.promptAudit.runtime.dependencySummary', {
        database: dependencyLabel(runtime.database_status), redis: dependencyLabel(runtime.redis_status),
      }), tone: 'tone-pink' },
    ]
  })()

  const guardMetricItems = (() => {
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
  })()

  const extractionMetricItems = (() => {
    const runtime = props.runtime
    if (!runtime) return []
    return [
      { key: 'attempted', label: t('admin.promptAudit.metrics.extractionAttempted'), value: runtime.extraction_attempted, valueClass: 'text-gray-900 dark:text-white' },
      { key: 'succeeded', label: t('admin.promptAudit.metrics.extractionSucceeded'), value: runtime.extraction_succeeded, valueClass: 'text-emerald-700 dark:text-emerald-300' },
      { key: 'empty', label: t('admin.promptAudit.metrics.extractionEmpty'), value: runtime.extraction_empty, valueClass: 'text-gray-900 dark:text-white' },
      { key: 'failed', label: t('admin.promptAudit.metrics.extractionFailed'), value: runtime.extraction_failed, valueClass: runtime.extraction_failed > 0 ? 'text-red-700 dark:text-red-300' : 'text-gray-900 dark:text-white' },
    ]
  })()

  function formatDate(value: string): string {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(value))
  }

  return (
    <section className={cls("border-b border-[var(--surface-edge)] py-6", props.className)} aria-labelledby="prompt-runtime-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-gray-950 dark:text-white" id="prompt-runtime-title">{t('admin.promptAudit.runtime.title')}</h2>
          <p className="mt-1 text-sm surface-muted">{t('admin.promptAudit.runtime.description')}</p>
        </div>
        <button className="btn btn-secondary btn-sm" type="button" disabled={props.loading} onClick={() => props.onRefresh?.()}>{t('admin.promptAudit.actions.refresh')}</button>
      </div>
      {props.error ? <div className="mt-5 rounded-lg bg-red-50/[0.15] px-4 py-3 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300"
        role="alert">{props.error}</div> : props.loading && !props.runtime ? <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" aria-busy="true">
        {Array.from({ length: 6 }, (_, index) => <div className="h-16 animate-pulse rounded-lg bg-gray-100 dark:bg-dark-800" key={index + 1}></div>)}
      </div> : props.runtime ? <>
        <dl className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {statusItems.map(item => (
            <div className={cls("surface-subcard px-3 py-3", item.tone)} key={item.label}>
              <dt className="text-xs surface-muted">{item.label}</dt>
              <dd className="mt-1.5 flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-white">
                {item.dot ? <span className={cls("console-data-mark h-2 w-2 shrink-0 rounded-full", item.dot)}></span> : null}
                <span className="min-w-0 truncate">{item.value}</span>
              </dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(220px,0.6fr)]">
          <div className="surface-subcard px-4 py-3">
            <h3 className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.promptAudit.runtime.guardMetrics')}</h3>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {guardMetricItems.map(metric => (
                <div className="surface-subcard px-2.5 py-2" key={metric.label}>
                  <p className="text-[11px] surface-muted">{metric.label}</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-gray-900 dark:text-white">{typeof metric.value === 'number' ? <NumberFlowValue value={metric.value} /> : metric.value}</p>
                </div>
              ))}
            </div>
            <div className="mt-4 border-t border-[var(--surface-edge)] pt-3" data-test="extraction-metrics">
              <h4 className="text-xs font-medium surface-muted">{t('admin.promptAudit.runtime.extractionMetrics')}</h4>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                {extractionMetricItems.map(metric => (
                  <div data-test={`extraction-metric-${metric.key}`} key={metric.key}>
                    <dt className="text-[11px] surface-muted">{metric.label}</dt>
                    <dd className={cls("mt-0.5 text-sm font-semibold tabular-nums", metric.valueClass)}>{typeof metric.value === 'number' ? <NumberFlowValue value={metric.value} /> : metric.value}</dd>
                  </div>
                ))}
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
          <div className="surface-subcard px-4 py-3">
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
              {Object.entries(props.runtime.endpoints).map(([id, probe]) => (
                <span className={cls("rounded-md px-2 py-1 text-xs", probe.ok ? 'bg-emerald-50/[0.15] text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-red-50/[0.15] text-red-700 dark:bg-red-950/40 dark:text-red-300')}
                  key={id}>{id}{" · "}{probe.status}{" · "}{probe.latency_ms}{" ms "}</span>
              ))}
            </div> : null}
          </div>
        </div>
      </> : null}
    </section>
  )
}
