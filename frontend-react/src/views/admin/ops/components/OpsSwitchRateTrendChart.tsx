/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/views/admin/ops/components/OpsSwitchRateTrendChart.vue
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
import type { OpsThroughputTrendPoint } from '@/api/admin/ops'
import type { ChartState } from '../types'
import { formatHistoryLabel, sumNumbers } from '../utils/opsFormatters'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { EmptyState } from '@/components/common/primitives'

interface Props {
  points: OpsThroughputTrendPoint[]
  loading: boolean
  timeRange: string
  fullscreen?: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpsSwitchRateTrendChart(props: Props) {
  const $s = useSetup((props: Props) => {


    ChartJS.register(Title, Tooltip, Legend, LineElement, LinearScale, PointElement, CategoryScale, Filler)

    interface Props {
      points: OpsThroughputTrendPoint[]
      loading: boolean
      timeRange: string
      fullscreen?: boolean
    }

    const { t } = useI18n()

    const isDarkMode = useDocumentDarkMode()
    const colors = computed(() => ({
      teal: '#14b8a6',
      tealAlpha: '#14b8a620',
      grid: isDarkMode.value ? '#404040' : '#e5e5e5',
      text: isDarkMode.value ? '#e5e5e5' : '#525252'
    }))

    const totalRequests = computed(() => sumNumbers(props.points.map((p) => p.request_count)))

    const chartData = computed(() => {
      if (!props.points.length || totalRequests.value <= 0) return null
      return {
        labels: props.points.map((p) => formatHistoryLabel(p.bucket_start, props.timeRange)),
        datasets: [
          {
            label: t('admin.ops.switchRate'),
            data: props.points.map((p) => {
              const requests = p.request_count ?? 0
              const switches = p.switch_count ?? 0
              if (requests <= 0) return 0
              return switches / requests
            }),
            borderColor: colors.value.teal,
            backgroundColor: colors.value.tealAlpha,
            fill: true,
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
            displayColors: true,
            callbacks: {
              label: (context: any) => {
                const value = typeof context?.parsed?.y === 'number' ? context.parsed.y : 0
                return `${t('admin.ops.switchRate')}: ${value.toFixed(3)}`
              }
            }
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
            ticks: {
              color: c.text,
              font: { size: 10 },
              callback: (value: any) => Number(value).toFixed(3)
            }
          }
        }
      }
    })

    return { t, chartData, options, state }
  }, props)
  const { t, chartData, options, state } = $s
  return (
    <>
      <div className={cls("glass-surface flex h-full flex-col p-6", props.className)}>
              <div className="mb-4 flex shrink-0 items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-bold text-gray-900 dark:text-white">
                  <svg className="h-4 w-4 text-teal-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 7h10M7 12h6m-6 5h3"></path>
                  </svg>
                  {" "}
                  {t('admin.ops.switchRateTrend')}
                  {" "}
                  {!props.fullscreen ? <HelpTooltip content={t('admin.ops.tooltips.switchRateTrend')} /> : null}
                </h3>
              </div>
              <div className="min-h-0 flex-1">
                {state.value === 'ready' && chartData.value ? <Line data={chartData.value} options={options.value} /> : <div className="flex h-full items-center justify-center">
                    {state.value === 'loading' ? <div className="animate-pulse text-sm text-gray-400">{t('common.loading')}</div> : <EmptyState title={t('common.noData')} description={t('admin.ops.charts.emptyRequest')} />}
                  </div>}
              </div>
            </div>
    </>
  )
}
