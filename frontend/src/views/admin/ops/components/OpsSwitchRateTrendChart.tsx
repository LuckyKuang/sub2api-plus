import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { chartTooltipStyle } from '@/utils/chartTooltip'
import { useDocumentDarkMode } from '@/hooks/useDocumentDarkMode'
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
import { Line } from '@/lib/chartShim'
import type { OpsThroughputTrendPoint } from '@/api/admin/ops'
import type { ChartState } from '../types'
import { formatHistoryLabel, sumNumbers } from '../utils/opsFormatters'
import { chartGradient } from '@/components/charts/chartFormat'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { EmptyState } from '@/components/common/primitives'

ChartJS.register(Title, Tooltip, Legend, LineElement, LinearScale, PointElement, CategoryScale, Filler)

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
  const { t } = useTranslation()
  const isDarkMode = useDocumentDarkMode()
  const colors = {
    teal: '#06b6d4',
    tealAlpha: chartGradient('#06b6d4', 0.22),
    grid: isDarkMode ? '#272d52' : '#e6e8f4',
    text: isDarkMode ? '#8b91b8' : '#7a7f9a'
  }
  const totalRequests = sumNumbers(props.points.map((p) => p.request_count))

  const chartData = !props.points.length || totalRequests <= 0 ? null : {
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
        borderColor: colors.teal,
        backgroundColor: colors.tealAlpha,
        fill: true,
        tension: 0.35,
        pointRadius: 0,
        pointHitRadius: 10
      }
    ]
  }

  const state: ChartState = chartData ? 'ready' : props.loading ? 'loading' : 'empty'

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { intersect: false, mode: 'index' as const },
    plugins: {
      legend: {
        position: 'top' as const,
        align: 'end' as const,
        labels: { color: colors.text, usePointStyle: true, boxWidth: 6, font: { size: 10 } }
      },
      tooltip: {
        ...chartTooltipStyle(isDarkMode),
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
          color: colors.text,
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
        grid: { color: colors.grid, borderDash: [4, 4] },
        ticks: {
          color: colors.text,
          font: { size: 10 },
          callback: (value: any) => Number(value).toFixed(3)
        }
      }
    }
  }

  return (
    <div className={cls("card flex h-full flex-col", props.className)}>
      <div className="section-head shrink-0">
        <h3 className="card-title flex items-center gap-2">
          <svg className="h-4 w-4 text-cyan-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 7h10M7 12h6m-6 5h3"></path>
          </svg>
          {" "}
          {t('admin.ops.switchRateTrend')}
          {" "}
          {!props.fullscreen ? <HelpTooltip content={t('admin.ops.tooltips.switchRateTrend')} /> : null}
        </h3>
      </div>
      <div className="section-body flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1">
          {state === 'ready' && chartData ? <Line data={chartData} options={options} /> : <div className="flex h-full items-center justify-center">
            {state === 'loading' ? <div className="animate-pulse text-sm text-gray-400">{t('common.loading')}</div> : <EmptyState title={t('common.noData')} description={t('admin.ops.charts.emptyRequest')} />}
          </div>}
        </div>
      </div>
    </div>
  )
}
