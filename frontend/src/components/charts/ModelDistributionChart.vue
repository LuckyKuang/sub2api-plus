<template>
  <div class="card p-4" :class="{ 'chart-workspace dist-workspace-card': workspace }">
    <div class="dist-header mb-4 flex flex-wrap items-center justify-between gap-2">
      <h3 class="text-sm font-semibold text-gray-900 dark:text-white">
        {{ !enableRankingView || activeView === 'model_distribution'
          ? t('admin.dashboard.modelDistribution')
          : t('admin.dashboard.spendingRankingTitle') }}
      </h3>
      <div class="flex flex-wrap items-center justify-end gap-2">
        <div
          v-if="showSourceToggle"
          class="segmented-control"
        >
          <button
            type="button"
            class="segmented-option"
            :aria-pressed="source === 'requested'"
            @click="emit('update:source', 'requested')"
          >
            {{ t('usage.requestedModel') }}
          </button>
          <button
            type="button"
            class="segmented-option"
            :aria-pressed="source === 'upstream'"
            @click="emit('update:source', 'upstream')"
          >
            {{ t('usage.upstreamModel') }}
          </button>
          <button
            type="button"
            class="segmented-option"
            :aria-pressed="source === 'mapping'"
            @click="emit('update:source', 'mapping')"
          >
            {{ t('usage.mapping') }}
          </button>
        </div>
        <div
          v-if="showMetricToggle"
          class="segmented-control"
        >
          <button
            type="button"
            class="segmented-option"
            :aria-pressed="metric === 'tokens'"
            @click="emit('update:metric', 'tokens')"
          >
            {{ t('admin.dashboard.metricTokens') }}
          </button>
          <button
            type="button"
            class="segmented-option"
            :aria-pressed="metric === 'actual_cost'"
            @click="emit('update:metric', 'actual_cost')"
          >
            {{ t('admin.dashboard.metricActualCost') }}
          </button>
        </div>
        <div v-if="enableRankingView" class="segmented-control">
          <button
            type="button"
            class="segmented-option"
            :aria-pressed="activeView === 'model_distribution'"
            @click="activeView = 'model_distribution'"
          >
            {{ t('admin.dashboard.viewModelDistribution') }}
          </button>
          <button
            type="button"
            class="segmented-option"
            :aria-pressed="activeView === 'spending_ranking'"
            @click="activeView = 'spending_ranking'"
          >
            {{ t('admin.dashboard.viewSpendingRanking') }}
          </button>
        </div>
      </div>
    </div>

    <div v-if="activeView === 'model_distribution' && loading && !displayModelStats.length" class="flex h-48 flex-1 items-center justify-center">
      <LoadingSpinner />
    </div>
    <div
      v-else-if="activeView === 'model_distribution' && displayModelStats.length > 0 && chartData"
      class="dist-body"
    >
      <div class="dist-doughnut-wrap">
        <Doughnut :data="chartData" :options="doughnutOptions" />
        <div class="dist-doughnut-center">
          <span class="dist-doughnut-total" :title="modelCenterTotal">{{ modelCenterTotal }}</span>
          <span class="dist-doughnut-label">{{ modelCenterLabel }}</span>
        </div>
      </div>
      <div class="dist-list-scroll" data-testid="model-distribution-records">
        <div class="dist-list">
          <DistributionBreakdownCard
            v-for="(model, index) in displayModelStats"
            :key="model.model"
            :color="chartColors[index % chartColors.length]"
            :title="model.model"
            :primary-value="metric === 'actual_cost' ? `$${formatCost(model.actual_cost)}` : formatTokens(model.total_tokens)"
            :primary-is-cost="metric === 'actual_cost'"
            :share-label="modelShareLabel(model)"
            :share-percent="modelSharePercent(model)"
            :clickable="enableBreakdown"
            :expanded="expandedKey === `model-${model.model}`"
            :show-chevron="enableBreakdown"
            :requests-label="t('admin.dashboard.requests')"
            :requests-value="formatNumber(model.requests)"
            :metrics="modelCardMetrics(model)"
            @select="toggleBreakdown('model', model.model)"
          >
            <template v-if="expandedKey === `model-${model.model}`" #expanded>
              <UserBreakdownRows
                :items="breakdownItems"
                :loading="breakdownLoading"
                :show-account-cost="showAccountCost"
                :total-tokens="model.total_tokens"
              />
            </template>
          </DistributionBreakdownCard>
        </div>
      </div>
    </div>
    <div
      v-else-if="activeView === 'model_distribution'"
      class="flex h-48 flex-1 items-center justify-center text-sm surface-muted"
    >
      {{ t('admin.dashboard.noDataAvailable') }}
    </div>

    <div v-else-if="rankingLoading && !rankingDisplayItems.length" class="flex h-48 flex-1 items-center justify-center">
      <LoadingSpinner />
    </div>
    <div
      v-else-if="rankingError && !rankingDisplayItems.length"
      class="flex h-48 flex-1 items-center justify-center text-sm surface-muted"
    >
      {{ t('admin.dashboard.failedToLoad') }}
    </div>
    <div v-else-if="rankingDisplayItems.length > 0 && rankingChartData" class="dist-body">
      <div class="dist-doughnut-wrap">
        <Doughnut :data="rankingChartData" :options="rankingDoughnutOptions" />
        <div class="dist-doughnut-center">
          <span class="dist-doughnut-total" :title="rankingCenterTotal">{{ rankingCenterTotal }}</span>
          <span class="dist-doughnut-label">{{ t('admin.dashboard.actualCost') }}</span>
        </div>
      </div>
      <div class="dist-list-scroll" data-testid="spending-ranking-records">
        <div class="dist-list">
          <DistributionBreakdownCard
            v-for="(item, index) in rankingDisplayItems"
            :key="item.isOther ? 'others' : `${item.user_id}-${index}`"
            :color="item.isOther ? '#94a3b8' : chartColors[index % chartColors.length]"
            :rank="item.isOther ? 'Σ' : `#${index + 1}`"
            :title="getRankingRowLabel(item)"
            :primary-value="`$${formatCost(item.actual_cost)}`"
            primary-is-cost
            :share-label="rankingCostShareLabel(item.actual_cost)"
            :share-percent="rankingCostSharePercent(item.actual_cost)"
            :clickable="!item.isOther"
            :requests-label="t('admin.dashboard.spendingRankingRequests')"
            :requests-value="formatNumber(item.requests)"
            :metrics="rankingCardMetrics(item)"
            @select="!item.isOther && emit('ranking-click', item)"
          />
        </div>
      </div>
    </div>
    <div
      v-else
      class="flex h-48 flex-1 items-center justify-center text-sm surface-muted"
    >
      {{ t('admin.dashboard.noDataAvailable') }}
    </div>
  </div>
