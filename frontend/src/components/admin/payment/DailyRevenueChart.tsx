import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler,
} from 'chart.js'
import { Line } from 'react-chartjs-2'
import { LoadingSpinner } from '@/components/common/primitives'
import { useDocumentDarkMode } from '@/composables/useDocumentDarkMode'
import { useChartTooltipStyle } from '@/utils/chartTooltip'
import type { DailyPaymentStats } from '@/types/payment'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler)

const colors = [
  ['rgb(59, 130, 246)', 'rgba(59, 130, 246, 0.1)'],
  ['rgb(168, 85, 247)', 'rgba(168, 85, 247, 0.1)'],
  ['rgb(245, 158, 11)', 'rgba(245, 158, 11, 0.1)'],
  ['rgb(239, 68, 68)', 'rgba(239, 68, 68, 0.1)'],
]

/** Port of frontend/src/components/admin/payment/DailyRevenueChart.vue. */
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
          const [borderColor, backgroundColor] = colors[index % colors.length]
          return {
            label: `${currency} ${t('payment.admin.revenue')}`,
            data: data.map(day => day.amount[currency] || 0),
            borderColor,
            backgroundColor,
            fill: true,
            tension: 0.3,
            pointRadius: 3,
            pointHoverRadius: 5,
          }
        }),
        {
          label: t('payment.admin.orderCount'),
          data: data.map(d => d.count),
          borderColor: 'rgb(16, 185, 129)',
          backgroundColor: 'rgba(16, 185, 129, 0.1)',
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
  return <div className="card p-4">
    <h3 className="mb-4 text-sm font-semibold text-gray-900 dark:text-white">{t('payment.admin.dailyRevenue')}</h3>
    <div className="h-64">
      {loading
        ? <div className="flex h-full items-center justify-center"><LoadingSpinner size="md" /></div>
        : chartData
          ? <Line data={chartData} options={chartOptions} />
          : <div className="flex h-full items-center justify-center text-sm surface-muted">{t('payment.admin.noData')}</div>}
    </div>
  </div>
}
