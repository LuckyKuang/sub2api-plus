<template>
  <div :class="workspace ? 'workspace-body user-dashboard-charts' : 'space-y-6'">
    <!-- Date Range Filter -->
    <div v-if="showToolbar !== false" class="card p-4">
      <div class="flex flex-wrap items-center gap-4">
        <div class="flex items-center gap-2">
          <span class="text-sm font-medium surface-muted">{{ t('dashboard.timeRange') }}:</span>
          <DateRangePicker :start-date="startDate" :end-date="endDate" @update:startDate="$emit('update:startDate', $event)" @update:endDate="$emit('update:endDate', $event)" @change="$emit('dateRangeChange', $event)" />
        </div>
        <button @click="$emit('refresh')" :disabled="loading" class="btn btn-secondary">
          {{ t('common.refresh') }}
        </button>
        <div class="ml-auto flex items-center gap-2">
          <span class="text-sm font-medium surface-muted">{{ t('dashboard.granularity') }}:</span>
          <div class="w-28">
            <Select :model-value="granularity" :options="[{value:'day', label:t('dashboard.day')}, {value:'hour', label:t('dashboard.hour')}]" @update:model-value="$emit('update:granularity', $event)" @change="$emit('granularityChange')" />
          </div>
        </div>
      </div>
    </div>

    <!-- Charts Grid -->
    <div class="grid grid-cols-1 gap-6 lg:grid-cols-2" :class="{ 'workspace-body user-chart-grid': workspace }">
      <!-- Model Distribution Chart -->
      <div class="card relative overflow-hidden p-4" :class="{ 'user-model-chart': workspace }">
        <div v-if="loading && !models.length" class="absolute inset-0 z-10 flex items-center justify-center surface-inset">
          <LoadingSpinner size="md" />
        </div>
        <h3 class="dist-header mb-4 text-sm font-semibold text-gray-900 dark:text-white">{{ t('dashboard.modelDistribution') }}</h3>
        <div v-if="modelData" class="dist-body">
          <div class="dist-doughnut-wrap">
            <Doughnut :data="modelData" :options="doughnutOptions" />
            <div class="dist-doughnut-center">
              <span class="dist-doughnut-total" :title="formatTokens(modelTokenTotal)">{{ formatTokens(modelTokenTotal) }}</span>
              <span class="dist-doughnut-label">{{ t('dashboard.totalTokens') }}</span>
            </div>
          </div>
          <div class="dist-list-scroll" data-testid="user-model-distribution-records">
            <div class="dist-list">
              <DistributionBreakdownCard
                v-for="(model, index) in models"
                :key="model.model"
                :color="chartColors[index % chartColors.length]"
                :title="model.model"
                title-test-id="user-model-distribution-name"
                :primary-value="formatTokens(model.total_tokens)"
                :share-label="modelTokenShare(model.total_tokens)"
                :share-percent="modelTokenSharePercent(model.total_tokens)"
                :requests-label="t('dashboard.requests')"
                :requests-value="formatNumber(model.requests)"
                :metrics="modelCardMetrics(model)"
              />
            </div>
          </div>
        </div>
        <div v-else class="flex min-h-[240px] flex-1 flex-col items-center justify-center gap-2 text-sm surface-muted">
          <Icon name="chart" size="lg" class="opacity-40" />
          <span>{{ t('dashboard.noDataAvailable') }}</span>
        </div>
      </div>

      <!-- Token Usage Trend Chart -->
      <TokenUsageTrend :workspace="workspace" :trend-data="trend" :loading="loading" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { useDocumentDarkMode } from '@/composables/useDocumentDarkMode'
