import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useChartTooltipStyle } from '@/utils/chartTooltip'
import { useDocumentDarkMode } from '@/hooks/useDocumentDarkMode'
import { Chart as ChartJS, BarElement, CategoryScale, Legend, LinearScale, Tooltip } from 'chart.js'
import { Bar } from '@/lib/chartShim'
import type { OpsLatencyHistogramResponse } from '@/api/admin/ops'
import type { ChartState } from '../types'
import { chartGradient } from '@/components/charts/chartFormat'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { EmptyState } from '@/components/common/primitives'

ChartJS.register(BarElement, CategoryScale, LinearScale, Tooltip, Legend)

interface Props {
  latencyData: OpsLatencyHistogramResponse | null
  loading: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpsLatencyChart(props: Props) {
  const isDarkMode = useDocumentDarkMode()
  const tooltipStyle = useChartTooltipStyle(isDarkMode)
  const tooltipStyleRef = useRef(tooltipStyle)
  tooltipStyleRef.current = tooltipStyle
  const { t } = useTranslation()

  const colors = {
    indigo: '#4f46e5',
    grid: isDarkMode ? '#3a3a3a' : '#e6e8f4',
    text: isDarkMode ? '#a6a6a6' : '#7a7f9a'
  }
  const hasData = (props.latencyData?.total_requests ?? 0) > 0
  const state: ChartState = hasData ? 'ready' : props.loading ? 'loading' : 'empty'
  const chartData = !props.latencyData || !hasData ? null : {
    labels: props.latencyData.buckets.map((b) => b.range),
    datasets: [
      {
        label: t('admin.ops.requests'),
        data: props.latencyData.buckets.map((b) => b.count),
        backgroundColor: chartGradient(colors.indigo, 0.75),
        borderRadius: 4,
        barPercentage: 0.6
      }
    ]
  }
  const options = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: tooltipStyleRef.current
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: { color: colors.text, font: { size: 10 } }
      },
      y: {
        beginAtZero: true,
        grid: { color: colors.grid, borderDash: [4, 4] },
        ticks: { color: colors.text, font: { size: 10 } }
      }
    }
  }

  return (
    <div className={cls("card flex flex-col md:h-full", props.className)} data-testid="ops-latency-chart">
      <div className="section-head shrink-0">
        <h3 className="card-title flex items-center gap-2">
          <svg className="h-4 w-4 text-indigo-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path>
          </svg>
          {" "}
          {t('admin.ops.latencyHistogram')}
          {" "}
          <HelpTooltip content={t('admin.ops.tooltips.latencyHistogram')} />
        </h3>
      </div>
      <div className="section-body flex min-h-0 flex-1 flex-col">
        <div className="ops-chart-plot md:flex-1 md:min-h-0" data-testid="ops-latency-plot">
          {state === 'ready' && chartData ? <Bar data={chartData} options={options} /> : <div className="flex h-full items-center justify-center">
            {state === 'loading' ? <div className="animate-pulse text-sm text-gray-400">{t('common.loading')}</div> : <EmptyState title={t('common.noData')} description={t('admin.ops.charts.emptyRequest')} />}
          </div>}
        </div>
      </div>
    </div>
  )
}