</template>

<script setup lang="ts">
import { useDocumentDarkMode } from '@/composables/useDocumentDarkMode'
import { chartTooltipStyle } from '@/utils/chartTooltip'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from 'chart.js'
import { Doughnut } from 'vue-chartjs'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import DistributionBreakdownCard, { type DistributionMetricItem } from './DistributionBreakdownCard.vue'
import UserBreakdownRows from './UserBreakdownRows.vue'
import type { ModelStat, UserSpendingRankingItem, UserBreakdownItem } from '@/types'
import { getUserBreakdown } from '@/api/admin/dashboard'
import { formatTokenShare, tokenShare } from '@/utils/tokenShare'

ChartJS.register(ArcElement, Tooltip, Legend)

const { t } = useI18n()
const isDarkMode = useDocumentDarkMode()

type DistributionMetric = 'tokens' | 'actual_cost'
type ModelSource = 'requested' | 'upstream' | 'mapping'
type RankingDisplayItem = UserSpendingRankingItem & { isOther?: boolean }
const props = withDefaults(defineProps<{
  workspace?: boolean
  modelStats: ModelStat[]
  upstreamModelStats?: ModelStat[]
  mappingModelStats?: ModelStat[]
  source?: ModelSource
  enableRankingView?: boolean
  rankingItems?: UserSpendingRankingItem[]
  rankingTotalActualCost?: number
  rankingTotalRequests?: number
  rankingTotalTokens?: number
  loading?: boolean
  metric?: DistributionMetric
  showSourceToggle?: boolean
  showMetricToggle?: boolean
  enableBreakdown?: boolean
  showAccountCost?: boolean
  rankingLoading?: boolean
  rankingError?: boolean
  startDate?: string
  endDate?: string
  filters?: Record<string, any>
}>(), {
  upstreamModelStats: () => [],
  mappingModelStats: () => [],
  source: 'requested',
  enableRankingView: false,
  rankingItems: () => [],
  rankingTotalActualCost: 0,
  rankingTotalRequests: 0,
  rankingTotalTokens: 0,
  loading: false,
  metric: 'tokens',
  showSourceToggle: false,
  showMetricToggle: false,
  enableBreakdown: true,
  showAccountCost: true,
  rankingLoading: false,
  rankingError: false
})

const expandedKey = ref<string | null>(null)
const breakdownItems = ref<UserBreakdownItem[]>([])
const breakdownLoading = ref(false)

