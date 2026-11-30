<template>
  <AppLayout workspace>
    <div class="workspace-page admin-dashboard">
      <div class="card workspace-fixed dashboard-overview p-3" data-testid="admin-dashboard-overview">
        <div class="dashboard-toolbar dashboard-overview-bar flex flex-wrap items-center gap-2.5 border-b border-[var(--surface-edge)] pb-2.5">
          <div class="flex min-w-0 max-w-full flex-wrap items-center gap-x-3 gap-y-2">
            <div class="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              <span class="text-xs font-medium sm:text-[13px] surface-muted"
                >{{ t('admin.dashboard.timeRange') }}:</span
              >
              <DateRangePicker
                class="min-w-0 max-w-full"
                v-model:start-date="startDate"
                v-model:end-date="endDate"
                @change="onDateRangeChange"
              />
            </div>
            <div class="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              <span class="text-xs font-medium sm:text-[13px] surface-muted"
                >{{ t('admin.dashboard.granularity') }}:</span
              >
              <div class="w-24 min-w-0 max-w-full">
                <Select
                  v-model="granularity"
                  :options="granularityOptions"
                  @change="loadChartData"
                />
              </div>
            </div>
          </div>

          <div class="dashboard-refresh flex flex-wrap items-center gap-2 sm:ml-auto">
            <button
              type="button"
              :disabled="chartsLoading || usageStatsLoading || overviewRefresh.fetching.value"
              class="btn btn-secondary"
              @click="refreshAll"
            >
              {{ t('common.refresh') }}
            </button>
            <RefreshControl :state="overviewRefresh" />
            <button
              v-if="!stats && overviewRefresh.error.value"
              type="button"
              class="btn btn-secondary"
              @click="refreshAll"
            >
              {{ t('inspection.retry') }}
            </button>
          </div>
        </div>

        <div
          v-if="usageStatsError"
          role="alert"
          data-testid="dashboard-usage-stats-error"
          class="surface-subcard mt-2.5 flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs text-red-600 dark:text-red-400"
        >
          <span>{{ usageStatsError }}</span>
          <button type="button" class="btn btn-secondary btn-sm" @click="loadUsageStats(true)">
            {{ t('inspection.retry') }}
          </button>
        </div>

        <div v-if="loading && !stats" class="mt-2.5 flex flex-col gap-2.5" data-testid="dashboard-overview-skeleton">
          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
            <div v-for="n in 4" :key="`main-sk-${n}`" class="surface-subcard p-3">
              <div class="skeleton h-3 w-20"></div>
              <div class="skeleton mt-2 h-7 w-28"></div>
              <div class="skeleton mt-2 h-3 w-36"></div>
              <div class="mt-2.5 border-t border-[var(--surface-edge)] pt-2">
                <div class="skeleton h-3 w-full"></div>
              </div>
            </div>
          </div>
          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
            <div v-for="n in 4" :key="`res-sk-${n}`" class="surface-subcard px-3 py-2">
              <div class="skeleton h-4 w-32"></div>
            </div>
          </div>
        </div>

        <div v-else-if="stats" class="mt-2.5 flex flex-col gap-2.5">
          <div class="dashboard-kpi-primary grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
            <!-- Total Requests -->
            <div class="surface-subcard flex flex-col justify-between p-3">
              <div>
                <div class="flex items-center justify-between gap-2">
                  <p class="text-xs font-medium surface-muted">{{ t('usage.totalRequests') }}</p>
                  <span class="dashboard-range-tag">{{ t('admin.dashboard.selectedRange') }}</span>
                </div>
                <p class="mt-1 text-2xl font-bold tracking-tight tabular-nums text-gray-900 dark:text-white">
                  {{ formatNumber(usageStats?.total_requests ?? 0) }}
                </p>
                <p class="mt-0.5 text-xs surface-muted">
                  {{ t('admin.dashboard.requestsInRange') }}
                </p>
              </div>
              <div class="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--surface-edge)] pt-2 text-xs tabular-nums surface-muted">
                <span>{{ t('admin.dashboard.todayLabel') }} {{ formatNumber(stats.today_requests) }}</span>
                <span>{{ t('admin.dashboard.cumulativeLabel') }} {{ formatNumber(stats.total_requests) }}</span>
              </div>
            </div>

            <!-- Total Tokens -->
            <div class="surface-subcard flex flex-col justify-between p-3">
              <div>
                <div class="flex items-center justify-between gap-2">
                  <p class="text-xs font-medium surface-muted">{{ t('usage.totalTokens') }}</p>
                  <span class="dashboard-range-tag">{{ t('admin.dashboard.selectedRange') }}</span>
                </div>
                <p class="mt-1 text-2xl font-bold tracking-tight tabular-nums text-gray-900 dark:text-white">
                  {{ formatTokens(usageStats?.total_tokens ?? 0) }}
                </p>
                <p class="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs tabular-nums surface-muted">
                  <span>{{ t('dashboard.input') }} {{ rangeTokenShare(usageStats?.total_input_tokens) }}</span>
                  <span aria-hidden="true">·</span>
                  <span>{{ t('dashboard.output') }} {{ rangeTokenShare(usageStats?.total_output_tokens) }}</span>
                  <span aria-hidden="true">·</span>
                  <span class="group relative inline-flex cursor-help items-center gap-0.5" tabindex="0">
                    <span>{{ t('dashboard.cache') }} {{ rangeTokenShare(rangeCacheTokens) }}</span>
                    <svg class="h-3.5 w-3.5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span class="dashboard-cache-popover pointer-events-none absolute left-1/2 top-full z-30 mt-2 hidden w-56 -translate-x-1/2 border border-[var(--surface-edge)] p-3 text-left text-xs shadow-lg group-hover:block group-focus:block surface-panel surface-muted">
                      <span class="mb-2 block font-medium text-gray-900 dark:text-white">
                        {{ t('usage.cacheBreakdown') }}
                      </span>
                      <span class="flex items-center justify-between gap-3">
                        <span>{{ t('usage.cacheCreationTokensLabel') }}</span>
                        <span class="tabular-nums">
                          {{ formatTokens(usageStats?.total_cache_creation_tokens ?? 0) }} ({{ rangeTokenShare(usageStats?.total_cache_creation_tokens) }})
                        </span>
                      </span>
                      <span class="mt-1 flex items-center justify-between gap-3">
                        <span>{{ t('usage.cacheReadTokensLabel') }}</span>
                        <span class="tabular-nums">
                          {{ formatTokens(usageStats?.total_cache_read_tokens ?? 0) }} ({{ rangeTokenShare(usageStats?.total_cache_read_tokens) }})
                        </span>
                      </span>
                    </span>
                  </span>
                </p>
              </div>
              <div class="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--surface-edge)] pt-2 text-xs tabular-nums surface-muted">
                <span>{{ t('admin.dashboard.todayLabel') }} {{ formatTokens(stats.today_tokens) }}</span>
                <span>{{ t('admin.dashboard.cumulativeLabel') }} {{ formatTokens(stats.total_tokens) }}</span>
              </div>
            </div>

            <!-- Total Cost -->
            <div class="surface-subcard flex flex-col justify-between p-3">
              <div>
                <div class="flex items-center justify-between gap-2">
                  <p class="text-xs font-medium surface-muted">{{ t('usage.totalCost') }}</p>
                  <span class="dashboard-range-tag">{{ t('admin.dashboard.selectedRange') }}</span>
                </div>
                <p class="mt-1 text-2xl font-bold tracking-tight tabular-nums text-green-600 dark:text-green-400">
                  ${{ formatCost(usageStats?.total_actual_cost ?? 0) }}
                </p>
                <p class="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs tabular-nums surface-muted">
                  <span class="text-orange-500 dark:text-orange-400">
                    {{ t('admin.dashboard.accountCost') }} ${{ formatCost(usageStats?.total_account_cost ?? 0) }}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {{ t('admin.dashboard.standard') }} ${{ formatCost(usageStats?.total_cost ?? 0) }}
                  </span>
                </p>
              </div>
              <div class="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--surface-edge)] pt-2 text-xs tabular-nums surface-muted">
                <span :title="`${t('admin.dashboard.actual')} $${formatCost(stats.today_actual_cost)} / ${t('admin.dashboard.accountCost')} $${formatCost(stats.today_account_cost)} / ${t('admin.dashboard.standard')} $${formatCost(stats.today_cost)}`">
                  {{ t('admin.dashboard.todayLabel') }} ${{ formatCost(stats.today_actual_cost) }}
                </span>
                <span :title="`${t('admin.dashboard.actual')} $${formatCost(stats.total_actual_cost)} / ${t('admin.dashboard.accountCost')} $${formatCost(stats.total_account_cost)} / ${t('admin.dashboard.standard')} $${formatCost(stats.total_cost)}`">
                  {{ t('admin.dashboard.cumulativeLabel') }} ${{ formatCost(stats.total_actual_cost) }}
                </span>
              </div>
            </div>

            <!-- Avg Duration -->
            <div class="surface-subcard flex flex-col justify-between p-3">
              <div>
                <div class="flex items-center justify-between gap-2">
                  <p class="text-xs font-medium surface-muted">{{ t('usage.avgDuration') }}</p>
                  <span class="dashboard-range-tag">{{ t('admin.dashboard.selectedRange') }}</span>
                </div>
                <p class="mt-1 text-2xl font-bold tracking-tight tabular-nums text-gray-900 dark:text-white">
                  {{ formatDuration(usageStats?.average_duration_ms ?? 0) }}
                </p>
                <p class="mt-0.5 text-xs surface-muted">
                  {{ t('admin.dashboard.avgDurationInRange') }}
                </p>
              </div>
              <div class="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--surface-edge)] pt-2 text-xs tabular-nums surface-muted">
                <span>{{ t('admin.dashboard.historicalAvg') }} {{ formatDuration(stats.average_duration_ms) }}</span>
              </div>
            </div>
          </div>

          <div class="dashboard-kpi-resources grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
            <!-- API Keys -->
            <div class="surface-subcard flex items-center justify-between gap-2 px-3 py-2 tabular-nums">
              <div class="flex min-w-0 items-center gap-2">
                <Icon name="key" size="sm" class="shrink-0 surface-muted" :stroke-width="2" />
                <span class="truncate text-xs surface-muted">{{ t('admin.dashboard.apiKeys') }}</span>
                <span class="text-sm font-semibold text-gray-900 dark:text-white">{{ formatNumber(stats.total_api_keys) }}</span>
              </div>
              <span class="shrink-0 text-xs text-green-600 dark:text-green-400">
                {{ formatNumber(stats.active_api_keys) }} {{ t('common.active') }}
              </span>
            </div>

            <!-- Accounts -->
            <div class="surface-subcard flex items-center justify-between gap-2 px-3 py-2 tabular-nums">
              <div class="flex min-w-0 items-center gap-2">
                <Icon name="server" size="sm" class="shrink-0 surface-muted" :stroke-width="2" />
                <span class="truncate text-xs surface-muted">{{ t('admin.dashboard.accounts') }}</span>
                <span class="text-sm font-semibold text-gray-900 dark:text-white">{{ formatNumber(stats.total_accounts) }}</span>
              </div>
              <div class="flex shrink-0 items-center gap-1.5 text-xs">
                <span class="text-green-600 dark:text-green-400">{{ formatNumber(stats.normal_accounts) }} {{ t('common.active') }}</span>
                <span v-if="stats.error_accounts > 0" class="text-red-500">{{ formatNumber(stats.error_accounts) }} {{ t('common.error') }}</span>
              </div>
            </div>

            <!-- Users -->
            <div class="surface-subcard flex items-center justify-between gap-2 px-3 py-2 tabular-nums">
              <div class="flex min-w-0 items-center gap-2">
                <Icon name="userPlus" size="sm" class="shrink-0 surface-muted" :stroke-width="2" />
                <span class="truncate text-xs surface-muted">{{ t('admin.dashboard.users') }}</span>
                <span class="text-sm font-semibold text-gray-900 dark:text-white">{{ formatNumber(stats.total_users) }}</span>
              </div>
              <span class="shrink-0 text-xs surface-muted">
                <span class="text-emerald-600 dark:text-emerald-400">+{{ formatNumber(stats.today_new_users) }} {{ t('admin.dashboard.todayLabel') }}</span>
                <span class="mx-1" aria-hidden="true">·</span>
                <span>{{ formatNumber(stats.active_users) }} {{ t('admin.dashboard.active') }}</span>
              </span>
            </div>

            <!-- Performance -->
            <div class="surface-subcard flex items-center justify-between gap-2 px-3 py-2 tabular-nums">
              <div class="flex min-w-0 items-center gap-2">
                <Icon name="bolt" size="sm" class="shrink-0 surface-muted" :stroke-width="2" />
                <span class="truncate text-xs surface-muted">{{ t('admin.dashboard.performance') }}</span>
                <span class="text-sm font-semibold text-gray-900 dark:text-white">{{ formatTokens(stats.rpm) }} RPM</span>
              </div>
              <span class="shrink-0 text-xs font-medium text-violet-600 dark:text-violet-400">
                {{ formatTokens(stats.tpm) }} TPM
              </span>
            </div>
          </div>
        </div>
      </div>

      <template v-if="stats">
        <WorkspaceTabs
          v-if="compactCharts"
          v-model="chartTab"
          class="workspace-fixed"
          :tabs="dashboardTabs"
          :label="t('workspace.charts')"
        />
        <div class="workspace-body dashboard-charts">
          <!-- Row 1: Model Distribution | Group & Endpoint Distribution -->
          <div v-show="!compactCharts || chartTab === 'models'" class="dashboard-chart-grid grid grid-cols-1 gap-3 lg:grid-cols-2">
            <ModelDistributionChart
              workspace
              :model-stats="modelStats"
              :enable-ranking-view="true"
              :ranking-items="rankingItems"
              :ranking-total-actual-cost="rankingTotalActualCost"
              :ranking-total-requests="rankingTotalRequests"
              :ranking-total-tokens="rankingTotalTokens"
              :loading="chartsLoading"
              :ranking-loading="rankingLoading"
              :ranking-error="rankingError"
              :start-date="startDate"
              :end-date="endDate"
              @ranking-click="goToUserUsage"
            />
            <GroupEndpointDistributionCard
              workspace
              :group-stats="groupStats"
              :inbound-endpoint-stats="inboundEndpointStats"
              :upstream-endpoint-stats="upstreamEndpointStats"
              :endpoint-path-stats="endpointPathStats"
              :group-loading="chartsLoading"
              :endpoint-loading="usageStatsLoading"
              :start-date="startDate"
              :end-date="endDate"
            />
          </div>

          <!-- Row 2: Token Usage Trend (Full Width) -->
          <div v-show="!compactCharts || chartTab === 'models'">
            <TokenUsageTrend
              full-width
              :trend-data="trendData"
              :loading="chartsLoading"
            />
          </div>

          <!-- Row 3: Recent Usage (Top 12) (Full Width) -->
          <div v-show="!compactCharts || chartTab === 'users'" class="card dashboard-user-trend p-3.5">
            <div class="mb-3 flex flex-wrap items-center justify-between gap-2.5">
              <h3 class="text-sm font-semibold text-gray-900 dark:text-white">{{ t('admin.dashboard.recentUsage') }} (Top 12)</h3>
              <div class="segmented-control" role="group" :aria-label="t('admin.dashboard.recentUsage')">
                <button
                  v-for="metric in (['tokens', 'actual_cost'] as const)"
                  :key="metric"
                  type="button"
                  class="segmented-option"
                  :aria-pressed="userTrendMetric === metric"
                  @click="setUserTrendMetric(metric)"
                >
                  {{ t(metric === 'tokens' ? 'admin.dashboard.tokens' : 'admin.dashboard.actualSpending') }}
                </button>
              </div>
            </div>
            <div class="dashboard-line-canvas h-64">
              <div v-if="userTrendLoading && !userTrendChartData" class="flex h-full items-center justify-center">
                <LoadingSpinner size="md" />
              </div>
              <Line v-else-if="userTrendChartData" :data="userTrendChartData" :options="lineOptions" />
              <div v-else class="flex h-full items-center justify-center">
                <EmptyState :title="t('admin.dashboard.noDataAvailable')" />
              </div>
            </div>
          </div>
        </div>
      </template>

      <div v-else-if="!loading" class="card flex flex-1 items-center justify-center p-8">
        <EmptyState
          :title="t('common.noData')"
          :action-text="t('common.refresh')"
          :action-icon="false"
          @action="refreshAll"
        />
      </div>
    </div>
  </AppLayout>
