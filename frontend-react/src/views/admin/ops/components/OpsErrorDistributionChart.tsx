/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/views/admin/ops/components/OpsErrorDistributionChart.vue
import { useSetup, computed, useI18n, cls, sty, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { chartTooltipStyle } from '@/utils/chartTooltip'
import { useDocumentDarkMode } from '@/lib/vueCompatServices'
import { Chart as ChartJS, ArcElement, Legend, Tooltip } from 'chart.js'
import { Doughnut } from '@/lib/vueChartShim'
import type { OpsErrorDistributionResponse } from '@/api/admin/ops'
import type { ChartState } from '../types'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { EmptyState } from '@/components/common/primitives'

interface ErrorCategory {
  label: string
  count: number
  color: string
}

interface Props {
  data: OpsErrorDistributionResponse | null
  loading: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpsErrorDistributionChart(props: Props) {
  const $s = useSetup((props: Props) => {


    ChartJS.register(ArcElement, Tooltip, Legend)

    interface Props {
      data: OpsErrorDistributionResponse | null
      loading: boolean
    }

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
    const { t } = useI18n()

    const isDarkMode = useDocumentDarkMode()
    const colors = computed(() => ({
      blue: '#3b82f6',
      red: '#ef4444',
      orange: '#f59e0b',
      gray: '#9ca3af',
      text: isDarkMode.value ? '#e5e5e5' : '#525252'
    }))

    const totalSlaErrors = computed(() =>
      (props.data?.items ?? []).reduce((total, item) => total + Number(item.sla || 0), 0)
    )

    const hasData = computed(() => totalSlaErrors.value > 0)

    const state = computed<ChartState>(() => {
      if (hasData.value) return 'ready'
      if (props.loading) return 'loading'
      return 'empty'
    })

    const categories = computed<ErrorCategory[]>(() => {
      if (!props.data) return []

      let upstream = 0 // 502, 503, 504
      let client = 0 // 4xx
      let system = 0 // 500
      let other = 0

      for (const item of props.data.items || []) {
        const code = Number(item.status_code || 0)
        const count = Number(item.sla || 0)
        if (!Number.isFinite(code) || !Number.isFinite(count)) continue

        if ([502, 503, 504].includes(code)) upstream += count
        else if (code >= 400 && code < 500) client += count
        else if (code === 500) system += count
        else other += count
      }

      const out: ErrorCategory[] = []
      if (upstream > 0) out.push({ label: t('admin.ops.upstream'), count: upstream, color: colors.value.orange })
      if (client > 0) out.push({ label: t('admin.ops.client'), count: client, color: colors.value.blue })
      if (system > 0) out.push({ label: t('admin.ops.system'), count: system, color: colors.value.red })
      if (other > 0) out.push({ label: t('admin.ops.other'), count: other, color: colors.value.gray })
      return out
    })

    const topReason = computed(() => {
      if (categories.value.length === 0) return null
      return categories.value.reduce((prev, cur) => (cur.count > prev.count ? cur : prev))
    })

    const chartData = computed(() => {
      if (!hasData.value || categories.value.length === 0) return null
      return {
        labels: categories.value.map((c) => c.label),
        datasets: [
          {
            data: categories.value.map((c) => c.count),
            backgroundColor: categories.value.map((c) => c.color),
            borderWidth: 0
          }
        ]
      }
    })

    const options = computed(() => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          ...chartTooltipStyle(isDarkMode.value),
        }
      }
    }))

    return { t, emit, state, chartData, options, topReason, categories }
  }, props)
  const { t, emit, state, chartData, options, topReason, categories } = $s
  return (
    <>
      <div className={cls("glass-surface flex flex-col p-6 md:h-full", props.className)} data-testid="ops-error-distribution-chart">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-bold text-gray-900 dark:text-white">
                  <svg className="h-4 w-4 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"></path>
                  </svg>
                  {" "}
                  {t('admin.ops.errorDistribution')}
                  {" "}
                  <HelpTooltip content={t('admin.ops.tooltips.errorDistribution')} />
                </h3>
                <button className="inline-flex items-center rounded-lg border border-[var(--surface-edge)] px-2 py-1 text-[11px] font-semibold hover:surface-hover disabled:opacity-50 surface-control surface-muted"
                  type="button"
                  disabled={state.value !== 'ready'}
                  title={t('admin.ops.errorTrend')}
                  onClick={($event: any) => emit('openDetails')}>{t('admin.ops.requestDetails.details')}</button>
              </div>
              <div className="relative md:flex-1 md:min-h-0">
                {state.value === 'ready' && chartData.value ? <div className="flex flex-col md:h-full">
                    <div className="ops-chart-plot md:flex-1 md:min-h-0" data-testid="ops-error-distribution-plot"><Doughnut data={chartData.value} options={{ ...options.value, cutout: '65%' }} /></div>
                    <div className="mt-4 flex flex-col items-center gap-2">
                      {topReason.value ? <div className="text-xs font-bold text-gray-900 dark:text-white">
                          {t('admin.ops.top')}
                          {": "}
                          <span style={sty({ color: topReason.value.color })}>{topReason.value.label}</span>
                        </div> : null}
                      <div className="flex flex-wrap justify-center gap-3">
                        {vFor(categories.value, (item) => (<div className="flex items-center gap-1.5 text-xs tabular-nums" key={item.label}>
                            <span className="h-2 w-2 rounded-full" style={sty({ backgroundColor: item.color })}></span>
                            <span className="surface-muted">{item.label}{" "}{item.count}</span>
                          </div>))}
                      </div>
                    </div>
                  </div> : <div className="flex min-h-[200px] items-center justify-center md:h-full md:min-h-0">
                    {state.value === 'loading' ? <div className="animate-pulse text-sm text-gray-400">{t('common.loading')}</div> : <EmptyState title={t('common.noData')} description={t('admin.ops.charts.emptyError')} />}
                  </div>}
              </div>
            </div>
    </>
  )
}
