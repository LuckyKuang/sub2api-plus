<template>
  <div
    class="dist-card"
    :class="{ 'is-clickable': clickable, 'is-expanded': expanded }"
    data-testid="distribution-card"
  >
    <component
      :is="clickable ? 'button' : 'div'"
      :type="clickable ? 'button' : undefined"
      :aria-expanded="clickable && showChevron ? String(expanded) : undefined"
      class="dist-card-main"
      data-testid="distribution-card-trigger"
      @click="clickable && emit('select')"
    >
      <div class="dist-card-top">
        <div class="dist-card-ident">
          <span class="dist-swatch" :style="{ backgroundColor: color }" aria-hidden="true" />
          <span v-if="rank" class="dist-rank">{{ rank }}</span>
          <span
            class="dist-name"
            :title="tooltip || title"
            :data-testid="titleTestId"
          >{{ title }}</span>
        </div>
        <div class="dist-card-primary">
          <span class="dist-primary-val" :class="{ 'is-cost': primaryIsCost }">{{ primaryValue }}</span>
          <span v-if="shareLabel" class="dist-share-pill">{{ shareLabel }}</span>
          <svg
            v-if="clickable && showChevron"
            class="dist-chevron"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7" />
          </svg>
        </div>
      </div>

      <div class="dist-bar-track" aria-hidden="true">
        <div
          class="dist-bar-fill"
          :style="{ width: `${barWidth}%`, backgroundColor: color }"
        />
      </div>

      <div class="dist-card-meta">
        <span class="dist-metric">
          <span class="dist-metric-label">{{ requestsLabel }}</span>
          <span class="dist-metric-val">{{ requestsValue }}</span>
        </span>
        <div v-if="metrics.length" class="dist-meta-group">
          <template v-for="(metric, index) in metrics" :key="`${metric.label}-${index}`">
            <span v-if="index > 0" class="dist-meta-sep" aria-hidden="true">·</span>
            <span class="dist-metric">
              <span class="dist-metric-label">{{ metric.label }}</span>
              <span
                class="dist-metric-val"
                :class="{
                  'is-actual': metric.tone === 'actual',
                  'is-account': metric.tone === 'account',
                  'is-standard': metric.tone === 'standard',
                }"
              >{{ metric.value }}</span>
            </span>
          </template>
        </div>
      </div>
    </component>

    <slot name="expanded" />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

export interface DistributionMetricItem {
  label: string
  value: string
  tone?: 'actual' | 'account' | 'standard'
}

const props = withDefaults(defineProps<{
  color: string
  title: string
  tooltip?: string
  rank?: string
  primaryValue: string
  primaryIsCost?: boolean
  shareLabel?: string | null
  sharePercent?: number
  clickable?: boolean
  expanded?: boolean
  showChevron?: boolean
  requestsLabel: string
  requestsValue: string
  metrics?: DistributionMetricItem[]
  titleTestId?: string
}>(), {
  tooltip: '',
  rank: '',
  primaryIsCost: false,
  shareLabel: null,
  sharePercent: 0,
  clickable: false,
  expanded: false,
  showChevron: false,
  metrics: () => [],
  titleTestId: undefined,
})

const emit = defineEmits<{
  select: []
}>()

const barWidth = computed(() => {
  const numeric = Number(props.sharePercent)
  if (!Number.isFinite(numeric) || numeric <= 0) return 0
  return Math.min(100, Math.max(1.5, numeric))
})
</script>