</template>

<script setup lang="ts">
import { chartTooltipStyle } from '@/utils/chartTooltip'
import { useDocumentDarkMode } from '@/composables/useDocumentDarkMode'
import { ref, computed, nextTick, onMounted, onBeforeUnmount, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import WorkspaceTabs from '@/components/common/WorkspaceTabs.vue'
import { useAutoRefresh } from '@/composables/useAutoRefresh'
import { useColumnPreferenceKey } from '@/composables/useColumnPreferenceKey'
import RefreshControl from '@/components/common/RefreshControl.vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { useAppStore } from '@/stores/app'
import { adminAPI } from '@/api/admin'
import type { AdminUsageStatsResponse } from '@/api/admin/usage'
import type {
  DashboardStats,
  EndpointStat,
  GroupStat,
  TrendDataPoint,
  ModelStat,
  UserUsageTrendPoint,
  UserSpendingRankingItem
} from '@/types'
import { extractApiErrorMessage } from '@/utils/apiError'
import AppLayout from '@/components/layout/AppLayout.vue'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import Icon from '@/components/icons/Icon.vue'
import DateRangePicker from '@/components/common/DateRangePicker.vue'
import Select from '@/components/common/Select.vue'
import ModelDistributionChart from '@/components/charts/ModelDistributionChart.vue'
import GroupEndpointDistributionCard from '@/components/charts/GroupEndpointDistributionCard.vue'
import TokenUsageTrend from '@/components/charts/TokenUsageTrend.vue'
import { formatTokenShare, sumTokenBuckets } from '@/utils/tokenShare'

import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  Filler
} from 'chart.js'
import { Line } from 'vue-chartjs'

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  Filler
)

