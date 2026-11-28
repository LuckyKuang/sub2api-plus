<template>
  <div class="card p-4" :class="{ 'chart-workspace': workspace }" data-testid="group-endpoint-distribution-card">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h3 class="text-sm font-semibold text-gray-900 dark:text-white">
        {{ activeView === 'group' ? t('admin.dashboard.groupDistribution') : t('usage.endpointDistribution') }}
      </h3>
      <div class="flex flex-wrap items-center justify-end gap-2">
        <div v-if="activeView === 'endpoint'" class="segmented-control">
          <button
            type="button"
            class="segmented-option"
            :aria-pressed="endpointSource === 'inbound'"
            @click="endpointSource = 'inbound'"
          >
            {{ t('usage.inbound') }}
          </button>
          <button
            type="button"
            class="segmented-option"
            :aria-pressed="endpointSource === 'upstream'"
            @click="endpointSource = 'upstream'"
          >
            {{ t('usage.upstream') }}
          </button>
          <button
            type="button"
            class="segmented-option"
            :aria-pressed="endpointSource === 'path'"
            @click="endpointSource = 'path'"
          >
            {{ t('usage.path') }}
          </button>
        </div>

        <div class="segmented-control">
          <button
            type="button"
            class="segmented-option"
            :aria-pressed="activeMetric === 'tokens'"
            @click="setActiveMetric('tokens')"
          >
            {{ t('admin.dashboard.metricTokens') }}
          </button>
          <button
            type="button"
            class="segmented-option"
            :aria-pressed="activeMetric === 'actual_cost'"
            @click="setActiveMetric('actual_cost')"
          >
            {{ t('admin.dashboard.metricActualCost') }}
          </button>
        </div>

        <div class="segmented-control">
          <button
            type="button"
            class="segmented-option"
            :aria-pressed="activeView === 'group'"
            @click="activeView = 'group'"
          >
            {{ t('admin.dashboard.viewGroupDistribution') }}
          </button>
          <button
            type="button"
            class="segmented-option"
            :aria-pressed="activeView === 'endpoint'"
            @click="activeView = 'endpoint'"
          >
            {{ t('admin.dashboard.viewEndpointDistribution') }}
          </button>
        </div>
      </div>
    </div>

    <GroupDistributionChart
      v-if="activeView === 'group'"
      embedded
      :group-stats="groupStats"
      :loading="groupLoading"
      :metric="groupMetric"
      :start-date="startDate"
      :end-date="endDate"
    />
    <EndpointDistributionChart
      v-else
      embedded
      :endpoint-stats="inboundEndpointStats"
      :upstream-endpoint-stats="upstreamEndpointStats"
      :endpoint-path-stats="endpointPathStats"
      :loading="endpointLoading"
      :source="endpointSource"
      :metric="endpointMetric"
      :start-date="startDate"
      :end-date="endDate"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import GroupDistributionChart from './GroupDistributionChart.vue'
import EndpointDistributionChart from './EndpointDistributionChart.vue'
import type { EndpointStat, GroupStat } from '@/types'

type DistributionView = 'group' | 'endpoint'
type DistributionMetric = 'tokens' | 'actual_cost'
type EndpointSource = 'inbound' | 'upstream' | 'path'

withDefaults(defineProps<{
  workspace?: boolean
  groupStats: GroupStat[]
  inboundEndpointStats?: EndpointStat[]
  upstreamEndpointStats?: EndpointStat[]
  endpointPathStats?: EndpointStat[]
  groupLoading?: boolean
  endpointLoading?: boolean
  startDate?: string
  endDate?: string
}>(), {
  workspace: false,
  inboundEndpointStats: () => [],
  upstreamEndpointStats: () => [],
  endpointPathStats: () => [],
  groupLoading: false,
  endpointLoading: false,
})

const { t } = useI18n()

const activeView = ref<DistributionView>('group')
const groupMetric = ref<DistributionMetric>('tokens')
const endpointMetric = ref<DistributionMetric>('tokens')
const endpointSource = ref<EndpointSource>('inbound')

const activeMetric = computed(() => (activeView.value === 'group' ? groupMetric.value : endpointMetric.value))

const setActiveMetric = (metric: DistributionMetric) => {
  if (activeView.value === 'group') {
    groupMetric.value = metric
  } else {
    endpointMetric.value = metric
  }
}
</script>

<style scoped>
@media (min-width: 1024px) {
  .chart-workspace { display: flex; min-height: 0; flex-direction: column; overflow: hidden; padding: 14px; }
  .chart-workspace > div:first-child { flex: none; margin-bottom: 10px; }
  .chart-workspace > div:not(:first-child) { min-height: 0; height: auto; flex: 1; }
}
</style>
