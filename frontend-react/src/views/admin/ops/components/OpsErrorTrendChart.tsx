/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/views/admin/ops/components/OpsErrorTrendChart.vue
import { useSetup, computed, useI18n, cls } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { chartTooltipStyle } from '@/utils/chartTooltip'
import { useDocumentDarkMode } from '@/lib/vueCompatServices'
import {
  Chart as ChartJS,
  CategoryScale,
  Filler,
  Legend,
  LineElement,
  LinearScale,
  PointElement,
  Title,
  Tooltip
} from 'chart.js'
import { Line } from '@/lib/vueChartShim'
import type { OpsErrorTrendPoint } from '@/api/admin/ops'
import type { ChartState } from '../types'
import { formatHistoryLabel, sumNumbers } from '../utils/opsFormatters'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { EmptyState } from '@/components/common/primitives'

interface Props {
  points: OpsErrorTrendPoint[]
  loading: boolean
  timeRange: string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpsErrorTrendChart(props: Props) {
  const $s = useSetup((props: Props) => {


    ChartJS.register(Title, Tooltip, Legend, LineElement, LinearScale, PointElement, CategoryScale, Filler)

    interface Props {
      points: OpsErrorTrendPoint[]
      loading: boolean
      timeRange: string
    }

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
    const { t } = useI18n()

    const isDarkMode = useDocumentDarkMode()
    const colors = computed(() => ({
      red: '#ef4444',
      redAlpha: '#ef444420',
      purple: '#8b5cf6',
      purpleAlpha: '#8b5cf620',
      gray: '#9ca3af',
      grid: isDarkMode.value ? '#404040' : '#e5e5e5',
      text: isDarkMode.value ? '#e5e5e5' : '#525252'
    }))

    const totalRequestErrors = computed(() => sumNumbers(props.points.map((p) => p.error_count_sla ?? 0)))

    const totalUpstreamErrors = computed(() =>
      sumNumbers(
        props.points.map((p) => (p.upstream_error_count_excl_429_529 ?? 0) + (p.upstream_429_count ?? 0) + (p.upstream_529_count ?? 0))
      )
    )

    const totalDisplayed = computed(() =>
      sumNumbers(props.points.map((p) => (p.error_count_sla ?? 0) + (p.upstream_error_count_excl_429_529 ?? 0) + (p.business_limited_count ?? 0)))
    )

    const hasRequestErrors = computed(() => totalRequestErrors.value > 0)
    const hasUpstreamErrors = computed(() => totalUpstreamErrors.value > 0)

    const chartData = computed(() => {
      if (!props.points.length || totalDisplayed.value <= 0) return null
      return {
        labels: props.points.map((p) => formatHistoryLabel(p.bucket_start, props.timeRange)),
        datasets: [
          {
            label: t('admin.ops.errorsSla'),
            data: props.points.map((p) => p.error_count_sla ?? 0),
            borderColor: colors.value.red,
            backgroundColor: colors.value.redAlpha,
            fill: true,
            tension: 0.35,
            pointRadius: 0,
            pointHitRadius: 10
          },
          {
            label: t('admin.ops.upstreamExcl429529'),
            data: props.points.map((p) => p.upstream_error_count_excl_429_529 ?? 0),
            borderColor: colors.value.purple,
            backgroundColor: colors.value.purpleAlpha,
            fill: true,
            tension: 0.35,
            pointRadius: 0,
            pointHitRadius: 10
          },
          {
            label: t('admin.ops.businessLimited'),
            data: props.points.map((p) => p.business_limited_count ?? 0),
            borderColor: colors.value.gray,
            backgroundColor: 'transparent',
            borderDash: [6, 6],
            fill: false,
            tension: 0.35,
            pointRadius: 0,
            pointHitRadius: 10
          }
        ]
      }
    })

    const state = computed<ChartState>(() => {
      if (chartData.value) return 'ready'
      if (props.loading) return 'loading'
      return 'empty'
    })

    const options = computed(() => {
      const c = colors.value
      return {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { intersect: false, mode: 'index' as const },
        plugins: {
          legend: {
            position: 'top' as const,
            align: 'end' as const,
            labels: { color: c.text, usePointStyle: true, boxWidth: 6, font: { size: 10 } }
          },
          tooltip: {
            ...chartTooltipStyle(isDarkMode.value),
            displayColors: true
          }
        },
        scales: {
          x: {
            type: 'category' as const,
            grid: { display: false },
            ticks: {
              color: c.text,
              font: { size: 10 },
              maxTicksLimit: 8,
              autoSkip: true,
              autoSkipPadding: 10
            }
          },
          y: {
            type: 'linear' as const,
            display: true,
            position: 'left' as const,
            grid: { color: c.grid, borderDash: [4, 4] },
            ticks: { color: c.text, font: { size: 10 }, precision: 0 }
          }
        }
      }
    })

    return { t, emit, hasRequestErrors, hasUpstreamErrors, chartData, options, state }
  }, props)
  const { t, emit, hasRequestErrors, hasUpstreamErrors, chartData, options, state } = $s
  return (
    <>
      <div className={cls("glass-surface flex flex-col p-6 md:h-full", props.className)} data-testid="ops-error-trend-chart">
              <div className="mb-4 flex shrink-0 flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-bold text-gray-900 dark:text-white">
                  <svg className="h-4 w-4 text-rose-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 17h8m0 0V9m0 8l-8-8-4 4-6-6"></path>
                  </svg>
                  {" "}
                  {t('admin.ops.errorTrend')}
                  {" "}
                  <HelpTooltip content={t('admin.ops.tooltips.errorTrend')} />
                </h3>
                <div className="flex items-center gap-2">
                  <button className="inline-flex items-center rounded-lg border border-[var(--surface-edge)] px-2 py-1 text-[11px] font-semibold hover:surface-hover disabled:opacity-50 surface-control surface-muted"
                    type="button"
                    disabled={!hasRequestErrors.value}
                    onClick={($event: any) => emit('openRequestErrors')}>{t('admin.ops.errorDetails.requestErrors')}</button>
                  <button className="inline-flex items-center rounded-lg border border-[var(--surface-edge)] px-2 py-1 text-[11px] font-semibold hover:surface-hover disabled:opacity-50 surface-control surface-muted"
                    type="button"
                    disabled={!hasUpstreamErrors.value}
                    onClick={($event: any) => emit('openUpstreamErrors')}>{t('admin.ops.errorDetails.upstreamErrors')}</button>
                </div>
              </div>
              <div className="ops-chart-plot md:flex-1 md:min-h-0" data-testid="ops-error-trend-plot">
                {state.value === 'ready' && chartData.value ? <Line data={chartData.value} options={options.value} /> : <div className="flex h-full items-center justify-center">
                    {state.value === 'loading' ? <div className="animate-pulse text-sm text-gray-400">{t('common.loading')}</div> : <EmptyState title={t('common.noData')} description={t('admin.ops.charts.emptyError')} />}
                  </div>}
              </div>
            </div>
    </>
  )
}