const { t } = useI18n()
const appStore = useAppStore()
const router = useRouter()
const compactCharts = useMediaQuery('(min-width: 1024px) and (max-height: 959px)')
const chartTab = ref('models')
const dashboardTabs = computed(() => [
  { value: 'models', label: t('workspace.modelsTrend') },
  { value: 'users', label: t('workspace.userTrend') },
])
watch(chartTab, async () => { await nextTick(); window.dispatchEvent(new Event('resize')) })

const stats = ref<DashboardStats | null>(null)
const usageStats = ref<AdminUsageStatsResponse | null>(null)
const usageStatsLoading = ref(false)
const usageStatsError = ref('')
const loading = ref(false)
const chartsLoading = ref(false)
const userTrendLoading = ref(false)
const rankingLoading = ref(false)
const rankingError = ref(false)

const trendData = ref<TrendDataPoint[]>([])
const modelStats = ref<ModelStat[]>([])
const groupStats = ref<GroupStat[]>([])
const inboundEndpointStats = ref<EndpointStat[]>([])
const upstreamEndpointStats = ref<EndpointStat[]>([])
const endpointPathStats = ref<EndpointStat[]>([])
const userTrend = ref<UserUsageTrendPoint[]>([])
const userTrendMetric = ref<'tokens' | 'actual_cost'>('tokens')
const rankingItems = ref<UserSpendingRankingItem[]>([])
const rankingTotalActualCost = ref(0)
const rankingTotalRequests = ref(0)
const rankingTotalTokens = ref(0)
let chartLoadSeq = 0
let usageStatsLoadSeq = 0
let usersTrendLoadSeq = 0
let rankingLoadSeq = 0
const rankingLimit = 12

