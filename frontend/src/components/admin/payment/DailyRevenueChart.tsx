import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler,
} from 'chart.js'
import { Line } from 'react-chartjs-2'
import { LoadingSpinner } from '@/components/common/primitives'
import { useDocumentDarkMode } from '@/hooks/useDocumentDarkMode'
import { useChartTooltipStyle } from '@/utils/chartTooltip'
import { chartGradient } from '@/components/charts/chartFormat'
import type { DailyPaymentStats } from '@/types/payment'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler)

const colors = [
  { line: '#4f46e5', fill: chartGradient('#4f46e5', 0.24) },
  { line: '#06b6d4', fill: chartGradient('#06b6d4', 0.24) },
  { line: '#f59e0b', fill: chartGradient('#f59e0b', 0.2) },
  { line: '#ec4899', fill: chartGradient('#ec4899', 0.2) },
]

export function DailyRevenueChart({ data, loading = false }: { data: DailyPaymentStats[]; loading?: boolean }) {
  const { t } = useTranslation()
  const isDarkMode = useDocumentDarkMode()
  const tooltipStyle = useChartTooltipStyle(isDarkMode)
  const chartData = useMemo(() => {
    if (!data || data.length === 0) return null
    const currencies = [...new Set(data.flatMap(day => Object.keys(day.amount)))].sort()
    return {
      labels: data.map(d => d.date),
      datasets: [
        ...currencies.map((currency, index) => {
          const { line, fill } = colors[index % colors.length]
          return {
            label: `${currency} ${t('payment.admin.revenue')}`,
            data: data.map(day => day.amount[currency] || 0),
            borderColor: line,
            backgroundColor: fill,
            fill: true,
            tension: 0.3,
            pointRadius: 3,
            pointHoverRadius: 5,
          }
        }),
        {
          label: t('payment.admin.orderCount'),
          data: data.map(d => d.count),
          borderColor: '#10b981',
          backgroundColor: chartGradient('#10b981', 0.16),
          fill: false,
          tension: 0.3,
          pointRadius: 3,
          pointHoverRadius: 5,
          yAxisID: 'y1',
        },
      ],
    }
  }, [data, t])
  const chartOptions = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index' as const, intersect: false },
    scales: {
      y: {
        type: 'linear' as const,
        display: true,
        position: 'left' as const,
        title: { display: true, text: t('payment.admin.revenue') },
      },
      y1: {
        type: 'linear' as const,
        display: true,
        position: 'right' as const,
        title: { display: true, text: t('payment.admin.orderCount') },
        grid: { drawOnChartArea: false },
      },
    },
    plugins: {
      legend: { position: 'top' as const },
      tooltip: tooltipStyle,
    },
  }), [t, isDarkMode, tooltipStyle])
  return <div className="card">
    <div className="section-head"><h3 className="card-title">{t('payment.admin.dailyRevenue')}</h3></div>
    <div className="section-body">
      <div className="h-64">
        {loading
          ? <div className="flex h-full items-center justify-center"><LoadingSpinner size="md" /></div>
          : chartData
            ? <Line data={chartData} options={chartOptions} />
            : <div className="flex h-full items-center justify-center text-sm surface-muted">{t('payment.admin.noData')}</div>}
      </div>
    </div>
  </div>
}