const toggleBreakdown = async (type: string, id: string) => {
  const key = `${type}-${id}`
  if (expandedKey.value === key) {
    expandedKey.value = null
    return
  }
  expandedKey.value = key
  breakdownLoading.value = true
  breakdownItems.value = []
  try {
    const res = await getUserBreakdown({
      ...props.filters,
      start_date: props.startDate,
      end_date: props.endDate,
      model: id,
      model_source: props.source,
    })
    breakdownItems.value = res.users || []
  } catch {
    breakdownItems.value = []
  } finally {
    breakdownLoading.value = false
  }
}

const emit = defineEmits<{
  'update:metric': [value: DistributionMetric]
  'update:source': [value: ModelSource]
  'ranking-click': [item: UserSpendingRankingItem]
}>()

const enableRankingView = computed(() => props.enableRankingView)
const showAccountCost = computed(() => props.showAccountCost)
const activeView = ref<'model_distribution' | 'spending_ranking'>('model_distribution')

const chartColors = [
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

const displayModelStats = computed(() => {
  const sourceStats = props.source === 'upstream'
    ? props.upstreamModelStats
    : props.source === 'mapping'
      ? props.mappingModelStats
      : props.modelStats
  if (!sourceStats?.length) return []

  const metricKey = props.metric === 'actual_cost' ? 'actual_cost' : 'total_tokens'
  return [...sourceStats].sort((a, b) => toFiniteNumber(b[metricKey]) - toFiniteNumber(a[metricKey]))
})

const distributionTotalTokens = computed(() =>
  displayModelStats.value.reduce((sum, model) => sum + toFiniteNumber(model.total_tokens), 0)
)

const distributionTotalActualCost = computed(() =>
  displayModelStats.value.reduce((sum, model) => sum + toFiniteNumber(model.actual_cost), 0)
)

const modelCenterTotal = computed(() =>
  props.metric === 'actual_cost'
    ? `$${formatCost(distributionTotalActualCost.value)}`
    : formatTokens(distributionTotalTokens.value)
)

const modelCenterLabel = computed(() =>
  props.metric === 'actual_cost'
    ? t('admin.dashboard.actualCost')
    : t('admin.dashboard.totalTokens')
)

const modelShareLabel = (model: ModelStat): string | null =>
  props.metric === 'actual_cost'
    ? formatTokenShare(model.actual_cost, distributionTotalActualCost.value)
    : formatTokenShare(model.total_tokens, distributionTotalTokens.value)

const modelSharePercent = (model: ModelStat): number =>
  (props.metric === 'actual_cost'
    ? tokenShare(model.actual_cost, distributionTotalActualCost.value)
    : tokenShare(model.total_tokens, distributionTotalTokens.value)) ?? 0

const modelCardMetrics = (model: ModelStat): DistributionMetricItem[] => {
  const metrics: DistributionMetricItem[] = []
  if (props.metric === 'actual_cost') {
    metrics.push({ label: t('admin.dashboard.tokens'), value: formatTokens(model.total_tokens) })
  } else {
    metrics.push({ label: t('admin.dashboard.actual'), value: `$${formatCost(model.actual_cost)}`, tone: 'actual' })
  }
  if (showAccountCost.value) {
    metrics.push({ label: t('admin.dashboard.accountCost'), value: `$${formatCost(model.account_cost)}`, tone: 'account' })
  }
  metrics.push({ label: t('admin.dashboard.standard'), value: `$${formatCost(model.cost)}`, tone: 'standard' })
  return metrics
}

const rankingTokenShare = (tokens: number | null | undefined): string | null =>
  formatTokenShare(tokens, props.rankingTotalTokens)

const chartData = computed(() => {
  if (!displayModelStats.value.length) return null

  return {
    labels: displayModelStats.value.map((m) => m.model),
    datasets: [
      {
        data: displayModelStats.value.map((m) => toFiniteNumber(props.metric === 'actual_cost' ? m.actual_cost : m.total_tokens)),
        backgroundColor: displayModelStats.value.map((_, index) => chartColors[index % chartColors.length]),
        borderWidth: 0
      }
    ]
  }
})

const rankingChartData = computed(() => {
  if (!props.rankingItems?.length) return null

  const labels = props.rankingItems.map((item, index) => `#${index + 1} ${getRankingUserLabel(item)}`)
  const data = props.rankingItems.map((item) => toFiniteNumber(item.actual_cost))
  const backgroundColor = props.rankingItems.map((_, index) => chartColors[index % chartColors.length])

  if (otherRankingItem.value) {
    labels.push(t('admin.dashboard.spendingRankingOther'))
    data.push(otherRankingItem.value.actual_cost)
    backgroundColor.push('#94a3b8')
  }

  return {
    labels,
    datasets: [
      {
        data,
        backgroundColor,
        borderWidth: 0
      }
    ]
  }
})

const otherRankingItem = computed<RankingDisplayItem | null>(() => {
  if (!props.rankingItems?.length) return null

  const rankedActualCost = props.rankingItems.reduce((sum, item) => sum + toFiniteNumber(item.actual_cost), 0)
  const rankedRequests = props.rankingItems.reduce((sum, item) => sum + toFiniteNumber(item.requests), 0)
  const rankedTokens = props.rankingItems.reduce((sum, item) => sum + toFiniteNumber(item.tokens), 0)

  const otherActualCost = Math.max((props.rankingTotalActualCost || 0) - rankedActualCost, 0)
  const otherRequests = Math.max((props.rankingTotalRequests || 0) - rankedRequests, 0)
  const otherTokens = Math.max((props.rankingTotalTokens || 0) - rankedTokens, 0)

  if (otherActualCost <= 0.000001 && otherRequests <= 0 && otherTokens <= 0) return null

  return {
    user_id: 0,
    email: '',
    username: '',
    actual_cost: otherActualCost,
    requests: otherRequests,
    tokens: otherTokens,
    isOther: true
  }
})

const rankingDisplayItems = computed<RankingDisplayItem[]>(() => {
  if (!props.rankingItems?.length) return []
  return otherRankingItem.value
    ? [...props.rankingItems, otherRankingItem.value]
    : [...props.rankingItems]
})

const rankingTotalDisplayCost = computed(() => {
  const sum = rankingDisplayItems.value.reduce((acc, item) => acc + toFiniteNumber(item.actual_cost), 0)
  return Math.max(toFiniteNumber(props.rankingTotalActualCost), sum)
})

const rankingCenterTotal = computed(() => `$${formatCost(rankingTotalDisplayCost.value)}`)

const rankingCostShareLabel = (cost: number | null | undefined): string | null =>
  formatTokenShare(cost, rankingTotalDisplayCost.value)

const rankingCostSharePercent = (cost: number | null | undefined): number =>
  tokenShare(cost, rankingTotalDisplayCost.value) ?? 0

const rankingCardMetrics = (item: RankingDisplayItem): DistributionMetricItem[] => {
  const share = rankingTokenShare(item.tokens)
  return [
    {
      label: t('admin.dashboard.spendingRankingTokens'),
      value: share ? `${formatTokens(item.tokens)} (${share})` : formatTokens(item.tokens),
    },
  ]
}

const doughnutOptions = computed(() => ({
  animation: false as const,
  responsive: true,
  maintainAspectRatio: false,
  cutout: '64%',
  plugins: {
    legend: {
      display: false
    },
    tooltip: {
      ...chartTooltipStyle(isDarkMode.value),
      callbacks: {
        label: (context: any) => {
          const value = context.raw as number
          const total = context.dataset.data.reduce((a: number, b: number) => a + b, 0)
          const percentage = total > 0 ? ((value / total) * 100).toFixed(1) : '0.0'
          const formattedValue = props.metric === 'actual_cost'
            ? `$${formatCost(value)}`
            : formatTokens(value)
          return `${context.label}: ${formattedValue} (${percentage}%)`
        }
      }
    }
  }
}))

const rankingDoughnutOptions = computed(() => ({
  animation: false as const,
  responsive: true,
  maintainAspectRatio: false,
  cutout: '64%',
  plugins: {
    legend: {
      display: false
    },
    tooltip: {
      ...chartTooltipStyle(isDarkMode.value),
      callbacks: {
        label: (context: any) => {
          const value = context.raw as number
          const total = context.dataset.data.reduce((a: number, b: number) => a + b, 0)
          const percentage = total > 0 ? ((value / total) * 100).toFixed(1) : '0.0'
          return `${context.label}: $${formatCost(value)} (${percentage}%)`
        }
      }
    }
  }
}))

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

const formatNumber = (value: number): string => {
  return toFiniteNumber(value).toLocaleString()
}

const getRankingUserLabel = (item: UserSpendingRankingItem): string => {
  if (item.username?.trim()) return item.username.trim()
  if (item.email?.trim()) return item.email.trim()
  return t('admin.redeem.userPrefix', { id: item.user_id })
}

const getRankingRowLabel = (item: RankingDisplayItem): string => {
  if (item.isOther) return t('admin.dashboard.spendingRankingOther')
  return getRankingUserLabel(item)
}

const toFiniteNumber = (value: unknown): number => {
  const numberValue = Number(value)
  return Number.isFinite(numberValue) ? numberValue : 0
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
</script>