const rangeCacheTokens = computed(() => sumTokenBuckets(
  usageStats.value?.total_cache_creation_tokens,
  usageStats.value?.total_cache_read_tokens,
))

const rangeTokenShare = (tokens: number | null | undefined): string =>
  formatTokenShare(tokens, usageStats.value?.total_tokens) ?? '0.0%'

const formatLocalDate = (date: Date): string => {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

const getLast24HoursRangeDates = (): { start: string; end: string } => {
  const end = new Date()
  const start = new Date(end.getTime() - 24 * 60 * 60 * 1000)
  return {
    start: formatLocalDate(start),
    end: formatLocalDate(end)
  }
}

const granularity = ref<'day' | 'hour'>('hour')
const defaultRange = getLast24HoursRangeDates()
const startDate = ref(defaultRange.start)
const endDate = ref(defaultRange.end)

const granularityOptions = computed(() => [
  { value: 'day', label: t('admin.dashboard.day') },
  { value: 'hour', label: t('admin.dashboard.hour') }
])

const isDarkMode = useDocumentDarkMode()

const chartColors = computed(() => ({
  text: isDarkMode.value ? '#e5e5e5' : '#525252',
  grid: isDarkMode.value ? '#404040' : '#e5e5e5'
}))

const lineOptions = computed(() => ({
  animation: false as const,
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
      itemSort: (a: any, b: any) => {
        const aValue = typeof a?.raw === 'number' ? a.raw : Number(a?.parsed?.y ?? 0)
        const bValue = typeof b?.raw === 'number' ? b.raw : Number(b?.parsed?.y ?? 0)
        return bValue - aValue
      },
      callbacks: {
        label: (context: any) => {
          return `${context.dataset.label}: ${formatUserTrendValue(Number(context.raw))}`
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
        }
      }
    },
    y: {
      grid: {
        color: chartColors.value.grid
      },
      ticks: {
        color: chartColors.value.text,
        font: {
          size: 10
        },
        callback: (value: string | number) => formatUserTrendValue(Number(value))
      }
    }
  }
}))

