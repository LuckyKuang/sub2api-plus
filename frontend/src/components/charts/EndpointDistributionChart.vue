<template>
  <div :class="embedded ? 'flex min-h-0 flex-1 flex-col' : 'card p-4'">
    <div v-if="!embedded" class="dist-header mb-4 flex flex-wrap items-center justify-between gap-2">
      <h3 class="text-sm font-semibold text-gray-900 dark:text-white">
        {{ title || t('usage.endpointDistribution') }}
      </h3>
      <div class="flex flex-wrap items-center justify-end gap-2">
        <div
          v-if="showSourceToggle"
          class="segmented-control"
        >
          <button
            type="button"
            class="segmented-option"
            :aria-pressed="source === 'inbound'"
            @click="emit('update:source', 'inbound')"
          >
            {{ t('usage.inbound') }}
          </button>
          <button
            type="button"
            class="segmented-option"
            :aria-pressed="source === 'upstream'"
            @click="emit('update:source', 'upstream')"
          >
            {{ t('usage.upstream') }}
          </button>
          <button
            type="button"
            class="segmented-option"
            :aria-pressed="source === 'path'"
            @click="emit('update:source', 'path')"
          >
            {{ t('usage.path') }}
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
      </div>
    </div>
    <div v-if="loading" :class="embedded ? 'flex min-h-48 flex-1 items-center justify-center' : 'flex h-48 items-center justify-center'">
      <LoadingSpinner />
    </div>
    <div v-else-if="displayEndpointStats.length > 0 && chartData" class="dist-body" :class="{ 'flex-1': embedded }">
      <div class="dist-doughnut-wrap">
        <Doughnut :data="chartData" :options="doughnutOptions" />
        <div class="dist-doughnut-center">
          <span class="dist-doughnut-total" :title="endpointCenterTotal">{{ endpointCenterTotal }}</span>
          <span class="dist-doughnut-label">{{ endpointCenterLabel }}</span>
        </div>
      </div>
      <div class="dist-list-scroll" data-testid="endpoint-distribution-records">
        <div class="dist-list">
          <DistributionBreakdownCard
            v-for="(item, index) in displayEndpointStats"
            :key="item.endpoint"
            :color="chartColors[index % chartColors.length]"
            :title="item.endpoint"
            :primary-value="metric === 'actual_cost' ? `$${formatCost(item.actual_cost)}` : formatTokens(item.total_tokens)"
            :primary-is-cost="metric === 'actual_cost'"
            :share-label="endpointShareLabel(item)"
            :share-percent="endpointSharePercent(item)"
            :clickable="enableBreakdown"
            :expanded="expandedKey === item.endpoint"
            :show-chevron="enableBreakdown"
            :requests-label="t('admin.dashboard.requests')"
            :requests-value="formatNumber(item.requests)"
            :metrics="endpointCardMetrics(item)"
            @select="enableBreakdown && toggleBreakdown(item.endpoint)"
          >
            <template v-if="expandedKey === item.endpoint" #expanded>
              <UserBreakdownRows
                :items="breakdownItems"
                :loading="breakdownLoading"
                :show-account-cost="showAccountCost"
                :total-tokens="item.total_tokens"
              />
            </template>
          </DistributionBreakdownCard>
        </div>
      </div>
    </div>
    <div v-else :class="embedded ? 'flex min-h-48 flex-1 items-center justify-center text-sm surface-muted' : 'flex h-48 items-center justify-center text-sm surface-muted'">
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
import type { EndpointStat, UserBreakdownItem } from '@/types'
import { getUserBreakdown } from '@/api/admin/dashboard'
import { formatTokenShare, tokenShare } from '@/utils/tokenShare'

ChartJS.register(ArcElement, Tooltip, Legend)

const { t } = useI18n()
const isDarkMode = useDocumentDarkMode()

type DistributionMetric = 'tokens' | 'actual_cost'
type EndpointSource = 'inbound' | 'upstream' | 'path'

const props = withDefaults(
  defineProps<{
    endpointStats: EndpointStat[]
    upstreamEndpointStats?: EndpointStat[]
    endpointPathStats?: EndpointStat[]
    loading?: boolean
    embedded?: boolean
    title?: string
    metric?: DistributionMetric
    source?: EndpointSource
    showMetricToggle?: boolean
    showSourceToggle?: boolean
    enableBreakdown?: boolean
    showAccountCost?: boolean
    startDate?: string
    endDate?: string
    filters?: Record<string, any>
  }>(),
  {
    upstreamEndpointStats: () => [],
    endpointPathStats: () => [],
    loading: false,
    embedded: false,
    title: '',
    metric: 'tokens',
    source: 'inbound',
    showMetricToggle: false,
    showSourceToggle: false,
    enableBreakdown: true,
    showAccountCost: false
  }
)

