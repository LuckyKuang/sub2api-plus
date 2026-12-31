/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { chartTooltipStyle } from '@/utils/chartTooltip'
import { useDocumentDarkMode } from '@/hooks/useDocumentDarkMode'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler
} from 'chart.js'
import { Line } from '@/lib/chartShim'
import { adminAPI } from '@/api/admin'
import type { Account, AccountUsageStatsResponse } from '@/types'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import { ModelDistributionChart } from '@/components/charts/ModelDistributionChart'
import { EndpointDistributionChart } from '@/components/charts/EndpointDistributionChart'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'
import type { Format } from '@number-flow/react'

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler
)

interface Props {
  show: boolean
  account: Account | null

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function AccountStatsModal(props: Props) {
  const { t } = useTranslation()
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = (event: string, ...args: any[]) => { const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

  const [loading, setLoading] = useState(false)
  const [stats, setStats] = useState<AccountUsageStatsResponse | null>(null)

  // Dark mode detection
  const isDarkMode = useDocumentDarkMode()

  // Chart colors
  const chartColors = {
    text: isDarkMode ? '#e5e5e5' : '#525252',
    grid: isDarkMode ? '#404040' : '#e5e5e5'
  }

  // Format helpers
  function formatCost(value: number): string {
    if (value >= 1000) {
      return (value / 1000).toFixed(2) + 'K'
    } else if (value >= 1) {
      return value.toFixed(2)
    } else if (value >= 0.01) {
      return value.toFixed(3)
    }
    return value.toFixed(4)
  }

  function formatNumber(value: number): string {
    if (value >= 1_000_000) {
      return (value / 1_000_000).toFixed(2) + 'M'
    } else if (value >= 1_000) {
      return (value / 1_000).toFixed(2) + 'K'
    }
    return value.toLocaleString()
  }

  function formatTokens(value: number): string {
    if (value >= 1_000_000_000) {
      return `${(value / 1_000_000_000).toFixed(2)}B`
    } else if (value >= 1_000_000) {
      return `${(value / 1_000_000).toFixed(2)}M`
    } else if (value >= 1_000) {
      return `${(value / 1_000).toFixed(2)}K`
    }
    return value.toLocaleString()
  }

  function formatDuration(ms: number): string {
    if (ms >= 1000) {
      return `${(ms / 1000).toFixed(2)}s`
    }
    return `${Math.round(ms)}ms`
  }

  // Formats mirror formatCost/formatNumber/formatTokens so the animated value
  // and the plain fallback render the same text.
  function costFormat(value: number): Format {
    const abs = Math.abs(value)
    if (abs >= 1000) return { notation: 'compact', minimumFractionDigits: 2, maximumFractionDigits: 2 }
    if (abs >= 1) return { minimumFractionDigits: 2, maximumFractionDigits: 2 }
    if (abs >= 0.01) return { minimumFractionDigits: 3, maximumFractionDigits: 3 }
    return { minimumFractionDigits: 4, maximumFractionDigits: 4 }
  }

  function numberFormat(value: number): Format {
    return Math.abs(value) >= 1000
      ? { notation: 'compact', minimumFractionDigits: 2, maximumFractionDigits: 2 }
      : { maximumFractionDigits: 0 }
  }

  // Line chart data
  const trendChartData = (() => {
    if (!stats?.history?.length) return null

    return {
      labels: stats.history.map((h) => h.label),
      datasets: [
        {
          label: t('usage.accountBilled') + ' (USD)',
          data: stats.history.map((h) => h.actual_cost),
          borderColor: '#3b82f6',
          backgroundColor: 'rgba(59, 130, 246, 0.1)',
          fill: true,
          tension: 0.3,
          yAxisID: 'y'
        },
        {
          label: t('usage.userBilled') + ' (USD)',
          data: stats.history.map((h) => h.user_cost),
          borderColor: '#10b981',
          backgroundColor: 'rgba(16, 185, 129, 0.08)',
          fill: false,
          tension: 0.3,
          borderDash: [5, 5],
          yAxisID: 'y'
        },
        {
          label: t('admin.accounts.stats.requests'),
          data: stats.history.map((h) => h.requests),
          borderColor: '#f97316',
          backgroundColor: 'rgba(249, 115, 22, 0.1)',
          fill: false,
          tension: 0.3,
          yAxisID: 'y1'
        }
      ]
    }
  })()

  // Line chart options with dual Y-axis
  const lineChartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: {
      intersect: false,
      mode: 'index' as const
    },
    plugins: {
      legend: {
        position: 'top' as const,
        labels: {
          color: chartColors.text,
          usePointStyle: true,
          pointStyle: 'circle',
          padding: 15,
          font: {
            size: 11
          }
        }
      },
      tooltip: {
        ...chartTooltipStyle(isDarkMode),
        callbacks: {
          label: (context: any) => {
            const label = context.dataset.label || ''
            const value = context.raw
            if (label.includes('USD')) {
              return `${label}: $${formatCost(value)}`
            }
            return `${label}: ${formatNumber(value)}`
          }
        }
      }
    },
    scales: {
      x: {
        grid: {
          color: chartColors.grid
        },
        ticks: {
          color: chartColors.text,
          font: {
            size: 10
          },
          maxRotation: 45,
          minRotation: 0
        }
      },
      y: {
        type: 'linear' as const,
        display: true,
        position: 'left' as const,
        grid: {
          color: chartColors.grid
        },
        ticks: {
          color: '#3b82f6',
          font: {
            size: 10
          },
          callback: (value: string | number) => '$' + formatCost(Number(value))
        },
        title: {
          display: true,
          text: t('usage.accountBilled') + ' (USD)',
          color: '#3b82f6',
          font: {
            size: 11
          }
        }
      },
      y1: {
        type: 'linear' as const,
        display: true,
        position: 'right' as const,
        grid: {
          drawOnChartArea: false
        },
        ticks: {
          color: '#f97316',
          font: {
            size: 10
          },
          callback: (value: string | number) => formatNumber(Number(value))
        },
        title: {
          display: true,
          text: t('admin.accounts.stats.requests'),
          color: '#f97316',
          font: {
            size: 11
          }
        }
      }
    }
  }

  const loadStats = async () => {
    const account = propsRef.current.account
    if (!account) return

    setLoading(true)
    try {
      setStats(await adminAPI.accounts.getStats(account.id, 30))
    } catch (error) {
      console.error('Failed to load account stats:', error)
      setStats(null)
    } finally {
      setLoading(false)
    }
  }

  // Load stats when modal opens
  const previousShow = useRef(props.show)
  useEffect(() => {
    if (props.show === previousShow.current) return
    previousShow.current = props.show
    if (props.show && propsRef.current.account) {
      void loadStats()
    } else {
      setStats(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.show])

  const handleClose = () => {
    emit('close')
  }

  return (
    <>
      <BaseDialog open={props.show}
        title={t('admin.accounts.usageStatistics')}
        width="extra-wide"
        onClose={handleClose}
        footer={<Fragment><div className="flex justify-end">
          <button className="rounded-lg px-4 py-2 text-sm font-medium transition-colors hover:surface-hover dark:hover:bg-dark-500 surface-control surface-muted"
            onClick={handleClose}>{t('common.close')}</button>
        </div></Fragment>}>
        <div className="space-y-6">
          {props.account ? <div className="modal-section">
            <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-primary"><Icon className="text-white" name="chartBar" size="md" /></div>
              <div>
                <div className="font-semibold text-gray-900 dark:text-gray-100">{props.account.name}</div>
                <div className="text-xs surface-muted">{t('admin.accounts.last30DaysUsage')}</div>
              </div>
            </div>
            <span className={cls([
              'rounded-md px-2.5 py-1 text-xs font-semibold',
              props.account.status === 'active'
                ? 'bg-green-100/[0.15] text-green-700 dark:bg-green-500/20 dark:text-green-400'
                : 'surface-inset text-gray-600 dark:text-gray-400'
            ])}>{props.account.status}</span>
            </div>
          </div> : null}
          {loading ? <div className="flex items-center justify-center py-12"><LoadingSpinner /></div> : stats ? <Fragment><div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="card kpi-card tone-emerald">
              <div className="kpi-top">
                <span>{t('admin.accounts.stats.totalCost')}</span>
                <div className="kpi-icon"><Icon name="dollar" size="sm" /></div>
              </div>
              <p className="kpi-value"><NumberFlowValue value={stats.summary.total_cost} format={costFormat(stats.summary.total_cost)} prefix="$" locales="en-US" /></p>
              <p className="kpi-meta">
                {t('admin.accounts.stats.accumulatedCost')}
                {" "}
                <span>
                  {" ("}
                  {t('usage.userBilled')}
                  : $
                  {formatCost(stats.summary.total_user_cost)}
                  {" · "}
                  {t('admin.accounts.stats.standardCost')}
                  : $
                  {formatCost(stats.summary.total_standard_cost)}
                  {") "}
                </span>
              </p>
            </div>
            <div className="card kpi-card tone-cyan">
              <div className="kpi-top">
                <span>{t('admin.accounts.stats.totalRequests')}</span>
                <div className="kpi-icon"><Icon name="bolt" size="sm" /></div>
              </div>
              <p className="kpi-value"><NumberFlowValue value={stats.summary.total_requests} format={numberFormat(stats.summary.total_requests)} locales="en-US" /></p>
              <p className="kpi-meta">{t('admin.accounts.stats.totalCalls')}</p>
            </div>
            <div className="card kpi-card tone-amber">
              <div className="kpi-top">
                <span>{t('admin.accounts.stats.avgDailyCost')}</span>
                <div className="kpi-icon"><Icon name="calculator" size="sm" /></div>
              </div>
              <p className="kpi-value"><NumberFlowValue value={stats.summary.avg_daily_cost} format={costFormat(stats.summary.avg_daily_cost)} prefix="$" locales="en-US" /></p>
              <p className="kpi-meta">
                {t('admin.accounts.stats.basedOnActualDays', {
                  days: stats.summary.actual_days_used
                })}
                {" "}
                <span>
                  {" ("}
                  {t('usage.userBilled')}
                  : $
                  {formatCost(stats.summary.avg_daily_user_cost)}
                  {") "}
                </span>
              </p>
            </div>
            <div className="card kpi-card tone-pink">
              <div className="kpi-top">
                <span>{t('admin.accounts.stats.avgDailyRequests')}</span>
                <div className="kpi-icon">
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z"></path>
                  </svg>
                </div>
              </div>
              <p className="kpi-value"><NumberFlowValue value={Math.round(stats.summary.avg_daily_requests)} format={numberFormat(Math.round(stats.summary.avg_daily_requests))} locales="en-US" /></p>
              <p className="kpi-meta">{t('admin.accounts.stats.avgDailyUsage')}</p>
            </div>
          </div><div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="surface-subcard p-4">
              <div className="mb-3 flex items-center gap-2">
                <div className="rounded-lg bg-cyan-100/[0.15] p-1.5 dark:bg-cyan-900/30"><Icon className="text-cyan-600 dark:text-cyan-400" name="clock" size="sm" /></div>
                <span className="modal-section-title">{t('admin.accounts.stats.todayOverview')}</span>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs surface-muted">{t('usage.accountBilled')}</span>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">${formatCost(stats.summary.today?.cost || 0)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs surface-muted">{t('usage.userBilled')}</span>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">${formatCost(stats.summary.today?.user_cost || 0)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs surface-muted">{t('admin.accounts.stats.requests')}</span>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">{formatNumber(stats.summary.today?.requests || 0)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs surface-muted">{t('admin.accounts.stats.tokens')}</span>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">{formatTokens(stats.summary.today?.tokens || 0)}</span>
                </div>
              </div>
            </div>
            <div className="surface-subcard p-4">
              <div className="mb-3 flex items-center gap-2">
                <div className="rounded-lg bg-orange-100/[0.15] p-1.5 dark:bg-orange-900/30"><Icon className="text-orange-600 dark:text-orange-400" name="fire" size="sm" /></div>
                <span className="modal-section-title">{t('admin.accounts.stats.highestCostDay')}</span>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs surface-muted">{t('admin.accounts.stats.date')}</span>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">{stats.summary.highest_cost_day?.label || '-'}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs surface-muted">{t('usage.accountBilled')}</span>
                  <span className="text-sm font-semibold text-orange-600 dark:text-orange-400">${formatCost(stats.summary.highest_cost_day?.cost || 0)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs surface-muted">{t('usage.userBilled')}</span>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">${formatCost(stats.summary.highest_cost_day?.user_cost || 0)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs surface-muted">{t('admin.accounts.stats.requests')}</span>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">{formatNumber(stats.summary.highest_cost_day?.requests || 0)}</span>
                </div>
              </div>
            </div>
            <div className="surface-subcard p-4">
              <div className="mb-3 flex items-center gap-2">
                <div className="rounded-lg bg-indigo-100/[0.15] p-1.5 dark:bg-indigo-900/30"><Icon className="text-indigo-600 dark:text-indigo-400" name="trendingUp" size="sm" /></div>
                <span className="modal-section-title">{t('admin.accounts.stats.highestRequestDay')}</span>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs surface-muted">{t('admin.accounts.stats.date')}</span>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">{stats.summary.highest_request_day?.label || '-'}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs surface-muted">{t('admin.accounts.stats.requests')}</span>
                  <span className="text-sm font-semibold text-indigo-600 dark:text-indigo-400">{formatNumber(stats.summary.highest_request_day?.requests || 0)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs surface-muted">{t('usage.accountBilled')}</span>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">${formatCost(stats.summary.highest_request_day?.cost || 0)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs surface-muted">{t('usage.userBilled')}</span>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">${formatCost(stats.summary.highest_request_day?.user_cost || 0)}</span>
                </div>
              </div>
            </div>
          </div><div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="surface-subcard p-4">
              <div className="mb-3 flex items-center gap-2">
                <div className="rounded-lg bg-teal-100/[0.15] p-1.5 dark:bg-teal-900/30"><Icon className="text-teal-600 dark:text-teal-400" name="cube" size="sm" /></div>
                <span className="modal-section-title">{t('admin.accounts.stats.accumulatedTokens')}</span>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs surface-muted">{t('admin.accounts.stats.totalTokens')}</span>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">{formatTokens(stats.summary.total_tokens)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs surface-muted">{t('admin.accounts.stats.dailyAvgTokens')}</span>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">{formatTokens(Math.round(stats.summary.avg_daily_tokens))}</span>
                </div>
              </div>
            </div>
            <div className="surface-subcard p-4">
              <div className="mb-3 flex items-center gap-2">
                <div className="rounded-lg bg-rose-100/[0.15] p-1.5 dark:bg-rose-900/30"><Icon className="text-rose-600 dark:text-rose-400" name="bolt" size="sm" /></div>
                <span className="modal-section-title">{t('admin.accounts.stats.performance')}</span>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs surface-muted">{t('admin.accounts.stats.avgResponseTime')}</span>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">{formatDuration(stats.summary.avg_duration_ms)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs surface-muted">{t('admin.accounts.stats.daysActive')}</span>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">{stats.summary.actual_days_used}{" / "}{stats.summary.days}</span>
                </div>
              </div>
            </div>
            <div className="surface-subcard p-4">
              <div className="mb-3 flex items-center gap-2">
                <div className="rounded-lg bg-lime-100/[0.15] p-1.5 dark:bg-lime-900/30"><Icon className="text-lime-600 dark:text-lime-400" name="clipboard" size="sm" /></div>
                <span className="modal-section-title">{t('admin.accounts.stats.recentActivity')}</span>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs surface-muted">{t('admin.accounts.stats.todayRequests')}</span>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">{formatNumber(stats.summary.today?.requests || 0)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs surface-muted">{t('admin.accounts.stats.todayTokens')}</span>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">{formatTokens(stats.summary.today?.tokens || 0)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs surface-muted">{t('admin.accounts.stats.todayCost')}</span>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">${formatCost(stats.summary.today?.cost || 0)}</span>
                </div>
              </div>
            </div>
          </div><div className="surface-subcard p-4">
            <h3 className="modal-section-title mb-4">{t('admin.accounts.stats.usageTrend')}</h3>
            <div className="h-64">
              {trendChartData ? <Line data={trendChartData} options={lineChartOptions} /> : <div className="flex h-full items-center justify-center text-sm surface-muted">{t('admin.dashboard.noDataAvailable')}</div>}
            </div>
          </div><ModelDistributionChart modelStats={stats.models} loading={false} /><EndpointDistributionChart endpointStats={stats.endpoints || []} loading={false} title={t('usage.inboundEndpoint')} /><EndpointDistributionChart endpointStats={stats.upstream_endpoints || []} loading={false} title={t('usage.upstreamEndpoint')} /></Fragment> : !loading ? <div className="state-card surface-muted">
            <Icon name="chartBar" size="xl" />
            <p className="text-sm">{t('admin.accounts.stats.noData')}</p>
          </div> : null}
        </div>
      </BaseDialog>
    </>
  )
}