const userTrendChartData = computed(() => {
  if (!userTrend.value?.length) return null

  const getDisplayName = (point: UserUsageTrendPoint): string => {
    const username = point.username?.trim()
    if (username) {
      return username
    }

    const email = point.email?.trim()
    if (email) {
      return email
    }

    return t('admin.redeem.userPrefix', { id: point.user_id })
  }

  const userGroups = new Map<number, { name: string; data: Map<string, number> }>()
  const allDates = new Set<string>()

  userTrend.value.forEach((point) => {
    allDates.add(point.date)
    const key = point.user_id
    if (!userGroups.has(key)) {
      userGroups.set(key, { name: getDisplayName(point), data: new Map() })
    }
    userGroups.get(key)!.data.set(point.date, userTrendMetric.value === 'tokens' ? point.tokens : point.actual_cost)
  })

  const sortedDates = Array.from(allDates).sort()
  const colors = [
    '#3b82f6',
    '#10b981',
    '#f59e0b',
    '#ef4444',
    '#8b5cf6',
    '#ec4899',
    '#14b8a6',
    '#f97316',
    '#6366f1',
    '#84cc16',
    '#06b6d4',
    '#a855f7'
  ]

  const datasets = Array.from(userGroups.values()).map((group, idx) => ({
    label: group.name,
    data: sortedDates.map((date) => group.data.get(date) || 0),
    borderColor: colors[idx % colors.length],
    backgroundColor: `${colors[idx % colors.length]}20`,
    fill: false,
    tension: 0.3
  }))

  return {
    labels: sortedDates,
    datasets
  }
})

