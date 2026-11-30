<template>
  <div :class="embedded ? 'flex min-h-0 flex-1 flex-col' : 'card p-4'">
    <div v-if="!embedded" class="dist-header mb-4 flex flex-wrap items-center justify-between gap-2">
      <h3 class="text-sm font-semibold text-gray-900 dark:text-white">
        {{ t('admin.dashboard.groupDistribution') }}
      </h3>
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
    <div v-if="loading" :class="embedded ? 'flex min-h-48 flex-1 items-center justify-center' : 'flex h-48 items-center justify-center'">
      <LoadingSpinner />
    </div>
    <div v-else-if="displayGroupStats.length > 0 && chartData" class="dist-body" :class="{ 'flex-1': embedded }">
      <div class="dist-doughnut-wrap">
        <Doughnut :data="chartData" :options="doughnutOptions" />
        <div class="dist-doughnut-center">
          <span class="dist-doughnut-total" :title="groupCenterTotal">{{ groupCenterTotal }}</span>
          <span class="dist-doughnut-label">{{ groupCenterLabel }}</span>
        </div>
      </div>
      <div class="dist-list-scroll" data-testid="group-distribution-records">
        <div class="dist-list">
          <DistributionBreakdownCard
            v-for="(group, index) in displayGroupStats"
            :key="group.group_id"
            :color="chartColors[index % chartColors.length]"
            :title="group.group_name || t('admin.dashboard.noGroup')"
            :tooltip="group.group_name || String(group.group_id)"
            :primary-value="metric === 'actual_cost' ? `$${formatCost(group.actual_cost)}` : formatTokens(group.total_tokens)"
            :primary-is-cost="metric === 'actual_cost'"
            :share-label="groupShareLabel(group)"
            :share-percent="groupSharePercent(group)"
            :clickable="enableBreakdown && group.group_id > 0"
            :expanded="expandedKey === `group-${group.group_id}`"
            :show-chevron="enableBreakdown && group.group_id > 0"
            :requests-label="t('admin.dashboard.requests')"
            :requests-value="formatNumber(group.requests)"
            :metrics="groupCardMetrics(group)"
            @select="enableBreakdown && group.group_id > 0 && toggleBreakdown('group', group.group_id)"
          >
            <template v-if="expandedKey === `group-${group.group_id}`" #expanded>
              <UserBreakdownRows
                :items="breakdownItems"
                :loading="breakdownLoading"
                :show-account-cost="showAccountCost"
                :total-tokens="group.total_tokens"
              />
            </template>
          </DistributionBreakdownCard>
        </div>
      </div>
    </div>
    <div
      v-else
      :class="embedded ? 'flex min-h-48 flex-1 items-center justify-center text-sm surface-muted' : 'flex h-48 items-center justify-center text-sm surface-muted'"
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
import type { GroupStat, UserBreakdownItem } from '@/types'
import { getUserBreakdown } from '@/api/admin/dashboard'
import { formatTokenShare, tokenShare } from '@/utils/tokenShare'

ChartJS.register(ArcElement, Tooltip, Legend)

const { t } = useI18n()
const isDarkMode = useDocumentDarkMode()

type DistributionMetric = 'tokens' | 'actual_cost'

const props = withDefaults(defineProps<{
  groupStats: GroupStat[]
  loading?: boolean
  embedded?: boolean
  metric?: DistributionMetric
  showMetricToggle?: boolean
  enableBreakdown?: boolean
  showAccountCost?: boolean
  startDate?: string
  endDate?: string
  filters?: Record<string, any>
}>(), {
  loading: false,
  embedded: false,
  metric: 'tokens',
  showMetricToggle: false,
  enableBreakdown: true,
  showAccountCost: true,
})

const emit = defineEmits<{
  'update:metric': [value: DistributionMetric]
}>()

const expandedKey = ref<string | null>(null)
const breakdownItems = ref<UserBreakdownItem[]>([])
const breakdownLoading = ref(false)
const showAccountCost = computed(() => props.showAccountCost)

const toggleBreakdown = async (type: string, id: number | string) => {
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
      group_id: Number(id),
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

const displayGroupStats = computed(() => {
  if (!props.groupStats?.length) return []

  const metricKey = props.metric === 'actual_cost' ? 'actual_cost' : 'total_tokens'
  return [...props.groupStats].sort((a, b) => toFiniteNumber(b[metricKey]) - toFiniteNumber(a[metricKey]))
})

const distributionTotalTokens = computed(() =>
  displayGroupStats.value.reduce((sum, group) => sum + toFiniteNumber(group.total_tokens), 0)
)

const distributionTotalActualCost = computed(() =>
  displayGroupStats.value.reduce((sum, group) => sum + toFiniteNumber(group.actual_cost), 0)
)

const groupCenterTotal = computed(() =>
  props.metric === 'actual_cost'
    ? `$${formatCost(distributionTotalActualCost.value)}`
    : formatTokens(distributionTotalTokens.value)
)

const groupCenterLabel = computed(() =>
  props.metric === 'actual_cost'
    ? t('admin.dashboard.actualCost')
    : t('admin.dashboard.totalTokens')
)

const groupShareLabel = (group: GroupStat): string | null =>
  props.metric === 'actual_cost'
    ? formatTokenShare(group.actual_cost, distributionTotalActualCost.value)
    : formatTokenShare(group.total_tokens, distributionTotalTokens.value)

const groupSharePercent = (group: GroupStat): number =>
  (props.metric === 'actual_cost'
    ? tokenShare(group.actual_cost, distributionTotalActualCost.value)
    : tokenShare(group.total_tokens, distributionTotalTokens.value)) ?? 0

const groupCardMetrics = (group: GroupStat): DistributionMetricItem[] => {
  const metrics: DistributionMetricItem[] = []
  if (props.metric === 'actual_cost') {
    metrics.push({ label: t('admin.dashboard.tokens'), value: formatTokens(group.total_tokens) })
  } else {
    metrics.push({ label: t('admin.dashboard.actual'), value: `$${formatCost(group.actual_cost)}`, tone: 'actual' })
  }
  if (showAccountCost.value) {
    metrics.push({ label: t('admin.dashboard.accountCost'), value: `$${formatCost(group.account_cost)}`, tone: 'account' })
  }
  metrics.push({ label: t('admin.dashboard.standard'), value: `$${formatCost(group.cost)}`, tone: 'standard' })
  return metrics
}

const chartData = computed(() => {
  if (!props.groupStats?.length) return null

  return {
    labels: displayGroupStats.value.map((g) => g.group_name || String(g.group_id)),
    datasets: [
      {
        data: displayGroupStats.value.map((g) => toFiniteNumber(props.metric === 'actual_cost' ? g.actual_cost : g.total_tokens)),
        backgroundColor: displayGroupStats.value.map((_, index) => chartColors[index % chartColors.length]),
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