import { chartTooltipStyle } from '@/utils/chartTooltip'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import DateRangePicker from '@/components/common/DateRangePicker.vue'
import Select from '@/components/common/Select.vue'
import Icon from '@/components/icons/Icon.vue'
import { Doughnut } from 'vue-chartjs'
import DistributionBreakdownCard, { type DistributionMetricItem } from '@/components/charts/DistributionBreakdownCard.vue'
import TokenUsageTrend from '@/components/charts/TokenUsageTrend.vue'
import type { TrendDataPoint, ModelStat } from '@/types'
import { formatCostFixed as formatCost, formatNumberLocaleString as formatNumber, formatTokensK as formatTokens } from '@/utils/format'
import { formatTokenShare, tokenShare } from '@/utils/tokenShare'
import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, ArcElement, Title, Tooltip, Legend, Filler } from 'chart.js'
ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, ArcElement, Title, Tooltip, Legend, Filler)

const props = defineProps<{ workspace?: boolean, showToolbar?: boolean, loading: boolean, startDate: string, endDate: string, granularity: string, trend: TrendDataPoint[], models: ModelStat[] }>()
defineEmits(['update:startDate', 'update:endDate', 'update:granularity', 'dateRangeChange', 'granularityChange', 'refresh'])
const { t } = useI18n()
const isDarkMode = useDocumentDarkMode()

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

const modelData = computed(() => !props.models?.length ? null : {
  labels: props.models.map((m: ModelStat) => m.model),
  datasets: [{
    data: props.models.map((m: ModelStat) => m.total_tokens),
    backgroundColor: props.models.map((_, index) => chartColors[index % chartColors.length]),
    borderWidth: 0
  }]
})

const modelTokenTotal = computed(() =>
  props.models.reduce((sum, model) => sum + Number(model.total_tokens || 0), 0)
)

const modelTokenShare = (tokens: number | null | undefined): string | null =>
  formatTokenShare(tokens, modelTokenTotal.value)

const modelTokenSharePercent = (tokens: number | null | undefined): number =>
  tokenShare(tokens, modelTokenTotal.value) ?? 0

const modelCardMetrics = (model: ModelStat): DistributionMetricItem[] => [
  { label: t('dashboard.actual'), value: `$${formatCost(model.actual_cost)}`, tone: 'actual' },
  { label: t('dashboard.standard'), value: `$${formatCost(model.cost)}`, tone: 'standard' },
]

const doughnutOptions = computed(() => ({
  animation: false as const,
  responsive: true,
  maintainAspectRatio: false,
  cutout: '64%',
  plugins: {
    legend: { display: false },
    tooltip: {
      ...chartTooltipStyle(isDarkMode.value),
      callbacks: {
        label: (context: any) => {
          const total = context.dataset.data.reduce((sum: number, value: number) => sum + value, 0)
          return `${context.label}: ${formatTokens(context.parsed)} tokens (${formatTokenShare(context.parsed, total) ?? '0.0%'})`
        }
      }
    }
  }
}))
</script>

<style scoped>
.user-dashboard-charts { display: block; height: auto; flex: none; container-type: inline-size; }
.user-chart-grid { display: grid; grid-template-columns: minmax(0, 1fr); align-items: stretch; gap: 16px !important; height: auto; flex: none; }
.user-chart-grid > .card { min-width: 0; min-height: 360px; padding: 16px; }
.user-model-chart { display: flex; flex-direction: column; container-type: inline-size; }
.user-model-chart .dist-header { flex: none; margin-bottom: 12px; }
.user-model-chart .dist-body { flex: 1 1 0%; min-width: 0; min-height: 0; }
.user-model-chart .dist-list-scroll { max-height: none; overflow-y: visible; overflow-x: hidden; padding-right: 0; }
.user-chart-grid :deep(.chart-workspace) { display: flex; flex-direction: column; }
.user-chart-grid :deep(.chart-workspace > .h-48) { height: 280px; min-height: 280px; flex: 1; }
@media (min-width: 1024px) {
  .user-chart-grid > .card { height: 368px; max-height: 368px; }
  .user-model-chart .dist-list-scroll { height: 100%; max-height: 100%; overflow-y: auto; padding-right: 4px; }
  .user-chart-grid :deep(.chart-workspace > .h-48) { height: auto; min-height: 0; flex: 1; }
}
@container (min-width: 1480px) {
  .user-chart-grid { grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); }
}
</style>
