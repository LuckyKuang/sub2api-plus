/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */
// Ported 1:1 from frontend/src/components/admin/account/AccountStatsModal.vue
import { useSetup, ref, computed, watch, useI18n, cls } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { chartTooltipStyle } from '@/utils/chartTooltip'
import { useDocumentDarkMode } from '@/lib/vueCompatServices'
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
import { Line } from '@/lib/vueChartShim'
import { adminAPI } from '@/api/admin'
import type { Account, AccountUsageStatsResponse } from '@/types'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import { ModelDistributionChart } from '@/components/charts/ModelDistributionChart'
import { EndpointDistributionChart } from '@/components/charts/EndpointDistributionChart'

interface Props {
  show: boolean
  account: Account | null

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function AccountStatsModal(props: Props) {
  const $s = useSetup(function useSetupState(props: Props) {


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

    const { t } = useI18n()

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const loading = ref(false)
    const stats = ref<AccountUsageStatsResponse | null>(null)

    // Dark mode detection
    const isDarkMode = useDocumentDarkMode()

    // Chart colors
    const chartColors = computed(() => ({
      text: isDarkMode.value ? '#e5e5e5' : '#525252',
      grid: isDarkMode.value ? '#404040' : '#e5e5e5'
    }))

    // Line chart data
    const trendChartData = computed(() => {
      if (!stats.value?.history?.length) return null

      return {
        labels: stats.value.history.map((h) => h.label),
        datasets: [
          {
            label: t('usage.accountBilled') + ' (USD)',
            data: stats.value.history.map((h) => h.actual_cost),
            borderColor: '#3b82f6',
            backgroundColor: 'rgba(59, 130, 246, 0.1)',
            fill: true,
            tension: 0.3,
            yAxisID: 'y'
          },
          {
            label: t('usage.userBilled') + ' (USD)',
            data: stats.value.history.map((h) => h.user_cost),
            borderColor: '#10b981',
            backgroundColor: 'rgba(16, 185, 129, 0.08)',
            fill: false,
            tension: 0.3,
            borderDash: [5, 5],
            yAxisID: 'y'
          },
          {
            label: t('admin.accounts.stats.requests'),
            data: stats.value.history.map((h) => h.requests),
            borderColor: '#f97316',
            backgroundColor: 'rgba(249, 115, 22, 0.1)',
            fill: false,
            tension: 0.3,
            yAxisID: 'y1'
          }
        ]
      }
    })

    // Line chart options with dual Y-axis
    const lineChartOptions = computed(() => ({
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
            color: chartColors.value.text,
            usePointStyle: true,
            pointStyle: 'circle',
            padding: 15,
            font: {
              size: 11
            }
          }
        },
        tooltip: {
          ...chartTooltipStyle(isDarkMode.value),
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
            color: chartColors.value.grid
          },
          ticks: {
            color: chartColors.value.text,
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
            color: chartColors.value.grid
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
    }))

    // Load stats when modal opens
    watch(
      () => props.show,
      async (newVal) => {
        if (newVal && props.account) {
          await loadStats()
        } else {
          stats.value = null
        }
      }
    )

    const loadStats = async () => {
      if (!props.account) return

      loading.value = true
      try {
        stats.value = await adminAPI.accounts.getStats(props.account.id, 30)
      } catch (error) {
        console.error('Failed to load account stats:', error)
        stats.value = null
      } finally {
        loading.value = false
      }
    }

    const handleClose = () => {
      emit('close')
    }

    // Format helpers
    const formatCost = (value: number): string => {
      if (value >= 1000) {
        return (value / 1000).toFixed(2) + 'K'
      } else if (value >= 1) {
        return value.toFixed(2)
      } else if (value >= 0.01) {
        return value.toFixed(3)
      }
      return value.toFixed(4)
    }

    const formatNumber = (value: number): string => {
      if (value >= 1_000_000) {
        return (value / 1_000_000).toFixed(2) + 'M'
      } else if (value >= 1_000) {
        return (value / 1_000).toFixed(2) + 'K'
      }
      return value.toLocaleString()
    }

    const formatTokens = (value: number): string => {
      if (value >= 1_000_000_000) {
        return `${(value / 1_000_000_000).toFixed(2)}B`
      } else if (value >= 1_000_000) {
        return `${(value / 1_000_000).toFixed(2)}M`
      } else if (value >= 1_000) {
        return `${(value / 1_000).toFixed(2)}K`
      }
      return value.toLocaleString()
    }

    const formatDuration = (ms: number): string => {
      if (ms >= 1000) {
        return `${(ms / 1000).toFixed(2)}s`
      }
      return `${Math.round(ms)}ms`
    }

    return { t, handleClose, formatCost, formatNumber, formatTokens, formatDuration, loading, stats, trendChartData, lineChartOptions }
  }, props)
  const { t, handleClose, formatCost, formatNumber, formatTokens, formatDuration, loading, stats, trendChartData, lineChartOptions } = $s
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
                {props.account ? <div className="flex items-center justify-between rounded-lg border border-primary-200 bg-gradient-to-r from-primary-50 to-primary-100 p-3 dark:border-primary-700/50 dark:from-primary-900/20 dark:to-primary-800/20">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-primary-500 to-primary-600"><Icon className="text-white" name="chartBar" size="md" /></div>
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
                  </div> : null}
                {loading.value ? <div className="flex items-center justify-center py-12"><LoadingSpinner /></div> : stats.value ? <Fragment><div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                      <div className="card border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-4 dark:border-emerald-800/30 dark:from-emerald-900/10 dark:to-dark-700">
                        <div className="mb-2 flex items-center justify-between">
                          <span className="text-xs font-medium surface-muted">{t('admin.accounts.stats.totalCost')}</span>
                          <div className="rounded-lg bg-emerald-100/[0.15] p-1.5 dark:bg-emerald-900/30"><Icon className="text-emerald-600 dark:text-emerald-400" name="dollar" size="sm" /></div>
                        </div>
                        <p className="text-2xl font-bold text-gray-900 dark:text-white">{" $"}{formatCost(stats.value.summary.total_cost)}</p>
                        <p className="mt-1 text-xs surface-muted">
                          {t('admin.accounts.stats.accumulatedCost')}
                          {" "}
                          <span className="surface-muted">
                            {" ("}
                            {t('usage.userBilled')}
                            : $
                            {formatCost(stats.value.summary.total_user_cost)}
                            {" · "}
                            {t('admin.accounts.stats.standardCost')}
                            : $
                            {formatCost(stats.value.summary.total_standard_cost)}
                            {") "}
                          </span>
                        </p>
                      </div>
                      <div className="card border-blue-200 bg-gradient-to-br from-blue-50 to-white p-4 dark:border-blue-800/30 dark:from-blue-900/10 dark:to-dark-700">
                        <div className="mb-2 flex items-center justify-between">
                          <span className="text-xs font-medium surface-muted">{t('admin.accounts.stats.totalRequests')}</span>
                          <div className="rounded-lg bg-blue-100/[0.15] p-1.5 dark:bg-blue-900/30"><Icon className="text-blue-600 dark:text-blue-400" name="bolt" size="sm" /></div>
                        </div>
                        <p className="text-2xl font-bold text-gray-900 dark:text-white">{formatNumber(stats.value.summary.total_requests)}</p>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.stats.totalCalls')}</p>
                      </div>
                      <div className="card border-amber-200 bg-gradient-to-br from-amber-50 to-white p-4 dark:border-amber-800/30 dark:from-amber-900/10 dark:to-dark-700">
                        <div className="mb-2 flex items-center justify-between">
                          <span className="text-xs font-medium surface-muted">{t('admin.accounts.stats.avgDailyCost')}</span>
                          <div className="rounded-lg bg-amber-100/[0.15] p-1.5 dark:bg-amber-900/30"><Icon className="text-amber-600 dark:text-amber-400" name="calculator" size="sm" /></div>
                        </div>
                        <p className="text-2xl font-bold text-gray-900 dark:text-white">{" $"}{formatCost(stats.value.summary.avg_daily_cost)}</p>
                        <p className="mt-1 text-xs surface-muted">
                          {t('admin.accounts.stats.basedOnActualDays', {
                        days: stats.value.summary.actual_days_used
                      })}
                          {" "}
                          <span className="surface-muted">
                            {" ("}
                            {t('usage.userBilled')}
                            : $
                            {formatCost(stats.value.summary.avg_daily_user_cost)}
                            {") "}
                          </span>
                        </p>
                      </div>
                      <div className="card border-purple-200 bg-gradient-to-br from-purple-50 to-white p-4 dark:border-purple-800/30 dark:from-purple-900/10 dark:to-dark-700">
                        <div className="mb-2 flex items-center justify-between">
                          <span className="text-xs font-medium surface-muted">{t('admin.accounts.stats.avgDailyRequests')}</span>
                          <div className="rounded-lg bg-purple-100/[0.15] p-1.5 dark:bg-purple-900/30">
                            <svg className="h-4 w-4 text-purple-600 dark:text-purple-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth="2"
                                d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z"></path>
                            </svg>
                          </div>
                        </div>
                        <p className="text-2xl font-bold text-gray-900 dark:text-white">{formatNumber(Math.round(stats.value.summary.avg_daily_requests))}</p>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.stats.avgDailyUsage')}</p>
                      </div>
                    </div><div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                      <div className="card p-4">
                        <div className="mb-3 flex items-center gap-2">
                          <div className="rounded-lg bg-cyan-100/[0.15] p-1.5 dark:bg-cyan-900/30"><Icon className="text-cyan-600 dark:text-cyan-400" name="clock" size="sm" /></div>
                          <span className="text-sm font-semibold text-gray-900 dark:text-white">{t('admin.accounts.stats.todayOverview')}</span>
                        </div>
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs surface-muted">{t('usage.accountBilled')}</span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-white">${formatCost(stats.value.summary.today?.cost || 0)}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs surface-muted">{t('usage.userBilled')}</span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-white">${formatCost(stats.value.summary.today?.user_cost || 0)}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs surface-muted">{t('admin.accounts.stats.requests')}</span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-white">{formatNumber(stats.value.summary.today?.requests || 0)}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs surface-muted">{t('admin.accounts.stats.tokens')}</span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-white">{formatTokens(stats.value.summary.today?.tokens || 0)}</span>
                          </div>
                        </div>
                      </div>
                      <div className="card p-4">
                        <div className="mb-3 flex items-center gap-2">
                          <div className="rounded-lg bg-orange-100/[0.15] p-1.5 dark:bg-orange-900/30"><Icon className="text-orange-600 dark:text-orange-400" name="fire" size="sm" /></div>
                          <span className="text-sm font-semibold text-gray-900 dark:text-white">{t('admin.accounts.stats.highestCostDay')}</span>
                        </div>
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs surface-muted">{t('admin.accounts.stats.date')}</span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-white">{stats.value.summary.highest_cost_day?.label || '-'}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs surface-muted">{t('usage.accountBilled')}</span>
                            <span className="text-sm font-semibold text-orange-600 dark:text-orange-400">${formatCost(stats.value.summary.highest_cost_day?.cost || 0)}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs surface-muted">{t('usage.userBilled')}</span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-white">${formatCost(stats.value.summary.highest_cost_day?.user_cost || 0)}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs surface-muted">{t('admin.accounts.stats.requests')}</span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-white">{formatNumber(stats.value.summary.highest_cost_day?.requests || 0)}</span>
                          </div>
                        </div>
                      </div>
                      <div className="card p-4">
                        <div className="mb-3 flex items-center gap-2">
                          <div className="rounded-lg bg-indigo-100/[0.15] p-1.5 dark:bg-indigo-900/30"><Icon className="text-indigo-600 dark:text-indigo-400" name="trendingUp" size="sm" /></div>
                          <span className="text-sm font-semibold text-gray-900 dark:text-white">{t('admin.accounts.stats.highestRequestDay')}</span>
                        </div>
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs surface-muted">{t('admin.accounts.stats.date')}</span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-white">{stats.value.summary.highest_request_day?.label || '-'}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs surface-muted">{t('admin.accounts.stats.requests')}</span>
                            <span className="text-sm font-semibold text-indigo-600 dark:text-indigo-400">{formatNumber(stats.value.summary.highest_request_day?.requests || 0)}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs surface-muted">{t('usage.accountBilled')}</span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-white">${formatCost(stats.value.summary.highest_request_day?.cost || 0)}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs surface-muted">{t('usage.userBilled')}</span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-white">${formatCost(stats.value.summary.highest_request_day?.user_cost || 0)}</span>
                          </div>
                        </div>
                      </div>
                    </div><div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                      <div className="card p-4">
                        <div className="mb-3 flex items-center gap-2">
                          <div className="rounded-lg bg-teal-100/[0.15] p-1.5 dark:bg-teal-900/30"><Icon className="text-teal-600 dark:text-teal-400" name="cube" size="sm" /></div>
                          <span className="text-sm font-semibold text-gray-900 dark:text-white">{t('admin.accounts.stats.accumulatedTokens')}</span>
                        </div>
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs surface-muted">{t('admin.accounts.stats.totalTokens')}</span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-white">{formatTokens(stats.value.summary.total_tokens)}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs surface-muted">{t('admin.accounts.stats.dailyAvgTokens')}</span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-white">{formatTokens(Math.round(stats.value.summary.avg_daily_tokens))}</span>
                          </div>
                        </div>
                      </div>
                      <div className="card p-4">
                        <div className="mb-3 flex items-center gap-2">
                          <div className="rounded-lg bg-rose-100/[0.15] p-1.5 dark:bg-rose-900/30"><Icon className="text-rose-600 dark:text-rose-400" name="bolt" size="sm" /></div>
                          <span className="text-sm font-semibold text-gray-900 dark:text-white">{t('admin.accounts.stats.performance')}</span>
                        </div>
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs surface-muted">{t('admin.accounts.stats.avgResponseTime')}</span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-white">{formatDuration(stats.value.summary.avg_duration_ms)}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs surface-muted">{t('admin.accounts.stats.daysActive')}</span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-white">{stats.value.summary.actual_days_used}{" / "}{stats.value.summary.days}</span>
                          </div>
                        </div>
                      </div>
                      <div className="card p-4">
                        <div className="mb-3 flex items-center gap-2">
                          <div className="rounded-lg bg-lime-100/[0.15] p-1.5 dark:bg-lime-900/30"><Icon className="text-lime-600 dark:text-lime-400" name="clipboard" size="sm" /></div>
                          <span className="text-sm font-semibold text-gray-900 dark:text-white">{t('admin.accounts.stats.recentActivity')}</span>
                        </div>
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs surface-muted">{t('admin.accounts.stats.todayRequests')}</span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-white">{formatNumber(stats.value.summary.today?.requests || 0)}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs surface-muted">{t('admin.accounts.stats.todayTokens')}</span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-white">{formatTokens(stats.value.summary.today?.tokens || 0)}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs surface-muted">{t('admin.accounts.stats.todayCost')}</span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-white">${formatCost(stats.value.summary.today?.cost || 0)}</span>
                          </div>
                        </div>
                      </div>
                    </div><div className="card p-4">
                      <h3 className="mb-4 text-sm font-semibold text-gray-900 dark:text-white">{t('admin.accounts.stats.usageTrend')}</h3>
                      <div className="h-64">
                        {trendChartData.value ? <Line data={trendChartData.value} options={lineChartOptions.value} /> : <div className="flex h-full items-center justify-center text-sm surface-muted">{t('admin.dashboard.noDataAvailable')}</div>}
                      </div>
                    </div><ModelDistributionChart modelStats={stats.value.models} loading={false} /><EndpointDistributionChart endpointStats={stats.value.endpoints || []} loading={false} title={t('usage.inboundEndpoint')} /><EndpointDistributionChart endpointStats={stats.value.upstream_endpoints || []} loading={false} title={t('usage.upstreamEndpoint')} /></Fragment> : !loading.value ? <div className="flex flex-col items-center justify-center py-12 surface-muted">
                    <Icon className="mb-4 h-12 w-12" name="chartBar" size="xl" />
                    <p className="text-sm">{t('admin.accounts.stats.noData')}</p>
                  </div> : null}
              </div>
            </BaseDialog>
    </>
  )
}