const formatUserTrendValue = (value: number): string =>
  userTrendMetric.value === 'tokens' ? formatTokens(value) : `$${formatCost(value)}`

const formatTokens = (value: number | undefined): string => {
  if (value === undefined || value === null) return '0'
  if (value >= 1_000_000_000) {
    return `${(value / 1_000_000_000).toFixed(2)}B`
  } else if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(2)}M`
  } else if (value >= 1_000) {
    return `${(value / 1_000).toFixed(2)}K`
  }
  return value.toLocaleString()
}

const toFiniteNumber = (value: unknown): number => {
  const numberValue = Number(value)
  return Number.isFinite(numberValue) ? numberValue : 0
}

const formatNumber = (value: number | null | undefined): string => {
  return toFiniteNumber(value).toLocaleString()
}

const formatCost = (value: number | null | undefined): string => {
  const safeValue = toFiniteNumber(value)
  if (safeValue >= 1000) {
    return (safeValue / 1000).toFixed(2) + 'K'
  } else if (safeValue >= 1) {
    return safeValue.toFixed(2)
  } else if (safeValue >= 0.01) {
    return safeValue.toFixed(3)
  }
  return safeValue.toFixed(4)
}

const formatDuration = (ms: number): string => {
  const safeMs = toFiniteNumber(ms)
  if (safeMs >= 1000) {
    return `${(safeMs / 1000).toFixed(2)}s`
  }
  return `${Math.round(safeMs)}ms`
}

const goToUserUsage = (item: UserSpendingRankingItem) => {
  void router.push({
    path: '/admin/usage',
    query: {
      user_id: String(item.user_id),
      start_date: startDate.value,
      end_date: endDate.value
    }
  })
}

const onDateRangeChange = (range: {
  startDate: string
  endDate: string
  preset: string | null
}) => {
  const start = new Date(range.startDate)
  const end = new Date(range.endDate)
  const daysDiff = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24))

  if (daysDiff <= 1) {
    granularity.value = 'hour'
  } else {
    granularity.value = 'day'
  }

  loadChartData()
}

const loadDashboardSnapshot = async (includeStats: boolean, includeCharts = true, quiet = false) => {
  const currentSeq = ++chartLoadSeq
  if (includeStats && !stats.value) {
    loading.value = true
  }
  chartsLoading.value = includeCharts
  try {
    const response = await adminAPI.dashboard.getSnapshotV2({
      start_date: startDate.value,
      end_date: endDate.value,
      granularity: granularity.value,
      include_stats: includeStats,
      include_trend: includeCharts,
      include_model_stats: includeCharts,
      include_group_stats: includeCharts,
      include_users_trend: false
    })
    if (currentSeq !== chartLoadSeq) return
    if (includeStats && response.stats) {
      stats.value = response.stats
    }
    if (includeCharts) {
      trendData.value = response.trend || []
      modelStats.value = response.models || []
      groupStats.value = response.groups || []
    }
  } catch (error) {
    if (currentSeq !== chartLoadSeq) return
    if (quiet) throw error
    appStore.showError(t('admin.dashboard.failedToLoad'))
    console.error('Error loading dashboard snapshot:', error)
  } finally {
    if (currentSeq === chartLoadSeq) {
      loading.value = false
      chartsLoading.value = false
    }
  }
}

const loadUsageStats = async (force = false) => {
  const currentSeq = ++usageStatsLoadSeq
  usageStatsLoading.value = true
  usageStatsError.value = ''
  try {
    const response = await adminAPI.usage.getStats({
      start_date: startDate.value,
      end_date: endDate.value,
      ...(force ? { nocache: 1 } : {}),
    })
    if (currentSeq !== usageStatsLoadSeq) return
    usageStats.value = response
    inboundEndpointStats.value = response.endpoints || []
    upstreamEndpointStats.value = response.upstream_endpoints || []
    endpointPathStats.value = response.endpoint_paths || []
  } catch (error) {
    if (currentSeq !== usageStatsLoadSeq) return
    usageStatsError.value = extractApiErrorMessage(error, t('usage.overviewLoadFailed'))
    usageStats.value = null
    inboundEndpointStats.value = []
    upstreamEndpointStats.value = []
    endpointPathStats.value = []
  } finally {
    if (currentSeq === usageStatsLoadSeq) {
      usageStatsLoading.value = false
    }
  }
}

const setUserTrendMetric = (metric: 'tokens' | 'actual_cost') => {
  if (userTrendMetric.value === metric) return
  userTrendMetric.value = metric
  userTrend.value = []
  loadUsersTrend()
}

const loadUsersTrend = async (quiet = false) => {
  const currentSeq = ++usersTrendLoadSeq
  userTrendLoading.value = true
  try {
    const response = await adminAPI.dashboard.getUserUsageTrend({
      start_date: startDate.value,
      end_date: endDate.value,
      granularity: granularity.value,
      limit: 12,
      metric: userTrendMetric.value
    })
    if (currentSeq !== usersTrendLoadSeq) return
    userTrend.value = response.trend || []
  } catch (error) {
    if (currentSeq !== usersTrendLoadSeq) return
    console.error('Error loading users trend:', error)
    if (quiet) throw error
  } finally {
    if (currentSeq === usersTrendLoadSeq) {
      userTrendLoading.value = false
    }
  }
}

const loadUserSpendingRanking = async (quiet = false) => {
  const currentSeq = ++rankingLoadSeq
  rankingLoading.value = true
  rankingError.value = false
  try {
    const response = await adminAPI.dashboard.getUserSpendingRanking({
      start_date: startDate.value,
      end_date: endDate.value,
      limit: rankingLimit
    })
    if (currentSeq !== rankingLoadSeq) return
    rankingItems.value = response.ranking || []
    rankingTotalActualCost.value = response.total_actual_cost || 0
    rankingTotalRequests.value = response.total_requests || 0
    rankingTotalTokens.value = response.total_tokens || 0
  } catch (error) {
    if (currentSeq !== rankingLoadSeq) return
    console.error('Error loading user spending ranking:', error)
    rankingError.value = true
    if (quiet) throw error
  } finally {
    if (currentSeq === rankingLoadSeq) {
      rankingLoading.value = false
    }
  }
}

const loadChartData = async () => {
  await Promise.all([
    loadDashboardSnapshot(false),
    loadUsageStats(false),
    loadUsersTrend(),
    loadUserSpendingRanking()
  ])
}

const overviewRefresh = useAutoRefresh({
  storageKey: useColumnPreferenceKey('admin-overview-refresh'),
  intervals: [30, 60, 120],
  defaultInterval: 30,
  defaultEnabled: true,
  shouldPause: () => chartsLoading.value,
  onRefresh: async () => {
    const results = await Promise.allSettled([
      loadDashboardSnapshot(true, true, true),
      loadUsageStats(true),
      loadUsersTrend(true),
      loadUserSpendingRanking(true),
    ])
    const failure = results.find(result => result.status === 'rejected')
    if (failure?.status === 'rejected') throw failure.reason
  },
})

const refreshAll = () => overviewRefresh.refresh()

onBeforeUnmount(() => {
  chartLoadSeq++
  usageStatsLoadSeq++
  usersTrendLoadSeq++
  rankingLoadSeq++
})

onMounted(() => {
  void refreshAll()
})
</script>

<style scoped>
.dashboard-refresh { margin-left: auto; }
.dashboard-range-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  font-size: 11px;
  line-height: 1.4;
  color: var(--surface-muted);
  border: 1px solid var(--surface-edge);
  border-radius: var(--surface-radius-tag);
}
.dashboard-cache-popover {
  border-radius: var(--surface-radius-panel);
}
@media (min-width: 1024px) {
  .dashboard-overview { padding: 12px 14px; }
  .dashboard-charts { display: flex; min-height: 0; flex-direction: column; gap: 10px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-gutter: stable; }
  .dashboard-charts > * { flex: none; }
  .dashboard-chart-grid { min-height: 300px; gap: 10px; align-items: stretch; }
  .dashboard-user-trend { display: flex; flex-direction: column; overflow: hidden; min-height: 280px; padding: 14px; }
  .dashboard-user-trend > div:first-child { flex: none; margin-bottom: 10px; }
  .dashboard-line-canvas { position: relative; height: 256px; min-height: 0; flex: none; }
}
@media (min-width: 1024px) and (max-height: 799px) {
  .dashboard-overview { padding: 10px 12px; }
}
</style>