const emit = defineEmits<{
  'update:metric': [value: DistributionMetric]
  'update:source': [value: EndpointSource]
}>()

const expandedKey = ref<string | null>(null)
const breakdownItems = ref<UserBreakdownItem[]>([])
const breakdownLoading = ref(false)

const toggleBreakdown = async (endpoint: string) => {
  if (expandedKey.value === endpoint) {
    expandedKey.value = null
    return
  }
  expandedKey.value = endpoint
  breakdownLoading.value = true
  breakdownItems.value = []
  try {
    const res = await getUserBreakdown({
      ...props.filters,
      start_date: props.startDate,
      end_date: props.endDate,
      endpoint,
      endpoint_type: props.source,
    })
    breakdownItems.value = res.users || []
  } catch {
    breakdownItems.value = []
  } finally {
    breakdownLoading.value = false
  }
}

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

const displayEndpointStats = computed(() => {
  const sourceStats = props.source === 'upstream'
    ? props.upstreamEndpointStats
    : props.source === 'path'
      ? props.endpointPathStats
      : props.endpointStats
  if (!sourceStats?.length) return []

  const metricKey = props.metric === 'actual_cost' ? 'actual_cost' : 'total_tokens'
  return [...sourceStats].sort((a, b) => toFiniteNumber(b[metricKey]) - toFiniteNumber(a[metricKey]))
})

const distributionTotalTokens = computed(() =>
  displayEndpointStats.value.reduce((sum, endpoint) => sum + toFiniteNumber(endpoint.total_tokens), 0)
)

const distributionTotalActualCost = computed(() =>
  displayEndpointStats.value.reduce((sum, endpoint) => sum + toFiniteNumber(endpoint.actual_cost), 0)
)

const endpointCenterTotal = computed(() =>
  props.metric === 'actual_cost'
    ? `$${formatCost(distributionTotalActualCost.value)}`
    : formatTokens(distributionTotalTokens.value)
)

const endpointCenterLabel = computed(() =>
  props.metric === 'actual_cost'
    ? t('admin.dashboard.actualCost')
    : t('admin.dashboard.totalTokens')
)

const endpointShareLabel = (item: EndpointStat): string | null =>
  props.metric === 'actual_cost'
    ? formatTokenShare(item.actual_cost, distributionTotalActualCost.value)
    : formatTokenShare(item.total_tokens, distributionTotalTokens.value)

const endpointSharePercent = (item: EndpointStat): number =>
  (props.metric === 'actual_cost'
    ? tokenShare(item.actual_cost, distributionTotalActualCost.value)
    : tokenShare(item.total_tokens, distributionTotalTokens.value)) ?? 0

const endpointCardMetrics = (item: EndpointStat): DistributionMetricItem[] => {
  const metrics: DistributionMetricItem[] = []
  if (props.metric === 'actual_cost') {
    metrics.push({ label: t('admin.dashboard.tokens'), value: formatTokens(item.total_tokens) })
  } else {
    metrics.push({ label: t('admin.dashboard.actual'), value: `$${formatCost(item.actual_cost)}`, tone: 'actual' })
  }
  if (props.showAccountCost) {
    metrics.push({ label: t('admin.dashboard.accountCost'), value: `$${formatCost(item.account_cost)}`, tone: 'account' })
  }
  metrics.push({ label: t('admin.dashboard.standard'), value: `$${formatCost(item.cost)}`, tone: 'standard' })
  return metrics
}

const chartData = computed(() => {
  if (!displayEndpointStats.value?.length) return null

  return {
    labels: displayEndpointStats.value.map((item) => item.endpoint),
    datasets: [
      {
        data: displayEndpointStats.value.map((item) =>
          toFiniteNumber(props.metric === 'actual_cost' ? item.actual_cost : item.total_tokens)
        ),
        backgroundColor: displayEndpointStats.value.map((_, index) => chartColors[index % chartColors.length]),
        borderWidth: 0
      }
    ]
  }
})

const doughnutOptions = computed(() => ({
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

const toFiniteNumber = (value: unknown): number => {
  const numberValue = Number(value)
  return Number.isFinite(numberValue) ? numberValue : 0
}

const formatCost = (value: number | undefined | null): string => {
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
