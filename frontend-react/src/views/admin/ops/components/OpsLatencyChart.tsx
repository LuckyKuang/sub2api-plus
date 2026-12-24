/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/views/admin/ops/components/OpsLatencyChart.vue
import { useSetup, computed, useI18n, cls } from '@/lib/vueCompat'
import { useRef } from 'react'
import { useChartTooltipStyle } from '@/utils/chartTooltip'
import { useDocumentDarkMode } from '@/composables/useDocumentDarkMode'
import { useDocumentDarkMode as useVueDocumentDarkMode } from '@/lib/vueCompatServices'
import { Chart as ChartJS, BarElement, CategoryScale, Legend, LinearScale, Tooltip } from 'chart.js'
import { Bar } from '@/lib/vueChartShim'
import type { OpsLatencyHistogramResponse } from '@/api/admin/ops'
import type { ChartState } from '../types'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { EmptyState } from '@/components/common/primitives'

interface Props {
  latencyData: OpsLatencyHistogramResponse | null
  loading: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpsLatencyChart(props: Props) {
  const tooltipStyle = useChartTooltipStyle(useDocumentDarkMode())
  const tooltipStyleRef = useRef(tooltipStyle)
  tooltipStyleRef.current = tooltipStyle
  const $s = useSetup(function useSetupState(props: Props) {


    ChartJS.register(BarElement, CategoryScale, LinearScale, Tooltip, Legend)

    const { t } = useI18n()

    const isDarkMode = useVueDocumentDarkMode()
    const colors = computed(() => ({
      blue: '#3b82f6',
      grid: isDarkMode.value ? '#404040' : '#e5e5e5',
      text: isDarkMode.value ? '#e5e5e5' : '#525252'
    }))

    const hasData = computed(() => (props.latencyData?.total_requests ?? 0) > 0)

    const state = computed<ChartState>(() => {
      if (hasData.value) return 'ready'
      if (props.loading) return 'loading'
      return 'empty'
    })

    const chartData = computed(() => {
      if (!props.latencyData || !hasData.value) return null
      const c = colors.value
      return {
        labels: props.latencyData.buckets.map((b) => b.range),
        datasets: [
          {
            label: t('admin.ops.requests'),
            data: props.latencyData.buckets.map((b) => b.count),
            backgroundColor: c.blue,
            borderRadius: 4,
            barPercentage: 0.6
          }
        ]
      }
    })

    const options = computed(() => {
      const c = colors.value
      return {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: tooltipStyleRef.current
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: c.text, font: { size: 10 } }
          },
          y: {
            beginAtZero: true,
            grid: { color: c.grid, borderDash: [4, 4] },
            ticks: { color: c.text, font: { size: 10 } }
          }
        }
      }
    })

    return { t, chartData, options, state }
  }, props)
  const { t, chartData, options, state } = $s
  return (
    <>
      <div className={cls("glass-surface flex flex-col p-6 md:h-full", props.className)} data-testid="ops-latency-chart">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-bold text-gray-900 dark:text-white">
                  <svg className="h-4 w-4 text-purple-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                  </svg>
                  {" "}
                  {t('admin.ops.latencyHistogram')}
                  {" "}
                  <HelpTooltip content={t('admin.ops.tooltips.latencyHistogram')} />
                </h3>
              </div>
              <div className="ops-chart-plot md:flex-1 md:min-h-0" data-testid="ops-latency-plot">
                {state.value === 'ready' && chartData.value ? <Bar data={chartData.value} options={options.value} /> : <div className="flex h-full items-center justify-center">
                    {state.value === 'loading' ? <div className="animate-pulse text-sm text-gray-400">{t('common.loading')}</div> : <EmptyState title={t('common.noData')} description={t('admin.ops.charts.emptyRequest')} />}
                  </div>}
              </div>
            </div>
    </>
  )
}
